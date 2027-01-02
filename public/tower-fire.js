import { rules, towerStats, structure, range } from './config.js'
import { x, boardRow } from './world.js'
import { attackRay, muzzle, endpoints } from './attack-ray.js'
import { hostileMarcher, impact, near } from './combat.js'
import { targetableUnit } from './invisible.js'

// Caller selects ready weapons and supplies the encounter's targeting rules.
// Preserve roster order when the focused target is unavailable.
export function fireStandardTower(g, t, { side = 0, canTarget, friendlyFire, statsGame = g }) {
  const tx = x(t.i, g.width), ty = boardRow(g, t.i)
  const origin = muzzle(g, t)
  const reach = range(t, g)
  let ray
  const eligible = u => u.hp > 0 && u.task !== 'officer' && !u.structure &&
    hostileMarcher(side, u) && canTarget(g, u) && targetableUnit(g, u) && near(u, tx, ty, reach, g.width, g.height) &&
    (ray = attackRay(g, t, u, origin)).clear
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
