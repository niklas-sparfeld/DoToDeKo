import { FOREST_REVISION, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { rules, heroStats, normalizeHeroProgress, meetHeroes } from './config.js'
import {
  W, x, y, hashSeed, randomSeed, boardHeight, boardTiles,
  greatwoodKeepTile, isForkedPath,
} from './world.js'
import { GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION } from './greatwood-map.js'
import { FORKED_PATH_ID, FORKED_PATH_VERSION } from './forked-path-map.js'
import { newForkedPathState, prepareForkedPathStart } from './forked-path.js'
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
  clearLegacyBuilds, migrateLegacyRelics, sanitizeCatalogState, normalizeBlueprintState,
  normalizeMoveState, restoreWalkers,
} from './save-normalize.js'
import { saveCheckpoint } from './checkpoints.js'
import { freshBase } from './fresh.js'
import { suspendCamp, campSnapshotWithoutBranch, installParkedForest, parkForestBranch } from './forest-state.js'

function normalizeTrades(raw) {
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
function normalizeLocks(raw) {
  const out = {}
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (!/^[1-9][0-9]*$/.test(key)) continue
      if (typeof value === 'boolean') out[key] = value
    }
  }
  return out
}
function normalizeBurnFields(raw) {
  if (!Array.isArray(raw)) return []
  return raw.filter(field => isRecord(field) &&
    Number.isFinite(field.a) && Number.isFinite(field.b) &&
    Number.isFinite(field.radius) && Number.isFinite(field.magic) &&
    Number.isInteger(field.ticks) && field.ticks > 0 &&
    Number.isInteger(field.intervalTicks) && field.intervalTicks > 0)
    .map(field => ({
      id: Number.isInteger(field.id) ? field.id : 0,
      a: field.a, b: field.b, radius: field.radius, magic: field.magic,
      ticks: field.ticks, intervalTicks: field.intervalTicks,
      nextTick: Number.isFinite(field.nextTick) ? field.nextTick : 0,
      owner: Number.isInteger(field.owner) ? field.owner : 1,
    }))
}

export function restoreForkedPathWorld(world) {
  const saved = world.forkedPath ?? {}
  const base = newForkedPathState(world, { completed: !!saved.completed })
  world.mode = world.mode === 'endless' ? 'endless' : 'journey'
  if (world.mode === 'endless') world.world = FORKED_PATH_ID
  else delete world.world
  world.area = 'forest'
  world.width = forestWidth(world)
  world.height = forestDepth(world)
  delete world.continuation
  world.branch = FORKED_PATH_ID
  world.branchVersion = FORKED_PATH_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
  delete world.outing
  delete world.greatwood
  delete world.threeWatches
  const tuning = { ...base.tuning, ...(isRecord(saved.tuning) ? saved.tuning : {}) }
  if (!Array.isArray(tuning.trades) || !tuning.trades.length) tuning.trades = base.tuning.trades
  world.forkedPath = {
    ...base,
    ...saved,
    version: FORKED_PATH_VERSION,
    trades: normalizeTrades(saved.trades),
    lockedTrades: normalizeLocks(saved.lockedTrades),
    waves: Array.isArray(saved.waves) && saved.waves.length ? saved.waves : base.waves,
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
    burnFields: normalizeBurnFields(saved.burnFields),
    fieldSerial: Number.isInteger(saved.fieldSerial) && saved.fieldSerial >= 0 ? saved.fieldSerial : 0,
    tuning,
    explored: saved.explored ?? base.explored,
    sight: saved.explored ?? base.explored,
  }
  world.party = Array.isArray(world.party) ? world.party : []
  world.pings = Array.isArray(world.pings) ? world.pings.filter(p => validPing(p, world)) : []
  if (!rules.wave.difficulties?.[world.difficulty]) world.difficulty = 'normal'
  if (!Number.isFinite(world.reviveAt)) world.reviveAt = 0
  clearLegacyBuilds(world)
  migrateLegacyRelics(world)
  const validSavedRoute = Array.isArray(world.next) &&
    world.next.length === boardTiles(world) &&
    world.next.every(value => Number.isInteger(value) && value >= -1 &&
      value < boardTiles(world))
  const towerBefore = (world.towers ?? []).map(t => t?.i + ':' + t?.type + ':' + (t?.branch ?? '')).join(',')
  sanitizeCatalogState(world)
  const towerAfter = (world.towers ?? []).map(t => t?.i + ':' + t?.type + ':' + (t?.branch ?? '')).join(',')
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

function seatPartyAtKeep(g) {
  const tiles = keepSpawnTiles(g)
  const used = new Set()
  for (const h of g.party ?? []) {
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
}

export function enterForkedPath(g, { seed, parked = null, party = g.party, revision = FOREST_REVISION } = {}) {
  if (isForkedPath(g)) return g
  const camp = campSnapshotWithoutBranch(g, 'forkedPath')
  const branchMeta = g.forkedPath && typeof g.forkedPath === 'object' ? g.forkedPath : null
  const parkedGame = parked?.game && parked.game.branch === FORKED_PATH_ID ? parked.game : null
  const completed = !!((branchMeta && Number(branchMeta.version) === FORKED_PATH_VERSION && branchMeta.completed) ||
    parkedGame?.forkedPath?.secured)
  if (parkedGame) {
    installParkedForest(g, parked, {
      branch: FORKED_PATH_ID,
      branchVersion: FORKED_PATH_VERSION,
      savedCamp: camp,
      restoreWorld: restoreForkedPathWorld,
    })
    return g
  }
  const campSeed = (camp.seed ?? 0) >>> 0
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0
    : Number.isInteger(parked?.seed) ? parked.seed >>> 0
      : hashSeed(campSeed, 0x464b)
  const parent = camp
  if (revision) g.forestRevision = revision
  else delete g.forestRevision
  g.branch = FORKED_PATH_ID
  g.branchVersion = FORKED_PATH_VERSION
  g.mode = parent.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = FORKED_PATH_ID
  else delete g.world
  g.area = 'forest'
  g.width = forestWidth(g)
  g.height = forestDepth(g)
  delete g.continuation
  g.seed = chosenSeed
  suspendCamp(g, camp)
  delete g.light
  delete g.camp
  delete g.blocks
  delete g.savedLanes
  delete g.laneStart
  delete g.outing
  g.depth = parent.depth
  g.frontier = parent.frontier
  g.routeVersion = 1
  g.gates = parent.gates ? structuredClone(parent.gates) : g.gates
  g.discovered = parent.discovered ?? g.discovered
  g.firstCamp = parent.firstCamp ?? g.firstCamp
  g.difficulty = parent.difficulty ?? g.difficulty ?? 'normal'
  if (!Number.isInteger(g.aiLevel)) g.aiLevel = 1
  if (!Number.isFinite(g.aiXp)) g.aiXp = 0
  if (!Number.isFinite(g.laneGold)) g.laneGold = 0
  if (!Number.isFinite(g.laneStart)) g.laneStart = 0
  g.act1Economy = 1
  g.buildingShares = 1
  g.blueprint = true
  g.forkedPath = newForkedPathState(g, { completed })
  g.forkedPath.secured = false
  g.forkedPath.completed = completed
  delete g.personalGold
  g.gold = g.forkedPath.tuning.gold
  g.hp = g.forkedPath.tuning.hearts
  g.tick = 0
  g.wave = 0
  g.epoch = 0
  g.spawned = 0
  g.waveStart = 0
  g.phase = 'plan'
  g.paused = false
  g.countdown = g.forkedPath.tuning.planTicks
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
  g.exploration = {
    explored: {},
    found: Array.isArray(parent.exploration?.found) ? structuredClone(parent.exploration.found) : [],
  }
  g.heroProgress = parent.heroProgress && typeof parent.heroProgress === 'object'
    ? structuredClone(parent.heroProgress) : {}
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

export function leaveForkedPath(g, { park = true } = {}) {
  if (!isForkedPath(g) || !g.savedCamp) return false
  return parkForestBranch(g, 'forkedPath', FORKED_PATH_VERSION, park)
}

export function freshForkedPath(seed = randomSeed(), difficulty = 'normal', mode = 'journey', revision = FOREST_REVISION) {
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  const g = freshBase('journey', 1, seed, difficulty)
  g.discovered = 4
  g.frontier = 10
  g.depth = 5
  g.area = 'camp'
  g.phase = 'plan'
  g.cleared = true
  g.gates = { west: {}, east: {} }
  g.light = { sites: [], location: 'timberwatch', deaths: [] }
  delete g.personalGold
  g.gold = 0
  g.towers = []
  g.greatwood = { version: GREATWOOD_VERSION, completed: true }
  g.threeWatches = { version: 1, completed: true }
  if (mode === 'endless') {
    g.mode = 'endless'
    g.world = FORKED_PATH_ID
  }
  return enterForkedPath(g, { seed: seed >>> 0, revision })
}

export function beginForkedPath(g) {
  if (!isForkedPath(g) || !g.forkedPath) return
  prepareForkedPathStart(g)
}
