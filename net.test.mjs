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
