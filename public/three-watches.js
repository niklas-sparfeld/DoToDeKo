import { rebalancedForest } from './forest-layout.js'
import { forestTuning } from './forest-tuning.js'
// The Three Watches simulation module: trade seating, wave packets, local
// economy grants, automatic watch towers and aura-derived combat helpers.
import {
  rules, waves, currentWave, enemy, towerStats, range, heroStats,
} from './config.js'
import {
  x, y, position, boardTiles, sectorEnd, mapAt, worldCell,
  greatwoodKeepTile, greatwoodEntryTile, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm,
  THREE_WATCHES_ID, THREE_WATCHES_VERSION, THREE_WATCHES_ROADS, THREE_WATCHES_ENTRIES,
} from './world.js'
import { pushNotice } from './notices.js'
import { stepLength } from './pathing.js'
import { attackRay, endpoints, muzzle, aimPoint } from './attack-ray.js'
import { damage, controlScale } from './combat.js'
import { chooseTowerCandidate, towerPriority } from './tower-targeting.js'
import { isVisible } from './explore.js'
import { targetableUnit } from './invisible.js'
import { clearBuilderCombat } from './builder-health.js'
import { threeWatchesSlotTotal } from './building-slots.js'
import {
  tradeFor, tradeLocked, lockWatchTrades, watchTrades, towerTrade,
  towerDelayWithAura, towerDamageWithAura, towerAuraBonus, isAuraTower,
  deriveWatchAuras, watchAuraCoverage,
} from './watch-trades.js'
import {
  blankGreatwoodMask, GREATWOOD_MASK_CHARS, GREATWOOD_TILES,
} from './greatwood-map.js'

export const threeWatchesTuning = g => forestTuning(g, 'threeWatches')

// Normal uses the raw prototype stats from the design (14 HP skitter, 480 HP
// ox); other run difficulties scale relative to that Normal baseline.
export function threeWatchesDifficultyScale(g) {
  const normal = rules.wave.difficulties?.normal?.health ?? 1
  const health = rules.wave.difficulties?.[g?.difficulty]?.health ?? normal
  return health > 0 && normal > 0 ? health / normal : 1
}

export const threeWatchesWaves = waves

function fullMask() {
  return 'f'.repeat(GREATWOOD_MASK_CHARS)
}

export function newThreeWatchesState(g, { completed = false } = {}) {
  const tuning = threeWatchesTuning(g)
  const explored = fullMask()
  return {
    version: THREE_WATCHES_VERSION,
    completed: !!completed,
    secured: false,
    explored,
    sight: explored,
    trades: {},
    lockedTrades: {},
    waves: tuning.waves ? structuredClone(tuning.waves) : [],
    schedule: [],
    waveStarted: false,
    waveAdvancedAt: 0,
    combatTicks: 0,
    nextGrant: 0,
    solo: false,
    tuning: {
      gold: tuning.gold ?? 360,
      slots: tuning.slots ?? 24,
      hearts: tuning.hearts ?? 24,
      planTicks: tuning.planTicks ?? 600,
      waveIntervalTicks: tuning.waveIntervalTicks ?? 900,
      grantFirstTick: tuning.grantFirstTick ?? 200,
      grantEveryTicks: tuning.grantEveryTicks ?? 200,
      grantLastTick: tuning.grantLastTick ?? 6800,
      grantGold: tuning.grantGold ?? 18,
      grantSlots: tuning.grantSlots ?? 4,
      newPlanCost: tuning.newPlanCost ?? 20,
      newPlanBuildTicks: tuning.newPlanBuildTicks ?? 40,
      auraRadius: tuning.auraRadius ?? 3,
      rangeBonus: tuning.rangeBonus ?? 1,
      delayReduction: tuning.delayReduction ?? 0.2,
      damageBonus: tuning.damageBonus ?? 0.2,
      leakSmall: tuning.leakSmall ?? 1,
      leakHeavy: tuning.leakHeavy ?? 4,
      pack: tuning.pack ? structuredClone(tuning.pack) : { type: 'skitter', count: 12, intervalTicks: 4, leak: 1 },
      pair: tuning.pair ? structuredClone(tuning.pair) : { type: 'ox', count: 2, intervalTicks: 40, leak: 4 },
      ...(tuning.scouts ? { scouts: structuredClone(tuning.scouts) } : {}),
      trades: tuning.trades ? structuredClone(tuning.trades) : [],
    },
  }
}

export { threeWatchesSlotTotal }
export const threeWatchesSlots = threeWatchesSlotTotal

export function threeWatchesGrantTicks(g) {
  const tuning = g?.threeWatches?.tuning ?? threeWatchesTuning()
  const first = tuning.grantFirstTick ?? 200
  const every = Math.max(1, tuning.grantEveryTicks ?? 200)
  const last = tuning.grantLastTick ?? 6800
  const list = []
  for (let at = first; at <= last; at += every) list.push(at)
  return list
}

export function threeWatchesNextGrant(g) {
  if (!g?.threeWatches) return null
  const ticks = threeWatchesGrantTicks(g)
  const index = g.threeWatches.nextGrant ?? 0
  if (index >= ticks.length) return null
  const at = ticks[index]
  const tuning = g.threeWatches.tuning
  return {
    at,
    inTicks: Math.max(0, at - (g.threeWatches.combatTicks ?? 0)),
    gold: tuning.grantGold,
    slots: tuning.grantSlots,
  }
}

export function deployedWatchSeats(g) {
  const seats = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0) seats.add(h.player)
  return [...seats].sort((a, b) => a - b)
}

export function threeWatchesIsSolo(g) {
  if (g?.threeWatches?.waveStarted) return !!g.threeWatches.solo
  return deployedWatchSeats(g).length <= 1
}

// Return the active packets for one wave, applying the solo two-road / half
// packet rule to the listed road order.
export function threeWatchesWavePackets(g, waveIndex, { solo = threeWatchesIsSolo(g) } = {}) {
  const list = threeWatchesWaves(g)
  const wave = list[waveIndex]
  if (!wave) return []
  const tuning = g?.threeWatches?.tuning ?? threeWatchesTuning()
  const roads = []
  for (const packet of wave.packets ?? [])
    if (!roads.includes(packet.road)) roads.push(packet.road)
  const active = new Set(solo && !rebalancedForest(g) ? roads.slice(0, 2) : roads)
  const packets = []
  let order = 0
  for (const packet of wave.packets ?? []) {
    if (!active.has(packet.road)) continue
    const def = tuning[packet.kind] ?? tuning.pack ?? tuning.pair
    if (!def) continue
    const count = solo ? Math.ceil(def.count / 2) : def.count
    const waveStart = waveIndex * (tuning.waveIntervalTicks ?? 900)
    packets.push({
      road: packet.road, kind: packet.kind, at: packet.at,
      immune: packet.immune ?? null,
      ...(packet.protection ? { protection: true } : {}),
      type: def.type, count, intervalTicks: def.intervalTicks ?? 4, leak: def.leak ?? 1,
      wave: waveIndex, startTick: waveStart + Math.round(packet.at * 20),
      order: order++,
    })
  }
  return packets
}

export function threeWatchesSchedule(g, { solo = threeWatchesIsSolo(g) } = {}) {
  const list = threeWatchesWaves(g)
  const tuning = g?.threeWatches?.tuning ?? threeWatchesTuning()
  const schedule = []
  let order = 0
  for (let waveIndex = 0; waveIndex < list.length; waveIndex++) {
    for (const packet of threeWatchesWavePackets(g, waveIndex, { solo })) {
      for (let n = 0; n < packet.count; n++) {
        schedule.push({
          at: packet.startTick + n * packet.intervalTicks,
          type: packet.type,
          road: packet.road,
          entryId: packet.road,
          wave: waveIndex,
          immune: packet.immune,
          ...(packet.protection ? { protection: true } : {}),
          leak: packet.leak,
          intervalTicks: packet.intervalTicks,
          cycle: 0,
          order: order++,
          packet: packet.order,
        })
      }
    }
  }
  schedule.sort((a, b) => a.at - b.at || a.order - b.order)
  return schedule
}

export function prepareThreeWatchesStart(g) {
  if (!isThreeWatches(g)) return
  const tw = g.threeWatches
  const tuning = tw.tuning
  lockWatchTrades(g)
  tw.solo = threeWatchesIsSolo(g)
  tw.schedule = threeWatchesSchedule(g, { solo: tw.solo })
  tw.waveStarted = true
  tw.waveAdvancedAt = 0
  tw.combatTicks = 0
  tw.nextGrant = 0
  g.wave = 0
  g.spawned = 0
  g.waveStart = g.tick
  g.phase = 'play'
  g.countdown = 0
  g.threeWatches.tuning.slots = Math.max(
    g.threeWatches.tuning.slots ?? 0, tuning.slots ?? 24,
  )
}

export function prepareThreeWatchesCheckpoint(g) {
  const tw = g.threeWatches
  tw.schedule = threeWatchesSchedule(g, { solo: !!tw.solo })
}

function entryTile(g, roadId) {
  const road = THREE_WATCHES_ROADS.find(item => item.id === roadId) ?? THREE_WATCHES_ROADS[1]
  return greatwoodEntryTile(g, road.entry)
}

function spawnThreeWatchesUnit(g, spawn) {
  const stats = rules.wave.enemies[spawn.type] ?? rules.wave.enemies.skitter
  const i = entryTile(g, spawn.road)
  const step = g.next?.[i] >= 0 ? g.next[i] : i
  const scale = threeWatchesDifficultyScale(g)
  const hp = Math.max(1, Math.round((stats.hp ?? 14) * scale))
  const unit = {
    id: ++g.serial,
    type: spawn.type,
    i, to: step, p: 0,
    hp, max: hp,
    attack: stats.attack ?? 1,
    spawnedAt: g.tick,
    road: spawn.road,
    wave: spawn.wave,
    leak: spawn.leak ?? stats.leak ?? 1,
    spawnedTick: g.tick,
  }
  if (spawn.immune) unit.immune = spawn.immune
  if (spawn.protection) unit.tradeShield = g.difficulty === 'easy' ? 'partial' : 'full'
  g.units.push(unit)
  g.spawned++
}

export function spawnScheduledThreeWatches(g) {
  if (!isThreeWatches(g) || g.phase !== 'play' || !g.threeWatches?.waveStarted) return 0
  const tw = g.threeWatches
  const schedule = tw.schedule ?? []
  let spawned = 0
  while (schedule.length && schedule[0].at <= tw.combatTicks) {
    spawnThreeWatchesUnit(g, schedule.shift())
    spawned++
  }
  return spawned
}

// Advance wave cursors, timed grants and spawns for the current combat tick.
// Returns whether a new wave horn happened (for checkpointing in the caller).
export function tickThreeWatchesClock(g) {
  const tw = g?.threeWatches
  if (!tw || !isThreeWatches(g) || g.phase !== 'play' || !tw.waveStarted) return false
  const list = threeWatchesWaves(g)
  const interval = Math.max(1, tw.tuning.waveIntervalTicks ?? 900)
  const targetWave = Math.min(Math.max(0, list.length - 1), Math.floor((tw.combatTicks ?? 0) / interval))
  let advanced = false
  if (targetWave > (g.wave ?? 0)) {
    g.wave = targetWave
    tw.waveAdvancedAt = g.tick
    advanced = true
    const wave = list[targetWave]
    pushNotice(g, {
      kind: 'breach',
      text: 'Wave ' + (targetWave + 1) + ' begins' + (wave?.name ? ' · ' + wave.name : ''),
      code: 'waveBegins', params: { wave: targetWave + 1, name: wave?.name ?? '' },
    })
  }
  if (advanced && targetWave === 3 && rebalancedForest(g))
    pushNotice(g, { kind: 'breach', text: 'Wave 5 · Trade shields and invisible scouts', code: 'watchShieldWarning' })
  // Gold and slots arrive on the local combat clock regardless of leaks.
  const grants = threeWatchesGrantTicks(g)
  while ((tw.nextGrant ?? 0) < grants.length && tw.combatTicks >= grants[tw.nextGrant]) {
    tw.tuning.slots = (tw.tuning.slots ?? 0) + (tw.tuning.grantSlots ?? 4)
    g.gold = (g.gold ?? 0) + (tw.tuning.grantGold ?? 18)
    tw.nextGrant++
    pushNotice(g, {
      kind: 'bonus',
      text: 'Watch supplies · +' + (tw.tuning.grantGold ?? 18) + ' gold, +' + (tw.tuning.grantSlots ?? 4) + ' team slots',
      code: 'watchSupply', params: { gold: tw.tuning.grantGold ?? 18, slots: tw.tuning.grantSlots ?? 4 },
    })
  }
  spawnScheduledThreeWatches(g)
  return advanced
}

export function finishThreeWatchesCombatTick(g) {
  if (!isThreeWatches(g) || !g.threeWatches) return
  g.threeWatches.combatTicks = (g.threeWatches.combatTicks ?? 0) + 1
}

// Spawned is cumulative. Count active stragglers and this horn's pending arrivals.
export function threeWatchesRemaining(g) {
  let left = g.units.length
  for (const spawn of g.threeWatches.schedule) {
    if (spawn.wave > g.wave) break
    left++
  }
  return left
}

export function threeWatchesVictoryReady(g) {
  if (!isThreeWatches(g) || !g.threeWatches?.waveStarted) return false
  return g.phase === 'play' && g.threeWatches.schedule.length === 0 &&
    (g.units ?? []).length === 0 && g.hp > 0
}

export function completeThreeWatches(g) {
  const tw = g.threeWatches
  if (!tw) return
  tw.secured = true
  tw.completed = true
  tw.schedule = []
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  if (tw.windowTicks) tw.windowTicks = 0
  for (const h of g.party ?? []) {
    h.ready = g.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', text: 'The Three Watches are held', code: 'threeWatchesHeld' })
}

// ---------- placement validation ----------

export function threeWatchesPlacementError(g, towers, paths, next) {
  if (!isThreeWatches(g)) return null
  const route = next ?? null
  const checkRoute = route
  if (checkRoute) {
    for (const entry of THREE_WATCHES_ENTRIES) {
      const tile = greatwoodEntryTile(g, entry)
      if (!(checkRoute[tile] >= 0)) return 'Keep a path open'
    }
    for (const u of g.units ?? []) {
      if (!(u.hp > 0) || u.structure) continue
      if (Number.isInteger(u.i) && !(checkRoute[u.i] >= 0)) return 'Keep a path open'
      if (Number.isInteger(u.to) && u.to !== u.i && !(checkRoute[u.to] >= 0)) return 'Keep a path open'
    }
  }
  if (paths) {
    for (const entry of THREE_WATCHES_ENTRIES) {
      const tile = greatwoodEntryTile(g, entry)
      if (!(paths[tile] >= 0)) return 'Keep a path open'
    }
    for (const h of g.party ?? []) {
      if (!h.active || h.respawn) continue
      if (paths[h.i] < 0 || paths[h.to] < 0) return 'Keep ' + heroStats(h).name + ' connected'
      if (h.destination) {
        const tile = worldCell(g, h.destination[0], h.destination[1])
        if (tile != null && paths[tile] < 0) return 'Keep ' + heroStats(h).name + ' connected'
      }
    }
  }
  return null
}

// ---------- timing / scripts / warnings ----------

export function threeWatchesArrivalTicks(g, roadOrPacket, type = null) {
  if (!isThreeWatches(g)) return Infinity
  const roadId = typeof roadOrPacket === 'string' ? roadOrPacket : roadOrPacket?.road ?? 'middle'
  const enemyType = type ?? roadOrPacket?.type ?? 'skitter'
  const stats = rules.wave.enemies[enemyType] ?? rules.wave.enemies.skitter
  const speed = Math.max(0.001, stats.speed ?? 0.12)
  const entry = entryTile(g, roadId)
  const goal = sectorEnd(g)
  if (entry === goal) return 0
  let at = entry, ticks = 0, previous = null
  const seen = new Set()
  for (let n = 0; n < 20000; n++) {
    if (at === goal) return ticks
    if (seen.has(at)) return Infinity
    seen.add(at)
    const next = g.next?.[at]
    if (!Number.isInteger(next) || next < 0 || next === at) return Infinity
    const length = stepLength(at, next, g.width)
    ticks += length / speed
    const dx = x(next, g.width) - x(at, g.width)
    const dy = y(next, g.width) - y(at, g.width)
    if (previous && dx * previous[0] + dy * previous[1] <= 0)
      ticks += rules.wave.turnPause ?? 12
    previous = [dx, dy]
    at = next
  }
  return Infinity
}

export function threeWatchesScript(g, waveIndex = g.wave ?? 0) {
  const list = threeWatchesWaves(g)
  if (!list.length) return []
  const index = Math.max(0, Math.min(list.length - 1, Number(waveIndex) || 0))
  return threeWatchesWavePackets(g, index).map(packet => ({
    ...packet,
    arrivalTicks: threeWatchesArrivalTicks(g, packet),
  }))
}

export function threeWatchesNextTwo(g) {
  const list = threeWatchesWaves(g)
  const current = threeWatchesScript(g, g.wave ?? 0)
  const nextIndex = (g.wave ?? 0) + 1
  return {
    current: { wave: g.wave ?? 0, name: list[g.wave ?? 0]?.name ?? '', packets: current },
    next: nextIndex < list.length
      ? { wave: nextIndex, name: list[nextIndex]?.name ?? '', packets: threeWatchesScript(g, nextIndex) }
      : null,
  }
}

export function threeWatchesThreatened(g, leadTicks = 300) {
  const tw = g.threeWatches
  if (!tw?.waveStarted) return []
  const interval = tw.tuning.waveIntervalTicks ?? 900
  const list = threeWatchesWaves(g)
  const upcoming = []
  const firstWave = Math.max(0, Math.ceil((tw.combatTicks ?? 0) / interval))
  for (let index = firstWave; index < list.length; index++) {
    const start = index * interval
    if (start - tw.combatTicks > leadTicks) break
    const seen = new Set()
    for (const packet of threeWatchesWavePackets(g, index)) {
      if (seen.has(packet.road)) continue
      seen.add(packet.road)
      upcoming.push({
        wave: index, road: packet.road, immune: packet.immune, startTick: packet.startTick,
        arrivalTicks: threeWatchesArrivalTicks(g, packet),
      })
    }
  }
  return upcoming
}

export function threeWatchesPlacementWarning(g, tile, type) {
  if (!isThreeWatches(g) || !Number.isInteger(tile)) return null
  const def = rules.towers[type]
  if (!def) return null
  const width = g.width ?? 155
  const col = tile % width, row = Math.floor(tile / width)
  if (isAuraTower(type)) {
    const aura = def.levels[0]?.aura
    if (!aura) return null
    const radius = aura.radius ?? 3
    const allies = []
    for (const tower of g.towers ?? []) {
      if (!tower || tower.i === tile || tower.fixed || isAuraTower(tower.type)) continue
      const tc = tower.i % width, tr = Math.floor(tower.i / width)
      if (Math.hypot(tc - col, tr - row) <= radius) allies.push(tower)
    }
    for (const job of g.blueprintJobs ?? []) {
      if (!job || job.i === tile || isAuraTower(job.type)) continue
      const jc = job.i % width, jr = Math.floor(job.i / width)
      if (Math.hypot(jc - col, jr - row) <= radius) allies.push(job)
    }
    for (const member of g.party ?? []) {
      for (const order of member.orders ?? []) {
        if (!order || order.kind !== 'build' || order.i === tile || isAuraTower(order.type)) continue
        const oc = order.i % width, or = Math.floor(order.i / width)
        if (Math.hypot(oc - col, or - row) <= radius) allies.push(order)
      }
    }
    return allies.length ? null : 'No allied tower in reach'
  }
  if (!rules.towers[type].levels?.some(level => (level.attack ?? 0) > 0 || (level.magic ?? 0) > 0))
    return null
  let radius = def.levels[0].range ?? 4
  const auraRadius = g.threeWatches?.tuning?.auraRadius ?? 3
  for (const tower of g.towers ?? []) {
    if (!tower || tower.i === tile || tower.building > 0) continue
    const aura = rules.towers[tower.type]?.levels?.[0]?.aura
    if (!aura || aura.kind !== 'range') continue
    if (Math.hypot((tower.i % width) - col, Math.floor(tower.i / width) - row) <= auraRadius) {
      radius += aura.value
      break
    }
  }
  const map = mapAt(g, 0)
  for (let b = Math.max(0, row - Math.ceil(radius)); b <= Math.min((map.height ?? 63) - 1, row + Math.ceil(radius)); b++) {
    for (let a = Math.max(0, col - Math.ceil(radius)); a <= Math.min(width - 1, col + Math.ceil(radius)); a++) {
      if (Math.hypot(a - col, b - row) > radius) continue
      if (map.pathMask?.[b * width + a]) return null
    }
  }
  return 'No road in reach'
}

// ---------- roots, immunity and tower attacks ----------

export function enemyImmune(u, kind) {
  if (!u) return false
  if (u.immune === kind || u.immunity === kind) return true
  if (Array.isArray(u.immunities) && u.immunities.includes(kind)) return true
  if (kind === 'ice' && u.iceImmune === true) return true
  if (kind === 'plant' && u.plantImmune === true) return true
  const stats = u.type ? rules.wave.enemies?.[u.type] : null
  return !!stats?.immunities?.includes(kind)
}

export function rooted(u) {
  return (u?.rootTicks ?? 0) > 0
}

export function applyRoot(g, u, ticks) {
  if (!u || !(u.hp > 0) || u.structure || enemyImmune(u, 'plant')) return false
  const scaled = Math.max(1, Math.round(ticks * controlScale(u)))
  u.rootTicks = Math.max(u.rootTicks ?? 0, scaled)
  u.rootSetTick = Number.isInteger(g?.tick) ? g.tick : 0
  return true
}

export function tickRoots(g) {
  for (const u of g.units ?? []) {
    if (!(u.rootTicks > 0)) continue
    if (Number.isInteger(g.tick) && u.rootSetTick === g.tick) continue
    u.rootTicks--
    if (u.rootTicks <= 0) {
      u.rootTicks = 0
      delete u.rootSetTick
    }
  }
}

function eligibleRay(g, tower, u, tx, ty, origin, reach) {
  if (!(u.hp > 0)) return null
  if (u.task === 'officer' || u.warded || u.locked || u.structure || u.arenaBoss) return null
  const finish = enemy(u).heroFinish ? 1 : 0
  if (!(u.hp > finish)) return null
  if (!targetableUnit(g, u) || !isVisible(g, u.i)) return null
  const [ua, ub] = position(u, g.width)
  if (Math.hypot(ua - tx, ub - ty) > reach) return null
  const ray = attackRay(g, tower, u, origin)
  return ray.clear ? ray : null
}

function normalTarget(g, tower, tx, ty, origin, reach) {
  const focused = tower.focusId != null
    ? g.units.find(u => u.id === tower.focusId && u.hp > 0) : null
  if (focused) {
    const ray = eligibleRay(g, tower, focused, tx, ty, origin, reach)
    if (ray) return { target: focused, ray }
  }
  if (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) {
    const candidates = []
    for (const u of g.units) {
      if (tower.focusId != null && u.id === tower.focusId) continue
      const ray = eligibleRay(g, tower, u, tx, ty, origin, reach)
      if (ray) candidates.push({ target: u, ray })
    }
    return chooseTowerCandidate(g, tower, candidates)
  }
  for (const u of g.units) {
    if (tower.focusId != null && u.id === tower.focusId) continue
    const ray = eligibleRay(g, tower, u, tx, ty, origin, reach)
    if (ray) return { target: u, ray }
  }
  return null
}

function heaviestTarget(g, tower, tx, ty, origin, reach) {
  const candidates = []
  let bestHp = -Infinity
  for (const u of g.units) {
    const ray = eligibleRay(g, tower, u, tx, ty, origin, reach)
    if (!ray) continue
    candidates.push({ target: u, ray })
    if ((u.hp ?? 0) > bestHp) bestHp = u.hp ?? 0
  }
  if (!candidates.length) return null
  if (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return chooseTowerCandidate(g, tower, candidates, { priority: towerPriority(tower) })
  const tied = candidates.filter(candidate => candidate.target.hp === bestHp)
  if (tower.focusId != null) {
    const focused = tied.find(candidate => candidate.target.id === tower.focusId)
    if (focused) return focused
  }
  return tied[0]
}

function damageUnit(g, target, source, killer) {
  if (!target || !(target.hp > 0)) return
  damage(target, source, undefined, undefined, killer)
}

// Resolve one custom attack tower shot and record its visible effect.
export function fireWatchTower(g, tower, bonus = towerAuraBonus(g, tower)) {
  if (!tower || tower.weapon || tower.borrowed) return false
  const stats = towerStats(tower)
  if (!((stats.attack ?? 0) > 0 || (stats.magic ?? 0) > 0)) return false
  const tx = x(tower.i, g.width), ty = y(tower.i, g.width)
  const origin = muzzle(g, tower)
  const reach = range(tower, g, bonus?.range ?? 0)
  const typeId = rules.towers[tower.type]?.id
  const delay = towerDelayWithAura(g, tower, stats.delay ?? 1, bonus)
  const color = rules.towers[tower.type]?.color ?? '#ffdb83'
  const killer = { player: tower.owner, source: 'tower' }
  if (typeId === 'thunder-bell') {
    const picked = heaviestTarget(g, tower, tx, ty, origin, reach)
    if (!picked) return false
    const source = towerDamageWithAura(g, tower, stats, bonus)
    const u = picked.target
    damageUnit(g, u, source, killer)
    const ray = picked.ray
    g.shots.push({
      i: tower.i, tick: g.tick, color: '#fff4c8', effect: 'thunder', ...endpoints(ray), life: 5,
    })
    tower.ready = g.tick + delay
    return true
  }
  const picked = normalTarget(g, tower, tx, ty, origin, reach)
  if (!picked) return false
  const first = picked.target
  const source = towerDamageWithAura(g, tower, stats, bonus)
  if (typeId === 'skipping-bow') {
    const chain = [first]
    let last = first
    const maxJumps = Math.max(0, Math.round(stats.bounces ?? 4))
    const reach = stats.bounceRange ?? 2
    const hit = new Set([first.id])
    for (let jump = 0; jump < maxJumps; jump++) {
      const [la, lb] = position(last, g.width)
      let best = null, bestD = Infinity
      for (const u of g.units) {
        if (!(u.hp > 0) || hit.has(u.id)) continue
        if (u.task === 'officer' || u.warded || u.locked || u.structure || u.arenaBoss) continue
        if (!isVisible(g, u.i) || !targetableUnit(g, u)) continue
        const [ua, ub] = position(u, g.width)
        const d = Math.hypot(ua - la, ub - lb)
        if (d > reach) continue
        if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && u.id < best.id)) {
          best = u
          bestD = d
        }
      }
      if (!best) break
      hit.add(best.id)
      chain.push(best)
      last = best
    }
    for (const u of chain) damageUnit(g, u, source, killer)
    for (let n = 0; n < chain.length; n++) {
      const u = chain[n]
      const [ua, ub] = position(u, g.width)
      if (n === 0) {
        g.shots.push({
          i: tower.i, tick: g.tick, color, effect: 'bounce', chain: chain.map(item => item.id),
          ...endpoints(picked.ray), life: 5,
        })
      } else {
        const [pa, pb] = position(chain[n - 1], g.width)
        g.shots.push({
          from: [pa, pb], to: [ua, ub], target: [ua, ub], targetHeight: 0.4,
          tick: g.tick, color, effect: 'bounce', bounce: n, chain: chain.map(item => item.id), life: 5,
        })
      }
    }
    tower.ready = g.tick + delay
    return true
  }
  if (typeId === 'briar-patch') {
    const radius = stats.radius ?? 1.5
    const [ca, cb] = position(first, g.width)
    const hits = []
    for (const u of g.units) {
      if (!(u.hp > 0) || u.structure || u.warded || u.locked || u.task === 'officer' || u.arenaBoss) continue
      if (!isVisible(g, u.i) || !targetableUnit(g, u)) continue
      const [ua, ub] = position(u, g.width)
      if (Math.hypot(ua - ca, ub - cb) > radius) continue
      hits.push(u)
      damageUnit(g, u, source, killer)
      if (u.hp > 0) applyRoot(g, u, stats.rootTicks ?? 15)
    }
    g.shots.push({
      i: tower.i, tick: g.tick, color: rules.towers[tower.type]?.color ?? '#7dbb63',
      effect: 'roots', ...endpoints(picked.ray), radius, target: [ca, cb], life: 5,
    })
    tower.ready = g.tick + delay
    return hits.length > 0
  }
  return false
}

// Standard automatic tower shot with aura range/damage/delay and immunity.
export function fireOrdinaryWatchTower(g, tower, impact, bonus = towerAuraBonus(g, tower)) {
  const tx = x(tower.i, g.width), ty = y(tower.i, g.width)
  const origin = muzzle(g, tower)
  const reach = range(tower, g, bonus?.range ?? 0)
  const picked = normalTarget(g, tower, tx, ty, origin, reach)
  if (!picked) return false
  const raw = towerStats(tower)
  if (!((raw.attack ?? 0) > 0 || (raw.magic ?? 0) > 0)) return false
  const stats = towerDamageWithAura(g, tower, raw, bonus)
  const target = picked.target
  impact(g, target, stats, g.width, { player: tower.owner, source: 'tower' })
  const delay = towerDelayWithAura(g, tower, raw.delay ?? 1, bonus)
  g.shots.push({
    i: tower.i, tick: g.tick,
    color: rules.towers[tower.type]?.color,
    effect: stats.slow ? 'frost' : stats.radius ? 'ember' : rules.towers[tower.type]?.structure === 'solid' ? 'spire' : 'bolt',
    ...endpoints(picked.ray), radius: stats.radius, life: 4,
  })
  tower.ready = g.tick + delay
  return true
}

export { deriveWatchAuras, watchAuraCoverage, watchTrades, tradeFor, tradeLocked, towerTrade, blankGreatwoodMask }
