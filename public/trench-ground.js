// Sparse editable soil depth for the opt-in Feldstellung Endless TD world.
// Shares the codec and runtime helpers with the Sprengplatz range.
import { W, H, mapAt, localTile } from './world.js'
import { TRENCHWORKS_ID, TRENCHWORKS_VERSION, isTrenchworks } from './world-policy.js'
import { DEEP_MOVEMENT_PROFILE, RAIDER_MOVEMENT_PROFILE, normalizeMovementDebt } from './movement.js'
import {
  SOIL_TERRAIN_VERSION, MAX_SOIL_DEPTH, SOIL_DEPTH_BOTTOM_VOXELS,
  createSoilState, soilRelief, decodeSoilDepths, encodeSoilEdits, validateSoilEdits,
  soilDepthsArray, attachSoilState, sharedGeometryRevision,
} from './soil-ground.js'

export const TRENCH_TERRAIN_VERSION = SOIL_TERRAIN_VERSION
export const MAX_TRENCH_DEPTH = MAX_SOIL_DEPTH
export const TRENCH_DEPTH_BOTTOM_VOXELS = SOIL_DEPTH_BOTTOM_VOXELS

export function trenchProtectedTile(g, col, row) {
  if (col < 0 || col >= W || row < 0 || row >= H) return true
  if (col <= 1 || col >= W - 2 || row <= 1 || row >= H - 2) return true
  // Keep the entry and keep tiles and their immediate approaches intact.
  if (col <= 2 && row >= 8 && row <= 12) return true
  if (col >= W - 3 && row >= 8 && row <= 12) return true
  const index = row * W + col
  const map = mapAt(g, index)
  if (map?.tree?.[localTile(g, index)]) return true
  return false
}

export function createTrenchSoilSpec(g) {
  return {
    id: TRENCHWORKS_ID,
    version: TRENCH_TERRAIN_VERSION,
    width: W,
    height: H,
    maxDepth: MAX_TRENCH_DEPTH,
    protectedTile: (col, row) => trenchProtectedTile(g, col, row),
  }
}

export function createTrenchGroundState(g, options = {}) {
  return createSoilState({
    world: TRENCHWORKS_ID,
    generation: options.generation,
    revision: options.revision,
    width: W,
    height: H,
    spec: createTrenchSoilSpec(g),
  })
}

export function attachTrenchGround(g, state) {
  if (state && isTrenchworks(g)) {
    const payload = g.trench?.terrain && typeof g.trench.terrain === 'object' ? g.trench.terrain : null
    state.payload = payload
    state.depthsRef = payload?.depths
  }
  return attachSoilState(g, state, { stateKey: 'trenchGroundState', depthKey: 'trenchDepthAt' })
}

function generationFor(g) {
  const generation = g?.trench?.generation
  return Number.isInteger(generation) && generation > 0 ? generation : 1
}

function payloadFor(g) {
  const terrain = g?.trench?.terrain
  return terrain && typeof terrain === 'object' && !Array.isArray(terrain) ? terrain : null
}

const snapshots = new WeakMap()

export function ensureTrenchGround(g) {
  if (!g || !isTrenchworks(g)) return null
  const generation = generationFor(g)
  const payload = payloadFor(g)
  const revision = sharedGeometryRevision(g)
  const existing = g.trenchGroundState
  if (existing && existing.world === TRENCHWORKS_ID &&
      existing.layoutGeneration === generation && existing.revision === revision &&
      (existing.payload ?? null) === payload &&
      (existing.depthsRef ?? null) === (payload?.depths ?? null)) {
    return existing
  }
  const key = payload ?? g.trench
  if (key && typeof key === 'object') {
    const cached = snapshots.get(key)
    if (cached && cached.generation === generation && cached.depthsRef === payload?.depths) {
      if (cached.revision === revision && cached.payload === payload) {
        attachTrenchGround(g, cached.state)
        return cached.state
      }
      const state = { ...cached.state, revision, payload, depthsRef: payload?.depths }
      snapshots.set(key, { generation, revision, payload, depthsRef: payload?.depths, state })
      attachTrenchGround(g, state)
      return state
    }
  }
  const state = createTrenchGroundState(g, { generation, revision })
  let depths = new Map()
  if (payload) {
    try {
      depths = decodeSoilDepths(payload, { spec: createTrenchSoilSpec(g), generation }, state.relief)
    } catch {
      state.relief.clear()
      depths = new Map()
    }
  }
  state.depths = depths
  state.payload = payload
  state.depthsRef = payload?.depths
  if (key && typeof key === 'object')
    snapshots.set(key, { generation, revision, payload, depthsRef: payload?.depths, state })
  attachTrenchGround(g, state)
  return state
}

export function trenchDepthAt(g, index) {
  let state = g?.trenchGroundState
  if (!state) state = ensureTrenchGround(g)
  return Number.isInteger(index) ? (state?.depths?.get(index) ?? 0) : 0
}

export function trenchDepthForTile(g, col, row) {
  if (col < 0 || col >= W || row < 0 || row >= H) return 0
  return trenchDepthAt(g, row * W + col)
}

export function trenchDepthsArray(g) {
  const state = ensureTrenchGround(g)
  return soilDepthsArray(state, W * H)
}

export function encodeTrenchGroundEdits(g, state, options = {}) {
  return encodeSoilEdits(state, {
    spec: createTrenchSoilSpec(g),
    revision: options.revision,
    generation: options.generation,
  })
}

export function validateTrenchGroundEdits(g, payload, options = {}) {
  return validateSoilEdits(payload, { spec: createTrenchSoilSpec(g), generation: options.generation })
}

export function computeTrenchRevision(g, state) {
  return Math.max(sharedGeometryRevision(g), state?.revision ?? 0)
}

export function normalizeTrenchState(g) {
  if (!isTrenchworks(g)) return null
  if (!g.trench || typeof g.trench !== 'object' || Array.isArray(g.trench))
    g.trench = { version: TRENCHWORKS_VERSION, generation: 1, time: 0, shots: [], deaths: [], intel: [], grenades: [], grenadeBursts: [], rockets: [], rocketBursts: [], fillers: [], nextRifleId: 1, nextFillerId: 1, pendingImpacts: [], pendingSwings: [], soilEvents: [], impacts: [], lastBatch: null, impactTick: 0, impactGeneration: 1, saved: {}, buyOrders: [] }
  if (g.trench.version !== TRENCHWORKS_VERSION) throw Error('Unsupported trench world version')
  g.movementProfile = DEEP_MOVEMENT_PROFILE
  g.raiderMovementProfile = RAIDER_MOVEMENT_PROFILE
  if (!Number.isInteger(g.trench.generation) || g.trench.generation < 1) g.trench.generation = 1
  g.trench.pendingImpacts = []
  g.trench.pendingSwings = []
  if (!Array.isArray(g.trench.soilEvents)) g.trench.soilEvents = []
  for (const key of ['shots', 'deaths', 'intel', 'grenades', 'grenadeBursts', 'rockets', 'rocketBursts']) {
    if (!Array.isArray(g.trench[key])) g.trench[key] = []
  }
  if (!Array.isArray(g.trench.impacts)) g.trench.impacts = []
  if (!Number.isInteger(g.trench.nextRifleId) || g.trench.nextRifleId < 1) g.trench.nextRifleId = 1
  if (!Number.isInteger(g.trench.nextFillerId) || g.trench.nextFillerId < 1) g.trench.nextFillerId = 1
  if (g.trench.terrain != null && !validateTrenchGroundEdits(g, g.trench.terrain, { generation: g.trench.generation })) {
    delete g.trench.terrain
  }
  const state = createTrenchGroundState(g, {
    generation: generationFor(g),
    revision: sharedGeometryRevision(g),
  })
  if (g.trench.terrain) {
    try {
      state.depths = decodeSoilDepths(g.trench.terrain,
        { spec: createTrenchSoilSpec(g), generation: generationFor(g) }, state.relief)
    } catch {
      state.relief.clear()
      delete g.trench.terrain
      state.depths = new Map()
    }
  }
  state.payload = g.trench.terrain ?? null
  state.depthsRef = g.trench.terrain?.depths
  attachTrenchGround(g, state)
  return state
}

export function resetTrenchGround(g) {
  const state = createTrenchGroundState(g, { generation: generationFor(g) })
  attachTrenchGround(g, state)
  return state
}

export function validateTrenchState(g) {
  if (!isTrenchworks(g)) return true
  const t = g.trench
  if (!t || typeof t !== 'object' || Array.isArray(t)) return false
  if (t.version !== TRENCHWORKS_VERSION) return false
  if (!Number.isInteger(t.generation) || t.generation < 1) return false
  if (t.terrain !== undefined && !validateTrenchGroundEdits(g, t.terrain, { generation: t.generation }))
    return false
  for (const f of g.party ?? []) {
    if (f && f.moveDebt !== undefined &&
        (!Number.isInteger(f.moveDebt) ||
         normalizeMovementDebt(f.moveDebt, DEEP_MOVEMENT_PROFILE) !== f.moveDebt)) return false
  }
  return true
}

export { soilRelief }

export function resetTrenchStore(g) {
  if (!isTrenchworks(g) || !g.trench) return null
  const t = g.trench
  t.generation = (Number.isInteger(t.generation) ? t.generation : 1) + 1
  t.time = 0
  t.shots = []
  t.deaths = []
  t.intel = []
  t.grenades = []
  t.grenadeBursts = []
  t.rockets = []
  t.rocketBursts = []
  t.fillers = []
  t.saved = {}
  t.buyOrders = []
  t.pendingImpacts = []
  t.pendingSwings = []
  t.soilEvents = []
  t.impacts = []
  t.lastBatch = null
  t.impactTick = 0
  t.impactGeneration = t.generation
  t.nextRifleId = 1
  t.nextFillerId = 1
  delete t.terrain
  const state = createTrenchGroundState(g, { generation: t.generation })
  attachTrenchGround(g, state)
  return state
}
