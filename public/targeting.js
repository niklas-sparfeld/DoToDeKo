// Stable target selection for attack-move. Cursor priority only considers
// nearby eligible targets and falls back to the nearest target to the hero.
export const CURSOR_PRIORITY_RADIUS = 2.5

export function pickAttackTarget(candidates, origin, cursor = null, preferCursor = false, radius = CURSOR_PRIORITY_RADIUS) {
  if (!Array.isArray(candidates) || !candidates.length) return null
  const dist = (p, q) => Math.hypot((p.a ?? 0) - (q.a ?? 0), (p.b ?? 0) - (q.b ?? 0))
  const better = (a, b, measure) => {
    if (!b) return true
    const da = measure(a), db = measure(b)
    if (Math.abs(da - db) > 1e-9) return da < db
    return (a.id ?? 0) < (b.id ?? 0)
  }
  if (preferCursor && cursor) {
    let best = null
    for (const candidate of candidates) {
      if (dist(candidate, cursor) > radius) continue
      if (better(candidate, best, u => dist(u, cursor))) best = candidate
    }
    if (best) return best
  }
  let best = null
  for (const candidate of candidates) {
    if (better(candidate, best, u => dist(u, origin))) best = candidate
  }
  return best
}
