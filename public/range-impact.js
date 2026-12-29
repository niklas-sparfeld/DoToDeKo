// Rifleman world-impact records. Collect one authoritative batch for
// all world edits after stepping both weapons. Permission is
// checked before allocating any edit state, so unknown worlds stay unchanged.
import { GRENADE_ITEMS } from './rifle.js'
import { MAX_IMPACT_RADIUS, MAX_IMPACT_ENERGY } from './structure-damage.js'
import { worldPolicy, isSprengplatz, isTrenchworks } from './world-policy.js'

export const ROCKET_SPEED = 1.35
export const ROCKET_RADIUS_VOXELS = 32
export const ROCKET_ENERGY = 240
export const RANGE_GRENADE_REFILL_TICKS = 80
export const HE_RADIUS_VOXELS = Math.round(GRENADE_ITEMS.explosive.radius * 32)
export const HE_ENERGY = 120
export const MAX_IMPACTS_PER_BATCH = 64

const finite = value => typeof value === 'number' && Number.isFinite(value)
const integer = (value, fallback = 0) => Number.isFinite(value) ? Math.trunc(value) : fallback

export function validRangeImpact(impact) {
  if (!impact || typeof impact !== 'object' || Array.isArray(impact)) return false
  if (!Number.isInteger(impact.tick) || impact.tick < 0) return false
  if (!Number.isInteger(impact.projectileId) || impact.projectileId <= 0) return false
  if (!Number.isInteger(impact.shooterId) || impact.shooterId < 0) return false
  if (impact.role !== 'ranger') return false
  if (impact.weapon !== 'explosive' && impact.weapon !== 'rocket') return false
  for (const key of ['origin', 'direction']) {
    const point = impact[key]
    if (!point || typeof point !== 'object' || Array.isArray(point)) return false
    if (!finite(point.a) || !finite(point.b) || !finite(point.z)) return false
  }
  if (!Number.isInteger(impact.radiusVoxels) || impact.radiusVoxels <= 0 || impact.radiusVoxels > MAX_IMPACT_RADIUS) return false
  if (!Number.isInteger(impact.energy) || impact.energy <= 0 || impact.energy > MAX_IMPACT_ENERGY) return false
  if (impact.hit !== undefined) {
    const hit = impact.hit
    if (!hit || typeof hit !== 'object' || Array.isArray(hit)) return false
    if (hit.ownerId !== null && hit.ownerId !== undefined &&
        !(Number.isInteger(hit.ownerId) || typeof hit.ownerId === 'string')) return false
    if (hit.localCell !== null && hit.localCell !== undefined && typeof hit.localCell !== 'object') return false
    if (hit.face !== null && hit.face !== undefined && typeof hit.face !== 'object') return false
  }
  return true
}

export function createRangeImpact(fields) {
  if (!fields || typeof fields !== 'object') return null
  const weapon = fields.weapon === 'rocket' ? 'rocket' : fields.weapon === 'explosive' ? 'explosive' : null
  if (!weapon || fields.role !== 'ranger') return null
  const origin = fields.origin ?? {}
  const direction = fields.direction ?? {}
  if (![origin.a, origin.b, origin.z, direction.a, direction.b, direction.z].every(finite)) return null
  const impact = {
    tick: integer(fields.tick),
    projectileId: integer(fields.projectileId),
    shooterId: integer(fields.shooterId),
    role: 'ranger',
    weapon,
    origin: { a: origin.a, b: origin.b, z: origin.z },
    direction: { a: direction.a, b: direction.b, z: direction.z },
    radiusVoxels: integer(fields.radiusVoxels),
    energy: integer(fields.energy),
  }
  if (fields.hit) {
    impact.hit = {
      ownerId: fields.hit.ownerId ?? null,
      localCell: fields.hit.localCell ?? null,
      face: fields.hit.face ?? null,
    }
  }
  return validRangeImpact(impact) ? impact : null
}

export function soilEditStore(g) {
  if (isSprengplatz(g)) return g.range ?? null
  if (isTrenchworks(g)) return g.trench ?? null
  return null
}

export function beginRangeImpactTick(g) {
  const store = soilEditStore(g)
  if (!store) return []
  const pending = store.pendingImpacts ?? []
  if (!Array.isArray(pending)) {
    store.pendingImpacts = []
    return store.pendingImpacts
  }
  pending.length = 0
  return pending
}

export function queueRangeImpact(g, fields) {
  // Early return before allocating edit state for worlds without permission.
  const store = soilEditStore(g)
  if (!store) return false
  const policy = worldPolicy(g)
  if (!policy.structural && !policy.excavation) return false
  const impact = createRangeImpact(fields)
  if (!impact) return false
  const pending = Array.isArray(store.pendingImpacts)
    ? store.pendingImpacts : (store.pendingImpacts = [])
  pending.push(impact)
  return true
}

// Flush one ordered batch per tick. Keep only the latest batch so the
// simulation never retains an unbounded event log.
export function flushRangeImpacts(g) {
  const r = soilEditStore(g)
  if (!r) return null
  const pending = Array.isArray(r.pendingImpacts) ? r.pendingImpacts : []
  const impacts = pending.slice()
  if (Array.isArray(r.pendingImpacts)) r.pendingImpacts.length = 0
  else r.pendingImpacts = []
  if (!impacts.length) return null
  const batch = {
    tick: isSprengplatz(g) ? g.tick : (g.tick ?? r.time ?? 0),
    generation: Number.isInteger(r.generation) ? r.generation : 1,
    impacts,
  }
  r.lastBatch = batch
  r.impacts = batch.impacts
  r.impactTick = batch.tick
  r.impactGeneration = batch.generation
  return batch
}
