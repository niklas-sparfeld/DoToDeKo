import test from 'node:test'
import assert from 'node:assert/strict'
import { checkpoints } from './public/checkpoints.js'
import { step } from './public/game.js'
import { freshEncounter, play } from './tests/forest.mjs'
import { threeWatchesWavePackets, threeWatchesWaves, tickThreeWatchesClock } from './public/three-watches.js'
import { forkedPathWavePackets, forkedPathWaves, tickForkedPathClock } from './public/forked-path.js'
import { ironwoodWavePackets, ironwoodWaves, tickIronwoodClock } from './public/ironwood.js'

const forests = [
  ['three-watches', 'threeWatches', threeWatchesWaves, threeWatchesWavePackets, tickThreeWatchesClock],
  ['forked-path', 'forkedPath', forkedPathWaves, forkedPathWavePackets, tickForkedPathClock],
  ['ironwood', 'ironwood', ironwoodWaves, ironwoodWavePackets, tickIronwoodClock],
]

for (const [id, key, waves, packets, tick] of forests) {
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
      const expected = list.flatMap((_, wave) => packets(g, wave).flatMap(p =>
        Array.from({ length: p.count }, (_, n) =>
          [p.startTick + n * p.intervalTicks, wave, p.road, p.type])))
      expected.sort((a, b) => a[0] - b[0])
      const actual = []
      const notices = []
      for (let t = 0; t <= expected.at(-1)[0]; t++) {
        state.combatTicks = t
        g.tick = t
        const advanced = tick(g)
        assert.equal(advanced, t > 0 && t % interval === 0 && t / interval < list.length)
        for (const u of g.units) actual.push([t, u.wave, u.road, u.type])
        g.units.length = 0
        for (const n of g.notices) if (n.kind === 'breach') notices.push([t, n.code, n.params?.wave])
        g.notices.length = 0
      }
      assert.deepEqual(actual, expected)
      assert.deepEqual(notices.filter(n => n[1] === 'waveBegins'),
        list.slice(1).map((_, i) => [(i + 1) * interval, 'waveBegins', i + 2]))
      assert.deepEqual(notices.filter(n => n[1] === 'watchShieldWarning').map(n => n[0]),
        key === 'threeWatches' ? [3 * interval] : [])
    })

    test(`${id} second horn retry for ${seats.length} seats`, () => {
      const g = start()
      for (let i = 0; i < g[key].tuning.waveIntervalTicks + 2; i++) step(g)
      assert.equal(g.wave, 1)
      const checkpoint = checkpoints.get(g)
      function replay() {
        g.hp = 0
        step(g)
        assert.equal(play(g, { kind: 'reset' }), undefined)
        assert.equal(g.wave, 1)
        assert.deepEqual(g[key].schedule, checkpoint[key].schedule)
        assert.equal(g[key].combatTicks, checkpoint[key].combatTicks)
        for (let i = 0; i < 100; i++) step(g)
        return structuredClone([g[key], g.units, g.gold, g.spawned])
      }
      assert.deepEqual(replay(), replay())
    })
  }
}
