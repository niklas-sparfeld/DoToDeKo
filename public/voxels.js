import { unit, gold, charcoal, wood, bone, slate, tileRed, beam, signs } from './voxel-models.js'
export { unit, random, casting, vane, tower, gate } from './voxel-models.js'
import * as T from './vendor/three.module.min.js'

// Model coordinates are in voxels. Boxes are centered horizontally and start at their base.
const cube = new T.BoxGeometry()
const colors = new Map()
export function paint(hex) {
  if (!colors.has(hex)) colors.set(hex, new T.Color(hex))
  return colors.get(hex)
}
export class Batch {
  vertices = []
  normals = []
  colors = []
  indices = []
  at(x, z) {
    return (a, y, b, w, h, d, color, shade = 1) =>
      this.box(x * unit + a, y, z * unit + b, w, h, d, color, shade)
  }
  box(x, y, z, w, h, d, color, shade = 1) {
    const c = paint(color)
    const { position: p, normal: n } = cube.attributes
    // A zero-height box is just its upper quad (ground details).
    const offset = this.vertices.length / 3,
      start = h ? 0 : 8,
      end = h ? 24 : 12
    for (let i = start; i < end; i++) {
      const v = p.getY(i) + 0.5
      this.vertices.push((x + p.getX(i) * w) / unit, (y + v * h) / unit, (z + p.getZ(i) * d) / unit)
      this.normals.push(n.getX(i), n.getY(i), n.getZ(i))
      const brightness =
        typeof shade === 'function'
          ? shade((x + p.getX(i) * w) / unit, (z + p.getZ(i) * d) / unit)
          : shade
      const light = brightness * (0.69 + 0.31 * v)
      this.colors.push(c.r * light, c.g * light, c.b * light)
    }
    for (let i = start * 1.5; i < end * 1.5; i++) this.indices.push(offset + cube.index.array[i] - start)
  }
  geometry() {
    const geo = new T.BufferGeometry()
    for (const [name, data] of [
      ['position', this.vertices],
      ['normal', this.normals],
      ['color', this.colors],
    ])
      geo.setAttribute(name, new T.Float32BufferAttribute(data, 3))
    geo.setIndex(this.indices)
    return geo
  }
}
// Collectible ground items. Each stands upright around the tile centre and is
// deliberately chunky so it reads from the overhead camera.
export function itemModel(b, entry, glowColor = '#ffd46b') {
  switch (entry?.icon) {
    case 'fang':
      b(0, 0, 0, 11, 3, 11, '#2a1c14')
      b(0, 3, 0, 8, 5, 8, '#7a4a27')
      b(0, 5, 0, 9, 1.2, 9, '#e3b45e')
      b(0, 8, 0, 4, 12, 4, '#f4ead0')
      b(2, 14, 1, 4, 7, 4, '#fbf3df')
      b(4, 20, 1, 4, 6, 3, '#fffaf0')
      b(5.5, 25, 1.5, 2, 4, 2, '#ffffff')
      b(-4.5, 5, 4, 1.5, 8, 1.5, '#8a5a32')
      b(4.5, 4, 4, 1.5, 7, 1.5, '#8a5a32')
      b(0, 9, 2.1, 1.4, 2, 0.8, '#ffe7a8')
      break
    case 'prism':
      b(0, 0, 0, 14, 3, 14, '#22314a')
      b(0, 3, 0, 10, 6, 10, '#5ab8ff')
      b(0, 9, 0, 8, 6, 8, '#8cd9ff')
      b(0, 15, 0, 6, 6, 6, '#c6a0ff')
      b(0, 21, 0, 4, 5, 4, '#f2e4ff')
      b(0, 26, 0, 2, 3, 2, '#ffffff')
      b(-7, 3, 0, 3, 9, 3, '#b899ff')
      b(7, 3, 0, 3, 7, 3, '#7fe9ff')
      b(0, 3, 7, 3, 8, 3, '#8fb6ff')
      b(0, 4, -7, 3, 5, 3, '#c6a0ff')
      b(0, 12, 4, 1.5, 5, 0.8, '#edf9ff')
      break
    case 'shell':
      b(0, 0, 0, 22, 3, 16, '#3d4a53')
      b(0, 1, 0, 24, 1.5, 18, '#e3b45e')
      b(0, 3, 0, 20, 5, 15, '#7f909b')
      b(0, 8, 0, 17, 5, 13, '#aebdc7')
      b(0, 13, 0, 13, 4, 11, '#d2dde3')
      b(0, 17, 0, 8, 3, 7, '#edf3f5')
      for (const x of [-7, 0, 7]) b(x, 4, 7.6, 2, 9, 1, '#4f6470')
      b(-9.5, 8, 0, 2, 5, 11, '#6f8591')
      b(9.5, 8, 0, 2, 5, 11, '#6f8591')
      b(0, 20, 0, 4, 2, 4, '#e3b45e')
      break
    case 'moonfang':
      b(0, 0, 0, 13, 3, 13, '#1b2435')
      b(0, 3, 0, 9, 2, 9, '#e3b45e')
      b(-5, 5, 0, 4, 11, 4, '#f4ead0')
      b(-3, 15, 0, 5, 5, 4, '#fff7e4')
      b(1, 19, 0, 5, 4, 4, '#fffdf5')
      b(6, 15, 0, 3, 5, 3, '#cfefff')
      b(8, 10, 0, 3, 5, 3, '#b7e6ff')
      b(-1, 9, 3, 2.2, 6, 1.5, '#8fe1ff')
      b(4, 12, 1, 2, 3, 2.4, '#d8f6ff')
      b(-5, 5, 4.1, 1.4, 3, 0.8, '#ffffff')
      break
    case 'wardplate':
      b(0, 0, 0, 12, 3, 9, '#2e3a45')
      b(-9, 10, 0, 6, 8, 9, '#5d87a8')
      b(9, 10, 0, 6, 8, 9, '#5d87a8')
      b(0, 3, 0, 15, 11, 9, '#7ea9cc')
      b(0, 14, 0, 11, 5, 8, '#a9c9e2')
      b(0, 6, 4.8, 2, 10, 1, '#ffe7a8')
      b(0, 15, 4.6, 9, 1.5, 1, '#ffe7a8')
      b(-5, 13, 4.6, 1.6, 1.6, 1, '#fff0cd')
      b(5, 13, 4.6, 1.6, 1.6, 1, '#fff0cd')
      b(0, 3, 4.8, 8, 1.5, 1, '#476a88')
      b(0, 19, 0, 7, 2, 6, '#d6e4ef')
      break
    case 'salve':
      b(0, 0, 0, 10, 2, 10, '#1d3027')
      b(0, 2, 0, 8, 11, 8, '#2f8b58')
      b(0, 13, 0, 5, 3, 5, '#58c47a')
      b(0, 16, 0, 4, 3, 4, '#8a5a32')
      b(0, 17, 0, 5, 1, 5, '#e3b45e')
      b(0, 5, 4.4, 2, 6, 1, '#eafff0')
      b(0, 7, 4.6, 5, 2, 1, '#eafff0')
      b(7, 6, 1, 4, 6, 3, '#62c97e')
      b(9, 10, 1.5, 4, 4, 3, '#a7f3c5')
      b(-5, 4, 2, 3, 4, 4, '#4aa66b')
      break
    case 'horn':
      b(0, 0, 0, 18, 3, 11, '#33251a')
      b(-6, 3, 0, 2, 5, 8, '#6b3e1f')
      b(5, 4, 0, 6, 8, 7, '#b97b32')
      b(1, 11, 0, 6, 6, 7, '#dda044')
      b(-5, 15, 0, 7, 6, 7, '#f4c367')
      b(-10, 13, 0, 7, 10, 9, '#ffdb82')
      b(-12, 11, 0, 3, 14, 11, '#fff0bb')
      b(7, 6, 0, 3, 4, 3.5, '#6b3e1f')
      b(-2, 17, 3.8, 2, 2, 1.2, '#9fe8ff')
      b(-6, 19, 0, 4, 2, 4, '#ffe7a8')
      break
    default:
      b(0, 0, 0, 12, 3, 10, '#3b2b20')
      b(0, 3, 0, 10, 10, 8, '#6b4f37')
      b(0, 13, 0, 12, 4, 9, glowColor)
      b(0, 17, 0, 7, 3, 6, '#e3b45e')
      b(0, 3, 4.2, 3, 5, 1.2, '#ffe7a8')
  }
}

// Characters face local +Z. Limbs rotate independently around hip and shoulder pivots.
export function body(b, color, style, ally) {
  const guard = style === 'guard',
    crown = style === 'crown'
  const hair = guard ? '#894129' : style === 'mage' ? '#e5c494' : '#804329'
  const skin = ally ? '#ecab75' : '#493535'
  // Tunic, linen collar, satchel strap and brass clasp.
  b(0, 7, 0, 11, 11, 8, color)
  b(0, 7, 0, 12, 1, 9, bone)
  b(0, 9, 0, 12, 2, 9, beam)
  b(0, 9, 5, 3, 2, 1, gold)
  for (let i = 0; i < 4; i++) b(i * 2 - 3, 11 + i, 4, 2, 2, 1, wood)
  b(0, 15, 0, 12, 2, 10, ally ? bone : beam)
  b(0, 17, 0, 13, 11, 11, ally ? hair : color, 0.72)
  b(0, 18, 5, 11, 7, 3, skin)
  b(0, 19, 7, 2, 2, 2, ally ? '#cc7953' : slate)
  for (const s of signs) {
    b(s * 3, 21, 6.6, 2, 2, 1, ally ? charcoal : '#fff29d')
    b(s * 3, 23, 6.6, 3, 1, 1, ally ? hair : beam)
    b(s * 6, 18, 5, 2, 6, 3, ally ? hair : color)
    b(s * 7, 14, 0, 5, 4, 10, guard ? '#aabaca' : color, 1.22)
    b(s * 7, 14, 5, 4, 1, 1, gold)
    if (crown) b(s * 6, 28, 5, 3, 6, 4, gold)
  }
  if (crown) {
    b(0, 25, 0, 14, 6, 12, '#943638')
    b(0, 26, 0, 16, 3, 14, gold)
    b(0, 29, 6, 3, 7, 3, gold)
    b(0, 27, 7, 3, 3, 2, '#ca3942')
    b(0, 6, -6, 14, 13, 2, '#943638')
    b(0, 6, -6, 15, 2, 3, bone)
  } else if (style === 'mage') {
    b(0, 25, 0, 19, 2, 18, color, 0.68)
    b(0, 27, 0, 14, 2, 13, gold)
    for (let i = 0; i < 4; i++) b(i, 29 + i * 2, -i, 12 - i * 3, 2, 12 - i * 3, color)
    b(5, 34, -4, 2, 2, 2, gold)
  } else if (guard) {
    b(0, 24, 0, 16, 2, 15, charcoal)
    b(0, 26, 0, 15, 3, 14, '#839299')
    b(0, 29, 0, 11, 2, 11, '#abb8ba')
    b(0, 20, 7, 2, 7, 2, '#b4bec2')
    b(0, 30, 0, 4, 4, 12, color)
    b(0, 27, -6, 4, 6, 3, color, 0.74)
    if (ally) {
      b(0, 16, 6, 10, 3, 4, hair)
      b(0, 14, 6, 6, 3, 3, hair)
    }
  } else {
    b(0, 24, 0, 15, 2, 14, beam)
    b(0, 26, 0, 14, 3, 13, color)
    b(0, 29, -1, 10, 2, 9, color, 1.25)
    if (style === 'swift') {
      b(0, 25, 6, 16, 1, 6, color)
      for (let i = 0; i < 4; i++) b(-6, 27 + i * 2, -i * 2, 2, 3, 4, ally ? bone : tileRed)
    } else {
      b(0, 25, -7, 4, 3, 4, beam)
      b(2, 21, -8, 3, 5, 2, color)
    }
  }
  if (ally) {
    b(0, 6, -5, 12, 13, 2, color, 0.68)
    b(0, 6, -5, 12, 1, 3, gold)
    b(0, 11, -6, 4, 4, 1, bone)
    b(0, 10, -6, 2, 6, 1.2, bone)
  }
}
export function limb(b, color, style, side, arm) {
  b(0, -6, 0, 4, 6, 5, arm ? color : charcoal)
  b(0, -9, 1, 5, 4, 6, arm ? bone : wood)
  b(0, -6, 0, 5, 2, 6, arm ? wood : beam)
  if (!arm) return
  if (side === 1 && style === 'guard') {
    b(0, -8, 6, 12, 15, 3, gold)
    b(0, -8, 8, 10, 13, 2, color)
    b(0, -5, 9, 2, 8, 1, bone)
    b(0, -3, 9, 6, 3, 1.2, bone)
  } else if (side === -1) {
    if (style === 'mage') {
      b(0, -14, 5, 2, 23, 2, wood)
      b(0, 8, 5, 5, 6, 5, gold)
    } else {
      b(0, -7, 4, 8, 2, 3, gold)
      b(0, -5, 4, 3, 12, 2, '#c7e9fa')
    }
  }
}
