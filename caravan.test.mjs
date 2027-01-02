import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, snapshotState } from './public/game.js'
import { rules } from './public/config.js'
import { START } from './public/world.js'
import { assignGroup, createCommandGroups, marchGoal, orderMarch } from './public/command-groups.js'
import { planDefenseRoutes } from './public/defense-routes.js'
import { releaseDue, tickDefenseField } from './public/defense-field.js'

// An unlisted delivery route. The cart stays on the field while unloading.
// The same order completion sends it straight out again at the depot.
const depot = START + 3, market = START + 9
const unloadTicks = 20

function caravan(hp) {
  const g = fresh('forest', 1, 42)
  g.commandGroups = createCommandGroups()
  g.units = [{ id: 1, side: 1, type: 'raider', hp, max: hp, i: depot, to: depot, p: 0 }]
  g.towers = [{
    i: market - g.width, type: rules.towers.findIndex(t => t.id === 'ember'),
    level: 1, owner: 1, side: 0, ready: Number.MAX_SAFE_INTEGER,
  }]
  g.deliveries = 0
  g.departAt = null
  g.result = null
  return g
}

const gate = market - 2
function guardedCaravan() {
  const g = caravan(10000)
  g.towers.push({ ...g.towers[0], i: gate })
  g.serial = 2
  g.units.push({
    id: g.serial, side: 1, type: 'raider', hp: 1, max: 1, i: market, to: market, p: 0,
    brood: { spawned: 0, count: 4, nextSpawnTick: 1, unitGapTicks: 10 },
  })
  assignGroup(g, [g.units[1]])
  g.towers[0].focusId = g.serial
  return g
}

function plan(g) {
  const { routes, error } = planDefenseRoutes(g, g.towers, [
    { goal: market, entrances: [depot], marchers: [] },
    { goal: depot, entrances: [market], marchers: [] },
  ])
  assert.equal(error, null)
  return routes
}

function deliveryRoute(g) {
  let routes = plan(g)
  const cart = g.units.find(u => u.id === 1)
  const inside = () => cart.i % g.width > depot % g.width
  let wasInside
  function send(goal) {
    assert.ok(orderMarch(g, 1, [1], goal, routes))
  }
  return {
    prepare() {
      wasInside = inside()
      const nest = g.units.find(u => u.brood)
      if (nest) releaseDue(nest.brood, g.tick, () => {
        const id = ++g.serial
        g.units.push({ id, side: nest.side, type: 'raider', hp: 500, max: 500, i: nest.i, to: nest.i, p: 0 })
        assert.ok(orderMarch(g, nest.side, [id], depot, routes))
      })
      if (g.tick === 0) send(market)
      if (g.tick === g.departAt) {
        g.departAt = null
        send(depot)
      }
      return routes
    },
    afterMovement(game, completed) {
      if (!wasInside && inside() && game.towers.some(t => t.i === gate)) {
        game.towers = game.towers.filter(t => t.i !== gate)
        routes = plan(game)
        const guard = game.towers[0]
        guard.ready = game.tick
      }
      const leaving = new Set()
      for (const { unit, goal } of completed) {
        if (unit !== cart) {
          leaving.add(unit)
          continue
        }
        if (goal === depot) send(market)
        else {
          game.deliveries++
          game.departAt = game.tick + unloadTicks
          game.towers[0].ready = game.tick
        }
      }
      return leaving
    },
    afterCombat(game, dead) {
      if (dead.includes(cart)) game.result = 'lost'
    },
  }
}

function run(g, until) {
  const field = deliveryRoute(g)
  while (g.tick < 3000 && !g.result && !until?.(g)) {
    tickDefenseField(g, field)
    if (!g.result && g.deliveries === 3) g.result = 'won'
    g.tick++
  }
  return g
}

test('the cart unloads once, waits under fire and returns after a mid-stop restore', () => {
  const g = run(caravan(10000), game => game.deliveries === 1)
  const [cart] = g.units
  assert.equal(cart.i, market)
  assert.ok(cart.hp < cart.max)
  const departure = g.tick - 1 + unloadTicks
  run(g, game => game.tick === departure)
  assert.equal(g.deliveries, 1)
  assert.equal(marchGoal(g, cart), undefined)
  assert.equal(cart.i, market)
  assert.equal(cart.p, 0)
  const restored = JSON.parse(JSON.stringify(snapshotState(g))).game
  run(g, game => game.tick === departure + 1)
  assert.equal(marchGoal(g, cart), depot)
  run(g)
  assert.equal(g.result, 'won')
  assert.equal(g.units[0], cart)
  assert.equal(g.deliveries, 3)
  assert.deepEqual(run(restored), JSON.parse(JSON.stringify(g)))
})

test('an arrival that stays can die to the same tick’s tower fire', () => {
  const g = run(caravan(1))
  assert.equal(g.result, 'lost')
  assert.equal(g.deliveries, 1)
  assert.equal(g.tick - 1 + unloadTicks, g.departAt)
  assert.equal(g.units.length, 0)
  assert.deepEqual(g.commandGroups.queues, {})
})

test('entry opens the gate mid-leg and destroying the nest cancels only future releases', () => {
  const g = guardedCaravan()
  const [cart, nest] = g.units
  // The cart crosses the boundary on the first release tick.
  run(g, game => game.tick === 1)
  assert.equal(cart.to % g.width, depot % g.width + 1)
  assert.equal(nest.brood.spawned, 0)
  assert.ok(g.towers.some(t => t.i === gate))
  cart.p = 0.999
  const restore = game => JSON.parse(JSON.stringify(snapshotState(game))).game
  const pending = restore(g)
  run(g, game => game.tick === 2)
  assert.equal(g.deliveries, 0)
  assert.equal(marchGoal(g, cart), market)
  assert.equal(g.towers.some(t => t.i === gate), false)
  assert.equal(nest.hp, 0)
  assert.equal(nest.brood.spawned, 1)
  const runner = g.units.find(u => u !== cart)
  assert.equal(marchGoal(g, runner), depot)
  assert.ok(runner.p > 0)
  const opened = restore(g)
  run(pending, game => game.units[0].i === gate)
  assert.equal(pending.units[0].i, gate)
  run(g)
  assert.equal(g.result, 'won')
  assert.equal(g.serial, runner.id)
  for (const saved of [pending, opened]) assert.deepEqual(run(saved), restore(g))
})
