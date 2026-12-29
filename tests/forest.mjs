import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, act as rawAct } from '../public/game.js'
import { freshGreatwood, freshThreeWatches, freshForkedPath, freshIronwood, freshGatheringStorm } from '../public/state.js'
import { routeFor } from '../public/pathing.js'
import {
  GREATWOOD_ENTRIES, THREE_WATCHES_ENTRIES, FORKED_PATH_ENTRIES, IRONWOOD_ENTRIES, GATHERING_STORM_ENTRIES,
  greatwoodEntryTile, sectorEnd, worldCell,
} from '../public/world.js'
import { buildingSlotUsage } from '../public/building-slots.js'
import { nextForest } from '../public/deep-wood.js'

export const FORESTS = Object.freeze([
  {
    id: 'greatwood',
    label: 'Greatwood',
    stateKey: 'greatwood',
    fresh: freshGreatwood,
    entries: g => GREATWOOD_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'three-watches',
    label: 'Three Watches',
    stateKey: 'threeWatches',
    fresh: freshThreeWatches,
    entries: g => THREE_WATCHES_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'forked-path',
    label: 'Forked Path',
    stateKey: 'forkedPath',
    fresh: freshForkedPath,
    entries: g => FORKED_PATH_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'ironwood',
    label: 'Ironwood',
    stateKey: 'ironwood',
    fresh: freshIronwood,
    entries: g => IRONWOOD_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'gathering-storm',
    label: 'Gathering Storm',
    stateKey: 'gatheringStorm',
    fresh: freshGatheringStorm,
    entries: g => GATHERING_STORM_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
])

export function forestSpec(branch) {
  const spec = FORESTS.find(item => item.id === branch)
  if (!spec) throw new Error('Unknown forest: ' + branch)
  return spec
}

export const play = (g, command, player = 1) => rawAct(g, command, undefined, player)

// Direct standalone branch encounter. Seed, difficulty, mode and player seats
// are explicit; use legalCamp or campDeparture when the continuous Camp road matters.
export function freshEncounter(branch, { seed = 7, difficulty = 'normal', mode = 'journey', seats = [] } = {}) {
  const spec = forestSpec(branch)
  const g = spec.fresh(seed, difficulty, mode)
  assert.equal(g.branch, spec.id)
  assert.equal(g.seed, seed >>> 0)
  assert.equal(g.difficulty, difficulty)
  assert.equal(g.mode, mode)
  for (const [seat, type] of seats)
    assert.equal(play(g, { kind: 'deploy', type }, seat), undefined, `seat ${seat} ${type}`)
  return g
}

// Legal Camp state reached from a real post-Rook Journey snapshot.
export function legalCamp({ seed = 7, difficulty = 'normal', roles = [[1, -1]], gates = null } = {}) {
  const branch = fresh('journey', 1, seed, difficulty, undefined, 'greatwood')
  const g = {}
  assert.equal(restoreState(g, { game: branch.savedCamp, checkpoint: null }), true)
  assert.ok(g.gates, 'Rook completion opens Camp gates')
  assert.equal(g.area, 'camp')
  assert.equal(g.depth, 5)
  if (gates) g.gates = structuredClone(gates)
  for (const [seat, type] of roles) {
    const existing = g.party.find(h => h.player === seat)
    if (existing && existing.type === type) continue
    if (existing) assert.equal(play(g, { kind: 'redeploy' }, seat), undefined)
    assert.equal(play(g, { kind: 'deploy', type }, seat), undefined, `seat ${seat} ${type}`)
  }
  return g
}

// Follow the continuous Camp road into the target forest, securing earlier
// forests only as needed to advance. The target branch starts unsecured.
export function reachForest(g, target) {
  const order = ['greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm']
  assert.ok(order.includes(target))
  if (g.area === 'camp') {
    step(g)
    assert.ok(g.branch, 'continuous Camp road enters a forest')
    if (g.continuation?.approach) delete g.continuation.approach
  }
  for (let guard = 0; g.branch !== target && guard < 6; guard++) {
    assert.ok(order.includes(g.branch))
    if (!g[forestSpec(g.branch).stateKey].secured) secureBranch(g)
    if (g.branch === 'greatwood') {
      step(g)
    } else {
      const next = nextForest(g)
      assert.ok(next, `expected next forest after ${g.branch}`)
      assert.equal(play(g, { kind: 'departGate', type: next.id }), undefined)
    }
    if (g.continuation?.approach) delete g.continuation.approach
  }
  assert.equal(g.branch, target)
  return g
}

export function enterForestFromCamp(camp, target) {
  return reachForest(camp, target)
}

// Run the real Greatwood siege completion transition on an active outing.
export function secureGreatwood(g) {
  assert.equal(g.branch, 'greatwood')
  g.greatwood.phase = 'field'
  g.greatwood.siege.active = true
  g.greatwood.siege.started = true
  g.units = []
  g.phase = 'play'
  g.countdown = 0
  step(g)
  assert.equal(g.greatwood.secured, true)
  assert.equal(g.greatwood.completed, true)
  return g
}

export function secureThreeWatches(g) {
  assert.equal(g.branch, 'three-watches')
  g.threeWatches.waveStarted = true
  g.threeWatches.schedule = []
  g.units = []
  g.phase = 'play'
  g.countdown = 0
  step(g)
  assert.equal(g.threeWatches.secured, true)
  assert.equal(g.threeWatches.completed, true)
  return g
}

export function secureForkedPath(g) {
  assert.equal(g.branch, 'forked-path')
  g.forkedPath.waveStarted = true
  g.forkedPath.schedule = []
  g.units = []
  g.phase = 'play'
  g.countdown = 0
  step(g)
  assert.equal(g.forkedPath.secured, true)
  assert.equal(g.forkedPath.completed, true)
  return g
}

export function secureIronwood(g) {
  assert.equal(g.branch, 'ironwood')
  g.ironwood.waveStarted = true
  g.ironwood.schedule = []
  g.units = []
  g.phase = 'play'
  g.countdown = 0
  step(g)
  assert.equal(g.ironwood.secured, true)
  assert.equal(g.ironwood.completed, true)
  return g
}

function secureBranch(g) {
  if (g.branch === 'greatwood') return secureGreatwood(g)
  if (g.branch === 'three-watches') return secureThreeWatches(g)
  if (g.branch === 'forked-path') return secureForkedPath(g)
  if (g.branch === 'ironwood') return secureIronwood(g)
  assert.fail('cannot secure ' + g.branch)
}

export function winGreatwood(g) {
  reachForest(g, 'greatwood')
  if (!g.greatwood.secured) secureGreatwood(g)
  return g
}

export function winThreeWatches(g) {
  reachForest(g, 'three-watches')
  if (!g.threeWatches.secured) secureThreeWatches(g)
  return g
}

export function winForkedPath(g) {
  reachForest(g, 'forked-path')
  if (!g.forkedPath.secured) secureForkedPath(g)
  return g
}

export function winIronwood(g) {
  reachForest(g, 'ironwood')
  if (!g.ironwood.secured) secureIronwood(g)
  return g
}

// Legal Camp departure into a forest branch through the continuous route.
export function campDeparture(branch, options = {}) {
  return reachForest(legalCamp(options), branch)
}

export function branchEntriesConnected(g) {
  const spec = forestSpec(g.branch)
  const route = routeFor(g, g.towers, sectorEnd(g), false)
  for (const tile of spec.entries(g)) {
    assert.ok(g.next[tile] >= 0, `${spec.id} entry ${tile} connects through next`)
    assert.ok(route[tile] >= 0, `${spec.id} entry ${tile} reaches the keep`)
  }
}

export function assertCoordinatesContinuous(g) {
  for (const h of g.party) {
    assert.equal(worldCell(g, h.a, h.b), h.i, `seat ${h.player} coordinate continuity`)
  }
}

export function assertSharedSlots(g, seats) {
  const usage = buildingSlotUsage(g)
  assert.ok(usage, 'building shares active')
  assert.deepEqual(usage.rows.map(row => row.seat), [...seats].sort((a, b) => a - b))
  assert.equal(usage.rows.reduce((sum, row) => sum + row.cap, 0), usage.total)
  assert.ok(Math.max(...usage.rows.map(row => row.cap)) - Math.min(...usage.rows.map(row => row.cap)) <= 1)
  assert.equal(usage.team.used, 0)
}
