import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import http from 'node:http'
import { createPartyRecord } from '../public/party.js'
import { seedCampaignRoute } from './campaign.mjs'
import { cpSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mergeWirePatch } from '../public/net.js'

export const root = fileURLToPath(new URL('..', import.meta.url))
export const PASSWORD = 'test-password-123'

export function copyProject(dir) {
  for (const file of ['server.mjs', 'campaign.mjs', 'campaign-migrate.mjs', 'companions.mjs', 'balance/bot.mjs', 'catalog.mjs', 'cert.mjs', 'internetbs.mjs'])
    cpSync(join(root, file), join(dir, file))
  cpSync(join(root, 'public'), join(dir, 'public'), { recursive: true })
  cpSync(join(root, 'config'), join(dir, 'config'), { recursive: true })
}

// Seed unlocked roads before startup. Launch and readiness still go through HTTP.
export function seedMap(file, name = 'Test party') {
  const run = { id: 'party', kind: 'campaign', stage: 'map', name, party: createPartyRecord() }
  const state = { version: 5, runs: [run], messages: [] }
  seedCampaignRoute(state, run.id, 'ironwood', 'normal')
  writeFileSync(file, JSON.stringify(state))
  return run
}

export function startServer(stateFile, env = {}, options = ['--auth'], cwd = root) {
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

export function stopServer(server) {
  return new Promise(resolve => {
    if (server.child.exitCode != null) return resolve()
    server.child.once('exit', resolve)
    server.child.kill('SIGTERM')
  })
}

export async function login(port, password = PASSWORD) {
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

export async function api(port, cookie, path, { method = 'GET', body } = {}) {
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

export async function createRun(port, cookie, name) {
  const result = await api(port, cookie, '/runs', {
    method: 'POST',
    body: { mode: 'campaign', ...(name ? { name } : {}) },
  })
  assert.equal(result.status, 201, result.text)
  return result.data
}

export async function listRuns(port, cookie) {
  const result = await api(port, cookie, '/runs')
  assert.equal(result.status, 200, result.text)
  return result.data.runs
}

export function connect(port, { cookie, run, seat, name, skin }) {
  return new Promise((resolve, reject) => {
    const state = { seat: null, token: null, catalog: null, snapshot: null, frames: [] }
    let ready = false, buffer = ''
    const query = new URLSearchParams({ run })
    if (seat != null) query.set('seat', String(seat))
    if (name != null) query.set('name', name)
    if (skin != null) query.set('skin', skin)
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

export async function action(port, tab, body) {
  const res = await fetch('http://127.0.0.1:' + port + '/action', {
    method: 'POST',
    headers: {
      Origin: 'http://127.0.0.1:' + port,
      'Content-Type': 'application/json',
      Cookie: tab.cookie,
    },
    body: JSON.stringify({ token: tab.token, revision: tab.snapshot?.revision, ...body }),
  })
  await res.text()
  return res.status
}

export async function beginRun(port, players, destination = 'ravine', variant = 'standard') {
  const tabs = Array.isArray(players) ? players : [players]
  assert.equal(await action(port, tabs[0], { kind: 'launch', destination, variant, seed: 42 }), 204)
  await waitFor(() => tabs.every(tab => tab.snapshot.stage === 'briefing'))
  for (const tab of tabs) assert.equal(await action(port, tab, { kind: 'ready' }), 204)
  await waitFor(() => tabs.every(tab => tab.snapshot.stage === 'active'))
}

export function readState(stateFile) {
  return JSON.parse(readFileSync(stateFile, 'utf8'))
}
export function savedRun(stateFile, runId) {
  return readState(stateFile).runs.find(run => run.id === runId)
}
export function predecessorState(run, overrides = {}) {
  return {
    version: 4,
    runs: [run],
    messages: [],
    ...overrides,
  }
}
export const predecessorBackup = stateFile => stateFile + '.v4.bak'
export async function expectStartupRejected(stateFile, pattern, env = {}) {
  let started = null
  let failure = null
  try {
    started = await startServer(stateFile, env)
  } catch (error) {
    failure = error
  }
  if (started) await stopServer(started)
  assert.ok(failure, 'server should reject the saved world')
  assert.match(failure.message, pattern)
  return failure
}
export async function readHistory(port, cookie) {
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
export async function waitFor(check, message = 'Timed out waiting for condition') {
  for (let n = 0; n < 500; n++) {
    if (check()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(message)
}

