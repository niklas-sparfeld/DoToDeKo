import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, restoreState, step } from './public/game.js'
import { watches } from './tools/remote/watches.mjs'
import { freshThreeWatches } from './public/state.js'
import { THREE_WATCHES_ENTRIES, greatwoodEntryTile } from './public/world.js'
import { fixture, link, profiles, stats } from './tools/remote/scenario.mjs'

test('benchmark fixtures restore into repeatable, live multiplayer combat', () => {
  for (const world of ['camp', 'forest']) {
    const saved = fixture(world, 42, 2)
    assert.deepEqual(saved, fixture(world, 42, 2))
    const g = world === 'camp' ? fresh('camp') : fresh('endless', 1, 42, 'normal', 'forest')
    assert.ok(restoreState(g, JSON.parse(JSON.stringify(saved))))
    assert.deepEqual(g.party.map(p => p.player), [1, 2])
    assert.ok(g.camp ? g.camp.bots.length : g.units.length && g.towers.length)
    const start = g.tick
    for (let i = 0; i < 240; i++) step(g)
    assert.equal(g.tick, start + 240)
  }
})

test('seeded retransmissions block later SSE patches and release the backlog in order', () => {
  const trace = seed => {
    const stream = link(profiles.remote, seed, true)
    const times = Array.from({ length: 200 }, (_, i) => stream.arrival(i * 50))
    assert.ok(stream.retries > 0)
    assert.ok(times.some((t, i) => t === times[i - 1]))
    assert.ok(times.every((t, i) => !i || t >= times[i - 1]))
    return times
  }
  assert.deepEqual(trace(42), trace(42))
  assert.notDeepEqual(trace(42), trace(43))
  assert.equal(link(profiles.clean, 42, true).arrival(123), 123)
  assert.deepEqual(stats([500, 20, 40]), { n: 3, p50: 40, p95: 500, max: 500 })
})

test('World 12 stress save restores with open roads and sustained tower combat', () => {
  const g = freshThreeWatches(42, 'easy')
  assert.ok(restoreState(g, JSON.parse(JSON.stringify(watches(42, 2)))))
  assert.equal(g.towers.length, 99)
  assert.equal(g.party.length, 2)
  assert.ok(g.units.length >= 60)
  assert.deepEqual(new Set(g.units.map(u => u.road)), new Set(['north', 'middle', 'south']))
  for (const entry of THREE_WATCHES_ENTRIES) assert.ok(g.next[greatwoodEntryTile(g, entry)] >= 0)
  const before = g.units.length
  let fired = false
  for (let i = 0; i < 120; i++) {
    step(g)
    if (g.shots.length) fired = true
  }
  assert.ok(fired && g.units.length > 0 && g.units.length < before)
})
