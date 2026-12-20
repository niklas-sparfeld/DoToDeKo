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
