import { surface, rifleRadius } from './camp-map.js'
import { heroStats } from './config.js'
import { W, x, y, sectorEnd, elevationAt } from './world.js'
import { pointOpen } from './navigation.js'
import { walkRoute } from './pathing.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { clearBuilderCombat } from './builder-health.js'

export const distance = (a, b, width = W) => Math.hypot(x(a, width) - x(b, width), y(a, width) - y(b, width))

export function station(i, width = W) {
  return { i, to: i, a: x(i, width), b: y(i, width), destination: null, target: null, moving: false }
}

export function halt(u) {
  u.to = u.i
  u.destination = u.target = null
  u.moving = false
}

// Clear every standing order and transient order mode. Started construction
// timers on towers are deliberately untouched.
export function clearOrders(h) {
  h.suspendTicks = 0
  replaceOrders(h)
}

// Issuing another order while J is held changes what resumes, not when.
export function replaceOrders(h) {
  delete h.blueprintMove
  delete h.rush
  h.orders = []
  h.attackMove = null
  h.patrol = null
  h.hold = false
  h.follow = null
  h.windup = null
  halt(h)
}

export function clearStatus(u) {
  u.stun = u.slow = u.slowTicks = u.vuln = u.vulnTicks = 0
}

export function clearBuffs(h) {
  h.shield = h.shieldTicks = h.boost = h.boostTicks = h.haste = h.hasteTicks = 0
  h.slow = h.slowTicks = h.vuln = h.vulnTicks = 0
  clearBuilderCombat(h)
}

function spawnSites(end, width) {
  return [end - 2, end - 1, end - 3, end - 2 - width, end - 2 + width, end]
}

function spawnOpen(g, h, i, paths) {
  return paths[i] >= 0 && pointOpen(g, paths, x(i,g.width), y(i,g.width)) &&
    (h.type !== 'ranger' || surface(g, x(i, g.width), y(i, g.width), rifleRadius) <= elevationAt(g, i) + 0.16) &&
    !g.party.some(p => p !== h && !p.respawn && p.i === i)
}

export function revive(g, h) {
  if (g.gates && g.depth === 5 && !isGreatwood(g) && !isThreeWatches(g)) {
    Object.assign(h, station(sectorEnd(g, 5) - 30, g.width), { hp: heroStats(h).hp })
    clearBuffs(h)
    return
  }
  const end = sectorEnd(g)
  const paths = walkRoute(g)
  const i = spawnSites(end, g.width).find(i => spawnOpen(g, h, i, paths))
  Object.assign(h, station(i ?? end, g.width), { hp: heroStats(h).hp })
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null })
  clearBuffs(h)
}

export function retreatHero(g, h) {
  const [a, b] = Number.isFinite(h.a) ? [h.a, h.b] : [x(h.i, g.width), y(h.i, g.width)]
  const depths = isGreatwood(g) || isThreeWatches(g) ? [g.frontier] : g.mode === 'journey' ? Array.from({ length: g.frontier }, (_, n) => n + 1) : [g.frontier]
  let site, nearest = Infinity
  for (const depth of depths) {
    const end = sectorEnd(g, depth), paths = walkRoute(g, end)
    for (const i of spawnSites(end, g.width)) {
      if (!spawnOpen(g, h, i, paths)) continue
      const d = Math.hypot(x(i, g.width) - a, y(i, g.width) - b)
      if (d < nearest) {
        nearest = d
        site = i
      }
    }
  }
  clearOrders(h)
  h.respawn = 0
  clearStatus(h)
  Object.assign(h, station(site ?? sectorEnd(g), g.width), { hp: heroStats(h).hp })
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null })
  clearBuffs(h)
}
