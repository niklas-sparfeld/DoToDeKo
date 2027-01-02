import { orderQueue } from './command-groups.js'
import { defenseState } from './defense-routes.js'
// Shared state helpers for moving one completed tower during a wave.
import { halt } from './units.js'

export function moveDestination(g, side) {
  return defenseState(g, side).towerMove?.to ?? null
}

export function towerMoving(g, t) {
  return !!t && Number.isInteger(t.id) && defenseState(g, t.side).towerMove?.id === t.id
}

export function towerSilenced(g, t) {
  return towerMoving(g, t) && defenseState(g, t.side).towerMove.stage === 'carry'
}

export function combatMoveAvailable(g, side) {
  return g?.phase !== 'play' || !defenseState(g, side).combatMoveUsed
}

export function combatMoveLabel(g) {
  if (g?.phase === 'play') return g?.combatMoveUsed ? 'No combat moves left' : '1 combat move left'
  return 'Planning · 1 combat move'
}

// Cancel a pending move without touching the surviving tower at its source.
// The destination reservation disappears immediately and the source is active.
export function cancelTowerMove(g, player = null, { clearOrders: clear = true } = {}) {
  const state = defenseState(g, g.maul?.seatSides[player])
  const move = state.towerMove
  if (!move || (player != null && move.player !== player)) return false
  state.towerMove = null
  if (clear) {
    for (const h of g.party ?? []) {
      if (h.player !== move.player) continue
      const orders = orderQueue(g, h)
      const index = orders?.findIndex(o => o.kind === 'relocate')
      if (!(index >= 0)) continue
      orders.splice(index, 1)
      if (!orders.length) halt(h)
    }
  }
  return true
}

export function cancelRushForTower(g, towerId) {
  for (const h of g.party ?? []) {
    if (h.rush === towerId) delete h.rush
    const orders = orderQueue(g, h) ?? []
    if (orders.some(o => o.kind === 'rush' && o.id === towerId)) {
      for (let i = orders.length - 1; i >= 0; i--)
        if (orders[i].kind === 'rush' && orders[i].id === towerId) orders.splice(i, 1)
      if (!orders.length) halt(h)
    }
  }
}
