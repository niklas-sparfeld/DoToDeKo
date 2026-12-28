import { Batch, paint, unit } from './voxels.js'

const axes = [0, 1, 2]
const signs = [-1, 1]

// Store model-sized buckets only. A bevel is allowed where its entire strip is
// exposed, so even a partial joint stays sealed while nearby edges can round.
function bounds([x, y, z, w, h, d]) {
  return [[x - w / 2, y, z - d / 2], [x + w / 2, y + h, z + d / 2]]
}

function buckets([lo, hi], padding, visit) {
  const size = 8
  for (let x = Math.floor((lo[0] - padding) / size); x <= Math.floor((hi[0] + padding) / size); x++)
    for (let z = Math.floor((lo[2] - padding) / size); z <= Math.floor((hi[2] + padding) / size); z++)
      visit(x + ':' + z)
}

function exposed(bounds, neighbors, a, b, sa, sb, radius) {
  const [lo, hi] = bounds
  return !neighbors.some(([min, max]) => axes.every(axis => {
    const sign = axis === a ? sa : axis === b ? sb : 0
    const edge = sign < 0 ? lo[axis] : hi[axis]
    const start = sign ? edge - radius : lo[axis]
    const end = sign ? edge + radius : hi[axis]
    return min[axis] <= end && max[axis] >= start
  }))
}

const corners = Array.from({ length: 8 }, (_, i) => axes.map(axis => i & (1 << axis) ? 1 : -1))
const pairs = [[0, 1], [1, 2], [2, 0]]
const faceCorners = axes.map(axis => signs.map(side => {
  const center = side > 0 ? 1 << axis : 0
  const a = 1 << ((axis + 1) % 3), b = 1 << ((axis + 2) % 3)
  return [center, center + a, center + a + b, center + b]
}))

function roundedBox(batch, box, extent, neighbors, radius) {
  const edge = pairs.map(([a, b]) => signs.map(sa => signs.map(sb =>
    exposed(extent, neighbors, a, b, sa, sb, radius))))
  if (edge.every(pair => pair.every(side => side.every(clear => !clear)))) return false
  const [lo, hi] = extent
  const [, , , , , , color, shade = 1] = box
  const pigment = paint(color)
  const base = batch.vertexCount
  for (const corner of corners) for (const face of axes) {
    const p = axes.map(axis => corner[axis] > 0 ? hi[axis] : lo[axis])
    for (const [k, [a, b]] of pairs.entries()) {
      if (face !== a && face !== b) continue
      const other = face === a ? b : a
      if (edge[k][(corner[a] + 1) / 2][(corner[b] + 1) / 2]) p[other] -= corner[other] * radius
    }
    const n = [0, 0, 0]
    n[face] = corner[face]
    const light = shade * (0.82 + 0.18 * (p[1] - lo[1]) / (hi[1] - lo[1]))
    batch.addVertex(p[0] / unit, p[1] / unit, p[2] / unit, ...n,
      pigment.r * light, pigment.g * light, pigment.b * light)
  }

  function triangle(a, b, c, normal) {
    const v = batch.v
    const u = (base + a) * 3, w = (base + b) * 3, z = (base + c) * 3
    const bx = v[w] - v[u], by = v[w + 1] - v[u + 1], bz = v[w + 2] - v[u + 2]
    const cx = v[z] - v[u], cy = v[z + 1] - v[u + 1], cz = v[z + 2] - v[u + 2]
    const facing = (by * cz - bz * cy) * normal[0] + (bz * cx - bx * cz) * normal[1] +
      (bx * cy - by * cx) * normal[2]
    if (facing > 0) batch.addTriangle(base + a, base + b, base + c)
    if (facing < 0) batch.addTriangle(base + a, base + c, base + b)
  }
  for (const face of axes) for (const [side, sign] of signs.entries()) {
    const [a, b, c, d] = faceCorners[face][side].map(i => i * 3 + face)
    const normal = [0, 0, 0]
    normal[face] = sign
    triangle(a, b, c, normal)
    triangle(a, c, d, normal)
  }
  for (const [a, b] of pairs) {
    const other = 3 - a - b
    for (const sa of signs) for (const sb of signs) {
      const first = (sa > 0 ? 1 << a : 0) + (sb > 0 ? 1 << b : 0)
      const second = first + (1 << other)
      const normal = [0, 0, 0]
      normal[a] = sa
      normal[b] = sb
      triangle(first * 3 + a, first * 3 + b, second * 3 + b, normal)
      triangle(first * 3 + a, second * 3 + b, second * 3 + a, normal)
    }
  }
  for (const [i, normal] of corners.entries()) triangle(i * 3, i * 3 + 1, i * 3 + 2, normal)
  return true
}

function pitchedRoof(batch, x, y, z, size, color) {
  const pigment = paint(color)
  const base = batch.vertexCount
  const firstIndex = batch.iCount
  const points = 16
  const top = 2 * Math.ceil(size / 4)
  const cap = size - 4 * (top / 2 - 1)
  const rings = [[0, size - 0.6], [0.45, size], [1, size - 0.4]]
  for (let h = 3; h < top; h += 2) rings.push([h, size - 2 * (h - 1)])
  rings.push([top, cap - 0.3])

  for (const [i, [h, width]] of rings.entries()) {
    const half = width / 2
    const round = Math.min(1.7, half * 0.6)
    const shade = 0.79 + 0.37 * h / top
    for (let c = 0; c < 4; c++) {
      const sx = c === 0 || c === 3 ? 1 : -1
      const sz = c < 2 ? 1 : -1
      for (let j = 0; j < points / 4; j++) {
        const angle = (c + j / (points / 4 - 1)) * Math.PI / 2
        batch.addVertex((x + sx * (half - round) + round * Math.cos(angle)) / unit, (y + h) / unit,
          (z + sz * (half - round) + round * Math.sin(angle)) / unit, 0, 0, 0,
          pigment.r * shade, pigment.g * shade, pigment.b * shade)
      }
    }
    if (!i) continue
    for (let j = 0; j < points; j++) {
      const a = base + (i - 1) * points + j
      const b = base + (i - 1) * points + (j + 1) % points
      batch.addTriangle(a, a + points, b)
      batch.addTriangle(b, a + points, b + points)
    }
  }
  const last = base + (rings.length - 1) * points
  for (let j = 1; j < points - 1; j++) {
    batch.addTriangle(base, base + j, base + j + 1)
    batch.addTriangle(last, last + j + 1, last + j)
  }
  // Accumulate area-weighted normals only on the pitch. The box faces keep
  // their planar normals, including the authored dark eaves and bright cap.
  for (let i = firstIndex; i < batch.iCount; i += 3) {
    const a = batch.i[i] * 3, b = batch.i[i + 1] * 3, c = batch.i[i + 2] * 3
    const v = batch.v
    const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2]
    const vx = v[c] - v[a], vy = v[c + 1] - v[a + 1], vz = v[c + 2] - v[a + 2]
    for (const offset of [a, b, c]) {
      batch.n[offset] += uy * vz - uz * vy
      batch.n[offset + 1] += uz * vx - ux * vz
      batch.n[offset + 2] += ux * vy - uy * vx
    }
  }
  for (let i = base * 3; i < batch.vCount; i += 3) {
    const length = Math.hypot(batch.n[i], batch.n[i + 1], batch.n[i + 2])
    if (length) for (const axis of axes) batch.n[i + axis] /= length
  }
}

// Used on cached models and individual close foliage pieces. Terrain and
// destructible occupied faces keep their existing packed, watertight meshes.
export function clayModel(build, batch = new Batch(), x = 0, z = 0) {
  const boxes = [], roofs = [], nearby = new Map()
  const emit = (a, y, b, ...args) => boxes.push([a + x * unit, y, b + z * unit, ...args])
  emit.clayRoof = (a, y, b, ...args) => roofs.push([a + x * unit, y, b + z * unit, ...args])
  build(emit)
  const extents = boxes.map(bounds)
  for (const [i, extent] of extents.entries()) {
    if (!boxes[i][4]) continue
    buckets(extent, 0, key => {
      if (!nearby.has(key)) nearby.set(key, [])
      nearby.get(key).push(i)
    })
  }
  for (const [i, box] of boxes.entries()) {
    const radius = Math.min(1.25, Math.min(box[3], box[4], box[5]) * 0.23)
    if (radius >= 0.35 && typeof box[7] !== 'function') {
      const indices = new Set()
      buckets(extents[i], radius, key => {
        for (const id of nearby.get(key) ?? []) if (id !== i) indices.add(id)
      })
      const neighbors = Array.from(indices, id => extents[id])
      if (roundedBox(batch, box, extents[i], neighbors, radius)) continue
    }
    batch.box(...box)
  }
  for (const roof of roofs) pitchedRoof(batch, ...roof)
  return batch
}
