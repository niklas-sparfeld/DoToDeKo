// Construction command family: Foreman build/repair/rush/relocate previews and
// execution, tower upgrade/sale quotes and Engineer Focus Fire. act stays the
// public dispatcher; placement rules live in construction.js.
import { availableGold, spendGold } from './gold.js'
import { rules, heroStats, refund } from './config.js'
import { levelLimit } from './expedition.js'
import {
  isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, isForestBoard, boardTiles, specialAt, sectorStart, sectorEnd,
  sectorOf, fieldCell, boardHeight, x, y,
} from './world.js'
import { isAct1, act1Battlefield, act1TowerActive } from './act1.js'
import { WORKER, isBlueprintType, isBuilderType } from './builders.js'
import { eligibleUpgradeTower, eligibleSaleTower, towerEntry } from './planners.js'
import {
  moveDestination, towerMoving, cancelTowerMove, combatMoveAvailable, cancelRushForTower,
} from './relocate.js'
import { routeFor, refreshRaiderRoute, walkRoute } from './pathing.js'
import { pointOpen } from './navigation.js'
import { blockedSite } from './light.js'
import { near } from './combat.js'
import { isVisible } from './explore.js'
import {
  plannedBuilds, constructionCellError, constructionSlotError, constructionTowerError,
  constructionLandError, crossingError, inBuildRange, greatwoodPlacementError,
  soilLeveling, withLeveledSite, attachSoilLeveling, commitLevelSite,
  snapshotGround, restoreGroundSnapshot,
} from './construction.js'
import { threeWatchesPlacementError, threeWatchesPlacementWarning } from './three-watches.js'
import { forkedPathPlacementError, forkedPathPlacementWarning, forkedPathRoutePreview } from './forked-path.js'
import { TOWER_PRIORITIES, towerAimed, towerPriority } from './tower-targeting.js'
import { reserveWatchTrade, towerTrade, watchAuraCoverage } from './watch-trades.js'
import { buildTime } from './state.js'
import { replaceOrders } from './units.js'
import { UNHANDLED, busy, enqueue } from './command-utils.js'
import { cleanupIronwoodProposals } from './command-ironwood.js'
import { isRecipeWorld } from './ironwood.js'
const isBranchWorld = g => isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)

export function preview(g, i, type = 0, builder, ignoreOrder) {
  const prepaid = ignoreOrder?.prepaid === true
  const cellError = constructionCellError(g, i)
  if (cellError) return cellError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  const slotError = constructionSlotError(g, builder.player, 1, { ignore: ignoreOrder, countPlans: false })
  if (slotError) return slotError
  if (!prepaid) {
    const towerError = constructionTowerError(g, type, builder.player)
    if (towerError) return towerError
  } else if (!Number.isInteger(type) || !rules.towers?.[type]) return 'Unknown tower'
  const plans = plannedBuilds(g, ignoreOrder)
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i) || moveDestination(g) === i)
    return 'Occupied tile'
  if (!prepaid && availableGold(g, builder.player) < rules.towers[type].levels[0].cost) return 'Need more gold'
  const crossing = crossingError(g, i)
  if (crossing) return crossing
  return withLeveledSite(g, i, leveling => {
    const towers = [...g.towers, { i, type }]
    const next = routeFor(g, towers, sectorEnd(g), false)
    if (isForestBoard(g)) {
      const paths = walkRoute(g, sectorEnd(g), towers, true)
      const blocked = isThreeWatches(g)
        ? threeWatchesPlacementError(g, towers, paths, next)
        : isBranchWorld(g)
          ? forkedPathPlacementError(g, towers, paths, next)
          : greatwoodPlacementError(g, towers, paths, next)
      if (blocked) return blocked
      for (const h of g.party) if (h.active && !h.respawn) {
        if (h.type !== 'ranger' && Number.isFinite(h.a) && !pointOpen(g, paths, h.a, h.b))
          return heroStats(h).name + ' crossing'
        if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !pointOpen(g, paths, ...h.destination)))
          return 'Keep ' + heroStats(h).name + ' connected'
      }
      if (isThreeWatches(g) || isBranchWorld(g)) {
        const warning = isBranchWorld(g)
          ? forkedPathPlacementWarning(g, i, type)
          : threeWatchesPlacementWarning(g, i, type)
        if (warning) Object.defineProperty(next, 'warning', { value: warning, enumerable: false, configurable: true })
        const coverage = watchAuraCoverage(g, i, type)
        if (coverage) Object.defineProperty(next, 'coverage', { value: coverage, enumerable: false, configurable: true })
        if (isBranchWorld(g)) {
          const routePreview = forkedPathRoutePreview(g, next, i, type)
          if (routePreview) {
            Object.defineProperty(next, 'routePreview', { value: routePreview, enumerable: false, configurable: true })
            Object.defineProperty(next, 'routes', { value: routePreview.routes, enumerable: false, configurable: true })
            Object.defineProperty(next, 'covered', { value: routePreview.covered, enumerable: false, configurable: true })
          }
        }
      }
      return attachSoilLeveling(next, { ...leveling, durationTicks: buildTime(g) + leveling.extraTicks })
    }
    const start = sectorStart(g)
    if (next[start] < 0 || g.units.some((u) => !u.task && !u.structure && next[u.to] < 0)) return 'Keep a path open'
    const paths = walkRoute(g, sectorEnd(g), towers)
    const blocked = blockedSite(g, paths)
    if (blocked) return blocked
    for (const h of g.party) if (h.active && !h.respawn) {
      if (h.type !== 'ranger' && Number.isFinite(h.a) && !pointOpen(g, paths, h.a, h.b))
        return heroStats(h).name + ' crossing'
      if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !pointOpen(g, paths, ...h.destination)))
        return 'Keep ' + heroStats(h).name + ' connected'
    }
    return attachSoilLeveling(next, { ...leveling, durationTicks: buildTime(g) + leveling.extraTicks })
  })
}

// Shift-queued plans skip gold and crossing checks: the ghost waits instead.
export function planPreview(g, i, type = 0, builder) {
  const cellError = constructionCellError(g, i)
  if (cellError) return cellError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  const slotError = constructionSlotError(g, builder.player)
  if (slotError) return slotError
  const towerError = constructionTowerError(g, type, builder.player)
  if (towerError) return towerError
  const plans = plannedBuilds(g)
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i) || moveDestination(g) === i)
    return 'Occupied tile'
  return withLeveledSite(g, i, leveling => {
    const reserved = new Set([...plans.map((o) => o.i), i])
    const towers = [...g.towers, ...plans.map((o) => ({ i: o.i, type: o.type })), { i, type }]
    const next = routeFor(g, towers, sectorEnd(g), false)
    if (isForestBoard(g)) {
      const paths = walkRoute(g, sectorEnd(g), towers, true)
      const blocked = isThreeWatches(g)
        ? threeWatchesPlacementError(g, towers, paths, next)
        : isBranchWorld(g)
          ? forkedPathPlacementError(g, towers, paths, next)
          : greatwoodPlacementError(g, towers, paths, next)
      if (blocked) return blocked
      for (const h of g.party) if (h.active && !h.respawn) {
        if (reserved.has(h.i) || reserved.has(h.to)) continue
        const goal = h.destination && fieldCell(...h.destination, g.width, boardHeight(g))
        if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !reserved.has(goal) && !pointOpen(g, paths, ...h.destination)))
          return 'Keep ' + heroStats(h).name + ' connected'
      }
      if (isThreeWatches(g) || isBranchWorld(g)) {
        const warning = isBranchWorld(g)
          ? forkedPathPlacementWarning(g, i, type)
          : threeWatchesPlacementWarning(g, i, type)
        if (warning) Object.defineProperty(next, 'warning', { value: warning, enumerable: false, configurable: true })
        const coverage = watchAuraCoverage(g, i, type)
        if (coverage) Object.defineProperty(next, 'coverage', { value: coverage, enumerable: false, configurable: true })
        if (isBranchWorld(g)) {
          const routePreview = forkedPathRoutePreview(g, next, i, type)
          if (routePreview) {
            Object.defineProperty(next, 'routePreview', { value: routePreview, enumerable: false, configurable: true })
            Object.defineProperty(next, 'routes', { value: routePreview.routes, enumerable: false, configurable: true })
            Object.defineProperty(next, 'covered', { value: routePreview.covered, enumerable: false, configurable: true })
          }
        }
      }
      return attachSoilLeveling(next, { ...leveling, durationTicks: buildTime(g) + leveling.extraTicks })
    }
    if (next[sectorStart(g)] < 0) return 'Keep a path open'
    const paths = walkRoute(g, sectorEnd(g), towers)
    const blocked = blockedSite(g, paths)
    if (blocked) return blocked
    for (const h of g.party) if (h.active && !h.respawn) {
      if (reserved.has(h.i) || reserved.has(h.to)) continue
      const goal = h.destination && fieldCell(...h.destination, g.width)
      if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !reserved.has(goal) && !pointOpen(g, paths, ...h.destination)))
        return 'Keep ' + heroStats(h).name + ' connected'
    }
    return attachSoilLeveling(next, { ...leveling, durationTicks: buildTime(g) + leveling.extraTicks })
  })
}

export function towerTotals(g, towers) {
  let cost = 0,
    sale = 0
  for (const t of towers) {
    if (t.level + 1 < levelLimit(g)) {
      const next = rules.towers[t.type].levels[t.level + 1]
      if (next) cost += next.cost ?? 0
    } else if (isBranchWorld(g) && !t.branch && rules.towers[t.type]?.branches?.length &&
        t.level + 1 === rules.towers[t.type].levels.length) {
      // A specialization requires an explicit branch choice.
    }
    sale += refund(g, t)
  }
  return { cost, sale }
}

function pathTiles(next, start, end) {
  if (!Array.isArray(next) || !Number.isInteger(start) || start < 0 || start >= next.length) return []
  const tiles = [start]
  let at = start
  for (let n = 0; n < next.length; n++) {
    if (at === end) break
    const step = next[at]
    if (!Number.isInteger(step) || step < 0 || step === at || tiles.includes(step)) break
    tiles.push(step)
    at = step
  }
  return tiles
}

function reachableBuildSite(g, h, i, towers = g.towers) {
  if (!Number.isInteger(i)) return false
  const paths = walkRoute(g, sectorEnd(g), towers)
  const width = g.width
  for (let j = 0; j < paths.length; j++) {
    if (paths[j] < 0) continue
    if (Math.hypot(x(i, width) - x(j, width), y(i, width) - y(j, width)) > rules.wave.buildRange) continue
    return true
  }
  return false
}

export function relocatePreview(g, h, towerId, to, { arrival = false, pending = g?.towerMove } = {}) {
  const tower = g?.towers?.find(t => t.id === towerId)
  const result = {
    towerId: tower?.id ?? null, from: tower?.i ?? null, to,
    oldBonus: 0, newBonus: 0, lostBonus: 0, gainedBonus: 0,
    oldTerrain: null, newTerrain: null,
    routeBefore: [], routeAfter: [], routeLengthBefore: 0, routeLengthAfter: 0,
    routeChanged: false,
    phase: g?.phase ?? 'plan', combatMoveUsed: !!g?.combatMoveUsed,
    combatMoveAvailable: g ? combatMoveAvailable(g) : false,
    error: null,
  }
  if (!g) return { ...result, error: 'Unknown land' }
  if (!h || h.type !== WORKER) return { ...result, error: 'Worker required' }
  if (!h.active || h.respawn) return { ...result, error: 'Builder unavailable' }
  if (!tower || !Number.isInteger(tower.id) || !Number.isInteger(tower.owner)) {
    return { ...result, error: 'Choose a tower' }
  }
  const oldTerrain = specialAt(g, tower.i)
  const oldBonus = oldTerrain?.range ?? 0
  result.oldTerrain = oldTerrain?.name ?? null
  result.oldBonus = oldBonus
  if (!Number.isInteger(to) || to < 0 || to >= boardTiles(g))
    return { ...result, error: 'Choose a destination' }
  const newTerrain = specialAt(g, to)
  const newBonus = newTerrain?.range ?? 0
  result.newTerrain = newTerrain?.name ?? null
  result.newBonus = newBonus
  result.lostBonus = Math.max(0, oldBonus - newBonus)
  result.gainedBonus = Math.max(0, newBonus - oldBonus)
  if (pending && !arrival) {
    if (pending.id === tower.id && pending.to === to && pending.player === h.player)
      return result
    return { ...result, error: 'A tower move is already in progress' }
  }
  if (pending && arrival && (pending.id !== tower.id || pending.to !== to || pending.player !== h.player))
    return { ...result, error: 'Selection changed' }
  if (tower.fixed) return { ...result, error: 'Fixed device' }
  if (isRecipeWorld(g) && tower.weapon != null) return { ...result, error: 'Combined in a weapon' }
  if (isAct1(g) && !act1TowerActive(g, tower)) return { ...result, error: 'Towers in earlier lands stay on guard' }
  if (arrival && pending && tower.i !== pending.from) return { ...result, error: 'Selection changed' }
  if (g.phase === 'play' && g.combatMoveUsed)
    return { ...result, error: 'No combat moves left this wave' }
  if (tower.building > 0) return { ...result, error: 'Tower is still building' }
  const cellError = constructionCellError(g, to)
  if (cellError) return { ...result, error: cellError }
  if (to === tower.i || g.towers.some(t => t !== tower && t.i === to))
    return { ...result, error: 'Occupied tile' }
  const plans = plannedBuilds(g)
  if (plans.some(p => p.i === to)) return { ...result, error: 'Occupied tile' }
  const crossing = crossingError(g, to)
  if (crossing) return { ...result, error: crossing }
  return withLeveledSite(g, to, leveling => {
    const proposed = g.towers.map(t => t === tower
      ? { ...t, i: to }
      : { i: t.i, type: t.type, level: t.level ?? 0 })
    const plannedTowers = plans.map(p => ({ i: p.i, type: p.type, level: 0 }))
    const towersForRoute = [...proposed, ...plannedTowers]
    const beforeNext = Array.isArray(g.next) && g.next.length === boardTiles(g) ? g.next
      : routeFor(g, g.towers, sectorEnd(g), false)
    const afterNext = routeFor(g, towersForRoute, sectorEnd(g), false)
    const start = sectorStart(g), end = sectorEnd(g)
    result.routeBefore = pathTiles(beforeNext, start, end)
    result.routeAfter = pathTiles(afterNext, start, end)
    result.routeLengthBefore = result.routeBefore.length
    result.routeLengthAfter = result.routeAfter.length
    result.routeChanged = result.routeBefore.join(',') !== result.routeAfter.join(',')
    if (isForestBoard(g)) {
      const paths = walkRoute(g, end, towersForRoute, true)
      const blocked = isThreeWatches(g)
        ? threeWatchesPlacementError(g, towersForRoute, paths, afterNext)
        : isBranchWorld(g)
          ? forkedPathPlacementError(g, towersForRoute, paths, afterNext)
          : greatwoodPlacementError(g, towersForRoute, paths, afterNext)
      if (blocked) return { ...result, error: blocked }
    } else if (afterNext[start] < 0 ||
        g.units.some(u => !u.task && !u.structure && Number.isInteger(u.i) &&
          ((Number.isInteger(u.to) && afterNext[u.to] < 0) || afterNext[u.i] < 0) &&
          u.i !== to && u.to !== to)) {
      return { ...result, error: 'Keep a path open' }
    }
    const paths = walkRoute(g, end, towersForRoute, isForestBoard(g))
    const blocked = isForestBoard(g) ? null : blockedSite(g, paths)
    if (blocked) return { ...result, error: blocked }
    const reserved = new Set(plans.map(p => p.i))
    for (const p of g.party) {
      if (!p.active || p.respawn) continue
      if (reserved.has(p.i) || reserved.has(p.to)) continue
      if (p.type !== 'ranger' && Number.isFinite(p.a) && !pointOpen(g, paths, p.a, p.b))
        return { ...result, error: heroStats(p).name + ' crossing' }
      if (paths[p.i] < 0 || paths[p.to] < 0 || (p.destination && !pointOpen(g, paths, ...p.destination)))
        return { ...result, error: 'Keep ' + heroStats(p).name + ' connected' }
    }
    if (!arrival) {
      if (!reachableBuildSite(g, h, tower.i))
        return { ...result, error: 'No route to tower' }
      if (!reachableBuildSite(g, h, to))
        return { ...result, error: 'No route to destination' }
    }
    if (isBranchWorld(g)) {
      const preview = forkedPathRoutePreview(g, afterNext, to, tower.type, { ...tower, i: to })
      if (preview) {
        Object.defineProperty(result, 'routesAfter', { value: preview.routes, enumerable: false, configurable: true })
        Object.defineProperty(result, 'coveredAfter', { value: preview.covered, enumerable: false, configurable: true })
        Object.defineProperty(result, 'routePreview', { value: preview, enumerable: false, configurable: true })
      }
    }
    return attachSoilLeveling(result, { ...leveling, durationTicks: buildTime(g) + leveling.extraTicks })
  })
}

function manage(g, kind, i, selection, details = {}, h = null) {
  const requestedBranch = details.branch ?? null
  const strict = details.planner === true || details.towers !== undefined ||
    details.amount !== undefined || details.loss !== undefined ||
    details.phase !== undefined
  if (details.phase !== undefined && details.phase !== g.phase) return 'Phase changed'
  // Compare the displayed types and levels before spending gold.
  let entries = []
  if (Array.isArray(details.towers)) {
    if (!details.towers.length || details.towers.length > g.towers.length) return 'Choose a tower'
    for (const raw of details.towers) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
          !Number.isInteger(raw.i) || !Number.isInteger(raw.type) || !Number.isInteger(raw.level))
        return 'Invalid selection'
      entries.push({ id: raw.id, i: raw.i, type: raw.type, level: raw.level, branch: raw.branch })
    }
  } else {
    if (selection === undefined) {
      const t = g.towers.find((t) => t.i === i)
      if (!t) return 'Choose a tower'
      selection = [[i, t.type, t.level]]
    }
    if (!Array.isArray(selection) || !selection.length || selection.length > g.towers.length)
      return 'Choose a tower'
    for (const entry of selection) {
      if (!Array.isArray(entry) || entry.length < 3 || entry.length > 4) return 'Invalid selection'
      entries.push({ i: entry[0], type: entry[1], level: entry[2], ...(entry.length === 4 ? { branch: entry[3] } : {}) })
    }
  }
  const remaining = new Map(g.towers.map((t) => [t.i, t]))
  const byId = new Map(g.towers.filter(t => Number.isInteger(t.id)).map((t) => [t.id, t]))
  const seen = new Set()
  const towers = []
  for (const entry of entries) {
    const { id, i: tile, type, level, branch } = entry
    const t = id !== undefined ? byId.get(id) : remaining.get(tile)
    if (!t || t.i !== tile || t.type !== type || (t.level ?? 0) !== (level ?? 0)) return 'Selection changed'
    if (branch !== undefined && (t.branch ?? null) !== branch) return 'Selection changed'
    if (seen.has(t)) return 'Selection changed'
    if (isAct1(g) && !act1TowerActive(g, t)) return 'Towers in earlier lands stay on guard'
    if (t.fixed) return 'Fixed device'
    if (isRecipeWorld(g) && t.weapon != null) return 'Combined in a weapon'
    if (isRecipeWorld(g) && kind === 'sell' && h && Number.isInteger(t.owner) && t.owner !== h.player)
      return 'Not your tower'
    if (towerMoving(g, t)) return 'Tower is relocating'
    if (strict) {
      if (kind === 'upgrade' && !eligibleUpgradeTower(g, t)) {
        const def = rules.towers[t.type]
        const next = def.levels[(t.level ?? 0) + 1]
        if (!next) {
          if (isBranchWorld(g) && !t.branch && def.branches?.length) {
            if (!requestedBranch) return 'Choose specialization'
          } else return 'Maximum level'
        } else if (!(isBranchWorld(g) && requestedBranch) || (t.level ?? 0) + 1 < def.levels.length) {
          return 'Next level locked'
        }
      }
      if (kind === 'sell' && !eligibleSaleTower(g, t)) return 'Selection changed'
    }
    seen.add(t)
    remaining.delete(tile)
    towers.push(t)
  }
  const branchUpgrade = requestedBranch != null
  if (kind === 'upgrade' && branchUpgrade) {
    if (!isBranchWorld(g)) return 'Unknown specialization'
    let cost = 0
    for (const t of towers) {
      const def = rules.towers[t.type]
      const branch = def?.branches?.find(item => item.id === requestedBranch)
      if (!branch) return 'Unknown specialization'
      if (t.branch) return 'Maximum level'
      if ((t.level ?? 0) + 1 < def.levels.length) return 'Next level locked'
      cost += branch.cost
    }
    if (details.amount !== undefined && details.amount !== cost) return 'Price changed'
    if (!spendGold(g, h.player, cost)) return 'Need more gold'
    for (const t of towers) {
      const branch = rules.towers[t.type].branches.find(item => item.id === requestedBranch)
      t.spent += branch.cost
      t.branch = requestedBranch
    }
    return
  }
  const { cost, sale } = towerTotals(g, towers)
  const invested = towers.reduce((sum, t) => sum + (Number.isFinite(t.spent) ? t.spent : 0), 0)
  const loss = Math.max(0, invested - sale)
  if (kind === 'sell') {
    if (details.amount !== undefined && details.amount !== sale) return 'Price changed'
    if (details.loss !== undefined && details.loss !== loss) return 'Price changed'
    g.gold += sale
    for (const t of towers) cancelRushForTower(g, t.id)
    g.towers = g.towers.filter(t => !seen.has(t))
    refreshRaiderRoute(g)
    if (isRecipeWorld(g)) cleanupIronwoodProposals(g)
    return
  }
  if (kind !== 'upgrade') return 'Action unavailable'
  if (!cost) {
    if (isBranchWorld(g) && towers.some(t => !t.branch &&
        rules.towers[t.type]?.branches?.length &&
        (t.level ?? 0) + 1 === rules.towers[t.type].levels.length)) return 'Choose specialization'
    return 'Maximum level'
  }
  if (details.amount !== undefined && details.amount !== cost) return 'Price changed'
  if (!spendGold(g, h.player, cost)) return 'Need more gold'
  for (const t of towers) {
    const next = rules.towers[t.type].levels[(t.level ?? 0) + 1]
    if (!next || (t.level ?? 0) + 1 >= levelLimit(g)) continue
    t.spent += next.cost
    t.level = (t.level ?? 0) + 1
  }
  if (isRecipeWorld(g)) cleanupIronwoodProposals(g)
}

function rushTargetError(g, h, id) {
  if (!Number.isInteger(id)) return 'Choose an unfinished tower'
  const tower = g.towers.find(t => t.id === id)
  if (!tower || !Number.isInteger(tower.owner)) return 'Choose an unfinished tower'
  if (tower.fixed) return 'Fixed device'
  if (isAct1(g) && !act1TowerActive(g, tower)) return 'Towers in earlier lands stay on guard'
  if (towerMoving(g, tower)) return 'Tower is relocating'
  if (!(tower.building > 0)) return 'Tower is already complete'
  for (const p of g.party) {
    if (p === h || !p.active || p.respawn) continue
    if (p.rush === id || (p.orders ?? []).some(o => o.kind === 'rush' && o.id === id))
      return 'Another builder is already rushing this site'
  }
  return null
}

export function placeTower(g, h, i, type, next, {
  robot = false, prepaid = false, borrowed = false, spent: paidCost = null,
} = {}) {
  if (constructionLandError(g, i)) return
  const spent = Number.isFinite(paidCost) ? paidCost : rules.towers[type].levels[0].cost
  const leveling = soilLeveling(g, i)
  const special = specialAt(g, i)
  const health = rules.wave.towerHealth
  const tower = {
    id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
    i, type, hp: health, max: health, level: 0, spent, ready: g.tick,
    rangeBonus: special?.range ?? 0,
    ...(robot ? { robot: true } : {}),
    ...(borrowed ? { borrowed: true } : {}),
  }
  const watchTuning = isThreeWatches(g) ? g.threeWatches?.tuning
    : isForkedPath(g) ? g.forkedPath?.tuning
      : isIronwood(g) ? g.ironwood?.tuning
        : isGatheringStorm(g) ? g.gatheringStorm?.tuning : null
  const buildTicks = (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && towerTrade(type)
    ? (watchTuning?.newPlanBuildTicks ?? 40)
    : buildTime(g)
  const oldSerial = g.towerSerial
  // Shallow damage levels at reservation; deep cuts stay until the extra five
  // seconds elapse, then level under the reserved tower.
  let shallowSnap = null
  if (leveling.mode === 'shallow') {
    shallowSnap = snapshotGround(g)
    g.towers.push(tower)
    const leveled = commitLevelSite(g, i)
    if (!leveled.changed && !leveled.already) {
      g.towers.pop()
      g.towerSerial = oldSerial
      restoreGroundSnapshot(g, shallowSnap)
      refreshRaiderRoute(g)
      return
    }
  }
  if (!prepaid && !spendGold(g, h.player, spent)) {
    if (leveling.mode === 'shallow') {
      g.towers.pop()
      restoreGroundSnapshot(g, shallowSnap)
      refreshRaiderRoute(g)
    }
    g.towerSerial = oldSerial
    return
  }
  Object.assign(tower, {
    owner: h.player, epoch: g.epoch,
    building: buildTicks + (leveling.mode === 'deep' ? leveling.extraTicks : 0),
    ...(leveling.mode === 'deep' ? { levelExtra: leveling.extraTicks } : {}),
  })
  if (leveling.mode !== 'shallow') g.towers.push(tower)
  g.next = next
  if (isRecipeWorld(g)) cleanupIronwoodProposals(g)
  return tower
}

// Worker orders before hero movement/casting: repair, relocate, rush and focus.
export function runWorkerCommand(g, command, h) {
  const { kind, id, target, i, to, queue, action, clear, enemyId } = command
  if (kind === 'repair' && isBuilderType(h.type)) {
    const target = g.allies.find(u => u.structure && u.id === id)
    if (!target || target.hp >= target.max) return 'Choose a damaged allied structure'
    if (isAct1(g) && (!act1Battlefield(g) || !Number.isInteger(target.i) || sectorOf(g, target.i) !== g.frontier))
      return 'Structures in earlier lands stay on guard'
    if (!near(target, h.a, h.b, rules.wave.buildRange, g.width)) return 'Move closer to repair'
    if (!spendGold(g, h.player, 5)) return 'Need 5 gold'
    cancelTowerMove(g, h.player)
    if (h.rush != null) cancelRushForTower(g, h.rush)
    target.hp = Math.min(target.max, target.hp + 35)
    return
  }
  if (kind === 'relocate' || kind === 'relocateTower' || kind === 'moveTower') {
    if (h.type !== WORKER) return 'Worker required'
    if (g.towerMove) return 'A tower move is already in progress'
    const towerId = Number.isInteger(id) ? id : Number.isInteger(target) ? target : null
    const dest = Number.isInteger(i) ? i : Number.isInteger(to) ? to : null
    const check = relocatePreview(g, h, towerId, dest, { pending: null })
    if (check.error) return check.error
    const tower = g.towers.find(t => t.id === towerId)
    replaceOrders(h)
    g.towerMove = { id: tower.id, player: h.player, from: tower.i, to: dest, stage: 'approach' }
    h.orders.push({ kind: 'relocate', id: tower.id, to: dest })
    return
  }
  if (kind === 'rush') {
    if (h.type !== WORKER) return 'Worker required'
    const towerId = Number.isInteger(id) ? id : Number.isInteger(target) ? target : null
    const error = rushTargetError(g, h, towerId)
    if (error) return error
    if (queue && busy(h)) return enqueue(h, { kind: 'rush', id: towerId })
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    h.orders.push({ kind: 'rush', id: towerId })
    h.rush = towerId
    return
  }
  if (['priority', 'targetPriority', 'targeting', 'setPriority', 'choosePriority', 'towerPriority', 'setTargetPriority', 'aimPriority'].includes(kind)) {
    if (!isBranchWorld(g)) return 'Action unavailable'
    if (!isBuilderType(h.type)) return 'Builder required'
    const priority = command.priority ?? command.targetPriority ?? command.targeting ??
      command.value ?? (typeof command.type === 'string' ? command.type : undefined)
    if (!TOWER_PRIORITIES.includes(priority)) return 'Unknown priority'
    const rawEntries = []
    if (Array.isArray(command.towers)) {
      if (!command.towers.length || command.towers.length > g.towers.length) return 'Choose a tower'
      for (const raw of command.towers) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
            !Number.isInteger(raw.i) || !Number.isInteger(raw.type) || !Number.isInteger(raw.level))
          return 'Invalid selection'
        rawEntries.push({ id: raw.id, i: raw.i, type: raw.type, level: raw.level, branch: raw.branch })
      }
    } else if (Array.isArray(command.selection)) {
      const idList = Array.isArray(command.towerIds) ? command.towerIds
        : Array.isArray(command.ids) ? command.ids : []
      if (!command.selection.length || command.selection.length > g.towers.length ||
          (idList.length && idList.length !== command.selection.length)) return 'Choose a tower'
      for (const [n, entry] of command.selection.entries()) {
        if (!Array.isArray(entry) || entry.length < 3 || entry.length > 4) return 'Invalid selection'
        rawEntries.push({ id: idList[n], i: entry[0], type: entry[1], level: entry[2],
          ...(entry.length === 4 ? { branch: entry[3] } : {}) })
      }
    } else if (Array.isArray(command.towerIds) || Array.isArray(command.ids)) {
      const idList = Array.isArray(command.towerIds) ? command.towerIds : command.ids
      if (!idList.length || idList.length > g.towers.length) return 'Choose a tower'
      for (const towerId of idList) {
        const t = g.towers.find(candidate => candidate.id === towerId)
        if (!t) return 'Selection changed'
        rawEntries.push(towerEntry(t))
      }
    } else if (Number.isInteger(command.i)) {
      const t = g.towers.find(candidate => candidate.i === command.i)
      if (!t) return 'Choose a tower'
      rawEntries.push(towerEntry(t))
    } else return 'Choose a tower'
    const byId = new Map(g.towers.filter(t => Number.isInteger(t.id)).map(t => [t.id, t]))
    const seen = new Set()
    const selected = []
    for (const entry of rawEntries) {
      const t = entry.id != null ? byId.get(entry.id)
        : g.towers.find(candidate => candidate.i === entry.i)
      if (!t || t.i !== entry.i || t.type !== entry.type || (t.level ?? 0) !== entry.level) return 'Selection changed'
      if (entry.branch !== undefined && (t.branch ?? null) !== entry.branch) return 'Selection changed'
      if (seen.has(t)) continue
      if (t.fixed || towerMoving(g, t)) return 'Action unavailable'
      if (!towerAimed(g, t)) return 'Action unavailable'
      seen.add(t)
      selected.push(t)
    }
    if (!selected.length) return 'Choose a tower'
    for (const t of selected) t.priority = priority
    return
  }
  if (kind === 'focus' || kind === 'focusFire' || kind === 'clearFocus') {
    const { selection, towers: rawTowers, towerIds, ids, clear: clearField } = command
    if (h.type !== WORKER) return 'Worker required'
    const clearing = kind === 'clearFocus' || action === 'clear' || clearField === true ||
      target === null || enemyId === null
    const targetId = enemyId !== undefined ? enemyId : (target !== undefined ? target : id)
    const rawEntries = []
    if (Array.isArray(rawTowers)) {
      if (!rawTowers.length || rawTowers.length > g.towers.length) return 'Choose a tower'
      for (const raw of rawTowers) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
            !Number.isInteger(raw.i) || !Number.isInteger(raw.type) || !Number.isInteger(raw.level))
          return 'Invalid selection'
        rawEntries.push({ id: raw.id, i: raw.i, type: raw.type, level: raw.level })
      }
    } else if (Array.isArray(selection)) {
      const idList = Array.isArray(towerIds) ? towerIds : Array.isArray(ids) ? ids : []
      if (!selection.length || selection.length > g.towers.length ||
          (idList.length && idList.length !== selection.length)) return 'Choose a tower'
      for (const [n, entry] of selection.entries()) {
        if (!Array.isArray(entry) || entry.length !== 3) return 'Invalid selection'
        rawEntries.push({ id: idList[n], i: entry[0], type: entry[1], level: entry[2] })
      }
    } else if (Array.isArray(towerIds) || Array.isArray(ids)) {
      const idList = Array.isArray(towerIds) ? towerIds : ids
      if (!idList.length || idList.length > g.towers.length) return 'Choose a tower'
      for (const towerId of idList) {
        const t = g.towers.find(candidate => candidate.id === towerId)
        if (!t) return 'Selection changed'
        rawEntries.push(towerEntry(t))
      }
    } else if (Number.isInteger(i)) {
      const t = g.towers.find(candidate => candidate.i === i)
      if (!t) return 'Choose a tower'
      rawEntries.push(towerEntry(t))
    } else return 'Choose a tower'
    if (!rawEntries.length || rawEntries.length > g.towers.length) return 'Choose a tower'
    const byId = new Map(g.towers.filter(t => Number.isInteger(t.id)).map(t => [t.id, t]))
    const seen = new Set()
    const selected = []
    for (const entry of rawEntries) {
      if (!Number.isInteger(entry.id)) return 'Tower ID required'
      const t = byId.get(entry.id)
      if (!t || t.i !== entry.i || t.type !== entry.type || (t.level ?? 0) !== entry.level)
        return 'Selection changed'
      if (seen.has(t)) continue
      if (isAct1(g) && !act1TowerActive(g, t)) return 'Towers in earlier lands stay on guard'
      if (t.fixed) return 'Fixed device'
      if (towerMoving(g, t)) return 'Tower is relocating'
      if (t.building > 0) return 'Tower is still building'
      seen.add(t)
      selected.push(t)
    }
    if (!clearing) {
      if (!Number.isInteger(targetId)) return 'Choose an enemy'
      const unit = g.units.find(u => u.id === targetId && u.hp > 0)
      if (!unit || unit.reachedKeep || unit.structure || !isVisible(g, unit.i)) return 'Target unavailable'
      for (const t of selected) t.focusId = targetId
    } else {
      for (const t of selected) delete t.focusId
    }
    return
  }
  return UNHANDLED
}

// Upgrade and sale commands run before hero movement handling.
export function runTowerUpgradeCommand(g, command, h) {
  const { kind } = command
  if (kind !== 'upgrade' && kind !== 'sell') return UNHANDLED
  const { i, selection, towers, amount, loss, phase, planner } = command
  const branch = command.branch ?? command.specialization ?? command.upgradeBranch ?? command.branchId ?? null
  // Engineers must submit the displayed quote, even for one tower.
  if (isBlueprintType(h.type) && (planner !== true || !Array.isArray(towers) ||
      towers.some(t => !Number.isInteger(t?.id)) || phase == null ||
      !Number.isFinite(amount) || (kind === 'sell' && !Number.isFinite(loss))))
    return 'Use the tower planner'
  return manage(g, kind, i, selection, { towers, amount, loss, phase, planner, branch }, h)
}

// Build command runs after hero movement/casting handling.
export function runBuildCommand(g, command, h) {
  const { kind, i, type = 0, queue, rush } = command
  if (kind !== 'build') return UNHANDLED
  if (isBlueprintType(h.type)) return 'Use the blueprint tool'
  if (rush === true && h.type !== WORKER) return 'Worker required'
  if (queue) {
    const planned = planPreview(g, i, type, h)
    if (typeof planned === 'string') return planned
    const tradeError = reserveWatchTrade(g, h.player, type)
    if (tradeError) return tradeError
    return enqueue(h, { kind, i, type, planned: true, ...(rush === true ? { rush: true } : {}) })
  }
  const next = preview(g, i, type, h)
  if (typeof next === 'string') return next
  const tradeError = reserveWatchTrade(g, h.player, type)
  if (tradeError) return tradeError
  cancelTowerMove(g, h.player)
  replaceOrders(h)
  if (!inBuildRange(g, h, i))
    return enqueue(h, { kind, i, type, ...(rush === true ? { rush: true } : {}) })
  const tower = placeTower(g, h, i, type, next)
  if (rush === true && tower) {
    h.orders.push({ kind: 'rush', id: tower.id })
    h.rush = tower.id
  }
}
