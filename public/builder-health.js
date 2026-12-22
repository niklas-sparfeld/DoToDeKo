// Builder health recovers quickly once the builder has been out of combat
// for a few seconds. Taking or dealing damage keeps them in combat.
import { isBuilderType } from './builders.js'
import { heroStats } from './config.js'

export const BUILDER_COMBAT_DELAY = 60 // ticks (3 seconds at 20 Hz)
export const BUILDER_REGEN_TICKS = 60 // ticks to restore a full health bar

export function markBuilderCombat(h) {
  if (isBuilderType(h?.type)) h.combatTicks = BUILDER_COMBAT_DELAY
}

export function clearBuilderCombat(h) {
  if (h && typeof h === 'object') delete h.combatTicks
}

export function tickBuilderHealth(g) {
  for (const h of g.party ?? []) {
    if (!h || h.active === false || h.respawn || !isBuilderType(h.type) || !(h.hp > 0)) continue
    const max = heroStats(h).hp
    if (!(h.hp < max)) continue
    if (h.combatTicks === undefined) h.combatTicks = BUILDER_COMBAT_DELAY
    if (h.combatTicks > 0) {
      h.combatTicks--
      if (h.combatTicks > 0) continue
    }
    const amount = Math.max(1, Math.ceil(max / BUILDER_REGEN_TICKS))
    h.hp = Math.min(max, h.hp + amount)
    if (h.hp >= max) delete h.combatTicks
  }
}
