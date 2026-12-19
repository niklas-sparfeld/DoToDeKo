import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, snapshotState, restoreState } from './public/game.js'
import { rules, waveSize } from './public/config.js'
import { act, start, deployAt, heroWorld } from './tests/helpers.mjs'
import { move } from './tests/journey.mjs'

test('stop clears route, target and queued plans without demolishing started work', () => {
  const g = fresh('forest', 1, 6)
  g.gold = 100
  act(g, { kind: 'deploy', type: -1 })
  move(g, START + 12)
  const first = START + 14, second = START + 16
  assert.equal(act(g, { kind: 'build', i: first }), undefined)
  assert.equal(act(g, { kind: 'build', i: second, queue: true }), undefined)
  const h = g.party[0]
  assert.ok(g.towers[0].building > 0)
  assert.equal(act(g, { kind: 'stop' }), undefined)
  assert.deepEqual(h.orders, [])
  assert.equal(h.destination, null)
  assert.equal(h.target, null)
  assert.equal(g.towers.length, 1)
  assert.ok(g.towers[0].building > 0, 'started construction is not canceled')
})

test('attack-move acquires a legal enemy in reach and resumes its route after a kill', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  const foe = { id: 801, type: 'raider', i: START + 8, to: START + 8, p: 0, hp: 1, max: 1, attack: 1 }
  const anchor = { id: 899, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  g.units = [foe, anchor]
  assert.equal(act(g, { kind: 'attackMove', i: START + 12, a: 12, b: 10, nearest: true }), undefined)
  assert.ok(h.attackMove)
  let killed = false
  for (let n = 0; n < 120; n++) {
    step(g)
    if (!g.units.some(u => u.id === 801)) killed = true
    if (killed && !h.attackMove) break
  }
  assert.equal(killed, true)
  assert.equal(h.destination, null, 'attack-move ends after reaching its destination')
  assert.ok(h.i >= START + 12)
})

test('hold stays in place and suspend pauses then resumes with bounded expiry', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  assert.equal(act(g, { kind: 'hold' }), undefined)
  assert.equal(h.hold, true)
  g.units = [{ id: 802, type: 'raider', i: START + 10, to: START + 10, p: 0, hp: 20, max: 20, attack: 1 }]
  const before = [h.a, h.b, h.i]
  step(g)
  assert.deepEqual([h.a, h.b, h.i], before)
  assert.equal(act(g, { kind: 'move', i: START + 12 }), undefined)
  assert.equal(h.hold, false)
  assert.equal(act(g, { kind: 'suspend', suspended: true, ticks: 5 }), undefined)
  const paused = [h.a, h.b]
  for (let n = 0; n < 4; n++) step(g)
  assert.deepEqual([h.a, h.b], paused)
  for (let n = 0; n < 80 && h.destination; n++) step(g)
  assert.equal(h.destination, null)
  assert.equal(h.i, START + 12)
  assert.equal(act(g, { kind: 'suspend', suspended: true, ticks: 30 }), undefined)
  assert.equal(act(g, { kind: 'suspend', suspended: false }), undefined)
  assert.equal(h.suspendTicks, 0)
})

test('patrol walks out, turns around and keeps alternating', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  g.units = [{ id: 898, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }]
  assert.equal(act(g, { kind: 'patrol', i: START + 9, a: 9, b: 10, nearest: true }), undefined)
  assert.equal(h.patrol.heading, 'to')
  let turned = false
  for (let n = 0; n < 200; n++) {
    step(g)
    if (h.patrol?.heading === 'back') { turned = true; break }
  }
  assert.equal(turned, true)
  for (let n = 0; n < 10; n++) step(g)
  assert.ok(h.i < START + 9)
})

test('out-of-range approach casts replace prior intent instead of appending behind it', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
  assert.equal(act(g, { kind: 'move', i: START + 20 }), undefined)
  assert.ok(h.destination)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 18, a: 18, b: 10, approach: true }), undefined)
  assert.equal(h.destination, null)
  assert.equal(h.orders.length, 1)
  assert.equal(h.orders[0].kind, 'cast')
})

test('built towers keep stable instance ids across rebuilds and saves', () => {
  const g = fresh('forest', 1, 6)
  g.gold = 100
  act(g, { kind: 'deploy', type: -1 })
  move(g, START + 12)
  const site = START + 14
  assert.equal(act(g, { kind: 'build', i: site }), undefined)
  const first = g.towers[0].id
  assert.ok(Number.isInteger(first) && first > 0)
  assert.equal(act(g, { kind: 'sell', i: site }), undefined)
  assert.equal(act(g, { kind: 'build', i: site }), undefined)
  const second = g.towers[0].id
  assert.ok(second > first, 'a rebuilt tower gets a new stable id')
  const saved = snapshotState(g)
  const later = fresh('forest', 1, 6)
  assert.equal(restoreState(later, saved), true)
  assert.equal(later.towers[0].id, second)
})
