import {
  cell, treeAt, elevationAt, areaOf, regionX, sectorOf, yardHeight, yardBarricadeCover, yardBarricadeRaised, yardBarricadeHeight, W,
} from './world.js'
import { deckHeight, structure } from './config.js'

export const radius = 2.4, target = 1200, capture = 60, respawnTicks = 40
export const rangerEye = 0.53, rangerHeight = 0.66
export const crouchEye = 0.35, crouchHeight = 0.5
// Tactical minimap: each team remembers spotted enemies briefly after losing sight.
export const sight = 18, contactMemory = 100, deathMemory = 120
export const eyeOf = f => (f.crouch ? crouchEye : rangerEye)
export const heightOf = f => (f.crouch ? crouchHeight : rangerHeight)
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
export function campHeight(a, b) {
  for (const o of cover) {
    if (Math.abs(o.a - a) > o.w / 2 || Math.abs(o.b - b) > o.d / 2) continue
    return o.kind === 'tent' ? roof(b - o.b) : o.h
  }
  return 0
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

export function surface(g, a, b) {
  const i = cell(a, b, g.width)
  if (i == null || treeAt(g, i)) return Infinity
  const localA = a - regionX(sectorOf(g, i), g.frontier ?? 1, g)
  if (areaOf(g, i) === 'camp') return campHeight(localA, b)
  if (g.routeVersion && g.mode === 'journey' && areaOf(g, i) === 'forest' && sectorOf(g, i) === 7) {
    const cover = yardHeight(localA, b)
    if (cover) return cover
    const barricade = yardBarricadeCover(localA, b)
    if (yardBarricadeRaised(g, barricade)) return yardBarricadeHeight
  }
  const base = elevationAt(g, i)
  const t = g.towers.find(t => t.i === i)
  if (t) {
    // Runes are low hearth slabs (0.38 voxels, matching voxels.js) that
    // Riflemen step across without jumping; only their corner braziers rise.
    const h = structure(t) === 'deck' ? deckHeight : structure(t) === 'rune' ? 0.38 / 32 : 1.4
    return base + h * (t.building ? 0.4 : 1)
  }
  const building = g.allies.find(u => u.structure && u.i === i)
  if (building) return building.structure === 'Nexus' ? 1.35 : 1.63
  return base
}

export const flagOwner = flag => Math.abs(flag.progress) === capture ? Number(flag.progress < 0) : null
export const contested = flag => flag.inside[0] > 0 && flag.inside[0] === flag.inside[1]

// Line of sight between two fighters, blocked by terrain, cover and buildings.
export function visible(g, from, to, range = Infinity) {
  const d = Math.hypot(to.a - from.a, to.b - from.b)
  if (d > range) return false
  if (d < 1e-6) return true
  const h = (from.z ?? 0) + eyeOf(from)
  const rise = (to.z ?? 0) + (to.crouch ? 0.24 : 0.4) - h
  for (let t = 0.16 / d; t < 1; t += 0.16 / d) {
    if (surface(g, from.a + (to.a - from.a) * t, from.b + (to.b - from.b) * t) >= h + rise * t) return false
  }
  return true
}
