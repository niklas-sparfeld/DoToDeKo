import { rebalancedForest } from './forest-layout.js'
import { forestTuning } from './forest-tuning.js'
// World 15 · The Gathering Storm simulation module: a recurring visible
// deployment army, secret round additions, ready/commit rounds, a short reveal
// and a timed release into the shared maze. Permanent deployment records stay
// separate from transient combat units.
import { rules, enemy, heroStats } from './config.js'
import {
  x, y, position, boardTiles, boardHeight, sectorEnd, mapAt, worldCell,
  greatwoodEntryTile, greatwoodKeepTile, hashSeed, seededRandom,
  isGatheringStorm, GATHERING_STORM_ID, GATHERING_STORM_VERSION,
  GATHERING_STORM_ROADS, GATHERING_STORM_ENTRIES, GATHERING_STORM_STRIP,
  formationPosition, deploymentSlot,
} from './world.js'
import { pushNotice } from './notices.js'
import { stepLength } from './pathing.js'
import { isVisible } from './explore.js'
import { clearBuilderCombat } from './builder-health.js'
import { lockWatchTrades } from './watch-trades.js'
import { spawnSplitOnDeath } from './forked-path.js'
import {
  recipeState, tickIronwoodEffects, tickIronwoodRecipes, cleanupIronwoodProposals,
} from './ironwood.js'
import { gatheringStormSlotTotal } from './building-slots.js'
import { blankGreatwoodMask, GREATWOOD_MASK_CHARS } from './greatwood-map.js'
import { isBuilderType } from './builders.js'

export const gatheringStormTuning = (g = null) =>
  g?.gatheringStorm?.tuning ?? forestTuning(g, 'gatheringStorm')
export const gatheringStormRounds = (g = null) => {
  const tuning = gatheringStormTuning(g)
  return Array.isArray(tuning.rounds) ? tuning.rounds : []
}
export const gatheringStormFinalRound = (g = null) =>
  Math.max(0, gatheringStormRounds(g).length - 1)
export { gatheringStormSlotTotal }
export const gatheringStormSlots = gatheringStormSlotTotal

function fullMask() {
  return 'f'.repeat(GREATWOOD_MASK_CHARS)
}

export function gatheringStormDifficultyScale(g) {
  const normal = rules.wave.difficulties?.normal?.health ?? 1
  const health = rules.wave.difficulties?.[g?.difficulty]?.health ?? normal
  return health > 0 && normal > 0 ? health / normal : 1
}
function gatheringStormAttackScale(g) {
  const normal = rules.wave.difficulties?.normal?.attack ?? 1
  const attack = rules.wave.difficulties?.[g?.difficulty]?.attack ?? normal
  return attack > 0 && normal > 0 ? attack / normal : 1
}

const ROAD_IDS = GATHERING_STORM_ROADS.map(road => road.id)

function chooseRoads(rng, roads, count) {
  const pool = [...roads]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = rng(i + 1)
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, Math.max(1, Math.min(pool.length, Math.round(count ?? 1))))
}

function resolveGroupOption(rng, spec) {
  if (Array.isArray(spec.options) && spec.options.length) {
    const option = spec.options[rng(spec.options.length)]
    return { type: option.type, count: option.count }
  }
  return { type: spec.type, count: spec.count }
}

function buildSchedule(g, state, rng, initial = true) {
  const tuning = state.tuning
  const slotCursor = new Map(ROAD_IDS.map(id => [id, 0]))
  let groupSerial = state.groupSerial ?? 0
  let order = state.orderSerial ?? 0
  const makeGroup = (type, count, road, extra = {}) => {
    const stats = rules.wave.enemies?.[type]
    if (!stats) return null
    const slot = slotCursor.get(road) ?? 0
    if (slot >= GATHERING_STORM_STRIP.slotsPerRoad) return null
    slotCursor.set(road, slot + 1)
    const placement = deploymentSlot(road, slot)
    return {
      id: ++groupSerial,
      type,
      count: Math.max(1, Math.min(20, Math.round(count ?? 1))),
      road,
      entry: road,
      rank: placement.rank,
      offset: placement.offset,
      order: order++,
      ...extra,
    }
  }
  const initialArmy = []
  for (const spec of tuning.initialArmy ?? []) {
    const option = resolveGroupOption(rng, spec)
    const roads = Array.isArray(spec.roads) ? spec.roads.filter(id => ROAD_IDS.includes(id)) : []
    const road = ROAD_IDS.includes(spec.road) ? spec.road : roads.length ? chooseRoads(rng, roads, 1)[0] : 'center'
    const group = makeGroup(option.type, option.count, road, { revealedRound: 0, starting: true })
    if (group) initialArmy.push(group)
  }
  const rounds = gatheringStormRounds({ gatheringStorm: { tuning } })
  const schedule = []
  const roundHistory = []
  for (let index = 0; index < rounds.length; index++) {
    const definition = rounds[index]
    const additions = []
    const chosenRoadsByRound = []
    for (let gi = 0; gi < (definition.groups ?? []).length; gi++) {
      const spec = definition.groups[gi]
      const option = resolveGroupOption(rng, spec)
      let roads = []
      if (ROAD_IDS.includes(spec.road)) roads = [spec.road]
      else if (Array.isArray(spec.roads) && spec.roads.length) {
        const allowed = spec.roads.filter(id => ROAD_IDS.includes(id))
        if (!allowed.length) roads = ['center']
        else roads = chooseRoads(rng, allowed, spec.choose ?? 1)
      } else if (Number.isInteger(spec.oppositeOf) && spec.oppositeOf >= 0) {
        const prior = new Set((roundHistory[spec.oppositeOf] ?? []).flat())
        const opposite = ['left', 'right'].filter(id => !prior.has(id))
        roads = [opposite.length ? chooseRoads(rng, opposite, 1)[0] : chooseRoads(rng, ['left', 'right'], 1)[0]]
      } else if (Number.isInteger(spec.sameRoadAs) && spec.sameRoadAs >= 0) {
        roads = [...(chosenRoadsByRound[spec.sameRoadAs] ?? ['center'])]
      } else {
        roads = chooseRoads(rng, ROAD_IDS, 1)
      }
      chosenRoadsByRound.push(roads)
      for (const road of roads) {
        const group = makeGroup(option.type, option.count, road, { revealedRound: index, ...(spec.immune ? { immune: spec.immune } : {}) })
        if (group) additions.push(group)
      }
    }
    roundHistory.push(chosenRoadsByRound)
    schedule.push({
      round: index,
      id: definition.id,
      name: definition.name,
      final: !!definition.final,
      groups: additions,
    })
  }
  return { initialArmy, schedule, groupSerial, order, slotCursor }
}

export function newGatheringStormState(g, { completed = false } = {}) {
  const source = forestTuning(g, 'gatheringStorm')
  const explored = fullMask()
  const trades = rules.wave.threeWatches?.trades ?? []
  const tuning = {
    gold: source.gold ?? 440,
    slots: source.slots ?? 38,
    hearts: source.hearts ?? 24,
    roundGold: source.roundGold ?? 60,
    roundSlots: source.roundSlots ?? 2,
    revealTicks: source.revealTicks ?? 50,
    releaseUnitGap: source.releaseUnitGap ?? 5,
    releaseGroupGap: source.releaseGroupGap ?? 8,
    newPlanCost: source.newPlanCost ?? 20,
    newPlanBuildTicks: source.newPlanBuildTicks ?? 40,
    auraRadius: source.auraRadius ?? 3,
    rangeBonus: source.rangeBonus ?? 1,
    delayReduction: source.delayReduction ?? 0.2,
    damageBonus: source.damageBonus ?? 0.2,
    leakSmall: source.leakSmall ?? 1,
    leakHeavy: source.leakHeavy ?? 4,
    weaponFee: source.weaponFee ?? 30,
    recipes: structuredClone(source.recipes ?? rules.wave.ironwood?.recipes ?? []),
    trades: structuredClone(source.trades ?? trades),
    initialArmy: structuredClone(source.initialArmy ?? []),
    rounds: structuredClone(source.rounds ?? []),
  }
  const seed = hashSeed((g?.seed ?? 0) >>> 0, 0x15a7e5)
  const state = {
    version: GATHERING_STORM_VERSION,
    completed: !!completed,
    secured: false,
    explored,
    sight: explored,
    trades: {},
    lockedTrades: {},
    round: 0,
    phase: completed ? 'completed' : 'plan',
    ready: {},
    army: [],
    secret: { seed, schedule: [] },
    groupSerial: 0,
    orderSerial: 0,
    release: [],
    newcomerIds: [],
    highlightUntil: 0,
    revealTicks: 0,
    combatTicks: 0,
    roundCleared: 0,
    bossSpawned: false,
    budgetRound: 0,
    burnFields: [],
    fieldSerial: 0,
    weapons: [],
    weaponSerial: 0,
    recipePlans: [],
    planSerial: 0,
    proposals: [],
    proposalSerial: 0,
    marks: [],
    markSerial: 0,
    pulses: [],
    pulseSerial: 0,
    tuning,
  }
  const generated = buildSchedule(g, state, seededRandom(seed), !completed)
  state.army = generated.initialArmy
  state.secret.schedule = generated.schedule
  state.groupSerial = generated.groupSerial
  state.orderSerial = generated.order
  return state
}

export function gatheringStormGroupById(g, id) {
  return (g?.gatheringStorm?.army ?? []).find(group => group.id === id) ?? null
}

export function gatheringStormRoadOf(group) {
  return GATHERING_STORM_ROADS.find(road => road.id === (group?.road ?? group?.entry)) ?? GATHERING_STORM_ROADS[1]
}

export function gatheringStormEntryTile(g, roadOrGroup) {
  const road = typeof roadOrGroup === 'string'
    ? GATHERING_STORM_ROADS.find(item => item.id === roadOrGroup) ?? GATHERING_STORM_ROADS[1]
    : gatheringStormRoadOf(roadOrGroup)
  return greatwoodEntryTile(g, road.entry)
}

export function gatheringStormGroupRoute(g, group, next = g.next) {
  if (!group) return []
  const entry = gatheringStormEntryTile(g, group)
  const goal = sectorEnd(g)
  const path = []
  const seen = new Set()
  let at = entry
  for (let n = 0; n < boardTiles(g); n++) {
    if (!Number.isInteger(at) || at < 0 || at >= (next?.length ?? 0) || seen.has(at)) break
    seen.add(at)
    path.push(at)
    if (at === goal) break
    const step = next[at]
    if (!Number.isInteger(step) || step < 0 || step === at) break
    at = step
  }
  return path
}

export function gatheringStormGroupPosition(g, group, unitIndex = 0) {
  return formationPosition(g, group, unitIndex)
}

// A read-only, serializable view used by inspection UI and tests. No hidden
// schedule data is read.
export function inspectGatheringStormGroup(g, id) {
  if (!isGatheringStorm(g)) return null
  const state = g.gatheringStorm
  const group = state?.army?.find(item => item.id === id)
  if (!group) return null
  const stats = rules.wave.enemies?.[group.type] ?? {}
  const route = gatheringStormGroupRoute(g, group)
  const entryTile = gatheringStormEntryTile(g, group)
  const abilities = []
  if (stats.shieldField) abilities.push({
    id: 'shieldField', reduction: stats.shieldField.reduction, radius: stats.shieldField.radius,
  })
  if (stats.heal) abilities.push({
    id: 'heal', amount: stats.heal.amount, radius: stats.heal.radius, intervalTicks: stats.heal.intervalTicks,
  })
  if (stats.brood) abilities.push({
    id: 'brood', type: stats.brood.type, count: stats.brood.count, intervalTicks: stats.brood.intervalTicks,
  })
  if (stats.split) abilities.push({ id: 'split', type: stats.split.type, count: stats.split.count })
  if (stats.plate) abilities.push({ id: 'plate', value: stats.plate })
  if (stats.controlResist) abilities.push({ id: 'controlResist', value: stats.controlResist })
  if (stats.boss) abilities.push({ id: 'boss', fatalLeak: true })
  const pending = state.phase === 'fight'
    ? (state.release ?? []).filter(item => item.groupId === group.id).length
    : state.phase === 'completed' ? 0 : group.count
  const alive = state.phase === 'fight'
    ? (g.units ?? []).filter(u => u.group === group.id && u.hp > 0).length : 0
  return {
    id: group.id,
    type: group.type,
    name: stats.name ?? group.type,
    immune: group.immune,
    invisible: stats.invisible === true,
    color: stats.color ?? '#ba3941',
    count: group.count,
    alive,
    pending,
    entry: group.entry ?? group.road,
    road: group.road,
    entryTile,
    rank: group.rank,
    offset: group.offset,
    order: group.order,
    marchingOrder: group.order,
    route,
    routeLength: route.length,
    routeEnd: route.at(-1) ?? null,
    abilities,
    stats: { ...stats },
    revealedRound: group.revealedRound,
    starting: group.starting === true,
    newcomer: isGatheringStormNewcomer(g, group),
  }
}

export function isGatheringStormNewcomer(g, group) {
  const state = g?.gatheringStorm
  if (!state || !group) return false
  if (state.phase !== 'reveal' || (state.newcomerIds ?? []).length === 0) return false
  return (state.newcomerIds ?? []).includes(group.id)
}

// Pending formation models for plan/reveal inspection and while units wait
// behind their entry tile during the release ticks.
export function gatheringStormPendingUnits(g) {
  if (!isGatheringStorm(g)) return []
  const state = g.gatheringStorm
  if (!state || state.phase === 'completed') return []
  const out = []
  if (state.phase === 'fight') {
    for (const item of state.release ?? []) {
      const group = gatheringStormGroupById(g, item.groupId)
      if (!group) continue
      const [a, b] = formationPosition(g, group, item.unitIndex ?? 0)
      out.push({
        groupId: group.id, type: item.type, a, b, count: group.count,
        unitIndex: item.unitIndex ?? 0, newcomer: false, pending: true,
        facing: 0, moving: false,
      })
    }
    return out
  }
  for (const group of state.army ?? []) {
    const newcomer = isGatheringStormNewcomer(g, group)
    for (let n = 0; n < group.count; n++) {
      const [a, b] = formationPosition(g, group, n)
      out.push({
        groupId: group.id, type: group.type, a, b, count: group.count,
        unitIndex: n, newcomer, pending: true, facing: 0, moving: false,
      })
    }
  }
  return out
}

export function pickGatheringStormGroup(g, point, radius = 1.35) {
  if (!isGatheringStorm(g) || !point) return null
  const state = g.gatheringStorm
  if (!state || state.phase === 'completed') return null
  const list = gatheringStormPendingUnits(g)
  let best = null, bestD = Infinity
  for (const unit of list) {
    const d = Math.hypot(unit.a - point[0], unit.b - point[1])
    if (d <= radius && d < bestD) {
      best = gatheringStormGroupById(g, unit.groupId)
      bestD = d
    }
  }
  if (best) return best
  // Also allow selecting an already released group by its live unit.
  for (const unit of g.units ?? []) {
    if (!unit.group) continue
    const [a, b] = position(unit, g.width)
    const d = Math.hypot(a - point[0], b - point[1])
    if (d <= radius && d < bestD) {
      best = gatheringStormGroupById(g, unit.group)
      bestD = d
    }
  }
  return best
}

export function gatheringStormActiveSeats(g) {
  const seats = new Set()
  for (const h of g?.party ?? []) {
    if (!Number.isInteger(h?.player) || h.player <= 0) continue
    if (h.active === false || h.respawn) continue
    if (!isBuilderType(h.type)) continue
    seats.add(h.player)
  }
  return [...seats].sort((a, b) => a - b)
}

export function gatheringStormReadySeats(g) {
  const state = g?.gatheringStorm
  const seats = gatheringStormActiveSeats(g)
  return seats.filter(seat => state?.ready?.[String(seat)] === true)
}

export function clearGatheringStormReady(g) {
  if (!isGatheringStorm(g) || !g.gatheringStorm) return
  g.gatheringStorm.ready = {}
}

export function setGatheringStormReady(g, seat, ready = true) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state) return 'Action unavailable'
  if (state.secured) return 'Patrol secured'
  if (state.phase !== 'plan') return 'Round locked'
  if (!Number.isInteger(seat) || seat <= 0) return 'Missing player'
  const active = gatheringStormActiveSeats(g)
  if (!active.includes(seat)) return 'Builder required'
  state.ready ??= {}
  if (ready) state.ready[String(seat)] = true
  else delete state.ready[String(seat)]
  // Drop readiness for seats that are no longer active.
  for (const key of Object.keys(state.ready)) {
    if (!active.includes(Number(key))) delete state.ready[key]
  }
  return null
}

export function gatheringStormSettled(g) {
  if (!isGatheringStorm(g) || !g.gatheringStorm) return false
  const state = g.gatheringStorm
  if ((state.recipePlans?.length ?? 0) > 0) return false
  if ((g.blueprintJobs?.length ?? 0) > 0) return false
  if (g.towerMove) return false
  if ((g.towers ?? []).some(t => t && t.building > 0)) return false
  for (const h of g.party ?? []) {
    if ((h.orders?.length ?? 0) > 0) return false
    if (h.rush != null) return false
    if (h.blueprintMove) return false
  }
  return true
}

export function gatheringStormCanCommit(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.secured || state.phase !== 'plan') return false
  const seats = gatheringStormActiveSeats(g)
  if (!seats.length) return false
  return seats.every(seat => state.ready?.[String(seat)] === true) && gatheringStormSettled(g)
}

export function tryCommitGatheringStorm(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state) return 'Action unavailable'
  if (state.secured) return null
  if (state.phase !== 'plan') return null
  const seats = gatheringStormActiveSeats(g)
  if (!seats.length) return 'Deploy a builder'
  if (!seats.every(seat => state.ready?.[String(seat)] === true)) return null
  if (!gatheringStormSettled(g)) return null
  cleanupIronwoodProposals(g)
  // Pending proposals must be accepted or declined before the round locks.
  if ((state.proposals ?? []).some(proposal => proposal.kind !== 'mark')) return 'Resolve proposals'
  state.marks = []
  return commitGatheringStorm(g)
}

export function commitGatheringStorm(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state) return 'Action unavailable'
  if (state.phase !== 'plan') return 'Round locked'
  if (rebalancedForest(g) && state.round === 0) lockWatchTrades(g)
  const roundDef = state.secret?.schedule?.[state.round]
  const additions = roundDef?.groups ?? []
  const newcomers = [...state.newcomerIds]
  for (const source of additions) {
    if (newcomers.includes(source.id)) continue
    const group = { ...source, revealedRound: state.round }
    state.army.push(group)
    newcomers.push(group.id)
  }
  state.groupSerial = Math.max(state.groupSerial ?? 0, ...state.army.map(group => group.id), 0)
  state.newcomerIds = newcomers
  state.revealTicks = Math.max(0, Math.round(state.tuning.revealTicks ?? 50))
  state.highlightUntil = g.tick + state.revealTicks
  state.ready = {}
  state.phase = 'reveal'
  g.phase = 'play'
  g.countdown = 0
  g.wave = state.round
  state.waveStart = g.tick
  state.burnFields = []
  state.pulses = []
  state.release = []
  pushNotice(g, {
    kind: 'breach',
    text: 'Round ' + (state.round + 1) + ' reveal · ' +
      (newcomers.length ? '+' + newcomers.length + ' new groups' : 'no new groups'),
    code: 'roundRevealed', params: { round: state.round + 1, groups: newcomers.length },
  })
  return undefined
}

export function gatheringStormFightReady(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.phase !== 'fight') return false
  return (state.release?.length ?? 0) === 0 && (g.units?.length ?? 0) === 0
}

export function tickGatheringStormReveal(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.phase !== 'reveal') return false
  g.tick++
  if (state.revealTicks > 0) state.revealTicks--
  if (state.revealTicks <= 0) beginGatheringStormFight(g)
  return true
}

function buildReleaseQueue(g) {
  const state = g.gatheringStorm
  const tuning = state.tuning
  const unitGap = Math.max(1, Math.round(tuning.releaseUnitGap ?? 5))
  const groupGap = Math.max(0, Math.round(tuning.releaseGroupGap ?? 8))
  const byRoad = new Map(ROAD_IDS.map(id => [id, { cursor: 0, groups: [] }]))
  const ordered = [...(state.army ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id - b.id)
  for (const group of ordered) {
    const bucket = byRoad.get(group.road ?? group.entry) ?? byRoad.get('center')
    bucket.groups.push(group)
  }
  const release = []
  for (const [road, bucket] of byRoad) {
    let cursor = 0
    for (const group of bucket.groups) {
      for (let n = 0; n < group.count; n++) {
        release.push({
          at: g.tick + cursor,
          groupId: group.id,
          type: group.type,
          ...(group.immune ? { immune: group.immune } : {}),
          road,
          unitIndex: n,
          order: group.order,
        })
        cursor += unitGap
      }
      cursor += groupGap
    }
  }
  release.sort((a, b) => a.at - b.at || (a.order ?? 0) - (b.order ?? 0) || a.unitIndex - b.unitIndex)
  return release
}

export function beginGatheringStormFight(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.phase === 'completed') return
  state.phase = 'fight'
  state.revealTicks = 0
  state.combatTicks = 0
  state.bossSpawned = false
  state.release = buildReleaseQueue(g)
  g.phase = 'play'
  g.wave = state.round
  g.waveStart = g.tick
  g.spawned = 0
  g.units = []
  g.shots = []
  g.combatMoveUsed = false
  pushNotice(g, {
    kind: 'breach',
    text: 'Round ' + (state.round + 1) + ' advances',
    code: 'roundAdvances', params: { round: state.round + 1 },
  })
}

export function spawnGatheringStormUnit(g, item) {
  const state = g.gatheringStorm
  const stats = rules.wave.enemies[item.type] ?? rules.wave.enemies.raider
  const road = GATHERING_STORM_ROADS.find(entry => entry.id === item.road) ?? GATHERING_STORM_ROADS[1]
  const i = greatwoodEntryTile(g, road.entry)
  const step = g.next?.[i] >= 0 ? g.next[i] : i
  const scale = gatheringStormDifficultyScale(g)
  const hp = Math.max(1, Math.round((stats.hp ?? 100) * scale))
  const unit = {
    id: ++g.serial,
    type: item.type,
    group: item.groupId,
    i, to: step, p: 0,
    hp, max: hp,
    attack: Math.max(1, Math.round((stats.attack ?? 1) * gatheringStormAttackScale(g))),
    spawnedAt: g.tick,
    spawnedTick: g.tick,
    road: item.road,
    wave: state.round,
    leak: stats.leak ?? 1,
    ...(stats.boss ? { boss: true } : {}),
  }
  if (item.immune) unit.immune = item.immune
  if (stats.boss) state.bossSpawned = true
  if (stats.heal) unit.nextHealTick = g.tick + (stats.heal.intervalTicks ?? 60)
  if (stats.brood) {
    unit.broodBorn = 0
    unit.nextBroodTick = g.tick + (stats.brood.intervalTicks ?? 75)
  }
  g.units.push(unit)
  g.spawned++
  return unit
}

export function spawnGatheringStormRelease(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.phase !== 'fight' || g.phase !== 'play') return 0
  let spawned = 0
  while (state.release.length && state.release[0].at <= g.tick) {
    spawnGatheringStormUnit(g, state.release.shift())
    spawned++
  }
  return spawned
}

export function gatheringStormRemaining(g) {
  if (!isGatheringStorm(g) || !g.gatheringStorm) return 0
  const state = g.gatheringStorm
  if (state.phase === 'completed') return 0
  if (state.phase === 'fight') return (g.units?.length ?? 0) + (state.release?.length ?? 0)
  return (state.army ?? []).reduce((sum, group) => sum + (group.count ?? 0), 0)
}

export function tickGatheringStormPlan(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state) return false
  if (state.secured || state.phase === 'completed') return false
  // Drop readiness for seats that disappeared.
  setActiveReadyPrune(g)
  tickIronwoodRecipes(g)
  cleanupIronwoodProposals(g)
  if (gatheringStormCanCommit(g)) {
    const result = tryCommitGatheringStorm(g)
    if (result === undefined) return true
  }
  return false
}

function setActiveReadyPrune(g) {
  const state = g.gatheringStorm
  if (!state.ready || !Object.keys(state.ready).length) return
  const active = new Set(gatheringStormActiveSeats(g))
  for (const key of Object.keys(state.ready)) {
    if (!active.has(Number(key))) delete state.ready[key]
  }
}

function grantGatheringStormBudget(g) {
  const state = g.gatheringStorm
  const tuning = state.tuning
  const round = state.round
  if (state.budgetRound >= round) return
  state.budgetRound = round
  const gold = Math.max(0, Math.round(tuning.roundGold ?? 60))
  const slots = Math.max(0, Math.round(tuning.roundSlots ?? 2))
  g.gold = (g.gold ?? 0) + gold
  tuning.slots = (tuning.slots ?? 0) + slots
  pushNotice(g, {
    kind: 'bonus',
    text: 'Round ' + (round + 1) + ' budget · +' + gold + ' gold, +' + slots + ' team slots',
    code: 'roundBudget', params: { round: round + 1, gold, slots },
  })
}

export function resolveGatheringStormRound(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.secured) return
  const final = state.round >= gatheringStormFinalRound(g)
  if (final) {
    completeGatheringStorm(g)
    return
  }
  state.roundCleared = Math.max(state.roundCleared ?? 0, state.round + 1)
  state.round++
  state.phase = 'plan'
  state.ready = {}
  state.release = []
  state.newcomerIds = []
  state.highlightUntil = 0
  state.revealTicks = 0
  state.combatTicks = 0
  state.burnFields = []
  state.pulses = []
  state.bossSpawned = false
  state.proposals = []
  state.marks = []
  g.phase = 'plan'
  g.wave = state.round
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  g.combatMoveUsed = false
  for (const h of g.party ?? []) {
    h.ready = g.tick
    h.hp = heroStats(h).hp
    h.respawn = 0
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    clearBuilderCombat(h)
  }
  for (const weapon of state.weapons ?? []) {
    if (weapon.ready < g.tick) weapon.ready = g.tick
  }
  grantGatheringStormBudget(g)
  // Show the scouts on the field for one planning turn before they join the
  // returning formation. Other reinforcements stay hidden until commitment.
  if (rebalancedForest(g)) {
    const scouts = state.secret.schedule[state.round]?.groups.filter(group => group.type === 'shade') ?? []
    state.army.push(...scouts.map(group => ({ ...group })))
    state.newcomerIds = scouts.map(group => group.id)
  }
  const definition = gatheringStormRounds(g)[state.round]
  pushNotice(g, {
    kind: 'bonus',
    text: 'Round ' + (state.round + 1) + ' planning' + (definition?.name ? ' · ' + definition.name : ''),
    code: 'roundBegins', params: { round: state.round + 1, name: definition?.name ?? '' },
  })
}

export function completeGatheringStorm(g) {
  const state = g?.gatheringStorm
  if (!state) return
  state.secured = true
  state.completed = true
  state.phase = 'completed'
  state.release = []
  state.newcomerIds = []
  state.burnFields = []
  state.pulses = []
  state.revealTicks = 0
  state.roundCleared = Math.max(state.roundCleared ?? 0, (gatheringStormRounds(g).length || (state.round + 1)))
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  for (const h of g.party ?? []) {
    h.ready = g.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', text: 'The Gathering Storm is broken', code: 'gatheringStormHeld' })
}

// Fight resolution runs after cleanup so every offspring must already be gone.
export function finishGatheringStormTick(g) {
  const state = g?.gatheringStorm
  if (!isGatheringStorm(g) || !state || state.phase !== 'fight') return false
  state.combatTicks = (state.combatTicks ?? 0) + 1
  if (g.hp <= 0) return false
  if (!gatheringStormFightReady(g)) return false
  const final = state.round >= gatheringStormFinalRound(g)
  if (final && isGatheringStormFinalBoss(g) && !state.bossSpawned) return false
  resolveGatheringStormRound(g)
  return true
}

export function isGatheringStormFinalBoss(g) {
  const state = g?.gatheringStorm
  const final = gatheringStormFinalRound(g)
  const groups = state?.secret?.schedule?.[final]?.groups ?? []
  if (groups.some(group => rules.wave.enemies?.[group.type]?.boss)) return true
  return (state?.army ?? []).some(group => rules.wave.enemies?.[group.type]?.boss &&
    group.revealedRound === final)
}

export function gatheringStormNextRoundHasBoss(g) {
  const state = g?.gatheringStorm
  if (!state) return false
  const next = state.round + 1
  const rounds = gatheringStormRounds(g)
  if (next >= rounds.length) return false
  return !!rounds[next]?.final
}

export function gatheringStormIsBossRound(g) {
  const state = g?.gatheringStorm
  if (!state) return false
  const rounds = gatheringStormRounds(g)
  const index = state.phase === 'reveal' || state.phase === 'fight' ? state.round : state.round
  return !!rounds[index]?.final
}

export function gatheringStormRoundInfo(g) {
  const state = g?.gatheringStorm
  if (!state) return null
  const rounds = gatheringStormRounds(g)
  const definition = rounds[state.round] ?? {}
  const active = gatheringStormActiveSeats(g)
  const ready = gatheringStormReadySeats(g)
  return {
    round: state.round + 1,
    index: state.round,
    total: rounds.length,
    id: definition.id ?? '',
    name: definition.name ?? '',
    final: !!definition.final || gatheringStormIsBossRound(g),
    phase: state.phase,
    settled: gatheringStormSettled(g),
    activeSeats: active,
    readySeats: ready,
    allReady: active.length > 0 && ready.length === active.length,
    knownArmy: state.army.map(group => ({
      id: group.id, type: group.type, count: group.count,
      entry: group.entry ?? group.road, order: group.order,
      rank: group.rank, offset: group.offset,
      newcomer: isGatheringStormNewcomer(g, group),
    })),
  }
}

export function gatheringStormEditable(g) {
  return isGatheringStorm(g) && g?.gatheringStorm?.phase === 'plan' && !g.gatheringStorm.secured
}

export function gatheringStormPhaseLabel(g) {
  const state = g?.gatheringStorm
  if (!state) return null
  if (state.secured || state.phase === 'completed') return 'secured'
  return state.phase
}

// Called from rewards for splits; transient offspring never alter the roster.
export function gatheringStormReapSplits(g) {
  if (!isGatheringStorm(g)) return
  for (const u of [...(g.units ?? [])]) {
    if (!(u.hp > 0)) spawnSplitOnDeath(g, u)
  }
}

export {
  formationPosition, deploymentSlot,
}
