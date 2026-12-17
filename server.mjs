import { configure, rules } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { prepareTls } from './cert.mjs'
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fresh, act, step, depart, snapshotState, restoreState } from './public/game.js'
import { retreat, install, saveCheckpoint } from './public/state.js'
const envDelay = (name, fallback) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : fallback
}
const RETREAT_DELAY_MS = envDelay('BRAMBLEWATCH_RETREAT_MS', 5000)
const RELEASE_DELAY_MS = envDelay('BRAMBLEWATCH_RELEASE_MS', 10000)
const STATE_VERSION = 3
const stateFile = process.env.BRAMBLEWATCH_STATE ||
  fileURLToPath(new URL('.bramblewatch-state.json', import.meta.url))
// Before the journal, saves were signed with the four gameplay files alone.
const catalogKey = (data = rules) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
function sendCatalog(client) {
  client.write('event: catalog\ndata: ' + JSON.stringify(rules) + '\n\n')
}
const clients = new Map(),
  game = fresh('journey')
const seats = new Map()
const idleSeats = new Map()
let serial = 0
function writeState() {
  try {
    const { game: saved, checkpoint } = snapshotState(game)
    const temporary = stateFile + '.tmp'
    writeFileSync(temporary, JSON.stringify({
      version: STATE_VERSION, catalog: catalogKey(), serial, game: saved, checkpoint,
    }))
    renameSync(temporary, stateFile)
  } catch (error) {
    console.warn('Could not save world state: ' + error.message)
  }
}
let saveTimer = null
function saveSoon() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeState()
  }, 200)
  saveTimer.unref?.()
}
function saveNow() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  writeState()
}
function loadState() {
  let saved
  try {
    saved = JSON.parse(readFileSync(stateFile, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not read saved world: ' + error.message)
    return
  }
  const { journal, ...legacy } = rules
  // The three-flag update only changed the final journal hint, not the saved rules.
  const previousJournal = journal.map((entry, i) => i === 4 ? { ...entry,
    hint: 'Join teal. Outnumber the enemy in the ring and hold the flag for 30 seconds.' } : entry)
  const compatible = (saved?.game?.discovered == null && saved?.catalog === catalogKey(legacy)) ||
    saved?.catalog === catalogKey({ ...rules, journal: previousJournal })
  if (!saved || saved.version !== STATE_VERSION || (!compatible && saved.catalog !== catalogKey())) {
    console.warn('Saved world does not match this catalog; starting fresh')
    return
  }
  try {
    if (!restoreState(game, { game: saved.game, checkpoint: saved.checkpoint })) {
      console.warn('Saved world is invalid; starting fresh')
      return
    }
    serial = Number.isInteger(saved.serial) && saved.serial >= 0 ? saved.serial : 0
    for (const id of [
      ...game.party.map(p => p.player),
      ...game.towers.map(t => t.owner),
      ...Object.keys(game.placements ?? {}).map(Number),
    ])
      if (Number.isInteger(id) && id > serial) serial = id
    // Restored characters wait for their seats to reconnect, then follow the
    // same idle retreat and release grace periods as a dropped connection.
    for (const player of new Set(game.party.map(p => p.player))) scheduleIdle(player)
    console.log('Restored world from ' + stateFile)
  } catch (error) {
    console.warn('Saved world could not be restored; starting fresh: ' + error.message)
    install(game, fresh('journey'))
    saveCheckpoint(game)
    serial = 0
  }
}
loadState()
function broadcast() {
  if (!clients.size) return
  const message = 'data: ' + JSON.stringify({ ...game, players: clients.size }) + '\n\n'
  for (const client of clients.values()) {
    if (!client.writableNeedDrain) client.write(message)
  }
}
setInterval(() => {
  if (!clients.size || game.reward || game.paused || game.phase === 'lost' ||
      !game.party.length || (game.camp && game.camp.winner !== null)) return
  step(game)
  broadcast()
  saveSoon()
}, 50)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    saveNow()
    process.exit(0)
  })

const seatTaken = seat => [...seats.values()].includes(seat)
function cancelIdle(seat) {
  const timers = idleSeats.get(seat)
  if (!timers) return
  clearTimeout(timers.retreat)
  clearTimeout(timers.release)
  idleSeats.delete(seat)
}
// A disconnected seat stays reserved. After 5s its character retreats to the
// nearest spawn; 10s later it is released so another player can choose it.
function scheduleIdle(seat) {
  cancelIdle(seat)
  const timers = {}
  timers.retreat = setTimeout(() => {
    if (idleSeats.get(seat) !== timers || seatTaken(seat)) return
    if (!retreat(game, seat)) return
    broadcast()
    saveNow()
  }, RETREAT_DELAY_MS)
  timers.release = setTimeout(() => {
    if (idleSeats.get(seat) !== timers) return
    idleSeats.delete(seat)
    if (seatTaken(seat)) return
    depart(game, seat)
    broadcast()
    saveNow()
  }, RETREAT_DELAY_MS + RELEASE_DELAY_MS)
  idleSeats.set(seat, timers)
}
async function chooseSeat(requested) {
  const usable = Number.isInteger(requested) && requested > 0 && requested <= serial
  if (usable && !seatTaken(requested)) return requested
  if (usable) {
    // Give a reloading tab a moment to drop its previous connection.
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50))
      if (!seatTaken(requested)) return requested
    }
  }
  return ++serial
}

// Serve the public directory directly. New browser modules only need to live under
// public/ with one of these extensions; no server edit or allowlist is required.
const publicRoot = fileURLToPath(new URL('./public', import.meta.url))
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
function collectFiles(dir, prefix = '/') {
  const files = {}
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = prefix + entry.name
    if (entry.isDirectory()) Object.assign(files, collectFiles(join(dir, entry.name), path + '/'))
    else if (Object.hasOwn(types, extname(entry.name))) files[path] = join(dir, entry.name)
  }
  return files
}
const files = { ...collectFiles(publicRoot), '/': join(publicRoot, 'index.html') }
// Hash every browser asset so restarts and reloads never mix old client modules with new server state.
const assets = (() => {
  const hash = createHash('sha256')
  for (const path of Object.keys(files).sort()) {
    hash.update(path)
    hash.update(readFileSync(files[path]))
  }
  return hash.digest('hex').slice(0, 12)
})()
const importMap = '<script type="importmap">' + JSON.stringify({
  imports: Object.fromEntries(
    Object.keys(files).filter(path => path.endsWith('.js')).map(path => [path, path + '?v=' + assets]),
  ),
}) + '</script>'
const handler = async (req, res) => {
  const reply = (status, msg) => {
    res.writeHead(status)
    res.end(msg)
  }
  const url = new URL(req.url, 'http://' + (req.headers.host ?? '127.0.0.1'))
  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    if (url.searchParams.get('v') !== assets) {
      res.write('event: reload\ndata: ' + assets + '\n\n')
      res.write('event: warning\ndata: Game updated · Refresh the page\n\n')
    }
    const token = randomUUID()
    const seat = await chooseSeat(Number(url.searchParams.get('seat')))
    if (res.destroyed) return
    clients.set(token, res)
    seats.set(token, seat)
    cancelIdle(seat)
    res.write('event: seat\ndata: ' + seat + '\n\n')
    res.write('event: session\ndata: ' + token + '\n\n')
    sendCatalog(res)
    res.on('close', () => {
      clients.delete(token)
      seats.delete(token)
      scheduleIdle(seat)
      broadcast()
      saveNow()
    })
    broadcast()
    saveNow()
    return
  }
  if (req.method === 'POST' && url.pathname === '/action') {
    const origin = (req.socket.encrypted ? 'https' : 'http') + '://' + req.headers.host
    if (
      req.headers.origin !== origin ||
      req.headers['content-type'] !== 'application/json'
    )
      return reply(403, 'Forbidden')
    let body = ''
    try {
      for await (const chunk of req) {
        body += chunk
        if (body.length > 8192) return reply(413, 'Too large')
      }
      const command = JSON.parse(body)
      const { token, kind } = command
      if (!clients.has(token)) return reply(403, 'Reconnect to play')
      if (kind === 'camera') return reply(204, '')
      const reloading = kind === 'reset' && game.phase === 'lost'
      const previousRules = rules
      if (reloading) {
        try {
          configure(readCatalog())
        } catch (error) {
          console.warn(error.message)
          for (const client of clients.values())
            client.write('event: warning\ndata: Config rejected · Keeping previous rules\n\n')
        }
      }
      const error = act(game, command, undefined, seats.get(token))
      if (error) {
        if (reloading && rules !== previousRules) configure(previousRules)
        return reply(409, error)
      }
      if (reloading) for (const client of clients.values()) sendCatalog(client)
      if (kind === 'campInput') return reply(204, '')
      saveNow()
      broadcast()
      return reply(204, '')
    } catch {
      return reply(400, 'Bad request')
    }
  }
  if (!Object.hasOwn(files, url.pathname)) return reply(404, 'Missing')
  const file = files[url.pathname]
  res.setHeader('Content-Type', types[extname(file)])
  res.setHeader('Cache-Control', 'no-store')
  if (file === files['/']) {
    const html = (await readFile(file, 'utf8'))
      .replace('href="/style.css"', 'href="/style.css?v=' + assets + '"')
      .replace(
        '<script type="module" src="/client.js"></script>',
        importMap + '\n  <script type="module" src="/client.js?v=' + assets + '"></script>',
      )
    res.end(html)
    return
  }
  res.end(await readFile(file))
}
const args = process.argv.slice(2)
const httpsRequested = args.includes('--https')
const argValue = flag => {
  const index = args.indexOf(flag)
  const value = index === -1 ? undefined : args[index + 1]
  return value && !value.startsWith('--') ? value : undefined
}
const port = process.env.PORT !== undefined ? Number(process.env.PORT) : httpsRequested ? 8443 : 8080

let server
let tls = null
if (httpsRequested) {
  try {
    tls = await prepareTls({
      host: argValue('--https'),
      zone: argValue('--zone'),
      staging: args.includes('--staging'),
    })
  } catch (error) {
    console.error('Could not start HTTPS: ' + error.message)
    process.exit(1)
  }
  server = createHttpsServer({ key: tls.key, cert: tls.cert }, handler)
} else {
  server = createHttpServer(handler)
}

server.listen(port, httpsRequested || args.includes('--lan') ? '0.0.0.0' : '127.0.0.1', () => {
  if (httpsRequested) {
    const actual = server.address().port
    console.log('Bramblewatch at https://' + tls.host + (actual === 443 ? '' : ':' + actual))
  } else {
    console.log('Bramblewatch at http://127.0.0.1:' + server.address().port)
  }
})

if (httpsRequested) {
  const syncEvery = envDelay('BRAMBLEWATCH_IP_SYNC_MS', 15 * 60 * 1000)
  const certEvery = envDelay('BRAMBLEWATCH_CERT_CHECK_MS', 6 * 60 * 60 * 1000)
  if (syncEvery > 0) {
    let syncing = false
    setInterval(async () => {
      if (syncing) return
      syncing = true
      try {
        const address = await tls.syncAddress()
        if (address.action !== 'unchanged')
          console.log(`A record ${tls.host} -> ${address.ip} (${address.action}${address.previous ? ' from ' + address.previous : ''})`)
      } catch (error) {
        console.warn('Could not update A record: ' + error.message)
      } finally {
        syncing = false
      }
    }, syncEvery).unref?.()
  }
  if (certEvery > 0) {
    let renewing = false
    setInterval(async () => {
      if (renewing) return
      renewing = true
      try {
        const updated = await tls.renewCertificate()
        if (updated.renewed) server.setSecureContext({ key: updated.key, cert: updated.cert })
      } catch (error) {
        console.warn('Could not renew certificate: ' + error.message)
      } finally {
        renewing = false
      }
    }, certEvery).unref?.()
  }
}
