import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, snapshotState } from './public/game.js'
import { rules } from './public/config.js'
import { H, START, position, treeAt } from './public/world.js'
import { createCommandGroups, marchGoal, orderMarch } from './public/command-groups.js'
import { planDefenseRoutes } from './public/defense-routes.js'
import { tickDefenseField } from './public/defense-field.js'

// An unlisted encounter on ordinary forest terrain. One gap in the wall
// connects both roads. A single Ember guards the crossing for the west.
const dormant = Number.MAX_SAFE_INTEGER
const gate = START + 9
const west = gate - 6, east = gate + 6
const columns = [
  { side: 0, ids: [1], start: gate - 4, goal: east },
  { side: 1, ids: [2, 3], start: gate + 4, goal: west },
]

function crossing() {
  const g = fresh('forest', 1, 42)
  g.commandGroups = createCommandGroups()
  g.openTick = 10
  g.arrivals = []
  const type = rules.towers.findIndex(t => t.id === 'ember')
  g.towers = Array.from({ length: H }, (_, row) => ({
    i: row * g.width + gate % g.width, type, level: 1, owner: 1, side: 0, ready: dormant,
  })).filter(t => !treeAt(g, t.i))
  return g
}

function plan(g, towers) {
  return planDefenseRoutes(g, towers, columns.map(({ goal, start }) => ({
    goal, entrances: [start], marchers: g.units.filter(u => marchGoal(g, u) === goal),
  })))
}

const field = {
  prepare(g) {
    if (g.tick < g.openTick) return new Map()
    if (g.tick === g.openTick) {
      const layout = g.towers.filter(t => t.i !== gate)
      const { routes, error } = plan(g, layout)
      assert.equal(error, null)
      g.towers = layout
      g.roads = [...routes]
      for (const { side, ids, start, goal } of columns) {
        for (const id of ids) g.units.push({
          id, side, type: 'raider', hp: 1000, max: 1000, i: start, to: start, p: 0,
        })
        assert.ok(orderMarch(g, side, ids, goal, routes))
      }
    }
    const guard = g.towers.find(t => t.i === gate - g.width)
    if (guard.ready === dormant && g.units.length && g.units.every(u => u.i === gate)) guard.ready = g.tick
    return new Map(g.roads)
  },
  afterMovement(g, completed) {
    for (const { unit, goal } of completed) g.arrivals.push([unit.id, unit.i, goal])
    return new Set(completed.map(event => event.unit))
  },
}

test('open a shared crossing, defend it and replay both columns from before opening', () => {
  const original = crossing()
  assert.ok(plan(original, original.towers).error)
  for (; original.tick < original.openTick - 1; original.tick++) tickDefenseField(original, field)
  const saved = JSON.stringify(snapshotState(original))
  function run(g) {
    const shots = []
    for (; g.tick < 500 && g.arrivals.length < 3; g.tick++) {
      tickDefenseField(g, field)
      if (g.tick < g.openTick) assert.equal(g.units.length, 0)
      if (g.tick === g.openTick) {
        for (const i of [gate, west, east]) {
          const proposed = [...g.towers, { ...g.towers[0], i }]
          assert.ok(plan(g, proposed).error)
        }
      }
      const shot = g.shots.find(s => s.tick === g.tick)
      if (!shot) continue
      const [ally, enemy, peer] = g.units
      assert.deepEqual(shot.target, position(enemy, g.width))
      if (!shots.length) {
        assert.ok(g.units.every(u => u.i === gate))
        assert.notDeepEqual(shot.target, position(ally, g.width))
        assert.equal(ally.hp, ally.max)
        assert.ok(enemy.hp < enemy.max && peer.hp < peer.max)
      }
      shots.push(structuredClone(shot))
    }
    assert.ok(shots.length)
    assert.deepEqual(g.arrivals, [[1, east, east], [2, west, west], [3, west, west]])
    assert.equal(g.units.length, 0)
    return { shots, state: JSON.stringify(g) }
  }
  assert.deepEqual(run(original), run(JSON.parse(saved).game))
})
