import { position, x, y, worldCell, elevationAt } from './world.js'
import { raycast, topAt } from './voxel-world.js'
import { walker } from './navigation.js'
import { structure } from './config.js'
import { firingHeight, parapet, unit } from './voxel-models.js'

// Overhead actors stand on the same sills and planks they can step over.
// Cap the sample so a branch or roof cannot lift the shot above cover.
export function torso(g, a, b) {
  const base = elevationAt(g, worldCell(g, a, b))
  const floor = topAt(g, a, b, 0, base + walker.step)
  return { a, b, z: (Number.isFinite(floor) ? floor : base) + walker.height / 2 }
}

export function aimPoint(g, u) {
  const [a, b] = position(u, g.width)
  if (u.structure) return { a, b, z: (u.structure === 'Nexus' ? 5 : 24) / 32 }
  if (Number.isFinite(u.z)) return { a, b, z: u.z + (u.crouch ? 0.24 : 0.4) }
  return torso(g, a, b)
}

export function muzzle(g, u) {
  if (u.structure) return { a: u.a, b: u.b, z: parapet / unit }
  if (u.a != null || u.to != null) return aimPoint(g, u)
  const a = x(u.i, g.width), b = y(u.i, g.width)
  const height = firingHeight(structure(u), u.level ?? 0, walker.height / 2)
  return { a, b, z: elevationAt(g, u.i) + height }
}

export function traceShot(g, from, to, ignore) {
  const query = { ignore }
  const fraction = Math.min(1, raycast(g, from, to, query))
  const end = fraction === 1 ? to : {
    a: from.a + (to.a-from.a)*fraction,
    b: from.b + (to.b-from.b)*fraction,
    z: from.z + (to.z-from.z)*fraction,
  }
  return { from, end, fraction, owner: query.owner }
}

export function attackRay(g, attacker, target, from = muzzle(g, attacker)) {
  const ray = traceShot(g, from, aimPoint(g, target), attacker)
  ray.clear = ray.fraction === 1 || ray.owner === target
  return ray
}

export function hasLineOfSight(g, from, to, target) {
  const query = {}
  return raycast(g, from, to, query) === Infinity || (target != null && query.owner === target)
}

// Keep serialized shots independent of model references and later map edits.
export function endpoints({ from, end }) {
  return { from: [from.a, from.b], fromZ: from.z, target: [end.a, end.b], targetZ: end.z }
}

// Start secondary rays a fraction of a voxel back on the incident side.
// Starting exactly on the plane would put half the blasts inside the wall.
export function blastOrigin({ from, end, fraction }) {
  if (fraction === 1) return end
  return { a: end.a + (from.a-end.a)*1e-6, b: end.b + (from.b-end.b)*1e-6,
    z: end.z + (from.z-end.z)*1e-6 }
}

export function exposed(g, origin, u, radius) {
  const [a, b] = position(u, g.width)
  return Math.hypot(a-origin.a, b-origin.b) <= radius &&
    hasLineOfSight(g, origin, aimPoint(g, u), u)
}

// Both Rook and players use these segments. Recompute at release so a
// telegraph cannot authorize a hit through a newly placed obstacle.
export function lineRay(g, from, dx, dy, range) {
  const end = { a: from.a + dx*range, b: from.b + dy*range, z: from.z }
  return traceShot(g, from, end)
}

export function lineContact(g, ray, dx, dy, range, radius, u) {
  const [a, b] = position(u, g.width)
  const x = a-ray.from.a, y = b-ray.from.b
  const along = x*dx + y*dy, length = range*ray.fraction
  if (ray.owner === u) return 1
  if (along < 0 || along > length || (along === length && ray.fraction < 1) ||
      Math.abs(x*dy-y*dx) > radius) return
  // Width can catch bodies beside the beam, but never around a corner.
  const at = { a: ray.from.a + along*dx, b: ray.from.b + along*dy, z: ray.from.z }
  if (hasLineOfSight(g, at, aimPoint(g, u), u)) return length ? along/length : 0
}

export function circleRay(g, from, point) {
  const end = point[0] === from.a && point[1] === from.b ? from : torso(g, ...point)
  return traceShot(g, from, end)
}
