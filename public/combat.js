import { aimPoint, exposed } from './attack-ray.js'
import { enemy } from './config.js'
import { markBuilderCombat } from './builder-health.js'
import { x, y, W } from './world.js'
export const vulnFactor = (u) => (u.vulnTicks > 0 ? 1 + (u.vuln ?? 0) / 100 : 1)
export const slowFactor = (u) => (u.slowTicks > 0 ? 1 - Math.min(95, u.slow ?? 0) / 100 : 1)
export function absorb(target, amount) {
  const shield = target.shield ?? 0
  if (!(shield > 0) || !(amount > 0)) return amount
  const used = Math.min(shield, amount)
  target.shield = shield - used
  if (!target.shield) target.shieldTicks = 0
  return amount - used
}
// Armor and resistance are percentages. Equipment augments matching damage only.
export function damage(u, source, bonus, role, killer, scale = 1) {
  if (u.locked || u.warded) return
  const { armor, resist, heroFinish } = enemy(u)
  const attack = source.attack ? source.attack + (bonus?.attack ?? 0) : 0
  const magic = source.magic ? source.magic + (bonus?.magic ?? 0) : 0
  const raw = ((attack * (100 - armor) + magic * (100 - resist)) / 100) * vulnFactor(u)
  const floor = heroFinish && role !== 'hero' ? 1 : 0
  const before = u.hp
  if (u.hp > floor) u.hp = Math.max(floor, u.hp - Math.max(1, Math.round(raw * scale)))
  if (before > 0 && u.hp <= 0 && killer) u.killedBy = killer
}
// Only marching defense waves take reduced Warden damage. Lane troops,
// structures and objective patrols still need direct hero intervention.
export function characterDamage(g, h, u, source, bonus) {
  const support = h.type >= 0 && g.area !== 'ruins' && !u.task && !u.structure && !enemy(u).heroFinish
  const before = u.hp
  damage(u, source, bonus, 'hero', { player: h.player, source: 'self' }, support ? 0.1 : 1)
  if (u.hp < before) markBuilderCombat(h)
}

function immuneTo(u, kind) {
  if (!u) return false
  if (u.immune === kind || u.immunity === kind) return true
  if (Array.isArray(u.immunities) && u.immunities.includes(kind)) return true
  if (kind === 'ice' && u.iceImmune === true) return true
  if (kind === 'plant' && u.plantImmune === true) return true
  const stats = enemy(u)
  return !!stats?.immunities?.includes(kind)
}
export function impact(g, target, source, width = g.width, killer) {
  const origin = source.radius && aimPoint(g, target)
  for (const u of g.units) {
    if (u.warded || u.task === 'officer') continue
    if (u.structure && killer?.source === 'tower') continue
    if (u.arenaBoss && killer?.source === 'tower') continue
    if (u === target || (source.radius && exposed(g, origin, u, source.radius))) {
      damage(u, source, undefined, undefined, killer)
      if (source.slow && source.slowTicks) {
        const slowKind = source.slowType ?? 'ice'
        if (!immuneTo(u, slowKind)) {
          u.slow = Math.max(u.slow ?? 0, source.slow)
          u.slowTicks = Math.max(u.slowTicks ?? 0, source.slowTicks)
        }
      }
    }
  }
}

export function near(u, a, b, radius, width = W) {
  let px, py
  if (u.a != null) {
    px = u.a
    py = u.b
  } else {
    px = x(u.i, width) + (x(u.to, width) - x(u.i, width)) * u.p
    py = y(u.i, width) + (y(u.to, width) - y(u.i, width)) * u.p
  }
  return Math.hypot(px - a, py - b) <= radius
}
