import { Batch, gate, unit, paint } from './voxels.js'
import { W, H, x, y, pads, START, END, sectorMap, seededRandom, hashSeed } from './world.js'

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
function getLand(seed, area, depth) {
  const map = sectorMap(seed, area, depth)
  let land = landMaps.get(map)
  if (!land) {
    land = createLand(map.seed)
    landMaps.set(map, land)
  }
  return { map, land }
}

export function landscape(area, depth = 1, seed = 0) {
  const { map, land } = getLand(seed, area, depth)
  const { meadow, rise, tileGrid } = land
  const batches = []
  const groveTiles = map.tree
  // Cull ground in small groups when looking down the lane.
  for (let a = 0; a < W; a += 6)
    for (let z = 0; z < H; z += 6) {
      const chunk = new Batch()
      for (let i = a; i < Math.min(W, a + 6); i++)
        for (let j = z; j < Math.min(H, z + 6); j++) {
          const id = j * W + i,
            r = seededRandom(hashSeed(map.seed, 47, id * 251)),
            b = chunk.at(i, j)
          const lane = area === 'ruins'
          const tile = !lane && map.terrain[id]
          const grass = tile?.color ?? '#779e46'
          b(0, -26, 0, 32, 22, 32, '#90654b', 0.86 + r(5) * 0.05)
          const wooded = !!groveTiles[id]
          const paved = lane && !wooded
          const pillar = lane && Math.abs(j - 10) === 3 && i % 3 !== 0
          const base = wooded && !pillar && area !== 'ravine' ? rise(i, j) : 0
          b(0, -5, 0, 32, 5 + base, 32, paved ? '#434f50' : grass, paved || tile ? 1 : meadow)
          if (wooded && !pillar) {
            b(0, base + 0.1, 0, 26, 0, 26, '#546139')
            grove((a, h, d, ...args) => b(a, base + h, d, ...args), r)
          }
          if (pillar) {
            const h = 2 + r(6)
            for (let k = 0; k < h; k++)
              b(0, k * 6, 0, k === 0 ? 25 : 17, 6, 17, '#70807c', 0.8 + r(4) / 10)
            b(0, h * 6, 0, 21, 3, 21, '#91a576')
            b(5, h * 6 + 3, 3, 9, 2, 14, '#566d45')
          }
          if (wooded) continue
          if (area === 'ravine' && map.elevation[id] > 0) {
            const level = map.elevation[id], h = level * 8
            b(0, 0, 0, 32, h - 2, 32, '#66605b')
            const lower = (dc, dr) => {
              const c = i + dc, rw = j + dr
              return c >= 0 && c < W && rw >= 0 && rw < H && map.elevation[rw * W + c] < level
            }
            // Stop buttresses below the top slab so their upper faces never
            // sit in the slab plane and z-fight on the raised banks.
            const buttress = h - 3
            if (lower(0, 1))
              for (const dx of [-8, 8])
                b(dx, 0, 14, 15, buttress, 5, '#817769', 0.8 + r(5) / 10)
            if (lower(0, -1))
              for (const dx of [-8, 8])
                b(dx, 0, -14, 15, buttress, 5, '#817769', 0.8 + r(5) / 10)
            if (lower(1, 0))
              for (const dz of [-8, 8])
                b(14, 0, dz, 5, buttress, 15, '#817769', 0.8 + r(5) / 10)
            if (lower(-1, 0))
              for (const dz of [-8, 8])
                b(-14, 0, dz, 5, buttress, 15, '#817769', 0.8 + r(5) / 10)
            b(0, h - 2, 0, 32, 2, 32, h === 8 ? '#b29975' : grass)
            b(0, h, 0, 30, 0.1, 30, h === 8 ? '#cfb588' : grass, 0.95 + r(3) / 20)
            continue
          }
          if (lane) {
            for (const a of [-8, 8]) for (const d of [-8, 8])
              b(a, 0, d, 15, 0.25, 15, '#82918b', 0.77 + r(5) / 10)
            if (pads.includes(id)) {
              b(0, 0.5, 0, 30, 1, 30, '#ffc65e')
              b(0, 1.5, 0, 26, 1, 26, '#605142')
              b(0, 2.5, 0, 16, 1, 5, '#ffdc7f')
              b(0, 2.5, 0, 5, 1, 16, '#ffdc7f')
            }
            if (j === 10) b(0, 0.4, 0, 21, 0, 2, '#c7b77e')
            if (Math.abs(j - 10) === 2)
              b(0, 0.25, Math.sign(j - 10) * 12, 31, 1, 5, '#cab785')
            continue
          }
          const raised = tile && area !== 'ravine'
          if (!raised)
            for (let k = 0; k < 36; k++) {
              const a = r(30) - 15,
                d = r(30) - 15
              const light = tile ? 1 : meadow(i + a / unit, j + d / unit)
              b(a, 0.055 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), grass, light * (r(2) ? 1.35 : 0.72))
            }
          if (tile && !raised) {
            for (let s = -1; s <= 1; s += 2)
              for (let k = 0; k < 5; k++)
                b(
                  s * (k * 3 + 1),
                  0.3,
                  tile.range ? 3 * k - 6 : Math.round(2 * Math.sin(k * 2)),
                  4,
                  0,
                  3,
                  tile.range ? '#996339' : '#366665',
                )
          }
          if (id === END) gate(chunk.at(i + 0.54, j), true)
        }
      batches.push(chunk)
    }
  const portal = area === 'ruins' ? null : new Batch()
  if (portal) gate(portal.at(-0.23, y(START)), false)
  // Separate end caps so adjacent stretches can meet as the camera scrolls.
  const ends = [-1, 1].map(sign => {
    const woods = new Batch()
    const r = seededRandom(hashSeed(map.seed, 341, sign < 0 ? 0 : 1))
    for (let i = 0; i < 13; i++) {
      const a = sign < 0 ? -1 - i : W + i
      for (let j = -8; j < H + 8; j++) {
        const b = woods.at(a, j)
        if (j === 10) {
          b(0, -3, 0, 32, 3, 32, '#526143')
          b(0, 0.1, 0, 32, 0, 13, '#857452')
        } else {
          const h = 14 + r(23)
          const color = r(2) ? '#365740' : '#49673d'
          b(0, -4, 0, 32, h, 32, color, 0.8)
          b(0, h - 4, 0, 24, 6, 24, color)
          b(0, h + 2, 0, 14, 5, 14, color, 1.2)
        }
      }
    }
    return woods
  })
  return { batches, portal, ends }
}

// Rebuild the turf with the route so hills carry through grass, special tiles and walkways.
function grassland(batch, route, towers, area, map, land) {
  const { meadow, rise, tileGrid, samples } = land
  const size = unit / samples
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
  const palette = [null], lifts = [0], surfaceIds = new Map()
  const surfaceId = (hex, lift = 0) => {
    const key = hex + '|' + lift
    let id = surfaceIds.get(key)
    if (id === undefined) {
      id = palette.length
      palette.push(paint(hex))
      lifts.push(lift)
      surfaceIds.set(key, id)
    }
    return id
  }
  const grassId = surfaceId('#779e46')
  const woodLift = 0.19
  const woodDark = surfaceId('#987347', woodLift)
  const woodSeam = surfaceId('#ab865a', woodLift)
  const woodTop = ['#c69e69', '#cda572', '#cba473'].map(c => surfaceId(c, woodLift))
  const treeSet = map.tree, towerSet = new Set(towers.map(t => t.i)), routeSet = new Set(route)
  const tint = h => (u, v) => meadow(u, v) * (1 + h * 0.065)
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
  if (area !== 'ravine') {
    for (let id = 0; id < W * H; id++) {
      if (treeSet[id] || towerSet.has(id) || id === START || id === END) continue
      const special = map.terrain[id]
      const sid = special ? surfaceId(special.color) : grassId
      const grid = tileGrid(id), tx = x(id), ty = y(id)
      for (let j = 0; j < samples; j++) {
        const row = index(tx * samples, ty * samples + j)
        heights.set(grid.subarray(j * samples, (j + 1) * samples), row)
        surfaces.fill(sid, row, row + samples)
      }
    }
    // Paint the walkway plank pattern into the surface, including flat entry tiles.
    for (let n = 0; n < route.length - 1; n++) {
      const from = route[n], to = route[n + 1]
      const xi = x(from), yi = y(from)
      const dx = x(to) - xi, dz = y(to) - yi
      if (Math.abs(dx) + Math.abs(dz) !== 1) continue
      const first = n === 0, last = n === route.length - 2
      for (const id of [from, to]) {
        if (map.terrain[id] || treeSet[id] || towerSet.has(id)) continue
        const tx = x(id), ty = y(id)
        for (let j = 0; j < samples; j++) {
          const d = (j + 0.5) * size - unit / 2
          for (let i = 0; i < samples; i++) {
            const a = (i + 0.5) * size - unit / 2
            const u = tx + a / unit, v = ty + d / unit
            const s = ((u - xi) * dx + (v - yi) * dz) * unit
            if (first ? s < -16 : s < 0) continue
            if (last ? s > 48 : s > 32) continue
            const across = (-(u - xi) * dz + (v - yi) * dx) * unit
            if (Math.abs(across) >= 8) continue
            let sid
            if (Math.abs(across) >= 5.5)
              sid = ((Math.floor(s) * 5 + Math.floor(across) * 7 + n * 3) & 15) === 0 ? woodSeam : woodDark
            else if (((Math.floor(s) % 8) + 8) % 8 === 0) sid = woodSeam
            else {
              const band = Math.floor(s / 8) + n
              sid = woodTop[((band % woodTop.length) + woodTop.length) % woodTop.length]
            }
            surfaces[index(tx * samples + i, ty * samples + j)] = sid
          }
        }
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
        const h = heights[p], top = h + lifts[sid]
        if (top <= 0) continue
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
        const y = top / unit, shade = sid === grassId ? tint(h) : flat
        face(
          [[u0, y, v0], [u0, y, v1], [u1, y, v1], [u1, y, v0]],
          [0, 1, 0],
          [shade(u0, v0), shade(u0, v1), shade(u1, v1), shade(u1, v0)],
          palette[sid],
        )
      }
    // Only emit sides where the neighbouring height drops away.
    const wall = (ua, va, ub, vb, low, high, normal, shade, color) => {
      const bottom = low / high
      const l0 = shade(ua, va), l1 = shade(ub, vb)
      face(
        [[ua, low / unit, va], [ua, high / unit, va], [ub, high / unit, vb], [ub, low / unit, vb]],
        normal,
        [l0 * (0.69 + 0.31 * bottom), l0, l1, l1 * (0.69 + 0.31 * bottom)],
        color,
      )
    }
    const topAt = (i, j) => {
      const sid = surfaceAt(i, j)
      return sid ? heightAt(i, j) + lifts[sid] : 0
    }
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < columns; i++) {
        const p = index(i, j), sid = surfaces[p]
        if (!sid) continue
        const h = heights[p], top = h + lifts[sid]
        if (top <= 0) continue
        const u0 = i / samples - 0.5, u1 = (i + 1) / samples - 0.5
        const v0 = j / samples - 0.5, v1 = (j + 1) / samples - 0.5
        const shade = sid === grassId ? tint(h) : flat, color = palette[sid]
        const east = topAt(i + 1, j), west = topAt(i - 1, j)
        const south = topAt(i, j + 1), north = topAt(i, j - 1)
        if (east < top - 1e-6) wall(u1, v0, u1, v1, east, top, [1, 0, 0], shade, color)
        if (west < top - 1e-6) wall(u0, v1, u0, v0, west, top, [-1, 0, 0], shade, color)
        if (south < top - 1e-6) wall(u1, v1, u0, v1, south, top, [0, 0, 1], shade, color)
        if (north < top - 1e-6) wall(u0, v0, u1, v0, north, top, [0, 0, -1], shade, color)
      }
  }
  for (let id = 0; id < W * H; id++) {
    if (treeSet[id]) continue
    const b = batch.at(x(id), y(id))
    const tx = x(id), ty = y(id)
    const special = area !== 'ravine' ? map.terrain[id] : null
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
    if (area !== 'ravine' && !map.terrain[id] && !towerSet.has(id)) {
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
    if (map.terrain[id] || towerSet.has(id) || routeSet.has(id)) continue
    const flower = map.flora[id]
    if (!flower) continue
    const { a, d, bloom, petal, heights } = flower
    for (let k = -1; k <= 1; k++) {
      const height = heights[k + 1]
      const base = ground(tx + (a + k * 3) / unit, ty + (d + k) / unit) * unit
      b(a + k * 3, base - 1, d + k, 1, height + 1, 1, '#586b32')
      b(a + k * 3 + 1, base + 1, d + k, 2, 1, 1, '#a4ab52')
      if (bloom) b(a + k * 3, base + height, d + k, 2, 1, 2, petal)
    }
  }
  return ground
}

function gridLines(ground) {
  const lines = []
  const step = 1 / 32
  for (let i = 0; i <= W; i++) {
    const a = i - 0.5
    let start = -0.5, last = 0
    for (let j = 0; j < H * 32; j++) {
      const b = j * step - 0.5
      const h = Math.max(ground(a - step, b), ground(a, b)) + 0.02
      if (j && h !== last) {
        lines.push(a, last, start, a, last, b)
        start = b
      }
      last = h
    }
    lines.push(a, last, start, a, last, H - 0.5)
  }
  for (let j = 0; j <= H; j++) {
    const b = j - 0.5
    let start = -0.5, last = 0
    for (let i = 0; i < W * 32; i++) {
      const a = i * step - 0.5
      const h = Math.max(ground(a, b - step), ground(a, b)) + 0.02
      if (i && h !== last) {
        lines.push(start, last, b, a, last, b)
        start = a
      }
      last = h
    }
    lines.push(start, last, b, W - 0.5, last, b)
  }
  return lines
}

export function road(route, towers, area, seed = 0, depth = 1) {
  const { map, land } = getLand(seed, area, depth)
  const path = new Batch()
  if (area === 'ravine')
    for (const [i, sign] of [[START, -1], [END, 1]]) {
      const b = path.at(x(i), y(i))
      b(sign * 8, 0.1, 0, 16, 0, 14, '#987347')
      b(sign * 8, 0.2, 0, 16, 0, 11, '#c69e69')
    }
  const ground = grassland(path, route, towers, area, map, land)
  if (area === 'ravine') {
    // The ravine lane keeps its flat wooden bridge between the stepped banks.
    for (let n = 0; n < route.length - 1; n++) {
      const i = route[n], j = route[n + 1], dx = x(j) - x(i), dz = y(j) - y(i)
      const b = path.at(x(i), y(i)), r = seededRandom(hashSeed(map.seed, 172, i))
      const plank = (u, v, h, w, d, c) =>
        b(u * dx - v * dz, h, u * dz + v * dx, dx ? w : d, 0, dx ? d : w, c)
      for (let k = 0; k < 4; k++) {
        const c = map.terrain[k < 2 ? i : j]?.color
        plank(k * 8 + 4, 0, 0.1 + k * 0.01, 8, 13 + r(4), c ?? '#987347')
        plank(k * 8 + 4, 0, 0.19 + k * 0.01, 8, 11, c ?? ['#c69e69', '#cda572', '#cba473'][r(3)])
        if (!c)
          for (const s of [-1, 1]) {
            plank(k * 8 + 3, (5 + r(4)) * s, 0.24, 2 + r(4), 2, '#ab865a')
            plank(k * 8 + 4, (2 + r(3)) * s, 0.25, 4 + r(3), 2, '#bf9665')
            plank(k * 8 + 2, (1 + r(5)) * s, 0.26, 2, 1, '#dfba86')
          }
      }
      for (let k = -3; k <= 3; k++) plank(18 - Math.abs(k), k, 0.48, 3, 1, '#e7cd9b')
    }
    return { path, ground, lines: gridLines(ground) }
  }
  // Small light chevrons mark each tile along the raised walkway.
  for (let n = 0; n < route.length - 1; n++) {
    const i = route[n], j = route[n + 1]
    const dx = x(j) - x(i), dz = y(j) - y(i)
    if (Math.abs(dx) + Math.abs(dz) !== 1) continue
    const b = path.at(x(i), y(i))
    for (let k = -3; k <= 3; k++)
      for (let du = -1; du <= 1; du++) {
        const u = 18 - Math.abs(k) + du, v = k
        const a = u * dx - v * dz, d = u * dz + v * dx
        const h = ground(x(i) + a / unit, y(i) + d / unit) * unit + 0.48
        b(a, h, d, 1, 0, 1, '#e7cd9b')
      }
  }
  return { path, ground, lines: gridLines(ground) }
}
