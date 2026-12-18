import { raycast, topAt } from './voxel-world.js'
import { flags, fires, cover, roof } from './cover-models.js'
export { flags, fires, cover, roof }
export const surface = topAt
export const rifleRadius = 0.16

export const radius = 2.4, target = 1200, capture = 60, respawnTicks = 40
export const rangerEye = 0.53, rangerHeight = 0.66
export const crouchEye = 0.35, crouchHeight = 0.5
// Tactical minimap: each team remembers spotted enemies briefly after losing sight.
export const sight = 18, contactMemory = 100, deathMemory = 120
export const eyeOf = f => (f.crouch ? crouchEye : rangerEye)
export const heightOf = f => (f.crouch ? crouchHeight : rangerHeight)
export function campHeight(a, b) {
  for (const o of cover) {
    if (Math.abs(o.a - a) > o.w / 2 || Math.abs(o.b - b) > o.d / 2) continue
    return o.kind === 'tent' ? roof(b - o.b) : o.h
  }
  return 0
}

export { campClearing, campFlatTile } from './cover-models.js'

export const flagOwner = flag => Math.abs(flag.progress) === capture ? Number(flag.progress < 0) : null
export const contested = flag => flag.inside[0] > 0 && flag.inside[0] === flag.inside[1]

// Line of sight between two fighters, blocked by terrain, cover and buildings.
export function visible(g, from, to, range = Infinity) {
  const d = Math.hypot(to.a - from.a, to.b - from.b)
  if (d > range) return false
  return raycast(g,
    { a: from.a, b: from.b, z: (from.z ?? 0) + eyeOf(from) },
    { a: to.a, b: to.b, z: (to.z ?? 0) + (to.crouch ? 0.24 : 0.4) }) === Infinity
}
