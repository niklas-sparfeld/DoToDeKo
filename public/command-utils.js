// Shared command dispatch helpers. Command families return UNHANDLED when the
// command kind belongs elsewhere so act can keep its exact ordering and still
// distinguish a successful undefined result from an unhandled kind.
export const UNHANDLED = Symbol('unhandled command')

export function busy(h) {
  return h.destination || h.target != null || h.orders.length
}

export function enqueue(h, order) {
  if (h.orders.length >= 64) return 'Command queue full'
  h.orders.push(order)
}

// Legacy role handlers (camp/ranger) still read the broad execution details
// object. Build the same shape from a command without exposing destructured
// fields that were not present before.
export function commandDetails(command) {
  const {
    kind, mode, area, world, map, input, i, selection, type = 0, difficulty, a, b, id, slot = 0,
    to, target, queue = false, nearest = false, paused, self: _self, yaw, pitch, approach: _approach,
    suspended, ticks, follow, priority, pingKind, action, requestId, epoch, land, cells, ids, jobId,
    towers, amount, loss, phase, planner, towerIds, enemyId, clear, rush, site, spawn, ...extra
  } = command
  return { ...extra, action, requestId, id, amount, loss, phase, clear, rush, site, spawn, target, to, a, b }
}
