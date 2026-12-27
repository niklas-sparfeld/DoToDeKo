// Tile centres are integers. In grid coordinates the west edge of tile 0 is 0.
export const grid = a => (a + 0.5) * 32

// One 32-bit word per horizontal column per storey. Keep the source boxes
// alongside the occupancy so a tile can be rebuilt independently.
export function compile(build, width = 1, compact = false) {
  const tiles = new Map()
  build((x, y, z, w, h, d, color, shade, source) => {
    if (h <= 0) return
    const box = source ?? { x, y, z, w, h, d, color }
    const left = Math.floor(16 + x - w / 2), right = Math.ceil(16 + x + w / 2)
    const near = Math.floor(16 + z - d / 2), far = Math.ceil(16 + z + d / 2)
    const bottom = Math.floor(y), top = Math.ceil(y + h)
    for (let row = near >> 5; row <= (far - 1) >> 5; row++) {
      for (let col = left >> 5; col <= (right - 1) >> 5; col++) {
        const key = row * width + col
        if (!tiles.has(key)) tiles.set(key, { boxes: [], layers: [] })
        const tile = tiles.get(key)
        if (tile.boxes.at(-1) !== box) tile.boxes.push(box)
        for (let k = bottom >> 5; k <= (top - 1) >> 5; k++) {
          const layer = tile.layers[k] ??= new Uint32Array(1024)
          const mask = (-1 << Math.max(0, bottom - k * 32)) & (-1 >>> Math.max(0, (k + 1) * 32 - top))
          for (let j = Math.max(near, row * 32); j < Math.min(far, row * 32 + 32); j++) {
            for (let i = Math.max(left, col * 32); i < Math.min(right, col * 32 + 32); i++)
              layer[(j & 31) * 32 + (i & 31)] |= mask
          }
        }
      }
    }
  })
  if (compact) for (const tile of tiles.values()) {
    // A branch crossing a tile boundary often occupies only a few columns.
    // Store just the bounding rectangle of each layer of a tree.
    tile.layers = tile.layers.map(bits => {
      let left = 32, right = 0, near = 32, far = 0
      for (let i = 0; i < bits.length; i++) if (bits[i]) {
        left = Math.min(left, i & 31)
        right = Math.max(right, i & 31)
        near = Math.min(near, i >> 5)
        far = Math.max(far, i >> 5)
      }
      const stride = right - left + 1
      const data = new Uint32Array(stride * (far - near + 1))
      for (let j = near; j <= far; j++)
        data.set(bits.subarray(j * 32 + left, j * 32 + right + 1), (j - near) * stride)
      return { data, left, right, near, stride }
    })
  }
  return tiles
}

export function maskAt(layer, x, z) {
  if (!layer) return 0
  if (!layer.data) return layer[z * 32 + x]
  if (x < layer.left || x > layer.right) return 0
  return layer.data[(z - layer.near) * layer.stride + x - layer.left] ?? 0
}

// Highest occupied voxel intersecting the body below its head, or the
// unrestricted column top for markers. Coordinates here are tile-local.
export function columnTop(tile, x, z, head = Infinity) {
  const layers = tile.layers
  for (let k = Math.min(layers.length, Math.ceil(head)) - 1; k >= 0; k--) {
    const layer = layers[k]
    if (!layer) continue
    let bits
    if (layer.data) {
      if (x < layer.left || x > layer.right) continue
      bits = layer.data[(z - layer.near) * layer.stride + x - layer.left] ?? 0
    } else bits = layer[z * 32 + x]
    if (head !== Infinity)
      bits &= -1 >>> Math.max(0, 32 - Math.ceil((head - k) * 32))
    if (bits) return k + (32 - Math.clz32(bits)) / 32
  }
  return 0
}

// Enter the cell ahead on exact boundaries, including negative travel.
export const enter = (x, dx) => dx < 0 ? Math.ceil(x) - 1 : Math.floor(x)
export const crossing = (i, x, dx) => dx ? (i + Number(dx > 0) - x) / dx : Infinity

// 3D DDA over the occupied tile's segment. Simultaneous crossings advance
// all tied axes, so touching an edge never visits a zero-length side cell.
const tileBoundsCache = new WeakMap()
function tileBounds(tile) {
  let bounds = tileBoundsCache.get(tile)
  if (bounds) return bounds
  let minX = 32, maxX = -1, minZ = 32, maxZ = -1, minY = Infinity, maxY = -Infinity
  const layers = tile.layers
  for (let k = 0; k < layers.length; k++) {
    const layer = layers[k]
    if (!layer) continue
    if (layer.data) {
      let layerMinY = 32, layerMaxY = -1
      for (let i = 0; i < layer.data.length; i++) {
        const bits = layer.data[i]
        if (!bits) continue
        const low = 31 - Math.clz32(bits & -bits)
        const high = 31 - Math.clz32(bits)
        if (low < layerMinY) layerMinY = low
        if (high > layerMaxY) layerMaxY = high
      }
      if (layerMaxY < 0) continue
      if (layer.left < minX) minX = layer.left
      if (layer.right > maxX) maxX = layer.right
      const rows = layer.data.length / layer.stride
      if (layer.near < minZ) minZ = layer.near
      if (layer.near + rows - 1 > maxZ) maxZ = layer.near + rows - 1
      minY = Math.min(minY, k * 32 + layerMinY)
      maxY = Math.max(maxY, k * 32 + layerMaxY + 1)
      continue
    }
    for (let zz = 0; zz < 32; zz++) {
      for (let xx = 0; xx < 32; xx++) {
        const bits = layer[zz * 32 + xx]
        if (!bits) continue
        if (xx < minX) minX = xx
        if (xx > maxX) maxX = xx
        if (zz < minZ) minZ = zz
        if (zz > maxZ) maxZ = zz
        const low = 31 - Math.clz32(bits & -bits)
        const high = 31 - Math.clz32(bits)
        minY = Math.min(minY, k * 32 + low)
        maxY = Math.max(maxY, k * 32 + high + 1)
      }
    }
  }
  bounds = maxX < 0
    ? { empty: true }
    : { empty: false, minX, maxX: maxX + 1, minY, maxY, minZ, maxZ: maxZ + 1 }
  tileBoundsCache.set(tile, bounds)
  return bounds
}

function faceVector(axis, sign) {
  return {
    a: axis === 'x' ? sign : 0,
    b: axis === 'z' ? sign : 0,
    z: axis === 'y' ? sign : 0,
  }
}

export function traceTile(tile, x, y, z, dx, dy, dz, start, end, query) {
  const bounds = tileBounds(tile)
  if (bounds.empty) return Infinity
  let t0 = start, t1 = end
  if (dx === 0) {
    if (x < bounds.minX - 1e-9 || x > bounds.maxX + 1e-9) return Infinity
  } else {
    let a = (bounds.minX - 1e-9 - x) / dx, b = (bounds.maxX + 1e-9 - x) / dx
    if (a > b) { const swap = a; a = b; b = swap }
    if (a > t0) t0 = a
    if (b < t1) t1 = b
    if (t0 > t1) return Infinity
  }
  if (dy === 0) {
    if (y < bounds.minY - 1e-9 || y > bounds.maxY + 1e-9) return Infinity
  } else {
    let a = (bounds.minY - 1e-9 - y) / dy, b = (bounds.maxY + 1e-9 - y) / dy
    if (a > b) { const swap = a; a = b; b = swap }
    if (a > t0) t0 = a
    if (b < t1) t1 = b
    if (t0 > t1) return Infinity
  }
  if (dz === 0) {
    if (z < bounds.minZ - 1e-9 || z > bounds.maxZ + 1e-9) return Infinity
  } else {
    let a = (bounds.minZ - 1e-9 - z) / dz, b = (bounds.maxZ + 1e-9 - z) / dz
    if (a > b) { const swap = a; a = b; b = swap }
    if (a > t0) t0 = a
    if (b < t1) t1 = b
    if (t0 > t1) return Infinity
  }
  let i = enter(x + start * dx, dx), j = enter(y + start * dy, dy), k = enter(z + start * dz, dz)
  let t = start
  let face = null
  const layers = tile.layers
  const sx = dx < 0 ? -1 : dx > 0 ? 1 : 0
  const sy = dy < 0 ? -1 : dy > 0 ? 1 : 0
  const sz = dz < 0 ? -1 : dz > 0 ? 1 : 0
  while (t < end) {
    if (i >= 0 && i < 32 && k >= 0 && k < 32) {
      const layer = layers[j >> 5]
      if (layer) {
        let bits
        if (layer.data) {
          bits = i >= layer.left && i <= layer.right
            ? layer.data[(k - layer.near) * layer.stride + i - layer.left] ?? 0
            : 0
        } else bits = layer[k * 32 + i]
        if (bits & (1 << (j & 31))) {
          if (query) {
            query.localCell = { x: i, y: j, z: k }
            query.face = face ?? (dx ? faceVector('x', -sx) : dy ? faceVector('y', -sy) : dz ? faceVector('z', -sz) : null)
          }
          return t
        }
      }
    }
    const a = dx ? (i + (dx > 0 ? 1 : 0) - x) / dx : Infinity
    const b = dy ? (j + (dy > 0 ? 1 : 0) - y) / dy : Infinity
    const c = dz ? (k + (dz > 0 ? 1 : 0) - z) / dz : Infinity
    t = Math.min(a, b, c)
    // Entering along a positive axis hits the cell's negative face.
    if (a === t) { i += sx; if (dx) face = faceVector('x', -sx) }
    if (b === t) { j += sy; if (dy) face = faceVector('y', -sy) }
    if (c === t) { k += sz; if (dz) face = faceVector('z', -sz) }
  }
  return Infinity
}

// Lowest occupied bottom at or above the head. Ignore a cell already
// intersecting the body (e.g. geometry added by a build this tick).
export function columnCeiling(tile, x, z, head) {
  const first = Math.ceil(head * 32 - 1e-9)
  const layers = tile.layers
  for (let k = first >> 5; k < layers.length; k++) {
    const layer = layers[k]
    if (!layer) continue
    let bits
    if (layer.data) {
      if (x < layer.left || x > layer.right) continue
      bits = layer.data[(z - layer.near) * layer.stride + x - layer.left] ?? 0
    } else bits = layer[z * 32 + x]
    bits &= -1 << Math.max(0, first - k * 32)
    if (bits) return k + (31 - Math.clz32(bits & -bits)) / 32
  }
  return Infinity
}

// Heightfield columns are solid all the way down. Test the vertical
// interval within each crossed column, including pure vertical rays.
export function traceGround(heights, x, y, z, dx, dy, dz, start, end) {
  let i = enter(x + start * dx, dx), j = enter(z + start * dz, dz)
  let t = start
  const sx = dx < 0 ? -1 : dx > 0 ? 1 : 0
  const sz = dz < 0 ? -1 : dz > 0 ? 1 : 0
  while (t < end) {
    const a = dx ? (i + (dx > 0 ? 1 : 0) - x) / dx : Infinity
    const b = dz ? (j + (dz > 0 ? 1 : 0) - z) / dz : Infinity
    const next = Math.min(a, b, end)
    if (i >= 0 && i < 32 && j >= 0 && j < 32) {
      const h = heights[j * 32 + i]
      if (y + dy * t < h) return t
      if (dy < 0 && y + dy * next < h) return (h - y) / dy
    }
    t = next
    if (a === t) i += sx
    if (b === t) j += sz
  }
  return Infinity
}

// An x-rotated beam is a rectangle in the yz plane. Test overlap on
// both grid axes and both beam axes before emitting each occupied strip.
export function tiltedBox(box, color, y, z, w, h, d, angle = 0) {
  if (!angle) return box(0, y - h / 2, z, w, h, d, color)
  const c = Math.cos(angle), s = Math.sin(angle)
  const dy = (Math.abs(c * h) + Math.abs(s * d)) / 2
  const dz = (Math.abs(c * d) + Math.abs(s * h)) / 2
  const margin = (Math.abs(c) + Math.abs(s)) / 2
  for (let j = Math.floor(y - dy); j < y + dy; j++) {
    for (let k = Math.floor(z - dz); k < z + dz; k++) {
      const a = j + 0.5 - y, b = k + 0.5 - z
      if (Math.abs(a * c + b * s) < h / 2 + margin && Math.abs(b * c - a * s) < d / 2 + margin)
        box(0, j, k + 0.5, w, 1, 1, color)
    }
  }
}
