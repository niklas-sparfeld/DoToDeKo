// Local camera focus targets: held teammate peeks, temporary center, and the
// optional persistent follow lock. Pure so focus priority can be tested.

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
