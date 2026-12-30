// Sprengplatz excavation: derive deterministic soil cuts from the authoritative
// impact batch, stage them against surviving geometry and commit only when
// every standable floor still has a directed walk back to the spawn.
import { W, H, x, y, cell, worldCell, sectorStart, sectorEnd, fieldCell } from './world.js'
import { rifleRadius, rangerHeight, heightOf } from './camp-map.js'
import { directedEdge } from './navigation.js'
import { crossing, profileSignature, SOIL_MOVEMENT_PROFILE, RAIDER_MOVEMENT_PROFILE } from './movement.js'
import { raycast, traceMovement, surfaceFloor, headroomClear, topAt, rangeStaticVolume } from './voxel-world.js'
import { worldPolicy, SPRENGLPATZ_ID, SPRENGLPATZ_VERSION, isSprengplatz, isTrenchworks } from './world-policy.js'
import { rangeProtectedTile, RANGE_SPAWN_POINTS } from './range-models.js'
import { validRangeImpact } from './range-impact.js'
import { routeFor, walkRoute } from './pathing.js'
import { pointOpen } from './navigation.js'
import { applyRangeStructureBatch, ensureRangeStructure, rangeBuildingFoundations } from './range-structure.js'
import { mixSeed, valueNoise2 } from './noise.js'
import {
  MAX_RANGE_DEPTH, createRangeGroundState, attachRangeGround, ensureRangeGround,
  encodeRangeGroundEdits,
} from './range-ground.js'
import {
  MAX_TRENCH_DEPTH, createTrenchGroundState, attachTrenchGround, ensureTrenchGround,
  encodeTrenchGroundEdits, trenchProtectedTile,
} from './trench-ground.js'
import { sharedGeometryRevision, setSoilColumns } from './soil-ground.js'

// Riflemen can climb out of a full-depth range cut with a per-voxel slowdown.
export const RANGE_MOVEMENT_PROFILE = SOIL_MOVEMENT_PROFILE

export const RANGE_SOIL_CUT_PER_HIT = 4

function geometryRevisionOf(g) {
  return sharedGeometryRevision(g)
}

export function isSoilWorld(g) {
  return isSprengplatz(g) || isTrenchworks(g)
}

export function soilStoreOf(g) {
  if (isSprengplatz(g)) return g?.range ?? null
  if (isTrenchworks(g)) return g?.trench ?? null
  return null
}

export function soilGroundOf(g) {
  if (isSprengplatz(g)) return ensureRangeGround(g)
  if (isTrenchworks(g)) return ensureTrenchGround(g)
  return null
}

export function soilGenerationOf(g) {
  const store = soilStoreOf(g)
  const generation = store?.generation
  return Number.isInteger(generation) && generation > 0 ? generation : 1
}

export function soilProtected(g, col, row) {
  return isSprengplatz(g) ? rangeProtectedTile(col, row) : trenchProtectedTile(g, col, row)
}

export function soilFoundationsOf(g) {
  return isSprengplatz(g) ? rangeBuildingFoundations() : new Map()
}

export const EMPTY_VOLUME = Object.freeze({ has: () => false, get: () => null })

export function soilStaticVolumeOf(g) {
  return isSprengplatz(g) ? rangeStaticVolume(g.range?.version ?? SPRENGLPATZ_VERSION) : EMPTY_VOLUME
}

export function soilMaxDepthOf(g) {
  return isSprengplatz(g) ? MAX_RANGE_DEPTH : MAX_TRENCH_DEPTH
}

export function soilConstructionBlocked(g, index) {
  if ((g.towers ?? []).some(t => t.i === index)) return true
  if (g.towerMove && (g.towerMove.from === index || g.towerMove.to === index)) return true
  for (const job of g.blueprintJobs ?? []) if (job?.i === index) return true
  for (const h of g.party ?? [])
    for (const order of h.orders ?? [])
      if (order?.kind === 'build' && order.i === index) return true
  return false
}

// Derive sparse integer cuts for one impact batch from the tick's starting
// geometry before the rigid batch mutates it. Returns null without allocating
// when excavation is not permitted.
export function proposeRangeTerrainCuts(g, impacts, options = {}) {
  if (!worldPolicy(g).excavation) return null
  const r = soilStoreOf(g)
  if (!r) return null
  const generation = soilGenerationOf(g)
  if (options.generation != null && options.generation !== generation) return null
  if (!Array.isArray(impacts) || !impacts.length)
    return { changed: false, depths: null, dirtyTiles: [], previousRevision: 0 }
  if (isSprengplatz(g)) ensureRangeStructure(g)
  const state = soilGroundOf(g)
  if (!state) return null
  const width = g.width ?? W
  const maxDepth = soilMaxDepthOf(g)
  const foundations = rangeBuildingFoundations()
  const cuts = new Map()
  const seen = new Set()
  for (const impact of impacts) {
    if (!validRangeImpact(impact) || (impact.layoutGeneration != null && impact.layoutGeneration !== generation)) continue
    if (seen.has(impact.projectileId)) continue
    seen.add(impact.projectileId)
    const radius = impact.radiusVoxels
    if (!Number.isInteger(radius) || radius <= 0) continue
    const maxCut = Math.max(1, Math.min(RANGE_SOIL_CUT_PER_HIT,
      Math.floor(impact.energy / 30)))
    const origin = impact.origin
    const originZ = origin.z * 32
    // Start exposure rays just outside the struck face / surface so the hit
    // itself never counts as cover on the near side while its far side stays
    // shielded by the intact geometry.
    const sight = { a: origin.a, b: origin.b, z: origin.z }
    const dirLen = Math.hypot(impact.direction.a, impact.direction.b, impact.direction.z)
    if (dirLen > 1e-9) {
      sight.a -= impact.direction.a / dirLen * 0.02
      sight.b -= impact.direction.b / dirLen * 0.02
      sight.z -= impact.direction.z / dirLen * 0.02
    } else if (impact.hit?.face && typeof impact.hit.face === 'object') {
      const fa = impact.hit.face.a ?? 0, fb = impact.hit.face.b ?? 0, fz = impact.hit.face.z ?? 0
      const faceLen = Math.hypot(fa, fb, fz)
      if (faceLen > 1e-9) {
        sight.a += fa / faceLen * 0.02
        sight.b += fb / faceLen * 0.02
        sight.z += fz / faceLen * 0.02
      }
    }
    const anchorCol = Math.floor(origin.a + 0.5)
    const anchorRow = Math.floor(origin.b + 0.5)
    // Blast shape jitter pulls most of the rim inward and only slightly past
    // the nominal sphere, keeping the gameplay radius predictable.
    const soilGrowth = 1.05
    const maxRadiusSq = (radius * soilGrowth) ** 2
    const reach = Math.ceil(radius * soilGrowth / 32 + 0.5) + 1
    const minCol = Math.max(0, anchorCol - reach), maxCol = Math.min(width - 1, anchorCol + reach)
    const minRow = Math.max(0, anchorRow - reach), maxRow = Math.min(H - 1, anchorRow + reach)
    const seed = mixSeed(impact.projectileId, impact.tick, impact.shooterId, 0x63726174)
    const staticVolume = soilStaticVolumeOf(g)
    const tileOwners = isSprengplatz(g) ? g.structureState?.tileOwners : null
    let sheltered = false
    for (let row = minRow; row <= maxRow && !sheltered; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const index = row * width + col
        if (staticVolume.get(index) || tileOwners?.has(col + ',' + row)) {
          sheltered = true
          break
        }
      }
    }
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (soilProtected(g, col, row)) continue
        const index = row * width + col
        if (soilConstructionBlocked(g, index)) continue
        if (staticVolume.has(index)) continue
        const startDepth = state.depths.get(index) ?? 0
        const dx = Math.max(0, Math.abs(origin.a - col) - 0.5) * 32
        const dz = Math.max(0, Math.abs(origin.b - row) - 0.5) * 32
        if (dx * dx + dz * dz >= maxRadiusSq) continue
        const grid = state.relief.get(index)?.grid
        // A ray to the centre of a wall tile hits the wall even when the
        // near half is bare soil. Resolve cover per column on these tiles.
        const parts = tileOwners?.has(col + ',' + row) ? g.structureState.partsAt(col, row) : null
        const foundation = foundations.get(index)
        if (!parts && !foundation && sheltered && (dx || dz)) {
          const top = ((grid?.[528] ?? 0) - startDepth) / 32
          if (raycast(g, sight, { a: col, b: row, z: top + 0.002 }, null, { ignoreTerrain: true }) < 1 - 1e-5) continue
        }
        // Sample column centres in voxel space against the pre-batch surface.
        let added = cuts.get(index)
        const x0 = (col - origin.a) * 32 - 15.5, z0 = (row - origin.b) * 32 - 15.5
        for (let z = 0; z < 32; z++) for (let x = 0; x < 32; x++) {
          const i = z * 32 + x
          if (foundation?.[i]) continue
          const depth = startDepth - (grid?.[i] ?? 0)
          if (depth === maxDepth) continue
          const dy = Math.max(0, originZ + depth)
          if (dy >= radius) continue
          const vx = x0 + x, vz = z0 + z
          const radial = vx * vx + vz * vz
          const span = radius * radius - dy * dy
          if (radial >= span * soilGrowth * soilGrowth) continue
          // Break the circular rim and concentric depth rings with deterministic
          // low-frequency lumps, while keeping the centre at full strength.
          const r = Math.sqrt(radial / span)
          const lump = valueNoise2(seed, vx / 11 + 0.37, vz / 11 - 0.61) * 2 - 1
          const grit = valueNoise2(seed ^ 0x51ed270b, vx / 4.3 + 3.1, vz / 4.3 - 1.7) * 2 - 1
          const edge = 0.94 + 0.08 * lump + 0.03 * grit
          const rim = Math.min(soilGrowth, 1 + Math.min(1, r * 1.25) * (edge - 1))
          if (r >= rim) continue
          if (parts || foundation) {
            if (parts?.some(part => part.layers[0]?.[i] & 1)) continue
            const target = { a: col + (x - 15.5) / 32, b: row + (z - 15.5) / 32, z: -depth / 32 + 0.002 }
            if (raycast(g, sight, target, null, { ignoreTerrain: true }) < 1 - 1e-5) continue
          }
          if (!added) cuts.set(index, added = new Uint8Array(1024))
          const depthNoise = valueNoise2(seed ^ 0x2545f491, vx / 6.5 - 2.3, vz / 6.5 + 4.9) * 2 - 1
          const bump = 1 + Math.min(1, r * 1.45) * (0.15 * depthNoise + 0.05 * grit)
          const cut = Math.ceil(maxCut * Math.min(1, (1 - r / rim) * bump))
          if (cut > 0) added[i] = Math.min(maxDepth, added[i] + cut)
        }
      }
    }
  }
  if (!cuts.size)
    return { changed: false, depths: null, dirtyTiles: [], previousRevision: state.revision }
  const candidate = new Map(state.depths), relief = new Map(state.relief)
  const dirty = new Set()
  for (const [index, added] of cuts) {
    const before = state.depths.get(index) ?? 0
    const old = state.relief.get(index)?.grid
    for (let i = 0; i < added.length; i++)
      added[i] = Math.min(maxDepth, before - (old?.[i] ?? 0) + added[i])
    setSoilColumns({ depths: candidate, relief }, index, added)
    dirty.add(index)
  }
  return {
    changed: true,
    depths: candidate, relief,
    dirtyTiles: [...dirty].sort((a, b) => a - b),
    previousRevision: state.revision,
  }
}

export function rangeTerrainFloors(g, profile = RANGE_MOVEMENT_PROFILE) {
  const width = g.width ?? W
  const height = H
  const tiles = width * height
  const standable = new Uint8Array(tiles)
  const floorVoxel = new Int32Array(tiles)
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col
      const a = x(i, width), b = y(i, width)
      const floor = surfaceFloor(g, a, b, rifleRadius, rangerHeight, profile)
      if (!Number.isFinite(floor)) continue
      if (!headroomClear(g, a, b, rifleRadius, floor, rangerHeight)) continue
      // A solid that fills the body's column (wall, trunk, pillar) is a fake
      // low floor returned by topAt's head clamp; reject it explicitly.
      if (topAt(g, a, b, rifleRadius, floor + rangerHeight) > floor + 1e-6) continue
      standable[i] = 1
      floorVoxel[i] = Math.round(floor * 32)
    }
  }
  return { standable, floorVoxel, width, height }
}

// Only tiles touching solid geometry require a full body sweep. Remember one
// result per directed edge until its local depths or rigid owners change.
const sweeps = new WeakMap()
const body = { radius: rifleRadius, height: rangerHeight }

// Reverse reachability from protected spawn floors using the same directed
// crossing predicate as pathing and walking. Every legal landing floor (jump
// destinations included) must belong to the return set, and live players must
// stand on a returnable floor.
export function validateRangeTerrainExits(g, profile = RANGE_MOVEMENT_PROFILE) {
  const width = g.width ?? W
  const height = H
  const tiles = width * height
  const { standable, floorVoxel } = rangeTerrainFloors(g, profile)
  const open = i => i >= 0 && i < tiles && standable[i] === 1
  const returnable = new Uint8Array(tiles)
  const queue = new Int32Array(tiles)
  let head = 0, tail = 0
  const spawnCells = new Set()
  for (const [a, b] of RANGE_SPAWN_POINTS) {
    const i = cell(a, b, width, height)
    if (i != null) spawnCells.add(i)
  }
  // The whole protected spawn strip is the return goal so small positional
  // offsets cannot claim the spawn lane itself became unreachable.
  for (let row = 8; row <= 12; row++)
    for (let col = 2; col <= 5; col++) {
      const i = row * width + col
      if (i >= 0 && i < tiles) spawnCells.add(i)
    }
  for (const i of spawnCells) {
    if (!open(i) || returnable[i]) continue
    returnable[i] = 1
    queue[tail++] = i
  }
  const rigid = rangeStaticVolume(g.range.version)
  const owners = g.structureState?.tileOwners
  // If every possible soil transition is climbable, only solid crossings
  // need a body sweep. Keep relief in their stamps for the neighbouring tiles.
  const freeSoil = profile.maxUp >= MAX_RANGE_DEPTH && profile.maxDown >= MAX_RANGE_DEPTH
  const solid = new Uint8Array(tiles)
  const signature = new Array(tiles)
  for (let i = 0; i < tiles; i++) {
    const list = owners?.get(x(i, width) + ',' + y(i, width))
    const soil = g.rangeGroundState?.relief.get(i)
    if (list || rigid.has(i)) solid[i] = 1
    if (solid[i] || soil) signature[i] = (soil?.code ?? '') + 'r' + floorVoxel[i] +
      ':' + (list?.map(o => o.revision).join(',') ?? '')
  }
  let cache = sweeps.get(g.structureState)
  const key = profileSignature(profile)
  if (!cache || cache.profile !== key) {
    cache = { profile: key, edges: new Map() }
    if (g.structureState) sweeps.set(g.structureState, cache)
  }
  const options = { open, body }
  const canReach = (from, to, dc, dr) => {
    const diagonal = dc && dr
    const a = from + dc, b = from + dr * width
    if (diagonal && (!open(a) || !open(b))) return false
    if (freeSoil && !solid[from] && !solid[to] && !solid[a] && !solid[b]) return true
    if (!signature[from] && !signature[to] && !signature[a] && !signature[b]) {
      const start = floorVoxel[from], end = floorVoxel[to]
      const middle = Math.max(start, end, floorVoxel[a], floorVoxel[b])
      return crossing(profile, middle - start) !== null && crossing(profile, end - middle) !== null
    }
    const key = from * tiles + to
    const stamp = [from, to, a, b].map(i => signature[i] ?? floorVoxel[i]).join('|')
    const previous = cache.edges.get(key)
    if (previous?.stamp === stamp) return previous.pass
    const pass = directedEdge(g, from, to, profile, options) !== null
    cache.edges.set(key, { stamp, pass })
    return pass
  }
  // Exhaust cheap cardinal exits before looking for diagonal alternatives.
  const straight = [[-1, 0], [1, 0], [0, -1], [0, 1]]
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]]
  let corner = 0
  while (corner < tail) {
    const cardinal = head < tail
    const i = queue[cardinal ? head++ : corner++]
    const col = x(i, width), row = y(i, width)
    for (const [dc, dr] of cardinal ? straight : corners) {
      const nc = col + dc, nr = row + dr
      if (nc < 0 || nc >= width || nr < 0 || nr >= height) continue
      const n = nr * width + nc
      if (returnable[n] || !open(n) || !canReach(n, i, -dc, -dr)) continue
      returnable[n] = 1
      queue[tail++] = n
    }
  }
  let blocked = 0, firstBlocked = -1
  for (let i = 0; i < tiles; i++) {
    if (!standable[i] || returnable[i]) continue
    blocked++
    if (firstBlocked < 0) firstBlocked = i
  }
  if (blocked) return { ok: false, reason: 'exits', blocked, firstBlocked, returnable, standable }
  for (const f of g.party ?? []) {
    if (!f || f.type !== 'ranger' || !(f.hp > 0) || f.respawn) continue
    const i = worldCell(g, f.a, f.b)
    // A player can stand beside a wall inside a tile with a blocked centre.
    // Trace from the actual position to a reachable centre, including on landing.
    if (i == null) return { ok: false, reason: 'player', blocked: 0, firstBlocked: -1, returnable, standable }
    const col = x(i, width), row = y(i, width)
    if (returnable[i] && !traceMovement(g, f.a, f.b, col, row, rifleRadius, rangerHeight, profile).blocked) continue
    let exit = false
    for (let dy = -1; dy <= 1 && !exit; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue
      const dest = cell(col + dx, row + dy, width, height)
      if (dest == null || !returnable[dest]) continue
      if (!traceMovement(g, f.a, f.b, col + dx, row + dy, rifleRadius, rangerHeight, profile).blocked) {
        exit = true
        break
      }
    }
    if (!exit) return { ok: false, reason: 'player', blocked: 0, firstBlocked: i, returnable, standable }
  }
  return { ok: true, reason: null, blocked: 0, firstBlocked: -1, returnable, standable }
}

export function validateTrenchTerrainExits(g) {
  const store = g?.trench
  if (!store) return { ok: false, reason: 'state' }
  const start = sectorStart(g), end = sectorEnd(g)
  const profile = g.raiderMovementProfile ?? RAIDER_MOVEMENT_PROFILE
  const raider = routeFor(g, g.towers ?? [], end, false, { profile })
  if (!(raider[start] >= 0)) return { ok: false, reason: 'raiders', blocked: 1, firstBlocked: start }
  for (const u of g.units ?? []) {
    if (!u || u.structure || u.task || !(u.hp > 0) || u.reachedKeep) continue
    if (Number.isInteger(u.i) && !(raider[u.i] >= 0))
      return { ok: false, reason: 'raiders', blocked: 1, firstBlocked: u.i }
    if (Number.isInteger(u.to) && u.to !== u.i && !(raider[u.to] >= 0))
      return { ok: false, reason: 'raiders', blocked: 1, firstBlocked: u.to }
  }
  const paths = walkRoute(g, end, g.towers ?? [], true)
  for (const h of g.party ?? []) {
    if (!h || !h.active || h.respawn) continue
    if (Number.isInteger(h.i) && !(paths[h.i] >= 0))
      return { ok: false, reason: 'player', blocked: 0, firstBlocked: h.i }
    if (Number.isInteger(h.to) && !(paths[h.to] >= 0))
      return { ok: false, reason: 'player', blocked: 0, firstBlocked: h.to }
    if (h.type !== 'ranger' && Number.isFinite(h.a) && !pointOpen(g, paths, h.a, h.b))
      return { ok: false, reason: 'player', blocked: 0, firstBlocked: h.i }
    const goal = h.destination && fieldCell(h.destination[0], h.destination[1], g.width, H)
    if (h.destination && (goal == null || !(paths[goal] >= 0)))
      return { ok: false, reason: 'player', blocked: 0, firstBlocked: goal ?? h.i }
  }
  return { ok: true, reason: null, blocked: 0, firstBlocked: -1, raider, paths }
}

export function validateSoilTerrainExits(g, profile = RANGE_MOVEMENT_PROFILE) {
  return isTrenchworks(g) ? validateTrenchTerrainExits(g) : validateRangeTerrainExits(g, profile)
}

function commitTerrainProposal(g, proposal, beforeRevision) {
  const r = soilStoreOf(g)
  const oldState = soilGroundOf(g)
  if (!oldState) return { changed: false, rejected: 'state', dirtyTiles: [], revision: geometryRevisionOf(g) }
  const generation = soilGenerationOf(g)
  const candidate = isSprengplatz(g)
    ? createRangeGroundState({ generation, revision: oldState.revision })
    : createTrenchGroundState(g, { generation, revision: oldState.revision })
  candidate.depths = proposal.depths
  candidate.relief = proposal.relief
  candidate.revision = Math.max(geometryRevisionOf(g), beforeRevision, oldState.revision) + 1
  if (isSprengplatz(g)) attachRangeGround(g, candidate)
  else attachTrenchGround(g, candidate)
  const validation = validateSoilTerrainExits(g, isSprengplatz(g) ? RANGE_MOVEMENT_PROFILE : RAIDER_MOVEMENT_PROFILE)
  if (!validation.ok) {
    if (isSprengplatz(g)) attachRangeGround(g, oldState)
    else attachTrenchGround(g, oldState)
    return {
      changed: false,
      rejected: validation.reason ?? 'exits',
      dirtyTiles: [],
      revision: geometryRevisionOf(g),
      validation,
    }
  }
  let revision = geometryRevisionOf(g)
  const state = isSprengplatz(g) ? ensureRangeStructure(g) : null
  if (state && state.revision > revision) revision = state.revision
  if (revision <= beforeRevision) revision = Math.max(revision, beforeRevision, oldState.revision) + 1
  if (state) state.revision = revision
  candidate.revision = revision
  candidate.layoutGeneration = generation
  if (isSprengplatz(g)) r.terrain = encodeRangeGroundEdits(candidate, { generation, revision })
  else r.terrain = encodeTrenchGroundEdits(g, candidate, { generation, revision })
  candidate.payload = r.terrain
  candidate.depthsRef = r.terrain.depths
  if (isSprengplatz(g)) attachRangeGround(g, candidate)
  else attachTrenchGround(g, candidate)
  if (isTrenchworks(g)) g.next = validation.raider
  for (const f of g.party ?? []) {
    if (!liveRifleman(f) || !f.grounded) continue
    const support = topAt(g, f.a, f.b, rifleRadius, f.z + heightOf(f))
    if (Number.isFinite(support) && support < f.z - 1e-6) f.grounded = false
  }
  const dirty = new Set(proposal.dirtyTiles)
  const width = g.width ?? W
  for (const i of proposal.dirtyTiles) {
    const col = i % width, row = Math.floor(i / width)
    for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nc = col + dc, nr = row + dr
      if (nc >= 0 && nc < width && nr >= 0 && nr < H) dirty.add(nr * width + nc)
    }
  }
  return {
    changed: true,
    rejected: null,
    dirtyTiles: [...dirty].sort((a, b) => a - b),
    previousRevision: beforeRevision,
    revision,
    validation,
  }
}

function liveRifleman(f) {
  return f?.type === 'ranger' && f.hp > 0 && !f.respawn &&
    Number.isFinite(f.a) && Number.isFinite(f.b) && Number.isFinite(f.z)
}

function launchBlastRiflemen(g, impacts, generation) {
  for (const f of g.party ?? []) {
    if (!liveRifleman(f)) continue
    const centre = { a: f.a, b: f.b, z: f.z + heightOf(f) / 2 }
    let strongest = 0, awayA = 0, awayB = 0
    for (const hit of impacts) {
      if (!validRangeImpact(hit) || (hit.layoutGeneration != null && hit.layoutGeneration !== generation)) continue
      const { origin, direction } = hit
      const da = f.a - origin.a, db = f.b - origin.b
      const distance = Math.hypot(da, db, centre.z - origin.z)
      const strength = 1 - distance / (hit.radiusVoxels / 32)
      if (strength <= strongest) continue
      // Move the sight origin to the incident side of a rocket contact.
      const sight = {
        a: origin.a - direction.a * 0.002,
        b: origin.b - direction.b * 0.002,
        z: origin.z - direction.z * 0.002,
      }
      if (raycast(g, sight, centre) < 1) continue
      strongest = strength
      const horizontal = Math.hypot(da, db)
      awayA = horizontal > 1e-6 ? da / horizontal : Math.sin(f.yaw ?? 0)
      awayB = horizontal > 1e-6 ? db / horizontal : -Math.cos(f.yaw ?? 0)
    }
    if (!strongest) continue
    const push = 0.045 + 0.105 * strongest
    f.blastVelocity = { a: awayA * push, b: awayB * push }
    f.vz = Math.max(f.vz ?? 0, 0.095 + 0.12 * strongest)
    f.grounded = false
  }
}

// Apply one authoritative range batch. Soil cuts are proposed from the
// starting cover before rigid damage mutates it; if the staged surface cannot
// keep walkable exits the soil batch is discarded while rigid edits survive.
export function applyRangeWorldBatch(g, batch) {
  const r = soilStoreOf(g)
  if (!r || !batch || !Array.isArray(batch.impacts)) return null
  const generation = soilGenerationOf(g)
  if (batch.generation !== generation) return null
  const policy = worldPolicy(g)
  if (!policy.structural && !policy.excavation) return null
  if (isSprengplatz(g)) ensureRangeStructure(g)
  const beforeRevision = geometryRevisionOf(g)
  const proposal = policy.excavation
    ? proposeRangeTerrainCuts(g, batch.impacts, { generation })
    : null
  if (policy.excavation) launchBlastRiflemen(g, batch.impacts, generation)
  const structureResult = policy.structural && isSprengplatz(g) ? applyRangeStructureBatch(g, batch) : null
  const terrainResult = proposal?.changed
    ? commitTerrainProposal(g, proposal, beforeRevision)
    : null
  const changed = !!(structureResult?.changed || terrainResult?.changed)
  let revision = structureResult?.changed
    ? (ensureRangeStructure(g)?.revision ?? structureResult.revision ?? beforeRevision)
    : geometryRevisionOf(g)
  if (changed) {
    const state = isSprengplatz(g) ? ensureRangeStructure(g) : null
    if (state && revision > state.revision) state.revision = revision
    // Refresh the runtime ground revision even when soil was rejected; the
    // persisted soil payload stays byte-for-byte unchanged.
    soilGroundOf(g)
  }
  const dirty = new Set()
  for (const i of structureResult?.dirtyTiles ?? []) dirty.add(i)
  for (const i of terrainResult?.dirtyTiles ?? []) dirty.add(i)
  // Ground changes invalidate neighboring seams, floor and route caches too.
  if (terrainResult?.changed) {
    for (const i of terrainResult.dirtyTiles) {
      const width = g.width ?? W
      const col = i % width, row = Math.floor(i / width)
      for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nc = col + dc, nr = row + dr
        if (nc >= 0 && nc < width && nr >= 0 && nr < H) dirty.add(nr * width + nc)
      }
    }
  }
  return {
    changed,
    revision,
    previousRevision: beforeRevision,
    dirtyTiles: [...dirty].sort((a, b) => a - b),
    structure: structureResult,
    terrain: terrainResult,
    // Preserve the old rigid result fields for callers that inspect them.
    accepted: structureResult?.accepted ?? 0,
    ignored: structureResult?.ignored ?? 0,
    rejected: structureResult?.rejected ?? [],
    edits: structureResult?.edits ?? [],
    owners: structureResult?.owners ?? [],
    events: structureResult?.events ?? [],
    eventsTruncated: structureResult?.eventsTruncated ?? false,
    tick: structureResult?.tick ?? batch.tick ?? null,
  }
}

export { SPRENGLPATZ_ID }

export const applySoilWorldBatch = applyRangeWorldBatch

export function commitSoilProposal(g, proposal) {
  return commitTerrainProposal(g, proposal, geometryRevisionOf(g))
}
