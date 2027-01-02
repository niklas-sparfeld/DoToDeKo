import { awardBounty } from './gold.js'
import { rules, enemy, awardXp } from './config.js'
import { cleanLane } from './lane.js'
import { position, isGreatwood } from './world.js'
import { greatwoodBearerDefeated } from './greatwood.js'
import { halt } from './units.js'
import { creditKill } from './stats.js'
import { recordBattleKill } from './battle-stats.js'
import { recordDeath } from './camp-map.js'
import { takeCasualties } from './casualties.js'
import { watchDefense } from './watch-defense.js'

// Remove dead units and pay out their gold and hero XP.
export function reap(g, defense = watchDefense(g)) {
  if (g.area === 'ruins') return cleanLane(g)
  for (const u of takeCasualties(g, defense?.spawnChild)) {
    if (!u.structure) recordBattleKill(g, u.killedBy?.player)
    if (g.light && u.task === 'bearer')
      recordDeath(g.light.deaths ??= [], u, g.light.time ?? g.tick, u.killedBy?.zone)
    for (const h of g.party) if (h.target === u.id) {
      h.target = null
      if (!h.attackMove && !h.patrol) halt(h)
    }
    if (u.task === 'bearer') greatwoodBearerDefeated(g, u)
    if (defense || u.unpaid) continue
    const stats = enemy(u)
    let paid = true
    if (isGreatwood(g) && u.cycle > 0 && g.greatwood) {
      const cap = g.greatwood.tuning?.cycleRewardCap ?? rules.wave.greatwood?.cycleRewardCap ?? 210
      const earned = g.greatwood.cycleEarned ?? 0
      if (earned + stats.reward > cap) paid = false
      else g.greatwood.cycleEarned = earned + stats.reward
    }
    if (paid) {
      creditKill(g, u, u.killedBy)
      awardBounty(g, stats.reward, u.structure ? null : u.killedBy?.player)
      if (!u.structure && stats.xp) {
        const [a, b] = position(u, g)
        awardXp(g, stats.xp, a, b)
      }
    }
  }
}
