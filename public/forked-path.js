import { targetableUnit } from './invisible.js'
import { forestTuning } from './forest-tuning.js'
// World 13 · The Forked Path simulation module: open forest waves, explicit
// level IV tower branches, targeting priorities and three tactical enemies.
import {
  rules, waves, currentWave, enemy, towerStats, range, heroStats,
} from './config.js'
import {
  x, y, position, boardTiles, sectorEnd, mapAt, worldCell,
  greatwoodKeepTile, greatwoodEntryTile, isForkedPath, isIronwood, isGatheringStorm,
  FORKED_PATH_ID, FORKED_PATH_VERSION, FORKED_PATH_ROADS, FORKED_PATH_ENTRIES,
  IRONWOOD_ENTRIES, IRONWOOD_ROADS, GATHERING_STORM_ENTRIES, GATHERING_STORM_ROADS,
} from './world.js'
import { pushNotice } from './notices.js'
import { stepLength } from './pathing.js'
import { attackRay, endpoints, muzzle, aimPoint, traceShot } from './attack-ray.js'
import { damage, impact, applySlow, controlScale, controlTicks } from './combat.js'
import { isVisible } from './explore.js'
import { clearBuilderCombat } from './builder-health.js'
import { forkedPathSlotTotal } from './building-slots.js'
import {
  deriveWatchAuras, towerAuraBonus, towerDamageWithAura, towerDelayWithAura,
  isAuraTower, towerAura, watchAuraCoverage, lockWatchTrades,
} from './watch-trades.js'
import {
  enemyImmune, fireWatchTower, fireOrdinaryWatchTower,
} from './three-watches.js'
import {
  chooseTowerCandidate, orderTowerCandidates, towerPriority, branchFor,
} from './tower-targeting.js'
import {
  blankGreatwoodMask, GREATWOOD_MASK_CHARS,
} from './greatwood-map.js'

export const forkedPathTuning = g => forestTuning(g, 'forkedPath')
export const isForkWorld = g => isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
export const forkState = g => isIronwood(g) ? g?.ironwood : isGatheringStorm(g) ? g?.gatheringStorm : g?.forkedPath
const forkEntries = g => isIronwood(g) ? IRONWOOD_ENTRIES
  : isGatheringStorm(g) ? GATHERING_STORM_ENTRIES : FORKED_PATH_ENTRIES
const forkRoads = g => isIronwood(g)
  ? (rules.wave.ironwood?.roads ?? FORKED_PATH_ROADS)
  : isGatheringStorm(g) ? GATHERING_STORM_ROADS : FORKED_PATH_ROADS

export function forkedPathDifficultyScale(g) {
  const normal = rules.wave.difficulties?.normal?.health ?? 1
  const health = rules.wave.difficulties?.[g?.difficulty]?.health ?? normal
  return health > 0 && normal > 0 ? health / normal : 1
}

export const forkedPathWaves = g => isForkedPath(g)
  ? (g.forkedPath?.waves ?? rules.wave.forkedPath?.waves ?? [])
  : (rules.wave.forkedPath?.waves ?? [])

function fullMask() {
  return 'f'.repeat(GREATWOOD_MASK_CHARS)
}

export function newForkedPathState(g, { completed = false } = {}) {
  const tuning = forkedPathTuning(g)
  const explored = fullMask()
  const trades = tuning.trades ?? rules.wave.threeWatches?.trades ?? []
  return {
    version: FORKED_PATH_VERSION,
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
    burnFields: [],
    fieldSerial: 0,
    tuning: {
      gold: tuning.gold ?? 420,
      slots: tuning.slots ?? 36,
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
      trades: trades ? structuredClone(trades) : [],
    },
  }
}

export { forkedPathSlotTotal }
export const forkedPathSlots = forkedPathSlotTotal

export function forkedPathGrantTicks(g) {
  const tuning = g?.forkedPath?.tuning ?? forkedPathTuning()
  const first = tuning.grantFirstTick ?? 200
  const every = Math.max(1, tuning.grantEveryTicks ?? 200)
  const last = tuning.grantLastTick ?? 6800
  const list = []
  for (let at = first; at <= last; at += every) list.push(at)
  return list
}

export function forkedPathNextGrant(g) {
  if (!g?.forkedPath) return null
  const ticks = forkedPathGrantTicks(g)
  const index = g.forkedPath.nextGrant ?? 0
  if (index >= ticks.length) return null
  const at = ticks[index]
  const tuning = g.forkedPath.tuning
  return {
    at,
    inTicks: Math.max(0, at - (g.forkedPath.combatTicks ?? 0)),
    gold: tuning.grantGold,
    slots: tuning.grantSlots,
  }
}

export function forkedPathWavePackets(g, waveIndex) {
  const list = forkedPathWaves(g)
  const wave = list[waveIndex]
  if (!wave) return []
  const tuning = g?.forkedPath?.tuning ?? forkedPathTuning()
  const packets = []
  let order = 0
  for (const packet of wave.packets ?? []) {
    const stats = rules.wave.enemies?.[packet.type]
    if (!stats) continue
    const waveStart = waveIndex * (tuning.waveIntervalTicks ?? 900)
    packets.push({
      road: packet.road, type: packet.type, count: packet.count,
      intervalTicks: packet.intervalTicks ?? 20, leak: packet.leak ?? stats.leak ?? 1,
      ...(packet.immune ? { immune: packet.immune } : {}),
      at: packet.at, wave: waveIndex, startTick: waveStart + Math.round((packet.at ?? 0) * 20),
      order: order++,
    })
  }
  return packets
}

export function forkedPathSchedule(g) {
  const list = forkedPathWaves(g)
  const schedule = []
  let order = 0
  for (let waveIndex = 0; waveIndex < list.length; waveIndex++) {
    for (const packet of forkedPathWavePackets(g, waveIndex)) {
      for (let n = 0; n < packet.count; n++) {
        schedule.push({
          at: packet.startTick + n * packet.intervalTicks,
          type: packet.type,
          road: packet.road,
          entryId: packet.road,
          wave: waveIndex,
          leak: packet.leak,
          ...(packet.immune ? { immune: packet.immune } : {}),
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

export function prepareForkedPathStart(g) {
  if (!isForkedPath(g)) return
  const state = g.forkedPath
  const tuning = state.tuning
  lockWatchTrades(g)
  state.schedule = forkedPathSchedule(g)
  state.waveStarted = true
  state.waveAdvancedAt = 0
  state.combatTicks = 0
  state.nextGrant = 0
  state.burnFields = []
  state.fieldSerial = 0
  g.wave = 0
  g.spawned = 0
  g.waveStart = g.tick
  g.phase = 'play'
  g.countdown = 0
  state.tuning.slots = Math.max(state.tuning.slots ?? 0, tuning.slots ?? 36)
}

export function prepareForkedPathCheckpoint(g) {
  if (!isForkedPath(g) || !g.forkedPath) return
  g.forkedPath.schedule = forkedPathSchedule(g)
}

function entryTile(g, roadId) {
  const road = FORKED_PATH_ROADS.find(item => item.id === roadId) ?? FORKED_PATH_ROADS[1]
  return greatwoodEntryTile(g, road.entry)
}

export function spawnForkedUnit(g, spawn) {
  const stats = rules.wave.enemies[spawn.type] ?? rules.wave.enemies.raider
  const i = entryTile(g, spawn.road)
  const step = g.next?.[i] >= 0 ? g.next[i] : i
  const scale = forkedPathDifficultyScale(g)
  const hp = Math.max(1, Math.round((stats.hp ?? 100) * scale))
  const unit = {
    id: ++g.serial,
    type: spawn.type,
    i, to: step, p: 0,
    hp, max: hp,
    attack: Math.max(1, Math.round((stats.attack ?? 1) * (difficultyAttack(g)))),
    spawnedAt: g.tick,
    road: spawn.road,
    wave: spawn.wave,
    leak: spawn.leak ?? stats.leak ?? 1,
    spawnedTick: g.tick,
  }
  if (spawn.immune) unit.immune = spawn.immune
  if (stats.heal) unit.nextHealTick = g.tick + (stats.heal.intervalTicks ?? 60)
  g.units.push(unit)
  g.spawned++
  return unit
}

function difficultyAttack(g) {
  const normal = rules.wave.difficulties?.normal?.attack ?? 1
  const attack = rules.wave.difficulties?.[g?.difficulty]?.attack ?? normal
  return attack > 0 && normal > 0 ? attack / normal : 1
}

export function spawnScheduledForkedPath(g) {
  if (!isForkedPath(g) || g.phase !== 'play' || !g.forkedPath?.waveStarted) return 0
  const state = g.forkedPath
  const schedule = state.schedule ?? []
  let spawned = 0
  while (schedule.length && schedule[0].at <= state.combatTicks) {
    spawnForkedUnit(g, schedule.shift())
    spawned++
  }
  return spawned
}

export function tickForkedPathClock(g) {
  const state = g?.forkedPath
  if (!state || !isForkedPath(g) || g.phase !== 'play' || !state.waveStarted) return false
  const list = forkedPathWaves(g)
  const interval = Math.max(1, state.tuning.waveIntervalTicks ?? 900)
  const targetWave = Math.min(Math.max(0, list.length - 1), Math.floor((state.combatTicks ?? 0) / interval))
  let advanced = false
  if (targetWave > (g.wave ?? 0)) {
    g.wave = targetWave
    state.waveAdvancedAt = g.tick
    advanced = true
    const wave = list[targetWave]
    pushNotice(g, {
      kind: 'breach',
      text: 'Wave ' + (targetWave + 1) + ' begins' + (wave?.name ? ' · ' + wave.name : ''),
      code: 'waveBegins', params: { wave: targetWave + 1, name: wave?.name ?? '' },
    })
  }
  const grants = forkedPathGrantTicks(g)
  while ((state.nextGrant ?? 0) < grants.length && state.combatTicks >= grants[state.nextGrant]) {
    state.tuning.slots = (state.tuning.slots ?? 0) + (state.tuning.grantSlots ?? 4)
    g.gold = (g.gold ?? 0) + (state.tuning.grantGold ?? 18)
    state.nextGrant++
    pushNotice(g, {
      kind: 'bonus',
      text: 'Watch supplies · +' + (state.tuning.grantGold ?? 18) + ' gold, +' +
        (state.tuning.grantSlots ?? 4) + ' team slots',
      code: 'watchSupply', params: { gold: state.tuning.grantGold ?? 18, slots: state.tuning.grantSlots ?? 4 },
    })
  }
  spawnScheduledForkedPath(g)
  return advanced
}

export function finishForkedPathCombatTick(g) {
  if (!isForkedPath(g) || !g.forkedPath) return
  g.forkedPath.combatTicks = (g.forkedPath.combatTicks ?? 0) + 1
}

export function forkedPathRemaining(g) {
  let left = g.units.length
  for (const spawn of g.forkedPath.schedule ?? []) {
    if (spawn.wave > g.wave) break
    left++
  }
  return left
}

export function forkedPathVictoryReady(g) {
  if (!isForkedPath(g) || !g.forkedPath?.waveStarted) return false
  return g.phase === 'play' && g.forkedPath.schedule.length === 0 &&
    (g.units ?? []).length === 0 && g.hp > 0
}

export function completeForkedPath(g) {
  const state = g.forkedPath
  if (!state) return
  state.secured = true
  state.completed = true
  state.schedule = []
  state.burnFields = []
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  for (const h of g.party ?? []) {
    h.ready = g.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', text: 'The Forked Path is held', code: 'forkedPathHeld' })
}

// ---------- placement validation ----------

export function forkedPathPlacementError(g, towers, paths, next) {
  if (!isForkWorld(g)) return null
  const route = next ?? null
  if (route) {
    for (const entry of forkEntries(g)) {
      const tile = greatwoodEntryTile(g, entry)
      if (!(route[tile] >= 0)) return 'Keep a path open'
    }
    for (const u of g.units ?? []) {
      if (!(u.hp > 0) || u.structure) continue
      if (Number.isInteger(u.i) && !(route[u.i] >= 0)) return 'Keep a path open'
      if (Number.isInteger(u.to) && u.to !== u.i && !(route[u.to] >= 0)) return 'Keep a path open'
    }
  }
  if (paths) {
    for (const entry of forkEntries(g)) {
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

export function forkedPathPlacementWarning(g, tile, type) {
  if (!isForkWorld(g) || !Number.isInteger(tile)) return null
  const def = rules.towers[type]
  if (!def) return null
  const width = g.width ?? FORKED_PATH_WIDTH_FALLBACK
  const col = tile % width, row = Math.floor(tile / width)
  if (isAuraTower(type)) {
    const aura = def.levels[0]?.aura
    if (!aura) return null
    const radius = aura.radius ?? forkState(g)?.tuning?.auraRadius ?? 3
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
  if (!def.levels?.some(level => (level.attack ?? 0) > 0 || (level.magic ?? 0) > 0) &&
      !def.branches?.some(branch => (branch.attack ?? 0) > 0 || (branch.magic ?? 0) > 0))
    return null
  let radius = def.levels[0].range ?? 4
  const auraRadius = forkState(g)?.tuning?.auraRadius ?? 3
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
const FORKED_PATH_WIDTH_FALLBACK = 63

// ---------- timing / scripts / warnings ----------

export function forkedPathArrivalTicks(g, roadOrPacket, type = null) {
  if (!isForkWorld(g)) return Infinity
  const roadId = typeof roadOrPacket === 'string' ? roadOrPacket : roadOrPacket?.road ?? 'middle'
  const enemyType = type ?? roadOrPacket?.type ?? 'raider'
  const stats = rules.wave.enemies[enemyType] ?? rules.wave.enemies.raider
  const speed = Math.max(0.001, stats.speed ?? 0.075)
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

export function forkedPathScript(g, waveIndex = g.wave ?? 0) {
  const list = forkedPathWaves(g)
  if (!list.length) return []
  const index = Math.max(0, Math.min(list.length - 1, Number(waveIndex) || 0))
  return forkedPathWavePackets(g, index).map(packet => ({
    ...packet,
    arrivalTicks: forkedPathArrivalTicks(g, packet),
  }))
}

export function forkedPathNextTwo(g) {
  const list = forkedPathWaves(g)
  const current = forkedPathScript(g, g.wave ?? 0)
  const nextIndex = (g.wave ?? 0) + 1
  return {
    current: { wave: g.wave ?? 0, name: list[g.wave ?? 0]?.name ?? '', packets: current },
    next: nextIndex < list.length
      ? { wave: nextIndex, name: list[nextIndex]?.name ?? '', packets: forkedPathScript(g, nextIndex) }
      : null,
  }
}

export function forkedPathThreatened(g, leadTicks = 300) {
  const state = g.forkedPath
  if (!state?.waveStarted) return []
  const interval = state.tuning.waveIntervalTicks ?? 900
  const list = forkedPathWaves(g)
  const upcoming = []
  const firstWave = Math.max(0, Math.ceil((state.combatTicks ?? 0) / interval))
  for (let index = firstWave; index < list.length; index++) {
    const start = index * interval
    if (start - state.combatTicks > leadTicks) break
    for (const packet of forkedPathWavePackets(g, index)) {
      upcoming.push({
        wave: index, road: packet.road, type: packet.type, startTick: packet.startTick,
        arrivalTicks: forkedPathArrivalTicks(g, packet),
      })
    }
  }
  return upcoming
}

// ---------- routes / previews ----------

export function forkedPathRoutes(g, next = g.next) {
  if (!isForkWorld(g) || !Array.isArray(next)) return []
  const goal = sectorEnd(g)
  return forkRoads(g).map(road => {
    const start = greatwoodEntryTile(g, road.entry)
    const path = []
    const seen = new Set()
    let at = start
    for (let n = 0; n < boardTiles(g); n++) {
      if (!Number.isInteger(at) || at < 0 || at >= next.length || seen.has(at)) break
      seen.add(at)
      path.push(at)
      if (at === goal) break
      const step = next[at]
      if (!Number.isInteger(step) || step < 0 || step === at) break
      at = step
    }
    return { road: road.id, path }
  })
}

export function forkedPathRoutePreview(g, next, tile, type, tower = null) {
  if (!isForkWorld(g) || !Array.isArray(next)) return null
  const def = rules.towers?.[type] ?? null
  const stats = tower ? towerStats(tower) : (def?.branches?.find(b => b.id === null) ?? def?.levels?.[0])
  const reach = tower ? range(tower, g) : (def?.levels?.[0]?.range ?? 0)
  const routes = forkedPathRoutes(g, next)
  const covered = []
  if (Number.isInteger(tile) && reach > 0) {
    const tx = x(tile, g.width), ty = y(tile, g.width)
    const seen = new Set()
    for (const route of routes) {
      for (const i of route.path) {
        if (seen.has(i)) continue
        if (Math.hypot(x(i, g.width) - tx, y(i, g.width) - ty) <= reach) {
          seen.add(i)
          covered.push(i)
        }
      }
    }
  }
  return { routes, covered, reach }
}

// ---------- enemies: splits, healing, ground fire and towers ----------

export function spawnSplitOnDeath(g, u) {
  if (!isForkWorld(g) || !u || u.hp > 0 || u.splitDone) return []
  const stats = rules.wave.enemies?.[u.type]
  const split = stats?.split
  if (!split) return []
  u.splitDone = true
  const childStats = rules.wave.enemies?.[split.type]
  if (!childStats) return []
  const width = g.width
  const i = Number.isInteger(u.i) && u.i >= 0 && u.i < boardTiles(g) ? u.i : sectorEnd(g)
  let to = Number.isInteger(u.to) && u.to >= 0 && u.to < boardTiles(g) && u.to !== i ? u.to : i
  if (to === i && g.next?.[i] >= 0 && g.next[i] !== i) to = g.next[i]
  const scale = forkedPathDifficultyScale(g)
  const count = Math.max(1, Math.round(split.count ?? 1))
  const children = []
  for (let n = 0; n < count; n++) {
    const hp = Math.max(1, Math.round((childStats.hp ?? 1) * scale))
    const child = {
      id: ++g.serial,
      type: split.type,
      i, to,
      p: Number.isFinite(u.p) ? Math.max(0, Math.min(0.99, u.p)) : 0,
      hp, max: hp,
      attack: Math.max(1, Math.round((childStats.attack ?? 1) * difficultyAttack(g))),
      spawnedAt: g.tick,
      spawnedTick: g.tick,
      road: u.road,
      wave: u.wave,
      leak: childStats.leak ?? 1,
      parent: u.id,
      splitChild: true,
    }
    if (childStats.heal) child.nextHealTick = g.tick + (childStats.heal.intervalTicks ?? 60)
    g.units.push(child)
    children.push(child)
  }
  if (children.length) g.spawned += children.length
  return children
}

function tickHealers(g) {
  for (const u of [...(g.units ?? [])]) {
    if (!(u.hp > 0) || u.structure) continue
    const heal = rules.wave.enemies?.[u.type]?.heal
    if (!heal) continue
    const interval = Math.max(1, heal.intervalTicks ?? 60)
    if (!Number.isInteger(u.nextHealTick)) u.nextHealTick = g.tick
    if (g.tick < u.nextHealTick) continue
    u.nextHealTick = g.tick + interval
    const [ha, hb] = position(u, g.width)
    const targets = (g.units ?? []).filter(v => {
      if (v === u || !(v.hp > 0) || v.structure) return false
      if (v.type === 'healer' || rules.wave.enemies?.[v.type]?.heal) return false
      if (!(v.hp < v.max)) return false
      if (!isVisible(g, v.i)) return false
      const [va, vb] = position(v, g.width)
      return Math.hypot(va - ha, vb - hb) <= heal.radius
    }).sort((a, b) => (a.hp / Math.max(1, a.max)) - (b.hp / Math.max(1, b.max)) || a.id - b.id)
    let healed = false
    for (const v of targets) {
      const amount = Math.min(heal.amount, v.max - v.hp)
      if (!(amount > 0)) continue
      v.hp += amount
      v.healedTick = g.tick
      healed = true
    }
    if (healed) g.shots.push({
      point: [ha, hb], target: [ha, hb], tick: g.tick,
      color: '#7fd7a1', effect: 'heal', radius: heal.radius, life: 8,
    })
  }
}

function tickContinuousSlow(g) {
  const state = forkState(g)
  if (!state) return
  const bonuses = deriveWatchAuras(g)
  for (const tower of g.towers ?? []) {
    if (!tower || tower.fixed || tower.weapon || tower.borrowed || tower.building > 0 || (tower.hp != null && !(tower.hp > 0))) continue
    const stats = towerStats(tower)
    if (!(stats.continuousSlow > 0)) continue
    const bonus = bonuses.get(tower.id ?? tower.i) ?? null
    const reach = range(tower, g, bonus?.range ?? 0)
    const tx = x(tower.i, g.width), ty = y(tower.i, g.width)
    for (const u of g.units ?? []) {
      if (!(u.hp > 0) || u.structure || enemyImmune(u, 'ice')) continue
      if ((!isVisible(g, u.i) || !targetableUnit(g, u))) continue
      const [ua, ub] = position(u, g.width)
      if (Math.hypot(ua - tx, ub - ty) > reach) continue
      const current = (u.slowTicks ?? 0) > 0 ? (u.slow ?? 0) : 0
      const scaled = stats.continuousSlow * controlScale(u)
      if (scaled >= current) {
        u.slow = Math.max(current, scaled)
        u.slowTicks = 1
        u.slowedBy = tower.id ?? tower.i
      }
    }
  }
}

function tickBurnFields(g) {
  const state = forkState(g)
  if (!state) return
  const fields = Array.isArray(state.burnFields) ? state.burnFields : (state.burnFields = [])
  for (const field of fields) {
    if (!(field.ticks > 0)) continue
    const interval = Math.max(1, field.intervalTicks ?? 10)
    if (!Number.isFinite(field.nextTick)) field.nextTick = g.tick + interval
    field.ticks--
    while (field.nextTick <= g.tick && field.ticks >= 0) {
      field.nextTick += interval
      for (const u of g.units ?? []) {
        if (!(u.hp > 0) || u.structure || u.warded) continue
        if ((!isVisible(g, u.i) || !targetableUnit(g, u))) continue
        const [ua, ub] = position(u, g.width)
        if (Math.hypot(ua - field.a, ub - field.b) > field.radius) continue
        damage(u, { attack: 0, magic: field.magic }, undefined, undefined,
          { player: field.owner, source: 'tower' })
      }
    }
  }
  if (fields.some(f => !(f.ticks > 0))) state.burnFields = fields.filter(f => f.ticks > 0)
}

export function tickForkedPathEffects(g) {
  if (!isForkWorld(g) || g.phase !== 'play') return
  tickHealers(g)
  tickContinuousSlow(g)
  tickBurnFields(g)
}

function eligibleForkCandidate(g, tower, u, tx, ty, origin, reach) {
  if (!(u.hp > 0)) return null
  if (u.task === 'officer' || u.warded || u.locked || u.structure || u.arenaBoss) return null
  const finish = enemy(u).heroFinish ? 1 : 0
  if (!(u.hp > finish)) return null
  if ((!isVisible(g, u.i) || !targetableUnit(g, u))) return null
  const [ua, ub] = position(u, g.width)
  if (Math.hypot(ua - tx, ub - ty) > reach) return null
  const ray = attackRay(g, tower, u, origin)
  return ray?.clear ? { target: u, ray } : null
}

function forkedCandidates(g, tower, tx, ty, origin, reach) {
  const candidates = []
  for (const u of g.units ?? []) {
    const ray = eligibleForkCandidate(g, tower, u, tx, ty, origin, reach)
    if (ray) candidates.push(ray)
  }
  return candidates
}

function damageUnit(g, target, source, killer) {
  if (!target || !(target.hp > 0)) return
  damage(target, source, undefined, undefined, killer)
}

function pushField(g, tower, stats, a, b) {
  const state = forkState(g)
  if (!state || !stats.ground) return
  state.fieldSerial = (state.fieldSerial ?? 0) + 1
  state.burnFields ??= []
  state.burnFields.push({
    id: state.fieldSerial,
    a, b,
    radius: stats.ground.radius,
    magic: stats.ground.magic,
    ticks: stats.ground.ticks,
    intervalTicks: stats.ground.intervalTicks,
    nextTick: g.tick + Math.max(1, stats.ground.intervalTicks ?? 10),
    owner: tower.owner,
  })
}

function fireForkedBranch(g, tower, stats, bonus) {
  const tx = x(tower.i, g.width), ty = y(tower.i, g.width)
  const origin = muzzle(g, tower)
  const reach = range(tower, g, bonus?.range ?? 0)
  const delay = towerDelayWithAura(g, tower, stats.delay ?? 1, bonus)
  const color = rules.towers[tower.type]?.color ?? '#ffdb83'
  const killer = { player: tower.owner, source: 'tower' }
  const source = towerDamageWithAura(g, tower, stats, bonus)
  const candidates = forkedCandidates(g, tower, tx, ty, origin, reach)
  if (!candidates.length) return false
  const picked = chooseTowerCandidate(g, tower, candidates)
  if (!picked) return false
  const first = picked.target

  if (stats.shots > 1) {
    const ordered = [picked, ...orderTowerCandidates(g, tower, candidates.filter(c => c.target.id !== first.id))]
      .slice(0, Math.max(1, Math.round(stats.shots)))
    for (const entry of ordered) {
      damageUnit(g, entry.target, source, killer)
      g.shots.push({
        i: tower.i, tick: g.tick, color, effect: 'volley',
        ...endpoints(entry.ray), life: 5,
      })
    }
    tower.ready = g.tick + delay
    return true
  }

  if (stats.pierce) {
    const [ua, ub] = position(first, g.width)
    const dx0 = ua - tx, dy0 = ub - ty
    const len = Math.hypot(dx0, dy0)
    if (!(len > 1e-6)) return false
    const dx = dx0 / len, dy = dy0 / len
    const endPoint = { a: origin.a + dx * reach, b: origin.b + dy * reach, z: origin.z }
    const ray = traceShot(g, origin, endPoint, tower)
    const beamLength = reach * Math.max(0, Math.min(1, ray.fraction ?? 1))
    const width = stats.pierceWidth ?? 0.45
    const hits = []
    const seen = new Set()
    for (const u of g.units ?? []) {
      if (!(u.hp > 0) || seen.has(u.id)) continue
      if (u.task === 'officer' || u.warded || u.locked || u.structure || u.arenaBoss) continue
      const finish = enemy(u).heroFinish ? 1 : 0
      if (!(u.hp > finish) || (!isVisible(g, u.i) || !targetableUnit(g, u))) continue
      const [ua2, ub2] = position(u, g.width)
      const rx = ua2 - tx, ry = ub2 - ty
      const along = rx * dx + ry * dy
      if (along <= 0 || along > beamLength + 1e-6) continue
      const perp = Math.abs(rx * dy - ry * dx)
      if (perp > width && u.id !== first.id) continue
      const clear = attackRay(g, tower, u, origin)
      if (!clear.clear) continue
      seen.add(u.id)
      hits.push({ u, along, ray: clear })
    }
    hits.sort((a, b) => a.along - b.along || a.u.id - b.u.id)
    for (const hit of hits) damageUnit(g, hit.u, source, killer)
    g.shots.push({
      i: tower.i, tick: g.tick, color, effect: 'pierce', pierce: true,
      ...endpoints(ray), contacts: hits.map(hit => beamLength > 0 ? hit.along / beamLength : 0),
      life: 5,
    })
    tower.ready = g.tick + delay
    return hits.length > 0
  }

  if (stats.ground) {
    impact(g, first, source, g.width, killer)
    const [ca, cb] = position(first, g.width)
    pushField(g, tower, stats, ca, cb)
    g.shots.push({
      i: tower.i, tick: g.tick, color, effect: 'inferno', radius: stats.radius ?? stats.ground.radius,
      ...endpoints(picked.ray), life: 5,
    })
    tower.ready = g.tick + delay
    return true
  }

  if (stats.freezeTicks) {
    const radius = stats.radius ?? 2.4
    const [ca, cb] = position(first, g.width)
    const hits = []
    for (const u of g.units ?? []) {
      if (!(u.hp > 0) || u.structure || u.warded || u.locked || u.task === 'officer' || u.arenaBoss) continue
      if ((!isVisible(g, u.i) || !targetableUnit(g, u))) continue
      const [ua2, ub2] = position(u, g.width)
      if (Math.hypot(ua2 - ca, ub2 - cb) > radius) continue
      hits.push(u)
      damageUnit(g, u, source, killer)
      if (u.hp > 0 && !enemyImmune(u, 'ice') && !((u.freezeLockTick ?? -Infinity) > g.tick)) {
        u.stun = Math.max(u.stun ?? 0, controlTicks(u, stats.freezeTicks))
        u.freezeLockTick = g.tick + Math.round(stats.freezeLockTicks ?? 180)
        u.frozenTick = g.tick
      }
    }
    g.shots.push({
      i: tower.i, tick: g.tick, color: '#b6f2ff', effect: 'freeze', radius,
      ...endpoints(picked.ray), life: 6,
    })
    tower.ready = g.tick + delay
    return hits.length > 0
  }
  return fireOrdinaryWatchTower(g, tower, impact, bonus)
}

// Resolve one Forked Path tower shot, including trade towers, branches and
// targeted or untargeted behavior.
export function fireForkedTower(g, tower, impactFn = impact, bonus = towerAuraBonus(g, tower)) {
  if (!isForkWorld(g) || !tower || tower.weapon || tower.borrowed || isAuraTower(tower.type)) return false
  const stats = towerStats(tower)
  if (!((stats?.attack ?? 0) > 0 || (stats?.magic ?? 0) > 0)) return false
  if (stats?.continuousSlow > 0) return false
  const typeId = rules.towers[tower.type]?.id
  if (typeId === 'briar-patch' || typeId === 'skipping-bow' || typeId === 'thunder-bell')
    return fireWatchTower(g, tower, bonus)
  if (tower.branch) return fireForkedBranch(g, tower, stats, bonus)
  return fireOrdinaryWatchTower(g, tower, impactFn, bonus)
}

// Branch upgrade and targeting helpers shared with commands and UI.
export function forkBranchUpgrade(g, tower, branchId) {
  if (!isForkWorld(g) || !tower) return { error: 'Choose a tower' }
  const def = rules.towers?.[tower.type]
  if (!def?.branches?.length) return { error: 'Maximum level' }
  if (tower.branch) return { error: 'Maximum level' }
  if ((tower.level ?? 0) < def.levels.length - 1) return { error: 'Next level locked' }
  const branch = branchFor(tower, branchId)
  if (!branch) return { error: 'Unknown specialization' }
  return { branch, cost: branch.cost }
}

export function towerBranchLevel(tower) {
  if (!tower) return 0
  return tower.branch ? (rules.towers[tower.type]?.levels?.length ?? 3) + 1 : (tower.level ?? 0) + 1
}

export function towerBranchChoices(g, tower) {
  if (!isForkWorld(g) || !tower || tower.branch) return []
  const def = rules.towers?.[tower.type]
  if (!def?.branches?.length) return []
  if ((tower.level ?? 0) < def.levels.length - 1) return []
  return def.branches
}

export {
  deriveWatchAuras, watchAuraCoverage, blankGreatwoodMask, towerAura, towerPriority,
  towerBranchChoices as forkedPathBranchChoices,
}
