import { traceShot } from './attack-ray.js'
import { eyeOf, heightOf, rifleRadius } from './camp-map.js'

// CS 1.6-flavoured AK-47: 30-round magazine, 600 RPM, controlled bursts,
// recoil that climbs and recovers, stance/movement accuracy and locational
// damage. Simulation ticks run at 20 Hz, so cycle/reload are in ticks.
export const RIFLE = Object.freeze({
  name: 'AK-47',
  magazine: 30,
  cycle: 2,
  reload: 50,
  range: 24,
  body: 40,
  botBody: 17,
  headMult: 2.5,
  legMult: 0.7,
  headFrom: 0.82,
  legsBelow: 0.28,
  runSpread: 0.05,
  slowSpread: 0.018,
  crouchSpread: 0.006,
  airSpread: 0.07,
  bloom: 0.45,
  crouchSteady: 0.65,
  kick: 0.012,
  crouchKick: 0.72,
  maxRecoil: 0.12,
  recover: 0.86,
  drift: 0.0032,
  maxDrift: 0.04,
  botBurst: 3,
  botPause: 26,
})

export const HIT_ZONES = Object.freeze([
  Object.freeze({ id: 'head', label: 'headshot' }),
  Object.freeze({ id: 'body', label: 'body' }),
  Object.freeze({ id: 'legs', label: 'legs' }),
])

export function ensureRangerWeapon(h) {
  if (!h) return
  if (!Number.isInteger(h.ammo) || h.ammo < 0 || h.ammo > RIFLE.magazine) h.ammo = RIFLE.magazine
  if (!Number.isInteger(h.reload) || h.reload < 0) h.reload = 0
  if (!Number.isFinite(h.cooldown) || h.cooldown < 0) h.cooldown = 0
  if (!Number.isFinite(h.recoil) || h.recoil < 0) h.recoil = 0
  if (!Number.isFinite(h.recoilYaw)) h.recoilYaw = 0
  if (!Number.isInteger(h.spray) || h.spray < 0) h.spray = 0
}

export function resetRangerWeapon(h) {
  if (!h) return
  h.ammo = RIFLE.magazine
  h.reload = 0
  h.cooldown = 0
  h.recoil = 0
  h.recoilYaw = 0
  h.spray = 0
}

export function startReload(h) {
  ensureRangerWeapon(h)
  if (h.reload > 0 || h.ammo >= RIFLE.magazine) return false
  h.reload = RIFLE.reload
  h.spray = 0
  return true
}

// Advance reload, cadence and recoil recovery once per simulation tick.
export function advanceRifle(h) {
  ensureRangerWeapon(h)
  if (h.reload > 0) {
    h.reload--
    if (h.reload === 0) h.ammo = RIFLE.magazine
  }
  if (h.cooldown > 0) h.cooldown--
  if (h.recoil) {
    h.recoil *= RIFLE.recover
    if (h.recoil < 0.0005) h.recoil = 0
  }
  if (h.recoilYaw) {
    h.recoilYaw *= RIFLE.recover
    if (Math.abs(h.recoilYaw) < 0.0005) h.recoilYaw = 0
  }
}

// Current cone of fire in radians. Running is worst, slow walking steadier,
// crouching steadies every stance, and accumulated recoil blooms the cone.
export function rifleSpread(h) {
  const moving = h.moving
    ? h.crouch ? RIFLE.crouchSpread : h.slow ? RIFLE.slowSpread : RIFLE.runSpread
    : 0
  const base = h.grounded === false ? RIFLE.airSpread : moving
  const bloom = Math.max(0, h.recoil ?? 0) * RIFLE.bloom
  return (base + bloom) * (h.crouch ? RIFLE.crouchSteady : 1)
}

export function hitZone(target, z) {
  const height = heightOf(target)
  const rel = height > 0 ? (z - (target.z ?? 0)) / height : 0
  if (rel >= RIFLE.headFrom) return 'head'
  if (rel < RIFLE.legsBelow) return 'legs'
  return 'body'
}

export function zoneDamage(zone, base) {
  const mult = zone === 'head' ? RIFLE.headMult : zone === 'legs' ? RIFLE.legMult : 1
  return Math.max(1, Math.round(base * mult))
}

// Fire one round if the rifle is ready. Returns the perturbed aim used for
// this shot, or null while reloading/cooling/empty. Recoil is applied after
// the shot so the first round from a steady stance follows the crosshair.
export function takeRifleShot(h, time, { bot = false } = {}) {
  ensureRangerWeapon(h)
  if (h.reload > 0) return null
  if (h.ammo <= 0) {
    startReload(h)
    return null
  }
  if (h.cooldown > 0) return null
  const spread = rifleSpread(h)
  const seed = (h.slot ?? 0) * 83 + (h.team ?? 0) * 9
  const swirl = Math.abs(Math.sin((time + 1) * 42.37 + seed))
  const sway = Math.sin((time + 1) * 57.13 + (h.slot ?? 0) * 31 + (h.team ?? 0) * 5)
  const yaw = (h.yaw ?? 0) + (h.recoilYaw ?? 0) + (swirl - 0.5) * 2 * spread
  const pitch = (h.pitch ?? 0) + (h.recoil ?? 0) + sway * spread * 0.5
  h.ammo--
  const n = h.spray ?? 0
  h.spray = n + 1
  h.cooldown = RIFLE.cycle
  const kick = RIFLE.kick * (bot ? 0.75 : 1) * (h.crouch ? RIFLE.crouchKick : 1) *
    (1 + Math.min(1.2, n * 0.12))
  h.recoil = Math.min(RIFLE.maxRecoil, (h.recoil ?? 0) + kick)
  const drift = Math.sin((n + 1) * 1.9 + seed) * RIFLE.drift * (h.crouch ? RIFLE.crouchSteady : 1)
  h.recoilYaw = Math.max(-RIFLE.maxDrift, Math.min(RIFLE.maxDrift, (h.recoilYaw ?? 0) + drift))
  if (bot && h.spray >= RIFLE.botBurst) {
    h.spray = 0
    const jitter = Math.floor((Math.abs(Math.sin(time * 0.91 + seed)) * 9))
    h.cooldown = RIFLE.botPause + jitter
  }
  if (h.ammo <= 0) startReload(h)
  return { yaw, pitch, spread }
}

// Compare the first hostile body entry with the first world obstruction and
// classify the struck band (head, body or legs) for locational damage.
const targetRadius = u => u.structure ? 1.15 : rifleRadius
const targetHeight = u => u.structure === 'Nexus' ? 2.2 : u.structure ? 2.0 : heightOf(u)

export function traceRifle(g, targets, shooter, yaw, pitch, shots, time, player) {
  const da = Math.sin(yaw), db = -Math.cos(yaw), slope = Math.tan(pitch)
  const start = shooter.z + eyeOf(shooter)
  let hit, zone = 'body', range = RIFLE.range
  for (const u of targets) {
    if (!u.hp || shooter.team === u.team) continue
    const a = u.a - shooter.a, b = u.b - shooter.b
    const along = da * a + db * b, side = a * db - b * da
    const radius = targetRadius(u)
    if (Math.abs(side) > radius) continue
    const half = Math.sqrt(Math.max(0, radius ** 2 - side ** 2))
    let entry = Math.max(0, along - half), exit = along + half
    const height = targetHeight(u)
    if (slope) {
      const foot = ((u.z ?? 0) - start) / slope, head = ((u.z ?? 0) + height - start) / slope
      entry = Math.max(entry, Math.min(foot, head))
      exit = Math.min(exit, Math.max(foot, head))
    } else if (start < (u.z ?? 0) || start > (u.z ?? 0) + height) continue
    if (entry > exit || entry >= range) continue
    hit = u
    zone = u.structure ? 'body' : hitZone(u, start + entry * slope)
    range = entry
  }
  const ray = traceShot(g, { a: shooter.a, b: shooter.b, z: start },
    { a: shooter.a + range * da, b: shooter.b + range * db, z: start + range * slope })
  const blocked = ray.fraction < 1
  if (blocked) hit = undefined
  const shot = {
    from: [shooter.a, start, shooter.b],
    to: [ray.end.a, ray.end.z, ray.end.b], blocked,
    team: shooter.team, time, player, hit: !!hit,
  }
  if (hit) shot.zone = zone
  shots.push(shot)
  return hit ? { target: hit, zone } : null
}
