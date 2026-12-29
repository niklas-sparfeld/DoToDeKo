// Sprengplatz excavation: derive deterministic soil cuts from the authoritative
// impact batch, stage them against surviving geometry and commit only when
// every standable floor still has a directed walk back to the spawn.
import { W, H, x, y, cell, worldCell } from './world.js'
import { rifleRadius, rangerHeight } from './camp-map.js'
import { directedEdge } from './navigation.js'
import { crossing, profileSignature } from './movement.js'
import { raycast, traceMovement, surfaceFloor, headroomClear, topAt, rangeStaticVolume } from './voxel-world.js'
import { worldPolicy, SPRENGLPATZ_ID, SPRENGLPATZ_VERSION } from './world-policy.js'
import { rangeProtectedTile, RANGE_SPAWN_POINTS } from './range-models.js'
import { validRangeImpact } from './range-impact.js'
import { applyRangeStructureBatch, ensureRangeStructure, rangeBuildingFoundations } from './range-structure.js'
import { mixSeed, valueNoise2 } from './noise.js'
import {
  MAX_RANGE_DEPTH, createRangeGroundState, attachRangeGround, ensureRangeGround,
  encodeRangeGroundEdits, soilRelief,
} from './range-ground.js'

// Rifleman walking limits on the range. Excavated depth stops at eight voxels,
// so every terrain edge is a climbable step with a small per-voxel slowdown.
export const RANGE_MOVEMENT_PROFILE = Object.freeze({
  maxUp: 8, maxDown: 16, upCost: 50, downCost: 25,
})

export const RANGE_SOIL_CUT_PER_HIT = 4

function geometryRevisionOf(g) {
  const r = g?.range
  const edits = r?.edits?.revision
  const terrain = r?.terrain?.revision
  return Math.max(
    Number.isInteger(g?.structureState?.revision) ? g.structureState.revision : 0,
    Number.isInteger(edits) && edits >= 0 ? edits : 0,
    Number.isInteger(terrain) && terrain >= 0 ? terrain : 0,
  )
}

// Derive sparse integer cuts for one impact batch from the tick's starting
// geometry before the rigid batch mutates it. Returns null without allocating
// when excavation is not permitted.
export function proposeRangeTerrainCuts(g, impacts, options = {}) {
  if (!worldPolicy(g).excavation) return null
  const r = g?.range
  if (!r) return null
  if (options.generation != null && options.generation !== r.generation) return null
  if (!Array.isArray(impacts) || !impacts.length)
    return { changed: false, depths: null, dirtyTiles: [], previousRevision: 0 }
  ensureRangeStructure(g)
  const state = ensureRangeGround(g)
  if (!state) return null
  // Reserve the entire circular footprint, including feet straddling a seam.
  const occupied = new Set()
  for (const f of g.party ?? []) {
    if (f?.type !== 'ranger' || !(f.hp > 0) || f.respawn) continue
    const col = Math.round(f.a), row = Math.round(f.b)
    for (let b = row - 1; b <= row + 1; b++) for (let a = col - 1; a <= col + 1; a++) {
      const dx = Math.max(0, Math.abs(f.a - a) - 0.5)
      const dy = Math.max(0, Math.abs(f.b - b) - 0.5)
      if (dx * dx + dy * dy <= rifleRadius ** 2) occupied.add(b * W + a)
    }
  }
  const foundations = rangeBuildingFoundations()
  const cuts = new Map()
  const seen = new Set()
  for (const impact of impacts) {
    if (!validRangeImpact(impact) || (impact.layoutGeneration != null && impact.layoutGeneration !== r.generation)) continue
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
    const minCol = Math.max(0, anchorCol - reach), maxCol = Math.min(W - 1, anchorCol + reach)
    const minRow = Math.max(0, anchorRow - reach), maxRow = Math.min(H - 1, anchorRow + reach)
    const seed = mixSeed(impact.projectileId, impact.tick, impact.shooterId, 0x63726174)
    const staticVolume = rangeStaticVolume(g.range?.version ?? SPRENGLPATZ_VERSION)
    const tileOwners = g.structureState?.tileOwners
    let sheltered = false
    for (let row = minRow; row <= maxRow && !sheltered; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const index = row * W + col
        if (staticVolume.get(index) || tileOwners?.has(col + ',' + row)) {
          sheltered = true
          break
        }
      }
    }
    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        if (rangeProtectedTile(col, row)) continue
        const index = row * W + col
        if (occupied.has(index) || staticVolume.has(index)) continue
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
          if (depth === MAX_RANGE_DEPTH) continue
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
          if (cut > 0) added[i] = Math.min(MAX_RANGE_DEPTH, added[i] + cut)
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
    let deepest = 0
    for (let i = 0; i < added.length; i++) {
      added[i] = Math.min(MAX_RANGE_DEPTH, before - (old?.[i] ?? 0) + added[i])
      deepest = Math.max(deepest, added[i])
    }
    candidate.set(index, deepest)
    for (let i = 0; i < added.length; i++) added[i] = deepest - added[i]
    if (added.some(Boolean)) relief.set(index, soilRelief(added))
    else relief.delete(index)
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

function commitTerrainProposal(g, proposal, beforeRevision) {
  const r = g.range
  const oldState = ensureRangeGround(g)
  if (!oldState) return { changed: false, rejected: 'state', dirtyTiles: [], revision: geometryRevisionOf(g) }
  const generation = Number.isInteger(r.generation) && r.generation > 0 ? r.generation : 1
  const candidate = createRangeGroundState({ generation, revision: oldState.revision })
  candidate.depths = proposal.depths
  candidate.relief = proposal.relief
  attachRangeGround(g, candidate)
  const validation = validateRangeTerrainExits(g, RANGE_MOVEMENT_PROFILE)
  if (!validation.ok) {
    attachRangeGround(g, oldState)
    return {
      changed: false,
      rejected: validation.reason ?? 'exits',
      dirtyTiles: [],
      revision: geometryRevisionOf(g),
      validation,
    }
  }
  const state = ensureRangeStructure(g)
  let revision = state?.revision ?? 0
  if (revision <= beforeRevision) {
    revision = Math.max(revision, beforeRevision, oldState.revision, geometryRevisionOf(g)) + 1
    if (state) state.revision = revision
  }
  candidate.revision = revision
  candidate.layoutGeneration = generation
  r.terrain = encodeRangeGroundEdits(candidate, { generation, revision })
  candidate.payload = r.terrain
  candidate.depthsRef = r.terrain.depths
  attachRangeGround(g, candidate)
  return {
    changed: true,
    rejected: null,
    dirtyTiles: proposal.dirtyTiles.slice(),
    previousRevision: beforeRevision,
    revision,
    validation,
  }
}

// Apply one authoritative range batch. Soil cuts are proposed from the
// starting cover before rigid damage mutates it; if the staged surface cannot
// keep walkable exits the soil batch is discarded while rigid edits survive.
export function applyRangeWorldBatch(g, batch) {
  const r = g?.range
  if (!r || !batch || !Array.isArray(batch.impacts)) return null
  if (batch.generation !== r.generation) return null
  const policy = worldPolicy(g)
  if (!policy.structural && !policy.excavation) return null
  ensureRangeStructure(g)
  const beforeRevision = geometryRevisionOf(g)
  const proposal = policy.excavation
    ? proposeRangeTerrainCuts(g, batch.impacts, { generation: r.generation })
    : null
  const structureResult = policy.structural ? applyRangeStructureBatch(g, batch) : null
  const terrainResult = proposal?.changed
    ? commitTerrainProposal(g, proposal, beforeRevision)
    : null
  const changed = !!(structureResult?.changed || terrainResult?.changed)
  let revision = structureResult?.changed
    ? (ensureRangeStructure(g)?.revision ?? structureResult.revision ?? beforeRevision)
    : geometryRevisionOf(g)
  if (changed) {
    const state = ensureRangeStructure(g)
    if (state && revision > state.revision) state.revision = revision
    // Refresh the runtime ground revision even when soil was rejected; the
    // persisted soil payload stays byte-for-byte unchanged.
    ensureRangeGround(g)
  }
  const dirty = new Set()
  for (const i of structureResult?.dirtyTiles ?? []) dirty.add(i)
  for (const i of terrainResult?.dirtyTiles ?? []) dirty.add(i)
  // Ground changes invalidate neighboring seams, floor and route caches too.
  if (terrainResult?.changed) {
    for (const i of terrainResult.dirtyTiles) {
      const col = i % W, row = Math.floor(i / W)
      for (const [dc, dr] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nc = col + dc, nr = row + dr
        if (nc >= 0 && nc < W && nr >= 0 && nr < H) dirty.add(nr * W + nc)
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
