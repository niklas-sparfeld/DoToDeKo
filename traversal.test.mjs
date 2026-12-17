import test from 'node:test'
import assert from 'node:assert/strict'
import { act, fresh, START, step, depart, playerRoute } from './public/game.js'
import { rules } from './public/config.js'
import { cell } from './public/world.js'
import { validate } from './catalog.mjs'

test('all defenses block raiders, but players can walk across runes', () => {
  for (const [type, tower] of rules.towers.entries()) {
    const g = fresh('forest')
    const i = START + 26
    assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
    assert.equal(act(g, { kind: 'build', i, type }, undefined, 1), undefined)
    assert.equal(g.next[i], -1)
    depart(g, 1)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, undefined, 2), undefined)
    const error = act(g, { kind: 'move', i }, undefined, 2)
    if (tower.structure === 'rune') {
      assert.equal(error, undefined)
      for (let n = 0; n < 10; n++) step(g)
      assert.equal(g.party[0].i, i)
    } else assert.equal(error, 'Choose open ground')
  }
})

test('Sunken Road lane structures block heroes who must walk around them', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, undefined, 1), undefined)
  const blocked = [...g.units, ...g.allies].filter(u => u.structure).map(u => u.i)
  const paths = playerRoute(g)
  for (const i of blocked) {
    assert.equal(paths[i], -1)
    assert.equal(act(g, { kind: 'move', i }, undefined, 1), 'Choose open ground')
  }
  const goal = START + 11
  assert.equal(act(g, { kind: 'move', i: goal }, undefined, 1), undefined)
  for (let n = 0; n < 200 && g.party[0].destination; n++) {
    step(g)
    assert.ok(!blocked.includes(cell(g.party[0].a, g.party[0].b, g.width)))
  }
  assert.equal(g.party[0].i, goal)

  const h = fresh('ruins')
  assert.equal(act(h, { kind: 'deploy', type: 0 }, undefined, 1), undefined)
  const tower = h.units.find(u => u.structure === 'Tower' && !u.locked)
  h.phase = 'play'
  h.tick = 1
  assert.equal(act(h, { kind: 'attack', id: tower.id }, undefined, 1), undefined)
  for (let n = 0; n < 300 && tower.hp === tower.max; n++) {
    step(h)
    assert.ok(!blocked.includes(cell(h.party[0].a, h.party[0].b, h.width)))
  }
  assert.ok(tower.hp < tower.max)
})

test('unknown tower structures are rejected', () => {
  const c = structuredClone(rules)
  c.towers[0].structure = 'typo'
  assert.throws(() => validate(c))
})
