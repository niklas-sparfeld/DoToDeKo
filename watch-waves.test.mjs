import test from 'node:test'
import assert from 'node:assert/strict'
import { checkpoints } from './public/checkpoints.js'
import { sectorEnd } from './public/world.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { spawnEnemy } from './tests/three-watches.mjs'
import { step } from './public/game.js'
import { freshEncounter, play } from './tests/forest.mjs'
import { threeWatchesNextTwo, threeWatchesNextGrant, threeWatchesWaves, tickThreeWatchesClock } from './public/three-watches.js'
import { forkedPathNextTwo, forkedPathNextGrant, forkedPathWaves, tickForkedPathClock } from './public/forked-path.js'
import { ironwoodNextTwo, ironwoodNextGrant, ironwoodWaves, tickIronwoodClock } from './public/ironwood.js'

const forests = [
  ['three-watches', 'threeWatches', threeWatchesWaves, threeWatchesNextTwo, threeWatchesNextGrant, tickThreeWatchesClock],
  ['forked-path', 'forkedPath', forkedPathWaves, forkedPathNextTwo, forkedPathNextGrant, tickForkedPathClock],
  ['ironwood', 'ironwood', ironwoodWaves, ironwoodNextTwo, ironwoodNextGrant, tickIronwoodClock],
]

for (const [id, key, waves, preview, grant, tick] of forests) {
  test(`${id} pays the advertised supply once after resuming at the deadline`, () => {
    const g = freshEncounter(id, { seats: [[1, -1], [2, -1]] })
    assert.equal(play(g, { kind: 'start' }), undefined)
    const supply = grant(g)
    const resources = () => [g.gold, buildingSlotUsage(g).team.cap]
    const [gold, slots] = resources()
    for (let n = 0; n < supply.inTicks - 1; n++) step(g)
    assert.equal(play(g, { kind: 'pause', paused: true }), undefined)
    for (let n = 0; n < 5; n++) step(g)
    assert.deepEqual(resources(), [gold, slots])
    assert.equal(grant(g).inTicks, 1)
    assert.equal(play(g, { kind: 'pause', paused: false }), undefined)
    step(g)
    assert.deepEqual(resources(), [gold + supply.gold, slots + supply.slots])
    step(g)
    assert.deepEqual(resources(), [gold + supply.gold, slots + supply.slots])
  })

  test(`${id} resolves the final leak before awarding victory`, () => {
    for (const remaining of [0, 1]) {
      const g = freshEncounter(id, { seats: [[1, -1]] })
      assert.equal(play(g, { kind: 'start' }), undefined)
      const state = g[key]
      const last = state.schedule.at(-1)
      assert.ok(last.leak > 0)
      state.schedule = []
      g.units = []
      g.hp = last.leak + remaining
      spawnEnemy(g, last.type, sectorEnd(g), { leak: last.leak })
      step(g)
      assert.equal(g.hp, remaining)
      assert.equal(g.phase, remaining ? 'plan' : 'lost')
      assert.equal(!!state.secured, !!remaining)
      if (remaining) assert.notEqual(play(g, { kind: 'start' }), undefined)
    }
  })

  for (const seats of [[[1, -1]], [[1, -1], [2, -1]]]) {
    const start = () => {
      const g = freshEncounter(id, { seed: 51, seats })
      assert.equal(play(g, { kind: 'start' }), undefined)
      return g
    }

    test(`${id} timed packets and horns for ${seats.length} seats`, () => {
      const g = start()
      const state = g[key]
      const interval = state.tuning.waveIntervalTicks
      const list = waves(g)
      // Check the forecast players see against the units that actually arrive.
      const expected = []
      let next
      for (let wave = 0; wave < list.length; wave++) {
        const forecast = preview({ ...g, wave })
        if (wave) assert.deepEqual(forecast.current, next)
        next = forecast.next
        assert.ok(forecast.current.packets.length > 0)
        for (const p of forecast.current.packets) {
          assert.ok(Number.isFinite(p.arrivalTicks) && p.arrivalTicks > 0)
          for (let n = 0; n < p.count; n++)
            expected.push([p.startTick + n * p.intervalTicks, wave, p.road, p.type])
        }
      }
      assert.equal(next, null)
      expected.sort((a, b) => a[0] - b[0])
      const actual = []
      const notices = []
      const end = Math.max(expected.at(-1)[0], state.tuning.grantLastTick)
      for (let t = 0; t <= end; t++) {
        state.combatTicks = t
        g.tick = t
        const advanced = tick(g)
        assert.equal(advanced, t > 0 && t % interval === 0 && t / interval < list.length)
        for (const u of g.units) actual.push([t, u.wave, u.road, u.type])
        g.units.length = 0
        for (const n of g.notices) if (n.kind === 'breach') notices.push([t, n.code, n.params?.wave])
        g.notices.length = 0
      }
      assert.equal(grant(g), null, 'no supplies advertised after the final grant')
      assert.deepEqual(actual, expected)
      assert.deepEqual(notices.filter(n => n[1] === 'waveBegins'),
        list.slice(1).map((_, i) => [(i + 1) * interval, 'waveBegins', i + 2]))
      assert.deepEqual(notices.filter(n => n[1] === 'watchShieldWarning').map(n => n[0]),
        key === 'threeWatches' ? [3 * interval] : [])
    })

    test(`${id} second horn retry for ${seats.length} seats`, () => {
      const g = start()
      const interval = g[key].tuning.waveIntervalTicks
      for (let i = 0; i < interval; i++) step(g)
      assert.equal(g.wave, 1)
      const checkpoint = checkpoints.get(g)
      assert.equal(checkpoint[key].combatTicks, interval)
      function playFromHorn() {
        for (let i = 0; i < 100; i++) step(g)
        return structuredClone([g[key], g.units, g.gold, g.spawned])
      }
      const uninterrupted = playFromHorn()
      function replay() {
        g.hp = 0
        step(g)
        assert.equal(play(g, { kind: 'reset' }), undefined)
        assert.equal(g.wave, 1)
        assert.deepEqual(g[key].schedule, checkpoint[key].schedule)
        assert.equal(g[key].combatTicks, checkpoint[key].combatTicks)
        return playFromHorn()
      }
      assert.deepEqual(replay(), uninterrupted)
      assert.deepEqual(replay(), uninterrupted)
    })
  }
}
