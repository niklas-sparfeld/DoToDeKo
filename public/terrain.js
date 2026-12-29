import { campFlatTile } from './cover-models.js'
import { W, H, WOODS, START, END, x, y, yardClearing, localTree, seededRandom, hashSeed, isForestMap } from './world.js'

// Every sector has a ground theme. The playable lane keeps the original
// domain-warped meadow hills, ruins get a lower, hummocky forest floor and a
// camp a deliberately calm, settled swell.
const areaThemes = {
  forest: 'grassland',
  ravine: 'grassland',
  ruins: 'forestFloor',
  camp: 'camp',
  range: 'camp',
}

export function groundTheme(area) {
  return areaThemes[area] ?? 'grassland'
}

// Seeded gradient (Perlin-style) basis noise and octaves, like Factorio's basis noise.
export function createLand(seed) {
  const perm = new Uint8Array(512)
  {
    const order = Array.from({ length: 256 }, (_, i) => i)
    const r = seededRandom(hashSeed(seed, 1337))
    for (let i = 255; i > 0; i--) {
      const j = r(i + 1)
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    for (let i = 0; i < 512; i++) perm[i] = order[i & 255]
  }
  const gx = [1, 0.7071, 0, -0.7071, -1, -0.7071, 0, 0.7071]
  const gy = [0, 0.7071, 1, 0.7071, 0, -0.7071, -1, -0.7071]
  const fade = t => t * t * t * (t * (t * 6 - 15) + 10)
  const lerp = (a, b, t) => a + (b - a) * t
  const gradient = (h, x, y) => gx[h & 7] * x + gy[h & 7] * y
  function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y)
    const xf = x - xi, yf = y - yi
    const X = xi & 255, Y = yi & 255
    const u = fade(xf), v = fade(yf)
    const aa = perm[perm[X] + Y], ba = perm[perm[X + 1] + Y]
    const ab = perm[perm[X] + Y + 1], bb = perm[perm[X + 1] + Y + 1]
    return lerp(
      lerp(gradient(aa, xf, yf), gradient(ba, xf - 1, yf), u),
      lerp(gradient(ab, xf, yf - 1), gradient(bb, xf - 1, yf - 1), u),
      v,
    ) * 1.6
  }
  const octaveAngle = 0.63, oc = Math.cos(octaveAngle), os = Math.sin(octaveAngle)
  function fbm(x, y, octaves = 3) {
    let sum = 0, amp = 1, norm = 0
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x + i * 17.3, y + i * 9.1)
      norm += amp
      amp *= 0.5
      const nx = (x * oc + y * os) * 2.03, ny = (-x * os + y * oc) * 2.03
      x = nx
      y = ny
    }
    return sum / norm
  }
  const ridge = (x, y) => 1 - Math.abs(noise(x, y))

  // Domain-warped fractal hills, a ridge layer for stronger crests, and fine breakup.
  function wildField(x, z) {
    const wx = fbm(x / 8 + 3.1, z / 8 + 7.4, 2)
    const wz = fbm(x / 8 + 11.7, z / 8 + 2.2, 2)
    const px = x + wx * 1.5, pz = z + wz * 1.5
    const base = fbm(px / 4 + 2.4, pz / 4 + 8.7, 2)
    const detail = fbm(px / 1.65 + 19, pz / 1.65 + 7, 2)
    const crest = ridge(px / 5.5 + 4.2, pz / 5.5 + 1.7)
    return base * 0.64 + detail * 0.28 + (crest - 0.55) * 0.3
  }
  // Forest floor: softer hummocks and leaf-litter breakup without sharp crests.
  function floorField(x, z) {
    const wx = fbm(x / 5.3 + 23.6, z / 5.3 + 9.4, 2)
    const wz = fbm(x / 5.3 + 6.2, z / 5.3 + 27.1, 2)
    const px = x + wx * 1.0, pz = z + wz * 1.0
    const hummock = fbm(px / 3.2 + 5.9, pz / 3.2 + 16.3, 2)
    const litter = fbm(px / 1.5 + 21.4, pz / 1.5 + 4.8, 2)
    return hummock * 0.74 + litter * 0.26
  }
  // A camp has been trodden flat. Keep only broad, quiet swells and a little
  // turf unevenness instead of wild hills.
  function campField(x, z) {
    const swell = fbm(x / 6.5 + 61.4, z / 6.5 + 14.7, 2)
    const tuft = fbm(x / 3.1 + 9.8, z / 3.1 + 33.5, 2)
    return swell * 0.82 + tuft * 0.18
  }

  function quantileCuts(field, fractions) {
    const values = []
    for (let z = 0; z < H; z += 0.5) for (let x = 0; x < W; x += 0.5) values.push(field(x, z))
    values.sort((a, b) => a - b)
    return fractions.map(q => values[Math.floor(q * (values.length - 1))])
  }
  function quantized(field, cuts) {
    return (x, z) => {
      const value = field(x, z)
      let level = 0
      while (level < cuts.length && value >= cuts[level]) level++
      return level
    }
  }
  function tinted(value) {
    // Collision never needs the colour lookup table.
    let sample
    return (x, z) => (sample ??= tintTable(value))(x, z)
  }
  function tintTable(value) {
    const margin = WOODS + 2, rate = 4
    const cols = Math.ceil((W + 2 * margin) * rate) + 1
    const rows = Math.ceil((H + 2 * margin) * rate) + 1
    const table = new Float32Array(cols * rows)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = i / rate - margin, z = j / rate - margin
        table[i + j * cols] = value(x, z)
      }
    return (x, z) => {
      const fx = Math.max(0, Math.min(cols - 1.0001, (x + margin) * rate))
      const fz = Math.max(0, Math.min(rows - 1.0001, (z + margin) * rate))
      const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
      const p = i + j * cols
      return lerp(
        lerp(table[p], table[p + 1], u),
        lerp(table[p + cols], table[p + cols + 1], u),
        v,
      )
    }
  }

  const definitions = {
    grassland: () => {
      const cuts = quantileCuts(wildField, [0.32, 0.56, 0.78, 0.93])
      return {
        max: 4,
        boost: 0.065,
        rise: quantized(wildField, cuts),
        tint: tinted((x, z) =>
          1 + 0.3 * fbm(x / 8 + 51.3, z / 8 + 18.7, 2) + 0.1 * noise(x / 3 + 9.1, z / 3 + 4.6)),
      }
    },
    forestFloor: () => {
      const cuts = quantileCuts(floorField, [0.42, 0.78, 0.94])
      return {
        max: 3,
        boost: 0.055,
        rise: quantized(floorField, cuts),
        tint: tinted((x, z) =>
          1 + 0.26 * fbm(x / 6.5 + 37.2, z / 6.5 + 19.8, 2) + 0.13 * noise(x / 2.5 + 7.8, z / 2.5 + 12.1)),
      }
    },
    camp: () => {
      const cuts = quantileCuts(campField, [0.58, 0.9])
      return {
        max: 2,
        boost: 0.04,
        rise: quantized(campField, cuts),
        tint: tinted((x, z) =>
          1 + 0.2 * fbm(x / 9 + 74.1, z / 9 + 28.6, 2) + 0.07 * noise(x / 2.4 + 13.2, z / 2.4 + 5.4)),
      }
    },
  }
  const themes = {}
  function theme(name) {
    return (themes[name] ??= (definitions[name] ?? definitions.grassland)())
  }

  // Voxel-sized samples let hills form fine stepped silhouettes.
  const samples = 32
  const grids = {}
  function tileGrid(name, col, row) {
    const bounds = col >= 0 && col < W && row >= -WOODS && row < H + WOODS
    let cache
    if (bounds) {
      cache = grids[name] ??= new Array(W * (H + 2 * WOODS))
      const key = (row + WOODS) * W + col
      if (cache[key]) return cache[key]
    }
    const rise = theme(name).rise
    const size = 32 / samples
    const grid = new Uint8Array(samples * samples)
    for (let j = 0; j < samples; j++) {
      const d = (j + 0.5) * size - 16
      for (let i = 0; i < samples; i++) {
        const a = (i + 0.5) * size - 16
        grid[j * samples + i] = rise(col + a / 32, row + d / 32)
      }
    }
    if (cache) cache[(row + WOODS) * W + col] = grid
    return grid
  }
  function heightPoint(name, x, z) {
    const col = Math.floor(x + 0.5), row = Math.floor(z + 0.5)
    const grid = tileGrid(name, col, row)
    const i = Math.max(0, Math.min(samples - 1, Math.floor((x - col + 0.5) * samples)))
    const j = Math.max(0, Math.min(samples - 1, Math.floor((z - row + 0.5) * samples)))
    return grid[j * samples + i]
  }

  return {
    samples,
    theme,
    height: (name, x, z) => theme(name).rise(x, z),
    tint: (name, x, z) => theme(name).tint(x, z),
    levelBoost: (name, h) => (h % 8) * theme(name).boost,
    tileGrid,
    heightPoint,
  }
}

const lands = new Map()
export function landForMap(map) {
  let land = lands.get(map)
  if (!land) {
    land = createLand(map.seed)
    if (lands.size >= 8) lands.delete(lands.keys().next().value)
    lands.set(map, land)
  }
  return land
}

export function flatGround(map, col, row) {
  if (row < 0 || row >= H) return false
  if (map.arena) return true
  if (map.area === 'range') return true
  if (map.area === 'camp') return campFlatTile(col, row)
  if (map.area === 'ruins') return row >= 8 && row <= 12
  return map.area === 'forest' && map.depth === 7 && yardClearing(col, row)
}

// Wooded tiles have a single level foundation. Open terrain adds the grid
// to the bank, except on cleared ground, tower beds and gate tiles.
export function terrainBase(map, id) {
  if (isForestMap(map)) return 0
  if (map.area === 'range') {
    const depth = typeof map.rangeDepthAt === 'function' ? map.rangeDepthAt(id) : 0
    return Number.isInteger(depth) && depth > 0 ? -depth : 0
  }
  if (typeof map.soilDepthAt === 'function') {
    const depth = map.soilDepthAt(id)
    return Number.isInteger(depth) && depth > 0 ? -depth : 0
  }
  const bank = (map.elevation[id] ?? 0) * 8
  if (!localTree(map, id)) return bank
  const col = x(id), row = y(id)
  if (flatGround(map, col, row)) return bank
  const land = landForMap(map), theme = groundTheme(map.area)
  return bank + (id >= W * H ? land.heightPoint(theme, col, row) : land.height(theme, col, row))
}

export function terrainGrid(map, id) {
  if (map.area === 'range') return map.rangeGrid?.(id) ?? null
  if (typeof map.soilGrid === 'function') return map.soilGrid(id)
  if (isForestMap(map)) return null
  if (id === START || id === END || localTree(map, id) || flatGround(map, x(id), y(id))) return null
  return landForMap(map).tileGrid(groundTheme(map.area), x(id), y(id))
}
