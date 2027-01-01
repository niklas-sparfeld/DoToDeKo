import { FOREST_WIDTH, FOREST_HEIGHT } from './forest-layout.js'
import { rules, meetHeroes, buffTotal } from './config.js'
import { emptyExploration } from './explore.js'
import { newCamp } from './camp.js'
import { setupLight } from './light.js'
import { setupLane } from './lane.js'
import { W, H, randomSeed, areaAt, isForestBoard, isRouteBoard } from './world.js'
import { refreshRaiderRoute } from './pathing.js'
import { clearOrders } from './units.js'
import { heroesAvailable } from './expedition.js'
import { isAct1 } from './act1.js'
import { cancelTowerMove } from './relocate.js'
import { saveCheckpoint } from './checkpoints.js'
import { resolveMode, endlessAreas, worldDefFor, findWorld, practiceWorldForArea } from './modes.js'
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
        : practiceWorldForArea(resolved.area)
  const blueprint = mode !== 'camp' && resolved.area !== 'camp' && blueprintDef?.blueprint === true
  const selectedEndless = mode === 'endless' && !!resolved.world
  area = local ? local.area : mode === 'journey' ? areaAt(1) : resolved.area
  if (local) {
    depth = local.depth ?? depth
  } else if (resolved.world && mode === 'endless') depth = resolved.depth
  const g = {
    mode, area,
    depth: mode === 'journey' ? (local ? depth : 1) : depth,
    frontier: local ? local.frontier ?? depth : selectedEndless ? depth : 1,
    width: W,
    difficulty,
    ...(local ? { standalone: local.id } : {}),
    ...(blueprint ? { blueprint: true } : {}),
    ...(mode === 'endless' && resolved.world ? { world: resolved.world } : {}),
    seed: seed >>> 0,
    ...initialState(W * H),
  }
  if (area === 'camp') {
    g.blocks = local ? [depth, depth] : selectedEndless ? [depth, depth] : [1, 1]
    g.width = 2 * W
    g.camp = newCamp(g)
  }
  if (area === 'ruins') setupLane(g)
  if (isRouteBoard(g) && depth >= 6 && !g.camp) setupLight(g, { preserveGold: isAct1(g) })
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

function initialState(tiles) {
  return {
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
    next: Array(tiles).fill(-1),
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
}

export function freshForestBase(seed, difficulty, mode, branch, standalone) {
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!Object.hasOwn(rules.wave.difficulties, difficulty)) throw new Error('Unknown difficulty')
  return {
    ...initialState(FOREST_WIDTH * FOREST_HEIGHT),
    mode, area: 'forest', branch, standalone: standalone ?? branch,
    ...(mode === 'endless' ? { world: branch } : {}),
    seed: seed >>> 0, difficulty, depth: 5, frontier: 10,
    width: FOREST_WIDTH, height: FOREST_HEIGHT, blueprint: true,
    aiLevel: 1, aiXp: 0, laneGold: 0, laneStart: 0,
  }
}

// Independent single-sector campaign board. Sets the Journey's real local
// start conditions without generating or hiding predecessor sectors.
export function freshCampaignBoard(local, seed, difficulty) {
  if (!local || typeof local !== 'object') throw new Error('Unknown destination board')
  return freshBase('journey', local.depth ?? 1, seed, difficulty, local.area, undefined, { local })
}

// Open the local treasury for the focused destination. Called once when a
// fresh board is created, never from wave or phase changes.
export function initializeAct1(g) {
  for (const h of g.party ?? []) clearOrders(h)
  for (const t of g.towers ?? []) if (t.building) t.building = 0
  const index = g.frontier - 1
  const base = rules.wave.act1Gold?.[index] ?? 0
  delete g.personalGold
  g.gold = base
  if (base > 0) g.gold += buffTotal(g, 'coin') * 20
}

export function onward(g) {
  if (g.mode === 'journey' || isForestBoard(g)) return
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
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
}
