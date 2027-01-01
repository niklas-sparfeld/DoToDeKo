import assert from 'node:assert/strict'
import { step, act as rawAct } from '../public/game.js'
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
// are explicit; campaign destinations use the same isolated boards.
export function freshEncounter(branch, { seed = 7, difficulty = 'normal', mode = 'journey', seats = [] } = {}) {
  const spec = forestSpec(branch)
  const g = spec.fresh(seed, difficulty, mode, undefined, { standalone: spec.id })
  assert.equal(g.branch, spec.id)
  assert.equal(g.seed, seed >>> 0)
  assert.equal(g.difficulty, difficulty)
  assert.equal(g.mode, mode)
  for (const [seat, type] of seats)
    assert.equal(play(g, { kind: 'deploy', type }, seat), undefined, `seat ${seat} ${type}`)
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
