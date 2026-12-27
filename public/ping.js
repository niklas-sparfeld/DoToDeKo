import { H, WOODS, worldCell, isForestBoard } from './world.js'

// Pings last five seconds at the fixed 20 Hz simulation rate.
export const PING_TICKS = 100
export const PING_LIMIT = 16
export const PING_KINDS = Object.freeze(['alert', 'caution'])
// Stable identity colours by seat, so every player's ping is recognisable.
export const PING_COLORS = ['#ffd166', '#7cc7ff', '#ff9be0', '#b6f36b', '#c7a6ff', '#ffa35c']

export function pingColor(player) {
  const seat = Number.isInteger(player) && player > 0 ? player : 1
  return PING_COLORS[(seat - 1) % PING_COLORS.length]
}

function validPoint(g, a, b) {
  if (isForestBoard(g)) return Number.isFinite(a) && a >= 0 && a <= g.width - 1 &&
    Number.isFinite(b) && b >= 0 && b <= (g.height ?? 63) - 1 && worldCell(g, a, b) != null
  return Number.isFinite(a) && a >= 0 && a <= g.width - 1 &&
    Number.isFinite(b) && b >= -WOODS && b <= H - 1 + WOODS && worldCell(g, a, b) != null
}

export function validPing(ping, g) {
  return ping !== null && typeof ping === 'object' && !Array.isArray(ping) &&
    Number.isInteger(ping.player) && ping.player > 0 &&
    validPoint(g, ping.a, ping.b) &&
    Number.isInteger(ping.ttl) && ping.ttl > 0 &&
    (ping.kind === undefined || PING_KINDS.includes(ping.kind))
}

export function addPing(g, player, a, b, kind = 'alert') {
  if (!Number.isInteger(player) || player <= 0) return 'Missing player'
  if (!validPoint(g, a, b)) return 'Invalid ping'
  if (!PING_KINDS.includes(kind)) return 'Invalid ping'
  g.pings ??= []
  while (g.pings.length >= PING_LIMIT) g.pings.shift()
  const entry = { player, a, b, ttl: PING_TICKS }
  if (kind === 'caution') entry.kind = 'caution'
  g.pings.push(entry)
}

export function tickPings(g) {
  if (!Array.isArray(g.pings) || !g.pings.length) return
  g.pings = g.pings.filter(p => --p.ttl > 0)
}
