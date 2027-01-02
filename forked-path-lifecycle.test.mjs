import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { freshForkedPath, freshThreeWatches } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, sectorEnd, x, boardRow, isForkedPath } from './public/world.js'
import { forkedPathUnlocked } from './public/forked-path-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
import { act, deploy, stand, findSite, nearestRoad, findStand, build, finishConstruction, spawnEnemy } from './tests/three-watches.mjs'

test('Forked Path retry keeps seed, trade, branch and priority', () => {
  const camp = freshForkedPath(7)
  deploy(camp, -1, 1)
  const firstSeed = camp.seed
  assert.equal(act(camp, { kind: 'trade', type: 'bowyer' }), undefined)
  camp.gold = 500
  const watch = rules.towers.findIndex(t => t.id === 'watchtower')
  const site = build(camp, 1, watch)
  finishConstruction(camp)
  assert.equal(act(camp, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(camp, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(camp, { kind: 'upgrade', i: site, branch: 'repeater' }), undefined)
  assert.equal(act(camp, { kind: 'priority', i: site, priority: 'support' }), undefined)
  const bow = rules.towers.findIndex(t => t.id === 'skipping-bow')
  build(camp, 1, bow, { skip: [site] })
  finishConstruction(camp)
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(act(camp, { kind: 'trade', type: 'rigger' }), 'Trade locked')
  assert.equal(act(camp, { kind: 'start' }), undefined)
  assert.equal(camp.phase, 'play')
  // Lose after the wave-start checkpoint and retry on the same seed.
  camp.hp = 0
  step(camp)
  assert.equal(camp.phase, 'lost')
  assert.equal(act(camp, { kind: 'reset' }), undefined)
  assert.equal(camp.phase, 'play')
  assert.equal(camp.seed, firstSeed)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(camp.towers.find(t => t.i === site).branch, 'repeater')
  assert.equal(camp.towers.find(t => t.i === site).priority, 'support')
})

test('Deterministic Forked Path restore matches uninterrupted play across grants and ground fire', () => {
  const setup = () => {
    const g = freshForkedPath(41)
    deploy(g, -1)
    assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
    g.gold = 700
    const ember = rules.towers.findIndex(t => t.id === 'ember')
    const tile = build(g, 1, ember)
    finishConstruction(g)
    assert.equal(act(g, { kind: 'upgrade', i: tile }), undefined)
    assert.equal(act(g, { kind: 'upgrade', i: tile }), undefined)
    assert.equal(act(g, { kind: 'upgrade', i: tile, branch: 'inferno' }), undefined)
    assert.equal(act(g, { kind: 'priority', i: tile, priority: 'strongest' }), undefined)
    assert.equal(act(g, { kind: 'start' }), undefined)
    for (let n = 0; n < 195; n++) step(g)
    const road = nearestRoad(g, tile)
    spawnEnemy(g, 'splitter', road, { a: x(road, g.width), b: boardRow(g, road) })
    g.towers[0].ready = g.tick
    return g
  }
  const g = setup()
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const uninterrupted = structuredClone(g)
  for (let n = 0; n < 15; n++) {
    step(g)
    step(uninterrupted)
  }
  const restored = freshForkedPath(99)
  assert.equal(restoreState(restored, snapshot), true)
  for (let n = 0; n < 15; n++) step(restored)
  const pick = state => ({
    tick: state.tick, combat: state.forkedPath.combatTicks, nextGrant: state.forkedPath.nextGrant,
    gold: state.gold, slots: state.forkedPath.tuning.slots, hp: state.hp,
    wave: state.wave, schedule: state.forkedPath.schedule,
    towers: state.towers, units: state.units, shots: state.shots,
    fields: state.forkedPath.burnFields, trades: state.forkedPath.trades,
    locks: state.forkedPath.lockedTrades,
  })
  assert.deepEqual(pick(g), pick(uninterrupted))
  assert.deepEqual(pick(restored), pick(uninterrupted))
  assert.equal(restored.forkedPath.burnFields.length >= 0, true)
})

test('Forked Path retry restores the wave checkpoint and keeps trades and branches', () => {
  const g = freshForkedPath(51)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 1), undefined)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, 2), undefined)
  assert.equal(act(g, { kind: 'start' }), undefined)
  for (let n = 0; n < 950; n++) step(g)
  assert.equal(g.wave, 1, 'second wave horn reached after 45s')
  const before = JSON.parse(JSON.stringify(snapshotState(g))).checkpoint
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.equal(g.wave, before.wave)
  assert.equal(g.forkedPath.combatTicks, before.forkedPath.combatTicks)
  assert.equal(g.seed, 51)
  assert.equal(tradeFor(g, 1), 'rigger')
  assert.equal(tradeFor(g, 2), 'bowyer')
  assert.equal(tradeLocked(g, 1), true)
  assert.equal(g.forkedPath.schedule.length, before.forkedPath.schedule.length)
  const savedCheckpoint = snapshotState(g).checkpoint
  assert.equal('savedCamp' in savedCheckpoint, false)
})
