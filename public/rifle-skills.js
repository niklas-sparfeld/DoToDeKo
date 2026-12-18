import { damage } from './combat.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { H, cell, position, fieldCell, worldCell, elevationAt, sectorStart, sectorEnd } from './world.js'
import { walkRoute, stepLength, closestGround } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import { moveBody, raycast, topAt } from './voxel-world.js'
import { rifleRadius, heightOf, eyeOf, respawnTicks } from './camp-map.js'
import { ensureRangerWeapon, resetRangerWeapon } from './rifle.js'

// The Rifleman's field kit. Both tools are deliberately target-agnostic: a
// duelist in Timberwatch and a raider column on the road below obey the same
// placement, arming, cooldown and mark rules.
export const RIFLE_SKILLS = Object.freeze({
  mine: Object.freeze({
    slot: 0, name: 'Trip Mine', charges: 2, recharge: 240, arm: 12, life: 900,
    radius: 0.65, damage: 20, push: 2,
  }),
  flare: Object.freeze({
    slot: 1, name: 'Watch Flare', cooldown: 360, range: 18, travel: 10,
    radius: 3.2, mark: 120, vuln: 20,
  }),
})
const MINE = RIFLE_SKILLS.mine
const FLARE = RIFLE_SKILLS.flare

export function rangerKey(h) {
  return h.player ? 'p' + h.player : 't' + (h.team ?? 0) + 's' + (h.slot ?? 0)
}

export function ensureRangerKit(h) {
  if (!h) return
  ensureRangerWeapon(h)
  if (!Number.isInteger(h.mineCharges) || h.mineCharges < 0 || h.mineCharges > MINE.charges) h.mineCharges = MINE.charges
  if (!Number.isInteger(h.mineCool) || h.mineCool < 0) h.mineCool = 0
  if (!Number.isInteger(h.flareCool) || h.flareCool < 0) h.flareCool = 0
  if (h.mineCharges < MINE.charges && h.mineCool <= 0) h.mineCool = MINE.recharge
}

export function resetRangerKit(h) {
  if (!h) return
  resetRangerWeapon(h)
  h.mineCharges = MINE.charges
  h.mineCool = 0
  h.flareCool = 0
}

export function rifleBattle(g) {
  const store = g.camp ?? g.light
  if (!store || typeof store !== 'object') return null
  if (!Array.isArray(store.mines)) store.mines = []
  if (!Array.isArray(store.flares)) store.flares = []
  if (!Array.isArray(store.flareBursts)) store.flareBursts = []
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
  store.flares = store.flares.filter(f => f.player !== player)
}

function clearActorRangerSkills(g, key) {
  const store = rifleBattle(g)
  if (!store || !key) return
  store.mines = store.mines.filter(m => m.key !== key)
  store.flares = store.flares.filter(f => f.key !== key)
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

function flareEligible(g, u, team) {
  if (!u || !(u.hp > 0) || isStructureOrGoal(u)) return false
  if (u.team != null && u.team === team) return false
  if (u.task === 'pin') return false
  return true
}

export function rifleDamage(base, target) {
  const boost = (target?.markTicks ?? 0) > 0 ? FLARE.vuln : 0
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

function launchFlare(g, h, store, yaw, pitch) {
  ensureRangerKit(h)
  if (h.flareCool > 0) return 'Watch Flare recharging'
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || Math.abs(yaw) > 2 * Math.PI || Math.abs(pitch) > 1.4)
    return 'Invalid aim'
  const da = Math.sin(yaw), db = -Math.cos(yaw), slope = Math.tan(pitch)
  const fromZ = (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h)
  const to = { a: h.a + da * FLARE.range, b: h.b + db * FLARE.range, z: fromZ + slope * FLARE.range }
  const hit = raycast(g, { a: h.a, b: h.b, z: fromZ }, to)
  if (!(hit < 1)) return 'Aim at the ground'
  const dist = FLARE.range * hit
  const a = h.a + da * dist, b = h.b + db * dist, z = fromZ + slope * dist
  if (worldCell(g, a, b) == null) return 'Aim at the ground'
  h.flareCool = FLARE.cooldown
  store.flares.push({
    id: store.nextRifleId++, key: rangerKey(h), player: h.player ?? 0, team: h.team ?? 0,
    slot: h.slot ?? 0,
    from: { a: h.a, b: h.b, z: fromZ }, target: { a, b, z },
    a: h.a, b: h.b, z: fromZ, ticks: FLARE.travel,
  })
}

export function rangerSkill(g, h, slot, yaw, pitch) {
  if (!h || h.type !== 'ranger') return 'Rifleman controls only'
  if (g.camp?.winner != null) return 'Battle over'
  if (g.phase !== 'play') return g.phase === 'lost' ? 'Round over' : 'Wait for the battle'
  if (!(h.hp > 0) || h.respawn) return 'Deploy first'
  if (!Number.isInteger(slot) || slot < 0 || slot > 1) return 'Invalid skill'
  if (g.light && g.light.location && !['yard', 'ferry'].includes(g.light.location)) return 'No flag battle'
  const store = rifleBattle(g)
  if (!store) return 'No battle'
  return slot === 0 ? placeMine(g, h, store) : launchFlare(g, h, store, yaw, pitch)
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

function roadRoute(g) {
  const route = [sectorStart(g)]
  const end = sectorEnd(g)
  for (let n = 0; n < g.width * H; n++) {
    const at = route[route.length - 1]
    if (at === end) break
    const next = g.next?.[at]
    if (!Number.isInteger(next) || next < 0 || next === at || route.includes(next)) break
    route.push(next)
  }
  return route
}

function pushRouteBack(g, u, tiles, width) {
  const route = roadRoute(g)
  if (route.length < 3) return 0
  const idx = route.indexOf(u.i)
  if (idx < 0 || idx >= route.length - 1) return 0
  const last = route.length - 2
  const distance = [0]
  for (let k = 1; k < route.length; k++)
    distance.push(distance[k - 1] + stepLength(route[k - 1], route[k], width))
  const p = Number.isFinite(u.p) ? Math.max(0, Math.min(0.9999, u.p)) : 0
  const current = distance[idx] + p * (distance[idx + 1] - distance[idx])
  const q = Math.max(0, Math.min(distance[last], current - tiles))
  let base = 0
  for (let k = 0; k <= last; k++) if (distance[k] <= q + 1e-9) base = k
  u.i = route[base]
  u.to = g.next[u.i] ?? route[base + 1]
  u.p = base >= last ? 0 : Math.max(0, Math.min(0.9999,
    (q - distance[base]) / Math.max(1e-9, distance[base + 1] - distance[base])))
  u.moving = false
  return current - Math.min(current, q)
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

function applyCampMine(g, mine, target, fighters) {
  const amount = rifleDamage(MINE.damage, target)
  target.hp = Math.max(0, target.hp - amount)
  target.hurt = g.camp.time
  if (!target.hp) {
    target.respawn = respawnTicks
    g.camp.deaths.push({ a: target.a, b: target.b, team: target.team, slot: target.slot, time: g.camp.time })
    if (mine.player) creditKill(g, target, { player: mine.player, source: 'mine', heroVictim: true })
    else if (target.player) pushNotice(g, {
      kind: 'kill', source: 'mine', team: mine.team ? 1 : 0, player: 0,
      actor: (mine.team ? 'Red' : 'Teal') + ' Trip Mine', victimPlayer: target.player, victim: 'Rifleman',
    })
    return
  }
  pushFighter(g, target, target.a - mine.a, target.b - mine.b, MINE.push)
}

function applyMixedMine(g, mine, u) {
  const killer = mine.player ? { player: mine.player, source: 'mine' } : undefined
  damage(u, { attack: MINE.damage }, undefined, undefined, killer)
  if (!(u.hp > 0)) return
  const p = unitPos(u, g)
  const da = p.a - mine.a, db = p.b - mine.b
  if (u.task === 'bearer') pushOverhead(g, u, da, db, MINE.push)
  else if (g.area === 'ruins') pushLaneBack(g, u, MINE.push)
  else pushRouteBack(g, u, MINE.push, g.width)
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
      target = f
      best = d
    }
    if (!target) continue
    fired.add(mine)
    struck.add(target)
    applyCampMine(g, mine, target, fighters)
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

function landFlare(g, store, flare) {
  const { a, b, z } = flare.target
  store.flareBursts.push({ a, b, z, life: 8, team: flare.team })
  if (g.camp) {
    for (const f of campFighters(g)) {
      if (!(f.hp > 0) || f.respawn || f.team === flare.team) continue
      const fz = f.z + heightOf(f) / 2
      if (Math.hypot(f.a - a, f.b - b, fz - z) > FLARE.radius) continue
      f.markTicks = Math.max(f.markTicks ?? 0, FLARE.mark)
      f.markTeam = flare.team
    }
    return
  }
  for (const u of enemyPool(g, flare.team)) {
    if (!flareEligible(g, u, flare.team)) continue
    const p = unitPos(u, g)
    if (Math.hypot(p.a - a, p.b - b, p.z + 0.3 - z) > FLARE.radius) continue
    u.vuln = Math.max((u.vulnTicks ?? 0) > 0 ? u.vuln ?? 0 : 0, FLARE.vuln)
    u.vulnTicks = Math.max(u.vulnTicks ?? 0, FLARE.mark)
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
    if (h.flareCool > 0) h.flareCool--
  }
  for (const burst of store.flareBursts) burst.life--
  store.flareBursts = store.flareBursts.filter(b => b.life > 0)
  if (g.camp) {
    for (const f of campFighters(g)) {
      if ((f.markTicks ?? 0) > 0) {
        f.markTicks--
        if (f.markTicks <= 0) { f.markTicks = 0; f.markTeam = undefined }
      }
    }
  }
  const landing = []
  for (const flare of store.flares) {
    if (flare.ticks > 0) {
      flare.ticks--
      const k = Math.max(0, Math.min(1, 1 - flare.ticks / FLARE.travel))
      flare.a = flare.from.a + (flare.target.a - flare.from.a) * k
      flare.b = flare.from.b + (flare.target.b - flare.from.b) * k
      flare.z = flare.from.z + (flare.target.z - flare.from.z) * k + Math.sin(k * Math.PI) * 0.75
    }
    if (flare.ticks <= 0) landing.push(flare)
  }
  if (landing.length) {
    store.flares = store.flares.filter(f => !landing.includes(f))
    for (const flare of landing) landFlare(g, store, flare)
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

export function botLaunchFlare(g, h, a, b) {
  if (g.phase !== 'play' || g.camp?.winner != null || !h || h.type !== 'ranger') return
  ensureRangerKit(h)
  if (h.flareCool > 0) return
  const store = rifleBattle(g)
  if (!store) return
  const z = topAt(g, a, b)
  h.flareCool = FLARE.cooldown
  store.flares.push({
    id: store.nextRifleId++, key: rangerKey(h), player: h.player ?? 0, team: h.team ?? 0,
    slot: h.slot ?? 0,
    from: { a: h.a, b: h.b, z: (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h) },
    target: { a, b, z },
    a: h.a, b: h.b, z: (Number.isFinite(h.z) ? h.z : 0) + eyeOf(h), ticks: FLARE.travel,
  })
}

export { clearActorRangerSkills }
