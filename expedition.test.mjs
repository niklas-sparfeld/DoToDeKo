import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { fresh } from './public/game.js'
import { onward } from './public/state.js'
import { availableCharacters, ruinTile } from './public/expedition.js'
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

test('new Journeys unlock Wardens at the Sunken Road discovery and switch to Riflemen at Timberwatch', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  for (let frontier = 1; frontier <= 3; frontier++) {
    assert.equal(g.frontier, frontier)
    assert.deepEqual(availableCharacters(g), [-1, -2])
    assert.equal(act(g, { kind: 'discover', slot: frontier, i: ruinTile(g, frontier) }), undefined)
    assert.deepEqual(availableCharacters(g), [-1, -2])
    onward(g)
  }
  assert.equal(g.frontier, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2])
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }), undefined)
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])

  onward(g)
  assert.ok(g.camp)
  assert.deepEqual(availableCharacters(g), ['ranger'])
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), 'Choose Rifleman')
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  g.camp.winner = 0
  assert.equal(act(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.frontier, 6)
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])
})

test('legacy Journeys keep their full roster and world choices are catalog-driven', () => {
  const legacy = fresh('journey', 1, 1)
  delete legacy.discovered
  assert.deepEqual(availableCharacters(legacy), [-1, -2, 0, 1, 2])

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
