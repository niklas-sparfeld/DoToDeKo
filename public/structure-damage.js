// Deterministic structural damage, support collapse, derived health, edit
// state and validated save codecs. This module is simulation-only: no browser
// or network imports. Intact blueprints stay shared and immutable; an owner
// allocates sparse edit maps only after the first accepted edit.
import { W } from './world.js'
import { mixSeed, valueNoise3 } from './noise.js'
import {
  packStructureCell, structuralSupportFlags, validateBlueprint,
  structureChunkKey, cellChunkLinear,
} from './structure-blueprint.js'

export const STRUCTURE_STATE_VERSION = 1
export const STRUCTURE_EDITS_VERSION = 1
export const MAX_IMPACT_RADIUS = 128
export const MAX_IMPACT_ENERGY = 100000
export const MAX_SCAN_CELLS = 20000000
export const MAX_EVENTS = 64
export const MAX_RUN_ENTRIES = 1024
export const MAX_DECODED_CELLS = 250000
export const MAX_PAYLOAD_CHARS = 4000000
export const MAX_EDIT_CHUNKS = 128

export function structureEditsEnabled(permission) {
  if (permission === true) return true
  if (!permission || typeof permission !== 'object') return false
  return permission.structures === true || permission.structural === true ||
    permission.structuralEdits === true || permission.edits === true
}

export function createStructureState(options = {}) {
  const state = {
    version: STRUCTURE_STATE_VERSION,
    width: options.width ?? W,
    height: options.height ?? null,
    permission: structureEditsEnabled(options.permission),
    runId: options.runId ?? null,
    layoutGeneration: options.layoutGeneration ?? 0,
    world: options.world ?? null,
    maxHp: options.maxHp ?? 100,
    revision: 0,
    owners: new Map(),
    tileOwners: new Map(),
  }
  state.partsAt = (col, row) => partsAt(state, col, row)
  state.ownerAt = id => state.owners.get(id) ?? null
  state.clear = () => {
    state.owners.clear()
    state.tileOwners.clear()
    state.revision = 0
  }
  return state
}

export function setStructureWidth(state, width, height = state.height) {
  state.width = width
  state.height = height ?? null
  return state
}

function worldTileKey(col, row) { return col + ',' + row }

function indexOwner(state, owner, remove = false) {
  for (const tile of owner.blueprint.tiles.values()) {
    const key = worldTileKey(owner.col + tile.dx, owner.row + tile.dy)
    const list = state.tileOwners.get(key)
    if (remove) {
      if (!list) continue
      const at = list.indexOf(owner)
      if (at >= 0) list.splice(at, 1)
      if (!list.length) state.tileOwners.delete(key)
      continue
    }
    if (!list) state.tileOwners.set(key, [owner])
    else if (!list.includes(owner)) list.push(owner)
  }
}

export function placeStructure(state, blueprint, options = {}) {
  const id = options.ownerId ?? options.id ?? blueprint.id
  if (id == null) throw Error('Structure owner requires an id')
  if (state.owners.has(id)) throw Error('Duplicate structure owner: ' + id)
  if (!(blueprint.validation ?? validateBlueprint(blueprint)).ok) throw Error('Invalid structure blueprint: ' + blueprint.id)
  const owner = {
    id,
    blueprint,
    blueprintId: blueprint.id,
    blueprintVersion: blueprint.version,
    col: options.col ?? 0,
    row: options.row ?? 0,
    baseY: options.baseY ?? 0,
    revision: 0,
    removed: null,
    durability: null,
    removedByTile: null,
    viewCache: new Map(),
    initialUnits: blueprint.initialUnits,
    remainingUnits: blueprint.initialUnits,
    maxHp: options.maxHp ?? blueprint.maxHp ?? state.maxHp ?? 100,
  }
  state.owners.set(id, owner)
  indexOwner(state, owner)
  return owner
}

export function removeStructure(state, id) {
  const owner = state.owners.get(id)
  if (!owner) return false
  indexOwner(state, owner, true)
  state.owners.delete(id)
  return true
}

function partsAt(state, col, row) {
  const owners = state.tileOwners.get(worldTileKey(col, row))
  if (!owners?.length) return []
  const parts = []
  for (const owner of owners) {
    const dx = col - owner.col, dy = row - owner.row
    const key = dx + ',' + dy
    const base = owner.blueprint.tiles.get(key)
    if (!base) continue
    let cached = owner.viewCache.get(key)
    if (cached && cached.revision === owner.revision) {
      parts.push(cached.view)
      continue
    }
    let layers = base.layers
    const removedHere = owner.removedByTile?.get(key)
    if (removedHere?.size) {
      layers = base.layers.slice()
      for (const cellKey of removedHere) {
        const cell = owner.blueprint.cells.get(cellKey)
        if (!cell) continue
        const layerIndex = cell.y >> 5
        let layer = layers[layerIndex]
        if (layer === base.layers[layerIndex]) {
          layer = new Uint32Array(layer)
          layers[layerIndex] = layer
        }
        layer[cell.localJ * 32 + cell.localI] &= ~(1 << (cell.y & 31))
      }
    }
    const view = {
      layers,
      ownerId: owner.id,
      dx,
      dy,
      tileKey: key,
      revision: owner.revision,
      source: base,
      toLocalCell(local) {
        return {
          x: dx * 32 + local.x - 16,
          y: local.y,
          z: dy * 32 + local.z - 16,
        }
      },
    }
    owner.viewCache.set(key, { revision: owner.revision, view })
    parts.push(view)
  }
  return parts
}

export function cellGlobalPosition(owner, cell) {
  return {
    x: owner.col * 32 + 16 + cell.x,
    y: owner.baseY + cell.y,
    z: owner.row * 32 + 16 + cell.z,
  }
}

// Build a temporary, sparse grid for one impact. A ray visits many of
// the same voxels as adjacent rays. Look up their combined resistance
// directly instead of resolving owners and local cell keys at each step.
function shieldGrid(minX, minY, minZ, maxX, maxY, maxZ) {
  const width = Math.ceil((maxX - minX + 1) / 32)
  const plane = width * Math.ceil((maxZ - minZ + 1) / 32)
  const chunks = new Array(plane * Math.ceil((maxY - minY + 1) / 32))
  return {
    minX, minY, minZ, width, plane, chunks,
    left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, near: Infinity, far: -Infinity,
  }
}

function addShield(grid, gx, gy, gz, resistance) {
  grid.left = Math.min(grid.left, gx)
  grid.right = Math.max(grid.right, gx + 1)
  grid.bottom = Math.min(grid.bottom, gy)
  grid.top = Math.max(grid.top, gy + 1)
  grid.near = Math.min(grid.near, gz)
  grid.far = Math.max(grid.far, gz + 1)
  const x = gx - grid.minX, y = gy - grid.minY, z = gz - grid.minZ
  const index = (x >> 5) + (z >> 5) * grid.width + (y >> 5) * grid.plane
  const chunk = grid.chunks[index] ??= new Uint32Array(32768)
  const i = (x & 31) + ((z & 31) << 5) + ((y & 31) << 10)
  chunk[i] = Math.min(MAX_IMPACT_ENERGY, chunk[i] + resistance)
}

export function structureHealth(owner, maxHp = owner.maxHp ?? 100) {
  const initial = owner.initialUnits
  const remaining = Math.max(0, owner.remainingUnits)
  const hp = remaining === 0 || initial <= 0 ? 0 : Math.ceil(remaining * maxHp / initial)
  return {
    hp,
    maxHp,
    remainingUnits: remaining,
    initialUnits: initial,
    ratio: initial > 0 ? remaining / initial : 0,
    dead: remaining === 0,
  }
}

export function recomputeStructureUnits(owner) {
  let remaining = 0
  for (const cell of owner.blueprint.cells.values()) {
    if (owner.removed?.has(cell.key)) continue
    const durability = owner.durability?.get(cell.key) ?? cell.durability
    remaining += cell.weight * durability
  }
  owner.remainingUnits = remaining
  return remaining
}

const FACE_NAMES = new Map([
  ['-x', { axis: 'x', sign: -1 }], ['x-', { axis: 'x', sign: -1 }],
  ['+x', { axis: 'x', sign: 1 }], ['x+', { axis: 'x', sign: 1 }],
  ['-y', { axis: 'y', sign: -1 }], ['y-', { axis: 'y', sign: -1 }],
  ['+y', { axis: 'y', sign: 1 }], ['y+', { axis: 'y', sign: 1 }],
  ['-z', { axis: 'z', sign: -1 }], ['z-', { axis: 'z', sign: -1 }],
  ['+z', { axis: 'z', sign: 1 }], ['z+', { axis: 'z', sign: 1 }],
])

export function normalizeStructureFace(face) {
  if (typeof face === 'string') return FACE_NAMES.get(face.toLowerCase()) ?? null
  if (Array.isArray(face) && face.length === 3) {
    const axes = ['x', 'y', 'z']
    for (let i = 0; i < 3; i++) {
      if (face[i] === 1 || face[i] === -1) {
        if (face.filter(v => v !== 0).length !== 1) return null
        return { axis: axes[i], sign: face[i] }
      }
    }
  }
  if (face && typeof face === 'object') {
    if (face.axis) return normalizeStructureFace((face.sign < 0 ? '-' : '+') + face.axis)
    // World-axis normal {a, b, z}: a is horizontal x, b is horizontal z and
    // z is vertical y. Accept the internal {x, y, z} spelling too.
    if ('a' in face || 'b' in face) {
      const a = face.a ?? 0, b = face.b ?? 0, v = face.z ?? 0
      const nonZero = [a, b, v].filter(value => value !== 0)
      if (nonZero.length !== 1 || !nonZero.every(value => value === 1 || value === -1)) return null
      if (a) return { axis: 'x', sign: a }
      if (v) return { axis: 'y', sign: v }
      return { axis: 'z', sign: b }
    }
    if ('x' in face || 'y' in face) {
      const x = face.x ?? 0, y = face.y ?? 0, z = face.z ?? 0
      const nonZero = [x, y, z].filter(value => value !== 0)
      if (nonZero.length !== 1 || !nonZero.every(value => value === 1 || value === -1)) return null
      return normalizeStructureFace([x, y, z])
    }
    if ('z' in face) {
      const v = face.z
      return v === 1 || v === -1 ? { axis: 'y', sign: v } : null
    }
    if (face[0] || face[1] || face[2]) return normalizeStructureFace([face[0], face[1], face[2]])
  }
  return null
}

function normalizeLocalCell(local) {
  if (Array.isArray(local) && local.length >= 3)
    return { x: local[0], y: local[1], z: local[2] }
  if (!local || typeof local !== 'object') return null
  const x = local.x ?? local.vx
  const y = local.y ?? local.vy
  const z = local.z ?? local.vz
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) return null
  return { x, y, z }
}

function faceFromDirection(direction) {
  const x = direction.a, y = direction.z, z = direction.b
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z)
  if (!ax && !ay && !az) return null
  if (ax >= ay && ax >= az) return { axis: 'x', sign: x > 0 ? -1 : 1 }
  if (ay >= ax && ay >= az) return { axis: 'y', sign: y > 0 ? -1 : 1 }
  return { axis: 'z', sign: z > 0 ? -1 : 1 }
}

function nearFaceCenter(origin, direction, cell, gx, gy, gz, face) {
  const normal = face ?? faceFromDirection(direction)
  if (!normal) return origin
  const eps = 0.001
  let x = origin.x, y = origin.y, z = origin.z
  if (normal.axis === 'x') {
    x = normal.sign < 0 ? gx - eps : gx + 1 + eps
    y = Math.min(gy + 1, Math.max(gy, origin.y))
    z = Math.min(gz + 1, Math.max(gz, origin.z))
  } else if (normal.axis === 'y') {
    y = normal.sign < 0 ? gy - eps : gy + 1 + eps
    x = Math.min(gx + 1, Math.max(gx, origin.x))
    z = Math.min(gz + 1, Math.max(gz, origin.z))
  } else {
    z = normal.sign < 0 ? gz - eps : gz + 1 + eps
    x = Math.min(gx + 1, Math.max(gx, origin.x))
    y = Math.min(gy + 1, Math.max(gy, origin.y))
  }
  return { x, y, z }
}

function shieldCost(grid, from, to, energyLimit) {
  let ix = Math.floor(from.x), iy = Math.floor(from.y), iz = Math.floor(from.z)
  const ex = Math.floor(to.x), ey = Math.floor(to.y), ez = Math.floor(to.z)
  if (ix === ex && iy === ey && iz === ez) return 0
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z
  const sx = dx < 0 ? -1 : dx > 0 ? 1 : 0
  const sy = dy < 0 ? -1 : dy > 0 ? 1 : 0
  const sz = dz < 0 ? -1 : dz > 0 ? 1 : 0
  let tMaxX = dx ? (ix + (dx > 0 ? 1 : 0) - from.x) / dx : Infinity
  let tMaxY = dy ? (iy + (dy > 0 ? 1 : 0) - from.y) / dy : Infinity
  let tMaxZ = dz ? (iz + (dz > 0 ? 1 : 0) - from.z) / dz : Infinity
  const tDeltaX = dx ? Math.abs(1 / dx) : Infinity
  const tDeltaY = dy ? Math.abs(1 / dy) : Infinity
  const tDeltaZ = dz ? Math.abs(1 / dz) : Infinity
  const startX = ix, startY = iy, startZ = iz
  // The target is inside the occupied bounds. Skip the empty approach
  // independently per axis, keeping the same additions and corner ties
  // as the full traversal. Leave the entry crossing to the normal loop.
  const entry = Math.max(
    dx ? ((sx > 0 ? grid.left : grid.right) - from.x) / dx : 0,
    dy ? ((sy > 0 ? grid.bottom : grid.top) - from.y) / dy : 0,
    dz ? ((sz > 0 ? grid.near : grid.far) - from.z) / dz : 0,
  ) - 1e-9
  while (tMaxX < entry) { ix += sx; tMaxX += tDeltaX }
  while (tMaxY < entry) { iy += sy; tMaxY += tDeltaY }
  while (tMaxZ < entry) { iz += sz; tMaxZ += tDeltaZ }
  let cost = 0
  for (let steps = 0; steps < 512; steps++) {
    if (ix === ex && iy === ey && iz === ez) break
    if (!(ix === startX && iy === startY && iz === startZ)) {
      const x = ix - grid.minX, y = iy - grid.minY, z = iz - grid.minZ
      const chunk = grid.chunks[(x >> 5) + (z >> 5) * grid.width + (y >> 5) * grid.plane]
      if (chunk) {
        cost += chunk[(x & 31) + ((z & 31) << 5) + ((y & 31) << 10)]
        if (cost >= energyLimit) return cost
      }
    }
    const next = Math.min(tMaxX, tMaxY, tMaxZ)
    if (!Number.isFinite(next)) break
    if (tMaxX === next) { ix += sx; tMaxX += tDeltaX }
    if (tMaxY === next) { iy += sy; tMaxY += tDeltaY }
    if (tMaxZ === next) { iz += sz; tMaxZ += tDeltaZ }
  }
  return cost
}

function normalizeHit(impact, state) {
  if (impact.hit == null) return { hit: null, face: null }
  const hit = impact.hit
  if (typeof hit !== 'object') return { error: 'hit' }
  const owner = state.owners.get(hit.ownerId)
  if (!owner) return { error: 'owner' }
  let local = normalizeLocalCell(hit.localCell)
  if (!local) return { error: 'local-cell' }
  // Producers that report tile-local x/y/z plus the world tile a/b are
  // converted once at the owner grid boundary.
  if (hit.localCell && typeof hit.localCell === 'object' &&
      Number.isInteger(hit.localCell.a) && Number.isInteger(hit.localCell.b)) {
    local = {
      x: (hit.localCell.a - owner.col) * 32 + local.x - 16,
      y: local.y,
      z: (hit.localCell.b - owner.row) * 32 + local.z - 16,
    }
  }
  let key
  try { key = packStructureCell(local.x, local.y, local.z) } catch { return { error: 'local-cell' } }
  const cell = owner.blueprint.cells.get(key)
  if (!cell || owner.removed?.has(key)) return { error: 'cell' }
  let face = null
  if (hit.face != null) {
    face = normalizeStructureFace(hit.face)
    if (!face) return { error: 'face' }
  }
  return { hit: { owner, cell, key, localCell: local }, face }
}

function validateImpact(impact, state, seen) {
  if (!impact || typeof impact !== 'object') return { error: 'shape' }
  if (impact.role !== 'ranger') return { error: 'role' }
  if (impact.weapon !== 'explosive' && impact.weapon !== 'rocket') return { error: 'weapon' }
  if (!Number.isInteger(impact.tick) || impact.tick < 0) return { error: 'tick' }
  if (impact.projectileId == null || impact.shooterId == null) return { error: 'identity' }
  if (impact.runId != null && state.runId != null && impact.runId !== state.runId) return { error: 'run' }
  if (impact.layoutGeneration != null && impact.layoutGeneration !== state.layoutGeneration)
    return { error: 'generation' }
  if (seen.has(impact.projectileId)) return { error: 'duplicate' }
  const origin = impact.origin
  if (!origin || !Number.isFinite(origin.a) || !Number.isFinite(origin.b) || !Number.isFinite(origin.z))
    return { error: 'origin' }
  const direction = impact.direction
  if (!direction || !Number.isFinite(direction.a) || !Number.isFinite(direction.b) || !Number.isFinite(direction.z))
    return { error: 'direction' }
  if (!Number.isInteger(impact.radiusVoxels) || impact.radiusVoxels <= 0 ||
      impact.radiusVoxels > MAX_IMPACT_RADIUS) return { error: 'radius' }
  if (!Number.isInteger(impact.energy) || impact.energy <= 0 ||
      impact.energy > MAX_IMPACT_ENERGY) return { error: 'energy' }
  const hitInfo = normalizeHit(impact, state)
  if (hitInfo.error) return hitInfo
  return { impact, hitInfo }
}

function markChangedCell(state, owner, cell, dirtyTiles, dirtyOffsets) {
  const tileCol = owner.col + cell.tileDx, tileRow = owner.row + cell.tileDy
  const addTile = (col, row) => {
    if (col < 0 || col >= state.width || row < 0) return
    if (state.height != null && row >= state.height) return
    dirtyTiles.add(row * state.width + col)
  }
  addTile(tileCol, tileRow)
  const dxs = []
  const dys = []
  if (cell.localI === 0) dxs.push(-1)
  if (cell.localI === 31) dxs.push(1)
  if (cell.localJ === 0) dys.push(-1)
  if (cell.localJ === 31) dys.push(1)
  if (!dxs.length) dxs.push(0)
  if (!dys.length) dys.push(0)
  for (const dx of dxs) for (const dy of dys) {
    if (!dx && !dy) continue
    addTile(tileCol + dx, tileRow + dy)
    const offsetKey = (cell.tileDx + dx) + ',' + (cell.tileDy + dy)
    if (owner.blueprint.tiles.has(offsetKey)) dirtyOffsets.add(offsetKey)
  }
  dirtyOffsets.add(cell.tileDx + ',' + cell.tileDy)
}

function ensureRemoved(owner) {
  if (!owner.removed) owner.removed = new Set()
  if (!owner.removedByTile) owner.removedByTile = new Map()
  return owner.removed
}

function removeCell(owner, cell) {
  const removed = ensureRemoved(owner)
  removed.add(cell.key)
  owner.durability?.delete(cell.key)
  const tileKey = cell.tileDx + ',' + cell.tileDy
  let byTile = owner.removedByTile.get(tileKey)
  if (!byTile) owner.removedByTile.set(tileKey, byTile = new Set())
  byTile.add(cell.key)
}

function base64Encode(bytes) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let result = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1] ?? 0, c = bytes[i + 2] ?? 0
    result += abc[a >> 2] + abc[((a & 3) << 4) | (b >> 4)] +
      (i + 1 < bytes.length ? abc[((b & 15) << 2) | (c >> 6)] : '=') +
      (i + 2 < bytes.length ? abc[c & 63] : '=')
  }
  return result
}

function base64Decode(text) {
  if (typeof text !== 'string' || text.length % 4) throw Error('Invalid packed mask')
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const lookup = new Int16Array(128).fill(-1)
  for (let i = 0; i < abc.length; i++) lookup[abc.charCodeAt(i)] = i
  const bytes = []
  for (let i = 0; i < text.length; i += 4) {
    const a = lookup[text.charCodeAt(i)], b = lookup[text.charCodeAt(i + 1)]
    const c = text[i + 2] === '=' ? 0 : lookup[text.charCodeAt(i + 2)]
    const d = text[i + 3] === '=' ? 0 : lookup[text.charCodeAt(i + 3)]
    if (a < 0 || b < 0 || (text[i + 2] !== '=' && c < 0) || (text[i + 3] !== '=' && d < 0))
      throw Error('Invalid packed mask')
    bytes.push((a << 2) | (b >> 4))
    if (text[i + 2] !== '=') bytes.push(((b & 15) << 4) | (c >> 2))
    if (text[i + 3] !== '=') bytes.push(((c & 3) << 6) | d)
  }
  return Uint8Array.from(bytes)
}

function encodeRemoved(linear) {
  const runs = []
  for (let i = 0; i < linear.length; i++) {
    const start = linear[i]
    let length = 1
    while (i + 1 < linear.length && linear[i + 1] === start + length) { i++; length++ }
    runs.push(start, length)
  }
  const runJson = JSON.stringify(runs)
  // The packed mask JSON is fixed at 4096 bytes before base64. Choose runs for
  // sparse edits and the dense fallback when fragmentation would be larger.
  if (runs.length / 2 <= MAX_RUN_ENTRIES && runJson.length <= 5600) {
    return { runs }
  }
  const mask = new Uint8Array(4096)
  for (const value of linear) mask[value >> 3] |= 1 << (value & 7)
  return { mask: base64Encode(mask) }
}

function encodeOwnerEdits(owner) {
  const tombstone = (owner.removed?.size ?? 0) >= owner.blueprint.cells.size
  const record = {
    id: owner.id,
    revision: owner.revision,
    blueprint: { id: owner.blueprintId, revision: owner.blueprintVersion },
  }
  if (tombstone) {
    record.tombstone = true
    return record
  }
  const chunks = new Map()
  const chunkRecord = (key) => {
    let entry = chunks.get(key)
    if (!entry) {
      const coordinate = key.split(',').map(Number)
      entry = { coordinate, removed: [], durability: [] }
      chunks.set(key, entry)
    }
    return entry
  }
  if (owner.removed?.size) {
    for (const key of owner.removed) {
      const cell = owner.blueprint.cells.get(key)
      if (!cell) continue
      const entry = chunkRecord(structureChunkKey(...cell.chunk))
      entry.removed.push(cell.linear)
    }
  }
  if (owner.durability?.size) {
    for (const [key, remaining] of owner.durability) {
      if (owner.removed?.has(key)) continue
      const cell = owner.blueprint.cells.get(key)
      if (!cell) continue
      const entry = chunkRecord(structureChunkKey(...cell.chunk))
      entry.durability.push([cell.linear, remaining])
    }
  }
  const sorted = [...chunks.entries()].sort((a, b) => {
    const [adx, ady, al] = a[0].split(',').map(Number)
    const [bdx, bdy, bl] = b[0].split(',').map(Number)
    return adx - bdx || ady - bdy || al - bl
  })
  record.chunks = sorted.map(([, entry]) => {
    const out = { chunk: entry.coordinate }
    if (entry.removed.length) {
      const linear = [...new Set(entry.removed)].sort((a, b) => a - b)
      out.removed = encodeRemoved(linear)
    }
    if (entry.durability.length) {
      const seen = new Set()
      const pairs = []
      for (const [linear, remaining] of entry.durability) {
        if (seen.has(linear)) continue
        seen.add(linear)
        pairs.push(linear, remaining)
      }
      // Sort by linear index pairs without losing the value pairing.
      const rows = []
      for (let i = 0; i < pairs.length; i += 2) rows.push([pairs[i], pairs[i + 1]])
      rows.sort((a, b) => a[0] - b[0])
      out.durability = rows.flat()
    }
    return out
  })
  return record
}

export function encodeStructureEdits(state, options = {}) {
  const owners = (options.owners ?? [...state.owners.values()]
    .filter(owner => owner.removed?.size || owner.durability?.size || owner.remainingUnits !== owner.initialUnits)
    .sort((a, b) => String(a.id).localeCompare(String(b.id))))
  return {
    version: STRUCTURE_EDITS_VERSION,
    world: state.world ?? null,
    run: state.runId ?? null,
    generation: state.layoutGeneration ?? 0,
    revision: state.revision ?? 0,
    owners: owners.map(encodeOwnerEdits),
  }
}

export function serializeStructureEdits(state, options) {
  return JSON.stringify(encodeStructureEdits(state, options))
}

function resolveBlueprint(resolver, id, revision) {
  let blueprint
  if (typeof resolver === 'function') blueprint = resolver(id, revision)
  else if (resolver instanceof Map) blueprint = resolver.get(id)
  else if (resolver && typeof resolver === 'object') blueprint = resolver[id]
  if (!blueprint) throw Error('Structure edit blueprint missing: ' + id)
  if (String(blueprint.id) !== String(id)) throw Error('Structure edit blueprint mismatch: ' + id)
  if (String(blueprint.version) !== String(revision))
    throw Error('Structure edit blueprint revision mismatch for ' + id + ': ' + revision)
  return blueprint
}

export function decodeStructureEdits(payload, options = {}) {
  if (typeof payload === 'string') {
    if (payload.length > (options.maxPayloadChars ?? MAX_PAYLOAD_CHARS))
      throw Error('Structure edit payload exceeds limit')
    payload = JSON.parse(payload)
  }
  if (!payload || typeof payload !== 'object') throw Error('Invalid structure edit payload')
  if (payload.version !== STRUCTURE_EDITS_VERSION) throw Error('Unsupported structure edit version')
  if (!Array.isArray(payload.owners)) throw Error('Invalid structure edit owners')
  if (!Number.isInteger(payload.revision) || payload.revision < 0) throw Error('Invalid structure edit revision')
  if (options.world != null && payload.world !== options.world) throw Error('Structure edit world mismatch')
  if (options.runId != null && payload.run != null && payload.run !== options.runId)
    throw Error('Structure edit run mismatch')
  if (options.generation != null && payload.generation !== options.generation)
    throw Error('Structure edit generation mismatch')
  const maxCells = options.maxDecodedCells ?? MAX_DECODED_CELLS
  let decodedCells = 0
  const owners = new Map()
  for (const record of payload.owners) {
    if (!record || typeof record !== 'object' || record.id == null) throw Error('Invalid structure edit owner')
    if (owners.has(record.id)) throw Error('Duplicate structure edit owner: ' + record.id)
    if (!record.blueprint || record.blueprint.id == null || record.blueprint.revision == null)
      throw Error('Missing structure edit blueprint pin')
    const blueprint = resolveBlueprint(options.blueprints, record.blueprint.id, record.blueprint.revision)
    const revision = record.revision ?? payload.revision
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > payload.revision)
      throw Error('Invalid structure owner revision')
    const removed = new Set(), durability = new Map()
    if (record.tombstone) {
      if (record.tombstone !== true || record.chunks != null) throw Error('Invalid tombstone edit')
      decodedCells += blueprint.cells.size
      if (decodedCells > maxCells) throw Error('Structure edit decoded cell limit exceeded')
      for (const cell of blueprint.cells.values()) removed.add(cell.key)
      owners.set(record.id, { id: record.id, revision, blueprintId: blueprint.id, blueprintRevision: blueprint.version, removed, durability })
      continue
    }
    if (!Array.isArray(record.chunks)) throw Error('Invalid structure edit chunks')
    if (record.chunks.length > MAX_EDIT_CHUNKS) throw Error('Too many structure edit chunks')
    const seenChunks = new Set()
    for (const chunk of record.chunks) {
      if (!chunk || !Array.isArray(chunk.chunk) || chunk.chunk.length !== 3 ||
          !chunk.chunk.every(Number.isInteger)) throw Error('Invalid structure chunk')
      const key = structureChunkKey(...chunk.chunk)
      if (seenChunks.has(key)) throw Error('Duplicate structure chunk: ' + key)
      seenChunks.add(key)
      const blueprintChunk = blueprint.chunks.get(key)
      if (!blueprintChunk) throw Error('Structure chunk out of bounds: ' + key)
      const checkLinear = linear => {
        if (!Number.isInteger(linear) || linear < 0 || linear >= 32768) throw Error('Invalid structure cell index')
        if (!blueprintChunk.cells.has(linear)) throw Error('Structure cell out of bounds: ' + linear)
        return blueprintChunk.cells.get(linear)
      }
      if (chunk.removed != null) {
        if (typeof chunk.removed !== 'object' || Array.isArray(chunk.removed))
          throw Error('Invalid removed cells')
        if ((chunk.removed.runs == null) === (chunk.removed.mask == null))
          throw Error('Invalid removed cells')
        if (chunk.removed.runs != null) {
          const runs = chunk.removed.runs
          if (!Array.isArray(runs) || runs.length % 2 || runs.length / 2 > MAX_RUN_ENTRIES)
            throw Error('Invalid removed runs')
          let previous = -1
          for (let i = 0; i < runs.length; i += 2) {
            const start = runs[i], length = runs[i + 1]
            if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length <= 0 ||
                start + length > 32768 || start <= previous) throw Error('Invalid removed run')
            previous = start + length - 1
            for (let value = start; value < start + length; value++) {
              const cellKey = checkLinear(value)
              if (removed.has(cellKey)) throw Error('Duplicate removed cell')
              removed.add(cellKey)
              decodedCells++
              if (decodedCells > maxCells) throw Error('Structure edit decoded cell limit exceeded')
            }
          }
        } else {
          const bytes = base64Decode(chunk.removed.mask)
          if (bytes.length !== 4096) throw Error('Invalid packed mask length')
          for (let i = 0; i < 32768; i++) {
            if (!(bytes[i >> 3] & (1 << (i & 7)))) continue
            const cellKey = checkLinear(i)
            if (removed.has(cellKey)) throw Error('Duplicate removed cell')
            removed.add(cellKey)
            decodedCells++
            if (decodedCells > maxCells) throw Error('Structure edit decoded cell limit exceeded')
          }
        }
      }
      if (chunk.durability != null) {
        if (!Array.isArray(chunk.durability) || chunk.durability.length % 2)
          throw Error('Invalid durability field')
        let previous = -1
        for (let i = 0; i < chunk.durability.length; i += 2) {
          const linear = chunk.durability[i], remaining = chunk.durability[i + 1]
          if (!Number.isInteger(linear) || linear <= previous) throw Error('Unsorted durability cells')
          previous = linear
          const cellKey = checkLinear(linear)
          const cell = blueprint.cells.get(cellKey)
          if (!Number.isInteger(remaining) || remaining <= 0 || remaining >= cell.durability)
            throw Error('Invalid durability value')
          if (removed.has(cellKey) || durability.has(cellKey)) throw Error('Conflicting durability cell')
          durability.set(cellKey, remaining)
          decodedCells++
          if (decodedCells > maxCells) throw Error('Structure edit decoded cell limit exceeded')
        }
      }
    }
    owners.set(record.id, {
      id: record.id, revision, blueprintId: blueprint.id, blueprintRevision: blueprint.version,
      removed, durability,
    })
  }
  return {
    version: payload.version,
    world: payload.world ?? null,
    run: payload.run ?? null,
    generation: payload.generation ?? 0,
    revision: payload.revision,
    owners,
  }
}

export function restoreStructureEdits(state, payload, options = {}) {
  const decoded = decodeStructureEdits(payload, {
    ...options,
    world: options.world ?? state.world,
    runId: options.runId ?? state.runId,
    generation: options.generation ?? state.layoutGeneration,
  })
  const owners = new Map()
  for (const [id, record] of decoded.owners) {
    const owner = state.owners.get(id)
    if (!owner) throw Error('Structure edit owner missing from world: ' + id)
    if (String(owner.blueprintId) !== String(record.blueprintId))
      throw Error('Structure edit blueprint mismatch for ' + id)
    if (String(owner.blueprintVersion) !== String(record.blueprintRevision))
      throw Error('Structure edit blueprint revision mismatch for ' + id)
    owner.removed = record.removed.size ? new Set(record.removed) : null
    owner.durability = record.durability.size ? new Map(record.durability) : null
    owner.removedByTile = null
    if (owner.removed) {
      owner.removedByTile = new Map()
      for (const key of owner.removed) {
        const cell = owner.blueprint.cells.get(key)
        if (!cell) throw Error('Structure edit cell out of bounds: ' + key)
        const tileKey = cell.tileDx + ',' + cell.tileDy
        let byTile = owner.removedByTile.get(tileKey)
        if (!byTile) owner.removedByTile.set(tileKey, byTile = new Set())
        byTile.add(key)
      }
    }
    // Rebuild support and drop any cells a tampered save left unsupported.
    if (owner.removed) {
      const { mask, cells: cellList } = structuralSupportFlags(owner.blueprint, owner.removed)
      for (let i = 0; i < cellList.length; i++) {
        const cell = cellList[i]
        if (owner.removed.has(cell.key) || mask[i]) continue
        removeCell(owner, cell)
      }
    }
    recomputeStructureUnits(owner)
    owner.viewCache.clear()
    owner.revision = record.revision
    owners.set(id, owner)
  }
  state.revision = Math.max(state.revision, decoded.revision)
  return { ...decoded, owners }
}

// Apply one tick's impacts against the tick's starting solids. Damage is
// accumulated across impacts before any cell changes, so impact order and
// repeated hits in one batch are deterministic. The whole batch is rejected
// before edits if structural edits are not enabled.
export function applyImpactBatch(state, impacts, options = {}) {
  const list = Array.isArray(impacts) ? impacts : []
  if (!structureEditsEnabled(state.permission)) {
    return {
      permission: false,
      accepted: 0,
      ignored: list.length,
      rejected: [],
      changed: false,
      previousRevision: state.revision,
      revision: state.revision,
      dirtyTiles: [],
      edits: [],
      owners: [],
      events: [],
      tick: options.tick ?? null,
    }
  }
  if (options.runId != null && state.runId != null && options.runId !== state.runId) {
    return {
      permission: true, accepted: 0, ignored: list.length, rejected: [{ index: 0, reason: 'run' }],
      changed: false, previousRevision: state.revision, revision: state.revision,
      dirtyTiles: [], edits: [], owners: [], events: [], tick: options.tick ?? null,
    }
  }
  if (options.layoutGeneration != null && options.layoutGeneration !== state.layoutGeneration) {
    return {
      permission: true, accepted: 0, ignored: list.length, rejected: [{ index: 0, reason: 'generation' }],
      changed: false, previousRevision: state.revision, revision: state.revision,
      dirtyTiles: [], edits: [], owners: [], events: [], tick: options.tick ?? null,
    }
  }
  const rejected = []
  const accepted = []
  const seen = new Set()
  for (let index = 0; index < list.length; index++) {
    const checked = validateImpact(list[index], state, seen)
    if (checked.error) {
      rejected.push({ index, reason: checked.error })
      continue
    }
    seen.add(list[index].projectileId)
    accepted.push({ index, impact: list[index], hitInfo: checked.hitInfo })
  }
  if (!accepted.length) {
    return {
      permission: true,
      accepted: 0,
      ignored: 0,
      rejected,
      changed: false,
      previousRevision: state.revision,
      revision: state.revision,
      dirtyTiles: [],
      edits: [],
      owners: [],
      events: [],
      tick: options.tick ?? null,
    }
  }
  const damage = new Map()
  const addDamage = (owner, key, amount) => {
    let map = damage.get(owner.id)
    if (!map) damage.set(owner.id, map = new Map())
    map.set(key, (map.get(key) ?? 0) + amount)
  }
  let maxTick = options.tick ?? 0
  for (const entry of accepted) {
    const { impact, hitInfo } = entry
    maxTick = Math.max(maxTick, impact.tick)
    const radius = impact.radiusVoxels
    // Keep the nominal radius at the core and let edge noise pull most of the
    // outer damaged shell inward, with only a small outward tolerance.
    const shellGrowth = 1.05
    const scanRadius = radius * shellGrowth
    const maxRadiusSq = scanRadius * scanRadius
    const seed = mixSeed(impact.projectileId, impact.tick, impact.shooterId, impact.energy, 0x73747275)
    let origin = {
      x: (impact.origin.a + 0.5) * 32,
      y: impact.origin.z * 32,
      z: (impact.origin.b + 0.5) * 32,
    }
    if (hitInfo.hit) {
      const { owner, cell } = hitInfo.hit
      const gpos = cellGlobalPosition(owner, cell)
      origin = nearFaceCenter(origin, impact.direction, cell, gpos.x, gpos.y, gpos.z, hitInfo.face)
    }
    const minGx = Math.floor(origin.x - scanRadius - 0.5)
    const maxGx = Math.ceil(origin.x + scanRadius - 0.5)
    const minGy = Math.floor(origin.y - scanRadius - 0.5)
    const maxGy = Math.ceil(origin.y + scanRadius - 0.5)
    const minGz = Math.floor(origin.z - scanRadius - 0.5)
    const maxGz = Math.ceil(origin.z + scanRadius - 0.5)
    if ((maxGx - minGx + 1) * (maxGy - minGy + 1) * (maxGz - minGz + 1) > MAX_SCAN_CELLS) {
      rejected.push({ index: entry.index, reason: 'radius' })
      continue
    }
    const minCol = Math.floor(minGx / 32), maxCol = Math.floor(maxGx / 32)
    const minRow = Math.floor(minGz / 32), maxRow = Math.floor(maxGz / 32)
    const owners = new Set()
    for (let row = minRow; row <= maxRow; row++) for (let col = minCol; col <= maxCol; col++) {
      for (const owner of state.tileOwners.get(worldTileKey(col, row)) ?? []) owners.add(owner)
    }
    const grid = shieldGrid(minGx, minGy, minGz, maxGx, maxGy, maxGz)
    const targets = []
    for (const owner of owners) {
      for (const tile of owner.blueprint.tiles.values()) {
        const tileCol = owner.col + tile.dx, tileRow = owner.row + tile.dy
        if (tileCol < minCol || tileCol > maxCol || tileRow < minRow || tileRow > maxRow) continue
        for (const cell of tile.cells) {
          const gx = tileCol * 32 + cell.localI, gy = owner.baseY + cell.y, gz = tileRow * 32 + cell.localJ
          if (gx < minGx || gx > maxGx || gy < minGy || gy > maxGy || gz < minGz || gz > maxGz ||
              owner.removed?.has(cell.key)) continue
          addShield(grid, gx, gy, gz, (owner.durability?.get(cell.key) ?? cell.durability) + cell.armor)
          const dx = gx + 0.5 - origin.x, dy = gy + 0.5 - origin.y, dz = gz + 0.5 - origin.z
          const distSq = dx * dx + dy * dy + dz * dz
          if (distSq > maxRadiusSq) continue
          const frac = Math.sqrt(distSq) / radius
          const lump = valueNoise3(seed, dx / 9 + 0.41, dy / 9 + 1.73, dz / 9 - 0.57) * 2 - 1
          const rim = Math.min(shellGrowth, 1 + (0.94 + 0.08 * lump - 1) * Math.min(1, frac))
          if (frac >= rim) continue
          const shaped = frac / rim
          const depthNoise = valueNoise3(seed ^ 0x2545f491,
            dx / 5.5 - 2.1, dy / 5.5 + 0.9, dz / 5.5 + 3.3) * 2 - 1
          const falloff = Math.floor(impact.energy * (1 - shaped * shaped) *
            (1 + 0.16 * depthNoise * shaped))
          if (falloff > cell.armor) targets.push({ owner, cell, falloff, x: gx + 0.5, y: gy + 0.5, z: gz + 0.5 })
        }
      }
    }
    for (const target of targets) {
      const { cell, owner, falloff } = target
      const energy = falloff - cell.armor
      const net = energy - shieldCost(grid, origin, target, energy)
      if (net <= 0) continue
      const amount = Math.floor((net * cell.vulnerability + 500) / 1000)
      if (amount > 0) addDamage(owner, cell.key, amount)
    }
  }
  if (!damage.size) {
    return {
      permission: true,
      accepted: accepted.length,
      ignored: 0,
      rejected,
      changed: false,
      previousRevision: state.revision,
      revision: state.revision,
      dirtyTiles: [],
      edits: [],
      owners: [],
      events: [],
      tick: maxTick,
    }
  }
  const previousRevision = state.revision
  const dirtyTiles = new Set()
  const ownerResults = []
  const pending = []
  const ownerIds = [...damage.keys()].sort((a, b) => String(a).localeCompare(String(b)))
  for (const ownerId of ownerIds) {
    const owner = state.owners.get(ownerId)
    const cellDamage = damage.get(ownerId)
    const dirtyOffsets = new Set()
    const destroyed = []
    const cracked = []
    const detached = []
    for (const key of [...cellDamage.keys()].sort((a, b) => a - b)) {
      const cell = owner.blueprint.cells.get(key)
      if (!cell) continue
      const oldRemaining = owner.durability?.get(key) ?? cell.durability
      const amount = cellDamage.get(key)
      if (!(amount > 0)) continue
      if (amount >= oldRemaining) {
        removeCell(owner, cell)
        owner.remainingUnits = Math.max(0, owner.remainingUnits - cell.weight * oldRemaining)
        destroyed.push(cell)
        markChangedCell(state, owner, cell, dirtyTiles, dirtyOffsets)
      } else {
        if (!owner.durability) owner.durability = new Map()
        owner.durability.set(key, oldRemaining - amount)
        owner.remainingUnits = Math.max(0, owner.remainingUnits - cell.weight * amount)
        cracked.push({ cell, remaining: oldRemaining - amount })
        markChangedCell(state, owner, cell, dirtyTiles, dirtyOffsets)
      }
    }
    if (destroyed.length || (owner.removed?.size && !owner._supported)) {
      const { mask, cells: cellList } = structuralSupportFlags(owner.blueprint, owner.removed)
      const dropped = []
      for (let i = 0; i < cellList.length; i++) {
        const cell = cellList[i]
        if (owner.removed.has(cell.key)) continue
        if (!mask[i]) dropped.push(cell)
      }
      dropped.sort((a, b) => a.key - b.key)
      for (const cell of dropped) {
        const remaining = owner.durability?.get(cell.key) ?? cell.durability
        removeCell(owner, cell)
        owner.remainingUnits = Math.max(0, owner.remainingUnits - cell.weight * remaining)
        detached.push(cell)
        markChangedCell(state, owner, cell, dirtyTiles, dirtyOffsets)
      }
      owner._supported = true
    }
    const changed = destroyed.length > 0 || cracked.length > 0 || detached.length > 0
    if (!changed) continue
    owner.revision = previousRevision + 1
    for (const offsetKey of dirtyOffsets) owner.viewCache.delete(offsetKey)
    pending.push({ owner, destroyed, cracked, detached })
  }
  if (!pending.length) {
    return {
      permission: true,
      accepted: accepted.length,
      ignored: 0,
      rejected,
      changed: false,
      previousRevision,
      revision: state.revision,
      dirtyTiles: [],
      edits: [],
      owners: [],
      events: [],
      tick: maxTick,
    }
  }
  state.revision = previousRevision + 1
  for (const entry of pending) entry.owner.revision = state.revision
  const events = []
  const edits = []
  let eventCount = 0
  for (const { owner, destroyed, cracked, detached } of pending) {
    const health = structureHealth(owner)
    const summary = {
      id: owner.id,
      revision: owner.revision,
      health,
      changed: destroyed.length + cracked.length + detached.length,
      destroyed: destroyed.length,
      cracked: cracked.length,
      detached: detached.length,
      tombstone: (owner.removed?.size ?? 0) >= owner.blueprint.cells.size,
    }
    ownerResults.push(summary)
    edits.push(encodeOwnerEdits(owner))
    eventCount += destroyed.length + cracked.length + (detached.length ? 1 : 0)
    if (detached.length && events.length < MAX_EVENTS) {
      events.push({
        type: 'collapse', tick: maxTick, ownerId: owner.id, count: detached.length,
        cells: detached.slice(0, 8).map(cell => ({ x: cell.x, y: cell.y, z: cell.z })),
      })
    }
    // Damage keys were sorted before application. Stop allocating
    // cosmetic events as soon as the batch is full.
    for (const cell of destroyed) {
      if (events.length === MAX_EVENTS) break
      events.push({
        type: 'destroy', tick: maxTick, ownerId: owner.id, cell: { x: cell.x, y: cell.y, z: cell.z },
        material: cell.material, color: cell.color,
      })
    }
    for (const entry of cracked) {
      if (events.length === MAX_EVENTS) break
      events.push({
        type: 'crack', tick: maxTick, ownerId: owner.id, cell: { x: entry.cell.x, y: entry.cell.y, z: entry.cell.z },
        material: entry.cell.material, remaining: entry.remaining,
      })
    }
  }
  return {
    permission: true,
    accepted: accepted.length,
    ignored: 0,
    rejected,
    changed: true,
    previousRevision,
    revision: state.revision,
    dirtyTiles: [...dirtyTiles].sort((a, b) => a - b),
    edits,
    owners: ownerResults,
    events,
    eventsTruncated: eventCount > MAX_EVENTS,
    tick: maxTick,
  }
}
