import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { freshIronwood } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, isIronwood, sectorEnd } from './public/world.js'
import { ironwoodUnlocked, gladeSquareSites } from './public/ironwood-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
import { legalCamp, winGreatwood, winThreeWatches, winForkedPath, secureForkedPath, secureThreeWatches } from './tests/forest.mjs'
import { act, deploy, stand, findSite, findStand, build, finishConstruction } from './tests/three-watches.mjs'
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

test('Camp opens The Ironwood only after a recorded Forked Path victory and preserves sibling outings', () => {
  const camp = legalCamp({
    seed: 7, difficulty: 'normal',
    gates: { west: { scouted: true, visited: true }, east: { scouted: true } },
    roles: [[1, -1], [2, -1]],
  })
  const campRoles = camp.party.map(h => [h.player, h.type])
  winGreatwood(camp)
  winThreeWatches(camp)
  assert.equal(ironwoodUnlocked(camp), false)
  assert.equal(act(camp, { kind: 'scoutIronwood' }), 'Trail locked')
  assert.equal(act(camp, { kind: 'departIronwood' }), 'Trail locked')
  assert.equal(act(camp, { kind: 'departForkedPath' }), undefined)
  secureForkedPath(camp)
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(ironwoodUnlocked(camp), true)
  assert.equal(act(camp, { kind: 'departIronwood' }), undefined)
  assert.equal(isIronwood(camp), true)
  assert.equal(camp.gold, rules.wave.forestRebalance.ironwood.gold)
  assert.equal(camp.hp, rules.wave.ironwood.hearts)
  assert.equal(camp.countdown, rules.wave.ironwood.planTicks)
  assert.ok(Number.isInteger(camp.seed) && camp.seed >= 0)
  assert.deepEqual(availableCharacters(camp), [-1, -2])
  assert.equal(camp.forkedPath, undefined)
  assert.equal(camp.threeWatches, undefined)
  assert.equal(camp.greatwood, undefined)
  camp.gold = 321
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.branch, undefined)
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(camp.greatwood.completed, true)
  assert.equal(camp.threeWatches.completed, true)
  assert.equal(camp.forkedPath.completed, true)
  assert.equal(camp.ironwood.parked.game.branch, 'ironwood')
  assert.equal(camp.ironwood.parked.game.gold, 321)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(camp)))), true)
  assert.equal(act(restored, { kind: 'departIronwood' }), undefined)
  assert.equal(restored.branch, 'ironwood')
  assert.equal(restored.gold, 321)
  assert.equal(act(restored, { kind: 'returnCamp' }), undefined)
  assert.equal(act(restored, { kind: 'departForkedPath' }), undefined)
  assert.equal(restored.branch, 'forked-path')
})

test('Ironwood seed is fresh from Forked Path and retry keeps seed, trade, branches and weapon', () => {
  const camp = legalCamp({ seed: 7, difficulty: 'normal', roles: [[1, -1]] })
  winGreatwood(camp)
  winThreeWatches(camp)
  assert.equal(act(camp, { kind: 'departForkedPath' }), undefined)
  const forkSeed = camp.seed
  secureForkedPath(camp)
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(act(camp, { kind: 'departIronwood' }), undefined)
  assert.notEqual(camp.seed, forkSeed)
  const firstSeed = camp.seed
  assert.equal(act(camp, { kind: 'trade', type: 'bowyer' }), undefined)
  camp.gold = 1500
  const anchor = squareAnchor(camp)
  assert.ok(anchor != null)
  assert.equal(act(camp, { kind: 'buildRecipe', recipe: 'storm-battery', i: anchor }), undefined)
  for (let n = 0; n < 1500 && !(camp.ironwood.weapons.length); n++) step(camp)
  assert.equal(camp.ironwood.weapons.length, 1)
  assert.equal(camp.ironwood.weapons[0].recipe, 'storm-battery')
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(act(camp, { kind: 'trade', type: 'rigger' }), 'Trade locked')
  assert.equal(act(camp, { kind: 'start' }), undefined)
  assert.equal(camp.phase, 'play')
  camp.hp = 0
  step(camp)
  assert.equal(camp.phase, 'lost')
  assert.equal(act(camp, { kind: 'reset' }), undefined)
  assert.equal(camp.phase, 'play')
  assert.equal(camp.seed, firstSeed)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(camp.ironwood.weapons.length, 1)
  assert.equal(camp.ironwood.weapons[0].recipe, 'storm-battery')
  assert.equal(camp.towers.filter(t => t.weapon === camp.ironwood.weapons[0].id).length, 4)
})

test('Ironwood standalone and Endless modes restore without Camp', () => {
  for (const mode of ['journey', 'endless']) {
    const a = freshIronwood(88, 'hard', mode)
    const b = freshIronwood(88, 'hard', mode)
    assert.deepEqual(snapshotState(a), snapshotState(b))
    assert.equal(a.mode, mode)
    assert.equal(a.branch, 'ironwood')
    if (mode === 'endless') assert.equal(a.world, 'ironwood')
    assert.equal(act(a, { kind: 'returnCamp' }), mode === 'endless' ? 'No camp in Endless' : undefined)
    if (mode === 'endless') {
      const restored = {}
      assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(a)))), true)
      assert.equal(restored.branch, 'ironwood')
      assert.equal(restored.world, 'ironwood')
      assert.equal(restored.mode, 'endless')
    }
  }
})

test('Ironwood mid-build recipe plans survive reload and complete deterministically', () => {
  const setup = () => {
    const g = freshIronwood(41)
    deploy(g, -1)
    assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
    g.gold = 1000
    const anchor = squareAnchor(g)
    assert.equal(act(g, { kind: 'buildRecipe', recipe: 'thorn-battery', i: anchor }), undefined)
    for (let n = 0; n < 300; n++) step(g)
    return g
  }
  const g = setup()
  assert.equal(g.ironwood.recipePlans.length, 1)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const uninterrupted = structuredClone(g)
  for (let n = 0; n < 500; n++) { step(g); step(uninterrupted) }
  const restored = freshIronwood(99)
  assert.equal(restoreState(restored, snapshot), true)
  for (let n = 0; n < 500; n++) step(restored)
  const pick = state => ({
    tick: state.tick, combat: state.ironwood.combatTicks, gold: state.gold,
    towers: state.towers.map(t => [t.i, t.type, t.owner, t.building, t.borrowed ?? false, t.weapon ?? null]),
    weapons: state.ironwood.weapons, plans: state.ironwood.recipePlans,
    orderCount: state.party[0]?.orders?.length ?? 0, hp: state.hp,
  })
  assert.deepEqual(pick(g), pick(uninterrupted))
  assert.deepEqual(pick(restored), pick(uninterrupted))
  assert.equal(restored.ironwood.weapons.length, 1)
  assert.equal(restored.ironwood.weapons[0].recipe, 'thorn-battery')
  assert.equal(restored.towers.filter(t => t.weapon != null).length, 4)
})
