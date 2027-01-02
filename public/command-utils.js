import { orderQueue, appendOrder } from './command-groups.js'
// Shared command dispatch helpers. Command families return UNHANDLED when the
// command kind belongs elsewhere so act can keep its exact ordering and still
// distinguish a successful undefined result from an unhandled kind.
export const UNHANDLED = Symbol('unhandled command')

export function busy(g, h) {
  return h.destination || h.target != null || orderQueue(g, h).length
}

export function enqueue(g, h, order) {
  return appendOrder(orderQueue(g, h), order)
}

// Camp and Rifleman role handlers read the broad execution details object.
// Build the same shape from a command without exposing destructured fields
// that were not present before.
export function commandDetails(command) {
  const {
    kind, mode, area, world, map, input, i, selection, type = 0, difficulty, a, b, id, slot = 0,
    to, target, queue = false, nearest = false, paused, self: _self, yaw, pitch, approach: _approach,
    suspended, ticks, follow, priority, pingKind, action, requestId, epoch, land, cells, ids, jobId,
    towers, amount, loss, phase, planner, towerIds, enemyId, clear, rush, site, spawn, ...extra
  } = command
  return { ...extra, action, requestId, id, amount, loss, phase, clear, rush, site, spawn, target, to, a, b }
}
