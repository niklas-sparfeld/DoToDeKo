// Local camera focus targets: held teammate peeks, temporary center, the
// optional persistent follow lock, recent pings and base cycling. Pure so
// focus priority can be tested.
import { sectorEnd } from './world.js'
import { activeLightSite } from './light.js'
import { ROOK_CENTER } from './rook-map.js'

// The Rook arena focuses on its open centre during setup.
export function planningFocus(g, previous) {
  if (g.gates || g.phase !== 'plan' ||
      (previous?.depth === g.depth && previous?.wave === g.wave)) return null
  const site = activeLightSite(g)
  if (site) return { a: site.a, b: site.b + (g.depth === 9 ? 2 : 1) }
  if (g.light?.location === 'rook') return { a: ROOK_CENTER.a, b: ROOK_CENTER.b }
  return null
}

export function ownHeroPoint(g) {
  const h = g?.hero
  if (!h || !Number.isFinite(h.a) || !Number.isFinite(h.b)) return null
  return { a: h.a, b: h.b }
}

function livePartyPoint(member) {
  if (!member || !member.active || member.respawn || !(member.hp > 0)) return null
  if (!Number.isFinite(member.a) || !Number.isFinite(member.b)) return null
  return { a: member.a, b: member.b }
}

// Return up to four live teammates in scoreboard (seat) order, skipping absent,
// dead, respawning or undeployed seats without disturbing the caller's index.
export function teammateTargets(g, seat) {
  const party = new Map()
  for (const member of g?.party ?? [])
    if (Number.isInteger(member?.player)) party.set(member.player, member)
  const ordered = []
  const roster = Array.isArray(g?.run?.roster) ? [...g.run.roster] : []
  for (const entry of roster) {
    if (Number.isInteger(entry?.seat) && !ordered.includes(entry.seat)) ordered.push(entry.seat)
  }
  for (const id of [...party.keys()].sort((a, b) => a - b))
    if (!ordered.includes(id)) ordered.push(id)
  const targets = []
  for (const id of ordered) {
    if (id === seat) continue
    const point = livePartyPoint(party.get(id))
    if (!point) continue
    targets.push({ seat: id, ...point })
    if (targets.length === 4) break
  }
  return targets
}

export function pickFocus({ peek = null, center = null, follow = null } = {}) {
  if (peek && Number.isFinite(peek.a) && Number.isFinite(peek.b)) {
    return { kind: 'peek', seat: peek.seat ?? null, a: peek.a, b: peek.b }
  }
  if (center && Number.isFinite(center.a) && Number.isFinite(center.b)) {
    return { kind: 'center', a: center.a, b: center.b }
  }
  if (follow && Number.isFinite(follow.a) && Number.isFinite(follow.b)) {
    return { kind: 'follow', a: follow.a, b: follow.b }
  }
  return null
}

export function resolveFocusTarget(g, seat, { peeks = [], center = false, follow = false } = {}) {
  const targets = teammateTargets(g, seat)
  let peek = null
  for (const slot of peeks) {
    const target = targets[slot]
    if (target) peek = target
  }
  const own = ownHeroPoint(g)
  return pickFocus({
    peek,
    center: center ? own : null,
    follow: follow ? own : null,
  })
}


// Track up to eight recent located pings per run/area scope, including pings
// that have since expired, while skipping alerts from other/expired scopes.
export function createAlertHistory() {
  return { scopes: {} }
}

export function trackPingAlerts(history, pings, scope = 'default', limit = 8) {
  if (!history || typeof history !== 'object') return history
  history.scopes ??= {}
  const state = history.scopes[scope] ??= { list: [], active: {} }
  const active = {}
  for (const ping of Array.isArray(pings) ? pings : []) {
    if (!ping || !Number.isFinite(ping.a) || !Number.isFinite(ping.b) || (ping.ttl ?? 1) <= 0) continue
    const key = String(ping.player ?? 0) + '|' + ping.a + '|' + ping.b
    const ttl = ping.ttl ?? 1
    active[key] = ttl
    const previous = state.active?.[key]
    if (previous == null || ttl > previous)
      state.list.unshift({ a: ping.a, b: ping.b, player: ping.player ?? 0 })
  }
  state.active = active
  if (state.list.length > limit) state.list.length = limit
  const scopes = Object.keys(history.scopes)
  if (scopes.length > 16)
    for (const key of scopes.slice(0, scopes.length - 16))
      if (key !== scope) delete history.scopes[key]
  return history
}

export function scopeAlerts(history, scope = 'default') {
  return history?.scopes?.[scope]?.list ?? []
}

// Newest active pings first, capped to the eight most recent located alerts.
export function recentPingAlerts(pings, limit = 8) {
  if (!Array.isArray(pings)) return []
  return pings
    .filter(ping => ping && Number.isFinite(ping.a) && Number.isFinite(ping.b) && (ping.ttl ?? 1) > 0)
    .slice(-Math.max(1, limit))
    .reverse()
}

// Revealed sector keep tiles in travel order (current area only when not on a
// Journey). Backspace cycles these local stops.
export function baseStops(g) {
  if (!g) return []
  const frontier = g.mode === 'journey' ? Math.max(1, g.frontier ?? 1) : 1
  const stops = []
  for (let depth = 1; depth <= frontier; depth++) stops.push({ depth, tile: sectorEnd(g, depth) })
  return stops
}
