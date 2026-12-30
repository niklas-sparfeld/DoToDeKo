import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { SPRENGLPATZ_ID, worldPolicy } from './public/world-policy.js'
import { RANGE_AUTHORED_STEPS, rangeProtectedTile } from './public/range-models.js'
import { rangeDepthAt, attachRangeGround, createRangeGroundState, validateRangeGroundEdits, soilRelief, MAX_RANGE_DEPTH } from './public/range-ground.js'
import { applyRangeWorldBatch, validateRangeTerrainExits, RANGE_MOVEMENT_PROFILE } from './public/range-terrain.js'
import { directedEdge } from './public/navigation.js'
import { resolveMovementProfile } from './public/movement.js'
import { encodeStructureEdits } from './public/structure-damage.js'
import { topAt, groundFloor, raycast } from './public/voxel-world.js'
import { rifleRadius, rangerHeight, rangerEye } from './public/camp-map.js'
import { terrainBase } from './public/terrain.js'
import { mapAt, W } from './public/world.js'

const input = { yaw: Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false, reload: false, jump: false, crouch: false, slow: false }
const range = (seed = 7) => fresh('endless', 1, seed, 'normal', undefined, SPRENGLPATZ_ID)
const ticks = (g, n) => { for (let i = 0; i < n; i++) step(g) }
const tile = (a, b) => b * W + a
function deploy(g, player = 1) {
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  return g.party.find(h => h.player === player)
}
function aim(g, player, yaw, pitch = 0, extra = {}) {
  return act(g, { kind: 'campInput', input: { ...input, yaw, pitch, ...extra } }, player)
}
function blast(g, f) {
  f.grenades.explosive = 1
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  const yaw = Math.atan2(-0.5, 1.5)
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw, pitch: -0.35 }, 1), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, yaw, pitch: -0.35, press: f.pressId }, 1), undefined)
  for (let i = 0; i < 80; i++) {
    step(g)
    if (g.range.lastBatch?.tick === g.tick) return g.range.lastBatch
  }
  throw Error('grenade did not detonate')
}

test('Sprengplatz enables movement profiles on authored steps and persists bounded debt', () => {
  const g = range()
  const f = deploy(g)
  assert.deepEqual(worldPolicy(g), {
    launcher: true, structural: true, movementProfiles: true, excavation: true,
  })
  const profile = resolveMovementProfile(g, f)
  assert.deepEqual(profile, RANGE_MOVEMENT_PROFILE)
  assert.ok(profile.maxUp >= MAX_RANGE_DEPTH)
  assert.ok(profile.maxDown >= MAX_RANGE_DEPTH)
  assert.ok(MAX_RANGE_DEPTH * profile.upCost <= 500)
  assert.ok(MAX_RANGE_DEPTH * profile.downCost <= 500)
  assert.ok(RANGE_AUTHORED_STEPS.length >= 3)
  const step0 = RANGE_AUTHORED_STEPS[0]
  const before = directedEdge(g, tile(step0.col - 1, step0.row), tile(step0.col, step0.row), profile,
    { body: { radius: rifleRadius, height: rangerHeight } })
  assert.equal(before, step0.heightVoxels * profile.upCost)
  // Walking the authored staircase pays the same directional step cost.
  const back = directedEdge(g, tile(step0.col, step0.row), tile(step0.col - 1, step0.row), profile,
    { body: { radius: rifleRadius, height: rangerHeight } })
  assert.equal(back, step0.heightVoxels * profile.downCost)
  Object.assign(f, { a: step0.col - 1.5, b: step0.row, z: 0, vz: 0, grounded: true, moveDebt: 0 })
  let entered = false
  for (let n = 0; n < 80 && !entered; n++) {
    aim(g, 1, Math.PI / 2, 0, { forward: 1 })
    step(g)
    if (f.moveDebt > 0) entered = true
  }
  assert.equal(entered, true)
  assert.ok(f.z > 0)
  const saved = snapshotState(g)
  const copy = range()
  assert.equal(restoreState(copy, saved), true)
  assert.equal(copy.party[0].moveDebt, f.moveDebt)
  assert.deepEqual(copy.movementProfile, profile)
  // Unbounded forged debt is rejected and reset clears it with the generation.
  const bad = structuredClone(saved)
  bad.game.party[0].moveDebt = 1_000_001
  assert.equal(restoreState({}, bad), false)
  assert.equal(act(g, { kind: 'reset' }, 1), undefined)
  assert.equal(g.party[0].moveDebt, undefined)
  assert.equal(g.range.terrain, undefined)
})

test('explosives dig a radial crater that deepens to a cap while preserving protected ground', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 8.5, b: 15.5, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  const hill = 11 * W + 7
  assert.equal(rangeProtectedTile(3, 10), true)
  assert.equal(topAt(g, 7, 11, 0.16, rangerHeight), 0)
  blast(g, f)
  const first = rangeDepthAt(g, hill)
  assert.ok(first > 0 && first <= MAX_RANGE_DEPTH)
  let rim = 0
  for (let row = 10; row <= 12; row++)
    for (let col = 6; col <= 8; col++) {
      const value = -32 * topAt(g, col, row, 0, 0)
      if (col === 7 && row === 11) continue
      rim = Math.max(rim, value)
    }
  assert.ok(-32 * topAt(g, 7, 11, 0, 0) > rim, 'the center is deeper than its rim')
  assert.equal(rangeDepthAt(g, tile(3, 10)), 0, 'the spawn strip stays intact')
  assert.ok(topAt(g, 7, 11, 0.16, rangerHeight) < 0)
  const hit = raycast(g, { a: 7, b: 11, z: 1 }, { a: 7, b: 11, z: -1 })
  assert.ok(Math.abs((1 - 2 * hit) - topAt(g, 7, 11, 0, 0)) < 0.02)
  for (let n = 0; n < 6; n++) blast(g, f)
  assert.equal(rangeDepthAt(g, hill), MAX_RANGE_DEPTH)
  assert.equal(g.range.terrain.revision, g.structureState.revision)
  assert.equal(g.range.terrain.generation, g.range.generation)
})

test('terrain edits round-trip through validated range saves and reject tampering', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 8.5, b: 15.5, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  blast(g, f)
  const depth = rangeDepthAt(g, 11 * W + 7)
  assert.ok(depth > 0)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const copy = range()
  const map = mapAt(copy, tile(7, 11))
  assert.equal(restoreState(copy, snapshot), true)
  assert.equal(rangeDepthAt(copy, tile(7, 11)), depth)
  assert.equal(terrainBase(map, tile(7, 11)), -depth)
  assert.equal(terrainBase(map, tile(7, 11)) / 32, topAt(copy, 7, 11, 0, 0))
  assert.equal(topAt(copy, 7, 11, 0.16, rangerHeight), topAt(g, 7, 11, 0.16, rangerHeight))
  for (const alter of [
    r => { r.terrain.depths[0][1] = MAX_RANGE_DEPTH + 1 },
    r => { r.terrain.depths[0][1] = 0 },
    r => { r.terrain.depths[0][0] = tile(3, 10) },
    r => { r.terrain.generation += 1 },
    r => { r.terrain.version += 1 },
    r => { r.terrain.depths.reverse() },
    r => { r.terrain.depths.push(r.terrain.depths[0].slice()) },
  ]) {
    const bad = structuredClone(snapshot)
    alter(bad.game.range)
    assert.equal(restoreState({}, bad), false)
  }
  assert.equal(validateRangeGroundEdits(g.range.terrain, { generation: g.range.generation }), true)
  assert.equal(act(g, { kind: 'reset' }, 1), undefined)
  assert.equal(g.range.terrain, undefined)
  assert.equal(rangeDepthAt(g, tile(7, 11)), 0)
  assert.equal(restoreState(copy, snapshotState(g)), true)
  assert.equal(rangeDepthAt(copy, tile(7, 11)), 0)
  assert.equal(terrainBase(map, tile(7, 11)), 0)
})

test('full-depth pits stay walkable while stricter profiles reject unsafe exits', () => {
  const g = range()
  deploy(g)
  const old = g.rangeGroundState
  const candidate = createRangeGroundState({ generation: g.range.generation, revision: old.revision })
  for (let row = 13; row <= 15; row++) for (let col = 8; col <= 10; col++)
    candidate.depths.set(tile(col, row), MAX_RANGE_DEPTH)
  attachRangeGround(g, candidate)
  // The Rifleman profile reaches every maximum-depth floor straight out.
  assert.equal(validateRangeTerrainExits(g, RANGE_MOVEMENT_PROFILE).ok, true)
  // A stricter profile still cannot climb the same walls and rejects the soil.
  const strict = { ...RANGE_MOVEMENT_PROFILE, maxUp: 8 }
  const rejected = validateRangeTerrainExits(g, strict)
  assert.equal(rejected.ok, false)
  assert.equal(rejected.reason, 'exits')
  // A shallow ramp into the same depression keeps a directed walk back out.
  candidate.depths.set(tile(7, 12), 7)
  candidate.depths.set(tile(8, 12), 14)
  candidate.depths.set(tile(9, 12), 14)
  assert.equal(validateRangeTerrainExits(g, strict).ok, true)
  assert.equal(validateRangeTerrainExits(g, RANGE_MOVEMENT_PROFILE).ok, true)
  attachRangeGround(g, old)
  assert.equal(validateRangeTerrainExits(g, RANGE_MOVEMENT_PROFILE).ok, true)
  // A live player inside the depression is also checked under both profiles.
  const trapped = createRangeGroundState({ generation: g.range.generation, revision: old.revision })
  for (let row = 13; row <= 15; row++) for (let col = 8; col <= 10; col++)
    trapped.depths.set(tile(col, row), MAX_RANGE_DEPTH)
  const f = g.party[0]
  Object.assign(f, { a: 9, b: 14, z: -MAX_RANGE_DEPTH / 32, grounded: true })
  attachRangeGround(g, trapped)
  assert.equal(validateRangeTerrainExits(g, strict).ok, false)
  assert.equal(validateRangeTerrainExits(g, RANGE_MOVEMENT_PROFILE).ok, true)
  attachRangeGround(g, old)
  Object.assign(f, { a: 3.5, b: 10, z: 0, grounded: true })
})

function rocket(projectileId, a, b, z = 0) {
  return {
    tick: 0, projectileId, shooterId: 1, role: 'ranger', weapon: 'rocket',
    origin: { a, b, z }, direction: { a: 0, b: 0, z: -1 }, radiusVoxels: 32, energy: 240,
  }
}

function apply(g, ...impacts) {
  return applyRangeWorldBatch(g, { generation: g.range.generation, tick: g.tick, impacts })
}

test('explosions launch Riflemen and cut the same crater through their footprint', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 8.45, b: 14.45, z: 0, vz: 0, grounded: true })
  const hit = rocket(1, f.a - 0.12, f.b)
  assert.equal(apply(g, { ...hit, radiusVoxels: 10000 }).changed, false)
  assert.equal(f.grounded, true)
  const impacts = [hit, rocket(2, 5, 7), rocket(3, 10, 14)]
  assert.equal(apply(g, ...impacts).terrain.changed, true)
  const empty = range()
  apply(empty, ...impacts)
  assert.deepEqual(g.range.terrain.depths, empty.range.terrain.depths)
  for (const a of [8, 9]) for (const b of [14, 15]) assert.ok(rangeDepthAt(g, tile(a, b)) > 0)
  assert.equal(rangeDepthAt(g, tile(5, 7)), 0, 'spawn marker support stays intact')
  assert.equal(f.grounded, false)
  step(g)
  assert.ok(f.z > 0)
  assert.ok(f.a > 8.45, 'travel carries the Rifleman away from the blast')
})

test('later explosions deepen damaged neighbours instead of stopping at tile edges', () => {
  const g = range()
  const old = g.rangeGroundState
  const centre = tile(23, 15), neighbour = tile(24, 15)
  const ground = createRangeGroundState({ generation: g.range.generation, revision: old.revision })
  ground.depths.set(centre, 4)
  ground.depths.set(neighbour, 1)
  ground.payload = null
  ground.depthsRef = undefined
  attachRangeGround(g, ground)
  const he = {
    tick: 0, projectileId: 2, shooterId: 1, role: 'ranger', weapon: 'explosive',
    origin: { a: 23, b: 15, z: -4 / 32 + 0.08 }, direction: { a: 0, b: 0, z: 0 },
    radiusVoxels: 102, energy: 120,
  }
  const result = apply(g, he)
  assert.equal(result.terrain.rejected, null)
  assert.equal(result.terrain.changed, true)
  assert.ok(rangeDepthAt(g, centre) > 4)
  assert.ok(rangeDepthAt(g, neighbour) > 1, 'existing crater wall must not shield the neighbour')
})

test('building footings preserve only ground contacts, including after collapse and restore', () => {
  const g = range()
  const footing = [21.75, 4.25], soil = [22.08, 4.22]
  const mixedTile = tile(22, 4), interior = tile(22, 5)
  assert.equal(apply(g, rocket(1, ...soil), rocket(2, 22, 5)).terrain.changed, true)
  assert.equal(groundFloor(g, ...footing), 0)
  assert.ok(groundFloor(g, ...soil) < 0, 'soil on the pillar tile is excavatable')
  assert.ok(rangeDepthAt(g, interior) > 0, 'the roof leaves open ground underneath')

  // Serialize a collapsed building using the regular rigid edit codec.
  const owner = g.structureState.ownerAt('building')
  owner.removed = new Set(owner.blueprint.cells.keys())
  owner.revision = ++g.structureState.revision
  g.range.edits = encodeStructureEdits(g.structureState)
  const copy = {}
  assert.equal(restoreState(copy, structuredClone(snapshotState(g))), true)
  assert.equal(topAt(copy, ...footing), 0, 'the pillar itself is gone')
  for (let i = 3; i <= 8; i++) apply(copy, rocket(i, ...soil, groundFloor(copy, ...soil)))
  assert.equal(groundFloor(copy, ...soil), -MAX_RANGE_DEPTH / 32)
  assert.equal(groundFloor(copy, ...footing), 0)
  const a = footing[0], b = footing[1]
  assert.equal(raycast(copy, { a, b, z: 1 }, { a, b, z: -1 }), 0.5)

  const current = structuredClone(snapshotState(copy))
  assert.equal(restoreState({}, current), true)
  const grid = copy.rangeGroundState.relief.get(mixedTile).grid.slice()
  grid[24 * 32 + 8] -= 1
  const entry = current.game.range.terrain.depths.find(([id]) => id === mixedTile)
  entry[2] = soilRelief(grid).code
  assert.equal(validateRangeGroundEdits(current.game.range.terrain), false)
  assert.equal(restoreState({}, current), false)
})

test('simultaneous blasts keep a deep climbable crater and wall damage under one revision', () => {
  const g = range()
  const wall = rocket(7, 11.95, 10, 0.53)
  wall.direction = { a: 1, b: 0, z: 0 }
  const overlapping = Array.from({ length: 6 }, (_, id) => rocket(id + 1, 9, 14, 0.8))
  const first = apply(g, ...overlapping, wall)
  assert.equal(first.terrain.rejected, null)
  assert.equal(first.terrain.changed, true)
  assert.equal(first.structure.changed, true)
  assert.equal(first.revision, 1)
  assert.equal(g.range.terrain.revision, g.range.edits.revision)
  assert.equal(rangeDepthAt(g, tile(9, 14)), MAX_RANGE_DEPTH)
  assert.equal(validateRangeTerrainExits(g).ok, true)
  const next = apply(g, rocket(8, 9, 14, 0.8), { ...wall, projectileId: 9 })
  assert.equal(next.terrain.changed, true)
  assert.equal(next.structure.changed, true)
  assert.equal(next.revision, 2)
  assert.equal(g.range.terrain.revision, g.range.edits.revision)
  assert.equal(rangeDepthAt(g, tile(9, 14)), MAX_RANGE_DEPTH)
})

test('walk a level trench bottom and climb the steep side with a small step cost', () => {
  const g = range()
  const f = deploy(g)
  const ground = createRangeGroundState({ generation: g.range.generation })
  for (let a = 7; a <= 10; a++) ground.depths.set(tile(a, 14), MAX_RANGE_DEPTH)
  ground.depths.set(tile(11, 14), 4)
  attachRangeGround(g, ground)
  const options = { body: { radius: rifleRadius, height: rangerHeight } }
  const edge = (from, to) => directedEdge(g, from, to, g.movementProfile, options)
  assert.equal(edge(tile(8, 14), tile(8, 13)), MAX_RANGE_DEPTH * g.movementProfile.upCost)
  assert.equal(edge(tile(8, 13), tile(8, 14)), MAX_RANGE_DEPTH * g.movementProfile.downCost)
  assert.equal(edge(tile(8, 14), tile(9, 14)), 0)
  assert.equal(validateRangeTerrainExits(g).ok, true)
  Object.assign(f, { a: 8, b: 14, z: -MAX_RANGE_DEPTH / 32, grounded: true })
  for (let i = 0; i < 10; i++) {
    aim(g, 1, Math.PI / 2, 0, { forward: 1 })
    step(g)
    assert.equal(f.z, -MAX_RANGE_DEPTH / 32)
    assert.equal(f.moveDebt, 0)
  }
  assert.ok(f.a > 9)
  for (let i = 0; i < 30; i++) {
    aim(g, 1, Math.PI / 2, 0, { forward: 1 })
    step(g)
  }
  assert.equal(f.z, 0)
  assert.ok(f.a > 11.5)
  // Walk straight up the deepest side without following the ramp.
  Object.assign(f, { a: 8, b: 14, z: -MAX_RANGE_DEPTH / 32, vz: 0, grounded: true, moveDebt: 0 })
  for (let i = 0; i < 40 && f.b > 13; i++) {
    aim(g, 1, 0, 0, { forward: 1 })
    step(g)
  }
  assert.equal(f.grounded, true)
  assert.equal(f.z, 0)
  assert.ok(f.b < 13)
})

test('a Rifleman beside the wall can walk out even though the tile centre is solid', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 11.65, b: 10 })
  const check = validateRangeTerrainExits(g)
  assert.equal(check.standable[tile(12, 10)], 0)
  assert.equal(check.ok, true)
  assert.equal(apply(g, rocket(1, 8, 14)).terrain.changed, true)
})

test('crater rims are noisy, deterministic and differ between explosion seeds', () => {
  const he = id => ({
    tick: 0, projectileId: id, shooterId: 1, role: 'ranger', weapon: 'explosive',
    origin: { a: 9, b: 14, z: 0.085 }, direction: { a: 0, b: 0, z: 0 },
    radiusVoxels: 102, energy: 120,
  })
  const sample = id => {
    const g = range()
    apply(g, he(id))
    const depths = []
    for (let row = 11; row <= 17; row++)
      for (let col = 6; col <= 12; col++) depths.push(rangeDepthAt(g, tile(col, row)))
    return depths
  }
  const first = sample(7)
  assert.deepEqual(sample(7), first, 'same impact seed repeats the same crater')
  assert.notDeepEqual(sample(8), first, 'different impacts add independent noise')
  const ring = (() => {
    const g = range()
    apply(g, he(7))
    return [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [2, -2], [-2, 2], [-2, -2]]
      .map(([dc, dr]) => rangeDepthAt(g, tile(9 + dc, 14 + dr)))
  })()
  assert.ok(new Set(ring).size > 1, 'equal-distance rim tiles are not a uniform circle')
  assert.ok(first.some(value => value > 0) && first.some(value => value === 0),
    'the crater stays bounded inside the search window')
})

test('subtile craters agree with rays and saved relief down to adjacent voxel columns', () => {
  const g = range()
  apply(g, rocket(1, 9, 14))
  const copy = {}
  assert.equal(restoreState(copy, structuredClone(snapshotState(g))), true)
  const heights = new Set()
  for (let x = 0; x < 32; x++) {
    const a = 9 + (x + 0.5) / 32
    const floor = topAt(g, a, 14)
    heights.add(floor)
    assert.equal(topAt(copy, a, 14), floor)
    assert.equal(1 - 2 * raycast(copy, { a, b: 14, z: 1 }, { a, b: 14, z: -1 }), floor)
  }
  assert.ok(heights.size >= 4, 'the noisy crater has several stepped depths')
  const payload = structuredClone(g.range.terrain)
  payload.depths[0][2] = 'z0'
  assert.equal(validateRangeGroundEdits(payload), false)
  payload.depths = [[tile(9, 14), 3]]
  assert.equal(validateRangeGroundEdits(payload), true)
})


test('shovel fills blast craters back to the original surface in range', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 8.5, b: 15.5, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  blast(g, f)
  const target = tile(9, 14)
  assert.ok(rangeDepthAt(g, target) > 0)
  assert.equal(act(g, { kind: 'select', slot: 3 }, 1), undefined)
  assert.equal(f.weapon, 'shovel')
  const fillAt = () => {
    const floor = groundFloor(g, 9, 14)
    const pitch = Math.atan2(floor + 0.02 - (f.z + rangerEye), 1)
    assert.equal(act(g, { kind: 'rangerTrigger', down: true, fill: true, yaw: Math.PI / 2, pitch }, 1), undefined)
    assert.equal(act(g, { kind: 'rangerTrigger', down: false, yaw: Math.PI / 2, pitch, press: f.pressId }, 1), undefined)
    step(g)
  }
  Object.assign(f, { a: 8, b: 14, i: tile(8, 14), to: tile(8, 14), z: 0 })
  for (let n = 0; n < 6; n++) {
    fillAt()
    for (let i = 0; i < 10; i++) step(g)
  }
  assert.equal(rangeDepthAt(g, target), 0)
  assert.equal(groundFloor(g, 9, 14), 0)
  assert.equal(g.range.terrain.depths.some(([id]) => id === target), false)
})
