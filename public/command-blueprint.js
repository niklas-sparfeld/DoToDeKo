// Engineer Blueprint command family: batch placement/removal/cancellation and
// held blueprint movement. Public entry remains act; batch validation lives
// here beside the command so callers can inspect accepted cells and retries.
import { availableGold, spendGold } from './gold.js'
import { rules, heroStats } from './config.js'
import {
  isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, isForestBoard, sectorStart, sectorEnd, fieldCell, boardHeight,
} from './world.js'
import { isBlueprintType } from './builders.js'
import { MAX_BLUEPRINT_CELLS } from './blueprint.js'
import {
  plannedBuilds, constructionBoundsError, constructionCellError, constructionTowerError,
  constructionSlotError, crossingError, inBuildRange, greatwoodPlacementError,
} from './construction.js'
import { routeFor, walkRoute } from './pathing.js'
import { pointOpen } from './navigation.js'
import { blockedSite } from './light.js'
import { threeWatchesPlacementError, threeWatchesPlacementWarning } from './three-watches.js'
import { forkedPathPlacementError, forkedPathPlacementWarning, forkedPathRoutePreview } from './forked-path.js'
import { reserveWatchTrade, watchAuraCoverage } from './watch-trades.js'
import { engineerRobotUsage } from './blueprint-jobs.js'
import { moveDestination } from './relocate.js'
import { halt, replaceOrders } from './units.js'
import { UNHANDLED } from './command-utils.js'
const isBranchWorld = g => isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)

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
  const width = g.width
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
    const bounds = constructionBoundsError(g, raw.i)
    if (bounds) return blueprintError(result, bounds)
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
    const cellError = constructionCellError(g, i)
    if (cellError) return blueprintError(result, cellError, cell)
    const towerError = constructionTowerError(g, type, h.player)
    if (towerError) return blueprintError(result, towerError, cell)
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
  const slotError = constructionSlotError(g, h.player, result.newCells.length)
  if (slotError) {
    for (const cell of result.newCells) cell.state = 'blocked'
    return blueprintError(result, slotError)
  }
  const reserved = new Set([...plans.map(p => p.i), ...result.newCells.map(c => c.i)])
  const towers = [
    ...g.towers,
    ...plans.map(p => ({ i: p.i, type: p.type })),
    ...result.newCells.map(c => ({ i: c.i, type: c.type })),
  ]
  const next = routeFor(g, towers, sectorEnd(g), false)
  if (isForestBoard(g)) {
    const paths = walkRoute(g, sectorEnd(g), towers, true)
    reserved.delete(undefined)
    const blocked = isThreeWatches(g)
      ? threeWatchesPlacementError(g, towers, paths, next)
      : isBranchWorld(g)
        ? forkedPathPlacementError(g, towers, paths, next)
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
  const paths = walkRoute(g, sectorEnd(g), towers, isForestBoard(g))
  const blocked = isForestBoard(g) ? null : blockedSite(g, paths)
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
  const budget = { gold: g.gold, personalGold: { ...g.personalGold } }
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
    if (availableGold(budget, player) < price || crossingError(g, cell.i)) {
      if (fresh) cell.state = 'waiting'
    } else if (!fleet.free) {
      if (fresh) cell.state = 'robot'
    } else if (inBuildRange(g, fleet.owner, cell.i)) {
      fleet.free--
      spendGold(budget, player, price)
    }
  }
  result.robotWaiting = result.newCells.filter(cell => cell.state === 'robot').length
  result.goldWaiting = result.newCells.filter(cell => cell.state === 'waiting').length
  result.waiting = result.newCells.some(cell => cell.state === 'waiting' || cell.state === 'robot')
  if (isThreeWatches(g) || isBranchWorld(g)) {
    const warning = result.newCells
      .map(cell => isBranchWorld(g)
        ? forkedPathPlacementWarning(g, cell.i, cell.type)
        : threeWatchesPlacementWarning(g, cell.i, cell.type))
      .find(Boolean)
    if (warning) result.warning = warning
    const coverage = result.newCells
      .map(cell => {
        const cov = watchAuraCoverage(g, cell.i, cell.type)
        return cov ? { i: cell.i, type: cell.type, ...cov } : null
      })
      .filter(Boolean)
    if (coverage.length) result.coverage = coverage
    if (isBranchWorld(g) && result.newCells.length) {
      const first = result.newCells[0]
      const preview = forkedPathRoutePreview(g, next, first.i, first.type)
      if (preview) {
        Object.defineProperty(result, 'routePreview', { value: preview, enumerable: false, configurable: true })
        Object.defineProperty(result, 'routes', { value: preview.routes, enumerable: false, configurable: true })
        Object.defineProperty(result, 'covered', { value: preview.covered, enumerable: false, configurable: true })
      }
    }
  }
  return result
}

export function runBlueprintCommand(g, command, h, receipt) {
  const { kind } = command
  if (kind === 'blueprintMove') {
    const { a, b, paused } = command
    if (!isBlueprintType(h.type)) return 'Blueprint builder required'
    const length = Math.hypot(a, b)
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(length)) return 'Invalid direction'
    if (paused || !length) {
      if (h.blueprintMove) halt(h)
      delete h.blueprintMove
      return
    }
    // Held input expires after 400 ms even if the release never arrives.
    replaceOrders(h)
    h.blueprintMove = { a: a / length, b: b / length, ticks: 8 }
    return
  }
  if (kind !== 'blueprint') return UNHANDLED
  const { action, epoch, land, requestId, cells, jobId, i, ids } = command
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
