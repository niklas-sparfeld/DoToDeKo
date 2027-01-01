import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { fresh } from './public/game.js'
import { availableCharacters } from './public/expedition.js'
import { act } from './tests/helpers.mjs'

test('early practice worlds are builder-only and hide heroes', () => {
  for (const mode of ['forest', 'ravine']) {
    const g = fresh(mode, 1, 1)
    assert.deepEqual(availableCharacters(g), [-1, -2])
    assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  }
})

test('the Sunken Road allows builder and Wardens, Timberwatch only the Rifleman', () => {
  const ruins = fresh('ruins', 1, 1)
  assert.deepEqual(availableCharacters(ruins), [-1, -2, 0, 1, 2])
  assert.equal(act(ruins, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(ruins, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(ruins, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(ruins.party.find(p => p.player === 2).type, 1)

  const camp = fresh('camp', 1, 1)
  assert.deepEqual(availableCharacters(camp), ['ranger'])
  assert.equal(act(camp, { kind: 'deploy', type: -1 }, 1), 'Choose Rifleman')
  assert.equal(act(camp, { kind: 'deploy', type: 0 }, 1), 'Choose Rifleman')
  assert.equal(act(camp, { kind: 'deploy', type: 'ranger' }, 1), undefined)
})

test('campaign destinations unlock Wardens on Sunken Road and switch to Riflemen at Timberwatch', () => {
  for (const id of ['ravine', 'mosswood-pass', 'old-foundry']) {
    const g = fresh('journey', 1, 7, 'normal', undefined, id)
    assert.deepEqual(availableCharacters(g), [-1, -2], id)
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  }

  const road = fresh('journey', 1, 7, 'normal', undefined, 'sunken-road')
  assert.deepEqual(availableCharacters(road), [-1, -2, 0, 1, 2])
  assert.equal(act(road, { kind: 'deploy', type: 0 }), undefined)

  const camp = fresh('journey', 1, 7, 'normal', undefined, 'timberwatch')
  assert.ok(camp.camp)
  assert.deepEqual(availableCharacters(camp), ['ranger'])
  assert.equal(act(camp, { kind: 'deploy', type: 0 }, 1), 'Choose Rifleman')
  assert.equal(act(camp, { kind: 'deploy', type: 'ranger' }, 1), undefined)

  const rime = fresh('journey', 1, 7, 'normal', undefined, 'rime-cut')
  assert.deepEqual(availableCharacters(rime), [-1, -2, 0, 1, 2])
})

test('world choices are catalog-driven', () => {
  const original = rules
  const c = structuredClone(original)
  c.progression[1].characters = ['ranger', 'builder']
  validate(c)
  try {
    configure(c)
    const g = fresh('forest', 1, 1)
    assert.deepEqual(availableCharacters(g), ['ranger', -1, -2])
    assert.ok(act(g, { kind: 'deploy', type: 0 }))
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  } finally {
    configure(original)
  }
  const bad = structuredClone(original)
  bad.progression[0].characters = ['wizard']
  assert.throws(() => validate(bad))
})
