import { deckHeight } from './config.js'
import * as T from './vendor/three.module.min.js'

// Model coordinates are in voxels. Boxes are centered horizontally and start at their base.
export const unit = 32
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
export function random(seed) {
  return (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n)
}
const gold = '#e3b45e',
  charcoal = '#302b30',
  wood = '#764831',
  bone = '#f4dfb8',
  plaster = '#dfceb0',
  slate = '#66616a',
  tileRed = '#a44b32',
  beam = '#55362a'
const signs = [-1, 1]

// A hipped roof with staggered clay tiles, dark eaves and a ridge cap.
function roof(b, x, y, z, size, color) {
  b(x, y, z, size + 1, 2, size + 1, beam)
  const r = random(size + 7)
  for (let n = size; n > 0; n -= 4) {
    const base = y + 2 + (size - n) / 2
    const light = 1.28 - (0.56 * n) / size
    b(x, base, z, n, 2, n, color, light)
    for (let i = 2; i < n - 1; i += 4) {
      const offset = i - n / 2
      b(x + offset, base, z + n / 2, 2, 2.2, 0.6, color, light + 0.1 * r(5))
      b(x + n / 2, base, z + offset, 0.6, 2.2, 2, color, light + 0.1 * r(5))
    }
  }
  b(x, y + 2 + size / 2, z, 4, 2, 4, gold)
}

function facades(b, draw) {
  for (const s of signs) {
    draw((x, y, z, w, h, d, c, l) => b(s * x, y, s * z, w, h, d, c, l))
    draw((x, y, z, w, h, d, c, l) => b(s * z, y, -s * x, d, h, w, c, l))
  }
}

// Brass shoes cast in the Old Foundry. The same profile survives on its bench.
export function casting(b, x, y, z) {
  b(x, y, z, 6, 4, 6, charcoal)
  for (const dy of [0, 3]) b(x, y + dy, z, 7, 1, 7, gold)
  b(x, y + 1, z, 2, 2, 6.5, bone)
  b(x, y + 1, z, 6.5, 2, 2, bone)
}

export function vane(b, x, y, z) {
  b(x, y, z, 1.5, 13, 1.5, charcoal)
  b(x, y + 9, z, 21, 1.5, 1.5, gold)
  b(x - 7, y + 6, z, 4, 7, 2, tileRed)
  b(x + 7, y + 7, z, 2, 5, 2, gold)
  b(x, y + 12, z, 3, 3, 3, bone)
}

function deck(b, color, level) {
  const h = deckHeight * unit
  b(0, 0, 0, 28, 12, 28, plaster)
  b(0, 0, 0, 29, 3, 29, color)
  facades(b, (f) => {
    for (const x of [-12, 0, 12]) f(x, 0, 14, 2, 12, 2, beam)
    for (const x of [-6, 6]) {
      f(x, 5, 14, 5, 5, 1, charcoal)
      f(x, 5, 14.6, 1, 5, 1, wood)
      f(x, 4, 14.6, 7, 1, 2, wood)
      f(x - 1, 6, 14.6, 1, 3, 0.4, gold)
    }
    f(0, 10, 14, 29, 2, 2, wood)
    for (const x of [-12, 0, 12]) f(x, 10, 15, 2, 3, 2, beam)
  })
  b(0, h - 3, 0, 32, 2, 32, beam)
  const r = random(71)
  for (let j = 0; j < 10; j++) {
    const split = r(15) - 7
    for (const s of signs) {
      const len = 15 - s * split
      b(j * 3 - 13.5, h - 1, (split + s * 15) / 2, 2.76, 1, len - 0.3, '#b67e50', 0.76 + r(6) * 0.09)
      b(j * 3 - 13.5, h, s * 12, 0.7, 0.04, 0.7, beam)
    }
  }
  facades(b, (f) => {
    f(0, h - 1, 15, 30, 1, 2, color)
    f(14, h - 1, 14, 4, 1.1, 4, wood)
    f(14, h + 0.1, 14, 2, 0.08, 2, gold)
    if (!level) return
    // Keep the crossing, hatch and ladder clear between the corner posts.
    f(12, h, 12, 4, 7, 4, beam)
    for (let i = 0; i < 4; i++) f(6 + 2*i, h + i*2, 12, 2, 2.8, 2, wood)
    f(12, h + 7, 12, 7, 2, 7, color)
    if (level >= 2) {
      casting(f, 12, h + 9, 12)
      f(12, h + 13, 12, 4, 5, 4, '#ffb444')
      f(12, h + 18, 12, 6, 2, 6, charcoal)
      f(12, h + 20, 12, 2, 2, 2, gold)
    }
  })
  // Flush hatch and iron straps above the ladder.
  b(8, h, 8, 9, 0.05, 8, beam)
  for (const s of signs) {
    b(8 + s * 2, h + 0.05, 8, 3.7, 0.06, 7, wood)
    b(8, h + 0.11, 8 + s * 2, 8, 0.08, 1, charcoal)
    b(8 + s * 3, 0, 15, 1, 13, 2, '#b68655')
  }
  for (let j = 1; j < 13; j += 3) b(8, j, 15.4, 7, 1, 1, bone)
  b(-3, h, 0, 13, 0.08, 20, color)
  for (const s of signs) b(-3, h + 0.08, s * 8, 13, 0.07, 1, bone)
  for (let j = 0; j <= level; j++)
    b(-3 + ((j - level / 2) * 10) / (level + 1), h + 0.08, 0, 6 / (level + 1), 0.1, 10, gold)
}

function hearth(b, color, rank, frost) {
  b(0, 0, 0, 32, 0.16, 32, beam)
  const r = random(94)
  for (let i = -14; i < 16; i += 4)
    for (let j = -14; j < 16; j += 4) {
      b(i, 0.16, j, 3.85, 0.22, 3.85, frost ? '#42627b' : Math.hypot(i, j) < 11 ? slate : '#b69778', 0.77 + r(5) * 0.11)
    }
  facades(b, (f) => {
    f(0, 0.38, 13, 15, 0.1, 2, frost ? color : tileRed)
    for (let i = 0; i < 5; i++) {
      if (frost) f(2 + i*2, 0.4, 2 + i*2, 2, 0.15, 2, color)
      else f(i * 2, 0.4, 10 - i * 2, 2, 0.14, 2, gold)
    }
    f(0, 0.4, 5, 2, 0.16, 6, color)
    f(12, 0, 12, 7, 2, 7, slate)
    f(12, 2, 12, 5, 3, 5, plaster)
    const top = 7 + rank * 5
    f(12, 5, 12, 4, top - 5, 4, frost ? '#28526b' : beam)
    if (rank) {
      f(12, 6, 12, 7, 2, 7, gold)
      f(12, 8, 12, 2, 4, 5, color)
      f(12, 8, 12, 5, 4, 2, color)
    }
    if (rank === 2) casting(f, 12, 12, 12)
    f(12, top, 12, 7, 2, 7, frost ? gold : charcoal)
    if (frost) {
      f(12, top, 15, 1, 2, 1, '#28526b')
      f(12, top + 2, 12, 4, 6 + rank*2, 4, color)
      f(12, top + 8 + rank*2, 12, 2, 3, 2, '#ecffff')
      f(9, top + 2, 12, 2, 4, 3, '#4ba1da')
      f(0, 0.6, 7, 2, 0.2, 9, color)
      for (const side of signs) f(side * 2, 0.6, 8, 2, 0.2, 2, bone)
    } else {
      f(12, top + 2, 12, 6, 4, 6, '#e34c20')
      f(11, top + 5, 12, 4, 3, 4, color)
      f(12, top + 7, 12, 2, 3, 2, '#fff399')
    }
  })
  b(0, 0.56, 0, 6, 0.16, 6, gold)
  b(0, 0.72, 0, 4, 0.1, 4, bone)
}

function spire(b, color, rank) {
  b(0, 0, 0, 32, 1, 32, slate)
  b(0, 1, 0, 28, 2, 28, '#b09d84')
  b(0, 3, 0, 22, 14, 22, plaster)
  b(0, 3, 0, 23, 4, 23, tileRed)
  facades(b, (f) => {
    for (const x of [-6, 0, 6]) {
      f(x, 8, 11, 4, 6, 1, charcoal)
      f(x, 14, 11, 2, 1, 1, charcoal)
      f(x, 9, 11.5, 1, 4, 0.3, color)
      f(x, 7, 11, 5, 1, 2, bone)
    }
    f(11, 3, 11, 3, 14, 3, '#aa967c')
    for (let j = 0; j < 4; j++) f(11, 4 + j * 3, 11, 3.4, 2, 3.4, plaster)
  })
  const rise = rank * 7
  if (rank) {
    b(0, 17, 0, 22, rise, 22, charcoal)
    facades(b, f => {
      f(0, 16, 12, 26, 2, 2, gold)
      for (let i = -2; i <= 2; i++) f(i * 4, 18, 11, 2, rise - 2, 2, color)
      f(11, 17, 11, 4, rise, 4, wood)
      if (rank === 2) {
        casting(f, 11, 21, 11)
        f(11, 25, 11, 3, 12, 3, gold)
        f(11, 37, 11, 2, 4, 2, color)
      }
    })
  }
  roof(b, 0, 16 + rise, 0, 26, rank ? '#31617a' : tileRed)
  vane(b, 0, 42 + rise + rank * 2.5, 0)
  for (let i = 0; i < 5; i++) {
    const w = 9 - 3 * Math.abs(2 - i)
    b(0, 33 + rise + i * (2 + rank * 0.5), 0, w, 2 + rank * 0.5, w, color, 0.72 + i * 0.29)
  }
}
export function tower(b, { structure, color, levels }, level) {
  if (structure === 'deck') deck(b, color, level)
  else if (structure === 'rune') hearth(b, color, Math.min(level, 2), levels?.[level]?.slow > 0)
  else spire(b, color, Math.min(level, 2))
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

export function gate(b, keep) {
  if (keep) {
    b(10, 0, 0, 18, 38, 32, '#e1cda8')
    roof(b, 12, 38, 0, 32, tileRed)
    for (const s of [-1, 1]) {
      b(0, 0, s * 13, 14, 31, 12, '#ead3b1')
      b(-7, 16, s * 13, 2, 8, 4, charcoal)
      roof(b, 0, 31, s * 13, 18, '#be693e')
    }
    b(0, 23, 0, 10, 7, 16, gold)
    b(0, 0, 0, 4, 23, 12, wood)
    for (const s of signs) {
      b(10, 0, s * 16, 18, 6, 1, tileRed)
      for (const x of [5, 11, 17]) {
        b(x, 23, s * 16, 4, 8, 1, charcoal)
        b(x, 22, s * 16, 5, 1, 2, bone)
      }
      b(0, 0, s * 13, 15, 6, 13, tileRed)
      for (const x of [-4, 0, 4]) b(x, 19, s * 19, 2, 7, 1, charcoal)
    }
    // A watch bell hangs beneath the lintel facing the road.
    b(-4, 20, 0, 3, 10, 2, beam)
    b(-4, 16, 0, 6, 6, 6, gold)
    b(-4, 15, 0, 8, 2, 8, gold)
    b(-4, 13, 0, 2, 2, 2, charcoal)
    for (const side of signs) {
      b(-8, 11, side * 13, 2, 4, 6, tileRed)
      b(-8, 17, side * 13, 1, 5, 1, '#ffc45b')
    }
    b(12, 56, 0, 1, 16, 1, wood)
    b(17, 63, 0, 10, 7, 1, '#377b9a')
    b(17, 65, 0, 2, 3, 1.2, bone)
    return
  }
  for (let j = 0; j < 5; j++)
    b(
      -10 + j * 0.6,
      0,
      0,
      1,
      42 - j * 4,
      32 - j * 5,
      ['#413546', '#694761', '#966786', '#c693a6', '#ffdcbf'][j],
    )
  for (const s of [-1, 1]) {
    for (let j = 0; j < 6; j++) b(-10, j * 7, s * 16, 10, 6.8, 8, '#877769', 0.8 + j * 0.08)
    b(-4.9, 19, s * 16, 1, 18, 6, '#903a3c')
    b(-4.3, 25, s * 16, 0.4, 6, 2, gold)
    for (let k = 0; k < 4; k++) b(-10, 32 + k * 2, s * (11 - k * 2), 9, 2, 4, '#a49483')
    b(-10, 42, s * 16, 12, 3, 10, gold)
    b(-10, 45, s * 16, 5, 8, 5, tileRed)
  }
  b(-10, 40, 0, 8, 6, 26, charcoal)
  b(-10, 44, 0, 10, 8, 8, '#b85769')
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
