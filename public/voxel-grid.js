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
  for (let k = Math.min(tile.layers.length, Math.ceil(head)) - 1; k >= 0; k--) {
    const bits = maskAt(tile.layers[k], x, z) & (-1 >>> Math.max(0, 32 - Math.ceil((head - k) * 32)))
    if (bits) return k + (32 - Math.clz32(bits)) / 32
  }
  return 0
}

// Enter the cell ahead on exact boundaries, including negative travel.
export const enter = (x, dx) => dx < 0 ? Math.ceil(x) - 1 : Math.floor(x)
export const crossing = (i, x, dx) => dx ? (i + Number(dx > 0) - x) / dx : Infinity

// 3D DDA over the occupied tile's segment. Simultaneous crossings advance
// all tied axes, so touching an edge never visits a zero-length side cell.
export function traceTile(tile, x, y, z, dx, dy, dz, start, end) {
  let i = enter(x + start * dx, dx), j = enter(y + start * dy, dy), k = enter(z + start * dz, dz)
  let t = start
  while (t < end) {
    if (i >= 0 && i < 32 && k >= 0 && k < 32 &&
        (maskAt(tile.layers[j >> 5], i, k) & (1 << (j & 31)))) return t
    const a = crossing(i, x, dx), b = crossing(j, y, dy), c = crossing(k, z, dz)
    t = Math.min(a, b, c)
    if (a === t) i += Math.sign(dx)
    if (b === t) j += Math.sign(dy)
    if (c === t) k += Math.sign(dz)
  }
  return Infinity
}

// Lowest occupied bottom at or above the head. Ignore a cell already
// intersecting the body (e.g. geometry added by a build this tick).
export function columnCeiling(tile, x, z, head) {
  const first = Math.ceil(head * 32 - 1e-9)
  for (let k = first >> 5; k < tile.layers.length; k++) {
    const bits = maskAt(tile.layers[k], x, z) & (-1 << Math.max(0, first - k * 32))
    if (bits) return k + (31 - Math.clz32(bits & -bits)) / 32
  }
  return Infinity
}

// Heightfield columns are solid all the way down. Test the vertical
// interval within each crossed column, including pure vertical rays.
export function traceGround(heights, x, y, z, dx, dy, dz, start, end) {
  let i = enter(x + start * dx, dx), j = enter(z + start * dz, dz)
  let t = start
  while (t < end) {
    const a = crossing(i, x, dx), b = crossing(j, z, dz)
    const next = Math.min(a, b, end)
    if (i >= 0 && i < 32 && j >= 0 && j < 32) {
      const h = heights[j * 32 + i]
      if (y + dy * t < h) return t
      if (dy < 0 && y + dy * next < h) return (h - y) / dy
    }
    t = next
    if (a === t) i += Math.sign(dx)
    if (b === t) j += Math.sign(dz)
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
