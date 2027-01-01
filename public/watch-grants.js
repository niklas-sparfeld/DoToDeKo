import { pushNotice } from './notices.js'

// The combat clock stops during planning. The saved index identifies the
// next unpaid delivery, including on the tick a checkpoint is restored.
function grantTick({ tuning, nextGrant = 0 }) {
  const at = (tuning.grantFirstTick ?? 200) + nextGrant * Math.max(1, tuning.grantEveryTicks ?? 200)
  return at <= (tuning.grantLastTick ?? 6800) ? at : Infinity
}

export function nextWatchGrant(state) {
  if (!state) return null
  const at = grantTick(state)
  if (!Number.isFinite(at)) return null
  return {
    at, inTicks: Math.max(0, at - (state.combatTicks ?? 0)),
    gold: state.tuning.grantGold, slots: state.tuning.grantSlots,
  }
}

export function payWatchGrants(g, state, defaultGold) {
  while (state.combatTicks >= grantTick(state)) {
    const gold = state.tuning.grantGold ?? defaultGold
    const slots = state.tuning.grantSlots ?? 4
    state.tuning.slots = (state.tuning.slots ?? 0) + slots
    g.gold = (g.gold ?? 0) + gold
    state.nextGrant = (state.nextGrant ?? 0) + 1
    pushNotice(g, {
      kind: 'bonus', code: 'watchSupply', params: { gold, slots },
      text: 'Watch supplies · +' + gold + ' gold, +' + slots + ' team slots',
    })
  }
}
