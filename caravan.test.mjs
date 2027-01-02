import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, snapshotState } from './public/game.js'
import { rules } from './public/config.js'
import { START } from './public/world.js'
import { createCommandGroups, marchGoal, orderMarch } from './public/command-groups.js'
import { planDefenseRoutes } from './public/defense-routes.js'
import { tickDefenseField } from './public/defense-field.js'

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

function deliveryRoute(g) {
  const { routes, error } = planDefenseRoutes(g, g.towers, [
    { goal: market, entrances: [depot], marchers: [] },
    { goal: depot, entrances: [market], marchers: [] },
  ])
  assert.equal(error, null)
  function send(goal) {
    assert.ok(orderMarch(g, 1, [1], goal, routes))
  }
  return {
    prepare() {
      if (g.tick === 0) send(market)
      if (g.tick === g.departAt) {
        g.departAt = null
        send(depot)
      }
      return routes
    },
    afterMovement(game, completed) {
      for (const { goal } of completed) {
        if (goal === depot) send(market)
        else {
          game.deliveries++
          game.departAt = game.tick + unloadTicks
          game.towers[0].ready = game.tick
        }
      }
      return new Set()
    },
    afterCombat(game) {
      game.result = 'lost'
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
