import { heroStats } from './config.js'
import { W, x, y, sectorEnd } from './world.js'
import { walkRoute } from './pathing.js'

export const distance = (a, b, width = W) => Math.hypot(x(a, width) - x(b, width), y(a, width) - y(b, width))

export function station(i, width = W) {
  return { i, to: i, a: x(i, width), b: y(i, width), destination: null, target: null, moving: false }
}

export function halt(u) {
  u.to = u.i
  u.destination = u.target = null
  u.moving = false
}

export function clearStatus(u) {
  u.stun = u.slow = u.slowTicks = u.vuln = u.vulnTicks = 0
}

export function clearBuffs(h) {
  h.shield = h.shieldTicks = h.boost = h.boostTicks = h.haste = h.hasteTicks = 0
}

export function revive(g, h) {
  const end = sectorEnd(g)
  const paths = walkRoute(g)
  const sites = [end - 2, end - 1, end - 3, end - 2 - g.width, end - 2 + g.width, end]
  const i = sites.find(i => paths[i] >= 0 && !g.allies.some(u => u.structure && u.i === i) &&
    !g.party.some(p => p !== h && !p.respawn && p.i === i))
  Object.assign(h, station(i ?? end, g.width), { hp: heroStats(h).hp })
  clearBuffs(h)
}
