import { W, yardCover, yardBarricades } from './world.js'
import { random } from './voxel-models.js'

const timber = 0x825032, iron = 0x344055
export const flags = [
  { id: 'A', a: 16, b: 7 },
  { id: 'B', a: 30.5, b: 10 },
  { id: 'C', a: 45, b: 13 },
]
export const fires = [[16, 11], [28, 15], [33, 5], [45, 9]]

// Rotate the western half through 180° so both approaches have the same cover.
export const cover = []
function pair(kind, a, b, w, d, h) {
  cover.push({ kind, a, b, w, d, h }, { kind, a: 2 * W - 1 - a, b: 20 - b, w, d, h })
}
for (const [a, b] of [[10, 5], [13, 14], [21, 6], [25, 15]])
  pair('tent', a, b, 3, 3, 1.36)
for (const [a, b, length] of [[8, 12, 4], [13, 7, 3], [18, 12, 3], [23, 10, 3], [28, 6, 4]])
  pair('wall', a, b, 0.46, length, 0.88)
pair('wall', 17, 4, 4, 0.46, 0.88)
pair('wall', 26, 13, 3, 0.46, 0.88)
for (const [a, b] of [[9, 8], [14, 11], [18, 7], [21, 14], [25, 7], [28, 11], [30, 7]])
  pair('crate', a, b, 1, 1, 0.68)

// A tent has a stepped roof rising toward its ridge. The renderer uses the same profile.
export const roof = offset => 1.36 - Math.min(7, Math.floor(Math.abs(offset) * 5)) * 0.15
function drawCover(box, { kind, a, b, w, d, h, front: facing }, rand) {
  if (kind === 'tent') {
    const front = facing ?? a - Math.sign(a - 30.5) * 1.5
    for (let i = -7; i <= 7; i++) {
      const height = roof(i * 0.2), z = b + i * 0.2
      box(a, 0, z, w, height, 0.2, i % 4 ? 0xe9bd7a : 0xc7985a)
      if (Math.abs(i) < 3) box(front, 0, z, 0.02, height - 0.2, 0.2, 0x37292a)
      for (const side of [-1, 1]) box(a + side * 1.4, height - 0.09, z, 0.14, 0.1, 0.21, 0x9c5535)
    }
    box(a, h, b, 3.25, 0.06, 0.07, timber)
    box(front, 0, b, 0.07, h, 0.07, timber)
  } else if (kind === 'wall') {
    const across = w > d
    for (let i = 0; i < Math.max(w, d) * 5; i++) {
      const t = (i + 0.5) / 5 - Math.max(w, d) / 2
      const u = a + (across ? t : 0), v = b + (across ? 0 : t), height = h - rand(6) * 0.012
      box(u, 0, v, 0.19, height, 0.19, rand(2) ? timber : 0x995f39)
      box(u, height, v, 0.12, 0.05, 0.12, 0xd59f63)
    }
    for (const y of [0.15, 0.61]) box(a, y, b, w, 0.1, d, 0x593528)
  } else {
    box(a, 0, b, w, h, d, 0xb17943)
    for (const y of [0.05, 0.56]) box(a, y, b, w + 0.02, 0.07, d + 0.02, iron)
    for (const side of [-1, 1]) box(a, 0, b + side * 0.36, w + 0.01, h, 0.08, timber)
  }
}

// Road dressing consumes the same seeded stream as palisade heights.
// Keep the sequence identical even when compiling only the solid boxes.
export function campModels(width, solid, detail = () => {}) {
  const rand = random(731)
  for (let a = 1; a < width - 1; a++) for (let b = 4; b <= 16; b++) {
    const road = Math.round(10 + 3 * Math.sin((a - 30.5) / 9))
    if (Math.abs(b - road) > 0.6 && !flags.some(f => Math.hypot(a - f.a, b - f.b) <= 2.65 + rand(7) / 10)) continue
    detail(a, 0.006, b, 1, 0, 1, [0xad8153, 0xb68b60, 0xc09566][rand(3)])
    for (let i = 0; i < 7; i++) detail(a + rand(90) / 100 - 0.45, 0.009, b + rand(90) / 100 - 0.45,
      0.04 + rand(10) / 100, 0.004, 0.07, 0x966d49)
  }
  for (const o of cover) {
    if (o.a >= width - 1) continue
    drawCover(solid, o, rand)
  }
}

export function yardModels(solid, fires = () => {}) {
  const rand = random(911)
  for (const o of yardCover) drawCover(solid, o, rand)
  fires()
  // Reserved barricade strips: low wooden sills and sockets stay in place
  // while the timber fence rises with the flag's signal.
  for (const bar of yardBarricades) for (const [a, b] of bar.tiles) {
    solid(a, 0, b, 0.78, 0.07, 0.16, 0x5b3827)
    solid(a, 0, b, 0.16, 0.07, 0.78, 0x5b3827)
    for (const side of [-1, 1])
      solid(a, 0.05, b + side * 0.33, 0.14, 0.12, 0.14, 0x76452c)
  }
}

// Tiles levelled by the camp road, flag rings, fires and cover. The camp
// terrain is duplicated across both 31-tile blocks, so either copy being
// cleared levels both copies of that tile column.
export function campClearing(a, b) {
  const road = Math.round(10 + 3 * Math.sin((a - 30.5) / 9))
  if (Math.abs(b - road) <= 0.6) return true
  if (flags.some(f => Math.hypot(a - f.a, b - f.b) <= 3.35)) return true
  if (fires.some(([fa, fb]) => Math.hypot(a - fa, b - fb) <= 0.75)) return true
  return cover.some(o => Math.abs(a - o.a) <= o.w / 2 && Math.abs(b - o.b) <= o.d / 2)
}
export function campFlatTile(col, row) {
  return campClearing(col, row) || campClearing(col + W, row)
}
