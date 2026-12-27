// gold remains the total for saves, checkpoints and economy reports.
// Only the unreserved remainder is available to every seat.
export const personalGold = (g, player) => g?.personalGold?.[player] ?? 0

export function sharedGold(g) {
  let shared = g?.gold ?? 0
  for (const seat in g?.personalGold) shared -= g.personalGold[seat]
  return shared
}

export function availableGold(g, player) {
  return sharedGold(g) + personalGold(g, player)
}

export function awardBounty(g, amount, player) {
  if (!(amount > 0)) return
  g.gold += amount
  // Unattributed kills (including allied creeps) fund the team in full.
  if (!Number.isInteger(player) || player <= 0) return
  g.personalGold ??= {}
  g.personalGold[player] = personalGold(g, player) + amount / 2
}

export function spendGold(g, player, cost) {
  if (!(cost >= 0 && availableGold(g, player) >= cost)) return false
  const own = personalGold(g, player)
  if (own > 0) g.personalGold[player] = Math.max(0, own - cost)
  g.gold -= cost
  return true
}
