import { FOREST_REVISION, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { rules, heroStats, normalizeHeroProgress, meetHeroes } from './config.js'
import {
  x, y, hashSeed, randomSeed, boardTiles, greatwoodKeepTile, isThreeWatches,
} from './world.js'
import { GREATWOOD_ID, GREATWOOD_VERSION, GREATWOOD_WIDTH, GREATWOOD_HEIGHT } from './greatwood-map.js'
import { THREE_WATCHES_ID, THREE_WATCHES_VERSION } from './three-watches-map.js'
import { newThreeWatchesState, prepareThreeWatchesStart } from './three-watches.js'
import { WATCH_TRADE_IDS } from './watch-trades.js'
import { keepSpawnTiles } from './greatwood.js'
import { normalizeExploration } from './explore.js'
import { normalizeGroundItems } from './inventory.js'
import { ensureNotices } from './notices.js'
import { heroesAvailable } from './expedition.js'
import { normalizeRangerSkills } from './rifle-skills.js'
import { reconcileCampRoster } from './camp.js'
import { normalizePlayerStats } from './stats.js'
import { refreshRaiderRoute } from './pathing.js'
import { validPing } from './ping.js'
import { station, clearOrders, clearStatus, clearBuffs } from './units.js'
import { WORKER, isBuilderType } from './builders.js'
import { isRecord } from './save-validation.js'
import {
  sanitizeCatalogState, normalizeBlueprintState,
  normalizeMoveState, restoreWalkers,
} from './save-normalize.js'
import { saveCheckpoint } from './checkpoints.js'
import { freshForestBase } from './fresh.js'

function normalizeWatchTrades(raw) {
  const out = {}
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (!/^[1-9][0-9]*$/.test(key)) continue
      if (value === null || value === undefined) continue
      if (WATCH_TRADE_IDS.includes(value)) out[key] = value
    }
  }
  return out
}
function normalizeWatchLocks(raw) {
  const out = {}
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (!/^[1-9][0-9]*$/.test(key)) continue
      if (typeof value === 'boolean') out[key] = value
    }
  }
  return out
}

export function restoreThreeWatchesWorld(world) {
  const saved = world.threeWatches ?? {}
  const base = newThreeWatchesState(world, { completed: !!saved.completed })
  world.mode = world.mode === 'endless' ? 'endless' : 'journey'
  if (world.mode === 'endless') world.world = THREE_WATCHES_ID
  else delete world.world
  world.area = 'forest'
  world.width = forestWidth(world)
  world.height = forestDepth(world)
  world.branch = THREE_WATCHES_ID
  world.branchVersion = THREE_WATCHES_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
  const tuning = { ...base.tuning, ...(isRecord(saved.tuning) ? saved.tuning : {}) }
  if (!Array.isArray(tuning.trades) || !tuning.trades.length) tuning.trades = base.tuning.trades
  world.threeWatches = {
    ...base,
    ...saved,
    version: THREE_WATCHES_VERSION,
    trades: normalizeWatchTrades(saved.trades),
    lockedTrades: normalizeWatchLocks(saved.lockedTrades),
    waves: Array.isArray(saved.waves) && saved.waves.length ? saved.waves : base.waves,
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
    tuning,
    explored: saved.explored ?? base.explored,
    sight: saved.explored ?? base.explored,
  }
  world.party = Array.isArray(world.party) ? world.party : []
  world.pings = Array.isArray(world.pings) ? world.pings.filter(p => validPing(p, world)) : []
  if (!rules.wave.difficulties?.[world.difficulty]) world.difficulty = 'normal'
  if (!Number.isFinite(world.reviveAt)) world.reviveAt = 0
  const validSavedRoute = Array.isArray(world.next) &&
    world.next.length === boardTiles(world) &&
    world.next.every(value => Number.isInteger(value) && value >= -1 &&
      value < boardTiles(world))
  const towerBefore = (world.towers ?? []).map(t => t?.i + ':' + t?.type).join(',')
  sanitizeCatalogState(world)
  const towerAfter = (world.towers ?? []).map(t => t?.i + ':' + t?.type).join(',')
  normalizeBlueprintState(world)
  normalizeMoveState(world)
  normalizeExploration(world)
  normalizeHeroProgress(world)
  normalizeGroundItems(world)
  ensureNotices(world)
  if (heroesAvailable(world)) meetHeroes(world)
  normalizeRangerSkills(world)
  if (world.camp) reconcileCampRoster(world)
  world.playerStats = normalizePlayerStats(world.playerStats)
  if (!validSavedRoute || towerBefore !== towerAfter) refreshRaiderRoute(world)
  else restoreWalkers(world)
  return world
}

function surfaceGround(g, a, b) {
  // All forest terrain is level; grounded Ranger kits stand at zero.
  return 0
}

function seatPartyAtKeep(g) {
  const tiles = keepSpawnTiles(g)
  const used = new Set()
  const party = [...(g.party ?? [])]
  for (const h of party) {
    let tile = null
    for (const candidate of tiles) {
      if (used.has(candidate)) continue
      tile = candidate
      break
    }
    if (tile == null) tile = tiles[used.size % tiles.length] ?? greatwoodKeepTile(g)
    used.add(tile)
    const a = x(tile, g.width), b = y(tile, g.width)
    Object.assign(h, station(tile, g.width), { a, b, hp: heroStats(h).hp, respawn: 0, active: h.active !== false })
    h.i = h.to = tile
    clearOrders(h)
    clearStatus(h)
    clearBuffs(h)
    h.ready = 0
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (h.type === 'ranger') {
      delete h.z
      Object.assign(h, { team: 0, z: surfaceGround(g, a, b), vz: 0, yaw: -Math.PI / 2, pitch: 0, input: null, cooldown: 0, crouch: false, grounded: true })
    }
  }
}

export function enterThreeWatches(g, { seed, party = g.party, revision = FOREST_REVISION, standalone = null } = {}) {
  if (isThreeWatches(g)) return g
  const branchMeta = g.threeWatches && typeof g.threeWatches === 'object' ? g.threeWatches : null
  const completed = !!(branchMeta && Number(branchMeta.version) === THREE_WATCHES_VERSION && branchMeta.completed)
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0 : hashSeed((g.seed ?? 0) >>> 0, 0x7457)
  if (revision) g.forestRevision = revision
  else delete g.forestRevision
  g.branch = THREE_WATCHES_ID
  g.branchVersion = THREE_WATCHES_VERSION
  g.mode = g.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = THREE_WATCHES_ID
  else delete g.world
  g.area = 'forest'
  g.width = forestWidth({ forestRevision: revision })
  g.height = forestDepth({ forestRevision: revision })
  g.seed = chosenSeed
  g.standalone = standalone ?? THREE_WATCHES_ID
  delete g.light
  delete g.camp
  delete g.blocks
  delete g.savedLanes
  delete g.laneStart
  delete g.greatwood
  const found = Array.isArray(g.exploration?.found) ? structuredClone(g.exploration.found) : []
  const heroProgress = g.heroProgress && typeof g.heroProgress === 'object'
    ? structuredClone(g.heroProgress) : {}
  g.depth = 5
  g.frontier = 10
  g.routeVersion = 1
  g.discovered = 4
  g.firstCamp = 5
  if (!rules.wave.difficulties?.[g.difficulty]) g.difficulty = 'normal'
  if (!Number.isInteger(g.aiLevel)) g.aiLevel = 1
  if (!Number.isFinite(g.aiXp)) g.aiXp = 0
  if (!Number.isFinite(g.laneGold)) g.laneGold = 0
  if (!Number.isFinite(g.laneStart)) g.laneStart = 0
  g.act1Economy = 1
  g.buildingShares = 1
  g.blueprint = true
  g.threeWatches = newThreeWatchesState(g, { completed })
  g.threeWatches.secured = false
  g.threeWatches.completed = completed
  delete g.personalGold
  g.gold = g.threeWatches.tuning.gold
  g.hp = g.threeWatches.tuning.hearts
  g.tick = 0
  g.wave = 0
  g.epoch = 0
  g.spawned = 0
  g.waveStart = 0
  g.phase = 'plan'
  g.paused = false
  g.countdown = g.threeWatches.tuning.planTicks
  g.reviveAt = 0
  g.cleared = false
  g.serial = 0
  g.towerSerial = 0
  g.itemSerial = 0
  g.noticeSerial = 0
  g.blueprintSerial = 0
  g.blueprintBatchSerial = 0
  g.blueprintRequests = []
  g.blueprintJobs = []
  g.towers = []
  g.allies = []
  g.groundItems = []
  g.units = []
  g.shots = []
  g.pings = []
  g.notices = []
  g.towerMove = null
  g.combatMoveUsed = false
  g.worldScaling = undefined
  g.relics = undefined
  delete g.relics
  g.exploration = { explored: {}, found }
  g.heroProgress = heroProgress
  g.party = Array.isArray(party) ? structuredClone(party) : []
  for (const h of g.party) {
    h.active = h.active !== false
    h.respawn = 0
    if (!isBuilderType(h.type)) {
      h.type = WORKER
      delete h.inventory
      delete h.itemCool
      delete h.z
      delete h.team
      delete h.input
      delete h.windup
      h.cool = [0, 0, 0, 0]
    }
  }
  g.next = Array(boardTiles(g)).fill(-1)
  seatPartyAtKeep(g)
  normalizeHeroProgress(g)
  if (heroesAvailable(g)) meetHeroes(g)
  normalizeRangerSkills(g)
  refreshRaiderRoute(g)
  saveCheckpoint(g)
  return g
}

export function freshThreeWatches(seed = randomSeed(), difficulty = 'normal', mode = 'journey', revision = FOREST_REVISION, { standalone = null } = {}) {
  const g = freshForestBase(seed, difficulty, mode, THREE_WATCHES_ID, standalone)
  return enterThreeWatches(g, { seed: seed >>> 0, revision, standalone })
}

export function beginThreeWatches(g) {
  if (!isThreeWatches(g) || !g.threeWatches) return
  prepareThreeWatchesStart(g)
}
