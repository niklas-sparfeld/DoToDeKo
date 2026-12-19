import { enemy, awardXp } from './config.js'
import { cleanLane } from './lane.js'
import { position } from './world.js'
import { halt } from './units.js'
import { creditKill } from './stats.js'
import { recordDeath } from './camp-map.js'

// Remove dead units and pay out their gold and hero XP.
export function reap(g) {
  if (g.area === 'ruins') return cleanLane(g)
  g.units = g.units.filter((u) => {
    if (u.hp > 0) return true
    if (g.light && u.task === 'bearer')
      recordDeath(g.light.deaths ??= [], u, g.light.time ?? g.tick, u.killedBy?.zone)
    for (const h of g.party) if (h.target === u.id) {
      h.target = null
      if (!h.attackMove && !h.patrol) halt(h)
    }
    if (u.unpaid) return false
    creditKill(g, u, u.killedBy)
    const stats = enemy(u)
    g.gold += stats.reward
    if (!u.structure && stats.xp) {
      const [a, b] = position(u, g.width)
      awardXp(g, stats.xp, a, b)
    }
    return false
  })
}
