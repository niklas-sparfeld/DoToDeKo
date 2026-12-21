import { hearths } from './light-models.js'
import { levelOf, rules, waves, waveSize, waveScale, difficultyStats, difficultyAttack, partyHealthScale } from './config.js'
import { cell, position, yardFlags } from './world.js'
import { radius, capture } from './camp-map.js'
import { station, halt } from './units.js'
import { slowFactor } from './combat.js'
import { pushNotice } from './notices.js'
import { refreshRaiderRoute, walkRoute } from './pathing.js'
import { isAct1 } from './act1.js'
import { isBuilderType } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import {
  ROOK_FLAGS, ROOK_ROAD, ROOK_CENTER, isRookArena, isLegacyBlind,
  setupRook, startRook, moveRookPatrols,
} from './rook.js'

export const flagBattle = g => ['yard', 'ferry', 'rook'].includes(g.light?.location)
export const yardTarget = l => l.sites.find(s => s.powered) ?? l.sites.find(s => s.progress > -capture)
export const poweredSignals = g =>
  g?.light?.location === 'yard' && Array.isArray(g.light.sites)
    ? g.light.sites.filter(s => s.powered).length : 0
export const waveStep = g => {
  const total = Math.max(1, waves(g).length)
  return Math.max(0, Math.floor(Number(g.wave) || 0)) % total
}
const LAMP_SHUTTERS = 3
// Eight Lamp House waves cycle the three physical shutters; the last wave
// finishes at the far shutter. Three-wave saves and older fixtures keep 0,1,2.
export function lampShutterForWave(wave, total = LAMP_SHUTTERS) {
  const w = Math.max(0, Math.floor(Number(wave) || 0))
  if (total > LAMP_SHUTTERS && w === total - 1) return LAMP_SHUTTERS - 1
  if (total > LAMP_SHUTTERS + 2 && w === total - 2) return LAMP_SHUTTERS - 2
  return w % LAMP_SHUTTERS
}
export const lampShutter = (g, wave = waveStep(g)) =>
  lampShutterForWave(wave, Math.max(1, waves(g).length))
// Legacy in-progress Blind End saves keep the three Snuffer pin rounds.
export function pinPhase(g, wave = waveStep(g)) {
  if (!isLegacyBlind(g)) return -1
  const total = Math.max(1, waves(g).length)
  const w = Math.max(0, Math.floor(Number(wave) || 0))
  const start = g.light?.pinStart ?? Math.max(0, total - 3)
  return w >= start && w < total ? w - start : -1
}
export function activeLightSite(g) {
  if (!g?.light) return null
  if (g.depth === 9) return g.light.sites[lampShutter(g)] ?? null
  if (isLegacyBlind(g)) {
    const pin = pinPhase(g)
    return pin >= 0 ? g.light.sites[pin] ?? null : null
  }
  return null
}
export function rimeBank(wave) {
  return wave >= 3 && wave % 2 ? 15 : 5
}
const site = (name, a, b) => ({ name, a, b })
const ring = (name, a, b) => ({ ...site(name, a, b), progress: 0, powered: false })
export { hearths }
const winch = () => site('Winch', 19, 8)
const yard = () => yardFlags.map(f => ring(f.name, f.a, f.b))

function road(points) {
  const tiles = []
  let [a, b] = points[0]
  for (const [x, y] of points) {
    while (a !== x || b !== y) {
      tiles.push(cell(a, b))
      a += Math.sign(x - a)
      b += Math.sign(y - b)
    }
  }
  return [...tiles, cell(a, b)]
}

export function setupLight(g, { preserveGold = false } = {}) {
  const d = g.mode === 'journey' ? g.frontier : g.depth
  if (!preserveGold && !isAct1(g)) g.gold = Math.max(60, g.gold)
  g.countdown = 0
  if (g.mode === 'journey') g.discovered = 4
  const l = g.light = { sites: [], location: ['rime', 'yard', 'ferry', 'lamp', 'rook'][d - 6], deaths: [] }
  function device(a, b, type) {
    if (!rules.towers[type]) return
    g.towers.push({ i: cell(a, b, g.width), type, level: Math.min(1, rules.towers[type].levels.length - 1), rangeBonus: 0, ready: g.tick, spent: 0, fixed: true })
  }
  if (d === 6) {
    g.savedLanes ??= {}
    g.savedLanes[d] = road([[0,10],[4,10],[4,6],[16,6],[16,10],[8,10],[8,14],[22,14],[22,10],[30,10]])
    l.sites = [winch()]
  }
  if (d === 7) {
    l.sites = yard()
    l.raisedKey = ''
    l.breach = false
  }
  if (d === 8) l.sites = [ring('Ferry', 15, 5)]
  if (d === 9) {
    l.sites = hearths.map((a, i) => site('Crank ' + (i + 1), a, 5))
    l.lighter = 28
  }
  if (d === 10) {
    g.hp = Math.max(3, g.hp)
    g.savedLanes ??= {}
    g.savedLanes[10] = ROOK_ROAD.slice()
    l.sites = ROOK_FLAGS.map(f => ring(f.name, f.a, f.b))
    setupRook(g)
    if (!preserveGold && !isAct1(g)) g.gold = Math.max(g.gold, rules.wave.act1Gold?.[9] ?? 220)
  }
}

// A winch, cannon or crank occupies its centre. Operators stand beside it.
export function siteApproach(g, paths, s) {
  for (const [a,b] of [[s.a,s.b], [s.a,s.b+1], [s.a,s.b-1], [s.a-1,s.b], [s.a+1,s.b]]) {
    if (paths[cell(a,b,g.width)] >= 0) return [a,b]
    if (s.progress != null && g.light.location !== 'ferry') break
  }
}

export function blockedSite(g, paths) {
  if (isGreatwood(g) || !g.light) return
  for (const s of g.light.sites)
    if (!siteApproach(g, paths, s)) return 'Keep ' + s.name + ' reachable'
  if (g.depth === 6 && [5,15].some(b => paths[cell(1,b,g.width)] < 0)) return 'Keep the officer shortcut open'
  if (isLegacyBlind(g) && [[1,5],[17,8]].some(([a,b]) => paths[cell(a,b,g.width)] < 0)) return 'Keep the patrol route open'
  if (isRookArena(g) && paths[cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width)] < 0) return 'Keep the arena open'
  for (const u of g.units) if (u.task && (paths[u.i] < 0 || paths[u.to] < 0)) return 'Keep the patrol route open'
}

// Rings and hearths only capture during an active wave. In planning the Lamp
// House lamplighter still walks to the next shutter and existing Halyards
// barricades stay in sync, but standing in a ring changes nothing.
export function captureLight(g) {
  if (isGreatwood(g)) return
  const l = g.light
  if (g.gates) return
  const active = activeLightSite(g)
  if (g.depth === 9) l.lighter = Math.max(hearths[lampShutter(g)], l.lighter - 0.1)
  if (g.phase === 'play') {
    for (const s of l.sites) {
      if (s.progress == null || l.pins && s !== active) continue
      const inside = u => u.hp > 0 && Math.hypot(u.a - s.a, u.b - s.b) <= radius
      const red = g.units.filter(u => u.task === 'bearer' && inside(u)).length
      const teal = g.party.filter(h => h.active && !h.respawn && (!flagBattle(g) || h.type === 'ranger') && inside(h)).length
      s.inside = [teal, red]
      const before = s.progress
      s.progress = Math.max(-capture, Math.min(capture, s.progress + Math.sign(teal - red)))
      s.powered = !red && s.progress === capture
      if (s.progress === capture && before < capture) pushNotice(g, { kind: 'flag', team: 0, flag: s.name })
      else if (s.progress === -capture && before > -capture) pushNotice(g, { kind: 'flag', team: 1, flag: s.name })
    }
  }
  if (g.depth === 7 && g.routeVersion) {
    const key = l.sites.filter(s => s.powered).map(s => s.name).join('')
    if (l.raisedKey !== key) syncYardRoute(g)
  }
  if (g.phase === 'play' && flagBattle(g) && !isRookArena(g) &&
      l.sites.every(s => s.progress === -capture)) {
    l.flagsLost = true
    g.phase = 'lost'
  }
}

// Rebuild the raider route when a Halyards barricade rises or falls, and put
// any raider caught on a newly closed tile back onto an open or breach path.
export function syncYardRoute(g, quiet = false) {
  if (g.depth !== 7 || !g.routeVersion || g.light?.location !== 'yard') return
  const wasBreach = !!g.light.breach
  const route = refreshRaiderRoute(g)
  g.light.raisedKey = g.light.sites.filter(s => s.powered).map(s => s.name).join('')
  if (!quiet && route.breach && !wasBreach)
    pushNotice(g, { kind: 'breach', text: 'Barricades sealed the road · Raiders are smashing towers' })
}

export function lightReady(g) {
  if (isGreatwood(g)) return
  if (g.gates) return 'Both refuge roads are open'
  if (isRookArena(g) && g.rook?.defeated) return 'Rook is down'
  if (g.depth === 9 && g.light.lighter > hearths[lampShutter(g)]) return 'Wait for the lamplighter'
}

export function startLight(g) {
  const l = g.light
  if (isRookArena(g)) {
    startRook(g)
    l.notice = ''
    return
  }
  if (g.depth === 7) {
    l.target = yardTarget(l)?.name
    syncYardRoute(g)
  }
  if (g.depth === 8) l.nextCreep = 0
  l.lift = 0
  l.open = false
  if (g.depth === 9) l.slips = l.braced = 0
  l.resolved = false
  l.clamp = 0
  l.notice = ''
}

function bonusRunner(g, a, b) {
  const i = cell(a, b, g.width)
  const hp = rules.wave.enemies.runner.hp * waveScale(g).healthScale
  const max = Math.ceil(hp / (g.depth === 6 ? 2 : 1))
  const attack = Math.max(1, Math.round((rules.wave.enemies.runner.attack ?? 1) * difficultyAttack(g)))
  g.units.push({ id: ++g.serial, i, to: g.next[i], p: 0, type: 'runner', hp: max, max, attack, unpaid: true })
}

export const winchTicks = 120
export const winchCrew = u => u.task === 'officer' || u.task === 'escort'

function patrol(g, task, target, a, b) {
  let base, attack
  if (g.depth === 6) {
    // Solo arrivals range from level 4 to the frontier target of 12.
    // The runner multiplier may still be locked to a builder-only roster.
    const heroes = g.party.filter(h => h.active && h.type >= 0)
    const party = heroes.length ? heroes : Object.values(g.heroProgress ?? {})
    const level = Math.min(12, Math.max(4, ...party.map(levelOf)))
    const escort = task === 'escort'
    base = escort ? 30 + 4*level : 85 + 15*level + 145*Math.max(0, heroes.length - 1)
    attack = escort ? 2 + level : 10 + 2*level
  } else base = (task === 'officer' ? 65 : 42) * partyHealthScale(g)
  const max = Math.max(1, Math.round(base * (difficultyStats(g).health ?? 1)))
  const scaledAttack = Math.max(1, Math.round((attack ?? rules.wave.enemies.guard.attack ?? 1) * difficultyAttack(g)))
  // The striped canopy turns aside blows until the officer lowers it at the winch.
  g.units.push({ ...station(cell(a, b, g.width), g.width), type: 'guard', id: ++g.serial,
    hp: max, max, task, goal: target.name, unpaid: !!g.light.repeat || task === 'escort', lift: 0,
    ...(task === 'officer' || task === 'escort' ? { warded: true } : {}),
    attack: scaledAttack })
}

export function movePatrols(g, travel) {
  if (isRookArena(g)) {
    moveRookPatrols(g, travel)
    return
  }
  const l = g.light, t = g.tick - g.waveStart, w = waveStep(g)
  if (g.depth === 6 && g.wave && [0, 16, 32].includes(t))
    patrol(g, t ? 'escort' : 'officer', l.sites[0], 1, rimeBank(w))
  if (g.depth === 7 && t === 160) {
    const target = l.sites.find(s => s.name === l.target) ?? yardTarget(l)
    if (target) patrol(g, 'bearer', target, 0, 10)
  }
  if (isLegacyBlind(g)) {
    const pin = pinPhase(g)
    if (pin > 0 && !t) patrol(g, 'bearer', l.sites[pin], 1, 5)
    if (pin === 2 && t === 200) patrol(g, 'officer', l.sites[3], 17, 8)
  }
  if (g.depth === 8) {
    const interval = rules.wave.lane.interval
    if (t >= 3 * interval - 100 && (t + 100 - interval) % (2 * interval) === 0)
      patrol(g, 'bearer', l.sites[0], 2, 5)
  }
  const officer = g.depth === 6 && g.units.find(u => u.task === 'officer')
  let guardDelay = 10
  for (const u of g.units) {
    // The guards follow the same path a few paces apart, then cover the lift.
    if (u.task === 'escort' && !officer?.warded) {
      if (u.warded) u.bite = g.tick + guardDelay
      guardDelay += 6
      u.warded = false
      u.leave = !officer || officer.hp <= 0 || officer.leave
      halt(u)
      continue
    }
    if (!u.task || u.task === 'pin') continue
    const s = l.sites.find(s => s.name === u.goal)
    if (u.stun > 0) { u.lift = 0; u.moving = false; continue }
    const point = siteApproach(g, walkRoute(g), s)
    if (!point) continue
    if (Math.hypot(point[0] - u.a, point[1] - u.b) > 0.1 && Math.hypot(s.a-u.a,s.b-u.b) > 0.1) {
      travel(g, u, point, 0.085 * slowFactor(u))
    } else {
      halt(u)
      if (u.task === 'escort') continue
      if (u.task === 'officer') {
        if (g.depth === 6 && u.warded) u.bite = g.tick + 5
        u.warded = false
      }
      if (u.task === 'bearer') u.leave = s.progress === -capture
      else if (++u.lift >= winchTicks) {
        for (let n = 0; n < (l.pins ? 4 : 6); n++) {
          bonusRunner(g, l.pins ? 19 : 22, 10)
          g.units.at(-1).pause = n * 6
        }
        u.leave = true
        l.notice = 'Bypass open'
      }
    }
  }
  g.units = g.units.filter(u => !u.leave)
}

export const shutterGoal = shutter => 5 + shutter
export function crankHeld(g) {
  const s = activeLightSite(g)
  if (!s) return false
  return g.party.some(h => h.active && !h.respawn && !isBuilderType(h.type) && Math.hypot(h.a - s.a, h.b - s.b) <= radius)
}

// Sample only after movement, damage and capture have all settled.
// Forced shutters and failed pin timers are objective penalties. They
// deduct hearts directly, with no projectile or cover check.
export function resolveLight(g) {
  if (isRookArena(g)) return
  const l = g.light, t = g.tick - g.waveStart, w = waveStep(g)
  if (g.depth === 6 && !g.units.some(u => u.task === 'officer'))
    g.units = g.units.filter(u => u.task !== 'escort')
  if (g.depth === 9) {
    // Older mid-wave saves used a timed lift. Keep any already-open shutter.
    l.slips ??= 0
    l.braced ??= 0
    const shutter = lampShutter(g)
    const held = crankHeld(g)
    g.units = g.units.filter(u => {
      if (position(u, g.width)[0] < hearths[shutter]) return true
      if (held && l.braced < 2) l.braced++
      else l.slips++
      return false
    })
    const goal = shutterGoal(shutter)
    l.lift = Math.min(goal, g.spawned - g.units.length - l.slips)
    if (l.lift === goal) l.open = true
    if (!l.open && g.spawned === waveSize(g) && !g.units.length) {
      g.hp = Math.max(0, g.hp - 1)
      l.open = true
      l.notice = 'Forced shutter · −1 heart'
    }
    return
  }
  const pin = isLegacyBlind(g) ? pinPhase(g) : -1
  if (isLegacyBlind(g) && pin < 0) return
  if (!l.pins || l.resolved || t < 400) return
  if (t === 400 && l.sites[pin].powered) {
    l.clamp = g.tick + 200
    g.units.push({ ...station(cell(hearths[pin], 6, g.width), g.width), task: 'pin',
      type: 'guard', id: ++g.serial, max: 3, hp: l.pins[pin], unpaid: true })
  }
  if (g.tick < l.clamp && l.pins[pin]) return
  l.resolved = true
  l.repeat = !!l.pins[pin]
  if (l.repeat) { g.hp = Math.max(0, g.hp - 1); l.notice = 'Pin held · −1 heart' }
  g.units = g.units.filter(u => !u.task)
}
