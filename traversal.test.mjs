import test from 'node:test'
import assert from 'node:assert/strict'
import { act, fresh, START, step, depart, playerRoute } from './public/game.js'
import { rules } from './public/config.js'
import { W, cell, sectorStart, sectorEnd } from './public/world.js'
import { marchRaiders } from './public/march.js'
import { planDefenseRoutes } from './public/defense-routes.js'
import { clearPath } from './public/pathing.js'
import { validate } from './catalog.mjs'

test('all defenses block raiders, but players can walk across runes', () => {
  for (const [type, tower] of rules.towers.entries()) {
    if (tower.trade || tower.detect) continue
    const g = fresh('forest')
    const i = START + 26
    assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
    assert.equal(act(g, { kind: 'build', i, type }, undefined, 1), undefined)
    assert.equal(g.next[i], -1)
    depart(g, 1)
    g.mode = 'journey'
    g.frontier = 4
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

test('player route cache invalidates for structures and path smoothing checks both corner sides', () => {
  const g = fresh('forest', 1, 6)
  const i = START + 6
  const open = playerRoute(g)
  assert.ok(open[i] >= 0)
  g.towers.push({ i, type: 2 })
  const blocked = playerRoute(g)
  assert.equal(blocked[i], -1)
  assert.notEqual(open, blocked)
  g.towers.pop()
  assert.ok(playerRoute(g)[i] >= 0)

  const paths = new Array(W * 21).fill(0)
  const u = { i: 5 * W + 5, a: 5, b: 5 }
  paths[6 * W + 5] = -1
  assert.equal(clearPath(u, [6, 6], paths, { width: W }), false)
  paths[6 * W + 5] = 0
  assert.equal(clearPath(u, [6, 6], paths, { width: W }), true)
  paths[5 * W + 6] = -1
  assert.equal(clearPath(u, [6, 6], paths, { width: W }), false)
})

test('unknown tower structures are rejected', () => {
  const c = structuredClone(rules)
  c.towers[0].structure = 'typo'
  assert.throws(() => validate(c))
})

test('marchers on the same field can pass each other toward opposite goals', () => {
  const g = fresh('forest', 1, 42)
  const west = sectorStart(g), east = sectorEnd(g)
  const a = { type: 'raider', i: west, hp: 1, p: 0 }
  const b = { type: 'raider', i: east, hp: 1, p: 0 }
  a.goalTile = east
  b.goalTile = west
  g.units = [a, b]
  const { routes, error } = planDefenseRoutes(g, g.towers, [
    { goal: east, entrances: [west], marchers: [a] },
    { goal: west, entrances: [east], marchers: [b] },
  ])
  assert.equal(error, null)
  a.to = routes.get(east)[west]
  b.to = routes.get(west)[east]
  for (let tick = 0; tick < 2000 && !(a.reachedKeep && b.reachedKeep); tick++)
    marchRaiders(g, routes)
  assert.ok(a.reachedKeep && b.reachedKeep)
  assert.equal(a.i, east)
  assert.equal(b.i, west)
})
