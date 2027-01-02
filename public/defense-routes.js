import { marchGoal } from './command-groups.js'
// An objective groups entrances and active marchers by destination. Ownership
// and spawn position do not determine the destination. Plans are transient.
import { sectorStart, sectorEnd, forestEntries, greatwoodEntryTile, isGreatwood } from './world.js'
import { routeFor, refreshRaiderRoute } from './pathing.js'

// Single-keep games own their route directly. A defending team can own
// its own objective without duplicating terrain or any actor collections.
export function defenseState(g, side = g.maul?.viewerSide ?? 0) {
  return g.maul && g.maul.viewerSide !== side ? g.maul.sides[side] : g
}

export function defenseGoal(g, side) {
  return defenseState(g, side).goal ?? sectorEnd(g)
}

export function refreshDefenseRoute(g, side) {
  return refreshRaiderRoute(g, g.towers, defenseGoal(g, side), defenseState(g, side))
}

export function defenseObjective(g, side) {
  const { units } = g
  const goal = defenseGoal(g, side)
  const entries = forestEntries(g)
  const entrances = entries ? entries.map(entry => greatwoodEntryTile(g, entry)) : [defenseState(g, side).entrance ?? sectorStart(g)]
  // Patrols follow their own orders. Greatwood's bearer does too.
  const marchers = !entries ? units.filter(u => !u.task &&
    (!g.commandGroups ? u.goalTile == null || u.goalTile === goal : marchGoal(g, u) === goal))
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
