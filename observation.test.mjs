import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, snapshotState } from './public/game.js'
import { START, sectorMap } from './public/world.js'
import { rules } from './public/config.js'
import { assignGroup, createCommandGroups } from './public/command-groups.js'
import { tickDefenseField } from './public/defense-field.js'
import { createObserver, setVisibility, observe } from './public/observation.js'

const left = START + 8, right = left + 1
function unit(id, side, i) {
  return { id, side, i, to: i, p: 0, hp: 10000, max: 10000, type: 'raider', gear: { level: 1 } }
}

function board() {
  const g = fresh('forest', 1, 42)
  g.commandGroups = createCommandGroups()
  g.units = [unit(1, 0, left), unit(2, 1, right), unit(3, 1, right)]
  g.towers = [{
    i: right - g.width, type: rules.towers.findIndex(t => t.id === 'ember'),
    level: 1, owner: 1, side: 0, ready: 0,
  }]
  return g
}

function phase(g, preset) {
  for (const team of g.teams) setVisibility(g, team, preset, { layers: ['units'] })
  g.phaseTick = g.tick
}

function combat(g) {
  phase(g, 'visible')
  assignGroup(g, g.units)
  for (let i = 0; i < 20; i++) {
    tickDefenseField(g, { prepare: () => new Map() })
    g.tick++
  }
  phase(g, 'frozen')
}

test('planning keeps own edits live and holds the last combat formation across snapshot replay and a second round', () => {
  const g = board()
  g.teams = [createObserver(0), createObserver(1)]
  for (const team of g.teams) setVisibility(g, team, 'scouted')
  const view = (game, side) => observe(game, game.teams[side]).units
  assert.deepEqual(view(g, 0).live, [g.units[0]])
  assert.deepEqual(view(g, 1).live, g.units.slice(1))
  assert.deepEqual(observe(g, g.teams[1]).structures.live, g.towers)
  combat(g)
  assert.ok(g.units[1].hp < g.units[1].max)
  const previous = structuredClone(g.units)
  g.units[0].gear.level++
  g.units[1].gear.level++
  g.units[1].i = g.units[1].to = right + 1
  g.units[1].hp = 100
  g.units.pop()
  g.units.push(unit(4, 1, right))
  g.tick++
  for (const team of g.teams) setVisibility(g, team, 'frozen', { layers: ['units'] })
  assert.deepEqual(view(g, 0).frozen, previous.slice(1))
  assert.deepEqual(view(g, 1).frozen, previous.slice(0, 1))
  assert.deepEqual(view(g, 1).live, g.units.slice(1))
  const restored = JSON.parse(JSON.stringify(snapshotState(g))).game
  assert.equal(restored.phaseTick, g.tick - 1)
  for (const game of [g, restored]) {
    assert.deepEqual(view(game, 0).frozen, previous.slice(1))
    phase(game, 'visible')
    for (const side of [0, 1]) assert.deepEqual(view(game, side), { live: g.units, frozen: [] })
  }
  combat(g)
  combat(restored)
  assert.deepEqual(view(restored, 0).frozen, g.units.slice(1))
  assert.deepEqual(view(restored, 1).frozen, g.units.slice(0, 1))
})

test('regional changes affect only selected layers and never duplicate a crossing unit', () => {
  const g = board(), a = createObserver(), b = createObserver()
  const region = { tiles: [right, g.towers[0].i] }
  const ground = observe(g, a).landscape(right)
  assert.ok(ground)
  const history = structuredClone(g.exploration)
  setVisibility(g, a, 'hidden', region)
  assert.equal(observe(g, a).landscape(right), null)
  assert.ok(observe(g, a).landscape(left))
  assert.deepEqual(observe(g, b).units.live, g.units)
  setVisibility(g, a, 'terrain', region)
  assert.deepEqual(observe(g, a).landscape(right), ground)
  assert.deepEqual(observe(g, a).structures.live, [])
  setVisibility(g, a, 'scouted', region)
  assert.deepEqual(observe(g, a).structures.live, g.towers)
  setVisibility(g, a, 'frozen', region)
  g.towers[0].level++
  assert.equal(observe(g, a).structures.frozen[0].level, 1)
  assert.deepEqual(observe(g, a).landscape(right), ground)
  assert.deepEqual(observe(g, a).units, { live: [g.units[0]], frozen: [] })
  setVisibility(g, a, 'visible', { ...region, layers: ['units'] })
  assert.equal(observe(g, a).structures.frozen[0].level, 1)
  setVisibility(g, a, 'frozen', region)
  g.units[1].i = left
  assert.deepEqual(observe(g, a).units, { live: g.units.slice(0, 2), frozen: [g.units[2]] })
  setVisibility(g, a, 'hidden', region)
  assert.deepEqual(observe(g, a).units.frozen, [])
  setVisibility(g, a, 'discovery')
  assert.deepEqual(observe(g, a).units.live, g.units)
  assert.deepEqual(g.exploration, history)
})

test('temporary sight on an unexplored glade leaves the trail unknown afterwards', () => {
  const g = board(), team = createObserver()
  const i = sectorMap(42, 'forest', 1).explore.sites[0].local
  g.units = [unit(5, 1, i)]
  assert.equal(observe(g, team).landscape(i), null)
  setVisibility(g, team, 'frozen')
  assert.deepEqual(observe(g, team).units.frozen, [])
  setVisibility(g, team, 'visible', { tiles: [i] })
  assert.ok(observe(g, team).landscape(i))
  assert.deepEqual(observe(g, team).units.live, g.units)
  setVisibility(g, team, 'discovery')
  assert.equal(observe(g, team).landscape(i), null)
  assert.deepEqual(observe(g, team).units, { live: [], frozen: [] })
})
