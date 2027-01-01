import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState, W, H } from './public/game.js'
import { WOODS } from './public/world.js'
import { PING_TICKS, PING_LIMIT, PING_COLORS, PING_KINDS, pingColor } from './public/ping.js'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

test('pings validate their point and work before a character is deployed', () => {
  const g = fresh('forest')
  assert.equal(act(g, { kind: 'ping', a: 8.25, b: 10.5 }), undefined)
  assert.deepEqual(g.pings, [{ player: 1, a: 8.25, b: 10.5, ttl: PING_TICKS }])
  const before = structuredClone(g)
  for (const [a, b] of [[-1, 5], [W, 5], [5, -WOODS - 0.1], [5, H + WOODS], [NaN, 5], [undefined, 5]])
    assert.equal(act(g, { kind: 'ping', a, b }), 'Invalid ping')
  assert.equal(act(g, { kind: 'ping', a: 1, b: 1 }, 0), 'Missing player')
  assert.deepEqual(g, before)
})

test('fast pings stack, the total is capped and colours follow the seat', () => {
  const g = fresh('forest')
  act(g, { kind: 'ping', a: 4, b: 6 }, 1)
  act(g, { kind: 'ping', a: 10, b: 12 }, 2)
  act(g, { kind: 'ping', a: 7, b: 8 }, 1)
  assert.deepEqual(g.pings.map(p => [p.player, p.a, p.b]), [[1, 4, 6], [2, 10, 12], [1, 7, 8]])
  for (let player = 3; player <= PING_LIMIT + 3; player++) act(g, { kind: 'ping', a: 1, b: 1 }, player)
  assert.equal(g.pings.length, PING_LIMIT)
  assert.equal(g.pings.at(-1).player, PING_LIMIT + 3)
  assert.notEqual(pingColor(1), pingColor(2))
  assert.equal(pingColor(PING_COLORS.length + 1), pingColor(1))
})

test('pings expire after five seconds of simulation, including planning and camp', () => {
  const g = fresh('forest')
  act(g, { kind: 'ping', a: 5, b: 5 })
  for (let n = 0; n < PING_TICKS - 1; n++) step(g)
  assert.equal(g.pings.length, 1)
  assert.equal(g.pings[0].ttl, 1)
  step(g)
  assert.equal(g.pings.length, 0)

  const c = fresh('camp')
  assert.equal(act(c, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  act(c, { kind: 'ping', a: 20, b: 10 }, 1)
  assert.equal(c.pings.length, 1)
  step(c)
  assert.equal(c.pings[0].ttl, PING_TICKS - 1)
})

test('pings save, restore, accept old saves without them and remap with revealed land', () => {
  const g = fresh('journey')
  act(g, { kind: 'ping', a: 12.5, b: 9.5 })
  const saved = snapshotState(g)
  const restored = fresh('journey')
  assert.equal(restoreState(restored, saved), true)
  assert.deepEqual(restored.pings, g.pings)

  const legacy = structuredClone(saved)
  delete legacy.game.pings
  const old = fresh('journey')
  assert.equal(restoreState(old, legacy), true)
  assert.deepEqual(old.pings, [])

  const broken = structuredClone(saved)
  broken.game.pings[0].a = 9999
  assert.equal(restoreState(fresh('journey'), broken), false)

  assert.equal(g.width, W)
  assert.equal(g.pings[0].a, 12.5)
})

test('pings can mark the outer trails only beside explorable forest sectors', () => {
  const g = fresh('journey', 1, 7, 'normal', undefined, 'mosswood-pass')
  for (const b of [-4, H + 5]) {
    assert.equal(act(g, { kind: 'ping', a: W + 3, b }), 'Invalid ping')
    assert.equal(act(g, { kind: 'ping', a: 3, b }), undefined)
    const restored = fresh()
    assert.equal(restoreState(restored, snapshotState(g)), true)
    assert.equal(restored.pings.at(-1).b, b)
  }
  const ravine = fresh('journey')
  assert.equal(act(ravine, { kind: 'ping', a: 3, b: -4 }), 'Invalid ping')
})


test('caution pings keep their kind through saves and reject unknown kinds', () => {
  const g = fresh('forest')
  assert.deepEqual(PING_KINDS, ['alert', 'caution'])
  assert.equal(act(g, { kind: 'ping', a: 6, b: 7, pingKind: 'caution' }), undefined)
  assert.equal(g.pings[0].kind, 'caution')
  assert.equal(act(g, { kind: 'ping', a: 6, b: 7, pingKind: 'unknown' }), 'Invalid ping')
  assert.equal(g.pings.length, 1)
  assert.equal(restoreState(fresh('forest'), snapshotState(g)), true)
  const saved = snapshotState(g)
  const broken = structuredClone(saved)
  broken.game.pings[0].kind = 'unknown'
  assert.equal(restoreState(fresh('forest'), broken), false)
  const restored = fresh('forest')
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.pings[0].kind, 'caution')
})
