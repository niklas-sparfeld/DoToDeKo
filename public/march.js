import { finishOrder, marchGoal } from './command-groups.js'
import { enemy, rules } from './config.js'
import { sectorEnd, x, boardRow, specialAt } from './world.js'
import { towerAt, stepLength } from './pathing.js'
import { resolveRaiderProfile } from './movement.js'
import { directedEdge, walker } from './navigation.js'
import { slowFactor } from './combat.js'

// Single-keep worlds use g.next. With several goals the same roster can
// contain interleaved marchers, each following its assigned route once.
export function marchRaiders(g, routes) {
  const march = beginMarch(g)
  const completed = []
  const home = routes ? null : sectorEnd(g)
  for (const u of g.units) {
    if (u.task || u.structure || !(u.hp > 0)) continue
    const goal = routes ? marchGoal(g, u) : home
    if (goal == null) continue
    const next = routes ? routes.get(goal) : g.next
    if (!next) throw new Error('Missing raider route for goal ' + goal)
    if (!march(u, next, goal, enemy(u).speed)) continue
    if (routes) finishOrder(g, u)
    const nextGoal = routes ? marchGoal(g, u) : null
    completed.push({ unit: u, goal, final: nextGoal == null })
    u.to = nextGoal == null ? u.i : routes.get(nextGoal)[u.i]
    u.p = 0
    u.moving = nextGoal != null
  }
  return completed
}

function beginMarch(g) {
  const profile = resolveRaiderProfile(g)
  const edgeCache = new Map()
  const edgeCost = (from, to) => {
    if (!profile || from === to) return 0
    const key = from + '>' + to
    if (edgeCache.has(key)) return edgeCache.get(key)
    const value = directedEdge(g, from, to, profile, { body: walker })
    const result = value === null ? null : value / 1000
    edgeCache.set(key, result)
    return result
  }
  return function march(u, route, goal, speed) {
    if (u.stun > 0) {
      u.moving = false
      return false
    }
    const paused = u.pause > 0
    if (paused) u.pause--
    if (paused || u.rootTicks > 0) {
      u.moving = false
      return false
    }
    if (towerAt(g, u.to)) {
      u.to = u.i
      u.p = 0
    }
    if (u.to === u.i && towerAt(g, route[u.i])) {
      const tower = towerAt(g, route[u.i])
      u.moving = false
      u.facing = Math.atan2(x(tower.i, g.width) - x(u.i, g.width), boardRow(g, tower.i) - boardRow(g, u.i))
      return false
    }
    const length = stepLength(u.i, u.to, g.width)
    const extra = edgeCost(u.i, u.to)
    if (extra === null) {
      u.to = u.i
      u.p = 0
      return false
    }
    const span = length + extra
    const travel = speed * (specialAt(g, u.i)?.speed ?? 1) * slowFactor(u)
    u.p += travel / Math.max(1e-6, span)
    if (u.p >= 1) {
      const remaining = (u.p - 1) * span
      // Glide through shallow bends. Keep the maze delay for sharp turns.
      const next = route[u.to]
      const dx = x(u.to, g.width) - x(u.i, g.width)
      const dy = boardRow(g, u.to) - boardRow(g, u.i)
      const stop = !(next >= 0) || !!towerAt(g, next)
      if (!stop && dx * (x(next, g.width) - x(u.to, g.width)) + dy * (boardRow(g, next) - boardRow(g, u.to)) <= 0)
        u.pause = rules.wave.turnPause
      u.i = u.to
      if (stop) {
        u.to = u.i
        u.p = 0
      } else {
        u.to = next
        const nextExtra = edgeCost(u.i, u.to)
        u.p = nextExtra === null ? 0 : remaining / Math.max(1e-6, stepLength(u.i, u.to, g.width) + nextExtra)
      }
    }
    if (u.i === goal) return true
    const step = u.to !== u.i ? u.to : route[u.i] >= 0 ? route[u.i] : u.to
    u.facing = Math.atan2(x(step, g.width) - x(u.i, g.width), boardRow(g, step) - boardRow(g, u.i))
    u.moving = !(u.to === u.i && towerAt(g, route[u.i]))
    return false
  }
}
