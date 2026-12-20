// Headless AI players for balance runs. Bots only observe game state and issue
// ordinary validated `act` commands (never mutate `g` directly), so they play
// through the same rules as browser clients and the server.
import {
  rules, skill, skillDef, skillRank, skillRankLimit, towerStats, currentWave, waveScale,
  heroStats,
} from '../public/config.js'
import { act, towerTotals } from '../public/actions.js'
import { buildingCap, builtBuilds } from '../public/state.js'
import { isAct1, act1TowerActive, act1HasSlot, act1LocalTowers, act1TeamUsage } from '../public/act1.js'
import { availableCharacters, pending, ruinTile, towerLimit, levelLimit } from '../public/expedition.js'
import { lightReady, siteApproach, waveStep } from '../public/light.js'
import { walkRoute, routeFor, closestGround } from '../public/pathing.js'
import { isGreatwood } from '../public/greatwood-map.js'
import { isVisible, isExplored } from '../public/explore.js'
import { campOpen, topAt } from '../public/voxel-world.js'
import { attackRay } from '../public/attack-ray.js'
import {
  W, H, x, y, cell, buildableAt, specialAt, sectorStart, sectorEnd, sectorWidth, sectorOf, position, globalTile, boardHeight,
} from '../public/world.js'
import { botMove } from '../public/camp-ai.js'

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
  const path = []
  const seen = new Set()
  let at = start
  while (at >= 0 && at < next.length && !seen.has(at)) {
    seen.add(at)
    if (at === end) break // reaching the keep removes raiders before towers fire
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
    if (runner && g.depth === 10) {
      const stats = { speed: runner.speed || 0.115, armor: runner.armor ?? 0, resist: runner.resist ?? 0 }
      const hp = Math.max(1, Math.ceil((runner.hp ?? 81) * scaling.healthScale))
      extras.push({ group: 'bypass10', stats, count: 4, interval: 6, start: [19, 10] })
      types.set('bypass10', { id: 'bypass10', group: 'bypass10', ...stats, count: 4, hpTotal: hp * 4, extra: true })
    }
  }
  return finish(sequence, types, extras, wave.interval ?? 20)
}

// Total raw HP the next/current wave sends at the keep, using the same scaling
// formula as the simulation so economy decisions track catalog changes.
function waveThreat(g) {
  if (g.area === 'ruins') return 0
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

function activeTowerEntries(g) {
  const entries = []
  for (const t of g.towers) {
    if (isAct1(g) && !act1TowerActive(g, t)) continue
    entries.push({ tile: t.i, stats: towerStats(t), tower: t })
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

// Effective damage one tower deals to each enemy group on this route. The
// total firing-time budget is split across spawns by time spent in range and
// capped per group when towers are combined, so overlapping coverage and
// overkill do not beat spreading DPS across the whole route and its bypasses.
const breakdownScratch = { runs: [], intervals: [], pool: [] }

function towerBreakdown(g, entry, model, profile) {
  const result = new Map()
  const stats = entry.stats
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
  for (const type of profile.types) totalDamage += type.count * shotDamage(stats, type)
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
    const spawn = n * profile.interval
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
  if (stats.radius > 0 && P > 1) {
    const density = pathDensity(model, stats.radius)
    let averageDensity = 0
    for (let r = 0; r < runs.length; r += 2)
      for (let k = runs[r]; k <= runs[r + 1]; k++) averageDensity += density[k]
    averageDensity /= covered
    const travelBase = model.prefixBase[P] * profile.invSpeed + model.prefixTurns[P]
    const pathLength = Math.max(1, P)
    const spacing = Math.max(0.35, profile.interval * (pathLength / Math.max(1, travelBase)))
    hits = Math.max(1, Math.min(Math.min(profile.count, 5), averageDensity / spacing))
  }
  const delay = Math.max(1, stats.delay ?? 1)
  const totalOutput = averageDamage * hits * (occupied / delay) * 0.85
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
    const shot = shotDamage(stats, type)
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
    const shot = shotDamage(stats, extra.stats)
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

function buildChoices(g, h, policy, profile, failed, context) {
  const canBuild = isAct1(g) ? act1HasSlot(g) : builtBuilds(g, h.player) < buildingCap(g, h.player)
  const limit = towerLimit(g)
  const types = rules.towers
    .map((_, index) => index)
    .filter((index) => index < limit && (policy.towerWeights[index] ?? 0) > 0)
  const choices = []
  if (!canBuild || !types.length) return choices
  const path = context.path
  const blocked = excludedTiles(g, h)
  const bias = policy.companions && wallBias(g, policy.companions)
  const sector = g.mode === 'journey' ? g.frontier : 1
  let sectorFirst = 0, sectorLast = g.width - 1
  if (g.mode === 'journey' && !isGreatwood(g)) {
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
    const weight = (policy.towerWeights[type] ?? 1) / (1 + (policy.diversity ?? 0) * counts[type])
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
  const pin = g.units.find((u) => u.hp > 0 && u.task === 'pin')
  if (pin) return pin
  if (g.depth === 6) {
    const officer = g.units.find((u) => u.hp > 0 && u.task === 'officer' && !u.warded)
    if (officer) return officer
  }
  const bearer = g.units.find((u) => u.hp > 0 && u.task === 'bearer' && !u.warded && !u.locked)
  if (bearer) return bearer
  return heroTarget(g, h, policy)
}

// Journey light worlds need a hero on an objective station or attacking a pin
// while the builder's towers hold the lane. The planner switches between the
// two roles during the free planning phase.
function holdHero(g, seat, h, point) {
  if (!point) return false
  const i = cell(point[0], point[1], g.width)
  if (i == null) return false
  if (h.target == null && h.destination &&
      distance(h.destination[0], h.destination[1], point[0], point[1]) < 0.15) return true
  return act(g, { kind: 'move', i, a: point[0], b: point[1] }, undefined, seat) === undefined
}

function lightHeroAct(g, seat, h, policy) {
  if (!g.light || g.phase !== 'play') return false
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
  if (depth === 9 || depth === 10) {
    const site = g.light.sites[waveStep(g)]
    const pin = depth === 10 ? g.units.find((u) => u.hp > 0 && u.task === 'pin') : null
    if (pin) {
      const range = heroStats(h).range
      const [pa, pb] = position(pin, g.width)
      let clear = distance(h.a, h.b, pa, pb) <= range && attackRay(g, h, pin).clear
      if (!clear) {
        const paths = walkRoute(g)
        let best = null, bestScore = Infinity
        const ca = Math.round(pa), cb = Math.round(pb)
        for (let db = -2; db <= 2; db++) for (let da = -2; da <= 2; da++) {
          const col = ca + da, row = cb + db
          if (col < 0 || col >= g.width || row < 0 || row >= H) continue
          const tile = row * g.width + col
          if (paths[tile] < 0) continue
          const d = distance(pa, pb, col, row)
          if (d > range - 0.05) continue
          const probe = { ...h, a: col, b: row, i: tile, to: tile }
          if (!attackRay(g, probe, pin).clear) continue
          const score = distance(h.a, h.b, col, row)
          if (score < bestScore) { bestScore = score; best = [col, row] }
        }
        if (best) {
          holdHero(g, seat, h, best)
          clear = distance(h.a, h.b, best[0], best[1]) <= 1.3 &&
            attackRay(g, h, pin).clear
        }
      }
      if (clear) {
        if (h.target !== pin.id) act(g, { kind: 'attack', id: pin.id }, undefined, seat)
        tryCast(g, seat, h, pin, policy)
      }
      return true
    }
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
  if (!g.light || !['yard', 'ferry'].includes(g.light.location)) return false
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
    if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else {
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
  if (policy.liquidateOld === false || g.mode !== 'journey' || g.phase !== 'plan' || g.camp || isGreatwood(g)) return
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

function builderStructureKey(g, seat) {
  const usage = isAct1(g) ? act1TeamUsage(g) : null
  return [
    g.phase, g.wave, g.epoch, g.frontier, g.discovered, g.area,
    seat, builtBuilds(g, seat), buildingCap(g, seat), sectorEnd(g),
    usage ? [usage.used, usage.queued, usage.cap].join(':') : '',
    g.towers.map((t) => t.i + ':' + t.type + ':' + t.level + ':' + (t.building ? 1 : 0)).join(','),
    g.light ? g.light.sites.map((s) => s.name + ':' + (s.powered ? 1 : 0)).join(',') : '',
    g.worldScaling ? [g.worldScaling.kind, g.worldScaling.humans, g.worldScaling.bots].join(':') : '',
  ].join('|')
}

function macroStateKey(g, seat) {
  const usage = isAct1(g) ? act1TeamUsage(g) : null
  return [
    g.phase, g.wave, g.epoch, g.frontier, g.discovered, g.area, g.gold,
    seat, builtBuilds(g, seat), buildingCap(g, seat), sectorEnd(g),
    usage ? [usage.used, usage.queued, usage.cap].join(':') : '',
    g.towers.map((t) => t.i + ':' + t.type + ':' + t.level).join(','),
    g.units.length, g.party.length,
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
  const canBuild = isAct1(g) ? act1HasSlot(g) : builtBuilds(g, h.player) < buildingCap(g, h.player)
  if (canBuild) {
    for (let type = 0; type < limit; type++) {
      if (!((policy.towerWeights[type] ?? 0) > 0)) continue
      const cost = rules.towers[type]?.levels[0]?.cost
      if (Number.isFinite(cost)) cheapest = Math.min(cheapest, cost)
    }
  }
  for (const t of g.towers) {
    if (t.fixed) continue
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
  if (forced === undefined && g.mode === 'journey' && g.discovered != null) {
    const heroes = choices.filter((type) => Number.isInteger(type) && type >= 0)
    const canBuild = choices.includes(-1)
    const wantsHero = g.area === 'ruins' || (g.light && [6, 9, 10].includes(g.depth))
    const wantsRanger = g.light && g.depth === 7 && choices.includes('ranger')
    if (g.phase === 'play' && h && (h.type === -1 || Number.isInteger(h.type) || h.type === 'ranger')) {
      if (g.area === 'ruins' && h.type === -1 && !h.respawn) {
        const busy = (h.orders?.length ?? 0) > 0 || !!h.destination
        if (busy) return -1
        if (g.gold > 0 && canBuild) {
          const idle = bot.lightIdleKey === macroStateKey(g, seat)
          if (!idle && cheapestSpend(g, h, policy) <= g.gold) return -1
        }
      } else return h.type
    }
    if (g.phase === 'plan' && !bot.camp) {
      const busy = h?.type === -1 && !h.respawn &&
        ((h.orders?.length ?? 0) > 0 || !!h.destination)
      if (busy) return -1
      if (canBuild && g.gold > 0) {
        const idle = bot.lightIdleKey === macroStateKey(g, seat)
        if (!idle && cheapestSpend(g, h ?? { player: seat }, policy) <= g.gold) return -1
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
  if (g.depth === 9 || g.depth === 10) return g.light.sites[waveStep(g)] ?? null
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
    if (g.gold > 0 && bot.lightIdleKey !== macroStateKey(g, seat)) return
    const wantsHero = g.area === 'ruins' || [6, 9, 10].includes(g.depth)
    if (wantsHero && availableCharacters(g).some((type) => Number.isInteger(type) && type >= 0)) return
  }
  act(g, { kind: 'start' }, undefined, seat)
}


function greatwoodRangerAct(g, seat, h, bot, policy) {
  if (!isGreatwood(g) || !h || h.type !== 'ranger' || h.respawn) return false
  const rings = g.greatwood?.rings ?? []
  if (!rings.length) return false
  const bearer = g.units.find((u) => u.hp > 0 && u.task === 'bearer' && isVisible(g, u.i))
  const owned = rings.filter((ring) => ring.progress === 60 && !(ring.inside?.[1] > 0))
  const open = rings.filter((ring) => ring.progress < 60 && ring.progress > -60)
  const pool = bearer ? [rings.find((ring) => ring.id === bearer.ring) ?? rings[0]] : (open.length ? open : owned.length ? owned : rings)
  const target = pool.slice().sort((a, b) =>
    distance(h.a, h.b, a.a, a.b) - distance(h.a, h.b, b.a, b.b) ||
    (a.progress < 0 ? -1 : 0) - (b.progress < 0 ? -1 : 0))[0]
  let da = 0, db = 0
  if (target && distance(h.a, h.b, target.a, target.b) > 0.35) {
    const tile = Math.round(target.b) * g.width + Math.round(target.a)
    const paths = walkRoute(g, tile, g.towers, true)
    let point = [x(tile, g.width), y(tile, g.width)]
    if (paths[h.i] >= 0 && paths[h.i] !== h.i) {
      const next = paths[h.i]
      point = [x(next, g.width), y(next, g.width)]
    } else if (paths[tile] < 0) {
      point = closestGround(paths, h, target.a, target.b, g)
    }
    const dx = point[0] - h.a, dy = point[1] - h.b, d = Math.hypot(dx, dy) || 1
    da = dx / d * 0.15
    db = dy / d * 0.15
  }
  let yaw = Math.atan2(da, -db)
  let pitch = 0
  const foe = g.units.filter((u) => u.hp > 0 && u.task === 'bearer' && isVisible(g, u.i))
    .sort((a, b) => distance(h.a, h.b, a.a, a.b) - distance(h.a, h.b, b.a, b.b))[0]
  if (foe) {
    const dx = foe.a - h.a, dy = foe.b - h.b
    yaw = Math.atan2(dx, -dy)
    const floor = topAt(g, foe.a, foe.b, 0.16)
    const z = Number.isFinite(floor) ? floor : 0
    pitch = Math.atan2(z + 0.3 - ((Number.isFinite(h.z) ? h.z : 0) + 0.53), Math.max(0.1, Math.hypot(dx, dy)))
  } else if (!da && !db && target) {
    const dx = target.a - h.a, dy = target.b - h.b
    if (dx || dy) yaw = Math.atan2(dx, -dy)
  }
  const sin = Math.sin(yaw), cos = Math.cos(yaw)
  const forward = clamp((sin * da - cos * db) / 0.15, -1, 1)
  const right = clamp((cos * da + sin * db) / 0.15, -1, 1)
  let fire = false
  if (foe && g.phase === 'play') {
    if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else bot.campPause = bot.campTicks = 0
  act(g, {
    kind: 'campInput',
    input: {
      yaw: clamp(yaw, -Math.PI, Math.PI), pitch: clamp(pitch, -1.4, 1.4),
      forward, right, fire, jump: false, crouch: !!foe, slow: false,
    },
  }, undefined, seat)
  return true
}

function handleDefenseOrRuins(g, seat, policy, bot, forcedRole) {
  const choices = availableCharacters(g)
  let h = g.party.find((p) => p.player === seat)
  const role = roleForWorld(g, policy, forcedRole, bot, h, seat)
  if (!policy.companions && (g.phase === 'plan' || (g.area === 'ruins' && h?.type === -1))) {
    if (!h && role !== 'ranger') {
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
    heroAct(g, seat, h, policy)
    maybeStartLight(g, seat, role, h, bot, policy)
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
          sectorOf(g, t.i) === (g.mode === 'journey' ? g.frontier : 1))) return
      reserve = rules.towers[0].levels[0].cost
    }
    // Repair damaged lane structures when standing in reach (Sunken Road).
    if (g.area === 'ruins' && g.gold >= 5 + reserve) {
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
    if (comfortable && !(g.gold > bankCap)) {
      bot.macroKey = stateKey
      if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
      maybeStartLight(g, seat, role, h, bot, policy)
      return
    }
    if (!(g.gold > 0)) {
      bot.macroKey = stateKey
      if (g.light && g.phase === 'plan') bot.lightIdleKey = stateKey
      maybeStartLight(g, seat, role, h, bot, policy)
      return
    }
    const availableGold = g.gold - reserve
    let choice = null
    for (const option of cache.choices) {
      if (option.cost > availableGold) continue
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
        if (!String(error).includes('crossing')) bot.failed.add(choice.i + ':' + choice.type)
        bot.macroCache = null
      }
      bot.macroKey = null
    } else {
      const error = act(g, { kind: 'upgrade', i: choice.i }, undefined, seat)
      if (error) {
        if (!String(error).includes('crossing')) bot.failed.add('up:' + choice.i)
        bot.macroCache = null
      }
      bot.macroKey = null
    }
  }
  if (isGreatwood(g) && !policy.companions && g.phase === 'plan' && !g.greatwood?.secured && h && !h.respawn &&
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
    if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else {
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

export function createBot(policyOverrides = {}, options = {}) {
  const policy = defaultPolicy(policyOverrides)
  const seat = options.seat ?? 1
  const forcedRole = options.role
  const idle = !!options.idle
  const bot = {
    policy, seat,
    failed: new Set(), macroKey: null, campPause: 0, campTicks: 0,
    act(g) {
      const scope = g.frontier + ':' + g.epoch + ':' + g.discovered
      if (bot.failedScope !== scope) {
        bot.failed.clear()
        bot.failedScope = scope
      }
      if (g.paused || g.phase === 'lost') return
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
