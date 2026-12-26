import { attackRay, torso, endpoints, lineRay, lineContact, circleRay, blastOrigin, exposed } from './attack-ray.js'
import { walkRoute } from './pathing.js'
import { slide } from './navigation.js'
import { rules, enemy, heroStats, heroSpeed, item, rankedSkill, xpForLevel, xpScaleAtLevel, difficultyStats, difficultyAttack, partyHealthScale } from './config.js'
import { absorb, slowFactor } from './combat.js'
import { cell } from './world.js'
import { isBuilderType } from './builders.js'
import { markBuilderCombat } from './builder-health.js'

// Rook lanes with the bruiser kit. Skill numbers come from loadouts.json so
// content edits stay authoritative; ranks unlock roughly every few levels.
const KIT = ['quake', 'starfall', 'nova', 'eclipse']
const CAST_WINDUP = 14
const RECALL_TICKS = 50
const BASIC_RANGE = 2.2
const LANE_TOP = 8.15
const LANE_BOTTOM = 11.85
const CAST_COLOR = '#ff526e'
const BURST_COLOR = '#ffd27a'

const distance = (a, b, c, d) => Math.hypot(a - c, b - d)
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const laneSpeed = () => rules.wave.enemies.champion.speed ?? 0.1

function rankFor(level, base, slot) {
  if (!base) return 0
  const unlock = base.unlockLevel ?? 1
  if (level < unlock) return 0
  const maxRank = base.maxRank ?? (slot === 3 ? 3 : 4)
  const step = base.rankLevelStep ?? (slot === 3 ? 6 : 3)
  return Math.min(maxRank, 1 + Math.floor((level - unlock) / step))
}

export function championSkill(u, slot) {
  const base = rules.loadouts.skills[KIT[slot]]
  const rank = rankFor(u.level ?? 1, base, slot)
  return base && rank > 0 ? rankedSkill(base, rank) : null
}

function championMaxHp(g, level) {
  const base = rules.wave.lane.championHP + (level - 1) * 14
  return Math.max(1, Math.round(base * (difficultyStats(g).health ?? 1) * partyHealthScale(g)))
}
function championAttack(level, g) {
  return Math.max(1, Math.round((rules.wave.lane.championAttack + (level - 1) * 2) * difficultyAttack(g)))
}

function syncChampion(g, u) {
  const level = Math.max(1, u.level ?? 1, g.aiLevel ?? 1)
  const max = championMaxHp(g, level)
  const previous = u.max ?? max
  u.level = level
  u.max = max
  u.attack = championAttack(level, g)
  if (u.hp > 0) u.hp = Math.min(max, u.hp + Math.max(0, max - previous))
  u.skillReady ??= [0, 0, 0, 0]
}

export function grantChampionXp(g, amount) {
  if (!(amount > 0)) return
  g.aiLevel ??= 1
  g.aiXp ??= 0
  g.aiXp += amount * xpScaleAtLevel(g, g.aiLevel)
  let gained = false
  while (g.aiXp >= xpForLevel(g.aiLevel)) {
    g.aiXp -= xpForLevel(g.aiLevel)
    g.aiLevel++
    gained = true
  }
  if (gained)
    for (const u of g.units) if (u.type === 'champion' && u.hp > 0) syncChampion(g, u)
}

export function spawnChampion(g) {
  const heroes = g.party.filter((h) => h.type >= 0 && h.active !== false)
  const average = heroes.length
    ? Math.round(heroes.reduce((sum, h) => sum + (h.level ?? 1), 0) / heroes.length)
    : 1
  g.aiLevel = Math.max(1, g.aiLevel ?? 1, average)
  g.aiXp ??= 0
  const level = g.aiLevel
  const max = championMaxHp(g, level)
  const a = 2.4, b = 10, i = cell(a, b, g.width)
  const u = {
    a, b, i, to: i, type: 'champion', id: ++g.serial,
    sector: Number.isInteger(g.frontier) ? g.frontier : 1,
    level, max, hp: max, attack: championAttack(level, g), ready: 0,
    skillReady: [0, 0, 0, 0], cast: null, state: 'lane', recallAt: 0, recallHp: 0,
    safeTicks: 0, side: g.serial % 2 ? 1 : -1, facing: 0, moving: false,
  }
  g.units.push(u)
  return u
}

function ensureChampion(g, u) {
  if (!Number.isInteger(u.level)) {
    const level = Math.max(1, g.aiLevel ?? 1)
    const max = Math.max(u.max ?? 0, championMaxHp(g, level))
    u.level = level
    u.max = max
    if (!(u.hp > 0)) u.hp = max
    u.attack = championAttack(level, g)
  }
  u.skillReady ??= [0, 0, 0, 0]
  u.cast ??= null
  u.state ??= 'lane'
  u.recallAt ??= 0
  u.recallHp ??= 0
  u.safeTicks ??= 0
  u.side ??= u.id % 2 ? 1 : -1
  u.gcdUntil ??= 0
}

function hurtTarget(g, u, target, attack, magic) {
  let raw
  const scale = difficultyAttack(g)
  attack *= scale
  magic *= scale
  if (target.player != null) {
    const stats = heroStats(target), bonus = item(target)
    const armor = Math.min(95, (stats.armor ?? 0) + (bonus.armor ?? 0))
    const resist = Math.min(95, (stats.resist ?? 0) + (bonus.resist ?? 0))
    raw = attack * (100 - armor) / 100 + magic * (100 - resist) / 100
  } else {
    const stats = enemy(target)
    raw = (attack * (100 - (stats.armor ?? 0)) + magic * (100 - (stats.resist ?? 0))) / 100
  }
  const before = target.hp
  target.hp = Math.max(0, target.hp - absorb(target, Math.max(1, Math.round(raw))))
  if (target.player != null && target.hp < before) markBuilderCombat(target)
  if (target.player != null && !target.hp) {
    target.orders = []
    target.respawn = rules.wave.respawn
    target.target = target.destination = null
    target.moving = false
    grantChampionXp(g, 80)
  }
}

function castSkill(g, u, slot, aim) {
  const spell = championSkill(u, slot)
  if (!spell || g.tick < (u.skillReady[slot] ?? 0)) return false
  const from = [u.a, u.b]
  let [tx, ty] = spell.shape === 'self' ? from : aim
  let dx = 0, dy = 0
  if (spell.shape === 'line') {
    dx = aim[0] - from[0]
    dy = aim[1] - from[1]
    const length = Math.hypot(dx, dy)
    if (length < 0.05) return false
    dx /= length
    dy /= length
  } else if (spell.shape !== 'self') {
    const ax = tx - from[0], ay = ty - from[1]
    const length = Math.hypot(ax, ay)
    if (length > spell.range) {
      tx = from[0] + ax / length * spell.range
      ty = from[1] + ay / length * spell.range
    }
  }
  u.cast = {
    slot, at: g.tick + CAST_WINDUP, shape: spell.shape,
    from, point: [tx, ty], dx, dy,
    range: spell.range, radius: spell.radius, attack: spell.attack, magic: spell.magic,
  }
  u.skillReady[slot] = g.tick + spell.delay
  u.facing = Math.atan2(aim[0] - u.a, aim[1] - u.b)
  u.moving = false
  const life = CAST_WINDUP + 2
  const ray = castRay(g, u.cast)
  const warning = spell.shape === 'line' ? { ...endpoints(ray), pierce: true }
    : { point: [ray.end.a, ray.end.b], radius: spell.radius }
  g.shots.push({ ...warning, color: CAST_COLOR, life, cast: true })
  return true
}

function castRay(g, cast) {
  const from = torso(g, ...cast.from)
  return cast.shape === 'line' ? lineRay(g, from, cast.dx, cast.dy, cast.range)
    : circleRay(g, from, cast.point)
}

function releaseCast(g, u) {
  const cast = u.cast
  const targets = [
    ...g.allies.filter(v => !v.structure && v.hp > 0 && (v.sector == null || v.sector === u.sector)),
    ...g.party.filter(h => h.active !== false && !h.respawn && h.hp > 0),
  ]
  const ray = castRay(g, cast)
  if (cast.shape === 'line') {
    const contacts = []
    for (const t of targets) {
      const contact = lineContact(g, ray, cast.dx, cast.dy, cast.range, cast.radius, t)
      if (contact == null) continue
      contacts.push(contact)
      hurtTarget(g, u, t, cast.attack, cast.magic)
    }
    g.shots.push({ ...endpoints(ray), contacts, color: BURST_COLOR, pierce: true, life: 5 })
  } else {
    const origin = blastOrigin(ray)
    for (const t of targets)
      if (exposed(g, origin, t, cast.radius)) hurtTarget(g, u, t, cast.attack, cast.magic)
    g.shots.push({ point: [ray.end.a, ray.end.b], targetZ: ray.end.z, radius: cast.radius, color: BURST_COLOR, life: 6 })
  }
}

function basicDamage(u, target) {
  if (target.player != null) {
    const armor = Math.min(95, (heroStats(target).armor ?? 0) + (item(target).armor ?? 0))
    return Math.max(1, Math.round(u.attack * (100 - armor) / 100))
  }
  return Math.max(1, Math.round(u.attack * (100 - (enemy(target).armor ?? 0)) / 100))
}

function spellDamage(spell, target, scale = 1) {
  if (target.player != null) {
    const stats = heroStats(target), bonus = item(target)
    const armor = Math.min(95, (stats.armor ?? 0) + (bonus.armor ?? 0))
    const resist = Math.min(95, (stats.resist ?? 0) + (bonus.resist ?? 0))
    const raw = (spell.attack * (100 - armor) / 100 + spell.magic * (100 - resist) / 100) * scale
    return Math.max(1, Math.round(raw))
  }
  const stats = enemy(target)
  return Math.max(1, Math.round(
    ((spell.attack * (100 - (stats.armor ?? 0)) + spell.magic * (100 - (stats.resist ?? 0))) / 100) * scale,
  ))
}

function circleCluster(candidates, radius, from, range) {
  let best = null
  for (const c of candidates) {
    if (distance(c.a, c.b, from[0], from[1]) > range) continue
    let count = 0
    for (const t of candidates) if (distance(t.a, t.b, c.a, c.b) <= radius) count++
    if (!best || count > best.count) best = { point: [c.a, c.b], count }
  }
  return best
}

function lineCluster(candidates, radius, from, range) {
  let best = null
  for (const c of candidates) {
    let dx = c.a - from[0], dy = c.b - from[1]
    const length = Math.hypot(dx, dy)
    if (length < 0.2) continue
    dx /= length
    dy /= length
    let count = 0
    for (const t of candidates) {
      const tx = t.a - from[0], ty = t.b - from[1]
      const along = tx * dx + ty * dy
      const across = tx * dy - ty * dx
      if (along >= 0 && along <= range && Math.abs(across) <= radius) count++
    }
    if (!best || count > best.count) best = { point: [c.a, c.b], count }
  }
  return best
}

// Lead a moving target by the cast windup like a lane opponent aiming a skillshot.
// Targets that stop or turn during the windup can still sidestep it.
function predictPoint(g, foe) {
  const speed = heroSpeed(foe)
  let dx = 0, dy = 0, dist = 0
  if (foe.destination) {
    dx = foe.destination[0] - foe.a
    dy = foe.destination[1] - foe.b
    dist = Math.hypot(dx, dy)
  } else if (foe.target != null) {
    const target = g.units.find(v => v.id === foe.target && v.hp > 0)
    if (target) {
      dx = target.a - foe.a
      dy = target.b - foe.b
      dist = Math.hypot(dx, dy) - heroStats(foe).range
    }
  }
  if (!(dist > 0.05)) return [foe.a, foe.b]
  const travel = Math.min(dist, speed * CAST_WINDUP)
  return [foe.a + dx / Math.hypot(dx, dy) * travel, foe.b + dy / Math.hypot(dx, dy) * travel]
}

function chooseCast(g, u, foe, foeDist, ctx) {
  if (u.cast || g.tick < u.gcdUntil || !ctx.safeNow) return false
  const learned = [0, 1, 2, 3]
    .map(slot => ({ slot, spell: championSkill(u, slot) }))
    .filter(entry => entry.spell && g.tick >= (u.skillReady[entry.slot] ?? 0))
  if (!learned.length) return false
  const start = (slot, point) => {
    if (!castSkill(g, u, slot, point)) return false
    u.gcdUntil = g.tick + CAST_WINDUP + 10
    return true
  }
  if (foe) {
    const canHit = ({ spell }) => spell.shape === 'self'
      ? foeDist <= spell.radius - 0.15
      : foeDist <= spell.range
    const aim = predictPoint(g, foe)
    for (const entry of learned) {
      if (canHit(entry) && foe.hp <= spellDamage(entry.spell, foe, difficultyAttack(g)))
        if (start(entry.slot, aim)) return true
    }
    const wantPoke = ctx.wantFight || (foeDist <= 5.6 && ctx.hpFrac > 0.35)
    if (wantPoke) {
      for (const slot of [3, 2, 1, 0]) {
        const entry = learned.find(e => e.slot === slot)
        if (!entry || !canHit(entry)) continue
        if (slot === 3 && !ctx.wantFight && ctx.foeHpFrac > 0.65) continue
        if (slot < 3 && !ctx.wantFight && ctx.hpFrac < 0.4) continue
        if (start(slot, aim)) return true
      }
    }
  }
  if (!foe || foeDist > 6.5) {
    const creeps = ctx.enemyCreeps
    if (creeps.length) {
      const from = [u.a, u.b]
      for (const slot of [3, 2]) {
        const entry = learned.find(e => e.slot === slot)
        if (!entry) continue
        const cluster = circleCluster(creeps, entry.spell.radius, from, entry.spell.range)
        if (cluster && cluster.count >= 2 && start(slot, cluster.point)) return true
      }
      const line = learned.find(e => e.slot === 1)
      if (line) {
        const cluster = lineCluster(creeps, line.spell.radius, from, line.spell.range)
        if (cluster && cluster.count >= 2 && start(1, cluster.point)) return true
        const low = creeps.find(c =>
          Math.hypot(c.a - u.a, c.b - u.b) <= line.spell.range &&
          c.hp <= spellDamage(line.spell, c, difficultyAttack(g)))
        if (low && start(1, [low.a, low.b])) return true
      }
      const quake = learned.find(e => e.slot === 0)
      if (quake) {
        const near = creeps.filter(c => Math.hypot(c.a - u.a, c.b - u.b) <= quake.spell.radius - 0.15).length
        if (near >= 2 && start(0, [u.a + 1, u.b])) return true
      }
    }
  }
  return false
}

function pickFoe(foes, u) {
  let best = null, bestScore = Infinity
  for (const h of foes) {
    const d = Math.hypot(h.a - u.a, h.b - u.b)
    const score = d + (isBuilderType(h.type) ? 6 : 0) + h.hp / Math.max(1, heroStats(h).hp) * 0.5
    if (score < bestScore) {
      best = h
      bestScore = score
    }
  }
  return best
}

function moveToward(g, u, tx, ty, speed) {
  speed *= slowFactor(u)
  // Swing around towers and the nexus instead of walking through their tiles.
  for (const v of [...g.units, ...g.allies]) {
    if (!v.structure || !(v.hp > 0)) continue
    if (v.sector != null && u.sector != null && v.sector !== u.sector) continue
    const near = Math.abs(u.a - v.a) < 1.35 && Math.abs(ty - v.b) < 1.05
    const crossing = (u.a - v.a) * (tx - v.a) <= 0 && Math.abs(ty - v.b) < 1.05
    if (near || crossing) ty = clamp(v.b + u.side * 1.35, LANE_TOP, LANE_BOTTOM)
  }
  let dx = tx - u.a, dy = ty - u.b
  let length = Math.hypot(dx, dy)
  if (length <= 0.12) {
    u.moving = false
    u.to = u.i
    return
  }
  dx /= length
  dy /= length
  const a = u.a, b = u.b
  slide(g, walkRoute(g), u, clamp(a + dx*speed, 2.1, 28.4), clamp(b + dy*speed, LANE_TOP, LANE_BOTTOM))
  u.facing = Math.atan2(u.a - a, u.b - b)
  u.moving = u.a !== a || u.b !== b
  u.i = cell(u.a, u.b, g.width) ?? u.i
  u.to = u.i
}

function attackTarget(g, u, target, basicAttack) {
  if (!target || !(target.hp > 0) || u.ready > g.tick) return false
  const ray = attackRay(g, u, target)
  if (!ray.clear) return false
  u.facing = Math.atan2(target.a - u.a, target.b - u.b)
  basicAttack(target, ray)
  return true
}

export function controlChampion(g, u, basicAttack) {
  if (!(u.hp > 0)) return
  ensureChampion(g, u)
  if (u.stun > 0) {
    u.moving = false
    u.to = u.i
    if (u.cast) u.cast = null
    if (u.state === 'recall') {
      u.state = 'retreat'
      u.recallAt = 0
      u.safeTicks = 0
    }
    return
  }
  if (u.cast) {
    if (g.tick < u.cast.at) {
      u.moving = false
      u.to = u.i
      return
    }
    releaseCast(g, u)
    u.cast = null
    u.moving = false
    return
  }
  const l = rules.wave.lane
  const foes = g.party.filter(h => h.active !== false && !h.respawn && h.hp > 0 && Number.isFinite(h.a))
  const foe = pickFoe(foes, u)
  const enemyCreeps = g.allies.filter(v =>
    !v.structure && v.hp > 0 && (v.sector == null || v.sector === u.sector))
  const ownCreeps = g.units.filter(v =>
    v !== u && !v.structure && v.type !== 'champion' && v.hp > 0 &&
    (v.sector == null || v.sector === u.sector))
  const ownStructures = g.units.filter(v =>
    v.structure && v.hp > 0 && (v.sector == null || v.sector === u.sector))
  const foeStructures = g.allies.filter(v =>
    v.structure && v.hp > 0 && (v.sector == null || v.sector === u.sector))
  const ownTowers = ownStructures.filter(v => v.structure === 'Tower')
  const foeTowers = foeStructures.filter(v => v.structure === 'Tower')
  const foeTargets = foeStructures.filter(v => !v.locked)
  const distFoe = foe ? Math.hypot(foe.a - u.a, foe.b - u.b) : Infinity
  const hpFrac = u.hp / u.max
  const foeHpFrac = foe ? foe.hp / Math.max(1, heroStats(foe).hp) : 1
  const ownCreepInTower = tower => ownCreeps.some(c =>
    Math.hypot(c.a - tower.a, c.b - tower.b) <= l.towerRange)
  const safeAt = (x, y) => foeTowers.every(tower =>
    ownCreepInTower(tower) || Math.hypot(x - tower.a, y - tower.b) > l.towerRange + 0.35)
  const safeNow = safeAt(u.a, u.b)
  const ownTowerAdvantage = !!foe && ownTowers.some(tower =>
    Math.hypot(foe.a - tower.a, foe.b - tower.b) <= l.towerRange &&
    !enemyCreeps.some(c => Math.hypot(c.a - tower.a, c.b - tower.b) <= l.towerRange))
  const foeUnderTower = !!foe && foeTowers.some(tower =>
    !ownCreepInTower(tower) && Math.hypot(foe.a - tower.a, foe.b - tower.b) <= l.towerRange + 0.25)

  if (u.state === 'recall') {
    const interrupted = foes.some(f => Math.hypot(f.a - u.a, f.b - u.b) <= 4.5)
    if (interrupted || u.hp < u.recallHp) {
      u.state = 'retreat'
      u.recallAt = 0
      u.safeTicks = 0
    } else if (g.tick >= u.recallAt) {
      u.hp = u.max
      u.state = 'lane'
      u.recallAt = 0
      u.safeTicks = 0
      g.shots.push({ point: [u.a, u.b], radius: 0.65, color: BURST_COLOR, life: 6 })
      return
    } else {
      u.moving = false
      u.to = u.i
      return
    }
  }

  const finisher = !!foe && foeHpFrac <= 0.16 && distFoe <= BASIC_RANGE + 1.2 &&
    !foeUnderTower && safeNow
  if (u.state === 'lane' && hpFrac <= 0.32 && !finisher) u.state = 'retreat'

  if (u.state === 'retreat') {
    const closeFoe = foe && distFoe <= BASIC_RANGE && safeNow
    const quake = championSkill(u, 0)
    if (closeFoe && g.tick >= u.gcdUntil && quake && g.tick >= (u.skillReady[0] ?? 0) &&
      distFoe <= quake.radius - 0.15 && castSkill(g, u, 0, [foe.a, foe.b])) {
      u.gcdUntil = g.tick + CAST_WINDUP + 8
      return
    }
    if (closeFoe) attackTarget(g, u, foe, basicAttack)
    if (u.a > 3.6) {
      u.safeTicks = 0
      moveToward(g, u, 2.9, 10, laneSpeed())
      return
    }
    if (foes.some(f => Math.hypot(f.a - u.a, f.b - u.b) <= 5.5)) {
      u.safeTicks = 0
      u.moving = false
      u.to = u.i
      return
    }
    u.moving = false
    u.to = u.i
    u.safeTicks++
    if (u.safeTicks >= 10) {
      u.state = 'recall'
      u.recallAt = g.tick + RECALL_TICKS
      u.recallHp = u.hp
      u.safeTicks = 0
    }
    return
  }

  const ownNearFoe = foe
    ? ownCreeps.filter(c => Math.hypot(c.a - foe.a, c.b - foe.b) <= 4).length
    : 0
  const enemyNear = enemyCreeps.filter(c => Math.hypot(c.a - u.a, c.b - u.b) <= 4).length
  const wantFight = !!foe && safeNow && !foeUnderTower && distFoe <= 4.8 &&
    (ownTowerAdvantage || foeHpFrac <= 0.4 ||
      (hpFrac >= foeHpFrac - 0.12 && ownNearFoe + 1 >= enemyNear))
  const inBasic = target => Math.hypot(target.a - u.a, target.b - u.b) <= BASIC_RANGE && attackRay(g, u, target).clear
  const foeCanBeHit = !!foe && inBasic(foe) && safeNow &&
    (wantFight || ownTowerAdvantage || foeHpFrac < 0.25)
  let basicTarget = null
  if (foe && foeCanBeHit && foe.hp <= basicDamage(u, foe)) basicTarget = foe
  if (!basicTarget) {
    const lastHits = enemyCreeps.filter(c =>
      inBasic(c) && c.hp <= basicDamage(u, c) && safeAt(c.a, c.b))
    if (lastHits.length)
      basicTarget = lastHits.sort((a, b) =>
        a.hp - b.hp || Math.hypot(a.a - u.a, a.b - u.b) - Math.hypot(b.a - u.a, b.b - u.b))[0]
  }
  if (!basicTarget && foeCanBeHit) basicTarget = foe
  if (!basicTarget) {
    const creeps = enemyCreeps.filter(c => inBasic(c) && safeAt(c.a, c.b))
    if (creeps.length) basicTarget = creeps.sort((a, b) => a.hp - b.hp)[0]
  }
  if (!basicTarget) basicTarget = foeTargets.find(t => inBasic(t) && safeAt(t.a, t.b)) ?? null
  if (basicTarget) attackTarget(g, u, basicTarget, basicAttack)

  if (chooseCast(g, u, foe, distFoe, {
    safeNow, wantFight, hpFrac, foeHpFrac, enemyCreeps,
  })) return

  const ownFront = ownCreeps.length ? Math.max(...ownCreeps.map(c => c.a)) : null
  const nearestOwnTower = ownTowers.length ? Math.max(...ownTowers.map(t => t.a)) : null
  let tx = ownFront != null
    ? Math.max(2.2, ownFront - 1.15)
    : Math.max(2.9, (nearestOwnTower ?? 4.7) - 1.8)
  let ty = 10 + u.side * 0.28

  const lastHits = enemyCreeps.filter(c =>
    c.hp <= basicDamage(u, c) && Math.abs(c.a - u.a) <= 5.5 &&
    safeAt(c.a - 1.65, c.b))
  if (!wantFight && lastHits.length) {
    const target = lastHits.sort((a, b) => a.hp - b.hp)[0]
    tx = target.a - 1.65
    ty = target.b
  }

  if (wantFight && foe) {
    const ax = u.a - foe.a, ay = u.b - foe.b
    const length = Math.hypot(ax, ay) || 1
    const stop = BASIC_RANGE - 0.25
    if (distFoe > stop) {
      tx = foe.a + ax / length * stop
      ty = foe.b + ay / length * stop
    } else {
      tx = u.a
      ty = u.b
    }
  } else if (foe && distFoe < 4.8) {
    const ax = u.a - foe.a, ay = u.b - foe.b
    const length = Math.hypot(ax, ay) || 0.1
    tx = foe.a + ax / length * 4.8
    ty = foe.b + ay / length * 2.4
  } else if ((!foe || distFoe > 7) && enemyCreeps.length === 0) {
    const target = foeTargets
      .filter(s => s.a >= u.a - 1)
      .sort((a, b) => Math.hypot(a.a - u.a, a.b - u.b) - Math.hypot(b.a - u.a, b.b - u.b))[0]
    if (target) {
      const sx = target.a - 1.75
      const sy = target.b + u.side * 0.35
      if (safeAt(sx, sy)) {
        tx = sx
        ty = sy
      }
    }
  }

  for (const tower of foeTowers)
    if (!ownCreepInTower(tower))
      tx = Math.min(tx, tower.a - l.towerRange - 0.45)
  tx = clamp(tx, 2.2, 28.4)
  ty = clamp(ty, LANE_TOP, LANE_BOTTOM)
  moveToward(g, u, tx, ty, laneSpeed())
}
