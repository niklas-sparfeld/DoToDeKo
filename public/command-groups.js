// Membership lives on the actor. A group owns one ordered sequence, while
// each marcher advances its own cursor. No references to live JS objects
// survive a tick, so snapshots can be cloned or round-tripped through JSON.
const orderLimit = 64

export function appendOrder(queue, order) {
  if (queue.length >= orderLimit) return 'Command queue full'
  queue.push(order)
}

export function createCommandGroups() {
  return { serial: 0, queues: {} }
}

export function assignGroup(g, members, orders = []) {
  const groups = g.commandGroups
  const id = ++groups.serial
  groups.queues[id] = orders
  for (const actor of members) {
    actor.commandGroup = id
    actor.orderIndex = 0
  }
}

// Worlds without group commands and client projections have local queues.
// Builder orders are exclusive to one actor (including site reservations).
export function orderQueue(g, actor) {
  return g?.commandGroups ? g.commandGroups.queues[actor.commandGroup] : actor.orders
}

export function currentOrder(g, actor) {
  return orderQueue(g, actor)[actor.orderIndex ?? 0]
}

// Only singleton builders consume the head immediately. Marchers leave
// shared orders in place until the slowest remaining member has advanced.
export function finishOrder(g, actor) {
  const queue = orderQueue(g, actor)
  if (currentOrder(g, actor)?.kind !== 'march') queue.shift()
  else if (actor.orderIndex + 1 < queue.length) actor.orderIndex++
  else return false
  return true
}

export function marchGoal(g, unit) {
  return currentOrder(g, unit)?.goalTile
}

// Run after removals and reassignment. A fast member may already be on the
// next leg, so discard only the prefix completed by every remaining member.
export function compactGroups(g) {
  const { queues } = g.commandGroups
  const offsets = new Map()
  for (const roster of [g.party, g.units]) for (const actor of roster) {
    const id = actor.commandGroup
    offsets.set(id, Math.min(offsets.get(id) ?? Infinity, actor.orderIndex))
  }
  for (const key of Object.keys(queues)) {
    const offset = offsets.get(Number(key))
    if (offset == null) delete queues[key]
    else if (offset) queues[key].splice(0, offset)
  }
  for (const u of g.units) if (u.orderIndex) u.orderIndex -= offsets.get(u.commandGroup)
}

// The caller supplies authoritative side and available routes. Resolve and
// authorize the entire selection before changing any membership. An append
// preserves each selected cohort's remaining work, even after it has split.
export function orderMarch(g, side, ids, goalTile, routes, { append = false } = {}) {
  if (!Array.isArray(ids) || !ids.length || !ids.every(id => Number.isSafeInteger(id) && id > 0) ||
      !Number.isInteger(side)) return false
  const stop = goalTile === null
  const next = routes.get(goalTile)
  if (stop ? append : !next || next[goalTile] !== goalTile) return false
  const wanted = new Set(ids)
  const members = g.units.filter(u => wanted.has(u.id))
  if (wanted.size !== ids.length || members.length !== ids.length ||
      members.some(u => u.side !== side || !(u.hp > 0) || u.reachedKeep ||
        (!stop && (!(next[u.i] >= 0) || !(next[u.to] >= 0))))) return false

  // Appending must preserve a complete route between successive destinations.
  if (append && members.some(u => {
    const previous = orderQueue(g, u)?.at(-1)
    return previous && !(next[previous.goalTile] >= 0)
  })) return false
  const cohorts = new Map()
  for (const u of members) {
    const key = append ? u.commandGroup : null
    if (!cohorts.has(key)) cohorts.set(key, [])
    cohorts.get(key).push(u)
  }
  const plans = []
  for (const [id, actors] of cohorts) {
    const start = id ? Math.min(...actors.map(u => u.orderIndex)) : 0
    const orders = id ? g.commandGroups.queues[id].slice(start) : []
    if (!stop && appendOrder(orders, { kind: 'march', goalTile })) return false
    plans.push({ actors, orders, indices: actors.map(u => id ? u.orderIndex - start : 0) })
  }
  for (const { actors, orders, indices } of plans) {
    assignGroup(g, actors, orders)
    actors.forEach((u, i) => {
      u.orderIndex = indices[i]
      if (stop) u.moving = false
      else if (orders.length === 1 && u.p === 0) u.to = next[u.i]
    })
  }
  compactGroups(g)
  return true
}

export function validCommandGroups(g, validBuilderOrder, validMarchOrder) {
  const groups = g.commandGroups
  if (!Number.isSafeInteger(groups?.serial) || groups.serial < 0 || groups.serial === Number.MAX_SAFE_INTEGER ||
      !groups.queues || typeof groups.queues !== 'object' || Array.isArray(groups.queues)) return false
  const owners = new Map()
  for (const roster of [g.party, g.units]) for (const actor of roster) {
    const { commandGroup: id, orderIndex: index } = actor
    if (!Number.isSafeInteger(id) || id < 1 || id > groups.serial ||
        !Number.isInteger(index) || index < 0 || 'orders' in actor || 'goalTile' in actor) return false
    const queue = groups.queues[id]
    if (!Array.isArray(queue) || queue.length > orderLimit) return false
    const builder = roster === g.party
    const owner = owners.get(id)
    if (owner && (builder || owner.builder || owner.side !== actor.side)) return false
    if (builder ? index !== 0 : index >= Math.max(1, queue.length)) return false
    if (!owner) {
      if (!queue.every(o => o && typeof o === 'object' &&
          (builder ? validBuilderOrder(actor, o) : validMarchOrder(actor, o)))) return false
      owners.set(id, { builder, side: actor.side })
    }
  }
  return owners.size === Object.keys(groups.queues).length
}
