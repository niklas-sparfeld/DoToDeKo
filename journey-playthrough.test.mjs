import test from 'node:test'
import assert from 'node:assert/strict'
import { step, sectorEnd } from './public/game.js'
import { mapAt, greatwoodLocal } from './public/world.js'
import { FOREST_HEIGHT, FOREST_WIDTH } from './public/forest-layout.js'
import { watches } from './tools/remote/watches.mjs'
import { waves } from './public/config.js'
import { nextForest } from './public/deep-wood.js'
import { createBot } from './balance/bot.mjs'
import { act } from './tests/helpers.mjs'
import { walkTo } from './tests/journey.mjs'
import { FORESTS } from './tests/forest.mjs'
import { playUntil, checkNorthRoad, securedGreatwood } from './tests/playthrough.mjs'

function playWatch(g, { id, stateKey }) {
  assert.equal(nextForest(g)?.id, id)
  if (id === 'three-watches') {
    const { a, b } = g.party[0]
    step(g)
    checkNorthRoad(g, 2)
    assert.deepEqual([g.party[0].a, g.party[0].b], [a, b + FOREST_HEIGHT])
  } else {
    assert.equal(act(g, { kind: 'departGate', type: id }), undefined)
    assert.deepEqual([g.width, g.height], [FOREST_WIDTH, FOREST_HEIGHT])
    assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
    assert.equal(g.party[0].i, sectorEnd(g) - 2)
  }
  assert.equal(g.branch, id)
  assert.equal(g.party[0].player, 1)
  assert.equal(g[stateKey].secured, false)
  walkTo(g, sectorEnd(g))
  assert.ok(!g.continuation?.approach)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }), undefined)
  const bot = createBot({ towerWeights: [1, 1, 1], diversity: 0.3 }, { role: -1 })
  playUntil(g, 'secure ' + id, 50000, () => g[stateKey].secured, () => bot.act(g))
  assert.ok(g.cleared && g.hp > 0)
  assert.equal(g.wave, waves(g).length - 1, id + ' reached the final wave')
}

test('complete Journey from the Ravine to Gathering Storm (Easy, seed 1)', () => {
  const g = securedGreatwood()
  // Reuse the expensive campaign replay and leave its live party untouched.
  const retained = watches(42, 2, structuredClone(g)).game
  const isolated = watches(42, 2).game
  const layout = game => game.towers.filter(t => !t.fixed).map(t => [greatwoodLocal(game, t.i), t.type, t.owner])
  const wave = game => game.units.map(u => [u.road, u.type, greatwoodLocal(game, u.i), u.hp])
  assert.deepEqual(layout(retained), layout(isolated))
  assert.deepEqual(wave(retained), wave(isolated))
  assert.equal(retained.towers.length, g.towers.length + isolated.towers.length)
  for (const forest of FORESTS.slice(1)) playWatch(g, forest)
  assert.equal(g.gatheringStorm.phase, 'completed')
  assert.equal(nextForest(g), undefined)
})
