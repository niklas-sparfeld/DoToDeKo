// Small deterministic value noise shared by simulation and rendering.
// Pure integer hashing keeps results stable across clients and call orders.

export function mixSeed(...values) {
  let h = 0x811c9dc5
  for (const value of values) {
    if (typeof value === 'string') {
      for (let i = 0; i < value.length; i++)
        h = Math.imul(h ^ value.charCodeAt(i), 0x01000193)
    } else {
      h = Math.imul(h ^ ((Number(value) | 0) >>> 0), 0x01000193)
    }
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995)
    h ^= h >>> 15
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

function lattice(seed, x, y, z) {
  let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) * 2.3283064365386963e-10
}

const fade = t => t * t * (3 - 2 * t)

// Smooth value noise in [0, 1].
export function valueNoise2(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const u = fade(x - xi), v = fade(y - yi)
  const a = lattice(seed, xi, yi, 0), b = lattice(seed, xi + 1, yi, 0)
  const c = lattice(seed, xi, yi + 1, 0), d = lattice(seed, xi + 1, yi + 1, 0)
  const top = a + (b - a) * u
  const bottom = c + (d - c) * u
  return top + (bottom - top) * v
}

export function valueNoise3(seed, x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi)
  const x1 = xi + 1, y1 = yi + 1
  let a = lattice(seed, xi, yi, zi), b = lattice(seed, x1, yi, zi)
  let c = lattice(seed, xi, y1, zi), d = lattice(seed, x1, y1, zi)
  let top = a + (b - a) * u, bottom = c + (d - c) * u
  const low = top + (bottom - top) * v
  a = lattice(seed, xi, yi, zi + 1); b = lattice(seed, x1, yi, zi + 1)
  c = lattice(seed, xi, y1, zi + 1); d = lattice(seed, x1, y1, zi + 1)
  top = a + (b - a) * u; bottom = c + (d - c) * u
  return low + (top + (bottom - top) * v - low) * w
}
