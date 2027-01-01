import { rules, meetHeroes, buffTotal } from './config.js'
import { emptyExploration } from './explore.js'
import { newCamp } from './camp.js'
import { setupLight } from './light.js'
import { setupLane } from './lane.js'
import { W, H, randomSeed, areaAt, sectorOf, isForestBoard } from './world.js'
import { refreshRaiderRoute } from './pathing.js'
import { clearOrders } from './units.js'
import { pushNotice } from './notices.js'
import { heroesAvailable } from './expedition.js'
import { isAct1 } from './act1.js'
import { cancelTowerMove } from './relocate.js'
import { saveCheckpoint } from './checkpoints.js'
import { resolveMode, endlessAreas, worldDefFor, findWorld, legacyWorldForArea } from './modes.js'
import { advanceConnectedJourney, markEarlierForests } from './connected-journey.js'
import { isTrenchworks } from './world-policy.js'
import { normalizeTrenchState } from './trench-ground.js'
import { DEEP_MOVEMENT_PROFILE, RAIDER_MOVEMENT_PROFILE } from './movement.js'

export function freshBase(mode = 'journey', depth = 1, seed = randomSeed(), difficulty = 'normal', area, world, extra = {}) {
  const local = extra?.local && typeof extra.local === 'object' ? extra.local : null
  const resolved = local
    ? { mode: 'journey', area: local.area, world: null }
    : resolveMode(mode, area, world)
  if (!resolved) throw new Error(mode === 'endless' || endlessAreas.includes(mode) || endlessAreas.includes(area)
    ? 'Unknown world' : 'Unknown mode')
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  mode = resolved.mode
  const blueprintDef = local ? findWorld(local.id ?? local.area)
    : resolved.world ? findWorld(resolved.world)
      : mode === 'journey' ? findWorld('ravine')
        : legacyWorldForArea(resolved.area)
  const blueprint = mode !== 'camp' && resolved.area !== 'camp' && blueprintDef?.blueprint === true
  const selectedEndless = mode === 'endless' && !!resolved.world
  area = local ? local.area : mode === 'journey' ? areaAt(1) : resolved.area
  if (local) {
    depth = local.depth ?? depth
  } else if (resolved.world && mode === 'endless') depth = resolved.depth
  const routeVersion = mode === 'journey' || resolved.world ? 1 : undefined
  const g = {
    mode, area,
    depth: mode === 'journey' ? (local ? depth : 1) : depth,
    frontier: local ? local.frontier ?? depth : selectedEndless ? depth : 1,
    width: W,
    difficulty,
    ...(mode === 'journey' ? { discovered: local ? local.discovered ?? 0 : 0 }
      : selectedEndless ? { discovered: 4 } : {}),
    ...(local ? { standalone: local.id } : {}),
    ...(blueprint ? { blueprint: true } : {}),
    ...(mode === 'endless' && resolved.world ? { world: resolved.world } : {}),
    ...(routeVersion ? { routeVersion } : {}),
    seed: seed >>> 0,
    party: [], heroProgress: {}, playerStats: {}, exploration: emptyExploration(), allies: [], serial: 0, towerSerial: 0, reviveAt: 0, cleared: false,
    phase: 'plan',
    paused: false,
    countdown: rules.wave.countdown,
    gold: rules.wave.gold,
    hp: rules.wave.hearts,
    tick: 0,
    wave: 0,
    epoch: 0,
    waveStart: 0,
    spawned: 0,
    towers: [],
    units: [],
    diagonalRoutes: true,
    next: Array(W * H).fill(-1),
    shots: [],
    pings: [],
    notices: [],
    noticeSerial: 0,
    groundItems: [],
    itemSerial: 0,
    blueprintJobs: [],
    blueprintSerial: 0,
    blueprintBatchSerial: 0,
    blueprintRequests: [],
    towerMove: null,
    combatMoveUsed: false,
  }
  if (mode === 'journey' || selectedEndless) {
    g.firstCamp = 5
    g.act1Economy = 1
    g.buildingShares = 1
  }
  if (area === 'camp') {
    g.blocks = local ? [depth, depth] : selectedEndless ? [depth, depth] : [1, 1]
    g.width = 2 * W
    g.camp = newCamp(g)
  }
  if (area === 'ruins') setupLane(g)
  if (routeVersion && depth >= 6 && !g.camp) setupLight(g, { preserveGold: isAct1(g) })
  if (isAct1(g)) initializeAct1(g)
  if (isTrenchworks(g)) {
    normalizeTrenchState(g)
    g.movementProfile = DEEP_MOVEMENT_PROFILE
    g.raiderMovementProfile = RAIDER_MOVEMENT_PROFILE
  }
  if (selectedEndless) {
    g.epoch = depth - 1
    if (depth >= 4 && area !== 'ruins') {
      g.aiLevel = 1
      g.aiXp = 0
      g.laneGold = 0
      g.laneStart = 0
    }
  }
  refreshRaiderRoute(g)
  if (heroesAvailable(g)) meetHeroes(g)
  if (mode === 'journey') saveCheckpoint(g)
  return g
}

// Historical test and balance fixtures can start at any Act I reveal.
export function freshConnectedJourney(seed, difficulty, world) {
  const g = freshBase('journey', 1, seed, difficulty, undefined, world)
  const startDepth = world ? findWorld(world)?.depth ?? 1 : 1
  if (startDepth > 1) g.discovered = 4
  while (g.frontier < startDepth) onward(g)
  return g
}

export function freshForestBase(seed, difficulty, mode, world, standalone) {
  const g = freshBase('journey', 1, seed, difficulty)
  g.discovered = 4
  g.frontier = 10
  g.depth = 5
  delete g.personalGold
  g.gold = 0
  g.towers = []
  if (mode === 'endless') {
    g.mode = 'endless'
    g.world = world
  }
  if (standalone) return g
  // Only connected fixtures can return to Timberwatch.
  markEarlierForests(g, world)
  g.area = 'camp'
  g.cleared = true
  g.gates = true
  g.light = { sites: [], location: 'timberwatch', deaths: [] }
  return g
}

// Independent single-sector campaign board. Sets the Journey's real local
// start conditions without generating or hiding predecessor sectors.
export function freshCampaignBoard(local, seed, difficulty) {
  if (!local || typeof local !== 'object') throw new Error('Unknown destination board')
  return freshBase('journey', local.depth ?? 1, seed, difficulty, local.area, undefined, { local })
}

function landTitle(title) {
  return /^The /.test(title ?? '') ? title[0].toLowerCase() + title.slice(1) : title
}

function towerHandover(count, title) {
  const name = landTitle(title ?? 'the last land')
  if (!count) return 'No towers guard ' + name + '.'
  return count + (count === 1 ? ' tower guards ' : ' towers guard ') + name + '.'
}

// Open the local treasury for the current Act I frontier. Called once on a
// fresh Journey and once per onward reveal, never from wave or phase changes.
export function initializeAct1(g, { notice = false } = {}) {
  for (const h of g.party ?? []) clearOrders(h)
  for (const t of g.towers ?? []) if (t.building) t.building = 0
  const index = g.frontier - 1
  const base = rules.wave.act1Gold?.[index] ?? 0
  delete g.personalGold
  g.gold = base
  let bonus = 0
  let deferred = 0
  if (base > 0) {
    bonus = buffTotal(g, 'coin') * 20
    deferred = Number.isInteger(g.pendingFindGold) && g.pendingFindGold > 0 ? g.pendingFindGold : 0
    g.gold += bonus + deferred
    if (g.pendingFindGold !== undefined) delete g.pendingFindGold
  }
  if (notice) {
    const previous = g.frontier - 1
    const towers = g.towers.filter(t => !t.fixed && sectorOf(g, t.i) === previous).length
    const previousTitle = rules.progression?.[previous - 1]?.title ?? 'the last land'
    const title = rules.progression?.[index]?.title ?? 'This land'
    let text = towerHandover(towers, previousTitle) + ' '
    if (base > 0) text += title + ' supplies ' + base + ' gold.'
    else if (g.area === 'camp' || g.frontier === 5) {
      const next = rules.progression?.[5]?.title ?? 'Rime Cut'
      const nextGold = rules.wave.act1Gold?.[5] ?? 0
      text += title + ' is a ticket battle with no local gold. ' + next + ' opens after victory with ' + nextGold + ' gold.'
    } else text += title + ' supplies no gold.'
    pushNotice(g, {
      kind: 'handover', text,
      code: 'handover',
      params: {
        towers, previousTitle, title, gold: base, next: rules.progression?.[5]?.title ?? 'Rime Cut',
        previousId: rules.progression?.[previous - 1]?.id ?? null,
        currentId: rules.progression?.[index]?.id ?? null,
        nextId: rules.progression?.[5]?.id ?? 'rime-cut',
        nextGold: rules.wave.act1Gold?.[5] ?? 0,
        ticketBattle: g.area === 'camp' || g.frontier === 5,
      },
    })
    if (bonus > 0) pushNotice(g, {
      kind: 'bonus', text: "Prospector's Purse adds " + bonus + ' gold.',
      code: 'bonusProspector', params: { gold: bonus },
    })
    if (deferred > 0) pushNotice(g, {
      kind: 'bonus', text: 'Carried finds add ' + deferred + ' gold.',
      code: 'bonusCarried', params: { gold: deferred },
    })
  }
}

export function closeAct1Economy(g) {
  if (!isAct1(g)) return
  delete g.personalGold
  g.gold = 0
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
  for (const h of g.party ?? []) clearOrders(h)
  g.blueprintJobs = []
  for (const t of g.towers ?? []) if (t.building) t.building = 0
}

export function onward(g) {
  if (isForestBoard(g) || (g.standalone && g.mode === 'journey')) return
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
  if (g.mode !== 'journey') {
    const world = worldDefFor(g)?.id
    const blueprint = g.blueprint === true
    const carried = {
      standalone: g.standalone,
      battleStats: g.battleStats ? structuredClone(g.battleStats) : null,
    }
    Object.assign(g, world
      ? freshBase(g.mode, 1, undefined, g.difficulty, undefined, world, { blueprint })
      : freshBase(g.mode, g.depth + 1, undefined, g.difficulty, g.area, undefined, { blueprint }))
    delete g.worldScaling
    if (carried.standalone != null) g.standalone = carried.standalone
    if (carried.battleStats) g.battleStats = carried.battleStats
    return
  }
  advanceConnectedJourney(g, initializeAct1)
}
