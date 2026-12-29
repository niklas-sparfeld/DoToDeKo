import { W, H, x, y, seededRandom, hashSeed, isForestMap } from './world.js'
import { terrainBase, landForMap, groundTheme } from './terrain.js'
import { STRUCTURE_META } from './structure-material.js'

const woodMeta = STRUCTURE_META.timber
const rootMeta = { ...woodMeta, anchor: 'base' }
const leafMeta = STRUCTURE_META.foliage
const stoneMeta = STRUCTURE_META.stone
const trimMeta = STRUCTURE_META.trim
function withMeta(emit, meta) {
  return (x, y, z, w, h, d, color, shade, extra) =>
    emit(x, y, z, w, h, d, color, shade, extra ? { ...meta, ...extra } : meta)
}

const mapCol = (map, id) => x(id, map.width ?? W)
const mapRow = (map, id) => isForestMap(map) ? Math.floor(id / (map.width ?? W)) : y(id, map.width ?? W)
function modelTile(map, id) {
  const active = map.activeForest
  const col = mapCol(map, id), row = mapRow(map, id)
  if (active && row < active.height && col >= active.left && col < active.left + active.width)
    return row * active.width + col - active.left
  return id
}

const mapTileCount = map => (map.width ?? W) * (map.height ?? H)

const sunkenPlanks = ['#a87744', '#9b6b3c', '#b5834d', '#8e6137']
const sunkenGrain = ['#c99c63', '#be9059', '#d2a66e']

export function pine(b, r) {
  const wood = withMeta(b, woodMeta), root = withMeta(b, rootMeta), leaf = withMeta(b, leafMeta)
  const height = 88 + r(88)
  // End the trunk inside the wider middle tier, clear of the rounded crown.
  wood(0, 0, 0, 8, 0.65 * height, 8, '#5e4030')
  root(0, 0, 0, 12, 8, 12, '#443428')
  for (let j = 0; j < 5; j++) {
    const span = (5 - j) * 7 + r(5), y = height * (0.25 + 0.145 * j)
    const color = ['#204337', '#235442', '#326243', '#43764a', '#55854a'][j]
    leaf(0, y, 0, span, 0.17 * height, span * 0.77, color)
    leaf(0, y + 3, 0, span * 0.77, 0.17 * height, span, color)
  }
}

export function grove(b, r) {
  const wood = withMeta(b, woodMeta), root = withMeta(b, rootMeta), leaf = withMeta(b, leafMeta)
  const x = r(7) - 3,
    z = r(7) - 3,
    h = 8 + r(8)
  const pine = !r(3)
  const leafColor = pine ? ['#395f49', '#486748'][r(2)] : ['#657c3c', '#516b3b', '#78863e', '#526f42'][r(4)]
  wood(x, 0, z, 5, h + 9, 5, '#65452e')
  root(x, 0, z, 8, 3, 7, '#513c2c')
  const shrubMeta = { ...leafMeta, floating: true }
  for (let i = 0; i < 8; i++) {
    const a = Math.round(12 * Math.cos((i * Math.PI) / 4)),
      d = Math.round(12 * Math.sin((i * Math.PI) / 4))
    const height = 2 + r(4)
    leaf(a, 0, d, 6, height, 6, leafColor, 0.64 + r(6) * 0.12, shrubMeta)
    leaf(a + 1, height, d, 4, 2, 3, leafColor, 1.3, shrubMeta)
    if (!r(6)) leaf(a, height + 2, d, 2, 1, 2, '#d98949', 1, { ...trimMeta, floating: true })
  }
  if (pine) {
    for (let i = 0; i < 5; i++) {
      const w = 24 - i * 4,
        y = h + i * 5
      leaf(x, y, z, w, 4, w - 8, leafColor, 0.76 + i * 0.22)
      leaf(x, y + 1, z, w - 6, 4, w, leafColor, 0.85 + i * 0.22)
      leaf(x, y + 4, z, w - 4, 2, w - 4, leafColor, 1.05 + i * 0.22)
    }
    leaf(x, h + 26, z, 3, 4, 3, leafColor, 2)
  } else {
    // Offset boughs and broken bands of light along the crown.
    for (let i = 0; i < 7; i++) {
      const a = x + Math.round(Math.cos(i * 2.4) * (10 - i)),
        d = z + Math.round(Math.sin(i * 2.4) * (10 - i))
      const y = h + i * 2 + r(3),
        w = 11 + r(5)
      wood(a * 0.65, h - 2, d * 0.65, 4, 8, 4, '#604633')
      leaf(a, y, d, w, 8, w - 3, leafColor, 0.62 + i * 0.11)
      leaf(a, y + 2, d, w - 3, 7, w, leafColor, 0.75 + i * 0.12)
      leaf(a - 1, y + 9, d, w - 5, 2, w - 4, leafColor, 1 + i * 0.13)
      leaf(a - 3, y + 11, d + 2, 4, 1, 3, leafColor, 1.7 + i * 0.1)
    }
  }
}

// Cheap tree silhouette for mid-distance terrain: a trunk and a few canopy tiers.
function mediumCanopy(b, r, pine, scale = 1, simple = false) {
  const wood = withMeta(b, woodMeta), leafBox = withMeta(b, leafMeta)
  const leaf = pine
    ? ['#204337', '#326243', '#43764a', '#55854a']
    : ['#486748', '#516b3b', '#657c3c', '#78863e']
  const trunk = (pine ? 16 : 14) + r(5)
  wood(0, 0, 0, 5 * scale, trunk * scale, 5 * scale, '#5e4030', 0.96)
  const ox = pine ? 0 : r(7) - 3, oz = pine ? 0 : r(7) - 3
  if (simple) {
    if (pine) {
      leafBox(0, trunk * scale, 0, 22 * scale, 23 * scale, 18 * scale, leaf[1], 0.96)
      leafBox(0, (trunk + 14) * scale, 0, 13 * scale, 14 * scale, 11 * scale, leaf[3], 1.02)
    } else {
      leafBox(ox * 0.5, trunk * scale, oz * 0.5, 27 * scale, 18 * scale, 22 * scale, leaf[1], 0.96)
      leafBox(ox * 0.5, (trunk + 11) * scale, oz * 0.5, 18 * scale, 13 * scale, 16 * scale, leaf[2], 1.03)
    }
    return
  }
  if (pine) {
    for (let i = 0; i < 4; i++) {
      const w = (25 - i * 5) * scale
      const y = (trunk + i * 9) * scale
      leafBox(0, y, 0, w * 0.72, 13 * scale, w, leaf[(i + 1) % 4], 0.9 + i * 0.08)
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const w = (28 - i * 5) * scale
      const y = (trunk + i * 8) * scale
      leafBox(ox * 0.45, y, oz * 0.45, w, 10 * scale, w * 0.78, leaf[i], 0.88 + i * 0.09)
      if (i < 2) leafBox(ox * 0.45, y + 3 * scale, oz * 0.45, w * 0.74, 9 * scale, w, leaf[(i + 1) % 4], 0.92 + i * 0.08)
    }
  }
}

export function mediumTree(b, r, { pine = !r(4), scale = 0.9 + r(4) / 20, simple = false } = {}) {
  mediumCanopy(b, r, pine, scale, simple)
}

export function mediumTreeModel(map, id, footprint, b, r, simple = false) {
  if (footprint.includes(id)) return
  const i = mapCol(map, id), j = mapRow(map, id), area = map.area, ruins = area === 'ruins'
  const width = map.width ?? W, height = map.height ?? H
  const base = terrainBase(map, id)
  const raised = (a, h, d, ...args) => b(a, base + h, d, ...args)
  if (id < mapTileCount(map) && footprint.some(t => Math.abs(mapCol(map, t) - i) <= 1 && Math.abs(mapRow(map, t) - j) <= 1)) {
    mediumCanopy(raised, r, false, 0.4 + r(10) / 50, simple)
    return
  }
  const pine = (area === 'camp' || ruins) && !r(3)
  const edge = id < mapTileCount(map) && (!i || !j || i === width - 1 || j === height - 1)
  const scale = edge ? 0.8 + r(45) / 100 : 0.88 + r(30) / 100
  mediumCanopy(raised, r, pine, scale, simple)
}

// Rock scatter consumes the same random stream as the tree above it.
export function foundationModel(map, id, b) {
  const stone = withMeta(b, stoneMeta)
  const i = mapCol(map, id), j = mapRow(map, id), r = seededRandom(hashSeed(map.seed, 47, modelTile(map, id) * 251))
  const bank = map.elevation[id] * 8
  stone(0, -26, 0, 32, 22, 32, '#90654b', 0.86 + r(5) * 0.05)
  const width = map.width ?? W, height = map.height ?? H
  if (bank) {
    // Exposed rock breaks up the cut below the continuous turf.
    stone(0, -5, 0, 32, bank + 3, 32, '#68594c')
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (i + dx < 0 || i + dx >= width || j + dz < 0 || j + dz >= height || !map.lane[id + dx + dz * width]) continue
      for (let k = -12; k <= 12; k += 8) {
        const h = 2 + r(5), w = 5 + r(4), d = 3 + r(5)
        stone(dx * 16 + dz * k, 0, dz * 16 + dx * k, dx ? d : w, h, dx ? w : d,
          r(2) ? '#857663' : '#716354', 0.8 + r(5) / 10)
      }
    }
  }
  return r
}

export function trailBed(map, id, b, r) {
  const stone = withMeta(b, stoneMeta)
  stone(0, terrainBase(map, id) - 4, 0, 32, 4, 32, '#506139', 0.94 + r(12) / 100)
}

function forestEdge(map, col, row, width, height) {
  const active = map.activeForest
  if (active && row < active.height && col >= active.left && col < active.left + active.width)
    return col === active.left || col === active.left + active.width - 1 || row === 0 || row === active.height - 1
  return col === 0 || row === 0 || col === width - 1 || row === height - 1
}

export function treeModel(map, id, footprint, b, r) {
  const width = map.width ?? W, height = map.height ?? H
  const i = mapCol(map, id), j = mapRow(map, id), area = map.area, ruins = area === 'ruins'
  const main = id < mapTileCount(map)
  if (!r) {
    if (!main) {
      r = seededRandom(hashSeed(map.seed, 47, modelTile(map, id) * 251))
      trailBed(map, id, () => {}, r)
    } else r = foundationModel(map, id, () => {})
  }
  const base = terrainBase(map, id)
  const raised = (a, h, d, ...args) => b(a, base + h, d, ...args)
  if (!main) {
    ;(ruins && r(3) ? pine : grove)(raised, r)
    return
  }
  if (footprint.includes(id)) return
  const tree = (area === 'camp' || ruins) && r(3) ? pine : grove
  if (footprint.some(t => Math.abs(mapCol(map, t) - i) <= 1 && Math.abs(mapRow(map, t) - j) <= 1)) {
    // Coppiced trees frame the site, even when the camera turns.
    const scale = 0.36 + r(18) / 100
    grove((a, h, d, w, height, ...rest) => raised(a, h * scale, d, w, height * scale, ...rest), r)
  } else if (forestEdge(map, i, j, width, height)) {
    const dx = r(17) - 8, dz = r(17) - 8, size = 0.8 + r(55) / 100
    // Break up long stretches of impassable trees with low thickets.
    const height = tree === grove && !r(3) ? 0.45 : size
    // Leave four voxels of torso clearance on neighbouring centre lines.
    tree((x, y, z, w, h, d, ...args) => {
      const a = dx + x*size, b = dz + z*size
      const left = Math.max(-27.99999, a-w*size/2), right = Math.min(27.99999, a+w*size/2)
      const near = Math.max(-27.99999, b-d*size/2), far = Math.min(27.99999, b+d*size/2)
      if (right > left && far > near)
        raised((left+right)/2, y*height, (near+far)/2, right-left, h*height, far-near, ...args)
    }, r)
  } else tree(raised, r)
}

export function sunkenBoardwalk(b, seed) {
  const wood = withMeta(b, woodMeta), trim = withMeta(b, trimMeta)
  const r = seededRandom(seed)
  for (let p = 0; p < 3; p++) {
    const slot = -16 + (p + 0.5) * (32 / 3)
    const x = slot + (r(3) - 1) * 0.5
    const w = 6 + r(3), tone = sunkenPlanks[r(4)], grain = sunkenGrain[r(3)]
    const skip = r(9) === 0, th = 0.55 + r(3) * 0.07
    const len = 88 + r(9), z = (r(3) - 1) * 0.5
    if (skip) continue
    wood(x, 0.2, z, w, th, len, tone, 1)
    trim(x - w * 0.2, 0.2 + th, z, 1, 0.1, len - 8 - r(7), grain, 1)
    trim(x + w * 0.2, 0.2 + th, z, 0.8, 0.1, len - 14 - r(9), grain, 0.94)
    trim(x - w / 2 + 1.1, 0.2 + th, z - len / 2 + 4, 1.4, 0.14, 1.4, '#e5c07c', 1)
    trim(x + w / 2 - 2.5, 0.2 + th, z + len / 2 - 5.4, 1.4, 0.14, 1.4, '#e5c07c', 1)
  }
}

export function sunkenPad(b) {
  const wood = withMeta(b, woodMeta), stone = withMeta(b, stoneMeta)
  stone(0, 0.5, 0, 30, 1, 30, '#ffc65e')
  wood(0, 1.5, 0, 26, 0.9, 26, '#5d3c26')
  for (let k = -2; k <= 2; k++)
    wood(0, 2.4, k * 5.2, 25, 0.3, 4.4, k % 2 ? '#8a5b37' : '#7c5031')
  stone(0, 2.7, 0, 16, 0.65, 4.6, '#ffdc7f')
  stone(0, 2.7, 0, 4.6, 0.65, 16, '#ffdc7f')
}

export function sunkenVerge(b, r, count, zMin = -14, zMax = 14, groundAt = () => 0) {
  const leaf = withMeta(b, leafMeta), trim = withMeta(b, trimMeta)
  const span = Math.max(0, zMax - zMin)
  for (let k = 0; k < count; k++) {
    const a = r(27) - 13
    const d = zMin + r(span + 1)
    const base = groundAt(a, d)
    if (!r(4)) {
      const h = 2 + r(3), color = r(2) ? '#567740' : '#688c48'
      leaf(a, base + 0.05, d, 1.5, h, 1.5, color, 0.95)
      leaf(a + (r(2) ? 2 : -2), base + 0.05, d + 1, 1.3, Math.max(1, h - 1), 1.3, '#5d8244', 0.88)
      if (!r(4)) trim(a + 0.5, base + 0.05 + h, d, 1.8, 1, 1.8, ['#edd482', '#f3e4bd', '#d58659'][r(3)], 1)
    } else {
      const color = r(5) ? (r(2) ? '#7d9a4d' : '#5c7c40') : '#7d6b40'
      leaf(a, base + 0.05 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), color, r(2) ? 1.15 : 0.84)
    }
  }
}

export function trailMarker(b) {
  const wood = withMeta(b, woodMeta), trim = withMeta(b, trimMeta)
  // Mount the lantern at the corner so both axial crossings stay open.
  wood(-11, 0, -10, 4, 28, 4, '#633e29')
  trim(-11, 28, -10, 10, 2, 10, '#503527')
  trim(-11, 30, -10, 8, 11, 8, '#ffd569', 1.65)
  trim(-11, 41, -10, 12, 3, 12, '#a35129')
  trim(-11, 44, -10, 6, 3, 6, '#7f391c')
}

// Keep a continuous opening from the lane to each seeded trail entrance.
// Without this, a newly solid verge fence can seal the only passage.
const passages = new WeakMap()
function roadPassage(map, id) {
  let clear = passages.get(map)
  if (!clear) {
    passages.set(map, clear = new Set())
    for (const { entrance } of map.explore?.sites ?? []) {
      const queue = [entrance], parent = new Map([[entrance, -1]])
      for (let i of queue) {
        if (Math.abs(y(i)-10) <= 2) {
          for (; i >= 0; i = parent.get(i)) clear.add(i)
          break
        }
        for (const n of [i+W,i-W,i+1,i-1]) {
          if (map.tree[n] !== 0 || Math.abs(x(i)-x(n)) > 1 || parent.has(n)) continue
          parent.set(n,i)
          queue.push(n)
        }
      }
    }
    if (map.depth === 8 && !map.explore) {
      // The scripted ferry crosses the northern rail at the landing.
      for (let b = 5; b <= 7; b++) clear.add(b*W+15)
      for (let a = 2; a <= 16; a++) clear.add(5*W+a)
    }
  }
  return clear.has(id)
}

export function roadside(map, id, b, r = foundationModel(map, id, () => {}), detail = b) {
  const i = x(id), j = y(id), groveTiles = map.tree
  const land = landForMap(map), theme = groundTheme(map.area)
  const groundAt = (a, d) => land.height(theme, i + (Math.floor(a) + 0.5) / 32, j + (Math.floor(d) + 0.5) / 32)
  const fenceAt = (col, row) => {
    if (col < 0 || col >= W || Math.abs(row - 10) !== 3) return false
    const id = row * W + col
    if (groveTiles[id] || roadPassage(map, id)) return false
    if ((col + (row > 10 ? 3 : 0)) % 7 === 2) return true
    return hashSeed(map.seed, 0x66656e63, id) % 11 < 8
  }
  sunkenVerge(detail, r, 12, -14, 14, detail === b ? groundAt : undefined)
  if (roadPassage(map, id)) return
  const bg = groundAt(0, 0)
  const rb = (a, y, d, w, h, dd, color, shade, meta) =>
    b(a, y + bg, d, w, h, dd, color, shade, meta ?? STRUCTURE_META.timber)
  const fence = fenceAt(i, j)
  if (fence) {
    const before = fenceAt(i - 1, j), after = fenceAt(i + 1, j)
    rb(0, 5, 0, 32, 2.4, 2.4, '#8a5e3b', 1)
    rb(0, 10, 0, 32, 2.2, 2.2, '#795235', 1)
    if (!r(5)) rb(r(10) - 5, 12.2, 0, 9 + r(5), 1.1, 2.8, '#5f7d44', 1)
    const post = (px) => {
      const h = 13 + r(3)
      rb(px, 0, 0, 5.4, h, 5.4, r(2) ? '#6c462c' : '#785030', 1)
      rb(px, h, 0, 6.6, 1.5, 6.6, '#9a6a3f', 1)
    }
    const waypost = (i + (j > 10 ? 3 : 0)) % 7 === 2
    if (waypost) {
      const dir = j < 10 ? 1 : -1
      rb(0, 0, 0, 6.5, 26, 6.5, '#5b3b26', 1)
      rb(0, 26, 0, 8.5, 2, 8.5, '#7b5133', 1)
      rb(0, 21.5, dir * 5, 3.4, 3.4, 12, '#4b3020', 1)
      rb(0, 19.7, dir * 10, 8, 2.2, 8, '#593c28', 1)
      rb(0, 11.8, dir * 10, 6.4, 7.9, 6.4, '#ffd370', 1)
      rb(0, 10.4, dir * 10, 7.4, 1.5, 7.4, '#4b3020', 1)
    } else if (i % 3 === 0) post(0)
    if (!before) post(-14)
    if (!after) post(14)
  } else if (r(5) === 0) {
    const w = 8 + r(4), h = 4 + r(3), sx = r(9) - 4, sz = r(9) - 4
    rb(sx, 0, sz, w, h, w, '#68462c', 1)
    rb(sx, h, sz, w - 1.6, 1.2, w - 1.6, '#a17a50', 1)
    rb(sx, h + 1.2, sz, 2.4, 0.8, 2.4, '#7c5837', 1)
    if (!r(2)) rb(sx, h + 1.2, sz, w - 3, 1, 2.2, '#5f7d44', 1)
  }
}
