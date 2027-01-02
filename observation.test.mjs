import test from 'node:test'
import assert from 'node:assert/strict'
import { controls } from './tests/input.mjs'
import { reconcileSelection, workerSelection } from './public/selection.js'
import { isHidden } from './public/explore.js'
import { fresh, snapshotState, restoreState } from './public/game.js'
import { START, sectorMap } from './public/world.js'
import { rules } from './public/config.js'
import { assignGroup, createCommandGroups } from './public/command-groups.js'
import { tickDefenseField } from './public/defense-field.js'
import { observerSnapshot } from './public/observer-client.js'
import { mergeWirePatch } from './public/net.js'
import { planningBoard, showFormations } from './tests/observation.mjs'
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

function formation(g) {
  return g.units.map(({ commandGroup, orderIndex, ...actor }) => actor)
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
  const previous = structuredClone(formation(g))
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
  assert.deepEqual(view(restored, 0).frozen, formation(g).slice(1))
  assert.deepEqual(view(restored, 1).frozen, formation(g).slice(0, 1))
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

test('campaign restore and per-seat patch replay preserve sightings without replacing the live roster', () => {
  const g = planningBoard()
  const [a, b] = g.units
  assert.deepEqual(observerSnapshot(g, 1).units, [a])
  assert.deepEqual(observerSnapshot(g, 2).units, [b])
  showFormations(g, 'visible')
  g.shots = [{ i: a.i, target: [b.i % g.width, Math.floor(b.i / g.width)] }]
  assert.equal(observerSnapshot(g, 1).shots.length, 1)
  showFormations(g, 'frozen')
  b.hp--
  const save = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = {}
  assert.ok(restoreState(restored, save))
  const first = observerSnapshot(restored, 1)
  assert.equal(first.shots.length, 0)
  assert.equal(first.units[1].hp, b.max)
  assert.equal(first.units[1].remembered, true)
  assert.equal(observerSnapshot(restored, 2).units[0].hp, b.hp)
  const next = mergeWirePatch(restored, { units: { __array: { changes: { 1: { hp: 1 } } } } })
  assert.deepEqual(observerSnapshot(next, 1).units, first.units)
  assert.equal(observerSnapshot(next, 2).units[0].hp, 1)
  showFormations(next, 'visible')
  assert.deepEqual(observerSnapshot(next, 1).units, next.units)
  assert.equal(next.units[1].hp, 1)
  assert.equal(restored.units[1].hp, b.hp)
  for (const corrupt of [
    o => { o.seats[2] = 2 },
    o => { o.views[0].units.mode = 'unknown' },
    o => { o.views[0].units.tiles[-1] = 'live' },
    o => { o.views[0].units.memory[0].actor.hp = null },
    o => { o.views[0].units.memory.push(o.views[0].units.memory[0]) },
    o => { delete o.views[0].structures },
  ]) {
    const bad = structuredClone(save)
    corrupt(bad.game.observation)
    assert.equal(restoreState({}, bad), false)
  }
})

test('concealment covers workers and allies, while structures stay scouted regardless of roster', () => {
  const g = planningBoard()
  const observer = g.observation.views[0] = createObserver()
  const [a, b] = g.units
  g.allies = [unit(1, 0, a.i)]
  b.structure = 'Tower'
  setVisibility(g, observer, 'hidden')
  const hidden = observerSnapshot(g, 1)
  assert.equal(hidden.party.some(p => p.active), false)
  assert.equal(hidden.units.length + hidden.allies.length, 0)
  assert.ok(isHidden(hidden, a.i))
  assert.ok(!isHidden(g, a.i))
  setVisibility(g, observer, 'scouted')
  assert.deepEqual(observerSnapshot(g, 1).units, [b])
  setVisibility(g, observer, 'visible')
  g.party[1].orders = [{ kind: 'move', i: b.i }]
  setVisibility(g, observer, 'frozen')
  const hp = g.party[1].hp
  g.party[1].hp--
  g.allies = []
  const frozen = observerSnapshot(g, 1)
  assert.equal(frozen.party[1].hp, hp)
  assert.deepEqual(frozen.party[1].orders, [])
  assert.equal(frozen.allies[0].remembered, true)
  assert.equal(frozen.units.length, 2)
  assert.equal(g.party[1].orders.length, 1)
  setVisibility(g, observer, 'visible')
  assert.deepEqual(observerSnapshot(g, 1).allies, [])
})

for (const hero of [false, true]) {
  test((hero ? 'hero' : 'worker') + ' can inspect remembered units but only attack live ones', t => {
    const { app, calls, click } = controls(t, { hero })
    const g = app.g
    const view = createObserver(0)
    g.observation = { views: [view], seats: { 1: 0 } }
    g.hero.side = 0
    g.units = [unit(1, 1, 10 * g.width + 10)]
    setVisibility(g, view, 'visible')
    setVisibility(g, view, 'frozen', { layers: ['units'] })
    app.g = observerSnapshot(g, 1)
    click(200, { button: 2 })
    assert.deepEqual(calls, [])
    click(200)
    assert.equal(app.enemyId, 1)
    setVisibility(g, view, 'visible')
    app.g = observerSnapshot(g, 1)
    if (!hero) app.selection = workerSelection(1)
    click(200, { button: 2 })
    assert.equal(calls.at(-1)?.[0], 'attack')
  })
}

test('remembered towers can be inspected but cannot be recalled or managed', t => {
  const { app, calls, click, press } = controls(t)
  const g = app.g, view = createObserver()
  g.observation = { views: [view], seats: { 1: 0 } }
  g.towers = [{ i: 10 * g.width + 10, id: 1, type: 0, level: 0, owner: 1 }]
  setVisibility(g, view, 'visible')
  app.g = observerSnapshot(g, 1)
  click(200)
  assert.equal(app.selection.kind, 'towers')
  press('1', true)
  setVisibility(g, view, 'frozen', { layers: ['structures'] })
  g.towers[0].level++
  app.g = observerSnapshot(g, 1)
  app.selection = reconcileSelection(app.selection, app.g, 1)
  assert.equal(app.selection.kind, 'none')
  press('1')
  assert.notEqual(app.selection.kind, 'towers')
  click(200)
  assert.equal(app.selection.kind, 'towerInspect')
  assert.equal(app.g.towers[0].level, 0)
  press('q', true)
  press('r', true)
  assert.deepEqual(calls, [])
})

test('freezing the board keeps only detected units and survives a full landscape restore', () => {
  const g = planningBoard()
  const view = g.observation.views[0]
  setVisibility(g, view, 'visible')
  const [a, b] = g.units
  b.invisible = true
  const tile = observe(g, view).landscape(a.i)
  setVisibility(g, view, 'frozen')
  b.invisible = false
  const restored = {}
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.deepEqual(observerSnapshot(restored, 1).units.map(u => u.id), [a.id])
  assert.deepEqual(observe(restored, restored.observation.views[0]).landscape(a.i), tile)
  setVisibility(restored, restored.observation.views[0], 'visible')
  assert.deepEqual(observerSnapshot(restored, 1).units.map(u => u.id), [a.id, b.id])
})
