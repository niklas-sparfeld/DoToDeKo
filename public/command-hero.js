// Hero command family: setup (discovery/learning), movement and stance orders,
// attacks, casts and inventory actions. act keeps the public dispatcher and
// calls the control/action phases at their original precedence points.
import {
  rules, heroStats, skill, skillDef, skillRank, skillRankLevel, skillId, item, itemKind,
  emptyCooldowns, INVENTORY_SIZE, saveHeroProgress, meetHeroes,
} from './config.js'
import { availableCharacters, isHeroChoice, heroesAvailable, pending, ruinTile } from './expedition.js'
import {
  isNamedHero, itemAt, freeSlot, placeItem, takeItem, spawnGroundItem, removeGroundItem,
  ensureGroundItems, GIVE_RANGE, PICKUP_REACH, DROP_RANGE,
} from './inventory.js'
import {
  W, x, y, cell, fieldCell, fieldTile, worldCell, position, isGreatwood,
} from './world.js'
import { isVisible } from './explore.js'
import { isAct1, act1Battlefield, act1TowerActive } from './act1.js'
import { WORKER, isBlueprintType, isBuilderType } from './builders.js'
import { cancelTowerMove } from './relocate.js'
import { walkRoute, closestGround, displaceMarcher } from './pathing.js'
import { reachablePoint, pointOpen, sweep } from './navigation.js'
import { clearOrders, halt, replaceOrders } from './units.js'
import { characterDamage, hurtHero, applySlow, applyVulnerability, friendlyHeroes, controlTicks, controlScale } from './combat.js'
import { recordDeath } from './camp-map.js'
import { greatwoodDeath } from './greatwood.js'
import { clearBlueprintJobs } from './blueprint-jobs.js'
import {
  aimPoint, endpoints, lineRay, lineContact, circleRay, blastOrigin, exposed,
} from './attack-ray.js'
import { reap } from './rewards.js'
import { isRookArena, rookDefeated } from './rook.js'
import { completeRookArena, checkpoints } from './state.js'
import { UNHANDLED, busy, enqueue } from './command-utils.js'
import { runTowerUpgradeCommand, runBuildCommand } from './command-construction.js'

// Setup commands run before the respawn gate.
export function runHeroSetupCommand(g, command, h) {
  const { kind, slot = 0, i } = command
  if (kind === 'discover') {
    if (!h.active || h.respawn) return 'Deploy first'
    if (!pending(g) || !Number.isInteger(slot) || slot !== g.frontier || slot < 1 || slot > 4 ||
        (slot <= 3 ? i !== ruinTile(g, slot) : i != null)) return 'No discovery here'
    g.discovered = slot
    const checkpoint = checkpoints.get(g)
    if (checkpoint) checkpoint.discovered = slot
    if (heroesAvailable(g)) meetHeroes(g)
    return
  }
  if (kind === 'learn') {
    if (isBuilderType(h.type)) return 'Heroes only'
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) return 'Invalid action'
    const base = skillDef(h, slot),
      rank = skillRank(h, slot)
    if (rank >= (base.maxRank ?? 4)) return 'Skill maxed'
    const next = rank + 1,
      needed = skillRankLevel(base, next)
    if ((h.level ?? 1) < needed)
      return rank === 0
        ? base.name + ' unlocks at level ' + needed
        : base.name + ' rank ' + next + ' unlocks at level ' + needed
    if (!((h.points ?? 0) > 0)) return 'No skill points'
    h.learned ??= {}
    h.points--
    h.learned[skillId(h, slot)] = next
    saveHeroProgress(g, h)
    return
  }
  return UNHANDLED
}

// Movement and stance orders before worker and attack commands.
export function runHeroControlCommand(g, command, h) {
  const { kind, suspended, ticks, follow, a, b, i, nearest = false, queue = false, priority } = command
  if (kind === 'redeploy' && (g.phase === 'play' || g.phase === 'plan')) {
    if (isGreatwood(g) && h.respawn > 0) return 'Deploy first'
    clearOrders(h)
    cancelTowerMove(g, h.player)
    clearBlueprintJobs(g, h.player)
    h.hp = 0
    h.respawn = -1
    return
  }
  if (kind === 'stop') {
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    return
  }
  if (kind === 'hold') {
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    h.hold = true
    return
  }
  if (kind === 'suspend') {
    if (!isNamedHero(h)) return 'Heroes only'
    if (suspended === false) {
      h.suspendTicks = 0
      return
    }
    const hold = Math.max(1, Math.min(40, Number.isInteger(ticks) ? ticks : 20))
    h.suspendTicks = Math.max(h.suspendTicks ?? 0, hold)
    return
  }
  if (kind === 'follow') {
    const target = follow && Number.isInteger(follow.player)
      ? g.party.find(p => p.player === follow.player)
      : follow && Number.isInteger(follow.id)
        ? g.allies?.find(u => u.id === follow.id)
        : null
    if (!target || target === h) return 'Follow target gone'
    if (Number.isInteger(follow.player)) {
      if (!target.active || target.respawn || !(target.hp > 0)) return 'Follow target unavailable'
    } else if (!(target.hp > 0)) return 'Follow target gone'
    const ref = Number.isInteger(follow.player) ? { player: follow.player } : { id: follow.id }
    if (queue && busy(h)) return enqueue(h, { kind, follow: ref })
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    h.follow = ref
    return
  }
  if (kind === 'patrol' || kind === 'attackMove') {
    if (kind === 'attackMove' && g.phase !== 'play') return 'Hero unavailable'
    let pointA = a, pointB = b, tile = i
    const canApproach = nearest === true
    const outsidePoint = canApproach && tile === null && Number.isFinite(pointA) && Number.isFinite(pointB)
    if (!outsidePoint && !fieldTile(g, tile)) return 'Invalid action'
    if (pointA === undefined && pointB === undefined) {
      pointA = x(tile, g.width)
      pointB = y(tile, g.width)
    }
    if (!Number.isFinite(pointA) || !Number.isFinite(pointB) || worldCell(g, pointA, pointB) !== tile)
      return 'Invalid point'
    const paths = walkRoute(g)
    if (outsidePoint || paths[tile] < 0 || !reachablePoint(g, paths, pointA, pointB)) {
      if (!canApproach) return kind === 'patrol' ? 'Choose open ground' : 'Choose open ground'
      ;[pointA, pointB] = closestGround(paths, h, pointA, pointB, g)
      tile = fieldCell(pointA, pointB, g.width)
    }
    if (kind === 'attackMove' && queue && busy(h)) {
      return enqueue(h, { kind, i: tile, a: pointA, b: pointB, nearest: canApproach, priority })
    }
    if (kind === 'patrol' && queue && busy(h)) {
      return enqueue(h, { kind, i: tile, a: pointA, b: pointB, nearest: canApproach })
    }
    const from = [h.a, h.b]
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    if (kind === 'attackMove') {
      h.attackMove = { i: tile, a: pointA, b: pointB, nearest: canApproach, cursorPriority: priority === 'cursor' }
    } else {
      h.patrol = { from, to: [pointA, pointB], heading: 'to' }
    }
    h.destination = [pointA, pointB]
    return
  }
  return UNHANDLED
}

export function attackError(g, id) {
  const target = g.units.find(u => u.id === id)
  if (!Number.isInteger(id) || !target) return 'Target gone'
  if (isGreatwood(g) && !isVisible(g, target.i)) return 'Target hidden'
  if (target.locked) return 'Destroy the outer tower first'
  if (isGreatwood(g) && target.structure === 'Nexus' && target.siege) {
    const towers = (g.units ?? []).filter(u => u.structure === 'Tower' && u.siege && u.hp > 0).length
    target.warded = towers > 1
    if (target.warded) return 'Shielded until two towers fall'
  }
  if (target.warded) return isGreatwood(g) ? 'Shielded until two towers fall' : 'Shielded until the winch'
}

function castError(h, slot) {
  const base = skillDef(h, slot),
    unlock = base.unlockLevel ?? 1
  if ((h.level ?? 1) < unlock) return base.name + ' unlocks at level ' + unlock
  if (skillRank(h, slot) < 1) return 'Learn ' + base.name + ' first'
  if (h.cool[slot]) return 'Skill on cooldown'
}

export function dropItemAt(g, h, slot, a, b) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return 'Invalid item slot'
  if (!itemAt(h, slot)) return 'No item in that slot'
  const itemId = takeItem(h, slot)
  spawnGroundItem(g, itemId, a, b, h.player)
  saveHeroProgress(g, h)
}

function itemSpell(entry) {
  const spell = { shape: 'self', radius: entry.radius ?? 0 }
  for (const key of ['heal', 'shield', 'shieldTicks', 'boost', 'boostTicks', 'haste', 'hasteTicks'])
    if (entry[key]) spell[key] = entry[key]
  return spell
}

function manageInventory(g, h, kind, { slot, to, id, i, a, b }) {
  if (kind === 'useItem') {
    if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return 'Invalid item slot'
    const entry = itemAt(h, slot)
    if (!entry) return 'No item in that slot'
    const itemType = itemKind(entry)
    if (itemType === 'passive') return 'Item is passive'
    if (itemType === 'active' && (h.itemCool?.[slot] ?? 0) > 0) return 'Item on cooldown'
    const onlyHealing = (entry.heal ?? 0) > 0 && !(entry.shield || entry.boost || entry.haste)
    if (itemType === 'consumable' && onlyHealing && h.hp >= heroStats(h).hp) return 'Already at full health'
    applySelf(g, h, itemSpell(entry), [h.a, h.b])
    if (itemType === 'consumable') takeItem(h, slot)
    else {
      h.itemCool ??= emptyCooldowns()
      h.itemCool[slot] = entry.delay
    }
    saveHeroProgress(g, h)
    return
  }
  if (kind === 'drop') {
    if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return 'Invalid item slot'
    if (!itemAt(h, slot)) return 'No item in that slot'
    if (i === undefined && a === undefined && b === undefined)
      return dropItemAt(g, h, slot, h.a, h.b)
    const width = g.width
    let tile = i
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      if (!Number.isInteger(tile)) return 'Invalid point'
      a = x(tile, width)
      b = y(tile, width)
    }
    if (tile == null) tile = worldCell(g, a, b)
    if (!Number.isInteger(tile) || !fieldTile(g, tile)) return 'Choose open ground'
    if (worldCell(g, a, b) !== tile) return 'Invalid point'
    if (!(walkRoute(g)[tile] >= 0)) return 'Choose open ground'
    if (Math.hypot(h.a - a, h.b - b) <= DROP_RANGE) return dropItemAt(g, h, slot, a, b)
    replaceOrders(h)
    enqueue(h, { kind: 'drop', slot, i: tile, a, b })
    return
  }
  if (kind === 'pickup') {
    const list = ensureGroundItems(g)
    const entry = list.find((item) => item.id === id)
    if (!entry) return 'No item there'
    if (!isNamedHero(h)) return 'Heroes only'
    if (Math.hypot(h.a - entry.a, h.b - entry.b) > PICKUP_REACH) return 'Move closer to pick it up'
    if (freeSlot(h) < 0) return 'Inventory full'
    placeItem(h, entry.item)
    removeGroundItem(g, entry)
    saveHeroProgress(g, h)
    return
  }
  if (kind === 'give') {
    if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return 'Invalid item slot'
    if (!Number.isInteger(to) || to < 0 || !rules.loadouts.heroes[to]) return 'Invalid recipient'
    if (to === h.type) return 'Choose another hero'
    const target = g.party.find((p) => p.type === to)
    if (!target) return 'Hero not deployed'
    if (!isNamedHero(target) || !target.active || target.respawn || !(target.hp > 0)) return 'Hero unavailable'
    if (Math.hypot(h.a - target.a, h.b - target.b) > GIVE_RANGE) return 'Move closer to give'
    if (!itemAt(h, slot)) return 'No item in that slot'
    if (freeSlot(target) < 0) return 'Inventory full'
    const itemId = takeItem(h, slot)
    placeItem(target, itemId)
    saveHeroProgress(g, h)
    saveHeroProgress(g, target)
    return
  }
  return 'Action unavailable'
}

function battleSpell(h, spell) {
  const boost = (h.boostTicks ?? 0) > 0 ? h.boost ?? 0 : 0
  return boost && spell.attack ? { ...spell, attack: spell.attack + boost } : spell
}

// Pull lane fighters across the open lane toward the point without entering structures.
function pullLane(g, u, point, tiles) {
  if (u.structure) return
  const dx = point[0] - u.a, dy = point[1] - u.b
  const d = Math.hypot(dx, dy)
  if (d < 0.05) return
  const travel = Math.min(tiles, Math.max(0, d - 0.3))
  if (!(travel > 0)) return
  const nx = Math.max(1, Math.min(W - 2, u.a + (dx / d) * travel))
  const ny = Math.max(8.2, Math.min(11.8, u.b + (dy / d) * travel))
  const paths = walkRoute(g)
  const hit = sweep(g, paths, u.a, u.b, nx, ny)
  const fraction = hit === 1 ? 1 : Math.max(0, hit - 1e-7)
  u.a += (nx - u.a) * fraction
  u.b += (ny - u.b) * fraction
  u.i = u.to = cell(u.a, u.b, g.width) ?? u.i
  u.moving = false
}

function pullTarget(g, u, point, tiles) {
  if (g.area === 'ruins') pullLane(g, u, point, tiles)
  else displaceMarcher(g, u, tiles, point)
}

export function heroDown(g, h) {
  clearOrders(h)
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

function hurtFriendlyHero(g, caster, target, spell, bonus) {
  if (target === caster || !isNamedHero(target) || !target.active || target.respawn || !(target.hp > 0)) return
  if (spell.attack || spell.magic) hurtHero(target, spell, bonus)
  if (!(target.hp > 0)) {
    heroDown(g, target)
    return
  }
  applySlow(target, spell)
  applyVulnerability(target, spell)
}

// Hero skills can catch other friendly heroes in their area, line or landing
// burst. Builders and the caster are excluded.
function applyFriendlyHits(g, caster, spell, hits) {
  if (!hits.length) return
  const bonus = item(caster)
  for (const target of hits) hurtFriendlyHero(g, caster, target, spell, bonus)
}

function applyHits(g, h, spell, hits, center) {
  const bonus = item(h)
  for (const u of hits) {
    if (u.locked || u.warded || !(u.hp > 0)) continue
    if (spell.attack || spell.magic) characterDamage(g, h, u, spell, bonus)
    if (!(u.hp > 0)) continue
    if (!u.structure && !u.arenaBoss) {
      if (spell.stun > 0) u.stun = Math.max(u.stun ?? 0, controlTicks(u, spell.stun))
      applySlow(u, spell)
    }
    applyVulnerability(u, spell)
  }
  if (spell.pull > 0)
    for (const u of hits) if (!u.task && !u.structure && !u.locked && u.hp > 0) {
      const pull = Math.max(0.25, spell.pull * controlScale(u))
      pullTarget(g, u, center, pull)
    }
}

function applySelf(g, h, spell, center) {
  if (!(spell.shield || spell.boost || spell.haste || spell.heal)) return
  const targets = [h]
  if (spell.shape === 'self' && spell.radius > 0)
    for (const p of g.party)
      if (p !== h && p.active && !p.respawn && !isBuilderType(p.type) &&
          Math.hypot(p.a - center[0], p.b - center[1]) <= spell.radius) targets.push(p)
  for (const t of targets) {
    if (spell.shield > 0) {
      const active = (t.shieldTicks ?? 0) > 0 && (t.shield ?? 0) > 0
      t.shield = Math.max(active ? t.shield : 0, spell.shield)
      t.shieldTicks = Math.max(active ? t.shieldTicks ?? 0 : 0, Math.max(1, Math.round(spell.shieldTicks || 80)))
    }
    if (spell.boost > 0) {
      const active = (t.boostTicks ?? 0) > 0
      t.boost = Math.max(active ? t.boost ?? 0 : 0, spell.boost)
      t.boostTicks = Math.max(active ? t.boostTicks : 0, Math.max(1, Math.round(spell.boostTicks || 80)))
    }
    if (spell.haste > 0) {
      const active = (t.hasteTicks ?? 0) > 0
      t.haste = Math.max(active ? t.haste ?? 0 : 0, spell.haste)
      t.hasteTicks = Math.max(active ? t.hasteTicks : 0, Math.max(1, Math.round(spell.hasteTicks || 80)))
    }
    if (spell.heal > 0 && !t.respawn) t.hp = Math.min(heroStats(t).hp, t.hp + spell.heal)
  }
}

export function castOutOfRange(h, slot, target, selfCast = false, width = W) {
  const base = skill(h, slot)
  if (selfCast || ['self', 'line'].includes(base.shape)) return false
  const [a, b] = position(h, width)
  return Math.hypot(target[0] - a, target[1] - b) > base.range
}

export function castSkill(g, h, slot, target, selfCast = false) {
  const error = castError(h, slot)
  if (error) return error
  const base = skill(h, slot)
  const [a, b] = position(h, g.width)
  if (selfCast && base.shape === 'line') return 'Cannot self-cast'
  const point = base.shape === 'self' || selfCast ? [a, b] : target
  if (castOutOfRange(h, slot, point, selfCast, g.width)) return 'Out of range'
  const spell = battleSpell(h, base)
  const duration = spell.shape === 'line' ? 7 : 8
  const visual = { effect: skillId(h, slot), color: heroStats(h).color, life: duration, duration }
  const hits = [], friendlyHits = []
  let center = point
  if (spell.shape === 'line') {
    const beam = aim(h, target, slot)
    if (!beam) return 'Aim away from hero'
    const contacts = []
    const ray = lineRay(g, aimPoint(g, h), beam.dx, beam.dy, spell.range)
    for (const u of g.units) {
      if (!(u.hp > 0)) continue
      const contact = lineContact(g, ray, beam.dx, beam.dy, spell.range, spell.radius, u)
      if (contact == null) continue
      hits.push(u)
      contacts.push(contact)
    }
    for (const p of friendlyHeroes(g, h)) {
      const contact = lineContact(g, ray, beam.dx, beam.dy, spell.range, spell.radius, p)
      if (contact == null) continue
      friendlyHits.push(p)
      contacts.push(contact)
    }
    g.shots.push({ ...endpoints(ray), ...visual, pierce: true, contacts })
    center = [a, b]
  } else if (spell.shape === 'dash') {
    const paths = walkRoute(g)
    const landing = fieldCell(point[0], point[1], g.width)
    if (landing == null || !(paths[landing] >= 0) || !pointOpen(g, paths, ...point)) return 'Cannot leap there'
    // Mobility crosses cover. Only the landing burst checks exposure.
    const from = aimPoint(g, h)
    h.windup = null
    halt(h)
    h.a = point[0]
    h.b = point[1]
    h.i = h.to = landing
    h.moving = false
    h.facing = Math.atan2(point[0] - a, point[1] - b)
    const end = aimPoint(g, h)
    for (const u of g.units)
      if (u.hp > 0 && exposed(g, end, u, spell.radius)) hits.push(u)
    for (const p of friendlyHeroes(g, h))
      if (exposed(g, end, p, spell.radius)) friendlyHits.push(p)
    g.shots.push({ ...endpoints({ from, end }), radius: spell.radius, ...visual })
  } else {
    const ray = circleRay(g, aimPoint(g, h), point)
    const origin = blastOrigin(ray)
    center = [ray.end.a, ray.end.b]
    for (const u of g.units)
      if (u.hp > 0 && exposed(g, origin, u, spell.radius)) hits.push(u)
    for (const p of friendlyHeroes(g, h))
      if (exposed(g, origin, p, spell.radius)) friendlyHits.push(p)
    const travel = ray.from === ray.end ? {} : endpoints(ray)
    g.shots.push({ ...travel, point: center, targetZ: ray.end.z, radius: spell.radius, ...visual })
  }
  applyHits(g, h, spell, hits, center)
  applyFriendlyHits(g, h, spell, friendlyHits)
  applySelf(g, h, spell, center)
  h.cool[slot] = spell.delay
  reap(g)
  if (g.phase === 'play' && isRookArena(g) && rookDefeated(g)) completeRookArena(g)
}

export function aim(h, point, slot) {
  const from = position(h)
  const a = point[0] - from[0],
    b = point[1] - from[1]
  const length = Math.hypot(a, b)
  if (!length) return
  const dx = a / length,
    dy = b / length,
    range = skill(h, slot).range
  return { from, dx, dy, target: [from[0] + range * dx, from[1] + range * dy] }
}

// Hero attack, casting, movement and building commands after worker orders.
export function runHeroActionCommand(g, command, h, player) {
  const {
    kind, slot = 0, to, target, type = 0, id, queue = false, nearest = false,
    self: selfCast = false, approach: approachCast = false,
  } = command
  let { i, a, b } = command
  if (kind === 'cast' && isBuilderType(h.type)) return 'Heroes only'
  const building = ['upgrade', 'sell', 'build'].includes(kind)
  if (building && !isBuilderType(h.type)) return 'Builder required'
  if (['useItem', 'use', 'drop', 'pickup', 'give'].includes(kind)) {
    if (!isNamedHero(h)) return 'Heroes only'
    return manageInventory(g, h, kind === 'use' ? 'useItem' : kind, {
      slot, to: to ?? target ?? type, id, i, a, b,
    })
  }
  if (kind === 'attack') {
    if (g.phase !== 'play') return 'Hero unavailable'
    const error = attackError(g, id)
    if (error) return error
    if (queue && busy(h)) return enqueue(h, { kind, id })
    // Reissuing an attack retargets an in-flight windup without resetting its
    // release tick or next-ready cooldown. A move/stop still cancels it.
    const winding = h.windup
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    h.target = id
    if (winding) h.windup = { ...winding, target: id }
    return
  }
  if (kind === 'upgrade' || kind === 'sell') {
    return runTowerUpgradeCommand(g, command, h)
  }
  const approach = kind === 'move' && nearest === true
  const outside = approach && i === null && Number.isFinite(a) && Number.isFinite(b)
  if (!outside && !fieldTile(g, i)) return 'Invalid action'
  if (!building) {
    if (a === undefined && b === undefined) {
      a = x(i, g.width)
      b = y(i, g.width)
    }
    if (!Number.isFinite(a) || !Number.isFinite(b) || worldCell(g, a, b) !== i) return 'Invalid point'
    if (kind === 'move') {
      const paths = walkRoute(g)
      if (outside || paths[i] < 0 || !reachablePoint(g, paths, a, b)) {
        if (!approach) return 'Choose open ground'
        ;[a, b] = closestGround(paths, h, a, b, g)
        i = fieldCell(a, b, g.width)
      }
      if (queue && busy(h)) return enqueue(h, { kind, i, a, b, nearest: approach })
      cancelTowerMove(g, h.player)
      replaceOrders(h)
      h.destination = [a, b]
      return
    }
    if (
      kind === 'cast' &&
      g.phase === 'play' &&
      Number.isInteger(slot) &&
      slot >= 0 &&
      slot < 4
    ) {
      const error = castError(h, slot)
      if (error) return error
      if (selfCast && skill(h, slot).shape === 'line') return 'Cannot self-cast'
      const target = [a, b]
      // An explicit approach cast always replaces prior intent, including
      // while paused; the queued order walks into range and revalidates once.
      if (approachCast && castOutOfRange(h, slot, target, selfCast, g.width)) {
        replaceOrders(h)
        return enqueue(h, { kind, i, a, b, slot, self: selfCast })
      }
      if (h.suspendTicks > 0 && !queue) replaceOrders(h)
      if (g.paused || h.suspendTicks > 0) return enqueue(h, { kind, i, a, b, slot, self: selfCast })
      if (queue && (busy(h) || castOutOfRange(h, slot, target, selfCast, g.width)))
        return enqueue(h, { kind, i, a, b, slot, self: selfCast })
      return castSkill(g, h, slot, target, selfCast)
    }
    return 'Action unavailable'
  }
  if (kind !== 'build') return 'Action unavailable'
  return runBuildCommand(g, command, h)
}
