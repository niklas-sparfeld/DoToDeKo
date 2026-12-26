import { aimPoint, endpoints, lineRay, lineContact, circleRay, blastOrigin, exposed } from './attack-ray.js'
import { pointOpen, sweep, overlapsSite, reachablePoint } from './navigation.js'
import { isHidden, isVisible } from './explore.js'
import {
  rules, heroStats, skill, skillDef, skillRank, skillRankLevel, skillId, item, refund,
  loadHeroProgress, saveHeroProgress, meetHeroes, itemKind, emptyCooldowns, INVENTORY_SIZE,
  difficultyAvailable,
} from './config.js'
import {
  isNamedHero, itemAt, freeSlot, placeItem, takeItem, spawnGroundItem, removeGroundItem,
  ensureGroundItems, GIVE_RANGE, PICKUP_REACH, DROP_RANGE,
} from './inventory.js'
import { availableCharacters, isHeroChoice, heroesAvailable, towerLimit, towerAllowed, levelLimit, pending, ruinTile } from './expedition.js'
import { blockedSite, lightReady } from './light.js'
import { campAction, newCamp, rifleInput } from './camp.js'
import { resetRangerKit, clearPlayerRangerSkills, rangerControl, RANGER_CONTROL_KINDS, savePlayerInventory, restorePlayerInventory } from './rifle-skills.js'
import { adoptMixedFiller, reconcileMixedFillers } from './rifle-fillers.js'
import { absorb, characterDamage, near, vulnFactor } from './combat.js'
import { recordDeath } from './camp-map.js'
import {
  W, H, x, y, cell, worldCell, fieldCell, fieldTile, position, sectorStart, sectorEnd, specialAt, buildableAt, laneAt, sectorOf,
  isGreatwood, isThreeWatches, GREATWOOD_ENTRIES, greatwoodEntryTile, boardTiles, boardHeight, mapAt,
  THREE_WATCHES_ENTRIES,
} from './world.js'
import { isAct1, act1Battlefield, act1TowerActive, act1TeamUsage, act1HasSlot } from './act1.js'
import { usesBuildingShares, hasBuildingSlot } from './building-slots.js'
import { WORKER, isBlueprintType, isBuilderType, engineerRobotLimit } from './builders.js'
import { clearBuilderCombat } from './builder-health.js'
import { eligibleUpgradeTower, eligibleSaleTower, towerEntry } from './planners.js'
import { moveDestination, towerMoving, cancelTowerMove, combatMoveAvailable, cancelRushForTower } from './relocate.js'
import { MAX_BLUEPRINT_CELLS } from './blueprint.js'
import { routeFor, refreshRaiderRoute, walkRoute, closestGround, displaceMarcher, stepLength } from './pathing.js'
import { halt, clearOrders, replaceOrders, revive, station } from './units.js'
import { reap } from './rewards.js'
import { addPing } from './ping.js'
import {
  onward, resolveMode, checkpoints, install, saveCheckpoint, restoreCheckpoint, fresh, buildingCap, buildTime,
  builtBuilds, beginWave, enterGreatwood, leaveGreatwood, enterThreeWatches, leaveThreeWatches,
  completeRookArena,
} from './state.js'
import { isRookArena, rookDefeated } from './rook.js'
import {
  greatwoodExplored, greatwoodSpawnOptions, setGreatwoodSpawn, greatwoodDeath, updateGreatwoodVision,
  greatwoodPhase, greatwoodOpeningStartTiles,
} from './greatwood.js'
import { GREATWOOD_MIDPOINT } from './greatwood-map.js'
import { isThreeWatches as isThreeWatchesBranch, threeWatchesUnlocked } from './three-watches-map.js'
import { threeWatchesPlacementError, threeWatchesPlacementWarning } from './three-watches.js'
import { reserveWatchTrade, chooseWatchTrade, tradePlanError, towerTrade, watchAuraCoverage } from './watch-trades.js'

export function busyEngineerRobots(g, player) {
  return (g.towers ?? []).filter(t => t && t.robot === true && t.owner === player && t.building > 0).length
}

export function engineerRobotUsage(g, player) {
  const total = engineerRobotLimit(g)
  const busy = busyEngineerRobots(g, player)
  return { busy, total, free: Math.max(0, total - busy) }
}

export function clearBlueprintJobs(g, player = null) {
  if (!Array.isArray(g.blueprintJobs)) return
  if (player == null) g.blueprintJobs = []
  else g.blueprintJobs = g.blueprintJobs.filter(job => !job || job.player !== player)
}

function deploy(g, player, type) {
  if (!Number.isInteger(player)) return 'Missing player'
  if (type !== 'ranger' && (!Number.isInteger(type) || (!isBuilderType(type) && !rules.loadouts.heroes[type]))) return 'Unknown character'
  const choices = availableCharacters(g)
  if (!choices.includes(type))
    return isHeroChoice(type) && !choices.some(isHeroChoice) ? 'Unlock heroes first' : 'Choose an available character'
  let h = g.party.find(p => p.player === player)
  const alive = !!h && !h.respawn
  if (alive && h.type === type) return 'Redeploy first'
  // Journey objectives can require leaving construction for a combat role.
  const leavingForCombat = (g.mode === 'journey' || isGreatwood(g)) && !isBuilderType(type)
  if (g.phase === 'play' && h && h.type !== type && !leavingForCombat &&
      (isBlueprintType(h.type) || isBlueprintType(type)))
    return 'Builder choice is locked during a wave'
  if (isHeroChoice(type) && g.party.some(p => p !== h && p.type === type)) return 'Already taken'
  const seatHistory = isGreatwood(g) ? g.greatwood?.deaths?.[String(player)] : null
  const returningDown = !h && isGreatwood(g) && seatHistory?.remaining > 0
  if (!h) {
    h = {
      player, active: true, respawn: returningDown ? seatHistory.remaining : 0, cool: [0, 0, 0, 0], ready: 0,
      level: 1, xp: 0, points: 1, learned: {},
    }
    g.party.push(h)
  } else saveHeroProgress(g, h)
  // Giving up a living character (or choosing after an explicit redeploy)
  // starts the respawn wait when the new character is selected.
  const wasDown = h.respawn < 0
  if (returningDown) {
    const { a, b } = seatHistory
    const tile = Number.isFinite(a) && Number.isFinite(b) ? worldCell(g, a, b) : null
    Object.assign(h, station(tile ?? sectorEnd(g), g.width), { hp: 0 })
  }
  const switching = alive
  const wasRanger = h.type === 'ranger'
  if (switching) {
    halt(h)
    h.hp = 0
  }
  if (type !== 'ranger' && wasRanger) {
    savePlayerInventory(g, player, h)
    clearPlayerRangerSkills(g, player)
  }
  clearOrders(h)
  cancelTowerMove(g, player)
  clearBlueprintJobs(g, player)
  clearBuilderCombat(h)
  h.type = type
  if (type === 'ranger') {
    delete h.inventory
    delete h.itemCool
    Object.assign(h, { team: 0, slot: player, z: 0, vz: 0, yaw: -Math.PI / 2, pitch: 0, input: null, cooldown: 0 })
    if (!wasRanger && !restorePlayerInventory(g, player, h)) resetRangerKit(h)
  } else {
    delete h.z
    delete h.team
    delete h.input
    loadHeroProgress(g, h)
    if (isBuilderType(type)) {
      delete h.inventory
      delete h.itemCool
    }
  }
  if (isHeroChoice(type)) meetHeroes(g)
  if (g.continuation?.approach) {
    const { left, yOffset } = g.continuation
    const camp = mapAt(g, 0).camp
    const tile = h.i ?? ((yOffset + 10) * g.width + (camp?.a ?? left) + 5)
    if (type === 'ranger' && camp?.north) h.yaw = 0
    Object.assign(h, station(tile, g.width), { hp: heroStats(h).hp, respawn: 0 })
    reconcileMixedFillers(g)
    return
  }
  if (isGreatwood(g)) {
    // Changing roles must never clear or restart a running death timer.
    if (!(h.respawn > 0)) {
      if ((wasDown || switching) && g.phase === 'play') greatwoodDeath(g, h, { voluntary: true })
      else {
        h.respawn = 0
        revive(g, h)
      }
      if (greatwoodPhase(g) === 'opening' &&
          g.phase === 'plan' && g.wave === 0) {
        const used = new Set(g.party.filter(p => p !== h && p.active !== false && !p.respawn).map(p => p.i))
        const tile = greatwoodOpeningStartTiles(g, h).find(i => !used.has(i))
        if (tile != null) {
          const a = x(tile, g.width), b = y(tile, g.width)
          Object.assign(h, station(tile, g.width), { a, b, hp: heroStats(h).hp, respawn: 0 })
          if (h.type === 'ranger')
            Object.assign(h, { team: 0, z: 0, vz: 0, yaw: Math.PI / 2, pitch: 0, input: null, cooldown: 0, crouch: false, grounded: true })
        }
      }
    }
    if (type === 'ranger') adoptMixedFiller(g, h)
    reconcileMixedFillers(g)
    updateGreatwoodVision(g)
    return
  }
  if (wasDown || switching) h.respawn = g.phase === 'plan' ? 0 : rules.wave.respawn
  else if (h.respawn && g.phase === 'plan') h.respawn = 0
  if (!h.respawn) revive(g, h)
  if (type === 'ranger') adoptMixedFiller(g, h)
  reconcileMixedFillers(g)
}

export const ravineHint = 'Ravine floor · Build on the raised banks or grassy approaches'

// Shift-queued building orders reserve a ghost tile until they are built or cleared.
export function plannedBuilds(g, ignore) {
  const list = []
  for (const h of g.party)
    for (const order of h.orders ?? [])
      if (order.kind === 'build' && order.planned && order !== ignore)
        list.push({ order, player: h.player, i: order.i, type: order.type })
  for (const job of g.blueprintJobs ?? [])
    if (job && job !== ignore && job.kind === 'blueprint' &&
        Number.isInteger(job.i) && Number.isInteger(job.type))
      list.push({ order: job, player: job.player, i: job.i, type: job.type })
  return list
}

export function crossingError(g, i) {
  for (const u of g.units) {
    if (u.i === i || u.to === i || overlapsSite(u, i, g.width)) return 'Enemy crossing'
    if (stepLength(u.i, u.to, g.width) > 1) {
      const side = Math.sign(u.to - u.i) * g.width
      if (i === u.i + side || i === u.to - side) return 'Enemy crossing'
    }
  }
  for (const u of g.allies ?? [])
    if (!u.structure && (u.i === i || u.to === i || overlapsSite(u, i, g.width))) return 'Ally crossing'
  for (const h of g.party)
    if (h.active && !h.respawn && (i === h.i || i === h.to || overlapsSite(h, i, g.width))) return heroStats(h).name + ' crossing'
  return
}

// A ghost turns red while its cost exceeds the treasury or a unit still stands on it.
export function ghostBlocked(g, order) {
  const tower = rules.towers[order?.type]
  if (!tower) return true
  return g.gold < tower.levels[0].cost || !!crossingError(g, order.i)
}

export function waitingError(error) {
  return error === 'Need more gold' || (typeof error === 'string' && error.endsWith(' crossing'))
}

function constructionLandError(g, i) {
  if (!isAct1(g)) return null
  if (!act1Battlefield(g)) return 'No construction in this land'
  if (sectorOf(g, i) !== g.frontier) return 'Earlier lands keep their towers'
  return null
}

export function inBuildRange(g, h, i) {
  return near(h, x(i, g.width), y(i, g.width), rules.wave.buildRange, g.width)
}


function greatwoodSlotUsed(g, ignore) {
  return (g.towers ?? []).filter(t => !t.fixed).length + plannedBuilds(g, ignore).length
}

function greatwoodHasSlot(g, ignore) {
  return greatwoodSlotUsed(g, ignore) < buildingCap(g, 0)
}

function greatwoodPlacementError(g, towers, paths, next) {
  if (!isGreatwood(g)) return null
  const route = next ?? routeFor(g, towers, sectorEnd(g), false)
  for (const entry of GREATWOOD_ENTRIES) {
    const tile = greatwoodEntryTile(g, entry)
    if (!(route[tile] >= 0)) return 'Keep a path open'
  }
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  if (!(route[mid] >= 0)) return 'Keep the clearing road open' 
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.task === 'bearer' || u.structure) continue
    if (Number.isInteger(u.i) && !(route[u.i] >= 0)) return 'Keep a path open'
    if (Number.isInteger(u.to) && u.to !== u.i && !(route[u.to] >= 0)) return 'Keep a path open'
  }
  const walk = paths ?? walkRoute(g, sectorEnd(g), towers, true)
  for (const ring of g.greatwood?.rings ?? []) {
    const tile = ring.b * g.width + ring.a
    if (!(route[tile] >= 0) || !(walk[tile] >= 0)) return 'Keep ' + ring.name + ' reachable'
  }
  {
    const map = mapAt(g, 0)
    for (const supply of map.supplies ?? []) {
      const tile = supply.b * g.width + supply.a
      if (!(walk[tile] >= 0)) return 'Keep ' + supply.name + ' reachable'
    }
  }
  return null
}

export function preview(g, i, type = 0, builder, ignoreOrder) {
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g) || !buildableAt(g, i))
    return laneAt(g, i) ? ravineHint : 'No construction here'
  if (isGreatwood(g) && !greatwoodExplored(g, i)) return 'Explore this ground first'
  const landError = constructionLandError(g, i)
  if (landError) return landError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  if (usesBuildingShares(g)
    ? !hasBuildingSlot(g, builder.player, 1, ignoreOrder)
    : isGreatwood(g) ? !greatwoodHasSlot(g, ignoreOrder)
    : isAct1(g) ? !act1HasSlot(g, ignoreOrder)
    : builtBuilds(g, builder.player) >= buildingCap(g, builder.player)) return 'Building limit reached'
  if (!Number.isInteger(type) || !rules.towers[type]) return 'Unknown tower'
  if (!isThreeWatches(g) && type >= towerLimit(g)) return 'Unlock this tower first'
  if (isThreeWatches(g)) {
    if (!towerAllowed(g, type, builder.player)) return 'Unlock this tower first'
    const tradeError = tradePlanError(g, builder.player, type)
    if (tradeError) return tradeError
  }
  const plans = plannedBuilds(g, ignoreOrder)
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i) || moveDestination(g) === i)
    return 'Occupied tile'
  if (g.gold < rules.towers[type].levels[0].cost) return 'Need more gold'
  const crossing = crossingError(g, i)
  if (crossing) return crossing
  const towers = [...g.towers, { i, type }]
  const next = routeFor(g, towers, sectorEnd(g), false)
  if (isGreatwood(g) || isThreeWatches(g)) {
    const paths = walkRoute(g, sectorEnd(g), towers, true)
    const blocked = isThreeWatches(g)
      ? threeWatchesPlacementError(g, towers, paths, next)
      : greatwoodPlacementError(g, towers, paths, next)
    if (blocked) return blocked
    for (const h of g.party) if (h.active && !h.respawn) {
      if (h.type !== 'ranger' && Number.isFinite(h.a) && !pointOpen(g, paths, h.a, h.b))
        return heroStats(h).name + ' crossing'
      if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !pointOpen(g, paths, ...h.destination)))
        return 'Keep ' + heroStats(h).name + ' connected'
    }
    if (isThreeWatches(g)) {
      const warning = threeWatchesPlacementWarning(g, i, type)
      if (warning) Object.defineProperty(next, 'warning', { value: warning, enumerable: false, configurable: true })
      const coverage = watchAuraCoverage(g, i, type)
      if (coverage) Object.defineProperty(next, 'coverage', { value: coverage, enumerable: false, configurable: true })
    }
    return next
  }
  const start = sectorStart(g)
  if (next[start] < 0 || g.units.some((u) => !u.task && !u.structure && next[u.to] < 0)) return 'Keep a path open'
  const paths = walkRoute(g, sectorEnd(g), towers)
  const blocked = blockedSite(g, paths)
  if (blocked) return blocked
  for (const h of g.party) if (h.active && !h.respawn) {
    if (h.type !== 'ranger' && Number.isFinite(h.a) && !pointOpen(g, paths, h.a, h.b))
      return heroStats(h).name + ' crossing'
    if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !pointOpen(g, paths, ...h.destination)))
      return 'Keep ' + heroStats(h).name + ' connected'
  }
  return next
}

// Shift-queued plans skip gold and crossing checks: the ghost waits instead.
export function planPreview(g, i, type = 0, builder) {
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g) || !buildableAt(g, i))
    return laneAt(g, i) ? ravineHint : 'No construction here'
  if (isGreatwood(g) && !greatwoodExplored(g, i)) return 'Explore this ground first'
  const landError = constructionLandError(g, i)
  if (landError) return landError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  const plans = plannedBuilds(g)
  if (usesBuildingShares(g)) {
    if (!hasBuildingSlot(g, builder.player)) return 'Building limit reached'
  } else if (isGreatwood(g)) {
    if (!greatwoodHasSlot(g)) return 'Building limit reached'
  } else if (isAct1(g)) {
    if (!act1HasSlot(g)) return 'Building limit reached'
  } else {
    const planned = plans.filter((o) => o.player === builder.player).length
    if (builtBuilds(g, builder.player) + planned >= buildingCap(g, builder.player)) return 'Building limit reached'
  }
  if (!Number.isInteger(type) || !rules.towers[type]) return 'Unknown tower'
  if (!isThreeWatches(g) && type >= towerLimit(g)) return 'Unlock this tower first'
  if (isThreeWatches(g)) {
    if (!towerAllowed(g, type, builder.player)) return 'Unlock this tower first'
    const tradeError = tradePlanError(g, builder.player, type)
    if (tradeError) return tradeError
  }
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i) || moveDestination(g) === i)
    return 'Occupied tile'
  const reserved = new Set([...plans.map((o) => o.i), i])
  const towers = [...g.towers, ...plans.map((o) => ({ i: o.i, type: o.type })), { i, type }]
  const next = routeFor(g, towers, sectorEnd(g), false)
  if (isGreatwood(g) || isThreeWatches(g)) {
    const paths = walkRoute(g, sectorEnd(g), towers, true)
    const blocked = isThreeWatches(g)
      ? threeWatchesPlacementError(g, towers, paths, next)
      : greatwoodPlacementError(g, towers, paths, next)
    if (blocked) return blocked
    for (const h of g.party) if (h.active && !h.respawn) {
      if (reserved.has(h.i) || reserved.has(h.to)) continue
      const goal = h.destination && fieldCell(...h.destination, g.width, boardHeight(g))
      if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !reserved.has(goal) && !pointOpen(g, paths, ...h.destination)))
        return 'Keep ' + heroStats(h).name + ' connected'
    }
    if (isThreeWatches(g)) {
      const warning = threeWatchesPlacementWarning(g, i, type)
      if (warning) Object.defineProperty(next, 'warning', { value: warning, enumerable: false, configurable: true })
      const coverage = watchAuraCoverage(g, i, type)
      if (coverage) Object.defineProperty(next, 'coverage', { value: coverage, enumerable: false, configurable: true })
    }
    return next
  }
  if (next[sectorStart(g)] < 0) return 'Keep a path open'
  const paths = walkRoute(g, sectorEnd(g), towers)
  const blocked = blockedSite(g, paths)
  if (blocked) return blocked
  for (const h of g.party) if (h.active && !h.respawn) {
    if (reserved.has(h.i) || reserved.has(h.to)) continue
    const goal = h.destination && fieldCell(...h.destination, g.width)
    if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && !reserved.has(goal) && !pointOpen(g, paths, ...h.destination)))
      return 'Keep ' + heroStats(h).name + ' connected'
  }
  return next
}

function blueprintError(result, error, cell) {
  if (cell) { cell.state = 'blocked'; cell.reason = error }
  result.error = error
  return result
}

// Tile IDs are already row-major. New cells follow all accepted batches.
export function blueprintOrder(a, b) {
  const batch = (a.batch ?? Number.MAX_SAFE_INTEGER) - (b.batch ?? Number.MAX_SAFE_INTEGER)
  return batch || a.i - b.i || (a.id ?? 0) - (b.id ?? 0)
}

export function evaluateBlueprint(g, h, rawCells) {
  const width = g.width, tiles = boardTiles(g)
  const result = { error: null, cells: [], newCells: [], cost: 0, slots: 0, waiting: false }
  if (!isBlueprintType(h?.type) || h.respawn) return blueprintError(result, 'Blueprint builder required')
  if (!Array.isArray(rawCells) || !rawCells.length)
    return blueprintError(result, 'Choose a blueprint')
  if (rawCells.length > MAX_BLUEPRINT_CELLS)
    return blueprintError(result, 'Batch too large (max ' + MAX_BLUEPRINT_CELLS + ' cells)')
  const byTile = new Map()
  for (const raw of rawCells) {
    if (!raw || !Number.isInteger(raw.i) || !Number.isInteger(raw.type))
      return blueprintError(result, 'Invalid blueprint')
    if (raw.i < 0 || raw.i >= tiles)
      return blueprintError(result, 'No construction here')
    const previous = byTile.get(raw.i)
    if (previous) {
      if (previous.type !== raw.type) return blueprintError(result, 'Conflicting cells')
      continue
    }
    const cell = { i: raw.i, type: raw.type, state: 'new' }
    byTile.set(raw.i, cell)
    result.cells.push(cell)
  }
  const plans = plannedBuilds(g)
  result.newCells = []
  for (const cell of result.cells) {
    const { i, type } = cell
    if (!buildableAt(g, i))
      return blueprintError(result, laneAt(g, i) ? ravineHint : 'No construction here', cell)
    if (isGreatwood(g) && !greatwoodExplored(g, i))
      return blueprintError(result, 'Explore this ground first', cell)
    const landError = constructionLandError(g, i)
    if (landError) return blueprintError(result, landError, cell)
    if (!Number.isInteger(type) || !rules.towers[type])
      return blueprintError(result, 'Unknown tower', cell)
    if (!isThreeWatches(g) && type >= towerLimit(g))
      return blueprintError(result, 'Unlock this tower first', cell)
    if (isThreeWatches(g)) {
      if (!towerAllowed(g, type, h.player))
        return blueprintError(result, 'Unlock this tower first', cell)
      const tradeError = tradePlanError(g, h.player, type)
      if (tradeError) return blueprintError(result, tradeError, cell)
    }
    const tower = g.towers.find(t => t.i === i)
    if (tower) {
      if (!tower.fixed && tower.type === type) { cell.state = 'same'; continue }
      return blueprintError(result, tower.fixed ? 'Fixed device' : 'Occupied tile', cell)
    }
    const plan = plans.find(p => p.i === i)
    if (plan) {
      if (plan.type === type) { cell.state = 'same'; continue }
      return blueprintError(result, 'Occupied tile', cell)
    }
    if (moveDestination(g) === i) return blueprintError(result, 'Occupied tile', cell)
    result.newCells.push(cell)
  }
  result.slots = result.newCells.length
  result.cost = result.newCells.reduce((sum, cell) =>
    sum + (rules.towers[cell.type]?.levels?.[0]?.cost ?? 0), 0)
  if (!result.newCells.length) return result
  if (usesBuildingShares(g)) {
    if (!hasBuildingSlot(g, h.player, result.newCells.length)) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Building limit reached')
    }
  } else if (isGreatwood(g)) {
    if (result.newCells.length + greatwoodSlotUsed(g) > buildingCap(g, 0)) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Building limit reached')
    }
  } else if (isAct1(g)) {
    const usage = act1TeamUsage(g)
    if (result.newCells.length > usage.free) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Building limit reached')
    }
  } else {
    const planned = plans.filter(p => p.player === h.player).length
    if (builtBuilds(g, h.player) + planned + result.newCells.length > buildingCap(g, h.player)) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Building limit reached')
    }
  }
  const reserved = new Set([...plans.map(p => p.i), ...result.newCells.map(c => c.i)])
  const towers = [
    ...g.towers,
    ...plans.map(p => ({ i: p.i, type: p.type })),
    ...result.newCells.map(c => ({ i: c.i, type: c.type })),
  ]
  const next = routeFor(g, towers, sectorEnd(g), false)
  if (isGreatwood(g) || isThreeWatches(g)) {
    const paths = walkRoute(g, sectorEnd(g), towers, true)
    reserved.delete(undefined)
    const blocked = isThreeWatches(g)
      ? threeWatchesPlacementError(g, towers, paths, next)
      : greatwoodPlacementError(g, towers, paths, next)
    if (blocked) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, blocked)
    }
  } else if (next[sectorStart(g)] < 0 ||
      g.units.some(u => !u.task && !u.structure && Number.isInteger(u.i) &&
        !reserved.has(u.i) && !reserved.has(u.to) &&
        ((Number.isInteger(u.to) && next[u.to] < 0) || next[u.i] < 0))) {
    for (const cell of result.newCells) cell.state = 'blocked'
    return blueprintError(result, 'Keep a path open')
  }
  const paths = walkRoute(g, sectorEnd(g), towers, isGreatwood(g) || isThreeWatches(g))
  const blocked = isGreatwood(g) || isThreeWatches(g) ? null : blockedSite(g, paths)
  if (blocked) {
    for (const cell of result.newCells) cell.state = 'blocked'
    return blueprintError(result, blocked)
  }
  for (const p of g.party) if (p.active && !p.respawn) {
    if (reserved.has(p.i) || reserved.has(p.to)) continue
    const goal = p.destination && fieldCell(...p.destination, width, boardHeight(g))
    if (paths[p.i] < 0 || paths[p.to] < 0 ||
        (p.destination && !reserved.has(goal) && !pointOpen(g, paths, ...p.destination))) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Keep ' + heroStats(p).name + ' connected')
    }
  }
  result.distant = result.newCells.filter(cell => !inBuildRange(g, h, cell.i)).length
  const usage = engineerRobotUsage(g, h.player)
  result.robots = usage
  let budget = g.gold
  // Mirror dispatch order. Only sites that can start now compete for shared gold.
  const fleets = new Map([[h.player, { owner: h, free: usage.free }]])
  for (const cell of [...(g.blueprintJobs ?? []), ...result.newCells].sort(blueprintOrder)) {
    const fresh = cell.player == null
    const player = fresh ? h.player : cell.player
    if (!fleets.has(player)) {
      const owner = g.party.find(p => p.player === player && isBlueprintType(p.type) && p.active && !p.respawn)
      if (!owner) continue
      fleets.set(player, { owner, free: engineerRobotUsage(g, player).free })
    }
    const fleet = fleets.get(player)
    const price = rules.towers[cell.type].levels[0].cost
    if (budget < price || crossingError(g, cell.i)) {
      if (fresh) cell.state = 'waiting'
    } else if (!fleet.free) {
      if (fresh) cell.state = 'robot'
    } else if (inBuildRange(g, fleet.owner, cell.i)) {
      fleet.free--
      budget -= price
    }
  }
  result.robotWaiting = result.newCells.filter(cell => cell.state === 'robot').length
  result.goldWaiting = result.newCells.filter(cell => cell.state === 'waiting').length
  result.waiting = result.newCells.some(cell => cell.state === 'waiting' || cell.state === 'robot')
  if (isThreeWatches(g)) {
    const warning = result.newCells
      .map(cell => threeWatchesPlacementWarning(g, cell.i, cell.type))
      .find(Boolean)
    if (warning) result.warning = warning
    const coverage = result.newCells
      .map(cell => {
        const cov = watchAuraCoverage(g, cell.i, cell.type)
        return cov ? { i: cell.i, type: cell.type, ...cov } : null
      })
      .filter(Boolean)
    if (coverage.length) result.coverage = coverage
  }
  return result
}

export function towerTotals(g, towers) {
  let cost = 0,
    sale = 0
  for (const t of towers) {
    if (t.level + 1 < levelLimit(g)) cost += rules.towers[t.type].levels[t.level + 1]?.cost ?? 0
    sale += refund(g, t)
  }
  return { cost, sale }
}

function pathTiles(next, start, end) {
  if (!Array.isArray(next) || !Number.isInteger(start) || start < 0 || start >= next.length) return []
  const tiles = [start]
  let at = start
  for (let n = 0; n < next.length; n++) {
    if (at === end) break
    const step = next[at]
    if (!Number.isInteger(step) || step < 0 || step === at || tiles.includes(step)) break
    tiles.push(step)
    at = step
  }
  return tiles
}

function reachableBuildSite(g, h, i, towers = g.towers) {
  if (!Number.isInteger(i)) return false
  const paths = walkRoute(g, sectorEnd(g), towers)
  const width = g.width
  for (let j = 0; j < paths.length; j++) {
    if (paths[j] < 0) continue
    if (Math.hypot(x(i, width) - x(j, width), y(i, width) - y(j, width)) > rules.wave.buildRange) continue
    return true
  }
  return false
}

export function relocatePreview(g, h, towerId, to, { arrival = false, pending = g?.towerMove } = {}) {
  const tower = g?.towers?.find(t => t.id === towerId)
  const result = {
    towerId: tower?.id ?? null, from: tower?.i ?? null, to,
    oldBonus: 0, newBonus: 0, lostBonus: 0, gainedBonus: 0,
    oldTerrain: null, newTerrain: null,
    routeBefore: [], routeAfter: [], routeLengthBefore: 0, routeLengthAfter: 0,
    routeChanged: false,
    phase: g?.phase ?? 'plan', combatMoveUsed: !!g?.combatMoveUsed,
    combatMoveAvailable: g ? combatMoveAvailable(g) : false,
    error: null,
  }
  if (!g) return { ...result, error: 'Unknown land' }
  if (!h || h.type !== WORKER) return { ...result, error: 'Worker required' }
  if (!h.active || h.respawn) return { ...result, error: 'Builder unavailable' }
  if (!tower || !Number.isInteger(tower.id) || !Number.isInteger(tower.owner)) {
    return { ...result, error: 'Choose a tower' }
  }
  const oldTerrain = specialAt(g, tower.i)
  const oldBonus = oldTerrain?.range ?? 0
  result.oldTerrain = oldTerrain?.name ?? null
  result.oldBonus = oldBonus
  if (!Number.isInteger(to) || to < 0 || to >= boardTiles(g))
    return { ...result, error: 'Choose a destination' }
  const newTerrain = specialAt(g, to)
  const newBonus = newTerrain?.range ?? 0
  result.newTerrain = newTerrain?.name ?? null
  result.newBonus = newBonus
  result.lostBonus = Math.max(0, oldBonus - newBonus)
  result.gainedBonus = Math.max(0, newBonus - oldBonus)
  if (pending && !arrival) {
    if (pending.id === tower.id && pending.to === to && pending.player === h.player)
      return result
    return { ...result, error: 'A tower move is already in progress' }
  }
  if (pending && arrival && (pending.id !== tower.id || pending.to !== to || pending.player !== h.player))
    return { ...result, error: 'Selection changed' }
  if (tower.fixed) return { ...result, error: 'Fixed device' }
  if (isAct1(g) && !act1TowerActive(g, tower)) return { ...result, error: 'Towers in earlier lands stay on guard' }
  if (arrival && pending && tower.i !== pending.from) return { ...result, error: 'Selection changed' }
  if (g.phase === 'play' && g.combatMoveUsed)
    return { ...result, error: 'No combat moves left this wave' }
  if (tower.building > 0) return { ...result, error: 'Tower is still building' }
  if (!Number.isInteger(to) || to < 0 || to >= boardTiles(g) || !buildableAt(g, to))
    return { ...result, error: Number.isInteger(to) && laneAt(g, to) ? ravineHint : 'No construction here' }
  if (isGreatwood(g) && !greatwoodExplored(g, to))
    return { ...result, error: 'Explore this ground first' }
  const landError = constructionLandError(g, to)
  if (landError) return { ...result, error: landError }
  if (to === tower.i || g.towers.some(t => t !== tower && t.i === to))
    return { ...result, error: 'Occupied tile' }
  const plans = plannedBuilds(g)
  if (plans.some(p => p.i === to)) return { ...result, error: 'Occupied tile' }
  const crossing = crossingError(g, to)
  if (crossing) return { ...result, error: crossing }
  const proposed = g.towers.map(t => t === tower
    ? { ...t, i: to }
    : { i: t.i, type: t.type, level: t.level ?? 0 })
  const plannedTowers = plans.map(p => ({ i: p.i, type: p.type, level: 0 }))
  const towersForRoute = [...proposed, ...plannedTowers]
  const beforeNext = Array.isArray(g.next) && g.next.length === boardTiles(g) ? g.next
    : routeFor(g, g.towers, sectorEnd(g), false)
  const afterNext = routeFor(g, towersForRoute, sectorEnd(g), false)
  const start = sectorStart(g), end = sectorEnd(g)
  result.routeBefore = pathTiles(beforeNext, start, end)
  result.routeAfter = pathTiles(afterNext, start, end)
  result.routeLengthBefore = result.routeBefore.length
  result.routeLengthAfter = result.routeAfter.length
  result.routeChanged = result.routeBefore.join(',') !== result.routeAfter.join(',')
  if (isGreatwood(g) || isThreeWatches(g)) {
    const paths = walkRoute(g, end, towersForRoute, true)
    const blocked = isThreeWatches(g)
      ? threeWatchesPlacementError(g, towersForRoute, paths, afterNext)
      : greatwoodPlacementError(g, towersForRoute, paths, afterNext)
    if (blocked) return { ...result, error: blocked }
  } else if (afterNext[start] < 0 ||
      g.units.some(u => !u.task && !u.structure && Number.isInteger(u.i) &&
        ((Number.isInteger(u.to) && afterNext[u.to] < 0) || afterNext[u.i] < 0) &&
        u.i !== to && u.to !== to)) {
    return { ...result, error: 'Keep a path open' }
  }
  const paths = walkRoute(g, end, towersForRoute, isGreatwood(g) || isThreeWatches(g))
  const blocked = isGreatwood(g) || isThreeWatches(g) ? null : blockedSite(g, paths)
  if (blocked) return { ...result, error: blocked }
  const reserved = new Set(plans.map(p => p.i))
  for (const p of g.party) {
    if (!p.active || p.respawn) continue
    if (reserved.has(p.i) || reserved.has(p.to)) continue
    if (p.type !== 'ranger' && Number.isFinite(p.a) && !pointOpen(g, paths, p.a, p.b))
      return { ...result, error: heroStats(p).name + ' crossing' }
    if (paths[p.i] < 0 || paths[p.to] < 0 || (p.destination && !pointOpen(g, paths, ...p.destination)))
      return { ...result, error: 'Keep ' + heroStats(p).name + ' connected' }
  }
  if (!arrival) {
    if (!reachableBuildSite(g, h, tower.i))
      return { ...result, error: 'No route to tower' }
    if (!reachableBuildSite(g, h, to))
      return { ...result, error: 'No route to destination' }
  }
  return result
}

function manage(g, kind, i, selection, details = {}) {
  const strict = details.planner === true || details.towers !== undefined ||
    details.amount !== undefined || details.loss !== undefined ||
    details.phase !== undefined
  if (details.phase !== undefined && details.phase !== g.phase) return 'Phase changed'
  // Compare the displayed types and levels before spending shared gold.
  let entries = []
  if (Array.isArray(details.towers)) {
    if (!details.towers.length || details.towers.length > g.towers.length) return 'Choose a tower'
    for (const raw of details.towers) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
          !Number.isInteger(raw.i) || !Number.isInteger(raw.type) || !Number.isInteger(raw.level))
        return 'Invalid selection'
      entries.push({ id: raw.id, i: raw.i, type: raw.type, level: raw.level })
    }
  } else {
    if (selection === undefined) {
      const t = g.towers.find((t) => t.i === i)
      if (!t) return 'Choose a tower'
      selection = [[i, t.type, t.level]]
    }
    if (!Array.isArray(selection) || !selection.length || selection.length > g.towers.length)
      return 'Choose a tower'
    for (const entry of selection) {
      if (!Array.isArray(entry) || entry.length !== 3) return 'Invalid selection'
      entries.push({ i: entry[0], type: entry[1], level: entry[2] })
    }
  }
  const remaining = new Map(g.towers.map((t) => [t.i, t]))
  const byId = new Map(g.towers.filter(t => Number.isInteger(t.id)).map((t) => [t.id, t]))
  const seen = new Set()
  const towers = []
  for (const entry of entries) {
    const { id, i: tile, type, level } = entry
    const t = id !== undefined ? byId.get(id) : remaining.get(tile)
    if (!t || t.i !== tile || t.type !== type || (t.level ?? 0) !== (level ?? 0)) return 'Selection changed'
    if (seen.has(t)) return 'Selection changed'
    if (isAct1(g) && !act1TowerActive(g, t)) return 'Towers in earlier lands stay on guard'
    if (t.fixed) return 'Fixed device'
    if (towerMoving(g, t)) return 'Tower is relocating'
    if (strict) {
      if (kind === 'upgrade' && !eligibleUpgradeTower(g, t)) {
        const next = rules.towers[t.type].levels[(t.level ?? 0) + 1]
        return !next ? 'Maximum level' : 'Next level locked'
      }
      if (kind === 'sell' && !eligibleSaleTower(g, t)) return 'Selection changed'
    }
    seen.add(t)
    remaining.delete(tile)
    towers.push(t)
  }
  const { cost, sale } = towerTotals(g, towers)
  const invested = towers.reduce((sum, t) => sum + (Number.isFinite(t.spent) ? t.spent : 0), 0)
  const loss = Math.max(0, invested - sale)
  if (kind === 'sell') {
    if (details.amount !== undefined && details.amount !== sale) return 'Price changed'
    if (details.loss !== undefined && details.loss !== loss) return 'Price changed'
    g.gold += sale
    for (const t of towers) cancelRushForTower(g, t.id)
    g.towers = g.towers.filter(t => !seen.has(t))
    refreshRaiderRoute(g)
    return
  }
  if (kind !== 'upgrade') return 'Action unavailable'
  if (!cost) return 'Maximum level'
  if (details.amount !== undefined && details.amount !== cost) return 'Price changed'
  if (g.gold < cost) return 'Need more gold'
  g.gold -= cost
  for (const t of towers) {
    const next = rules.towers[t.type].levels[(t.level ?? 0) + 1]
    if (!next || (t.level ?? 0) + 1 >= levelLimit(g)) continue
    t.spent += next.cost
    t.level = (t.level ?? 0) + 1
  }
}

function rushTargetError(g, h, id) {
  if (!Number.isInteger(id)) return 'Choose an unfinished tower'
  const tower = g.towers.find(t => t.id === id)
  if (!tower || !Number.isInteger(tower.owner)) return 'Choose an unfinished tower'
  if (tower.fixed) return 'Fixed device'
  if (isAct1(g) && !act1TowerActive(g, tower)) return 'Towers in earlier lands stay on guard'
  if (towerMoving(g, tower)) return 'Tower is relocating'
  if (!(tower.building > 0)) return 'Tower is already complete'
  for (const p of g.party) {
    if (p === h || !p.active || p.respawn) continue
    if (p.rush === id || (p.orders ?? []).some(o => o.kind === 'rush' && o.id === id))
      return 'Another builder is already rushing this site'
  }
  return null
}

function travelToGate(g, offset) {
  const tile = sectorStart(g, 5) + W + offset * g.width
  for (const p of g.party) {
    clearOrders(p)
    Object.assign(p, station(tile, g.width))
  }
}

export function act(
  g,
  { kind, mode, area, world, map, input, i, selection, type = 0, difficulty, a, b, id, slot = 0, to, target, queue = false, nearest = false, paused, self: selfCast = false, yaw, pitch, approach: approachCast = false, suspended, ticks, follow, priority, pingKind, action, requestId, epoch, land, cells, ids, jobId, towers, amount, loss, phase, planner, towerIds, enemyId, clear, rush, site, spawn, ...extra },
  _role,
  player,
  receipt,
) {
  const details = { ...extra, action, requestId, id, amount, loss, phase, clear, rush, site, spawn, target, to, a, b }
  const h = g.party.find(p => p.player === player)
  if (kind === 'pause') {
    if (g.phase === 'lost') return 'Round over'
    g.paused = typeof paused === 'boolean' ? paused : !g.paused
    if (g.paused) for (const p of g.party) delete p.blueprintMove
    return
  }
  if ((isGreatwood(g) || isThreeWatches(g)) && kind === 'returnCamp') {
    if (g.mode === 'endless') return 'No camp in Endless'
    if (isThreeWatches(g) ? leaveThreeWatches(g) : leaveGreatwood(g)) saveCheckpoint(g)
    return
  }
  if (!isGreatwood(g) && !isThreeWatches(g) && g.gates && g.depth === 5 && !g.outing && g.area === 'camp') {
    if (kind === 'scout' && type === 'greatwood') {
      g.greatwood ??= { version: 2, completed: false }
      g.greatwood.scouted = true
      return
    }
    if (['departGreatwood', 'greatwood', 'startGreatwood', 'scoutGreatwood', 'patrol'].includes(kind) ||
        kind === 'departGate' && type === 'greatwood') {
      enterGreatwood(g, { parked: g.greatwood?.parked })
      return
    }
    const watchNames = ['three-watches', 'watches', 'threewatches', 'threeWatches', 'three_watches']
    if (['departThreeWatches', 'scoutThreeWatches', 'startThreeWatches', ...watchNames].includes(kind) ||
        ((kind === 'scout' || kind === 'departGate' || kind === 'departTrail') && watchNames.includes(type))) {
      if (!threeWatchesUnlocked(g)) return 'Trail locked'
      if (kind === 'scout' || kind === 'scoutThreeWatches') {
        g.threeWatches ??= { version: 1, completed: false }
        g.threeWatches.scouted = true
        return
      }
      enterThreeWatches(g, { parked: g.threeWatches?.parked })
      return
    }
  }
  if (g.gates && kind === 'returnCamp' && (g.depth !== 5 || g.outing)) {
    g.area = 'camp'
    g.depth = 5
    delete g.outing
    g.light.location = 'timberwatch'
    travelToGate(g, 0)
    saveCheckpoint(g)
    return
  }
  if (!isGreatwood(g) && g.gates && g.depth === 5 && !g.outing && ['west', 'east'].includes(type)) {
    const gate = g.gates[type]
    if (kind === 'scout') {
      gate.scouted = true
      return
    }
    if (kind === 'departGate' && gate.scouted) {
      g.outing = g.light.location = type
      gate.visited = true
      travelToGate(g, type === 'west' ? -7 : 7)
      return
    }
  }
  if (kind === 'start') {
    if (g.continuation?.approach) return g.continuation.version === 2 ? 'Follow the north road' : 'Follow the west road'
    if (g.phase === 'lost') return 'Round over'
    if ((isGreatwood(g) && g.greatwood?.secured) || (isThreeWatches(g) && g.threeWatches?.secured)) return 'Patrol secured'
    if (g.camp) return 'No wave to start'
    if (g.phase !== 'plan') return 'Wave already started'
    if (isGreatwood(g) && greatwoodPhase(g) === 'reveal' && (g.greatwood?.revealTicks ?? 0) > 0)
      return 'Watch the northern muster'
    const error = g.light && lightReady(g)
    if (error) return error
    beginWave(g)
    return
  }
  if (kind === 'mode') {
    const resolved = resolveMode(mode, area, world ?? map)
    if (!resolved) return mode === 'endless' || ['ravine', 'forest', 'ruins'].includes(mode)
      ? 'Unknown world' : 'Unknown mode'
    install(g, fresh(resolved.mode, 1, undefined, g.difficulty, resolved.area, resolved.world,
      { blueprint: g.blueprint === true }))
    checkpoints.delete(g)
    if (g.mode === 'journey') saveCheckpoint(g)
    return
  }
  if (kind === 'ping') {
    if (g.phase === 'lost') return 'Round over'
    return addPing(g, player, a, b, pingKind)
  }
  if (kind === 'difficulty') {
    if (typeof difficulty !== 'string' || !Object.hasOwn(rules.wave.difficulties ?? {}, difficulty))
      return 'Unknown difficulty'
    if (!difficultyAvailable(g)) return 'Difficulty locked for this world'
    g.difficulty = difficulty
    // Keep the reveal's economy, countdown and party intact for retries.
    const checkpoint = checkpoints.get(g)
    if (checkpoint) checkpoint.difficulty = difficulty
    return
  }
  if (g.camp) {
    if (kind === 'finishCamp' && g.camp.winner !== null) {
      g.party = []
      g.phase = 'plan'
      if (g.mode === 'journey' && g.camp.winner === 0) {
        delete g.camp
        onward(g)
      } else g.camp = newCamp(g)
      return
    }
    return campAction(g, player, kind, type, input, slot, yaw, pitch, details)
  }
  if (g.phase === 'lost') {
    if (kind !== 'reset') return 'Round over'
    if (g.mode === 'journey' || isGreatwood(g) || isThreeWatches(g)) restoreCheckpoint(g)
    else install(g, fresh(g.mode, 1, undefined, g.difficulty, g.area, g.world,
      { blueprint: g.blueprint === true }))
    return
  }
  if (kind === 'deploy') return deploy(g, player, type)
  if (kind === 'trade' || kind === 'chooseTrade' || kind === 'pickTrade') {
    if (!isThreeWatches(g)) return 'Action unavailable'
    if (!Number.isInteger(player) || player <= 0) return 'Missing player'
    return chooseWatchTrade(g, player, extra.trade ?? type ?? id)
  }
  if (!h) return 'Deploy first'
  if (isGreatwood(g) && ['spawn', 'respawn', 'chooseSpawn', 'respawnAt', 'spawnAt'].includes(kind))
    return setGreatwoodSpawn(g, player, site ?? spawn ?? type ?? id)
  if (h.type === 'ranger' && kind !== 'redeploy') {
    if (RANGER_CONTROL_KINDS.has(String(kind ?? '').toLowerCase()) ||
        RANGER_CONTROL_KINDS.has(String(action ?? '').toLowerCase()))
      return rangerControl(g, h, { ...details, kind, type, slot, yaw, pitch })
    if (kind !== 'campInput') return 'Rifleman controls only'
    if (h.respawn) return 'Deploy first'
    return rifleInput(h, input, g.light?.time ?? g.greatwood?.rifle?.time ?? 0, g)
  }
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
  if (h.respawn) return 'Deploy first'
  if (kind === 'blueprintMove') {
    if (!isBlueprintType(h.type)) return 'Blueprint builder required'
    const length = Math.hypot(a, b)
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(length)) return 'Invalid direction'
    if (g.paused || !length) {
      if (h.blueprintMove) halt(h)
      delete h.blueprintMove
      return
    }
    // Held input expires after 400 ms even if the release never arrives.
    replaceOrders(h)
    h.blueprintMove = { a: a / length, b: b / length, ticks: 8 }
    return
  }
  if (kind === 'blueprint') {
    if (g.blueprint !== true || (g.mode !== 'endless' && g.mode !== 'journey')) return 'Blueprint builder unavailable'
    if (!isBlueprintType(h.type)) return 'Blueprint builder required'
    const op = action ?? 'place'
    if (op === 'place') {
      if (epoch !== undefined && epoch !== g.epoch) return 'Land changed'
      const currentLand = g.mode === 'journey' ? g.frontier : (g.depth ?? 1)
      if (land !== undefined && land !== currentLand) return 'Land changed'
      const key = typeof requestId === 'string' || typeof requestId === 'number'
        ? String(requestId).slice(0, 80) : ''
      g.blueprintRequests = Array.isArray(g.blueprintRequests) ? g.blueprintRequests : []
      const retryKey = h.player + ':' + key
      if (key && g.blueprintRequests.includes(retryKey)) return
      const result = evaluateBlueprint(g, h, cells)
      if (result.error) return result.error
      if (result.newCells.length) {
        const tradeError = reserveWatchTrade(g, h.player, result.newCells.map(cell => cell.type))
        if (tradeError) return tradeError
      }
      if (receipt) receipt.cells = result.newCells.map(({ i, type }) => ({ i, type }))
      if (result.newCells.length) {
        g.blueprintSerial = Number.isInteger(g.blueprintSerial) ? g.blueprintSerial : 0
        const batch = (g.blueprintBatchSerial =
          (Number.isInteger(g.blueprintBatchSerial) ? g.blueprintBatchSerial : 0) + 1)
        g.blueprintJobs = Array.isArray(g.blueprintJobs) ? g.blueprintJobs : []
        for (const cell of result.newCells) {
          g.blueprintJobs.push({
            id: ++g.blueprintSerial, batch, player: h.player, i: cell.i, type: cell.type,
            kind: 'blueprint', planned: true, request: key,
          })
        }
      }
      if (key) {
        g.blueprintRequests.push(retryKey)
        if (g.blueprintRequests.length > 128) g.blueprintRequests.splice(0, g.blueprintRequests.length - 128)
      }
      return
    }
    if (op === 'remove') {
      if (!Array.isArray(g.blueprintJobs)) g.blueprintJobs = []
      const index = g.blueprintJobs.findIndex(job => job && job.player === h.player &&
        (Number.isInteger(jobId)
          ? job.id === jobId && (i == null || job.i === i)
          : Number.isInteger(i) && job.i === i))
      if (index >= 0) {
        g.blueprintJobs.splice(index, 1)
        return
      }
      if (Number.isInteger(i)) {
        const other = g.blueprintJobs.find(job => job && job.i === i)
        if (other && other.player !== h.player) return 'Not your plan'
      }
      return
    }
    if (op === 'cancel') {
      const list = Array.isArray(ids) ? ids : []
      const request = typeof requestId === 'string' || typeof requestId === 'number'
        ? String(requestId).slice(0, 80) : ''
      if ((!list.length && !request) || list.length > MAX_BLUEPRINT_CELLS * 2)
        return 'Choose plans to cancel'
      const drop = new Set(list.filter(Number.isInteger))
      const canceled = []
      g.blueprintJobs = (g.blueprintJobs ?? []).filter(job => {
        if (job?.player !== h.player || !(drop.has(job.id) || (request && job.request === request))) return true
        canceled.push({ i: job.i, type: job.type })
        return false
      })
      if (receipt) receipt.cells = canceled
      return
    }
    return 'Unknown blueprint action'
  }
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
  if (kind === 'repair' && isBuilderType(h.type)) {
    const target = g.allies.find(u => u.structure && u.id === id)
    if (!target || target.hp >= target.max) return 'Choose a damaged allied structure'
    if (isAct1(g) && (!act1Battlefield(g) || !Number.isInteger(target.i) || sectorOf(g, target.i) !== g.frontier))
      return 'Structures in earlier lands stay on guard'
    if (!near(target, h.a, h.b, rules.wave.buildRange, g.width)) return 'Move closer to repair'
    if (g.gold < 5) return 'Need 5 gold'
    cancelTowerMove(g, h.player)
    if (h.rush != null) cancelRushForTower(g, h.rush)
    g.gold -= 5
    target.hp = Math.min(target.max, target.hp + 35)
    return
  }
  if (kind === 'relocate' || kind === 'relocateTower' || kind === 'moveTower') {
    if (h.type !== WORKER) return 'Worker required'
    if (g.towerMove) return 'A tower move is already in progress'
    const towerId = Number.isInteger(id) ? id : Number.isInteger(target) ? target : null
    const dest = Number.isInteger(i) ? i : Number.isInteger(to) ? to : null
    const check = relocatePreview(g, h, towerId, dest, { pending: null })
    if (check.error) return check.error
    const tower = g.towers.find(t => t.id === towerId)
    replaceOrders(h)
    g.towerMove = { id: tower.id, player: h.player, from: tower.i, to: dest, stage: 'approach' }
    h.orders.push({ kind: 'relocate', id: tower.id, to: dest })
    return
  }
  if (kind === 'rush') {
    if (h.type !== WORKER) return 'Worker required'
    const towerId = Number.isInteger(id) ? id : Number.isInteger(target) ? target : null
    const error = rushTargetError(g, h, towerId)
    if (error) return error
    if (queue && busy(h)) return enqueue(h, { kind: 'rush', id: towerId })
    cancelTowerMove(g, h.player)
    replaceOrders(h)
    h.orders.push({ kind: 'rush', id: towerId })
    h.rush = towerId
    return
  }
  if (kind === 'focus' || kind === 'focusFire' || kind === 'clearFocus') {
    if (h.type !== WORKER) return 'Worker required'
    const clearing = kind === 'clearFocus' || action === 'clear' || clear === true ||
      target === null || enemyId === null
    const targetId = enemyId !== undefined ? enemyId : (target !== undefined ? target : id)
    const rawEntries = []
    if (Array.isArray(towers)) {
      if (!towers.length || towers.length > g.towers.length) return 'Choose a tower'
      for (const raw of towers) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
            !Number.isInteger(raw.i) || !Number.isInteger(raw.type) || !Number.isInteger(raw.level))
          return 'Invalid selection'
        rawEntries.push({ id: raw.id, i: raw.i, type: raw.type, level: raw.level })
      }
    } else if (Array.isArray(selection)) {
      const idList = Array.isArray(towerIds) ? towerIds : Array.isArray(ids) ? ids : []
      if (!selection.length || selection.length > g.towers.length ||
          (idList.length && idList.length !== selection.length)) return 'Choose a tower'
      for (const [n, entry] of selection.entries()) {
        if (!Array.isArray(entry) || entry.length !== 3) return 'Invalid selection'
        rawEntries.push({ id: idList[n], i: entry[0], type: entry[1], level: entry[2] })
      }
    } else if (Array.isArray(towerIds) || Array.isArray(ids)) {
      const idList = Array.isArray(towerIds) ? towerIds : ids
      if (!idList.length || idList.length > g.towers.length) return 'Choose a tower'
      for (const towerId of idList) {
        const t = g.towers.find(candidate => candidate.id === towerId)
        if (!t) return 'Selection changed'
        rawEntries.push(towerEntry(t))
      }
    } else if (Number.isInteger(i)) {
      const t = g.towers.find(candidate => candidate.i === i)
      if (!t) return 'Choose a tower'
      rawEntries.push(towerEntry(t))
    } else return 'Choose a tower'
    if (!rawEntries.length || rawEntries.length > g.towers.length) return 'Choose a tower'
    const byId = new Map(g.towers.filter(t => Number.isInteger(t.id)).map(t => [t.id, t]))
    const seen = new Set()
    const selected = []
    for (const entry of rawEntries) {
      if (!Number.isInteger(entry.id)) return 'Tower ID required'
      const t = byId.get(entry.id)
      if (!t || t.i !== entry.i || t.type !== entry.type || (t.level ?? 0) !== entry.level)
        return 'Selection changed'
      if (seen.has(t)) continue
      if (isAct1(g) && !act1TowerActive(g, t)) return 'Towers in earlier lands stay on guard'
      if (t.fixed) return 'Fixed device'
      if (towerMoving(g, t)) return 'Tower is relocating'
      if (t.building > 0) return 'Tower is still building'
      seen.add(t)
      selected.push(t)
    }
    if (!clearing) {
      if (!Number.isInteger(targetId)) return 'Choose an enemy'
      const unit = g.units.find(u => u.id === targetId && u.hp > 0)
      if (!unit || unit.reachedKeep || unit.structure || !isVisible(g, unit.i)) return 'Target unavailable'
      for (const t of selected) t.focusId = targetId
    } else {
      for (const t of selected) delete t.focusId
    }
    return
  }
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
    // Engineers must submit the displayed quote, even for one tower.
    if (isBlueprintType(h.type) && (planner !== true || !Array.isArray(towers) ||
        towers.some(t => !Number.isInteger(t?.id)) || phase == null ||
        !Number.isFinite(amount) || (kind === 'sell' && !Number.isFinite(loss))))
      return 'Use the tower planner'
    return manage(g, kind, i, selection, { towers, amount, loss, phase, planner })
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
  if (isBlueprintType(h.type)) return 'Use the blueprint tool'
  if (rush === true && h.type !== WORKER) return 'Worker required'
  if (queue) {
    const planned = planPreview(g, i, type, h)
    if (typeof planned === 'string') return planned
    const tradeError = reserveWatchTrade(g, h.player, type)
    if (tradeError) return tradeError
    return enqueue(h, { kind, i, type, planned: true, ...(rush === true ? { rush: true } : {}) })
  }
  const next = preview(g, i, type, h)
  if (typeof next === 'string') return next
  const tradeError = reserveWatchTrade(g, h.player, type)
  if (tradeError) return tradeError
  cancelTowerMove(g, h.player)
  replaceOrders(h)
  if (!inBuildRange(g, h, i))
    return enqueue(h, { kind, i, type, ...(rush === true ? { rush: true } : {}) })
  const tower = placeTower(g, h, i, type, next)
  if (rush === true && tower) {
    h.orders.push({ kind: 'rush', id: tower.id })
    h.rush = tower.id
  }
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
  if (spell.attack || spell.magic) {
    const stats = heroStats(target), gear = item(target)
    const armor = Math.min(95, (stats.armor ?? 0) + (gear.armor ?? 0))
    const resist = Math.min(95, (stats.resist ?? 0) + (gear.resist ?? 0))
    const attack = spell.attack ? spell.attack + (bonus?.attack ?? 0) : 0
    const magic = spell.magic ? spell.magic + (bonus?.magic ?? 0) : 0
    const raw = (attack * (100 - armor) + magic * (100 - resist)) / 100
    const dealt = Math.max(1, Math.round(raw * vulnFactor(target)))
    target.hp = Math.max(0, target.hp - absorb(target, dealt))
  }
  if (!(target.hp > 0)) {
    heroDown(g, target)
    return
  }
  if (spell.slow > 0 && spell.slowTicks > 0) {
    target.slow = Math.max((target.slowTicks ?? 0) > 0 ? target.slow ?? 0 : 0, spell.slow)
    target.slowTicks = Math.max(target.slowTicks ?? 0, Math.round(spell.slowTicks))
  }
  if (spell.vuln > 0 && spell.vulnTicks > 0) {
    target.vuln = Math.max((target.vulnTicks ?? 0) > 0 ? target.vuln ?? 0 : 0, spell.vuln)
    target.vulnTicks = Math.max(target.vulnTicks ?? 0, Math.round(spell.vulnTicks))
  }
}

// Hero skills can catch other friendly heroes in their area, line or landing
// burst. Builders and the caster are excluded.
function applyFriendlyHits(g, caster, spell, hits) {
  if (!hits.length) return
  const bonus = item(caster)
  for (const target of hits) hurtFriendlyHero(g, caster, target, spell, bonus)
}

function friendlyHeroes(g, caster) {
  return (g.party ?? []).filter(p => p !== caster && isNamedHero(p) && p.active && !p.respawn && p.hp > 0)
}

function applyHits(g, h, spell, hits, center) {
  const bonus = item(h)
  for (const u of hits) {
    if (u.locked || u.warded || !(u.hp > 0)) continue
    if (spell.attack || spell.magic) characterDamage(g, h, u, spell, bonus)
    if (!(u.hp > 0)) continue
    if (!u.structure && !u.arenaBoss) {
      if (spell.stun > 0) u.stun = Math.max(u.stun ?? 0, Math.round(spell.stun))
      if (spell.slow > 0 && spell.slowTicks > 0) {
        u.slow = Math.max((u.slowTicks ?? 0) > 0 ? u.slow ?? 0 : 0, spell.slow)
        u.slowTicks = Math.max(u.slowTicks ?? 0, Math.round(spell.slowTicks))
      }
    }
    if (spell.vuln > 0 && spell.vulnTicks > 0) {
      u.vuln = Math.max((u.vulnTicks ?? 0) > 0 ? u.vuln ?? 0 : 0, spell.vuln)
      u.vulnTicks = Math.max(u.vulnTicks ?? 0, Math.round(spell.vulnTicks))
    }
  }
  if (spell.pull > 0)
    for (const u of hits) if (!u.task && !u.structure && !u.locked && u.hp > 0) pullTarget(g, u, center, spell.pull)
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

export function placeTower(g, h, i, type, next, { robot = false } = {}) {
  if (isAct1(g) && (!act1Battlefield(g) || sectorOf(g, i) !== g.frontier)) return
  const spent = rules.towers[type].levels[0].cost
  const special = specialAt(g, i)
  const health = rules.wave.towerHealth
  const tower = {
    id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
    i, type, hp: health, max: health, level: 0, spent, ready: g.tick,
    rangeBonus: special?.range ?? 0,
    ...(robot ? { robot: true } : {}),
  }
  const buildTicks = isThreeWatches(g) && towerTrade(type)
    ? (g.threeWatches?.tuning?.newPlanBuildTicks ?? 40)
    : buildTime(g)
  Object.assign(tower, { owner: h.player, epoch: g.epoch, building: buildTicks })
  g.towers.push(tower)
  g.gold -= spent
  g.next = next
  return tower
}

function busy(h) {
  return h.destination || h.target != null || h.orders.length
}

function enqueue(h, order) {
  if (h.orders.length >= 64) return 'Command queue full'
  h.orders.push(order)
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
