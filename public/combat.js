import { targetableUnit } from './invisible.js'
import { aimPoint, exposed, muzzle, attackRay } from './attack-ray.js'
import { enemy, heroArmor, heroStats, item } from './config.js'
import { isNamedHero } from './inventory.js'
import { markBuilderCombat } from './builder-health.js'
import { recordBattleDamage } from './battle-stats.js'
import { x, y, W, position } from './world.js'
export const vulnFactor = (u) => (u.vulnTicks > 0 ? 1 + (u.vuln ?? 0) / 100 : 1)
export const slowFactor = (u) => (u.slowTicks > 0 ? 1 - Math.min(95, u.slow ?? 0) / 100 : 1)
// A colossus or another heavy enemy resists slow, root, stun and freeze.
export const controlScale = (u) => {
  const resist = Math.max(0, Math.min(95, Number(enemy(u)?.controlResist) || 0))
  return 1 - resist / 100
}
export function controlTicks(u, ticks) {
  const raw = Math.max(1, Number(ticks) || 1)
  return Math.max(1, Math.round(raw * controlScale(u)))
}
export function absorb(target, amount) {
  const shield = target.shield ?? 0
  if (!(shield > 0) || !(amount > 0)) return amount
  const used = Math.min(shield, amount)
  target.shield = shield - used
  if (!target.shield) target.shieldTicks = 0
  return amount - used
}
function mitigated(source, bonus, armor, resist) {
  const attack = source.attack ? source.attack + (bonus?.attack ?? 0) : 0
  const magic = source.magic ? source.magic + (bonus?.magic ?? 0) : 0
  return (attack * (100 - armor) + magic * (100 - resist)) / 100
}
// Pure so target selection and the eventual hit see the same plate and aura.
function unitHit(u, source, bonus, scale) {
  const stats = enemy(u)
  const { armor, resist, heroFinish } = stats
  const attack = source.attack ? source.attack + (bonus?.attack ?? 0) : 0
  const magic = source.magic ? source.magic + (bonus?.magic ?? 0) : 0
  let physical = attack * (100 - armor) / 100
  const plate = Math.max(0, Number(stats.plate) || 0)
  let blocked = 0
  if (plate > 0 && physical > 0) {
    const after = Math.max(0, physical - plate)
    blocked = physical - after
    physical = after
  }
  const bearer = u.shieldBearerRef
  const shieldActive = !bearer || (bearer.hp > 0 && !bearer.reachedKeep)
  const shieldField = shieldActive
    ? Math.max(0, Math.min(0.9, Number(u.shieldReduction) || 0)) : 0
  const raw = (physical + magic * (100 - resist) / 100) * vulnFactor(u) * (1 - shieldField)
  return { amount: Math.max(1, Math.round(raw * scale)), blocked: plate > 0 ? Math.round(blocked) : null, heroFinish }
}

// Armor and resistance are percentages. Equipment augments matching damage only.
export function damage(u, source, bonus, role, killer, scale = 1) {
  if (u.locked || u.warded) return
  if (u.tradeShield) {
    const marks = [...new Set([...(u.tradeMarks ?? []), ...(source.tradeMarks ?? [])])]
    if (marks.length) u.tradeMarks = marks
    if (marks.length >= 2) delete u.tradeShield
    else if (u.tradeShield === 'full') return
    else scale *= 0.55
  }
  const { amount, blocked, heroFinish } = unitHit(u, source, bonus, scale)
  const floor = heroFinish && role !== 'hero' ? 1 : 0
  const before = u.hp
  if (u.hp > floor) u.hp = Math.max(floor, u.hp - amount)
  if (blocked != null && u.hp < before) u.plateBlocked = blocked
  if (before > 0 && u.hp <= 0 && killer) u.killedBy = killer
}
function heroResistance(target) {
  return Math.min(95, (heroStats(target).resist ?? 0) + (item(target).resist ?? 0))
}

// Direct strikes and AI estimates use the same mitigation before shields.
export function strikeDamage(target, source, scale = 1) {
  if (target.player == null) return unitHit(target, source, null, scale).amount
  const raw = mitigated(source, null, heroArmor(target), heroResistance(target))
  return Math.max(1, Math.round(raw * scale * vulnFactor(target)))
}

// Tower magic bypasses resistance. Hero spells use both defenses.
export function hurtHero(target, source, bonus) {
  return applyHeroDamage(target, mitigated(source, bonus, heroArmor(target), heroResistance(target)))
}
export function hurtHeroWithTower(target, source) {
  const raw = (source.attack ?? 0) * (100 - heroArmor(target)) / 100 + (source.magic ?? 0)
  return applyHeroDamage(target, raw)
}
function applyHeroDamage(target, raw) {
  const dealt = Math.max(1, Math.round(raw * vulnFactor(target)))
  target.hp = Math.max(0, target.hp - absorb(target, dealt))
  return dealt
}
export function applySlow(target, source) {
  if (!(source.slow > 0 && source.slowTicks > 0)) return
  const scale = controlScale(target)
  const slow = source.slow * scale
  const ticks = controlTicks(target, source.slowTicks)
  target.slow = Math.max((target.slowTicks ?? 0) > 0 ? target.slow ?? 0 : 0, slow)
  target.slowTicks = Math.max(target.slowTicks ?? 0, ticks)
}
export function applyVulnerability(target, source) {
  if (!(source.vuln > 0 && source.vulnTicks > 0)) return
  target.vuln = Math.max((target.vulnTicks ?? 0) > 0 ? target.vuln ?? 0 : 0, source.vuln)
  target.vulnTicks = Math.max(target.vulnTicks ?? 0, Math.round(source.vulnTicks))
}
export function friendlyHeroes(g, caster = null) {
  return (g.party ?? []).filter(p => p !== caster && isNamedHero(p) && p.active && !p.respawn && p.hp > 0)
}

// Only marching defense waves take reduced Warden damage. Lane troops,
// structures and objective patrols still need direct hero intervention.
function creditedDamage(g, u, source, killer, bonus, role, scale) {
  const before = u.hp
  damage(u, source, bonus, role, killer, scale)
  const dealt = before - u.hp
  if (dealt > 0) recordBattleDamage(g, killer?.player, dealt)
  return dealt
}

export function characterDamage(g, h, u, source, bonus) {
  const support = h.type >= 0 && g.area !== 'ruins' && !u.task && !u.structure && !enemy(u).heroFinish
  const killer = { player: h.player, source: 'self' }
  if (creditedDamage(g, u, source, killer, bonus, 'hero', support ? 0.1 : 1) > 0) markBuilderCombat(h)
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

// Ordinary defense has one defending team and untagged hostile marchers.
// Maul sends keep their launch team even if the issuer leaves or changes seats.
// A tower's owner is the credited builder, never a lookup for its allegiance.
export function hostileMarcher(side, unit) {
  return (unit.side ?? 1) !== side
}

// One acquisition pass. The caller chooses priority and when to release.
// A moving shooter must take a fresh sight line after a windup.
export function weaponSight(g, actor, { side, reach, canTarget }) {
  let origin
  return u => {
    if (!(u.hp > 0) || (side != null && !hostileMarcher(side, u))) return
    if (!targetableUnit(g, u) || !canTarget(g, u)) return
    origin ??= muzzle(g, actor)
    if (!near(u, origin.a, origin.b, reach, g.width, g.height)) return
    const ray = attackRay(g, actor, u, origin)
    if (ray.clear) return ray
  }
}

// A mobile attacker may pursue beyond weapon range. Within reach a blocked
// shot must yield to the next candidate. Equal scores retain roster order.
export function acquireOpponent(g, actor, foes, { reach, pursuit = reach, canTarget, priority }) {
  const [a, b] = position(actor, g)
  const sight = weaponSight(g, actor, { reach, canTarget })
  let best = Infinity, chosen = null
  for (const target of foes) {
    if (!(target.hp > 0)) continue
    const [x, y] = position(target, g)
    const dx = x - a, dy = y - b
    const distance = Math.hypot(dx, dy)
    if (distance > pursuit) continue
    const score = priority ? priority(target, distance) : distance
    if (score >= best) continue
    const ray = distance <= reach ? sight(target) : null
    if (distance <= reach) {
      if (!ray) continue
    } else if (!targetableUnit(g, target) || !canTarget(g, target)) continue
    chosen = { target, ray, dx, dy, distance }
    best = score
  }
  return chosen
}

export function impact(g, target, source, width = g.width, killer, statsGame = g) {
  const origin = source.radius && aimPoint(g, target)
  for (const u of g.units) {
    if (u.warded || u.task === 'officer' || !targetableUnit(g, u)) continue
    if (killer?.source === 'tower' && (u.structure || u.arenaBoss || !hostileMarcher(killer.side ?? 0, u))) continue
    if (u === target || (source.radius && exposed(g, origin, u, source.radius))) {
      creditedDamage(statsGame, u, source, killer)
      if (source.slow && source.slowTicks) {
        const slowKind = source.slowType ?? 'ice'
        if (!immuneTo(u, slowKind)) {
          const scale = controlScale(u)
          u.slow = Math.max((u.slowTicks ?? 0) > 0 ? u.slow ?? 0 : 0, source.slow * scale)
          u.slowTicks = Math.max(u.slowTicks ?? 0, controlTicks(u, source.slowTicks))
        }
      }
    }
  }
}

export function near(u, a, b, radius, width = W, height) {
  let px, py
  if (u.a != null) {
    px = u.a
    py = u.b
  } else {
    px = x(u.i, width) + (x(u.to, width) - x(u.i, width)) * u.p
    py = y(u.i, width, height) + (y(u.to, width, height) - y(u.i, width, height)) * u.p
  }
  return Math.hypot(px - a, py - b) <= radius
}
