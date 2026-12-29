import test from 'node:test'
import assert from 'node:assert/strict'
import { rules, waves, waveSize } from './public/config.js'
import { snapshotState, restoreState, enterGreatwood, enterThreeWatches } from './public/state.js'
import { mapAt, sectorEnd, buildableAt, greatwoodEntryTile } from './public/world.js'
import { step } from './public/sim.js'
import { stepLength } from './public/pathing.js'
import { damage, impact } from './public/combat.js'
import { greatwoodWaveSchedule, tickGreatwoodReveal } from './public/greatwood.js'
import { tickThreeWatchesClock } from './public/three-watches.js'
import { forkedPathSchedule } from './public/forked-path.js'
import { ironwoodSchedule } from './public/ironwood.js'
import { resolveGatheringStormRound, commitGatheringStorm } from './public/gathering-storm.js'
import { deriveWatchAuras, towerDamageWithAura, supportTowerIndices } from './public/watch-trades.js'
import { targetableUnit, detectorRange } from './public/invisible.js'
import { gladeSquareSites } from './public/ironwood-map.js'
import { towerAllowed } from './public/expedition.js'
import { FORESTS, play, legalCamp, secureGreatwood } from './tests/forest.mjs'

const type = id => rules.towers.findIndex(tower => tower.id === id)

function route(g, from, to = sectorEnd(g)) {
  const tiles = new Set()
  let at = from
  while (at !== to && Number.isInteger(at) && at >= 0 && !tiles.has(at)) {
    tiles.add(at)
    at = g.next[at]
  }
  assert.equal(at, to, 'entry reaches keep without routing through a loop')
  return tiles
}

test('fresh Deep Wood boards fit 47 × 117 and retain twenty waves across save and restore', () => {
  for (const spec of FORESTS) {
    for (const seed of [1, 7, 42, 101]) {
      const g = spec.fresh(seed)
      const map = mapAt(g, 0)
      assert.deepEqual([g.width, map.height], [47, 117], spec.id)
      assert.equal(waves(g).length, 20, spec.id)
      for (const entry of spec.entries(g)) route(g, entry)
      if (['ironwood', 'gathering-storm'].includes(spec.id)) {
        for (const glade of map.glades) assert.ok(gladeSquareSites(map, glade).length >= 3, glade.id)
      }
      const copy = {}
      assert.ok(restoreState(copy, snapshotState(g)), spec.id)
      assert.equal(copy.width, 47)
      assert.equal(waves(copy).length, 20)
      assert.deepEqual(copy.next, g.next)
    }
    const legacy = spec.fresh(42, 'normal', 'journey', null)
    const copy = {}
    assert.ok(restoreState(copy, snapshotState(legacy)), spec.id)
    assert.deepEqual([copy.width, mapAt(copy, 0).height], [63, 155])
    assert.equal(waves(copy).length, spec.id === 'greatwood' ? 26 : spec.id === 'gathering-storm' ? 10 : 8)
  }
})

test('a saved legacy Greatwood can connect to a fresh compact Three Watches', () => {
  const g = legalCamp()
  enterGreatwood(g, { revision: null })
  const before = mapAt(g, 0)
  assert.equal(g.continuation.yOffset, 165)
  const keep = before.keep
  secureGreatwood(g)
  enterThreeWatches(g)
  const map = mapAt(g, 0)
  assert.deepEqual(map.connections.south, { a: keep.col, b: 116 })
  assert.equal(g.continuation.forests[0].top, 117)
  assert.equal(g.continuation.forests[0].forestRevision, undefined)
  assert.equal(g.continuation.yOffset, 282)
  assert.equal(map.tree[(keep.row + 117) * g.width + keep.col], 0)
  const restored = {}
  assert.ok(restoreState(restored, snapshotState(g)))
  assert.deepEqual(restored.continuation, g.continuation)
})

test('the first immunities in every fresh forest are scheduled for wave five', () => {
  const [greatwood, watches, fork, iron, storm] = FORESTS.map(spec => spec.fresh(3))
  const gw = greatwood.greatwood
  assert.deepEqual(gw.tuning.windows, [6, 11, 15])
  assert.equal(gw.tuning.siegeWave, 16)
  assert.equal(greatwood.gold, 480)
  assert.equal(gw.tuning.slots, 140)
  const keep = sectorEnd(greatwood)
  const shoulder = []
  for (let row = -5; row < 2; row++)
    for (let col = -5; col <= 5; col++) {
      const tile = keep + row * greatwood.width + col
      if (buildableAt(greatwood, tile)) shoulder.push(tile)
    }
  assert.equal(shoulder.length, 16)
  for (let wave = 0; wave <= 4; wave++) {
    greatwood.wave = wave
    assert.equal(greatwoodWaveSchedule(greatwood).schedule.some(spawn => spawn.immune), wave === 4)
  }
  for (const [g, schedule] of [[fork, forkedPathSchedule(fork)], [iron, ironwoodSchedule(iron)]]) {
    assert.equal(schedule.find(spawn => spawn.immune)?.wave, 4)
    assert.equal(waves(g).length, 20)
  }
  assert.equal(storm.gatheringStorm.secret.schedule.find(round => round.groups.some(group => group.immune)).round, 4)
  assert.ok(storm.gatheringStorm.secret.schedule.every(round => round.groups.length > 0))
  assert.ok(storm.gatheringStorm.secret.schedule.at(-1).groups.some(group => group.type === 'storm-giant'))

  assert.equal(play(watches, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(play(watches, { kind: 'start' }), undefined)
  const state = watches.threeWatches
  assert.equal(state.schedule.find(spawn => spawn.immune)?.wave, 4)
  const firstShielded = state.schedule.find(spawn => spawn.protection)
  assert.equal(firstShielded.wave, 4)
  assert.equal(new Set(state.schedule.filter(spawn => spawn.protection && spawn.wave === 4).map(spawn => spawn.road)).size, 3)
  assert.equal(state.schedule.find(spawn => spawn.type === 'shade')?.wave, 4)
  state.combatTicks = 4 * state.tuning.waveIntervalTicks
  tickThreeWatchesClock(watches)
  assert.equal(waveSize(watches), watches.units.filter(u => u.wave === 4).length +
    state.schedule.filter(spawn => spawn.wave === 4).length)
  assert.equal(watches.units.find(unit => unit.tradeShield)?.tradeShield, 'full')
})

test('Greatwood aligns the late lead guards and pays each forward grant once', () => {
  const g = FORESTS[0].fresh(5)
  g.greatwood.phase = 'field'
  g.wave = 11
  const leads = new Map()
  for (const spawn of greatwoodWaveSchedule(g).schedule)
    if (!leads.has(spawn.band)) leads.set(spawn.band, spawn)
  const expectedArrivals = mapAt(g, 0).entries.map(entry => {
    const path = [...route(g, entry.b * g.width + entry.a), sectorEnd(g)]
    const distance = path.slice(1).reduce((sum, tile, index) => sum + stepLength(path[index], tile, g.width), 0)
    const lead = leads.get(entry.band)
    return lead.at + distance / rules.wave.enemies[lead.type].speed
  })
  assert.ok(Math.max(...expectedArrivals) - Math.min(...expectedArrivals) <= 1)

  g.greatwood.phase = 'reveal'
  g.greatwood.revealTicks = 1
  assert.ok(tickGreatwoodReveal(g))
  assert.equal(g.gold, 600)
  assert.equal(g.countdown, g.greatwood.tuning.reopenWindowTicks)
  assert.equal(tickGreatwoodReveal(g), false)

  g.phase = 'play'
  g.wave = 5
  g.greatwood.schedule = []
  g.greatwood.waveEndsAt = 0
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.wave, 6)
  assert.equal(g.gold, 720)
  step(g)
  assert.equal(g.gold, 720)
})

test('trade shields record allied aura and specialist hits, including ordinary splash, through reload', () => {
  const g = FORESTS[1].fresh(4)
  const tile = mapAt(g, 0).pathTiles.north[3]
  const bow = { id: 1, type: type('skipping-bow'), i: tile, level: 0 }
  const knot = { id: 2, type: type('knot-post'), i: tile + 1, level: 0 }
  const ox = { id: 1, type: 'ox', i: tile + g.width, to: tile + g.width, p: 0, hp: 480, tradeShield: 'full' }
  const second = { ...ox, id: 2 }
  g.units = [ox, second]
  const shot = { attack: 20, radius: 1 }
  const killer = { source: 'tower', player: 1 }
  damage(ox, shot)
  assert.equal(ox.hp, 480)
  damage(ox, towerDamageWithAura(g, bow, shot))
  damage(ox, towerDamageWithAura(g, bow, shot))
  assert.deepEqual(ox.tradeMarks, ['bowyer'])
  assert.equal(ox.hp, 480)
  const restored = {}
  assert.ok(restoreState(restored, snapshotState(g)))
  const [target, neighbor] = restored.units
  assert.deepEqual(target.tradeMarks, ['bowyer'])
  restored.towers = [knot, bow]
  const bonus = deriveWatchAuras(restored).get(bow.id)
  assert.deepEqual(bonus.trades, ['rigger'])
  impact(restored, target, towerDamageWithAura(restored, bow, shot, bonus), restored.width, killer)
  assert.ok(target.hp < 480 && neighbor.hp < 480)
  assert.equal(target.tradeShield, undefined)
  assert.equal(neighbor.tradeShield, undefined)
  const easy = { ...ox, tradeShield: 'partial', tradeMarks: [] }
  damage(easy, shot)
  assert.equal(easy.hp, 469)
})

test('locked solo and duplicate trades get a support plan and Eye while a mixed party gets neither loan', () => {
  const eye = rules.towers.findIndex(tower => tower.detect)
  const knot = type('knot-post')
  for (const picks of [['bowyer'], ['bowyer', 'bowyer'], ['bowyer', 'bellfounder']]) {
    const g = FORESTS[1].fresh(3)
    for (const [i, trade] of picks.entries()) {
      assert.equal(play(g, { kind: 'deploy', type: -1 }, i + 1), undefined)
      assert.equal(play(g, { kind: 'trade', type: trade }, i + 1), undefined)
    }
    assert.equal(towerAllowed(g, eye, 1), false)
    assert.equal(play(g, { kind: 'start' }), undefined)
    assert.equal(g.threeWatches.trades[1], 'bowyer')
    const expected = picks.includes('bellfounder') ? [] : [knot, eye].sort((a, b) => a - b)
    assert.deepEqual(supportTowerIndices(g), expected)
    assert.equal(towerAllowed(g, knot, 1), expected.includes(knot))
    const restored = {}
    assert.ok(restoreState(restored, snapshotState(g)))
    assert.deepEqual(supportTowerIndices(restored), expected)
  }
})

test('Resonator sonar exposes scouts continuously and loses coverage when the component is spent', () => {
  const g = FORESTS[3].fresh(5)
  const i = greatwoodEntryTile(g, { a: 31, b: 5 })
  const sonar = { type: type('resonator'), i, level: 0 }
  const shade = { type: 'shade', i: i + 2, to: i + 2, p: 0 }
  g.towers = [sonar]
  assert.equal(detectorRange(g, sonar), 3)
  assert.equal(targetableUnit(g, shade), true)
  sonar.weapon = 1
  assert.equal(targetableUnit(g, shade), false)
  const old = FORESTS[3].fresh(5, 'normal', 'journey', null)
  assert.equal(detectorRange(old, { ...sonar, weapon: undefined }), 0)
})

test('Storm scouts join the visible formation during planning and are counted once on commitment', () => {
  const g = FORESTS[4].fresh(1)
  g.gatheringStorm.round = 8
  resolveGatheringStormRound(g)
  const state = g.gatheringStorm
  const scout = state.army.find(group => group.type === 'shade')
  assert.ok(scout && state.newcomerIds.includes(scout.id))
  assert.equal(commitGatheringStorm(g), undefined)
  assert.equal(state.army.filter(group => group.id === scout.id).length, 1)
})
