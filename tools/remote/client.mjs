import { workerData, parentPort } from 'node:worker_threads'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { createNet } from '../../public/net.js'
import { createMotion } from '../../public/motion.js'
import { configure } from '../../public/config.js'
import { link, stats } from './scenario.mjs'

const { base, cookie, run, seat, seed, profile, seconds, world } = workerData
const stream = link(profile, seed, true)
const upload = link(profile, seed + 1), reply = link(profile, seed + 2)
const clock = () => performance.now()
async function waitUntil(due) {
  const ms = due - clock()
  if (ms > 0) await sleep(ms)
}
const request = globalThis.fetch
const headers = { Cookie: cookie, Origin: base }
const app = {}, motion = createMotion()
const raw = [], gaps = [], processing = [], rtt = [], frames = []
let measuring = false, previousRaw, previousUpdate, bytes = 0, lastTick, firstTick
let joinKiB, peakUnits = 0, ready = false

// Each worker has its own browser globals and seat. Restrict the adapter
// to the single-line SSE events emitted by server.mjs.
globalThis.sessionStorage = {
  getItem: key => key === 'bramblewatch.seat.' + run ? String(seat) : null,
  setItem() {}, removeItem() {},
}
globalThis.fetch = async (path, init) => {
  await waitUntil(upload.arrival(clock()))
  const response = await request(base + path, { ...init, headers: { ...init.headers, ...headers } })
  await waitUntil(reply.arrival(clock()))
  return response
}
globalThis.EventSource = class extends EventTarget {
  constructor(path) {
    super()
    this.url = base + path
    this.read()
  }
  async read() {
    const response = await request(this.url, { headers })
    assert.equal(response.status, 200)
    let buffer = '', delivery = Promise.resolve()
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      const blocks = (buffer + chunk).split('\n\n')
      buffer = blocks.pop()
      for (const block of blocks) {
        const data = block.match(/^data: (.*)$/m)?.[1]
        if (!data) continue
        const type = block.match(/^event: (.*)$/m)?.[1] ?? 'message'
        const now = clock()
        if (type === 'message') joinKiB ??= Math.round(Buffer.byteLength(block) / 1024)
        if (measuring && type === 'message') {
          raw.push(now - previousRaw)
          previousRaw = now
          bytes += Buffer.byteLength(block) + 2
        }
        const due = stream.arrival(now)
        delivery = delivery.then(async () => {
          await waitUntil(due)
          const event = new MessageEvent(type, { data })
          if (type !== 'message') return this.dispatchEvent(event)
          const start = clock()
          this.onmessage(event)
          if (measuring) processing.push(clock() - start)
        })
      }
    }
    throw Error('SSE closed during benchmark')
  }
}

const net = createNet(app, {
  onCatalog: configure, onSession() {}, toast() {},
  onSnapshot(g) {
    assert.equal(app.seat, seat)
    assert.ok(g.run.active && g.party.length && g.seed === workerData.worldSeed)
    g.hero = g.party.find(p => p.player === seat)
    assert.ok(g.hero)
    app.g = g
    app.revision = g.revision
    const now = clock()
    motion.push(g, now)
    if (!ready) {
      ready = true
      parentPort.postMessage('ready')
    }
    if (!measuring) return
    assert.ok(g.tick >= lastTick, 'simulation tick moved backwards')
    if (g.tick === lastTick) return
    gaps.push(now - previousUpdate)
    previousUpdate = now
    lastTick = g.tick
    peakUnits = Math.max(peakUnits, g.camp?.bots.length ?? g.units.length)
  },
}, workerData.version)
net.connect(run)

async function control(seq) {
  const start = clock()
  const yaw = Math.sin(seq / 19 + seat) * 2
  const input = { yaw, pitch: 0, forward: 1, right: Math.sin(seq / 12), fire: seq % 4 === 1,
    reload: seq % 70 === 0, jump: seq % 43 === 0 }
  const options = { continuous: true, result: true }
  const result = world === 'camp'
    ? await net.send('campInput', null, { seq, input }, options)
    : await net.send('ping', null, { a: (app.g.continuation?.left ?? 0) + 10 + seq % 10, b: 8 + seat }, options)
  assert.ok(result.ok, JSON.stringify(result))
  rtt.push(clock() - start)
}

parentPort.once('message', async () => {
  const start = clock()
  previousRaw = previousUpdate = start
  firstTick = lastTick = app.g.tick
  measuring = true
  const retries = stream.retries
  let frameTick, changed = start
  const timer = setInterval(() => {
    const now = clock()
    const tick = motion.frame(now).game.tick
    if (tick !== frameTick) {
      frames.push(now - changed)
      changed = now
      frameTick = tick
    }
  }, 16)
  const pending = []
  const period = world === 'camp' ? 50 : 750
  for (let n = 0; n * period < seconds * 1000; n++) {
    await waitUntil(start + n * period)
    pending.push(control(n + 1))
  }
  await waitUntil(start + seconds * 1000)
  measuring = false
  clearInterval(timer)
  const end = clock()
  frames.push(end - changed)
  gaps.push(end - previousUpdate)
  raw.push(end - previousRaw)
  const stalls = gaps.filter(ms => ms >= 250).length
  const streamRetries = stream.retries - retries
  await Promise.all(pending)
  parentPort.postMessage({
    run, seat, joinKiB, ticks: lastTick - firstTick, peakUnits, towers: app.g.towers.length,
    KiBps: Math.round(bytes / 1024 / seconds), retries: streamRetries + upload.retries + reply.retries,
    stalls, rawGap: stats(raw), tickGap: stats(gaps), motionGap: stats(frames),
    processMs: stats(processing), actionMs: stats(rtt),
  })
})
