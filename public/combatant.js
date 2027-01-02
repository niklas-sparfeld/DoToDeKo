import { rules } from './config.js'
import { absorb, strikeDamage } from './combat.js'
import { clearOrders } from './units.js'
import { cancelTowerMove } from './relocate.js'
import { isBlueprintType } from './builders.js'
import { clearBlueprintJobs } from './blueprint-jobs.js'
import { markBuilderCombat } from './builder-health.js'
import { isGreatwood } from './world.js'
import { recordDeath } from './camp-map.js'
import { greatwoodDeath } from './greatwood.js'

// Return a fallen player to the caller for immediate scoring. Roster deaths
// stay on the field until both sides have acted.
export function strikeCombatant(g, target, source, scale = 1) {
  if (!(target.hp > 0) || target.locked || target.warded) return
  const dealt = absorb(target, strikeDamage(target, source, scale))
  if (!dealt) return
  target.hp = Math.max(0, target.hp - dealt)
  if (target.player == null) return
  markBuilderCombat(target)
  if (target.hp > 0) return
  heroDown(g, target)
  return target
}

export function heroDown(g, h) {
  clearOrders(h, g)
  if (h.type === 'ranger') {
    h.trigger = false
    h.triggerSource = null
    h.fireQueued = false
    h.semiHeld = false
    h.pressId = (h.pressId ?? 0) + 1
    delete h.triggerUntil
    h.input = null
  }
  cancelTowerMove(g, h.player)
  if (isBlueprintType(h.type)) clearBlueprintJobs(g, h.player)
  if (isGreatwood(g)) {
    if (h.type === 'ranger' && g.greatwood?.rifle)
      recordDeath(g.greatwood.rifle.deaths ??= [], h, g.greatwood.rifle.time ?? g.tick)
    greatwoodDeath(g, h)
    return
  }
  h.respawn = rules.wave.respawn
  if (h.type === 'ranger' && g.light)
    recordDeath(g.light.deaths ??= [], h, g.light.time ?? g.tick)
}
