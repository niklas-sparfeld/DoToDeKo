import { grantGreatwoodGold } from './greatwood.js'
import { forestRow } from './forest-layout.js'
import { attackRay, aimPoint, endpoints, exposed, muzzle } from './attack-ray.js'
import { pointOpen, slide, overlapsSite, reachablePoint, directedEdge, walker } from './navigation.js'
import { resolveRaiderProfile } from './movement.js'
import {
  rules, currentWave, waves, waveSize, waveScale, difficultyAttack, heroStats, heroSpeed, heroDamageScale,
  skill, enemy, item, towerStats, structure, range, buffTotal, attackTiming,
} from './config.js'
import { characterDamage, impact, near, absorb, slowFactor, hurtHeroWithTower, applySlow, friendlyHeroes } from './combat.js'
import { x, y, fieldCell, position, sectorStart, sectorEnd, specialAt, boardTiles, boardHeight, activeForestTile, isForestBoard, isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, greatwoodEntryTile } from './world.js'
import { GREATWOOD_MIDPOINT } from './greatwood-map.js'
import { fightLane } from './lane.js'
import { walkRoute, closestGround, clearPath, stepLength, refreshRaiderRoute, towerAt } from './pathing.js'
import { blueprintOrder, ghostBlocked, inBuildRange, preview, placeTower, castSkill, castOutOfRange, attackError, waitingError, dropItemAt, busyEngineerRobots, heroDown, relocatePreview } from './actions.js'
import { halt, clearOrders, revive, distance, clearBuffs, clearStatus } from './units.js'
import { reap } from './rewards.js'
import { stepCamp, stepRifles } from './camp.js'
import { stepRange } from './range.js'
import { stepSoilWorld } from './shovel.js'
import { isTrenchworks } from './world-policy.js'
import { tickTowerSoilLeveling, soilLeveling, commitLevelSite, snapshotGround, restoreGroundSnapshot } from './construction.js'
import { stepRifleSkills } from './rifle-skills.js'
import { winchCrew, flagBattle, captureLight, movePatrols, resolveLight, waveStep } from './light.js'
import { isRookArena, stepRook, spawnRookStream, rookDefeated } from './rook.js'
import { updateExploration, isVisible } from './explore.js'
import { invisibleRoundFor, targetableUnit, waveSpawnType } from './invisible.js'
import {
  updateGreatwoodVision, captureGreatwood, spawnScheduledGreatwood, moveGreatwoodPatrols,
  tickGreatwoodRespawns, greatwoodWaveReady, withdrawGreatwoodPatrols,
  allRingsLost, tickGreatwoodOpening, tickGreatwoodReveal, beginGreatwoodReveal,
  tickGreatwoodSupplies, tickGreatwoodTail, tickGreatwoodSiege, greatwoodPhase,
  greatwoodSiegeState,
} from './greatwood.js'
import {
  tickThreeWatchesClock, finishThreeWatchesCombatTick, threeWatchesVictoryReady,
  completeThreeWatches, fireWatchTower, fireOrdinaryWatchTower, tickRoots, rooted,
} from './three-watches.js'
import {
  tickForkedPathClock, finishForkedPathCombatTick, forkedPathVictoryReady,
  completeForkedPath, fireForkedTower, tickForkedPathEffects,
} from './forked-path.js'
import {
  tickIronwoodClock, finishIronwoodCombatTick, ironwoodVictoryReady,
  completeIronwood, tickIronwoodEffects, fireIronwoodWeapons, tickIronwoodRecipes, cleanupIronwoodProposals,
} from './ironwood.js'
import {
  tickGatheringStormReveal, tickGatheringStormPlan, spawnGatheringStormRelease,
  finishGatheringStormTick,
} from './gathering-storm.js'
import { deriveWatchAuras, isAuraTower } from './watch-trades.js'
import { updateGroundItems, tickItemCooldowns, DROP_RANGE } from './inventory.js'
import { beginWave, onward, saveCheckpoint, buildTime, completeRookArena, extendWest } from './state.js'
import { isAct1, act1TowerActive } from './act1.js'
import { tickPings } from './ping.js'
import { pushNotice } from './notices.js'
import { pickAttackTarget } from './targeting.js'
import { WORKER, isBuilderType, isBlueprintType, engineerRobotLimit } from './builders.js'
import { markBuilderCombat, clearBuilderCombat, tickBuilderHealth } from './builder-health.js'
import { towerSilenced, towerMoving, cancelTowerMove, cancelRushForTower } from './relocate.js'
import { isMaulMatch, stepMaul } from './maul.js'
import { recordBattleDespawn, recordBattleLeak } from './battle-stats.js'

// Both builders approach the nearest reachable tile within construction range.
function buildGoal(g, h, i, previous, stepAside = false) {
  const paths = walkRoute(g)
  const valid = j => (!stepAside || j !== i) && paths[j] >= 0 &&
    distance(i, j, g.width) <= rules.wave.buildRange
  if (previous != null && valid(previous)) return previous
  let best = null, nearest = Infinity
  for (let j = 0; j < paths.length; j++) {
    if (!valid(j)) continue
    const d = Math.hypot(h.a - x(j, g.width), h.b - y(j, g.width))
    if (d < nearest) {
      nearest = d
      best = j
    }
  }
  return best
}

function onBuildSite(g, h, i) {
  return i === h.i || i === h.to || overlapsSite(h, i, g.width)
}

function runOrder(g, h) {
  const order = h.orders[0]
  const { i, kind, type } = order
  let error
  if (kind === 'attack') {
    error = attackError(g, order.id)
    if (!error) h.target = order.id
  } else if (kind === 'follow') {
    h.follow = order.follow
    if (!followTarget(g, h)) {
      h.follow = null
      error = 'Follow target gone'
    }
  } else if (kind === 'cast') {
    const point = [order.a, order.b]
    if (castOutOfRange(h, order.slot, point, order.self, g.width)) {
      const spell = skill(h, order.slot)
      const paths = walkRoute(g)
      if (spell.shape === 'dash') {
        const landing = fieldCell(order.a, order.b, g.width)
        if (landing == null || paths[landing] < 0 || !pointOpen(g, paths, ...point)) error = 'Cannot leap there'
      }
      if (!error) {
        const ground = closestGround(paths, h, order.a, order.b, g)
        if (Math.hypot(ground[0] - order.a, ground[1] - order.b) > spell.range)
          error = 'Out of range'
        else {
          travel(g, h, ground, heroSpeed(h))
          return
        }
      }
    } else error = castSkill(g, h, order.slot, point, order.self)
  } else if (kind === 'drop') {
    const point = [order.a, order.b]
    if (Math.hypot(h.a - point[0], h.b - point[1]) > DROP_RANGE) {
      travel(g, h, point, heroSpeed(h))
      return
    }
    halt(h)
    error = dropItemAt(g, h, order.slot, order.a, order.b)
  } else if (kind === 'move') {
    const paths = walkRoute(g)
    if (paths[i] >= 0 && reachablePoint(g, paths, order.a, order.b)) h.destination = [order.a, order.b]
    else if (order.nearest) h.destination = closestGround(paths, h, order.a, order.b, g)
    else error = 'Route blocked'
  } else if (kind === 'attackMove') {
    h.attackMove = {
      i, a: order.a, b: order.b, nearest: !!order.nearest,
      cursorPriority: order.priority === 'cursor' || !!order.cursorPriority,
    }
    h.destination = [order.a, order.b]
  } else if (kind === 'patrol') {
    h.patrol = { from: [h.a, h.b], to: [order.a, order.b], heading: 'to' }
    h.destination = [order.a, order.b]
  } else if (kind === 'rush') {
    if (h.rush !== order.id) h.rush = order.id
    if (tickRush(g, h)) return
    return
  } else if (order.planned && onBuildSite(g, h, i)) {
    const best = buildGoal(g, h, i, null, true)
    if (best != null) {
      const goal = [x(best, g.width), y(best, g.width)]
      h.destination = goal
      travel(g, h, goal, heroSpeed(h))
      return
    }
    halt(h)
    error = 'No route to build site'
  } else if (inBuildRange(g, h, i)) {
    halt(h)
    const next = preview(g, i, type, h, order)
    if (typeof next === 'string') {
      if (order.planned && waitingError(next)) return
      error = next
    } else {
      const tower = placeTower(g, h, i, type, next, {
        prepaid: order.prepaid === true,
        borrowed: order.borrowed === true,
        spent: order.spent,
      })
      if (order.rush && tower) {
        h.orders.shift()
        h.orders.unshift({ kind: 'rush', id: tower.id })
        h.rush = tower.id
        return
      }
    }
  } else {
    order.goal = buildGoal(g, h, i, order.goal)
    if (order.goal != null) {
      travel(g, h, [x(order.goal, g.width), y(order.goal, g.width)], heroSpeed(h))
      return
    }
    error = 'No route to build site'
  }
  h.orders.shift()
  if (error) {
    halt(h)
    h.skipped = (h.skipped ?? 0) + 1
    h.reason = error
  }
}

function travel(g, u, point, speed) {
  const width = g.width
  let goal = fieldCell(...point, width)
  const destination = point === u.destination
  const paths = walkRoute(g)
  if (paths[u.i] < 0) return halt(u)
  if (goal == null || !(paths[goal] >= 0) || !reachablePoint(g, paths, ...point)) {
    // Approach the nearest reachable ground, e.g. when targeting a structure.
    point = closestGround(paths, u, point[0], point[1], g)
    goal = fieldCell(...point, width)
    if (destination) u.destination = point
  }
  // Follow the furthest visible waypoint when the direct path is blocked.
  if (!clearPath(u, point, paths, g)) {
    const next = walkRoute(g, goal)
    // An off-centre unit may need to return to the tile centre before
    // turning into a corridor or crossing the gap between rune posts.
    point = [x(u.i, width), y(u.i, width)]
    for (let i = next[u.i]; i >= 0; i = next[i]) {
      const waypoint = [x(i, width), y(i, width)]
      if (!clearPath(u, waypoint, paths, g)) break
      point = waypoint
      if (i === goal) break
    }
  }
  const dx = point[0] - u.a,
    dy = point[1] - u.b
  const d = Math.hypot(dx, dy)
  u.facing = Math.atan2(dx, dy)
  u.moving = d > 0
  slide(g, paths, u, d <= speed ? point[0] : u.a + speed * dx / d,
    d <= speed ? point[1] : u.b + speed * dy / d)
  u.i = fieldCell(u.a, u.b, width)
  const ahead = d <= speed ? 0 : Math.min(speed, d - speed) / d
  u.to = fieldCell(u.a + dx * ahead, u.b + dy * ahead, width)
  if (destination && u.a === u.destination[0] && u.b === u.destination[1]) halt(u)
}

function followTarget(g, h) {
  const follow = h.follow
  if (!follow) return null
  if (Number.isInteger(follow.player)) {
    const target = g.party.find(p => p.player === follow.player)
    return target && target !== h && target.active && !target.respawn && target.hp > 0 ? target : null
  }
  if (Number.isInteger(follow.id)) {
    const target = g.allies?.find(u => u.id === follow.id)
    return target && target.hp > 0 ? target : null
  }
  return null
}

function acquireInReach(g, h) {
  const reach = heroStats(h).range
  const candidates = []
  for (const u of g.units) {
    if (!(u.hp > 0) || u.reachedKeep) continue
    if (!targetableUnit(g, u)) continue
    if (attackError(g, u.id)) continue
    const [a, b] = position(u, g.width)
    if (Math.hypot(a - h.a, b - h.b) > reach) continue
    if (!attackRay(g, h, u).clear) continue
    candidates.push({ id: u.id, a, b, ref: u })
  }
  const cursorPriority = !!h.attackMove?.cursorPriority
  const cursor = cursorPriority ? { a: h.attackMove.a, b: h.attackMove.b } : null
  const picked = pickAttackTarget(candidates, { a: h.a, b: h.b }, cursor, cursorPriority)
  const best = picked?.ref ?? null
  if (best) h.target = best.id
  return best
}

function tickRush(g, h) {
  const id = h.rush
  if (!Number.isInteger(id)) {
    delete h.rush
    return false
  }
  const finish = (reason) => {
    delete h.rush
    h.orders = (h.orders ?? []).filter(order => !(order.kind === 'rush' && order.id === id))
    halt(h)
    if (reason) {
      h.reason = reason
      h.skipped = (h.skipped ?? 0) + 1
    }
    return false
  }
  const tower = g.towers.find(t => t.id === id)
  if (!tower) return finish()
  if (h.type !== WORKER || !h.active || h.respawn) return finish()
  if (isAct1(g) && !act1TowerActive(g, tower)) return finish()
  if (towerMoving(g, tower)) return finish('Tower is relocating')
  const order = (h.orders ?? []).find(o => o.kind === 'rush' && o.id === id)
  if (!(tower.building > 0)) {
    delete h.rush
    if (order) h.orders = h.orders.filter(o => o !== order)
    halt(h)
    return false
  }
  // Working suspends movement, attacks, follow and later orders.
  h.hold = false
  h.patrol = null
  h.follow = null
  h.target = null
  h.attackMove = null
  h.windup = null
  if (!inBuildRange(g, h, tower.i)) {
    if (order?.working) return finish('Rush interrupted')
    const goal = buildGoal(g, h, tower.i, order?.goal, false)
    if (goal == null) return finish('No route to build site')
    if (order) order.goal = goal
    h.destination = [x(goal, g.width), y(goal, g.width)]
    travel(g, h, h.destination, heroSpeed(h))
    return true
  }
  halt(h)
  if (order) order.working = true
  h.facing = Math.atan2(x(tower.i, g.width) - h.a, y(tower.i, g.width) - h.b)
  const other = (g.party ?? []).find(p => p !== h && p.active && !p.respawn && p.rush === id && p.player < h.player)
  if (!other && tower.building > 0) tower.building = Math.max(0, tower.building - 1)
  if (tower.building > 0) return true
  delete h.rush
  if (order) h.orders = h.orders.filter(o => o !== order)
  halt(h)
  return false
}

function syncUnitsToRoute(g) {
  const width = g.width
  for (const u of g.units) {
    if (u.task || u.structure || !Number.isInteger(u.i)) continue
    if (towerAt(g, u.i) || !(g.next[u.i] >= 0)) {
      const [na, nb] = closestGround(g.next, { a: u.a, b: u.b }, u.a, u.b, g)
      u.i = fieldCell(na, nb, width)
      const step = g.next[u.i]
      u.to = step >= 0 && !towerAt(g, step) ? step : u.i
      u.p = 0
      continue
    }
    if (u.to == null || u.to === u.i || !(g.next[u.to] >= 0) || towerAt(g, u.to)) {
      const step = g.next[u.i]
      u.to = step >= 0 && !towerAt(g, step) ? step : u.i
      u.p = 0
    }
  }
}

function tickRelocate(g, h, order) {
  const move = g.towerMove
  if (!move || move.id !== order.id || move.player !== h.player) {
    h.orders = (h.orders ?? []).filter(o => o !== order)
    halt(h)
    return false
  }
  const tower = g.towers.find(t => t.id === move.id)
  if (!tower || tower.i !== move.from || h.type !== WORKER || !h.active || h.respawn ||
      (isAct1(g) && !act1TowerActive(g, tower))) {
    cancelTowerMove(g, move.player)
    return false
  }
  h.hold = false
  h.patrol = null
  h.follow = null
  h.target = null
  h.attackMove = null
  h.windup = null
  if (move.stage === 'approach') {
    if (inBuildRange(g, h, tower.i)) {
      move.stage = 'carry'
      halt(h)
      return true
    }
    const goal = buildGoal(g, h, tower.i, order.goal, false)
    if (goal == null) {
      cancelTowerMove(g)
      h.reason = 'No route to build site'
      h.skipped = (h.skipped ?? 0) + 1
      return false
    }
    order.goal = goal
    h.destination = [x(goal, g.width), y(goal, g.width)]
    travel(g, h, h.destination, heroSpeed(h))
    return true
  }
  const dest = move.to
  if (inBuildRange(g, h, dest) && h.i !== dest && !overlapsSite(h, dest, g.width)) {
    halt(h)
    const check = relocatePreview(g, h, tower.id, dest, { arrival: true })
    if (check.error) {
      cancelTowerMove(g)
      h.reason = check.error
      h.skipped = (h.skipped ?? 0) + 1
      return false
    }
    const leveling = soilLeveling(g, dest)
    const oldI = tower.i
    tower.i = dest
    let shallowSnap = null
    if (leveling.mode === 'shallow') {
      shallowSnap = snapshotGround(g)
      const leveled = commitLevelSite(g, dest)
      if (!leveled.changed && !leveled.already) {
        tower.i = oldI
        restoreGroundSnapshot(g, shallowSnap)
        cancelTowerMove(g)
        h.reason = 'No route to build site'
        h.skipped = (h.skipped ?? 0) + 1
        return false
      }
    }
    if (g.phase === 'play') g.combatMoveUsed = true
    tower.rangeBonus = specialAt(g, dest)?.range ?? 0
    tower.building = buildTime(g) + (leveling.mode === 'deep' ? leveling.extraTicks : 0)
    if (leveling.mode === 'deep') tower.levelExtra = leveling.extraTicks
    else delete tower.levelExtra
    tower.epoch = g.epoch
    delete tower.robot
    g.towerMove = null
    h.orders = (h.orders ?? []).filter(o => o !== order)
    halt(h)
    refreshRaiderRoute(g)
    syncUnitsToRoute(g)
    return false
  }
  const goal = buildGoal(g, h, dest, order.goal2, true)
  if (goal == null) {
    cancelTowerMove(g)
    h.reason = 'No route to build site'
    h.skipped = (h.skipped ?? 0) + 1
    return false
  }
  order.goal2 = goal
  h.destination = [x(goal, g.width), y(goal, g.width)]
  travel(g, h, h.destination, heroSpeed(h))
  return true
}

export function walk(g) {
  for (const h of g.party) {
    if (!h.active || h.respawn) continue
    if (isBlueprintType(h.type) && h.blueprintMove) {
      const input = h.blueprintMove
      const speed = heroSpeed(h)
      const { a, b } = h
      slide(g, walkRoute(g), h, a + input.a * speed, b + input.b * speed)
      h.i = h.to = fieldCell(h.a, h.b, g.width)
      h.facing = Math.atan2(input.a, input.b)
      h.moving = h.a !== a || h.b !== b
      if (--input.ticks <= 0) delete h.blueprintMove
      continue
    }
    if (h.rush != null) {
      if (tickRush(g, h)) continue
    }
    const relocateOrder = h.orders?.[0]
    if (relocateOrder?.kind === 'relocate') {
      if (tickRelocate(g, h, relocateOrder)) continue
    }
    if (h.suspendTicks > 0) {
      h.suspendTicks--
      if (h.suspendTicks > 0) {
        h.moving = false
        h.to = h.i
        continue
      }
    }
    // Standing orders have no natural end. Let queued work take over
    // without clearing the queue or its reserved construction sites.
    if (h.orders?.length && (h.hold || h.patrol || h.follow)) {
      h.hold = false
      h.patrol = h.follow = h.windup = null
      halt(h)
    }
    if (h.hold) {
      h.moving = false
      h.to = h.i
      continue
    }
    if (h.follow) {
      const target = followTarget(g, h)
      if (!target) {
        h.follow = null
        halt(h)
        continue
      }
      const point = position(target, g.width)
      const d = Math.hypot(point[0] - h.a, point[1] - h.b)
      const spacing = target.structure ? 1.6 : 1.05
      if (d <= spacing) {
        h.moving = false
        h.to = h.i
        h.destination = null
        h.target = null
        if (target.i != null) h.facing = Math.atan2(point[0] - h.a, point[1] - h.b)
        continue
      }
      h.destination = [point[0], point[1]]
      travel(g, h, h.destination, heroSpeed(h))
      continue
    }
    if (h.target != null) {
      const target = g.units.find((u) => u.id === h.target && u.hp > 0)
      if (!target) {
        h.target = null
        if (!h.attackMove && !h.patrol) {
          halt(h)
          continue
        }
      } else {
        if (near(target, h.a, h.b, heroStats(h).range, g.width)) {
          const [a, b] = position(target, g.width)
          h.facing = Math.atan2(a - h.a, b - h.b)
          h.moving = false
          h.to = h.i
          continue
        }
        travel(g, h, position(target, g.width), heroSpeed(h))
        continue
      }
    }
    if ((h.attackMove || h.patrol) && acquireInReach(g, h)) continue
    if (h.attackMove) {
      if (!h.destination) {
        h.attackMove = null
        halt(h)
        continue
      }
      travel(g, h, h.destination, heroSpeed(h))
      if (!h.destination) {
        h.attackMove = null
        halt(h)
      }
      continue
    }
    if (h.patrol) {
      if (!h.destination) {
        const heading = h.patrol.heading === 'to' ? 'back' : 'to'
        const point = heading === 'to' ? h.patrol.to : h.patrol.from
        h.patrol.heading = heading
        h.destination = [point[0], point[1]]
      }
      travel(g, h, h.destination, heroSpeed(h))
      continue
    }
    if (h.destination) travel(g, h, h.destination, heroSpeed(h))
    else if (h.orders?.length) runOrder(g, h)
    else if (isBlueprintType(h.type)) approachBlueprint(g, h)
  }
}

function hitHero(g, h, u) {
  if (!h.active || h.respawn || !(h.hp > 0)) return
  const amount = bite(u, h, heroStats(h), heroDamageScale())
  const dealt = absorb(h, amount)
  h.hp = Math.max(0, h.hp - dealt)
  if (amount > 0) markBuilderCombat(h)
  if (!h.hp) heroDown(g, h)
}

function hitTower(g, u, tower) {
  if (isAct1(g) && !act1TowerActive(g, tower)) return null
  if (!(Number.isFinite(tower.max) && tower.max > 0)) tower.max = rules.wave.towerHealth
  if (!Number.isFinite(tower.hp)) tower.hp = tower.max
  if (!(tower.hp > 0)) return null
  const attack = u.attack ?? enemy(u).attack
  const damage = Math.max(1, Math.round(attack * rules.wave.breachTowerMultiplier))
  tower.hp = Math.max(0, tower.hp - damage)
  g.shots.push({
    from: [x(u.i, g.width), y(u.i, g.width)],
    target: [x(tower.i, g.width), y(tower.i, g.width)],
    targetHeight: 0.9,
    color: '#ffb36b',
    life: 4,
    siege: true,
  })
  return !tower.hp
}

function bite(u, actor, base, scale = 1) {
  return Math.max(1, Math.round(((u.attack ?? enemy(u).attack) * (100 - base.armor - item(actor).armor) * scale) / 100))
}

// Find the nearest living character in reach. Marchers keep walking past
// defenders; only stationary crews turn to face their target.
function engage(g, u) {
  const firing = g.depth === 6 && winchCrew(u) && !u.warded
  if (u.task && !firing || g.light && u.type === 'runner') return
  const reach = firing ? 5 : 1.25
  const [a, b] = position(u, g.width)
  let target = null, best = Infinity
  for (const h of g.party) {
    if (!h.active || h.respawn || h.hp <= 0) continue
    const d = Math.hypot(h.a - a, h.b - b)
    if (d <= reach && d < best && attackRay(g, u, h).clear) {
      target = h
      best = d
    }
  }
  if (target && u.task) {
    u.facing = Math.atan2(target.a - a, target.b - b)
    u.moving = false
  }
  return target
}

function fight(g, h, down = h.respawn > 0) {
  h.cool = h.cool.map((n) => Math.max(0, n - 1))
  if (down) {
    if (isGreatwood(g)) return
    if (h.respawn > 0 && !--h.respawn) revive(g, h)
    return
  }
  if (h.respawn || !h.active) return
  if (h.suspendTicks > 0 || h.rush != null || h.orders?.[0]?.kind === 'relocate') return
  const [a, b] = position(h, g.width)
  let target
  if (h.hold) {
    target = acquireInReach(g, h)
    if (!target) h.target = null
  } else {
    for (const u of g.units) {
      if (u.hp <= 0) continue
      const [px, py] = position(u, g.width)
      const d = Math.hypot(px - a, py - b)
      if (isForestBoard(g) && !isVisible(g, u.i)) continue
      if (!targetableUnit(g, u)) continue
      if (h.target != null && u.id === h.target && d <= heroStats(h).range) target = u
    }
  }
  let released = false
  if (h.windup) {
    const wound = h.windup
    const woundTarget = g.units.find((u) => u.id === wound.target && u.hp > 0)
    if (!woundTarget || h.target !== wound.target) {
      h.windup = null
    } else if (g.tick >= wound.at) {
      if (!near(woundTarget, h.a, h.b, heroStats(h).range, g.width)) return
      // Suspension or a chase can postpone release beyond the ready tick.
      // Shift recovery by the same delay instead of banking another attack.
      h.ready += g.tick - wound.at
      h.windup = null
      released = true
      const stats = heroStats(h)
      const source = (h.boostTicks ?? 0) > 0 && h.boost ? { ...stats, attack: stats.attack + h.boost } : stats
      const ray = attackRay(g, h, woundTarget)
      if (ray.clear) characterDamage(g, h, woundTarget, source, item(h))
      g.shots.push({ ...endpoints(ray), color: stats.color, life: 4 })
    } else return
  }
  if (!released && target && g.tick >= h.ready && !h.windup) {
    const timing = attackTiming(h, g)
    h.ready = g.tick + timing.delay
    h.windup = { target: target.id, at: g.tick + timing.windup, started: g.tick }
  }
}

// Explicit movement takes precedence. Don't store an automatic walk as a
// destination: removing a ghost must immediately cancel its approach.
function approachBlueprint(g, h) {
  const jobs = g.blueprintJobs.filter(job => job.player === h.player).sort(blueprintOrder)
  // Stay for work we can start now. Bypass blocked sites while others are ready.
  const job = jobs.find(job => !ghostBlocked(g, job)) ?? jobs[0]
  if (!job) return halt(h)
  const aside = onBuildSite(g, h, job.i)
  if (!aside && inBuildRange(g, h, job.i)) return halt(h)
  const goal = buildGoal(g, h, job.i, job.goal, aside)
  if (goal == null) {
    g.blueprintJobs.splice(g.blueprintJobs.indexOf(job), 1)
    h.reason = 'No route to build site'
    h.skipped = (h.skipped ?? 0) + 1
    return halt(h)
  }
  job.goal = goal
  travel(g, h, [x(goal, g.width), y(goal, g.width)], heroSpeed(h))
}

// Each Engineer's robots start funded, clear sites within their owner's reach,
// one robot per active construction site. Remaining ghosts stay cancelable.
export function dispatchBlueprintJobs(g) {
  const jobs = g.blueprintJobs
  if (!Array.isArray(jobs) || !jobs.length) return
  for (const job of [...jobs].sort(blueprintOrder)) {
    const index = jobs.indexOf(job)
    if (index < 0) continue
    const owner = g.party.find(p => p.player === job.player && isBlueprintType(p.type) &&
      p.active && !p.respawn)
    if (!owner) {
      jobs.splice(index, 1)
      continue
    }
    const tower = g.towers.find(t => t.i === job.i)
    if (tower) {
      jobs.splice(index, 1)
      if (tower.type !== job.type) {
        owner.reason = tower.fixed ? 'Fixed device' : 'Occupied tile'
        owner.skipped = (owner.skipped ?? 0) + 1
      }
      continue
    }
    if (!inBuildRange(g, owner, job.i)) continue
    if (busyEngineerRobots(g, owner.player) >= engineerRobotLimit(g)) continue
    const next = preview(g, job.i, job.type, owner, job)
    if (typeof next === 'string') {
      if (waitingError(next)) continue
      jobs.splice(index, 1)
      owner.reason = next
      owner.skipped = (owner.skipped ?? 0) + 1
      continue
    }
    jobs.splice(index, 1)
    placeTower(g, owner, job.i, job.type, next, { robot: true })
  }
}

function tickTimers(g) {
  for (const h of g.party) {
    if (!h.active || h.respawn) continue
    if (h.shieldTicks > 0 && --h.shieldTicks <= 0) h.shield = h.shieldTicks = 0
    if (h.boostTicks > 0 && --h.boostTicks <= 0) h.boost = h.boostTicks = 0
    if (h.hasteTicks > 0 && --h.hasteTicks <= 0) h.haste = h.hasteTicks = 0
    if (h.slowTicks > 0 && --h.slowTicks <= 0) h.slow = 0
    if (h.vulnTicks > 0 && --h.vulnTicks <= 0) h.vuln = 0
  }
  tickItemCooldowns(g)
  tickRoots(g)
  for (const side of [g.units, g.allies])
    for (const u of side) {
      if (u.stun > 0) u.stun--
      if (u.slowTicks > 0 && --u.slowTicks <= 0) u.slowTicks = u.slow = 0
      if (u.vulnTicks > 0 && --u.vulnTicks <= 0) u.vulnTicks = u.vuln = 0
    }
}

export function step(g) {
  if (g.paused || g.phase === 'lost') return
  if (g.standalone && g.cleared) return
  if (g.battleStats) g.battleStats.activeTicks++
  if (isMaulMatch(g)) return stepMaul(g)
  if (finishDefeatedRook(g, true)) return
  if (extendWest(g)) return
  tickPings(g)
  if (g.range) return stepRange(g)
  if (g.camp) return stepCamp(g)
  const gatheringStormPlay = isGatheringStorm(g)
  if (gatheringStormPlay && g.gatheringStorm?.phase === 'reveal') {
    tickGatheringStormReveal(g)
    return
  }
  tickBuilderHealth(g)
  const threeWatchesPlay = isThreeWatches(g)
  const forkedPathPlay = isForkedPath(g)
  const ironwoodPlay = isIronwood(g)
  const watchPlay = threeWatchesPlay || forkedPathPlay || ironwoodPlay || gatheringStormPlay
  tickThreeWatchesOpenClock(g, threeWatchesPlay, forkedPathPlay, ironwoodPlay)
  for (const t of g.towers) if (t.building) t.building--
  tickTowerSoilLeveling(g)
  walk(g)
  dispatchBlueprintJobs(g)
  if (g.light && g.phase === 'play') movePatrols(g, travel)
  if (isGreatwood(g) && g.phase === 'play') moveGreatwoodPatrols(g)
  if (flagBattle(g) || isGreatwood(g) || isTrenchworks(g)) stepRifles(g)
  updateExploration(g)
  updateGroundItems(g)
  if (stepApproach(g, threeWatchesPlay)) return
  if (g.phase === 'plan') {
    if (isTrenchworks(g)) {
      stepRifleSkills(g)
      stepSoilWorld(g)
    }
    return tickPlanPhase(g)
  }
  const greatwoodPlay = isGreatwood(g)
  g.shots = g.shots.filter((s) => --s.life > 0)
  if (g.area === 'ruins') return stepRuins(g)
  const wave = currentWave(g)
  const start = sectorStart(g), end = sectorEnd(g)
  spawnWave(g, wave, start, watchPlay)
  if (gatheringStormPlay) spawnGatheringStormRelease(g)
  if (forkedPathPlay) tickForkedPathEffects(g)
  if (ironwoodPlay || gatheringStormPlay) tickIronwoodEffects(g)
  moveRaiders(g, end, watchPlay)
  resolveBreaches(g)
  if (flagBattle(g) || isGreatwood(g) || isTrenchworks(g)) stepRifleSkills(g)
  if (isTrenchworks(g)) stepSoilWorld(g)
  fireTowers(g)
  if (isGreatwood(g)) fireGreatwoodSiege(g)
  const down = new Set(g.party.filter((h) => h.respawn))
  const broken = raiderAttacks(g, watchPlay)
  destroyBrokenTowers(g, broken)
  if (!watchPlay) for (const h of g.party) fight(g, h, down.has(h))
  if (finishDefeatedRook(g)) return
  reap(g)
  tickTimers(g)
  if (finishDefeatedRook(g)) return
  if (stepLight(g)) return
  if (stepRookEncounter(g)) return
  if (isGreatwood(g) && stepGreatwoodEnd(g, greatwoodPlay, broken)) return
  g.tick++
  if (finishDefeatedRook(g, true)) return
  stepThreeWatchesCombatEnd(g, watchPlay, forkedPathPlay, ironwoodPlay, gatheringStormPlay)
  concludeTick(g, watchPlay, greatwoodPlay, forkedPathPlay, ironwoodPlay, gatheringStormPlay)
}

function tickThreeWatchesOpenClock(g, threeWatchesPlay, forkedPathPlay = false, ironwoodPlay = false) {
  if (g.phase !== 'play') return
  if (threeWatchesPlay) {
    const advanced = tickThreeWatchesClock(g)
    if (advanced) saveCheckpoint(g)
  } else if (forkedPathPlay) {
    const advanced = tickForkedPathClock(g)
    if (advanced) saveCheckpoint(g)
  } else if (ironwoodPlay) {
    const advanced = tickIronwoodClock(g)
    if (advanced) saveCheckpoint(g)
  }
}

// Companions may scout ahead, but only a player starts the encounter.
function stepApproach(g, threeWatchesPlay) {
  if (!g.continuation?.approach) return false
  const arrived = g.party.some(h => h.active && !h.respawn && !g.seats?.bots?.includes(h.player) &&
    (threeWatchesPlay ? activeForestTile(g, h.i) : Math.hypot(h.a - x(greatwoodEntryTile(g, GREATWOOD_MIDPOINT), g.width), h.b - forestRow(g, GREATWOOD_MIDPOINT.b)) <= 8))
  if (!arrived) return true
  delete g.continuation.approach
  if (threeWatchesPlay) saveCheckpoint(g)
  else beginWave(g)
  return true
}

function tickPlanPhase(g) {
  if (isGreatwood(g)) return tickGreatwoodPlan(g)
  if (isThreeWatches(g)) return tickThreeWatchesPlan(g)
  if (isForkedPath(g)) return tickForkedPathPlan(g)
  if (isIronwood(g)) return tickIronwoodPlan(g)
  if (isGatheringStorm(g)) return tickGatheringStormPlanTick(g)
  for (const h of g.party) if (h.respawn > 0 && !--h.respawn) revive(g, h)
  if (g.light) return captureLight(g)
  if (g.countdown > 0) g.countdown--
  if (!g.countdown) beginWave(g)
}

function tickGreatwoodPlan(g) {
  let changed = tickGreatwoodRespawns(g)
  if (tickGreatwoodReveal(g)) {
    if (g.greatwood.revealDone && !g.greatwood.windowTicks) beginWave(g)
    return
  }
  const gw = g.greatwood
  if (gw.phase === 'field' && gw.windowTicks > 0) {
    g.countdown = --gw.windowTicks
    if (!gw.windowTicks) {
      beginWave(g)
      return
    }
  }
  if (changed) updateGreatwoodVision(g)
}

function tickThreeWatchesPlan(g) {
  if (g.threeWatches?.secured) return
  if (g.countdown > 0) g.countdown--
  if (!g.countdown) beginWave(g)
}

function tickForkedPathPlan(g) {
  if (g.forkedPath?.secured) return
  if (g.countdown > 0) g.countdown--
  if (!g.countdown) beginWave(g)
}

function tickIronwoodPlan(g) {
  if (g.ironwood?.secured) return
  cleanupIronwoodProposals(g)
  tickIronwoodRecipes(g)
  if (g.countdown > 0) g.countdown--
  if (!g.countdown) beginWave(g)
}

function tickGatheringStormPlanTick(g) {
  const committed = tickGatheringStormPlan(g)
  if (committed) saveCheckpoint(g)
}

function stepRuins(g) {
  if (!g.cleared) {
    fireTowers(g)
    for (const h of g.party) fight(g, h)
    if (g.light) captureLight(g)
    if (g.phase === 'lost') return
    fightLane(g)
    if (flagBattle(g)) stepRifleSkills(g)
    tickTimers(g)
  }
  const sector = Number.isInteger(g.frontier) ? g.frontier : 1
  if (g.phase === 'lost' || !g.allies.some(u => u.structure === 'Nexus' && u.sector === sector))
    g.phase = 'lost'
  else if (g.cleared) {
    // Isolated campaign ruins finish in place; Endless practice rematches its world.
    if (g.standalone && g.mode === 'journey') completeStandalone(g)
    else onward(g)
  }
}

function spawnWave(g, wave, start, threeWatchesPlay) {
  if (isGreatwood(g)) {
    spawnScheduledGreatwood(g)
  } else if (isRookArena(g)) {
    spawnRookStream(g)
  } else if (!threeWatchesPlay && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) {
    const gap = g.light && g.depth === 7 && waveStep(g) === 3 && g.spawned >= 9 ? 80 : 0
    const elapsed = g.tick - g.waveStart - gap
    if (g.spawned < waveSize(g) && (!gap || elapsed >= 9 * wave.interval) && elapsed % wave.interval === 0) {
      const baseType = wave.pattern[g.spawned % wave.pattern.length]
      const standardDefense = !g.light && g.area !== 'ruins' && !g.camp && !g.branch
      const type = standardDefense
        ? waveSpawnType(invisibleRoundFor(g), g.spawned, baseType)
        : baseType
      const stats = rules.wave.enemies[type]
      const scaling = waveScale(g, wave)
      const hp = stats.hp + Math.floor(g.spawned / wave.pattern.length) * wave.growth
      const max = Math.max(1, Math.round(hp * scaling.healthScale * (g.light && g.depth === 6 ? 0.5 : 1)))
      const attack = Math.max(1, Math.round(stats.attack * scaling.areaScale * difficultyAttack(g)))
      const step = g.next[start] >= 0 ? g.next[start] : start
      const unit = { id: g.light ? ++g.serial : g.tick, type, i: start, to: step, p: 0, hp: max, max, attack }
      g.units.push(unit)
      g.spawned++
    }
  }
}

function moveRaiders(g, end, threeWatchesPlay) {
  const profile = resolveRaiderProfile(g)
  const edgeCache = new Map()
  const edgeCost = (from, to) => {
    if (!profile || from === to) return 0
    const key = from + '>' + to
    if (edgeCache.has(key)) return edgeCache.get(key)
    const value = directedEdge(g, from, to, profile, { body: walker })
    const result = value === null ? null : value / 1000
    edgeCache.set(key, result)
    return result
  }
  for (const u of g.units) {
    if (u.task || u.structure || !(u.hp > 0)) continue
    if (u.stun > 0) {
      u.moving = false
      continue
    }
    const paused = (u.pause ?? 0) > 0
    if (paused) u.pause--
    if (paused || (threeWatchesPlay && rooted(u))) {
      u.moving = false
      continue
    }
    if (towerAt(g, u.to)) {
      u.to = u.i
      u.p = 0
    }
    if (u.to === u.i && towerAt(g, g.next[u.i])) {
      const tower = towerAt(g, g.next[u.i])
      u.moving = false
      u.facing = Math.atan2(x(tower.i, g.width) - x(u.i, g.width), y(tower.i, g.width) - y(u.i, g.width))
      continue
    }
    const length = stepLength(u.i, u.to, g.width)
    const extra = edgeCost(u.i, u.to)
    if (extra === null) {
      u.to = u.i
      u.p = 0
      continue
    }
    const span = length + extra
    const travel = enemy(u).speed * (specialAt(g, u.i)?.speed ?? 1) * slowFactor(u)
    u.p += travel / Math.max(1e-6, span)
    if (u.p >= 1) {
      const remaining = (u.p - 1) * span
      // Glide through shallow bends. Keep the maze delay for sharp turns.
      const next = g.next[u.to]
      const dx = x(u.to, g.width) - x(u.i, g.width)
      const dy = y(u.to, g.width) - y(u.i, g.width)
      const stop = !(next >= 0) || !!towerAt(g, next)
      if (!stop && dx * (x(next, g.width) - x(u.to, g.width)) + dy * (y(next, g.width) - y(u.to, g.width)) <= 0)
        u.pause = rules.wave.turnPause
      u.i = u.to
      if (stop) {
        u.to = u.i
        u.p = 0
      } else {
        u.to = next
        const nextExtra = edgeCost(u.i, u.to)
        u.p = nextExtra === null ? 0 : remaining / Math.max(1e-6, stepLength(u.i, u.to, g.width) + nextExtra)
      }
    }
    if (u.i === end) u.reachedKeep = true
    else {
      const step = u.to !== u.i ? u.to : g.next[u.i] >= 0 ? g.next[u.i] : u.to
      u.facing = Math.atan2(x(step, g.width) - x(u.i, g.width), y(step, g.width) - y(u.i, g.width))
      u.moving = !(u.to === u.i && towerAt(g, g.next[u.i]))
    }
  }
}

function resolveBreaches(g) {
  g.units = g.units.filter((u) => {
    if (!u.reachedKeep) return true
    if (!(u.hp > 0)) return true
    // A breach costs a heart on arrival, independent of sight or cover.
    const loss = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
      ? Math.max(1, u.leak ?? enemy(u)?.leak ?? (u.type === 'ox' ? 4 : 1))
      : 1
    recordBattleLeak(g)
    if (isGatheringStorm(g) && (u.boss || enemy(u)?.boss)) g.hp = 0
    else g.hp = Math.max(0, g.hp - loss)
    for (const h of g.party) if (h.target === u.id) {
      h.target = null
      if (!h.attackMove && !h.patrol) halt(h)
    }
    return false
  })
}

function raiderAttacks(g, threeWatchesPlay) {
  const broken = []
  if (threeWatchesPlay) return broken
  for (const u of g.units) {
    if (u.hp <= 0 || u.structure) continue
    const target = engage(g, u)
    // A marcher bites once per pass through a defender's reach, then keeps
    // walking. Reset as soon as nobody is in reach so a later pass can bite.
    if (!u.task) {
      if (!target) u.struck = false
    }
    if (u.bite > g.tick || u.stun > 0) continue
    if (target && (u.task || !u.struck)) {
      if (!u.task) u.struck = true
      u.bite = g.tick + 20
      if (winchCrew(u)) g.shots.push({ ...endpoints(attackRay(g, u, target)), color: '#ff6038', life: 5 })
      hitHero(g, target, u)
      continue
    }
    if (u.to !== u.i) continue
    const tower = towerAt(g, g.next[u.i])
    if (!tower || isAct1(g) && !act1TowerActive(g, tower)) continue
    const broke = hitTower(g, u, tower)
    if (broke === null) continue
    u.bite = g.tick + 20
    if (broke) broken.push(tower)
  }
  return broken
}

function destroyBrokenTowers(g, broken) {
  if (!broken.length) return
  const gone = new Set(broken)
  for (const t of broken) {
    if (g.towerMove?.id === t.id) cancelTowerMove(g)
    cancelRushForTower(g, t.id)
  }
  g.towers = g.towers.filter(t => !gone.has(t))
  for (const t of broken)
    pushNotice(g, {
      kind: 'structure', team: 0, structure: rules.towers[t.type]?.name ?? 'Tower',
      code: 'structureDestroyed',
      params: { team: 0, structureId: rules.towers[t.type]?.id ?? null },
    })
  refreshRaiderRoute(g)
}

function finishDefeatedRook(g, requirePlay = false) {
  if (!isRookArena(g) || (requirePlay && g.phase !== 'play') || !rookDefeated(g)) return false
  completeRookArena(g)
  return true
}

function stepLight(g) {
  if (!g.light) return false
  captureLight(g)
  if (g.phase === 'lost') return true
  resolveLight(g)
  return false
}

function stepRookEncounter(g) {
  if (!isRookArena(g)) return false
  stepRook(g)
  return finishDefeatedRook(g)
}

function stepGreatwoodEnd(g, greatwoodPlay, broken) {
  captureGreatwood(g)
  const gw = g.greatwood
  tickGreatwoodOpening(g)
  tickGreatwoodSupplies(g)
  tickGreatwoodTail(g)
  const revived = tickGreatwoodRespawns(g)
  if (revived || broken.length) updateGreatwoodVision(g)
  if (g.hp <= 0 || (greatwoodPhase(g) === 'opening' && allRingsLost(g))) {
    g.phase = 'lost'
    if (greatwoodPlay) g.greatwood.worldPlayTicks++
    return true
  }
  const siege = tickGreatwoodSiege(g)
  if (siege?.victory && g.hp > 0) {
    completeGreatwoodSiege(g)
    if (greatwoodPlay) g.greatwood.worldPlayTicks++
    g.tick++
    saveCheckpoint(g)
    return true
  }
  if (gw.phase === 'opening') {
    if (gw.openingReinforcing) {
      if (gw.holdBanked) {
        beginGreatwoodReveal(g)
        if (greatwoodPlay) g.greatwood.worldPlayTicks++
        g.tick++
        return true
      }
    } else if (greatwoodWaveReady(g)) {
      if (g.wave === 0) {
        advanceGreatwoodColumn(g)
        return true
      }
      if (g.wave === 1) {
        if (gw.holdBanked) {
          beginGreatwoodReveal(g)
          if (greatwoodPlay) g.greatwood.worldPlayTicks++
          g.tick++
          return true
        }
        // Both opening packs are spent without a banked hold: keep the
        // clearing fight live with small, reward-free reinforcement packs.
        gw.openingReinforcing = true
        gw.reinforcementAt = g.tick + (gw.tuning?.reinforcementInterval ?? 300)
      }
    }
  } else if (gw.phase === 'field' && greatwoodWaveReady(g)) {
    advanceGreatwoodColumn(g)
    return true
  }
  return false
}

function stepThreeWatchesCombatEnd(g, watchPlay, forkedPathPlay = false, ironwoodPlay = false, gatheringStormPlay = false) {
  if (!watchPlay || !(g.hp > 0)) return
  if (gatheringStormPlay) {
    const advanced = finishGatheringStormTick(g)
    if (advanced) saveCheckpoint(g)
    return
  }
  if (forkedPathPlay) {
    finishForkedPathCombatTick(g)
    if (g.phase !== 'play') return
    const advanced = tickForkedPathClock(g)
    if (advanced) saveCheckpoint(g)
    return
  }
  if (ironwoodPlay) {
    finishIronwoodCombatTick(g)
    if (g.phase !== 'play') return
    const advanced = tickIronwoodClock(g)
    if (advanced) saveCheckpoint(g)
    return
  }
  finishThreeWatchesCombatTick(g)
  if (g.phase !== 'play') return
  const advanced = tickThreeWatchesClock(g)
  if (advanced) saveCheckpoint(g)
}

function concludeTick(g, threeWatchesPlay, greatwoodPlay, forkedPathPlay = false, ironwoodPlay = false, gatheringStormPlay = false) {
  if (g.hp <= 0) g.phase = 'lost'
  else if (gatheringStormPlay) {
    // The Storm owns its round resolution and no generic wave loop.
  } else if (threeWatchesPlay && threeWatchesVictoryReady(g)) {
    completeThreeWatches(g)
    saveCheckpoint(g)
    return
  } else if (forkedPathPlay && forkedPathVictoryReady(g)) {
    completeForkedPath(g)
    saveCheckpoint(g)
    return
  } else if (ironwoodPlay && ironwoodVictoryReady(g)) {
    completeIronwood(g)
    saveCheckpoint(g)
    return
  } else if (!isForestBoard(g) && !isRookArena(g) &&
      g.spawned === waveSize(g) && !g.units.length) {
    if (g.light && g.depth === 9 && !g.light.open) return
    if (g.mode === 'journey' && g.wave + 1 === waves(g).length) {
      if (g.standalone) completeStandalone(g)
      else onward(g)
    } else prepareNextWave(g)
  }
  if (greatwoodPlay) g.greatwood.worldPlayTicks++
}

// Independent campaign sectors finish in place instead of expanding into the
// next Journey land. Keep the final board frozen until the result transitions.
function completeStandalone(g) {
  for (const u of g.units) if (u.hp > 0 && !u.structure) recordBattleDespawn(g)
  cancelTowerMove(g)
  cancelRushForTower(g, null)
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.wave = waves(g).length
  g.spawned = 0
  g.units = []
  g.shots = []
  g.blueprintJobs = []
  g.blueprintRequests = []
  g.pings = []
  for (const h of g.party ?? []) {
    clearOrders(h)
    h.ready = g.tick
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuffs(h)
  }
}

// Columns overlap. Keep the current fight, orders, cooldowns and construction
// intact, including across the three short construction breaks.
function advanceGreatwoodColumn(g) {
  const gw = g.greatwood
  withdrawGreatwoodPatrols(g)
  gw.worldPlayTicks++
  g.tick++
  g.wave++
  if (g.wave === 6) grantGreatwoodGold(g, gw.tuning.regroupGold)
  g.spawned = 0
  if (gw.tuning.windows.includes(g.wave) && gw.tuning.windowTicks > 0) {
    gw.windowWave = g.wave
    g.countdown = gw.windowTicks = gw.tuning.windowTicks
    g.phase = 'plan'
    if (g.wave === gw.tuning.siegeWave - 1 && g.party.every(h => isBuilderType(h.type)))
      pushNotice(g, { kind: 'breach', text: 'Switch a Builder to a field role before the siege', code: 'switchBuilder' })
    return
  }
  beginWave(g)
}

function completeGreatwoodSiege(g) {
  const gw = g.greatwood
  gw.secured = true
  gw.completed = true
  if (gw.siege) gw.siege.active = false
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  gw.schedule = []
  if (gw.windowTicks) gw.windowTicks = 0
  for (const h of g.party) {
    clearOrders(h)
    h.ready = g.tick
    h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', text: 'The Nexus falls · The Greatwood is secured', code: 'greatwoodNexus' })
}

function fireGreatwoodSiege(g) {
  const state = greatwoodSiegeState(g)
  if (!state?.active) return
  for (const tower of state.towers) {
    if (!(tower.hp > 0) || tower.ready > g.tick) continue
    let target = null, best = Infinity
    for (const h of g.party ?? []) {
      if (!h.active || h.respawn || !(h.hp > 0)) continue
      const d = Math.hypot(h.a - tower.a, h.b - tower.b)
      if (d > tower.range || d >= best) continue
      const ray = attackRay(g, tower, h)
      if (!ray.clear) continue
      target = h
      best = d
    }
    if (!target) continue
    tower.ready = g.tick + (tower.delay ?? 24)
    const ray = attackRay(g, tower, target)
    hurtHeroByTower(g, target, { attack: tower.attack, magic: 0 })
    g.shots.push({ ...endpoints(ray), color: '#ff596c', life: 4 })
  }
}

function prepareNextWave(g) {
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
  g.phase = 'plan'
  g.countdown = isGreatwood(g) ? 0 : g.light ? 0 : rules.wave.countdown
  g.wave++
  if (g.light && g.wave % Math.max(1, waves(g).length) === 0) {
    if (g.light.location === 'lamp') g.light.lighter = 28
  }
  if (g.light?.location === 'lamp') {
    g.light.open = false
    g.light.lift = g.light.braced = g.light.slips = 0
  }
  g.epoch++
  g.spawned = 0
  g.shots = []
  g.blueprintJobs = []
  for (const tower of g.towers) {
    tower.ready = g.tick
    delete tower.focusId
  }
  for (const h of g.party) {
    clearOrders(h)
    if (isGreatwood(g) && h.respawn > 0) {
      // Outstanding death timers carry into planning and the next wave.
      h.ready = g.tick
      h.cool.fill(0)
      if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
      continue
    }
    h.respawn = 0
    h.ready = g.tick
    h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.hp) revive(g, h)
    h.hp = heroStats(h).hp
    clearBuffs(h)
  }
  for (const u of g.allies) clearStatus(u)
}

function segmentHit(px, py, from, to, radius) {
  const dx = to.a - from.a, dy = to.b - from.b
  const length = dx * dx + dy * dy
  const t = length > 0 ? Math.max(0, Math.min(1, ((px - from.a) * dx + (py - from.b) * dy) / length)) : 0
  return Math.hypot(px - (from.a + dx * t), py - (from.b + dy * t)) <= radius
}

function hurtHeroByTower(g, h, stats) {
  if (!h.active || h.respawn || !(h.hp > 0)) return
  const dealt = hurtHeroWithTower(h, stats)
  if (dealt > 0) markBuilderCombat(h)
  applySlow(h, stats)
  if (!h.hp) heroDown(g, h)
}

// Friendly fire: tower shots still target enemies, but a friendly hero caught
// on the firing line or in an Ember/Frost blast takes the same tower damage.
function towerFriendlyFire(g, target, stats, ray) {
  const origin = stats.radius ? aimPoint(g, target) : null
  for (const h of friendlyHeroes(g)) {
    const caught = (stats.radius && exposed(g, origin, h, stats.radius)) ||
      segmentHit(...position(h, g.width), ray.from, ray.end, 0.35)
    if (caught) hurtHeroByTower(g, h, stats)
  }
}

function fireTowers(g) {
  // Tower positions and construction stay fixed throughout this firing pass.
  const fork = isForkedPath(g)
  const ironwood = isIronwood(g)
  const gatheringStorm = isGatheringStorm(g)
  const recipeWorld = ironwood || gatheringStorm
  const watch = isThreeWatches(g) || fork || ironwood || gatheringStorm
  if (recipeWorld) fireIronwoodWeapons(g)
  const bonuses = watch ? deriveWatchAuras(g) : null
  for (const t of g.towers) {
    if (isAct1(g) && !act1TowerActive(g, t)) continue
    if (recipeWorld && (t.weapon != null || t.borrowed)) continue
    // Expire stale marks even while a tower is building or cooling down.
    if (t.focusId != null) {
      const marked = g.units.find(u => u.id === t.focusId && u.hp > 0 && !u.reachedKeep && !u.structure)
      if (!marked) delete t.focusId
    }
    if (t.building || t.ready > g.tick || towerSilenced(g, t)) continue
    if (rules.towers[t.type]?.detect) continue
    if (bonuses) {
      if (isAuraTower(t.type)) continue
      const bonus = bonuses.get(t.id ?? t.i) ?? null
      if (fork || recipeWorld) {
        fireForkedTower(g, t, impact, bonus)
        continue
      }
      const typeId = rules.towers[t.type]?.id
      if (typeId === 'briar-patch' || typeId === 'skipping-bow' || typeId === 'thunder-bell')
        fireWatchTower(g, t, bonus)
      else fireOrdinaryWatchTower(g, t, impact, bonus)
      continue
    }
    const tx = x(t.i, g.width), ty = y(t.i, g.width)
    const origin = muzzle(g, t)
    let ray
    const eligible = u => u.task !== 'officer' && !u.warded && !u.locked &&
      !u.structure && !u.arenaBoss && !(isRookArena(g) && u.task === 'bearer') &&
      u.hp > (enemy(u).heroFinish ? 1 : 0) && targetableUnit(g, u) &&
      (!isForestBoard(g) || isVisible(g, u.i)) &&
      near(u, tx, ty, range(t, g), g.width) &&
      (ray = attackRay(g, t, u, origin)).clear
    let u = null
    if (t.focusId != null) {
      const marked = g.units.find(candidate => candidate.id === t.focusId && candidate.hp > 0)
      if (marked && eligible(marked)) u = marked
    }
    if (!u) u = g.units.find(candidate => candidate.hp > 0 &&
      (t.focusId == null || candidate.id !== t.focusId) && eligible(candidate))
    if (!u) continue
    const stats = towerStats(t)
    impact(g, u, stats, g.width, { player: t.owner, source: 'tower' })
    towerFriendlyFire(g, u, stats, ray)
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
}
