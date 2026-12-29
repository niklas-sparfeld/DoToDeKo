// Sparse editable soil depth for the fixed Sprengplatz layout. Shared codec
// operations live in soil-ground.js; runtime state is non-enumerable and is
// rebuilt from validated range saves.
import { W, H } from './world.js'
import { SPRENGLPATZ_ID, isSprengplatz } from './world-policy.js'
import { rangeProtectedTile } from './range-models.js'
import { rangeBuildingFoundations } from './range-structure.js'
import {
  SOIL_TERRAIN_VERSION, MAX_SOIL_DEPTH, SOIL_DEPTH_BOTTOM_VOXELS,
  createSoilState, soilRelief, decodeSoilDepths, encodeSoilEdits, validateSoilEdits,
  soilDepthsArray, attachSoilState, sharedGeometryRevision,
} from './soil-ground.js'

export const RANGE_TERRAIN_VERSION = SOIL_TERRAIN_VERSION
export const MAX_RANGE_DEPTH = MAX_SOIL_DEPTH
export const RANGE_DEPTH_BOTTOM_VOXELS = SOIL_DEPTH_BOTTOM_VOXELS

export const RANGE_SOIL_SPEC = Object.freeze({
  id: SPRENGLPATZ_ID,
  version: RANGE_TERRAIN_VERSION,
  width: W,
  height: H,
  maxDepth: MAX_RANGE_DEPTH,
  protectedTile: (col, row) => rangeProtectedTile(col, row),
  foundations: () => rangeBuildingFoundations(),
})

export function createRangeGroundState(options = {}) {
  const state = createSoilState({
    world: SPRENGLPATZ_ID,
    generation: options.generation,
    revision: options.revision,
    width: options.width ?? W,
    height: options.height ?? H,
    spec: RANGE_SOIL_SPEC,
  })
  return state
}

export function attachRangeGround(g, state) {
  if (state && isSprengplatz(g)) {
    const payload = g.range?.terrain && typeof g.range.terrain === 'object' ? g.range.terrain : null
    state.payload = payload
    state.depthsRef = payload?.depths
  }
  return attachSoilState(g, state, { stateKey: 'rangeGroundState', depthKey: 'rangeDepthAt' })
}

function payloadFor(g) {
  const terrain = g?.range?.terrain
  return terrain && typeof terrain === 'object' && !Array.isArray(terrain) ? terrain : null
}

function generationFor(g) {
  const generation = g?.range?.generation
  return Number.isInteger(generation) && generation > 0 ? generation : 1
}

const groundSnapshots = new WeakMap()

function decodeDepths(payload, generation, relief = new Map()) {
  return decodeSoilDepths(payload, { spec: RANGE_SOIL_SPEC, generation }, relief)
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
      (existing.payload ?? null) === payload &&
      (existing.depthsRef ?? null) === (payload?.depths ?? null)) {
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
  return soilDepthsArray(state, W * H)
}

export function encodeRangeGroundEdits(state, options = {}) {
  return encodeSoilEdits(state, {
    spec: RANGE_SOIL_SPEC,
    revision: options.revision,
    generation: options.generation,
  })
}

export function validateRangeGroundEdits(payload, options = {}) {
  return validateSoilEdits(payload, { spec: RANGE_SOIL_SPEC, generation: options.generation })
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

export { soilRelief }
