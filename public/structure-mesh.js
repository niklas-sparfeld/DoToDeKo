// Render-side mesh builder for damaged structural chunks. Geometry is derived
// from the same authoritative voxel occupancy as collision. Faces are merged
// into coplanar runs of equal finish; cut faces expose fresh inner material and
// damaged faces are tinted/cracked. Flames and embers are short-lived cosmetic
// data returned alongside the mesh and are never persisted.
import * as T from './vendor/three.module.min.js'
import { STRUCTURE_MATERIALS, parseStructureColor } from './structure-material.js'
import { packStructureCell, structureChunkKey } from './structure-blueprint.js'

export const MAX_CHUNK_FLAMES = 16
export const MAX_CHUNK_CRACKS = 128
const DEFAULT_LIT = new T.MeshLambertMaterial({ vertexColors: true })

const FACES = [
  { axis: 0, sign: 1, normal: [1, 0, 0], name: '+x' },
  { axis: 0, sign: -1, normal: [-1, 0, 0], name: '-x' },
  { axis: 1, sign: 1, normal: [0, 1, 0], name: '+y' },
  { axis: 1, sign: -1, normal: [0, -1, 0], name: '-y' },
  { axis: 2, sign: 1, normal: [0, 0, 1], name: '+z' },
  { axis: 2, sign: -1, normal: [0, 0, -1], name: '-z' },
]

function colorTuple(color) {
  const parsed = parseStructureColor(color)
  return parsed ? [parsed.r, parsed.g, parsed.b] : [128, 128, 128]
}

function faceBrightness(normal) {
  if (normal[1] > 0) return 1
  if (normal[1] < 0) return 0.7
  if (normal[0] !== 0) return 0.84
  return 0.76
}

function hashCell(cell, dir) {
  let h = (cell.x * 73856093) ^ (cell.y * 19349663) ^ (cell.z * 83492791) ^ (dir * 2654435761)
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >>> 15
  return h >>> 0
}

function finishFor(cell, remaining, cut, face, detail) {
  const material = STRUCTURE_MATERIALS[cell.material] ?? STRUCTURE_MATERIALS.stone
  const source = cut ? material.innerColor : cell.color
  const base = colorTuple(source)
  const inner = colorTuple(material.innerColor)
  const damage = cell.durability > 0 ? Math.max(0, Math.min(1, (cell.durability - remaining) / cell.durability)) : 0
  const bucket = cut ? 0 : damage <= 0 ? 0 : Math.min(4, Math.ceil(damage * 4))
  const shade = (typeof cell.shade === 'number' ? cell.shade : 1) * faceBrightness(face.normal)
  let [r, g, b] = base
  if (!cut && bucket) {
    const mix = Math.min(0.38, damage * 0.35)
    const tint = 1 - 0.12 * (bucket / 4)
    r = (r * (1 - mix) + inner[0] * mix) * tint
    g = (g * (1 - mix) + inner[1] * mix) * tint
    b = (b * (1 - mix) + inner[2] * mix) * tint
  }
  r = Math.round(Math.max(0, Math.min(255, r * shade)))
  g = Math.round(Math.max(0, Math.min(255, g * shade)))
  b = Math.round(Math.max(0, Math.min(255, b * shade)))
  return {
    key: (cut ? 'cut:' : 'outer:') + bucket + ':' + r + ',' + g + ',' + b,
    r: r / 255, g: g / 255, b: b / 255,
    damage,
  }
}

function cellKeyAt(blueprint, x, y, z) {
  if (x < -512 || x > 511 || y < 0 || y > 4095 || z < -512 || z > 511) return null
  return packStructureCell(x, y, z)
}

function pushQuad(out, face, slice, u0, u1, v0, v1, color, eps = 0) {
  const n = face.normal
  const ax = face.axis
  const offset = eps * n[ax]
  let p
  if (ax === 0) {
    const x = (slice + offset) / 32
    const ya = v0 / 32, yb = v1 / 32, za = u0 / 32, zb = u1 / 32
    p = face.sign > 0
      ? [[x, ya, za], [x, yb, za], [x, yb, zb], [x, ya, zb]]
      : [[x, ya, zb], [x, yb, zb], [x, yb, za], [x, ya, za]]
  } else if (ax === 1) {
    const y = (slice + offset) / 32
    const xa = u0 / 32, xb = u1 / 32, za = v0 / 32, zb = v1 / 32
    p = face.sign > 0
      ? [[xa, y, za], [xa, y, zb], [xb, y, zb], [xb, y, za]]
      : [[xa, y, za], [xb, y, za], [xb, y, zb], [xa, y, zb]]
  } else {
    const z = (slice + offset) / 32
    const xa = u0 / 32, xb = u1 / 32, ya = v0 / 32, yb = v1 / 32
    p = face.sign > 0
      ? [[xb, ya, z], [xb, yb, z], [xa, yb, z], [xa, ya, z]]
      : [[xa, ya, z], [xa, yb, z], [xb, yb, z], [xb, ya, z]]
  }
  const start = out.positions.length / 3
  for (const vertex of p) {
    out.positions.push(vertex[0], vertex[1], vertex[2])
    out.normals.push(n[0], n[1], n[2])
    out.colors.push(color.r, color.g, color.b)
  }
  out.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  out.quads++
}

function mergeRects(cells) {
  const remaining = new Map()
  for (const entry of cells) remaining.set(entry.u + ',' + entry.v, entry)
  const keys = [...cells].sort((a, b) => a.u - b.u || a.v - b.v)
  const rects = []
  for (const seed of keys) {
    const sk = seed.u + ',' + seed.v
    if (!remaining.has(sk)) continue
    const v0 = seed.v
    let u1 = seed.u + 1
    while (remaining.has(u1 + ',' + v0)) u1++
    let v1 = v0 + 1
    extend: while (true) {
      for (let u = seed.u; u < u1; u++) {
        if (!remaining.has(u + ',' + v1)) break extend
      }
      v1++
    }
    for (let v = v0; v < v1; v++) for (let u = seed.u; u < u1; u++) remaining.delete(u + ',' + v)
    rects.push({ u0: seed.u, u1, v0, v1 })
  }
  return rects
}

// Wire patches retain unchanged chunk records. Removal also exposes cut
// faces on the six adjacent chunks, including across vertical seams.
export function changedStructureChunks(blueprint, before, after) {
  if (before?.tombstone || after?.tombstone) return [...blueprint.chunks.keys()]
  const dirty = new Set()
  const previous = new Map((before?.chunks ?? []).map(c => [c.chunk.join(','), c]))
  function mark([x, z, y]) {
    for (const [dx, dz, dy] of [[0,0,0], [1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]]) {
      const key = structureChunkKey(x + dx, z + dz, y + dy)
      if (blueprint.chunks.has(key)) dirty.add(key)
    }
  }
  for (const record of after?.chunks ?? []) {
    const key = record.chunk.join(',')
    if (previous.get(key) !== record) mark(record.chunk)
    previous.delete(key)
  }
  for (const record of previous.values()) mark(record.chunk)
  return [...dirty]
}

export function buildStructureChunkMesh(owner, chunk, options = {}) {
  const blueprint = owner.blueprint
  const key = Array.isArray(chunk) ? structureChunkKey(...chunk) : String(chunk)
  const chunkData = blueprint.chunks.get(key)
  const out = { positions: [], normals: [], colors: [], indices: [], quads: 0 }
  const detail = options.detail ?? 'full'
  if (!chunkData) {
    return {
      chunk: key, positions: new Float32Array(0), normals: new Float32Array(0),
      colors: new Float32Array(0), indices: new Uint32Array(0), quads: 0,
      cutFaces: 0, outerFaces: 0, cells: 0, cracks: 0, flames: [], bounds: null,
    }
  }
  const groups = new Map()
  const flameCandidates = []
  let cells = 0, cutFaces = 0, outerFaces = 0, cracks = 0
  const pushCellFace = (cell, remaining, face, neighborCell, neighborAlive) => {
    if (neighborAlive) return
    const cut = !!neighborCell
    const finish = finishFor(cell, remaining, cut, face, detail)
    const slice = face.axis === 0 ? cell.x + (face.sign > 0 ? 1 : 0)
      : face.axis === 1 ? cell.y + (face.sign > 0 ? 1 : 0)
        : cell.z + (face.sign > 0 ? 1 : 0)
    const u = face.axis === 0 ? cell.z : cell.x
    const v = face.axis === 1 ? cell.z : cell.y
    const gkey = face.axis + ':' + face.sign + ':' + slice + ':' + finish.key
    let group = groups.get(gkey)
    if (!group) groups.set(gkey, group = { face, slice, cells: [] })
    group.cells.push({ u, v, finish, cut, damage: finish.damage, cell, face })
    if (cut) cutFaces++
    else outerFaces++
    if (finish.damage >= 0.6) flameCandidates.push({ cell, face, damage: finish.damage })
    if (detail !== 'low' && !cut && finish.damage >= 0.2 && cracks < MAX_CHUNK_CRACKS &&
        hashCell(cell, FACES.indexOf(face)) % 4 === 0) {
      cracks++
      const dark = { r: finish.r * 0.34, g: finish.g * 0.3, b: finish.b * 0.28 }
      const u0 = face.axis === 0 ? cell.z + 0.42 : cell.x + 0.42
      const v0 = face.axis === 1 ? cell.z + 0.08 : cell.y + 0.08
      const u1 = Math.min(face.axis === 0 ? cell.z + 1 : cell.x + 1, u0 + 0.16)
      const v1 = Math.min(face.axis === 1 ? cell.z + 1 : cell.y + 1, v0 + 0.84)
      pushQuad(out, face, slice, u0, u1, v0, v1, dark, face.sign * 0.015)
    }
  }
  for (const [linear, cell] of chunkData.cells) {
    if (owner.removed?.has(cell)) continue
    const data = blueprint.cells.get(cell)
    if (!data) continue
    cells++
    const remaining = owner.durability?.get(cell) ?? data.durability
    for (let f = 0; f < FACES.length; f++) {
      const face = FACES[f]
      const nx = data.x + face.normal[0], ny = data.y + face.normal[1], nz = data.z + face.normal[2]
      const nkey = cellKeyAt(blueprint, nx, ny, nz)
      const neighborCell = nkey == null ? null : blueprint.cells.get(nkey) ?? null
      const neighborAlive = !!neighborCell && !owner.removed?.has(nkey)
      pushCellFace(data, remaining, face, neighborCell, neighborAlive)
    }
    void linear
  }
  for (const group of groups.values()) {
    const rects = mergeRects(group.cells)
    for (const rect of rects) {
      // All cells in a merged run share the same finish; use the first.
      const finish = group.cells[0].finish
      pushQuad(out, group.face, group.slice, rect.u0, rect.u1, rect.v0, rect.v1, finish)
    }
  }
  // A merged rectangle can contain cells with identical keys but distinct
  // sources; the finish key guarantees equal color, so one representative works.
  const flames = detail === 'low' ? [] : flameCandidates
    .sort((a, b) => a.cell.y - b.cell.y || a.cell.z - b.cell.z || a.cell.x - b.cell.x ||
      a.face.name.localeCompare(b.face.name))
    .slice(0, MAX_CHUNK_FLAMES)
    .map(entry => ({
      cell: { x: entry.cell.x, y: entry.cell.y, z: entry.cell.z },
      face: entry.face.name,
      damage: Math.round(entry.damage * 1000) / 1000,
      kind: entry.damage >= 0.85 ? 'flame' : 'ember',
    }))
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
  for (let i = 0; i < out.positions.length; i += 3) {
    minX = Math.min(minX, out.positions[i]); maxX = Math.max(maxX, out.positions[i])
    minY = Math.min(minY, out.positions[i + 1]); maxY = Math.max(maxY, out.positions[i + 1])
    minZ = Math.min(minZ, out.positions[i + 2]); maxZ = Math.max(maxZ, out.positions[i + 2])
  }
  return {
    chunk: key,
    positions: new Float32Array(out.positions),
    normals: new Float32Array(out.normals),
    colors: new Float32Array(out.colors),
    indices: new Uint32Array(out.indices),
    quads: out.quads,
    cutFaces,
    outerFaces,
    cells,
    cracks,
    flames,
    bounds: out.positions.length ? { minX, minY, minZ, maxX, maxY, maxZ } : null,
  }
}

export function structureMeshGeometry(data) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(data.positions, 3))
  geometry.setAttribute('normal', new T.BufferAttribute(data.normals, 3))
  geometry.setAttribute('color', new T.BufferAttribute(data.colors, 3))
  geometry.setIndex(new T.BufferAttribute(data.indices, 1))
  if (data.positions.length) geometry.computeBoundingSphere()
  return geometry
}

export function disposeStructureMesh(mesh, parent = mesh?.parent) {
  if (!mesh) return false
  mesh.removeFromParent?.()
  if (parent && mesh.parent === parent) parent.remove(mesh)
  mesh.geometry?.dispose?.()
  return true
}

// Replace one chunk mesh slot: stale geometry is removed and disposed before
// the replacement is attached. Passing null/data null clears the slot.
export function replaceStructureMesh(parent, previous, data, material = DEFAULT_LIT, options = {}) {
  if (previous) disposeStructureMesh(previous, parent)
  if (!data || !data.positions?.length) return null
  const mesh = new T.Mesh(structureMeshGeometry(data), material)
  mesh.castShadow = mesh.receiveShadow = material === DEFAULT_LIT
  mesh.userData.structureChunk = data.chunk
  mesh.userData.cutFaces = data.cutFaces
  mesh.userData.flames = data.flames
  if (options.position) mesh.position.set(...options.position)
  parent?.add(mesh)
  return mesh
}
