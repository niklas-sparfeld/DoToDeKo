import { aimPoint, hasLineOfSight } from './attack-ray.js'
import { damage } from './combat.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { cell, position, fieldCell, worldCell, elevationAt } from './world.js'
import { walkRoute, displaceMarcher, closestGround } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import { moveBody, topAt, raycast } from './voxel-world.js'
import { rifleRadius, heightOf, eyeOf, respawnTicks, recordDeath } from './camp-map.js'
import { ensureRangerWeapon, resetRangerWeapon } from './rifle.js'

// The Rifleman's field kit. Both tools are deliberately target-agnostic: a
// duelist in Timberwatch and a raider column on the road below obey the same
// placement, arming, cooldown and blast rules.
export const RIFLE_SKILLS = Object.freeze({
  mine: Object.freeze({
    slot: 0, name: 'Trip Mine', charges: 2, recharge: 240, arm: 12, life: 900,
    radius: 0.65, damage: 20, push: 2,
  }),
  grenade: Object.freeze({
    slot: 1, name: 'Watch Grenade', cooldown: 360,
    radius: 3.2, damage: 50, fuse: 40,
    speed: 0.56, gravity: 0.015,
    restitution: 0.3, friction: 0.55, bounce: 0.055, roll: 0.68, skin: 0.05,
  }),
})
const MINE = RIFLE_SKILLS.mine
const GRENADE = RIFLE_SKILLS.grenade
const MARK_VULN = 20

export function rangerKey(h) {
  return h.player ? 'p' + h.player : 't' + (h.team ?? 0) + 's' + (h.slot ?? 0)
}

export function ensureRangerKit(h) {
  if (!h) return
  ensureRangerWeapon(h)
  if (!Number.isInteger(h.mineCharges) || h.mineCharges < 0 || h.mineCharges > MINE.charges) h.mineCharges = MINE.charges
  if (!Number.isInteger(h.mineCool) || h.mineCool < 0) h.mineCool = 0
  if (!Number.isInteger(h.grenadeCool) || h.grenadeCool < 0)
    h.grenadeCool = Number.isInteger(h.flareCool) && h.flareCool > 0 ? h.flareCool : 0
  if (Object.hasOwn(h, 'flareCool')) delete h.flareCool
  if (h.mineCharges < MINE.charges && h.mineCool <= 0) h.mineCool = MINE.recharge
}

export function resetRangerKit(h) {
  if (!h) return
  resetRangerWeapon(h)
  h.mineCharges = MINE.charges
  h.mineCool = 0
  h.grenadeCool = 0
  if (Object.hasOwn(h, 'flareCool')) delete h.flareCool
}

export function rifleBattle(g) {
  const store = g.camp ?? g.light ?? g.greatwood?.rifle
  if (!store || typeof store !== 'object') return null
  if (!Array.isArray(store.mines)) store.mines = []
  if (!Array.isArray(store.grenades)) store.grenades = []
  if (!Array.isArray(store.grenadeBursts)) store.grenadeBursts = []
  // Drop transient flare shots from older saves; the cooldown migrates on actors.
  delete store.flares
  delete store.flareBursts
  if (!Number.isInteger(store.nextRifleId) || store.nextRifleId < 1) store.nextRifleId = 1
  return store
}

export function normalizeRangerSkills(g) {
  const store = rifleBattle(g)
  if (!store) return
  const actors = []
  if (g.camp) actors.push(...(g.party ?? []), ...(g.camp.bots ?? []))
  else actors.push(...(g.party ?? []))
  for (const h of actors) if (h?.type === 'ranger') ensureRangerKit(h)
}

// Leaving the Rifleman role removes only that player's deployed tools. The
// actor's own cooldown state is reset when they pick up the rifle again.
export function clearPlayerRangerSkills(g, player) {
  if (!g || !Number.isInteger(player) || player <= 0) return
  const store = rifleBattle(g)
  if (!store) return
  store.mines = store.mines.filter(m => m.player !== player)
  store.grenades = store.grenades.filter(f => f.player !== player)
}

function clearActorRangerSkills(g, key) {
  const store = rifleBattle(g)
  if (!store || !key) return
  store.mines = store.mines.filter(m => m.key !== key)
  store.grenades = store.grenades.filter(f => f.key !== key)
}

function campFighters(g) {
  return [...(g.party ?? []), ...(g.camp?.bots ?? [])]
}

function actorActors(g) {
  if (g.camp) return campFighters(g).filter(f => f.type === 'ranger')
  return (g.party ?? []).filter(h => h.type === 'ranger')
}

function enemyPool(g, team) {
  return (team ?? 0) === 0 ? (g.units ?? []) : (g.allies ?? [])
}

function unitPos(u, g) {
  const [a, b] = position(u, g.width)
  let z
  if (u.task === 'bearer') z = Number.isFinite(u.z) ? u.z : topAt(g, a, b, rifleRadius)
  else if (Number.isFinite(u.z)) z = u.z
  else z = elevationAt(g, cell(a, b, g.width))
  return { a, b, z: Number.isFinite(z) ? z : 0 }
}

function isStructureOrGoal(u) {
  return !u || u.structure || u.locked || u.warded || u.task === 'pin'
}

function mineEligible(g, u, team) {
  if (!u || !(u.hp > 0) || isStructureOrGoal(u)) return false
  if (u.team != null && u.team === team) return false
  if (u.task) return u.task === 'bearer'
  if (u.type === 'champion' || u.crew) return false
  return true
}

function blastEligible(g, u, team) {
  if (!u || !(u.hp > 0) || isStructureOrGoal(u)) return false
  if (u.team != null && u.team === team) return false
  if (u.task === 'pin') return false
  return true
}

export function rifleDamage(base, target) {
  const boost = (target?.markTicks ?? 0) > 0 ? MARK_VULN : 0
  return Math.max(1, Math.round(base * (1 + boost / 100)))
}

export function rangerShotDamage(g, target, base) {
  return rifleDamage(base, target)
}

function tooClose(g, h, team) {
  if (g.camp) {
    for (const f of campFighters(g)) {
      if (!(f.hp > 0) || f.respawn || f.team === team) continue
      if (Math.hypot(f.a - h.a, f.b - h.b) < 1) return true
    }
    return false
  }
  for (const u of enemyPool(g, team)) {
    if (!u || !(u.hp > 0) || u.structure || u.task === 'pin') continue
    const p = unitPos(u, g)
    if (Math.hypot(p.a - h.a, p.b - h.b) < 1) return true
  }
  return false
}

function placeMine(g, h, store) {
  if (h.grounded === false) return 'Land first'
  ensureRangerKit(h)
  if (!(h.mineCharges > 0)) return 'Trip Mine recharging'
  const team = h.team ?? 0
  if (tooClose(g, h, team)) return 'Too close to an enemy'
  const key = rangerKey(h)
  if (store.mines.filter(m => m.key === key).length >= MINE.charges) return 'Two mines already set'
  h.mineCharges--
  if (!(h.mineCool > 0)) h.mineCool = MINE.recharge
  store.mines.push({
    id: store.nextRifleId++, key, player: h.player ?? 0, team, slot: h.slot ?? 0,
    a: h.a, b: h.b, z: Number.isFinite(h.z) ? h.z : 0,
    arm: MINE.arm, life: MINE.life,
  })
}

function launchGrenade(g, h, store, yaw, pitch) {
  ensureRangerKit(h)
  if (h.grenadeCool > 0) return 'Watch Grenade recharging'
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || Math.abs(yaw) > 2 * Math.PI || Math.abs(pitch) > 1.4)
    return 'Invalid aim'
  const da = Math.sin(yaw), db = -Math.cos(yaw), level = Math.cos(pitch)
  const fromZ = (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h)
  h.grenadeCool = GRENADE.cooldown
  store.grenades.push({
    id: store.nextRifleId++, key: rangerKey(h), player: h.player ?? 0, team: h.team ?? 0,
    slot: h.slot ?? 0,
    a: h.a, b: h.b, z: fromZ,
    va: da * level * GRENADE.speed, vb: db * level * GRENADE.speed, vz: Math.sin(pitch) * GRENADE.speed,
    fuse: GRENADE.fuse,
  })
}

export function rangerSkill(g, h, slot, yaw, pitch) {
  if (!h || h.type !== 'ranger') return 'Rifleman controls only'
  if (g.camp?.winner != null) return 'Battle over'
  if (g.phase !== 'play') return g.phase === 'lost' ? 'Round over' : 'Wait for the battle'
  if (!(h.hp > 0) || h.respawn) return 'Deploy first'
  if (!Number.isInteger(slot) || slot < 0 || slot > 1) return 'Invalid skill'
  if (g.light && g.light.location && !['yard', 'ferry', 'rook'].includes(g.light.location)) return 'No flag battle'
  const store = rifleBattle(g)
  if (!store) return 'No battle'
  return slot === 0 ? placeMine(g, h, store) : launchGrenade(g, h, store, yaw, pitch)
}

function pushFighter(g, f, da, db, tiles) {
  const len = Math.hypot(da, db)
  if (!(len > 0) || !(tiles > 0)) return 0
  const ua = da / len, ub = db / len
  const beforeA = f.a, beforeB = f.b
  const body = { a: f.a, b: f.b, z: f.z, vz: 0, grounded: f.grounded }
  const height = heightOf(f)
  const steps = Math.max(1, Math.ceil(tiles / 0.06))
  const stride = tiles / steps
  for (let n = 0; n < steps; n++) {
    const pa = body.a, pb = body.b
    const { ground } = moveBody(g, body, ua * stride, ub * stride, body.z, rifleRadius, height)
    if (Math.hypot(body.a - pa, body.b - pb) < 1e-5) break
    if (ground < body.z - 0.16) {
      body.grounded = false
      body.vz = 0
      break
    }
    body.z = ground
    body.grounded = true
    body.vz = 0
  }
  f.a = body.a
  f.b = body.b
  if (body.grounded) {
    f.z = topAt(g, f.a, f.b, rifleRadius)
    f.vz = 0
    f.grounded = true
  } else {
    f.z = body.z
    f.vz = 0
    f.grounded = false
  }
  const i = worldCell(g, f.a, f.b)
  if (i != null) f.i = f.to = i
  return Math.hypot(f.a - beforeA, f.b - beforeB)
}

function pushLaneBack(g, u, tiles) {
  const before = u.a
  const paths = walkRoute(g)
  const targetA = Math.max(1, u.a - tiles)
  slide(g, paths, u, targetA, u.b)
  u.a = Math.max(1, Math.min((g.width ?? 21) - 1, u.a))
  u.b = Math.max(8.2, Math.min(11.8, u.b))
  u.i = u.to = cell(u.a, u.b, g.width) ?? u.i
  u.moving = false
  return before - u.a
}

function pushOverhead(g, u, da, db, tiles) {
  const len = Math.hypot(da, db)
  if (!(len > 0) || !(tiles > 0)) return 0
  const ua = da / len, ub = db / len
  const beforeA = u.a, beforeB = u.b
  const paths = walkRoute(g)
  const steps = Math.max(1, Math.ceil(tiles / 0.08))
  const stride = tiles / steps
  for (let n = 0; n < steps; n++) {
    const pa = u.a, pb = u.b
    slide(g, paths, u, u.a + ua * stride, u.b + ub * stride)
    if (Math.hypot(u.a - pa, u.b - pb) < 1e-5) break
  }
  if (!pointOpen(g, paths, u.a, u.b)) {
    const [a, b] = closestGround(paths, u, u.a, u.b, g)
    u.a = a
    u.b = b
  }
  const i = fieldCell(u.a, u.b, g.width)
  if (i != null) u.i = u.to = i
  u.facing = Math.atan2(ua, ub)
  u.moving = false
  if (u.task === 'bearer') u.z = topAt(g, u.a, u.b, rifleRadius)
  return Math.hypot(u.a - beforeA, u.b - beforeB)
}

function hurtCampFighter(g, target, base, source) {
  target.hp = Math.max(0, target.hp - rifleDamage(base, target))
  target.hurt = g.camp.time
  if (target.hp) return false
  target.respawn = respawnTicks
  recordDeath(g.camp.deaths ??= [], target, g.camp.time)
  if (source.player) creditKill(g, target, { player: source.player, source: source.source, heroVictim: true })
  else if (target.player) pushNotice(g, {
    kind: 'kill', source: source.source, team: source.team ? 1 : 0, player: 0,
    actor: (source.team ? 'Red' : 'Teal') + ' ' + source.actor, victimPlayer: target.player, victim: 'Rifleman',
  })
  return true
}

function applyCampMine(g, mine, target) {
  if (!hurtCampFighter(g, target, MINE.damage, {
    player: mine.player, team: mine.team, source: 'mine', actor: 'Trip Mine',
  })) pushFighter(g, target, target.a - mine.a, target.b - mine.b, MINE.push)
}

function applyMixedMine(g, mine, u) {
  const killer = mine.player ? { player: mine.player, source: 'mine' } : undefined
  damage(u, { attack: MINE.damage }, undefined, undefined, killer)
  if (!(u.hp > 0)) return
  const p = unitPos(u, g)
  const da = p.a - mine.a, db = p.b - mine.b
  if (u.task === 'bearer') pushOverhead(g, u, da, db, MINE.push)
  else if (g.area === 'ruins') pushLaneBack(g, u, MINE.push)
  else displaceMarcher(g, u, MINE.push)
}

// A pressure pan requires physical contact on the same side of cover.
function mineContact(g, mine, u) {
  return hasLineOfSight(g, { a: mine.a, b: mine.b, z: mine.z + 0.1 }, aimPoint(g, u))
}

function resolveCampMines(g, store) {
  const fighters = campFighters(g)
  const fired = new Set(), struck = new Set()
  for (const mine of store.mines) {
    if (mine.arm > 0) continue
    let target = null, best = Infinity
    for (const f of fighters) {
      if (struck.has(f) || !(f.hp > 0) || f.respawn || f.team === mine.team) continue
      const d = Math.hypot(f.a - mine.a, f.b - mine.b)
      if (d > MINE.radius || d >= best) continue
      if (!(f.z <= mine.z + 0.16 && f.z + heightOf(f) > mine.z)) continue
      if (!mineContact(g, mine, f)) continue
      target = f
      best = d
    }
    if (!target) continue
    fired.add(mine)
    struck.add(target)
    applyCampMine(g, mine, target)
  }
  if (fired.size) store.mines = store.mines.filter(m => !fired.has(m))
}

function resolveMixedMines(g, store) {
  const fired = new Set(), struck = new Set()
  for (const mine of store.mines) {
    if (mine.arm > 0) continue
    let target = null, best = Infinity
    for (const u of enemyPool(g, mine.team)) {
      if (!mineEligible(g, u, mine.team) || struck.has(u)) continue
      const p = unitPos(u, g)
      const d = Math.hypot(p.a - mine.a, p.b - mine.b)
      if (d > MINE.radius || d >= best) continue
      if (Math.abs(p.z - mine.z) > 0.35) continue
      if (!mineContact(g, mine, u)) continue
      target = u
      best = d
    }
    if (!target) continue
    fired.add(mine)
    struck.add(target)
    applyMixedMine(g, mine, target)
  }
  if (fired.size) store.mines = store.mines.filter(m => !fired.has(m))
}

const AXES = Object.freeze([
  { a: 1, b: 0, z: 0 }, { a: -1, b: 0, z: 0 },
  { a: 0, b: 1, z: 0 }, { a: 0, b: -1, z: 0 },
  { a: 0, b: 0, z: 1 }, { a: 0, b: 0, z: -1 },
])

// The voxel world is axis-aligned, so probe from just before the impact along
// each face direction and pick the first blocking face.
function collisionNormal(g, from, hit, da, db, dz) {
  const dist = Math.hypot(hit.a - from.a, hit.b - from.b, hit.z - from.z)
  if (!(dist > 1e-9)) return { a: 0, b: 0, z: 1 }
  const ua = (hit.a - from.a) / dist, ub = (hit.b - from.b) / dist, uz = (hit.z - from.z) / dist
  const back = Math.min(dist * 0.5, 0.012)
  const pre = { a: hit.a - ua * back, b: hit.b - ub * back, z: hit.z - uz * back }
  const probe = Math.max(0.02, back * 4)
  let best = null, bestDist = Infinity, bestDot = 0
  for (const n of AXES) {
    const dot = n.a * ua + n.b * ub + n.z * uz
    if (!(dot < -1e-5)) continue
    const f = raycast(g, pre, { a: pre.a - n.a * probe, b: pre.b - n.b * probe, z: pre.z - n.z * probe })
    if (!(f < 1)) continue
    const d = f * probe
    if (d < bestDist - 1e-9 || (Math.abs(d - bestDist) <= 1e-9 && dot < bestDot)) {
      best = n
      bestDist = d
      bestDot = dot
    }
  }
  if (best) return best
  // Grazing corner fallback: oppose the dominant component of travel.
  const aa = Math.abs(ua), bb = Math.abs(ub), zz = Math.abs(uz)
  if (zz >= aa && zz >= bb) return { a: 0, b: 0, z: uz > 0 ? -1 : 1 }
  if (aa >= bb) return { a: ua > 0 ? -1 : 1, b: 0, z: 0 }
  return { a: 0, b: ub > 0 ? -1 : 1, z: 0 }
}

function moveGrenade(g, grenade) {
  grenade.vz -= GRENADE.gravity
  let left = 1
  for (let pass = 0; pass < 4 && left > 1e-4; pass++) {
    const da = grenade.va * left, db = grenade.vb * left, dz = grenade.vz * left
    if (Math.hypot(da, db, dz) < 1e-7) break
    const from = { a: grenade.a, b: grenade.b, z: grenade.z }
    const to = { a: from.a + da, b: from.b + db, z: from.z + dz }
    const fraction = raycast(g, from, to)
    if (!(fraction < 1)) {
      grenade.a = to.a
      grenade.b = to.b
      grenade.z = to.z
      break
    }
    if (fraction <= 1e-6) {
      const len = Math.hypot(grenade.va, grenade.vb, grenade.vz)
      if (len > 1e-9) {
        grenade.a -= grenade.va / len * GRENADE.skin
        grenade.b -= grenade.vb / len * GRENADE.skin
        grenade.z -= grenade.vz / len * GRENADE.skin
      }
      grenade.va = grenade.vb = grenade.vz = 0
      break
    }
    const hit = { a: from.a + da * fraction, b: from.b + db * fraction, z: from.z + dz * fraction }
    const n = collisionNormal(g, from, hit, da, db, dz)
    grenade.a = hit.a + n.a * GRENADE.skin
    grenade.b = hit.b + n.b * GRENADE.skin
    grenade.z = hit.z + n.z * GRENADE.skin
    const vn = grenade.va * n.a + grenade.vb * n.b + grenade.vz * n.z
    if (vn < 0) {
      if (-vn > GRENADE.bounce) {
        const normalAfter = -GRENADE.restitution * vn
        const tangent = 1 - GRENADE.friction
        const ta = (grenade.va - vn * n.a) * tangent
        const tb = (grenade.vb - vn * n.b) * tangent
        const tz = (grenade.vz - vn * n.z) * tangent
        grenade.va = normalAfter * n.a + ta
        grenade.vb = normalAfter * n.b + tb
        grenade.vz = normalAfter * n.z + tz
      } else {
        grenade.va -= vn * n.a
        grenade.vb -= vn * n.b
        grenade.vz -= vn * n.z
        if (n.z > 0.5) {
          grenade.va *= GRENADE.roll
          grenade.vb *= GRENADE.roll
        } else {
          grenade.va *= 0.94
          grenade.vb *= 0.94
          grenade.vz *= 0.94
        }
        if (Math.hypot(grenade.va, grenade.vb, grenade.vz) < 0.015) {
          grenade.va = grenade.vb = grenade.vz = 0
        }
      }
    }
    left *= 1 - fraction
  }
}

function explodeGrenade(g, store, grenade) {
  const { a, b, z, team } = grenade
  if (worldCell(g, a, b) == null) return
  const origin = { a, b, z: z + 0.08 }
  store.grenadeBursts.push({ a, b, z: origin.z, life: 8, team, radius: GRENADE.radius })
  if (g.camp) {
    for (const f of campFighters(g)) {
      if (!(f.hp > 0) || f.respawn || f.team === team) continue
      const fz = f.z + heightOf(f) / 2
      if (Math.hypot(f.a - a, f.b - b, fz - origin.z) > GRENADE.radius) continue
      if (!hasLineOfSight(g, origin, { a: f.a, b: f.b, z: fz })) continue
      hurtCampFighter(g, f, GRENADE.damage, {
        player: grenade.player, team, source: 'grenade', actor: 'Watch Grenade',
      })
    }
    return
  }
  const killer = grenade.player ? { player: grenade.player, source: 'grenade' } : undefined
  for (const u of enemyPool(g, team)) {
    if (!blastEligible(g, u, team)) continue
    const p = unitPos(u, g)
    if (Math.hypot(p.a - a, p.b - b, p.z + 0.3 - origin.z) > GRENADE.radius) continue
    if (!hasLineOfSight(g, origin, aimPoint(g, u), u)) continue
    damage(u, { attack: GRENADE.damage }, undefined, undefined, killer)
  }
}

export function stepRifleSkills(g) {
  if (!g || g.phase !== 'play' || g.paused) return
  const store = rifleBattle(g)
  if (!store) return
  const actors = actorActors(g)
  for (const h of actors) {
    ensureRangerKit(h)
    if (h.mineCool > 0) {
      h.mineCool--
      if (h.mineCool <= 0) {
        if (h.mineCharges < MINE.charges) {
          h.mineCharges++
          h.mineCool = h.mineCharges < MINE.charges ? MINE.recharge : 0
        } else h.mineCool = 0
      }
    }
    if (h.grenadeCool > 0) h.grenadeCool--
  }
  for (const burst of store.grenadeBursts) burst.life--
  store.grenadeBursts = store.grenadeBursts.filter(b => b.life > 0)
  if (g.camp) {
    for (const f of campFighters(g)) {
      if ((f.markTicks ?? 0) > 0) {
        f.markTicks--
        if (f.markTicks <= 0) { f.markTicks = 0; f.markTeam = undefined }
      }
    }
  }
  const exploded = []
  for (const grenade of store.grenades) {
    grenade.fuse = (grenade.fuse ?? 0) - 1
    moveGrenade(g, grenade)
    if (grenade.fuse <= 0) exploded.push(grenade)
  }
  if (exploded.length) {
    store.grenades = store.grenades.filter(f => !exploded.includes(f))
    for (const grenade of exploded) explodeGrenade(g, store, grenade)
  }
  for (const mine of store.mines) {
    if (mine.life > 0) mine.life--
    if (mine.arm > 0) mine.arm--
  }
  store.mines = store.mines.filter(m => m.life > 0)
  if (g.camp) resolveCampMines(g, store)
  else resolveMixedMines(g, store)
}

// Bots use the same tools as people. They only target enemies they can see;
// the caller passes a visible target's ground point (no hidden information).
export function botPlaceMine(g, h) {
  if (g.phase !== 'play' || g.camp?.winner != null || !h || h.type !== 'ranger') return
  ensureRangerKit(h)
  if (!(h.mineCharges > 0) || h.grounded === false) return
  const store = rifleBattle(g)
  if (!store) return
  if (store.mines.filter(m => m.key === rangerKey(h)).length >= MINE.charges) return
  if (tooClose(g, h, h.team ?? 0)) return
  h.mineCharges--
  if (!(h.mineCool > 0)) h.mineCool = MINE.recharge
  store.mines.push({
    id: store.nextRifleId++, key: rangerKey(h), player: h.player ?? 0, team: h.team ?? 0,
    slot: h.slot ?? 0, a: h.a, b: h.b, z: Number.isFinite(h.z) ? h.z : 0,
    arm: MINE.arm, life: MINE.life,
  })
}

export function botThrowGrenade(g, h, target) {
  if (g.phase !== 'play' || g.camp?.winner != null || !h || h.type !== 'ranger' || !target) return
  ensureRangerKit(h)
  if (h.grenadeCool > 0) return
  const store = rifleBattle(g)
  if (!store) return
  const da = target.a - h.a, db = target.b - h.b, d = Math.hypot(da, db)
  if (!(d > 0.2) || d > 16) return
  const floor = Number.isFinite(target.z) ? target.z : topAt(g, target.a, target.b, rifleRadius)
  if (!Number.isFinite(floor)) return
  const fromZ = (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h)
  const dz = floor + heightOf(target) / 2 - fromZ
  const arc = GRENADE.gravity * d * d / (2 * GRENADE.speed * GRENADE.speed)
  const disc = d * d - 4 * arc * (dz + arc)
  const slope = disc >= 0
    ? (d - Math.sqrt(disc)) / (2 * arc)
    : Math.tan(Math.max(-1.2, Math.min(1.2, Math.atan2(dz, d) + 0.4)))
  const pitch = Math.max(-1.2, Math.min(1.2, Math.atan(slope)))
  launchGrenade(g, h, store, Math.atan2(da / d, -db / d), pitch)
}

export { clearActorRangerSkills }
