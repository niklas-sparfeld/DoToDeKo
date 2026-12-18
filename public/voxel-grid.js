// Tile centres are integers. In grid coordinates the west edge of tile 0 is 0.
export const grid = a => (a + 0.5) * 32

// One 32-bit word per horizontal column per storey. Keep the source boxes
// alongside the occupancy so a tile can be rebuilt independently.
export function compile(build, width = 1) {
  const tiles = new Map()
  build((x, y, z, w, h, d, color) => {
    if (h <= 0) return
    const box = { x, y, z, w, h, d, color }
    const left = Math.floor(16 + x - w / 2), right = Math.ceil(16 + x + w / 2)
    const near = Math.floor(16 + z - d / 2), far = Math.ceil(16 + z + d / 2)
    const bottom = Math.floor(y), top = Math.ceil(y + h)
    for (let row = near >> 5; row <= (far - 1) >> 5; row++) {
      for (let col = left >> 5; col <= (right - 1) >> 5; col++) {
        const key = row * width + col
        if (!tiles.has(key)) tiles.set(key, { boxes: [], layers: [] })
        const tile = tiles.get(key)
        tile.boxes.push(box)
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
  return tiles
}

// Highest occupied voxel intersecting the body below its head, or the
// unrestricted column top for markers. Coordinates here are tile-local.
export function columnTop(tile, x, z, head = Infinity) {
  const index = z * 32 + x
  for (let k = Math.min(tile.layers.length, Math.ceil(head)) - 1; k >= 0; k--) {
    const bits = tile.layers[k]?.[index] & (-1 >>> Math.max(0, 32 - Math.ceil((head - k) * 32)))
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
        (tile.layers[j >> 5]?.[k * 32 + i] & (1 << (j & 31)))) return t
    const a = crossing(i, x, dx), b = crossing(j, y, dy), c = crossing(k, z, dz)
    t = Math.min(a, b, c)
    if (a === t) i += Math.sign(dx)
    if (b === t) j += Math.sign(dy)
    if (c === t) k += Math.sign(dz)
  }
  return Infinity
}
