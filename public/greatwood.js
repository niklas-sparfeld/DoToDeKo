import { forestTuning } from './forest-tuning.js'
import { forestColumn, forestRow, rebalancedForest } from './forest-layout.js'
import { forestDepth } from './world.js'
import { rules, buffTotal, heroStats, enemy, waveScale, difficultyAttack, currentWave, waves, waveSize } from './config.js'
import {
  x, y, position, mapAt, treeAt, boardHeight, boardTiles, greatwoodKeepTile, greatwoodEntryTile,
  forestX, fieldCell, worldCell, sectorEnd, isGreatwood, GREATWOOD_WIDTH,
  GREATWOOD_ENTRIES, GREATWOOD_RINGS, GREATWOOD_KEEP, greatwoodLocal,
} from './world.js'
import { radius, capture, surface, rifleRadius } from './camp-map.js'
import { pushNotice } from './notices.js'
import { routeFor, walkRoute, closestGround, stepLength, raiderRouteFor } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import { station, halt, clearOrders, clearBuffs, clearStatus } from './units.js'
import { slowFactor } from './combat.js'
import { mixedFightersForCapture } from './rifle-fillers.js'
import { clearRangerPurchases } from './rifle-skills.js'
import { isBuilderType } from './builders.js'
import { clearBuilderCombat } from './builder-health.js'
import {
  blankGreatwoodMask, greatwoodOpeningMask, setGreatwoodMaskBits, greatwoodSlotTotal,
  GREATWOOD_MIDPOINT, GREATWOOD_SUPPLIES, GREATWOOD_SIEGE, GREATWOOD_VERSION,
} from './greatwood-map.js'

export { isGreatwood }

export const greatwoodTuning = g => forestTuning(g, 'greatwood')
export const greatwoodWaves = waves

export function newGreatwoodState(g, { completed = false } = {}) {
  const tuning = greatwoodTuning(g)
  const supplies = Object.fromEntries(GREATWOOD_SUPPLIES.map(site => [site.id, false]))
  const supplyProgress = Object.fromEntries(GREATWOOD_SUPPLIES.map(site => [site.id, 0]))
  const explored = rebalancedForest(g) ? blankGreatwoodMask() : greatwoodOpeningMask(Number.isInteger(g?.seed) ? g.seed : 0)
  return {
    version: GREATWOOD_VERSION,
    completed: !!completed,
    secured: false,
    explored,
    sight: explored,
    rings: GREATWOOD_RINGS.map(ring => ({
      id: ring.id, band: ring.band, name: ring.name, a: forestColumn(g, ring.a) + forestX(g), b: forestRow(g, ring.b),
      entry: ring.entry, progress: 0, powered: false, inside: [0, 0],
    })),
    waves: tuning.waves ? structuredClone(tuning.waves) : [],
    schedule: [],
    waveStarted: false,
    cleanupAt: 0,
    worldPlayTicks: 0,
    deaths: {},
    spawnPreference: {},
    rifle: { time: 0, shots: [], deaths: [], nextRifleId: 1, grenades: [], grenadeBursts: [] },
    tuning: {
      respawn: tuning.respawn ?? rules.wave.respawn,
      slots: tuning.slots ?? 100,
      gold: tuning.gold ?? 380,
      heroDamageScale: tuning.heroDamageScale ?? 0.25,
      deathDelay: tuning.deathDelay ?? 20,
      deathTimeDivisor: tuning.deathTimeDivisor ?? 5,
      supplyBonus: tuning.supplyBonus ?? 4,
      supplyTicks: tuning.supplyTicks ?? 100,
      openingOpponents: tuning.openingOpponents ?? 0,
      openingHoldTicks: tuning.openingHoldTicks ?? 160,
      revealTicks: tuning.revealTicks ?? 120,
      reinforcementInterval: tuning.reinforcementInterval ?? 300,
      siegeWave: tuning.siegeWave ?? 21,
      tailTicks: tuning.tailTicks ?? 200,
      siegeTailTicks: tuning.siegeTailTicks ?? tuning.tailTicks ?? 200,
      windowTicks: tuning.windowTicks ?? 200,
      reopenWindowTicks: tuning.reopenWindowTicks ?? 0,
      reopenGold: tuning.reopenGold ?? 0,
      regroupGold: tuning.regroupGold ?? 0,
      fieldHealth: tuning.fieldHealth ?? 1,
      windows: Array.isArray(tuning.windows) ? [...tuning.windows] : [8, 14, 20],
      siegeTowerHp: tuning.siegeTowerHp ?? 220,
      siegeTowerAttack: tuning.siegeTowerAttack ?? 20,
      siegeTowerRange: tuning.siegeTowerRange ?? 5.5,
      siegeTowerDelay: tuning.siegeTowerDelay ?? 24,
      siegeNexusHp: tuning.siegeNexusHp ?? 650,
      cycleRewardCap: tuning.cycleRewardCap ?? 210,
    },
    phase: 'opening',
    holdTicks: 0,
    holdBanked: false,
    openingRifleman: null,
    openingIntercept: false,
    openingStarted: false,
    openingCleared: 0,
    openingBearersTotal: 0,
    openingBearersDefeated: 0,
    openingReinforcing: false,
    reinforcementAt: 0,
    reinforcementCount: 0,
    revealTicks: 0,
    revealDone: false,
    supplies,
    supplyProgress,
    siege: {
      active: false, wave: tuning.siegeWave ?? 21, towersDown: 0,
      shielded: true, warned: false, started: false, foundations: false,
    },
    cycle: 0,
    cycleEarned: 0,
    waveEndsAt: 0,
    tailAt: 0,
    tailPreview: false,
    windowTicks: 0,
    windowWave: 0,
  }
}

export const greatwoodPhase = g => g?.greatwood?.phase ?? 'field'
export const greatwoodSlotCap = g => greatwoodSlotTotal(g)

// Visibility lives in its own leaf module so explore.js can refresh it too.
import { greatwoodExplored, greatwoodVisible, updateGreatwoodVision } from './greatwood-vision.js'
export { greatwoodExplored, greatwoodVisible, updateGreatwoodVision }

// ---------- rings / capture ----------

export const greatwoodRingAt = (g, ringId) =>
  g?.greatwood?.rings?.find(ring => ring.id === ringId || ring.name === ringId)

export function ringFriendlyOwned(ring) {
  return ring?.progress === capture && (ring.inside?.[1] ?? 0) === 0
}

export function ringKnown(g, ring) {
  return greatwoodExplored(g, ring.b * g.width + ring.a)
}

export function captureGreatwood(g) {
  if (!isGreatwood(g) || !g.greatwood) return false
  const rings = g.greatwood.rings ?? []
  if (g.phase !== 'play') return false
  // The clearing fight is retired once its reveal begins; lane outings never
  // reopen the flag capture.
  if (greatwoodPhase(g) !== 'opening') return false
  for (const ring of rings) {
    const teal = mixedFightersForCapture(g, ring, 0)
    const red = mixedFightersForCapture(g, ring, 1)
    ring.inside = [teal, red]
    const before = ring.progress
    ring.progress = Math.max(-capture, Math.min(capture, ring.progress + Math.sign(teal - red)))
    ring.powered = !red && ring.progress === capture
    if (ring.progress === capture && before < capture)
      pushNotice(g, { kind: 'flag', team: 0, flag: ring.name })
    else if (ring.progress === -capture && before > -capture)
      pushNotice(g, { kind: 'flag', team: 1, flag: ring.name })
  }
  // A bearer leaves as soon as its ring turns fully red.
  g.units = (g.units ?? []).filter(u => {
    if (u.task !== 'bearer') return true
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    return ring && ring.progress !== -capture
  })
  return rings.length > 0 && rings.every(ring => ring.progress === -capture)
}

export function allRingsLost(g) {
  const rings = g?.greatwood?.rings ?? []
  return rings.length > 0 && rings.every(ring => ring.progress === -capture)
}

export function allRingsTeal(g) {
  const rings = g?.greatwood?.rings ?? []
  return rings.length > 0 && rings.every(ring => ring.progress === capture)
}

// ---------- waves / spawning ----------

function pathSteps(next, start, goal, width, maxSteps = 20000) {
  if (!Array.isArray(next) || next[start] < 0) return Infinity
  let at = start, steps = 0, prev = start
  for (let n = 0; n < maxSteps; n++) {
    if (at === goal) return steps
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) return Infinity
    steps += stepLength(at, to, width)
    prev = at
    at = to
  }
  return Infinity
}

function greatwoodStageTile(g, band, row) {
  const map = mapAt(g, 0)
  const tiles = map.pathTiles?.[band] ?? []
  let best = null, bestD = Infinity
  for (const tile of tiles) {
    const d = Math.abs(y(tile, g.width) - row)
    if (d < bestD) { bestD = d; best = tile }
  }
  return best
}

function greatwoodBandAt(g, i) {
  const col = x(i, g.width) - forestX(g)
  if (col >= forestColumn(g, 40)) return 'north'
  if (col <= forestColumn(g, 18)) return 'south'
  return 'centre'
}

function openingWave(g) {
  return greatwoodPhase(g) === 'opening' && g.wave < 2
}

function greatwoodColumnDelays(g, groups, entries) {
  // Sync the lead units on the unbuilt roads. Player mazes can delay one
  // road further without causing the game to move its spawns forward.
  const goal = sectorEnd(g)
  const { next } = raiderRouteFor(g, [], goal)
  const arrivals = groups.map(group => {
    const entry = entries.get(group.band)
    const speed = rules.wave.enemies[group.pattern?.[0]]?.speed ?? 0.075
    return pathSteps(next, greatwoodEntryTile(g, entry), goal, g.width) / speed
  })
  const last = Math.max(...arrivals)
  return Number.isFinite(last) ? arrivals.map(tick => Math.round(last - tick)) : []
}

function scheduleWave(g, wave) {
  const width = g.width
  const baseTick = g.tick
  const interval = Math.max(1, Math.round(wave.interval ?? 20))
  const growth = wave.growth ?? 0
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  const entriesById = new Map(GREATWOOD_ENTRIES.map(entry => [entry.id, entry]))
  const schedule = []
  let maxBearerArrival = 0
  let order = 0
  const groups = Array.isArray(wave.groups) && wave.groups.length
    ? wave.groups
    : [{ band: 'north', pattern: wave.pattern ?? ['raider'], repeats: wave.repeats ?? 1 }]
  const opening = openingWave(g)
  const delays = wave.alignArrivals ? greatwoodColumnDelays(g, groups, entriesById) : []
  for (const [index, group] of groups.entries()) {
    const entryDef = entriesById.get(group.band ?? group.entry ?? 'north') ?? GREATWOOD_ENTRIES[0]
    const entry = { ...entryDef }
    const entryTile = opening ? mid : greatwoodEntryTile(g, entry)
    const pattern = group.pattern ?? ['raider']
    const repeats = group.repeats ?? 1
    const delay = delays[index] ?? Math.max(0, Math.round(group.delay ?? 0))
    const stageCol = Number.isFinite(wave.stage) ? forestRow(g, wave.stage) : null
    const count = pattern.length * repeats
    for (let n = 0; n < count; n++) {
      const spawn = {
        at: baseTick + delay + n * interval,
        type: pattern[n % pattern.length],
        entryId: entry.id,
        band: entry.band,
        role: 'column',
        ...(group.immune && n % pattern.length === 0 ? { immune: group.immune } : {}),
        cycle: Math.floor(n / pattern.length),
        growth,
        order: order++,
      }
      if (opening) spawn.spawnI = mid
      else if (stageCol != null && n === 0) {
        let row = stageCol
        for (const tower of g.towers ?? []) {
          if (tower.fixed) continue
          if (greatwoodBandAt(g, tower.i) !== entry.band) continue
          const towerRow = Math.floor(tower.i / g.width)
          if (towerRow < row) row = Math.min(row, towerRow - 4)
        }
        const tile = greatwoodStageTile(g, entry.band, Math.max(entry.b, row))
        if (tile != null) spawn.spawnI = tile
      }
      schedule.push(spawn)
    }
    const firstStats = rules.wave.enemies[pattern[0]] ?? rules.wave.enemies.raider ?? { speed: 0.075 }
    const columnSteps = pathSteps(g.next, entryTile, sectorEnd(g), width)
    const columnTicks = Number.isFinite(columnSteps)
      ? columnSteps / Math.max(0.02, firstStats.speed ?? 0.075) : 900
    const bearers = group.bearers ?? []
    for (const bearerDef of bearers) {
      const type = typeof bearerDef === 'string' ? 'guard' : (bearerDef.type ?? 'guard')
      const ringId = typeof bearerDef === 'string' ? bearerDef : (bearerDef.ring ?? entry.id)
      const ring = greatwoodRingAt(g, ringId) ?? greatwoodRingAt(g, entry.band)
      if (!ring) continue
      const ringTile = ring.b * width + ring.a
      const route = routeFor(g, g.towers, ringTile, true, { ignoreFog: true })
      const bearerSteps = pathSteps(route, entryTile, ringTile, width)
      const bearerSpeed = 0.085
      const bearerTicks = Number.isFinite(bearerSteps)
        ? bearerSteps / bearerSpeed
        : Math.hypot(ring.a - forestX(g) - forestColumn(g, entry.a), ring.b - forestRow(g, entry.b)) / bearerSpeed
      const target = delay + Math.round(columnTicks * (bearerDef.lead ?? 0.55))
      const offset = Math.max(delay, Math.round(target - bearerTicks))
      const at = baseTick + offset
      const spawn = {
        at,
        type,
        entryId: entry.id,
        band: entry.band,
        role: 'bearer',
        ring: ring.id,
        cycle: 0,
        growth,
        designated: opening,
        arrivalAt: at + Math.ceil(bearerTicks),
        order: order++,
      }
      if (opening) spawn.spawnI = mid
      schedule.push(spawn)
      maxBearerArrival = Math.max(maxBearerArrival, at + Math.ceil(bearerTicks))
    }
  }
  schedule.sort((a, b) => a.at - b.at || a.order - b.order)
  return { schedule, maxBearerArrival }
}

// Read-only schedule preview for balance fixtures and entry summaries.
export function greatwoodWaveSchedule(g, wave = currentWave(g)) {
  return scheduleWave(g, wave)
}

export function prepareGreatwoodWave(g) {
  if (!isGreatwood(g)) return
  const wave = currentWave(g)
  const { schedule, maxBearerArrival } = scheduleWave(g, wave)
  g.greatwood.schedule = schedule
  g.greatwood.lastBearerArrival = maxBearerArrival
  g.greatwood.cleanupAt = 0
  g.greatwood.waveStarted = true
  g.spawned = 0
  {
    const tuning = g.greatwood.tuning
    const inSiege = g.wave >= (tuning.siegeWave ?? 21) - 1
    const tail = (inSiege ? tuning.siegeTailTicks : null) ?? tuning.tailTicks ?? 200
    const last = schedule.reduce((max, spawn) => Math.max(max, spawn.at), g.tick)
    g.greatwood.waveEndsAt = last + tail
    g.greatwood.tailAt = last
    g.greatwood.tailPreview = false
    if (g.wave < 2 && greatwoodPhase(g) === 'opening') {
      if (!g.greatwood.openingStarted) startGreatwoodOpening(g)
      for (const spawn of schedule) {
        if (spawn.role !== 'bearer' || spawn.reinforcement) continue
        const ring = greatwoodRingAt(g, spawn.ring ?? spawn.band)
        pushNotice(g, { kind: 'banner', team: 1, ring: ring?.name ?? spawn.ring,
          text: 'Red banner toward ' + (ring?.name ?? spawn.ring),
          code: 'redBanner', params: { ring: ring?.name ?? spawn.ring } })
      }
    }
    if (g.wave === (g.greatwood.tuning?.siegeWave ?? 21) - 3 && !g.greatwood.siege.warned) {
      g.greatwood.siege.warned = true
      pushNotice(g, { kind: 'breach', text: 'Scouts report an enemy siege at wave ' + (g.wave + 3), code: 'siegeWarning', params: { wave: g.wave + 3 } })
    }
    if (g.wave === (g.greatwood.tuning?.siegeWave ?? 21) - 1) raiseGreatwoodSiege(g)
    if (g.wave >= waves(g).length) {
      const cycle = Math.floor((g.wave - waves(g).length) / 3) + 1
      if (cycle !== g.greatwood.cycle) {
        g.greatwood.cycle = cycle
        g.greatwood.cycleEarned = 0
        pushNotice(g, { kind: 'breach', text: 'Cycle ' + cycle + ' · Raiding columns grow stronger', code: 'cycleStronger', params: { cycle } })
      }
    }
  }
}

function spawnGreatwoodUnit(g, spawn) {
  const width = g.width
  const wave = currentWave(g)
  const stats = rules.wave.enemies[spawn.type] ?? rules.wave.enemies.raider
  const entry = GREATWOOD_ENTRIES.find(item => item.id === spawn.entryId) ?? GREATWOOD_ENTRIES[0]
  const i = Number.isInteger(spawn.spawnI) ? spawn.spawnI : greatwoodEntryTile(g, entry)
  const scaling = waveScale(g, wave)
  const hp = (stats.hp ?? 100) + (spawn.cycle ?? 0) * (spawn.growth ?? wave.growth ?? 0)
  const pressure = g.wave >= 6 && g.difficulty !== 'easy' ? g.greatwood.tuning.fieldHealth ?? 1 : 1
  const max = Math.max(1, Math.round(hp * scaling.healthScale * pressure))
  const attack = Math.max(1, Math.round((stats.attack ?? 1) * scaling.areaScale * difficultyAttack(g)))
  const step = g.next[i] >= 0 ? g.next[i] : i
  const unit = {
    id: ++g.serial,
    type: spawn.type,
    i,
    to: step,
    p: 0,
    hp: max,
    max,
    attack,
    spawnedAt: g.tick,
  }
  if (spawn.immune) unit.immune = spawn.immune
  if (spawn.unpaid) unit.unpaid = true
  if (spawn.reinforcement) unit.reinforcement = true
  if (spawn.designated) unit.designated = true
  if (g.wave >= waves(g).length)
    unit.cycle = g.greatwood?.cycle ?? 1
  if (spawn.role === 'bearer') {
    if (spawn.reinforcementBearer) unit.reinforcementBearer = true
    const ring = greatwoodRingAt(g, spawn.ring ?? spawn.band)
    unit.task = 'bearer'
    unit.ring = ring?.id ?? spawn.ring
    unit.goal = ring?.name ?? spawn.ring
    Object.assign(unit, station(i, width), { team: 1, z: 0, yaw: Math.PI / 2 })
    unit.arrivalAt = spawn.arrivalAt ?? g.tick
    unit.strikeRing = ring?.id ?? spawn.ring
  }
  g.units.push(unit)
  g.spawned++
}

export function spawnScheduledGreatwood(g) {
  if (!isGreatwood(g) || g.phase !== 'play' || !g.greatwood) return
  const schedule = g.greatwood.schedule ?? []
  while (schedule.length && schedule[0].at <= g.tick) {
    const spawn = schedule.shift()
    spawnGreatwoodUnit(g, spawn)
  }
}

// Bearers walk the walkable ring approach without fog blocking their movement.
export function moveGreatwoodPatrols(g) {
  if (!isGreatwood(g) || g.phase !== 'play' || !g.greatwood) return
  for (const u of g.units) {
    if (u.task !== 'bearer') continue
    if (!(u.hp > 0)) continue
    if (u.stun > 0) { u.moving = false; continue }
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    if (!ring) { u.leave = true; continue }
    if (ring.progress === -capture) { u.leave = true; continue }
    if (!Number.isFinite(u.a) || !Number.isFinite(u.b)) Object.assign(u, station(u.i, g.width), { a: x(u.i, g.width), b: y(u.i, g.width), hp: u.hp, max: u.max })
    const ringTile = ring.b * g.width + ring.a
    const paths = walkRoute(g, ringTile, g.towers, true)
    if (paths[u.i] < 0) {
      const [na, nb] = closestGround(paths, u, u.a, u.b, g)
      u.a = na; u.b = nb
      u.i = u.to = fieldCell(na, nb, g.width, forestDepth(g))
    }
    if (Math.hypot(ring.a - u.a, ring.b - u.b) <= 0.12) {
      u.a = ring.a; u.b = ring.b
      u.i = u.to = ringTile
      u.moving = false
      u.facing = Math.PI
      u.arrived = g.tick
      continue
    }
    let target = paths[u.i]
    let point = null
    if (target >= 0 && target !== u.i) {
      if (target === ringTile) point = [ring.a, ring.b]
      else point = [x(target, g.width), y(target, g.width)]
    } else {
      point = [ring.a, ring.b]
    }
    const dx = point[0] - u.a, dy = point[1] - u.b
    const d = Math.hypot(dx, dy)
    if (!(d > 1e-6)) continue
    const speed = 0.085 * slowFactor(u)
    const distance = Math.min(d, speed)
    const na = u.a + dx / d * distance
    const nb = u.b + dy / d * distance
    slide(g, paths, u, na, nb)
    u.i = fieldCell(u.a, u.b, g.width, forestDepth(g)) ?? u.i
    const ahead = paths[u.i] >= 0 ? paths[u.i] : u.to
    u.to = Number.isInteger(ahead) && ahead >= 0 && ahead !== u.i ? ahead : u.i
    u.facing = Math.atan2(dx, dy)
    u.moving = true
  }
  g.units = g.units.filter(u => !u.leave)
}

// ---------- opening, reveal, supplies and siege (version 2) ----------

export function greatwoodInterceptActive(g) {
  const gw = g?.greatwood
  if (!gw) return false
  if (gw.openingIntercept || gw.openingRifleman === false) return true
  return !(g.party ?? []).some(h => h.type === 'ranger')
}

function openingBearerTotal(g) {
  const list = waves(g).slice(0, 2)
  let total = 0
  for (const wave of list)
    for (const group of wave?.groups ?? [])
      total += Array.isArray(group.bearers) ? group.bearers.length : 0
  return total
}

export function startGreatwoodOpening(g) {
  const gw = g?.greatwood
  if (!gw || gw.openingStarted) return
  gw.openingStarted = true
  gw.openingRifleman = (g.party ?? []).some(h => h.type === 'ranger')
  gw.openingIntercept = !gw.openingRifleman
  gw.openingBearersTotal = openingBearerTotal(g)
  gw.openingBearersDefeated = 0
  gw.holdTicks = 0
  gw.holdBanked = false
  if (gw.openingIntercept)
    pushNotice(g, { kind: 'bonus', text: 'No Rifleman deployed · Defeat both banner bearers and keep two rings clear for 8s', code: 'noRifleman' })
}

function scheduleOpeningReinforcement(g) {
  const gw = g.greatwood
  const interval = gw.tuning?.reinforcementInterval ?? 300
  gw.reinforcementAt = g.tick + interval
  gw.reinforcementCount = (gw.reinforcementCount ?? 0) + 1
  const width = g.width
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  const rings = gw.rings ?? []
  // A bearer targeting an already red flag would immediately despawn.
  const ring = rings.filter(r => r.progress > -capture)
    .sort((a, b) => a.progress - b.progress)[0]
  const list = []
  let order = 100000 + g.tick
  for (const type of ['raider', 'runner']) {
    list.push({
      at: g.tick, type, entryId: 'centre', band: 'centre', role: 'column', cycle: 0, growth: 0,
      spawnI: mid, reinforcement: true, unpaid: true, designated: false, order: order++,
    })
  }
  if (ring) {
    list.push({
      at: g.tick, type: 'guard', entryId: 'centre', band: 'centre', role: 'bearer',
      ring: ring.id, cycle: 0, growth: 0, spawnI: mid, reinforcement: true,
      reinforcementBearer: true, unpaid: true, designated: false, arrivalAt: g.tick + 220, order: order++,
    })
  }
  gw.schedule = [...(gw.schedule ?? []), ...list].sort((a, b) => a.at - b.at || a.order - b.order)
  pushNotice(g, { kind: 'banner', team: 1, ring: ring?.name ?? 'A', text: 'Red banner toward ' + (ring?.name ?? 'A'), code: 'redBanner', params: { ring: ring?.name ?? 'A' } })
  spawnScheduledGreatwood(g)
}

export function tickGreatwoodTail(g) {
  const gw = g?.greatwood
  if (!gw || greatwoodPhase(g) !== 'field' || g.phase !== 'play') return
  if (gw.tailPreview || g.tick < (gw.tailAt ?? Infinity)) return
  gw.tailPreview = true
  const next = currentWave({ ...g, wave: g.wave + 1 })
  const bands = [...new Set((next?.groups ?? []).map(group => group.band))]
  const names = { north: 'North', centre: 'Centre', south: 'South' }
  const directions = bands.map(band => names[band] ?? band).join(' + ')
  const text = bands.length
    ? 'Next column: ' + directions + ' · Use the lighter tail'
    : 'Use the lighter tail before the next column'
  pushNotice(g, { kind: 'breach', text,
    code: bands.length ? 'nextColumn' : 'lighterTail',
    params: bands.length ? { directions } : {} })
}

export function greatwoodOpeningStatus(g) {
  const gw = g?.greatwood
  if (!gw) return null
  const target = gw.tuning?.openingHoldTicks ?? rules.wave.greatwood?.openingHoldTicks ?? 160
  const intercept = greatwoodInterceptActive(g)
  const rings = gw.rings ?? []
  const held = intercept
    ? rings.filter(r => r.progress > -capture).length
    : rings.filter(r => r.progress === capture && !(r.inside?.[1] > 0)).length
  const bearersLeft = Math.max(0, (gw.openingBearersTotal ?? 0) - (gw.openingBearersDefeated ?? 0))
  return {
    intercept, held, holdTicks: gw.holdTicks ?? 0, target,
    banked: !!gw.holdBanked, bearersLeft, bearersTotal: gw.openingBearersTotal ?? 0,
    ready: intercept ? bearersLeft === 0 && held >= 2 : held >= 2,
  }
}

export function tickGreatwoodOpening(g) {
  const gw = g?.greatwood
  if (!gw || greatwoodPhase(g) !== 'opening' || !gw.openingStarted) return
  if (gw.openingRifleman && !(g.party ?? []).some(h => h.type === 'ranger'))
    gw.openingIntercept = true
  const status = greatwoodOpeningStatus(g)
  if (gw.holdBanked) gw.holdTicks = status.target
  else if (status.ready) gw.holdTicks = Math.min(status.target, (gw.holdTicks ?? 0) + 1)
  else gw.holdTicks = 0
  if (gw.holdTicks >= status.target && !gw.holdBanked) {
    gw.holdBanked = true
    pushNotice(g, { kind: 'bonus', text: 'The clearing is held · Two rings banked', code: 'clearingHeld' })
  }
  if (gw.openingReinforcing && !gw.holdBanked && g.tick >= (gw.reinforcementAt ?? 0))
    scheduleOpeningReinforcement(g)
}

export function greatwoodBearerDefeated(g, u) {
  const gw = g?.greatwood
  if (!gw || greatwoodPhase(g) !== 'opening' || !u) return
  // Only kills count. A reinforcement can replace a missed designated bearer.
  if ((u.designated || u.reinforcementBearer) && !u.designatedCounted) {
    u.designatedCounted = true
    gw.openingBearersDefeated = Math.min(gw.openingBearersTotal ?? 0, (gw.openingBearersDefeated ?? 0) + 1)
  }
  if (u.reinforcementBearer && greatwoodInterceptActive(g)) {
    const red = (gw.rings ?? []).filter(r => r.progress === -capture)
    if (red.length >= 2) {
      const ring = red[0]
      ring.progress = 0
      ring.powered = false
      ring.inside = [0, 0]
      pushNotice(g, { kind: 'bonus', text: ring.name + ' neutralized · A red ring is recoverable', code: 'ringNeutralized', params: { ring: ring.name } })
    }
  }
}

export function beginGreatwoodReveal(g) {
  const gw = g?.greatwood
  if (!gw) return
  // Reveal the roads and inner construction sites permanently without
  // exposing the deeper cross-trail supply sites.
  const map = mapAt(g, 0)
  const tiles = Object.values(map.pathTiles).flat()
  for (const { kind, cx, cy, rx, ry } of map.glades) {
    if (kind !== 'inner') continue
    for (let b = Math.ceil(cy - ry); b <= cy + ry; b++)
      for (let a = Math.ceil(cx - rx); a <= cx + rx; a++)
        if (((a - cx) / rx) ** 2 + ((b - cy) / ry) ** 2 <= 1) tiles.push(b * g.width + a)
  }
  gw.explored = setGreatwoodMaskBits(gw.explored, tiles.map(tile => greatwoodLocal(g, tile)))
  gw.phase = 'reveal'
  gw.revealTicks = gw.tuning?.revealTicks ?? rules.wave.greatwood?.revealTicks ?? 120
  gw.revealDone = false
  gw.openingReinforcing = false
  gw.schedule = []
  gw.holdTicks = gw.tuning?.openingHoldTicks ?? 160
  // The opening flag fight is over: clear encounter purchases and filler squads.
  clearRangerPurchases(g)
  g.wave = 2
  g.phase = 'plan'
  g.countdown = 0
  g.spawned = 0
  g.units = []
  g.shots = []
  g.epoch = (g.epoch ?? 0) + 1
  for (const h of g.party ?? []) {
    if (!isBuilderType(h.type)) clearOrders(h)
    h.ready = g.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  if (gw.rings) for (const ring of gw.rings) { ring.inside = [0, 0]; if (ring.progress === capture) ring.powered = true }
  pushNotice(g, { kind: 'bonus', text: 'The clearing is held · Watch the northern muster', code: 'westernMuster' })
  updateGreatwoodVision(g)
}

export function tickGreatwoodReveal(g) {
  const gw = g?.greatwood
  if (!gw || !(gw.revealTicks > 0)) return false
  gw.revealTicks = Math.max(0, gw.revealTicks - 1)
  if (gw.revealTicks === 0) {
    gw.revealDone = true
    gw.phase = 'field'
    grantGreatwoodGold(g, gw.tuning.reopenGold)
    if (gw.tuning.reopenWindowTicks > 0) {
      g.countdown = gw.windowTicks = gw.tuning.reopenWindowTicks
      gw.windowWave = g.wave
    }
    pushNotice(g, { kind: 'bonus', text: 'All three roads open · Raids begin at wave 3', code: 'allRoads' })
  }
  updateGreatwoodVision(g)
  return true
}

export function grantGreatwoodGold(g, gold) {
  if (!(gold > 0)) return
  g.gold += gold
  pushNotice(g, { kind: 'bonus', text: 'Greatwood supplies · +' + gold + ' gold',
    code: 'greatwoodSupply', params: { gold } })
}

export function greatwoodSupplySites(g) {
  const map = mapAt(g, 0)
  return map.supplies ?? []
}

export function tickGreatwoodSupplies(g) {
  const gw = g?.greatwood
  if (!gw || g.phase !== 'play') return
  gw.supplies ??= {}
  gw.supplyProgress ??= {}
  const need = gw.tuning?.supplyTicks ?? rules.wave.greatwood?.supplyTicks ?? 100
  for (const site of greatwoodSupplySites(g)) {
    if (gw.supplies[site.id]) continue
    const inside = u => {
      const [a, b] = Number.isFinite(u.a) && Number.isFinite(u.b) ? [u.a, u.b] : [x(u.i, g.width), y(u.i, g.width)]
      return Math.hypot(a - site.a, b - site.b) <= radius
    }
    const teal = (g.party ?? []).some(h => h.active !== false && !h.respawn && h.hp > 0 &&
      !isBuilderType(h.type) && inside(h))
    const red = (g.units ?? []).some(u => u.hp > 0 && !u.structure && inside(u))
    if (teal && !red) gw.supplyProgress[site.id] = Math.min(need, (gw.supplyProgress[site.id] ?? 0) + 1)
    else gw.supplyProgress[site.id] = 0
    if ((gw.supplyProgress[site.id] ?? 0) >= need) {
      gw.supplies[site.id] = true
      const bonus = gw.tuning?.supplyBonus ?? rules.wave.greatwood?.supplyBonus ?? 4
      pushNotice(g, { kind: 'bonus', text: site.name + ' supplies secured · +' + bonus + ' building slots',
        code: 'suppliesSecured', params: { site: site.name, bonus } })
    }
  }
}

export function raiseGreatwoodSiege(g) {
  const gw = g?.greatwood
  if (!gw || gw.siege?.started) return
  const tuning = rules.wave.greatwood ?? {}
  const map = mapAt(g, 0)
  const sites = map.siege ?? GREATWOOD_SIEGE
  const towerHp = (gw.tuning?.siegeTowerHp ?? tuning.siegeTowerHp ?? 220) * (0.85 + 0.15 * (g.difficulty === 'hard' || g.difficulty === 'brutal' || g.difficulty === 'nightmare' ? 1.5 : 1))
  const nexusHp = gw.tuning?.siegeNexusHp ?? tuning.siegeNexusHp ?? 650
  const towerAttack = gw.tuning?.siegeTowerAttack ?? tuning.siegeTowerAttack ?? 20
  const towerRange = gw.tuning?.siegeTowerRange ?? tuning.siegeTowerRange ?? 5.5
  const delay = gw.tuning?.siegeTowerDelay ?? tuning.siegeTowerDelay ?? 24
  gw.siege = {
    ...(gw.siege ?? {}), active: true, started: true, foundations: true,
    wave: gw.tuning?.siegeWave ?? tuning.siegeWave ?? 21, towersDown: 0, shielded: true,
  }
  for (const site of sites.towers ?? []) {
    const i = site.b * g.width + site.a
    g.units.push({
      id: ++g.serial, type: 'siegeTower', structure: 'Tower', team: 1, siege: true,
      lane: site.id, i, to: i, p: 0, a: site.a, b: site.b,
      hp: Math.round(towerHp), max: Math.round(towerHp), attack: towerAttack,
      range: towerRange, delay, ready: g.tick, reward: 0, xp: 0,
    })
  }
  const nexus = sites.nexus
  const ni = nexus.b * g.width + nexus.a
  g.units.push({
    id: ++g.serial, type: 'siegeNexus', structure: 'Nexus', team: 1, siege: true,
    i: ni, to: ni, p: 0, a: nexus.a, b: nexus.b,
    hp: nexusHp, max: nexusHp, attack: 0, warded: true, reward: 0, xp: 0,
  })
  if ((g.party ?? []).every(h => isBuilderType(h.type)))
    pushNotice(g, { kind: 'breach', text: 'Enemy siege rises · Switch a builder to a field role', code: 'siegeRises' })
  pushNotice(g, { kind: 'breach', text: 'Enemy siege towers and the shield Nexus rise in the north', code: 'siegeTowersRise' })
  updateGreatwoodVision(g)
}

export function tickGreatwoodSiege(g) {
  const gw = g?.greatwood
  if (!gw || !gw.siege?.started) return null
  const towers = (g.units ?? []).filter(u => u.structure === 'Tower' && u.siege && u.hp > 0)
  const nexus = (g.units ?? []).find(u => u.structure === 'Nexus' && u.siege && u.hp > 0)
  const down = 3 - towers.length
  if (down > (gw.siege.towersDown ?? 0)) {
    gw.siege.towersDown = down
    pushNotice(g, { kind: 'structure', team: 1, structure: 'Siege tower', code: 'structureDestroyed', params: { team: 1, structureId: 'siege-tower' } })
  }
  const shielded = !!nexus && towers.length > 1
  if (nexus && nexus.warded && !shielded) {
    nexus.warded = false
    pushNotice(g, { kind: 'bonus', text: 'Nexus shield down · The exposed base can be attacked', code: 'shieldDown' })
  }
  gw.siege.shielded = shielded
  gw.siege.active = true
  return { victory: !nexus, nexus, towers, shielded, down }
}

export function greatwoodSiegeState(g) {
  const gw = g?.greatwood
  if (!gw || !gw.siege) return null
  const towers = (g.units ?? []).filter(u => u.structure === 'Tower' && u.siege && u.hp > 0)
  const nexus = (g.units ?? []).find(u => u.structure === 'Nexus' && u.siege && u.hp > 0)
  return {
    active: !!gw.siege.active, started: !!gw.siege.started, warned: !!gw.siege.warned,
    wave: gw.siege.wave ?? 21, towers, nexus,
    aliveTowers: towers.length, towersDown: 3 - towers.length,
    shielded: !!nexus && towers.length > 1,
  }
}

// ---------- death and reinforcement ----------

export function greatwoodSeat(g, seat) {
  const key = String(seat)
  const store = g.greatwood.deaths ??= {}
  return store[key] ??= {
    deaths: 0, total: 0, remaining: 0, deathTick: null, a: null, b: null,
    spawn: null,
  }
}

export function greatwoodDelay(g, priorDeaths) {
  const tuning = g.greatwood?.tuning ?? {}
  const base = tuning.respawn ?? rules.wave.greatwood?.respawn ?? rules.wave.respawn
  const deathDelay = tuning.deathDelay ?? 20
  const divisor = Math.max(1, tuning.deathTimeDivisor ?? 5)
  const seconds = Math.floor((g.greatwood?.worldPlayTicks ?? 0) / 20)
  return base + deathDelay * priorDeaths + Math.ceil(seconds / divisor)
}

export function greatwoodDeath(g, h, { voluntary = false } = {}) {
  if (!isGreatwood(g) || !h) return 0
  if (h.respawn > 0) return h.respawn
  h.hp = 0
  const entry = greatwoodSeat(g, h.player)
  const prior = entry.deaths
  const delay = greatwoodDelay(g, prior)
  entry.total = delay
  entry.remaining = delay
  entry.deathTick = g.tick
  entry.a = Number.isFinite(h.a) ? h.a : null
  entry.b = Number.isFinite(h.b) ? h.b : null
  entry.spawn = null
  if (g.greatwood.spawnPreference && typeof g.greatwood.spawnPreference === 'object')
    delete g.greatwood.spawnPreference[String(h.player)]
  if (!voluntary) entry.deaths = prior + 1
  h.respawn = delay
  return delay
}

export function keepSpawnTiles(g) {
  const keep = greatwoodKeepTile(g)
  const col = keep % g.width, row = Math.floor(keep / g.width)
  const offsets = [[-2, 0], [-1, 0], [-3, 0], [-2, -1], [-2, 1], [-3, -1], [-3, 1], [-4, 0], [-4, -1], [-4, 1]]
  return offsets.map(([da, db]) => ({ col: col + da, row: row + db }))
    .filter(p => p.col >= 0 && p.col < g.width && p.row >= 0 && p.row < forestDepth(g))
    .map(p => p.row * g.width + p.col)
}

export function ringSpawnTiles(g, ring) {
  const offsets = [[3, 0], [3, -1], [3, 1], [4, 0], [4, -1], [4, 1], [2, 2], [2, -2], [5, 0]]
  return offsets.map(([da, db]) => [ring.a + da, ring.b + db])
    .filter(([a, b]) => a >= 1 && a < g.width - 1 && b >= 1 && b < forestDepth(g) - 1)
    .map(([a, b]) => b * g.width + a)
}
export function greatwoodOpeningStartTiles(g, h) {
  const builder = isBuilderType(h?.type)
  // Eastern lip of the clearing for field fighters; the first bend east of the
  // clearing for the Builder.
  const offsets = builder
    ? [[13, -2], [13, 0], [12, -1], [12, 1], [14, -1], [14, 1], [11, 0]]
    : [[9, -3], [9, 3], [10, -1], [10, 1], [8, -2], [8, 2], [7, -3], [7, 3], [6, 0]]
  const map = mapAt(g, 0)
  const out = []
  for (const [da, db] of offsets) {
    const a = forestX(g) + forestColumn(g, GREATWOOD_MIDPOINT.a + da), b = forestRow(g, GREATWOOD_MIDPOINT.b + db)
    if (a < 1 || a >= g.width - 1 || b < 1 || b >= forestDepth(g) - 1) continue
    const i = b * g.width + a
    if (!map.tree[i]) out.push(i)
  }
  return out
}

export function clearingSpawnTiles(g) {
  const offsets = [[5, -2], [5, 2], [6, -1], [6, 1], [7, 0], [4, -3], [4, 3], [3, 0], [2, -2], [2, 2]]
  return offsets.map(([da, db]) => [(forestX(g) + forestColumn(g, GREATWOOD_MIDPOINT.a)) + da, forestRow(g, GREATWOOD_MIDPOINT.b) + db])
    .filter(([a, b]) => a >= 1 && a < g.width - 1 && b >= 1 && b < forestDepth(g) - 1)
    .map(([a, b]) => b * g.width + a)
}

function spawnTileOpen(g, h, i, paths, reserved) {
  if (i == null || paths[i] < 0 || reserved.has(i)) return false
  if (!pointOpenish(g, paths, i)) return false
  if ((g.party ?? []).some(p => p !== h && p.active !== false && !p.respawn && p.i === i)) return false
  if ((g.units ?? []).some(u => u.hp > 0 && u.i === i)) return false
  if (h.type === 'ranger') {
    const a = x(i, g.width), b = y(i, g.width)
    const ground = surface(g, a, b, rifleRadius)
    if (!(ground <= 0.16)) return false
  }
  return true
}

function pointOpenish(g, paths, i) {
  const a = x(i, g.width), b = y(i, g.width)
  return paths[i] >= 0 && Number.isFinite(a) && Number.isFinite(b) && pointOpen(g, paths, a, b)
}

function distanceAlong(next, start, goal, width) {
  if (!Array.isArray(next) || start == null || start < 0 || start >= next.length || next[start] < 0) return Infinity
  let at = start, distance = 0
  const seen = new Set()
  for (let n = 0; n < 20000; n++) {
    if (at === goal) return distance
    if (seen.has(at)) return Infinity
    seen.add(at)
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) return Infinity
    distance += stepLength(at, to, width)
    at = to
  }
  return Infinity
}

export function greatwoodSpawnOptions(g, h, { includeHidden = false } = {}) {
  const entry = greatwoodSeat(g, h.player)
  const deathTile = Number.isFinite(entry.a) && Number.isFinite(entry.b)
    ? worldCell(g, entry.a, entry.b) : null
  const goal = deathTile ?? greatwoodKeepTile(g)
  const sites = [{
    id: 'keep', label: 'Keep', labelKey: 'draft.spawnSite.keep', ring: null, tiles: keepSpawnTiles(g),
  }]
  if (!isBuilderType(h.type)) {
    for (const ring of g.greatwood?.rings ?? []) {
      if (ring.progress !== capture) continue
      const redPresent = (g.units ?? []).some(u => u.task === 'bearer' && u.hp > 0 &&
        Math.hypot(u.a - ring.a, u.b - ring.b) <= radius)
      if (redPresent || (!includeHidden && !ringKnown(g, ring))) continue
      sites.push({ id: ring.id, label: ring.name, labelKey: 'draft.spawnSite.ring', labelParams: { name: ring.name }, ring, tiles: ringSpawnTiles(g, ring) })
    }
  }
  const phase = greatwoodPhase(g)
  if (phase !== 'opening' && phase !== 'reveal') {
    const redNear = (g.units ?? []).some(u => u.hp > 0 && !u.structure &&
      Math.hypot((u.a ?? x(u.i, g.width)) - (forestX(g) + forestColumn(g, GREATWOOD_MIDPOINT.a)),
        (u.b ?? y(u.i, g.width)) - forestRow(g, GREATWOOD_MIDPOINT.b)) <= radius + 2)
    if (!redNear)
      sites.push({ id: 'clearing', label: 'Clearing', labelKey: 'draft.spawnSite.clearing', ring: null, tiles: clearingSpawnTiles(g) })
  }
  const next = walkRoute(g, goal, g.towers, true)
  const scored = sites.map(site => {
    let distance = Infinity
    for (const tile of site.tiles) {
      const d = distanceAlong(next, tile, goal, g.width)
      if (d < distance) distance = d
    }
    if (!Number.isFinite(distance)) {
      const fallback = site.id === 'keep' ? 0 : Math.hypot((site.ring?.a ?? 0) - x(goal, g.width), (site.ring?.b ?? 0) - y(goal, g.width))
      distance = fallback
    }
    return { ...site, distance }
  })
  const rank = (a, b) => a.distance - b.distance || a.id.localeCompare(b.id)
  const pref = entry.spawn
  const chosen = pref ? scored.find(site => site.id === pref) : null
  const keep = scored.find(site => site.id === 'keep')
  const picked = chosen ?? scored.slice().sort(rank)[0]
  const others = scored.filter(site => site.id !== 'keep' && site !== picked).sort(rank)
  const result = [picked, ...others]
  if (!result.includes(keep)) result.push(keep)
  // If the preferred site is no longer eligible/known, rank the rest by distance.
  return result
}

export function setGreatwoodSpawn(g, seat, siteId) {
  if (!isGreatwood(g)) return null
  const h = g.party?.find(p => p.player === seat)
  if (!h) return 'Deploy first'
  if (!h.respawn || h.respawn < 0) return 'Not down'
  if (typeof siteId !== 'string' && typeof siteId !== 'number') return 'Choose a respawn site'
  const id = String(siteId)
  const options = greatwoodSpawnOptions(g, h)
  const pick = options.find(site => site.id === id)
  if (!pick) return 'Choose an eligible site'
  const entry = greatwoodSeat(g, seat)
  entry.remaining ??= h.respawn
  entry.spawn = pick.id
  if (g.greatwood.spawnPreference && typeof g.greatwood.spawnPreference === 'object')
    g.greatwood.spawnPreference[String(seat)] = pick.id
  return undefined
}

function reviveAtTile(g, h, tile, reserved) {
  const a = x(tile, g.width), b = y(tile, g.width)
  Object.assign(h, station(tile, g.width), {
    a, b, hp: heroStats(h).hp, respawn: 0,
  })
  h.i = h.to = tile
  h.destination = null
  h.target = null
  h.moving = false
  h.windup = null
  clearOrders(h)
  clearStatus(h)
  clearBuffs(h)
  if (h.type === 'ranger') {
    Object.assign(h, {
      z: surface(g, a, b, rifleRadius), vz: 0, grounded: true, input: null,
      cooldown: 0, crouch: false, slow: false,
    })
  }
  reserved.add(tile)
}

export function greatwoodRevive(g, h, reserved = new Set(), { forcedSite = null } = {}) {
  const paths = walkRoute(g, sectorEnd(g), g.towers, true)
  const options = greatwoodSpawnOptions(g, h)
  let ordered = options
  if (forcedSite) {
    const picked = options.find(site => site.id === forcedSite)
    ordered = picked ? [picked, ...options.filter(site => site !== picked)] : options
  }
  for (const site of ordered) {
    for (const tile of site.tiles) {
      if (!spawnTileOpen(g, h, tile, paths, reserved)) continue
      reviveAtTile(g, h, tile, reserved)
      return site.id
    }
  }
  // Last resort: any free keep-side tile, then the keep tile itself.
  const keep = greatwoodKeepTile(g)
  const keepSite = options.find(site => site.id === 'keep')
  let fallback = (keepSite?.tiles ?? keepSpawnTiles(g)).find(tile => spawnTileOpen(g, h, tile, paths, reserved))
  if (fallback == null) {
    const kc = keep % g.width, kr = Math.floor(keep / g.width)
    for (let radius = 1; radius <= 6 && fallback == null; radius++) {
      for (let db = -radius; db <= radius && fallback == null; db++)
        for (let da = -radius; da <= radius; da++) {
          if (Math.max(Math.abs(da), Math.abs(db)) !== radius) continue
          const col = kc + da, row = kr + db
          if (col < 0 || col >= g.width || row < 0 || row >= forestDepth(g)) continue
          const tile = row * g.width + col
          if (spawnTileOpen(g, h, tile, paths, reserved)) { fallback = tile; break }
        }
    }
  }
  const tile = fallback ?? keep
  Object.assign(h, station(tile, g.width), { a: x(tile, g.width), b: y(tile, g.width), hp: heroStats(h).hp, respawn: 0 })
  h.i = h.to = tile
  clearOrders(h); clearStatus(h); clearBuffs(h)
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null })
  reserved.add(tile)
  return 'keep'
}

export function tickGreatwoodRespawns(g) {
  if (!isGreatwood(g) || !g.greatwood) return
  const reserved = new Set()
  const order = [...(g.party ?? [])].sort((a, b) => (a.player ?? 0) - (b.player ?? 0))
  for (const h of order) {
    if (!(h.respawn > 0)) continue
    const entry = greatwoodSeat(g, h.player)
    if (g.phase === 'play' && entry.deathTick === g.tick) continue
    entry.remaining = Math.min(entry.remaining ?? h.respawn, h.respawn)
    if (entry.remaining > 0) entry.remaining--
    h.respawn = entry.remaining
    if (h.respawn <= 0) {
      h.respawn = 0
      greatwoodRevive(g, h, reserved, { forcedSite: entry.spawn })
    }
  }
  return reserved.size > 0
}

export function deathProgressTotal(g, h) {
  if (!isGreatwood(g)) return h.type === 'ranger' ? rules.wave.respawn : rules.wave.respawn
  const entry = greatwoodSeat(g, h.player)
  return entry.total || h.respawn || 1
}

// ---------- wave resolution ----------

export function greatwoodKeepThreats(g) {
  return (g.units ?? []).some(u => u.hp > 0 && u.task !== 'bearer' && !u.leave)
}

export function greatwoodWaveReady(g) {
  if (!isGreatwood(g) || g.phase !== 'play') return false
  if ((g.greatwood.schedule?.length ?? 0) > 0) return false
  if (g.spawned < waveSize(g)) return false
  if (greatwoodPhase(g) !== 'opening') {
    // Version 2 lanes run on a schedule: a ten-second lighter tail closes the
    // wave even while guards from that column are still inside a maze.
    return g.tick >= (g.greatwood.waveEndsAt ?? 0)
  }
  if (greatwoodKeepThreats(g)) return false
  const bearers = (g.units ?? []).filter(u => u.task === 'bearer' && u.hp > 0)
  if (bearers.length) {
    const latest = Math.max(...bearers.map(u => u.arrivalAt ?? 0))
    const readyAt = Math.max(g.greatwood.lastBearerArrival ?? 0, latest) + 40
    if (g.tick < readyAt) return false
  }
  if (greatwoodPhase(g) === 'opening' && g.wave === 1 &&
      (g.greatwood.openingReinforcing ?? false)) return false
  return true
}

export function withdrawGreatwoodPatrols(g) {
  if (!isGreatwood(g)) return
  g.units = (g.units ?? []).filter(u => u.task !== 'bearer')
}
