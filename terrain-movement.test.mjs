import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { TRENCHWORKS_ID } from './public/world-policy.js'
import { createTrenchGroundState, attachTrenchGround, trenchDepthAt, MAX_TRENCH_DEPTH } from './public/trench-ground.js'
import { RAIDER_MOVEMENT_PROFILE, DEEP_MOVEMENT_PROFILE } from './public/movement.js'
import { raycast, groundFloor } from './public/voxel-world.js'
import { sectorEnd } from './public/world.js'
import { waveSize } from './public/config.js'
import { act } from './tests/helpers.mjs'
import { mapAt, W } from './public/world.js'
import {
  crossing, validMovementProfile, validMovementDebt, normalizeMovementDebt, movementDebtLimit,
} from './public/movement.js'
import { directedEdge, walker } from './public/navigation.js'
import { routeFor, walkRoute, clearPath, stepLength } from './public/pathing.js'
import {
  moveBody, topAt, traceMovement, surfaceFloor, headroomClear,
} from './public/voxel-world.js'
import { rifleRadius, rangerHeight } from './public/camp-map.js'

let seed = 9400
const tile = (a, b) => b * W + a

function ruins(seedValue = ++seed) {
  const g = fresh('ruins', 1, seedValue)
  g.units = []
  g.allies = []
  const map = mapAt(g, 0)
  for (let b = 7; b <= 13; b++) for (let a = 0; a < W; a++) {
    const i = b * W + a
    map.tree[i] = 0
    map.elevation[i] = 0
  }
  return { g, map }
}

function camp(seedValue = ++seed) {
  const g = fresh('camp', 1, seedValue)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  const map = mapAt(g, 0)
  for (let b = 7; b <= 13; b++) for (let a = 0; a < W; a++) map.tree[b * W + a] = 0
  return { g, map }
}

function walkInput(forward = 1, jump = false) {
  return { yaw: Math.PI / 2, pitch: 0, forward, right: 0, fire: false, jump }
}

const walkerProfile = { maxUp: 8, maxDown: 16, upCost: 100, downCost: 50 }
const rifleProfile = { maxUp: 16, maxDown: 24, upCost: 200, downCost: 75 }

test('crossing is a pure directional voxel rule with asymmetric costs and limits', () => {
  const profile = { maxUp: 4, maxDown: 6, upCost: 100, downCost: 50 }
  const climber = { maxUp: 6, maxDown: 4, upCost: 120, downCost: 80 }
  assert.ok(validMovementProfile(profile))
  assert.ok(!validMovementProfile({ ...profile, maxUp: -1 }))
  assert.ok(!validMovementProfile({ ...profile, upCost: 1.5 }))
  assert.equal(crossing(profile, 0), 0)
  assert.equal(crossing(profile, 4), 400)
  assert.equal(crossing(profile, 5), null)
  assert.equal(crossing(profile, -6), 300)
  assert.equal(crossing(profile, -7), null)
  assert.equal(crossing(climber, 5), 600)
  assert.equal(crossing(climber, 6), 720)
  assert.equal(crossing(climber, -4), 320)
  assert.equal(crossing(climber, -5), null)
  // A rise and a following drop are separate transitions, never cancelled.
  assert.equal(crossing(profile, 4) + crossing(profile, -2), 500)
  assert.equal(crossing(profile, 2), 200)
  // Planned movement: 1,000 horizontal plus directional extra distance.
  assert.equal(1000 + crossing(profile, 4), 1400)
  assert.equal(1000 + crossing(profile, -4), 1200)
})

test('movement debt validation rejects malformed, negative and unbounded values', () => {
  const profile = { maxUp: 4, maxDown: 6, upCost: 100, downCost: 50 }
  const limit = movementDebtLimit(profile)
  assert.ok(validMovementDebt(0, profile))
  assert.ok(validMovementDebt(limit, profile))
  assert.ok(!validMovementDebt(limit + 1, profile))
  assert.ok(!validMovementDebt(-1, profile))
  assert.ok(!validMovementDebt(1.5, profile))
  assert.ok(!validMovementDebt(Infinity, profile))
  assert.ok(!validMovementDebt('10', profile))
  assert.equal(normalizeMovementDebt(-1, profile), 0)
  assert.equal(normalizeMovementDebt(100, profile), 100)
})

test('directed edges share authored steps, asymmetric costs and limits for both classes', () => {
  const { g, map } = ruins()
  const set = (col, level) => { map.elevation[12 * W + col] = level }
  set(3, 1) // 8 voxels
  set(5, 2) // 16 voxels
  set(7, 3) // 24 voxels
  set(9, 4) // 32 voxels
  const edge = (from, to, profile) => directedEdge(g, tile(from, 12), tile(to, 12), profile)
  // At and below each rise limit.
  assert.equal(edge(2, 3, walkerProfile), 800)
  assert.equal(edge(3, 2, walkerProfile), 400)
  assert.equal(edge(4, 5, walkerProfile), null)
  assert.equal(edge(5, 4, walkerProfile), 800)
  assert.equal(edge(4, 5, rifleProfile), 3200)
  assert.equal(edge(5, 4, rifleProfile), 1200)
  // Above rise and drop limits.
  assert.equal(edge(6, 7, walkerProfile), null)
  assert.equal(edge(7, 6, walkerProfile), null)
  assert.equal(edge(7, 6, rifleProfile), 1800)
  assert.equal(edge(8, 9, rifleProfile), null)
  assert.equal(edge(9, 8, rifleProfile), null)
  // The 4-voxel sunken pad is below both classes' rise limits.
  const padUp = edge(21, 22, walkerProfile)
  const padDown = edge(22, 21, walkerProfile)
  assert.ok(padUp > 0 && padDown > 0 && padUp > padDown)
  assert.ok(edge(21, 22, rifleProfile) > 0)
  // Flat ground costs no extra distance.
  assert.equal(edge(10, 11, walkerProfile), 0)
})

test('narrow ridges and stairs compare every successive supported floor', () => {
  const { g, map } = ruins()
  map.elevation[12 * W + 12] = 1 // isolated 8-voxel ridge
  const ridge = traceMovement(g, 11, 12, 13, 12, walker.radius, walker.height, walkerProfile)
  assert.equal(ridge.blocked, false)
  assert.equal(ridge.cost, 800 + 400)
  assert.deepEqual(ridge.events.map(e => e.delta), [8, -8])
  assert.equal(directedEdge(g, tile(11, 12), tile(12, 12), walkerProfile), 800)
  assert.equal(directedEdge(g, tile(12, 12), tile(13, 12), walkerProfile), 400)

  const stairs = ruins()
  for (const [col, level] of [[4, 1], [5, 2], [6, 3]]) stairs.map.elevation[12 * W + col] = level
  const climb = (from, to, profile) => directedEdge(stairs.g, tile(from, 12), tile(to, 12), profile)
  assert.equal(climb(3, 4, walkerProfile), 800)
  assert.equal(climb(4, 5, walkerProfile), 800)
  assert.equal(climb(5, 6, walkerProfile), 800)
  assert.equal(climb(6, 5, walkerProfile), 400)
  assert.equal(climb(5, 4, walkerProfile), 400)
  assert.equal(climb(4, 3, walkerProfile), 400)
  assert.equal(climb(5, 6, rifleProfile), 1600)
  assert.equal(climb(6, 5, rifleProfile), 600)
})

test('diagonal corners check both sides without charging both alternative paths', () => {
  const { g, map } = ruins()
  // One corner side is too high to step onto.
  map.elevation[12 * W + 10] = 2
  assert.equal(directedEdge(g, tile(9, 12), tile(10, 11), walkerProfile), null)

  // Clear flat camp ground avoids the ruins boardwalk for an exact zero cost.
  const flat = fresh('camp', 1, ++seed)
  const flatMap = mapAt(flat, 0)
  for (let b = 7; b <= 13; b++) for (let a = 0; a < W; a++) flatMap.tree[b * W + a] = 0
  const campTile = (a, b) => b * flat.width + a
  assert.equal(directedEdge(flat, campTile(30, 10), campTile(31, 11), walkerProfile), 0)
  // Caller-side corner clearance can block either side without charging both.
  assert.equal(directedEdge(flat, campTile(30, 10), campTile(31, 11), walkerProfile,
    { open: () => true }), 0)
  assert.equal(directedEdge(flat, campTile(30, 10), campTile(31, 11), walkerProfile,
    { open: () => false }), null)
})

test('profile route costs pick a faster flat detour and keep directed limits', () => {
  const { g, map } = ruins()
  for (const col of [10, 11, 12]) map.elevation[12 * W + col] = 1
  const detourProfile = { maxUp: 8, maxDown: 8, upCost: 1000, downCost: 1000 }
  const goal = tile(24, 12), start = tile(5, 12)
  const legacy = routeFor(g, [], goal, true)
  const profiled = routeFor(g, [], goal, true, { profile: detourProfile })
  const pathCost = (next, profile) => {
    let total = 0, at = start
    for (let n = 0; at !== goal && n < 200; n++) {
      const to = next[at]
      if (!(to >= 0)) return Infinity
      const extra = profile ? directedEdge(g, at, to, profile) : 0
      if (extra === null) return Infinity
      total += stepLength(at, to, g.width) * 1000 + extra
      at = to
    }
    return at === goal ? total : Infinity
  }
  assert.ok(pathCost(profiled, detourProfile) < pathCost(legacy, detourProfile))
  assert.notDeepEqual(profiled, legacy)
  let at = start, rows = new Set()
  for (let n = 0; at !== goal && n < 200; n++) {
    rows.add(Math.floor(at / W))
    at = profiled[at]
  }
  assert.ok(rows.has(11), 'the cheaper route steps around the expensive ramp')
  // One-way ascent: the high tile allows descent but not a climb.
  const ledge = ruins()
  ledge.map.elevation[12 * W + 12] = 2 // 16 voxels
  const dropProfile = { maxUp: 4, maxDown: 16, upCost: 100, downCost: 50 }
  const lowGoal = tile(24, 12)
  const fromTop = routeFor(ledge.g, [], lowGoal, true, { profile: dropProfile })
  const fromLow = routeFor(ledge.g, [], tile(12, 12), true, { profile: dropProfile })
  assert.ok(fromTop[tile(12, 12)] >= 0)
  assert.equal(fromLow[tile(8, 12)], -1)
})

test('route and obstacle caches key by profile and geometry revision', () => {
  const { g, map } = ruins()
  const goal = tile(24, 12)
  const first = walkRoute(g, goal, [], true, walkerProfile)
  assert.ok(first[tile(10, 12)] >= 0)
  for (const col of [10, 11, 12]) map.elevation[12 * W + col] = 2
  const stale = walkRoute(g, goal, [], true, walkerProfile)
  assert.equal(stale, first, 'unchanged revision reuses the cached route')
  g.geometryRevision = 1
  const cut = walkRoute(g, goal, [], true, walkerProfile)
  assert.notEqual(cut, first, 'the new geometry revision rebuilds routes')
  const other = walkRoute(g, goal, [], true, { maxUp: 16, maxDown: 24, upCost: 1, downCost: 1 })
  assert.notEqual(other, cut, 'distinct profiles do not share cached routes')
})

function walkAcross(g, profile, speed, radius, height, fromA, toA, b = 12) {
  const body = { a: fromA, b, z: 0, vz: 0, grounded: true, moveDebt: 0 }
  let ticks = 0
  while (body.a < toA - 1e-9 && ticks < 1000) {
    const delta = Math.min(speed, toA - body.a)
    const result = moveBody(g, body, delta, 0, body.z, radius, height, profile, { budget: speed })
    body.z = result.ground
    body.grounded = true
    ticks++
  }
  return { body, ticks }
}

test('measured crossings match planned time at different speeds within one tick', () => {
  const { g, map } = ruins()
  for (const col of [10, 11, 12]) map.elevation[12 * W + col] = 1
  const profile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const planned = 4000 + 8 * 100 + 8 * 50
  for (const speed of [0.15, 0.05, 0.03]) {
    const { body, ticks } = walkAcross(g, profile, speed, walker.radius, walker.height, 9, 13)
    assert.ok(body.a >= 13 - 1e-9)
    const plannedTicks = planned / (speed * 1000)
    assert.ok(Math.abs(ticks - plannedTicks) < 1, `${speed}: ${ticks} vs ${plannedTicks}`)
  }
})

test('profile movement keeps both components of a flat diagonal stride', () => {
  const { g } = ruins()
  const body = { a: 9, b: 12, z: 0, grounded: true }
  moveBody(g, body, 0.09, -0.12, 0, walker.radius, walker.height, walkerProfile)
  assert.deepEqual([body.a, body.b, body.moveDebt], [9.09, 11.88, 0])
})

test('a diagonal stride pays at the actual contact point and blocked axes still slide', () => {
  const { g, map } = ruins()
  map.elevation[12 * W + 10] = 1
  const profile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const body = { a: 9.33, b: 12, z: 0, grounded: true }
  const trace = traceMovement(g, body.a, body.b, 9.42, 12.12, walker.radius, walker.height, profile)
  assert.equal(trace.events.length, 1)
  const { distance, cost } = trace.events[0]
  const moved = moveBody(g, body, 0.09, 0.12, 0, walker.radius, walker.height, profile)
  assert.equal(moved.ground, 8 / 32)
  assert.ok(Math.abs(body.a - 9.33 - distance * 0.6) < 1e-6)
  assert.ok(Math.abs(body.b - 12 - distance * 0.8) < 1e-6)
  assert.equal(body.moveDebt, cost + Math.round(distance * 1000) - 150)

  const slide = ruins()
  slide.map.elevation[12 * W + 9] = 2 // 16 voxels, too high for this profile
  const walkerBody = { a: 9, b: 11, z: 0, vz: 0, grounded: true, moveDebt: 0 }
  const result = moveBody(slide.g, walkerBody, 0.2, 0.4, 0, walker.radius, walker.height,
    { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }, { budget: 0.45 })
  assert.equal(result.ground, topAt(slide.g, 9, 11, walker.radius))
  assert.ok(walkerBody.a > 9.1, 'the clear axis still slides')
  assert.equal(walkerBody.b, 11, 'the blocked axis does not move')
})

test('camp Rifleman pays step debt, stops horizontal travel and settles while idle', () => {
  const { g, map } = camp()
  map.elevation[10 * W + 29] = 1
  map.elevation[10 * W + 30] = 1
  g.movementProfile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const f = g.party[0]
  Object.assign(f, { a: 28, b: 10, z: 0, vz: 0, grounded: true })
  const campTile = (a, b) => b * g.width + a
  const body = { radius: rifleRadius, height: rangerHeight }
  // Plan the same three-tile crossing through adjacent tiles.
  const planned = 3000 +
    directedEdge(g, campTile(28, 10), campTile(29, 10), g.movementProfile, { body }) +
    directedEdge(g, campTile(30, 10), campTile(31, 10), g.movementProfile, { body })
  let ticks = 0
  while (f.a < 31 && ticks < 200) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
    ticks++
  }
  assert.ok(f.a >= 31)
  assert.ok(Math.abs(ticks - planned / 150) <= 1, `${ticks} vs ${planned / 150}`)
  assert.equal(f.z, 0)
  // Re-run into the ramp, then stop input while debt remains.
  Object.assign(f, { a: 28, b: 10, z: 0, vz: 0, grounded: true })
  delete f.moveDebt
  let crossed = false
  for (let n = 0; n < 60 && !crossed; n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
    if (f.moveDebt > 0) {
      crossed = true
      const before = f.a
      const debt = f.moveDebt
      act(g, { kind: 'campInput', input: walkInput(0) })
      step(g)
      assert.ok(f.moveDebt < debt, 'idle ticks still pay debt down')
      assert.equal(f.a, before, 'horizontal travel waits for debt')
    }
  }
  assert.ok(crossed)
  assert.ok(f.z >= 0.25)
})

test('saved movement debt resumes exactly and reloads mid-crossing match', () => {
  const { g, map } = camp()
  map.elevation[10 * W + 29] = 1
  map.elevation[10 * W + 30] = 1
  g.movementProfile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const f = g.party[0]
  Object.assign(f, { a: 28, b: 10, z: 0, vz: 0, grounded: true })
  for (let n = 0; n < 40 && !(f.moveDebt > 0); n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
  }
  assert.ok(f.moveDebt > 0)
  const snapshot = snapshotState(g)
  const restored = fresh('camp', 1, g.seed)
  assert.ok(restoreState(restored, snapshot))
  assert.equal(restored.party[0].moveDebt, f.moveDebt)
  assert.deepEqual(restored.movementProfile, g.movementProfile)
  for (let n = 0; n < 25; n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    act(restored, { kind: 'campInput', input: walkInput(1) })
    step(g)
    step(restored)
    const a = g.party[0], b = restored.party[0]
    assert.equal(b.a, a.a)
    assert.equal(b.b, a.b)
    assert.equal(b.z, a.z)
    assert.equal(b.moveDebt ?? 0, a.moveDebt ?? 0)
    assert.equal(b.grounded, a.grounded)
  }
})

test('jumping clears a drop or rise that grounded walking limits block', () => {
  const { g, map } = camp()
  map.elevation[10 * W + 30] = 2 // 16 voxels / 0.5 tile
  g.movementProfile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const f = g.party[0]
  Object.assign(f, { a: 28, b: 10, z: 0, vz: 0, grounded: true })
  // Walking into the raised tile is blocked by the 8-voxel rise limit.
  for (let n = 0; n < 20; n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
  }
  assert.equal(f.z, 0)
  assert.ok(f.a < 29.4)
  // Jumping carries the body over the lip and lands on the raised support.
  let landed = false
  for (let n = 0; n < 40 && !landed; n++) {
    const forward = f.a < 29.55 ? 1 : 0
    act(g, { kind: 'campInput', input: walkInput(forward, true) })
    step(g)
    if (f.grounded && f.z >= 0.5) landed = true
  }
  assert.ok(landed)
  // Walking back off the 16-voxel ledge is blocked, but jumping off falls safely.
  let stuckAt = f.a
  for (let n = 0; n < 30; n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
    if (n > 0 && f.a === stuckAt && f.grounded) break
    stuckAt = f.a
  }
  const blockedA = f.a
  for (let n = 0; n < 5; n++) {
    act(g, { kind: 'campInput', input: walkInput(1) })
    step(g)
  }
  assert.equal(f.a, blockedA)
  assert.ok(f.z >= 0.5)
  for (let n = 0; n < 80 && !(f.grounded && f.z < 0.1); n++) {
    act(g, { kind: 'campInput', input: walkInput(1, true) })
    step(g)
  }
  assert.ok(f.grounded)
  assert.ok(f.z < 0.1)
})

test('profile shortcuts reject illegal crossings while flat shortcuts stay clear', () => {
  const { g, map } = ruins()
  map.elevation[12 * W + 10] = 2
  const profile = { maxUp: 4, maxDown: 16, upCost: 100, downCost: 50 }
  const goal = tile(24, 12)
  const paths = walkRoute(g, goal, [], true, profile)
  assert.ok(paths[tile(4, 12)] >= 0)
  const start = { i: tile(4, 12), a: 4, b: 12 }
  assert.equal(clearPath(start, [8, 12], paths, g, profile), true)
  assert.equal(clearPath(start, [13, 12], paths, g, profile), false)
})

test('profile camp falls by gravity when support disappears', () => {
  const { g, map } = camp()
  map.elevation[10 * W + 30] = 2
  g.movementProfile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  const f = g.party[0]
  Object.assign(f, { a: 30, b: 10, z: 0.5, vz: 0, grounded: true })
  map.elevation[10 * W + 30] = 0
  step(g)
  assert.equal(f.grounded, false)
  assert.ok(f.z < 0.5 && f.z > 0)
  let fell = false
  for (let n = 0; n < 80 && !fell; n++) {
    step(g)
    if (f.grounded && f.z < 0.1) fell = true
  }
  assert.ok(fell)
})

test('profile clearance blocks low obstacles and keeps jump headroom', () => {
  const g = fresh('camp', 1, 7)
  const profile = { maxUp: 8, maxDown: 8, upCost: 100, downCost: 50 }
  assert.equal(surfaceFloor(g, 24, 1, rifleRadius, rangerHeight, profile), 0)
  const blocked = traceMovement(g, 24, 1, 23.5, 1, rifleRadius, rangerHeight, profile)
  assert.equal(blocked.blocked, true)
  // The existing tree crown still clamps a profiling body's rising head.
  const a = 28.3125, b = 1, z = 1 / 32
  const f = { a, b, z, grounded: true, vz: 0.207, moveDebt: 0 }
  const jump = moveBody(g, f, 0, 0, z + f.vz, rifleRadius, rangerHeight, profile)
  assert.equal(jump.z + rangerHeight, 26 / 32)
  assert.equal(f.vz, 0)
})

test('existing worlds without a selected profile keep legacy movement and routes', () => {
  const { g, map } = ruins()
  for (const col of [10, 11, 12]) map.elevation[12 * W + col] = 1
  const goal = tile(24, 12)
  const legacy = routeFor(g, [], goal, true)
  const alsoLegacy = routeFor(g, [], goal, true, { profile: null })
  assert.deepEqual(alsoLegacy, legacy)
  const h = fresh('camp', 1, ++seed)
  assert.equal(act(h, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  const f = h.party[0]
  Object.assign(f, { a: 28, b: 10, z: 0, vz: 0, grounded: true })
  for (let n = 0; n < 5; n++) {
    act(h, { kind: 'campInput', input: walkInput(1) })
    step(h)
  }
  assert.equal(f.moveDebt, undefined)
  assert.equal(f.z, 0)
})


function trenchGame(seedValue = ++seed) {
  return fresh('endless', 1, seedValue, 'normal', undefined, TRENCHWORKS_ID)
}
function setTrenchDepth(g, entries) {
  const old = g.trenchGroundState
  const state = createTrenchGroundState(g, { generation: g.trench.generation, revision: old.revision })
  for (const [col, row, depth] of entries) state.depths.set(tile(col, row), depth)
  attachTrenchGround(g, state)
  return old
}

test('edited trench floors: shallow costs extra, full cuts divert, flat bottoms stay free', () => {
  const g = trenchGame()
  const flat = directedEdge(g, tile(10, 10), tile(11, 10), RAIDER_MOVEMENT_PROFILE, { body: walker })
  assert.equal(flat, 0)
  setTrenchDepth(g, [[11, 10, 4]])
  const down = directedEdge(g, tile(10, 10), tile(11, 10), RAIDER_MOVEMENT_PROFILE, { body: walker })
  const up = directedEdge(g, tile(11, 10), tile(12, 10), RAIDER_MOVEMENT_PROFILE, { body: walker })
  assert.equal(down, 4 * RAIDER_MOVEMENT_PROFILE.downCost)
  assert.equal(up, 4 * RAIDER_MOVEMENT_PROFILE.upCost)
  // A connected trench bottom is flat and incurs no repeated slow.
  setTrenchDepth(g, [[11, 10, 7], [12, 10, 7]])
  assert.equal(directedEdge(g, tile(11, 10), tile(12, 10), RAIDER_MOVEMENT_PROFILE, { body: walker }), 0)
  // A full cut is rejected for raider footing in both directions.
  setTrenchDepth(g, [[11, 10, 16], [12, 10, 16]])
  assert.equal(directedEdge(g, tile(10, 10), tile(11, 10), RAIDER_MOVEMENT_PROFILE, { body: walker }), null)
  assert.equal(directedEdge(g, tile(11, 10), tile(10, 10), RAIDER_MOVEMENT_PROFILE, { body: walker }), null)
  // The Rifleman profile enters, walks along and leaves the deeper floor.
  assert.ok(directedEdge(g, tile(10, 10), tile(11, 10), DEEP_MOVEMENT_PROFILE, { body: { radius: rifleRadius, height: rangerHeight } }) > 0)
  assert.ok(directedEdge(g, tile(11, 10), tile(10, 10), DEEP_MOVEMENT_PROFILE, { body: { radius: rifleRadius, height: rangerHeight } }) > 0)
  // A full cut diverts both raider directions; filling restores the flat crossing.
  const route = routeFor(g, [], sectorEnd(g), false, { profile: RAIDER_MOVEMENT_PROFILE })
  let at = tile(0, 10), used = false
  for (let n = 0; at >= 0 && at !== sectorEnd(g) && n < 80; n++) {
    if (at === tile(11, 10)) used = true
    at = route[at]
  }
  assert.equal(used, false, 'the raider route avoids full-depth ground')
  setTrenchDepth(g, [])
  assert.equal(directedEdge(g, tile(10, 10), tile(11, 10), RAIDER_MOVEMENT_PROFILE, { body: walker }), 0)
  assert.equal(directedEdge(g, tile(10, 10), tile(11, 10), DEEP_MOVEMENT_PROFILE, { body: { radius: rifleRadius, height: rangerHeight } }), 0)
})

test('real raider movement pays the shallow trench crossing and a full cut hides crouched bodies', () => {
  const crossing = depth => {
    const g = trenchGame()
    g.phase = 'play'
    g.spawned = waveSize(g)
    g.waveStart = 0
    if (depth) setTrenchDepth(g, [[11, 10, depth]])
    g.next = routeFor(g, [], sectorEnd(g), false)
    const start = tile(10, 10)
    g.units = [{ id: 1, type: 'raider', i: start, to: g.next[start], p: 0, hp: 1000, max: 1000, attack: 1 }]
    const u = g.units[0]
    let ticks = 0
    while (u.i === start && ticks < 120) { step(g); ticks++ }
    return ticks
  }
  const flat = crossing(0)
  const shallow = crossing(4)
  assert.ok(shallow > flat, `shallow crossing ${shallow} should outlast flat ${flat}`)
  const g = trenchGame()
  setTrenchDepth(g, [[15, 10, MAX_TRENCH_DEPTH]])
  const floor = groundFloor(g, 15, 10)
  const eye = { a: 13, b: 10, z: 0.53 }
  const cast = z => raycast(g, eye, { a: 15, b: 10, z })
  // Standing remains exposed; the crouched body core is shielded by the rim.
  assert.equal(cast(floor + rangerHeight * 0.9), Infinity)
  assert.ok(cast(floor + 0.5 * 0.5) < 1)
  // Fire across the top of the trench stays clear.
  assert.equal(raycast(g, { a: 13, b: 10, z: 0.53 }, { a: 17, b: 10, z: 0.53 }), Infinity)
})
