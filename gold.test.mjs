import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, snapshotState, restoreState, depart } from './public/game.js'
import { initializeAct1 } from './public/fresh.js'
import { awardBounty, availableGold, personalGold, sharedGold, spendGold } from './public/gold.js'
import { rules } from './public/config.js'
import { damage } from './public/combat.js'
import { reap } from './public/rewards.js'
import { act } from './tests/helpers.mjs'

test('tower kills reserve half for the owner and unattributed kills stay shared', () => {
  const g = fresh('journey', 1, 7)
  const before = g.gold
  const reward = rules.wave.enemies.raider.reward
  const creep = { type: 'raider', hp: 0, i: 21, to: 22, p: 0 }
  g.units = [
    { ...creep, id: 1, killedBy: { player: 2, source: 'tower' } },
    { ...creep, id: 2 },
    { ...creep, id: 3, unpaid: true, killedBy: { player: 1, source: 'self' } },
  ]
  reap(g)
  assert.equal(availableGold(g, 1), before + reward * 1.5)
  assert.equal(availableGold(g, 2), before + reward * 2)
  assert.equal(personalGold(g, 2), reward / 2)
})

test('odd bounties, personal-first spending and failed payments conserve gold', () => {
  const g = { gold: 0 }
  awardBounty(g, 7, 1)
  awardBounty(g, 3, 2)
  assert.equal(sharedGold(g), 5)
  assert.equal(spendGold(g, 1, 2), true)
  assert.equal(sharedGold(g), 5)
  assert.equal(personalGold(g, 1), 1.5)
  assert.equal(spendGold(g, 1, 6), true)
  assert.equal(sharedGold(g), 0.5)
  assert.equal(spendGold(g, 1, 1), false)
  assert.equal(spendGold(g, 2, 2), true)
  assert.equal(g.gold, 0)
  assert.equal(sharedGold(g), 0)
})

test('personal gold follows a seat through reconnect and save, and expires with the land', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  awardBounty(g, 5, 1)
  depart(g, 1)
  const restored = {}
  const saved = snapshotState(g)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(personalGold(restored, 1), 2.5)
  initializeAct1(restored)
  assert.equal(personalGold(restored, 1), 0)
  assert.equal(sharedGold(restored), restored.gold)
  for (const bad of [-1, 0.25, g.gold + 1]) {
    saved.game.personalGold = { 1: bad }
    assert.equal(restoreState({}, saved), false)
  }
  delete saved.game.personalGold
  assert.equal(restoreState({}, saved), true)
})

test('simultaneous splitter deaths keep roster order and leave scheduled spawns and rewards independent', () => {
  const g = fresh('journey', 1, 7)
  const before = g.gold, released = g.spawned
  const { split } = rules.wave.enemies.splitter
  const reward = rules.wave.enemies.raider.reward + rules.wave.enemies.splitter.reward
  const parent = { type: 'splitter', hp: 0, i: 21, to: 22, p: 0.6, killedBy: { player: 2, source: 'tower' } }
  const survivor = { id: 17, type: 'raider', hp: 10 }
  const paid = { id: 12, type: 'raider', hp: 1, i: 21, to: 22, p: 0 }
  damage(paid, { attack: 10 }, null, 'tower', { player: 2, source: 'tower' })
  g.units = [{ ...parent, id: 9 }, survivor, paid, { ...parent, id: 2, unpaid: true }]
  reap(g)
  reap(g)
  assert.equal(g.spawned, released)
  assert.equal(g.gold, before + reward)
  assert.equal(personalGold(g, 2), reward / 2)
  assert.equal(g.units[0], survivor)
  assert.equal(new Set(g.units.map(u => u.id)).size, 1 + 2 * split.count)
  assert.deepEqual(g.units.slice(1).map(u => u.parent), [9, 2].flatMap(id => Array(split.count).fill(id)))
})
