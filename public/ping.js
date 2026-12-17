import { H } from './world.js'

// Pings last five seconds at the fixed 20 Hz simulation rate.
export const PING_TICKS = 100
export const PING_LIMIT = 16
// Stable identity colours by seat, so every player's ping is recognisable.
export const PING_COLORS = ['#ffd166', '#7cc7ff', '#ff9be0', '#b6f36b', '#c7a6ff', '#ffa35c']

export function pingColor(player) {
  const seat = Number.isInteger(player) && player > 0 ? player : 1
  return PING_COLORS[(seat - 1) % PING_COLORS.length]
}

export function validPing(ping, width) {
  return ping !== null && typeof ping === 'object' && !Array.isArray(ping) &&
    Number.isInteger(ping.player) && ping.player > 0 &&
    Number.isFinite(ping.a) && ping.a >= 0 && ping.a <= width - 1 &&
    Number.isFinite(ping.b) && ping.b >= 0 && ping.b <= H - 1 &&
    Number.isInteger(ping.ttl) && ping.ttl > 0
}

export function addPing(g, player, a, b) {
  if (!Number.isInteger(player) || player <= 0) return 'Missing player'
  if (!Number.isFinite(a) || !Number.isFinite(b) ||
      a < 0 || a > g.width - 1 || b < 0 || b > H - 1) return 'Invalid ping'
  g.pings ??= []
  g.pings = g.pings.filter(p => p.player !== player)
  while (g.pings.length >= PING_LIMIT) g.pings.shift()
  g.pings.push({ player, a, b, ttl: PING_TICKS })
}

export function tickPings(g) {
  if (!Array.isArray(g.pings) || !g.pings.length) return
  g.pings = g.pings.filter(p => --p.ttl > 0)
}
