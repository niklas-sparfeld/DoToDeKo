// Headless AI players for balance runs. Bots only observe game state and issue
// ordinary validated `act` commands (never mutate `g` directly), so they play
// through the same rules as browser clients and the server.
import { availableGold } from '../public/gold.js'
import {
  rules, skill, skillDef, skillRank, skillRankLimit, towerStats, currentWave, waveScale,
  heroStats, difficultyStats,
} from '../public/config.js'
import { act, towerTotals } from '../public/actions.js'
import { buildingCap, builtBuilds, buildTime } from '../public/state.js'
import { isAct1, act1TowerActive, act1HasSlot, act1LocalTowers, act1TeamUsage } from '../public/act1.js'
import { usesBuildingShares, hasBuildingSlot, buildingSlotUsage } from '../public/building-slots.js'
import { availableCharacters, pending, ruinTile, towerLimit, towerAllowed, levelLimit } from '../public/expedition.js'
import { lightReady, siteApproach, waveStep, activeLightSite } from '../public/light.js'
import { isRookArena, rookTuning } from '../public/rook.js'
import { walkRoute, routeFor, closestGround } from '../public/pathing.js'
import { isGreatwood, GREATWOOD_MIDPOINT, GREATWOOD_WIDTH } from '../public/greatwood-map.js'
import { isThreeWatches, THREE_WATCHES_ENTRIES, THREE_WATCHES_ROADS } from '../public/three-watches-map.js'
import { isForkedPath, FORKED_PATH_ENTRIES, FORKED_PATH_ROADS } from '../public/forked-path-map.js'
import { isIronwood, IRONWOOD_ENTRIES, IRONWOOD_ROADS } from '../public/ironwood-map.js'
import { isGatheringStorm, GATHERING_STORM_ENTRIES, GATHERING_STORM_ROADS } from '../public/gathering-storm-map.js'
import { threeWatchesWavePackets } from '../public/three-watches.js'
import { forkedPathWavePackets } from '../public/forked-path.js'
import { ironwoodWavePackets, ironwoodRecipe, ironwoodRecipes, ironwoodRecipePreview, ironwoodSquareTiles, cleanupIronwoodProposals, isRecipeWorld, recipeState } from '../public/ironwood.js'
import { tradeFor, towerTrade, deriveWatchAuras, isResonatorDetector, watchTowerAura } from '../public/watch-trades.js'
import { detectorRange } from '../public/invisible.js'
import { rebalancedForest, forestColumn, forestRow, FOREST_EYE_RANGE } from '../public/forest-layout.js'
import { isVisible, isExplored } from '../public/explore.js'
import { campOpen, topAt } from '../public/voxel-world.js'
import { attackRay } from '../public/attack-ray.js'
import {
  W, H, x, y, cell, buildableAt, specialAt, sectorStart, sectorEnd, sectorWidth, sectorOf, position, globalTile, boardHeight,
  forestX, greatwoodKeepTile, greatwoodEntryTile, GREATWOOD_ENTRIES, mapAt, worldCell, fieldTile, boardTiles,
} from '../public/world.js'
import { botMove } from '../public/camp-ai.js'
import { isBuilderType } from '../public/builders.js'
import { pointOpen } from '../public/navigation.js'
import { radius as ringRadius, capture as ringCapture } from '../public/camp-map.js'
import { greatwoodRingAt, greatwoodSpawnOptions, greatwoodSeat, ringKnown, ringFriendlyOwned, greatwoodPhase, greatwoodSiegeState } from '../public/greatwood.js'
import { RIFLE } from '../public/rifle.js'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const distance = (a, b, c, d) => Math.sqrt((a - c) * (a - c) + (b - d) * (b - d))

// Terrain and buildability are static within one revealed world. Caching them
// per game avoids repeatedly rebuilding sector map keys inside candidate loops.
const worldCaches = new WeakMap()
function worldCache(g) {
  let cache = worldCaches.get(g)
  if (!cache || cache.frontier !== g.frontier || cache.width !== g.width || cache.seed !== g.seed) {
    cache = { frontier: g.frontier, width: g.width, seed: g.seed, special: new Map(), buildable: new Map() }
    worldCaches.set(g, cache)
  }
  return cache
}
function specialCached(g, tile) {
  const cache = worldCache(g)
  if (cache.special.has(tile)) return cache.special.get(tile)
  const value = specialAt(g, tile)
  cache.special.set(tile, value)
  return value
}
function buildableCached(g, tile) {
  const cache = worldCache(g)
  if (cache.buildable.has(tile)) return cache.buildable.get(tile)
  const value = buildableAt(g, tile)
  cache.buildable.set(tile, value)
  return value
}

const DEFAULT_SKILL_ORDER = [3, 0, 1, 2]

export function defaultPolicy(overrides = {}) {
  return {
    name: 'balanced',
    towerWeights: [1, 1, 1],
    upgradeBias: 1,
    hero: 0,
    skillOrder: DEFAULT_SKILL_ORDER,
    items: null,
    buildDuringCombat: true,
    castOrder: [3, 2, 1, 0],
    // Strong benchmark bots spend every available coin. Per-world budgets make
    // finishing a world rich a signal that the next one is undertuned.
    defenseMargin: 0,
    bankCap: 0,
    liquidateOld: true,
    diversity: 0,
    // Greatwood-only controls. Null strategy means adaptive/mixed for live
    // companions; the dedicated harness sets explicit strategy overrides.
    greatwoodStrategy: null,
    greatwoodAdapt: true,
    greatwoodScout: true,
    greatwoodIntercept: true,
    autoStart: true,
    ...overrides,
  }
}

// Pick an item matching the hero's main damage channel. Fang boosts physical,
// Prism boosts magic.
export function itemForHero(type, policy) {
  if (policy.items && policy.items[type] != null) return policy.items[type]
  const base = rules.loadouts.heroes[type]
  if (!base || !rules.loadouts.items.length) return 0
  if ((base.magic ?? 0) > (base.attack ?? 0))
    return rules.loadouts.items.findIndex((it) => it.magic > 0)
  return rules.loadouts.items.findIndex((it) => it.attack > 0)
}

function pathTiles(g, next = g.next) {
  const area = g.area
  if (area === 'ruins') {
    const depth = g.mode === 'journey' ? g.frontier : 1
    const path = []
    for (let col = 1; col < W - 1; col++) path.push(globalTile(g, 10 * W + col, depth))
    return path
  }
  const start = sectorStart(g), end = sectorEnd(g)
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) {
    const path = []
    const seen = new Set()
    for (const entry of (isGatheringStorm(g) ? GATHERING_STORM_ENTRIES : isIronwood(g) ? IRONWOOD_ENTRIES : isForkedPath(g) ? FORKED_PATH_ENTRIES : THREE_WATCHES_ENTRIES)) {
      let at = greatwoodEntryTile(g, entry)
      for (let n = 0; n < 2000 && at >= 0 && at < next.length && !seen.has(at); n++) {
        seen.add(at)
        if (at === end) break
        path.push(at)
        at = next[at]
      }
    }
    return path
  }
  // Lamp House waves leave at different shutters. The forward-most shutter is
  // shared by every wave, so plan the defense on that common approach instead
  // of stranding towers behind a later shutter.
  const shutter = g.light && g.depth === 9 && Array.isArray(g.light.sites)
    ? Math.min(...g.light.sites.map((site) => site.a)) : null
  const sectorX = x(start, g.width)
  const path = []
  const seen = new Set()
  let at = start
  while (at >= 0 && at < next.length && !seen.has(at)) {
    seen.add(at)
    if (at === end) break // reaching the keep removes raiders before towers fire
    if (shutter != null && x(at, g.width) - sectorX >= shutter) break
    path.push(at)
    at = next[at]
  }
  return path
}

function columnUnits(wave) {
  if (Array.isArray(wave?.groups)) {
    const list = []
    for (const group of wave.groups) {
      const pattern = group.pattern ?? ['raider']
      const total = pattern.length * (group.repeats ?? 1)
      for (let n = 0; n < total; n++)
        list.push({ type: pattern[n % pattern.length], cycle: Math.floor(n / pattern.length) })
    }
    return list
  }
  const pattern = wave?.pattern ?? ['raider']
  const total = pattern.length * (wave?.repeats ?? 1)
  const list = []
  for (let n = 0; n < total; n++)
    list.push({ type: pattern[n % pattern.length], cycle: Math.floor(n / pattern.length) })
  return list
}

// Public World 15 army view only: bots never read the hidden schedule.
function gatheringStormArmyPackets(g) {
  const state = g?.gatheringStorm
  if (!state) return []
  const gap = Math.max(1, Math.round(state.tuning?.releaseUnitGap ?? 5))
  const groupGap = Math.max(0, Math.round(state.tuning?.releaseGroupGap ?? 8))
  const packets = []
  const cursors = new Map(GATHERING_STORM_ROADS.map(road => [road.id, 0]))
  const groups = [...(state.army ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
  const knownByRoad = new Map(GATHERING_STORM_ROADS.map(road => [road.id, 0]))
  for (const group of groups) {
    const road = group.road ?? group.entry
    if (!['left', 'center', 'right'].includes(road)) continue
    const start = cursors.get(road) ?? 0
    cursors.set(road, start + group.count * gap + groupGap)
    knownByRoad.set(road, (knownByRoad.get(road) ?? 0) + group.count)
    packets.push({
      road, type: group.type, count: group.count,
      intervalTicks: gap, at: start / 20, leak: rules.wave.enemies?.[group.type]?.leak ?? 1,
    })
  }
  // Public map coverage: every approach can receive secret additions, so keep
  // at least a small ordinary infantry reserve on an otherwise empty road.
  for (const road of GATHERING_STORM_ROADS) {
    const missing = Math.max(0, 4 - (knownByRoad.get(road.id) ?? 0))
    if (!missing) continue
    packets.push({
      road: road.id, type: 'raider', count: missing,
      intervalTicks: gap, at: 0, leak: rules.wave.enemies?.raider?.leak ?? 1,
    })
  }
  return packets
}

// Build a compact bot damage model for a list of Three Watches packets.
// Packets arrive on several roads and with independent offsets; grouping by
// enemy type keeps potential totals accurate while first/last spawn markers
// preserve each pack's occupied window without expanding every unit.
function threeWatchesPacketProfile(g, packets, interval = 4, waveInterval = null) {
  if (!packets?.length) return null
  const e = rules.wave.enemies
  const sequence = [], types = new Map()
  let total = 0
  for (const packet of packets) {
    const source = e[packet.type]
    if (!source) continue
    const stats = { group: packet.type, speed: source.speed || 0.04, armor: source.armor ?? 0, resist: source.resist ?? 0 }
    const entry = types.get(packet.type) ?? { id: packet.type, ...stats, count: 0, hpTotal: 0 }
    const hp = Math.max(1, source.hp ?? 1)
    const count = Math.max(1, packet.count ?? 1)
    const tuning = (g.threeWatches ?? g.forkedPath ?? g.ironwood)?.tuning
    const waveTicks = waveInterval ?? tuning?.waveIntervalTicks ?? 900
    const start = packet.startTick != null
      ? packet.startTick - Math.max(0, Number(g.wave) || 0) * waveTicks
      : Math.round((packet.at ?? 0) * 20)
    const spawnAt = (n) => start + n * (packet.intervalTicks ?? 4)
    sequence.push({ ...stats, spawn: spawnAt(0) })
    if (count > 1) sequence.push({ ...stats, spawn: spawnAt(count - 1) })
    entry.count += count
    entry.hpTotal += hp * count
    total += count
    types.set(packet.type, entry)
  }
  if (!total) return null
  sequence.sort((a, b) => a.spawn - b.spawn)
  // Reuse the standard profile shape, then restore count-weighted speeds.
  const profile = makeWaveProfile(sequence, types, [], interval)
  profile.count = total
  let invSpeed = 0, speed = 0
  for (const type of types.values()) {
    invSpeed += type.count / Math.max(0.001, type.speed)
    speed += type.count * type.speed
  }
  profile.invSpeed = invSpeed / total
  profile.speed = speed / total
  return profile
}

function makeWaveProfile(sequence, types, extras, interval) {
  let count = sequence.length || 1
  let invSpeed = 0, speed = 0
  for (const stats of sequence) { invSpeed += 1 / stats.speed; speed += stats.speed }
  for (const extra of extras) count += extra.count
  const list = [...types.values()]
  const speeds = [], speedSlots = new Map()
  for (const stats of sequence) {
    let slot = speedSlots.get(stats.speed)
    if (slot === undefined) {
      slot = speeds.length
      speeds.push(stats.speed)
      speedSlots.set(stats.speed, slot)
    }
    stats.speedSlot = slot
  }
  return {
    sequence, types: list, count, extras, speeds,
    groups: new Map(list.map((type) => [type.id, type])),
    interval: Math.max(1, interval ?? 20),
    speed: speed / Math.max(1, sequence.length), invSpeed: invSpeed / Math.max(1, sequence.length),
    armor: 0, resist: 0,
  }
}

function threeWatchesRoadProfile(g, roadId, waveIndex = Math.max(0, Number(g.wave) || 0)) {
  const fork = isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
  const packets = (isGatheringStorm(g) ? gatheringStormArmyPackets(g)
    : isIronwood(g) ? ironwoodWavePackets(g, waveIndex)
      : isForkedPath(g) ? forkedPathWavePackets(g, waveIndex)
        : threeWatchesWavePackets(g, waveIndex))
    .filter(packet => packet.road === roadId)
  return threeWatchesPacketProfile(g, packets,
    fork ? 24 : (rules.wave.threeWatches?.pack?.intervalTicks ?? 4))
}

function threeWatchesRoutePaths(g, next = g.next) {
  const end = sectorEnd(g)
  const routes = []
  const roads = isGatheringStorm(g) ? GATHERING_STORM_ROADS : isIronwood(g) ? IRONWOOD_ROADS : isForkedPath(g) ? FORKED_PATH_ROADS : THREE_WATCHES_ROADS
  for (const road of roads) {
    const entry = road.entry
    let at = greatwoodEntryTile(g, entry)
    const seen = new Set(), path = []
    for (let n = 0; n < 2000 && at >= 0 && at < next.length && !seen.has(at); n++) {
      seen.add(at)
      if (at === end) break
      path.push(at)
      at = next[at]
    }
    routes.push({ road, path })
  }
  return routes
}

function waveProfile(g) {
  const finish = (sequence, types, extras, interval) => {
    let count = sequence.length || 1
    let invSpeed = 0, speed = 0
    for (const stats of sequence) { invSpeed += 1 / stats.speed; speed += stats.speed }
    for (const extra of extras) count += extra.count
    const list = [...types.values()]
    const speeds = [], speedSlots = new Map()
    for (const stats of sequence) {
      let slot = speedSlots.get(stats.speed)
      if (slot === undefined) {
        slot = speeds.length
        speeds.push(stats.speed)
        speedSlots.set(stats.speed, slot)
      }
      stats.speedSlot = slot
    }
    return {
      sequence, types: list, count, extras, speeds,
      groups: new Map(list.map((type) => [type.id, type])),
      interval: Math.max(1, interval ?? 20),
      speed: speed / Math.max(1, sequence.length), invSpeed: invSpeed / Math.max(1, sequence.length),
      armor: 0, resist: 0,
    }
  }
  if (g.area === 'ruins') {
    const e = rules.wave.enemies
    const sequence = []
    const types = new Map()
    const total = 12
    for (let n = 0; n < total; n++) {
      const id = n % 2 ? 'guard' : 'raider'
      const source = e[id]
      if (!source) continue
      const stats = { group: id, speed: source.speed || 0.07, armor: source.armor ?? 0, resist: source.resist ?? 0 }
      sequence.push(stats)
      const entry = types.get(id) ?? {
        id, ...stats, count: 0, hpTotal: 0,
      }
      const hp = Math.max(1, Math.round((source.hp ?? 100) * waveScale(g).healthScale))
      entry.count++
      entry.hpTotal += hp
      types.set(id, entry)
    }
    return finish(sequence, types, [], rules.wave.lane.interval)
  }
  if (isRookArena(g)) {
    const tuning = rookTuning()
    const e = rules.wave.enemies
    const sequence = [], types = new Map()
    const cycle = ['runner', 'raider', 'runner', 'guard']
    const scaling = difficultyStats(g).health ?? 1
    for (let n = 0; n < 12; n++) {
      const id = cycle[n % cycle.length]
      const source = e[id]
      if (!source) continue
      const stats = { group: id, speed: source.speed || 0.075, armor: source.armor ?? 0, resist: source.resist ?? 0 }
      sequence.push(stats)
      const entry = types.get(id) ?? { id, ...stats, count: 0, hpTotal: 0 }
      const hp = Math.max(1, Math.round((source.hp ?? 100) * tuning.streamHealth * scaling))
      entry.count++
      entry.hpTotal += hp
      types.set(id, entry)
    }
    return finish(sequence, types, [], tuning.streamInterval)
  }
  if (isGatheringStorm(g)) {
    return threeWatchesPacketProfile(g, gatheringStormArmyPackets(g), 24) ?? finish([], new Map(), [], 4)
  }
  if (isIronwood(g)) {
    const packets = ironwoodWavePackets(g, Math.max(0, Number(g.wave) || 0))
    return threeWatchesPacketProfile(g, packets, 24) ?? finish([], new Map(), [], 4)
  }
  if (isForkedPath(g)) {
    const packets = forkedPathWavePackets(g, Math.max(0, Number(g.wave) || 0))
    return threeWatchesPacketProfile(g, packets, 24) ?? finish([], new Map(), [], 4)
  }
  if (isThreeWatches(g)) {
    const packets = threeWatchesWavePackets(g, Math.max(0, Number(g.wave) || 0))
    return threeWatchesPacketProfile(g, packets, rules.wave.threeWatches?.pack?.intervalTicks ?? 4) ??
      finish([], new Map(), [], 4)
  }
  const wave = currentWave(g)
  const scaling = waveScale(g, wave)
  const sequence = []
  const types = new Map()
  const units = columnUnits(wave)
  const pattern = wave.pattern ?? ['raider']
  for (const unit of units) {
    const id = unit.type
    const base = rules.wave.enemies[id]
    if (!base) continue
    const stats = { group: id, speed: base.speed || 0.075, armor: base.armor ?? 0, resist: base.resist ?? 0 }
    sequence.push(stats)
    const entry = types.get(id) ?? { id, ...stats, count: 0, hpTotal: 0 }
    const rawHp = base.hp + unit.cycle * (wave.growth ?? 0)
    entry.count++
    entry.hpTotal += Math.max(1, Math.round(rawHp * scaling.healthScale))
    types.set(id, entry)
  }
  if (!sequence.length) {
    const base = rules.wave.enemies.guard ?? rules.wave.enemies.raider ?? { hp: 100, speed: 0.075, armor: 0, resist: 0 }
    const count = 4
    const hp = Math.max(1, Math.round((base.hp ?? 100) * scaling.healthScale))
    const entry = { id: 'patrol', group: 'patrol', speed: 0.085, armor: base.armor ?? 0, resist: base.resist ?? 0, count, hpTotal: hp * count }
    for (let n = 0; n < count; n++) {
      sequence.push({ group: 'patrol', speed: 0.085, armor: base.armor ?? 0, resist: base.resist ?? 0 })
    }
    types.set('patrol', entry)
  }
  const extras = []
  if (g.light) {
    const runner = rules.wave.enemies.runner
    if (runner && g.depth === 6) {
      const stats = { speed: runner.speed || 0.115, armor: runner.armor ?? 0, resist: runner.resist ?? 0 }
      const hp = Math.max(1, Math.ceil((runner.hp ?? 81) * scaling.healthScale / 2))
      extras.push({ group: 'bypass', stats, count: 6, interval: 6, start: [22, 10] })
      types.set('bypass', { id: 'bypass', group: 'bypass', ...stats, count: 6, hpTotal: hp * 6, extra: true })
    }
  }
  return finish(sequence, types, extras, wave.interval ?? 20)
}

// Total raw HP the next/current wave sends at the keep, using the same scaling
// formula as the simulation so economy decisions track catalog changes.
function waveThreat(g) {
  if (g.area === 'ruins') return 0
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) {
    const profile = waveProfile(g)
    let total = 0
    for (const type of profile.types) total += type.hpTotal
    return total
  }
  if (isRookArena(g)) {
    const tuning = rookTuning(), scaling = difficultyStats(g).health ?? 1
    const cycle = ['runner', 'raider', 'runner', 'guard']
    let total = 0
    for (let n = 0; n < 12; n++) {
      const source = rules.wave.enemies[cycle[n % cycle.length]]
      if (source) total += Math.max(1, Math.round(source.hp * tuning.streamHealth * scaling))
    }
    return total + Math.round((rules.wave.enemies.guard?.hp ?? 100) * tuning.streamHealth * scaling) * tuning.packSize
  }
  const wave = currentWave(g)
  const scaling = waveScale(g, wave)
  let total = 0
  for (const unit of columnUnits(wave)) {
    const stats = rules.wave.enemies[unit.type]
    if (!stats) continue
    const hp = stats.hp + unit.cycle * (wave.growth ?? 0)
    total += Math.max(1, Math.round(hp * scaling.healthScale))
  }
  return total
}

function watchAuraSources(g) {
  const radius = (g.threeWatches ?? g.forkedPath ?? g.ironwood ?? g.gatheringStorm)?.tuning?.auraRadius ??
    rules.wave.threeWatches?.auraRadius ?? rules.wave.forkedPath?.auraRadius ?? rules.wave.ironwood?.auraRadius ?? rules.wave.gatheringStorm?.auraRadius ?? 3
  const sources = []
  for (const t of g.towers ?? []) {
    if (!t || t.fixed) continue
    if (isRecipeWorld(g) && (t.weapon != null || t.borrowed)) continue
    if (t.building > 0 || (t.hp != null && !(t.hp > 0))) continue
    if (g.towerMove?.id === t.id && g.towerMove?.stage === 'carry') continue
    const aura = rules.towers[t.type]?.levels?.[0]?.aura
    if (!aura) continue
    sources.push({
      tile: t.i, kind: aura.kind, value: aura.value, radius,
      col: t.i % g.width, row: Math.floor(t.i / g.width),
    })
  }
  return sources
}

function mergeWatchBonus(bonus, aura) {
  const next = { range: bonus?.range ?? 0, delayReduction: bonus?.delayReduction ?? 0, damage: bonus?.damage ?? 0 }
  if (aura.kind === 'range') next.range = Math.max(next.range, aura.value)
  else if (aura.kind === 'delay') next.delayReduction = Math.max(next.delayReduction, aura.value)
  else if (aura.kind === 'damage') next.damage = Math.max(next.damage, aura.value)
  if (next.range === (bonus?.range ?? 0) &&
      next.delayReduction === (bonus?.delayReduction ?? 0) &&
      next.damage === (bonus?.damage ?? 0)) return null
  return next
}

function watchAuraBonusFrom(sources, tile, width = 155) {
  const col = tile % width, row = Math.floor(tile / width)
  let range = 0, delayReduction = 0, damage = 0
  for (const source of sources) {
    const radius = source.radius ?? 3
    if (Math.hypot(col - source.col, row - source.row) > radius) continue
    if (source.kind === 'range') range = Math.max(range, source.value)
    else if (source.kind === 'delay') delayReduction = Math.max(delayReduction, source.value)
    else if (source.kind === 'damage') damage = Math.max(damage, source.value)
  }
  return range || delayReduction || damage ? { range, delayReduction, damage } : null
}

function watchStatsWithAura(stats, bonus) {
  if (!bonus) return stats
  const factor = 1 + (bonus.damage ?? 0)
  return {
    ...stats,
    attack: (stats.attack ?? 0) * factor,
    magic: (stats.magic ?? 0) * factor,
    range: (stats.range ?? 0) + (bonus.range ?? 0),
    delay: bonus.delayReduction
      ? Math.max(1, Math.ceil((stats.delay ?? 1) * (1 - bonus.delayReduction)))
      : stats.delay,
  }
}

function activeTowerEntries(g) {
  const entries = []
  const watch = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
  const sources = watch ? watchAuraSources(g) : null
  for (const t of g.towers) {
    if (isAct1(g) && !act1TowerActive(g, t)) continue
    if (isRecipeWorld(g) && (t.weapon != null || t.borrowed)) continue
    if (recipeState(g) && !(t.weapon != null) && rules.towers[t.type]?.role === 'aura') {
      // Aura towers do not deal damage; keep them out of attack entries.
      if (!(towerStats(t).aura)) {} else continue
    }
    entries.push({
      tile: t.i, stats: towerStats(t), tower: t, type: t.type,
      ...(watch ? { auraBonus: watchAuraBonusFrom(sources, t.i, g.width) } : {}),
    })
  }
  return entries
}

// Build a timing model for one raider route. It includes terrain speed, turns,
// slow fields and every spawn in the wave so coverage, splash density and
// mazing route changes all compare against the same expected damage units.
function buildRouteModel(g, path, profile, entries) {
  const P = path.length
  const xs = new Float64Array(P)
  const ys = new Float64Array(P)
  const terrain = new Float64Array(P)
  const turnAt = new Float64Array(P)
  for (let k = 0; k < P; k++) {
    const pt = path[k]
    xs[k] = x(pt, g.width)
    ys[k] = y(pt, g.width)
    terrain[k] = specialCached(g, pt)?.speed ?? 1
  }
  const turnPause = rules.wave.turnPause ?? 12
  for (let k = 1; k < P - 1; k++) {
    const dx1 = xs[k] - xs[k - 1], dy1 = ys[k] - ys[k - 1]
    const dx2 = xs[k + 1] - xs[k], dy2 = ys[k + 1] - ys[k]
    if (dx1 * dx2 + dy1 * dy2 <= 0) turnAt[k] = turnPause
  }
  const slowPct = new Float64Array(P)
  for (const entry of entries) {
    const stats = entry.stats
    if (!(stats.slow > 0 && stats.slowTicks > 0)) continue
    const reach = (stats.range ?? 0) + (specialCached(g, entry.tile)?.range ?? 0) + (stats.radius ?? 0) * 0.35
    const tx = x(entry.tile, g.width), ty = y(entry.tile, g.width)
    for (let k = 0; k < P; k++) {
      if (distance(xs[k], ys[k], tx, ty) <= reach)
        slowPct[k] = Math.max(slowPct[k], stats.slow)
    }
  }
  const baseStep = new Float64Array(P)
  for (let k = 0; k < P; k++)
    baseStep[k] = 1 / (Math.max(0.05, terrain[k]) * (1 - Math.min(95, slowPct[k]) / 100))
  const prefixBase = new Float64Array(P + 1)
  const prefixTurns = new Float64Array(P + 1)
  for (let k = 0; k < P; k++) {
    prefixBase[k + 1] = prefixBase[k] + baseStep[k]
    prefixTurns[k + 1] = prefixTurns[k] + turnAt[k]
  }
  return {
    xs, ys, P, prefixBase, prefixTurns, densityCache: new Map(),
    scaledBases: new Map(), basesByProfile: new WeakMap(),
  }
}

function pathDensity(model, radius) {
  const key = Math.round(radius * 100)
  let list = model.densityCache.get(key)
  if (list) return list
  list = new Float64Array(model.P)
  for (let k = 0; k < model.P; k++)
    for (let j = 0; j < model.P; j++)
      if (distance(model.xs[k], model.ys[k], model.xs[j], model.ys[j]) <= radius)
        list[k]++
  model.densityCache.set(key, list)
  return list
}

function shotDamage(stats, type) {
  const raw = ((stats.attack ?? 0) * (100 - (type.armor ?? 0)) + (stats.magic ?? 0) * (100 - (type.resist ?? 0))) / 100
  return raw > 0 ? Math.max(1, Math.round(raw)) : 0
}

function watchShotDamage(stats, type, defId) {
  const shot = shotDamage(stats, type)
  if (!(shot > 0)) return 0
  // The Bell aims at the toughest enemy, so its huge bolt should not be
  // valued as if it could delete a pack of skitters at full 120 damage each.
  if (defId === 'thunder-bell' || stats.heaviest) {
    const hp = Math.max(1, (type.hpTotal ?? type.count ?? 1) / Math.max(1, type.count ?? 1))
    return Math.min(shot, hp)
  }
  return shot
}

// Effective damage one tower deals to each enemy group on this route. The
// total firing-time budget is split across spawns by time spent in range and
// capped per group when towers are combined, so overlapping coverage and
// overkill do not beat spreading DPS across the whole route and its bypasses.
const breakdownScratch = { runs: [], intervals: [], pool: [] }

function towerBreakdown(g, entry, model, profile) {
  const result = new Map()
  const watch = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
  const defId = entry.type != null ? rules.towers[entry.type]?.id
    : entry.tower ? rules.towers[entry.tower.type]?.id : null
  let stats = entry.stats
  if (watch && stats) stats = watchStatsWithAura(stats, entry.auraBonus)
  const P = model.P
  if (!(P > 0)) return result
  const tileRange = (stats.range ?? 0) + (specialCached(g, entry.tile)?.range ?? 0)
  const tx = x(entry.tile, g.width), ty = y(entry.tile, g.width)
  const runs = breakdownScratch.runs
  runs.length = 0
  let covered = 0
  let runStart = -1, runEnd = -1
  for (let k = 0; k < P; k++) {
    if (distance(model.xs[k], model.ys[k], tx, ty) <= tileRange) {
      covered++
      if (runStart < 0) runStart = k
      else if (k !== runEnd + 1) {
        runs.push(runStart, runEnd)
        runStart = k
      }
      runEnd = k
    }
  }
  if (runStart >= 0) runs.push(runStart, runEnd)
  if (!covered) return result
  let totalDamage = 0
  for (const type of profile.types)
    totalDamage += type.count * watchShotDamage(stats, type, defId)
  const averageDamage = totalDamage / profile.count
  if (!(averageDamage > 0)) return result
  const intervals = breakdownScratch.intervals
  const pool = breakdownScratch.pool
  intervals.length = 0
  let count = 0
  const addInterval = (start, end) => {
    if (!(end > start)) return
    let pair = pool[count]
    if (!pair) pair = pool[count] = [0, 0]
    count++
    pair[0] = start
    pair[1] = end
    intervals.push(pair)
  }
  let bases = model.basesByProfile.get(profile)
  if (!bases) {
    bases = profile.speeds.map((speed) => {
      let base = model.scaledBases.get(speed)
      if (!base) {
        const invSpeed = 1 / Math.max(0.001, speed)
        base = new Float64Array(P + 1)
        for (let k = 0; k <= P; k++) base[k] = model.prefixBase[k] * invSpeed
        model.scaledBases.set(speed, base)
      }
      return base
    })
    model.basesByProfile.set(profile, bases)
  }
  for (let n = 0; n < profile.sequence.length; n++) {
    const type = profile.sequence[n]
    const spawn = type.spawn ?? n * profile.interval
    const base = bases[type.speedSlot]
    for (let r = 0; r < runs.length; r += 2) {
      const a = runs[r], b = runs[r + 1]
      addInterval(spawn + base[a] + model.prefixTurns[a],
        spawn + base[b + 1] + model.prefixTurns[b + 1])
    }
  }
  const extras = profile.extras ?? []
  const extraOrigins = []
  for (const extra of extras) {
    let origin = 0
    if (extra.start) {
      let best = Infinity
      for (let k = 0; k < P; k++) {
        const d = distance(model.xs[k], model.ys[k], extra.start[0], extra.start[1])
        if (d < best) { best = d; origin = k }
      }
    }
    extraOrigins.push(origin)
    const invSpeed = 1 / Math.max(0.001, extra.stats.speed)
    for (let n = 0; n < extra.count; n++) {
      const spawn = n * extra.interval
      for (let r = 0; r < runs.length; r += 2) {
        const a0 = runs[r], b = runs[r + 1]
        const a = Math.max(a0, origin)
        if (b < origin || a > b) continue
        const baseStart = model.prefixBase[a] - model.prefixBase[origin]
        const baseEnd = model.prefixBase[b + 1] - model.prefixBase[origin]
        const turnStart = model.prefixTurns[a] - model.prefixTurns[origin]
        const turnEnd = model.prefixTurns[b + 1] - model.prefixTurns[origin]
        addInterval(spawn + baseStart * invSpeed + turnStart,
          spawn + baseEnd * invSpeed + turnEnd)
      }
    }
  }
  intervals.sort((a, b) => a[0] - b[0])
  let occupied = 0
  let openStart = -Infinity, openEnd = -Infinity
  for (let i = 0; i < intervals.length; i++) {
    const start = intervals[i][0], end = intervals[i][1]
    if (start > openEnd) {
      if (openEnd > openStart) occupied += openEnd - openStart
      openStart = start
      openEnd = end
    } else if (end > openEnd) openEnd = end
  }
  if (openEnd > openStart) occupied += openEnd - openStart
  if (!(occupied > 0)) return result
  let hits = 1
  const bounceCap = stats.bounces > 0 ? 1 + Math.round(stats.bounces) : 0
  const areaRadius = stats.radius > 0 ? stats.radius
    : bounceCap > 0 ? stats.bounceRange ?? 2 : 0
  if (areaRadius > 0 && P > 1) {
    const density = pathDensity(model, areaRadius)
    let averageDensity = 0
    for (let r = 0; r < runs.length; r += 2)
      for (let k = runs[r]; k <= runs[r + 1]; k++) averageDensity += density[k]
    averageDensity /= covered
    const travelBase = model.prefixBase[P] * profile.invSpeed + model.prefixTurns[P]
    const pathLength = Math.max(1, P)
    const spacing = Math.max(0.35, profile.interval * (pathLength / Math.max(1, travelBase)))
    const cap = bounceCap > 0 ? Math.min(profile.count, bounceCap) : Math.min(profile.count, 5)
    hits = Math.max(1, Math.min(cap, averageDensity / spacing))
  }
  const delay = Math.max(1, stats.delay ?? 1)
  const rootBonus = stats.rootTicks > 0 || defId === 'briar-patch'
    ? 1 + 1.5 * Math.min(1, (stats.rootTicks ?? 15) / delay) : 1
  const totalOutput = averageDamage * hits * (occupied / delay) * 0.85 * rootBonus
  const rawByGroup = new Map()
  let sumRaw = 0
  for (const type of profile.types) {
    if (type.extra) continue
    const invSpeed = 1 / Math.max(0.001, type.speed)
    let inRange = 0
    for (let r = 0; r < runs.length; r += 2) {
      const a = runs[r], b = runs[r + 1]
      inRange += (model.prefixBase[b + 1] - model.prefixBase[a]) * invSpeed +
        (model.prefixTurns[b + 1] - model.prefixTurns[a])
    }
    const shot = watchShotDamage(stats, type, defId)
    const raw = type.count * (shot / delay) * inRange
    rawByGroup.set(type.id, (rawByGroup.get(type.id) ?? 0) + raw)
    sumRaw += raw
  }
  for (let e = 0; e < extras.length; e++) {
    const extra = extras[e]
    const type = profile.groups.get(extra.group)
    if (!type) continue
    const invSpeed = 1 / Math.max(0.001, extra.stats.speed)
    const origin = extraOrigins[e]
    let inRange = 0
    for (let r = 0; r < runs.length; r += 2) {
      const a0 = runs[r], b = runs[r + 1]
      const a = Math.max(a0, origin)
      if (b < origin || a > b) continue
      inRange += (model.prefixBase[b + 1] - model.prefixBase[a]) * invSpeed +
        (model.prefixTurns[b + 1] - model.prefixTurns[a])
    }
    const shot = watchShotDamage(stats, extra.stats, defId)
    const raw = extra.count * (shot / delay) * inRange
    rawByGroup.set(extra.group, (rawByGroup.get(extra.group) ?? 0) + raw)
    sumRaw += raw
  }
  const scale = sumRaw > 0 ? totalOutput / sumRaw : 0
  if (!(scale > 0)) return result
  for (const [id, raw] of rawByGroup) result.set(id, raw * scale)
  return result
}

const potentialTotals = new Map()
function combinePotential(profile, breakdowns, extra = null) {
  const totals = potentialTotals
  totals.clear()
  for (const breakdown of breakdowns) {
    for (const [id, value] of breakdown) totals.set(id, (totals.get(id) ?? 0) + value)
  }
  if (extra) {
    for (const [id, value] of extra) totals.set(id, (totals.get(id) ?? 0) + value)
  }
  let total = 0
  for (const [id, value] of totals) {
    const group = profile.groups.get(id)
    if (!group) continue
    // Every leaked unit costs one heart regardless of its HP. This soft kill
    // estimate rewards covering every group and keeps diminishing returns for
    // overkill so strong bots still spend excess gold on depth or breadth.
    const hp = group.count > 0 ? group.hpTotal / group.count : 1
    const lethal = Math.max(1, group.count * hp)
    total += group.count * (1 - Math.exp(-value / lethal))
  }
  return total
}

function defensePotentialEntries(g, entries, path, profile, model = null, breakdowns = null) {
  const timing = model ?? buildRouteModel(g, path, profile, entries)
  const list = breakdowns ?? entries.map((entry) => towerBreakdown(g, entry, timing, profile))
  return combinePotential(profile, list)
}

function excludedTiles(g, h) {
  const blocked = new Set()
  for (const t of g.towers) blocked.add(t.i)
  for (const h2 of g.party) {
    if (!h2.active || h2.respawn) continue
    if (h2.i != null) blocked.add(h2.i)
    if (h2.to != null) blocked.add(h2.to)
    // Queueing builders share one treasury; do not race a teammate to the same site.
    for (const order of h2.orders ?? [])
      if (order.kind === 'build' && order.i != null && h2 !== h) blocked.add(order.i)
  }
  for (const u of g.units) {
    if (!(u.hp > 0)) continue
    if (u.i != null) blocked.add(u.i)
    if (u.to != null) blocked.add(u.to)
  }
  for (const u of g.allies) {
    if (!u.structure || !(u.hp > 0)) continue
    if (u.i != null) blocked.add(u.i)
  }
  if (h?.i != null) blocked.add(h.i)
  if (h?.to != null) blocked.add(h.to)
  return blocked
}

// Prefer extending a human line in either direction, then adjacent tiles.
// Keep the original route and damage scoring within those preferences.
function wallBias(g, bots) {
  const current = g.towers.filter(t => !isAct1(g) || act1TowerActive(g, t))
  const human = current.filter(t => t.owner && !bots.has(t.owner))
  const anchors = new Set((human.length ? human : current).map(t => t.i))
  const weights = new Map()
  for (const i of anchors) for (const d of [-1, 1, -g.width, g.width]) {
    const tile = i + d
    if (Math.abs(x(tile, g.width) - x(i, g.width)) > 1) continue
    const weight = anchors.has(i - d) ? 5 : 2
    weights.set(tile, Math.max(weights.get(tile) ?? 1, weight))
  }
  return weights
}


// ---------- Greatwood observation, scouting, building and combat ----------

export const GREATWOOD_STRATEGIES = ['home', 'split', 'mixed', 'unattended']
const GW_BAND_COLS = { north: [42, 60], centre: [21, 39], south: [1, 18] }
const GW_ALL_BANDS = ['north', 'centre', 'south']

export function greatwoodStrategyName(value) {
  return typeof value === 'string' && GREATWOOD_STRATEGIES.includes(value) ? value : null
}

export function greatwoodGroups(g) {
  const wave = currentWave(g) ?? {}
  const list = Array.isArray(wave.groups) && wave.groups.length
    ? wave.groups
    : [{ band: 'north', pattern: wave.pattern ?? ['raider'], repeats: wave.repeats ?? 1, delay: 0 }]
  return list.map((group, index) => ({
    ...group,
    band: GREATWOOD_ENTRIES.some(entry => entry.id === (group.band ?? group.entry))
      ? (group.band ?? group.entry) : 'north',
    index,
  }))
}

export function greatwoodAnnouncedBands(g) {
  const seen = new Set()
  const out = []
  for (const group of greatwoodGroups(g)) {
    if (seen.has(group.band)) continue
    seen.add(group.band)
    out.push(group.band)
  }
  return out.length ? out : [...GW_ALL_BANDS]
}

export function greatwoodKnownRings(g) {
  return (g.greatwood?.rings ?? []).filter(ring => ringKnown(g, ring))
}

function gwRingFor(g, band) {
  return (g.greatwood?.rings ?? []).find(ring => ring.id === band || ring.band === band) ??
    (g.greatwood?.rings ?? []).find(ring => ring.id === band)
}

function gwRingTile(g, ring) { return ring.b * g.width + ring.a }

export function greatwoodRegion(g, tile) {
  const col = x(tile, g.width) - forestX(g), row = y(tile, g.width)
  if (row >= forestRow(g, 124)) return 'home'
  if (col >= forestColumn(g, 40)) return 'north'
  if (col >= forestColumn(g, 21)) return 'centre'
  return 'south'
}

function gwHomeZone(g, tile) {
  const col = x(tile, g.width) - forestX(g), row = y(tile, g.width)
  return row >= forestRow(g, 118) || (row >= forestRow(g, 108) && col >= forestColumn(g, 24) && col <= forestColumn(g, 38))
}

function gwExplored(g, i) { return isExplored(g, 1, i) }

function gwNeighbors(g, i) {
  const width = g.width, col = x(i, width), row = y(i, width)
  const out = []
  if (col > 0) out.push(i - 1)
  if (col < width - 1) out.push(i + 1)
  if (row > 0) out.push(i - width)
  if (row < boardHeight(g) - 1) out.push(i + width)
  return out
}

const gwObservationCaches = new WeakMap()
function gwObservationCache(g) {
  const map = mapAt(g, 0)
  const towers = (g.towers ?? []).map(t => t.i).sort((a, b) => a - b).join(',')
  const signature = (g.greatwood?.explored ?? '') + '|' + map.seed + '|' + towers
  let cache = gwObservationCaches.get(g)
  if (!cache || cache.signature !== signature) {
    cache = {
      signature, map, frontiers: new Map(), explored: new Map(), forward: null,
      towerSet: new Set((g.towers ?? []).map(t => t.i)),
    }
    gwObservationCaches.set(g, cache)
  }
  return cache
}

function gwForwardObserved(g) {
  const cache = gwObservationCache(g)
  if (cache.forward !== null) return cache.forward
  const map = cache.map
  let found = false
  for (let i = 0; i < map.tree.length && !found; i++) {
    if (!gwIsExploredCached(g, cache, i)) continue
    if (!map.pathMask?.[i] || map.tree[i]) continue
    if (!gwHomeZone(g, i)) found = true
  }
  cache.forward = found
  return found
}

function gwIsExploredCached(g, cache, i) {
  let value = cache.explored.get(i)
  if (value === undefined) {
    value = gwExplored(g, i)
    cache.explored.set(i, value)
  }
  return value
}

function gwBandFrontierList(g, band, fallbackBand = null) {
  const cache = gwObservationCache(g)
  const key = fallbackBand ? '*' + fallbackBand : (band ?? '*')
  if (cache.frontiers.has(key)) return cache.frontiers.get(key)
  const map = cache.map
  const cols = band ? (GW_BAND_COLS[band] ?? [1, GREATWOOD_WIDTH - 2]) : [1, GREATWOOD_WIDTH - 2]
  const centerBand = fallbackBand ?? band
  const centerCols = centerBand ? (GW_BAND_COLS[centerBand] ?? [1, GREATWOOD_WIDTH - 2]) : [1, GREATWOOD_WIDTH - 2]
  const center = forestX(g) + (forestColumn(g, centerCols[0]) + forestColumn(g, centerCols[1])) / 2
  const list = []
  for (let col = forestX(g) + forestColumn(g, cols[0]); col <= forestX(g) + forestColumn(g, cols[1]); col++) {
    for (let row = 1; row < boardHeight(g) - 1; row++) {
      const i = row * g.width + col
      if (!gwIsExploredCached(g, cache, i) || map.tree[i] || cache.towerSet.has(i)) continue
      let hidden = 0
      for (const n of gwNeighbors(g, i)) if (!gwIsExploredCached(g, cache, n) && fieldTile(g, n)) hidden++
      if (!hidden) continue
      list.push({ i, col, row, hidden, path: map.pathMask?.[i] ? 1 : 0 })
    }
  }
  list.sort((a, b) => fallbackBand
    ? ((b.hidden * 2 + b.path * 5 - b.row * 3 - Math.abs(b.col - center) * 10) -
       (a.hidden * 2 + a.path * 5 - a.row * 3 - Math.abs(a.col - center) * 10)) || a.i - b.i
    : ((b.path * 45 - b.row * 4 + b.hidden * 2 - Math.abs(b.col - center) * 3) -
       (a.path * 45 - a.row * 4 + a.hidden * 2 - Math.abs(a.col - center) * 3)) || a.i - b.i)
  cache.frontiers.set(key, list)
  return list
}

function gwBandFrontier(g, band, idx = 0, exclude = null) {
  let list = gwBandFrontierList(g, band)
  if (!list.length) list = gwBandFrontierList(g, null, band)
  if (exclude != null && list.length) list = list.filter(entry => entry.i !== exclude)
  if (!list.length) return null
  const pick = list[idx]
  return pick?.i ?? null
}

export function greatwoodScoutTarget(g, h, seat, bot, policy) {
  const bands = greatwoodAnnouncedBands(g)
  const unknown = [...new Set(bands.length ? bands : GW_ALL_BANDS)]
    .filter(band => {
      const ring = gwRingFor(g, band)
      return !ring || !ringKnown(g, ring)
    })
  const scouts = (g.party ?? [])
    .filter(p => p.active !== false && !p.respawn && p.hp > 0 && !isBuilderType(p.type))
    .sort((a, b) => a.player - b.player)
  const scoutIndex = Math.max(0, scouts.findIndex(p => p.player === h.player))
  const stage = greatwoodPhase(g)
  if (stage !== 'opening') {
    if (policy.greatwoodScout !== false) {
      const bandList = bands.length ? bands : GW_ALL_BANDS
      for (const band of bandList) {
        for (let k = 0; k < 4; k++) {
          const tile = gwBandFrontier(g, band, k, h.i)
          if (tile != null && bot.gwScoutFailed !== tile + ':' + (g.greatwood?.explored ?? ''))
            return { band, tile, mode: 'scout' }
        }
      }
    }
    if (h.type === 'ranger') {
      const foe = gwRangerVisibleFoe(g, h)
      if (foe) return { band: bands[0] ?? 'centre', tile: null, mode: 'foe', foe }
      return { band: bands[0] ?? 'centre', tile: null, mode: 'hold' }
    }
    const tile = gwCommonStagingTile(g)
    return { band: bands[0] ?? 'centre', tile, mode: 'stage' }
  }
  if (policy.greatwoodScout !== false) {
    const ordered = unknown.length ? unknown : []
    for (let offset = 0; offset < ordered.length; offset++) {
      const band = ordered[(scoutIndex + offset) % ordered.length]
      const baseIndex = Math.floor((scoutIndex + offset) / Math.max(1, ordered.length))
      for (let k = 0; k < 4; k++) {
        const tile = gwBandFrontier(g, band, baseIndex + k, h.i)
        if (tile != null && bot.gwScoutFailed !== tile + ':' + (g.greatwood?.explored ?? ''))
          return { band, tile, mode: 'scout' }
      }
    }
    // If the assigned band's frontier was rejected, try every announced band.
    if (unknown.length) for (const band of [...new Set([...bands, ...GW_ALL_BANDS])]) {
      if (!bands.includes(band)) continue
      for (let k = 0; k < 4; k++) {
        const tile = gwBandFrontier(g, band, k, h.i)
        if (tile != null && bot.gwScoutFailed !== tile + ':' + (g.greatwood?.explored ?? ''))
          return { band, tile, mode: 'scout' }
      }
    }
  }
  if (h.type === 'ranger') {
    const chosen = gwRangerRingTarget(g, h, bot)
    if (chosen && ringKnown(g, chosen)) return { band: chosen.band, ring: chosen, tile: gwRingTile(g, chosen), mode: 'ring' }
    for (const band of bands) {
      const ring = gwRingFor(g, band)
      if (ring && ringKnown(g, ring)) return { band, ring, tile: gwRingTile(g, ring), mode: 'ring' }
    }
  }
  const point = gwDefensivePoint(g, h, policy, bands)
  return { band: bands[0] ?? 'centre', tile: point, mode: 'stage' }
}

function gwRingApproachTile(g, ring) {
  const map = mapAt(g, 0)
  const offsets = [[-3, 0], [-2, 0], [-2, -1], [-2, 1], [-3, -1], [-3, 1], [-1, 0], [0, -2], [0, 2]]
  let best = null, bestScore = -Infinity
  for (const [da, db] of offsets) {
    const col = ring.a + da, row = ring.b + db
    if (col < 1 || col >= g.width - 1 || row < 1 || row >= boardHeight(g) - 1) continue
    const i = row * g.width + col
    if (!gwExplored(g, i) || map.tree[i]) continue
    const score = (map.pathMask?.[i] ? 20 : 0) - Math.hypot(da, db)
    if (score > bestScore) { bestScore = score; best = i }
  }
  return best ?? (ringKnown(g, ring) ? gwRingTile(g, ring) : null)
}

function gwCommonStagingTile(g) {
  const map = mapAt(g, 0)
  const keep = greatwoodKeepTile(g)
  const kx = x(keep, g.width), ky = y(keep, g.width)
  let best = null, bestScore = -Infinity
  for (let row = Math.max(1, ky - 28); row <= Math.min(boardHeight(g) - 2, ky - 3); row++) {
    for (let col = Math.max(1, kx - 8); col <= Math.min(g.width - 2, kx + 8); col++) {
      const i = row * g.width + col
      if (!gwExplored(g, i) || map.tree[i]) continue
      const score = (map.pathMask?.[i] ? 30 : 0) + row * 0.5 - Math.abs(col - kx) * 2
      if (score > bestScore) { bestScore = score; best = i }
    }
  }
  if (best != null) return best
  for (const [da, db] of [[0, -2], [0, -3], [-1, -2], [1, -2], [0, -4]]) {
    const col = kx + da, row = ky + db
    if (col < 1 || col >= g.width - 1 || row < 1 || row >= boardHeight(g) - 1) continue
    const i = row * g.width + col
    if (gwExplored(g, i) && !map.tree[i]) return i
  }
  return keep
}

function gwDefensiveRing(g, h, bands) {
  const known = greatwoodKnownRings(g)
  if (!known.length) return null
  // Keep the Rifleman's anchored ring alive while the hero intercepts its
  // approach; once the Rifleman is down (or absent), pick the most urgent
  // announced ring (falling back to public progress order).
  const ranger = (g.party ?? []).find(p => p !== h && p.type === 'ranger' && !p.respawn && p.hp > 0)
  const anchored = ranger
    ? known.filter(r => Math.hypot(r.a - ranger.a, r.b - ranger.b) <= 5)
      .sort((a, b) => Math.hypot(a.a - ranger.a, a.b - ranger.b) -
        Math.hypot(b.a - ranger.a, b.b - ranger.b))[0]
    : null
  if (anchored) return anchored
  const announced = known.filter(r => bands.includes(r.band))
  return (announced.length ? announced : known)
    .slice()
    .sort((a, b) => a.progress - b.progress ||
      ((a.band === bands[0]) ? -1 : 0) - ((b.band === bands[0]) ? -1 : 0) ||
      a.id.localeCompare(b.id))[0] ?? null
}

function gwDefensivePoint(g, h, policy, bands) {
  const ring = gwDefensiveRing(g, h, bands)
  if (ring && ringKnown(g, ring)) return gwRingApproachTile(g, ring) ?? gwCommonStagingTile(g)
  return gwCommonStagingTile(g)
}

function gwInterceptPoint(g, h, bands, policy = {}) {
  const strategy = gwEffectiveStrategy(g, policy, h.player)
  if (policy.greatwoodIntercept === false || strategy === 'unattended') return null
  const ring = gwDefensiveRing(g, h, bands)
  if (!ring || !ringKnown(g, ring)) return null
  const entry = GREATWOOD_ENTRIES.find(e => e.id === ring.band) ?? GREATWOOD_ENTRIES[0]
  const dx = forestX(g) + entry.a - ring.a, dy = entry.b - ring.b
  const len = Math.hypot(dx, dy)
  if (!(len > 0.01)) return null
  const distance = Math.min(20, len * 0.45)
  const point = [ring.a + dx / len * distance, ring.b + dy / len * distance]
  return { a: point[0], b: point[1], ring }
}

function gwMoveHeroPoint(g, seat, h, bot, a, b) {
  const key = Math.round(a) + ':' + Math.round(b) + ':' + g.wave + ':' + g.phase
  const nearDest = bot.gwPatrolDest &&
    Math.hypot(h.a - bot.gwPatrolDest[0], h.b - bot.gwPatrolDest[1]) < 1.2
  if (bot.gwPatrolKey === key && (h.destination || nearDest)) return true
  const error = act(g, { kind: 'move', i: worldCell(g, a, b), a, b, nearest: true }, undefined, seat)
  if (error) return false
  bot.gwPatrolKey = key
  bot.gwPatrolDest = h.destination ? [...h.destination] : [a, b]
  return true
}

function gwMoveHero(g, seat, h, bot, tile, policy) {
  if (tile == null || !fieldTile(g, tile)) return false
  const a = x(tile, g.width), b = y(tile, g.width)
  if (h.destination && Math.hypot(h.destination[0] - a, h.destination[1] - b) < 0.08) return true
  if (!h.destination && Math.hypot(h.a - a, h.b - b) < 0.35) return true
  const error = act(g, { kind: 'move', i: tile, a, b }, undefined, seat)
  if (error) {
    bot.gwScoutFailed = tile + ':' + (g.greatwood?.explored ?? '')
    return false
  }
  bot.gwScoutFailed = null
  return true
}

function gwPathSteps(next, start, goal, width, maxSteps = 20000) {
  if (!Array.isArray(next) || start == null || start < 0 || start >= next.length || next[start] < 0) return Infinity
  let at = start, steps = 0
  const seen = new Set()
  for (let n = 0; n < maxSteps; n++) {
    if (at === goal) return steps
    if (seen.has(at)) return Infinity
    seen.add(at)
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) return Infinity
    const fromA = at % width, fromB = Math.floor(at / width)
    const toA = to % width, toB = Math.floor(to / width)
    steps += Math.abs(toA - fromA) + Math.abs(toB - fromB) > 1 ? Math.SQRT2 : 1
    at = to
  }
  return Infinity
}

function gwRangerInput(g, seat, h, bot, { targetTile = null, targetPoint = null, foe = null, stop = 0.32 } = {}) {
  let da = 0, db = 0
  const ta = targetPoint?.[0] ?? (targetTile != null ? x(targetTile, g.width) : null)
  const tb = targetPoint?.[1] ?? (targetTile != null ? y(targetTile, g.width) : null)
  if (ta != null && tb != null) {
    const d = Math.hypot(ta - h.a, tb - h.b)
    if (d > stop) {
      const goal = targetTile ?? worldCell(g, ta, tb) ?? h.i
      const paths = walkRoute(g, goal, g.towers, true)
      let point = [ta, tb]
      if (Number.isInteger(h.i) && paths[h.i] >= 0 && paths[h.i] !== h.i) {
        const nextTile = paths[h.i]
        if (nextTile === goal) point = [ta, tb]
        else point = [x(nextTile, g.width), y(nextTile, g.width)]
      } else if (!(h.i === goal && d <= 1.5)) {
        point = closestGround(paths, h, ta, tb, g)
      }
      const dx = point[0] - h.a, dy = point[1] - h.b, len = Math.hypot(dx, dy) || 1
      const speed = 0.15
      da = dx / len * speed
      db = dy / len * speed
  }
  }
  const speed = 0.15
  let yaw = da || db ? Math.atan2(da, -db) : h.yaw ?? 0
  let pitch = 0
  let fire = false
  let reload = false
  const moving = !!(da || db)
  if (foe) {
    const dx = foe.a - h.a, dy = foe.b - h.b
    const d = Math.hypot(dx, dy)
    const floor = topAt(g, foe.a, foe.b, 0.16)
    const z = Number.isFinite(floor) ? floor : 0
    yaw = Math.atan2(dx, -dy)
    pitch = Math.atan2(z + 0.3 - ((Number.isFinite(h.z) ? h.z : 0) + 0.53), Math.max(0.1, d))
    const clear = d <= RIFLE.range && attackRay(g, h, foe).clear
    const empty = (h.ammo ?? RIFLE.magazine) <= 0 || (h.reload ?? 0) > 0
    if (!empty && clear && g.phase === 'play') {
      if (h.weapon && h.weapon !== 'ak') {
        const cycle = h.weapon === 'pistol' ? 7 : h.weapon === 'awp' ? 30 : h.weapon === 'pump' ? 15 : 9
        fire = (bot.gwPulse ?? 0) === 0
        bot.gwPulse = ((bot.gwPulse ?? 0) + 1) % cycle
      } else if ((bot.gwBurstPause ?? 0) > 0) bot.gwBurstPause--
      else {
        fire = true
        bot.gwBurst = (bot.gwBurst ?? 0) + 1
        if (bot.gwBurst >= 6) { bot.gwBurst = 0; bot.gwBurstPause = 18 }
      }
    } else {
      bot.gwPulse = 0
      bot.gwBurstPause = 0
      bot.gwBurst = 0
    }
    if (empty || (!fire && (h.ammo ?? RIFLE.magazine) < RIFLE.magazine * 0.3)) reload = true
  } else {
    bot.gwBurstPause = 0
    bot.gwBurst = 0
    if ((h.ammo ?? RIFLE.magazine) < RIFLE.magazine * 0.5 || (h.reload ?? 0) > 0) reload = true
    if (!da && !db && ta != null && tb != null) {
      const dx = ta - h.a, dy = tb - h.b
      if (dx || dy) yaw = Math.atan2(dx, -dy)
    }
  }
  if (foe && targetTile != null && Math.hypot(ta - h.a, tb - h.b) <= 1.2) {
    // Hold the ring while shooting; movement is unnecessary at capture range.
    da = db = 0
  }
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const forward = clamp((sin * da - cos * db) / speed, -1, 1)
  const right = clamp((cos * da + sin * db) / speed, -1, 1)
  const error = act(g, {
    kind: 'campInput',
    input: {
      yaw: clamp(yaw, -Math.PI, Math.PI), pitch: clamp(pitch, -1.4, 1.4),
      forward, right, fire, reload, jump: false,
      crouch: !!foe && !moving, slow: false,
    },
  }, undefined, seat)
  return error === undefined
}

function gwRangerVisibleFoe(g, h) {
  return g.units
    .filter(u => u.hp > 0 && (u.task === 'bearer' || (u.structure && u.siege && !u.warded)) && isVisible(g, u.i))
    .sort((a, b) =>
      distance(h.a, h.b, a.a, a.b) - distance(h.a, h.b, b.a, b.b) || (a.id ?? 0) - (b.id ?? 0))[0] ?? null
}

function gwRangerRingTarget(g, h, bot) {
  const rings = g.greatwood?.rings ?? []
  const known = rings.filter(ring => ringKnown(g, ring))
  if (!known.length) return null
  const now = bot.loopTick ?? 0
  const visibleBearers = g.units.filter(u => u.hp > 0 && u.task === 'bearer' && isVisible(g, u.i))
  const needSecond = !g.greatwood.holdBanked && known.filter(ringFriendlyOwned).length < 2
  const redCount = rings.filter(ring => ring.progress === -ringCapture).length
  const threat = visibleBearers.length > 0 ||
    g.units.some(u => u.hp > 0 && u.task !== 'bearer' && isVisible(g, u.i))
  let best = null, bestScore = -Infinity
  for (const ring of known) {
    const dist = distance(h.a, h.b, ring.a, ring.b)
    const inside = dist <= ringRadius
    const bearers = visibleBearers.filter(u => (u.ring ?? u.goal) === ring.id).length
    let score = 0
    if (ring.progress < ringCapture) score += 8
    if (ring.progress < 0) score += -ring.progress * 1.8
    if (ring.progress === -ringCapture) score += threat ? 20 : 130
    // Ownership persists after leaving. Rotate off an uncontested flag before
    // the proximity and target-retention bonuses can pin us there forever.
    if (needSecond && ringFriendlyOwned(ring) && !bearers) continue
    if (ring.progress === ringCapture) score += 4
    score += bearers * 90
    if (inside) score += threat ? 180 : 28
    if (redCount > 0 && ring.progress > -ringCapture && threat && !inside) {
      // While a threat is active, hold the last defensible ring before chasing
      // a distant lost one; once the field is safe, the red bonus above sends
      // the Rifleman back to recover it.
      score += ring.progress === ringCapture ? 110 : 55
    }
    if (redCount > 0 && ring.progress > -ringCapture && !threat) {
      // Safe recovery beats sitting on an uncontested held ring.
      score += ring.progress <= 0 ? 50 : 0
    }
    score -= dist / 14
    if (bot.gwRangerRing === ring.id && now < (bot.gwRangerRingUntil ?? 0)) score += 30
    const other = (g.party ?? []).find(p => p !== h && p.type === 'ranger' && !p.respawn && p.hp > 0)
    if (other && distance(other.a, other.b, ring.a, ring.b) <= 3.5 && ring.progress >= 0 && !bearers)
      score -= 14
    if (score > bestScore) { best = ring; bestScore = score }
  }
  if (best) {
    if (bot.gwRangerRing !== best.id) {
      bot.gwRangerRing = best.id
      bot.gwRangerRingUntil = now + 80
    } else bot.gwRangerRingUntil = now + 40
  }
  return best
}

function gwRangerPlanOrPlay(g, seat, h, bot, policy) {
  if (!isGreatwood(g) || !h || h.type !== 'ranger' || h.respawn) return false
  if (g.phase === 'plan') {
    const target = greatwoodScoutTarget(g, h, seat, bot, policy)
    if (target.mode === 'scout' || target.mode === 'ring') {
      gwRangerInput(g, seat, h, bot, { targetTile: target.tile, targetPoint: target.ring ? [target.ring.a, target.ring.b] : null, stop: target.mode === 'ring' ? 0.35 : 0.25 })
    } else if (target.tile != null) {
      gwRangerInput(g, seat, h, bot, { targetTile: target.tile, stop: 0.3 })
    }
    return true
  }
  if (g.phase !== 'play') return false
  const foe = gwRangerVisibleFoe(g, h)
  const stage = greatwoodPhase(g)
  if (stage !== 'opening') {
    if (foe) {
      gwRangerInput(g, seat, h, bot, {
        targetTile: worldCell(g, foe.a, foe.b), targetPoint: [foe.a, foe.b], foe, stop: 0.2,
      })
      return true
    }
    const goal = g.greatwood.siege?.active && siegeTarget(g)
    if (goal) {
      gwRangerInput(g, seat, h, bot, { targetTile: worldCell(g, goal.a, goal.b) })
      return true
    }
    const target = greatwoodScoutTarget(g, h, seat, bot, policy)
    if (target.mode === 'scout' && target.tile != null) {
      gwRangerInput(g, seat, h, bot, { targetTile: target.tile, stop: 0.28 })
      return true
    }
    const hold = gwCommonStagingTile(g)
    gwRangerInput(g, seat, h, bot, { targetTile: hold, targetPoint: [x(hold, g.width), y(hold, g.width)], stop: 0.3 })
    return true
  }
  const ring = gwRangerRingTarget(g, h, bot)
  if (ring) {
    const dist = distance(h.a, h.b, ring.a, ring.b)
    const point = [ring.a, ring.b]
    const bearerRing = foe && ((foe.ring ?? foe.goal) === ring.id || Math.hypot(foe.a - h.a, foe.b - h.b) < 8)
    gwRangerInput(g, seat, h, bot, {
      targetTile: gwRingTile(g, ring), targetPoint: point,
      foe: bearerRing ? foe : null, stop: 0.28,
    })
    return true
  }
  // No discovered ring yet: scout fair explored frontier while fighting off
  // any visible bearer that can be seen.
  const target = greatwoodScoutTarget(g, h, seat, bot, policy)
  gwRangerInput(g, seat, h, bot, {
    targetTile: target.tile, targetPoint: target.ring ? [target.ring.a, target.ring.b] : null,
    foe, stop: 0.3,
  })
  return true
}

function gwHeroTargetScore(g, h, u) {
  const width = g.width
  const [ua, ub] = position(u, width)
  const [ha, hb] = [h.a, h.b]
  const keep = greatwoodKeepTile(g)
  const kx = x(keep, width), ky = y(keep, width)
  const speed = rules.wave.enemies[u.type]?.speed ?? (u.task === 'bearer' ? 0.085 : 0.075)
  let score = 0
  if (u.structure && u.siege) {
    const d = Math.hypot(ua - ha, ub - hb)
    score = (u.structure === 'Nexus' ? 340 : 270) - d * 0.4
    return score
  }
  if (u.task === 'bearer') {
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    const remaining = ring ? Math.max(0, ringCapture + ring.progress) : ringCapture
    let eta = 360
    if (ring && ringKnown(g, ring)) {
      const ringTile = gwRingTile(g, ring)
      const paths = walkRoute(g, ringTile, g.towers, true)
      const steps = gwPathSteps(paths, u.i, ringTile, width)
      eta = Number.isFinite(steps) ? steps / speed : Math.hypot(ring.a - ua, ring.b - ub) / speed
    } else if (ring) {
      // Do not read unseen ring coordinates; use the visible bearer's distance
      // and the public progress/ownership state only.
      eta = (Math.hypot(ua - ha, ub - hb) + remaining * speed) / speed
    }
    score += 130 + 240 / (Math.max(0, eta) + remaining * 0.55 + 4)
  } else {
    const keepSteps = gwPathSteps(g.next, u.i, keep, width)
    const keepEta = Number.isFinite(keepSteps) ? keepSteps / speed : Math.hypot(ua - kx, ub - ky) / speed
    score += 210 / (keepEta + 2)
    score += Math.max(0, 24 - Math.hypot(ua - kx, ub - ky)) * 0.6
  }
  score -= Math.hypot(ua - ha, ub - hb) * 0.65
  if ((g.party ?? []).some(p => p !== h && p.type >= 0 && !p.respawn && p.target === u.id))
    score -= 70
  return score
}

function gwHeroPlayAct(g, seat, h, bot, policy) {
  const keep = greatwoodKeepTile(g)
  const kx = x(keep, g.width), ky = y(keep, g.width)
  const strategy = gwEffectiveStrategy(g, policy, seat)
  const intercept = policy.greatwoodIntercept !== false && strategy !== 'unattended'
  const visible = g.units.filter(u =>
    u.hp > 0 && !u.locked && !u.warded && isVisible(g, u.i))
  const enemies = visible.filter(u => {
    if (u.structure && u.siege) return !u.warded
    // Do not turn back across the whole map for a column still in the maze.
    if (g.greatwood.siege?.active && Math.hypot(h.a - kx, h.b - ky) > 28) return false
    if (!intercept) {
      const [ua, ub] = position(u, g.width)
      return Math.hypot(ua - kx, ub - ky) <= 9
    }
    if (u.task === 'bearer') return true
    const [ua, ub] = position(u, g.width)
    // Columns belong to home towers until they become keep leaks; chasing
    // them away from an approach leaves the bearers a free run.
    return Math.hypot(ua - kx, ub - ky) <= 28
  })
  const now = bot.loopTick ?? 0
  const current = enemies.find(u => u.id === bot.gwTargetId)
  let best = null, bestScore = -Infinity
  for (const unit of enemies) {
    const score = gwHeroTargetScore(g, h, unit)
    if (score > bestScore) { best = unit; bestScore = score }
  }
  let choice = best
  if (current) {
    const currentScore = gwHeroTargetScore(g, h, current)
    if (currentScore >= bestScore * 0.72 || now < (bot.gwTargetUntil ?? 0))
      choice = current
  }
  if (!choice) {
    bot.gwTargetId = null
    if (g.phase === 'play') {
      if (greatwoodPhase(g) !== 'opening') {
        const goal = g.greatwood.siege?.active && siegeTarget(g)
        if (goal) {
          gwMoveHeroPoint(g, seat, h, bot, goal.a + 2.5, goal.b)
          return true
        }
        const target = greatwoodScoutTarget(g, h, seat, bot, policy)
        if (target.mode === 'scout' && target.tile != null) {
          gwMoveHero(g, seat, h, bot, target.tile, policy)
          return true
        }
      }
      const bands = greatwoodAnnouncedBands(g)
      const interception = intercept && gwInterceptPoint(g, h, bands, policy)
      if (interception) gwMoveHeroPoint(g, seat, h, bot, interception.a, interception.b)
      else {
        const point = gwDefensivePoint(g, h, policy, bands)
        if (point != null) gwMoveHero(g, seat, h, bot, point, policy)
      }
    }
    return true
  }
  if (bot.gwTargetId !== choice.id || h.target !== choice.id) {
    if (act(g, { kind: 'attack', id: choice.id }, undefined, seat) !== undefined) {
      bot.gwTargetId = null
      return true
    }
    bot.gwTargetId = choice.id
    bot.gwTargetUntil = now + 70
    bot.gwPatrolKey = null
  } else if (now > (bot.gwTargetUntil ?? 0)) bot.gwTargetUntil = now + 40
  tryCast(g, seat, h, choice, policy)
  return true
}

function gwHeroAct(g, seat, h, bot, policy) {
  if (!isGreatwood(g) || !h || !(h.type >= 0) || h.respawn || !h.active || !(h.hp > 0)) return false
  if (g.phase === 'plan') {
    const target = greatwoodScoutTarget(g, h, seat, bot, policy)
    if (target.tile != null) gwMoveHero(g, seat, h, bot, target.tile, policy)
    return true
  }
  if (g.phase === 'play') return gwHeroPlayAct(g, seat, h, bot, policy)
  return false
}

export function greatwoodChooseSpawn(g, seat, h, bot = null) {
  if (!isGreatwood(g) || !h || !(h.respawn > 0)) return false
  const options = greatwoodSpawnOptions(g, h)
  if (!options.length) return false
  const pick = options[0]
  const entry = greatwoodSeat(g, seat)
  if (entry.spawn === pick.id) return false
  if (bot && pick.id === 'keep')
    gwNoteFallback(bot, g, 'spawn: no safe forward respawn site, falling back to keep')
  const error = act(g, { kind: 'spawn', site: pick.id }, undefined, seat)
  if (error) {
    if (bot) bot.gwSpawnError = error
    return false
  }
  if (bot) bot.gwSpawnChoice = pick.id
  return true
}

// ---------- Greatwood building planner ----------

function gwProfileForGroup(g, group, wave) {
  const scaling = waveScale(g, wave)
  const pattern = Array.isArray(group.pattern) && group.pattern.length ? group.pattern : (wave.pattern ?? ['raider'])
  const repeats = group.repeats ?? wave.repeats ?? 1
  const growth = wave.growth ?? 0
  const interval = Math.max(1, Math.round(wave.interval ?? 20))
  const sequence = [], types = new Map(), speeds = [], speedSlots = new Map()
  const addUnit = (id, type, cycle, countCycle) => {
    const base = rules.wave.enemies[id]
    if (!base) return
    const speed = id === 'bearer' ? 0.085 : (base.speed || 0.075)
    let slot = speedSlots.get(speed)
    if (slot === undefined) { slot = speeds.length; speeds.push(speed); speedSlots.set(speed, slot) }
    const stats = { group: type, speed, armor: base.armor ?? 0, resist: base.resist ?? 0, speedSlot: slot }
    sequence.push(stats)
    const rawHp = base.hp + cycle * growth
    const hp = Math.max(1, Math.round(rawHp * scaling.healthScale))
    const entry = types.get(type) ?? { id: type, group: type, speed, armor: stats.armor, resist: stats.resist, count: 0, hpTotal: 0 }
    entry.count++
    entry.hpTotal += hp
    types.set(type, entry)
  }
  for (let cycle = 0; cycle < repeats; cycle++)
    for (const id of pattern) addUnit(id, id, cycle)
  if (!sequence.length) return null
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.task !== 'bearer' || !isVisible(g, u.i)) continue
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    if (!ring || ring.band !== group.band) continue
    addUnit(u.type ?? 'guard', 'bearer', 0)
  }
  let speedSum = 0, invSpeed = 0
  for (const stats of sequence) { speedSum += stats.speed; invSpeed += 1 / stats.speed }
  return {
    sequence, types: [...types.values()], count: sequence.length, extras: [], speeds,
    groups: new Map([...types.values()].map(type => [type.id, type])),
    interval, speed: speedSum / sequence.length, invSpeed: invSpeed / sequence.length,
    armor: 0, resist: 0,
  }
}

function gwRoutePath(g, next, band) {
  if (!Array.isArray(next) || next.length < boardTiles(g)) return []
  const entry = GREATWOOD_ENTRIES.find(item => item.id === band) ?? GREATWOOD_ENTRIES[0]
  let at = greatwoodEntryTile(g, entry)
  const end = sectorEnd(g)
  const seen = new Set(), path = []
  for (let n = 0; n < boardTiles(g); n++) {
    if (!Number.isInteger(at) || at < 0 || at >= next.length || seen.has(at)) break
    seen.add(at)
    if (gwExplored(g, at)) path.push(at)
    if (at === end) break
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) break
    at = to
  }
  return path
}

function gwEntriesFor(g) {
  return activeTowerEntries(g)
}

function gwBuildContext(g, entries, next = g.next, groups = greatwoodGroups(g), wave = currentWave(g)) {
  const items = []
  for (const group of groups) {
    const path = gwRoutePath(g, next, group.band)
    if (!path.length) continue
    const profile = gwProfileForGroup(g, group, wave)
    if (!profile || !profile.count) continue
    const model = buildRouteModel(g, path, profile, entries)
    const breakdowns = entries.map(entry => towerBreakdown(g, entry, model, profile))
    const potential = combinePotential(profile, breakdowns)
    items.push({ band: group.band, group, path, pathSet: new Set(path), profile, model, breakdowns, potential })
  }
  const bands = []
  for (const item of items) if (!bands.includes(item.band)) bands.push(item.band)
  const totalPotential = items.reduce((sum, item) => sum + item.potential, 0)
  const bandFields = new Map()
  const total = boardTiles(g)
  for (const band of bands) {
    const field = new Float32Array(total).fill(99)
    const sources = []
    for (const item of items) if (item.band === band)
      for (const tile of item.path) if (field[tile] > 0) { field[tile] = 0; sources.push(tile) }
    for (let head = 0; head < sources.length; head++) {
      const at = sources[head], col = x(at, g.width), row = y(at, g.width)
      const d = field[at]
      for (let db = -1; db <= 1; db++) for (let da = -1; da <= 1; da++) {
        if (!da && !db) continue
        const na = col + da, nb = row + db
        if (na < 0 || na >= g.width || nb < 0 || nb >= boardHeight(g)) continue
        const n = nb * g.width + na
        const nd = d + (da && db ? 1.414 : 1)
        if (nd + 0.01 < field[n]) { field[n] = nd; sources.push(n) }
      }
    }
    bandFields.set(band, field)
  }
  return { items, bands, totalPotential, bandFields, entries, wave }
}

function gwReservationTiles(g) {
  const tiles = new Set()
  const add = (tile, type) => {
    if (!Number.isInteger(tile) || !Number.isInteger(type)) return
    if ((g.towers ?? []).some(t => t.i === tile)) return
    tiles.add(tile + ':' + type)
  }
  for (const h of g.party ?? []) {
    for (const order of h.orders ?? []) if (order.kind === 'build') add(order.i, order.type)
    if (h.blueprintMove && Number.isInteger(h.blueprintMove.i)) add(h.blueprintMove.i, h.blueprintMove.type ?? 0)
  }
  for (const job of g.blueprintJobs ?? []) if (job && job.kind === 'blueprint') add(job.i, job.type)
  return tiles
}

function gwReservationSignature(g) {
  const tiles = [...gwReservationTiles(g)].sort()
  return tiles.join(',')
}

function gwPendingCost(g) {
  let cost = 0
  const seen = new Set()
  const add = (tile, type) => {
    if (!Number.isInteger(tile) || !Number.isInteger(type) || seen.has(tile)) return
    if ((g.towers ?? []).some(t => t.i === tile)) return
    seen.add(tile)
    cost += rules.towers[type]?.levels?.[0]?.cost ?? 0
  }
  for (const h of g.party ?? [])
    for (const order of h.orders ?? []) if (order.kind === 'build') add(order.i, order.type)
  for (const job of g.blueprintJobs ?? []) if (job && job.kind === 'blueprint') add(job.i, job.type)
  return cost
}

function gwSlotsUsed(g) {
  const tiles = new Set((g.towers ?? []).filter(t => !t.fixed).map(t => t.i))
  for (const h of g.party ?? [])
    for (const order of h.orders ?? []) if (order.kind === 'build' && Number.isInteger(order.i)) tiles.add(order.i)
  for (const job of g.blueprintJobs ?? [])
    if (job && job.kind === 'blueprint' && Number.isInteger(job.i)) tiles.add(job.i)
  return tiles.size
}

function gwHumanTowers(g, policy, seat) {
  const current = (g.towers ?? []).filter(t => !isAct1(g) || act1TowerActive(g, t))
  if (policy.companions) return current.filter(t => t.owner && !policy.companions.has(t.owner))
  if (policy.humanSeats) {
    const seats = policy.humanSeats instanceof Set ? policy.humanSeats : new Set(policy.humanSeats)
    return current.filter(t => t.owner && seats.has(t.owner))
  }
  return []
}

function gwEffectiveStrategy(g, policy, seat) {
  const explicit = greatwoodStrategyName(policy.greatwoodStrategy) ??
    greatwoodStrategyName(policy.greatwood) ?? greatwoodStrategyName(policy.strategy)
  if (explicit) return explicit
  if (policy.companions && policy.greatwoodAdapt !== false) {
    const human = gwHumanTowers(g, policy, seat)
    if (human.length) {
      const forward = new Set()
      let home = 0
      for (const t of human) {
        if (gwHomeZone(g, t.i)) home++
        else forward.add(greatwoodRegion(g, t.i))
      }
      if (forward.size >= 2) return 'split'
      if (forward.size >= 1) return 'mixed'
      return home ? 'home' : 'mixed'
    }
  }
  return policy.greatwoodStrategy === 'unattended' ? 'unattended' : 'mixed'
}

function gwBandDistance(context, tile) {
  let best = Infinity, band = null
  for (const [name, field] of context.bandFields) {
    const d = field[tile] ?? 99
    if (d < best) { best = d; band = name }
  }
  return { distance: best, band }
}

function gwChosenForwardBands(g, policy, context, seat) {
  const strategy = gwEffectiveStrategy(g, policy, seat)
  const bands = context.bands.length ? context.bands : greatwoodAnnouncedBands(g)
  if (greatwoodPhase(g) === 'field' && (strategy === 'split' || strategy === 'mixed')) return bands
  if (strategy === 'split') return bands.slice(0, 2)
  if (strategy === 'mixed') return bands.slice(0, 1)
  return []
}

function gwStrategyWeight(g, tile, policy, seat, context) {
  const strategy = gwEffectiveStrategy(g, policy, seat)
  const row = y(tile, g.width)
  const home = gwHomeZone(g, tile)
  if (strategy === 'home' || strategy === 'unattended') {
    if (home) return 3.4
    return row >= forestRow(g, 90) ? 0.42 : 0.08
  }
  const chosen = gwChosenForwardBands(g, policy, context, seat)
  const { distance, band } = gwBandDistance(context, tile)
  const near = distance <= 6.5
  if (strategy === 'split') {
    if (home) return 0.2
    if (near && chosen.includes(band) && row < forestRow(g, 123)) return 3.5
    if (near) return 0.38
    return 0.12
  }
  // Mixed: one forward bend on the first known/announced lane, then a modest
  // common fallback around the merge and keep.
  if (greatwoodPhase(g) === 'field') return home ? 1 : near ? 3 : 0.16
  const forwardBuilt = (g.towers ?? []).some(t => !t.fixed && !gwHomeZone(g, t.i))
  if (!forwardBuilt && near && chosen.includes(band) && !home && row < forestRow(g, 123)) return 3.3
  if (forwardBuilt && home) return 2.7
  if (home) return 0.75
  if (near && chosen.includes(band)) return forwardBuilt ? 0.32 : 2.4
  return 0.16
}

function gwWallWeights(g, policy, seat) {
  const current = (g.towers ?? []).filter(t => !isAct1(g) || act1TowerActive(g, t))
  const human = gwHumanTowers(g, policy, seat)
  const anchors = new Set((human.length ? human : current).map(t => t.i))
  const weights = new Map()
  for (const i of anchors) for (const d of [-1, 1, -g.width, g.width]) {
    const tile = i + d
    if (Math.abs(x(tile, g.width) - x(i, g.width)) > 1) continue
    const weight = anchors.has(i - d) ? (human.length ? 6 : 4) : (human.length ? 3.2 : 2)
    weights.set(tile, Math.max(weights.get(tile) ?? 1, weight))
  }
  return weights
}

function gwExcludedTiles(g, h) {
  const blocked = new Set()
  for (const t of g.towers ?? []) blocked.add(t.i)
  for (const h2 of g.party ?? []) {
    if (!h2.active || h2.respawn) continue
    if (h2.i != null) blocked.add(h2.i)
    if (h2.to != null) blocked.add(h2.to)
    if (Array.isArray(h2.destination)) {
      const hit = worldCell(g, h2.destination[0], h2.destination[1])
      if (hit != null) blocked.add(hit)
    }
    for (const order of h2.orders ?? [])
      if (order.kind === 'build' && order.i != null && h2 !== h) blocked.add(order.i)
  }
  for (const job of g.blueprintJobs ?? []) if (job?.i != null) blocked.add(job.i)
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || !isVisible(g, u.i)) continue
    if (u.i != null) blocked.add(u.i)
    if (u.to != null) blocked.add(u.to)
  }
  for (const u of g.allies ?? []) {
    if (!u.structure || !(u.hp > 0)) continue
    if (u.i != null) blocked.add(u.i)
  }
  if (h?.i != null) blocked.add(h.i)
  if (h?.to != null) blocked.add(h.to)
  return blocked
}

const gwProposedRouteCache = new WeakMap()
function gwProposedRoute(g, tile) {
  const towerKey = (g.towers ?? []).map(t => t.i).sort((a, b) => a - b).join(',') + '|' + tile
  let cache = gwProposedRouteCache.get(g)
  if (!cache || cache.towers !== (g.towers ?? []).map(t => t.i).sort((a, b) => a - b).join(',')) {
    cache = { towers: (g.towers ?? []).map(t => t.i).sort((a, b) => a - b).join(','), results: new Map() }
    gwProposedRouteCache.set(g, cache)
  }
  if (cache.results.has(tile)) return cache.results.get(tile)
  const next = routeFor(g, [...(g.towers ?? []), { i: tile, type: 0 }], sectorEnd(g), false)
  const ok = GREATWOOD_ENTRIES.every(entry => next[greatwoodEntryTile(g, entry)] >= 0)
  const result = ok ? next : null
  cache.results.set(tile, result)
  return result
}

function gwChangedItems(g, context, tile, type, routeCache) {
  if (!context.items.some(item => item.pathSet.has(tile))) return context.items
  if (routeCache.has(tile)) return routeCache.get(tile)
  const next = gwProposedRoute(g, tile)
  const entries = context.entries
  if (!next) {
    routeCache.set(tile, null)
    return null
  }
  const items = []
  for (const item of context.items) {
    const path = gwRoutePath(g, next, item.band)
    if (!path.length) { routeCache.set(tile, null); return null }
    const model = buildRouteModel(g, path, item.profile, entries)
    const breakdowns = entries.map(entry => towerBreakdown(g, entry, model, item.profile))
    items.push({ ...item, path, pathSet: new Set(path), model, breakdowns })
  }
  routeCache.set(tile, items)
  return items
}

function gwPotentialWithCandidate(g, context, item, tile, base, changedItems, existingTowers) {
  const targetItems = changedItems ?? context.items
  const sameItem = (a, b) => a.band === b.band && a.group.index === b.group.index
  let total = 0
  for (const current of context.items) {
    const itemTarget = changedItems ? targetItems.find(candidate => sameItem(candidate, current)) : current
    if (!itemTarget) return -Infinity
    if (base.slow > 0) {
      const entries = [...context.entries, { tile, stats: base }]
      const model = buildRouteModel(g, itemTarget.path, current.profile, entries)
      const breakdowns = entries.map(entry => towerBreakdown(g, entry, model, current.profile))
      total += combinePotential(current.profile, breakdowns)
    } else {
      const breakdowns = itemTarget.breakdowns ?? current.breakdowns
      const candidateBreakdown = towerBreakdown(g, { tile, stats: base }, itemTarget.model, current.profile)
      total += combinePotential(current.profile, breakdowns, candidateBreakdown)
    }
  }
  return total - context.totalPotential
}

function greatwoodBuildChoices(g, h, policy, failed, context, state) {
  const cap = buildingCap(g, 0)
  if (usesBuildingShares(g) ? !hasBuildingSlot(g, h.player) : gwSlotsUsed(g) >= cap) return []
  const entries = context.entries
  const limit = towerLimit(g)
  const types = rules.towers
    .map((_, index) => index)
    .filter(index => index < limit && !rules.towers[index]?.detect && (policy.towerWeights[index] ?? 0) > 0)
  if (!types.length) return []
  const blocked = gwExcludedTiles(g, h)
  const wall = gwWallWeights(g, policy, h.player)
  const reachSet = new Set()
  let maxRange = 0
  for (const type of types) maxRange = Math.max(maxRange, rules.towers[type].levels[0].range)
  const reach = maxRange + 1.5
  for (const item of context.items) {
    for (const pt of item.path) {
      const px = x(pt, g.width), py = y(pt, g.width)
      for (let row = Math.max(0, Math.floor(py - reach)); row <= Math.min(boardHeight(g) - 1, Math.ceil(py + reach)); row++) {
        for (let col = Math.max(0, Math.floor(px - reach)); col <= Math.min(g.width - 1, Math.ceil(px + reach)); col++) {
          const tile = row * g.width + col
          if (distance(col, row, px, py) <= reach) reachSet.add(tile)
        }
      }
    }
  }
  const counts = rules.towers.map(() => 0)
  for (const t of g.towers) counts[t.type] = (counts[t.type] ?? 0) + 1
  const routeCache = new Map()
  const changedCache = new Map()
  const choices = []
  const tentative = []
  const heroTravelSpeed = Math.max(0.05, heroStats(h).speed ?? 0.24)
  const buildTicks = buildTime(g) ?? rules.wave.buildTicks ?? 40
  const pathTilesNow = new Set()
  for (const item of context.items) for (const tile of item.pathSet) pathTilesNow.add(tile)
  const efficiencyOf = (tile, type, base, weight, gain) => {
    const dist = distance(h.a, h.b, x(tile, g.width), y(tile, g.width))
    const travel = dist / heroTravelSpeed + buildTicks
    const strategyWeight = gwStrategyWeight(g, tile, policy, h.player, context)
    const bias = wall.get(tile) ?? 1
    return (gain * weight * strategyWeight * bias) / base.cost / (1 + travel / 800)
  }
  for (const type of types) {
    const base = rules.towers[type].levels[0]
    if (!base) continue
    const weight = (policy.towerWeights[type] ?? (watch && type >= 4 ? 0.8 : 1)) / (1 + (policy.diversity ?? 0) * counts[type])
    for (const tile of reachSet) {
      if (blocked.has(tile) || !buildableCached(g, tile) || !gwExplored(g, tile)) continue
      if (failed?.has && failed.has(tile + ':' + type)) continue
      if (!context.items.some(item => item.pathSet.has(tile)) && !gwNearBand(context, tile, reach)) continue
      const changesRoute = pathTilesNow.has(tile)
      if (changesRoute) {
        // Cheap upper bound first; only the strongest path-blocking bends
        // pay for full route recalculation.
        const gain = gwPotentialWithCandidate(g, context, context.items[0], tile, base, null, entries)
        if (!(gain > 0)) continue
        tentative.push({
          kind: 'build', i: tile, type, cost: base.cost,
          efficiency: efficiencyOf(tile, type, base, weight, gain),
          route: true, _base: base, _weight: weight,
        })
        continue
      }
      const gain = gwPotentialWithCandidate(g, context, context.items[0], tile, base, null, entries)
      if (!(gain > 0)) continue
      choices.push({
        kind: 'build', i: tile, type, cost: base.cost,
        efficiency: efficiencyOf(tile, type, base, weight, gain), route: false,
      })
    }
  }
  // Evaluate rerouting only for the best candidates of each tower type.
  const MAX_ROUTE_PER_TYPE = 24
  for (const type of types) {
    const list = tentative.filter(option => option.type === type)
      .sort((a, b) => b.efficiency - a.efficiency)
      .slice(0, MAX_ROUTE_PER_TYPE)
    for (const option of list) {
      let changedItems
      if (!changedCache.has(option.i)) changedCache.set(option.i, gwChangedItems(g, context, option.i, type, routeCache))
      changedItems = changedCache.get(option.i)
      if (!changedItems) continue
      const gain = gwPotentialWithCandidate(g, context, context.items[0], option.i, option._base, changedItems, entries)
      if (!(gain > 0)) continue
      choices.push({
        kind: 'build', i: option.i, type, cost: option.cost,
        efficiency: efficiencyOf(option.i, type, option._base, option._weight, gain),
        route: true,
      })
    }
  }
  return choices
}

function gwNearBand(context, tile) {
  for (const field of context.bandFields.values()) if ((field[tile] ?? 99) <= 6.5) return true
  return false
}

function greatwoodUpgradeChoices(g, h, policy, failed, context) {
  const choices = []
  for (const t of g.towers ?? []) {
    if (isAct1(g) && (!act1TowerActive(g, t) || t.fixed)) continue
    if (t.fixed) continue
    if (policy.companions && !policy.companions.has(t.owner)) continue
    if (failed?.has && failed.has('up:' + t.i)) continue
    const def = rules.towers[t.type]
    const next = def.levels[t.level + 1]
    if (!next || t.level + 1 >= levelLimit(g)) continue
    const cost = towerTotals(g, [t]).cost
    if (!(cost > 0)) continue
    const current = towerStats(t)
    let gain = 0
    for (const item of context.items) {
      const nextEntries = context.entries.map(entry =>
        entry.tile === t.i ? { ...entry, stats: next } : entry)
      let breakdowns
      if ((next.slow ?? 0) !== (current.slow ?? 0)) {
        const model = buildRouteModel(g, item.path, item.profile, nextEntries)
        breakdowns = nextEntries.map(entry => towerBreakdown(g, entry, model, item.profile))
      } else {
        breakdowns = item.breakdowns.slice()
        const index = context.entries.findIndex(entry => entry.tile === t.i)
        if (index >= 0) breakdowns[index] = towerBreakdown(g, { tile: t.i, stats: next }, item.model, item.profile)
      }
      gain += combinePotential(item.profile, breakdowns) - item.potential
    }
    if (!(gain > 0)) continue
    const weight = policy.towerWeights[t.type] ?? 1
    const strategyWeight = gwStrategyWeight(g, t.i, policy, h.player, context)
    const efficiency = (gain * weight * policy.upgradeBias * Math.pow(strategyWeight, 0.35)) / cost
    choices.push({ kind: 'upgrade', i: t.i, type: t.type, level: t.level, cost, efficiency })
  }
  return choices
}

function gwChoicePlacementLegal(g, h, tile, type) {
  const proposed = [...g.towers ?? [], { i: tile, type }]
  const next = routeFor(g, proposed, sectorEnd(g), false)
  for (const entry of GREATWOOD_ENTRIES) {
    if (!(next[greatwoodEntryTile(g, entry)] >= 0)) return false
  }
  const paths = walkRoute(g, sectorEnd(g), proposed, true)
  for (const ring of g.greatwood?.rings ?? []) {
    const ringTile = gwRingTile(g, ring)
    if (!(next[ringTile] >= 0) || !(paths[ringTile] >= 0)) return false
  }
  for (const p of g.party ?? []) {
    if (!p.active || p.respawn) continue
    if (p.type !== 'ranger' && Number.isFinite(p.a) && !pointOpen(g, paths, p.a, p.b)) return false
    if (Number.isInteger(p.i) && !(paths[p.i] >= 0)) return false
    if (Number.isInteger(p.to) && !(paths[p.to] >= 0)) return false
    if (p.destination && !pointOpen(g, paths, p.destination[0], p.destination[1])) return false
  }
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.structure) continue
    if (!isVisible(g, u.i)) continue
    if (Number.isInteger(u.i) && !(next[u.i] >= 0)) return false
    if (Number.isInteger(u.to) && u.to !== u.i && !(next[u.to] >= 0)) return false
  }
  return true
}

function gwNoteFallback(bot, g, reason) {
  bot.gwFallbackReasons ??= []
  const key = g.wave + ':' + g.phase + ':' + reason
  if (bot.gwFallbackLast === key) return
  bot.gwFallbackLast = key
  bot.gwFallbackReasons.push({ wave: g.wave, tick: g.tick, loopTick: bot.loopTick ?? 0, reason })
  if (bot.gwFallbackReasons.length > 20) bot.gwFallbackReasons.shift()
}

// Three Watches bots evaluate each road separately so a tower in one glade
// covers only that road's packets. The shared route model above handles
// single-lane worlds with much shorter paths.
function threeWatchesBuildContext(g, entries = activeTowerEntries(g), next = g.next) {
  const items = []
  for (const { road, path } of threeWatchesRoutePaths(g, next)) {
    if (!path.length) continue
    const profile = threeWatchesRoadProfile(g, road.id)
    if (!profile || !profile.count) continue
    const model = buildRouteModel(g, path, profile, entries)
    const breakdowns = entries.map(entry => towerBreakdown(g, entry, model, profile))
    const potential = combinePotential(profile, breakdowns)
    items.push({
      road: road.id, path, pathSet: new Set(path), profile, model, breakdowns, potential,
    })
  }
  return {
    items, entries, auras: watchAuraSources(g), wave: g.wave, width: g.width,
    totalPotential: items.reduce((sum, item) => sum + item.potential, 0),
  }
}

function watchSupportChoices(g, player, blocked, failed) {
  if (!rebalancedForest(g)) return []
  const waves = [g.wave, g.wave + 1]
  const packets = isThreeWatches(g) ? waves.flatMap(wave => threeWatchesWavePackets(g, wave))
    : isIronwood(g) ? waves.flatMap(wave => ironwoodWavePackets(g, wave))
      : isForkedPath(g) ? waves.flatMap(wave => forkedPathWavePackets(g, wave))
        : (g.gatheringStorm?.army ?? []).filter(group => group.type === 'shade')
  const threats = packets.filter(packet => packet.protection || packet.type === 'shade')
  if (!threats.length) return []
  const map = mapAt(g, 0)
  const towers = g.towers.filter(tower => !tower.fixed && !tower.weapon && !tower.borrowed && tower.hp !== 0)
  const bonuses = deriveWatchAuras(g)
  const attacks = towers.filter(tower => !tower.building && (towerStats(tower).attack || towerStats(tower).magic))
  const allowed = rules.towers.flatMap((definition, type) =>
    towerAllowed(g, type, player) ? [{ definition, type }] : [])
  const distanceTiles = (first, second) =>
    Math.hypot(x(first, g.width) - x(second, g.width), y(first, g.width) - y(second, g.width))
  const choices = []
  for (const { road, path } of threeWatchesRoutePaths(g)) {
    const localThreats = threats.filter(packet => packet.road === road.id)
    if (!localThreats.length) continue
    const gladePath = path.filter(tile => map.gladeMask[tile])
    const inReach = (tile, radius) => gladePath.some(cell => distanceTiles(tile, cell) <= radius)
    const firing = attacks.filter(tower => inReach(tower.i, towerStats(tower).range ?? 0))
    const marks = new Set(firing.flatMap(tower =>
      [towerTrade(tower.type), ...(bonuses.get(tower.id ?? tower.i)?.trades ?? [])].filter(Boolean)))
    const needsMarks = localThreats.some(packet => packet.protection) && marks.size < 2
    const detection = localThreats.some(packet => packet.type === 'shade') &&
      !towers.some(tower => {
        const radius = detectorRange(g, { ...tower, building: 0 })
        return radius && inReach(tower.i, radius)
      })
    if (!needsMarks && !detection) continue
    for (const { definition, type } of allowed) {
      const stats = definition.levels[0]
      const aura = watchTowerAura(g, type)
      const detector = detection && (definition.detect || isResonatorDetector(g, type))
      const addTrade = needsMarks && definition.trade && !marks.has(definition.trade)
      if (!detector && !addTrade) continue
      if (addTrade && !detector && towers.some(tower => tower.building && tower.type === type &&
          inReach(tower.i, aura?.radius ?? stats.range ?? 0))) continue
      let best = null
      for (const tile of gladePath) {
        const col = x(tile, g.width), row = y(tile, g.width)
        for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [2, 0]]) {
          const site = worldCell(g, col + da, row + db)
          if (site == null || !map.gladeMask[site] || blocked.has(site) || failed?.has(site + ':' + type) ||
              !buildableCached(g, site) || path.includes(site)) continue
          const radius = detector ? (aura?.radius ?? FOREST_EYE_RANGE) : (stats.range ?? aura?.radius ?? 0)
          const affected = firing.filter(tower => distanceTiles(site, tower.i) <= radius).length
          if (!detector && aura && !affected) continue
          const coverage = gladePath.filter(cell => distanceTiles(site, cell) <= radius).length
          if (!coverage) continue
          const efficiency = 1e4 + (detector ? 100 : 0) + coverage + affected * 2
          if (!best || efficiency > best.efficiency)
            best = { kind: 'build', i: site, type, cost: stats.cost, efficiency }
        }
      }
      if (best) choices.push(best)
    }
  }
  return choices
}

function threeWatchesBuildChoices(g, h, policy, failed, context) {
  const canBuild = usesBuildingShares(g) ? hasBuildingSlot(g, h.player)
    : builtBuilds(g, h.player) < buildingCap(g, h.player)
  if (!canBuild) return []
  const limit = towerLimit(g)
  const types = rules.towers
    .map((_, index) => index)
    .filter(index => index < limit && !rules.towers[index]?.detect && towerAllowed(g, index, h.player) &&
      (policy.towerWeights[index] ?? (index >= 4 ? 0.8 : 1)) > 0)
  if (!types.length || !context.items.length) return []
  const blocked = excludedTiles(g, h)
  const bias = policy.companions && wallBias(g, policy.companions)
  const allyTiles = new Set()
  for (const u of g.allies) if (u.structure && u.i != null) allyTiles.add(u.i)
  const counts = rules.towers.map(() => 0)
  for (const t of g.towers) counts[t.type] = (counts[t.type] ?? 0) + 1
  let maxRange = 0
  for (const type of types) maxRange = Math.max(maxRange, rules.towers[type].levels[0].range ?? 0)
  const reach = maxRange + 1.5 + (types.some(type => rules.towers[type]?.levels?.[0]?.aura) ? 3 : 0)
  const nearTiles = new Map()
  for (const item of context.items) {
    const near = new Set()
    for (const pt of item.path) {
      const px = x(pt, g.width), py = y(pt, g.width)
      const firstCol = Math.max(0, Math.floor(px - reach))
      const lastCol = Math.min(g.width - 1, Math.ceil(px + reach))
      const firstRow = Math.max(0, Math.floor(py - reach))
      const lastRow = Math.min(boardHeight(g) - 1, Math.ceil(py + reach))
      for (let row = firstRow; row <= lastRow; row++) {
        for (let col = firstCol; col <= lastCol; col++) {
          const tile = row * g.width + col
          if (distance(col, row, px, py) <= reach && !item.pathSet.has(tile)) near.add(tile)
        }
      }
    }
    const list = []
    for (const tile of near) {
      if (!buildableCached(g, tile)) continue
      list.push(tile)
    }
    nearTiles.set(item, list)
  }
  const choices = watchSupportChoices(g, h.player, blocked, failed)
  const auras = context.auras ?? []
  for (const type of types) {
    const base = rules.towers[type].levels[0]
    if (!base) continue
    const weight = (policy.towerWeights[type] ?? (type >= 4 ? 0.8 : 1)) /
      (1 + (policy.diversity ?? 0) * counts[type])
    if (base.aura) {
      const aura = watchTowerAura(g, type)
      if (aura.kind === 'detect') continue
      const radius = aura.radius ?? (g.threeWatches ?? g.forkedPath ?? g.ironwood ?? g.gatheringStorm)?.tuning?.auraRadius ?? 3
      const attackEntries = context.entries.filter(entry =>
        (entry.stats.attack ?? 0) > 0 || (entry.stats.magic ?? 0) > 0)
      if (!attackEntries.length) continue
      for (const item of context.items) {
        const gainByCoverage = new Map()
        for (const tile of nearTiles.get(item) ?? []) {
          if (blocked.has(tile) || allyTiles.has(tile)) continue
          if (failed?.size && failed.has(tile + ':' + type)) continue
          const col = tile % g.width, row = Math.floor(tile / g.width)
          const affected = []
          for (let idx = 0; idx < context.entries.length; idx++) {
            const entry = context.entries[idx]
            if (!((entry.stats.attack ?? 0) > 0 || (entry.stats.magic ?? 0) > 0)) continue
            const ec = entry.tile % g.width, er = Math.floor(entry.tile / g.width)
            if (Math.hypot(col - ec, row - er) > radius) continue
            const merged = mergeWatchBonus(entry.auraBonus, aura, radius)
            if (!merged) continue
            affected.push([idx, merged.range, merged.delayReduction, merged.damage])
          }
          if (!affected.length) continue
          const coverageKey = affected.map(a => a.join(':')).join('|')
          let gain = gainByCoverage.get(coverageKey)
          if (gain === undefined) {
            const modified = item.breakdowns.slice()
            for (const [idx, range, delayReduction, damage] of affected) {
              const entry = context.entries[idx]
              modified[idx] = towerBreakdown(g, {
                ...entry, auraBonus: { range, delayReduction, damage },
              }, item.model, item.profile)
            }
            gain = combinePotential(item.profile, modified) - item.potential
            gainByCoverage.set(coverageKey, gain)
          }
          if (!(gain > 0)) continue
          const efficiency = (gain * weight) / base.cost * (bias?.get(tile) ?? 1)
          choices.push({ kind: 'build', i: tile, type, cost: base.cost, efficiency })
        }
      }
      continue
    }
    for (const item of context.items) {
      for (const tile of nearTiles.get(item) ?? []) {
        if (blocked.has(tile) || allyTiles.has(tile)) continue
        if (failed?.size && failed.has(tile + ':' + type)) continue
        const entry = {
          tile, stats: base, type,
          auraBonus: watchAuraBonusFrom(auras, tile, g.width),
        }
        const breakdown = towerBreakdown(g, entry, item.model, item.profile)
        const gain = combinePotential(item.profile, item.breakdowns, breakdown) - item.potential
        if (!(gain > 0)) continue
        const efficiency = (gain * weight) / base.cost * (bias?.get(tile) ?? 1)
        choices.push({ kind: 'build', i: tile, type, cost: base.cost, efficiency })
      }
    }
  }
  return choices
}

function threeWatchesUpgradeChoices(g, h, policy, failed, context) {
  const choices = []
  for (const t of g.towers) {
    if (t.fixed) continue
    if (policy.companions && !policy.companions.has(t.owner)) continue
    if (failed?.size && failed.has('up:' + t.i)) continue
    const def = rules.towers[t.type]
    const next = def?.levels?.[t.level + 1]
    const branchOptions = (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && !t.branch && !next && def?.branches?.length
      ? def.branches.map(branch => ({ branch, next: branch, cost: branch.cost }))
      : next && t.level + 1 < levelLimit(g) ? [{ branch: null, next, cost: towerTotals(g, [t]).cost }] : []
    const current = towerStats(t)
    for (const option of branchOptions) {
      const nextStats = option.next
      const cost = option.cost
      if (!(cost > 0)) continue
      let gain = 0
      for (const item of context.items) {
        let breakdowns
        if ((nextStats.slow ?? 0) !== (current.slow ?? 0) || (nextStats.continuousSlow ?? 0) > 0) {
          const entries = context.entries.map(entry =>
            entry.tile === t.i ? { ...entry, stats: nextStats } : entry)
          const model = buildRouteModel(g, item.path, item.profile, entries)
          breakdowns = entries.map(entry => towerBreakdown(g, entry, model, item.profile))
        } else {
          breakdowns = item.breakdowns.slice()
          const index = context.entries.findIndex(entry => entry.tile === t.i)
          if (index >= 0)
            breakdowns[index] = towerBreakdown(g, { ...context.entries[index], stats: nextStats }, item.model, item.profile)
        }
        gain += combinePotential(item.profile, breakdowns) - item.potential
      }
      if (!(gain > 0)) continue
      const weight = policy.towerWeights[t.type] ?? (t.type >= 4 ? 0.8 : 1)
      const efficiency = (gain * weight * (policy.upgradeBias ?? 1)) / cost
      choices.push({
        kind: 'upgrade', i: t.i, type: t.type, level: t.level, cost, efficiency,
        ...(option.branch ? { branch: option.branch.id } : {}),
      })
    }
  }
  return choices
}

function tryIronwoodRecipe(g, seat, policy, bot, h) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state || policy.ironwoodRecipes === false) return false
  if ((h.orders?.length ?? 0) > 0 || h.destination) return false
  if ((state.recipePlans?.length ?? 0) > 0 || (state.proposals?.length ?? 0) > 0) return false
  const activeSeats = Math.max(1, new Set((g.party ?? []).map(p => p.player)).size)
  if ((state.weapons?.length ?? 0) + (state.recipePlans?.length ?? 0) >= activeSeats) return false
  const key = builderStructureKey(g, seat) + ':' + availableGold(g, seat) + ':' + (state.weapons?.length ?? 0)
  if (bot.ironwoodRecipeKey === key) return false
  bot.ironwoodRecipeKey = key
  const recipes = ironwoodRecipes(g)
  if (!recipes.length) return false
  const chosen = tradeFor(g, seat)
  const preferred = Array.isArray(policy.ironwoodRecipes) && policy.ironwoodRecipes.length
    ? policy.ironwoodRecipes : null
  const order = (preferred ?? recipes)
    .map(id => typeof id === 'string' ? recipes.find(r => r.id === id) : id)
    .filter(Boolean)
    .filter(recipe => !chosen || recipe.components.some(id => rules.towers.find(t => t.id === id)?.trade === chosen))
  if (!order.length) return false
  const map = mapAt(g, 0)
  const rotation = (state.weapons?.length ?? 0) + seat - 1
  const weaponCounts = new Map()
  for (const weapon of state.weapons ?? [])
    weaponCounts.set(weapon.recipe, (weaponCounts.get(weapon.recipe) ?? 0) + 1)
  const rotated = order.length > 1 ? order.map((_, i) => order[(i + rotation) % order.length]) : order
  const ordered = rotated.map((recipe, index) => ({ recipe, index }))
    .sort((a, b) => (weaponCounts.get(a.recipe.id) ?? 0) - (weaponCounts.get(b.recipe.id) ?? 0) ||
      a.index - b.index).map(entry => entry.recipe)
  const existingSquares = new Set((state.recipePlans ?? []).flatMap(plan => plan.tiles))
  for (const recipe of ordered) {
    for (const glade of map.glades ?? []) {
      const minA = Math.max(1, Math.floor(glade.cx - glade.rx))
      const maxA = Math.min(g.width - 3, Math.ceil(glade.cx + glade.rx))
      const minB = Math.max(1, Math.floor(glade.cy - glade.ry))
      const maxB = Math.min(boardHeight(g) - 3, Math.ceil(glade.cy + glade.ry))
      for (let b = minB; b <= maxB; b++) for (let a = minA; a <= maxA; a++) {
        const anchor = b * g.width + a
        const tiles = ironwoodSquareTiles(g, anchor)
        if (!tiles || tiles.some(tile => existingSquares.has(tile))) continue
        if (tiles.some(tile => g.towers.some(t => t.i === tile))) continue
        if (bot.failed?.has('recipe:' + recipe.id + ':' + anchor)) continue
        const preview = ironwoodRecipePreview(g, recipe.id, anchor, seat)
        if (!preview || preview.error || preview.invalid?.length || !preview.missing.length) continue
        if (preview.usingRecipePlan || availableGold(g, seat) < preview.cost) continue
        if (!hasBuildingSlot(g, seat, preview.missing.length)) continue
        const error = act(g, { kind: 'buildRecipe', recipe: recipe.id, i: anchor }, undefined, seat)
        if (!error) return true
        bot.failed ??= new Set()
        bot.failed.add('recipe:' + recipe.id + ':' + anchor)
      }
    }
  }
  return false
}

function threeWatchesBuilderAct(g, seat, policy, bot, h) {
  const stateKey = macroStateKey(g, seat)
  if (bot.macroKey === stateKey) return
  let reserve = 0
  if (policy.companions && g.party.some(p => p.type === -1 && !policy.companions.has(p.player))) {
    if (!g.towers.some(t => t.owner && !policy.companions.has(t.owner))) return
    reserve = rules.towers[0].levels[0].cost
  }
  bot.failed ??= new Set()
  if (tryIronwoodRecipe(g, seat, policy, bot, h)) {
    bot.macroKey = null
    bot.macroCache = null
    return
  }
  const structureKey = builderStructureKey(g, seat)
  if (!bot.macroCache || bot.macroCache.key !== structureKey ||
      bot.macroCache.failedSize !== bot.failed.size) {
    const entries = activeTowerEntries(g)
    const context = threeWatchesBuildContext(g, entries)
    const choices = [
      ...threeWatchesBuildChoices(g, h, policy, bot.failed, context),
      ...threeWatchesUpgradeChoices(g, h, policy, bot.failed, context),
    ].sort((a, b) => b.efficiency - a.efficiency)
    let threat = 0
    for (const item of context.items)
      for (const type of item.profile.types) threat += type.hpTotal
    bot.macroCache = {
      key: structureKey, failedSize: bot.failed.size, choices,
      threat, potential: context.totalPotential,
    }
  }
  const cache = bot.macroCache
  const margin = policy.defenseMargin ?? 0
  const comfortable = margin > 0 && cache.threat > 0 &&
    cache.potential >= cache.threat * margin
  const bankCap = policy.bankCap ?? 0
  if (comfortable && cache.choices[0]?.efficiency < 1e4 && !(availableGold(g, seat) > bankCap)) {
    bot.macroKey = stateKey
    return
  }
  if (!(availableGold(g, seat) > 0)) {
    bot.macroKey = stateKey
    return
  }
  const budgetGold = availableGold(g, seat) - reserve
  let choice = null
  for (const option of cache.choices) {
    if (option.cost > budgetGold) continue
    const key = option.kind === 'build' ? option.i + ':' + option.type
      : 'up:' + option.i + (option.branch ? ':' + option.branch : '')
    if (bot.failed.has(key)) continue
    choice = option
    break
  }
  if (!choice) {
    bot.macroKey = stateKey
    return
  }
  bot.lightIdleKey = null
  if (choice.kind === 'build') {
    const error = act(g, { kind: 'build', i: choice.i, type: choice.type }, undefined, seat)
    if (error) {
      bot.failed.add(choice.i + ':' + choice.type)
      bot.macroCache = null
    }
    bot.macroKey = null
  } else {
    const error = act(g, { kind: 'upgrade', i: choice.i, ...(choice.branch ? { branch: choice.branch } : {}) }, undefined, seat)
    if (error) {
      bot.failed.add('up:' + choice.i + (choice.branch ? ':' + choice.branch : ''))
      bot.macroCache = null
    }
    bot.macroKey = null
  }
}

function greatwoodBuilderAct(g, seat, policy, bot, h) {
  const stateKey = macroStateKey(g, seat)
  if (bot.macroKey === stateKey) return
  const budgetGold = availableGold(g, seat) - gwPendingCost(g)
  if (budgetGold <= 0 || budgetGold < cheapestSpend(g, h, policy)) return
  // A full seat spending every payout on upgrades can starve the next
  // Builder before a single tower from their share is placed.
  if (greatwoodPhase(g) === 'field' && usesBuildingShares(g)) {
    const usage = buildingSlotUsage(g)
    if (!usage.bySeat.get(seat)?.free && usage.team.free &&
        g.party.some(p => isBuilderType(p.type) && !p.respawn && usage.bySeat.get(p.player)?.free)) return
  }
  const earlyStrategy = gwEffectiveStrategy(g, policy, h.player)
  const forwardSeen = gwForwardObserved(g)
  if (earlyStrategy === 'split' && !forwardSeen) {
    gwNoteFallback(bot, g, 'split: waiting for a forward lane to be discovered')
    bot.macroKey = stateKey
    return
  }
  if (earlyStrategy === 'mixed' && !forwardSeen &&
      (g.towers ?? []).filter(t => !t.fixed && gwHomeZone(g, t.i)).length >= 2) {
    gwNoteFallback(bot, g, 'mixed: forward bend not yet discovered, holding fallback budget')
    bot.macroKey = stateKey
    return
  }
  bot.failed ??= new Set()
  const structureKey = builderStructureKey(g, seat)
  if (!bot.macroCache || bot.macroCache.key !== structureKey ||
      bot.macroCache.failedSize !== bot.failed.size) {
    const entries = gwEntriesFor(g)
    const context = gwBuildContext(g, entries, g.next)
    const strategy = gwEffectiveStrategy(g, policy, h.player)
    const forwardKnown = context.items.some(item => item.path.some(tile => !gwHomeZone(g, tile)))
    const localTowers = g.towers.filter(tower => !tower.fixed)
    const forwardTowers = localTowers.filter(t => !gwHomeZone(g, t.i)).length
    const homeTowers = localTowers.length - forwardTowers
    if (strategy === 'split' && !forwardKnown) {
      bot.macroCache = { key: structureKey, failedSize: bot.failed.size, choices: [], potential: context.totalPotential, context }
      bot.macroKey = stateKey
      return
    }
    if (strategy === 'mixed' && !forwardKnown && homeTowers >= 2) {
      bot.macroCache = { key: structureKey, failedSize: bot.failed.size, choices: [], potential: context.totalPotential, context }
      bot.macroKey = stateKey
      return
    }
    let choices = [
      ...greatwoodBuildChoices(g, h, policy, bot.failed, context, bot),
      ...greatwoodUpgradeChoices(g, h, policy, bot.failed, context),
    ]
    if (greatwoodPhase(g) === 'field' && (strategy === 'mixed' || strategy === 'split')) {
      // The short patrol's two forward towers cannot cover three roads.
      // Favor extending the least defended lane over upgrading the fallback.
      const counts = { north: 0, centre: 0, south: 0 }
      for (const t of localTowers) if (!gwHomeZone(g, t.i)) counts[greatwoodRegion(g, t.i)]++
      const least = Math.min(...Object.values(counts))
      const expanding = localTowers.length < 20 + 4 * g.wave &&
        choices.some(option => option.kind === 'build' && !gwHomeZone(g, option.i))
      choices = choices.filter(option => {
        if (option.kind !== 'build') return !expanding
        if (gwHomeZone(g, option.i)) return strategy === 'mixed' && homeTowers < 10
        const lane = greatwoodRegion(g, option.i)
        if (counts[lane] === least) option.efficiency *= 3
        return true
      })
    } else if (strategy === 'split') {
      const laneCounts = {}
      for (const t of localTowers) {
        if (gwHomeZone(g, t.i)) continue
        const region = greatwoodRegion(g, t.i)
        laneCounts[region] = (laneCounts[region] ?? 0) + 1
      }
      // While only one forward lane is announced, keep roughly half the
      // opening budget for a second lane that will become known later.
      const multiLane = context.bands.length >= 2
      const invested = localTowers.reduce((sum, t) => sum + (t.spent ?? 0), 0) + gwPendingCost(g)
      const spendCap = multiLane ? Infinity : (g.greatwood?.tuning?.gold ?? 380) * 0.55
      if (localTowers.some(t => !gwHomeZone(g, t.i) &&
          (laneCounts[greatwoodRegion(g, t.i)] ?? 0) >= 8))
        gwNoteFallback(bot, g, 'split: forward lane cap reached')
      choices = choices.filter(option => {
        if (gwHomeZone(g, option.i)) return false
        if (!multiLane && invested + option.cost > spendCap) return false
        if (option.kind === 'build') {
          const lane = greatwoodRegion(g, option.i)
          return (laneCounts[lane] ?? 0) < 8
        }
        return true
      })
    } else if (strategy === 'mixed') {
      // Keep enough of the initial gold to start both side lanes.
      const invested = localTowers.reduce((sum, t) => sum + (t.spent ?? 0), 0) + gwPendingCost(g)
      const beforeFilter = choices.length
      if (homeTowers >= 10) gwNoteFallback(bot, g, 'mixed: home fallback cap reached')
      if (forwardTowers >= 2) gwNoteFallback(bot, g, 'mixed: forward bend cap reached')
      choices = choices.filter(option => {
        if (invested + option.cost > g.greatwood.tuning.gold * 0.65) return false
        if (option.kind === 'build') {
          if (gwHomeZone(g, option.i)) return homeTowers < 10
          return forwardTowers < 2
        }
        return true
      })
      if (choices.length < beforeFilter && !choices.length)
        gwNoteFallback(bot, g, 'mixed: waiting for upgrades or gold')
    }
    choices.sort((a, b) => b.efficiency - a.efficiency)
    bot.macroCache = {
      key: structureKey, failedSize: bot.failed.size, choices,
      potential: context.totalPotential, context,
    }
  }
  const cache = bot.macroCache
  if (!(budgetGold > 0)) return
  const loopTick = bot.loopTick ?? 0
  for (const option of cache.choices) {
    if (option.cost > budgetGold) continue
    const key = option.kind === 'build' ? option.i + ':' + option.type : 'up:' + option.i
    if (bot.failed.has(key)) continue
    if (bot.gwCooldown?.has(key) && bot.gwCooldown.get(key) > loopTick) continue
    if (option.kind === 'build' && !gwChoicePlacementLegal(g, h, option.i, option.type)) {
      bot.failed.add(key)
      bot.macroCache = null
      continue
    }
    bot.macroKey = null
    if (option.kind === 'build') {
      const error = act(g, { kind: 'build', i: option.i, type: option.type }, undefined, seat)
      if (error) {
        if (String(error).endsWith('crossing')) {
          bot.gwCooldown ??= new Map()
          bot.gwCooldown.set(key, loopTick + 20)
        } else if (!String(error).includes('crossing')) bot.failed.add(key)
        bot.macroCache = null
      }
      return
    }
    const error = act(g, { kind: 'upgrade', i: option.i }, undefined, seat)
    if (error) {
      if (!String(error).includes('crossing')) bot.failed.add(key)
      bot.macroCache = null
    }
    return
  }
}

function buildChoices(g, h, policy, profile, failed, context) {
  const canBuild = usesBuildingShares(g) ? hasBuildingSlot(g, h.player)
    : isAct1(g) ? act1HasSlot(g) : builtBuilds(g, h.player) < buildingCap(g, h.player)
  const limit = towerLimit(g)
  const watch = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
  const types = rules.towers
    .map((_, index) => index)
    .filter((index) => index < limit && !rules.towers[index]?.detect && (watch
      ? towerAllowed(g, index, h.player) && (policy.towerWeights[index] ?? (index >= 4 ? 0.8 : 1)) > 0
      : (policy.towerWeights[index] ?? 0) > 0))
  const choices = []
  if (!canBuild || !types.length) return choices
  const path = context.path
  const blocked = excludedTiles(g, h)
  const bias = policy.companions && wallBias(g, policy.companions)
  const sector = g.mode === 'journey' ? g.frontier : 1
  let sectorFirst = 0, sectorLast = g.width - 1
  if (g.mode === 'journey' && !isGreatwood(g) && !isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) {
    sectorFirst = x(sectorStart(g, sector), g.width)
    sectorLast = sectorFirst + sectorWidth(g, sector) - 1
  }
  let maxRange = 0
  for (const type of types) maxRange = Math.max(maxRange, rules.towers[type].levels[0].range)
  const reach = maxRange + 1.5
  const nearPath = new Set()
  for (const pt of path) {
    const px = x(pt, g.width), py = y(pt, g.width)
    const firstCol = Math.max(sectorFirst, Math.floor(px - reach))
    const lastCol = Math.min(sectorLast, Math.ceil(px + reach))
    const firstRow = Math.max(0, Math.floor(py - reach))
    const lastRow = Math.min(boardHeight(g) - 1, Math.ceil(py + reach))
    for (let row = firstRow; row <= lastRow; row++) {
      for (let col = firstCol; col <= lastCol; col++) {
        const tile = row * g.width + col
        if (distance(col, row, px, py) <= reach) nearPath.add(tile)
      }
    }
  }
  const counts = rules.towers.map(() => 0)
  for (const t of isAct1(g) ? act1LocalTowers(g) : g.towers) counts[t.type] = (counts[t.type] ?? 0) + 1
  const currentPath = new Set(path)
  const routeCache = new Map()
  const changedCache = new Map()
  const allyTiles = new Set()
  for (const u of g.allies) if (u.structure && u.i != null) allyTiles.add(u.i)
  for (const type of types) {
    const base = rules.towers[type].levels[0]
    if (!base) continue
    const weight = (policy.towerWeights[type] ?? (watch && type >= 4 ? 0.8 : 1)) / (1 + (policy.diversity ?? 0) * counts[type])
    for (const tile of nearPath) {
      if (blocked.has(tile) || !buildableCached(g, tile)) continue
      if (isGreatwood(g) && !isExplored(g, 1, tile)) continue
      if (failed?.size && failed.has(tile + ':' + type)) continue
      if (allyTiles.has(tile)) continue
      let route
      if (!currentPath.has(tile)) {
        route = { path, changed: false }
      } else if (routeCache.has(tile)) {
        route = routeCache.get(tile)
      } else {
        const next = routeFor(g, [...g.towers, { i: tile, type }], sectorEnd(g), false)
        route = next[sectorStart(g)] < 0 ? null : { path: pathTiles(g, next), changed: true }
        routeCache.set(tile, route)
      }
      if (!route) continue
      const entry = { tile, stats: base }
      let gain
      if (route.changed) {
        let cached = changedCache.get(tile)
        if (!cached) {
          const routeModel = buildRouteModel(g, route.path, profile, context.entries)
          cached = {
            model: routeModel,
            breakdowns: context.entries.map((item) => towerBreakdown(g, item, routeModel, profile)),
          }
          changedCache.set(tile, cached)
        }
        if (base.slow > 0) {
          gain = defensePotentialEntries(g, [...context.entries, entry], route.path, profile) -
            context.currentPotential
        } else {
          const breakdown = towerBreakdown(g, entry, cached.model, profile)
          gain = combinePotential(profile, cached.breakdowns, breakdown) - context.currentPotential
        }
      } else if (base.slow > 0) {
        gain = defensePotentialEntries(g, [...context.entries, entry], path, profile) -
          context.currentPotential
      } else {
        const breakdown = towerBreakdown(g, entry, context.model, profile)
        gain = combinePotential(profile, context.breakdowns, breakdown) - context.currentPotential
      }
      if (!(gain > 0)) continue
      const efficiency = (gain * weight) / base.cost * (bias?.get(tile) ?? 1)
      choices.push({ kind: 'build', i: tile, type, cost: base.cost, efficiency, route })
    }
  }
  return choices
}

function upgradeChoices(g, h, policy, profile, failed, context) {
  const path = context.path
  const choices = []
  for (const t of g.towers) {
    if (isAct1(g) && (!act1TowerActive(g, t) || t.fixed)) continue
    if (t.fixed) continue
    if (policy.companions && !policy.companions.has(t.owner)) continue
    if (failed?.size && failed.has('up:' + t.i)) continue
    const def = rules.towers[t.type]
    const next = def.levels[t.level + 1]
    if (!next || t.level + 1 >= levelLimit(g)) continue
    const totals = towerTotals(g, [t])
    const cost = totals.cost
    if (!(cost > 0)) continue
    const current = towerStats(t)
    let gain
    if ((next.slow ?? 0) !== (current.slow ?? 0)) {
      const entries = context.entries.map((entry) =>
        entry.tower === t || entry.tile === t.i ? { ...entry, stats: next } : entry)
      gain = defensePotentialEntries(g, entries, path, profile) - context.currentPotential
    } else {
      const index = context.entries.findIndex((entry) => entry.tile === t.i)
      if (index >= 0) {
        const breakdowns = context.breakdowns.slice()
        breakdowns[index] = towerBreakdown(g, { tile: t.i, stats: next }, context.model, profile)
        gain = combinePotential(profile, breakdowns) - context.currentPotential
      } else {
        const old = towerBreakdown(g, { tile: t.i, stats: current }, context.model, profile)
        const after = towerBreakdown(g, { tile: t.i, stats: next }, context.model, profile)
        gain = combinePotential(profile, [after]) - combinePotential(profile, [old])
      }
    }
    if (!(gain > 0)) continue
    const weight = policy.towerWeights[t.type] ?? 1
    const efficiency = (gain * weight * policy.upgradeBias) / cost
    choices.push({ kind: 'upgrade', i: t.i, type: t.type, level: t.level, cost, efficiency })
  }
  return choices
}

function learnSkills(g, seat, h, policy) {
  if (!h || h.type === -1 || h.respawn) return
  let points = h.points ?? 0
  while (points > 0) {
    let learned = false
    for (const slot of policy.skillOrder ?? DEFAULT_SKILL_ORDER) {
      const base = skillDef(h, slot)
      if (skillRank(h, slot) >= skillRankLimit(base, h.level ?? 1)) continue
      if (act(g, { kind: 'learn', slot }, undefined, seat) === undefined) {
        learned = true
        points--
        break
      }
    }
    if (!learned) break
  }
}

function heroTarget(g, h, policy) {
  let alive = g.units.filter((u) => u.hp > 0 && !u.locked && !u.warded &&
    (!isGreatwood(g) || isVisible(g, u.i)))
  if (!alive.length) return null
  if (policy.companions) {
    const ping = g.pings?.at(-1)
    if (ping) {
      const nearby = alive.find(u => {
        const [a, b] = position(u, g.width)
        return distance(a, b, ping.a, ping.b) <= 4
      })
      if (nearby) return nearby
    }
    // Companions defend the road by default. Objective patrols need a ping,
    // but a lone patrol with no raiders left is still an enemy to stop.
    const raiders = alive.filter(u => !u.task)
    if (raiders.length) alive = raiders
    const covered = new Set(g.party.filter(p => p !== h && !p.respawn).map(p => p.target))
    const free = alive.filter(u => !covered.has(u.id))
    if (free.length) alive = free
  }
  if (g.area === 'ruins') {
    // Rightmost unlocked enemy is closest to the allied base and pushes the lane.
    return alive.sort((a, b) => (b.a ?? 0) - (a.a ?? 0) || (b.id ?? 0) - (a.id ?? 0))[0]
  }
  // In defense waves, stop the raider closest to the keep.
  const end = sectorEnd(g)
  const ex = x(end, g.width), ey = y(end, g.width)
  let best = null, bestD = Infinity
  for (const u of alive) {
    const [a, b] = position(u, g.width)
    const d = distance(a, b, ex, ey)
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && (u.id ?? 0) < (best?.id ?? Infinity))) {
      best = u
      bestD = d
    }
  }
  return best
}

function tryCast(g, seat, h, target, policy) {
  if (!target || !(target.hp > 0) || g.phase !== 'play') return false
  const [ha, hb] = [h.a, h.b]
  const [ta, tb] = position(target, g.width)
  const d = distance(ha, hb, ta, tb)
  for (const slot of policy.castOrder ?? [3, 2, 1, 0]) {
    const base = skillDef(h, slot)
    if (!base) continue
    const unlock = base.unlockLevel ?? 1
    if ((h.level ?? 1) < unlock) continue
    if (skillRank(h, slot) < 1) continue
    if ((h.cool?.[slot] ?? 0) > 0) continue
    const spell = skill(h, slot)
    if (spell.shape === 'self') {
      const damaged = (spell.attack ?? 0) + (spell.magic ?? 0) > 0
      const nearby = g.units.some((u) => {
        if (!(u.hp > 0) || u.locked || u.warded) return false
        if (isGreatwood(g) && !isVisible(g, u.i)) return false
        const [ua, ub] = position(u, g.width)
        return distance(ha, hb, ua, ub) <= (damaged ? spell.radius - 0.15 : spell.radius + 1.5)
      })
      if (!nearby) continue
      if (act(g, { kind: 'cast', slot, i: h.i, a: ha, b: hb, self: true }, undefined, seat) === undefined) return true
      continue
    }
    if (spell.shape === 'dash') {
      if (d > spell.range || d < 0.2) continue
      const landing = cell(ta, tb, g.width)
      if (landing == null) continue
      if (act(g, { kind: 'cast', slot, i: landing, a: ta, b: tb }, undefined, seat) === undefined) return true
      continue
    }
    if (d > spell.range) continue
    const ti = cell(ta, tb, g.width)
    if (ti == null) continue
    if (spell.shape === 'line' && d < 0.05) continue
    if (act(g, { kind: 'cast', slot, i: ti, a: ta, b: tb }, undefined, seat) === undefined) return true
  }
  return false
}

function lightTarget(g, h, policy) {
  if (isRookArena(g)) {
    const boss = g.units.find((u) => u.hp > 0 && u.arenaBoss)
    if (boss) return boss
  }
  if (g.depth === 6) {
    const officer = g.units.find((u) => u.hp > 0 && u.task === 'officer' && !u.warded)
    if (officer) return officer
  }
  const bearer = g.units.find((u) => u.hp > 0 && u.task === 'bearer' && !u.warded && !u.locked)
  if (bearer) return bearer
  return heroTarget(g, h, policy)
}

// Journey light worlds need a hero on an objective station or attacking a
// target while the builder's towers hold the lane. The planner switches
// between the two roles during the free planning phase.
function holdHero(g, seat, h, point) {
  if (!point) return false
  const i = cell(point[0], point[1], g.width)
  if (i == null) return false
  if (h.target == null && h.destination &&
      distance(h.destination[0], h.destination[1], point[0], point[1]) < 0.15) return true
  return act(g, { kind: 'move', i, a: point[0], b: point[1] }, undefined, seat) === undefined
}

function rookDangerPoint(g, h) {
  const action = g.rook?.act
  if (!action) return null
  const tick = g.tick
  const avoid = (targetA, targetB) => {
    const i = cell(Math.max(1, Math.min(g.width - 2, Math.round(targetA))),
      Math.max(1, Math.min(H - 2, Math.round(targetB))), g.width)
    if (i == null) return false
    const paths = walkRoute(g)
    if (paths[i] < 0) return false
    const error = act(g, { kind: 'move', i, a: Math.max(0.6, Math.min(g.width - 1.6, targetA)),
      b: Math.max(0.6, Math.min(H - 1.6, targetB)) }, undefined, seatForHero(g, h))
    return error === undefined
  }
  const heroId = h.player
  if (action.kind === 'slam' || action.kind === 'doubleSlam') {
    const lastPulse = action.pulses?.[action.pulses.length - 1] ?? action.releaseAt
    if (tick <= lastPulse + 2 && Math.hypot(h.a - action.point.a, h.b - action.point.b) <= action.radius + 0.45) {
      const dx = h.a - action.point.a, dy = h.b - action.point.b
      const d = Math.hypot(dx, dy) || 1
      return avoid(action.point.a + dx / d * (action.radius + 1.4), action.point.b + dy / d * (action.radius + 1.4))
        ? { a: action.point.a + dx / d * (action.radius + 1.4), b: action.point.b + dy / d * (action.radius + 1.4) }
        : null
    }
    return null
  }
  if (action.kind === 'cleave' || action.kind === 'fan') {
    if (tick > action.releaseAt + 2) return null
    for (const line of action.lines ?? []) {
      const dx = h.a - line.from.a, dy = h.b - line.from.b
      const along = dx * line.da + dy * line.db
      const side = dx * -line.db + dy * line.da
      if (along < -0.2 || along > line.range) continue
      if (Math.abs(side) > line.width + 0.75) continue
      const sign = side >= 0 ? 1 : -1
      const out = { a: h.a + -line.db * sign * 1.8, b: h.b + line.da * sign * 1.8 }
      if (avoid(out.a, out.b)) return out
      const other = { a: h.a - -line.db * sign * 1.8, b: h.b - line.da * sign * 1.8 }
      if (avoid(other.a, other.b)) return other
    }
    return null
  }
  if (action.kind === 'charge') {
    const dx = h.a - action.from.a, dy = h.b - action.from.b
    const along = dx * action.da + dy * action.db
    const side = dx * -action.db + dy * action.da
    if (along < -0.5 || along > action.distance + (action.landingSlam?.radius ?? 0) + 1) return null
    if (Math.abs(side) > action.pathWidth / 2 + (action.landingSlam?.radius ?? 0) + 0.7) return null
    const sign = side >= 0 ? 1 : -1
    const out = { a: h.a + -action.db * sign * 2.2, b: h.b + action.da * sign * 2.2 }
    if (avoid(out.a, out.b)) return out
    const other = { a: h.a - -action.db * sign * 2.2, b: h.b - action.da * sign * 2.2 }
    if (avoid(other.a, other.b)) return other
  }
  return null
}

function seatForHero(g, h) { return h.player }

function rookHeroAct(g, seat, h, policy) {
  if (!isRookArena(g) || g.phase !== 'play') return false
  const boss = g.units.find((u) => u.hp > 0 && u.arenaBoss)
  if (!boss) return false
  const dodge = rookDangerPoint(g, h)
  if (dodge) return true
  const [ba, bb] = position(boss, g.width)
  const d = distance(h.a, h.b, ba, bb)
  const range = heroStats(h).range
  if (d > Math.max(0.9, range - 0.15) || !attackRay(g, h, boss).clear) {
    // Stand just outside the boss's footprint so melee and ranged Wardens can strike.
    const dx = h.a - ba, dy = h.b - bb
    const len = Math.hypot(dx, dy) || 1
    const want = Math.max(0.95, Math.min(range - 0.35, 2.2))
    const goal = { a: ba + dx / len * want, b: bb + dy / len * want }
    const tile = cell(Math.round(goal.a), Math.round(goal.b), g.width)
    if (tile != null && walkRoute(g)[tile] >= 0 && !h.destination)
      act(g, { kind: 'move', i: tile, a: goal.a, b: goal.b }, undefined, seat)
    return true
  }
  if (h.target !== boss.id) act(g, { kind: 'attack', id: boss.id }, undefined, seat)
  tryCast(g, seat, h, boss, policy)
  return true
}

function lightHeroAct(g, seat, h, policy) {
  if (!g.light || g.phase !== 'play') return false
  if (isRookArena(g)) return rookHeroAct(g, seat, h, policy)
  const depth = g.depth
  if (depth === 6) {
    const officer = g.units.find((u) => u.hp > 0 && u.task === 'officer' && !u.warded)
    if (officer) {
      if (h.target !== officer.id) act(g, { kind: 'attack', id: officer.id }, undefined, seat)
      tryCast(g, seat, h, officer, policy)
      return true
    }
    const site = g.light.sites[0]
    const point = site && siteApproach(g, walkRoute(g), site)
    const offset = point ? distance(h.a, h.b, point[0], point[1]) : Infinity
    const target = heroTarget(g, h, policy)
    if (target && offset <= 3.2) {
      const [ta, tb] = position(target, g.width)
      const d = distance(h.a, h.b, ta, tb)
      if (d <= heroStats(h).range) {
        if (h.target !== target.id) act(g, { kind: 'attack', id: target.id }, undefined, seat)
        tryCast(g, seat, h, target, policy)
        return true
      }
    }
    holdHero(g, seat, h, point)
    return true
  }
  if (depth === 9) {
    const site = activeLightSite(g)
    if (!site) return false
    const point = site && siteApproach(g, walkRoute(g), site)
    const offset = point ? distance(h.a, h.b, point[0], point[1]) : Infinity
    const target = heroTarget(g, h, policy)
    if (target && offset <= 2.3) {
      const [ta, tb] = position(target, g.width)
      if (distance(h.a, h.b, ta, tb) <= heroStats(h).range) {
        if (h.target !== target.id) act(g, { kind: 'attack', id: target.id }, undefined, seat)
        tryCast(g, seat, h, target, policy)
        return true
      }
    }
    holdHero(g, seat, h, point)
    return true
  }
  return false
}

function heroAct(g, seat, h, policy) {
  if (!h || h.type < 0 || h.respawn || !h.active || !(h.hp > 0)) return
  if (g.phase !== 'play') return
  if (lightHeroAct(g, seat, h, policy)) return
  const target = lightTarget(g, h, policy)
  if (!target) return
  if (h.target !== target.id) act(g, { kind: 'attack', id: target.id }, undefined, seat)
  tryCast(g, seat, h, target, policy)
}

function rangerLightTarget(g, h) {
  if (isRookArena(g)) {
    const sites = g.light?.sites ?? []
    if (!sites.length) return null
    const bearers = g.units.filter(u => u.hp > 0 && u.task === 'bearer')
    let best = null, bestScore = -Infinity
    for (const site of sites) {
      const progress = site.progress ?? 0
      const defenders = bearers.filter(u => u.goal === site.name).length
      let score = 0
      if (progress < 60) score += 80
      if (progress < 0) score += -progress * 1.6
      if (progress >= 60) score += 20
      score += defenders * 75
      score -= distance(h.a, h.b, site.a, site.b) * 0.6
      if (score > bestScore) { best = site; bestScore = score }
    }
    return best
  }
  if (g.depth === 7) {
    const sites = g.light.sites
    const bearer = g.units.find((u) => u.hp > 0 && u.task === 'bearer' && u.goal)
    if (bearer) {
      const defended = sites.find((s) => s.name === bearer.goal)
      if (defended && defended.progress < 60) return defended
    }
    const open = sites.filter((s) => s.progress < 60)
    if (open.length)
      return open.sort((a, b) => distance(h.a, h.b, a.a, a.b) - distance(h.a, h.b, b.a, b.b))[0]
    return sites.find((s) => s.name === g.light.target) ?? sites[0]
  }
  if (g.depth === 8) return g.light.sites[0]
  return null
}

function findOpenTile(g, a, b, maxRadius = 2) {
  let best = null, bestD = Infinity
  const ca = Math.round(a), cb = Math.round(b)
  for (let db = -maxRadius; db <= maxRadius; db++) {
    for (let da = -maxRadius; da <= maxRadius; da++) {
      const col = ca + da, row = cb + db
      if (col < 0 || col >= W || row < 0 || row >= H) continue
      if (!campOpen(g, col, row, 0.16, 0.66)) continue
      const d = Math.hypot(col - a, row - b)
      if (d < bestD) { best = [col, row]; bestD = d }
    }
  }
  return best
}

function rangerPath(g, h, target, bot, key) {
  if (bot.rangerKey === key && bot.rangerPath?.length && g.tick < (bot.rangerUntil ?? 0))
    return bot.rangerPath
  const start = findOpenTile(g, h.a, h.b, 2)
  const goal = target && findOpenTile(g, target.a, target.b, 2)
  bot.rangerKey = key
  bot.rangerUntil = g.tick + 25
  if (!start || !goal) return bot.rangerPath = []
  const cells = W * H
  const open = new Uint8Array(cells)
  for (let row = 0; row < H; row++) for (let col = 0; col < W; col++) {
    const i = row * W + col
    open[i] = campOpen(g, col, row, 0.16, 0.66) ? 1 : 0
  }
  const si = start[1] * W + start[0], gi = goal[1] * W + goal[0]
  const parent = new Int32Array(cells).fill(-1)
  const queue = [si]
  parent[si] = si
  for (let head = 0; head < queue.length && parent[gi] < 0; head++) {
    const i = queue[head], col = i % W, row = Math.floor(i / W)
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c = col + dc, r = row + dr
      if (c < 0 || c >= W || r < 0 || r >= H) continue
      const n = r * W + c
      if (parent[n] >= 0 || !open[n]) continue
      parent[n] = i
      queue.push(n)
    }
  }
  if (parent[gi] < 0) return bot.rangerPath = []
  const path = []
  for (let i = gi; i !== si; i = parent[i]) path.push([i % W, Math.floor(i / W)])
  path.reverse()
  return bot.rangerPath = path
}

// Drive a Rifleman through ordinary campInput so flags raise barricades,
// the ferry stays teal and red flag bearers are shot under the same rules.
function lightRangerAct(g, seat, h, bot, policy) {
  if (!g.light || !['yard', 'ferry', 'rook'].includes(g.light.location)) return false
  if (g.phase !== 'play') return false
  const target = rangerLightTarget(g, h)
  const key = [g.frontier, g.wave, g.light.location, target?.name ?? '', Math.round(g.tick / 20)].join(':')
  const path = rangerPath(g, h, target, bot, key)
  let da = 0, db = 0
  if (path.length) {
    let [col, row] = path[0]
    while (path.length && Math.hypot(col - h.a, row - h.b) < 0.45) {
      path.shift()
      if (!path.length) break
      ;[col, row] = path[0]
    }
    if (path.length) {
      const dx = col - h.a, dy = row - h.b, d = Math.hypot(dx, dy) || 1
      da = dx / d * 0.15
      db = dy / d * 0.15
    }
  } else if (target) {
    const dx = target.a - h.a, dy = target.b - h.b, d = Math.hypot(dx, dy) || 1
    if (d > 0.5) { da = dx / d * 0.15; db = dy / d * 0.15 }
  }
  const foes = g.units.filter((u) => u.hp > 0 && u.task === 'bearer')
  let foe = null, best = 13
  for (const u of foes) {
    const d = Math.hypot(u.a - h.a, u.b - h.b)
    if (d < best) { best = d; foe = u }
  }
  let yaw = Math.atan2(da, -db)
  let pitch = 0
  if (foe) {
    const dx = foe.a - h.a, dy = foe.b - h.b
    yaw = Math.atan2(dx, -dy)
    const floor = topAt(g, foe.a, foe.b, 0.16)
    const z = Number.isFinite(floor) ? floor : 0
    pitch = Math.atan2(z + 0.3 - ((Number.isFinite(h.z) ? h.z : 0) + 0.53), Math.max(0.1, Math.hypot(dx, dy)))
  } else if (!da && !db) {
    const dx = (target?.a ?? h.a) - h.a, dy = (target?.b ?? h.b) - h.b
    if (dx || dy) yaw = Math.atan2(dx, -dy)
  }
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const forward = clamp((sin * da - cos * db) / 0.15, -1, 1)
  const right = clamp((cos * da + sin * db) / 0.15, -1, 1)
  let fire = false
  if (foe) {
    if (h.weapon && h.weapon !== 'ak') {
      const cycle = h.weapon === 'pistol' ? 7 : h.weapon === 'awp' ? 30 : h.weapon === 'pump' ? 15 : 9
      fire = (bot.campPulse ?? 0) === 0
      bot.campPulse = ((bot.campPulse ?? 0) + 1) % cycle
    } else if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else {
    bot.campPulse = 0
    bot.campPause = bot.campTicks = 0
  }
  act(g, {
    kind: 'campInput',
    input: {
      yaw: clamp(yaw, -Math.PI, Math.PI), pitch: clamp(pitch, -1.4, 1.4),
      forward: clamp(forward, -1, 1), right: clamp(right, -1, 1),
      fire, jump: false, crouch: !!foe, slow: false,
    },
  }, undefined, seat)
  return true
}

// Planning sales refund the full investment. Towers left in earlier Journey
// sectors cannot fire on the current frontier, so reclaim them for the new
// sector's defenses like a competent player would.
function liquidateObsolete(g, seat, policy) {
  if (policy.liquidateOld === false || g.mode !== 'journey' || g.phase !== 'plan' || g.camp || isGreatwood(g) || isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return
  if (isAct1(g)) return
  const h = g.party.find((p) => p.player === seat)
  if (!h || h.respawn) return
  const current = g.frontier
  for (const t of [...g.towers]) {
    if (sectorOf(g, t.i) === current) continue
    if (distance(h.a, h.b, x(t.i, g.width), y(t.i, g.width)) > rules.wave.buildRange) continue
    act(g, { kind: 'sell', i: t.i }, undefined, seat)
  }
}

function buildingShareSignature(g, seat) {
  if (!usesBuildingShares(g)) return ''
  const usage = buildingSlotUsage(g)
  const row = usage?.bySeat.get(seat)
  return usage ? [row?.used ?? 0, row?.cap ?? 0, row?.free ?? 0,
    usage.team.used, usage.team.cap, usage.team.free].join(':') : ''
}

function builderStructureKey(g, seat) {
  const usage = isAct1(g) ? act1TeamUsage(g) : null
  const greatwood = isGreatwood(g)
    ? 'gw:' + (g.greatwood?.explored ?? '') + '|' + gwReservationSignature(g)
    : ''
  return [
    g.phase, g.wave, g.epoch, g.frontier, g.discovered, g.area,
    seat, builtBuilds(g, seat), buildingCap(g, seat), sectorEnd(g),
    usage ? [usage.used, usage.queued, usage.cap].join(':') : '',
    buildingShareSignature(g, seat),
    g.towers.map((t) => t.i + ':' + t.type + ':' + t.level + ':' + (t.branch ?? '') + ':' + (t.building ? 1 : 0) + ':' + (t.weapon ?? '') + ':' + (t.borrowed ? 'b' : '')).join(','),
    isRecipeWorld(g) ? (recipeState(g)?.weapons ?? []).map(w => w.id + ':' + w.recipe).join(',') : '',
    g.light ? g.light.sites.map((s) => s.name + ':' + (s.powered ? 1 : 0)).join(',') : '',
    g.worldScaling ? [g.worldScaling.kind, g.worldScaling.humans, g.worldScaling.bots].join(':') : '',
    greatwood,
  ].join('|')
}

function macroStateKey(g, seat) {
  const usage = isAct1(g) ? act1TeamUsage(g) : null
  const greatwood = isGreatwood(g)
    ? 'gw:' + (g.greatwood?.explored ?? '') + '|' + gwReservationSignature(g) + '|' +
      (g.units ?? []).filter(u => u.hp > 0 && u.task === 'bearer' && isVisible(g, u.i))
        .map(u => u.id + ':' + u.ring).join(',')
    : ''
  return [
    g.phase, g.wave, g.epoch, g.frontier, g.discovered, g.area,
    isGreatwood(g) ? '' : availableGold(g, seat),
    seat, builtBuilds(g, seat), buildingCap(g, seat), sectorEnd(g),
    usage ? [usage.used, usage.queued, usage.cap].join(':') : '',
    buildingShareSignature(g, seat),
    g.towers.map((t) => t.i + ':' + t.type + ':' + t.level + ':' + (t.branch ?? '') + ':' + (t.weapon ?? '')).join(','),
    isRecipeWorld(g) ? ((recipeState(g)?.recipePlans?.length ?? 0) + ':' + (recipeState(g)?.weapons?.length ?? 0) + ':' + (recipeState(g)?.proposals?.length ?? 0)) : '',
    isGreatwood(g) ? '' : g.units.length, g.party.length, greatwood,
  ].join('|')
}

function desiredRole(g, policy, forced) {
  if (forced !== undefined) return forced
  const area = g.area
  if (g.mode === 'ruins' || area === 'ruins') return policy.hero ?? 0
  if (area === 'camp') return 'ranger'
  return -1 // builder
}

function cheapestSpend(g, h, policy) {
  let cheapest = Infinity
  const limit = towerLimit(g)
  const canBuild = usesBuildingShares(g) ? hasBuildingSlot(g, h.player)
    : isAct1(g) ? act1HasSlot(g) : builtBuilds(g, h.player) < buildingCap(g, h.player)
  if (canBuild) {
    const watch = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
    for (let type = 0; type < limit; type++) {
      if (rules.towers[type]?.detect) continue
      const weight = policy.towerWeights[type] ?? (watch ? (type >= 4 ? 0.8 : 1) : 0)
      if (!(weight > 0)) continue
      if (watch && !towerAllowed(g, type, h.player)) continue
      const cost = rules.towers[type]?.levels[0]?.cost
      if (Number.isFinite(cost)) cheapest = Math.min(cheapest, cost)
    }
  }
  for (const t of g.towers) {
    if (t.fixed) continue
    if (isRecipeWorld(g) && (t.weapon != null || t.borrowed)) continue
    if (isAct1(g) && !act1TowerActive(g, t)) continue
    if (policy.companions && !policy.companions.has(t.owner)) continue
    if (t.level + 1 >= levelLimit(g)) continue
    const cost = towerTotals(g, [t]).cost
    if (cost > 0) cheapest = Math.min(cheapest, cost)
  }
  return cheapest
}

function roleForWorld(g, policy, forced, bot, h, seat) {
  const choices = availableCharacters(g)
  if (isRookArena(g) && policy.companions && h?.type !== undefined) return h.type
  if (forced === undefined && g.mode === 'journey' && g.discovered != null) {
    const heroes = choices.filter((type) => Number.isInteger(type) && type >= 0)
    const canBuild = choices.includes(-1)
    const wantsHero = g.area === 'ruins' || (g.light && [6, 9, 10].includes(g.depth))
    const wantsRanger = g.light && g.depth === 7 && choices.includes('ranger')
    if (g.phase === 'play' && h && (h.type === -1 || Number.isInteger(h.type) || h.type === 'ranger')) {
      if (g.area === 'ruins' && h.type === -1 && !h.respawn) {
        const busy = (h.orders?.length ?? 0) > 0 || !!h.destination
        if (busy) return -1
        if (availableGold(g, seat) > 0 && canBuild) {
          const idle = bot.lightIdleKey === macroStateKey(g, seat)
          if (!idle && cheapestSpend(g, h, policy) <= availableGold(g, seat)) return -1
        }
      } else return h.type
    }
    if (g.phase === 'plan' && !bot.camp) {
      const busy = h?.type === -1 && !h.respawn &&
        ((h.orders?.length ?? 0) > 0 || !!h.destination)
      if (busy) return -1
      if (canBuild && availableGold(g, seat) > 0) {
        const idle = bot.lightIdleKey === macroStateKey(g, seat)
        if (!idle && cheapestSpend(g, h ?? { player: seat }, policy) <= availableGold(g, seat)) return -1
      }
      if (wantsRanger) return 'ranger'
      if (wantsHero && heroes.length) {
        const hero = policy.hero ?? 0
        return heroes.includes(hero) ? hero : heroes[0]
      }
      if (canBuild) return -1
      if (heroes.length) {
        const hero = policy.hero ?? 0
        return heroes.includes(hero) ? hero : heroes[0]
      }
    }
  }
  const wanted = desiredRole(g, policy, forced)
  if (choices.includes(wanted)) return wanted
  if (choices.includes(-1)) return -1
  return choices[0]
}

function lightStation(g) {
  if (!g.light) return null
  if (g.depth === 6) return g.light.sites[0] ?? null
  if (g.depth === 9) return activeLightSite(g)
  return null
}

function maybeStartLight(g, seat, role, h, bot, policy) {
  if (policy.companions || g.phase !== 'plan' || !g.light || g.discovered == null) return
  if (!h || h.type !== role || h.respawn || lightReady(g) !== undefined) return
  if (typeof role === 'number' && role >= 0) {
    const station = lightStation(g)
    const point = station && siteApproach(g, walkRoute(g), station)
    if (point && distance(h.a, h.b, point[0], point[1]) > 1.2) {
      holdHero(g, seat, h, point)
      return
    }
  }
  if (role === -1) {
    if ((h.orders?.length ?? 0) > 0 || h.destination) return
    if (availableGold(g, seat) > 0 && bot.lightIdleKey !== macroStateKey(g, seat)) return
    const wantsHero = g.area === 'ruins' || [6, 9, 10].includes(g.depth)
    if (wantsHero && availableCharacters(g).some((type) => Number.isInteger(type) && type >= 0)) return
  }
  act(g, { kind: 'start' }, undefined, seat)
}


function greatwoodRangerAct(g, seat, h, bot, policy) {
  return gwRangerPlanOrPlay(g, seat, h, bot, policy)
}

function handleDefenseOrRuins(g, seat, policy, bot, forcedRole) {
  const choices = availableCharacters(g)
  let h = g.party.find((p) => p.player === seat)
  const role = roleForWorld(g, policy, forcedRole, bot, h, seat)
  if (!policy.companions && (g.phase === 'plan' || (g.area === 'ruins' && h?.type === -1))) {
    if (!h && (role !== 'ranger' || isGreatwood(g))) {
      // A character must exist to discover a site. Deploy the builder when a
      // hero is not unlocked yet (opening Journey, or the ruins reveal).
      const initial = pending(g) && role !== -1 && choices.includes(-1) ? -1 : role
      if (choices.includes(initial)) act(g, { kind: 'deploy', type: initial }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    }
    if (g.phase === 'plan' && pending(g) && h) {
      const command = { kind: 'discover', slot: g.frontier }
      if (g.frontier <= 3) command.i = ruinTile(g, g.frontier)
      act(g, command, undefined, seat)
      return
    }
    if (h && h.type !== role) {
      if (!choices.includes(role)) return
      if (!h.respawn) act(g, { kind: 'redeploy' }, undefined, seat)
      act(g, { kind: 'deploy', type: role }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    } else if (h && h.respawn && g.phase === 'plan') {
      act(g, { kind: 'deploy', type: role }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    }
  } else if (!h) return
  if (!policy.companions && g.phase === 'plan') liquidateObsolete(g, seat, policy)
  if (h && h.type >= 0) {
    learnSkills(g, seat, h, policy)
    if (isGreatwood(g)) gwHeroAct(g, seat, h, bot, policy)
    else {
      heroAct(g, seat, h, policy)
      maybeStartLight(g, seat, role, h, bot, policy)
    }
  } else if (h && h.type === 'ranger' && isGreatwood(g)) {
    greatwoodRangerAct(g, seat, h, bot, policy)
  } else if (h && h.type === 'ranger' && g.light) {
    if (g.phase === 'play') lightRangerAct(g, seat, h, bot, policy)
    maybeStartLight(g, seat, role, h, bot, policy)
  }
  if (h && h.type === -1 && !h.respawn) {
    // Builders act during planning and let in-flight orders resolve; combat
    // spending is optional because some waves bank gold for the next plan.
    const canAct = g.phase === 'plan' || (policy.buildDuringCombat && g.phase === 'play')
    if (!canAct) return
    if ((h.orders?.length ?? 0) > 0 || h.destination) return
    let reserve = 0
    if (policy.companions && !isGreatwood(g) && g.party.some(p => p.type === -1 && !policy.companions.has(p.player))) {
      // Wait for a human layout and keep enough gold for their next tower.
      if (!g.towers.some(t => t.owner && !policy.companions.has(t.owner) &&
          sectorOf(g, t.i) === (isThreeWatches(g) ? 1 : g.mode === 'journey' ? g.frontier : 1))) return
      reserve = rules.towers[0].levels[0].cost
    }
    // Repair damaged lane structures when standing in reach (Sunken Road).
    if (g.area === 'ruins' && availableGold(g, seat) >= 5 + reserve) {
      const damaged = g.allies
        .filter((u) => u.structure && u.hp > 0 && u.hp < u.max &&
          (!isAct1(g) || Number.isInteger(u.i) && sectorOf(g, u.i) === g.frontier) &&
          distance(h.a, h.b, u.a, u.b) <= rules.wave.buildRange)
        .sort((a, b) => a.hp / a.max - b.hp / b.max || b.id - a.id)[0]
      if (damaged) {
        const error = act(g, { kind: 'repair', id: damaged.id }, undefined, seat)
        if (!error) { bot.lightIdleKey = null; return }
      }
    }
    if (isGreatwood(g)) {
      greatwoodBuilderAct(g, seat, policy, bot, h)
    } else if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) {
      threeWatchesBuilderAct(g, seat, policy, bot, h)
    } else {
      const stateKey = macroStateKey(g, seat)
      if (bot.macroKey === stateKey) {
        if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
        return
      }
      bot.failed ??= new Set()
      const structureKey = builderStructureKey(g, seat)
      if (!bot.macroCache || bot.macroCache.key !== structureKey ||
          bot.macroCache.failedSize !== bot.failed.size) {
        const profile = waveProfile(g)
        const path = pathTiles(g)
        const entries = activeTowerEntries(g)
        const model = buildRouteModel(g, path, profile, entries)
        const breakdowns = entries.map((entry) => towerBreakdown(g, entry, model, profile))
        const potential = combinePotential(profile, breakdowns)
        const context = { path, entries, model, breakdowns, currentPotential: potential }
        const choices = [
          ...buildChoices(g, h, policy, profile, bot.failed, context),
          ...upgradeChoices(g, h, policy, profile, bot.failed, context),
        ].sort((a, b) => b.efficiency - a.efficiency)
        bot.macroCache = {
          key: structureKey, failedSize: bot.failed.size, choices,
          threat: waveThreat(g), potential,
        }
      }
      const cache = bot.macroCache
      const margin = policy.defenseMargin ?? 0
      const comfortable = margin > 0 && cache.threat > 0 && cache.potential >= cache.threat * margin
      const bankCap = policy.bankCap ?? 0
      // Default bots spend every available coin. Optional defenseMargin/bankCap
      // thresholds preserve the older cautious-saving policy experiments.
      if (comfortable && !(availableGold(g, seat) > bankCap)) {
        bot.macroKey = stateKey
        if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
        maybeStartLight(g, seat, role, h, bot, policy)
        return
      }
      if (!(availableGold(g, seat) > 0)) {
        bot.macroKey = stateKey
        if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
        maybeStartLight(g, seat, role, h, bot, policy)
        return
      }
      const budgetGold = availableGold(g, seat) - reserve
      let choice = null
      for (const option of cache.choices) {
        if (option.cost > budgetGold) continue
        const key = option.kind === 'build' ? option.i + ':' + option.type : 'up:' + option.i
        if (bot.failed.has(key)) continue
        choice = option
        break
      }
      if (!choice) {
        bot.macroKey = stateKey
        if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
        maybeStartLight(g, seat, role, h, bot, policy)
        return
      }
      bot.lightIdleKey = null
      if (choice.kind === 'build') {
        const error = act(g, { kind: 'build', i: choice.i, type: choice.type }, undefined, seat)
        if (error) {
          // Planning has no moving units, so a crossing failure will not clear
          // on its own; skip this site rather than retrying it forever.
          bot.failed.add(choice.i + ':' + choice.type)
          bot.macroCache = null
        }
        bot.macroKey = null
      } else {
        const error = act(g, { kind: 'upgrade', i: choice.i }, undefined, seat)
        if (error) {
          bot.failed.add('up:' + choice.i)
          bot.macroCache = null
        }
        bot.macroKey = null
      }
    }
  }
  if (isGreatwood(g) && !policy.companions && policy.autoStart !== false &&
      g.phase === 'plan' && !g.greatwood?.secured && h && !h.respawn &&
      !(h.orders?.length ?? 0) && !h.destination) {
    act(g, { kind: 'start' }, undefined, seat)
  }
  maybeStartLight(g, seat, role, h, bot, policy)
}

function handleCamp(g, seat, policy, bot) {
  if (g.camp.winner !== null) {
    if (g.mode === 'journey' && g.camp.winner === 0) act(g, { kind: 'finishCamp' }, undefined, seat)
    return
  }
  let f = g.party.find((p) => p.player === seat)
  if (!f) {
    act(g, { kind: 'deploy', type: 'ranger' }, undefined, seat)
    f = g.party.find((p) => p.player === seat)
    if (!f) return
  }
  const fighters = [...g.party, ...g.camp.bots]
  const order = botMove(g, fighters, f)
  const yaw = clamp(f.yaw, -Math.PI, Math.PI)
  const pitch = clamp(f.pitch, -1.4, 1.4)
  const speed = 0.15
  const forward = (order.da * Math.sin(yaw) - order.db * Math.cos(yaw)) / speed
  const right = (order.da * Math.cos(yaw) + order.db * Math.sin(yaw)) / speed
  // Fire controlled bursts and crouch while fighting, letting recoil settle.
  let fire = false
  if (order.fire) {
    if (f.weapon && f.weapon !== 'ak') {
      const cycle = f.weapon === 'pistol' ? 7 : f.weapon === 'awp' ? 30 : f.weapon === 'pump' ? 15 : 9
      fire = (bot.campPulse ?? 0) === 0
      bot.campPulse = ((bot.campPulse ?? 0) + 1) % cycle
    } else if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else {
    bot.campPulse = 0
    bot.campPause = bot.campTicks = 0
  }
  act(g, {
    kind: 'campInput',
    input: {
      yaw, pitch, forward: clamp(forward, -1, 1), right: clamp(right, -1, 1),
      fire, jump: false, crouch: !!order.fire, slow: false,
    },
  }, undefined, seat)
}

function approveIronwoodProposals(g, seat) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state) return false
  cleanupIronwoodProposals(g)
  for (const proposal of state.proposals ?? []) {
    if (proposal.kind === 'mark') continue
    if (!proposal.owners?.includes(seat) || proposal.approved?.includes(seat) || proposal.declined?.includes(seat)) continue
    if (proposal.phase !== g.phase) continue
    if (proposal.kind === 'dismantle' && g.phase !== 'plan') continue
    if (proposal.kind === 'combine' && availableGold(g, proposal.player) < (proposal.cost ?? 0)) continue
    if (!act(g, { kind: 'accept', id: proposal.id }, undefined, seat)) return true
  }
  return false
}

function gatheringStormBotAct(g, seat, policy, bot) {
  const state = g?.gatheringStorm
  if (!state || state.secured) return
  let h = g.party.find(p => p.player === seat)
  if (!h && state.phase === 'plan') {
    const choices = availableCharacters(g)
    const type = choices.includes(-1) ? -1 : choices[0]
    if (type !== undefined && !act(g, { kind: 'deploy', type }, undefined, seat)) {
      h = g.party.find(p => p.player === seat)
    }
  }
  if (!h || h.type !== -1 || h.respawn) return
  if (state.phase !== 'plan') return
  if (bot.gsRound !== state.round) {
    bot.gsRound = state.round
    bot.failed?.clear?.()
    bot.macroCache = null
    bot.macroKey = null
  }
  if (approveIronwoodProposals(g, seat)) return
  const chosen = tradeFor(g, seat)
  if (!chosen && !tradeLocked(g, seat)) {
    const count = id => g.party.filter(p => tradeFor(g, p.player) === id).length
    const pick = ['rigger', 'bowyer', 'bellfounder']
      .sort((a, b) => count(a) - count(b) || ['rigger', 'bowyer', 'bellfounder'].indexOf(a) - ['rigger', 'bowyer', 'bellfounder'].indexOf(b))[0]
    const error = act(g, { kind: 'trade', type: pick }, undefined, seat)
    if (!error) return
  }
  if ((h.orders?.length ?? 0) > 0 || h.destination) return
  const before = builderStructureKey(g, seat) + ':' + availableGold(g, seat) + ':' + (state.recipePlans?.length ?? 0) +
    ':' + (state.weapons?.length ?? 0) + ':' + (state.proposals?.length ?? 0)
  threeWatchesBuilderAct(g, seat, policy, bot, h)
  const after = builderStructureKey(g, seat) + ':' + availableGold(g, seat) + ':' + (state.recipePlans?.length ?? 0) +
    ':' + (state.weapons?.length ?? 0) + ':' + (state.proposals?.length ?? 0)
  if (after !== before) return
  if ((h.orders?.length ?? 0) > 0 || h.destination) return
  // Everything affordable is done: signal readiness. The round commits when
  // all active seats are ready and construction has settled.
  if (state.phase === 'plan' && !state.ready?.[String(seat)])
    act(g, { kind: 'ready' }, undefined, seat)
}

export function createBot(policyOverrides = {}, options = {}) {
  const policy = defaultPolicy(policyOverrides)
  const seat = options.seat ?? 1
  const forcedRole = options.role
  const idle = !!options.idle
  const bot = {
    policy, seat,
    failed: new Set(), macroKey: null, campPause: 0, campTicks: 0,
    act(g) {
      bot.loopTick = (bot.loopTick ?? 0) + 1
      const scope = g.frontier + ':' + g.epoch + ':' + g.discovered +
        (isGreatwood(g)
          ? ':' + (g.greatwood?.explored ?? '') + ':' + gwReservationSignature(g) +
            ':' + (g.towers?.length ?? 0) + ':' + availableGold(g, seat)
          : '')
      if (bot.failedScope !== scope) {
        bot.failed.clear()
        bot.failedScope = scope
      }
      if (g.paused || g.phase === 'lost') return
      if (isGatheringStorm(g)) {
        gatheringStormBotAct(g, seat, policy, bot)
        return
      }
      if (approveIronwoodProposals(g, seat)) return
      if (isGreatwood(g)) {
        const down = g.party.find((p) => p.player === seat)
        if (down && down.respawn > 0) {
          greatwoodChooseSpawn(g, seat, down, bot)
          return
        }
      }
      if (idle) {
        // A present but inactive player still deploys (and can draw bites),
        // but issues no movement, shopping, skill or attack commands.
        if (!g.party.some((p) => p.player === seat) && !g.camp) {
          const choices = availableCharacters(g)
          const wanted = desiredRole(g, policy, forcedRole)
          const role = choices.includes(wanted) ? wanted : choices.includes(-1) ? -1 : choices[0]
          if (role !== undefined && role !== 'ranger')
            act(g, { kind: 'deploy', type: role }, undefined, seat)
        }
        return
      }
      if (policy.companions) {
        if (!g.camp) handleDefenseOrRuins(g, seat, policy, bot, forcedRole)
        return
      }
      if (g.camp) {
        handleCamp(g, seat, policy, bot)
        return
      }
      handleDefenseOrRuins(g, seat, policy, bot, forcedRole)
    },
  }
  return bot
}

function siegeTarget(g) {
  const { nexus, shielded, towers } = greatwoodSiegeState(g)
  return nexus && !shielded ? nexus : towers[0]
}
