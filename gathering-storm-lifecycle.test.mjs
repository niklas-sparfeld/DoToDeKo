import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { freshGatheringStorm } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, isGatheringStorm, sectorEnd } from './public/world.js'
import { gatheringStormUnlocked, gladeSquareSites } from './public/gathering-storm-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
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

test('Gathering Storm retry keeps seed, trade, branches and combinations', () => {
  const camp = freshGatheringStorm(7, 'normal', 'journey', { reinforcementSeed: 98432 })
  const secret = structuredClone(camp.gatheringStorm.secret)
  assert.equal(secret.seed, 98432)
  deploy(camp, -1, 1)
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
  assert.deepEqual(camp.gatheringStorm.secret, secret)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(camp.gatheringStorm.weapons.length, 1)
  assert.equal(camp.gatheringStorm.weapons[0].recipe, 'storm-battery')
  assert.equal(camp.towers.filter(t => t.weapon === camp.gatheringStorm.weapons[0].id).length, 4)
  assert.equal(JSON.stringify(camp.gatheringStorm.army), checkpointArmy)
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
  for (const board of ['game', 'checkpoint']) {
    const broken = structuredClone(revealSave)
    broken[board].gatheringStorm.secret.schedule = []
    assert.equal(restoreState({}, broken), false)
  }
  const restored = {}
  assert.equal(restoreState(restored, revealSave), true)
  assert.equal(restored.gatheringStorm.phase, 'reveal')
  assert.equal(restored.gatheringStorm.army.length, g.gatheringStorm.army.length)
  assert.equal(restored.gatheringStorm.secret.schedule.length, 20)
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
