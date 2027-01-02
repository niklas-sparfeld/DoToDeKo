import { createCommandGroups, orderMarch, compactGroups, marchGoal } from './public/command-groups.js'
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
  a.id = 1
  b.id = 2
  a.side = 0
  b.side = 1
  g.commandGroups = createCommandGroups()
  g.units = [a, b]
  const { routes, error } = planDefenseRoutes(g, g.towers, [
    { goal: east, entrances: [west], marchers: [a] },
    { goal: west, entrances: [east], marchers: [b] },
  ])
  assert.equal(error, null)
  a.to = west
  b.to = east
  assert.ok(orderMarch(g, 0, [a.id], east, routes))
  assert.ok(orderMarch(g, 1, [b.id], west, routes))
  for (let tick = 0; tick < 2000 && !(a.reachedKeep && b.reachedKeep); tick++)
    marchRaiders(g, routes)
  assert.ok(a.reachedKeep && b.reachedKeep)
  assert.equal(a.i, east)
  assert.equal(b.i, west)
})

test('mixed-speed marchers share intent, advance independently and split without resetting peers', () => {
  const g = fresh('forest', 1, 42)
  const west = sectorStart(g), east = sectorEnd(g)
  const { routes, error } = planDefenseRoutes(g, g.towers, [
    { goal: east, entrances: [west], marchers: [] },
    { goal: west, entrances: [east], marchers: [] },
  ])
  assert.equal(error, null)
  g.commandGroups = createCommandGroups()
  g.units = ['runner', 'ox', 'guard', 'raider'].map((type, i) => ({
    type, id: i + 1, side: i === 3 ? 1 : 0, i: west, to: west, hp: 10, p: 0,
  }))
  const [runner, ox, guard] = g.units
  assert.ok(orderMarch(g, 0, [1, 2, 3], east, routes))
  assert.ok(orderMarch(g, 1, [4], east, routes))
  assert.ok(orderMarch(g, 0, [1, 2, 3], west, routes, { append: true }))
  const before = structuredClone(g)
  for (const invalid of [[1, 4], [2, 2], [1, 999]]) {
    assert.equal(orderMarch(g, 0, invalid, west, routes), false)
    assert.deepEqual(g, before)
  }
  guard.stun = 1
  for (let tick = 0; tick < 1000 && marchGoal(g, runner) === east; tick++) marchRaiders(g, routes)
  assert.equal(runner.i, east)
  assert.equal(marchGoal(g, runner), west)
  assert.equal(marchGoal(g, ox), east)
  assert.equal(guard.i, west)
  assert.ok(ox.i !== west && ox.i !== east)
  assert.equal(runner.commandGroup, ox.commandGroup)
  const progress = structuredClone([runner, ox])
  assert.ok(orderMarch(g, 0, [3], null, routes))
  assert.notEqual(guard.commandGroup, runner.commandGroup)
  assert.deepEqual([runner, ox], progress)
  guard.stun = 0
  marchRaiders(g, routes)
  assert.equal(guard.p, 0)
  assert.ok(orderMarch(g, 0, [3], east, routes))
  const copy = JSON.parse(JSON.stringify(g))
  for (const game of [g, copy]) {
    game.units.splice(1, 1)
    compactGroups(game)
    assert.equal(marchGoal(game, game.units[0]), west)
    for (let n = 0; n < 1800 && !game.units.every(u => u.reachedKeep); n++) marchRaiders(game, routes)
    assert.ok(game.units.every(u => u.reachedKeep))
    assert.deepEqual(game.units.map(u => u.i), [west, east, east])
  }
  assert.deepEqual(copy.units, g.units)
  assert.deepEqual(copy.commandGroups, g.commandGroups)
})
