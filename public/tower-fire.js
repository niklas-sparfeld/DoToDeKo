import { rules, towerStats, structure, range } from './config.js'
import { endpoints } from './attack-ray.js'
import { weaponSight, impact } from './combat.js'

// Caller selects ready weapons and supplies the encounter's targeting rules.
// Preserve roster order when the focused target is unavailable.
export function fireStandardTower(g, t, { side = 0, canTarget, friendlyFire, statsGame = g }) {
  const sight = weaponSight(g, t, {
    side, reach: range(t, g),
    canTarget: (board, u) => u.task !== 'officer' && !u.structure && canTarget(board, u),
  })
  let ray
  const eligible = u => (ray = sight(u))
  const marked = t.focusId == null ? null : g.units.find(u => u.id === t.focusId)
  const u = marked && eligible(marked) ? marked : g.units.find(candidate => candidate !== marked && eligible(candidate))
  if (!u) return
  const stats = towerStats(t)
  impact(g, u, stats, g.width, { side, player: t.owner, source: 'tower' }, statsGame)
  friendlyFire?.(g, u, stats, ray)
  g.shots.push({
    i: t.i,
    tick: g.tick,
    color: rules.towers[t.type].color,
    effect: stats.slow ? 'frost' : stats.radius ? 'ember' : structure(t) === 'solid' ? 'spire' : 'bolt',
    ...endpoints(ray),
    radius: stats.radius,
    life: 4,
  })
  t.ready = g.tick + stats.delay
}
