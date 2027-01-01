import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { freshIronwood } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, isIronwood, sectorEnd } from './public/world.js'
import { ironwoodUnlocked, gladeSquareSites } from './public/ironwood-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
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

test('Ironwood retry keeps seed, trade, branches and weapon', () => {
  const camp = freshIronwood(7)
  deploy(camp, -1, 1)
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
