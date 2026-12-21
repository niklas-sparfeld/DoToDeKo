import { aimPoint, hasLineOfSight } from './attack-ray.js'
import { damage } from './combat.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { cell, position, fieldCell, worldCell, elevationAt } from './world.js'
import { walkRoute, displaceMarcher, closestGround } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import { moveBody, topAt, raycast } from './voxel-world.js'
import { rifleRadius, heightOf, eyeOf, respawnTicks, recordDeath } from './camp-map.js'
import {
  RIFLE, WEAPONS, GRENADE_ITEMS, GRENADES, SHOP_ITEMS, ITEMS,
  ensureRangerWeapon, starterRangerWeapon, refillRangerWeapons, resetRangerWeapon,
  selectWeapon, selectWeaponSlot, cycleWeapon, toggleScope, isGrenade, isPrimary,
  ownedItems, syncAmmo, rifleSpread, itemId,
} from './rifle.js'
import {
  reconcileMixedFillers, isNearFriendlySpawn, hurtMixedRifleTarget,
  mixedSideFighters, mixedFightersForCapture,
} from './rifle-fillers.js'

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
    push: 1.5,
  }),
  flash: GRENADE_ITEMS.flash,
  explosive: GRENADE_ITEMS.explosive,
})
const MINE = RIFLE_SKILLS.mine
const GRENADE = RIFLE_SKILLS.grenade
const MARK_VULN = 20
export const SHOP_PRICES = Object.freeze(Object.fromEntries(SHOP_ITEMS.map(item => [item.id, item.price])))
export const PURSE_PER_SLOT = 75
export const TEAM_SLOTS = 5

export function rangerKey(h) {
  return h.player ? 'p' + h.player : 't' + (h.team ?? 0) + 's' + (h.slot ?? 0)
}

export function ensureRangerKit(h) {
  if (!h) return
  ensureRangerWeapon(h)
  if (!Number.isInteger(h.mineCharges) || h.mineCharges < 0 || h.mineCharges > MINE.charges) h.mineCharges = MINE.charges
  if (!Number.isInteger(h.mineCool) || h.mineCool < 0) h.mineCool = 0
  if (Object.hasOwn(h, 'flareCool')) delete h.flareCool
  if (Object.hasOwn(h, 'grenadeCool')) delete h.grenadeCool
  if (h.mineCharges < MINE.charges && h.mineCool <= 0) h.mineCool = MINE.recharge
}

export function resetRangerKit(h) {
  if (!h) return
  starterRangerWeapon(h)
  ensureRangerWeapon(h)
  h.mineCharges = MINE.charges
  h.mineCool = 0
  if (Object.hasOwn(h, 'flareCool')) delete h.flareCool
  if (Object.hasOwn(h, 'grenadeCool')) delete h.grenadeCool
}

export function refillRangerKit(h) {
  if (!h) return
  ensureRangerWeapon(h)
  refillRangerWeapons(h)
  ensureRangerKit(h)
}

function defaultPurses() {
  return [PURSE_PER_SLOT * TEAM_SLOTS, PURSE_PER_SLOT * TEAM_SLOTS]
}

function syncPurses(c) {
  if (!c || typeof c !== 'object') return
  if (!Array.isArray(c.purses) || c.purses.length !== 2 ||
      !c.purses.every(v => Number.isFinite(v) && v >= 0)) {
    const source = Array.isArray(c.gold) && c.gold.length === 2 ? c.gold : defaultPurses()
    c.purses = source.map(v => Math.max(0, Math.round(Number.isFinite(v) ? v : PURSE_PER_SLOT * TEAM_SLOTS)))
  } else {
    c.purses = c.purses.map(v => Math.max(0, Math.round(v)))
  }
  // Keep an inspectable alias for standalone battle state.
  c.gold = c.purses.slice()
}

export function rifleBattle(g) {
  const store = g.camp ?? g.light ?? g.greatwood?.rifle
  if (!store || typeof store !== 'object') return null
  if (!Array.isArray(store.mines)) store.mines = []
  if (!Array.isArray(store.grenades)) store.grenades = []
  if (!Array.isArray(store.grenadeBursts)) store.grenadeBursts = []
  if (!Array.isArray(store.fillers)) store.fillers = []
  if (!Array.isArray(store.buyOrders)) store.buyOrders = []
  if (!store.saved || typeof store.saved !== 'object' || Array.isArray(store.saved)) store.saved = {}
  // Drop transient flare shots from older saves.
  delete store.flares
  delete store.flareBursts
  if (!Number.isInteger(store.nextRifleId) || store.nextRifleId < 1) store.nextRifleId = 1
  if (!Number.isInteger(store.nextFillerId) || store.nextFillerId < 1) store.nextFillerId = 1
  if (g.camp) syncPurses(g.camp)
  return store
}

export function normalizeRangerSkills(g) {
  const store = rifleBattle(g)
  if (!store) return
  const actors = []
  if (g.camp) actors.push(...(g.party ?? []), ...(g.camp.bots ?? []))
  else actors.push(...(g.party ?? []))
  for (const h of actors) {
    if (h?.type !== 'ranger') continue
    ensureRangerKit(h)
    // Saves / checkpoints restore inventory and timers but never a stale hold.
    h.trigger = false
    h.triggerSource = null
    h.fireQueued = false
    h.semiHeld = false
  }
  reconcileMixedFillers(g)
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

function battleStore(g) {
  return g.camp ?? g.light ?? g.greatwood?.rifle
}

function mixedHostiles(g, store, team) {
  const list = [...enemyPool(g, team)]
  for (const f of store?.fillers ?? []) if (f.team !== team) list.push(f)
  if (team === 1) for (const h of g.party ?? []) {
    if (h?.type === 'ranger' && h.active !== false && (h.team ?? 0) === 0) list.push(h)
  }
  return [...new Set(list)]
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
  return !u || u.structure || u.locked || u.warded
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
  const store = battleStore(g)
  for (const u of mixedHostiles(g, store, team)) {
    if (!u || !(u.hp > 0) || u.structure) continue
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

export function throwGrenade(g, h, kind, yaw, pitch) {
  if (!h || h.type !== 'ranger') return 'Rifleman controls only'
  if (g.camp?.winner != null || g.greatwood?.secured) return 'Battle over'
  if (g.phase !== 'play') return g.phase === 'lost' ? 'Round over' : 'Wait for the battle'
  if (!(h.hp > 0) || h.respawn) return 'Deploy first'
  const id = itemId(kind)
  if (!isGrenade(id)) return 'Invalid grenade'
  const item = ITEMS[id]
  const store = rifleBattle(g)
  if (!store) return 'No battle'
  ensureRangerKit(h)
  if (!((h.grenades?.[id] ?? 0) > 0)) return 'No ' + item.name
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || Math.abs(yaw) > 2 * Math.PI || Math.abs(pitch) > 1.4)
    return 'Invalid aim'
  const da = Math.sin(yaw), db = -Math.cos(yaw), level = Math.cos(pitch)
  const fromZ = (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h)
  h.grenades[id]--
  store.grenades.push({
    id: store.nextRifleId++, key: rangerKey(h), player: h.player ?? 0, team: h.team ?? 0,
    slot: h.slot ?? 0, kind: id,
    a: h.a, b: h.b, z: fromZ,
    va: da * level * GRENADE.speed, vb: db * level * GRENADE.speed, vz: Math.sin(pitch) * GRENADE.speed,
    fuse: item.fuse,
  })
  // Return to the last usable weapon after an accepted throw.
  const last = h.lastWeapon && !isGrenade(h.lastWeapon) && (h.lastWeapon === 'pistol' ||
    h.lastWeapon === 'knife' || h.lastWeapon === h.primary) ? h.lastWeapon : h.primary ?? 'pistol'
  selectWeapon(h, last)
  return undefined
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
  // Slot 1 was the retired free Watch Grenade throw. E now selects slot 4.
  if (slot !== 0) return 'Retired skill'
  return placeMine(g, h, store)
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
  f.i = f.to = worldCell(g, f.a, f.b) ?? f.i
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

function pushMixedTarget(g, u, da, db, tiles) {
  if (!u || !(tiles > 0)) return 0
  if (u.filler || u.type === 'ranger') return pushFighter(g, u, da, db, tiles)
  if (u.task === 'bearer') return pushOverhead(g, u, da, db, tiles)
  if (g.area === 'ruins') return pushLaneBack(g, u, tiles)
  if (u.type === 'champion' || u.crew || u.structure) return 0
  return displaceMarcher(g, u, tiles, [u.a ?? u.i % g.width, u.b ?? Math.floor(u.i / g.width)])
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

function applyMixedMine(g, store, mine, u) {
  const killer = mine.player ? { player: mine.player, source: 'mine' } : undefined
  const p = unitPos(u, g)
  const da = p.a - mine.a, db = p.b - mine.b
  if (u.filler || u.type === 'ranger') {
    hurtMixedRifleTarget(g, store, u, MINE.damage, {
      player: mine.player, source: 'mine', actor: 'Trip Mine', team: mine.team,
    })
    if (u.hp > 0) pushFighter(g, u, da, db, MINE.push)
    return
  }
  damage(u, { attack: MINE.damage }, undefined, undefined, killer)
  if (!(u.hp > 0)) return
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
    for (const u of mixedHostiles(g, store, mine.team)) {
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
    applyMixedMine(g, store, mine, target)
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

function facingOf(u) {
  if (Number.isFinite(u.yaw)) return u.yaw
  if (Number.isFinite(u.facing)) return Math.PI - u.facing
  return null
}

function flashTarget(g, store, u, origin, item, team) {
  if (!u || !(u.hp > 0) || u.respawn || u.team === team || isStructureOrGoal(u)) return false
  const p = u.filler || u.type === 'ranger' ? { a: u.a, b: u.b, z: (u.z ?? 0) + (u.type === 'ranger' || u.filler ? eyeOf(u) : 0.4) }
    : aimPoint(g, u)
  const d = Math.hypot(p.a - origin.a, p.b - origin.b, p.z - origin.z)
  if (d > item.radius) return false
  if (!hasLineOfSight(g, origin, p, u)) return false
  const yaw = facingOf(u)
  if (yaw != null) {
    const da = origin.a - p.a, db = origin.b - p.b
    const len = Math.hypot(da, db)
    if (len > 1e-4) {
      const dot = (Math.sin(yaw) * da - Math.cos(yaw) * db) / len
      // Looking away keeps the flash out of the eyes.
      if (dot <= 0.05) return false
    }
  }
  u.blindTicks = Math.max(u.blindTicks ?? 0, item.blind)
  u.blind = u.blindTicks
  if (u.plan) {
    u.plan.threat = null
    u.plan.repath = g.tick ?? 0
  }
  return true
}

function applyFlashBlast(g, store, grenade, item, origin) {
  const team = grenade.team ?? 0
  if (g.camp) {
    for (const f of campFighters(g)) flashTarget(g, store, f, origin, item, team)
    return
  }
  for (const u of mixedHostiles(g, store, team)) flashTarget(g, store, u, origin, item, team)
}

function explodeGrenade(g, store, grenade) {
  const { a, b, z, team } = grenade
  if (worldCell(g, a, b) == null) return
  const kind = grenade.kind === 'flash' ? 'flash' : 'explosive'
  const item = kind === 'flash' ? GRENADE_ITEMS.flash : GRENADE_ITEMS.explosive
  const origin = { a, b, z: z + 0.08 }
  store.grenadeBursts.push({
    a, b, z: origin.z, life: 8, team, radius: item.radius, kind,
  })
  if (kind === 'flash') {
    applyFlashBlast(g, store, grenade, item, origin)
    return
  }
  if (g.camp) {
    for (const f of campFighters(g)) {
      if (!(f.hp > 0) || f.respawn || f.team === team) continue
      const fz = f.z + heightOf(f) / 2
      if (Math.hypot(f.a - a, f.b - b, fz - origin.z) > item.radius) continue
      if (!hasLineOfSight(g, origin, { a: f.a, b: f.b, z: fz })) continue
      const killed = hurtCampFighter(g, f, item.damage, {
        player: grenade.player, team, source: 'grenade', actor: 'Watch Grenade',
      })
      if (!killed && item.push > 0 && !f.respawn) pushFighter(g, f, f.a - a, f.b - b, item.push)
    }
    return
  }
  const killer = grenade.player ? { player: grenade.player, source: 'grenade' } : undefined
  for (const u of mixedHostiles(g, store, team)) {
    if (!blastEligible(g, u, team)) continue
    const p = unitPos(u, g)
    if (Math.hypot(p.a - a, p.b - b, p.z + 0.3 - origin.z) > item.radius) continue
    if (!hasLineOfSight(g, origin, aimPoint(g, u), u)) continue
    if (u.filler || u.type === 'ranger') {
      hurtMixedRifleTarget(g, store, u, item.damage, {
        player: grenade.player, source: 'grenade', actor: 'Watch Grenade', team,
      })
      if (u.hp > 0 && item.push > 0) pushMixedTarget(g, u, p.a - a, p.b - b, item.push)
    } else {
      damage(u, { attack: item.damage }, undefined, undefined, killer)
      if (u.hp > 0 && item.push > 0 && !(u.structure || u.locked || u.warded))
        pushMixedTarget(g, u, p.a - a, p.b - b, item.push)
    }
  }
}

function decayBlind(g, store) {
  const touch = f => {
    if (!f) return
    if (Number.isFinite(f.blindTicks) || Number.isFinite(f.blind)) {
      const current = Math.max(0, Math.max(f.blindTicks ?? 0, f.blind ?? 0))
      f.blindTicks = current > 0 ? current - 1 : 0
      f.blind = f.blindTicks
    }
  }
  if (g.camp) {
    for (const f of campFighters(g)) touch(f)
  } else {
    for (const h of g.party ?? []) touch(h)
    for (const u of g.units ?? []) touch(u)
    for (const u of g.allies ?? []) touch(u)
    for (const f of store.fillers ?? []) touch(f)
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
  decayBlind(g, store)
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
  const store = rifleBattle(g)
  if (!store) return
  const kind = (h.grenades?.explosive ?? 0) > 0 ? 'explosive'
    : (h.grenades?.flash ?? 0) > 0 ? 'flash' : null
  if (!kind) return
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
  return throwGrenade(g, h, kind, Math.atan2(da / d, -db / d), pitch)
}

// Team economy -----------------------------------------------------------------

export function teamPurse(g, team = 0) {
  if (!g) return 0
  if (g.mode === 'journey') return (team ?? 0) === 0 && Number.isFinite(g.gold) ? Math.max(0, g.gold) : 0
  if (g.mode === 'greatwood') return (team ?? 0) === 0 && Number.isFinite(g.gold) ? Math.max(0, g.gold) : 0
  if (g.camp) {
    syncPurses(g.camp)
    return g.mode === 'journey' ? ((team ?? 0) === 0 ? g.gold ?? 0 : 0)
      : g.camp.purses[team === 1 ? 1 : 0] ?? 0
  }
  return (team ?? 0) === 0 && Number.isFinite(g.gold) ? Math.max(0, g.gold) : 0
}

export const teamGold = teamPurse
export const purseOf = teamPurse

function debitTeam(g, team, cost) {
  if (!(cost > 0)) return true
  if (g.mode === 'journey' || !g.camp && g.greatwood) {
    if ((team ?? 0) !== 0 || !(g.gold >= cost)) return false
    g.gold -= cost
    return true
  }
  if (g.camp) {
    syncPurses(g.camp)
    const index = team === 1 ? 1 : 0
    if (!(g.camp.purses[index] >= cost)) return false
    g.camp.purses[index] -= cost
    syncPurses(g.camp)
    return true
  }
  if ((team ?? 0) !== 0 || !(g.gold >= cost)) return false
  g.gold -= cost
  return true
}

function rangerContext(g, h) {
  if (!h || h.type !== 'ranger') return 'Rifleman controls only'
  if (g.camp?.winner != null || g.greatwood?.secured) return 'Battle over'
  if (g.phase !== 'play') return g.phase === 'lost' ? 'Round over' : 'Wait for the battle'
  if (!(h.hp > 0) || h.respawn) return 'Deploy first'
  return null
}

export function shopState(g, h) {
  const context = rangerContext(g, h)
  const team = h?.team ?? 0
  const balance = teamPurse(g, team)
  const atSpawn = !context && isNearFriendlySpawn(g, h)
  const baseReason = context ?? (!atSpawn ? 'Return to spawn to buy' : null)
  ensureRangerWeapon(h)
  const items = SHOP_ITEMS.map(item => {
    let owned = false, disabled = baseReason, swapFrom = null
    if (item.id === 'pistol' || item.id === 'knife') {
      owned = true
      if (!disabled) disabled = 'Always carried'
    } else if (item.id === 'ak' || item.id === 'awp' || item.id === 'pump') {
      owned = h.primary === item.id
      if (!disabled && owned) disabled = 'Already owned'
      else if (!disabled) {
        if (h.primary && h.primary !== item.id) swapFrom = h.primary
        if (balance < item.price) disabled = 'Need ' + (item.price - balance) + ' more gold'
      }
    } else if (isGrenade(item.id)) {
      owned = (h.grenades?.[item.id] ?? 0) > 0
      if (!disabled && owned) disabled = 'Already carrying'
      else if (!disabled && balance < item.price) disabled = 'Need ' + (item.price - balance) + ' more gold'
    }
    return {
      id: item.id, name: item.name, price: item.price, slot: item.slot,
      owned, selected: h.weapon === item.id, disabled: disabled || null,
      swapFrom, swap: !!swapFrom, icon: item.id,
    }
  })
  return { open: !baseReason && atSpawn, reason: baseReason, balance, team, items }
}

function savedInventory(h) {
  ensureRangerWeapon(h)
  return {
    primary: h.primary,
    ammoByGun: { ...h.ammoByGun },
    grenades: { ...h.grenades },
    weapon: isGrenade(h.weapon) ? h.lastWeapon : h.weapon,
    lastWeapon: h.lastWeapon,
  }
}

export function savePlayerInventory(g, player, h) {
  if (!g || !Number.isInteger(player) || player <= 0 || !h) return
  const store = rifleBattle(g)
  if (!store || g.camp?.winner != null) return
  store.saved[String(player)] = savedInventory(h)
}

export function restorePlayerInventory(g, player, h) {
  if (!g || !Number.isInteger(player) || player <= 0 || !h) return false
  const store = rifleBattle(g)
  if (!store) return false
  const snap = store.saved?.[String(player)]
  if (!snap || typeof snap !== 'object') return false
  h.primary = snap.primary && WEAPONS[snap.primary] ? snap.primary : null
  h.ammoByGun = { ...(snap.ammoByGun ?? {}) }
  h.grenades = { ...(snap.grenades ?? { flash: 0, explosive: 0 }) }
  h.weapon = snap.weapon && ITEMS[snap.weapon] ? snap.weapon : h.primary ?? 'pistol'
  h.lastWeapon = snap.lastWeapon && ITEMS[snap.lastWeapon] ? snap.lastWeapon : h.primary ?? 'pistol'
  // A returning Rifleman starts with fresh mine charges; only paid guns and
  // unspent grenades carry over.
  h.mineCharges = MINE.charges
  h.mineCool = 0
  h.reload = 0
  h.cooldown = 0
  h.recoil = 0
  h.recoilYaw = 0
  h.spray = 0
  h.scope = false
  h.trigger = false
  h.fireQueued = false
  h.semiHeld = false
  ensureRangerWeapon(h)
  delete store.saved[String(player)]
  return true
}

export function clearSavedInventory(g) {
  const store = rifleBattle(g)
  if (store) store.saved = {}
}

export function clearRangerPurchases(g) {
  if (!g) return
  for (const h of g.party ?? []) {
    if (h?.type === 'ranger') resetRangerKit(h)
  }
  for (const b of g.camp?.bots ?? []) {
    if (b?.type === 'ranger') {
      b.primary = null
      b.grenades = { flash: 0, explosive: 0 }
      b.weapon = 'pistol'
      b.lastWeapon = 'pistol'
      ensureRangerWeapon(b)
    }
  }
  const store = rifleBattle(g)
  if (!store) return
  store.saved = {}
  store.fillers = []
  store.buyOrders = []
  store.grenades = []
  store.mines = []
}

function recordBuyOrder(store, key, player, team) {
  if (!key) return false
  const list = store.buyOrders ??= []
  for (const entry of list) {
    if (entry && entry.key === key && entry.player === player && entry.team === team) return true
  }
  return false
}

function rememberBuyOrder(store, key, player, team, result) {
  if (!key) return
  const list = store.buyOrders ??= []
  list.push({ key, player, team, result: result ?? null })
  if (list.length > 64) list.splice(0, list.length - 64)
}

export function buyItem(g, h, rawId, { swap = false, from = null, orderId = null, price = null } = {}) {
  const context = rangerContext(g, h)
  if (context) return context
  const id = itemId(rawId ?? '')
  if (!id || !Object.hasOwn(ITEMS, id)) return 'Unknown item'
  if (!isNearFriendlySpawn(g, h)) return 'Return to spawn to buy'
  const store = rifleBattle(g)
  if (!store) return 'No battle'
  const key = orderId != null && String(orderId).length ? String(orderId).slice(0, 80) : null
  if (key && recordBuyOrder(store, key, h.player ?? 0, h.team ?? 0)) {
    for (const entry of store.buyOrders) {
      if (entry && entry.key === key && entry.player === (h.player ?? 0) && entry.team === (h.team ?? 0))
        return entry.result || undefined
    }
    return undefined
  }
  ensureRangerKit(h)
  const item = ITEMS[id]
  let error
  if (price != null && Number.isFinite(Number(price)) && Number(price) !== item.price)
    error = 'Price changed'
  else if (id === 'pistol' || id === 'knife') error = 'Already owned'
  else if (isPrimary(id)) {
    if (h.primary === id) error = 'Already owned'
    else if (h.primary && h.primary !== id) {
      if (!swap || from !== h.primary) error = 'Confirm swap'
    }
  } else if (isGrenade(id)) {
    if ((h.grenades[id] ?? 0) > 0) error = 'Already carrying ' + item.name
  }
  if (!error) {
    const team = h.team ?? 0
    const balance = teamPurse(g, team)
    if (balance < item.price) error = 'Need ' + (item.price - balance) + ' more gold'
  }
  if (error) {
    if (key) rememberBuyOrder(store, key, h.player ?? 0, h.team ?? 0, error)
    return error
  }
  const team = h.team ?? 0
  if (!debitTeam(g, team, item.price)) {
    const balance = teamPurse(g, team)
    error = 'Need ' + (item.price - balance) + ' more gold'
    if (key) rememberBuyOrder(store, key, h.player ?? 0, team, error)
    return error
  }
  if (isPrimary(id)) {
    h.primary = id
    h.ammoByGun[id] = WEAPONS[id].magazine
    h.reload = 0
    h.scope = false
    h.weapon = id
    h.lastWeapon = id
    h.trigger = false
    h.fireQueued = false
    h.semiHeld = false
    syncAmmo(h)
  } else if (isGrenade(id)) {
    h.grenades[id] = 1
  }
  pushNotice(g, {
    kind: 'buy', team, player: h.player ?? 0, item: id, amount: item.price,
    text: 'Rifleman bought ' + item.name + ' · −' + item.price + 'g',
    code: 'buy', params: { itemId: id, amount: item.price },
  })
  if (key) rememberBuyOrder(store, key, h.player ?? 0, team, null)
  return undefined
}

function commandSlot(cmd) {
  for (const key of ['slot', 'key', 'digit', 'index']) {
    const value = cmd[key]
    if (value === undefined || value === null || value === '') continue
    const n = Number(value)
    if (Number.isInteger(n)) return n
  }
  return null
}

function triggerRanger(g, h, cmd, kind) {
  const cancel = cmd.cancel === true || kind === 'cancelHold' || cmd.action === 'cancel'
  const explicitDown = cmd.down ?? cmd.pressed ?? cmd.hold
  const explicitUp = cmd.up ?? cmd.released ?? cmd.release
  if (cancel) {
    h.trigger = false
    h.fireQueued = false
    h.semiHeld = false
    h.pressId = (h.pressId ?? 0) + 1
    return undefined
  }
  let down
  if (typeof explicitDown === 'boolean') down = explicitDown
  else if (typeof explicitUp === 'boolean') down = !explicitUp
  else if (kind === 'release' || cmd.action === 'release') down = false
  else if (['fire', 'press', 'trigger', 'rangerTrigger', 'hold'].includes(kind)) down = true
  else down = !h.trigger
  if (Number.isFinite(cmd.yaw) || Number.isFinite(cmd.pitch)) {
    if (Number.isFinite(cmd.yaw) && Math.abs(cmd.yaw) <= 2 * Math.PI) h.yaw = cmd.yaw
    if (Number.isFinite(cmd.pitch) && Math.abs(cmd.pitch) <= 1.4) h.pitch = cmd.pitch
  }
  if (down) {
    const token = cmd.press ?? cmd.pressId ?? cmd.token
    const next = (h.pressId ?? 0) + 1
    h.pressId = Number.isFinite(token) ? Math.max(1, Math.floor(token)) : next
    h.trigger = true
    h.triggerSource = 'action'
    h.fireQueued = true
    h.semiHeld = false
    return undefined
  }
  // Release: ignore stale or duplicate releases.
  if (cmd.press != null || cmd.pressId != null || cmd.token != null) {
    const token = cmd.press ?? cmd.pressId ?? cmd.token
    if (Number(token) !== h.pressId) return undefined
  }
  if (!h.trigger) return undefined
  h.trigger = false
  h.triggerSource = null
  h.semiHeld = false
  if (h.cooldown > 0 || h.reload > 0) h.fireQueued = false
  if (isGrenade(h.weapon)) {
    const id = h.weapon
    const yaw = Number.isFinite(cmd.yaw) ? cmd.yaw : h.yaw
    const pitch = Number.isFinite(cmd.pitch) ? cmd.pitch : h.pitch
    return throwGrenade(g, h, id, yaw, pitch)
  }
  // A tap shorter than a tick keeps its queued shot for the next tick.
  return undefined
}

export function rangerControl(g, h, cmd = {}) {
  const kind = String(cmd.kind ?? cmd.action ?? '').toLowerCase()
  const action = String(cmd.action ?? '').toLowerCase()
  const isBuy = ['buy', 'purchase', 'shop', 'shopbuy', 'buyitem', 'shopbuyitem', 'buyweapon'].includes(kind) || action === 'buy'
  if (isBuy) {
    const raw = cmd.item ?? cmd.weapon ?? cmd.name ?? (typeof cmd.type === 'string' ? cmd.type : null) ??
      (typeof cmd.id === 'string' ? cmd.id : null)
    const swap = cmd.swap === true || cmd.confirm === true || cmd.replace === true
    const from = itemId(cmd.from ?? cmd.replaces ?? (typeof cmd.replace === 'string' ? cmd.replace : null)) ??
      (cmd.from ?? cmd.replaces ?? null)
    const orderId = cmd.orderId ?? cmd.order ?? cmd.requestId ?? cmd.buyId ?? null
    const price = cmd.price ?? cmd.cost ?? cmd.amount ?? null
    return buyItem(g, h, raw, { swap, from, orderId, price })
  }
  const selectKinds = ['select', 'selectweapon', 'switch', 'switchweapon', 'equip', 'weapon',
    'weaponslot', 'slot', 'cycleslot', 'selectitem', 'useslot', 'draw', 'rangerweapon']
  const cycleKinds = ['cycle', 'cycleweapon', 'wheel', 'scroll', 'nextweapon', 'prevweapon']
  if (selectKinds.includes(kind) || cycleKinds.includes(kind) || action === 'select' || action === 'cycle') {
    const context = rangerContext(g, h)
    if (context) return context
    if (cmd.cycle != null || cycleKinds.includes(kind) || action === 'cycle' ||
        cmd.delta != null || cmd.dir != null || cmd.direction != null || cmd.wheel != null) {
      const raw = cmd.delta ?? cmd.dir ?? cmd.direction ?? cmd.wheel ?? (cmd.cycle === true ? 1 : cmd.cycle)
      const direction = Number(raw) < 0 ? -1 : 1
      cycleWeapon(h, direction)
      h.trigger = false
      h.fireQueued = false
      h.semiHeld = false
      return undefined
    }
    const nameId = itemId(cmd.target ?? cmd.item ?? cmd.weapon ?? cmd.name ??
      (typeof cmd.type === 'string' ? cmd.type : null) ?? (typeof cmd.id === 'string' ? cmd.id : null))
    if (nameId) {
      if (!selectWeapon(h, nameId)) return kind === 'slot' ? undefined : 'Not owned'
      return undefined
    }
    let slot = commandSlot(cmd)
    if (slot === 0 && (cmd.slot !== undefined)) slot = null
    if (slot == null) return 'Choose a slot'
    if (slot < 1 || slot > 4) return 'Invalid slot'
    // The client ends its hold on every slot key, including empty slots.
    if (!selectWeaponSlot(h, slot)) {
      h.trigger = h.fireQueued = h.semiHeld = false
      h.triggerSource = null
    }
    return undefined
  }
  if (['scope', 'togglescope', 'aim', 'zoom'].includes(kind) || action === 'scope') {
    const context = rangerContext(g, h)
    if (context) return context
    return toggleScope(h) ? undefined : 'Scope unavailable'
  }
  if (['trigger', 'rangertrigger', 'hold', 'fire', 'press', 'release', 'cancelhold', 'throw',
    'throwgrenade', 'rangerthrow', 'rangerinput', 'campfire', 'shot'].includes(kind) ||
      ['trigger', 'throw', 'cancel', 'release'].includes(action) ||
      cmd.down != null || cmd.pressed != null || cmd.released != null) {
    const context = rangerContext(g, h)
    if (context) return context
    if (['throw', 'throwgrenade', 'rangerthrow'].includes(kind) || action === 'throw') {
      if (!isGrenade(h.weapon)) return 'Select a grenade'
      return throwGrenade(g, h, h.weapon, Number.isFinite(cmd.yaw) ? cmd.yaw : h.yaw,
        Number.isFinite(cmd.pitch) ? cmd.pitch : h.pitch)
    }
    return triggerRanger(g, h, cmd, kind)
  }
  return 'Invalid action'
}

export function cancelRangerHold(h) {
  if (!h || h.type !== 'ranger') return
  h.trigger = false
  h.triggerSource = null
  h.fireQueued = false
  h.semiHeld = false
  h.pressId = (h.pressId ?? 0) + 1
}

export function cancelPlayerHold(g, player) {
  const h = g?.party?.find(p => p.player === player)
  if (h) cancelRangerHold(h)
}

export const RANGER_CONTROL_KINDS = new Set([
  'buy', 'purchase', 'shop', 'shopbuy', 'buyitem', 'shopbuyitem', 'buyweapon',
  'select', 'selectweapon', 'switch', 'switchweapon', 'equip', 'weapon', 'weaponslot', 'slot', 'cycleslot',
  'selectitem', 'useslot', 'draw', 'rangerweapon',
  'cycle', 'cycleweapon', 'wheel', 'scroll', 'nextweapon', 'prevweapon',
  'scope', 'togglescope', 'aim', 'zoom',
  'trigger', 'rangertrigger', 'hold', 'fire', 'press', 'release', 'cancelhold', 'throw', 'throwgrenade',
  'rangerthrow', 'rangerinput', 'campfire', 'shot',
])

export { clearActorRangerSkills }
