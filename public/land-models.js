import { W, H, x, y, seededRandom, hashSeed } from './world.js'
import { terrainBase } from './terrain.js'

const sunkenPlanks = ['#a87744', '#9b6b3c', '#b5834d', '#8e6137']
const sunkenGrain = ['#c99c63', '#be9059', '#d2a66e']

export function pine(b, r) {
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

export function grove(b, r) {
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

// Rock scatter consumes the same random stream as the tree above it.
export function foundationModel(map, id, b) {
  const i = x(id), j = y(id), r = seededRandom(hashSeed(map.seed, 47, id * 251))
  const bank = map.elevation[id] * 8
  b(0, -26, 0, 32, 22, 32, '#90654b', 0.86 + r(5) * 0.05)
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
  return r
}

export function trailBed(map, id, b, r) {
  b(0, terrainBase(map, id) - 4, 0, 32, 4, 32, '#506139', 0.94 + r(12) / 100)
}

export function treeModel(map, id, footprint, b, r) {
  const i = x(id), j = y(id), area = map.area, ruins = area === 'ruins'
  if (!r) {
    if (id >= W * H) {
      r = seededRandom(hashSeed(map.seed, 47, id * 251))
      trailBed(map, id, () => {}, r)
    } else r = foundationModel(map, id, () => {})
  }
  const base = terrainBase(map, id)
  const raised = (a, h, d, ...args) => b(a, base + h, d, ...args)
  if (id >= W * H) {
    ;(ruins && r(3) ? pine : grove)(raised, r)
    return
  }
  if (footprint.includes(id)) return
  const tree = (area === 'camp' || ruins) && r(3) ? pine : grove
  if (footprint.some(t => Math.abs(x(t) - i) <= 1 && Math.abs(y(t) - j) <= 1)) {
    // Coppiced trees frame the site, even when the camera turns.
    const scale = 0.36 + r(18) / 100
    grove((a, h, d, w, height, ...rest) => raised(a, h * scale, d, w, height * scale, ...rest), r)
  } else if (!i || !j || i === W - 1 || j === H - 1) {
    const dx = r(17) - 8, dz = r(17) - 8, size = 0.8 + r(55) / 100
    // Break up long stretches of impassable trees with low thickets.
    const height = tree === grove && !r(3) ? 0.45 : size
    tree((x, y, z, w, h, d, ...args) =>
      raised(dx + x * size, y * height, dz + z * size, w * size, h * height, d * size, ...args), r)
  } else tree(raised, r)
}

export function sunkenBoardwalk(b, seed) {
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

export function sunkenPad(b) {
  b(0, 0.5, 0, 30, 1, 30, '#ffc65e')
  b(0, 1.5, 0, 26, 0.9, 26, '#5d3c26')
  for (let k = -2; k <= 2; k++)
    b(0, 2.4, k * 5.2, 25, 0.3, 4.4, k % 2 ? '#8a5b37' : '#7c5031')
  b(0, 2.7, 0, 16, 0.65, 4.6, '#ffdc7f')
  b(0, 2.7, 0, 4.6, 0.65, 16, '#ffdc7f')
}
