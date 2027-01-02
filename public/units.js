import { orderQueue } from './command-groups.js'
import { surface, rifleRadius } from './camp-map.js'
import { heroStats } from './config.js'
import { W, x, boardRow, y, sectorEnd, elevationAt, isForestBoard } from './world.js'
import { pointOpen } from './navigation.js'
import { walkRoute } from './pathing.js'
import { clearBuilderCombat } from './builder-health.js'

export const distance = (a, b, width = W, height) => Math.hypot(x(a, width) - x(b, width), y(a, width, height) - y(b, width, height))

export function station(i, width = W, height) {
  return { i, to: i, a: x(i, width), b: y(i, width, height), destination: null, target: null, moving: false }
}

export function halt(u) {
  u.to = u.i
  u.destination = u.target = null
  u.moving = false
}

// Clear every standing order and transient order mode. Started construction
// timers on towers are deliberately untouched.
export function clearOrders(h, g) {
  h.suspendTicks = 0
  replaceOrders(h, g)
}

// Issuing another order while J is held changes what resumes, not when.
export function replaceOrders(h, g) {
  delete h.blueprintMove
  delete h.rush
  if (g?.commandGroups) orderQueue(g, h).length = 0
  else h.orders = []
  h.attackMove = null
  h.patrol = null
  h.hold = false
  h.follow = null
  h.windup = null
  halt(h)
}

// Age combat effects once after attacks and removals, including newly applied effects.
export function tickStatus(u, tick) {
  // Roots grant their full duration starting with the next movement pass.
  if (u.rootTicks > 0 && u.rootSetTick !== tick && --u.rootTicks <= 0) {
    u.rootTicks = 0
    delete u.rootSetTick
  }
  if (u.stun > 0) u.stun--
  if (u.slowTicks > 0 && --u.slowTicks <= 0) u.slowTicks = u.slow = 0
  if (u.vulnTicks > 0 && --u.vulnTicks <= 0) u.vulnTicks = u.vuln = 0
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
  return paths[i] >= 0 && pointOpen(g, paths, x(i,g.width), boardRow(g, i)) &&
    (h.type !== 'ranger' || surface(g, x(i, g.width), boardRow(g, i), rifleRadius) <= elevationAt(g, i) + 0.16) &&
    !g.party.some(p => p !== h && !p.respawn && p.i === i)
}

export function revive(g, h) {
  const end = sectorEnd(g)
  const paths = walkRoute(g)
  const i = spawnSites(end, g.width).find(i => spawnOpen(g, h, i, paths))
  Object.assign(h, station(i ?? end, g.width, g.height), { hp: heroStats(h).hp })
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null, blastVelocity: undefined })
  clearBuffs(h)
}

export function retreatHero(g, h) {
  const [a, b] = Number.isFinite(h.a) ? [h.a, h.b] : [x(h.i, g.width), boardRow(g, h.i)]
  const depths = isForestBoard(g) ? [g.frontier] : g.mode === 'journey' ? Array.from({ length: g.frontier }, (_, n) => n + 1) : [g.frontier]
  let site, nearest = Infinity
  for (const depth of depths) {
    const end = sectorEnd(g, depth), paths = walkRoute(g, end)
    for (const i of spawnSites(end, g.width)) {
      if (!spawnOpen(g, h, i, paths)) continue
      const d = Math.hypot(x(i, g.width) - a, boardRow(g, i) - b)
      if (d < nearest) {
        nearest = d
        site = i
      }
    }
  }
  clearOrders(h)
  h.respawn = 0
  clearStatus(h)
  Object.assign(h, station(site ?? sectorEnd(g), g.width, g.height), { hp: heroStats(h).hp })
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null, blastVelocity: undefined })
  clearBuffs(h)
}
