// Per-player building slots in each new-version world. Act I and Greatwood
// share one configured world total split evenly among deployed seats.
import { rules } from './config.js'
import { sectorOf } from './world.js'
import { isGreatwood } from './greatwood-map.js'

// Versioned rule flag on runs created after the split was introduced. Legacy
// fields keep their original unrestricted or cumulative behavior.
export const usesBuildingShares = g =>
  g?.buildingShares === 1 && g.mode === 'journey' && g.routeVersion === 1 && g.act1Economy === 1

const isAct1World = g =>
  g?.mode === 'journey' && g?.act1Economy === 1 && !isGreatwood(g)

const act1SlotsFor = g =>
  Number.isInteger(g?.frontier) && g.frontier >= 1 && g.frontier <= 10
    ? rules.wave.act1Slots?.[g.frontier - 1] ?? 0
    : 0

const act1Battlefield = g =>
  isAct1World(g) && !g.gates && !g.camp && g.area !== 'camp' &&
  g.frontier >= 1 && g.frontier <= 10 && g.frontier !== 5

export function buildingSlotScope(g) {
  if (!usesBuildingShares(g)) return null
  if (isGreatwood(g)) {
    return {
      kind: 'greatwood',
      total: g.greatwood?.tuning?.slots ?? rules.wave.greatwood?.slots ?? 20,
      active: true,
      towers: (g.towers ?? []).filter(t => t && !t.fixed),
      local: () => true,
    }
  }
  if (!isAct1World(g)) return null
  const active = act1Battlefield(g)
  return {
    kind: 'act1',
    total: act1SlotsFor(g),
    active,
    towers: active
      ? (g.towers ?? []).filter(t => t && !t.fixed && sectorOf(g, t.i) === g.frontier)
      : [],
    local: i => Number.isInteger(i) && sectorOf(g, i) === g.frontier,
  }
}

export function deployedSeatList(g) {
  const seats = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0) seats.add(h.player)
  return [...seats].sort((a, b) => a - b)
}

export function allocateShares(seats, total) {
  const count = seats.length
  if (!count) return new Map()
  const base = Math.floor(total / count)
  const extra = total % count
  return new Map(seats.map((seat, index) => [seat, base + (index < extra ? 1 : 0)]))
}

function addReservation(g, scope, ignore, player, i, state) {
  if (!scope.active || !scope.local(i)) return
  state.team.reserved++
  const row = state.bySeat.get(player)
  if (row) row.reserved++
}

// Derive per-seat and team usage together from standing towers and every
// queued build order or blueprint ghost in the active world. `ignore` excludes
// one executing order or job once while its placement is validated.
export function buildingSlotUsage(g, ignore = null) {
  const scope = buildingSlotScope(g)
  if (!scope) return null
  const seats = deployedSeatList(g)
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
  for (const h of g.party ?? []) {
    for (const order of h.orders ?? []) {
      if (!order || order === ignore || order.kind !== 'build' || !Number.isInteger(order.i)) continue
      addReservation(g, scope, ignore, h.player, order.i, { team, bySeat })
    }
  }
  for (const job of g.blueprintJobs ?? []) {
    if (!job || job === ignore || !Number.isInteger(job.i) || !Number.isInteger(job.player)) continue
    addReservation(g, scope, ignore, job.player, job.i, { team, bySeat })
  }
  team.used = team.built + team.reserved
  team.free = Math.max(0, team.cap - team.used)
  team.excess = Math.max(0, team.used - team.cap)
  for (const row of rows) {
    row.used = row.built + row.reserved
    row.free = Math.max(0, row.cap - row.used)
    row.excess = Math.max(0, row.used - row.cap)
  }
  return { scope, total: scope.total, seats, rows, bySeat, team }
}

export function buildingShareCap(g, player) {
  const usage = buildingSlotUsage(g)
  if (!usage) return 0
  if (!Number.isInteger(player)) return 0
  return usage.bySeat.get(player)?.cap ?? 0
}

// Placement needs room in both the owner's share and the world team total.
export function hasBuildingSlot(g, player, count = 1, ignore = null) {
  if (!Number.isInteger(count) || count < 0) return false
  const usage = buildingSlotUsage(g, ignore)
  if (!usage || !usage.seats.length) return false
  const row = usage.bySeat.get(player)
  if (!row) return false
  return row.free >= count && usage.team.free >= count
}

export function buildingSlotError(g, player, count = 1, ignore = null) {
  return hasBuildingSlot(g, player, count, ignore) ? null : 'Building limit reached'
}
