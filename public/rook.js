// World 10 · Rook. A central open arena with one boss, a defended road and two
// wooded flanks where Riflemen fight for covering fire. All timings are 20 Hz ticks.
import {
  rules, heroStats, item, difficultyStats, difficultyAttack, partyHealthScale,
} from './config.js'
import { W, x, y, cell, fieldCell, position } from './world.js'
import { walkRoute } from './pathing.js'
import { clearOrders } from './units.js'
import { damage, absorb, vulnFactor, slowFactor } from './combat.js'
import { markBuilderCombat } from './builder-health.js'
import { hasLineOfSight, aimPoint } from './attack-ray.js'
import { pushNotice } from './notices.js'
import { radius as flagRadius, capture as flagCapture, recordDeath } from './camp-map.js'

import {
  ROOK_CENTER, ROOK_FLAGS, ROOK_ROAD_POINTS, ROOK_ROAD, ROOK_ARENA, ROOK_TREES,
  ROOK_CENTER_RESERVE, ROOK_FLAG_RESERVE, ROOK_BRIEFING,
} from './rook-map.js'
export {
  ROOK_CENTER, ROOK_FLAGS, ROOK_ROAD_POINTS, ROOK_ROAD, ROOK_ARENA, ROOK_TREES,
  ROOK_CENTER_RESERVE, ROOK_FLAG_RESERVE, ROOK_BRIEFING,
}

export const isRookArena = g => g?.light?.location === 'rook'

export const rookPhaseLabel = phase =>
  ['Phase I', 'Phase II', 'Phase III', 'Defeated'][Math.max(0, Math.min(3, Number(phase) || 0))]
export const rookPhaseName = phase =>
  ['Full to ⅔', '⅔ to ⅓', 'Final third', 'Defeated'][Math.max(0, Math.min(3, Number(phase) || 0))]



const DEFAULTS = {
  maxHp: 3000,
  armor: 15,
  resist: 10,
  size: 6.5,
  startDelay: 20,
  lockTicks: 22,
  fanLockTicks: 24,
  slamLockTicks: 40,
  chargeLockTicks: 36,
  doubleGapTicks: 26,
  doubleRecoverTicks: 72,
  cleaveRange: 12,
  cleaveWidth: 0.45,
  cleaveSpeed: 0.9,
  cleaveDamage: 24,
  fanAngle: 0.7,
  fanCount: 3,
  slamRadius: 5,
  walkSpeed: 0.08,
  walkRadius: 2.2,
  slamDamage: 32,
  chargeSpeed: 0.48,
  chargeWidth: 0.85,
  chargeDamage: 24,
  chargeRecoverTicks: 36,
  slamStuckTicks: 56,
  cleaveRecoverTicks: 24,
  fanRecoverTicks: 34,
  postDamage: 8,
  postInterval: 20,
  postRange: 16,
  streamInterval: 48,
  streamHealth: 0.4,
  packInterval: 240,
  packSize: 4,
  squadInterval: 280,
  squadSize: 2,
  squadHP: 70,
  squadSpeed: 0.105,
  squadStart: 150,
  maxSquads: 6,
}

const ROOK_PATROL_POINTS = 8

export function rookTuning() {
  const custom = rules?.wave?.rook
  return custom && typeof custom === 'object' ? { ...DEFAULTS, ...custom } : DEFAULTS
}

const bossOf = g => {
  if (!g?.rook) return null
  const byId = g.units?.find(u => u.id === g.rook.bossId && u.arenaBoss)
  return byId ?? g.units?.find(u => u.arenaBoss) ?? null
}
export const rookBoss = bossOf
export const rookDefeated = g => isRookArena(g) && !!g.rook && (
  g.rook.defeated === true || !bossOf(g) || bossOf(g).hp <= 0
)

export function rookMaxHp(g) {
  const tuning = rookTuning()
  return Math.max(1, Math.round(tuning.maxHp * (difficultyStats(g).health ?? 1) *
    partyHealthScale(g)))
}

export function phaseFor(hp, max) {
  if (!(hp > 0) || !(max > 0)) return 3
  if (hp > max * 2 / 3) return 0
  if (hp > max / 3) return 1
  return 2
}

export function setupRook(g) {
  const tuning = rookTuning()
  const center = cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width)
  const max = rookMaxHp(g)
  const boss = {
    id: ++g.serial, type: 'champion', task: 'boss', arenaBoss: true,
    i: center, to: center, a: ROOK_CENTER.a, b: ROOK_CENTER.b,
    hp: max, max, ready: 0, attack: Math.round(tuning.cleaveDamage),
    unpaid: true, facing: 0, moving: false, boss: true,
  }
  g.units.push(boss)
  g.rook = {
    version: 1,
    bossId: boss.id,
    phase: 0,
    patternPhase: 0,
    step: 0,
    started: false,
    defeated: false,
    phaseChangedAt: 0,
    nextAt: 0,
    act: null,
    recovery: null,
    patrolIndex: 0,
    bolts: [],
    postReady: ROOK_FLAGS.map(() => 0),
    nextMinion: 0,
    nextPack: 0,
    streamIndex: 0,
    nextSquad: 0,
    squadIndex: 0,
    squadsSent: 0,
    bothLost: false,
    time: 0,
  }
  g.light.time ??= 0
  g.light.shots ??= []
  g.light.deaths ??= []
  g.light.grenades ??= []
  g.light.grenadeBursts ??= []
  g.light.nextRifleId ??= 1
  return boss
}

export function startRook(g) {
  const rook = g.rook
  if (!rook || rook.defeated) return
  const tuning = rookTuning()
  const boss = bossOf(g)
  if (boss) {
    const max = rookMaxHp(g)
    if (boss.max !== max) {
      const ratio = boss.max > 0 ? boss.hp / boss.max : 1
      boss.max = max
      boss.hp = Math.max(1, Math.min(max, Math.round(max * ratio)))
    }
  }
  rook.started = true
  rook.phase = boss ? phaseFor(boss.hp, boss.max) : 0
  rook.patternPhase = rook.phase
  rook.step = 0
  rook.phaseChangedAt = g.tick
  rook.act = null
  rook.recovery = null
  rook.patrolIndex = 0
  rook.bolts = []
  rook.postReady = ROOK_FLAGS.map(() => g.tick + tuning.postInterval)
  rook.nextMinion = g.tick + 18
  rook.nextPack = g.tick + Math.max(1, tuning.packInterval - 1)
  rook.streamIndex = 0
  rook.nextSquad = g.tick + tuning.squadStart
  rook.squadIndex = 0
  rook.squadsSent = 0
  rook.bothLost = false
  rook.nextAt = g.tick + tuning.startDelay
  rook.time = 0
  g.light.time = 0
  g.light.shots = []
  g.light.deaths = []
  g.light.grenades = []
  g.light.grenadeBursts = []
  g.light.nextRifleId = 1
}

// Normalize state loaded from a save or an older snapshot. Missing transient
// fields are repaired without resetting a live fight.
export function normalizeRookState(g) {
  if (!isRookArena(g)) return
  const tuning = rookTuning()
  g.light.time ??= 0
  g.light.shots ??= []
  g.light.deaths ??= []
  g.light.grenades ??= []
  g.light.grenadeBursts ??= []
  g.light.nextRifleId ??= 1
  // Old saves keep their captured state, but the current arena layout moves
  // the flags. Re-seat the stored sites by name so restored fights and retries
  // use the live glades instead of the retired map positions.
  const savedSites = Array.isArray(g.light.sites) ? g.light.sites : []
  const byName = new Map()
  for (const site of savedSites)
    if (site && typeof site === 'object' && typeof site.name === 'string') byName.set(site.name, site)
  g.light.sites = ROOK_FLAGS.map((flag, index) => {
    const old = byName.get(flag.name) ?? savedSites[index] ?? {}
    return {
      ...old,
      name: flag.name,
      a: flag.a,
      b: flag.b,
      progress: old.progress ?? 0,
      powered: old.powered ?? false,
    }
  })
  let rook = g.rook
  if (!rook || typeof rook !== 'object' || Array.isArray(rook)) {
    const existing = g.units?.find(u => u.arenaBoss)
    if (existing) {
      rook = g.rook = {
        version: 1, bossId: existing.id, phase: phaseFor(existing.hp, existing.max),
        patternPhase: 0, step: 0, started: g.phase === 'play', defeated: false,
        phaseChangedAt: 0, nextAt: g.tick + tuning.startDelay, act: null, recovery: null,
        patrolIndex: 0, bolts: [], postReady: ROOK_FLAGS.map(() => 0), nextMinion: g.tick + 18,
        nextPack: g.tick + Math.max(1, tuning.packInterval - 1), streamIndex: 0, nextSquad: g.tick + tuning.squadStart,
        squadIndex: 0, squadsSent: 0, bothLost: false, time: 0,
      }
    } else {
      setupRook(g)
      return
    }
  }
  const boss = g.units.find(u => u.id === rook.bossId && u.arenaBoss) ??
    g.units.find(u => u.arenaBoss)
  if (boss) {
    boss.arenaBoss = true
    boss.task = 'boss'
    boss.boss = true
    rook.bossId = boss.id
  } else if (!rook.defeated && !g.gates) {
    const center = cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width)
    const max = Math.max(1, Math.round(rookMaxHp(g)))
    const fresh = {
      id: ++g.serial, type: 'champion', task: 'boss', arenaBoss: true,
      i: center, to: center, a: ROOK_CENTER.a, b: ROOK_CENTER.b,
      hp: max, max, ready: 0, attack: Math.round(tuning.cleaveDamage),
      unpaid: true, facing: 0, moving: false, boss: true,
    }
    g.units.push(fresh)
    rook.bossId = fresh.id
  }
  rook.phase = Number.isInteger(rook.phase) ? Math.max(0, Math.min(2, rook.phase)) : 0
  rook.step = Number.isInteger(rook.step) ? Math.max(0, rook.step) : 0
  rook.patternPhase = Number.isInteger(rook.patternPhase) ? rook.patternPhase : rook.phase
  rook.act ??= null
  rook.recovery ??= null
  rook.patrolIndex = Number.isInteger(rook.patrolIndex)
    ? ((rook.patrolIndex % ROOK_PATROL_POINTS) + ROOK_PATROL_POINTS) % ROOK_PATROL_POINTS : 0
  if (!Array.isArray(rook.bolts)) rook.bolts = []
  if (!Array.isArray(rook.postReady) || rook.postReady.length !== ROOK_FLAGS.length)
    rook.postReady = ROOK_FLAGS.map(() => 0)
  for (const key of ['phaseChangedAt', 'nextAt', 'nextMinion', 'nextPack', 'nextSquad', 'squadIndex',
    'squadsSent', 'streamIndex', 'time'])
    if (!Number.isFinite(rook[key])) rook[key] = 0
  rook.bothLost = !!rook.bothLost
  rook.started = !!rook.started || g.phase === 'play'
  rook.defeated = !!rook.defeated
  if (boss) rook.phase = Math.max(rook.phase, phaseFor(boss.hp, boss.max))
}

// Called while stepping the arena. It advances the phase bar when a health
// third breaks without disturbing an attack already in progress.
export function tickRookPhase(g) {
  if (!isRookArena(g) || !g.rook) return
  const boss = bossOf(g)
  if (!boss) return
  const next = phaseFor(boss.hp, boss.max)
  if (next < 3 && next > g.rook.phase) {
    g.rook.phase = next
    g.rook.phaseChangedAt = g.tick
  }
}

function bossSet(g, a, b) {
  const boss = bossOf(g)
  if (!boss) return
  const tuning = rookTuning()
  const aa = Math.max(ROOK_ARENA.minA, Math.min(ROOK_ARENA.maxA, a))
  const bb = Math.max(ROOK_ARENA.minB, Math.min(ROOK_ARENA.maxB, b))
  boss.a = aa
  boss.b = bb
  const i = cell(Math.round(aa), Math.round(bb), g.width)
  if (i != null) boss.i = boss.to = i
}

function fighterPool(g) {
  const inArena = h => g.mode !== 'journey' || (h.a >= -1 && h.a <= W + 1)
  const alive = (g.party ?? []).filter(h => h && h.active !== false && !h.respawn &&
    h.hp > 0 && Number.isFinite(h.a) && Number.isFinite(h.b) && inArena(h))
  const heroes = alive.filter(h => Number.isInteger(h.type) && h.type >= 0)
  if (heroes.length) return heroes
  const rangers = alive.filter(h => h.type === 'ranger')
  if (rangers.length) return rangers
  return alive
}

function nearestFighter(g, from) {
  const pool = fighterPool(g)
  let best = null, score = Infinity
  for (const h of pool) {
    const d = Math.hypot(h.a - from.a, h.b - from.b) + (h.player ?? 0) * 1e-4
    if (d < score) { score = d; best = h }
  }
  return best
}

function farthestFighter(g, from) {
  const pool = fighterPool(g)
  let best = null, score = -1
  for (const h of pool) {
    const d = Math.hypot(h.a - from.a, h.b - from.b) + (h.player ?? 0) * 1e-4
    if (d > score) { score = d; best = h }
  }
  return best
}

function partyDown(g, h) {
  h.hp = 0
  h.target = null
  h.destination = null
  h.moving = false
  h.windup = null
  clearOrders(h)
  if (h.type === 'ranger' && g.light) recordDeath(g.light.deaths ??= [], h, g.light.time ?? g.tick)
  h.respawn = h.type === 'ranger' ? 40 : rules.wave.respawn
}

function hurtParty(g, h, raw) {
  if (!h || !h.active || h.respawn || !(h.hp > 0)) return false
  const stats = heroStats(h), gear = item(h)
  const armor = Math.min(95, (stats.armor ?? 0) + (gear.armor ?? 0))
  const dealt = Math.max(1, Math.round(raw * (100 - armor) / 100 * vulnFactor(h)))
  h.hp = Math.max(0, h.hp - absorb(h, dealt))
  if (dealt > 0) markBuilderCombat(h)
  if (!h.hp) partyDown(g, h)
  return true
}

function hurtPartyRadius(g, point, radius, raw, hitSet = null) {
  let hits = 0
  for (const h of g.party ?? []) {
    if (!h || h.active === false || h.respawn || !(h.hp > 0)) continue
    if (hitSet?.has(h)) continue
    if (Math.hypot(h.a - point.a, h.b - point.b) > radius) continue
    hurtParty(g, h, raw)
    hitSet?.add(h)
    hits++
  }
  return hits
}

function lineDistance(px, py, from, to) {
  const dx = to.a - from.a, dy = to.b - from.b
  const len = dx * dx + dy * dy
  const t = len > 0 ? Math.max(0, Math.min(1, ((px - from.a) * dx + (py - from.b) * dy) / len)) : 0
  return Math.hypot(px - (from.a + dx * t), py - (from.b + dy * t))
}

function nextPatternKind(rook) {
  const patterns = [
    ['cleave', 'slam'],
    ['charge', 'cleave'],
    ['fan', 'charge', 'doubleSlam'],
  ]
  if (rook.patternPhase !== rook.phase) {
    rook.patternPhase = rook.phase
    rook.step = 0
  }
  const list = patterns[Math.max(0, Math.min(2, rook.phase ?? 0))]
  const kind = list[rook.step % list.length]
  rook.step = (rook.step + 1) % list.length
  return kind
}

function beginAction(g) {
  const rook = g.rook, tuning = rookTuning(), boss = bossOf(g)
  if (!boss) return false
  boss.moving = false
  const kind = nextPatternKind(rook)
  const tick = g.tick
  if (kind === 'cleave' || kind === 'fan') {
    const target = nearestFighter(g, boss)
    if (!target) return false
    const count = kind === 'fan' ? Math.max(1, Math.round(tuning.fanCount)) : 1
    const baseAngle = Math.atan2(target.b - boss.b, target.a - boss.a)
    const lines = []
    for (let i = 0; i < count; i++) {
      const offset = count === 1 ? 0 : (i - (count - 1) / 2) * tuning.fanAngle
      const angle = baseAngle + offset
      lines.push({
        from: { a: boss.a, b: boss.b },
        da: Math.cos(angle), db: Math.sin(angle),
        range: tuning.cleaveRange, width: tuning.cleaveWidth,
      })
    }
    const lock = kind === 'fan' ? tuning.fanLockTicks : tuning.lockTicks
    rook.act = {
      kind, startedAt: tick, releaseAt: tick + lock, lockTicks: lock,
      lines, range: tuning.cleaveRange, width: tuning.cleaveWidth,
      released: false,
    }
    boss.facing = Math.atan2(lines[Math.floor(lines.length / 2)].da, lines[Math.floor(lines.length / 2)].db)
    return true
  }
  if (kind === 'slam') {
    const lock = tuning.slamLockTicks
    rook.act = {
      kind: 'slam', startedAt: tick, releaseAt: tick + lock, lockTicks: lock,
      point: { a: boss.a, b: boss.b }, radius: tuning.slamRadius,
      pulses: [tick + lock], resolved: false,
    }
    return true
  }
  if (kind === 'charge') {
    const target = farthestFighter(g, boss)
    if (!target) return false
    const lock = tuning.chargeLockTicks
    let ta = target.a, tb = target.b
    // Keep the landing point inside the open arena.
    ta = Math.max(ROOK_ARENA.minA, Math.min(ROOK_ARENA.maxA, ta))
    tb = Math.max(ROOK_ARENA.minB, Math.min(ROOK_ARENA.maxB, tb))
    let dx = ta - boss.a, dy = tb - boss.b
    let dist = Math.hypot(dx, dy)
    if (dist < 2) {
      if (dist < 1e-4) { dx = 1; dy = 0; dist = 1 }
      const ux = dx / dist, uy = dy / dist
      dist = 2
      ta = boss.a + ux * dist
      tb = boss.b + uy * dist
    }
    let distance = Math.min(18, Math.max(2, Math.hypot(ta - boss.a, tb - boss.b)))
    const ux = (ta - boss.a) / Math.hypot(ta - boss.a, tb - boss.b)
    const uy = (tb - boss.b) / Math.hypot(ta - boss.a, tb - boss.b)
    const end = {
      a: Math.max(ROOK_ARENA.minA, Math.min(ROOK_ARENA.maxA, boss.a + ux * distance)),
      b: Math.max(ROOK_ARENA.minB, Math.min(ROOK_ARENA.maxB, boss.b + uy * distance)),
    }
    distance = Math.max(1, Math.hypot(end.a - boss.a, end.b - boss.b))
    const travelTicks = Math.max(4, Math.ceil(distance / tuning.chargeSpeed))
    const arriveAt = tick + lock + travelTicks - 1
    const doubleSlam = (rook.phase ?? 0) >= 2 || (rook.patternPhase ?? 0) >= 2
    const landingSlam = doubleSlam ? null : { at: arriveAt, radius: tuning.slamRadius }
    rook.act = {
      kind: 'charge', startedAt: tick, releaseAt: tick + lock, lockTicks: lock,
      from: { a: boss.a, b: boss.b }, to: end, da: ux, db: uy,
      distance, travelTicks, arriveAt,
      pathWidth: tuning.chargeWidth,
      landingSlam, landingPulses: doubleSlam ? [] : [arriveAt],
      doubleSlam,
      moving: false, arrived: false, hitIds: [],
    }
    boss.facing = Math.atan2(ux, uy)
    return true
  }
  if (kind === 'doubleSlam') {
    const lock = tuning.slamLockTicks
    const pulses = [tick + lock, tick + lock + tuning.doubleGapTicks]
    rook.act = {
      kind: 'doubleSlam', startedAt: tick, releaseAt: pulses[0], lockTicks: lock,
      point: { a: boss.a, b: boss.b }, radius: tuning.slamRadius,
      pulses, pulseIndex: 0,
    }
    return true
  }
  return false
}

function releaseBolts(g, act) {
  const tuning = rookTuning()
  const speed = tuning.cleaveSpeed
  const damageValue = Math.max(1, Math.round(tuning.cleaveDamage * difficultyAttack(g)))
  for (const line of act.lines ?? []) {
    g.rook.bolts.push({
      a: line.from.a, b: line.from.b,
      da: line.da, db: line.db,
      range: line.range, width: line.width, speed,
      travelled: 0, damage: damageValue,
      hitIds: [],
    })
  }
}

function stepBolts(g) {
  const rook = g.rook
  if (!rook || !rook.bolts.length) return
  const alive = new Set()
  for (const bolt of rook.bolts) {
    const step = Math.min(bolt.speed, bolt.range - bolt.travelled)
    if (step <= 0) continue
    const from = { a: bolt.a + bolt.da * bolt.travelled, b: bolt.b + bolt.db * bolt.travelled }
    const to = { a: bolt.a + bolt.da * (bolt.travelled + step), b: bolt.b + bolt.db * (bolt.travelled + step) }
    for (const h of g.party ?? []) {
      if (!h || h.active === false || h.respawn || !(h.hp > 0)) continue
      if (bolt.hitIds.includes(h.player)) continue
      if (lineDistance(h.a, h.b, from, to) <= bolt.width) {
        hurtParty(g, h, bolt.damage)
        bolt.hitIds.push(h.player)
      }
    }
    bolt.travelled += step
    if (bolt.travelled < bolt.range) alive.add(bolt)
  }
  rook.bolts = rook.bolts.filter(bolt => alive.has(bolt))
}

const RECOVERY_KIND = {
  cleave: 'cleaveRecoverTicks', fan: 'fanRecoverTicks',
  slam: 'slamStuckTicks', charge: 'chargeRecoverTicks',
  doubleSlam: 'doubleRecoverTicks',
}

function finishAction(g, act, kind) {
  const rook = g.rook, tuning = rookTuning()
  rook.act = null
  if (kind === 'charge' && act.doubleSlam) {
    rook.nextAt = g.tick + 4
    rook.recovery = null
    return
  }
  const key = RECOVERY_KIND[kind] ?? 'cleaveRecoverTicks'
  const duration = Math.max(0, Math.round(tuning[key] ?? 24))
  rook.nextAt = g.tick + duration
  rook.recovery = duration > 0 ? {
    kind: kind === 'slam' ? 'stuck' : kind === 'doubleSlam' ? 'breath' : 'recover',
    until: rook.nextAt, action: kind,
  } : null
}

function activeChargePoint(act, tick) {
  const elapsed = Math.max(0, Math.min(act.travelTicks, tick - act.releaseAt + 1))
  const t = act.travelTicks > 0 ? elapsed / act.travelTicks : 1
  return {
    a: act.from.a + (act.to.a - act.from.a) * t,
    b: act.from.b + (act.to.b - act.from.b) * t,
    t,
  }
}

function rookPatrolPoint(index, radius) {
  const angle = (index % ROOK_PATROL_POINTS) * Math.PI * 2 / ROOK_PATROL_POINTS
  return {
    a: ROOK_CENTER.a + Math.cos(angle) * radius,
    b: ROOK_CENTER.b + Math.sin(angle) * radius,
  }
}

// Pace around the open centre between attacks so Wardens have to keep
// tracking him. The locked patterns still play from the spot he reaches.
function stepRookWalk(g, boss, tuning) {
  const rook = g.rook
  const speed = Math.max(0, Number(tuning.walkSpeed) || 0)
  if (!(speed > 0)) {
    boss.moving = false
    return
  }
  const radius = Math.max(0.5, Math.min(ROOK_CENTER_RESERVE - 1,
    Number(tuning.walkRadius) || 2.2))
  const index = ((Number.isInteger(rook.patrolIndex) ? rook.patrolIndex : 0) %
    ROOK_PATROL_POINTS + ROOK_PATROL_POINTS) % ROOK_PATROL_POINTS
  const patrol = rookPatrolPoint(index, radius)
  let target = patrol
  const away = Math.hypot(boss.a - ROOK_CENTER.a, boss.b - ROOK_CENTER.b)
  if (away > ROOK_CENTER_RESERVE - 0.8) {
    // Return to the open centre along a walkable route after a long charge.
    const paths = walkRoute(g, cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width))
    const current = fieldCell(boss.a, boss.b, g.width)
    const next = current != null && paths[current] >= 0 ? paths[current] : -1
    target = next >= 0 && next !== current
      ? { a: x(next, g.width), b: y(next, g.width) }
      : { a: ROOK_CENTER.a, b: ROOK_CENTER.b }
  }
  const dx = target.a - boss.a, dy = target.b - boss.b
  const distance = Math.hypot(dx, dy)
  if (distance <= 1e-6) {
    if (target === patrol) rook.patrolIndex = (index + 1) % ROOK_PATROL_POINTS
    boss.moving = false
    return
  }
  const step = Math.min(speed, distance)
  bossSet(g, boss.a + dx / distance * step, boss.b + dy / distance * step)
  boss.moving = true
  boss.facing = Math.atan2(dx, dy)
  if (target === patrol && distance <= speed + 1e-6) {
    rook.patrolIndex = (index + 1) % ROOK_PATROL_POINTS
    boss.moving = false
  }
}

export function stepRook(g) {
  if (!isRookArena(g) || !g.rook || g.phase !== 'play') return
  const rook = g.rook, tuning = rookTuning(), boss = bossOf(g)
  if (!boss || rook.defeated) return
  rook.time++
  tickRookPhase(g)
  stepBolts(g)
  resolveRookPosts(g)
  if (rook.recovery && g.tick >= rook.recovery.until) rook.recovery = null
  if (!rook.act) {
    if (g.tick < rook.nextAt) stepRookWalk(g, boss, tuning)
    else if (!beginAction(g)) rook.nextAt = g.tick + 4
    return
  }
  const act = rook.act
  if (act.kind === 'cleave' || act.kind === 'fan') {
    if (!act.released && g.tick >= act.releaseAt) {
      act.released = true
      releaseBolts(g, act)
      finishAction(g, act, act.kind)
    }
    return
  }
  if (act.kind === 'slam') {
    if (!act.resolved && g.tick >= act.pulses[0]) {
      act.resolved = true
      hurtPartyRadius(g, act.point, act.radius,
        Math.max(1, Math.round(tuning.slamDamage * difficultyAttack(g))))
      finishAction(g, act, 'slam')
    }
    return
  }
  if (act.kind === 'doubleSlam') {
    while (act.pulseIndex < act.pulses.length && g.tick >= act.pulses[act.pulseIndex]) {
      hurtPartyRadius(g, act.point, act.radius,
        Math.max(1, Math.round(tuning.slamDamage * difficultyAttack(g))))
      act.pulseIndex++
    }
    if (act.pulseIndex >= act.pulses.length) finishAction(g, act, 'doubleSlam')
    return
  }
  if (act.kind === 'charge') {
    if (g.tick < act.releaseAt) return
    if (!act.moving) {
      act.moving = true
      act.moveFrom = { a: boss.a, b: boss.b }
    }
    const prev = { a: boss.a, b: boss.b }
    const point = activeChargePoint(act, g.tick)
    const next = {
      a: act.from.a + (act.to.a - act.from.a) * point.t,
      b: act.from.b + (act.to.b - act.from.b) * point.t,
    }
    for (const h of g.party ?? []) {
      if (!h || h.active === false || h.respawn || !(h.hp > 0)) continue
      if (act.hitIds.includes(h.player)) continue
      if (lineDistance(h.a, h.b, prev, next) <= (tuning.chargeWidth ?? 0.85) / 2 + 0.25) {
        hurtParty(g, h, Math.max(1, Math.round(tuning.chargeDamage * difficultyAttack(g))))
        act.hitIds.push(h.player)
      }
    }
    bossSet(g, next.a, next.b)
    boss.moving = point.t < 1
    boss.facing = Math.atan2(act.da, act.db)
    if (point.t >= 1) {
      act.arrived = true
      if (act.landingSlam && g.tick >= act.landingSlam.at) {
        hurtPartyRadius(g, { a: act.to.a, b: act.to.b }, act.landingSlam.radius,
          Math.max(1, Math.round(tuning.slamDamage * difficultyAttack(g))))
      }
      finishAction(g, act, 'charge')
    }
  }
}

// ---- Defended road: steady stream plus a denser pack every 12 seconds -----
function spawnStreamer(g, type) {
  const tuning = rookTuning()
  const base = rules.wave.enemies[type]
  if (!base) return null
  const start = cell(0, 10, g.width)
  const step = g.next[start] >= 0 ? g.next[start] : start
  const hp = Math.max(1, Math.round(base.hp * tuning.streamHealth *
    (difficultyStats(g).health ?? 1) * partyHealthScale(g)))
  const attack = Math.max(1, Math.round(base.attack * difficultyAttack(g)))
  const unit = { id: ++g.serial, type, i: start, to: step, p: 0, hp, max: hp, attack }
  g.units.push(unit)
  return unit
}

export function spawnRookStream(g) {
  if (!isRookArena(g) || !g.rook || g.phase !== 'play') return
  const rook = g.rook, tuning = rookTuning()
  if (rook.nextMinion <= 0) rook.nextMinion = g.tick + 18
  if (rook.nextPack <= 0) rook.nextPack = g.tick + Math.max(1, tuning.packInterval - 1)
  let guard = 0
  while (rook.nextMinion <= g.tick && guard++ < 16) {
    const cycle = ['runner', 'raider', 'runner', 'guard']
    spawnStreamer(g, cycle[rook.streamIndex++ % cycle.length])
    rook.nextMinion += tuning.streamInterval
  }
  guard = 0
  while (rook.nextPack <= g.tick && guard++ < 4) {
    const pack = ['runner', 'raider', 'runner', 'raider', 'guard']
    const size = Math.max(1, Math.round(tuning.packSize))
    for (let i = 0; i < size; i++) spawnStreamer(g, pack[i % pack.length])
    rook.nextPack += tuning.packInterval
  }
}

// ---- Flank flags: small enemy Rifleman squads retake alternating flags ----
export function spawnRookSquad(g) {
  if (!isRookArena(g) || !g.rook || g.phase !== 'play') return []
  const rook = g.rook, tuning = rookTuning()
  const sites = g.light?.sites ?? []
  if (!sites.length) return []
  const index = rook.squadIndex % sites.length
  const site = sites[index]
  const size = Math.max(1, Math.round(tuning.squadSize))
  const hp = Math.max(1, Math.round(tuning.squadHP *
    (difficultyStats(g).health ?? 1) * partyHealthScale(g)))
  const attack = Math.max(1, Math.round((rules.wave.enemies.guard.attack ?? 24) * difficultyAttack(g)))
  const squad = []
  for (let i = 0; i < size; i++) {
    const a = 1.25 + i * 0.32, b = 10
    const tile = cell(a, b, g.width)
    const unit = {
      id: ++g.serial, type: 'guard', task: 'bearer', team: 1, goal: site.name,
      i: tile, to: tile, a, b, p: 0,
      hp, max: hp, attack, ready: 0, yaw: -Math.PI / 2, pitch: 0,
      slot: (g.serial % 7), unpaid: false,
    }
    g.units.push(unit)
    squad.push(unit)
  }
  rook.squadIndex++
  rook.squadsSent++
  return squad
}

export function moveRookPatrols(g, travel) {
  if (!isRookArena(g) || !g.rook || g.phase !== 'play') return
  const rook = g.rook, tuning = rookTuning()
  const sites = g.light?.sites ?? []
  if (g.tick >= rook.nextSquad) {
    const living = (g.units ?? []).filter(u => u.task === 'bearer' && u.hp > 0).length
    if (living < Math.max(1, tuning.maxSquads) * Math.max(1, tuning.squadSize))
      spawnRookSquad(g)
    rook.nextSquad = g.tick + tuning.squadInterval
  }
  for (const u of g.units) {
    if (u.task !== 'bearer' || !(u.hp > 0)) continue
    if (u.stun > 0) { u.moving = false; continue }
    const site = sites.find(s => s.name === u.goal) ?? sites[0]
    if (!site) continue
    const d = Math.hypot(u.a - site.a, u.b - site.b)
    if (d > Math.max(0.8, flagRadius * 0.35)) {
      const speed = (tuning.squadSpeed ?? 0.105) * slowFactor(u)
      travel(g, u, [site.a, site.b], speed)
    } else {
      u.a = site.a + (u.a - site.a) * 0.85
      u.b = site.b + (u.b - site.b) * 0.85
      const i = cell(u.a, u.b, g.width)
      if (i != null) u.i = u.to = i
      u.moving = false
      const foes = (g.party ?? []).filter(h => h.type === 'ranger' && h.hp > 0 && !h.respawn)
      if (foes.length) {
        const foe = foes.reduce((best, h) =>
          Math.hypot(h.a - u.a, h.b - u.b) < Math.hypot(best.a - u.a, best.b - u.b) ? h : best)
        u.yaw = Math.atan2(foe.a - u.a, u.b - foe.b)
      }
    }
  }
}

// ---- Rifle posts: a held flag fires at opposing fighters, including Rook --
export function flagPostOwner(site) {
  if (!site || site.progress == null) return null
  if (site.progress >= flagCapture) return 0
  if (site.progress <= -flagCapture) return 1
  return null
}

function postShoot(g, site, owner, tuning, index) {
  const rook = g.rook
  if (!rook) return
  const tick = g.tick
  if ((rook.postReady?.[index] ?? 0) > tick) return
  const origin = { a: site.a, b: site.b, z: 1.05 }
  if (owner === 0) {
    const boss = bossOf(g)
    let target = null, targetPoint = null
    if (boss && boss.hp > 0) {
      const d = Math.hypot(boss.a - site.a, boss.b - site.b)
      if (d <= tuning.postRange) {
        const p = aimPoint(g, boss)
        if (hasLineOfSight(g, origin, p, boss)) {
          target = boss
          targetPoint = p
        }
      }
    }
    if (!target) {
      const foe = (g.units ?? []).filter(u => u !== boss && u.hp > 0 && !u.structure && (!u.team || u.team === 1))
        .map(u => {
          const [a, b] = position(u, g.width)
          const d = Math.hypot(a - site.a, b - site.b)
          return { u, a, b, d }
        })
        .filter(o => o.d <= tuning.postRange)
        .sort((a, b) => a.d - b.d)[0]
      if (foe) {
        const p = aimPoint(g, foe.u)
        if (hasLineOfSight(g, origin, p, foe.u)) { target = foe.u; targetPoint = p }
      }
    }
    if (!target) return
    damage(target, { attack: tuning.postDamage }, undefined, 'post', undefined)
    g.shots.push({
      from: [site.a, site.b], fromZ: origin.z,
      target: [targetPoint.a, targetPoint.b], targetZ: targetPoint.z,
      color: '#64ffe6', life: 4, arenaPost: true,
    })
    rook.postReady[index] = tick + tuning.postInterval
  } else if (owner === 1) {
    const pool = (g.party ?? []).filter(h => h && h.active !== false && !h.respawn && h.hp > 0 &&
      Number.isFinite(h.a) && Number.isFinite(h.b))
    let best = null, bestPoint = null, bestD = Infinity
    for (const h of pool) {
      const d = Math.hypot(h.a - site.a, h.b - site.b)
      if (d > tuning.postRange || d >= bestD) continue
      const p = aimPoint(g, h)
      if (!hasLineOfSight(g, origin, p, h)) continue
      best = h
      bestPoint = p
      bestD = d
    }
    if (!best) return
    hurtParty(g, best, Math.max(1, Math.round(tuning.postDamage * 0.85 * difficultyAttack(g))))
    g.shots.push({
      from: [site.a, site.b], fromZ: origin.z,
      target: [bestPoint.a, bestPoint.b], targetZ: bestPoint.z,
      color: '#ff526e', life: 4, arenaPost: true,
    })
    rook.postReady[index] = tick + tuning.postInterval
  }
}

export function resolveRookPosts(g) {
  if (!isRookArena(g) || !g.rook) return
  const tuning = rookTuning()
  const sites = g.light?.sites ?? []
  for (const [index, site] of sites.entries()) {
    const owner = flagPostOwner(site)
    if (owner === null) continue
    postShoot(g, site, owner, tuning, index)
  }
  const bothRed = sites.length > 1 && sites.every(s => flagPostOwner(s) === 1)
  if (bothRed && !g.rook.bothLost) {
    g.rook.bothLost = true
    pushNotice(g, { kind: 'breach', text: 'Both flags lost · Red rifle posts are firing', code: 'flagsLost' })
  } else if (!bothRed) g.rook.bothLost = false
}

// Clear the field the instant Rook falls: no cleanup wave, no lingering shots.
export function routRookArena(g) {
  if (!isRookArena(g)) return
  if (g.rook) {
    g.rook.defeated = true
    g.rook.phase = 3
    g.rook.act = null
    g.rook.recovery = null
    g.rook.bolts = []
    g.rook.nextMinion = 0
    g.rook.nextPack = 0
    g.rook.nextSquad = 0
  }
  g.units = []
  g.allies = []
  g.shots = []
  if (g.light) {
    g.light.shots = []
    g.light.grenades = []
    g.light.grenadeBursts = []
  }
}

export function rookBriefing(g) {
  if (!isRookArena(g)) return ROOK_BRIEFING
  const rook = g.rook
  if (!rook || rook.defeated || g.gates) return 'Rook is down. Both refuge roads are open.'
  if (g.phase !== 'play') return ROOK_BRIEFING
  const phase = rook.phase ?? 0
  if (rook.act?.kind === 'doubleSlam') return 'Double slam marked · wait for the second impact'
  if (rook.act?.kind === 'charge') return rook.act.doubleSlam ? 'Dodge the charge · double slam follows' : 'Dodge the charge · clear the landing circle'
  if (rook.recovery?.kind === 'breath') return 'Rook is catching his breath · strike now'
  if (rook.recovery?.kind === 'stuck') return 'Rook’s weapon is stuck · strike now'
  if (phase === 0) return 'Sidestep the cleave · leave the slam circle, then rush in'
  if (phase === 1) return 'Dodge the charge sideways · draw him toward rifle fire'
  return 'Slip through the fan · dodge the charge · wait for the second slam'
}
