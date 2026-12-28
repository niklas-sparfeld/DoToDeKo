import { deckHeight } from './config.js'
import { random } from './cover-shapes.js'
import { STRUCTURE_META } from './structure-material.js'

export function taggedEmitter(emit, defaults) {
  const tagged = (x, y, z, w, h, d, color, shade, meta) =>
    emit(x, y, z, w, h, d, color, shade, meta ? { ...defaults, ...meta } : defaults)
  if (emit.clayRoof) tagged.clayRoof = emit.clayRoof
  return tagged
}

export const unit = 32
export const towerScale = t => t.building ? 0.4 : 1
export { random }
export const gold = '#e3b45e',
  charcoal = '#302b30',
  wood = '#764831',
  bone = '#f4dfb8',
  plaster = '#dfceb0',
  slate = '#66616a',
  tileRed = '#a44b32',
  beam = '#55362a'
export const signs = [-1, 1]

// A hipped roof with staggered clay tiles, dark eaves and a ridge cap.
function roof(b, x, y, z, size, color) {
  b(x, y, z, size + 1, 2, size + 1, beam)
  if (b.clayRoof) b.clayRoof(x, y + 2, z, size, color)
  else steppedRoof(b, x, y, z, size, color)
  b(x, y + 2 + size / 2, z, 4, 2, 4, gold)
}

function steppedRoof(b, x, y, z, size, color) {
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

const runeTop = rank => 7 + rank * 5
const spireRise = rank => rank * 7
const crystalBase = 33
const crystalStep = rank => 2 + rank * 0.5
export const parapet = 37

// Fire from a standing shooter's torso, the hearth flame or the luminous
// centre segment of a spire. The same dimensions drive the rendered boxes.
export function firingHeight(kind, level, torsoHeight) {
  const rank = Math.min(level, 2)
  if (kind === 'deck') return deckHeight + torsoHeight
  if (kind === 'rune') return (runeTop(rank) + 2) / unit
  return (crystalBase + spireRise(rank) + 2 * crystalStep(rank) + 1) / unit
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
    const top = runeTop(rank)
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
  const rise = spireRise(rank)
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
    b(0, crystalBase + rise + i * crystalStep(rank), 0, w, crystalStep(rank), w, color, 0.72 + i * 0.29)
  }
}
function branchTrim(b, structure, color, branch, level) {
  if (!branch) return
  const h = deckHeight * unit
  if (structure === 'deck') {
    if (branch === 'repeater') {
      b(-12, h + 9, -4, 5, 6, 5, color)
      b(12, h + 9, -4, 5, 6, 5, color)
      b(0, h + 10, 0, 3, 5, 16, '#e8c37b')
    } else if (branch === 'volley') {
      for (const x of [-10, 0, 10]) {
        b(x, h + 8, 2, 4, 5, 10, '#e8c37b')
        b(x, h + 13, 6, 2, 3, 3, color)
      }
    }
  } else if (structure === 'rune') {
    if (branch === 'inferno') {
      for (const [x, z] of [[-12, -12], [12, -12], [-12, 12], [12, 12]]) {
        b(x, 2, z, 4, 12, 4, '#bd4b22')
        b(x, 14, z, 2, 4, 2, '#ffb246')
      }
    } else if (branch === 'mortar') {
      b(0, 12, 0, 20, 10, 20, '#4c5763')
      b(0, 22, 0, 12, 7, 12, '#2b3138')
      b(0, 29, 0, 8, 4, 8, '#ffb246')
    } else if (branch === 'deep-freeze') {
      for (const s of [-1, 1]) {
        b(s * 13, 2, 0, 3, 30, 5, '#b8f5ff')
        b(0, 2, s * 13, 5, 30, 3, '#8fe6ff')
      }
      b(0, 32, 0, 10, 5, 10, '#e8ffff')
    } else if (branch === 'winterstorm') {
      for (const s of [-1, 1]) {
        b(s * 12, 1, 0, 4, 24, 4, '#76d9ff')
        b(0, 1, s * 12, 4, 24, 4, '#76d9ff')
      }
      b(0, 25, 0, 16, 4, 16, '#c8f7ff')
    }
  } else if (structure === 'solid') {
    if (branch === 'sharpshooter') {
      b(0, 44 + Math.min(level, 2) * 4, 0, 2, 28, 2, '#f3db9a')
      b(0, 68 + Math.min(level, 2) * 4, 0, 8, 2, 8, '#f3db9a')
    } else if (branch === 'ballista') {
      for (const s of [-1, 1]) {
        b(s * 9, 16, 0, 3, 18, 3, '#c9d8e6')
        b(0, 28, s * 9, 3, 18, 3, '#c9d8e6')
      }
      b(0, 34, 0, 26, 2, 4, '#d8b070')
      b(0, 36, 0, 4, 2, 26, '#d8b070')
    }
  }
}
function eyeTower(b, color, rank) {
  b(0, 0, 0, 32, 2, 32, '#3d4752')
  b(0, 2, 0, 23, 4, 23, '#7b8792')
  b(0, 6, 0, 11, 9, 11, color)
  b(0, 13, 0, 17, 2, 17, gold)
  const bars = [[14, 5], [16, 11], [18, 17], [20, 21], [22, 17], [24, 11], [26, 5]]
  facades(b, f => {
    for (const [y, w] of bars) f(0, y, 11.4, w + 3, 2.2, 2.4, '#26313a')
    for (const [y, w] of bars) f(0, y + 0.5, 12.4, Math.max(2, w - 3), 1.7, 1.8, '#e9f5f7')
    f(0, 17.5, 13.2, 8 + rank, 5 + rank, 1.4, color)
    f(0, 19.2, 14, 3.2, 2.8, 1.2, '#10202a')
    f(1.5 + rank * 0.4, 20.2, 14.7, 1.2, 1.2, 0.8, '#fff6d5')
  })
  b(0, 30, 0, 8 + rank * 2, 2, 8 + rank * 2, color)
  b(0, 32 + rank * 2, 0, 3, 2, 3, '#e9f5f7')
}
export function tower(b, { id, structure, color, levels, detect }, level, branch = null) {
  const emit = taggedEmitter(b, structure === 'deck' ? STRUCTURE_META.timber : STRUCTURE_META.stone)
  if (detect || id === 'eye') eyeTower(emit, color, Math.min(level, 2))
  else if (structure === 'deck') deck(emit, color, level)
  else if (structure === 'rune') hearth(emit, color, Math.min(level, 2), levels?.[level]?.slow > 0 || branch === 'deep-freeze' || branch === 'winterstorm')
  else spire(emit, color, Math.min(level, 2))
  branchTrim(emit, structure, color, branch, level)
}
export function gate(b, keep) {
  b = taggedEmitter(b, STRUCTURE_META.stone)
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

export function landmarkModel(b, nexus, color) {
  b = taggedEmitter(b, STRUCTURE_META.stone)
  b(0, 0, 0, 36, 5, 36, '#45475a')
  b(0, 5, 0, 32, 5, 32, '#b7b49c')
  if (!nexus) {
    b(0, 10, 0, 21, 27, 21, '#737485')
    for (const side of [-1, 1]) {
      for (const i of [-5, 5]) {
        b(i, 17, side * 10, 2, 8, 2, '#302b30')
        b(side * 10, 17, i, 2, 8, 2, '#302b30')
      }
    }
    b(0, 27, 0, 23, 2, 23, '#55362a')
    b(0, 29, 0, 22, 6, 22, color)
    b(0, 35, 0, 25, 2, 25, '#e3b45e')
    b(0, parapet, 0, 29, 6, 29, '#c7bfa5')
  }
  for (const a of [-1, 1]) for (const d of [-1, 1]) {
    const h = nexus ? 10 : 43
    b(a * 12, h, d * 12, 6, 9, 6, '#ded5bb')
    b(a * 12, h + 8, d * 12, 7, 2, 7, '#55362a')
    b(a * 12, h + 10, d * 12, 4, 2, 4, '#e3b45e')
  }
}

// Centred boxes in tiles, with optional rotation around the x axis.
export function barricadeModel(block, height, lift = 1) {
  const emit = (color, y, z, w, h, d, angle = 0) =>
    block(color, y, z, w, h, d, angle, STRUCTURE_META.timber)
  const h = (height - 0.06) * lift
  for (const side of [-1, 1])
    emit(side < 0 ? '#6b3f28' : '#7d4b2d', 0.06 + h * 0.5, side * 0.33, 0.16, h, 0.16)
  emit('#9a5c35', 0.06 + h * 0.34, 0, 0.12, 0.105, 0.94)
  emit('#8a4f2f', 0.06 + h * 0.78, 0, 0.12, 0.105, 0.94)
  emit('#6b3f28', 0.06 + h * 0.55, 0, 0.1, 0.1, h * 0.95, 0.62)
}
