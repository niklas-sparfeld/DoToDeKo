import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, W, depart, snapshotState, restoreState, builtBuilds, sectorEnd, sectorStart } from './public/game.js'
import { rules, waveSize, heroStats } from './public/config.js'
import { onward } from './public/state.js'
import { station } from './public/units.js'
import { start, act as play } from './tests/helpers.mjs'
import { discover, tile, walkTo, winCamp, forestSave, reach } from './tests/journey.mjs'

function nearKeep(g, i) {
  const keep = sectorEnd(g)
  return Math.abs((i % g.width) - (keep % g.width)) <= 3 &&
    Math.abs(Math.floor(i / g.width) - Math.floor(keep / g.width)) <= 1
}

test('walking keeps building slots and replay restores the last reveal', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  const goldAtReveal = g.gold
  const pad = tile(g, 2, START + 22 + 2 * W)
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  walkTo(g, tile(g, 1, START + 28))
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(builtBuilds(g, 1), 1)
  start(g)
  walkTo(g, tile(g, 2, START + 24))
  assert.equal(g.party.length, 1)
  assert.equal(builtBuilds(g, 1), 1)
  walkTo(g, tile(g, 2, START + 28))
  const sector = g.frontier
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, 2)
  assert.equal(g.area, 'ruins')
  assert.equal(g.width, 2 * W)
  assert.equal(g.gold, goldAtReveal)
  assert.equal(g.towers.length, 0)
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
})

test('a lost journey restores the exact area-reveal checkpoint, rolling back later progress', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  const site = START + 25
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: site }), undefined)
  g.hp = 4
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.frontier, 2)
  const checkpoint = structuredClone(g)
  const pad = tile(g, 2, START + 22 + 2 * W)
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: pad }), undefined)
  g.gold = 0
  g.hp = 1
  start(g)
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === g.frontier)
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual({ ...g, party: checkpoint.party }, checkpoint)
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  assert.ok(nearKeep(g, g.party[0].i))
})

test('a lost journey before the first reveal restores the world and keeps the deployed character', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  start(g)
  g.gold = 0
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  const seed = g.seed
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual({ ...g, party: [] }, { ...fresh('journey', 1, seed), discovered: 1 })
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.ok(nearKeep(g, g.party[0].i))
})

test('a lost world respawns present seats at its keep as the characters they had at defeat', () => {
  const g = reach(3, 7)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  onward(g)
  assert.equal(g.frontier, 4)
  const checkpoint = structuredClone(g)
  const keep = sectorEnd(g)
  assert.equal(nearKeep(g, checkpoint.party[0].i), false, 'reveal saved the party in the previous world')
  assert.equal(play(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(play(g, { kind: 'deploy', type: 1 }, 2), undefined)
  Object.assign(g.party[0], station(sectorStart(g), g.width))
  Object.assign(g.party[1], station(sectorStart(g) + 1, g.width))
  g.gold = 0
  g.hp = 1
  g.party[0].respawn = 40
  g.party[1].hp = 0
  g.phase = 'lost'
  assert.equal(play(g, { kind: 'reset' }), undefined)
  assert.deepEqual({ ...g, party: checkpoint.party }, checkpoint)
  assert.deepEqual(g.party.map(h => [h.player, h.type]), [[1, 0], [2, 1]])
  for (const h of g.party) {
    assert.equal(h.respawn, 0)
    assert.equal(h.hp, heroStats(h).hp)
    assert.ok(nearKeep(g, h.i))
  }
  assert.notEqual(g.party[0].i, g.party[1].i)
})

test('a camp victory replaces the checkpoint and keeps detached players out', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  start(g)
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  const checkpoint = structuredClone(g)
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: 0 }, 2), undefined)
  start(g)
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual({ ...g, party: checkpoint.party }, checkpoint)
  assert.deepEqual(g.party.map(h => [h.player, h.type]), [[2, 0]])
  assert.ok(nearKeep(g, g.party[0].i))
})

test('restored snapshots keep the journey checkpoint for a later loss', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const h = fresh('forest')
  assert.equal(restoreState(h, saved), true)
  assert.equal(h.mode, 'journey')
  assert.equal(h.frontier, 2)
  assert.equal(h.party[0].type, -1)
  start(h)
  const nexus = h.allies.find(u => u.structure === 'Nexus' && u.sector === h.frontier)
  nexus.hp = 0
  step(h)
  assert.equal(h.phase, 'lost')
  assert.equal(play(h, { kind: 'reset' }), undefined)
  assert.equal(h.frontier, 2)
  assert.equal(h.party[0].type, -1)
  assert.equal(restoreState(h, { game: null }), false)
})
