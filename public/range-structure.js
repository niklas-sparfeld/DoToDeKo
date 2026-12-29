// Sprengplatz structure lifecycle: immutable blueprints from the fixed range
// layout, runtime state rebuilt from validated edits, one ordered impact batch
// per tick and bounded cosmetic events. Runtime state is non-enumerable so it
// never enters snapshots or JSON; clients rebuild it from g.range.edits.
import { W, H } from './world.js'
import { STRUCTURE_META } from './structure-material.js'
import { bakeBlueprint } from './structure-blueprint.js'
import {
  createStructureState, placeStructure, applyImpactBatch,
  encodeStructureEdits, decodeStructureEdits, restoreStructureEdits,
  STRUCTURE_EDITS_VERSION,
} from './structure-damage.js'
import { rangeObjects } from './range-models.js'
import { SPRENGLPATZ_ID, SPRENGLPATZ_VERSION, isSprengplatz, structuralEditsAllowed } from './world-policy.js'

export const STRUCTURE_EVENT_TICKS = 14
export const MAX_STRUCTURE_EVENTS = 64

let blueprintCache = null
export function rangeStructureEntries() {
  if (blueprintCache) return blueprintCache
  blueprintCache = rangeObjects().map(object => {
    const boxes = object.boxes.map(([x, y, z, w, h, d, color, shade, meta]) =>
      [(x - object.col) * 32, y * 32, (z - object.row) * 32, w * 32, h * 32, d * 32, color, shade, meta])
    const blueprint = bakeBlueprint({
      id: object.id,
      version: SPRENGLPATZ_VERSION,
      boxes,
      defaults: STRUCTURE_META.timber,
      groundY: 0,
      validate: true,
    })
    return { id: object.id, kind: object.kind, col: object.col, row: object.row, blueprint }
  })
  return blueprintCache
}

let buildingFoundations = null
export function rangeBuildingFoundations() {
  if (buildingFoundations) return buildingFoundations
  buildingFoundations = new Map()
  // Keep the original ground contacts even after the masonry above breaks.
  for (const entry of rangeStructureEntries()) {
    if (entry.kind !== 'building') continue
    for (const tile of entry.blueprint.tiles.values()) {
      const base = tile.layers[0]
      if (!base?.some(bits => bits & 1)) continue
      const id = (entry.row + tile.dy) * W + entry.col + tile.dx
      buildingFoundations.set(id, Uint8Array.from(base, bits => bits & 1))
    }
  }
  return buildingFoundations
}

let blueprintMapCache = null
export function rangeBlueprints() {
  if (!blueprintMapCache) {
    blueprintMapCache = new Map()
    for (const entry of rangeStructureEntries()) blueprintMapCache.set(entry.id, entry.blueprint)
  }
  return blueprintMapCache
}

export function createRangeStructure(options = {}) {
  const generation = Number.isInteger(options.generation) && options.generation > 0 ? options.generation : 1
  const state = createStructureState({
    width: options.width ?? W,
    height: options.height ?? H,
    permission: { structural: true },
    layoutGeneration: generation,
    world: SPRENGLPATZ_ID,
    runId: options.runId ?? null,
    maxHp: 100,
  })
  for (const entry of rangeStructureEntries()) {
    placeStructure(state, entry.blueprint, { ownerId: entry.id, col: entry.col, row: entry.row })
  }
  if (Number.isInteger(options.revision) && options.revision >= 0)
    state.revision = options.revision
  return state
}

export function attachRangeStructure(g, state) {
  Object.defineProperty(g, 'structureState', {
    value: state, writable: true, configurable: true, enumerable: false,
  })
  return state
}

function editsFor(g) {
  const edits = g?.range?.edits
  return edits && typeof edits === 'object' && !Array.isArray(edits) ? edits : null
}

// A legal range can lose every cell, including whole owners.
function codecOptions(generation) {
  const blueprints = rangeBlueprints()
  let maxDecodedCells = 0
  for (const blueprint of blueprints.values()) maxDecodedCells += blueprint.cells.size
  return { world: SPRENGLPATZ_ID, generation, blueprints, maxDecodedCells }
}

// Interpolated frames share their snapshot's range. SSE patches preserve
// unchanged edit objects. Never share mutable owners by generation alone.
const snapshotStates = new WeakMap()

// Lazily ensure a current runtime structure state for a range snapshot. Server
// game objects already carry one; client wire snapshots rebuild from edits.
export function ensureRangeStructure(g, wireOwners = null) {
  if (!g || !isSprengplatz(g)) return null
  const generation = Number.isInteger(g.range?.generation) && g.range.generation > 0 ? g.range.generation : 1
  const edits = editsFor(g)
  const terrain = g.range?.terrain && typeof g.range.terrain === 'object' ? g.range.terrain : null
  const editRevision = edits && Number.isInteger(edits.revision) ? edits.revision : 0
  const terrainRevision = terrain && Number.isInteger(terrain.revision) ? terrain.revision : 0
  const revision = Math.max(editRevision, terrainRevision)
  const existing = g.structureState
  if (existing && typeof existing.partsAt === 'function' &&
      existing.world === SPRENGLPATZ_ID && existing.layoutGeneration === generation &&
      existing.revision === revision) {
    return existing
  }
  const key = edits ?? terrain ?? g.range
  const cached = snapshotStates.get(key)
  const cachedKey = cached?._snapshotKey
  if (cachedKey?.generation === generation && cachedKey.revision === revision &&
      cachedKey.edits === edits && cachedKey.terrain === terrain)
    return attachRangeStructure(g, cached)
  const state = createRangeStructure({ generation, revision })
  if (edits && wireOwners) {
    // Browser snapshots are read-only. Reuse masks and collision views by
    // immutable SSE record identity, never by owner ID or revision alone.
    const changed = []
    for (const record of edits.owners) {
      const owner = wireOwners.get(record)
      if (owner) Object.assign(state.ownerAt(record.id), owner)
      else changed.push(record)
    }
    if (changed.length) {
      restoreStructureEdits(state, { ...edits, owners: changed }, codecOptions(generation))
      for (const record of changed) wireOwners.set(record, state.ownerAt(record.id))
    }
  } else if (edits) restoreStructureEdits(state, edits, codecOptions(generation))
  state.revision = Math.max(state.revision, revision)
  if (key) {
    // Keep snapshot identity tied to both payloads; a terrain-only edit must
    // not return a stale structure revision from the shared cache.
    state._snapshotKey = { generation, revision, edits, terrain }
    snapshotStates.set(key, state)
  }
  return attachRangeStructure(g, state)
}

export function validateRangeStructureEdits(edits, options = {}) {
  if (edits === undefined || edits === null) return true
  const generation = options.generation
  try {
    const payload = edits
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
    if (payload.version !== STRUCTURE_EDITS_VERSION) return false
    if (payload.world !== SPRENGLPATZ_ID) return false
    if (payload.run !== null && payload.run !== undefined) return false
    if (generation != null && payload.generation !== generation) return false
    if (!Number.isInteger(payload.revision) || payload.revision < 0) return false
    const decoded = decodeStructureEdits(payload, codecOptions(generation ?? payload.generation))
    const blueprints = rangeBlueprints()
    for (const [id, owner] of decoded.owners) {
      if (!blueprints.has(id)) return false
      if (String(owner.blueprintId) !== String(id)) return false
    }
    return true
  } catch {
    return false
  }
}

export function normalizeRangeStructure(g) {
  const r = g.range
  const generation = r.generation
  const editsRevision = Number.isInteger(r.edits?.revision) ? r.edits.revision : 0
  const terrainRevision = Number.isInteger(r.terrain?.revision) ? r.terrain.revision : 0
  const revision = Math.max(editsRevision, terrainRevision)
  const state = createRangeStructure({ generation, revision })
  if (r.edits != null) restoreStructureEdits(state, r.edits, codecOptions(generation))
  if (r.edits == null) delete r.edits
  state.revision = Math.max(state.revision, revision)
  attachRangeStructure(g, state)
  return state
}

export function resetRangeStructure(g) {
  const generation = g.range.generation
  const state = createRangeStructure({ generation })
  attachRangeStructure(g, state)
  return state
}

export function applyRangeStructureBatch(g, batch) {
  const r = g?.range
  if (!r || !batch || !Array.isArray(batch.impacts)) return null
  if (!structuralEditsAllowed(g)) return null
  if (batch.generation !== r.generation) return null
  const state = ensureRangeStructure(g)
  if (!state || state.layoutGeneration !== r.generation) return null
  const result = applyImpactBatch(state, batch.impacts, {
    tick: g.tick,
    layoutGeneration: r.generation,
  })
  if (result.changed) {
    // Reuse the records just encoded by the batch and retain unchanged
    // records by identity for the wire diff.
    const records = new Map((r.edits?.owners ?? []).map(record => [record.id, record]))
    for (const record of result.edits) records.set(record.id, record)
    r.edits = encodeStructureEdits(state, { owners: [] })
    r.edits.owners = [...records.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    const events = Array.isArray(r.structureEvents) ? r.structureEvents : []
    for (const event of result.events) {
      events.push({ ...event, generation: r.generation })
    }
    if (events.length > MAX_STRUCTURE_EVENTS) events.splice(0, events.length - MAX_STRUCTURE_EVENTS)
    r.structureEvents = events
  }
  return result
}

export function expireRangeStructureEvents(g) {
  const r = g?.range
  if (!r) return []
  const events = Array.isArray(r.structureEvents) ? r.structureEvents : []
  const time = Number.isInteger(r.time) ? r.time : 0
  r.structureEvents = events.filter(event =>
    event && event.generation === r.generation &&
    Number.isFinite(event.tick) && time - event.tick < STRUCTURE_EVENT_TICKS)
  return r.structureEvents
}
