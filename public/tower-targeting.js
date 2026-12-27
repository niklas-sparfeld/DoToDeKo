// Target priority controls for aimed attack towers in The Forked Path.
import { rules, towerStats } from './config.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { sectorEnd, x, y } from './world.js'
import { stepLength } from './pathing.js'

export const TOWER_PRIORITIES = Object.freeze(['first', 'strongest', 'weakest', 'support'])
export const DEFAULT_PRIORITY = 'first'

export function towerPriority(tower) {
  if (TOWER_PRIORITIES.includes(tower?.priority)) return tower.priority
  if (!tower) return DEFAULT_PRIORITY
  const def = rules.towers?.[tower.type]
  let stats = null
  try { stats = towerStats(tower) } catch {}
  if (def?.levels?.[0]?.heaviest || stats?.heaviest) return 'strongest'
  return DEFAULT_PRIORITY
}

export function isSupportUnit(u) {
  if (!u || u.structure) return false
  const stats = rules.wave.enemies?.[u.type] ?? null
  return u.type === 'healer' || u.type === 'shield-bearer' ||
    !!stats?.heal || stats?.support === true || u.support === true
}

function supportRank(u) {
  const stats = rules.wave.enemies?.[u.type] ?? null
  if (u.type === 'healer' || stats?.heal) return 0
  if (u.type === 'shield-bearer' || stats?.shieldBearer || u.support === true) return 1
  return 2
}

// Remaining path length from the unit's current interpolated position to the
// keep, following the live raider route. Ties fall back to the stable ID.
export function remainingRoute(g, u, goal = sectorEnd(g)) {
  if (!u || u.structure) return Infinity
  if (u.reachedKeep || u.i === goal) return 0
  const width = g.width ?? 31
  const next = g.next
  if (!Array.isArray(next) || !Number.isInteger(u.i) || u.i < 0 || u.i >= next.length) return Infinity
  const fromTile = (start) => {
    let at = start, total = 0
    const seen = new Set()
    for (let n = 0; n < next.length + 2; n++) {
      if (at === goal) return total
      if (seen.has(at)) return Infinity
      seen.add(at)
      const step = next[at]
      if (!Number.isInteger(step) || step < 0 || step === at) return Infinity
      total += stepLength(at, step, width)
      at = step
    }
    return Infinity
  }
  const to = Number.isInteger(u.to) && u.to >= 0 && u.to < next.length ? u.to : u.i
  const p = Number.isFinite(u.p) ? Math.max(0, Math.min(1, u.p)) : 0
  if (to === u.i) return fromTile(u.i)
  const tail = fromTile(to)
  if (!Number.isFinite(tail)) return Infinity
  return (1 - p) * stepLength(u.i, to, width) + tail
}

function compareRouteId(g, a, b, distances) {
  const da = distances.get(a.id) ?? remainingRoute(g, a)
  const db = distances.get(b.id) ?? remainingRoute(g, b)
  distances.set(a.id, da)
  distances.set(b.id, db)
  return da - db || a.id - b.id
}

function sortUnits(g, units, priority) {
  const distances = new Map()
  const list = [...units]
  if (priority === 'strongest') {
    list.sort((a, b) => (b.hp ?? 0) - (a.hp ?? 0) || compareRouteId(g, a, b, distances))
  } else if (priority === 'weakest') {
    list.sort((a, b) => (a.hp ?? 0) - (b.hp ?? 0) || compareRouteId(g, a, b, distances))
  } else {
    list.sort((a, b) => compareRouteId(g, a, b, distances))
  }
  return list
}

// Sort eligible candidates for one aimed tower. Support falls back to First
// when no support enemy is present. Focus marks still take precedence.
export function orderTowerCandidates(g, tower, candidates, {
  priority = towerPriority(tower), heaviest = false,
} = {}) {
  const list = [...candidates]
  if (!list.length) return list
  const units = list.map(entry => entry.target ?? entry)
  let ranked
  if (heaviest) {
    ranked = sortUnits(g, units, 'strongest')
  } else if (priority === 'support') {
    const support = units.filter(isSupportUnit)
    ranked = support.length
      ? support.sort((a, b) => supportRank(a) - supportRank(b) ||
        compareRouteId(g, a, b, new Map()))
      : sortUnits(g, units, 'first')
  } else ranked = sortUnits(g, units, priority)
  const byId = new Map(list.map(entry => [(entry.target ?? entry).id, entry]))
  return ranked.map(unit => byId.get(unit.id))
}

export function chooseTowerCandidate(g, tower, candidates, options = {}) {
  if (!candidates?.length) return null
  if (tower?.focusId != null) {
    const marked = candidates.find(entry => (entry.target ?? entry).id === tower.focusId)
    if (marked) return marked
  }
  return orderTowerCandidates(g, tower, candidates, options)[0] ?? null
}

export function towerAimed(g, tower) {
  if (!tower || tower.fixed || tower.weapon || tower.borrowed || !(isForkedPath(g) || isIronwood(g) || isGatheringStorm(g))) return false
  const def = rules.towers?.[tower.type]
  if (!def) return false
  if (def.trade && def.role === 'aura') return false
  if (def.levels?.[0]?.aura) return false
  const stats = towerStats(tower)
  if (stats?.continuousSlow > 0 || stats?.field) return false
  return (stats?.attack ?? 0) > 0 || (stats?.magic ?? 0) > 0
}

export function priorityError(priority) {
  return TOWER_PRIORITIES.includes(priority) ? null : 'Unknown priority'
}

export function branchFor(tower, branchId) {
  if (!tower || typeof branchId !== 'string') return null
  return rules.towers?.[tower.type]?.branches?.find(branch => branch.id === branchId) ?? null
}

export function towerAtTile(g, i) {
  return Number.isInteger(i) ? g.towers?.find(t => t.i === i) ?? null : null
}

export { x, y }
