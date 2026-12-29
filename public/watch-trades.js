import { rebalancedForest } from './forest-layout.js'
// Watch trades and local aura derivation for The Three Watches. Pure,
// serializable-state helpers shared by simulation, actions, bots and UI.
import { rules } from './config.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'

export const isWatchWorld = g => isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
export const watchTradeState = g => isThreeWatches(g) ? g?.threeWatches : isForkedPath(g) ? g?.forkedPath : isIronwood(g) ? g?.ironwood : isGatheringStorm(g) ? g?.gatheringStorm : null
export const isCombinedComponent = (g, tower) => (isIronwood(g) || isGatheringStorm(g)) && tower && (tower.weapon != null || tower.borrowed === true)
export const towerAuraActive = (g, tower) => {
  if (!tower || !(tower.hp == null || tower.hp > 0)) return false
  if (tower.building > 0 || isCombinedComponent(g, tower)) return false
  const move = g.towerMove
  if (move && move.id === tower.id && move.stage === 'carry') return false
  return true
}

export const WATCH_TRADE_IDS = Object.freeze(['rigger', 'bowyer', 'bellfounder'])

export function watchTrades(g) {
  return watchTradeState(g)?.tuning?.trades ?? rules.wave.threeWatches?.trades ?? []
}

export function watchTrade(id) {
  return watchTrades(null).find(trade => trade.id === id) ?? null
}

export function watchSupport(g) {
  const state = watchTradeState(g)
  return rebalancedForest(g) ? state?.support : null
}

export function supportTowerIndices(g) {
  const support = watchSupport(g)
  if (!support) return []
  const aura = watchTrade(support.loan)?.aura
  return rules.towers.flatMap((tower, type) =>
    (aura && tower.id === aura) || (support.eye && tower.detect) ? [type] : [])
}

export const isResonatorDetector = (g, type) =>
  rebalancedForest(g) && isWatchWorld(g) && rules.towers[type]?.id === 'resonator'

export function watchTowerAura(g, type) {
  const aura = towerAura(type)
  return aura && isResonatorDetector(g, type) ? { ...aura, kind: 'detect', value: aura.radius } : aura
}

export function ordinaryTowerCount() {
  return (rules.towers ?? []).filter(tower => !tower.trade).length
}

export function towerTrade(type) {
  return rules.towers?.[type]?.trade ?? null
}

// Trade towers stay explicit: an unlocked seat may use any trade until it
// reserves one, while a locked or chosen plan admits only matching posts.
export function tradeTowerAllowed(g, player, type) {
  if (!isWatchWorld(g)) return true
  if (supportTowerIndices(g).includes(type)) return true
  if (rebalancedForest(g) && rules.towers[type]?.detect) return false
  const trade = towerTrade(type)
  if (!trade) return true
  const value = watchTradeState(g)?.trades?.[String(player)] ?? null
  const locked = tradeLocked(g, player)
  if (value == null) return !locked
  return value === trade
}

export function tradeTowerIndices(g, player) {
  if (!isWatchWorld(g)) return []
  const value = watchTradeState(g)?.trades?.[String(player)] ?? null
  if (!value) return []
  return (rules.towers ?? []).flatMap((tower, index) => tower.trade === value ? [index] : [])
}

export function towerAura(type) {
  return rules.towers?.[type]?.levels?.[0]?.aura ?? null
}

export function isAuraTower(type) {
  return !!towerAura(type)
}

export function isAttackTower(type) {
  const def = rules.towers?.[type]
  if (!def || def.trade && def.role === 'aura') return false
  return def.levels?.some(level => (level.attack ?? 0) > 0 || (level.magic ?? 0) > 0)
}

export function tradeFor(g, seat) {
  const state = watchTradeState(g)
  if (!state) return null
  const value = state.trades?.[String(seat)]
  return WATCH_TRADE_IDS.includes(value) ? value : null
}

export function tradeLocked(g, seat) {
  return !!watchTradeState(g)?.lockedTrades?.[String(seat)]
}

export function tradePlanError(g, player, type) {
  if (!isWatchWorld(g)) return null
  if (supportTowerIndices(g).includes(type)) return null
  const trade = towerTrade(type)
  if (!trade) return null
  const chosen = tradeFor(g, player)
  if (tradeLocked(g, player)) {
    if (chosen === trade) return null
    return 'Trade locked'
  }
  if (chosen && chosen !== trade) return 'Trade does not match this plan'
  return null
}

// Lock a seat's trade on the first specialist reservation (or aura plan). A
// seat with no prior pick adopts the matching trade.
export function reserveWatchTrade(g, player, types) {
  const state = watchTradeState(g)
  if (!state) return null
  const trades = [...new Set((Array.isArray(types) ? types : [types])
    .filter(type => !supportTowerIndices(g).includes(type))
    .map(type => towerTrade(type)).filter(Boolean))]
  if (!trades.length) return null
  if (trades.length > 1) return 'Trade does not match this plan'
  const trade = trades[0]
  const chosen = tradeFor(g, player)
  if (tradeLocked(g, player)) {
    if (chosen !== trade) return 'Trade locked'
    return null
  }
  if (chosen && chosen !== trade) return 'Trade does not match this plan'
  state.trades[String(player)] = trade
  state.lockedTrades[String(player)] = true
  return null
}

export function chooseWatchTrade(g, player, id) {
  const state = watchTradeState(g)
  if (!state) return 'Action unavailable'
  if (!WATCH_TRADE_IDS.includes(id)) return 'Unknown trade'
  if (tradeLocked(g, player)) return 'Trade locked'
  state.trades[String(player)] = id
  return undefined
}

export function lockWatchTrades(g) {
  const state = watchTradeState(g)
  if (!state) return
  const seats = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0 && h.active !== false) seats.add(h.player)
  // Count explicit picks first, even when their seat deploys later.
  const counts = new Map(WATCH_TRADE_IDS.map(id => [id, 0]))
  for (const seat of seats) {
    const id = tradeFor(g, seat)
    if (id) counts.set(id, counts.get(id) + 1)
  }
  for (const seat of [...seats].sort((a, b) => a - b)) {
    if (!tradeFor(g, seat)) {
      const pick = WATCH_TRADE_IDS.reduce((a, b) => counts.get(a) <= counts.get(b) ? a : b)
      state.trades[seat] = pick
      counts.set(pick, counts.get(pick) + 1)
    }
    state.lockedTrades[seat] = true
  }
  if (rebalancedForest(g) && !state.support) {
    const picked = WATCH_TRADE_IDS.filter(id => counts.get(id) > 0)
    state.support = {
      loan: isThreeWatches(g) && picked.length === 1 ? (picked[0] === 'rigger' ? 'bowyer' : 'rigger') : null,
      eye: !picked.includes('bellfounder'),
    }
  }
}

function auraActive(g, tower) {
  return towerAuraActive(g, tower)
}

// Derive every active aura's effect on allied attack towers of every owner.
// Center-to-center distance is inclusive; identical bonuses apply once while
// different bonus kinds combine. Coverage is never stored in saved state.
export function deriveWatchAuras(g, excludeTile = null) {
  const bonuses = new Map()
  if (!g || !Array.isArray(g.towers)) return bonuses
  const radius = watchTradeState(g)?.tuning?.auraRadius ??
    rules.wave.threeWatches?.auraRadius ?? rules.wave.forkedPath?.auraRadius ??
    rules.wave.ironwood?.auraRadius ?? rules.wave.gatheringStorm?.auraRadius ?? 3
  const width = g.width ?? 155
  const auras = []
  for (const tower of g.towers) {
    if (!tower || tower.fixed || tower.i === excludeTile || !auraActive(g, tower)) continue
    const aura = watchTowerAura(g, tower.type)
    if (!aura) continue
    const col = tower.i % width, row = Math.floor(tower.i / width)
    auras.push({ tower, aura, col, row })
  }
  const markTrades = rebalancedForest(g) && isThreeWatches(g)
  const attackTowers = g.towers.filter(t => t && isAttackTower(t.type) &&
    (t.hp == null || t.hp > 0) && !t.fixed && !(t.building > 0) &&
    !isCombinedComponent(g, t))
  for (const tower of attackTowers) {
    const col = tower.i % width, row = Math.floor(tower.i / width)
    let range = 0, delayReduction = 0, damage = 0
    let rangeSeen = false
    const trades = new Set()
    for (const { tower: source, aura, col: ac, row: ar } of auras) {
      if (Math.hypot(col - ac, row - ar) > radius) continue
      if (markTrades) trades.add(towerTrade(source.type))
      if (aura.kind === 'range') {
        if (!rangeSeen) { range += aura.value; rangeSeen = true }
      } else if (aura.kind === 'delay') delayReduction = Math.max(delayReduction, aura.value)
      else if (aura.kind === 'damage') damage = Math.max(damage, aura.value)
    }
    if (range || delayReduction || damage || trades.size)
      bonuses.set(tower.id ?? tower.i, { range, delayReduction, damage, ...(trades.size ? { trades: [...trades] } : {}) })
  }
  return bonuses
}

export function towerAuraBonus(g, tower) {
  if (!g || !tower || !Array.isArray(g.towers)) return null
  return deriveWatchAuras(g).get(tower.id ?? tower.i) ?? null
}

export function towerDelayWithAura(g, tower, baseDelay, bonus = towerAuraBonus(g, tower)) {
  if (!bonus?.delayReduction) return baseDelay
  return Math.max(1, Math.ceil(baseDelay * (1 - bonus.delayReduction)))
}

export function towerDamageWithAura(g, tower, stats, bonus = towerAuraBonus(g, tower)) {
  const factor = 1 + (bonus?.damage ?? 0)
  const trades = rebalancedForest(g) && isThreeWatches(g)
    ? [...new Set([towerTrade(tower.type), ...(bonus?.trades ?? [])].filter(Boolean))] : []
  if (!(factor > 1) && !trades.length) return stats
  return {
    ...stats,
    attack: (stats.attack ?? 0) * factor,
    magic: (stats.magic ?? 0) * factor,
    ...(trades.length ? { tradeMarks: trades } : {}),
  }
}

// Coverage report for placement previews and hover inspection: which allied
// towers an aura at a site reaches, planned versus active, and which already
// receive the same bonus from another post.
export function watchAuraCoverage(g, tile, type) {
  const aura = watchTowerAura(g, type)
  if (!aura || !Number.isInteger(tile)) return null
  const width = g.width ?? 155
  const col = tile % width, row = Math.floor(tile / width)
  const radius = aura.radius ?? watchTradeState(g)?.tuning?.auraRadius ?? 3
  const active = [], planned = []
  for (const tower of g.towers ?? []) {
    if (!tower || !isAttackTower(tower.type) || tower.fixed || isCombinedComponent(g, tower)) continue
    const tc = tower.i % width, tr = Math.floor(tower.i / width)
    if (Math.hypot(tc - col, tr - row) > radius) continue
    const activeTower = auraActive(g, tower)
    if (activeTower) active.push(tower)
    else planned.push(tower)
  }
  for (const job of g.blueprintJobs ?? []) {
    if (!job || !isAttackTower(job.type)) continue
    const jc = job.i % width, jr = Math.floor(job.i / width)
    if (Math.hypot(jc - col, jr - row) <= radius) planned.push(job)
  }
  for (const h of g.party ?? []) {
    for (const order of h.orders ?? []) {
      if (!order || order.kind !== 'build' || !isAttackTower(order.type)) continue
      const oc = order.i % width, or = Math.floor(order.i / width)
      if (Math.hypot(oc - col, or - row) <= radius)
        planned.push({ type: order.type, i: order.i, player: h.player, order })
    }
  }
  const redundant = []
  const bonuses = deriveWatchAuras(g, tile)
  for (const tower of active) {
    const bonus = bonuses.get(tower.id ?? tower.i)
    if (aura.kind === 'range' && bonus?.range) redundant.push(tower)
    else if (aura.kind === 'delay' && bonus?.delayReduction) redundant.push(tower)
    else if (aura.kind === 'damage' && bonus?.damage) redundant.push(tower)
  }
  const affected = [
    ...active.map(tower => ({ tower, active: true })),
    ...planned.map(tower => ({ tower, active: false })),
  ]
  return {
    tile, kind: aura.kind, radius, value: aura.value,
    active, planned, affected, redundant,
    count: affected.length,
  }
}
