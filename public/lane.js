import { gunMuzzle } from './light-models.js'
import { attackRay, endpoints } from './attack-ray.js'
import { walkRoute } from './pathing.js'
import { slide, sweep } from './navigation.js'
import { rules, currentWave, waves, waveSize, heroStats, heroDamageScale, item, enemy, awardXp, awardLaneGold, difficultyStats, difficultyAttack, partyHealthScale } from './config.js'
import { W, cell, position, sectorOf } from './world.js'
import { isAct1 } from './act1.js'
import { slowFactor, vulnFactor, absorb } from './combat.js'
import { halt, clearOrders } from './units.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { spawnChampion, controlChampion, grantChampionXp } from './ai.js'
import { recordDeath } from './camp-map.js'
import { markBuilderCombat } from './builder-health.js'

function fighter(g, a, b, hp, type = 'raider') {
  const i = cell(a, b, g.width)
  return { a, b, i, to: i, type, max: hp, hp, ready: 0, sector: Number.isInteger(g.frontier) ? g.frontier : 1 }
}

export const laneElapsed = g => g.tick - (g.laneStart ?? 0)
function enemyHealth(g, hp) {
  return Math.max(1, Math.round(hp * (difficultyStats(g).health ?? 1) * partyHealthScale(g)))
}

// The current frontier is always the leftmost sector block.
export function setupLane(g) {
  const l = rules.wave.lane
  const offset = 0
  if (!Number.isInteger(g.aiLevel)) g.aiLevel = 1
  if (!Number.isFinite(g.aiXp)) g.aiXp = 0
  g.laneGold = 0
  g.laneStart = g.tick
  for (const side of [g.units, g.allies]) {
    for (const apart of [10, 5, 1]) {
      const local = side === g.units ? apart : W - 1 - apart
      const tower = apart !== 1
      const raw = tower ? l.towerHP : l.nexusHP
      const hp = side === g.units ? enemyHealth(g, raw) : raw
      side.push({
        ...fighter(g, offset + local, 10, hp),
        ...(side === g.units ? { baseMax: raw } : {}),
        id: ++g.serial, structure: tower ? 'Tower' : 'Nexus', locked: apart !== 10,
      })
    }
  }
}

// World scaling is locked when the first wave starts, after lane structures
// from onward() already exist; rescale their unscaled base health in place.
export function syncLaneScaling(g) {
  for (const u of g.units) {
    if (!u.structure || !Number.isFinite(u.baseMax)) continue
    const max = enemyHealth(g, u.baseMax)
    const ratio = u.max > 0 ? Math.max(0, Math.min(1, u.hp / u.max)) : 1
    u.max = max
    u.hp = Math.max(0, Math.min(max, Math.round(max * ratio)))
  }
}

export function cleanLane(g) {
  for (const side of [g.units, g.allies]) {
    for (let i = side.length - 1; i >= 0; i--) {
      const u = side[i]
      if (u.hp > 0) continue
      if (u.type === 'champion') g.reviveAt = g.tick + rules.wave.lane.respawn
      if (side === g.units && !u.structure) {
        creditKill(g, u, u.killedBy)
        const stats = enemy(u)
        const [a, b] = position(u, g.width)
        awardXp(g, stats.xp ?? 0, a, b)
        awardLaneGold(g, stats.reward ?? 0, u.killedBy?.player)
      }
      if (side === g.allies && !u.structure && !u.crew) {
        const [a, b] = position(u, g.width)
        const champion = g.units.find(v => v.type === 'champion' && v.hp > 0)
        const reach = rules.loadouts.leveling.xpRange ?? 12
        if (champion && Math.hypot(champion.a - a, champion.b - b) <= reach)
          grantChampionXp(g, enemy(u).xp ?? 0)
      }
      if (side === g.units && g.light && u.task === 'bearer')
        recordDeath(g.light.deaths ??= [], u, g.light.time ?? g.tick, u.killedBy?.zone)
      if (u.structure) pushNotice(g, { kind: 'structure', team: side === g.units ? 1 : 0, structure: u.structure })
      if (u.structure === 'Nexus') {
        if (side === g.units) g.cleared = true
        else g.phase = 'lost'
      }
      side.splice(i, 1)
      if (u.structure && side[0]?.structure) side[0].locked = false
    }
  }
  for (const h of g.party)
    if (h.target != null && !g.units.some(u => u.id === h.target)) halt(h)
}

function retiredStructure(g, target) {
  return isAct1(g) && target?.structure && Number.isInteger(target.i) &&
    sectorOf(g, target.i) !== g.frontier
}

function strike(g, u, target, attack, friendly, ray) {
  if (u.ready > g.tick || retiredStructure(g, target)) return
  ray ??= attackRay(g, u, target)
  if (!ray.clear) return
  u.ready = g.tick + (u.structure ? 15 : 20)
  if (target.active) {
    const creep = !friendly && !u.structure && u.type !== 'champion'
    const scale = creep ? heroDamageScale() : 1
    attack = Math.max(1, Math.round(attack * (100 - heroStats(target).armor - item(target).armor) / 100 * vulnFactor(target) * scale))
    const before = target.hp
    target.hp = Math.max(0, target.hp - absorb(target, attack))
    if (target.hp < before) markBuilderCombat(target)
    if (!target.hp) {
      clearOrders(target)
      target.respawn = rules.wave.respawn
      if (target.type === 'ranger' && g.light)
        recordDeath(g.light.deaths ??= [], target, g.light.time ?? g.tick)
      if (!friendly && u.type === 'champion') grantChampionXp(g, 80)
    }
  } else {
    const armor = enemy(target).armor ?? 0
    const damage = Math.max(1, Math.round(attack * (100 - armor) / 100 * vulnFactor(target)))
    target.hp = Math.max(0, target.hp - damage)
  }
  g.shots.push({ ...endpoints(ray),
    color: friendly ? '#64ffe6' : '#ff526e', siege: true, life: 4 })
}

// The crew commits once at the landing, even if the flag changes mid-crossing.
function ferry(g, u, paths) {
  if (u.crew === 'approach' && u.a <= 15) {
    u.crew = g.light.sites[0].powered ? 'cross' : null
    u.shots = 3
  }
  if (!u.crew) return false
  if (u.crew === 'approach') advance(g, paths, u, -0.065, 0)
  else if (u.b > 6) slide(g, paths, u, 15, Math.max(6, u.b - 0.065))
  else if (g.tick >= u.ready) {
    const target = g.units.find(v => v.structure && !v.locked && v.hp > 0 && !retiredStructure(g, v))
    if (target) {
      // The crew operates the gun from beside it. Fire over its barrel.
      const ray = attackRay(g, u, target, gunMuzzle)
      if (!ray.clear) return true
      target.hp = Math.max(0, target.hp - target.max / 10)
      g.shots.push({ ...endpoints(ray), color: '#ffc34d', life: 8 })
      u.ready = g.tick + 20
      if (!--u.shots) u.hp = 0
    }
  }
  u.i = u.to = cell(u.a, u.b, g.width)
  return true
}

// March out of the Nexus on its forward side. Sidestep a friendly
// structure instead of stopping in front of it or walking through it.
function advance(g, paths, u, dx, dy) {
  const a = Math.max(0, Math.min(W-1, u.a + dx))
  const b = Math.max(8.2, Math.min(11.8, u.b + dy))
  if (sweep(g, paths, u.a, u.b, a, b) === 1) {
    u.a = a
    u.b = b
  } else {
    const sign = u.b > 10 || u.b === 10 && u.id % 2 ? 1 : -1
    slide(g, paths, u, a, Math.max(8.2, Math.min(11.8, u.b + sign * Math.hypot(dx,dy))))
  }
}

function push(g, side, foes, direction, paths) {
  const l = rules.wave.lane
  for (const u of side) {
    if (retiredStructure(g, u)) continue
    if (u.task || u.hp <= 0 || u.structure === 'Nexus' || u.type === 'champion') continue
    if (u.crew && ferry(g, u, paths)) continue
    if (u.stun > 0) {
      u.moving = false
      continue
    }
    const range = u.structure ? l.towerRange : 1.15
    // Towers draw fire onto escort creeps before targeting heroes.
    if (u.structure && u.ready > g.tick) continue
    let target, shot, best = Infinity
    for (const v of foes) {
      if (v.hp <= 0 || v.locked || retiredStructure(g, v)) continue
      const d = Math.hypot(u.a - v.a, u.b - v.b)
      const score = d + (u.structure && (v.active || v.type === 'champion') ? 20 : 0)
      if (d <= (u.structure ? range : 4) && score < best) {
        const ray = d <= range ? attackRay(g, u, v) : null
        if (ray && !ray.clear) continue
        target = v
        shot = ray
        best = score
      }
    }
    const dx = target ? target.a - u.a : direction
    const dy = target ? target.b - u.b : 0
    const d = Math.hypot(dx, dy)
    u.facing = Math.atan2(dx, dy)
    u.moving = false
    if (target && d <= range) {
      const base = u.structure ? l.towerAttack : l.creepAttack
      const attack = direction < 0 ? base : base * difficultyAttack(g)
      strike(g, u, target, attack, direction < 0, shot)
    } else if (!u.structure) {
      const speed = 0.065 * slowFactor(u)
      advance(g, paths, u, speed * dx / d, speed * dy / d)
      u.i = u.to = cell(u.a, u.b, g.width)
      u.moving = true
    }
  }
}

// Ferry Bell is one continuous Nexus fight. Match each red arrival with
// a teal creep, leaving the flag crew and bearer on their own clock.
function ferryColumn(g, elapsed) {
  const l = rules.wave.lane
  if (elapsed < g.light.nextCreep) return true
  if (g.spawned === waveSize(g)) {
    if (g.wave + 1 === waves(g).length) return false
    g.wave++
    g.spawned = 0
  }
  const wave = currentWave(g)
  const type = wave.pattern[g.spawned % wave.pattern.length]
  const b = 9.4 + (g.spawned % 3) * 0.6
  const hp = enemyHealth(g, l.creepHP * wave.minionScale)
  g.units.push({ ...fighter(g, 1.75, b, hp, type), id: ++g.serial })
  g.allies.push({ ...fighter(g, W - 2.75, b, l.creepHP), id: ++g.serial })
  g.spawned++
  g.light.nextCreep = elapsed + (g.spawned === waveSize(g) ? l.interval : wave.interval)
  return true
}

export function fightLane(g) {
  const l = rules.wave.lane
  const offset = 0
  const elapsed = laneElapsed(g)
  const championPresent = g.units.some(u => u.type === 'champion')
  if (!championPresent && g.tick >= g.reviveAt) spawnChampion(g)
  // Already-running legacy battles retain their original reinforcements.
  const columns = g.light?.location === 'ferry' && g.light.nextCreep != null && ferryColumn(g, elapsed)
  if (elapsed >= 0 && elapsed % l.interval === 0) {
    // A growing vanguard breaks the stalemate if the hero stays home.
    const wave = elapsed / l.interval
    if (g.light && wave % 2) g.allies.push({ ...fighter(g, 28.25, 10, l.creepHP), id: ++g.serial, crew: 'approach' })
    if (wave >= l.guardStart) {
      const hp = enemyHealth(g, Math.min(l.guardMax, l.guardHP + (wave - l.guardStart) * l.guardGrowth))
      g.units.push({ ...fighter(g, offset + 1.75, 10, hp, 'guard'), id: ++g.serial })
    }
    // Resume regular reinforcements if both Nexuses survive the last column.
    if (!columns) for (const b of [9.4, 10, 10.6]) {
      g.units.push({ ...fighter(g, offset + 1.75, b, enemyHealth(g, l.creepHP)), id: ++g.serial })
      g.allies.push({ ...fighter(g, offset + W - 2.75, b, l.creepHP), id: ++g.serial })
    }
  }
  const paths = walkRoute(g)
  push(g, g.allies, g.units, -1, paths)
  push(g, g.units, [...g.allies, ...g.party.filter(h => !h.respawn)], 1, paths)
  for (const u of g.units)
    if (u.type === 'champion' && u.hp > 0)
      controlChampion(g, u, (target, ray) => strike(g, u, target, u.attack, false, ray))
  cleanLane(g)
  g.tick++
}
