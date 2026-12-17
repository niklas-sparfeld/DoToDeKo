import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { START, W } from './public/game.js'
import { heroStats } from './public/config.js'

const root = fileURLToPath(new URL('.', import.meta.url))

function startServer(stateFile, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: root,
      env: { ...process.env, PORT: '0', BRAMBLEWATCH_STATE: stateFile, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let output = ''
    let settled = false
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error('Server start timed out: ' + output))
    }, 5000)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      output += chunk
      const match = output.match(/Bramblewatch at http:\/\/127\.0\.0\.1:(\d+)/)
      if (match && !settled) {
        settled = true
        clearTimeout(timer)
        resolve({ child, port: Number(match[1]) })
      }
    })
    child.stderr.on('data', chunk => { output += chunk })
    child.once('exit', code => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(new Error('Server exited with ' + code + ': ' + output))
    })
  })
}

function stopServer(server) {
  return new Promise(resolve => {
    if (server.child.exitCode != null) return resolve()
    server.child.once('exit', resolve)
    server.child.kill('SIGTERM')
  })
}

function connect(port, seat) {
  return new Promise((resolve, reject) => {
    const state = { seat: null, token: null, catalog: null, snapshot: null }
    let ready = false, buffer = ''
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: '/events' + (seat == null ? '' : '?seat=' + seat),
    }, res => {
      if (res.statusCode !== 200) return reject(new Error('SSE status ' + res.statusCode))
      res.setEncoding('utf8')
      res.on('data', chunk => {
        buffer += chunk
        let end
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          let event = 'message', data = ''
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) event = line.slice(7)
            else if (line.startsWith('data: ')) data += line.slice(6)
          }
          if (!data) continue
          if (event === 'seat') state.seat = Number(data)
          else if (event === 'session') state.token = data
          else if (event === 'catalog') state.catalog = JSON.parse(data)
          else if (event === 'message') state.snapshot = JSON.parse(data)
          if (!ready && state.seat != null && state.token && state.catalog && state.snapshot) {
            ready = true
            resolve({
              get seat() { return state.seat },
              get token() { return state.token },
              get snapshot() { return state.snapshot },
              close() {
                req.destroy()
                res.destroy()
              },
            })
          }
        }
      })
    })
    req.on('error', error => { if (!ready) reject(error) })
  })
}

async function action(port, token, body) {
  const res = await fetch('http://127.0.0.1:' + port + '/action', {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:' + port, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...body }),
  })
  await res.text()
  return res.status
}

test('server persists the world and tab seats across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab1, tab2
  try {
    server = await startServer(stateFile)
    tab1 = await connect(server.port)
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'journey')
    assert.ok(Number.isInteger(tab1.snapshot.seed))
    assert.equal(await action(server.port, tab1.token, { kind: 'mode', mode: 'forest' }), 204)
    assert.equal(await action(server.port, tab1.token, { kind: 'deploy', type: -1 }), 204)
    const site = START + 25
    assert.equal(await action(server.port, tab1.token, { kind: 'build', i: site }), 204)

    await stopServer(server)
    tab1.close()
    const seed = JSON.parse(readFileSync(stateFile, 'utf8')).game.seed
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
    server = await startServer(stateFile)
    tab1 = await connect(server.port, 1)
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'forest')
    assert.equal(tab1.snapshot.seed, seed)
    assert.equal(tab1.snapshot.gold, 70)
    assert.equal(tab1.snapshot.towers.length, 1)
    assert.equal(tab1.snapshot.towers[0].i, site)
    assert.ok(tab1.snapshot.party.some(p => p.player === 1 && p.type === -1))
    tab2 = await connect(server.port)
    assert.equal(tab2.seat, 2)
  } finally {
    tab1?.close()
    tab2?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps a seat and character across a page reload', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    tab = await connect(server.port)
    assert.equal(tab.seat, 1)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: -1 }), 204)
    assert.ok(JSON.parse(readFileSync(stateFile, 'utf8')).game.party.some(p => p.player === 1 && p.type === -1))

    tab.close()
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === -1))
    assert.equal(await action(server.port, tab.token, { kind: 'move', i: START + 21 }), 204)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server retreats an idle character before freeing it after the grace periods', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  const waitFor = async check => {
    for (let n = 0; n < 400; n++) {
      if (check()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('Timed out waiting for saved state')
  }
  const savedHero = () => JSON.parse(readFileSync(stateFile, 'utf8')).game.party.find(p => p.player === 1)
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '1000' })
    tab = await connect(server.port)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab.token, { kind: 'move', i: START + 6 }), 204)
    assert.ok(savedHero().destination)

    tab.close()
    await waitFor(() => savedHero() && !savedHero().destination)
    const retreated = savedHero()
    assert.equal(retreated.hp, heroStats(retreated).hp)
    assert.deepEqual(retreated.orders, [])
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))

    tab.close()
    await waitFor(() => !savedHero())
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.ok(!tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server persists construction charges across combat sales, disconnects and restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  const waitFor = async check => {
    for (let n = 0; n < 250; n++) {
      if (check()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('Timed out waiting for saved state')
  }
  const idleEnv = { BRAMBLEWATCH_RETREAT_MS: '50', BRAMBLEWATCH_RELEASE_MS: '100' }
  try {
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port)
    assert.equal(await action(server.port, tab.token, { kind: 'mode', mode: 'ruins' }), 204)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: -1 }), 204)
    const pad = START + 22 + 2 * W
    assert.equal(await action(server.port, tab.token, { kind: 'build', i: pad }), 204)

    await stopServer(server)
    tab.close()
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'))
    saved.game.phase = 'play'
    saved.game.countdown = 0
    writeFileSync(stateFile, JSON.stringify(saved))
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.equal(await action(server.port, tab.token, { kind: 'sell', i: pad }), 204)
    const afterSale = JSON.parse(readFileSync(stateFile, 'utf8')).game
    assert.equal(afterSale.towers.length, 0)
    assert.equal(afterSale.party.find(p => p.player === 1).used, 1)

    tab.close()
    await waitFor(() => JSON.parse(readFileSync(stateFile, 'utf8')).game.party.length === 0)
    await stopServer(server)
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.party.length, 0)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: -1 }), 204)
    const afterRestart = JSON.parse(readFileSync(stateFile, 'utf8')).game
    assert.equal(afterRestart.towers.length, 0)
    assert.equal(afterRestart.party.find(p => p.player === 1).used, 1)
    assert.equal(afterRestart.placements[1], 1)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps Timberwatch riflemen across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '10000', BRAMBLEWATCH_RELEASE_MS: '10000' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    tab = await connect(server.port)
    assert.equal(await action(server.port, tab.token, { kind: 'mode', mode: 'camp' }), 204)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: 'ranger' }), 204)
    assert.equal(await action(server.port, tab.token, {
      kind: 'campInput',
      input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false },
    }), 204)
    await stopServer(server)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port, 1)
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.mode, 'camp')
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === 'ranger'))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server applies idle retreat and release to characters restored after a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '300' }
  let server, tab
  const savedParty = () => JSON.parse(readFileSync(stateFile, 'utf8')).game.party.find(p => p.player === 1)
  const waitFor = async check => {
    for (let n = 0; n < 400; n++) {
      if (check()) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('Timed out waiting for saved state')
  }
  try {
    server = await startServer(stateFile, env)
    tab = await connect(server.port)
    assert.equal(await action(server.port, tab.token, { kind: 'mode', mode: 'forest' }), 204)
    assert.equal(await action(server.port, tab.token, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab.token, { kind: 'move', i: START + 6 }), 204)
    assert.ok(savedParty()?.destination)
    await stopServer(server)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port)
    assert.equal(tab.seat, 2)
    await waitFor(() => {
      const party = savedParty()
      return party && !party.destination
    })
    await waitFor(() => !savedParty())
    tab.close()
    tab = await connect(server.port, 1)
    assert.ok(!tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects structurally invalid saved worlds without crashing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    tab = await connect(server.port)
    await action(server.port, tab.token, { kind: 'deploy', type: -1 })
    await stopServer(server)
    tab.close()
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'))
    saved.game.party = [null]
    saved.game.towers = [null]
    writeFileSync(stateFile, JSON.stringify(saved))
    server = await startServer(stateFile)
    tab = await connect(server.port)
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.mode, 'journey')
    assert.equal(tab.snapshot.frontier, 1)
    assert.equal(tab.snapshot.gold, 80)
    assert.equal(tab.snapshot.party.length, 0)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server versions static assets and reloads stale clients', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile)
    const page = await fetch('http://127.0.0.1:' + server.port + '/')
    assert.equal(page.headers.get('cache-control'), 'no-store')
    const html = await page.text()
    const match = html.match(/src="\/client\.js\?v=([a-z0-9]+)"/)
    assert.ok(match)
    assert.ok(html.includes('"/world.js":"/world.js?v=' + match[1] + '"'))
    assert.ok(html.includes('href="/style.css?v=' + match[1] + '"'))
    const asset = await fetch('http://127.0.0.1:' + server.port + '/world.js?v=' + match[1])
    assert.equal(asset.status, 200)
    assert.equal(asset.headers.get('cache-control'), 'no-store')
    await asset.text()

    const event = await new Promise((resolve, reject) => {
      const req = http.get({
        host: '127.0.0.1',
        port: server.port,
        path: '/events?v=stale',
      }, res => {
        res.setEncoding('utf8')
        res.once('data', chunk => {
          req.destroy()
          res.destroy()
          resolve(chunk)
        })
      })
      req.on('error', error => {
        if (error.code !== 'ECONNRESET') reject(error)
      })
    })
    assert.match(event, /event: reload/)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server ignores invalid saved worlds', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    writeFileSync(stateFile, '{broken')
    server = await startServer(stateFile)
    tab = await connect(server.port)
    assert.equal(tab.snapshot.mode, 'journey')
    assert.equal(tab.snapshot.frontier, 1)
    assert.equal(tab.snapshot.gold, 80)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
