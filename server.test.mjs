import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { START, W, fresh, act as simAct, snapshotState } from './public/game.js'
import { heroStats, rules } from './public/config.js'
import { x, y } from './public/world.js'
import { mergeWirePatch } from './public/net.js'
import { content } from './public/i18n.js'
import { reach } from './tests/journey.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const PASSWORD = 'test-password-123'

function copyProject(dir) {
  for (const file of ['server.mjs', 'companions.mjs', 'balance/bot.mjs', 'catalog.mjs', 'cert.mjs', 'internetbs.mjs'])
    cpSync(join(root, file), join(dir, file))
  cpSync(join(root, 'public'), join(dir, 'public'), { recursive: true })
  cpSync(join(root, 'config'), join(dir, 'config'), { recursive: true })
}

function startServer(stateFile, env = {}, options = ['--auth'], cwd = root) {
  const args = Array.isArray(options) ? options : ['--auth']
  const workdir = typeof options === 'string' ? options : cwd
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.mjs', ...args], {
      cwd: workdir,
      env: {
        ...process.env,
        PORT: '0',
        BRAMBLEWATCH_STATE: stateFile,
        BRAMBLEWATCH_ENV_FILE: stateFile + '.env',
        BRAMBLEWATCH_PASSWORD: PASSWORD,
        ...env,
      },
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

async function login(port, password = PASSWORD) {
  const res = await fetch('http://127.0.0.1:' + port + '/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password }),
    redirect: 'manual',
  })
  await res.text()
  return {
    status: res.status,
    location: res.headers.get('location'),
    cookie: (res.headers.get('set-cookie') ?? '').split(';')[0],
  }
}

async function api(port, cookie, path, { method = 'GET', body } = {}) {
  const headers = { Cookie: cookie }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch('http://127.0.0.1:' + port + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {}
  return { status: res.status, data, text, headers: res.headers }
}

async function createRun(port, cookie, mode = 'journey', name, area) {
  const result = await api(port, cookie, '/runs', {
    method: 'POST',
    body: { mode, ...(area ? { area } : {}), ...(name ? { name } : {}) },
  })
  assert.equal(result.status, 201, result.text)
  return result.data
}

async function listRuns(port, cookie) {
  const result = await api(port, cookie, '/runs')
  assert.equal(result.status, 200, result.text)
  return result.data.runs
}

function connect(port, { cookie, run, seat, name }) {
  return new Promise((resolve, reject) => {
    const state = { seat: null, token: null, catalog: null, snapshot: null, frames: [] }
    let ready = false, buffer = ''
    const query = new URLSearchParams({ run })
    if (seat != null) query.set('seat', String(seat))
    if (name != null) query.set('name', name)
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: '/events?' + query.toString(),
      headers: { Cookie: cookie },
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
          else if (event === 'message') {
            const frame = JSON.parse(data)
            state.frames.push({
              patch: !!frame.__patch,
              keys: Object.keys(frame.__patch ?? frame),
              bytes: data.length,
            })
            state.snapshot = frame.__patch ? mergeWirePatch(state.snapshot, frame.__patch) : frame
          }
          if (!ready && state.seat != null && state.token && state.catalog && state.snapshot) {
            ready = true
            resolve({
              cookie,
              run,
              get seat() { return state.seat },
              get token() { return state.token },
              get catalog() { return state.catalog },
              get snapshot() { return state.snapshot },
              get frames() { return state.frames },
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

async function action(port, tab, body) {
  const res = await fetch('http://127.0.0.1:' + port + '/action', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:' + port,
      'Content-Type': 'application/json',
      Cookie: tab.cookie,
    },
    body: JSON.stringify({ token: tab.token, ...body }),
  })
  await res.text()
  return res.status
}

async function beginRun(port, tab) {
  assert.equal(await action(port, tab, { kind: 'startRun' }), 204)
  await waitFor(() => tab.snapshot.run?.active === true)
}

function readState(stateFile) {
  return JSON.parse(readFileSync(stateFile, 'utf8'))
}
function savedRun(stateFile, runId) {
  return readState(stateFile).runs.find(run => run.id === runId)
}
function predecessorState(run, overrides = {}) {
  return {
    version: 3,
    catalog: run.catalog,
    serial: run.serial,
    game: run.game,
    checkpoint: run.checkpoint,
    ...overrides,
  }
}
const predecessorBackup = stateFile => stateFile + '.v3.bak'
async function expectStartupRejected(stateFile, pattern) {
  let started = null
  let failure = null
  try {
    started = await startServer(stateFile)
  } catch (error) {
    failure = error
  }
  if (started) await stopServer(started)
  assert.ok(failure, 'server should reject the saved world')
  assert.match(failure.message, pattern)
  return failure
}
async function readHistory(port, cookie) {
  const response = await fetch('http://127.0.0.1:' + port + '/messages', { headers: { Cookie: cookie } })
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (!buffer.includes('\n\n')) {
      const { value, done } = await reader.read()
      assert.ok(!done)
      buffer += value
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  const block = buffer.slice(0, buffer.indexOf('\n\n'))
  return JSON.parse(block.split('\n').filter(line => line.startsWith('data: ')).map(line => line.slice(6)).join(''))
}
async function waitFor(check, message = 'Timed out waiting for condition') {
  for (let n = 0; n < 500; n++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(message)
}

test('server requires the shared password and gates API and static files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile)
    const base = 'http://127.0.0.1:' + server.port
    const page = await fetch(base + '/')
    assert.equal(page.status, 200)
    const loginHtml = await page.text()
    assert.match(loginHtml, /name="password"/)
    assert.ok(!loginHtml.includes('client.js'))

    assert.equal((await fetch(base + '/runs')).status, 401)
    assert.equal((await fetch(base + '/client.js')).status, 401)
    assert.equal((await fetch(base + '/events?run=nope')).status, 401)

    const wrong = await login(server.port, 'wrong-password')
    assert.equal(wrong.status, 401)
    assert.equal(wrong.cookie, '')
    const right = await login(server.port)
    assert.equal(right.status, 303)
    assert.equal(right.location, '/')
    assert.match(right.cookie, /^bramblewatch_auth=/)

    const app = await fetch(base + '/', { headers: { Cookie: right.cookie } })
    assert.equal(app.status, 200)
    const appHtml = await app.text()
    assert.ok(appHtml.includes('/client.js?v='))
    const asset = await fetch(base + '/client.js', { headers: { Cookie: right.cookie } })
    assert.equal(asset.status, 200)
    await asset.text()
    assert.deepEqual(await listRuns(server.port, right.cookie), [])

    const logout = await fetch(base + '/logout', {
      method: 'POST', headers: { Cookie: right.cookie }, redirect: 'manual',
    })
    assert.equal(logout.status, 303)
    assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server runs locally without a password or login', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PASSWORD: '' }, [])
    const base = 'http://127.0.0.1:' + server.port
    const page = await fetch(base + '/')
    assert.equal(page.status, 200)
    const html = await page.text()
    assert.ok(html.includes('/client.js?v='))
    assert.ok(!html.includes('name="password"'))
    const runs = await fetch(base + '/runs')
    assert.equal(runs.status, 200)
    const data = await runs.json()
    assert.deepEqual(data.runs, [])
    assert.equal(data.auth, false)
    const created = await fetch(base + '/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'endless', area: 'forest' }),
    })
    assert.equal(created.status, 201)
    const run = await created.json()
    tab = await connect(server.port, { cookie: '', run: run.id })
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.mode, 'endless')
    assert.equal(tab.snapshot.area, 'forest')
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('exposed modes require BRAMBLEWATCH_PASSWORD', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  for (const flag of ['--lan', '--https', '--auth']) {
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['server.mjs', flag], {
        cwd: root,
        env: {
          ...process.env,
          PORT: '0',
          BRAMBLEWATCH_STATE: stateFile,
          BRAMBLEWATCH_ENV_FILE: stateFile + '.env',
          BRAMBLEWATCH_PASSWORD: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let error = ''
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', chunk => { error += chunk })
      child.once('exit', code => {
        try {
          assert.notEqual(code, 0)
          assert.match(error, /BRAMBLEWATCH_PASSWORD/)
          resolve()
        } catch (failure) {
          reject(failure)
        }
      })
      child.once('error', reject)
      setTimeout(() => child.kill('SIGKILL'), 3000).unref()
    })
  }
  rmSync(dir, { recursive: true, force: true })
})

test('exposed modes accept a short password', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PASSWORD: '1234' })
    const right = await login(server.port, '1234')
    assert.equal(right.status, 303)
    assert.match(right.cookie, /^bramblewatch_auth=/)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server creates runs at the selected difficulty and rejects unknown levels', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const list = await api(server.port, cookie, '/runs')
    assert.equal(list.status, 200)
    assert.deepEqual(Object.keys(list.data.difficulties), ['easy', 'normal', 'hard', 'brutal', 'nightmare'])
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', area: 'forest', difficulty: 'easy' },
    })
    assert.equal(created.status, 201, created.text)
    assert.equal(created.data.difficulty, 'easy')
    const bad = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', area: 'forest', difficulty: 'impossible' },
    })
    assert.equal(bad.status, 400)
    const blueprint = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', area: 'forest', blueprint: true },
    })
    assert.equal(blueprint.status, 201, blueprint.text)
    assert.equal(blueprint.data.blueprint, true)
    const journey = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'journey' },
    })
    assert.equal(journey.status, 201, journey.text)
    assert.equal(journey.data.blueprint, true)
    const badBlueprint = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'camp', blueprint: true },
    })
    assert.equal(badBlueprint.status, 400)
    assert.match(badBlueprint.text, /Rifleman/)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server creates Endless runs on the chosen world and keeps legacy aliases working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const list = await api(server.port, cookie, '/runs')
    assert.equal(list.status, 200)
    assert.deepEqual(list.data.modes, ['journey', 'endless'])
    assert.deepEqual(list.data.worlds.map(world => world.id), [
      'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
      'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end', 'greatwood', 'three-watches',
    ])
    assert.deepEqual(
      list.data.worlds.map(world => world.name),
      [
        'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
        'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end', 'greatwood', 'three-watches',
      ].map(id => content('world', id, 'name')),
    )
    assert.deepEqual(
      list.data.worlds.map(world => [world.act, world.world]),
      [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], [1, 8], [1, 9], [1, 10], [1, 11], [1, 12]],
    )
    assert.equal(list.data.worlds.find(world => world.id === 'timberwatch').blueprint, false)
    assert.equal(list.data.worlds.find(world => world.id === 'greatwood').blueprint, true)
    assert.deepEqual(list.data.worlds.find(world => world.id === 'ravine').characters, ['builder'])
    assert.deepEqual(list.data.worlds.find(world => world.id === 'timberwatch').characters, ['ranger'])
    assert.deepEqual(list.data.worlds.find(world => world.id === 'sunken-road').characters, ['builder', 'heroes'])
    assert.deepEqual(list.data.worlds.find(world => world.id === 'greatwood').characters, ['builder', 'heroes', 'ranger'])
    assert.ok(list.data.worlds.every(world => world.description?.length > 0))
    for (const world of list.data.worlds) {
      const run = await createRun(server.port, cookie, 'endless', undefined, world.id)
      assert.equal(run.mode, 'endless')
      assert.equal(run.worldId, world.id)
      assert.equal(run.area, world.area)
      assert.equal(run.depth, world.depth)
      assert.match(run.name, /^Endlos · /)
    }
    assert.equal((await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless' },
    })).status, 400)
    assert.equal((await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', area: 'missing' },
    })).status, 400)
    const chosenByWorld = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', world: 'old-foundry', name: 'By World' },
    })
    assert.equal(chosenByWorld.status, 201, chosenByWorld.text)
    assert.equal(chosenByWorld.data.worldId, 'old-foundry')
    assert.equal(chosenByWorld.data.depth, 3)
    const run = await createRun(server.port, cookie, 'endless', 'Chosen', 'ravine')
    const legacy = await createRun(server.port, cookie, 'ruins', 'Legacy')
    assert.equal(legacy.mode, 'endless')
    assert.equal(legacy.area, 'ruins')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.snapshot.mode, 'endless')
    assert.equal(tab.snapshot.area, 'ravine')
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    await waitFor(() => tab.snapshot.area === 'forest')
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'endless', world: 'rime-cut' }), 204)
    await waitFor(() => tab.snapshot.world === 'rime-cut')
    assert.equal(tab.snapshot.depth, 6)
    assert.equal(tab.snapshot.light?.location, 'rime')
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'endless', area: 'missing' }), 409)
    assert.equal(tab.snapshot.world, 'rime-cut')
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server starts Journey on the chosen world and applies world-config blueprint access', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const catalog = await api(server.port, cookie, '/catalog')
    assert.equal(catalog.status, 200)
    assert.equal(catalog.data.worlds.length, 12)
    assert.equal(catalog.data.progression.length, 13)

    const journey = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'journey', world: 'old-foundry', name: 'Foundry start' },
    })
    assert.equal(journey.status, 201, journey.text)
    assert.equal(journey.data.mode, 'journey')
    assert.equal(journey.data.worldId, 'old-foundry')
    assert.equal(journey.data.worldName, 'Die Alte Gießerei')
    assert.equal(journey.data.blueprint, true)
    tab = await connect(server.port, { cookie, run: journey.data.id })
    assert.equal(tab.snapshot.mode, 'journey')
    assert.equal(tab.snapshot.frontier, 3)
    assert.equal(tab.snapshot.area, 'ravine')
    assert.equal(tab.snapshot.discovered, 4)
    tab.close()

    const greatwood = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'journey', world: 'greatwood' },
    })
    assert.equal(greatwood.status, 201, greatwood.text)
    assert.equal(greatwood.data.worldId, 'greatwood')
    assert.equal(greatwood.data.worldName, 'Die Greatwood')
    assert.equal(greatwood.data.name, 'Reise · Die Greatwood')

    const endlessGreatwood = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', world: 'greatwood' },
    })
    assert.equal(endlessGreatwood.status, 201, endlessGreatwood.text)
    assert.equal(endlessGreatwood.data.mode, 'endless')
    assert.equal(endlessGreatwood.data.worldId, 'greatwood')
    assert.equal(endlessGreatwood.data.blueprint, true)

    const timberwatch = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', world: 'timberwatch' },
    })
    assert.equal(timberwatch.status, 201, timberwatch.text)
    assert.equal(timberwatch.data.blueprint, false)

    const rejected = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless', world: 'timberwatch', blueprint: true },
    })
    assert.equal(rejected.status, 400)
    assert.match(rejected.text, /Rifleman|Blueprint/)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects invalid and unknown Host headers without crashing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile)
    const raw = request => new Promise((resolve, reject) => {
      const socket = net.connect(server.port, '127.0.0.1', () => socket.write(request))
      let data = ''
      socket.setEncoding('utf8')
      socket.on('data', chunk => { data += chunk })
      socket.on('end', () => resolve(data))
      socket.on('error', reject)
    })
    const malformed = await raw('GET /runs HTTP/1.1\r\nHost: [\r\nConnection: close\r\n\r\n')
    assert.match(malformed, /^HTTP\/1\.1 400/)
    const unknown = await raw('GET /runs HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n')
    assert.match(unknown, /^HTTP\/1\.1 400/)
    assert.equal(server.child.exitCode, null)
    const page = await fetch('http://127.0.0.1:' + server.port + '/')
    assert.equal(page.status, 200)
    await page.text()
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server batches player commands even when simulation ticks are paused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    a = await connect(server.port, { cookie, run: run.id })
    b = await connect(server.port, { cookie, run: run.id })
    const savedGame = () => savedRun(stateFile, run.id).game
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    assert.equal(savedGame().paused, true)
    const deploy = tab => action(server.port, tab, { kind: 'deploy', type: -1 })
    assert.deepEqual(await Promise.all([deploy(a), deploy(b)]), [204, 204])
    assert.equal(savedGame().party.length, 0)
    await waitFor(() => savedGame().party.length === 2)
    for (const tab of [a, b]) {
      await waitFor(() => tab.snapshot.party.length === 2)
      assert.deepEqual(tab.snapshot.party.map(h => h.orders), [[], []])
    }
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server persists a run and its tab seats across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab1, tab2
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    assert.equal(run.name, 'Reise')
    assert.ok(Number.isFinite(run.createdAt) && Number.isFinite(run.lastPlayedAt))
    tab1 = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'journey')
    assert.equal(tab1.snapshot.run.name, 'Reise')
    assert.ok(Number.isInteger(tab1.snapshot.seed))
    assert.equal(await action(server.port, tab1, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    assert.equal(await action(server.port, tab1, { kind: 'deploy', type: -1 }), 204)
    const site = START + 25
    assert.equal(await action(server.port, tab1, { kind: 'build', i: site }), 204)

    await stopServer(server)
    tab1.close()
    const state = readState(stateFile)
    assert.equal(state.version, 4)
    assert.equal(state.runs.length, 1)
    const saved = savedRun(stateFile, run.id)
    const seed = saved.game.seed
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
    assert.equal(saved.id, run.id)
    assert.ok(saved.createdAt > 0 && saved.lastPlayedAt > 0 && saved.playedMs >= 0)
    server = await startServer(stateFile)
    tab1 = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'endless')
    assert.equal(tab1.snapshot.area, 'forest')
    assert.equal(tab1.snapshot.seed, seed)
    assert.equal(tab1.snapshot.gold, 70)
    assert.equal(tab1.snapshot.towers.length, 1)
    assert.equal(tab1.snapshot.towers[0].i, site)
    assert.ok(tab1.snapshot.party.some(p => p.player === 1 && p.type === -1))
    tab2 = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab2.seat, 2)
  } finally {
    tab1?.close()
    tab2?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server broadcasts pings to every player in the run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', 'Pings', 'forest')
    tabA = await connect(server.port, { cookie, run: run.id })
    tabB = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tabA, { kind: 'ping', a: 12.5, b: 9.5 }), 204)
    assert.equal(await action(server.port, tabA, { kind: 'ping', a: -1, b: 9 }), 409)
    await waitFor(() => tabA.snapshot.pings?.length === 1 && tabB.snapshot.pings?.length === 1)
    const ping = tabB.snapshot.pings[0]
    assert.equal(ping.player, tabA.seat)
    assert.ok(ping.a >= 12 && ping.a <= 12.5 && ping.b >= 9 && ping.b <= 9.5)
    assert.ok(ping.ttl > 0 && ping.ttl <= 100)
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server streams compact patches and full snapshots for joining tabs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tabA = await connect(server.port, { cookie, run: run.id })
    assert.equal(tabA.frames[0].patch, false)
    assert.equal(await action(server.port, tabA, { kind: 'mode', mode: 'camp' }), 204)
    await beginRun(server.port, tabA)
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: 'ranger' }), 204)
    await waitFor(() => tabA.snapshot.party.some(p => p.player === 1 && p.type === 'ranger') &&
      tabA.snapshot.camp?.bots?.length === 9)
    const beforeA = tabA.frames.length
    await waitFor(() => tabA.frames.slice(beforeA).some(frame => frame.patch), 'Expected a patch frame')
    const patches = tabA.frames.slice(beforeA).filter(frame => frame.patch)
    assert.ok(patches.some(frame => !frame.keys.includes('next') && !frame.keys.includes('towers')))
    assert.ok(patches.some(frame => frame.keys.includes('camp') && !frame.keys.includes('towers')))
    // Merged snapshots retain the fields omitted by the patches.
    assert.ok(Array.isArray(tabA.snapshot.next) && tabA.snapshot.next.length > 0)
    assert.ok(Array.isArray(tabA.snapshot.towers))
    assert.ok(tabA.snapshot.camp.bots.every(bot => !('plan' in bot) && !('input' in bot)))
    assert.ok(patches.every(frame => frame.bytes < 15000), 'camp patches stay smaller than full snapshots')

    tabB = await connect(server.port, { cookie, run: run.id })
    assert.equal(tabB.frames[0].patch, false)
    assert.ok(Array.isArray(tabB.snapshot.next) && tabB.snapshot.next.length > 0)
    const beforeB = tabB.frames.length
    await waitFor(() => tabB.frames.slice(beforeB).some(frame => frame.patch), 'Expected patches for the new tab')
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('large forest snapshots continue as patches instead of resending every tick', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'journey', world: 'greatwood', name: 'Forest patches' },
    })).data
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.frames[0].patch, false)
    assert.ok(tab.frames[0].bytes > 20000, 'forest full snapshots exceed the socket buffer threshold')
    assert.equal(await action(server.port, tab, { kind: 'startRun' }), 204)
    await waitFor(() => tab.frames.length >= 12)
    const afterJoin = tab.frames.slice(1)
    assert.ok(afterJoin.every(frame => frame.patch), 'forest updates should stay patches after the initial snapshot')
    assert.ok(afterJoin.every(frame => frame.bytes < 5000), 'forest patches stay tiny next to full snapshots')
    assert.ok(Array.isArray(tab.snapshot.next) && tab.snapshot.next.length > 10000)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server ignores stale sequenced controls but keeps unsequenced commands working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, moveTab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'camp' }), 204)
    await beginRun(server.port, tab)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: 'ranger' }), 204)
    const input = { pitch: 0, forward: 0, right: 0, fire: false, reload: false, jump: false, crouch: false, slow: false }
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: 1 }, seq: 2 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: -1 }, seq: 1 }), 204)
    await waitFor(() => tab.snapshot.party.find(p => p.player === 1)?.yaw === 1)
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: 0.5 } }), 204)
    await waitFor(() => tab.snapshot.party.find(p => p.player === 1)?.yaw === 0.5)

    const moveRun = await createRun(server.port, cookie)
    moveTab = await connect(server.port, { cookie, run: moveRun.id })
    assert.equal(await action(server.port, moveTab, { kind: 'deploy', type: -1 }), 204)
    const first = START + 10, second = START + 14
    assert.equal(await action(server.port, moveTab, { kind: 'move', i: first, seq: 2 }), 204)
    const width = moveTab.snapshot.width
    await waitFor(() => moveTab.snapshot.party.find(p => p.player === 1)?.destination)
    assert.deepEqual(moveTab.snapshot.party.find(p => p.player === 1).destination, [x(first, width), y(first, width)])
    assert.equal(await action(server.port, moveTab, { kind: 'move', i: second, seq: 1 }), 204)
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.deepEqual(moveTab.snapshot.party.find(p => p.player === 1).destination, [x(first, width), y(first, width)])
  } finally {
    tab?.close()
    moveTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server lists players with names, roles and presence in run rosters', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', 'Roster', 'ruins')
    assert.equal(run.world, 1)
    assert.deepEqual(run.roster, [])
    tabA = await connect(server.port, { cookie, run: run.id, name: '  Alice   Smith  ' })
    tabB = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    let roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.deepEqual(roster.map(p => [p.seat, p.name, p.online, p.role, p.deployed, p.kind]), [
      [1, 'Alice Smith', true, 'Watching', false, null],
      [2, 'Bob', true, 'Watching', false, null],
    ])
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tabB, { kind: 'deploy', type: 0 }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.deepEqual(roster.map(p => [p.seat, p.name, p.online, p.role, p.level, p.deployed, p.kind]), [
      [1, 'Alice Smith', true, 'Builder', null, true, 'crew'],
      [2, 'Bob', true, 'Rowan', 1, true, 'warden'],
    ])
    assert.equal(roster[1].color, heroStats({ type: 0 }).color)
    assert.equal(roster[0].world, 1)
    assert.equal(roster[0].dead, false)
    assert.equal(roster[0].respawn, 0)
    assert.deepEqual(roster[0].slots, { used: 0, cap: 10 })
    assert.equal(roster[0].inventory, null)
    assert.deepEqual(roster[1].slots, { used: 0, cap: 10 })
    assert.deepEqual(roster[1].inventory, [1, null, null, null])
    assert.deepEqual(roster[0].stats, { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 })
    assert.equal(await action(server.port, tabA, { kind: 'redeploy' }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.equal(roster[0].dead, true)
    assert.equal(roster[0].respawn, 0)
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.equal(roster[0].dead, false)
    tabB.close()
    let away
    for (let n = 0; n < 100; n++) {
      roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
      away = roster.find(p => p.seat === 2)
      if (away && !away.online) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(away.name, 'Bob')
    assert.equal(away.online, false)
    assert.equal(away.role, 'Rowan')
    await stopServer(server)
    tabA.close()
    server = await startServer(stateFile)
    const restored = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    const alice = restored.roster.find(p => p.seat === 1)
    assert.equal(alice.name, 'Alice Smith')
    assert.equal(alice.online, false)
    assert.equal(alice.role, 'Builder')
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server records who created a run and who last played it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabAlice, tabBob
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'endless', area: 'forest', name: 'History', player: '  Alice   Smith  ' },
    })
    assert.equal(created.status, 201, created.text)
    assert.equal(created.data.createdBy, 'Alice Smith')
    assert.equal(created.data.lastPlayedBy, '')
    const run = created.data
    tabAlice = await connect(server.port, { cookie, run: run.id, name: 'Alice Smith' })
    assert.equal(await action(server.port, tabAlice, { kind: 'deploy', type: -1 }), 204)
    tabBob = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(await action(server.port, tabBob, { kind: 'deploy', type: -1 }), 204)
    let info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.createdBy, 'Alice Smith')
    assert.equal(info.lastPlayedBy, 'Bob')
    assert.equal(await action(server.port, tabAlice, { kind: 'build', i: START + 25 }), 204)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.lastPlayedBy, 'Alice Smith')
    assert.equal(await action(server.port, tabBob, { kind: 'camera', x: 1, y: 1 }), 204)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.lastPlayedBy, 'Alice Smith')
    await stopServer(server)
    tabAlice.close()
    tabBob.close()
    server = await startServer(stateFile)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.createdBy, 'Alice Smith')
    assert.equal(info.lastPlayedBy, 'Alice Smith')
  } finally {
    tabAlice?.close()
    tabBob?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps runs independent and supports listing, renaming and deleting', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run1 = await createRun(server.port, cookie, 'journey')
    const run2 = await createRun(server.port, cookie, 'endless', undefined, 'forest')
    const run3 = await createRun(server.port, cookie, 'journey')
    assert.equal(run1.name, 'Reise')
    assert.equal(run3.name, 'Reise 2')
    assert.equal(run2.name, 'Endlos · Mosswood-Pass')
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 3)
    for (const run of listed) {
      assert.ok(run.id && run.name && run.mode)
      assert.ok(Number.isFinite(run.createdAt) && Number.isFinite(run.lastPlayedAt))
      assert.ok(Number.isFinite(run.playedMs))
      assert.equal(run.players, 0)
    }

    tabA = await connect(server.port, { cookie, run: run1.id })
    tabB = await connect(server.port, { cookie, run: run2.id })
    assert.equal(tabA.seat, 1)
    assert.equal(tabB.seat, 1)
    assert.equal(tabA.snapshot.mode, 'journey')
    assert.equal(tabB.snapshot.mode, 'endless')
    assert.equal(tabB.snapshot.area, 'forest')
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tabB, { kind: 'deploy', type: -1 }), 204)
    const running = await listRuns(server.port, cookie)
    assert.equal(running.find(run => run.id === run1.id).players, 1)
    assert.equal(running.find(run => run.id === run2.id).players, 1)
    assert.equal(running.find(run => run.id === run3.id).players, 0)
    await waitFor(() => savedRun(stateFile, run2.id).game.party.some(p => p.player === 1))
    assert.equal(savedRun(stateFile, run1.id).game.towers.length, 0)

    const renamed = await api(server.port, cookie, '/runs/' + run2.id, {
      method: 'PATCH', body: { name: 'Night shift' },
    })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.data.name, 'Night shift')
    assert.equal(savedRun(stateFile, run2.id).name, 'Night shift')
    assert.equal((await api(server.port, cookie, '/runs/' + run2.id, {
      method: 'PATCH', body: { name: '   ' },
    })).status, 400)

    const deleted = await api(server.port, cookie, '/runs/' + run1.id, { method: 'DELETE' })
    assert.equal(deleted.status, 204)
    const gone = await new Promise(resolve => {
      const req = http.get({
        host: '127.0.0.1', port: server.port, path: '/events?run=' + run1.id,
        headers: { Cookie: cookie },
      }, res => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', () => resolve('error'))
    })
    assert.equal(gone, 404)
    assert.deepEqual((await listRuns(server.port, cookie)).map(run => run.id).sort(), [run2.id, run3.id].sort())
    assert.equal((await api(server.port, cookie, '/runs/' + run1.id, { method: 'DELETE' })).status, 404)
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server persists multiple runs independently across restarts and migrates format 3 with a backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const alpha = await createRun(server.port, cookie, 'journey', 'Alpha')
    const beta = await createRun(server.port, cookie, 'endless', 'Beta', 'forest')
    tabA = await connect(server.port, { cookie, run: alpha.id })
    assert.equal(await action(server.port, tabA, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    tabB = await connect(server.port, { cookie, run: beta.id })
    assert.equal(await action(server.port, tabB, { kind: 'deploy', type: -1 }), 204)
    const site = START + 25
    assert.equal(await action(server.port, tabB, { kind: 'build', i: site }), 204)
    await stopServer(server)
    tabA.close()
    tabB.close()

    server = await startServer(stateFile)
    const persisted = await listRuns(server.port, cookie)
    assert.deepEqual(persisted.map(run => run.name).sort(), ['Alpha', 'Beta'])
    tabA = await connect(server.port, { cookie, run: alpha.id })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
    assert.equal(tabA.snapshot.towers.length, 0)
    tabB = await connect(server.port, { cookie, run: beta.id })
    assert.equal(tabB.snapshot.mode, 'endless')
    assert.equal(tabB.snapshot.area, 'forest')
    assert.equal(tabB.snapshot.towers.length, 1)
    assert.equal(tabB.snapshot.towers[0].i, site)
    tabA.close()
    tabB.close()
    await stopServer(server)

    // Convert the file to the predecessor single-run format and verify migration.
    const predecessor = predecessorState(savedRun(stateFile, alpha.id))
    const raw = JSON.stringify(predecessor, null, 2) + '\n'
    const backupFile = predecessorBackup(stateFile)
    writeFileSync(stateFile, raw)
    server = await startServer(stateFile)
    const migrated = await listRuns(server.port, cookie)
    assert.equal(migrated.length, 1)
    assert.equal(migrated[0].mode, 'endless')
    assert.equal(migrated[0].area, 'forest')
    assert.equal(migrated[0].name, 'Endlos · Mosswood-Pass')
    assert.equal(readFileSync(backupFile, 'utf8'), raw, 'migration preserves the original bytes')
    const converted = readState(stateFile)
    assert.equal(converted.version, 4)
    assert.equal(converted.runs.length, 1)
    assert.deepEqual(converted.messages, [])
    assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('.bak')), ['world.json.v3.bak'])
    tabA = await connect(server.port, { cookie, run: migrated[0].id })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
    tabA.close()
    await stopServer(server)

    // A second restart loads the current format directly without rewriting or reconverting it.
    const currentBytes = readFileSync(stateFile)
    const backupBytes = readFileSync(backupFile)
    server = await startServer(stateFile)
    const again = await listRuns(server.port, cookie)
    assert.equal(again.length, 1)
    assert.equal(again[0].id, migrated[0].id)
    assert.equal(readFileSync(backupFile).equals(backupBytes), true, 'backup stays untouched')
    assert.equal(readFileSync(stateFile).equals(currentBytes), true, 'current file loads without rewriting')
    tabA = await connect(server.port, { cookie, run: migrated[0].id, seat: 1 })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server loads active and stopped current runs with bots, chat and Endless directly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, activeTab, stoppedTab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const active = await createRun(server.port, cookie, 'endless', 'Running', 'forest')
    const stopped = await createRun(server.port, cookie, 'journey', 'Waiting')
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(await action(server.port, activeTab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, activeTab, { kind: 'addBot' }), 204)
    assert.equal((await api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'chat', player: 'Alice', text: 'Hello after restart' },
    })).status, 204)
    await beginRun(server.port, activeTab)
    assert.equal(activeTab.snapshot.run.active, true)
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)

    stoppedTab = await connect(server.port, { cookie, run: stopped.id, seat: 1, name: 'Bob' })
    assert.equal(await action(server.port, stoppedTab, { kind: 'deploy', type: -1 }), 204)
    await beginRun(server.port, stoppedTab)
    stoppedTab.close()
    await waitFor(() => savedRun(stateFile, stopped.id)?.active === false)
    await stopServer(server)
    activeTab.close()

    const raw = readFileSync(stateFile)
    const saved = JSON.parse(raw.toString('utf8'))
    assert.equal(saved.version, 4)
    assert.equal(saved.runs.length, 2)
    const savedActive = saved.runs.find(run => run.id === active.id)
    const savedStopped = saved.runs.find(run => run.id === stopped.id)
    assert.equal(savedActive.active, true)
    assert.deepEqual(savedActive.bots, [2])
    assert.equal(savedActive.game.mode, 'endless')
    assert.equal(savedActive.game.area, 'forest')
    assert.equal(savedStopped.active, false)
    assert.equal(savedStopped.started, true)
    assert.ok(saved.messages.some(m => m.kind === 'chat' && m.player === 'Alice' && m.text === 'Hello after restart'))

    server = await startServer(stateFile)
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 2)
    assert.equal(listed.find(run => run.id === active.id).active, true)
    assert.equal(listed.find(run => run.id === stopped.id).active, false)
    assert.equal(readFileSync(stateFile).equals(raw), true, 'current format loads without rewriting')
    const history = await readHistory(server.port, cookie)
    assert.ok(history.some(m => m.kind === 'chat' && m.text === 'Hello after restart'))
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(activeTab.snapshot.mode, 'endless')
    assert.equal(activeTab.snapshot.area, 'forest')
    assert.equal(activeTab.snapshot.run.active, true)
    assert.ok(activeTab.snapshot.party.some(p => p.player === 1))
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
    stoppedTab = await connect(server.port, { cookie, run: stopped.id, seat: 1, name: 'Bob' })
    assert.equal(stoppedTab.snapshot.run.active, false)
    assert.equal(stoppedTab.snapshot.run.started, true)
    assert.ok(stoppedTab.snapshot.party.some(p => p.player === 1))
    await stopServer(server)
    activeTab.close()
    stoppedTab.close()

    server = await startServer(stateFile)
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(activeTab.snapshot.mode, 'endless')
    assert.ok(activeTab.snapshot.party.some(p => p.player === 1))
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
    assert.ok(readState(stateFile).messages.some(m => m.kind === 'chat' && m.text === 'Hello after restart'))
  } finally {
    activeTab?.close()
    stoppedTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server migrates a format 3 checkpoint and retries after conversion', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey', 'Retry')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const saved = savedRun(stateFile, run.id)
    saved.game.phase = 'lost'
    const predecessor = predecessorState(saved)
    const raw = JSON.stringify(predecessor) + '\n'
    writeFileSync(stateFile, raw)

    server = await startServer(stateFile)
    const migrated = await listRuns(server.port, cookie)
    assert.equal(migrated.length, 1)
    assert.equal(migrated[0].mode, 'journey')
    assert.equal(migrated[0].phase, 'lost')
    assert.equal(readFileSync(predecessorBackup(stateFile), 'utf8'), raw)
    tab = await connect(server.port, { cookie, run: migrated[0].id, seat: 1 })
    assert.equal(await action(server.port, tab, { kind: 'reset' }), 204)
    await waitFor(() => tab.snapshot.phase !== 'lost')
    assert.ok(tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects older, future and partially unconvertible state files without changing them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  try {
    const branch = snapshotState(fresh('journey', 1, 42, 'normal', undefined, 'greatwood'))
    const badBranch = (game, checkpoint) => JSON.stringify({ version: 3, game, checkpoint })
    const cases = [
      ['missing battlefield', badBranch({ ...branch.game, greatwood: null }), /invalid/],
      ['future branch', badBranch({ ...branch.game, branchVersion: 3 }), /invalid/],
      ['future checkpoint', badBranch(branch.game, { ...branch.checkpoint, branchVersion: 3 }), /invalid/],
      ['wrong checkpoint', badBranch(branch.game, snapshotState(fresh()).game), /invalid/],
      ['older version', JSON.stringify({ version: 2, catalog: 'old', serial: 0, game: {}, checkpoint: null }), /unsupported older format version 2/],
      ['future version', JSON.stringify({ version: 5, runs: [], messages: [] }), /future format version 5/],
      ['missing version', JSON.stringify({ runs: [], messages: [] }), /missing format version/],
      ['missing runs', JSON.stringify({ version: 4, messages: [] }), /no runs list/],
    ]
    for (const [, raw, pattern] of cases) {
      writeFileSync(stateFile, raw)
      await expectStartupRejected(stateFile, pattern)
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(predecessorBackup(stateFile)), false)
    }

    rmSync(stateFile, { force: true })
    let source
    {
      let server = await startServer(stateFile)
      const { cookie } = await login(server.port)
      const run = await createRun(server.port, cookie, 'journey')
      const tab = await connect(server.port, { cookie, run: run.id })
      await action(server.port, tab, { kind: 'deploy', type: -1 })
      await stopServer(server)
      tab.close()
      source = savedRun(stateFile, run.id)
    }
    const badRun = JSON.parse(JSON.stringify({ version: 4, runs: [{ ...source, id: 'bad-run' }], messages: [] }))
    badRun.runs[0].game.party = [null]
    badRun.runs.push({ ...JSON.parse(JSON.stringify(source)), id: 'good-run' })
    let raw = JSON.stringify(badRun, null, 2)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Saved run 1 \(bad-run\).*invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)

    const badCheckpoint = JSON.parse(JSON.stringify({
      version: 3, catalog: source.catalog, serial: source.serial,
      game: source.game, checkpoint: { ...source.game, party: [null] },
    }))
    raw = JSON.stringify(badCheckpoint)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Format 3 saved world is invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)

    const duplicate = JSON.parse(JSON.stringify({ version: 4, runs: [source, source], messages: [] }))
    raw = JSON.stringify(duplicate)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /duplicates another run id/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server validates parked branch games and checkpoints inside a current run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    const camp = reach(10, 7)
    camp.gates = { west: { scouted: true, visited: true }, east: { scouted: true } }
    camp.cleared = true
    camp.phase = 'plan'
    camp.area = 'camp'
    camp.depth = 5
    camp.light.location = 'timberwatch'
    assert.equal(simAct(camp, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
    assert.equal(simAct(camp, { kind: 'departGreatwood' }, undefined, 1), undefined)
    assert.equal(simAct(camp, { kind: 'returnCamp' }, undefined, 1), undefined)
    assert.ok(camp.greatwood.parked.game)
    assert.ok(camp.greatwood.parked.checkpoint)
    const now = Date.now()
    const run = {
      id: 'nested-branch', name: 'Nested branch', createdAt: now, lastPlayedAt: now, playedMs: 0,
      catalog: 'old-catalog', serial: 1, active: false, started: true, bots: [], names: {}, skins: {},
      ...JSON.parse(JSON.stringify(snapshotState(camp))),
    }
    const raw = JSON.stringify({ version: 4, runs: [run], messages: [] })
    writeFileSync(stateFile, raw)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 1)
    assert.equal(listed[0].id, 'nested-branch')
    await stopServer(server)
    server = null

    const broken = JSON.parse(readFileSync(stateFile, 'utf8'))
    broken.runs[0].game.greatwood.parked.checkpoint.party = [null]
    const brokenRaw = JSON.stringify(broken)
    writeFileSync(stateFile, brokenRaw)
    await expectStartupRejected(stateFile, /greatwood\.parked.*invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), brokenRaw)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server preserves state on failed writes and refuses to replace a rejected migration', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey', 'Safe')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const before = readFileSync(stateFile)

    chmodSync(dir, 0o555)
    try {
      server = await startServer(stateFile)
      const newTab = await connect(server.port, { cookie, run: run.id, seat: 1 })
      assert.equal(newTab.snapshot.run.name, 'Safe')
      await action(server.port, newTab, { kind: 'deploy', type: -1 })
      await new Promise(resolve => setTimeout(resolve, 50))
      assert.equal(readFileSync(stateFile).equals(before), true, 'failed autosave leaves the file intact')
      newTab.close()
      await stopServer(server)
      server = null
      assert.equal(readFileSync(stateFile).equals(before), true)
    } finally {
      chmodSync(dir, 0o755)
    }

    const predecessor = predecessorState(savedRun(stateFile, run.id))
    const raw = JSON.stringify(predecessor) + '\n'
    writeFileSync(stateFile, raw)
    chmodSync(dir, 0o555)
    try {
      await expectStartupRejected(stateFile, /EACCES|permission denied|Could not|backup/i)
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(predecessorBackup(stateFile)), false)
      assert.equal(readdirSync(dir).some(name => name.endsWith('.tmp') || name.endsWith('.bak')), false)
    } finally {
      chmodSync(dir, 0o755)
    }
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server restores runs saved under any earlier catalog', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', undefined, 'forest')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'build', i: START + 25 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).catalog = 'catalog-from-an-older-version'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startServer(stateFile)
    assert.equal((await listRuns(server.port, cookie)).length, 1)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === -1))
    assert.equal(tab.snapshot.towers.length, 1)
    assert.equal(tab.snapshot.towers[0].i, START + 25)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server simulates a run only while at least one player is connected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '60000', BRAMBLEWATCH_RELEASE_MS: '60000' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    const { cookie } = await login(server.port)
    const active = await createRun(server.port, cookie, 'endless', 'Active', 'forest')
    const idle = await createRun(server.port, cookie, 'endless', 'Idle', 'forest')
    tab = await connect(server.port, { cookie, run: active.id })
    const initialCountdown = tab.snapshot.countdown
    assert.equal(tab.snapshot.party.length, 0)
    assert.equal(await action(server.port, tab, { kind: 'startRun' }), 204)
    await waitFor(() => savedRun(stateFile, active.id).game.countdown < initialCountdown)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.ok(savedRun(stateFile, active.id).playedMs > 0)
    assert.equal(savedRun(stateFile, idle.id).game.countdown, initialCountdown)
    assert.equal(savedRun(stateFile, idle.id).playedMs, 0)
    const activeInfo = (await listRuns(server.port, cookie)).find(run => run.id === active.id)
    assert.equal(activeInfo.players, 1)
    assert.ok(activeInfo.playedMs > 0)

    tab.close()
    await new Promise(resolve => setTimeout(resolve, 120))
    const stoppedCountdown = savedRun(stateFile, active.id).game.countdown
    const stoppedPlayed = savedRun(stateFile, active.id).playedMs
    await new Promise(resolve => setTimeout(resolve, 220))
    assert.equal(savedRun(stateFile, active.id).game.countdown, stoppedCountdown)
    assert.equal(savedRun(stateFile, active.id).playedMs, stoppedPlayed)
    tab = await connect(server.port, { cookie, run: active.id, seat: 1 })
    assert.equal(tab.snapshot.run.active, false)
    await waitFor(() => savedRun(stateFile, active.id).game.countdown === stoppedCountdown)
    await beginRun(server.port, tab)
    await waitFor(() => savedRun(stateFile, active.id).game.countdown < stoppedCountdown)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('waiting room gates starting on ready and exposes open AI slots', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', 'Ready room', 'forest')
    assert.equal(run.active, false)
    assert.equal(run.started, false)
    assert.equal(run.players, 0)
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(a.snapshot.run.active, false)
    await waitFor(() => a.snapshot.run.roster.length === 2)
    assert.deepEqual(a.snapshot.run.roster.map(p => [p.seat, p.name, p.online, p.bot, p.ready, p.waiting]), [
      [1, 'Alice', true, false, true, false],
      [2, 'Bob', true, false, true, false],
    ])
    assert.equal(await action(server.port, a, { kind: 'ready', ready: false }), 204)
    await waitFor(() => a.snapshot.run.roster[0].ready === false)
    assert.equal(await action(server.port, b, { kind: 'startRun' }), 409)
    assert.equal(await action(server.port, a, { kind: 'addBot', target: 1 }), 409)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.run.roster.some(p => p.seat === 3 && p.bot))
    assert.equal(await action(server.port, a, { kind: 'startRun' }), 409)
    assert.equal(await action(server.port, a, { kind: 'ready', ready: true }), 204)
    await waitFor(() => a.snapshot.run.roster[0].ready === true)
    await beginRun(server.port, a)
    assert.equal(b.snapshot.run.active, true)
    assert.equal(b.snapshot.run.started, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('continue opens a room with waiting humans and lets AI fill their seats', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', 'Continue room', 'forest')
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Timon' })
    assert.equal(await action(server.port, a, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, b, { kind: 'deploy', type: -1 }), 204)
    await beginRun(server.port, a)
    a.close()
    b.close()
    await waitFor(() => savedRun(stateFile, run.id)?.active === false)
    const stopped = (await listRuns(server.port, cookie)).find(item => item.id === run.id)
    assert.equal(stopped.players, 0)
    assert.equal(stopped.active, false)

    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(a.snapshot.run.active, false)
    assert.equal(a.snapshot.run.started, true)
    const waiting = a.snapshot.run.roster.find(p => p.seat === 2)
    assert.equal(waiting.name, 'Timon')
    assert.equal(waiting.online, false)
    assert.equal(waiting.waiting, true)
    assert.equal(waiting.role, 'Builder')
    assert.equal(await action(server.port, a, { kind: 'addBot', target: 2 }), 204)
    await waitFor(() => {
      const ai = a.snapshot.run.roster.find(p => p.seat === 2)
      return ai?.bot && ai.role === 'Builder' && ai.name === 'AI 2'
    })
    assert.ok(!a.snapshot.run.roster.some(p => p.waiting))

    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Timon' })
    assert.notEqual(b.seat, 2)
    await waitFor(() => a.snapshot.run.roster.some(p => p.seat === b.seat && p.name === 'Timon' && p.online))
    await beginRun(server.port, a)
    assert.equal(a.snapshot.run.active, true)
    assert.equal(a.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a live run survives deployment and resumes ticking when its tab reconnects', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', 'Resume room', 'forest')
    assert.equal(run.started, false)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.snapshot.run.started, false)
    await beginRun(server.port, tab)
    assert.equal(tab.snapshot.run.started, true)
    await stopServer(server)
    tab.close()
    assert.equal(savedRun(stateFile, run.id).started, true)
    const saved = savedRun(stateFile, run.id)
    server = await startServer(stateFile)
    const stale = await fetch('http://127.0.0.1:' + server.port + '/events?v=old&run=' + run.id + '&seat=1', {
      headers: { Cookie: cookie }, signal: AbortSignal.timeout(2000),
    })
    assert.match(await stale.text(), /event: reload/)
    const [idle] = await listRuns(server.port, cookie)
    assert.equal(idle.players, 0)
    assert.equal(idle.playedMs, saved.playedMs)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(tab.snapshot.run.active, true)
    assert.equal(tab.snapshot.run.started, true)
    assert.equal(tab.seat, 1)
    const played = tab.snapshot.run.playedMs
    await waitFor(() => tab.snapshot.run.playedMs > played)
  } finally {
    tab?.close()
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
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.seat, 1)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await waitFor(() => savedRun(stateFile, run.id).game.party.some(p => p.player === 1 && p.type === -1))

    tab.close()
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === -1))
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 21 }), 204)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server retreats an idle character before freeing it after the grace periods', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, keeper
  const savedHero = (runId) => savedRun(stateFile, runId).game.party.find(p => p.player === 1)
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '1000' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    keeper = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
    tab.close()
    await waitFor(() => savedHero(run.id)?.destination)
    await waitFor(() => savedHero(run.id) && !savedHero(run.id).destination)
    const retreated = savedHero(run.id)
    assert.equal(retreated.hp, heroStats(retreated).hp)
    assert.deepEqual(retreated.orders, [])
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))

    tab.close()
    await waitFor(() => !savedHero(run.id))
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(!tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    keeper?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server frees building slots after combat sales across disconnects and restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, keeper
  const idleEnv = { BRAMBLEWATCH_RETREAT_MS: '50', BRAMBLEWATCH_RELEASE_MS: '100' }
  try {
    server = await startServer(stateFile, idleEnv)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'endless', area: 'ruins' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    const pad = START + 22 + 2 * W
    assert.equal(await action(server.port, tab, { kind: 'build', i: pad }), 204)

    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).game.phase = 'play'
    state.runs.find(item => item.id === run.id).game.countdown = 0
    writeFileSync(stateFile, JSON.stringify(state))
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    keeper = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab)
    assert.equal(tab.seat, 1)
    assert.equal(await action(server.port, tab, { kind: 'sell', i: pad }), 204)
    await waitFor(() => savedRun(stateFile, run.id).game.towers.length === 0)

    tab.close()
    await waitFor(() => savedRun(stateFile, run.id).game.party.length === 0)
    await stopServer(server)
    keeper.close()
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.party.length, 0)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'build', i: pad }), 204)
    await waitFor(() => savedRun(stateFile, run.id).game.towers.length === 1)
    const afterRestart = savedRun(stateFile, run.id).game
    assert.equal(afterRestart.towers.length, 1)
    assert.equal(afterRestart.towers[0].owner, 1)
    assert.equal(afterRestart.placements, undefined)
    assert.equal(afterRestart.party.find(p => p.player === 1).used, undefined)
  } finally {
    tab?.close()
    keeper?.close()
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
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'camp' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: 'ranger' }), 204)
    assert.equal(await action(server.port, tab, {
      kind: 'campInput',
      input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false },
    }), 204)
    await stopServer(server)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.mode, 'camp')
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === 'ranger'))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server restores parked characters into the waiting room until someone starts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '300' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    const savedParty = () => savedRun(stateFile, run.id).game.party.find(p => p.player === 1)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Timon' })
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
    await stopServer(server)
    assert.ok(savedParty()?.destination)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.seat, 2)
    assert.equal(tab.snapshot.run.active, false)
    const waiting = tab.snapshot.run.roster.find(p => p.seat === 1)
    assert.equal(waiting.name, 'Timon')
    assert.equal(waiting.online, false)
    assert.equal(waiting.waiting, true)
    assert.equal(waiting.role, 'Builder')
    assert.equal(waiting.deployed, true)
    await new Promise(resolve => setTimeout(resolve, 450))
    assert.ok(savedParty(), 'characters stay parked while the run waits in its room')
    assert.equal(await action(server.port, tab, { kind: 'startRun' }), 204)
    await waitFor(() => !savedParty())
    tab.close()
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.snapshot.run.active, false)
    assert.ok(!tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects structurally invalid saved runs without overwriting state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    await action(server.port, tab, { kind: 'deploy', type: -1 })
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    const saved = state.runs.find(item => item.id === run.id)
    saved.game.party = [null]
    saved.game.towers = [null]
    const raw = JSON.stringify(state, null, 2)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Saved run 1 .*invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('replay restores the checkpoint and shares the edited catalog with new connections across runs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  copyProject(dir)
  const stateFile = join(dir, 'world.json')
  let server, tab, freshTab, otherTab
  try {
    server = await startServer(stateFile, {}, dir)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    const saved = state.runs.find(item => item.id === run.id)
    const seed = saved.game.seed
    saved.game.phase = 'lost'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startServer(stateFile, {}, dir)
    tab = await connect(server.port, { cookie, run: run.id })
    const other = await createRun(server.port, cookie, 'endless', undefined, 'forest')
    const wavePath = join(dir, 'config', 'wave.json')
    const wave = JSON.parse(readFileSync(wavePath, 'utf8'))
    wave.gold = tab.catalog.wave.gold + 1
    writeFileSync(wavePath, JSON.stringify(wave))
    assert.equal(await action(server.port, tab, { kind: 'reset' }), 204)
    await waitFor(() => tab.catalog.wave.gold === wave.gold, 'Replay did not update the connected player')
    otherTab = await connect(server.port, { cookie, run: other.id })
    assert.equal(otherTab.catalog.wave.gold, wave.gold)
    freshTab = await connect(server.port, { cookie, run: run.id })
    assert.equal(freshTab.catalog.wave.gold, wave.gold)
    const hash = createHash('sha256').update(JSON.stringify(freshTab.catalog)).digest('hex')
    assert.notEqual(hash, saved.catalog)
    assert.equal(savedRun(stateFile, run.id).catalog, hash)
    assert.equal(freshTab.snapshot.phase, 'plan')
    assert.equal(freshTab.snapshot.frontier, 1)
    assert.equal(freshTab.snapshot.seed, seed)
  } finally {
    tab?.close()
    freshTab?.close()
    otherTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps previous rules when replay rejects an edited catalog', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  copyProject(dir)
  const stateFile = join(dir, 'world.json')
  let server, tab, freshTab
  try {
    server = await startServer(stateFile, {}, dir)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).game.phase = 'lost'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startServer(stateFile, {}, dir)
    tab = await connect(server.port, { cookie, run: run.id })
    writeFileSync(join(dir, 'config', 'wave.json'), '{broken')
    assert.equal(await action(server.port, tab, { kind: 'reset' }), 204)
    freshTab = await connect(server.port, { cookie, run: run.id })
    assert.equal(freshTab.catalog.wave.gold, 80)
    assert.equal(freshTab.snapshot.phase, 'plan')
    assert.equal(freshTab.snapshot.frontier, 1)
  } finally {
    tab?.close()
    freshTab?.close()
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
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    const page = await fetch('http://127.0.0.1:' + server.port + '/', { headers: { Cookie: cookie } })
    assert.equal(page.headers.get('cache-control'), 'no-store')
    const html = await page.text()
    const match = html.match(/src="\/client\.js\?v=([a-z0-9]+)"/)
    assert.ok(match)
    assert.ok(html.includes('"/world.js":"/world.js?v=' + match[1] + '"'))
    const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1])
    assert.ok(styles.includes('/style.css?v=' + match[1]))
    assert.ok(styles.some(path => path.startsWith('/styles/')))
    for (const path of styles) {
      assert.ok(path.endsWith('?v=' + match[1]), path)
      const sheet = await fetch(new URL(path, page.url), { headers: { Cookie: cookie } })
      assert.equal(sheet.status, 200, path)
      assert.equal(sheet.headers.get('content-type'), 'text/css')
      assert.ok((await sheet.text()).trim(), path)
    }
    const asset = await fetch('http://127.0.0.1:' + server.port + '/world.js?v=' + match[1], {
      headers: { Cookie: cookie },
    })
    assert.equal(asset.status, 200)
    assert.equal(asset.headers.get('cache-control'), 'no-store')
    await asset.text()
    const image = await fetch('http://127.0.0.1:' + server.port + '/styles/armory.svg?v=' + match[1], {
      headers: { Cookie: cookie },
    })
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('cache-control'), 'no-store')
    assert.equal(image.headers.get('content-type'), 'image/svg+xml')
    const svg = await image.text()
    assert.match(svg, /^<svg/)
    const cue = await fetch('http://127.0.0.1:' + server.port + '/audio/sfx/peg-a.mp3?v=' + match[1], {
      headers: { Cookie: cookie },
    })
    assert.equal(cue.status, 200)
    assert.equal(cue.headers.get('cache-control'), 'no-store')
    assert.equal(cue.headers.get('content-type'), 'audio/mpeg')
    const bytes = Buffer.from(await cue.arrayBuffer())
    assert.ok(bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33 ||
      bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0, 'surviving MP3 fixture looks like MP3')

    const event = await new Promise((resolve, reject) => {
      const req = http.get({
        host: '127.0.0.1',
        port: server.port,
        path: '/events?v=stale&run=' + run.id,
        headers: { Cookie: cookie },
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
    assert.doesNotMatch(event, /event: seat/)
    assert.equal(savedRun(stateFile, run.id).serial, 0)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server serves browser modules added after startup without a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    copyProject(dir)
    server = await startServer(stateFile, {}, ['--auth'], dir)
    const { cookie } = await login(server.port)
    const before = await fetch('http://127.0.0.1:' + server.port + '/', { headers: { Cookie: cookie } })
    assert.equal(before.status, 200)
    const beforeHtml = await before.text()
    const beforeVersion = beforeHtml.match(/src="\/client\.js\?v=([a-z0-9]+)"/)?.[1]
    assert.ok(beforeVersion)

    writeFileSync(join(dir, 'public', 'new-module.js'), 'export const answer = 42\n')
    const added = await fetch('http://127.0.0.1:' + server.port + '/new-module.js', {
      headers: { Cookie: cookie },
    })
    assert.equal(added.status, 200)
    assert.equal(added.headers.get('content-type'), 'text/javascript')
    assert.equal(await added.text(), 'export const answer = 42\n')

    const after = await fetch('http://127.0.0.1:' + server.port + '/', { headers: { Cookie: cookie } })
    const afterHtml = await after.text()
    const afterVersion = afterHtml.match(/src="\/client\.js\?v=([a-z0-9]+)"/)?.[1]
    assert.ok(afterVersion)
    assert.notEqual(afterVersion, beforeVersion)
    assert.ok(afterHtml.includes('"/new-module.js":"/new-module.js?v=' + afterVersion + '"'))
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects corrupt saved files without overwriting them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  try {
    writeFileSync(stateFile, '{broken')
    await expectStartupRejected(stateFile, /corrupt: invalid JSON/)
    assert.equal(readFileSync(stateFile, 'utf8'), '{broken')
    assert.equal(existsSync(predecessorBackup(stateFile)), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('global history streams chat, run notices and validated skill info across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  const streams = []
  async function subscribe(cookie) {
    const response = await fetch('http://127.0.0.1:' + server.port + '/messages', { headers: { Cookie: cookie } })
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    streams.push(reader)
    let buffer = ''
    return async () => {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read()
        assert.ok(!done)
        buffer += value
      }
      const end = buffer.indexOf('\n\n')
      const data = buffer.slice(0, end).split('data: ')[1]
      buffer = buffer.slice(end + 2)
      return JSON.parse(data)
    }
  }
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    assert.equal((await api(server.port, '', '/messages')).status, 401)
    const lobby = await subscribe(cookie)
    assert.deepEqual(await lobby(), [])
    const run = await createRun(server.port, cookie, 'endless', 'Pines', 'ruins')
    const notice = await lobby()
    assert.equal(notice.kind, 'system')
    assert.match(notice.text, /Pines/)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    const playing = await subscribe(cookie)
    assert.deepEqual(await playing(), [notice])
    const post = text => api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'system', player: ' Alice ', text },
    })
    for (const text of ['  ', 'a'.repeat(281), null]) assert.equal((await post(text)).status, 400)
    assert.equal((await post(' Hi\n  Bob! ')).status, 204)
    const message = await lobby()
    assert.equal(message.kind, 'chat')
    assert.equal(message.player, 'Alice')
    assert.equal(message.text, 'Hi Bob!')
    assert.deepEqual(await playing(), message)
    const ping = { kind: 'skillInfo', slot: 0 }
    assert.equal(await action(server.port, tab, ping), 409)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: 0 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'learn', slot: 0 }), 204)
    assert.equal(await action(server.port, tab, ping), 204)
    const info = await lobby()
    assert.equal(info.kind, 'info')
    assert.equal(info.player, 'Bob')
    assert.match(info.text, /^Q .* ready .*Pines/)
    assert.equal(await action(server.port, tab, { kind: 'start' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'cast', i: START + 26, slot: 0 }), 204)
    assert.equal(await action(server.port, tab, ping), 204)
    const cooldown = await lobby()
    assert.match(cooldown.text, /ready in [1-4]s/)
    tab.close()
    await stopServer(server)
    server = await startServer(stateFile)
    const restored = await subscribe((await login(server.port)).cookie)
    assert.deepEqual(await restored(), [notice, message, info, cooldown])
  } finally {
    tab?.close()
    for (const reader of streams) reader.cancel().catch(() => {})
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('global chat announces named readers joining and leaving once per nickname', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const awayMs = 400
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  let server
  const streams = []
  async function subscribe(name) {
    const query = name ? '?name=' + encodeURIComponent(name) : ''
    const response = await fetch('http://127.0.0.1:' + server.port + '/messages' + query, {
      headers: { Cookie: cookie },
    })
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    streams.push(reader)
    let buffer = ''
    return {
      async next() {
        while (!buffer.includes('\n\n')) {
          const { value, done } = await reader.read()
          assert.ok(!done)
          buffer += value
        }
        const end = buffer.indexOf('\n\n')
        const data = buffer.slice(0, end).split('data: ')[1]
        buffer = buffer.slice(end + 2)
        return JSON.parse(data)
      },
      cancel: () => reader.cancel().catch(() => {}),
    }
  }
  let cookie
  try {
    server = await startServer(stateFile, {
      BRAMBLEWATCH_RETREAT_MS: '150', BRAMBLEWATCH_RELEASE_MS: String(awayMs - 150),
    })
    ;({ cookie } = await login(server.port))
    const observer = await subscribe()
    assert.deepEqual(await observer.next(), [])
    const alice1 = await subscribe('  Alice  ')
    assert.deepEqual(await alice1.next(), [])
    const joined = await observer.next()
    assert.equal(joined.kind, 'presence')
    assert.equal(joined.player, 'Alice')
    assert.equal(joined.text, 'joined')
    assert.deepEqual(await alice1.next(), joined)
    const alice2 = await subscribe('Alice')
    assert.deepEqual(await alice2.next(), [joined])
    const bob = await subscribe('Bob')
    assert.deepEqual(await bob.next(), [joined])
    const bobJoined = await observer.next()
    assert.equal(bobJoined.player, 'Bob')
    assert.equal(bobJoined.text, 'joined')
    assert.deepEqual(await bob.next(), bobJoined)

    // Closing one of two tabs keeps Alice online; a reload during the away
    // grace reconnects without announcing a departure or a new arrival.
    await alice2.cancel()
    await alice1.cancel()
    await sleep(50)
    const alice3 = await subscribe('Alice')
    assert.deepEqual(await alice3.next(), [joined, bobJoined])
    await sleep(awayMs + 100)
    const check = await subscribe()
    assert.deepEqual(await check.next(), [joined, bobJoined])
    await check.cancel()

    await alice3.cancel()
    const aliceLeft = await observer.next()
    assert.equal(aliceLeft.kind, 'presence')
    assert.equal(aliceLeft.player, 'Alice')
    assert.equal(aliceLeft.text, 'left')
    await bob.cancel()
    const bobLeft = await observer.next()
    assert.equal(bobLeft.kind, 'presence')
    assert.equal(bobLeft.player, 'Bob')
    assert.equal(bobLeft.text, 'left')

    const bob2 = await subscribe('Bob')
    assert.deepEqual(await bob2.next(), [joined, bobJoined, aliceLeft, bobLeft])
    const bobRejoined = await observer.next()
    assert.equal(bobRejoined.kind, 'presence')
    assert.equal(bobRejoined.player, 'Bob')
    assert.equal(bobRejoined.text, 'joined')
    await bob2.cancel()
    const bobLeftAgain = await observer.next()
    assert.equal(bobLeftAgain.kind, 'presence')
    assert.equal(bobLeftAgain.player, 'Bob')
    assert.equal(bobLeftAgain.text, 'left')
    observer.cancel()
    await stopServer(server)
    server = null
    assert.deepEqual(readState(stateFile).messages.map(m => [m.kind, m.player, m.text]), [
      ['presence', 'Alice', 'joined'],
      ['presence', 'Bob', 'joined'],
      ['presence', 'Alice', 'left'],
      ['presence', 'Bob', 'left'],
      ['presence', 'Bob', 'joined'],
      ['presence', 'Bob', 'left'],
    ])
  } finally {
    for (const reader of streams) reader.cancel().catch(() => {})
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server mirrors connected humans and AI companions into world scaling', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const file = join(dir, 'world.json')
  const tabs = []
  let server
  try {
    server = await startServer(file)
    const { cookie } = await login(server.port)
    const run = (await createRun(server.port, cookie, 'endless', undefined, 'forest')).id
    for (let seat = 0; seat < 3; seat++) tabs.push(await connect(server.port, { cookie, run }))
    const [a, b, c] = tabs
    await action(server.port, a, { kind: 'deploy', type: -1 })
    await action(server.port, b, { kind: 'deploy', type: -1 })
    await action(server.port, c, { kind: 'deploy', type: -1 })
    await action(server.port, a, { kind: 'addBot' })
    await waitFor(() => a.snapshot.seats?.humans?.length === 3 &&
      a.snapshot.seats?.bots?.length === 1 && a.snapshot.party.length === 4)
    await action(server.port, a, { kind: 'start' })
    await waitFor(() => a.snapshot.worldScaling?.world === 1)
    assert.deepEqual(a.snapshot.worldScaling, { world: 1, kind: 'builder', humans: 3, bots: 1 })
  } finally {
    for (const tab of tabs) tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('companions fill gaps, swap by consent, persist and cannot be claimed by reconnecting tabs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const file = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(file)
    const { cookie } = await login(server.port)
    const run = (await createRun(server.port, cookie, 'endless', undefined, 'ruins')).id
    a = await connect(server.port, { cookie, run })
    b = await connect(server.port, { cookie, run })
    const send = async (tab, kind, data = {}, status = 204) =>
      assert.equal(await action(server.port, tab, { kind, ...data }), status, kind)
    const role = seat => a.snapshot.party.find(p => p.player === seat)?.type
    await send(a, 'pause', { paused: true })
    await send(a, 'addBot')
    assert.equal(a.snapshot.party.length, 0)
    await send(a, 'deploy', { type: -1 })
    await send(b, 'deploy', { type: -1 })
    await send(a, 'addBot')
    await waitFor(() => role(3) === 0 && role(4) === 1)
    const gold = a.snapshot.gold
    const i = START + 22 + 2 * W
    await send(a, 'build', { i })
    await waitFor(() => b.snapshot.towers.length === 1 && b.snapshot.gold === a.snapshot.gold)
    assert.ok(b.snapshot.gold < gold)
    await send(b, 'upgrade', { i })
    await waitFor(() => b.snapshot.towers[0]?.level === 1)
    await send(a, 'sell', { i })
    await waitFor(() => b.snapshot.towers.length === 0)
    await send(b, 'build', { i })
    await waitFor(() => a.snapshot.towers.length === 1 && b.snapshot.gold === a.snapshot.gold)
    await send(a, 'swapRole', { target: 3, type: 0 })
    await waitFor(() => role(1) === 0)
    await send(b, 'swapRole', { target: 1, type: 0 })
    await waitFor(() => a.snapshot.run.roster[0].swapFrom === 2)
    assert.equal(role(2), -1)
    await send(b, 'answerSwap', { target: 1, accept: true }, 409)
    await send(a, 'answerSwap', { target: 2, accept: false })
    await send(a, 'answerSwap', { target: 2, accept: true }, 409)
    await send(b, 'swapRole', { target: 1, type: 0 })
    await send(a, 'answerSwap', { target: 2, accept: true })
    await waitFor(() => role(1) === -1 && role(2) === 0)
    assert.equal(a.snapshot.towers[0].owner, 1)
    await send(a, 'removeBot', { target: 2 }, 409)
    await send(a, 'removeBot', { target: 4 })
    await send(a, 'redeploy')
    await send(a, 'deploy', { type: 1 })
    await waitFor(() => role(3) === -1 && role(4) === undefined)
    await send(a, 'start')
    await send(b, 'pause', { paused: false })
    await send(a, 'startRun')
    await waitFor(() => a.snapshot.tick > 0)
    await stopServer(server)
    a.close()
    b.close()
    server = await startServer(file)
    a = await connect(server.port, { cookie, run, seat: 1 })
    b = await connect(server.port, { cookie, run, seat: 3 })
    assert.notEqual(b.seat, 3)
    assert.equal(a.snapshot.run.roster.find(p => p.seat === 3)?.bot, true)
    await send(b, 'removeBot', { target: 3 })
    await waitFor(() => role(3) === undefined)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('idle chat and run streams keep alive with SSE comments', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, chatReq, gameReq, chatRes, gameRes
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_HEARTBEAT_MS: '40' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    const open = path => new Promise((resolve, reject) => {
      const req = http.get({
        host: '127.0.0.1', port: server.port, path, headers: { Cookie: cookie },
      }, res => resolve({ req, res }))
      req.on('error', reject)
    })
    let chat = '', game = ''
    ;({ req: chatReq, res: chatRes } = await open('/messages'))
    chatRes.setEncoding('utf8')
    chatRes.on('data', chunk => { chat += chunk })
    ;({ req: gameReq, res: gameRes } = await open('/events?run=' + run.id))
    gameRes.setEncoding('utf8')
    gameRes.on('data', chunk => { game += chunk })
    await waitFor(() => chat.includes(': keepalive') && game.includes(': keepalive'))
    assert.match(chat, /event: history/)
    assert.match(game, /event: session/)
  } finally {
    chatReq?.destroy()
    gameReq?.destroy()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a returning browser reclaims its named seat without duplicating it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, second
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.seat, 1)
    tab.close()
    let roster
    for (let n = 0; n < 100; n++) {
      roster = (await listRuns(server.port, cookie)).find(item => item.id === run.id).roster
      if (roster.find(player => player.seat === 1)?.online === false) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(roster.find(player => player.seat === 1)?.online, false)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.seat, 1)
    roster = (await listRuns(server.port, cookie)).find(item => item.id === run.id).roster
    assert.deepEqual(roster.filter(player => player.name === 'Alice').map(player => [player.seat, player.online]), [
      [1, true],
    ])
    second = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(second.seat, 2)
  } finally {
    tab?.close()
    second?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a reconnecting tab reclaims its remembered seat from a lingering stream', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, oldTab, tab
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_HEARTBEAT_MS: '0' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    oldTab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await beginRun(server.port, oldTab)
    assert.equal(await action(server.port, oldTab, { kind: 'deploy', type: -1 }), 204)
    tab = await connect(server.port, { cookie, run: run.id, seat: oldTab.seat, name: 'Alice' })
    assert.equal(tab.seat, oldTab.seat)
    assert.equal(tab.snapshot.run.active, true)
    assert.ok(tab.snapshot.party.some(p => p.player === tab.seat && p.type === -1))
    const info = (await listRuns(server.port, cookie)).find(item => item.id === run.id)
    assert.equal(info.players, 1)
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
  } finally {
    oldTab?.close()
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
