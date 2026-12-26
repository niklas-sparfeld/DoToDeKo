import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copyProject, root, startServer, stopServer, login, createRun, listRuns, connect, action, savedRun } from './tests/server.mjs'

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
