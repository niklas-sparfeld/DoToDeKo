// An objective groups entrances and active marchers by destination. Ownership
// and spawn position do not determine the destination. Plans are transient.
import { sectorStart, sectorEnd, forestEntries, greatwoodEntryTile, isGreatwood } from './world.js'
import { routeFor } from './pathing.js'

export function defenseObjective(g, units = g.units) {
  const goal = sectorEnd(g)
  const entries = forestEntries(g)
  const entrances = entries ? entries.map(entry => greatwoodEntryTile(g, entry)) : [sectorStart(g)]
  // Patrols follow their own orders. Greatwood's bearer does too.
  const marchers = !entries ? units.filter(u => !u.task && (u.goalTile == null || u.goalTile === goal))
    : isGreatwood(g) ? units.filter(u => u.task !== 'bearer') : units
  return { goal, entrances, marchers }
}

// Compute each destination once for the proposed layout. No live route is
// replaced until the caller accepts the entire plan, including walker access.
export function planDefenseRoutes(g, towers, objectives, waiting) {
  const routes = new Map()
  for (const { goal, entrances, marchers } of objectives) {
    if (!routes.has(goal)) routes.set(goal, routeFor(g, towers, goal))
    const next = routes.get(goal)
    if (next[goal] !== goal || entrances.some(i => !(next[i] >= 0)))
      return { routes, error: 'Keep a path open' }
    for (const u of marchers) {
      if (!(u.hp > 0) || u.structure || u.reachedKeep) continue
      // A ghost can wait on an occupied tile. Execution must recheck it.
      if (waiting?.has(u.i) || waiting?.has(u.to)) continue
      if ((Number.isInteger(u.i) && !(next[u.i] >= 0)) ||
          (Number.isInteger(u.to) && !(next[u.to] >= 0)))
        return { routes, error: 'Keep a path open' }
    }
  }
  return { routes, error: null }
}
