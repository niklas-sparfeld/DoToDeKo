import test from 'node:test'
import assert from 'node:assert/strict'
import { step, snapshotState, restoreState } from './public/game.js'
import { deepWood, nextForest } from './public/deep-wood.js'
import { checkpoints } from './public/state.js'
import { availableCharacters } from './public/expedition.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { boardTiles } from './public/world.js'
import { isExplored, isHidden, isVisible } from './public/explore.js'
import {
  FORESTS, freshEncounter, legalCamp, campDeparture, reachForest, secureGreatwood, secureThreeWatches, secureForkedPath, secureIronwood,
  branchEntriesConnected, assertCoordinatesContinuous, assertSharedSlots, play,
} from './tests/forest.mjs'

const partyShape = g => g.party.map(h => [h.player, h.type])
const partyCoords = g => g.party.map(h => [h.player, h.type, h.a, h.b, h.i])
const seatCaps = g => buildingSlotUsage(g).rows.map(row => [row.seat, row.cap])
const campFields = g => ({
  seed: g.seed,
  difficulty: g.difficulty,
  width: g.width,
  frontier: g.frontier,
  depth: g.depth,
  area: g.area,
  gates: structuredClone(g.gates),
  gold: g.gold,
})

test('both forests create deterministic seeded encounters with explicit roles, shares and connected routes', () => {
  for (const spec of FORESTS) {
    const options = { seed: 73, difficulty: 'hard', seats: [[1, -1], [2, -1], [3, -1]] }
    const a = freshEncounter(spec.id, options)
    const b = freshEncounter(spec.id, options)
    assert.deepEqual(snapshotState(a), snapshotState(b), spec.id + ' deterministic creation')
    assert.equal(a.branch, spec.id)
    assert.equal(a.seed, 73)
    assert.equal(a.difficulty, 'hard')
    assert.deepEqual(partyShape(a), [[1, -1], [2, -1], [3, -1]])
    const roles = availableCharacters(a)
    assert.ok(roles.includes(-1) && roles.includes(-2), spec.id + ' builder roles')
    if (spec.id === 'greatwood') assert.ok(roles.includes(0) && roles.includes('ranger'))
    else assert.deepEqual(roles, [-1, -2])
    assertSharedSlots(a, [1, 2, 3])
    branchEntriesConnected(a)
    assertCoordinatesContinuous(a)
  }
})

test('forest quintology keeps explored ground revealed regardless of the sight mask', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, { seed: 7, difficulty: 'normal', seats: [[1, -1]] })
    const state = g[spec.stateKey]
    const exploredTiles = []
    for (let i = 0; i < boardTiles(g); i++) if (isExplored(g, 1, i)) exploredTiles.push(i)
    assert.ok(exploredTiles.length > 0, spec.id + ' has explored ground')
    state.sight = '0'.repeat(state.sight.length)
    for (const i of exploredTiles) {
      assert.equal(isHidden(g, i), false, spec.id + ' explored tile is revealed')
      assert.equal(isVisible(g, i), true, spec.id + ' explored tile shows live targets')
    }
    if (spec.id === 'greatwood') {
      const hidden = [...Array(boardTiles(g)).keys()].find(i => !isExplored(g, 1, i))
      assert.ok(hidden != null, 'Greatwood still starts with unexplored fog')
      assert.equal(isHidden(g, hidden), true)
      assert.equal(isVisible(g, hidden), false)
    } else {
      assert.equal(exploredTiles.length, boardTiles(g), spec.id + ' has no exploration fog')
    }
  }
})

test('Camp has no gate or dropdown world selection; the continuous road enters Greatwood', () => {
  const camp = legalCamp({ seed: 7, difficulty: 'normal', roles: [[1, -1]] })
  const before = JSON.stringify(snapshotState(camp))
  for (const command of [
    { kind: 'scout', type: 'greatwood' },
    { kind: 'departGate', type: 'greatwood' },
    { kind: 'departGate', type: 'three-watches' },
    { kind: 'departGreatwood' },
    { kind: 'departThreeWatches' },
    { kind: 'scout', type: 'west' },
    { kind: 'departGate', type: 'west' },
    { kind: 'returnCamp' },
  ]) {
    assert.notEqual(play(camp, command), undefined, command.kind + ' ' + (command.type ?? ''))
    assert.equal(JSON.stringify(snapshotState(camp)), before)
  }
  step(camp)
  assert.equal(camp.branch, 'greatwood')
  assert.equal(camp.continuation?.approach, true)
})

test('both forests round-trip saves and checkpoints while keeping coordinates, routes, shares and Camp data', () => {
  for (const spec of FORESTS) {
    const g = campDeparture(spec.id, {
      seed: 61, difficulty: 'hard', roles: [[1, -1], [2, -1]],
    })
    g.gold = 211
    const before = {
      seed: g.seed,
      difficulty: g.difficulty,
      width: g.width,
      height: g.height,
      coords: partyCoords(g),
      caps: seatCaps(g),
      camp: {
        seed: g.savedCamp.seed,
        frontier: g.savedCamp.frontier,
        depth: g.savedCamp.depth,
        area: g.savedCamp.area,
        width: g.savedCamp.width,
        gates: structuredClone(g.savedCamp.gates),
      },
    }
    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    assert.equal('savedCamp' in saved.checkpoint, false, spec.id + ' checkpoint excludes Camp')
    const restored = {}
    assert.equal(restoreState(restored, saved), true, spec.id + ' restore')
    assert.equal(restored.branch, spec.id)
    assert.equal(restored.seed, before.seed)
    assert.equal(restored.difficulty, before.difficulty)
    assert.equal(restored.width, before.width)
    assert.equal(restored.height, before.height)
    assert.equal(restored.gold, 211)
    assert.deepEqual(partyCoords(restored), before.coords)
    assert.deepEqual({
      seed: restored.savedCamp.seed,
      frontier: restored.savedCamp.frontier,
      depth: restored.savedCamp.depth,
      area: restored.savedCamp.area,
      width: restored.savedCamp.width,
      gates: restored.savedCamp.gates,
    }, before.camp)
    assert.deepEqual(seatCaps(restored), before.caps)
    branchEntriesConnected(restored)
    assertCoordinatesContinuous(restored)
  }
})

test('both forests retry from the wave-start checkpoint with seeds, seats, routes and shares intact', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, {
      seed: 51, difficulty: 'brutal', seats: [[1, -1], [2, -1]],
    })
    const campBefore = campFields(g.savedCamp)
    if (spec.id === 'gathering-storm') {
      assert.equal(play(g, { kind: 'ready' }, 1), undefined)
      assert.equal(play(g, { kind: 'ready' }, 2), undefined)
      for (let n = 0; n < 60 && g.gatheringStorm.phase === 'reveal'; n++) step(g)
      assert.equal(g.gatheringStorm.phase, 'fight')
    } else {
      assert.equal(play(g, { kind: 'start' }), undefined)
    }
    const start = JSON.parse(JSON.stringify(snapshotState(g).checkpoint))
    const caps = seatCaps(g)
    for (let n = 0; n < 8; n++) step(g)
    g.hp = 0
    g.phase = 'lost'
    assert.equal(play(g, { kind: 'reset' }), undefined)
    assert.equal(g.branch, spec.id)
    assert.equal(g.seed, 51)
    assert.equal(g.difficulty, 'brutal')
    assert.equal(g.wave, start.wave)
    assert.equal(g.phase, 'play')
    assert.equal(g.units.length, 0)
    assert.deepEqual(partyShape(g), [[1, -1], [2, -1]])
    assert.ok(g.party.every(h => h.respawn === 0), spec.id + ' seat timers clear')
    assert.deepEqual(seatCaps(g), caps)
    assert.deepEqual(campFields(g.savedCamp), campBefore, spec.id + ' retry retains Camp')
    branchEntriesConnected(g)
    assertCoordinatesContinuous(g)
    const retried = JSON.parse(JSON.stringify(snapshotState(g)))
    assert.equal('savedCamp' in retried.checkpoint, false, spec.id + ' retry keeps battlefield checkpoint')
    const restored = {}
    assert.equal(restoreState(restored, retried), true)
    assert.equal(restored.branch, spec.id)
    assert.equal(restored.seed, 51)
    assert.deepEqual(partyShape(restored), [[1, -1], [2, -1]])
    assert.deepEqual(campFields(restored.savedCamp), campBefore)
  }
})

test('active forests reject returnCamp without teleporting or changing state', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, { seed: 63, difficulty: 'normal', seats: [[1, -1]] })
    g.gold = 275
    const before = JSON.stringify(snapshotState(g))
    assert.notEqual(play(g, { kind: 'returnCamp' }), undefined, spec.id)
    assert.equal(JSON.stringify(snapshotState(g)), before, spec.id + ' unchanged')
  }
})

test('forward forest transitions preserve Camp fields and completed siblings', () => {
  const g = legalCamp({ seed: 65, difficulty: 'normal', roles: [[1, -1], [2, 0]] })
  const campState = campFields(g)
  reachForest(g, 'greatwood')
  assert.equal(g.branch, 'greatwood')
  secureGreatwood(g)
  step(g)
  if (g.continuation?.approach) delete g.continuation.approach
  assert.equal(g.branch, 'three-watches')
  assert.equal(g.savedCamp.greatwood.completed, true)
  assert.deepEqual(campFields(g.savedCamp), campState)
  secureThreeWatches(g)
  assert.equal(play(g, { kind: 'departGate', type: 'forked-path' }), undefined)
  assert.equal(g.branch, 'forked-path')
  assert.equal(g.savedCamp.greatwood.completed, true)
  assert.equal(g.savedCamp.threeWatches.completed, true)
  assert.equal(g.savedCamp.threeWatches.parked, undefined)
  const savedFields = campFields(g.savedCamp)
  assert.deepEqual({ ...savedFields, gold: 0 }, { ...campState, gold: 0 })
})

test('both forests keep supported Endless worlds deterministic, shared and restorable without Camp', () => {
  for (const spec of FORESTS) {
    const options = {
      seed: 88, difficulty: 'nightmare', mode: 'endless', seats: [[1, -1], [2, -1]],
    }
    const a = freshEncounter(spec.id, options)
    const b = freshEncounter(spec.id, options)
    assert.equal(a.mode, 'endless')
    assert.equal(a.world, spec.id)
    assert.equal(a.branch, spec.id)
    assert.equal(a.difficulty, 'nightmare')
    assert.deepEqual(snapshotState(a), snapshotState(b))
    assert.deepEqual(partyShape(a), [[1, -1], [2, -1]])
    assertSharedSlots(a, [1, 2])
    branchEntriesConnected(a)
    assertCoordinatesContinuous(a)
    const before = JSON.stringify(snapshotState(a))
    assert.notEqual(play(a, { kind: 'returnCamp' }), undefined)
    assert.equal(JSON.stringify(snapshotState(a)), before)
    const saved = JSON.parse(JSON.stringify(snapshotState(a)))
    const restored = {}
    assert.equal(restoreState(restored, saved), true)
    assert.equal(restored.mode, 'endless')
    assert.equal(restored.world, spec.id)
    assert.equal(restored.branch, spec.id)
    assert.equal(restored.seed, 88)
    assert.equal(restored.difficulty, 'nightmare')
    assert.deepEqual(partyShape(restored), [[1, -1], [2, -1]])
    assertSharedSlots(restored, [1, 2])
    branchEntriesConnected(restored)
    assertCoordinatesContinuous(restored)
  }
})

test('Journey reaches all five Deep Wood worlds across live ticks and reloads', () => {
  let g = legalCamp()
  reachForest(g, 'greatwood')
  assert.equal(g.branch, 'greatwood')
  secureGreatwood(g)
  step(g)
  assert.equal(g.branch, 'three-watches')
  delete g.continuation.approach
  for (const [index, secure] of [secureThreeWatches, secureForkedPath, secureIronwood].entries()) {
    secure(g)
    assert.equal(restoreState(g, JSON.parse(JSON.stringify(snapshotState(g)))), true)
    const target = deepWood[index + 2]
    assert.equal(nextForest(g), target)
    assert.equal(play(g, { kind: 'departGate', type: target.id }), undefined)
    assert.equal(g.branch, target.id)
  }
  const schedule = structuredClone(g.gatheringStorm.secret.schedule)
  assert.equal(restoreState(g, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(g.branch, 'gathering-storm')
  assert.deepEqual(g.gatheringStorm.secret.schedule, schedule)
})

test('one play command advances a cleared Journey forest', () => {
  const g = legalCamp()
  step(g)
  delete g.continuation.approach
  secureGreatwood(g)
  step(g)
  delete g.continuation.approach
  assert.equal(play(g, { kind: 'deploy', type: -2 }, 7), undefined)
  const team = partyShape(g)
  for (const [index, secure] of [secureThreeWatches, secureForkedPath, secureIronwood].entries()) {
    const current = deepWood[index + 1]
    const next = deepWood[index + 2]
    const depart = { kind: 'departGate', type: next.id }
    assert.equal(play(g, depart), 'Trail locked')
    secure(g)
    assert.equal(restoreState(g, JSON.parse(JSON.stringify(snapshotState(g)))), true)
    assert.equal(nextForest(g), next)
    assert.equal(play(g, { kind: 'departGate', type: 'greatwood' }), 'Trail locked')
    assert.equal(play(g, depart), undefined)
    assert.equal(g.branch, next.id)
    assert.deepEqual(partyShape(g), team)
    assert.equal(g.savedCamp[current.key].completed, true)
    assert.equal(g.savedCamp[current.key].parked, undefined)
    assert.equal(checkpoints.get(g).branch, next.id)
    assert.equal(play(g, depart), 'Trail locked')
  }
  const schedule = structuredClone(g.gatheringStorm.secret.schedule)
  const before = JSON.stringify(snapshotState(g))
  assert.notEqual(play(g, { kind: 'returnCamp' }), undefined)
  assert.equal(JSON.stringify(snapshotState(g)), before)
  assert.equal(restoreState(g, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(g.branch, 'gathering-storm')
  assert.deepEqual(g.gatheringStorm.secret.schedule, schedule)
})
