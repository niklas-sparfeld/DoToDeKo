// Shared placement rules for both builders. Foreman previews, Engineer batch
// previews, relocation and execution all validate cells, tower availability and
// building slots through these helpers. Previews never mutate state.
import { availableGold } from './gold.js'
import { rules, heroStats } from './config.js'
import { boardTiles, buildableAt, laneAt, sectorOf, isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, x, y, sectorEnd, GREATWOOD_ENTRIES, FORKED_PATH_ENTRIES, greatwoodEntryTile, mapAt } from './world.js'
import { isAct1, act1Battlefield, act1TeamUsage } from './act1.js'
import { usesBuildingShares, hasBuildingSlot } from './building-slots.js'
import { builtBuilds, buildingCap } from './state.js'
import { towerAllowed } from './expedition.js'
import { tradePlanError } from './watch-trades.js'
import { overlapsSite } from './navigation.js'
import { stepLength, routeFor, walkRoute } from './pathing.js'
import { GREATWOOD_MIDPOINT } from './greatwood-map.js'
import { greatwoodExplored } from './greatwood-vision.js'
import { near } from './combat.js'

export const ravineHint = 'Ravine floor · Build on the raised banks or grassy approaches'

// Queued Foreman orders and Engineer ghost jobs share the same reserved tiles.
export function plannedBuilds(g, ignore) {
  const list = []
  for (const h of g.party)
    for (const order of h.orders ?? [])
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
  if (sectorOf(g, i) !== g.frontier) return 'Earlier lands keep their towers'
  return null
}

// Bounds, terrain, forest visibility and land restrictions in one place.
export function constructionCellError(g, i) {
  const bounds = constructionBoundsError(g, i)
  if (bounds) return bounds
  if (!buildableAt(g, i)) return laneAt(g, i) ? ravineHint : 'No construction here'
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
// immediate preview keeps its legacy personal-budget check that ignores ghosts.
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
    if (u.i === i || u.to === i || overlapsSite(u, i, g.width)) return 'Enemy crossing'
    if (stepLength(u.i, u.to, g.width) > 1) {
      const side = Math.sign(u.to - u.i) * g.width
      if (i === u.i + side || i === u.to - side) return 'Enemy crossing'
    }
  }
  for (const u of g.allies ?? [])
    if (!u.structure && (u.i === i || u.to === i || overlapsSite(u, i, g.width))) return 'Ally crossing'
  for (const h of g.party)
    if (h.active && !h.respawn && (i === h.i || i === h.to || overlapsSite(h, i, g.width))) return heroStats(h).name + ' crossing'
  return
}

// A ghost turns red while its cost exceeds the treasury or a unit still stands on it.
export function ghostBlocked(g, order) {
  const tower = rules.towers[order?.type]
  if (!tower) return true
  const player = order.player ?? g.party.find(h => h.orders?.includes(order))?.player
  return availableGold(g, player) < tower.levels[0].cost || !!crossingError(g, order.i)
}

export function waitingError(error) {
  return error === 'Need more gold' || (typeof error === 'string' && error.endsWith(' crossing'))
}

export function inBuildRange(g, h, i) {
  return near(h, x(i, g.width), y(i, g.width), rules.wave.buildRange, g.width)
}

export function greatwoodPlacementError(g, towers, paths, next) {
  if (!isGreatwood(g)) return null
  const route = next ?? routeFor(g, towers, sectorEnd(g), false)
  for (const entry of GREATWOOD_ENTRIES) {
    const tile = greatwoodEntryTile(g, entry)
    if (!(route[tile] >= 0)) return 'Keep a path open'
  }
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  if (!(route[mid] >= 0)) return 'Keep the clearing road open'
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.task === 'bearer' || u.structure) continue
    if (Number.isInteger(u.i) && !(route[u.i] >= 0)) return 'Keep a path open'
    if (Number.isInteger(u.to) && u.to !== u.i && !(route[u.to] >= 0)) return 'Keep a path open'
  }
  const walk = paths ?? walkRoute(g, sectorEnd(g), towers, true)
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
