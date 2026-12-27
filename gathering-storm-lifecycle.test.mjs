import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { freshGatheringStorm } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, isGatheringStorm, sectorEnd } from './public/world.js'
import { gatheringStormUnlocked, gladeSquareSites } from './public/gathering-storm-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
import { legalCamp, winGreatwood, winThreeWatches, winForkedPath, winIronwood } from './tests/forest.mjs'
import { act, deploy, stand, findSite, build, finishConstruction } from './tests/three-watches.mjs'
import { ironwoodSquareTiles } from './public/ironwood.js'

function squareAnchor(g) {
  const map = mapAt(g, 0)
  for (const glade of map.glades)
    for (const tile of gladeSquareSites(map, glade)) {
      const tiles = ironwoodSquareTiles(g, tile)
      if (tiles.every(i => buildableAt(g, i))) return tile
    }
  return null
}

test('Camp opens The Gathering Storm only after a recorded Ironwood victory and preserves sibling outings', () => {
  const camp = legalCamp({
    seed: 7, difficulty: 'normal',
    gates: { west: { scouted: true, visited: true }, east: { scouted: true } },
    roles: [[1, -1], [2, -1]],
  })
  const campRoles = camp.party.map(h => [h.player, h.type])
  winGreatwood(camp)
  winThreeWatches(camp)
  winForkedPath(camp)
  assert.equal(gatheringStormUnlocked(camp), false)
  assert.equal(act(camp, { kind: 'scoutGatheringStorm' }), 'Trail locked')
  assert.equal(act(camp, { kind: 'departGatheringStorm' }), 'Trail locked')
  assert.equal(act(camp, { kind: 'departIronwood' }), undefined)
  camp.ironwood.waveStarted = true
  camp.ironwood.schedule = []
  camp.units = []
  camp.phase = 'play'
  camp.countdown = 0
  step(camp)
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(gatheringStormUnlocked(camp), true)
  assert.equal(act(camp, { kind: 'departGatheringStorm' }), undefined)
  assert.equal(isGatheringStorm(camp), true)
  assert.equal(camp.gold, rules.wave.gatheringStorm.gold)
  assert.equal(camp.hp, rules.wave.gatheringStorm.hearts)
  assert.equal(camp.gatheringStorm.phase, 'plan')
  assert.equal(camp.gatheringStorm.army.length, 1)
  assert.equal(camp.gatheringStorm.ready && Object.keys(camp.gatheringStorm.ready).length, 0)
  assert.ok(Number.isInteger(camp.seed) && camp.seed >= 0)
  assert.deepEqual(availableCharacters(camp), [-1, -2])
  assert.equal(camp.forkedPath, undefined)
  assert.equal(camp.threeWatches, undefined)
  assert.equal(camp.greatwood, undefined)
  assert.equal(camp.ironwood, undefined)
  camp.gold = 321
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.branch, undefined)
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(camp.greatwood.completed, true)
  assert.equal(camp.threeWatches.completed, true)
  assert.equal(camp.forkedPath.completed, true)
  assert.equal(camp.ironwood.completed, true)
  assert.equal(camp.gatheringStorm.parked.game.branch, 'gathering-storm')
  assert.equal(camp.gatheringStorm.parked.game.gold, 321)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(camp)))), true)
  assert.equal(act(restored, { kind: 'departGatheringStorm' }), undefined)
  assert.equal(restored.branch, 'gathering-storm')
  assert.equal(restored.gold, 321)
  assert.equal(act(restored, { kind: 'returnCamp' }), undefined)
  assert.equal(act(restored, { kind: 'departIronwood' }), undefined)
  assert.equal(restored.branch, 'ironwood')
})

test('Gathering Storm seed is fresh from Ironwood and retry keeps seed, trade, branches and combinations', () => {
  const camp = legalCamp({ seed: 7, difficulty: 'normal', roles: [[1, -1]] })
  winGreatwood(camp)
  winThreeWatches(camp)
  winForkedPath(camp)
  winIronwood(camp)
  assert.equal(act(camp, { kind: 'departGatheringStorm' }), undefined)
  const stormSeed = camp.seed
  assert.equal(act(camp, { kind: 'trade', type: 'bowyer' }), undefined)
  camp.gold = 1500
  const anchor = squareAnchor(camp)
  assert.ok(anchor != null)
  assert.equal(act(camp, { kind: 'buildRecipe', recipe: 'storm-battery', i: anchor }), undefined)
  for (let n = 0; n < 2000 && !(camp.gatheringStorm.weapons.length); n++) step(camp)
  assert.equal(camp.gatheringStorm.weapons.length, 1)
  assert.equal(camp.gatheringStorm.weapons[0].recipe, 'storm-battery')
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(act(camp, { kind: 'trade', type: 'rigger' }), 'Trade locked')
  assert.equal(act(camp, { kind: 'ready' }), undefined)
  assert.equal(camp.gatheringStorm.phase, 'reveal')
  const checkpointArmy = JSON.stringify(camp.gatheringStorm.army)
  for (let n = 0; n < 60 && camp.gatheringStorm.phase === 'reveal'; n++) step(camp)
  assert.equal(camp.gatheringStorm.phase, 'fight')
  camp.hp = 0
  step(camp)
  assert.equal(camp.phase, 'lost')
  assert.equal(act(camp, { kind: 'reset' }), undefined)
  assert.equal(camp.phase, 'play')
  assert.equal(camp.gatheringStorm.phase, 'reveal')
  assert.equal(camp.seed, stormSeed)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(camp.gatheringStorm.weapons.length, 1)
  assert.equal(camp.gatheringStorm.weapons[0].recipe, 'storm-battery')
  assert.equal(camp.towers.filter(t => t.weapon === camp.gatheringStorm.weapons[0].id).length, 4)
  assert.equal(JSON.stringify(camp.gatheringStorm.army), checkpointArmy)
})

test('Gathering Storm standalone and Endless modes restore without Camp', () => {
  for (const mode of ['journey', 'endless']) {
    const a = freshGatheringStorm(88, 'hard', mode)
    const b = freshGatheringStorm(88, 'hard', mode)
    assert.deepEqual(snapshotState(a), snapshotState(b))
    assert.equal(a.mode, mode)
    assert.equal(a.branch, 'gathering-storm')
    if (mode === 'endless') assert.equal(a.world, 'gathering-storm')
    assert.equal(act(a, { kind: 'returnCamp' }), mode === 'endless' ? 'No camp in Endless' : undefined)
    if (mode === 'endless') {
      const restored = {}
      assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(a)))), true)
      assert.equal(restored.branch, 'gathering-storm')
      assert.equal(restored.world, 'gathering-storm')
      assert.equal(restored.mode, 'endless')
    }
  }
})

test('Gathering Storm resumes reveal and fight, keeps readiness and grants, and never duplicates reveals', () => {
  const g = freshGatheringStorm(47)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 1), undefined)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, 2), undefined)
  assert.equal(act(g, { kind: 'ready' }, 1), undefined)
  assert.equal(act(g, { kind: 'ready' }, 2), undefined)
  assert.equal(g.gatheringStorm.phase, 'reveal')
  // Reload mid-reveal and finish the reveal on both copies.
  const revealSave = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = {}
  assert.equal(restoreState(restored, revealSave), true)
  assert.equal(restored.gatheringStorm.phase, 'reveal')
  assert.equal(restored.gatheringStorm.army.length, g.gatheringStorm.army.length)
  assert.equal(restored.gatheringStorm.secret.schedule.length, 10)
  for (let n = 0; n < 60 && g.gatheringStorm.phase === 'reveal'; n++) { step(g); step(restored) }
  assert.equal(g.gatheringStorm.phase, 'fight')
  assert.equal(restored.gatheringStorm.phase, 'fight')
  assert.deepEqual(restored.gatheringStorm.army, g.gatheringStorm.army)
  for (let n = 0; n < 40; n++) { step(g); step(restored) }
  // Reload mid-fight and compare continued play.
  const fightSave = JSON.parse(JSON.stringify(snapshotState(g)))
  const resumed = {}
  assert.equal(restoreState(resumed, fightSave), true)
  const clone = structuredClone(g)
  for (let n = 0; n < 200; n++) { step(clone); step(resumed) }
  const pick = game => ({
    tick: game.tick, hp: game.hp, phase: game.phase, gold: game.gold,
    state: game.gatheringStorm.phase, round: game.gatheringStorm.round,
    army: game.gatheringStorm.army, secret: game.gatheringStorm.secret,
    release: game.gatheringStorm.release,
    units: game.units.map(unit => [unit.id, unit.type, unit.group, unit.i, unit.to, Math.round(unit.hp)]),
  })
  assert.deepEqual(pick(resumed), pick(clone))
  // Resolve and reload in the next planning phase: budget is not granted twice.
  const s = clone.gatheringStorm
  for (let n = 0; n < 2000 && s.phase === 'fight' && s.release.length; n++) step(clone)
  for (const unit of clone.units) unit.hp = 0
  clone.units = []
  s.release = []
  for (let n = 0; n < 10 && s.phase === 'fight'; n++) step(clone)
  assert.equal(s.phase, 'plan')
  const gold = clone.gold
  const restoredPlan = {}
  assert.equal(restoreState(restoredPlan, JSON.parse(JSON.stringify(snapshotState(clone)))), true)
  assert.equal(restoredPlan.gatheringStorm.round, 1)
  for (let n = 0; n < 80; n++) step(restoredPlan)
  assert.equal(restoredPlan.gold, gold)
  assert.equal(restoredPlan.gatheringStorm.round, 1)
})
