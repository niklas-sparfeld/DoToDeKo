import { Worker } from 'node:worker_threads'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { login, startLegacyServer, stopServer } from '../tests/server.mjs'
import { securedGreatwood } from '../tests/playthrough.mjs'
import { watches } from './remote/watches.mjs'
import { fixture, profiles, stats } from './remote/scenario.mjs'

const { values } = parseArgs({ options: {
  players: { type: 'string', default: '2' }, rooms: { type: 'string', default: '1' },
  seconds: { type: 'string', default: '6' }, seed: { type: 'string', default: '42' },
  world: { type: 'string', default: 'both' }, profile: { type: 'string', default: 'both' },
  json: { type: 'boolean' },
} })
function number(key, max) {
  const n = Number(values[key])
  assert.ok(Number.isInteger(n) && n >= 1 && n <= max, key + ' must be 1..' + max)
  return n
}
const players = number('players', 5), rooms = number('rooms', 8)
const seconds = number('seconds', 12), seed = number('seed', 0xffffffff)
function select(key, names) {
  if (values[key] === 'both') return names
  assert.ok(names.includes(values[key]), 'unknown ' + key)
  return [values[key]]
}

async function bench(world, name, saved) {
  const runs = Array.from({ length: rooms }, (_, i) => ({
    id: 'perf-' + i, active: true, serial: players, ...saved,
  }))
  const dir = mkdtempSync(join(tmpdir(), 'bramble-perf-'))
  const state = join(dir, 'world.json')
  const workers = []
  let server, timeout
  try {
    writeFileSync(state, JSON.stringify({ version: 4, runs }))
    const observer = new URL('./remote/observer.mjs', import.meta.url)
    server = await startLegacyServer(state, { NODE_OPTIONS: '--import=' + observer.href })
    const base = 'http://127.0.0.1:' + server.port
    const { cookie } = await login(server.port)
    const html = await (await fetch(base + '/', { headers: { Cookie: cookie } })).text()
    const version = html.match(/client[.]js[?]v=([a-f0-9]+)/)?.[1]
    assert.ok(version)
    const ready = [], reports = []
    for (const run of runs) for (let seat = 1; seat <= players; seat++) {
      const w = new Worker(new URL('./remote/client.mjs', import.meta.url), {
        workerData: { version, base, cookie, run: run.id, seat, seconds, world, worldSeed: seed,
          seed: seed + workers.length * 3, profile: profiles[name] },
      })
      workers.push(w)
      const connected = Promise.withResolvers()
      ready.push(connected.promise)
      reports.push(new Promise((resolve, reject) => {
        w.on('error', reject)
        w.on('message', data => data === 'ready' ? connected.resolve() : resolve(data))
      }))
    }
    async function probeServer() {
      await Promise.all(ready)
      await sleep(500)
      const begin = performance.timeOrigin + performance.now()
      for (const w of workers) w.postMessage('start')
      // Independent, unimpaired HTTP probe from the coordinator.
      const probe = []
      const until = performance.now() + seconds * 1000
      while (performance.now() < until) {
        const start = performance.now()
        const res = await fetch(base + '/runs', { headers: { Cookie: cookie } })
        assert.equal(res.status, 200)
        await res.text()
        probe.push(performance.now() - start)
        await sleep(200)
      }
      return { begin, probeMs: stats(probe) }
    }
    const deadline = new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('benchmark timed out')), (seconds + 12) * 1000)
    })
    const [{ begin, probeMs }, clients] = await Promise.race([
      Promise.all([probeServer(), Promise.all(reports)]), deadline,
    ])
    await stopServer(server)
    server = null
    const report = { world, profile: name, seed, seconds, probeMs, clients }
    const { samples, encoding } = JSON.parse(readFileSync(state + '.loop', 'utf8'))
    const end = begin + seconds * 1000
    const encoded = encoding.filter(e => e.time >= begin && e.time < end)
    report.saveJsonMs = stats(encoded.filter(e => e.save).map(e => e.ms))
    report.updateJsonMs = stats(encoded.filter(e => !e.save).map(e => e.ms))
    const window = samples.slice(samples.findLastIndex(s => s.time <= begin), samples.findIndex(s => s.time >= end) + 1)
    const first = window[0], last = window.at(-1)
    const busy = last.active - first.active
    report.serverBusyPct = Math.round(100 * busy / (busy + last.idle - first.idle))
    report.serverDelayMs = stats(window.slice(1).map((s, i) => Math.max(0, s.time - window[i].time - 10)))
    return report
  } finally {
    clearTimeout(timeout)
    await Promise.all(workers.map(w => w.terminate()))
    if (server && server.child.exitCode == null && !server.child.signalCode) server.child.kill('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  }
}

const cases = values.world === 'world12' ? ['journey12', 'standalone12'] : select('world', ['forest', 'camp'])
const networks = select('profile', Object.keys(profiles))
for (const world of cases) {
  if (world === 'journey12') {
    assert.ok(players >= 2, 'World 12 needs two or more players for all three roads')
    console.error('Replaying Journey through Greatwood once before timing World 12…')
  }
  const saved = world === 'journey12' ? watches(seed, players, securedGreatwood())
    : world === 'standalone12' ? watches(seed, players) : fixture(world, seed, players)
  for (const profile of networks) {
    const report = await bench(world, profile, saved)
    if (values.json) console.log(JSON.stringify(report))
    else {
      const { serverBusyPct, serverDelayMs, probeMs, saveJsonMs, updateJsonMs } = report
      console.log(world, profile, { seed, seconds, serverBusyPct, serverDelayMs, probeMs, saveJsonMs, updateJsonMs })
      console.table(report.clients.map(c => ({
        room: c.run, seat: c.seat, ticks: c.ticks, units: c.peakUnits, towers: c.towers,
        joinKiB: c.joinKiB, KiBps: c.KiBps, retries: c.retries, stalls: c.stalls,
        rawMax: c.rawGap.max, gap95: c.tickGap.p95, gapMax: c.tickGap.max,
        motionMax: c.motionGap.max, process95: c.processMs.p95, action95: c.actionMs.p95,
      })))
    }
    for (const c of report.clients) {
      if (c.ticks < seconds * 16 || c.tickGap.max >= 500 || c.motionGap.max >= 500 || c.actionMs.max >= 750) {
        console.error('Performance budget exceeded', world, profile, c.run, c.seat)
        process.exitCode = 1
      }
    }
  }
}
