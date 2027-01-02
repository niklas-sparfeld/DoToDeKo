import test from 'node:test'
import assert from 'node:assert/strict'
import { step, snapshotState, restoreState } from './public/game.js'
import { availableCharacters } from './public/expedition.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { boardTiles, buildableAt, mapAt, sectorEnd } from './public/world.js'
import { constructionCellError } from './public/construction.js'
import { isExplored, isHidden, isVisible, revealedTiles } from './public/explore.js'
import {
  FORESTS, freshEncounter, branchEntriesConnected, assertCoordinatesContinuous, assertSharedSlots, play,
} from './tests/forest.mjs'

const partyShape = g => g.party.map(h => [h.player, h.type])
const partyCoords = g => g.party.map(h => [h.player, h.type, h.a, h.b, h.i])
const seatCaps = g => buildingSlotUsage(g).rows.map(row => [row.seat, row.cap])
test('all forests create deterministic seeded encounters with explicit roles, shares and local routes', () => {
  for (const spec of FORESTS) {
    const options = { seed: 73, difficulty: 'hard', seats: [[1, -1], [2, -1], [3, -1]] }
    const a = freshEncounter(spec.id, options)
    const b = freshEncounter(spec.id, options)
    assert.deepEqual(snapshotState(a), snapshotState(b), spec.id + ' deterministic creation')
    assert.equal(a.branch, spec.id)
    assert.equal(a.seed, 73)
    assert.equal(a.difficulty, 'hard')
    assert.equal(a.standalone, spec.id)
    assert.equal(a.savedCamp, undefined)
    assert.equal(a.continuation, undefined)
    assert.deepEqual(partyShape(a), [[1, -1], [2, -1], [3, -1]])
    const roles = availableCharacters(a)
    assert.ok(roles.includes(-1) && roles.includes(-2), spec.id + ' builder roles')
    if (spec.id === 'greatwood') assert.ok(roles.includes(0) && roles.includes('ranger'))
    else assert.deepEqual(roles, [-1, -2])
    assertSharedSlots(a, [1, 2, 3])
    const layout = mapAt(a, 0)
    assert.equal(buildableAt(a, sectorEnd(a)), false, spec.id + ' keep stays clear')
    // The construction grid shows every open site allowed by the layout.
    for (let i = 0; i < boardTiles(a); i++) {
      const shown = !layout.tree[i] && !layout.unbuildable[i]
      assert.equal(buildableAt(a, i), shown, spec.id + ' construction grid at ' + i)
      if (shown && spec.id !== 'greatwood') assert.ok(layout.gladeMask[i])
    }
    branchEntriesConnected(a)
    assertCoordinatesContinuous(a)
  }
})

test('Deep Wood keeps explored ground revealed regardless of the sight mask', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, { seed: 7, difficulty: 'normal', seats: [[1, -1]] })
    const state = g[spec.stateKey]
    const exploredTiles = []
    for (let i = 0; i < boardTiles(g); i++) if (isExplored(g, 1, i)) exploredTiles.push(i)
    assert.ok(exploredTiles.length > 0, spec.id + ' has explored ground')
    assert.equal(revealedTiles(g), exploredTiles.length)
    assert.equal(isVisible(g, boardTiles(g)), false, 'unused mask capacity is outside the layout')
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
      // Change discovery on the same terrain without moving or changing the site.
      const site = exploredTiles.find(i => buildableAt(g, i))
      const full = state.explored
      state.explored = '0'.repeat(full.length)
      assert.equal(constructionCellError(g, site), 'Explore this ground first')
      state.explored = full
      assert.equal(constructionCellError(g, site), null)
    }
  }
})

test('isolated forests reject retired travel and discovery commands', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, { seed: 7, difficulty: 'normal', seats: [[1, -1]] })
    const before = JSON.stringify(snapshotState(g))
    for (const command of [
      { kind: 'scout', type: 'greatwood' },
      { kind: 'departGate', type: 'greatwood' },
      { kind: 'departGate', type: 'three-watches' },
      { kind: 'departGreatwood' },
      { kind: 'departThreeWatches' },
      { kind: 'scout', type: 'west' },
      { kind: 'departGate', type: 'west' },
      { kind: 'returnCamp' },
      { kind: 'discover', slot: 1 },
    ]) {
      assert.notEqual(play(g, command), undefined, spec.id + ' ' + command.kind + ' ' + (command.type ?? ''))
      assert.equal(JSON.stringify(snapshotState(g)), before, spec.id + ' unchanged after ' + command.kind)
    }
  }
})

test('all forests round-trip saves and checkpoints while keeping coordinates, routes and shares', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, {
      seed: 61, difficulty: 'hard', seats: [[1, -1], [2, -1]],
    })
    g.gold = 211
    const before = {
      seed: g.seed,
      difficulty: g.difficulty,
      width: g.width,
      height: g.height,
      coords: partyCoords(g),
      caps: seatCaps(g),
    }
    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    assert.equal('savedCamp' in saved.game, false, spec.id + ' board excludes Camp')
    assert.equal('savedCamp' in saved.checkpoint, false, spec.id + ' checkpoint excludes Camp')
    const restored = {}
    assert.equal(restoreState(restored, saved), true, spec.id + ' restore')
    assert.equal(restored.branch, spec.id)
    assert.equal(restored.standalone, spec.id)
    assert.equal(restored.seed, before.seed)
    assert.equal(restored.difficulty, before.difficulty)
    assert.equal(restored.width, before.width)
    assert.equal(restored.height, before.height)
    const partial = structuredClone(saved)
    delete partial.checkpoint.height
    assert.equal(restoreState(restored, partial), false, spec.id + ' requires checkpoint dimensions')
    const branch = saved.game[spec.stateKey]
    const schedule = branch.waves ?? branch.tuning.rounds
    schedule.pop()
    assert.equal(restoreState(restored, saved), false, spec.id + ' rejects truncated encounters')
    assert.equal(restored.gold, 211)
    assert.deepEqual(partyCoords(restored), before.coords)
    assert.equal(restored.savedCamp, undefined)
    assert.equal(restored.continuation, undefined)
    assert.deepEqual(seatCaps(restored), before.caps)
    branchEntriesConnected(restored)
    assertCoordinatesContinuous(restored)
  }
})

test('all forests retry from the wave-start checkpoint with seeds, seats, routes and shares intact', () => {
  for (const spec of FORESTS) {
    const g = freshEncounter(spec.id, {
      seed: 51, difficulty: 'brutal', seats: [[1, -1], [2, -1]],
    })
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
    assert.equal(g.standalone, spec.id)
    assert.equal(g.seed, 51)
    assert.equal(g.difficulty, 'brutal')
    assert.equal(g.wave, start.wave)
    assert.equal(g.phase, 'play')
    assert.equal(g.units.length, 0)
    assert.deepEqual(partyShape(g), [[1, -1], [2, -1]])
    assert.ok(g.party.every(h => h.respawn === 0), spec.id + ' seat timers clear')
    assert.deepEqual(seatCaps(g), caps)
    assert.equal(g.savedCamp, undefined)
    assert.equal(g.continuation, undefined)
    branchEntriesConnected(g)
    assertCoordinatesContinuous(g)
    const retried = JSON.parse(JSON.stringify(snapshotState(g)))
    assert.equal('savedCamp' in retried.checkpoint, false, spec.id + ' retry keeps battlefield checkpoint')
    const restored = {}
    assert.equal(restoreState(restored, retried), true)
    assert.equal(restored.branch, spec.id)
    assert.equal(restored.standalone, spec.id)
    assert.equal(restored.seed, 51)
    assert.deepEqual(partyShape(restored), [[1, -1], [2, -1]])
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

test('all forests keep supported Endless worlds deterministic, shared and restorable without Camp', () => {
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
