import { rules, heroStats, normalizeHeroProgress, meetHeroes } from './config.js'
import {
  W, x, y, WOODS, northWidth, roadWidth, hashSeed, randomSeed, boardHeight, boardTiles,
  greatwoodKeepTile, isGreatwood, isThreeWatches,
} from './world.js'
import { GREATWOOD_ID, GREATWOOD_VERSION, GREATWOOD_WIDTH, GREATWOOD_HEIGHT } from './greatwood-map.js'
import { THREE_WATCHES_ID, THREE_WATCHES_VERSION } from './three-watches-map.js'
import { newThreeWatchesState, prepareThreeWatchesStart } from './three-watches.js'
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
import { validContinuation, continuationOld, northOrigin, remapToContinuation } from './continuation.js'
import { checkpoints, install, saveCheckpoint } from './checkpoints.js'
import { freshBase } from './fresh.js'

function normalizeWatchTrades(raw) {
  const out = {}
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (!/^[1-9][0-9]*$/.test(key)) continue
      if (value === null || value === undefined) continue
      if (['rigger', 'bowyer', 'bellfounder'].includes(value)) out[key] = value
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
  const continuous = validContinuation(world) ||
    (world.continuation !== undefined && isRecord(world.continuation) && isRecord(world.continuation.old))
  if (continuous) {
    world.height = boardHeight(world)
  } else {
    world.width = GREATWOOD_WIDTH
    world.height = GREATWOOD_HEIGHT
    delete world.continuation
  }
  world.branch = THREE_WATCHES_ID
  world.branchVersion = THREE_WATCHES_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
  delete world.outing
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
    sight: saved.sight ?? base.sight,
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

function campSnapshotWithoutBranch(g, branch = 'greatwood') {
  const snap = structuredClone(g)
  delete snap[branch]
  delete snap.savedCamp
  delete snap.run
  delete snap.connections
  return snap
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

export function enterThreeWatches(g, { seed, parked = null } = {}) {
  if (isThreeWatches(g)) return g
  const expanding = isGreatwood(g) && !!g.continuation && g.greatwood.secured
  const camp = campSnapshotWithoutBranch(expanding ? g.savedCamp : g, 'threeWatches')
  if (expanding) camp.greatwood = { version: GREATWOOD_VERSION, completed: true }
  const branchMeta = g.threeWatches && typeof g.threeWatches === 'object' ? g.threeWatches : null
  const parkedGame = parked?.game && parked.game.branch === THREE_WATCHES_ID ? parked.game : null
  const completed = !!((branchMeta && Number(branchMeta.version) === THREE_WATCHES_VERSION && branchMeta.completed) ||
    parkedGame?.threeWatches?.secured)
  if (parkedGame) {
    const restored = structuredClone(parked.game)
    install(g, restored)
    g.branch = THREE_WATCHES_ID
    g.branchVersion = THREE_WATCHES_VERSION
    g.savedCamp = camp
    if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
    else checkpoints.delete(g)
    const world = restoreThreeWatchesWorld(structuredClone(g))
    install(g, world)
    if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
    return g
  }
  const campSeed = (camp.seed ?? 0) >>> 0
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0
    : Number.isInteger(parked?.seed) ? parked.seed >>> 0
      : hashSeed(campSeed, 0x7457)
  const parent = camp
  const continuous = camp.mode === 'journey' && camp.width > W && camp.frontier >= 10
  const oldMeta = expanding ? g.continuation.old : continuous ? continuationOld(camp) : null
  const legacy = expanding && g.continuation.version === 1
  const left = legacy ? 2 * GREATWOOD_WIDTH : continuous ? northOrigin(oldMeta) : 0
  const yOffset = legacy ? 67 : 2 * GREATWOOD_HEIGHT + WOODS
  const width = legacy ? left + roadWidth(oldMeta) : continuous ? northWidth(oldMeta, 2) : GREATWOOD_WIDTH
  const previousGreatwoodSeed = expanding ? g.seed : Number.isInteger(g.greatwood?.parked?.game?.seed)
    ? g.greatwood.parked.game.seed >>> 0 : hashSeed(campSeed, 0x6777)
  if (legacy) remapToContinuation(g, null, GREATWOOD_WIDTH, 0, width)
  else if (expanding) remapToContinuation(g, null, 0, GREATWOOD_HEIGHT, width)
  else if (continuous) remapToContinuation(g, oldMeta, 0, yOffset, width)
  g.branch = THREE_WATCHES_ID
  g.branchVersion = THREE_WATCHES_VERSION
  g.mode = parent.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = THREE_WATCHES_ID
  else delete g.world
  g.area = 'forest'
  g.width = width
  g.height = boardHeight(g)
  if (continuous) {
    g.continuation = {
      version: legacy ? 1 : 2, left, yOffset, old: oldMeta,
      forests: [{ branch: GREATWOOD_ID, seed: previousGreatwoodSeed,
        ...(legacy ? { left: GREATWOOD_WIDTH } : { left, top: GREATWOOD_HEIGHT }) }],
    }
  } else delete g.continuation
  g.seed = chosenSeed
  g.savedCamp = camp
  delete g.light
  delete g.camp
  delete g.blocks
  delete g.savedLanes
  delete g.laneStart
  delete g.outing
  delete g.greatwood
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
  g.threeWatches = newThreeWatchesState(g, { completed })
  g.threeWatches.secured = false
  g.threeWatches.completed = completed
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
  g.noticeSerial = 0
  g.blueprintSerial = 0
  g.blueprintBatchSerial = 0
  g.blueprintRequests = []
  g.blueprintJobs = []
  if (!continuous) {
    g.towerSerial = 0
    g.itemSerial = 0
    g.towers = []
    g.allies = []
    g.groundItems = []
  } else {
    g.allies = (g.allies ?? []).filter(u => u.structure)
  }
  g.units = []
  g.shots = []
  g.pings = []
  g.notices = []
  g.towerMove = null
  g.combatMoveUsed = false
  g.worldScaling = undefined
  g.relics = undefined
  delete g.relics
  if (!continuous) {
    g.exploration = {
      explored: {},
      found: Array.isArray(parent.exploration?.found) ? structuredClone(parent.exploration.found) : [],
    }
    g.heroProgress = parent.heroProgress && typeof parent.heroProgress === 'object'
      ? structuredClone(parent.heroProgress) : {}
    g.party = Array.isArray(parent.party) ? structuredClone(parent.party) : []
  } else {
    g.exploration = {
      explored: g.exploration?.explored && typeof g.exploration.explored === 'object'
        ? structuredClone(g.exploration.explored) : {},
      found: Array.isArray(g.exploration?.found) ? structuredClone(g.exploration.found)
        : Array.isArray(parent.exploration?.found) ? structuredClone(parent.exploration.found) : [],
    }
    g.heroProgress = g.heroProgress && typeof g.heroProgress === 'object'
      ? g.heroProgress : {}
    g.party = Array.isArray(g.party) ? g.party : []
  }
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
    if (expanding) h.hp = heroStats(h).hp
    if (continuous) {
      clearOrders(h); clearStatus(h); clearBuffs(h)
      h.ready = 0
      h.destination = null
      h.attackMove = null
      h.patrol = null
      h.follow = null
      h.target = null
    }
  }
  g.next = Array(boardTiles(g)).fill(-1)
  if (!continuous) seatPartyAtKeep(g)
  normalizeHeroProgress(g)
  if (heroesAvailable(g)) meetHeroes(g)
  normalizeRangerSkills(g)
  refreshRaiderRoute(g)
  saveCheckpoint(g)
  return g
}

export function leaveThreeWatches(g, { park = true } = {}) {
  if (!isThreeWatches(g) || !g.savedCamp) return false
  const camp = structuredClone(g.savedCamp)
  const active = structuredClone(g)
  delete active.savedCamp
  delete active.run
  delete active.connections
  const checkpoint = checkpoints.has(g) ? structuredClone(checkpoints.get(g)) : null
  const completed = !!(g.threeWatches?.completed || g.threeWatches?.secured)
  const secured = !!g.threeWatches?.secured
  install(g, camp)
  g.threeWatches = {
    version: THREE_WATCHES_VERSION,
    completed,
    ...(park || secured ? { parked: { game: active, checkpoint, secured } } : {}),
  }
  checkpoints.delete(g)
  return true
}

export function freshThreeWatches(seed = randomSeed(), difficulty = 'normal', mode = 'journey') {
  const g = freshBase('journey', 1, seed, difficulty)
  g.discovered = 4
  g.frontier = 10
  g.depth = 5
  g.area = 'camp'
  g.phase = 'plan'
  g.cleared = true
  g.gates = { west: {}, east: {} }
  g.light = { sites: [], location: 'timberwatch', deaths: [] }
  g.gold = 0
  g.towers = []
  g.greatwood = { version: GREATWOOD_VERSION, completed: true }
  if (mode === 'endless') {
    g.mode = 'endless'
    g.world = THREE_WATCHES_ID
  }
  return enterThreeWatches(g, { seed: seed >>> 0 })
}

export function beginThreeWatches(g) {
  if (!isThreeWatches(g) || !g.threeWatches) return
  prepareThreeWatchesStart(g)
}
