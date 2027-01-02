// Shared Rifleman operations. Callers supply orders, legal targets and hit consequences.
import { worldCell } from './world.js'
import { topAt, moveBody, raycast } from './voxel-world.js'
import { resolveMovementProfile, rifleBlastStride } from './movement.js'
import { rifleRadius, rangerHeight, heightOf, eyeOf, deathMemory } from './camp-map.js'
import { WEAPONS, LAUNCHER_ID, advanceRifle, startReload, takeWeaponShot, traceRifle } from './rifle.js'
import { queueRangeImpact, ROCKET_SPEED, ROCKET_RADIUS_VOXELS, ROCKET_ENERGY } from './range-impact.js'
import { expireStructureEvents } from './range-structure.js'
import { stepRifleSkills } from './rifle-skills.js'
import { queueShovelSwing, stepSoilWorld } from './shovel.js'
import { shovelAllowed } from './world-policy.js'

const ROCKET_MUZZLE = 0.25

export function advanceRifleClock(store) {
  store.time = (store.time ?? 0) + 1
  store.shots = (store.shots ?? []).filter(s => store.time - s.time < 3)
  store.deaths = (store.deaths ?? []).filter(d => store.time - d.time < deathMemory)
  if (store.structureEvents?.length) expireStructureEvents(store)
  if (store.rocketBursts?.length)
    store.rocketBursts = store.rocketBursts.filter(burst => --burst.life > 0)
}

function playerOrder(f, time) {
  if (!f.input || f.input.until < time) {
    if (f.triggerSource === 'input') {
      f.trigger = false
      f.triggerSource = null
      f.semiHeld = false
      f.fireQueued = false
    }
    return { da: 0, db: 0, reload: false, crouch: false, slow: false }
  }
  const { forward, right, reload, jump, crouch, slow } = f.input
  f.input.jump = false
  f.input.reload = false
  const stride = (crouch ? 0.58 : 1) * (slow ? 0.52 : 1)
  const speed = 0.15 * stride / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { da: (s * forward + k * right) * speed, db: (s * right - k * forward) * speed, reload, jump, crouch, slow }
}

function travel(g, f, { da, db, jump, crouch: orderCrouch }) {
  if (jump && f.grounded) f.vz = 0.23
  f.vz -= 0.023
  if (f.crouch && !orderCrouch && topAt(g, f.a, f.b, rifleRadius, f.z + rangerHeight) <= f.z)
    f.crouch = false
  if (orderCrouch) f.crouch = true
  const profile = resolveMovementProfile(g, f)
  ;[da, db] = rifleBlastStride(f, da, db)
  const requested = Math.hypot(da, db)
  const stride = 0.15 * (f.crouch ? 0.58 : 1) * (f.slow ? 0.52 : 1)
  const budget = requested > 0 ? requested : stride
  const { ground, z } = moveBody(g, f, da, db, f.z + f.vz, rifleRadius, heightOf(f), profile,
    profile ? { budget } : undefined)
  // Follow terrain steps down without an airborne tick on the lip.
  const drop = profile ? profile.maxDown / 32 : 0.16
  f.grounded = z <= ground || (f.grounded && f.vz <= 0 && f.z - ground <= drop)
  f.z = f.grounded ? ground : z
  if (f.grounded) f.vz = 0
  f.i = f.to = worldCell(g, f.a, f.b) ?? f.i
}

export function moveRifleman(g, f, time, { order = playerOrder(f, time), launcher = false } = {}) {
  f.slow = !!order.slow
  const { a, b } = f
  travel(g, f, order)
  f.moving = Math.abs(f.a - a) + Math.abs(f.b - b) > 1e-4
  advanceRifle(f, launcher)
  if (order.reload) startReload(f, launcher)
  return order
}

export function fireRifleman(g, store, f, { targets = [], onHit, launcher = false }) {
  if (!f.trigger && !f.fireQueued) {
    f.spray = 0
    return
  }
  if (f.cooldown) return
  const aim = takeWeaponShot(f, store.time, { launcher })
  if (!aim) return
  if (aim.weapon === LAUNCHER_ID) return launchRocket(g, store, f, aim)
  const shovel = aim.weapon === 'shovel' && shovelAllowed(g)
  if (shovel && (f.shovelMode === 'fill' || !targets.length))
    return queueShovelSwing(g, f, f.shovelMode === 'fill' ? 'fill' : 'dig', g.tick)
  let struck = false
  for (const pellet of aim.shots) {
    const hit = traceRifle(g, targets, f, pellet.yaw, pellet.pitch, store.shots, store.time, f.player, {
      range: aim.range, weapon: aim.weapon, melee: aim.melee,
    })
    if (!hit || hit.target.warded) continue
    struck = true
    onHit(f, hit, aim)
  }
  if (shovel && !struck) queueShovelSwing(g, f, 'dig', g.tick)
}

// Finish even when the shooter has left. All impacts see the same geometry.
export function resolveRifleEffects(g, store) {
  if (store.rockets?.length)
    store.rockets = store.rockets.filter(rocket => advanceRocket(g, store, rocket))
  stepRifleSkills(g)
  if (store.pendingImpacts?.length || store.pendingSwings?.length) stepSoilWorld(g)
}

function rocketHitInfo(query) {
  // Only authoritative structural parts carry an owner id. Immutable ground and
  // boundary furniture still detonate the rocket but never receive structure
  // edits, so their direct-hit metadata is omitted.
  if (!query?.ownerId || !query.localCell || !query.face) return null
  return { ownerId: query.ownerId, localCell: query.localCell, face: query.face }
}

function detonateRocket(g, r, rocket, origin, hit) {
  const radiusTiles = ROCKET_RADIUS_VOXELS / 32
  r.rocketBursts.push({
    id: rocket.id, player: rocket.player, a: origin.a, b: origin.b, z: origin.z, life: 32,
    radius: radiusTiles, team: rocket.team ?? 0, kind: 'rocket',
  })
  queueRangeImpact(g, {
    tick: g.tick,
    projectileId: rocket.id,
    shooterId: rocket.shooterId,
    role: rocket.role,
    weapon: rocket.weapon,
    origin: { a: origin.a, b: origin.b, z: origin.z },
    direction: { a: rocket.direction.a, b: rocket.direction.b, z: rocket.direction.z },
    radiusVoxels: ROCKET_RADIUS_VOXELS,
    energy: ROCKET_ENERGY,
    ...(hit ? { hit } : {}),
  })
}

function detonateRocketOnContact(g, r, rocket, from, to, fraction, query) {
  const origin = {
    a: from.a + (to.a - from.a) * fraction,
    b: from.b + (to.b - from.b) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  }
  // The collision grid treats the outside as solid. Expire at that
  // boundary, but keep real hits earlier in the same segment.
  if (query.outOfBounds) return
  const hit = rocketHitInfo(query)
  detonateRocket(g, r, rocket, origin, hit)
}

function launchRocket(g, r, f, aim) {
  const yaw = aim.yaw ?? f.yaw ?? 0
  const pitch = aim.pitch ?? f.pitch ?? 0
  const cos = Math.cos(pitch)
  const direction = {
    a: Math.sin(yaw) * cos,
    b: -Math.cos(yaw) * cos,
    z: Math.sin(pitch),
  }
  const projectileId = r.nextRifleId++
  const eye = {
    a: f.a, b: f.b,
    z: (Number.isFinite(f.z) ? f.z : 0) + eyeOf(f),
  }
  const rocket = {
    id: projectileId,
    generation: r.generation,
    shooterId: f.player ?? 0,
    owner: f.player ?? 0,
    player: f.player ?? 0,
    role: 'ranger',
    weapon: 'rocket',
    team: f.team ?? 0,
    a: eye.a, b: eye.b, z: eye.z,
    direction,
    traveled: 0,
    maxRange: Number.isFinite(aim.range) ? aim.range : WEAPONS[LAUNCHER_ID].range,
    launchTick: g.tick,
  }
  const muzzle = {
    a: eye.a + direction.a * ROCKET_MUZZLE,
    b: eye.b + direction.b * ROCKET_MUZZLE,
    z: eye.z + direction.z * ROCKET_MUZZLE,
  }
  const query = {}
  const fraction = Math.min(1, raycast(g, eye, muzzle, query))
  if (fraction < 1) {
    detonateRocketOnContact(g, r, rocket, eye, muzzle, fraction, query)
    return
  }
  rocket.a = muzzle.a
  rocket.b = muzzle.b
  rocket.z = muzzle.z
  r.rockets.push(rocket)
}

function advanceRocket(g, r, rocket) {
  const dir = rocket.direction
  const remaining = rocket.maxRange - (rocket.traveled ?? 0)
  if (!(remaining > 0) || !(ROCKET_SPEED > 0)) return false
  const distance = Math.min(ROCKET_SPEED, remaining)
  const from = { a: rocket.a, b: rocket.b, z: rocket.z }
  const to = {
    a: from.a + dir.a * distance,
    b: from.b + dir.b * distance,
    z: from.z + dir.z * distance,
  }
  const query = {}
  const fraction = Math.min(1, raycast(g, from, to, query))
  if (fraction < 1) {
    detonateRocketOnContact(g, r, rocket, from, to, fraction, query)
    return false
  }
  if (worldCell(g, to.a, to.b) == null || to.z < -1 || to.z > 12) return false
  rocket.a = to.a
  rocket.b = to.b
  rocket.z = to.z
  rocket.traveled = (rocket.traveled ?? 0) + distance
  if (rocket.traveled >= rocket.maxRange) return false
  return true
}
