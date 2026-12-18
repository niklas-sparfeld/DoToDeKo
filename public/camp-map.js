import { hasLineOfSight } from './attack-ray.js'
import { topAt } from './voxel-world.js'
import { flags, fires, cover, roof } from './cover-models.js'
export { flags, fires, cover, roof }
export const surface = topAt
export const rifleRadius = 0.16

export const radius = 2.4, capture = 60, respawnTicks = 40
// Battlefield-style ticket countdown: both teams start with the same pool.
// Each uncontested held flag drains one enemy ticket per second (20 ticks),
// and each death costs one ticket.
export const ticketStart = 300, bleedTicks = 20, deathTicket = 1
export const rangerEye = 0.53, rangerHeight = 0.66
export const crouchEye = 0.35, crouchHeight = 0.5
// Tactical minimap: each team remembers spotted enemies briefly after losing sight.
export const sight = 18, contactMemory = 100, deathMemory = 120
export const eyeOf = f => (f.crouch ? crouchEye : rangerEye)
export const heightOf = f => (f.crouch ? crouchHeight : rangerHeight)
export { campClearing, campFlatTile } from './cover-models.js'

export const flagOwner = flag => Math.abs(flag.progress) === capture ? Number(flag.progress < 0) : null
export const contested = flag => flag.inside[0] > 0 && flag.inside[0] === flag.inside[1]
export function controlledFlags(c) {
  const held = [0, 0]
  for (const flag of c?.flags ?? []) {
    const owner = flagOwner(flag)
    if (owner !== null && !contested(flag)) held[owner]++
  }
  return held
}
// Serializable death record shared by the minimap cross and scene fall pose.
export function recordDeath(deaths, fighter, time, zone) {
  const death = {
    a: fighter.a, b: fighter.b, z: Number.isFinite(fighter.z) ? fighter.z : 0,
    team: fighter.team ?? 0, slot: fighter.slot ?? 0, player: fighter.player ?? 0, time,
    yaw: Number.isFinite(fighter.yaw) ? fighter.yaw : 0,
    crouch: !!fighter.crouch,
  }
  if (zone) death.zone = zone
  deaths.push(death)
  return death
}

// Line of sight between two fighters, blocked by terrain, cover and buildings.
export function visible(g, from, to, range = Infinity) {
  const d = Math.hypot(to.a - from.a, to.b - from.b)
  if (d > range) return false
  return hasLineOfSight(g,
    { a: from.a, b: from.b, z: (from.z ?? 0) + eyeOf(from) },
    { a: to.a, b: to.b, z: (to.z ?? 0) + (to.crouch ? 0.24 : 0.4) })
}
