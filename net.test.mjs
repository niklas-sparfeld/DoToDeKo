import test from 'node:test'
import assert from 'node:assert/strict'
import { createNet } from './public/net.js'

class MockSource {
  constructor(url) {
    this.url = url
    this.listeners = {}
    this.closed = false
  }
  addEventListener(type, handler) {
    ;(this.listeners[type] ??= []).push(handler)
  }
  close() {
    this.closed = true
  }
}

test('net merges top-level snapshot patches and replaces on full snapshots', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource')
  const created = []
  globalThis.EventSource = class extends MockSource {
    constructor(url) {
      super(url)
      created.push(this)
    }
  }
  t.after(() => previous
    ? Object.defineProperty(globalThis, 'EventSource', previous)
    : delete globalThis.EventSource)
  const snapshots = []
  const app = { seat: null, online: false }
  const net = createNet(app, {
    onWarning() {}, onCatalog() {}, onSession() {}, onDeleted() {}, onError() {}, toast() {},
    onSnapshot: snapshot => snapshots.push(snapshot),
  }, 'v1')
  net.connect('run-1')
  const source = created[0]
  assert.ok(source)
  const full = { tick: 1, mode: 'camp', next: [-1, 2], camp: { time: 1, bots: [{ a: 1 }] } }
  source.onmessage({ data: JSON.stringify(full) })
  assert.equal(snapshots.length, 1)
  assert.deepEqual(snapshots[0], full)
  source.onmessage({
    data: JSON.stringify({ __patch: { tick: 2, camp: { time: 2, bots: [{ a: 2 }] } } }),
  })
  assert.equal(snapshots.length, 2)
  assert.equal(snapshots[1].tick, 2)
  assert.equal(snapshots[1].next, snapshots[0].next, 'unchanged fields stay from the full snapshot')
  assert.equal(snapshots[1].camp.time, 2)
  source.onmessage({ data: JSON.stringify({ tick: 3, mode: 'camp', next: [] }) })
  assert.equal(snapshots.length, 3)
  assert.deepEqual(snapshots[2], { tick: 3, mode: 'camp', next: [] })
  source.onmessage({ data: JSON.stringify({ __patch: { tick: 4 } }) })
  assert.equal(snapshots[3].tick, 4)
  assert.equal(snapshots[3].next, snapshots[2].next)
  net.disconnect()
  assert.equal(source.closed, true)
})

test('net applies nested object, array and string deltas', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource')
  const created = []
  globalThis.EventSource = class extends MockSource {
    constructor(url) {
      super(url)
      created.push(this)
    }
  }
  t.after(() => previous
    ? Object.defineProperty(globalThis, 'EventSource', previous)
    : delete globalThis.EventSource)
  const snapshots = []
  const app = { seat: null, online: false }
  const net = createNet(app, {
    onWarning() {}, onCatalog() {}, onSession() {}, onDeleted() {}, onError() {}, toast() {},
    onSnapshot: snapshot => snapshots.push(snapshot),
  }, 'v1')
  net.connect('run-1')
  const source = created[0]
  const mask = '0'.repeat(240) + 'f'
  source.onmessage({ data: JSON.stringify({
    tick: 1,
    party: [{ player: 1, a: 10, b: 20 }, { player: 2, a: 30, b: 40 }],
    greatwood: { sight: mask, rings: [{ id: 'a', progress: 0 }, { id: 'b', progress: 0 }] },
    towers: [{ i: 1, level: 0 }],
  }) })
  source.onmessage({ data: JSON.stringify({ __patch: {
    party: { __array: { length: 2, changes: { 1: { a: 31 } } } },
    greatwood: {
      sight: { __string: [240, '0'] },
      rings: { __array: { length: 2, changes: { 0: { progress: 60 } } } },
    },
    towers: { __array: { length: 2, changes: { 1: { i: 2, level: 1 } } } },
  } }) })
  assert.equal(snapshots.length, 2)
  assert.deepEqual(snapshots[1].party, [{ player: 1, a: 10, b: 20 }, { player: 2, a: 31, b: 40 }])
  assert.equal(snapshots[1].greatwood.sight, '0'.repeat(241))
  assert.deepEqual(snapshots[1].greatwood.rings, [{ id: 'a', progress: 60 }, { id: 'b', progress: 0 }])
  assert.deepEqual(snapshots[1].towers, [{ i: 1, level: 0 }, { i: 2, level: 1 }])
  assert.equal(snapshots[1].party[0], snapshots[0].party[0], 'unchanged array entries keep their references')
  source.onmessage({ data: JSON.stringify({ __patch: {
    towers: { __array: { length: 1 } },
    greatwood: { rings: { __array: { length: 1, changes: { 0: { __replace: { id: 'a', progress: 60 } } } } } },
  } }) })
  assert.deepEqual(snapshots[2].towers, [{ i: 1, level: 0 }])
  assert.deepEqual(snapshots[2].greatwood.rings, [{ id: 'a', progress: 60 }])
  net.disconnect()
})

test('net keeps seats across browser restarts and skips seats taken by another tab', t => {
  const previousEventSource = Object.getOwnPropertyDescriptor(globalThis, 'EventSource')
  const previousLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const previousSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const memory = () => {
    const values = new Map()
    return {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
      clear: () => values.clear(),
    }
  }
  const local = memory()
  const session = memory()
  const created = []
  globalThis.EventSource = class extends MockSource {
    constructor(url) {
      super(new URL(url, 'http://localhost').toString())
      created.push(this)
    }
  }
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true, writable: true })
  Object.defineProperty(globalThis, 'sessionStorage', { value: session, configurable: true, writable: true })
  t.after(() => {
    for (const [key, descriptor] of [
      ['EventSource', previousEventSource], ['localStorage', previousLocal], ['sessionStorage', previousSession],
    ]) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  const handlers = {
    onWarning() {}, onCatalog() {}, onSession() {}, onDeleted() {}, onError() {}, toast() {},
  }
  const seatParam = source => new URL(source.url).searchParams.get('seat')

  const first = createNet({ seat: null, online: false }, handlers, 'v1')
  first.connect('run-1')
  created[0].listeners.seat[0]({ data: '1' })
  assert.equal(seatParam(created.at(-1)), '1')

  session.clear()
  const restarted = createNet({ seat: null, online: false }, handlers, 'v1')
  restarted.connect('run-1')
  assert.equal(seatParam(created.at(-1)), '1')
  assert.equal(local.getItem('bramblewatch.seat.run-1'), '1')

  const secondTab = createNet({ seat: null, online: false }, handlers, 'v1')
  secondTab.connect('run-1', { takenSeats: [1] })
  assert.equal(seatParam(created.at(-1)), null)

  const otherRun = createNet({ seat: null, online: false }, handlers, 'v1')
  otherRun.connect('run-2')
  assert.equal(seatParam(created.at(-1)), null)

  first.disconnect()
  restarted.disconnect()
  secondTab.disconnect()
  otherRun.disconnect()
})

test('Maul War enemy view reports blocked building locally', async t => {
  let source
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'))
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource')
  globalThis.EventSource = class extends MockSource {
    constructor(url) { super(url); source = this }
  }
  t.after(() => previous
    ? Object.defineProperty(globalThis, 'EventSource', previous)
    : delete globalThis.EventSource)
  const app = { maulView: 'enemy', g: { mode: 'maul' } }
  const reports = []
  const net = createNet(app, {
    onSession() {}, toast() {}, onAction: outcome => reports.push(outcome),
  }, 'v1')
  net.connect('maul')
  source.listeners.session[0]({ data: 'session' })
  app.online = true
  const result = await net.send('build', 12, { type: 0 }, { result: true })
  assert.equal(result.ok, false)
  assert.deepEqual(reports, [result])
  assert.equal(globalThis.fetch.mock.callCount(), 0)
  net.disconnect()
})

test('net merges campaign map patches and replaces the view across board transitions', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'EventSource')
  const created = []
  globalThis.EventSource = class extends MockSource {
    constructor(url) {
      super(url)
      created.push(this)
    }
  }
  t.after(() => previous
    ? Object.defineProperty(globalThis, 'EventSource', previous)
    : delete globalThis.EventSource)
  const snapshots = []
  const app = { seat: 1, online: false }
  const net = createNet(app, {
    onWarning() {}, onCatalog() {}, onSession() {}, onDeleted() {}, onError() {}, toast() {},
    onSnapshot: snapshot => snapshots.push(snapshot),
  }, 'v1')
  net.connect('map-run')
  const source = created[0]
  const map = {
    stage: 'map',
    run: { id: 'map-run', roster: [] },
    party: {
      version: 1, leader: 1, difficulty: 'normal',
      members: [{ seat: 1, name: 'Alice', color: '#51f8d6', leader: true, online: true }],
    },
    allowed: { launch: true, transferLeader: true },
    transfers: [],
    reasons: { launch: 'noDestination' },
    destinations: [],
  }
  source.onmessage({ data: JSON.stringify(map) })
  source.onmessage({ data: JSON.stringify({ __patch: {
    party: {
      leader: 2,
      members: { __array: { length: 2, changes: { 1: { __replace: {
        seat: 2, name: 'Bob', color: '#ffda83', leader: true, online: true,
      } } } } },
    },
    transfers: { __array: { length: 1, changes: { 0: 1 } } },
    allowed: { launch: false, transferLeader: false },
  } }) })
  assert.equal(snapshots.length, 2)
  assert.equal(snapshots[1].stage, 'map')
  assert.equal(snapshots[1].party.leader, 2)
  assert.equal(snapshots[1].party.members[1].name, 'Bob')
  assert.deepEqual(snapshots[1].transfers, [1])
  assert.equal(snapshots[1].allowed.launch, false)
  assert.equal(snapshots[1].destinations, snapshots[0].destinations)
  source.onmessage({ data: JSON.stringify({ stage: 'active', mode: 'endless', width: 31, party: [], run: { id: 'map-run' } }) })
  assert.equal(snapshots[2].stage, 'active')
  assert.equal(snapshots[2].width, 31)
  assert.equal(snapshots[2].party.leader, undefined)
  source.onmessage({ data: JSON.stringify(map) })
  assert.equal(snapshots[3].stage, 'map')
  assert.equal(snapshots[3].width, undefined)
  assert.equal(snapshots[3].party.leader, 1)
  net.disconnect()
})
