import { Batch, random, gate, unit } from './voxels.js'
import { terrain } from './config.js'
import { W, H, x, y, trees, pads, START, END, elevation } from './world.js'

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
// Sample the same meadow light at shared corners, independent of tile boundaries.
function meadow(x, z) {
  return 1 + 0.21 * Math.sin(x * 1.3 + z * 0.55) + 0.13 * Math.cos(z * 1.65 - x * 0.47)
}
// Four samples per tile give the hills a stepped silhouette at builder zoom.
const samples = 4
function rise(x, z) {
  return Math.min(4, Math.max(0, Math.round(1.25 + 1.65 * Math.sin(x * 1.28 + z * 0.73)
    + 1.1 * Math.cos(z * 1.8 - x * 0.63) + 0.45 * Math.sin(x * 3.2 - z * 2.4))))
}

export function landscape(area, depth = 1) {
  const batches = []
  const groveTiles = new Set(trees(area))
  // Cull ground in small groups when looking down the lane.
  for (let a = 0; a < W; a += 6)
    for (let z = 0; z < H; z += 6) {
      const chunk = new Batch()
      for (let i = a; i < Math.min(W, a + 6); i++)
        for (let j = z; j < Math.min(H, z + 6); j++) {
          const id = j * W + i,
            r = random(47 + id * 251 + (depth - 1) * 317),
            b = chunk.at(i, j)
          const lane = area === 'ruins'
          const tile = !lane && terrain[id]
          const grass = tile?.color ?? '#779e46'
          b(0, -26, 0, 32, 22, 32, '#90654b', 0.86 + r(5) * 0.05)
          const wooded = groveTiles.has(id)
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
          if (area === 'ravine' && j !== 10) {
            const h = elevation(area, id) * 32
            b(0, 0, 0, 32, h - 2, 32, '#66605b')
            for (const dx of [-8, 8])
              b(dx, 0, -Math.sign(j - 10) * 14, 15, h, 5, '#817769', 0.8 + r(5) / 10)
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
          for (let k = 0; k < 36; k++) {
            const a = r(30) - 15,
              d = r(30) - 15
            const light = tile ? 1 : meadow(i + a / unit, j + d / unit)
            b(a, 0.055 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), grass, light * (r(2) ? 1.35 : 0.72))
          }
          if (tile) {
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
    const r = random(341 + depth)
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
// Rebuild the turf with the route so a new road or foundation always has a level bed.
function grassland(batch, occupied, area) {
  const size = unit / samples
  const heights = new Uint8Array(W * H * samples * samples)
  const index = (i, j) => i + j * W * samples
  function ground(a, b) {
    const i = Math.floor((a + 0.5) * samples), j = Math.floor((b + 0.5) * samples)
    if (i < 0 || j < 0 || i >= W * samples || j >= H * samples) return 0
    return heights[index(i, j)] / unit
  }
  for (let id = 0; id < W * H; id++) {
    if (terrain[id] || occupied.has(id)) continue
    const b = batch.at(x(id), y(id))
    if (area !== 'ravine') {
      const tint = h => (u, v) => meadow(u, v) * (1 + h * 0.065)
      const fleck = random(437 + id * 731)
      for (let j = 0; j < samples; j++) {
        const d = (j + 0.5) * size - unit / 2
        // Merge adjacent steps of equal height. The last sample closes the row.
        let run = 0, start = 0
        for (let i = 0; i <= samples; i++) {
          const a = (i + 0.5) * size - unit / 2
          const h = i === samples ? 0 : rise(x(id) + a / unit, y(id) + d / unit)
          if (run && run !== h) {
            const width = (i - start) * size
            b(a - (width + size) / 2, 0, d, width, run, size, '#779e46', tint(run))
          }
          if (run !== h) start = i
          run = h
          if (!h) continue
          heights[index(x(id) * samples + i, y(id) * samples + j)] = h
          const light = tint(h)(x(id) + a / unit, y(id) + d / unit)
          for (let k = 0; k < 2; k++)
            b(a + fleck(5) - 2, h + 0.06 + k * 0.02, d + fleck(5) - 2,
              1 + fleck(3), 0, 1 + fleck(2), '#779e46', light * (k ? 1.3 : 0.72))
        }
      }
    }
    const r = random(7419 + id * 73487)
    if (r(2)) continue
    const a = r(21) - 10,
      d = r(21) - 10
    const flowers = r(3) === 0,
      petal = ['#f3d9aa', '#e3ad42', '#ae573d'][r(3)]
    for (let k = -1; k <= 1; k++) {
      const height = 2 + r(3)
      const base = ground(x(id) + (a + k * 3) / unit, y(id) + (d + k) / unit) * unit
      b(a + k * 3, base - 1, d + k, 1, height + 1, 1, '#586b32')
      b(a + k * 3 + 1, base + 1, d + k, 2, 1, 1, '#a4ab52')
      if (flowers) b(a + k * 3, base + height, d + k, 2, 1, 2, petal)
    }
  }
  return ground
}

function gridLines(ground) {
  const lines = []
  const step = 1 / samples
  for (let i = 0; i <= W; i++)
    for (let j = 0; j < H * samples; j++) {
      const a = i - 0.5, b = j * step - 0.5
      const h = Math.max(ground(a - step, b), ground(a, b)) + 0.02
      lines.push(a, h, b, a, h, b + step)
    }
  for (let j = 0; j <= H; j++)
    for (let i = 0; i < W * samples; i++) {
      const a = i * step - 0.5, b = j - 0.5
      const h = Math.max(ground(a, b - step), ground(a, b)) + 0.02
      lines.push(a, h, b, a + step, h, b)
    }
  return lines
}

export function road(route, towers, area) {
  const path = new Batch()
  // The route joins tile centers. Extend its ends to the adjoining land.
  for (const [i, sign] of [[START, -1], [END, 1]]) {
    const b = path.at(x(i), y(i))
    b(sign * 8, 0.1, 0, 16, 0, 14, '#987347')
    b(sign * 8, 0.2, 0, 16, 0, 11, '#c69e69')
  }
  const occupied = new Set([...trees(area), ...route, ...towers.map(t => t.i)])
  const ground = grassland(path, occupied, area)
  for (let n = 0; n < route.length - 1; n++) {
    const i = route[n],
      j = route[n + 1],
      dx = x(j) - x(i),
      dz = y(j) - y(i)
    const b = path.at(x(i), y(i)),
      r = random(i + 172)
    const plank = (u, v, h, w, d, c) =>
      b(u * dx - v * dz, h, u * dz + v * dx, dx ? w : d, 0, dx ? d : w, c)
    for (let k = 0; k < 4; k++) {
      const c = terrain[k < 2 ? i : j]?.color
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
