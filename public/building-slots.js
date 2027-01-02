import { orderQueue } from './command-groups.js'
// Per-player building slots in each new-version world. Act I and Greatwood
// share one configured world total split evenly among deployed seats.
import { rules } from './config.js'
import { isForestBoard, hasCampaignEconomy } from './world.js'
import { isGreatwood, greatwoodSlotTotal } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'

// Campaign and route-selected worlds split one world budget evenly across
// deployed seats. Practice area boards keep their cumulative personal budgets.
export const usesBuildingShares = g =>
  g?.mode === 'maul' || (hasCampaignEconomy(g) &&
  (g.mode === 'journey' || g.mode === 'endless' || isForestBoard(g)))

// Act I's local economy and slot budget are shared by act1.js and this module;
// keep their single definition here so slot scope cannot drift.
export const isAct1 = g =>
  (g?.mode === 'journey' || g?.mode === 'endless') &&
  hasCampaignEconomy(g) && !isForestBoard(g)

export const act1SlotsFor = g =>
  Number.isInteger(g?.frontier) && g.frontier >= 1 && g.frontier <= 10
    ? rules.wave.act1Slots?.[g.frontier - 1] ?? 0
    : 0

export const act1Battlefield = g =>
  isAct1(g) && !g.camp && g.area !== 'camp' &&
  g.frontier >= 1 && g.frontier <= 10 && g.frontier !== 5

export const threeWatchesSlotTotal = g =>
  Math.max(0, Number.isFinite(g?.threeWatches?.tuning?.slots)
    ? g.threeWatches.tuning.slots
    : rules.wave.threeWatches?.slots ?? 24)

export const forkedPathSlotTotal = g =>
  Math.max(0, Number.isFinite(g?.forkedPath?.tuning?.slots)
    ? g.forkedPath.tuning.slots
    : rules.wave.forkedPath?.slots ?? 36)

export const ironwoodSlotTotal = g =>
  Math.max(0, Number.isFinite(g?.ironwood?.tuning?.slots)
    ? g.ironwood.tuning.slots
    : rules.wave.ironwood?.slots ?? 40)

export const gatheringStormSlotTotal = g =>
  Math.max(0, Number.isFinite(g?.gatheringStorm?.tuning?.slots)
    ? g.gatheringStorm.tuning.slots
    : rules.wave.gatheringStorm?.slots ?? 36)

// Shared control follows team membership. The builder's seat only assigns
// credit and personal slot usage, including after a seat change.
export function controlsTower(g, actor, tower) {
  return g.mode !== 'maul' || (Number.isInteger(actor?.side) && tower.side === actor.side)
}

export function buildingSlotScope(g, side = g.maul?.viewerSide ?? 0) {
  if (!usesBuildingShares(g)) return null
  if (g?.mode === 'maul') {
    return {
      kind: 'maul',
      side,
      total: Math.max(0, rules.wave.maul?.buildingSlots ?? 12),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed && t.side === side),
      local: () => true,
    }
  }
  if (isThreeWatches(g)) {
    return {
      kind: 'three-watches',
      total: threeWatchesSlotTotal(g),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (isForkedPath(g)) {
    return {
      kind: 'forked-path',
      total: forkedPathSlotTotal(g),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (isIronwood(g)) {
    return {
      kind: 'ironwood',
      total: ironwoodSlotTotal(g),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (isGatheringStorm(g)) {
    return {
      kind: 'gathering-storm',
      total: gatheringStormSlotTotal(g),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (isGreatwood(g)) {
    return {
      kind: 'greatwood',
      total: greatwoodSlotTotal(g),
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (!isAct1(g)) return null
  const active = act1Battlefield(g)
  return {
    kind: 'act1',
    total: act1SlotsFor(g),
    active,
    towers: active ? (g.towers ?? []).filter(t => t && !t.fixed) : [],
    local: () => true,
  }
}

export function deployedSeatList(g, side = g.maul ? g.maul.viewerSide ?? 0 : undefined) {
  const seats = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0 && (side == null || h.side === side)) seats.add(h.player)
  return [...seats].sort((a, b) => a - b)
}

export function allocateShares(seats, total) {
  const count = seats.length
  if (!count) return new Map()
  const base = Math.floor(total / count)
  const extra = total % count
  return new Map(seats.map((seat, index) => [seat, base + (index < extra ? 1 : 0)]))
}

// Derive per-seat and team usage together from standing towers and every
// queued build order or blueprint ghost in the active world. `ignore` excludes
// one executing order or job once while its placement is validated.
export function buildingSlotUsage(g, ignore = null, player) {
  const scope = buildingSlotScope(g, g.maul?.seatSides[player])
  if (!scope) return null
  return slotUsageForScope(g, scope, ignore)
}

// The HUD also shows the same breakdown for cumulative personal budgets.
// Those saves still use their original placement rules.
export function slotUsageForScope(g, scope, ignore = null) {
  const seats = deployedSeatList(g, scope.side)
  const caps = allocateShares(seats, scope.total)
  const rows = seats.map(seat => ({
    seat, cap: caps.get(seat) ?? 0, built: 0, reserved: 0, used: 0, free: 0, excess: 0,
  }))
  const bySeat = new Map(rows.map(row => [row.seat, row]))
  const team = { cap: scope.total, built: 0, reserved: 0, used: 0, free: 0, excess: 0 }
  for (const tower of scope.towers) {
    team.built++
    const row = Number.isInteger(tower.owner) ? bySeat.get(tower.owner) : null
    if (row) row.built++
  }
  let reservedBy = null
  function reserve(order, player) {
    if (!scope.active || !Number.isInteger(order.i) || !scope.local(order.i)) return
    if (order === ignore) {
      reservedBy = player
      return
    }
    team.reserved++
    const row = bySeat.get(player)
    if (row) row.reserved++
  }
  for (const h of g.party ?? []) {
    if (scope.side != null && h.side !== scope.side) continue
    for (const order of orderQueue(g, h) ?? [])
      if (order?.kind === 'build') reserve(order, h.player)
  }
  for (const job of g.blueprintJobs ?? [])
    if (Number.isInteger(job?.player)) reserve(job, job.player)
  team.used = team.built + team.reserved
  team.free = Math.max(0, team.cap - team.used)
  team.excess = Math.max(0, team.used - team.cap)
  for (const row of rows) {
    row.used = row.built + row.reserved
    row.free = Math.max(0, row.cap - row.used)
    row.excess = Math.max(0, row.used - row.cap)
  }
  return { scope, total: scope.total, seats, rows, bySeat, team, reservedBy }
}

export function buildingShareCap(g, player) {
  const usage = buildingSlotUsage(g, null, player)
  if (!usage) return 0
  if (!Number.isInteger(player)) return 0
  return usage.bySeat.get(player)?.cap ?? 0
}

// Placement needs room in both the owner's share and the world team total.
export function hasBuildingSlot(g, player, count = 1, ignore = null) {
  if (!Number.isInteger(count) || count < 0) return false
  const usage = buildingSlotUsage(g, ignore, player)
  if (!usage?.scope.active) return false
  const row = usage.bySeat.get(player)
  if (!row) return false
  // A membership change can shrink a share mid-queue. Only the exact
  // accepted order or ghost can convert its reservation above that share.
  if (ignore != null) return count === 1 && usage.reservedBy === player && usage.team.free >= 1
  return usage.team.free >= count && row.free >= count
}

export function buildingSlotError(g, player, count = 1, ignore = null) {
  return hasBuildingSlot(g, player, count, ignore) ? null : 'Building limit reached'
}
