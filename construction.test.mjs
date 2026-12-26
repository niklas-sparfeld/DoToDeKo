import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { fresh, act as rawAct, step, preview } from './public/game.js'
import { evaluateBlueprint, planPreview, plannedBuilds, relocatePreview } from './public/actions.js'
import { freshGreatwood, onward } from './public/state.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { buildableAt, boardTiles, fieldTile, laneAt, sectorOf, START, x, y } from './public/world.js'
import { ruinTile } from './public/expedition.js'
import { greatwoodExplored } from './public/greatwood-vision.js'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function rejectEverywhere(g, tile, expected, requests) {
  const worker = g.party.find(p => p.player === 1)
  const blueprint = g.party.find(p => p.player === 2)
  assert.equal(preview(g, tile, 0, worker), expected)
  assert.equal(planPreview(g, tile, 0, worker), expected)
  assert.equal(evaluateBlueprint(g, blueprint, [{ i: tile, type: 0 }]).error, expected)
  assert.equal(act(g, { kind: 'build', i: tile, type: 0 }, 1), expected)
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'shared-' + ++requests.value, cells: [{ i: tile, type: 0 }],
  }, 2), expected)
}

test('shared cell rules reject the same terrain, visibility and land restrictions for both builders', () => {
  const requests = { value: 0 }

  const terrainGame = fresh('journey', 1, 7)
  assert.equal(act(terrainGame, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(terrainGame, { kind: 'deploy', type: -2 }, 2), undefined)
  const tree = [...Array(boardTiles(terrainGame)).keys()]
    .find(i => fieldTile(terrainGame, i) && !buildableAt(terrainGame, i) && !laneAt(terrainGame, i))
  assert.ok(tree != null, 'found a restricted terrain tile')
  rejectEverywhere(terrainGame, tree, 'No construction here', requests)

  const fog = freshGreatwood(7)
  assert.equal(act(fog, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(fog, { kind: 'deploy', type: -2 }, 2), undefined)
  const unexplored = [...Array(boardTiles(fog)).keys()]
    .find(i => buildableAt(fog, i) && !greatwoodExplored(fog, i))
  assert.ok(unexplored != null, 'found unexplored forest ground')
  rejectEverywhere(fog, unexplored, 'Explore this ground first', requests)

  const land = fresh('journey', 1, 7)
  assert.equal(act(land, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(land, { kind: 'deploy', type: -2 }, 2), undefined)
  assert.equal(act(land, { kind: 'discover', slot: 1, i: ruinTile(land, 1) }, 1), undefined)
  onward(land)
  const earlier = [...Array(boardTiles(land)).keys()]
    .find(i => buildableAt(land, i) && sectorOf(land, i) !== land.frontier)
  assert.ok(earlier != null, 'found buildable ground in an earlier land')
  rejectEverywhere(land, earlier, 'Earlier lands keep their towers', requests)

  const moving = fresh('forest', 1, 6)
  assert.equal(act(moving, { kind: 'deploy', type: -1 }, 1), undefined)
  const tower = { id: 90, i: START + 10, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 }
  moving.towers.push(tower)
  const moveTree = [...Array(boardTiles(moving)).keys()]
    .find(i => fieldTile(moving, i) && !buildableAt(moving, i) && !laneAt(moving, i))
  assert.equal(relocatePreview(moving, moving.party[0], tower.id, moveTree).error, 'No construction here')
})

test('shared tower availability and slot checks agree across previews and execution', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -2 }, 2), undefined)
  const worker = g.party.find(p => p.player === 1)
  const blueprint = g.party.find(p => p.player === 2)
  const site = [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i))

  assert.equal(preview(g, site, 0, worker), 'Unlock this tower first')
  assert.equal(planPreview(g, site, 0, worker), 'Unlock this tower first')
  assert.equal(evaluateBlueprint(g, blueprint, [{ i: site, type: 0 }]).error, 'Unlock this tower first')
  assert.equal(act(g, { kind: 'build', i: site, type: 0 }, 1), 'Unlock this tower first')
  assert.equal(act(g, { kind: 'blueprint', requestId: 'locked', cells: [{ i: site, type: 0 }] }, 2), 'Unlock this tower first')

  assert.equal(preview(g, site, 999, worker), 'Unknown tower')
  assert.equal(planPreview(g, site, 999, worker), 'Unknown tower')
  assert.equal(evaluateBlueprint(g, blueprint, [{ i: site, type: 999 }]).error, 'Unknown tower')
  assert.equal(act(g, { kind: 'build', i: site, type: 999 }, 1), 'Unknown tower')

  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }, 1), undefined)
  g.gold = 1000
  const accepted = []
  for (let i = 0; i < boardTiles(g) && accepted.length < 3; i++) {
    if (!buildableAt(g, i)) continue
    if (evaluateBlueprint(g, blueprint, [{ i, type: 0 }]).error) continue
    if (typeof preview(g, i, 0, worker) === 'string') continue
    accepted.push(i)
  }
  assert.equal(accepted.length, 3)
  const price = rules.towers[0].levels[0].cost

  const occupied = accepted[0]
  g.towers.push({ id: 901, i: occupied, type: 1, level: 0, owner: 1, hp: 100, max: 100, spent: 16, ready: 0 })
  assert.equal(preview(g, occupied, 0, worker), 'Occupied tile')
  assert.equal(planPreview(g, occupied, 0, worker), 'Occupied tile')
  assert.equal(evaluateBlueprint(g, blueprint, [{ i: occupied, type: 0 }]).error, 'Occupied tile')
  assert.equal(act(g, { kind: 'build', i: occupied, type: 0 }, 1), 'Occupied tile')
  assert.equal(act(g, { kind: 'blueprint', requestId: 'occupied', cells: [{ i: occupied, type: 0 }] }, 2), 'Occupied tile')
  g.towers.pop()

  g.gold = 0
  assert.equal(preview(g, accepted[0], 0, worker), 'Need more gold')
  assert.equal(typeof planPreview(g, accepted[0], 0, worker), 'object')
  const before = structuredClone(g)
  const result = evaluateBlueprint(g, blueprint, [{ i: accepted[1], type: 0 }])
  assert.equal(result.error, null)
  assert.equal(result.cells[0].state, 'waiting')
  assert.equal(result.cost, price)
  assert.equal(result.slots, 1)
  assert.equal(result.waiting, true)
  assert.deepEqual(g, before, 'preview evaluation does not reserve, spend or mutate state')

  assert.equal(act(g, { kind: 'build', i: accepted[0], type: 0, queue: true }, 1), undefined)
  assert.deepEqual(buildingSlotUsage(g).rows.map(row => row.reserved), [1, 0])
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'waiting', epoch: g.epoch, land: g.frontier, cells: [{ i: accepted[1], type: 0 }],
  }, 2), undefined)
  assert.deepEqual(buildingSlotUsage(g).rows.map(row => row.reserved), [1, 1])
  assert.equal(buildingSlotUsage(g).team.reserved, 2)
  assert.equal(g.gold, 0, 'queued orders and waiting ghosts reserve without spending')

  assert.equal(act(g, { kind: 'stop' }, 1), undefined)
  assert.deepEqual(buildingSlotUsage(g).rows.map(row => row.reserved), [0, 1])
  const job = g.blueprintJobs[0]
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', ids: [job.id] }, 2), undefined)
  assert.equal(buildingSlotUsage(g).team.reserved, 0)
  assert.equal(plannedBuilds(g).length, 0)
})

test('batch validation rejects duplicate conflicts and combined path closure atomically', () => {
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }, 1), undefined)
  g.gold = 1000
  g.countdown = 99999
  const [h] = g.party
  h.i = h.to = 9 * g.width + 6
  h.a = x(h.i, g.width)
  h.b = y(h.i, g.width)
  const price = rules.towers[0].levels[0].cost

  const duplicate = evaluateBlueprint(g, h, [{ i: 10 * 31 + 5, type: 0 }, { i: 10 * 31 + 5, type: 0 }])
  assert.equal(duplicate.error, null)
  assert.equal(duplicate.newCells.length, 1)
  assert.equal(duplicate.cost, price)
  assert.equal(duplicate.slots, 1)
  assert.equal(evaluateBlueprint(g, h, [{ i: 10 * 31 + 5, type: 0 }, { i: 10 * 31 + 5, type: 1 }]).error, 'Conflicting cells')

  // One tile closes the forest road on its own; the batch blocks its partner too.
  assert.equal(evaluateBlueprint(g, h, [{ i: 10 * 31 + 5, type: 0 }]).error, null)
  const closed = evaluateBlueprint(g, h, [{ i: 10 * 31 + 1, type: 0 }, { i: 10 * 31 + 5, type: 0 }])
  assert.equal(closed.error, 'Keep a path open')
  assert.ok(closed.cells.every(cell => cell.state === 'blocked'))
  assert.equal(closed.newCells.length, 2)
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'closed', epoch: g.epoch, land: g.depth,
    cells: [{ i: 10 * 31 + 1, type: 0 }, { i: 10 * 31 + 5, type: 0 }],
  }), 'Keep a path open')
  assert.equal(g.blueprintJobs.length, 0)
  assert.equal(g.gold, 1000)

  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'duplicate', epoch: g.epoch, land: g.depth,
    cells: [{ i: 10 * 31 + 5, type: 0 }, { i: 10 * 31 + 5, type: 0 }],
  }), undefined)
  assert.equal(g.blueprintJobs.length, 1)
  assert.equal(plannedBuilds(g).length, 1)
  step(g)
  assert.equal(g.towers.length, 1)
})
