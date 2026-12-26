import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, preview, snapshotState, restoreState } from './public/game.js'
import { freshThreeWatches } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, boardTiles, sectorEnd, x, y, isThreeWatches } from './public/world.js'
import { threeWatchesUnlocked } from './public/three-watches-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
import { reach } from './tests/journey.mjs'
import { legalCamp, secureGreatwood, winGreatwood } from './tests/forest.mjs'
import { act, deploy, stand, gladeTiles, findSite, nearestRoad, findStand, build, finishConstruction, spawnEnemy } from './tests/three-watches.mjs'

test('Camp opens the new trail only from a recorded Greatwood victory and restores prior roles', () => {
  const camp = legalCamp({
    seed: 7,
    difficulty: 'normal',
    gates: { west: { scouted: true, visited: true }, east: { scouted: true } },
    roles: [[1, -1], [2, 0], [3, 1]],
  })
  // Visiting or scouting the Greatwood is not a victory.
  assert.equal(act(camp, { kind: 'scout', type: 'greatwood' }), undefined)
  assert.equal(threeWatchesUnlocked(camp), false)
  assert.equal(act(camp, { kind: 'departThreeWatches' }), 'Trail locked')
  const campRoles = camp.party.map(h => [h.player, h.type])
  // Winning the Greatwood through its siege and returning to Camp unlocks it.
  assert.equal(act(camp, { kind: 'departGreatwood' }), undefined)
  secureGreatwood(camp)
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(threeWatchesUnlocked(camp), true)
  assert.equal(act(camp, { kind: 'departThreeWatches' }), undefined)
  assert.equal(isThreeWatches(camp), true)
  assert.equal(camp.gold, 360)
  assert.equal(camp.hp, 24)
  assert.equal(camp.countdown, 600)
  assert.ok(Number.isInteger(camp.seed) && camp.seed >= 0)
  assert.deepEqual(camp.party.map(h => h.type).every(type => type === -1 || type === -2), true)
  assert.deepEqual(availableCharacters(camp), [-1, -2])
  assert.equal(camp.greatwood, undefined)
  // Return to Camp restores hero/worker roles and the saved Camp fields.
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.branch, undefined)
  assert.equal(camp.area, 'camp')
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(camp.greatwood.completed, true)
  assert.equal(camp.threeWatches.parked.game.branch, 'three-watches')
  const saved = JSON.parse(JSON.stringify(snapshotState(camp)))
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'departThreeWatches' }), undefined)
  assert.equal(restored.branch, 'three-watches')
})

test('three-watches seed is fresh from Greatwood and retry keeps it and locked trades', () => {
  const camp = legalCamp({ seed: 7, difficulty: 'normal', roles: [[1, -1]] })
  winGreatwood(camp)
  assert.equal(act(camp, { kind: 'departGreatwood' }), undefined)
  const greatwoodSeed = camp.seed
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(act(camp, { kind: 'departThreeWatches' }), undefined)
  assert.notEqual(camp.seed, greatwoodSeed)
  const firstSeed = camp.seed
  assert.equal(act(camp, { kind: 'trade', type: 'bowyer' }), undefined)
  // Lock on first specialist reservation; the pick survives retry.
  const site = findSite(camp, 1, rules.towers.findIndex(t => t.id === 'skipping-bow'))
  assert.notEqual(site, null)
  stand(camp, 1, findStand(camp, 1, site, rules.towers.findIndex(t => t.id === 'skipping-bow')))
  assert.equal(act(camp, { kind: 'build', i: site, type: rules.towers.findIndex(t => t.id === 'skipping-bow') }), undefined)
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(act(camp, { kind: 'trade', type: 'rigger' }), 'Trade locked')
  assert.equal(act(camp, { kind: 'start' }), undefined)
  assert.equal(camp.phase, 'play')
  // Simulate a loss and retry from the wave-start checkpoint.
  camp.hp = 0
  step(camp)
  assert.equal(camp.phase, 'lost')
  assert.equal(act(camp, { kind: 'reset' }), undefined)
  assert.equal(camp.phase, 'play')
  assert.equal(camp.seed, firstSeed)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(tradeLocked(camp, 1), true)
})

test('Deterministic restore matches uninterrupted play across a grant and a lightning strike', () => {
  function setup() {
    const g = freshThreeWatches(41)
    deploy(g, -1)
    act(g, { kind: 'trade', type: 'bellfounder' })
    const bell = rules.towers.findIndex(t => t.id === 'thunder-bell')
    const tile = build(g, 1, bell)
    finishConstruction(g)
    act(g, { kind: 'start' })
    // Advance just before the first grant (200) and set up an enemy in view.
    for (let n = 0; n < 195; n++) step(g)
    g.threeWatches.schedule = [...g.threeWatches.schedule]
    const road = nearestRoad(g, tile)
    const ox = spawnEnemy(g, 'ox', road, { a: x(road, g.width), b: y(road, g.width) })
    g.towers[0].ready = g.tick
    return { g, ox }
  }
  const { g } = setup()
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const uninterrupted = structuredClone(g)
  for (let n = 0; n < 10; n++) {
    step(g)
    step(uninterrupted)
  }
  const restored = freshThreeWatches(99)
  assert.equal(restoreState(restored, snapshot), true)
  for (let n = 0; n < 10; n++) step(restored)
  const pick = state => ({
    tick: state.tick, combat: state.threeWatches.combatTicks, nextGrant: state.threeWatches.nextGrant,
    gold: state.gold, slots: state.threeWatches.tuning.slots, hp: state.hp,
    wave: state.wave, schedule: state.threeWatches.schedule,
    towers: state.towers, units: state.units, shots: state.shots,
    trades: state.threeWatches.trades, locks: state.threeWatches.lockedTrades,
  })
  assert.deepEqual(pick(g), pick(uninterrupted))
  assert.deepEqual(pick(restored), pick(uninterrupted))
  assert.equal(restored.gold, uninterrupted.gold)
  assert.equal(restored.threeWatches.nextGrant, uninterrupted.threeWatches.nextGrant)
})

test('retry restores the current wave checkpoint and keeps seat history and trades', () => {
  const g = freshThreeWatches(51)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  act(g, { kind: 'trade', type: 'rigger' }, 1)
  act(g, { kind: 'trade', type: 'bowyer' }, 2)
  assert.equal(act(g, { kind: 'start' }), undefined)
  for (let n = 0; n < 950; n++) step(g)
  assert.equal(g.wave, 1, 'second wave horn reached after 45s')
  const before = JSON.parse(JSON.stringify(snapshotState(g))).checkpoint
  // Lose later in wave 2.
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.equal(g.wave, before.wave)
  assert.equal(g.threeWatches.combatTicks, before.threeWatches.combatTicks)
  assert.equal(g.seed, 51)
  assert.equal(tradeFor(g, 1), 'rigger')
  assert.equal(tradeFor(g, 2), 'bowyer')
  assert.equal(tradeLocked(g, 1), true)
  assert.equal(g.threeWatches.schedule.length, before.threeWatches.schedule.length)
  const savedCheckpoint = snapshotState(g).checkpoint
  assert.equal('savedCamp' in savedCheckpoint, false, 'checkpoint contains battlefield state only')
})

test('a lethal leak on the next horn keeps the last playable checkpoint', () => {
  const g = freshThreeWatches(53)
  deploy(g)
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.hp = 1
  g.threeWatches.combatTicks = g.threeWatches.tuning.waveIntervalTicks - 1
  g.threeWatches.schedule = g.threeWatches.schedule.filter(s => s.wave > 0)
  spawnEnemy(g, 'ox', sectorEnd(g))
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.ok(g.hp > 0)
  assert.equal(g.wave, 0)
  step(g)
  assert.equal(g.phase, 'play')
})
