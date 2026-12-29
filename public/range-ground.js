// Sparse editable soil depth for the fixed Sprengplatz layout. Ground data is
// kept outside the rigid structure codec and is keyed by row * g.width + column.
// Runtime state is non-enumerable and is rebuilt from validated range saves.
import { W, H } from './world.js'
import { SPRENGLPATZ_ID, isSprengplatz } from './world-policy.js'
import { rangeProtectedTile } from './range-models.js'
import { rangeBuildingFoundations } from './range-structure.js'

export const RANGE_TERRAIN_VERSION = 1
export const MAX_RANGE_DEPTH = 8
export const RANGE_DEPTH_BOTTOM_VOXELS = -MAX_RANGE_DEPTH - 5

const finiteInteger = value => Number.isInteger(value) && Number.isSafeInteger(value)

export function createRangeGroundState(options = {}) {
  const generation = Number.isInteger(options.generation) && options.generation > 0 ? options.generation : 1
  const revision = Number.isInteger(options.revision) && options.revision >= 0 ? options.revision : 0
  const state = {
    version: RANGE_TERRAIN_VERSION,
    world: SPRENGLPATZ_ID,
    layoutGeneration: generation,
    revision,
    width: options.width ?? W,
    height: options.height ?? H,
    depths: new Map(),
    relief: new Map(),
  }
  return state
}

export function attachRangeGround(g, state) {
  Object.defineProperty(g, 'rangeGroundState', {
    value: state, writable: true, configurable: true, enumerable: false,
  })
  Object.defineProperty(g, 'rangeDepthAt', {
    value: i => (state?.depths?.get(i) ?? 0),
    writable: true, configurable: true, enumerable: false,
  })
  return state
}

function payloadFor(g) {
  const terrain = g?.range?.terrain
  return terrain && typeof terrain === 'object' && !Array.isArray(terrain) ? terrain : null
}

function generationFor(g) {
  const generation = g?.range?.generation
  return Number.isInteger(generation) && generation > 0 ? generation : 1
}

function sharedGeometryRevision(g) {
  const r = g?.range
  const edits = r?.edits?.revision
  const terrain = r?.terrain?.revision
  return Math.max(
    Number.isInteger(edits) && edits >= 0 ? edits : 0,
    Number.isInteger(terrain) && terrain >= 0 ? terrain : 0,
    g?.structureState?.revision ?? 0,
  )
}

const groundSnapshots = new WeakMap()

// The tile depth is its lowest floor. Store only non-flat tiles as runs
// of heights above that floor, leaving old [tile, depth] saves unchanged.
export function soilRelief(grid) {
  let code = ''
  for (let i = 0; i < grid.length;) {
    let end = i + 1
    while (end < i + 35 && grid[end] === grid[i]) end++
    code += (end - i).toString(36) + grid[i]
    i = end
  }
  return { grid, code }
}

function decodeDepths(payload, generation, relief = new Map()) {
  const widths = W
  const maxTiles = widths * H
  if (!payload) return new Map()
  if (payload.version !== RANGE_TERRAIN_VERSION) throw Error('Unsupported terrain edit version')
  if (payload.world !== SPRENGLPATZ_ID) throw Error('Terrain edit world mismatch')
  if (payload.run != null) throw Error('Terrain edit run mismatch')
  if (!finiteInteger(payload.generation) || payload.generation < 1)
    throw Error('Invalid terrain edit generation')
  if (generation != null && payload.generation !== generation)
    throw Error('Terrain edit generation mismatch')
  if (!finiteInteger(payload.revision) || payload.revision < 0)
    throw Error('Invalid terrain edit revision')
  if (!Array.isArray(payload.depths) || payload.depths.length > maxTiles)
    throw Error('Invalid terrain depths')
  const depths = new Map()
  const foundations = rangeBuildingFoundations()
  let previous = -1
  for (const entry of payload.depths) {
    if (!Array.isArray(entry) || (entry.length !== 2 && entry.length !== 3)) throw Error('Invalid terrain depth entry')
    const [index, depth] = entry
    if (!finiteInteger(index) || index < 0 || index >= maxTiles || index <= previous)
      throw Error('Unsorted or out-of-bounds terrain tile')
    previous = index
    if (!finiteInteger(depth) || depth <= 0 || depth > MAX_RANGE_DEPTH)
      throw Error('Invalid terrain depth')
    const col = index % W, row = Math.floor(index / W)
    if (rangeProtectedTile(col, row)) throw Error('Protected terrain tile')
    if (entry.length === 3) {
      const code = entry[2]
      if (typeof code !== 'string' || code.length > 2048 || !/^([1-9a-z][0-8])+$/.test(code))
        throw Error('Invalid terrain relief')
      const grid = new Uint8Array(1024)
      let pos = 0
      for (let i = 0; i < code.length; i += 2) {
        const end = pos + parseInt(code[i], 36), height = Number(code[i + 1])
        if (height > depth || end > grid.length) throw Error('Invalid terrain run')
        grid.fill(height, pos, end)
        pos = end
      }
      if (pos !== grid.length || !grid.includes(0)) throw Error('Invalid terrain floor')
      relief.set(index, { grid, code })
    }
    const foundation = foundations.get(index)
    const grid = relief.get(index)?.grid
    if (foundation?.some((stone, i) => stone && grid?.[i] !== depth))
      throw Error('Excavated building foundation')
    depths.set(index, depth)
  }
  return depths
}

// Lazily ensure a runtime ground state for a range game or wire snapshot.
export function ensureRangeGround(g) {
  if (!g || !isSprengplatz(g)) return null
  const generation = generationFor(g)
  const payload = payloadFor(g)
  const revision = sharedGeometryRevision(g)
  const existing = g.rangeGroundState
  if (existing && existing.world === SPRENGLPATZ_ID &&
      existing.layoutGeneration === generation &&
      existing.revision === revision &&
      existing.payload === payload &&
      existing.depthsRef === payload?.depths) {
    return existing
  }
  const key = payload ?? g.range
  if (key && typeof key === 'object') {
    const cached = groundSnapshots.get(key)
    if (cached && cached.generation === generation && cached.depthsRef === payload?.depths) {
      const sameRevision = cached.revision === revision && cached.payload === payload
      if (sameRevision) {
        attachRangeGround(g, cached.state)
        return cached.state
      }
      // A rigid-only edit shares the geometry revision without changing soil.
      // Reuse the immutable decoded map and only refresh the revision.
      const state = { ...cached.state, revision, payload, depthsRef: payload?.depths }
      groundSnapshots.set(key, { generation, revision, payload, depthsRef: payload?.depths, state })
      attachRangeGround(g, state)
      return state
    }
  }
  const state = createRangeGroundState({ generation, revision })
  let depths = new Map()
  if (payload) {
    try {
      depths = decodeDepths(payload, generation, state.relief)
    } catch {
      state.relief.clear()
      depths = new Map()
    }
  }
  state.depths = depths
  state.payload = payload
  state.depthsRef = payload?.depths
  if (key && typeof key === 'object')
    groundSnapshots.set(key, { generation, revision, payload, depthsRef: payload?.depths, state })
  attachRangeGround(g, state)
  return state
}

export function rangeDepthAt(g, index) {
  let state = g?.rangeGroundState
  if (!state) state = ensureRangeGround(g)
  return Number.isInteger(index) ? (state?.depths?.get(index) ?? 0) : 0
}

export function rangeDepthForTile(g, col, row) {
  if (col < 0 || col >= W || row < 0 || row >= H) return 0
  return rangeDepthAt(g, row * W + col)
}

export function rangeDepthsArray(g) {
  const state = ensureRangeGround(g)
  const out = new Uint8Array(W * H)
  if (!state) return out
  for (const [index, depth] of state.depths) {
    if (index >= 0 && index < out.length) out[index] = depth
  }
  return out
}

export function encodeRangeGroundEdits(state, options = {}) {
  const revision = Number.isInteger(options.revision) ? options.revision : state.revision
  const generation = Number.isInteger(options.generation) ? options.generation : state.layoutGeneration
  const entries = [...state.depths.entries()]
    .filter(([index, depth]) => Number.isInteger(index) && index >= 0 && index < W * H &&
      Number.isInteger(depth) && depth > 0 && depth <= MAX_RANGE_DEPTH &&
      !rangeProtectedTile(index % W, Math.floor(index / W)))
    .sort((a, b) => a[0] - b[0])
  const payload = {
    version: RANGE_TERRAIN_VERSION,
    world: SPRENGLPATZ_ID,
    run: null,
    generation,
    revision,
    depths: entries.map(([index, depth]) => {
      const tile = state.relief.get(index)
      return tile ? [index, depth, tile.code] : [index, depth]
    }),
  }
  return payload
}

export function validateRangeGroundEdits(payload, options = {}) {
  if (payload === undefined || payload === null) return true
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
    if (payload.version !== RANGE_TERRAIN_VERSION || payload.world !== SPRENGLPATZ_ID) return false
    if (payload.run !== null && payload.run !== undefined) return false
    if (options.generation != null && payload.generation !== options.generation) return false
    if (!finiteInteger(payload.revision) || payload.revision < 0) return false
    decodeDepths(payload, options.generation)
    return true
  } catch {
    return false
  }
}

export function normalizeRangeGround(g) {
  const r = g?.range
  if (!r) return null
  const generation = generationFor(g)
  // Invalid records must never be reassigned to the current generation.
  if (r.terrain == null) delete r.terrain
  const state = createRangeGroundState({ generation, revision: sharedGeometryRevision(g) })
  if (r.terrain) {
    try {
      state.depths = decodeDepths(r.terrain, generation, state.relief)
    } catch {
      state.relief.clear()
      delete r.terrain
      state.depths = new Map()
    }
  }
  state.payload = r.terrain ?? null
  state.depthsRef = r.terrain?.depths
  attachRangeGround(g, state)
  return state
}

export function resetRangeGround(g) {
  const generation = generationFor(g)
  const state = createRangeGroundState({ generation })
  attachRangeGround(g, state)
  return state
}
