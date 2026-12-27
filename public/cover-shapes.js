import { compile, columnTop } from './voxel-grid.js'
import { STRUCTURE_META } from './structure-material.js'

export function random(seed) {
  return (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n)
}
export const yardCover = [
  { kind: 'tent', a: 5, b: 3, w: 3, d: 3, h: 1.36, front: 6.5 },
  { kind: 'wall', a: 4, b: 6, w: 0.46, d: 3, h: 0.88 },
  { kind: 'crate', a: 9, b: 4, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 9, b: 6, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 6, b: 7, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 8, b: 7, w: 1, d: 1, h: 0.68 },
  { kind: 'tent', a: 12, b: 17, w: 3, d: 3, h: 1.36, front: 13.5 },
  { kind: 'wall', a: 18, b: 17, w: 3, d: 0.46, h: 0.88 },
  { kind: 'crate', a: 13, b: 14, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 17, b: 14, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 18, b: 16, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 17, b: 16, w: 1, d: 1, h: 0.68 },
  { kind: 'tent', a: 27, b: 5, w: 3, d: 3, h: 1.36, front: 25.5 },
  { kind: 'wall', a: 29, b: 7, w: 0.46, d: 3, h: 0.88 },
  { kind: 'crate', a: 23, b: 6, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 24, b: 9, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 28, b: 8, w: 1, d: 1, h: 0.68 },
  { kind: 'crate', a: 22, b: 8, w: 1, d: 1, h: 0.68 },
]
const timber = 0x825032, iron = 0x344055
// A tent has a stepped roof rising toward its ridge. The renderer uses the same profile.
export const roof = offset => 1.36 - Math.min(7, Math.floor(Math.abs(offset) * 5)) * 0.15
export function drawCover(box, { kind, a, b, w, d, h, front: facing }, rand) {
  const emit = (x, y, z, width, height, depth, color, meta = STRUCTURE_META.timber) =>
    box(x, y, z, width, height, depth, color, undefined, meta)
  if (kind === 'tent') {
    const front = facing ?? a - Math.sign(a - 30.5) * 1.5
    for (let i = -7; i <= 7; i++) {
      const height = roof(i * 0.2), z = b + i * 0.2
      emit(a, 0, z, w, height, 0.2, i % 4 ? 0xe9bd7a : 0xc7985a)
      if (Math.abs(i) < 3) emit(front, 0, z, 0.02, height - 0.2, 0.2, 0x37292a, STRUCTURE_META.trim)
      for (const side of [-1, 1]) emit(a + side * 1.4, height - 0.09, z, 0.14, 0.1, 0.21, 0x9c5535, STRUCTURE_META.trim)
    }
    emit(a, h, b, 3.25, 0.06, 0.07, timber, STRUCTURE_META.trim)
    emit(front, 0, b, 0.07, h, 0.07, timber, STRUCTURE_META.trim)
  } else if (kind === 'wall') {
    const across = w > d
    for (let i = 0; i < Math.max(w, d) * 5; i++) {
      const t = (i + 0.5) / 5 - Math.max(w, d) / 2
      const u = a + (across ? t : 0), v = b + (across ? 0 : t), height = h - rand(6) * 0.012
      emit(u, 0, v, 0.19, height, 0.19, rand(2) ? timber : 0x995f39)
      emit(u, height, v, 0.12, 0.05, 0.12, 0xd59f63, STRUCTURE_META.trim)
    }
    for (const y of [0.15, 0.61]) emit(a, y, b, w, 0.1, d, 0x593528, STRUCTURE_META.trim)
  } else {
    emit(a, 0, b, w, h, d, 0xb17943)
    for (const y of [0.05, 0.56]) emit(a, y, b, w + 0.02, 0.07, d + 0.02, iron, STRUCTURE_META.trim)
    for (const side of [-1, 1]) emit(a, 0, b + side * 0.36, w + 0.01, h, 0.08, timber)
  }
}


export function yardProps(box, begin) {
  const rand = random(911)
  yardCover.forEach((o, i) => {
    begin?.(i, o.kind)
    drawCover(box, o, rand)
  })
}

let yard
export function yardHeight(a, b) {
  yard ??= compile(box => yardProps((x,y,z,w,h,d,color) =>
    box(x*32,y*32,z*32,w*32,h*32,d*32,color)), 32)
  const x = Math.floor((a+0.5)*32), z = Math.floor((b+0.5)*32)
  const tile = yard.get((z >> 5)*32 + (x >> 5))
  return tile ? columnTop(tile, x & 31, z & 31) : 0
}
