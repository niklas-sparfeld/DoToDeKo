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
  g.units = [{ id: 870, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }]
  const h = g.party[0]
  assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
  assert.equal(act(g, { kind: 'move', i: START + 20 }), undefined)
  assert.ok(h.destination)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 18, a: 18, b: 10, approach: true }), undefined)
  assert.equal(h.destination, null)
  assert.equal(h.orders.length, 1)
  assert.equal(h.orders[0].kind, 'cast')
})

test('paused out-of-range approach casts replace prior intent and resume after unpausing', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ id: 870, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }]
  const h = g.party[0]
  assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
  assert.equal(act(g, { kind: 'move', i: START + 20 }), undefined)
  assert.ok(h.destination)
  const before = h.a
  g.paused = true
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 18, a: 18, b: 10, approach: true }), undefined)
  assert.equal(h.destination, null, 'approach cast replaces the old move even while paused')
  assert.equal(h.orders.length, 1)
  assert.equal(h.orders[0].kind, 'cast')
  assert.equal(h.cool[2], 0, 'paused cast waits')
  g.paused = false
  for (let n = 0; n < 300 && h.orders.length; n++) step(g)
  assert.equal(h.orders.length, 0)
  assert.ok(h.a > before)
  assert.ok(h.cool[2] > 0, 'cast resolves once after walking into range')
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


test('follow tracks a live friendly, stops at spacing and cancels when the target departs', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ id: 897, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }]
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const follower = g.party[0]
  const leader = g.party[1]
  leader.a = 12
  leader.b = 10
  leader.i = START + 12
  assert.equal(act(g, { kind: 'follow', follow: { player: 2 } }), undefined)
  assert.deepEqual(follower.follow, { player: 2 })
  for (let n = 0; n < 120 && Math.hypot(follower.a - leader.a, follower.b - leader.b) > 1.1; n++) step(g)
  assert.ok(Math.hypot(follower.a - leader.a, follower.b - leader.b) <= 1.2)
  leader.a = 16
  leader.i = START + 16
  for (let n = 0; n < 120 && Math.hypot(follower.a - leader.a, follower.b - leader.b) > 1.1; n++) step(g)
  assert.ok(follower.a > 12)
  g.party = g.party.filter(p => p.player !== 2)
  step(g)
  assert.equal(follower.follow, null)
  assert.equal(follower.destination, null)
})

test('follow rejects stale or self targets and cancels dead allies', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  assert.equal(act(g, { kind: 'follow', follow: { player: 1 } }), 'Follow target gone')
  assert.equal(act(g, { kind: 'follow', follow: { player: 99 } }), 'Follow target gone')
  assert.equal(act(g, { kind: 'follow', follow: { id: 404 } }), 'Follow target gone')
  assert.equal(act(g, { kind: 'follow', follow: {} }), 'Follow target gone')
})

test('attack-move ties choose the stable lower target id and lost chase stops cleanly', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  const anchor = { id: 896, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  const nearA = { id: 10, type: 'raider', i: START + 8, to: START + 8, p: 0, hp: 20, max: 20, attack: 1, pause: 1e9 }
  const nearB = { id: 5, type: 'raider', i: START + 4, to: START + 4, p: 0, hp: 20, max: 20, attack: 1, pause: 1e9 }
  g.units = [anchor, nearA, nearB]
  assert.equal(act(g, { kind: 'attackMove', i: START + 10, a: 10, b: 10, nearest: true }), undefined)
  step(g)
  assert.equal(h.target, 5)
  assert.equal(act(g, { kind: 'stop' }), undefined)
  assert.equal(act(g, { kind: 'attack', id: 10 }), undefined)
  assert.equal(h.target, 10)
  g.units = g.units.filter(u => u.id !== 10)
  step(g)
  assert.equal(h.target, null)
  assert.equal(h.destination, null)
})


test('following an allied unit cancels when that ally is gone', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ id: 895, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }]
  const ally = { id: 55, hp: 10, max: 10, structure: 'Tower', i: START + 12, a: 12, b: 10 }
  g.allies = [ally]
  const h = g.party[0]
  assert.equal(act(g, { kind: 'follow', follow: { id: 55 } }), undefined)
  assert.deepEqual(h.follow, { id: 55 })
  for (let n = 0; n < 80 && Math.hypot(h.a - ally.a, h.b - ally.b) > 1.6; n++) step(g)
  assert.ok(h.a > 10)
  ally.hp = 0
  step(g)
  assert.equal(h.follow, null)
})


test('attack-move cursor priority chooses a nearby cursor target with hero fallback', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const h = g.party[0]
  const anchor = { id: 890, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  const nearHero = { id: 20, type: 'raider', i: START + 7, to: START + 7, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  const nearCursor = { id: 21, type: 'raider', i: START + 9, to: START + 9, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  g.units = [anchor, nearHero, nearCursor]
  assert.equal(act(g, { kind: 'attackMove', i: START + 9, a: 9, b: 10, priority: 'cursor' }), undefined)
  step(g)
  assert.equal(h.target, 21)
  assert.equal(act(g, { kind: 'stop' }), undefined)
  for (const u of g.units) if (u === nearCursor) { u.a = 15; u.b = 15; u.i = START + 15 + 5 * 31 }
  assert.equal(act(g, { kind: 'attackMove', i: START + 12, a: 12, b: 10, priority: 'cursor' }), undefined)
  step(g)
  assert.equal(h.target, 20, 'falls back to nearest to hero')
})

test('queued follow preserves ghost reservations and starts after construction', () => {
  for (const disappears of [false, true]) {
    const g = fresh('forest', 1, 6)
    g.gold = 100
    act(g, { kind: 'deploy', type: -1 })
    const h = g.party[0]
    g.allies = [{ id: 55, hp: 10, i: START + 12, a: 12, b: 10 }]
    assert.equal(act(g, { kind: 'build', i: START + 16, queue: true }), undefined)
    assert.equal(act(g, { kind: 'follow', follow: { id: 55 }, queue: true }), undefined)
    assert.deepEqual(h.orders.map(o => o.kind), ['build', 'follow'])
    if (disappears) g.allies = []
    for (let i = 0; i < 300 && h.orders.length; i++) step(g)
    assert.equal(g.towers[0].i, START + 16)
    assert.equal(h.orders.length, 0)
    assert.deepEqual(h.follow, disappears ? null : { id: 55 })
    if (disappears) assert.equal(h.reason, 'Follow target gone')
  }
})

test('queued construction takes over from standing builder orders', () => {
  for (const kind of ['hold', 'patrol', 'follow']) {
    const g = fresh('forest', 1, 6)
    g.gold = 100
    act(g, { kind: 'deploy', type: -1 })
    g.allies = [{ id: 55, hp: 10, i: START + 12, a: 12, b: 10 }]
    assert.equal(act(g, { kind, i: START + 12, follow: { id: 55 } }), undefined)
    step(g)
    assert.equal(act(g, { kind: 'build', i: START + 16, queue: true }), undefined)
    for (let i = 0; i < 300 && !g.towers.length; i++) step(g)
    assert.equal(g.towers[0]?.i, START + 16, kind)
    const h = g.party[0]
    assert.equal(h.orders.length, 0)
    assert.ok(!h.hold && !h.patrol && !h.follow)
  }
})

test('orders replace suspended intent without breaking the held pause', () => {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  const h = g.party[0]
  act(g, { kind: 'learn', slot: 2 })
  act(g, { kind: 'suspend', ticks: 30 })
  g.allies = [{ id: 55, hp: 10, i: START + 12, a: 12, b: 10 }]
  for (const order of [{ kind: 'follow', follow: { id: 55 } }, { kind: 'attackMove', i: START + 12 },
    { kind: 'stop' }, { kind: 'move', i: START + 10 }, { kind: 'cast', slot: 2, i: START + 8 }]) {
    assert.equal(act(g, order), undefined)
    step(g)
    assert.ok(h.suspendTicks > 0)
    assert.equal(h.a, 6)
    assert.equal(h.cool[2], 0)
  }
  act(g, { kind: 'suspend', suspended: false })
  step(g)
  assert.ok(h.cool[2] > 0)
  assert.equal(h.destination, null)
})
