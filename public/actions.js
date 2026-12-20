import { aimPoint, endpoints, lineRay, lineContact, circleRay, blastOrigin, exposed } from './attack-ray.js'
import { pointOpen, sweep, overlapsSite, reachablePoint } from './navigation.js'
import {
  rules, heroStats, skill, skillDef, skillRank, skillRankLevel, skillId, item, refund,
  loadHeroProgress, saveHeroProgress, meetHeroes, itemKind, emptyCooldowns, INVENTORY_SIZE,
} from './config.js'
import {
  isNamedHero, itemAt, freeSlot, placeItem, takeItem, spawnGroundItem, removeGroundItem,
  ensureGroundItems, GIVE_RANGE, PICKUP_REACH, DROP_RANGE,
} from './inventory.js'
import { availableCharacters, isHeroChoice, heroesAvailable, towerLimit, levelLimit, pending, ruinTile } from './expedition.js'
import { blockedSite, lightReady } from './light.js'
import { campAction, newCamp, rifleInput } from './camp.js'
import { rangerSkill, resetRangerKit, clearPlayerRangerSkills } from './rifle-skills.js'
import { characterDamage, near } from './combat.js'
import {
  W, H, x, y, cell, worldCell, fieldCell, fieldTile, position, sectorStart, sectorEnd, specialAt, buildableAt, laneAt, sectorOf,
} from './world.js'
import { isAct1, act1Battlefield, act1TowerActive, act1TeamUsage, act1HasSlot } from './act1.js'
import { isBlueprintType, isBuilderType } from './builders.js'
import { MAX_BLUEPRINT_CELLS } from './blueprint.js'
import { routeFor, refreshRaiderRoute, walkRoute, closestGround, displaceMarcher, stepLength } from './pathing.js'
import { halt, clearOrders, replaceOrders, revive, station } from './units.js'
import { reap } from './rewards.js'
import { addPing } from './ping.js'
import {
  onward, resolveMode, checkpoints, install, saveCheckpoint, restoreCheckpoint, fresh, buildingCap, buildTime,
  builtBuilds, beginWave,
} from './state.js'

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
    return isHeroChoice(type) && !choices.some(isHeroChoice) ? 'Meet the Wardens first' : 'Choose an available character'
  let h = g.party.find(p => p.player === player)
  const alive = !!h && !h.respawn
  if (alive && h.type === type) return 'Redeploy first'
  // Journey objectives can require leaving construction for a combat role.
  const leavingForCombat = g.mode === 'journey' && !isBuilderType(type)
  if (g.phase === 'play' && h && h.type !== type && !leavingForCombat &&
      (isBlueprintType(h.type) || isBlueprintType(type)))
    return 'Builder choice is locked during a wave'
  if (isHeroChoice(type) && g.party.some(p => p !== h && p.type === type)) return 'Already taken'
  if (!h) {
    h = {
      player, active: true, respawn: 0, cool: [0, 0, 0, 0], ready: 0,
      level: 1, xp: 0, points: 1, learned: {},
    }
    g.party.push(h)
  } else saveHeroProgress(g, h)
  // Giving up a living character (or choosing after an explicit redeploy)
  // starts the respawn wait when the new character is selected.
  const wasDown = h.respawn < 0
  const switching = alive
  const wasRanger = h.type === 'ranger'
  if (switching) {
    halt(h)
    h.hp = 0
  }
  if (type !== 'ranger' && wasRanger) clearPlayerRangerSkills(g, player)
  clearOrders(h)
  clearBlueprintJobs(g, player)
  h.type = type
  if (type === 'ranger') {
    delete h.inventory
    delete h.itemCool
    Object.assign(h, { team: 0, slot: player, z: 0, vz: 0, yaw: -Math.PI / 2, pitch: 0, input: null, cooldown: 0 })
    if (!wasRanger) resetRangerKit(h)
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
  if (wasDown || switching) h.respawn = g.phase === 'plan' ? 0 : rules.wave.respawn
  else if (h.respawn && g.phase === 'plan') h.respawn = 0
  if (!h.respawn) revive(g, h)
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

export function preview(g, i, type = 0, builder, ignoreOrder) {
  if (!Number.isInteger(i) || i < 0 || i >= g.width * H || !buildableAt(g, i))
    return laneAt(g, i) ? ravineHint : 'No construction here'
  const landError = constructionLandError(g, i)
  if (landError) return landError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  if (isAct1(g) ? !act1HasSlot(g, ignoreOrder)
    : builtBuilds(g, builder.player) >= buildingCap(g, builder.player)) return 'Building limit reached'
  if (!Number.isInteger(type) || !rules.towers[type]) return 'Unknown tower'
  if (type >= towerLimit(g)) return 'Copy the building plans first'
  const plans = plannedBuilds(g, ignoreOrder)
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i))
    return 'Occupied tile'
  if (g.gold < rules.towers[type].levels[0].cost) return 'Need more gold'
  const crossing = crossingError(g, i)
  if (crossing) return crossing
  const towers = [...g.towers, { i, type }]
  const next = routeFor(g, towers, sectorEnd(g), false)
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
  if (!Number.isInteger(i) || i < 0 || i >= g.width * H || !buildableAt(g, i))
    return laneAt(g, i) ? ravineHint : 'No construction here'
  const landError = constructionLandError(g, i)
  if (landError) return landError
  if (!isBuilderType(builder?.type) || builder.respawn) return 'Builder required'
  const plans = plannedBuilds(g)
  if (isAct1(g)) {
    if (!act1HasSlot(g)) return 'Building limit reached'
  } else {
    const planned = plans.filter((o) => o.player === builder.player).length
    if (builtBuilds(g, builder.player) + planned >= buildingCap(g, builder.player)) return 'Building limit reached'
  }
  if (!Number.isInteger(type) || !rules.towers[type]) return 'Unknown tower'
  if (type >= towerLimit(g)) return 'Copy the building plans first'
  if (g.towers.some((t) => t.i === i) || plans.some((o) => o.i === i))
    return 'Occupied tile'
  const reserved = new Set([...plans.map((o) => o.i), i])
  const towers = [...g.towers, ...plans.map((o) => ({ i: o.i, type: o.type })), { i, type }]
  const next = routeFor(g, towers, sectorEnd(g), false)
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
  const width = g.width, tiles = width * H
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
    const landError = constructionLandError(g, i)
    if (landError) return blueprintError(result, landError, cell)
    if (!Number.isInteger(type) || !rules.towers[type])
      return blueprintError(result, 'Unknown tower', cell)
    if (type >= towerLimit(g))
      return blueprintError(result, 'Copy the building plans first', cell)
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
    result.newCells.push(cell)
  }
  result.slots = result.newCells.length
  result.cost = result.newCells.reduce((sum, cell) =>
    sum + (rules.towers[cell.type]?.levels?.[0]?.cost ?? 0), 0)
  if (!result.newCells.length) return result
  if (isAct1(g)) {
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
  if (next[sectorStart(g)] < 0 ||
      g.units.some(u => !u.task && !u.structure && Number.isInteger(u.i) &&
        !reserved.has(u.i) && !reserved.has(u.to) &&
        ((Number.isInteger(u.to) && next[u.to] < 0) || next[u.i] < 0))) {
    for (const cell of result.newCells) cell.state = 'blocked'
    return blueprintError(result, 'Keep a path open')
  }
  const paths = walkRoute(g, sectorEnd(g), towers)
  const blocked = blockedSite(g, paths)
  if (blocked) {
    for (const cell of result.newCells) cell.state = 'blocked'
    return blueprintError(result, blocked)
  }
  for (const p of g.party) if (p.active && !p.respawn) {
    if (reserved.has(p.i) || reserved.has(p.to)) continue
    const goal = p.destination && fieldCell(...p.destination, width)
    if (paths[p.i] < 0 || paths[p.to] < 0 ||
        (p.destination && !reserved.has(goal) && !pointOpen(g, paths, ...p.destination))) {
      for (const cell of result.newCells) cell.state = 'blocked'
      return blueprintError(result, 'Keep ' + heroStats(p).name + ' connected')
    }
  }
  result.distant = result.newCells.filter(cell => !inBuildRange(g, h, cell.i)).length
  let budget = g.gold
  for (const cell of [...(g.blueprintJobs ?? []), ...result.newCells].sort(blueprintOrder)) {
    const price = rules.towers[cell.type].levels[0].cost
    if (budget >= price && !crossingError(g, cell.i)) budget -= price
    else if (cell.state === 'new') cell.state = 'waiting'
  }
  result.waiting = result.newCells.some(cell => cell.state === 'waiting')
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

function manage(g, kind, i, selection) {
  // Compare the displayed types and levels before spending shared gold.
  if (selection === undefined) {
    const t = g.towers.find((t) => t.i === i)
    if (!t) return 'Choose a tower'
    selection = [[i, t.type, t.level]]
  }
  if (!Array.isArray(selection) || !selection.length || selection.length > g.towers.length)
    return 'Choose a tower'
  const remaining = new Map(g.towers.map((t) => [t.i, t]))
  const towers = []
  for (const entry of selection) {
    if (!Array.isArray(entry) || entry.length !== 3) return 'Invalid selection'
    const [tile, type, level] = entry
    const t = remaining.get(tile)
    if (!t || t.type !== type || t.level !== level) return 'Selection changed'
    if (isAct1(g) && !act1TowerActive(g, t)) return 'Towers in earlier lands stay on guard'
    if (t.fixed) return 'Fixed device'
    remaining.delete(tile)
    towers.push(t)
  }
  const { cost, sale } = towerTotals(g, towers)
  if (kind === 'sell') {
    g.gold += sale
    g.towers = [...remaining.values()]
    refreshRaiderRoute(g)
    return
  }
  if (!cost) return 'Maximum level'
  if (g.gold < cost) return 'Need more gold'
  g.gold -= cost
  for (const t of towers) {
    const next = rules.towers[t.type].levels[t.level + 1]
    if (!next || t.level + 1 >= levelLimit(g)) continue
    t.spent += next.cost
    t.level++
  }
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
  { kind, mode, area, world, map, input, i, selection, type = 0, a, b, id, slot = 0, to, target, queue = false, nearest = false, paused, self: selfCast = false, yaw, pitch, approach: approachCast = false, suspended, ticks, follow, priority, pingKind, action, requestId, epoch, land, cells, ids, jobId },
  _role,
  player,
  receipt,
) {
  const h = g.party.find(p => p.player === player)
  if (kind === 'pause') {
    if (g.phase === 'lost') return 'Round over'
    g.paused = typeof paused === 'boolean' ? paused : !g.paused
    if (g.paused) for (const p of g.party) delete p.blueprintMove
    return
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
  if (g.gates && g.depth === 5 && !g.outing && ['west', 'east'].includes(type)) {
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
    if (g.phase === 'lost') return 'Round over'
    if (g.camp) return 'No wave to start'
    if (g.phase !== 'plan') return 'Wave already started'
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
    return campAction(g, player, kind, type, input, slot, yaw, pitch)
  }
  if (g.phase === 'lost') {
    if (kind !== 'reset') return 'Round over'
    if (g.mode === 'journey') restoreCheckpoint(g)
    else install(g, fresh(g.mode, 1, undefined, g.difficulty, g.area, g.world,
      { blueprint: g.blueprint === true }))
    return
  }
  if (kind === 'deploy') return deploy(g, player, type)
  if (!h) return 'Deploy first'
  if (h.type === 'ranger' && kind !== 'redeploy') {
    if (kind === 'rangerSkill') return rangerSkill(g, h, slot, yaw, pitch)
    if (kind !== 'campInput') return 'Rifleman controls only'
    if (h.respawn) return 'Deploy first'
    return rifleInput(h, input, g.light.time ?? 0)
  }
  if (kind === 'discover') {
    if (!pending(g) || slot !== g.frontier ||
        (slot <= 3 && i !== ruinTile(g, slot))) return 'No discovery here'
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
    clearOrders(h)
    clearBlueprintJobs(g, h.player)
    h.hp = 0
    h.respawn = -1
    return
  }
  if (kind === 'stop') {
    replaceOrders(h)
    return
  }
  if (kind === 'hold') {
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
    g.gold -= 5
    target.hp = Math.min(target.max, target.hp + 35)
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
    if (isBuilderType(h.type) && g.units.find(u => u.id === id)?.task === 'pin') return 'A hero must break the pin'
    if (queue && busy(h)) return enqueue(h, { kind, id })
    // Reissuing an attack retargets an in-flight windup without resetting its
    // release tick or next-ready cooldown. A move/stop still cancels it.
    const winding = h.windup
    replaceOrders(h)
    h.target = id
    if (winding) h.windup = { ...winding, target: id }
    return
  }
  if (kind === 'upgrade' || kind === 'sell') return manage(g, kind, i, selection)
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
  if (queue) {
    const planned = planPreview(g, i, type, h)
    if (typeof planned === 'string') return planned
    return enqueue(h, { kind, i, type, planned: true })
  }
  const next = preview(g, i, type, h)
  if (typeof next === 'string') return next
  replaceOrders(h)
  if (!inBuildRange(g, h, i))
    return enqueue(h, { kind, i, type })
  placeTower(g, h, i, type, next)
}

export function attackError(g, id) {
  const target = g.units.find(u => u.id === id)
  if (!Number.isInteger(id) || !target) return 'Target gone'
  if (target.locked) return 'Destroy the outer tower first'
  if (target.warded) return 'Shielded until the winch'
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

function applyHits(g, h, spell, hits, center) {
  const bonus = item(h)
  for (const u of hits) {
    if (u.task === 'pin' || u.locked || u.warded || !(u.hp > 0)) continue
    if (spell.attack || spell.magic) characterDamage(g, h, u, spell, bonus)
    if (!(u.hp > 0)) continue
    if (!u.structure) {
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
  const hits = []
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
    g.shots.push({ ...endpoints({ from, end }), radius: spell.radius, ...visual })
  } else {
    const ray = circleRay(g, aimPoint(g, h), point)
    const origin = blastOrigin(ray)
    center = [ray.end.a, ray.end.b]
    for (const u of g.units)
      if (u.hp > 0 && exposed(g, origin, u, spell.radius)) hits.push(u)
    const travel = ray.from === ray.end ? {} : endpoints(ray)
    g.shots.push({ ...travel, point: center, targetZ: ray.end.z, radius: spell.radius, ...visual })
  }
  applyHits(g, h, spell, hits, center)
  applySelf(g, h, spell, center)
  h.cool[slot] = spell.delay
  reap(g)
}

export function placeTower(g, h, i, type, next) {
  if (isAct1(g) && (!act1Battlefield(g) || sectorOf(g, i) !== g.frontier)) return
  const spent = rules.towers[type].levels[0].cost
  const special = specialAt(g, i)
  const health = rules.wave.towerHealth
  const tower = {
    id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
    i, type, hp: health, max: health, level: 0, spent, ready: g.tick,
    rangeBonus: special?.range ?? 0,
  }
  Object.assign(tower, { owner: h.player, epoch: g.epoch, building: buildTime(g) })
  g.towers.push(tower)
  g.gold -= spent
  g.next = next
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
