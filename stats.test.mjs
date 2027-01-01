import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, W, snapshotState, restoreState } from './public/game.js'
import { rules } from './public/config.js'
import { cell } from './public/world.js'
import { creditKill, killStatsFor, worldNumber, normalizePlayerStats } from './public/stats.js'
import { act, start, heroWorld } from './tests/helpers.mjs'

const empty = { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 }

function duelTarget(g, type, a, b, hp = 1, extra = {}) {
  const i = cell(a, b, g.width)
  return {
    id: ++g.serial, type, a, b, i, to: i, p: 0,
    hp, max: Math.max(hp, 42), ready: 1e9, sector: 1, ...extra,
  }
}

test('hero kills credit minions and heroes to the controlling player', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  start(g)
  const h = g.party[0]
  Object.assign(h, { a: 10, b: 10, i: cell(10, 10, g.width), to: cell(10, 10, g.width), destination: null, target: null, orders: [] })

  const guard = duelTarget(g, 'guard', 10.5, 10, 1)
  g.units = [guard]
  assert.equal(act(g, { kind: 'cast', slot: 0, i: guard.i, a: guard.a, b: guard.b }, 1), undefined)
  assert.deepEqual(killStatsFor(g, 1), { ...empty, minionKills: 1 })
  assert.deepEqual(killStatsFor(g, 2), empty)

  h.cool[0] = 0
  const rook = duelTarget(g, 'champion', 10.5, 10, 1)
  g.units = [rook]
  assert.equal(act(g, { kind: 'cast', slot: 0, i: rook.i, a: rook.a, b: rook.b }, 1), undefined)
  assert.deepEqual(killStatsFor(g, 1), { ...empty, minionKills: 1, heroKills: 1 })
})

test('tower kills credit the tower owner separately from character kills', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const pad = START + 22 + 2 * W
  assert.equal(act(g, { kind: 'build', i: pad }, 2), undefined)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].owner, 2)
  Object.assign(g.towers[0], { building: 0, ready: 0 })
  g.reviveAt = 1e9
  for (const u of g.allies) u.ready = 1e9
  const guard = duelTarget(g, 'guard', 22, 10.5, 1)
  g.units = [guard]
  start(g)
  step(g)
  assert.equal(guard.hp, 0)
  assert.deepEqual(killStatsFor(g, 2), { ...empty, towerMinionKills: 1 })
  assert.deepEqual(killStatsFor(g, 1), empty)
})

test('kills are stored per destination world and survive snapshots', () => {
  const g = heroWorld('forest', 6)
  assert.equal(worldNumber(g), 1)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  g.mode = 'endless'
  g.area = 'forest'
  start(g)
  const h = g.party[0]
  Object.assign(h, { a: 10, b: 10, i: cell(10, 10, g.width), to: cell(10, 10, g.width), destination: null, target: null, orders: [] })
  const first = duelTarget(g, 'raider', 10.5, 10, 1)
  g.units = [first]
  assert.equal(act(g, { kind: 'cast', slot: 0, i: first.i, a: first.a, b: first.b }, 1), undefined)

  g.wave = rules.wave.forest.length
  assert.equal(worldNumber(g), 2)
  h.cool[0] = 0
  const second = duelTarget(g, 'raider', 10.5, 10, 1)
  g.units = [second]
  assert.equal(act(g, { kind: 'cast', slot: 0, i: second.i, a: second.a, b: second.b }, 1), undefined)
  assert.equal(g.playerStats[1][1].minionKills, 1)
  assert.equal(g.playerStats[2][1].minionKills, 1)
  assert.deepEqual(killStatsFor(g, 1, 1), { ...empty, minionKills: 1 })
  assert.deepEqual(killStatsFor(g, 1, 2), { ...empty, minionKills: 1 })

  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest')
  assert.equal(restoreState(restored, saved), true)
  assert.deepEqual(restored.playerStats, g.playerStats)
  const builder = { player: 1 }
  const firstCampaign = fresh('journey', 1, 7)
  creditKill(firstCampaign, { type: 'raider' }, { ...builder, source: 'self' })
  assert.equal(firstCampaign.playerStats[1][1].minionKills, 1)
  const secondCampaign = fresh('journey', 1, 7, 'normal', undefined, 'mosswood-pass')
  assert.equal(secondCampaign.frontier, 2)
  creditKill(secondCampaign, { type: 'guard' }, { ...builder, source: 'self' })
  assert.equal(secondCampaign.playerStats[2][1].minionKills, 1)
  assert.equal(secondCampaign.playerStats[1], undefined)
  assert.equal(worldNumber(fresh('ruins')), 1)
  assert.equal(worldNumber(fresh('camp')), 1)
  assert.deepEqual(normalizePlayerStats({ 1: { 1: { minionKills: 3, heroKills: -1, towerHeroKills: 'x' } }, 0: { 1: { heroKills: 2 } } }), {
    1: { 1: { ...empty, minionKills: 3 } },
  })
})

test('Timberwatch player kills count as hero kills and bot kills credit nobody', () => {
  const g = fresh('camp')
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  const me = g.party[0]
  const foe = g.camp.bots.find(f => f.team === 1)
  g.camp.bots = [foe]
  Object.assign(me, { a: 20, b: 10 })
  Object.assign(foe, { a: 16, b: 10, hp: 40, plan: null })
  assert.equal(act(g, {
    kind: 'campInput',
    input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: true },
  }, 1), undefined)
  step(g)
  assert.equal(foe.hp, 0)
  assert.deepEqual(killStatsFor(g, 1), { ...empty, heroKills: 1 })

  const passive = fresh('camp')
  assert.equal(act(passive, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  for (let n = 0; n < 300 && passive.camp.winner === null; n++) step(passive)
  assert.deepEqual(passive.playerStats, {})
})
