import { Batch, gate, unit, paint, random, casting, vane } from './voxels.js'
import { W, H, x, y, pads, START, END, sectorMap, seededRandom, hashSeed } from './world.js'

export const ravineClay = '#bb7551'
export const sunkenEarth = '#8f6e4a'
const sunkenFloor = '#6d8b45'
const sunkenPlanks = ['#a87744', '#9b6b3c', '#b5834d', '#8e6137']
const sunkenGrain = ['#c99c63', '#be9059', '#d2a66e']

function pine(b, r) {
  const height = 88 + r(88)
  b(0, 0, 0, 8, height, 8, '#5e4030')
  b(0, 0, 0, 12, 8, 12, '#443428')
  for (let j = 0; j < 5; j++) {
    const span = (5 - j) * 7 + r(5), y = height * (0.25 + 0.145 * j)
    const color = ['#204337', '#235442', '#326243', '#43764a', '#55854a'][j]
    b(0, y, 0, span, 0.17 * height, span * 0.77, color)
    b(0, y + 3, 0, span * 0.77, 0.17 * height, span, color)
  }
}

function grove(b, r) {
  const x = r(7) - 3,
    z = r(7) - 3,
    h = 8 + r(8)
  const pine = !r(3)
  const leaf = pine ? ['#395f49', '#486748'][r(2)] : ['#657c3c', '#516b3b', '#78863e', '#526f42'][r(4)]
  b(x, 0, z, 5, h + 9, 5, '#65452e')
  b(x, 0, z, 8, 3, 7, '#513c2c')
  for (let i = 0; i < 8; i++) {
    const a = Math.round(12 * Math.cos((i * Math.PI) / 4)),
      d = Math.round(12 * Math.sin((i * Math.PI) / 4))
    const height = 2 + r(4)
    b(a, 0, d, 6, height, 6, leaf, 0.64 + r(6) * 0.12)
    b(a + 1, height, d, 4, 2, 3, leaf, 1.3)
    if (!r(6)) b(a, height + 2, d, 2, 1, 2, '#d98949')
  }
  if (pine) {
    for (let i = 0; i < 5; i++) {
      const w = 24 - i * 4,
        y = h + i * 5
      b(x, y, z, w, 4, w - 8, leaf, 0.76 + i * 0.22)
      b(x, y + 1, z, w - 6, 4, w, leaf, 0.85 + i * 0.22)
      b(x, y + 4, z, w - 4, 2, w - 4, leaf, 1.05 + i * 0.22)
    }
    b(x, h + 26, z, 3, 4, 3, leaf, 2)
  } else {
    // Offset boughs and broken bands of light along the crown.
    for (let i = 0; i < 7; i++) {
      const a = x + Math.round(Math.cos(i * 2.4) * (10 - i)),
        d = z + Math.round(Math.sin(i * 2.4) * (10 - i))
      const y = h + i * 2 + r(3),
        w = 11 + r(5)
      b(a * 0.65, h - 2, d * 0.65, 4, 8, 4, '#604633')
      b(a, y, d, w, 8, w - 3, leaf, 0.62 + i * 0.11)
      b(a, y + 2, d, w - 3, 7, w, leaf, 0.75 + i * 0.12)
      b(a - 1, y + 9, d, w - 5, 2, w - 4, leaf, 1 + i * 0.13)
      b(a - 3, y + 11, d + 2, 4, 1, 3, leaf, 1.7 + i * 0.1)
    }
  }
}

// Seeded gradient (Perlin-style) basis noise and octaves, like Factorio's basis noise.
function createLand(seed) {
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
  function field(x, z) {
    const wx = fbm(x / 8 + 3.1, z / 8 + 7.4, 2)
    const wz = fbm(x / 8 + 11.7, z / 8 + 2.2, 2)
    const px = x + wx * 1.5, pz = z + wz * 1.5
    const base = fbm(px / 4 + 2.4, pz / 4 + 8.7, 2)
    const detail = fbm(px / 1.65 + 19, pz / 1.65 + 7, 2)
    const crest = ridge(px / 5.5 + 4.2, pz / 5.5 + 1.7)
    return base * 0.64 + detail * 0.28 + (crest - 0.55) * 0.3
  }
  // Calibrate the field so the five terrace bands keep the original land mix.
  const cuts = (() => {
    const values = []
    for (let z = 0; z < H; z += 0.5) for (let x = 0; x < W; x += 0.5) values.push(field(x, z))
    values.sort((a, b) => a - b)
    return [0.32, 0.56, 0.78, 0.93].map(q => values[Math.floor(q * (values.length - 1))])
  })()
  // Sample the same meadow light at shared corners, independent of tile boundaries.
  const meadowRate = 4, meadowCols = W * meadowRate + 1, meadowRows = H * meadowRate + 1
  const meadowTable = new Float32Array(meadowCols * meadowRows)
  for (let j = 0; j < meadowRows; j++)
    for (let i = 0; i < meadowCols; i++) {
      const x = i / meadowRate - 0.5, z = j / meadowRate - 0.5
      meadowTable[i + j * meadowCols] =
        1 + 0.3 * fbm(x / 8 + 51.3, z / 8 + 18.7, 2) + 0.1 * noise(x / 3 + 9.1, z / 3 + 4.6)
    }
  function meadow(x, z) {
    const fx = Math.max(0, Math.min(meadowCols - 1.0001, (x + 0.5) * meadowRate))
    const fz = Math.max(0, Math.min(meadowRows - 1.0001, (z + 0.5) * meadowRate))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j
    const p = i + j * meadowCols
    return lerp(
      lerp(meadowTable[p], meadowTable[p + 1], u),
      lerp(meadowTable[p + meadowCols], meadowTable[p + meadowCols + 1], u),
      v,
    )
  }
  // Voxel-sized samples let the hills form fine stepped silhouettes.
  const samples = 32
  function rise(x, z) {
    const v = field(x, z)
    return v < cuts[0] ? 0 : v < cuts[1] ? 1 : v < cuts[2] ? 2 : v < cuts[3] ? 3 : 4
  }
  const tileCache = []
  function tileGrid(id) {
    let grid = tileCache[id]
    if (!grid) {
      const size = unit / samples, tx = x(id), ty = y(id)
      grid = new Uint8Array(samples * samples)
      for (let j = 0; j < samples; j++) {
        const d = (j + 0.5) * size - unit / 2
        for (let i = 0; i < samples; i++) {
          const a = (i + 0.5) * size - unit / 2
          grid[j * samples + i] = rise(tx + a / unit, ty + d / unit)
        }
      }
      tileCache[id] = grid
    }
    return grid
  }
  return { noise, fbm, field, meadow, rise, tileGrid, samples }
}

const landMaps = new WeakMap()
function getLand(seed, area, depth, savedLane, routeVersion) {
  const map = sectorMap(seed, area, depth, savedLane, routeVersion)
  let land = landMaps.get(map)
  if (!land) {
    land = createLand(map.seed)
    landMaps.set(map, land)
  }
  return { map, land }
}

export function ruin(b, depth) {
  const brass = '#e3b45e', ash = '#37313a', timber = '#70422c', moss = '#74943f'
  const r = random(130 + depth)
  b(0, 0, 0, 31, 3, 31, '#66594e')
  for (let x = -12; x <= 12; x += 8)
    for (let z = -12; z <= 12; z += 8)
      b(x, 3, z, 7.7, 1, 7.7, '#aa9173', 0.7 + r(5) / 10)

  function pier(x, z, courses) {
    for (let i = 0; i < courses; i++)
      b(x, 4 + i*4, z, 8 + r(3), 4, 8 + r(3), '#b2a288', 0.7 + r(6) / 10)
    const top = 4 + courses*4
    b(x, top, z, 10, 2, 10, moss)
    for (let i = 0; i < 3; i++)
      b(x - 3 + i*3, top - 2, z + 3.5, 2, 3 + r(3), 3, '#4d7639')
  }
  pier(-11, -11, depth === 2 ? 3 : 6)
  pier(11, -11, depth === 3 ? 5 : 2)
  pier(-11, 11, 1)
  for (let i = 0; i < 10; i++)
    b(r(25) - 12, 4, 10 + r(5), 2 + r(4), 1 + r(3), 3, r(3) ? '#998875' : moss)

  if (depth === 1) {
    // Splintered watch platform, hanging ladder and loose hearthstone.
    b(10, 10, -10, 4, 18, 4, timber)
    b(0, 27, -10, 30, 3, 5, timber)
    for (let i = -3; i <= 3; i++) b(i*4, 30, -10, 3.8, 2, 8 + r(5), '#b67e50')
    for (const x of [-10, -4]) b(x, 8, -4, 1, 25, 1, timber)
    for (let i = 0; i < 6; i++) b(-7, 10 + 4*i, -4, 7, 1, 2, '#d6a467')
    b(-12, 32, -11, 2, 16, 2, timber)
    b(-6, 38, -11, 11, 8, 1, '#ac4932')
    b(-7, 39, -11, 2, 6, 1.4, brass)
    b(2, 4, 3, 15, 3, 12, ash)
    b(2, 7, 3, 12, 1, 9, '#e34c20')
    for (let i = 0; i < 3; i++) b(i*3 - 1, 8, 3, 2, 2 + r(4), 4, '#ffbe49')
    b(11, 4, 3, 6, 6, 12, '#c5b194')
  } else if (depth === 2) {
    // The broken roof lies on its side, its copper ribs still framing the lens.
    for (let i = 0; i < 5; i++)
      b(2, 4 + i*2, -10 + i*4, 20 - i*3, 5, 4, '#38768a')
    for (const x of [-7, 11]) {
      b(x, 4, 0, 3, 4, 28, timber)
      for (let i = 0; i < 5; i++) b(x, 7 + 3*i, 9 - i*3, 3, 4, 4, brass)
    }
    b(2, 8, 7, 8, 8, 8, '#74b9ce')
    b(2, 16, 7, 5, 2, 5, '#d4ffff')
    b(0, 4, -6, 4, 17, 4, timber)
    vane(b, 0, 21, -6)
  } else {
    // Soot-black flue, iron-bound doors and the smith's casting bench.
    for (let i = 0; i < 8; i++)
      b(7, 23 + i*4, -10, 10, 4, 10, i % 2 ? '#813f30' : '#9d5136')
    b(7, 55, -10, 13, 3, 12, ash)
    b(7, 58, -10, 8, 0.1, 7, '#171725')
    b(0, 4, -9, 18, 19, 9, ash)
    b(0, 5, -4, 10, 12, 2, '#b93c1c')
    b(0, 5, -3, 6, 7, 1, '#ffbb48')
    b(0, 21, -7, 27, 4, 12, '#a95837')
    for (const x of [-8, 8]) {
      b(x, 4, -2, 5, 16, 4, ash)
      for (const h of [6, 16]) b(x, h, -2, 6, 2, 5, '#747079')
    }
    for (let i = 0; i < 9; i++)
      b(-11 + Math.sin(i)*2, 26 - i*2, -3, 4, 3, 4, i % 2 ? moss : '#385f34')
    b(3, 4, 9, 21, 6, 8, timber)
    casting(b, 8, 10, 9)
    b(-2, 10, 9, 8, 1, 6, '#ba7950')
    b(-2, 11, 9, 5, 0.1, 4, ash)
  }
}

function sunkenVerge(b, r, count, zMin = -14, zMax = 14) {
  const span = Math.max(0, zMax - zMin)
  for (let k = 0; k < count; k++) {
    const a = r(27) - 13
    const d = zMin + r(span + 1)
    if (!r(4)) {
      const h = 2 + r(3), color = r(2) ? '#567740' : '#688c48'
      b(a, 0.05, d, 1.5, h, 1.5, color, 0.95)
      b(a + (r(2) ? 2 : -2), 0.05, d + 1, 1.3, Math.max(1, h - 1), 1.3, '#5d8244', 0.88)
      if (!r(4)) b(a + 0.5, 0.05 + h, d, 1.8, 1, 1.8, ['#edd482', '#f3e4bd', '#d58659'][r(3)], 1)
    } else {
      const color = r(5) ? (r(2) ? '#7d9a4d' : '#5c7c40') : '#7d6b40'
      b(a, 0.05 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), color, r(2) ? 1.15 : 0.84)
    }
  }
}

function sunkenBoardwalk(b, seed) {
  const r = seededRandom(seed)
  for (let p = 0; p < 3; p++) {
    const slot = -16 + (p + 0.5) * (32 / 3)
    const x = slot + (r(3) - 1) * 0.5
    const w = 6 + r(3), tone = sunkenPlanks[r(4)], grain = sunkenGrain[r(3)]
    const skip = r(9) === 0, th = 0.55 + r(3) * 0.07
    const len = 88 + r(9), z = (r(3) - 1) * 0.5
    if (skip) continue
    b(x, 0.2, z, w, th, len, tone, 1)
    b(x - w * 0.2, 0.2 + th, z, 1, 0.1, len - 8 - r(7), grain, 1)
    b(x + w * 0.2, 0.2 + th, z, 0.8, 0.1, len - 14 - r(9), grain, 0.94)
    b(x - w / 2 + 1.1, 0.2 + th, z - len / 2 + 4, 1.4, 0.14, 1.4, '#e5c07c', 1)
    b(x + w / 2 - 2.5, 0.2 + th, z + len / 2 - 5.4, 1.4, 0.14, 1.4, '#e5c07c', 1)
  }
}

function sunkenTrack(b, r, zStart, zDepth, count) {
  for (let k = 0; k < count; k++) {
    const w = 2 + r(7), depth = 1 + r(3)
    const a = -15 + w / 2 + r(31 - w)
    const d = zStart + depth / 2 + 0.5 + r(Math.max(1, zDepth - depth - 1))
    const color = ['#9b7850', '#836341', '#a47f57', '#7a5c3e', '#7f6d3f'][r(5)]
    b(a, 0.16 + k * 0.001, d, w, 0.055, depth, color, 0.94 + r(3) * 0.03)
  }
}

export function landscape(area, depth = 1, seed = 0, savedLane, site, routeVersion) {
  const { map, land } = getLand(seed, area, depth, savedLane, routeVersion)
  const { meadow, rise, tileGrid } = land
  const batches = []
  const groveTiles = map.tree
  const fenceAt = (col, row) => {
    if (col < 0 || col >= W || Math.abs(row - 10) !== 3) return false
    const id = row * W + col
    if (groveTiles[id]) return false
    if ((col + (row > 10 ? 3 : 0)) % 7 === 2) return true
    return hashSeed(map.seed, 0x66656e63, id) % 11 < 8
  }
  // Cull ground in small groups when looking down the lane.
  for (let a = 0; a < W; a += 6)
    for (let z = 0; z < H; z += 6) {
      const chunk = new Batch()
      for (let i = a; i < Math.min(W, a + 6); i++)
        for (let j = z; j < Math.min(H, z + 6); j++) {
          const id = j * W + i,
            r = seededRandom(hashSeed(map.seed, 47, id * 251)),
            b = chunk.at(i, j)
          const ruins = area === 'ruins'
          const tile = !ruins && map.terrain[id]
          const soil = map.lane?.[id] ? ravineClay : tile?.color ?? (ruins ? sunkenFloor : '#779e46')
          b(0, -26, 0, 32, 22, 32, '#90654b', 0.86 + r(5) * 0.05)
          const wooded = !!groveTiles[id]
          const bank = map.elevation[id] * 8
          const base = bank + (wooded ? rise(i, j) : 0)
          if (bank) {
            // Exposed rock breaks up the cut below the continuous turf.
            b(0, -5, 0, 32, bank + 3, 32, '#68594c')
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (i + dx < 0 || i + dx >= W || !map.lane[id + dx + dz * W]) continue
              for (let k = -12; k <= 12; k += 8) {
                const h = 2 + r(5), w = 5 + r(4), d = 3 + r(5)
                b(dx * 16 + dz * k, 0, dz * 16 + dx * k, dx ? d : w, h, dx ? w : d,
                  r(2) ? '#857663' : '#716354', 0.8 + r(5) / 10)
              }
            }
          }
          const bottom = bank ? bank - 2 : -5
          b(0, bottom, 0, 32, base - bottom, 32, soil, tile && !map.lane?.[id] ? 1 : meadow)
          if (wooded) {
            b(0, base + 0.1, 0, 26, 0, 26, '#546139')
            const tree = (area === 'camp' || ruins) && r(3) ? pine : grove
            const raised = (a, h, d, ...args) => b(a, base + h, d, ...args)
            if (id === site) ruin(raised, depth)
            else if (!i || !j || i === W - 1 || j === H - 1) {
              const dx = r(17) - 8, dz = r(17) - 8, size = 0.8 + r(55) / 100
              // Break up long stretches of impassable trees with low thickets.
              const height = tree === grove && !r(3) ? 0.45 : size
              tree((x, y, z, w, h, d, ...args) =>
                raised(dx + x * size, y * height, dz + z * size, w * size, h * height, d * size, ...args), r)
            } else tree(raised, r)
            continue
          }
          if (ruins) {
            const onRoad = j >= 8 && j <= 12
            if (onRoad) {
              let start = -16, depth = 32, edge = 0
              if (j === 8) {
                edge = 5 + r(4)
                start = -16 + edge
                depth = 32 - edge
              } else if (j === 12) {
                edge = 5 + r(4)
                depth = 32 - edge
              }
              b(0, 0, start + depth / 2, 32, 0.16, depth, sunkenEarth, 1)
              sunkenTrack(b, r, start, depth, j === 8 || j === 12 ? 12 : 5)
              if (j === 10) sunkenBoardwalk(b, hashSeed(map.seed, 0x706c616e, i))
              if (j === 8) sunkenVerge(b, r, 3, -14, start - 2)
              else if (j === 12) sunkenVerge(b, r, 3, 18 - edge, 14)
              if (pads.includes(id)) {
                b(0, 0.5, 0, 30, 1, 30, '#ffc65e')
                b(0, 1.5, 0, 26, 0.9, 26, '#5d3c26')
                for (let k = -2; k <= 2; k++)
                  b(0, 2.4, k * 5.2, 25, 0.3, 4.4, k % 2 ? '#8a5b37' : '#7c5031')
                b(0, 2.7, 0, 16, 0.65, 4.6, '#ffdc7f')
                b(0, 2.7, 0, 4.6, 0.65, 16, '#ffdc7f')
              }
            } else {
              sunkenVerge(b, r, 12)
              const fence = fenceAt(i, j)
              if (fence) {
                const before = fenceAt(i - 1, j), after = fenceAt(i + 1, j)
                b(0, 5, 0, 32, 2.4, 2.4, '#8a5e3b', 1)
                b(0, 10, 0, 32, 2.2, 2.2, '#795235', 1)
                if (!r(5)) b(r(10) - 5, 12.2, 0, 9 + r(5), 1.1, 2.8, '#5f7d44', 1)
                const post = (px) => {
                  const h = 13 + r(3)
                  b(px, 0, 0, 5.4, h, 5.4, r(2) ? '#6c462c' : '#785030', 1)
                  b(px, h, 0, 6.6, 1.5, 6.6, '#9a6a3f', 1)
                }
                const waypost = (i + (j > 10 ? 3 : 0)) % 7 === 2
                if (waypost) {
                  const dir = j < 10 ? 1 : -1
                  b(0, 0, 0, 6.5, 26, 6.5, '#5b3b26', 1)
                  b(0, 26, 0, 8.5, 2, 8.5, '#7b5133', 1)
                  b(0, 21.5, dir * 5, 3.4, 3.4, 12, '#4b3020', 1)
                  b(0, 19.7, dir * 10, 8, 2.2, 8, '#593c28', 1)
                  b(0, 11.8, dir * 10, 6.4, 7.9, 6.4, '#ffd370', 1)
                  b(0, 10.4, dir * 10, 7.4, 1.5, 7.4, '#4b3020', 1)
                } else if (i % 3 === 0) post(0)
                if (!before) post(-14)
                if (!after) post(14)
              } else if (r(5) === 0) {
                const w = 8 + r(4), h = 4 + r(3), sx = r(9) - 4, sz = r(9) - 4
                b(sx, 0, sz, w, h, w, '#68462c', 1)
                b(sx, h, sz, w - 1.6, 1.2, w - 1.6, '#a17a50', 1)
                b(sx, h + 1.2, sz, 2.4, 0.8, 2.4, '#7c5837', 1)
                if (!r(2)) b(sx, h + 1.2, sz, w - 3, 1, 2.2, '#5f7d44', 1)
              }
            }
            if (id === END) gate(chunk.at(i + 0.54, j), true)
            continue
          }
          if (!tile || map.lane?.[id])
            for (let k = 0; k < 36; k++) {
              const a = r(30) - 15,
                d = r(30) - 15
              const light = meadow(i + a / unit, j + d / unit)
              b(a, bank + 0.055 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), soil, light * (r(2) ? 1.35 : 0.72))
            }
          if (id === END && area !== 'camp') gate(chunk.at(i + 0.54, j), true)
        }
      batches.push(chunk)
    }
  const portal = area === 'ruins' || area === 'camp' ? null : new Batch()
  if (portal) gate(portal.at(-0.23, y(START)), false)
  // Only the two exposed ends need corners. Journey hides these caps as
  // neighbours appear, while the long banks continue across every block.
  const sides = woodland(map, 0)
  const ends = [-1, 1].map(sign => woodland(map, sign))
  return { batches, portal, sides, ends }
}

export const nightMist = '#0b151d'

function woodland(map, sign) {
  const woods = new Batch()
  const r = seededRandom(hashSeed(map.seed, 341, sign))
  const depth = 8
  const mist = paint(nightMist)
  function plant(col, row, distance) {
    const tile = Math.max(0, Math.min(H - 1, row)) * W + Math.max(0, Math.min(W - 1, col))
    const ground = woods.at(col, row)
    const bank = Math.max(0, map.elevation[tile] * 8 - distance * 5)
    const b = (x, y, z, ...args) => ground(x, y + bank, z, ...args)
    const road = sign && row === y(START)
    const clearing = !map.tree[tile] && distance < 1 + hashSeed(map.seed, tile) % 3 && !road
    const grass = map.area === 'ruins' ? sunkenFloor : '#779e46'
    ground(0, -1, 0, unit, bank + 1, unit, road ? '#526143' : clearing ? grass : '#506139', distance ? 0.7 : 1)
    if (road) {
      b(0, 0.1, 0, unit, 0, 13, '#857452')
      return
    }
    const a = r(21) - 10, d = r(21) - 10
    const nearGate = sign && Math.abs(row - y(START)) === 1
    if (clearing && r(distance ? 2 : 5)) {
      for (let k = 0; k < 9; k++)
        b(r(28) - 14, 0, r(28) - 14, 3 + r(4), 1 + r(4), 4, grass, 0.65 + r(10) / 10)
      return
    }
    if ((map.area === 'ruins' || map.area === 'camp') && !nearGate && (sign ? r(3) === 0 : r(3))) {
      pine(woods.at(col + a / unit, row + d / unit), r)
      return
    }
    if (!distance) {
      // Scatter the same trees as the playable woods along the verge.
      const scale = 0.7 + r(9) / 10
      const height = nearGate ? 0.55 : scale
      grove((x, y, z, w, h, depth, ...args) =>
        b(a + x * scale, y * height, d + z * scale, w * scale, h * height, depth * scale, ...args), r)
      return
    }
    const h = 8 + r(13) + Math.min(3, distance) * r(9)
    const span = 28 + r(19)
    const conifer = !r(3)
    const leaf = conifer ? '#35634c' : ['#526f42', '#617b40', '#406641'][r(3)]
    b(a, 0, d, 6, h, 6, '#51402d')
    for (let k = 0; k < 4; k++) {
      const w = span * (1 - k * (conifer ? 0.23 : 0.16))
      const step = conifer ? 8 : 5
      b(a + r(5) - 2, h + k * step, d + r(5) - 2, w, step + 1, w * 0.78, leaf, 0.5 + k * 0.22)
      b(a, h + k * step + 2, d, w * 0.7, step, w, leaf, 0.55 + k * 0.24)
    }
  }
  for (let i = 0; i < depth; i++) {
    if (sign) {
      for (let j = -depth; j < H + depth; j++)
        plant(sign < 0 ? -1 - i : W + i, j, i)
    } else {
      for (let j = 0; j < W; j++) {
        plant(j, -1 - i, i)
        plant(j, H + i, i)
      }
    }
  }

  // Bake the falloff into unlit vertex colours so even the last sunlit
  // treetops disappear into exactly the scene background. The waves are
  // periodic across blocks and continuous where the banks meet the caps.
  const { vertices, colors, normals } = woods
  for (let i = 0; i < vertices.length; i += 3) {
    const u = vertices[i], v = vertices[i + 2]
    const dx = sign ? Math.max(0, -0.5 - u, u - W + 0.5) : 0
    const dz = Math.max(0, -0.5 - v, v - H + 0.5)
    const phase = (u + 0.5) * 2 * Math.PI / W
    const reach = 5 + Math.sin(phase * 2 + v * 0.67) + 0.65 * Math.cos(phase * 5 - v * 1.3)
    const t = Math.min(1, Math.hypot(dx, dz) / reach)
    const visibility = (1 - t * t * (3 - 2 * t)) ** 2
    const light = 0.72 + normals[i + 1] * 0.38 + normals[i + 2] * 0.16
    colors[i] = mist.r + (colors[i] * light - mist.r) * visibility
    colors[i + 1] = mist.g + (colors[i + 1] * light - mist.g) * visibility
    colors[i + 2] = mist.b + (colors[i + 2] * light - mist.b) * visibility
  }
  return woods
}

function grassland(batch, towers, map, land) {
  const { meadow, rise, tileGrid, samples } = land
  const columns = W * samples, rows = H * samples
  const heights = new Uint8Array(columns * rows)
  const surfaces = new Uint8Array(columns * rows)
  const index = (i, j) => i + j * columns
  const heightAt = (i, j) => (i < 0 || j < 0 || i >= columns || j >= rows ? 0 : heights[index(i, j)])
  const surfaceAt = (i, j) => (i < 0 || j < 0 || i >= columns || j >= rows ? 0 : surfaces[index(i, j)])
  function ground(a, b) {
    const i = Math.floor((a + 0.5) * samples), j = Math.floor((b + 0.5) * samples)
    return heightAt(i, j) / unit
  }
  const palette = [null], surfaceIds = new Map()
  const surfaceId = hex => {
    let id = surfaceIds.get(hex)
    if (id === undefined) {
      id = palette.length
      palette.push(paint(hex))
      surfaceIds.set(hex, id)
    }
    return id
  }
  const grassId = surfaceId('#779e46'), clayId = surfaceId(ravineClay)
  const treeSet = map.tree, towerSet = new Set(towers.map(t => t.i))
  // Each eight-voxel bank step carries another zero to four voxels of meadow.
  const relief = h => h % 8
  const tint = h => (u, v) => meadow(u, v) * (1 + relief(h) * 0.065)
  const flat = () => 1
  // Highest surface under a small flat decoration, clamped to its own tile.
  function place(tx, ty, u, v, w, d) {
    let h = 0
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
      const uu = Math.max(tx - 0.5 + 1e-3, Math.min(tx + 0.5 - 1e-3, u + (sx * w) / (2 * unit)))
      const vv = Math.max(ty - 0.5 + 1e-3, Math.min(ty + 0.5 - 1e-3, v + (sz * d) / (2 * unit)))
      h = Math.max(h, ground(uu, vv))
    }
    return h * unit
  }
  // Build the surface mesh before placing decorations.
  {
    for (let id = 0; id < W * H; id++) {
      const bank = map.elevation[id] * 8
      if (bank && (treeSet[id] || towerSet.has(id))) {
        for (let j = 0; j < samples; j++) {
          const row = index(x(id) * samples, y(id) * samples + j)
          heights.fill(bank, row, row + samples)
        }
      }
      if (treeSet[id] || towerSet.has(id) || id === START || id === END) continue
      const special = map.terrain[id]
      const sid = map.lane?.[id] ? clayId : special ? surfaceId(special.color) : grassId
      const grid = tileGrid(id), tx = x(id), ty = y(id)
      for (let j = 0; j < samples; j++) {
        const row = index(tx * samples, ty * samples + j)
        heights.set(grid.subarray(j * samples, (j + 1) * samples), row)
        if (bank) for (let k = row; k < row + samples; k++) heights[k] += bank
        surfaces.fill(sid, row, row + samples)
      }
    }
    const face = (points, normal, lights, color) => {
      const offset = batch.vertices.length / 3
      for (let k = 0; k < 4; k++) {
        const [u, h, v] = points[k]
        batch.vertices.push(u, h, v)
        batch.normals.push(...normal)
        const light = lights[k]
        batch.colors.push(color.r * light, color.g * light, color.b * light)
      }
      batch.indices.push(offset, offset + 1, offset + 2, offset, offset + 2, offset + 3)
    }
    // Greedy top rectangles capped at eight voxels keep surface lighting smooth
    // while culling the hidden faces an individual voxel box would waste.
    const cap = 8
    const used = new Uint8Array(columns * rows)
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const p = index(i, j), sid = surfaces[p]
        if (!sid || used[p]) continue
        const h = heights[p]
        if (h <= 0 || (map.lane && !relief(h))) continue
        let w = 1
        while (w < cap && i + w < columns) {
          const q = index(i + w, j)
          if (surfaces[q] !== sid || heights[q] !== h || used[q]) break
          w++
        }
        let d = 1
        outer: while (d < cap && j + d < rows) {
          for (let k = 0; k < w; k++) {
            const q = index(i + k, j + d)
            if (surfaces[q] !== sid || heights[q] !== h || used[q]) break outer
          }
          d++
        }
        for (let v = 0; v < d; v++) for (let u = 0; u < w; u++) used[index(i + u, j + v)] = 1
        const u0 = i / samples - 0.5, u1 = (i + w) / samples - 0.5
        const v0 = j / samples - 0.5, v1 = (j + d) / samples - 0.5
        const y = h / unit, shade = sid === grassId || sid === clayId ? tint(h) : flat
        face(
          [[u0, y, v0], [u0, y, v1], [u1, y, v1], [u1, y, v0]],
          [0, 1, 0],
          [shade(u0, v0), shade(u0, v1), shade(u1, v1), shade(u1, v0)],
          palette[sid],
        )
      }
    // Only emit sides where the neighbouring height drops away.
    const wall = (ua, va, ub, vb, low, high, normal, shade, color) => {
      // Rock and turf below the bank top are already in the static landscape.
      if (map.lane) low = Math.max(low, high - relief(high))
      const bottom = low / high
      const l0 = shade(ua, va), l1 = shade(ub, vb)
      face(
        [[ua, low / unit, va], [ua, high / unit, va], [ub, high / unit, vb], [ub, low / unit, vb]],
        normal,
        [l0 * (0.69 + 0.31 * bottom), l0, l1, l1 * (0.69 + 0.31 * bottom)],
        color,
      )
    }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const p = index(i, j), sid = surfaces[p]
        if (!sid) continue
        const h = heights[p]
        if (h <= 0 || (map.lane && !relief(h))) continue
        const u0 = i / samples - 0.5, u1 = (i + 1) / samples - 0.5
        const v0 = j / samples - 0.5, v1 = (j + 1) / samples - 0.5
        const shade = sid === grassId || sid === clayId ? tint(h) : flat, color = palette[sid]
        const east = heightAt(i + 1, j), west = heightAt(i - 1, j)
        const south = heightAt(i, j + 1), north = heightAt(i, j - 1)
        if (east < h) wall(u1, v0, u1, v1, east, h, [1, 0, 0], shade, color)
        if (west < h) wall(u0, v1, u0, v0, west, h, [-1, 0, 0], shade, color)
        if (south < h) wall(u1, v1, u0, v1, south, h, [0, 0, 1], shade, color)
        if (north < h) wall(u0, v0, u1, v0, north, h, [0, 0, -1], shade, color)
      }
  }
  for (let id = 0; id < W * H; id++) {
    if (treeSet[id]) continue
    const b = batch.at(x(id), y(id))
    const tx = x(id), ty = y(id)
    const special = map.terrain[id]
    if (map.lane?.[id]) {
      // Gravel covers the entire cut, independent of the current raider route.
      if (towerSet.has(id)) continue
      const r = seededRandom(hashSeed(map.seed, 813, id))
      for (let k = 0; k < 9; k++) {
        const a = r(27) - 13, d = r(27) - 13
        const w = 2 + r(4), depth = 1 + r(3)
        const h = place(tx, ty, tx + a / unit, ty + d / unit, w, depth)
        b(a, h - 1, d, w, 1.25 + r(2) * 0.5, depth, r(3) ? '#996149' : '#dfa97d')
      }
      // Bog slows still apply here. Tower range bonuses require a build site.
      if (!(special?.speed < 1)) continue
    }
    if (special) {
      const r = seededRandom(hashSeed(map.seed, 503, id * 263))
      for (let k = 0; k < 36; k++) {
        const a = r(30) - 15, d = r(30) - 15
        const w = 1 + r(3), dep = 1 + r(2)
        const light = r(2) ? 1.35 : 0.72
        const u = tx + a / unit, v = ty + d / unit
        b(a, place(tx, ty, u, v, w, dep) + 0.055 + k * 0.001, d, w, 0, dep, special.color, light)
      }
      for (const s of [-1, 1])
        for (let k = 0; k < 5; k++) {
          const a = s * (k * 3 + 1)
          const d = special.range ? 3 * k - 6 : Math.round(2 * Math.sin(k * 2))
          const u = tx + a / unit, v = ty + d / unit
          b(a, place(tx, ty, u, v, 4, 3) + 0.3, d, 4, 0, 3, special.range ? '#996339' : '#366665')
        }
      continue
    }
    if (!towerSet.has(id)) {
      // Keep grass flecks at the old per-tile density instead of one per voxel.
      const fleck = seededRandom(hashSeed(map.seed, 437, id * 731))
      const decor = 4, coarse = unit / decor
      for (let j = 0; j < decor; j++) {
        const d = (j + 0.5) * coarse - unit / 2
        for (let i = 0; i < decor; i++) {
          const a = (i + 0.5) * coarse - unit / 2
          if (!rise(tx + a / unit, ty + d / unit)) continue
          for (let k = 0; k < 2; k++) {
            const fa = a + fleck(5) - 2, fd = d + fleck(5) - 2
            const fw = 1 + fleck(3), fd2 = 1 + fleck(2)
            const u = tx + fa / unit, v = ty + fd / unit
            const ci = Math.floor((u + 0.5) * samples), cj = Math.floor((v + 0.5) * samples)
            if (surfaceAt(ci, cj) !== grassId) continue
            const h = ground(u, v) * unit
            if (!h) continue
            b(fa, h + 0.06 + k * 0.02, fd, fw, 0, fd2, '#779e46', tint(h)(u, v) * (k ? 1.3 : 0.72))
          }
        }
      }
    }
    if (map.terrain[id] || towerSet.has(id)) continue
    const flower = map.flora[id]
    if (!flower) continue
    const { a, d, bloom, petal, heights } = flower
    for (let k = -1; k <= 1; k++) {
      const height = heights[k + 1]
      const base = ground(tx + (a + k * 3) / unit, ty + (d + k) / unit) * unit
      b(a + k * 3, base - 1, d + k, 1, height + 1, 1, '#586b32')
      b(a + k * 3 + 1, base + 1, d + k, 2, 1, 1, '#a4ab52')
      if (bloom) {
        b(a + k * 3, base + height, d + k, 3, 1, 1, petal)
        b(a + k * 3, base + height, d + k, 1, 1, 3, petal)
        b(a + k * 3, base + height + 1, d + k, 1, 0.5, 1, '#ffce67')
      } else if (id % 5 === 0) {
        b(a + k * 3, base + height, d + k, 3, 2, 3, '#b64328')
        b(a + k * 3, base + height + 2, d + k, 1, 0.3, 1, '#f2dfaf')
      }
    }
  }
  return ground
}

function gridLines(ground, lane) {
  const lines = []
  // Low meadows at the ends are buildable too. Hide only the road interior.
  const bank = (i, j) => i >= 0 && i < W && j >= 0 && j < H && !lane[j * W + i]
  const step = 1 / unit
  for (let i = 0; i <= W; i++) {
    const a = i - 0.5
    let start = -0.5, last = 0
    for (let j = 0; j < H * unit; j++) {
      const b = j * step - 0.5
      const row = Math.floor(j / unit)
      const h = lane && !bank(i - 1, row) && !bank(i, row)
        ? 0 : Math.max(ground(a - step, b), ground(a, b)) + 0.02
      if (j && h !== last) {
        if (last) lines.push(a, last, start, a, last, b)
        start = b
      }
      last = h
    }
    if (last) lines.push(a, last, start, a, last, H - 0.5)
  }
  for (let j = 0; j <= H; j++) {
    const b = j - 0.5
    let start = -0.5, last = 0
    for (let i = 0; i < W * unit; i++) {
      const a = i * step - 0.5
      const col = Math.floor(i / unit)
      const h = lane && !bank(col, j - 1) && !bank(col, j)
        ? 0 : Math.max(ground(a, b - step), ground(a, b)) + 0.02
      if (i && h !== last) {
        if (last) lines.push(start, last, b, a, last, b)
        start = a
      }
      last = h
    }
    if (last) lines.push(start, last, b, W - 0.5, last, b)
  }
  return lines
}

export function turf(towers, area, seed = 0, depth = 1, savedLane, routeVersion) {
  const { map, land } = getLand(seed, area, depth, savedLane, routeVersion)
  const mesh = new Batch()
  const ground = grassland(mesh, towers, map, land)
  return { mesh, ground, lines: gridLines(ground, map.lane) }
}
