import { W, H } from './world.js'
import { paint, unit } from './voxels.js'
import { grassShade as defaultGrassShade, earthShade as defaultEarthShade } from './range-tone.js'

// Only the excavatable height field goes through this filter. A structural
// cut can have overhangs and openings, so it must keep its occupied faces.
export function claySoil(batch, col, row, depths, relief,
  grassShade = defaultGrassShade, foundation, earthShade = defaultEarthShade) {
  const tile = row * W + col
  const depth = depths[tile]
  let flat = true
  for (let z = Math.max(0, row - 1); z <= Math.min(H - 1, row + 1); z++) {
    for (let x = Math.max(0, col - 1); x <= Math.min(W - 1, col + 1); x++) {
      const id = z * W + x
      if (depths[id] !== depth || relief.has(id)) flat = false
    }
  }
  if (flat) return false

  // Two cells of overlap give adjacent chunks identical boundary positions,
  // normals and pigment. The protected map rim is wider than this halo.
  const stride = unit + 4
  const cuts = new Uint8Array(stride * stride)
  let uniform = true
  for (let z = -2; z < unit + 2; z++) {
    for (let x = -2; x < unit + 2; x++) {
      const id = tile + Math.floor(x / unit) + W * Math.floor(z / unit)
      const grid = relief.get(id)?.grid
      const cut = depths[id] - (grid?.[((z + unit) % unit) * unit + (x + unit) % unit] ?? 0)
      cuts[(z + 2) * stride + x + 2] = cut
      if (cut !== depth) uniform = false
    }
  }
  if (uniform) return false

  const grass = paint('#779e46'), earth = paint('#a9794b')
  const base = batch.vertexCount
  batch.reserve(3 * (unit + 1) ** 2, 6 * unit ** 2)
  for (let z = 0; z <= unit; z++) for (let x = 0; x <= unit; x++) {
    // Separable cubic smoothing at the corner between four voxel columns.
    // Differentiate the same filter so a curved rim has no faceted highlights.
    let cut = 0, dx = 0, dz = 0
    for (let j = 0; j < 4; j++) {
      const i = (z + j) * stride + x
      const a = cuts[i], b = cuts[i + 1], c = cuts[i + 2], d = cuts[i + 3]
      const weight = j === 0 || j === 3 ? 1 : 3
      const line = a + 3 * (b + c) + d
      cut += weight * line
      dx += weight * (c + d - a - b)
      dz += (j < 2 ? -line : line)
    }
    cut /= 64
    dx /= 32
    dz /= 32
    const inv = 1 / Math.hypot(dx, 1, dz)
    const u = col - 0.5 + x / unit, v = row - 0.5 + z / unit
    const mix = Math.min(1, cut * 1.65)
    const turf = (1 - mix) * grassShade(u, v)
    // Keep the freshly exposed side darker than the floor, especially
    // under frontal lighting where the slope alone almost disappears.
    const bank = Math.min(1, 4 * (dx * dx + dz * dz))
    const soil = mix * earthShade(u, v, cut) * (1 - 0.36 * bank)
    batch.addVertex(u, -cut / unit, v, dx * inv, inv, dz * inv,
      grass.r * turf + earth.r * soil, grass.g * turf + earth.g * soil, grass.b * turf + earth.b * soil)
    if (x && z && !foundation?.[(z - 1) * unit + x - 1]) {
      const i = base + z * (unit + 1) + x
      batch.addTriangle(i - unit - 2, i - 1, i)
      batch.addTriangle(i - unit - 2, i, i - unit - 1)
    }
  }
  return true
}
