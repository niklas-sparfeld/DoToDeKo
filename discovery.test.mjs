import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { onward, checkpoints } from './public/state.js'
import { availableCharacters, ruinTile, levelLimit, towerLimit } from './public/expedition.js'
import { worldProgressionIndex } from './public/modes.js'
import { act, start } from './tests/helpers.mjs'
import { discover } from './tests/journey.mjs'

function station(g, type = -1, player = 1) {
  assert.equal(act(g, { kind: 'deploy', type }, player), undefined)
  return g.party.find(h => h.player === player)
}

test('world progression lookup keeps connected Journey and legacy practice rows aligned', () => {
  for (const [area, index] of [['ravine', 0], ['forest', 1], ['ruins', 3], ['camp', 4]]) {
    const g = fresh(area, 1, 7)
    assert.equal(worldProgressionIndex(g), index, area + ' practice row')
  }
  const journey = fresh('journey', 1, 7)
  assert.equal(worldProgressionIndex(journey), 0)
  journey.frontier = 3
  assert.equal(worldProgressionIndex(journey), 2)
  journey.frontier = 10
  journey.gates = true
  assert.equal(worldProgressionIndex(journey), 9)
})

test('discover accepts only the current slot and tile, once per frontier', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  station(g)
  assert.equal(act(g, { kind: 'discover', slot: 2, i: ruinTile(g, 2) }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) + 1 }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: null }), 'No discovery here')
  assert.equal(g.discovered, 0)
  g.party[0].respawn = 1
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].respawn = 0
  g.party[0].active = false
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].active = true
  assert.equal(g.discovered, 0)
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
  assert.equal(g.discovered, 1)
  assert.equal(checkpoints.get(g).discovered, 1)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'No discovery here')
  assert.equal(g.discovered, 1, 'duplicate clicks cannot reward twice')
  assert.deepEqual({ ...g, party: before.party.map(h => ({ ...h })) }, { ...before, discovered: 1 })
  assert.equal(towerLimit(g), rules.progression[0].towers)
  assert.equal(levelLimit(g), rules.progression[0].levels)
})

test('heroes unlock on the shared Sunken Road action and a second player cannot duplicate it', () => {
  const g = fresh('journey', 1, 7)
  station(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2])
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(g, { kind: 'discover', slot: 4, i: 0 }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 5, i: null }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }, 2), undefined)
  assert.equal(g.discovered, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }), 'No discovery here')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
})
