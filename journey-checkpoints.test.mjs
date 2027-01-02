import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, W, snapshotState, restoreState, builtBuilds, sectorEnd, sectorStart } from './public/game.js'
import { rules, waveSize, heroStats } from './public/config.js'
import { saveCheckpoint } from './public/state.js'
import { station } from './public/units.js'
import { start, act as play } from './tests/helpers.mjs'
import { tile, walkTo, reach } from './tests/journey.mjs'

function nearKeep(g, i) {
  const keep = sectorEnd(g)
  return Math.abs((i % g.width) - (keep % g.width)) <= 3 &&
    Math.abs(Math.floor(i / g.width) - Math.floor(keep / g.width)) <= 1
}

test('an isolated destination loss restores the reveal checkpoint and keeps the builder', () => {
  const g = reach(4, 7)
  assert.equal(g.standalone, 'sunken-road')
  assert.equal(g.area, 'ruins')
  assert.equal(g.frontier, 4)
  assert.equal(g.width, W)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const goldAtReveal = g.gold
  const pad = tile(g, 4, START + 22 + 2 * W)
  walkTo(g, tile(g, 4, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
  start(g)
  const nexus = g.allies.find(u => u.structure === 'Nexus')
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, 4)
  assert.equal(g.area, 'ruins')
  assert.equal(g.width, W)
  assert.equal(g.gold, goldAtReveal)
  assert.equal(g.towers.length, 0)
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.ok(nearKeep(g, g.party[0].i))
})

test('a lost destination restores the exact saved checkpoint, rolling back later progress', () => {
  const g = reach(4, 7)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const pad = tile(g, 4, START + 22 + 2 * W)
  walkTo(g, tile(g, 4, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: pad }), undefined)
  saveCheckpoint(g)
  const goldAtCheckpoint = g.gold
  const hpAtCheckpoint = g.hp
  const padLocal = pad
  const tower = g.towers[0]
  assert.equal(tower.level, 1)

  // Later work and damage are rolled back to the saved checkpoint.
  g.gold = 0
  g.hp = 1
  g.towers[0].level = 2
  g.phase = 'lost'
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, 4)
  assert.equal(g.area, 'ruins')
  assert.equal(g.gold, goldAtCheckpoint)
  assert.equal(g.hp, hpAtCheckpoint)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, padLocal)
  assert.equal(g.towers[0].level, 1)
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  assert.ok(nearKeep(g, g.party[0].i))
})

test('a lost journey before the first reveal restores the world and keeps the deployed character', () => {
  const g = fresh('journey')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  start(g)
  g.gold = 0
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  const seed = g.seed
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual({ ...g, party: [] }, fresh('journey', 1, seed))
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.ok(nearKeep(g, g.party[0].i))
})

test('a lost world respawns present seats at its keep as the characters they had at defeat', () => {
  const g = reach(4, 7)
  assert.equal(play(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(play(g, { kind: 'deploy', type: 1 }, 2), undefined)
  Object.assign(g.party[0], station(sectorStart(g), g.width, g.height))
  Object.assign(g.party[1], station(sectorStart(g) + 1, g.width, g.height))
  g.gold = 0
  g.hp = 1
  g.party[0].respawn = 40
  g.party[1].hp = 0
  g.phase = 'lost'
  assert.equal(play(g, { kind: 'reset' }), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, 0)
  assert.equal(g.hp, rules.wave.hearts)
  assert.deepEqual(g.party.map(h => [h.player, h.type]), [[1, 0], [2, 1]])
  for (const h of g.party) {
    assert.equal(h.respawn, 0)
    assert.equal(h.hp, heroStats(h).hp)
    assert.ok(nearKeep(g, h.i))
  }
  assert.notEqual(g.party[0].i, g.party[1].i)
})

test('restored snapshots keep the destination checkpoint for a later loss', () => {
  const g = reach(4, 7)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const h = fresh('forest')
  assert.equal(restoreState(h, saved), true)
  assert.equal(h.mode, 'journey')
  assert.equal(h.standalone, 'sunken-road')
  assert.equal(h.frontier, 4)
  assert.equal(h.area, 'ruins')
  assert.equal(h.party[0].type, -1)
  h.phase = 'lost'
  h.hp = 0
  assert.equal(play(h, { kind: 'reset' }), undefined)
  assert.equal(h.frontier, 4)
  assert.equal(h.area, 'ruins')
  assert.equal(h.party[0].type, -1)
  assert.ok(nearKeep(h, h.party[0].i))
  assert.equal(restoreState(h, { game: null }), false)
})
