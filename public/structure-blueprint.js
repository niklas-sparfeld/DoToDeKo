// Immutable rigid blueprints. Box emitters in voxel-models, cover-models and
// land-models carry material metadata on the optional ninth argument. Colors
// are visual shading only. Overlapping boxes resolve by declared priority,
// then stable emission order (later boxes win ties).
import { materialFor, normalizeStructureColor, STRUCTURE_META } from './structure-material.js'
import { tower, gate, landmarkModel, barricadeModel } from './voxel-models.js'
import { campObjects, yardObjects } from './cover-models.js'
import { treeModel } from './land-models.js'
import { tiltedBox } from './voxel-grid.js'

export const MAX_BLUEPRINT_CELLS = 500000
export const CELL_CHUNK = 32

export function packStructureCell(x, y, z) {
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) ||
      x < -512 || x > 511 || z < -512 || z > 511 || y < 0 || y > 4095) {
    throw Error('Structure cell out of bounds: ' + [x, y, z].join(','))
  }
  return (((x + 512) | ((z + 512) << 10) | ((y & 0xfff) << 20)) >>> 0)
}

export function unpackStructureCell(key) {
  const value = key >>> 0
  return {
    x: (value & 0x3ff) - 512,
    y: (value >>> 20) & 0xfff,
    z: ((value >>> 10) & 0x3ff) - 512,
  }
}

export const structureChunkKey = (dx, dy, layer) => dx + ',' + dy + ',' + layer

export function cellChunkCoord(cell) {
  return [cell.tileDx, cell.tileDy, cell.y >> 5]
}

export function cellChunkLinear(cell) {
  const i = cell.x - cell.tileDx * 32 + 16
  const j = cell.z - cell.tileDy * 32 + 16
  const k = cell.y & 31
  return k * 1024 + j * 32 + i
}

function positiveInt(value, name) {
  if (!Number.isInteger(value) || value <= 0) throw Error(name + ' must be a positive integer')
  return value
}

function nonNegativeInt(value, name) {
  if (!Number.isInteger(value) || value < 0) throw Error(name + ' must be a nonnegative integer')
  return value
}

function normalizeBoxMeta(meta, defaults) {
  const raw = meta && typeof meta === 'object' ? meta : {}
  const material = raw.material ?? defaults.material ?? 'stone'
  const props = materialFor(material)
  const role = raw.role ?? defaults.role ?? (material === 'foliage' ? 'foliage' : 'structure')
  if (role !== 'structure' && role !== 'foliage' && role !== 'trim')
    throw Error('Unknown structure role: ' + String(role))
  return {
    material,
    role,
    durability: positiveInt(raw.durability ?? defaults.durability ?? props.durability, 'durability'),
    weight: nonNegativeInt(raw.weight ?? defaults.weight ?? props.weight, 'weight'),
    armor: nonNegativeInt(raw.armor ?? defaults.armor ?? props.armor, 'armor'),
    vulnerability: positiveInt(raw.vulnerability ?? defaults.vulnerability ?? props.vulnerability, 'vulnerability'),
    priority: Number.isFinite(raw.priority) ? raw.priority
      : Number.isFinite(defaults.priority) ? defaults.priority : 0,
    anchor: raw.anchor ?? defaults.anchor ?? false,
    floating: !!(raw.floating ?? defaults.floating),
    parent: raw.parent ?? defaults.parent ?? null,
  }
}

function bakeBoxes({ id, version = 1, boxes, defaults = {}, groundY = 0, maxCells = MAX_BLUEPRINT_CELLS, maxHp = 100 }) {
  const tiles = new Map()
  const cells = new Map()
  const chunks = new Map()
  let emission = 0
  for (const args of boxes) {
    const [x, y, z, w, h, d, color, shade, meta] = args
    if (!(h > 0) || !(w > 0) || !(d > 0)) continue
    const info = normalizeBoxMeta(meta, defaults)
    const normalizedColor = normalizeStructureColor(color ?? '#888888')
    const left = Math.floor(16 + x - w / 2), right = Math.ceil(16 + x + w / 2)
    const near = Math.floor(16 + z - d / 2), far = Math.ceil(16 + z + d / 2)
    const bottom = Math.floor(y), top = Math.ceil(y + h)
    const order = emission++
    for (let wy = bottom; wy < top; wy++) {
      for (let wz = near; wz < far; wz++) {
        for (let wx = left; wx < right; wx++) {
          const vx = wx - 16, vz = wz - 16, vy = wy
          if (vy < 0 || vy > 4095) throw Error('Blueprint vertical cell out of bounds: ' + vy)
          const key = packStructureCell(vx, vy, vz)
          const existing = cells.get(key)
          if (existing && (info.priority < existing.priority ||
              (info.priority === existing.priority && order <= existing.emission))) continue
          const tileDx = Math.floor(wx / 32), tileDy = Math.floor(wz / 32)
          const localI = wx - tileDx * 32, localJ = wz - tileDy * 32
          const tileKey = tileDx + ',' + tileDy
          let tile = tiles.get(tileKey)
          if (!tile) tiles.set(tileKey, tile = { dx: tileDx, dy: tileDy, layers: [], cells: new Map() })
          const layerIndex = vy >> 5
          const layer = tile.layers[layerIndex] ??= new Uint32Array(1024)
          layer[localJ * 32 + localI] |= 1 << (vy & 31)
          const layerKey = vy * 1024 + localJ * 32 + localI
          tile.cells.set(layerKey, key)
          const anchor = info.anchor === true || (info.anchor === 'base' && wy === bottom) ||
            (info.role === 'structure' && groundY != null && vy === groundY)
          const cell = {
            key, x: vx, y: vy, z: vz,
            tileDx, tileDy, localI, localJ,
            material: info.material,
            role: info.role,
            durability: info.durability,
            weight: info.weight,
            armor: info.armor,
            vulnerability: info.vulnerability,
            color: normalizedColor,
            shade: shade === undefined ? 1 : shade,
            priority: info.priority,
            emission: order,
            anchor,
            floating: info.floating,
            parent: info.parent,
            chunk: [tileDx, tileDy, layerIndex],
            linear: (vy & 31) * 1024 + localJ * 32 + localI,
          }
          cells.set(key, cell)
          const ckey = structureChunkKey(...cell.chunk)
          let chunk = chunks.get(ckey)
          if (!chunk) chunks.set(ckey, chunk = { key: ckey, coord: cell.chunk, cells: new Map(), count: 0 })
          if (!chunk.cells.has(cell.linear)) chunk.count++
          chunk.cells.set(cell.linear, key)
        }
      }
    }
  }
  if (cells.size > maxCells) throw Error('Blueprint exceeds cell bound: ' + cells.size + ' > ' + maxCells)
  // Rebuild tiles occupancy from the winning cells so priority resolution can
  // never leave a stale bit behind.
  for (const tile of tiles.values()) {
    for (let k = 0; k < tile.layers.length; k++) tile.layers[k]?.fill(0)
    tile.cells.clear()
  }
  for (const cell of cells.values()) {
    const tile = tiles.get(cell.tileDx + ',' + cell.tileDy)
    const layerIndex = cell.y >> 5
    const layer = tile.layers[layerIndex] ??= new Uint32Array(1024)
    layer[cell.localJ * 32 + cell.localI] |= 1 << (cell.y & 31)
    tile.cells.set(cell.y * 1024 + cell.localJ * 32 + cell.localI, cell.key)
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity
  let initialUnits = 0
  for (const cell of cells.values()) {
    minX = Math.min(minX, cell.x); maxX = Math.max(maxX, cell.x + 1)
    minY = Math.min(minY, cell.y); maxY = Math.max(maxY, cell.y + 1)
    minZ = Math.min(minZ, cell.z); maxZ = Math.max(maxZ, cell.z + 1)
    initialUnits += cell.weight * cell.durability
  }
  const blueprint = {
    id: id ?? 'structure',
    version,
    tiles,
    chunks,
    cells,
    bounds: cells.size ? { minX, maxX, minY, maxY, minZ, maxZ } : null,
    initialUnits,
    maxHp,
    anchorKeys: [...cells.values()].filter(c => c.anchor && c.role === 'structure').map(c => c.key).sort((a, b) => a - b),
  }
  blueprint.validation = validateBlueprint(blueprint)
  return blueprint
}

export function bakeBlueprint({ id, version = 1, build, boxes, defaults = {}, groundY = 0, maxCells, maxHp, validate = true } = {}) {
  let emitted = boxes
  if (!emitted) {
    emitted = []
    const emit = (...args) => {
      emitted.push(args)
      return emitted.length
    }
    build(emit)
  }
  const blueprint = bakeBoxes({ id, version, boxes: emitted, defaults, groundY, maxCells, maxHp })
  if (validate && !blueprint.validation.ok) {
    const issue = blueprint.validation.errors[0]
    throw Error('Blueprint validation failed for ' + blueprint.id + ': ' + issue.type + ' (' + issue.count + ')')
  }
  return blueprint
}

// Immutable per-blueprint support graph built lazily and shared across owners.
const supportGraphs = new WeakMap()
function supportGraph(blueprint) {
  let graph = supportGraphs.get(blueprint)
  if (graph) return graph
  const cells = blueprint.cells
  const n = cells.size
  const indexByKey = new Map()
  const keys = new Uint32Array(n)
  const cellList = new Array(n)
  const structural = new Uint8Array(n)
  const floating = new Uint8Array(n)
  let i = 0
  for (const cell of cells.values()) {
    indexByKey.set(cell.key, i)
    keys[i] = cell.key
    cellList[i] = cell
    structural[i] = cell.role === 'structure' ? 1 : 0
    floating[i] = cell.floating ? 1 : 0
    i++
  }
  const neighbors = new Int32Array(n * 6).fill(-1)
  const offsets = [1, -1, 1024, -1024, 1048576, -1048576]
  for (let idx = 0; idx < n; idx++) {
    const key = keys[idx]
    const xb = key & 1023, zb = (key >>> 10) & 1023, yb = key >>> 20
    for (let d = 0; d < 6; d++) {
      if (d === 0 && xb === 1023) continue
      if (d === 1 && xb === 0) continue
      if (d === 2 && zb === 1023) continue
      if (d === 3 && zb === 0) continue
      if (d === 4 && yb === 4095) continue
      if (d === 5 && yb === 0) continue
      const next = indexByKey.get((key + offsets[d]) >>> 0)
      if (next !== undefined) neighbors[idx * 6 + d] = next
    }
  }
  const anchorIndices = new Int32Array(blueprint.anchorKeys.length)
  for (let a = 0; a < blueprint.anchorKeys.length; a++) {
    const idx = indexByKey.get(blueprint.anchorKeys[a])
    anchorIndices[a] = idx === undefined ? -1 : idx
  }
  graph = {
    n, keys, cellList, keyIndex: indexByKey, structural, floating, neighbors, anchorIndices,
    mask: new Uint8Array(n), removedMask: new Uint8Array(n),
    structuralQueue: new Int32Array(n), nonQueue: new Int32Array(n),
  }
  supportGraphs.set(blueprint, graph)
  return graph
}

// Returns a per-cell reachability mask and the stable cell list it indexes.
// Structural cells carry load across all tiles. Leaves and trim follow
// attached structure but cannot hold it up. Floating ornaments stay cosmetic.
export function structuralSupportFlags(blueprint, removed) {
  const graph = supportGraph(blueprint)
  const { n, keys, cellList, structural, floating, neighbors, anchorIndices, mask, removedMask, structuralQueue, nonQueue } = graph
  mask.fill(0)
  removedMask.fill(0)
  if (removed?.size) {
    for (const key of removed) {
      const index = graphIndex(graph, key)
      if (index >= 0) removedMask[index] = 1
    }
  }
  let head = 0, tail = 0
  for (let a = 0; a < anchorIndices.length; a++) {
    const idx = anchorIndices[a]
    if (idx < 0 || !structural[idx] || removedMask[idx] || mask[idx]) continue
    mask[idx] = 1
    structuralQueue[tail++] = idx
  }
  while (head < tail) {
    const idx = structuralQueue[head++]
    const base = idx * 6
    for (let d = 0; d < 6; d++) {
      const next = neighbors[base + d]
      if (next < 0 || !structural[next] || removedMask[next] || mask[next]) continue
      mask[next] = 1
      structuralQueue[tail++] = next
    }
  }
  let nonHead = 0, nonTail = 0
  const addNon = idx => {
    if (idx < 0 || structural[idx] || removedMask[idx] || mask[idx]) return
    mask[idx] = 1
    nonQueue[nonTail++] = idx
  }
  for (let s = 0; s < tail; s++) {
    const base = structuralQueue[s] * 6
    for (let d = 0; d < 6; d++) addNon(neighbors[base + d])
  }
  while (nonHead < nonTail) {
    const base = nonQueue[nonHead++] * 6
    for (let d = 0; d < 6; d++) addNon(neighbors[base + d])
  }
  for (let idx = 0; idx < n; idx++) if (floating[idx] && !removedMask[idx]) mask[idx] = 1
  return { mask, cells: cellList, keys }
}

function graphIndex(graph, key) {
  // The graph stores keys in insertion order; a small linear fallback is never
  // used because the blueprint map is authoritative.
  return graph.keyIndex?.get(key) ?? -1
}

export function structuralSupport(blueprint, removed) {
  const { mask, keys } = structuralSupportFlags(blueprint, removed)
  const reachable = new Set()
  for (let i = 0; i < mask.length; i++) if (mask[i]) reachable.add(keys[i])
  return reachable
}

export function validateBlueprint(blueprint) {
  const errors = [], warnings = []
  let interior = 0
  const structural = []
  for (const cell of blueprint.cells.values()) {
    if (!/^#[0-9a-f]{6}$/.test(cell.color ?? '')) {
      errors.push({ type: 'invalid-color', count: 1, cells: [cell.key] })
      break
    }
    if (cell.role === 'structure') structural.push(cell)
  }
  for (const cell of blueprint.cells.values()) {
    let enclosed = true
    for (const [dx, dy, dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
      const x = cell.x + dx, y = cell.y + dy, z = cell.z + dz
      if (x < -512 || x > 511 || y < 0 || y > 4095 || z < -512 || z > 511 ||
          !blueprint.cells.has(packStructureCell(x, y, z))) {
        enclosed = false
        break
      }
    }
    if (enclosed) interior++
  }
  if (blueprint.initialUnits <= 0) errors.push({ type: 'invalid-units', count: 1 })
  if (structural.length) {
    const { mask, cells: cellList } = structuralSupportFlags(blueprint, null)
    const missing = []
    for (let i = 0; i < cellList.length; i++) {
      const cell = cellList[i]
      if (cell.floating) continue
      if (!mask[i]) missing.push(cell.key)
    }
    const anchors = structural.filter(c => c.anchor)
    if (!anchors.length) errors.push({ type: 'missing-anchor', count: structural.length })
    if (missing.length) {
      const unsupportedStructural = missing.filter(key => blueprint.cells.get(key).role === 'structure').length
      errors.push({
        type: unsupportedStructural ? 'unsupported-island' : 'detached-trim',
        count: missing.length,
        cells: missing.slice(0, 8),
      })
    }
  } else if ([...blueprint.cells.values()].some(c => !c.floating)) {
    errors.push({ type: 'missing-anchor', count: blueprint.cells.size })
  }
  return { ok: errors.length === 0, errors, warnings, interior }
}

export function bakeBoxList(args) {
  return bakeBlueprint({ ...args, boxes: args.boxes })
}

export function collectBoxes(build) {
  const boxes = []
  build((...args) => { boxes.push(args); return boxes.length })
  return boxes
}

export function bakeTowerBlueprint(model, level, branch = null, options = {}) {
  const scale = options.scale ?? 1
  const id = options.id ?? ('tower:' + (model.structure ?? 'tower') + ':' + level + ':' + (branch ?? ''))
  return bakeBlueprint({
    id,
    version: options.version ?? 1,
    defaults: options.defaults ?? STRUCTURE_META.stone,
    groundY: options.groundY ?? 0,
    validate: options.validate !== false,
    build: emit => tower((x, y, z, w, h, d, color, shade, meta) =>
      emit(x, y * scale, z, w, h * scale, d, color, shade, meta), model, level, branch),
  })
}

export function bakeLandmarkBlueprint(structure, color = '#3efae5', options = {}) {
  const id = options.id ?? ('landmark:' + structure)
  return bakeBlueprint({
    id,
    version: options.version ?? 1,
    defaults: options.defaults ?? STRUCTURE_META.stone,
    groundY: options.groundY ?? 0,
    validate: options.validate !== false,
    build: emit => landmarkModel(emit, structure === 'Nexus', color),
  })
}

export function bakeBarricadeBlueprint(height, lift = 1, options = {}) {
  const id = options.id ?? ('barricade:' + height + ':' + lift)
  return bakeBlueprint({
    id,
    version: options.version ?? 1,
    defaults: options.defaults ?? STRUCTURE_META.timber,
    groundY: options.groundY ?? 1,
    build: emit => barricadeModel((color, y, z, w, h, d, angle = 0, meta) =>
      tiltedBox((x, yy, zz, ww, hh, dd, col) =>
        emit(x, yy, zz, ww, hh, dd, col, undefined, meta),
      color, y * 32, z * 32, w * 32, h * 32, d * 32, angle), height, lift),
  })
}

export function bakeGateBlueprint(keep, options = {}) {
  const id = options.id ?? ('gate:' + (keep ? 'keep' : 'portal'))
  return bakeBlueprint({
    id,
    version: options.version ?? 1,
    defaults: options.defaults ?? STRUCTURE_META.stone,
    groundY: options.groundY ?? 0,
    validate: options.validate !== false,
    build: emit => gate(emit, keep),
  })
}

export function bakeTreeBlueprint(map, id, footprint = [], options = {}) {
  const blueprintId = options.id ?? ('tree:' + map.seed + ':' + map.depth + ':' + id)
  return bakeBlueprint({
    id: blueprintId,
    version: options.version ?? 1,
    defaults: options.defaults ?? STRUCTURE_META.timber,
    groundY: options.groundY ?? 0,
    validate: options.validate !== false,
    build: emit => treeModel(map, id, footprint, emit),
  })
}

export function bakeCoverBlueprints(width, options = {}) {
  const objects = options.yard ? yardObjects() : campObjects(width, !!options.gateSide)
  const prefix = options.prefix ?? (options.yard ? 'yard' : 'camp')
  return objects.map(object => {
    // Cover objects are emitted in whole-map tile coordinates. Rebase each
    // addressable object on its own anchor tile and convert tiles to voxels.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
    for (const [x, , z, w, , d] of object.boxes) {
      minX = Math.min(minX, x - w / 2)
      maxX = Math.max(maxX, x + w / 2)
      minZ = Math.min(minZ, z - d / 2)
      maxZ = Math.max(maxZ, z + d / 2)
    }
    const col = Math.round((minX + maxX) / 2)
    const row = Math.round((minZ + maxZ) / 2)
    const boxes = object.boxes.map(([x, y, z, w, h, d, color, shade, meta]) =>
      [(x - col) * 32, y * 32, (z - row) * 32, w * 32, h * 32, d * 32, color, shade, meta])
    const id = prefix + ':' + object.id
    return {
      id,
      kind: object.kind,
      col,
      row,
      blueprint: bakeBlueprint({
        id,
        version: options.version ?? 1,
        boxes,
        defaults: options.defaults ?? STRUCTURE_META.timber,
        groundY: options.groundY ?? 0,
        validate: options.validate !== false,
      }),
    }
  })
}
