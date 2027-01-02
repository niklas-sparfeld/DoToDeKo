import { orderQueue } from './command-groups.js'
// Shared placement rules for both builders. Foreman previews, Engineer batch
// previews, relocation and execution all validate cells, tower availability and
// building slots through these helpers. Previews never mutate state.
import { availableGold } from './gold.js'
import { rules, heroStats } from './config.js'
import { boardTiles, buildableAt, laneAt, isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, x, boardRow, isForestBoard, greatwoodEntryTile, mapAt, worldCell } from './world.js'
import { isAct1, act1Battlefield, act1TeamUsage } from './act1.js'
import { usesBuildingShares, hasBuildingSlot } from './building-slots.js'
import { builtBuilds, buildingCap } from './state.js'
import { towerAllowed } from './expedition.js'
import { tradePlanError } from './watch-trades.js'
import { overlapsSite } from './navigation.js'
import { defenseObjective, planDefenseRoutes } from './defense-routes.js'
import { blockedSite } from './light.js'
import { stepLength, walkRoute } from './pathing.js'
import { GREATWOOD_MIDPOINT } from './greatwood-map.js'
import { greatwoodExplored } from './greatwood-vision.js'
import { near } from './combat.js'
import { isSprengplatz } from './world-policy.js'
import { isSoilWorld, soilGroundOf, soilStoreOf, soilGenerationOf, commitSoilProposal } from './range-terrain.js'
import { createRangeGroundState, attachRangeGround } from './range-ground.js'
import { createTrenchGroundState, attachTrenchGround } from './trench-ground.js'

export const ravineHint = 'Ravine floor · Build on the raised banks or grassy approaches'

// Queued Foreman orders and Engineer ghost jobs share the same reserved tiles.
export function plannedBuilds(g, ignore) {
  const list = []
  for (const h of g.party)
    for (const order of orderQueue(g, h) ?? [])
      if (order.kind === 'build' && order.planned && order !== ignore)
        list.push({ order, player: h.player, i: order.i, type: order.type })
  for (const job of g.blueprintJobs ?? [])
    if (job && job !== ignore && job.kind === 'blueprint' &&
        Number.isInteger(job.i) && Number.isInteger(job.type))
      list.push({ order: job, player: job.player, i: job.i, type: job.type })
  return list
}

export function constructionBoundsError(g, i) {
  return Number.isInteger(i) && i >= 0 && i < boardTiles(g) ? null : 'No construction here'
}

export function constructionLandError(g, i) {
  if (!isAct1(g)) return null
  if (!act1Battlefield(g)) return 'No construction in this land'
  return null
}

// Bounds, terrain, forest visibility and land restrictions in one place.
export function constructionCellError(g, i, side) {
  const bounds = constructionBoundsError(g, i)
  if (bounds) return bounds
  if (!buildableAt(g, i, side)) return laneAt(g, i) ? ravineHint : 'No construction here'
  if (isGreatwood(g) && !greatwoodExplored(g, i)) return 'Explore this ground first'
  return constructionLandError(g, i)
}

export function constructionTowerError(g, type, player) {
  if (!Number.isInteger(type) || !rules.towers?.[type]) return 'Unknown tower'
  if (!towerAllowed(g, type, player)) return 'Unlock this tower first'
  return isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g) ? tradePlanError(g, player, type) : null
}

export function greatwoodSlotUsed(g, ignore) {
  return (g.towers ?? []).filter(t => !t.fixed).length + plannedBuilds(g, ignore).length
}

// Shared slot accounting across previews and batch validation. Foreman's
// immediate preview uses the area-practice personal-budget check that ignores ghosts.
export function constructionSlotError(g, player, count = 1, { ignore = null, countPlans = true } = {}) {
  if (!Number.isInteger(count) || count < 0) return 'Building limit reached'
  if (!count) return null
  if (usesBuildingShares(g))
    return hasBuildingSlot(g, player, count, ignore) ? null : 'Building limit reached'
  if (isGreatwood(g))
    return count + greatwoodSlotUsed(g, ignore) > buildingCap(g, 0)
      ? 'Building limit reached' : null
  if (isAct1(g))
    return count > act1TeamUsage(g, ignore).free ? 'Building limit reached' : null
  const planned = countPlans
    ? plannedBuilds(g, ignore).filter(o => o.player === player).length : 0
  return builtBuilds(g, player) + planned + count > buildingCap(g, player)
    ? 'Building limit reached' : null
}

export function crossingError(g, i) {
  for (const u of g.units) {
    if (u.i === i || u.to === i || overlapsSite(u, i, g.width, g.height)) return 'Enemy crossing'
    if (stepLength(u.i, u.to, g.width) > 1) {
      const side = Math.sign(u.to - u.i) * g.width
      if (i === u.i + side || i === u.to - side) return 'Enemy crossing'
    }
  }
  for (const u of g.allies ?? [])
    if (!u.structure && (u.i === i || u.to === i || overlapsSite(u, i, g.width, g.height))) return 'Ally crossing'
  for (const h of g.party)
    if (h.active && !h.respawn && (i === h.i || i === h.to || overlapsSite(h, i, g.width, g.height))) return heroStats(h).name + ' crossing'
  return
}

// A ghost turns red while its cost exceeds the treasury or a unit still stands on it.
export function ghostBlocked(g, order) {
  const tower = rules.towers[order?.type]
  if (!tower) return true
  const player = order.player ?? g.party.find(h => orderQueue(g, h)?.includes(order))?.player
  return availableGold(g, player) < tower.levels[0].cost || !!crossingError(g, order.i)
}

export function waitingError(error) {
  return error === 'Need more gold' || (typeof error === 'string' && error.endsWith(' crossing'))
}

export function inBuildRange(g, h, i) {
  return near(h, x(i, g.width), boardRow(g, i), rules.wave.buildRange, g.width, g.height)
}

// All construction paths test the same proposed terrain and tower layout.
// Keep terrain-specific access constraints separate from raider routing.
export function placementRoutes(g, towers, waiting, side) {
  const objective = defenseObjective(g, side)
  const forest = isForestBoard(g)
  const { routes, error } = planDefenseRoutes(g, towers, [objective], forest ? null : waiting)
  const next = routes.get(objective.goal)
  if (error) return { next, error }
  const paths = walkRoute(g, objective.goal, towers, forest)
  const access = isGreatwood(g) ? clearingAccess(g, next, paths)
    : forest ? forestAccess(g, objective.entrances, paths) : blockedSite(g, paths)
  return { next, paths, error: access }
}

function forestAccess(g, entrances, paths) {
  if (entrances.some(i => !(paths[i] >= 0))) return 'Keep a path open'
  for (const h of g.party) {
    if (!h.active || h.respawn) continue
    const tile = h.destination && worldCell(g, ...h.destination)
    if (paths[h.i] < 0 || paths[h.to] < 0 || (tile != null && paths[tile] < 0))
      return 'Keep ' + heroStats(h).name + ' connected'
  }
}

function clearingAccess(g, route, walk) {
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  if (!(route[mid] >= 0)) return 'Keep the clearing road open'
  for (const ring of g.greatwood?.rings ?? []) {
    const tile = ring.b * g.width + ring.a
    if (!(route[tile] >= 0) || !(walk[tile] >= 0)) return 'Keep ' + ring.name + ' reachable'
  }
  {
    const map = mapAt(g, 0)
    for (const supply of map.supplies ?? []) {
      const tile = supply.b * g.width + supply.a
      if (!(walk[tile] >= 0)) return 'Keep ' + supply.name + ' reachable'
    }
  }
  return null
}


export const SOIL_LEVEL_DEEP_EXTRA_TICKS = 100
export const SOIL_LEVEL_SHALLOW_MAX = 4

// Shared building-site soil probe for ghosts, queued orders and placement.
export function soilLeveling(g, i) {
  if (!isSoilWorld(g) || !Number.isInteger(i)) return { mode: 'none', depth: 0, extraTicks: 0 }
  const state = soilGroundOf(g)
  const depth = state?.depths?.get(i) ?? 0
  if (!(depth > 0)) return { mode: 'none', depth: 0, extraTicks: 0 }
  const mode = depth <= SOIL_LEVEL_SHALLOW_MAX ? 'shallow' : 'deep'
  return { mode, depth, extraTicks: mode === 'deep' ? SOIL_LEVEL_DEEP_EXTRA_TICKS : 0 }
}

function attachWorldGround(g, state) {
  if (isSprengplatz(g)) attachRangeGround(g, state)
  else attachTrenchGround(g, state)
}

// Attach a temporary leveled site for preview/preview-route checks, then
// restore the live ground without publishing any change.
export function withLeveledSite(g, i, fn) {
  const plan = soilLeveling(g, i)
  if (plan.mode === 'none') return fn(plan)
  const old = soilGroundOf(g)
  if (!old) return fn(plan)
  const generation = soilGenerationOf(g)
  const state = isSprengplatz(g)
    ? createRangeGroundState({ generation, revision: old.revision })
    : createTrenchGroundState(g, { generation, revision: old.revision })
  state.depths = new Map(old.depths)
  state.relief = new Map(old.relief)
  state.depths.delete(i)
  state.relief.delete(i)
  state.revision = (old.revision ?? 0) + 1
  state.payload = old.payload
  state.depthsRef = old.depthsRef
  attachWorldGround(g, state)
  try {
    return fn(plan)
  } finally {
    attachWorldGround(g, old)
  }
}

export function commitLevelSite(g, i) {
  const state = soilGroundOf(g)
  if (!state) return { changed: false, already: true }
  if (!(state.depths.get(i) > 0)) return { changed: false, already: true }
  const depths = new Map(state.depths)
  const relief = new Map(state.relief)
  depths.delete(i)
  relief.delete(i)
  return commitSoilProposal(g, { changed: true, depths, relief, dirtyTiles: [i] })
}

// After the extra deep-site delay, revalidate and level under the reserved
// tower. Selling or destroying it before this leaves the cut untouched.
export function tickTowerSoilLeveling(g) {
  if (!isSoilWorld(g)) return
  for (const tower of g.towers ?? []) {
    if (!Number.isInteger(tower.levelExtra) || tower.levelExtra <= 0) continue
    tower.levelExtra--
    if (tower.levelExtra > 0) continue
    const result = commitLevelSite(g, tower.i)
    if (result.changed || result.already) delete tower.levelExtra
    else tower.levelExtra = 1
  }
}

export function attachSoilLeveling(next, leveling) {
  if (!Array.isArray(next) && (!next || typeof next !== 'object')) return next
  for (const key of ['leveling', 'soilLeveling', 'extraTicks', 'levelExtraTicks']) {
    const value = key === 'extraTicks' || key === 'levelExtraTicks'
      ? (leveling?.extraTicks ?? 0) : leveling
    Object.defineProperty(next, key, {
      value, enumerable: false, configurable: true, writable: true,
    })
  }
  return next
}

export function snapshotGround(g) {
  if (!isSoilWorld(g)) return null
  const store = soilStoreOf(g)
  if (!store) return null
  const state = soilGroundOf(g)
  return { store, terrain: store.terrain, hasTerrain: Object.hasOwn(store, 'terrain'), state }
}

export function restoreGroundSnapshot(g, snap) {
  if (!snap) return
  if (snap.hasTerrain) snap.store.terrain = snap.terrain
  else delete snap.store.terrain
  attachWorldGround(g, snap.state)
}
