import { W, yardBarricades } from './world.js'
import { drawCover, random, yardProps } from './cover-shapes.js'
import { STRUCTURE_META } from './structure-material.js'
export { roof } from './cover-shapes.js'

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

// One collectable clearing solid. `boxes` holds the same emitter argument
// tuples as `campModels`, split by addressable cover object.
function emitCamp(width, solid, detail, gateSide, begin) {
  if (gateSide) {
    // Turn the arch and its collision boxes together around the new gate.
    const orient = draw => gateSide === 'north'
      ? (x, y, z, w, h, d, color, shade, meta) => draw(5 + z - 10, y, x, d, h, w, color, shade, meta)
      : (x, y, z, w, h, d, color, shade, meta) => draw(x, y, z, w, h, d, color, shade, meta)
    begin?.('gate', 'gate')
    const post = orient((x, y, z, w, h, d, color, shade, meta) =>
      solid(x, y, z, w, h, d, color, shade, meta ?? STRUCTURE_META.timber))
    const trim = orient(detail)
    for (const side of [-1, 1]) {
      const z = 10 + 1.8 * side
      post(0, 0, z, .62, 3.2, .62, 0x825032)
      post(0, 0, z, .78, .52, .78, 0x696270)
      post(0, 2.75, z, .74, .22, .74, 0xffbc53)
      post(0, 3.32, z, .92, .35, .92, 0x963c32)
      post(0, 3.67, z, .6, .25, .6, 0xc96139)
      post(.39, 1.65, z, .18, .45, .26, 0xffcf63)
    }
    post(0, 2.95, 10, .55, .38, 4.3, 0x593737)
    post(0, 2.56, 10, .38, .44, .48, 0xffbc53)
    trim(0, .014, 10, .68, 0, 3, 0x66ffcd)
  }
  const rand = random(731)
  for (let a = 1; a < width - 1; a++) for (let b = 4; b <= 16; b++) {
    const road = Math.round(10 + 3 * Math.sin((a - 30.5) / 9))
    if (Math.abs(b - road) > 0.6 && !flags.some(f => Math.hypot(a - f.a, b - f.b) <= 2.65 + rand(7) / 10)) continue
    detail(a, 0.006, b, 1, 0, 1, [0xad8153, 0xb68b60, 0xc09566][rand(3)])
    for (let i = 0; i < 7; i++) detail(a + rand(90) / 100 - 0.45, 0.009, b + rand(90) / 100 - 0.45,
      0.04 + rand(10) / 100, 0.004, 0.07, 0x966d49)
  }
  for (let i = 0; i < cover.length; i++) {
    const o = cover[i]
    if (o.a >= width - 1) continue
    begin?.('cover:' + i, o.kind)
    drawCover(solid, o, rand)
  }
}

// Road dressing consumes the same seeded stream as palisade heights.
// Keep the sequence identical even when compiling only the solid boxes.
export function campModels(width, solid, detail = () => {}, gateSide = false) {
  emitCamp(width, solid, detail, gateSide, null)
}

export function campObjects(width, gateSide = false) {
  const objects = []
  let current = null
  emitCamp(width, (...args) => current.boxes.push(args), () => {}, gateSide, (id, kind) => {
    current = { id, kind, boxes: [] }
    objects.push(current)
  })
  return objects
}

export function yardModels(solid, fires = () => {}, begin = null) {
  const emit = (x, y, z, w, h, d, color, shade, meta) =>
    solid(x, y, z, w, h, d, color, shade, meta ?? STRUCTURE_META.timber)
  yardProps((x, y, z, w, h, d, color, shade, meta) =>
    emit(x, y, z, w, h, d, color, shade, meta), (i, kind) => begin?.('prop:' + i, kind))
  fires()
  // Reserved barricade strips: low wooden sills and sockets stay in place
  // while the timber fence rises with the flag's signal.
  for (let i = 0; i < yardBarricades.length; i++) {
    const bar = yardBarricades[i]
    begin?.('barricade:' + i, 'barricade')
    for (const [a, b] of bar.tiles) {
      emit(a, 0, b, 0.78, 0.07, 0.16, 0x5b3827)
      emit(a, 0, b, 0.16, 0.07, 0.78, 0x5b3827)
      for (const side of [-1, 1])
        emit(a, 0.05, b + side * 0.33, 0.14, 0.12, 0.14, 0x76452c)
    }
  }
}

export function yardObjects() {
  const objects = []
  let current = null
  yardModels((...args) => { current.boxes.push(args) }, () => {}, (id, kind) => {
    current = { id, kind, boxes: [] }
    objects.push(current)
  })
  return objects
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
