import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { availableCharacters, ruinTile, levelLimit, towerLimit } from './public/expedition.js'
import { worldProgressionIndex } from './public/modes.js'
import { act, start } from './tests/helpers.mjs'
import { reach } from './tests/journey.mjs'

test('world progression lookup keeps campaign destinations and practice rows aligned', () => {
  for (const [area, index] of [['ravine', 0], ['forest', 1], ['ruins', 3], ['camp', 4]]) {
    const g = fresh(area, 1, 7)
    assert.equal(worldProgressionIndex(g), index, area + ' practice row')
  }
  for (const [depth, index] of [[1, 0], [3, 2], [10, 9]]) {
    const board = reach(depth, 7)
    assert.equal(worldProgressionIndex(board), index, 'destination ' + depth)
  }
})

test('campaign destination entries apply early tower, level and hero limits without discovery', () => {
  const ravine = fresh('journey', 1, 7)
  assert.equal(ravine.standalone, 'ravine')
  assert.equal(ravine.discovered, 1)
  assert.equal(towerLimit(ravine), rules.progression[0].towers)
  assert.equal(levelLimit(ravine), rules.progression[0].levels)
  assert.deepEqual(availableCharacters(ravine), [-1, -2])
  const before = structuredClone(ravine)
  assert.equal(act(ravine, { kind: 'discover', slot: 1, i: ruinTile(ravine, 1) }), 'Deploy first')
  assert.deepEqual(ravine, before)
  assert.equal(act(ravine, { kind: 'deploy', type: -1 }), undefined)
  const deployed = structuredClone(ravine)
  assert.equal(act(ravine, { kind: 'discover', slot: 1, i: ruinTile(ravine, 1) }), 'Action unavailable')
  assert.deepEqual(ravine, deployed)

  const mosswood = reach(2, 7)
  assert.equal(mosswood.discovered, 2)
  assert.equal(towerLimit(mosswood), rules.progression[1].towers)
  assert.equal(levelLimit(mosswood), rules.progression[1].levels)
  assert.deepEqual(availableCharacters(mosswood), [-1, -2])

  const foundry = reach(3, 7)
  assert.equal(foundry.discovered, 3)
  assert.equal(towerLimit(foundry), rules.progression[2].towers)
  assert.equal(levelLimit(foundry), rules.progression[2].levels)
  assert.deepEqual(availableCharacters(foundry), [-1, -2])

  const road = reach(4, 7)
  assert.equal(road.discovered, 4)
  assert.deepEqual(availableCharacters(road), [-1, -2, 0, 1, 2])
  assert.equal(act(road, { kind: 'discover', slot: 4, i: null }), 'Deploy first')
})

test('Sunken Road entry unlocks Wardens for every seat without a shared discovery action', () => {
  const g = reach(4, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Already taken')
  assert.equal(g.party.find(h => h.player === 1).type, 0)
  assert.equal(g.party.find(h => h.player === 2).type, 1)
})
