// Shared placement rules for both builders. Foreman previews, Engineer batch
// previews, relocation and execution all validate cells, tower availability and
// building slots through these helpers. Previews never mutate state.
import { rules } from './config.js'
import { boardTiles, buildableAt, laneAt, sectorOf, isGreatwood, isThreeWatches } from './world.js'
import { isAct1, act1Battlefield, act1TeamUsage } from './act1.js'
import { usesBuildingShares, hasBuildingSlot } from './building-slots.js'
import { builtBuilds, buildingCap } from './state.js'
import { towerAllowed } from './expedition.js'
import { tradePlanError } from './watch-trades.js'
import { greatwoodExplored } from './greatwood-vision.js'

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
  return isThreeWatches(g) ? tradePlanError(g, player, type) : null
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
