import assert from 'node:assert/strict'
import { fresh, step, act as rawAct } from '../public/game.js'
import { freshGreatwood, freshThreeWatches, freshForkedPath, freshIronwood, freshGatheringStorm } from '../public/state.js'
import { routeFor } from '../public/pathing.js'
import {
  GREATWOOD_ENTRIES, THREE_WATCHES_ENTRIES, FORKED_PATH_ENTRIES, IRONWOOD_ENTRIES, GATHERING_STORM_ENTRIES,
  greatwoodEntryTile, sectorEnd, worldCell,
} from '../public/world.js'
import { buildingSlotUsage } from '../public/building-slots.js'

export const FORESTS = Object.freeze([
  {
    id: 'greatwood',
    label: 'Greatwood',
    stateKey: 'greatwood',
    depart: 'departGreatwood',
    fresh: freshGreatwood,
    entries: g => GREATWOOD_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'three-watches',
    label: 'Three Watches',
    stateKey: 'threeWatches',
    depart: 'departThreeWatches',
    fresh: freshThreeWatches,
    entries: g => THREE_WATCHES_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'forked-path',
    label: 'Forked Path',
    stateKey: 'forkedPath',
    depart: 'departForkedPath',
    fresh: freshForkedPath,
    entries: g => FORKED_PATH_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'ironwood',
    label: 'Ironwood',
    stateKey: 'ironwood',
    depart: 'departIronwood',
    fresh: freshIronwood,
    entries: g => IRONWOOD_ENTRIES.map(entry => greatwoodEntryTile(g, entry)),
  },
  {
    id: 'gathering-storm',
    label: 'Gathering Storm',
    stateKey: 'gatheringStorm',
    depart: 'departGatheringStorm',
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
// are explicit; use legalCamp or campDeparture when the Camp gate matters.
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

// Legal Camp state reached through the Rook arena completion and return action.
// Earlier route worlds come from the late-world Journey fixture; Rook's defeat
// still runs completeRookArena, and returnCamp is the real Camp action.
export function legalCamp({ seed = 7, difficulty = 'normal', roles = [[1, -1]], gates = null } = {}) {
  const g = fresh('journey', 1, seed, difficulty, undefined, 'blind-end')
  assert.equal(g.frontier, 10)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(play(g, { kind: 'start' }), undefined)
  const boss = g.units.find(unit => unit.arenaBoss)
  assert.ok(boss, 'Rook arena fixture has its boss')
  boss.hp = 0
  step(g)
  assert.ok(g.gates, 'Rook completion opens Camp gates')
  assert.equal(play(g, { kind: 'returnCamp' }), undefined)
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

// Record a Greatwood victory on a legal Camp and return to it before opening
// the Three Watches trail. No completion flag is written by hand.
export function winGreatwood(camp) {
  assert.equal(camp.area, 'camp')
  assert.equal(play(camp, { kind: 'departGreatwood' }), undefined)
  secureGreatwood(camp)
  assert.equal(play(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.greatwood?.completed, true)
  return camp
}

// Record a Three Watches victory on a legal Camp and return before opening
// the Forked Path trail. No completion flag is written by hand.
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

export function winThreeWatches(camp) {
  assert.equal(camp.area, 'camp')
  assert.equal(play(camp, { kind: 'departThreeWatches' }), undefined)
  secureThreeWatches(camp)
  assert.equal(play(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.threeWatches?.completed, true)
  return camp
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

export function winForkedPath(camp) {
  assert.equal(camp.area, 'camp')
  assert.equal(play(camp, { kind: 'departForkedPath' }), undefined)
  secureForkedPath(camp)
  assert.equal(play(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.forkedPath?.completed, true)
  return camp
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

export function winIronwood(camp) {
  assert.equal(camp.area, 'camp')
  assert.equal(play(camp, { kind: 'departIronwood' }), undefined)
  secureIronwood(camp)
  assert.equal(play(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.ironwood?.completed, true)
  return camp
}

// Legal Camp departure into a forest branch. Three Watches first earns its
// unlock through the real Greatwood victory and Camp return actions; The
// Forked Path also earns the recorded Three Watches victory, and The Ironwood
// also earns the recorded Forked Path victory.
export function campDeparture(branch, options = {}) {
  const spec = forestSpec(branch)
  const g = legalCamp(options)
  if (branch === 'three-watches' || branch === 'forked-path' || branch === 'ironwood' || branch === 'gathering-storm') winGreatwood(g)
  if (branch === 'forked-path' || branch === 'ironwood' || branch === 'gathering-storm') winThreeWatches(g)
  if (branch === 'ironwood' || branch === 'gathering-storm') winForkedPath(g)
  if (branch === 'gathering-storm') winIronwood(g)
  assert.equal(play(g, { kind: spec.depart }), undefined)
  assert.equal(g.branch, spec.id)
  return g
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
