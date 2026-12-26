// Act I local-economy helpers shared by simulation, UI, server and bots.
// Every rule here is gated on the serialized local-economy flag, used by both
// Journey and world-selected Endless; legacy games keep cumulative rules.
import { rules } from './config.js'
import { sectorOf } from './world.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { usesBuildingShares, buildingSlotUsage, hasBuildingSlot } from './building-slots.js'
import { t, content } from './i18n.js'

export const isAct1 = g =>
  (g?.mode === 'journey' || g?.mode === 'endless') &&
  g?.act1Economy === 1 && !isGreatwood(g) && !isThreeWatches(g)

export const act1GoldFor = g =>
  Number.isInteger(g?.frontier) && g.frontier >= 1 && g.frontier <= 10
    ? rules.wave.act1Gold?.[g.frontier - 1] ?? 0
    : 0

export const act1SlotsFor = g =>
  Number.isInteger(g?.frontier) && g.frontier >= 1 && g.frontier <= 10
    ? rules.wave.act1Slots?.[g.frontier - 1] ?? 0
    : 0

// A funded battlefield is the current construction world before the gates
// open. Timberwatch is a ticket battle and Camp has no local construction.
export const act1Battlefield = g =>
  isAct1(g) && !g.gates && !g.camp && g.area !== 'camp' &&
  g.frontier >= 1 && g.frontier <= 10 && g.frontier !== 5

export const act1Funded = g => act1Battlefield(g) && act1GoldFor(g) > 0

export const act1TowerActive = (g, t) =>
  !isAct1(g) || (act1Battlefield(g) && sectorOf(g, t.i) === g.frontier)

export const act1OldTower = (g, t) => isAct1(g) && !act1TowerActive(g, t)

export function act1LocalTowers(g) {
  if (!act1Battlefield(g)) return []
  return g.towers.filter(t => !t.fixed && sectorOf(g, t.i) === g.frontier)
}

// Every queued local build reserves one shared team slot until it is canceled,
// skipped or starts construction. `ignore` excludes the executing order once.
export function act1Reservations(g, ignore) {
  if (!act1Battlefield(g)) return 0
  let count = 0
  for (const h of g.party ?? [])
    for (const order of h.orders ?? [])
      if (order && order !== ignore && order.kind === 'build' &&
          Number.isInteger(order.i) && sectorOf(g, order.i) === g.frontier)
        count++
  for (const job of g.blueprintJobs ?? [])
    if (job && job !== ignore && Number.isInteger(job.i) && sectorOf(g, job.i) === g.frontier)
      count++
  return count
}

export function act1TeamUsage(g, ignore) {
  if (usesBuildingShares(g)) {
    const usage = buildingSlotUsage(g, ignore)
    const cap = usage?.team.cap ?? act1SlotsFor(g)
    const used = usage?.team.built ?? 0
    const queued = usage?.team.reserved ?? 0
    return { used, queued, cap, free: Math.max(0, cap - used - queued) }
  }
  const used = act1LocalTowers(g).length
  const queued = act1Reservations(g, ignore)
  const cap = act1SlotsFor(g)
  return { used, queued, cap, free: Math.max(0, cap - used - queued) }
}

export function act1HasSlot(g, ignore, player) {
  if (usesBuildingShares(g)) {
    if (Number.isInteger(player)) return hasBuildingSlot(g, player, 1, ignore)
    const usage = buildingSlotUsage(g, ignore)
    return !!usage && usage.seats.length > 0 && usage.team.free > 0
  }
  const { used, queued, cap } = act1TeamUsage(g, ignore)
  return used + queued < cap
}

export function act1LandTitle(g, i) {
  const depth = sectorOf(g, i)
  const entry = rules.progression?.[depth - 1]
  return entry
    ? content('progression', entry.id, 'title', entry.title)
    : t('act1.theWatch')
}

export function act1GuardingLabel(g, tower) {
  const title = act1LandTitle(g, tower.i)
  return t('act1.guarding', { land: /^The /.test(title) ? title[0].toLowerCase() + title.slice(1) : title })
}
