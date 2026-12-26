import { rules, heroStats, saveHeroProgress, loadHeroProgress, normalizeHeroProgress, meetHeroes, lockWorldScaling, buffTotal, normalizeInventory } from './config.js'
import { validGroundItems, normalizeGroundItems, remapGroundItems, spawnGroundItem } from './inventory.js'
import { emptyExploration, ensureExploration, validExploration, normalizeExploration } from './explore.js'
import { newCamp, releaseRanger, retreatRanger, reconcileCampRoster } from './camp.js'
import { ticketStart, bleedTicks } from './camp-map.js'
import { normalizeRangerSkills, clearPlayerRangerSkills, resetRangerKit, savePlayerInventory, cancelRangerHold } from './rifle-skills.js'
import { reconcileMixedFillers } from './rifle-fillers.js'
import { setupLight, startLight, syncYardRoute } from './light.js'
import { isRookArena, normalizeRookState, rookDefeated, routRookArena } from './rook.js'
import { setupLane, syncLaneScaling } from './lane.js'
import { W, H, WOODS, FIELD_H, x, y, randomSeed, areaAt, sectorStart, sectorEnd, localTile, sectorOf, lanePath, fieldCell } from './world.js'
import { refreshRaiderRoute, walkRoute, closestGround } from './pathing.js'
import { pointOpen } from './navigation.js'
import { halt, clearOrders, clearStatus, clearBuffs, retreatHero, station, revive } from './units.js'
import { worldNumber, normalizePlayerStats } from './stats.js'
import { validPing } from './ping.js'
import { ensureNotices, pushNotice } from './notices.js'
import { characterAvailable, heroesAvailable, isHeroChoice } from './expedition.js'
import { isAct1, act1SlotsFor, act1LocalTowers } from './act1.js'
import { usesBuildingShares, buildingShareCap, buildingSlotUsage } from './building-slots.js'
import { BLUEPRINT, WORKER, isBuilderType } from './builders.js'
import { cancelTowerMove } from './relocate.js'
import {
  isGreatwood, GREATWOOD_ID, GREATWOOD_VERSION, GREATWOOD_WIDTH, GREATWOOD_HEIGHT,
  GREATWOOD_ENTRIES, GREATWOOD_KEEP, GREATWOOD_MASK_CHARS, greatwoodSlotTotal,
} from './greatwood-map.js'
import {
  THREE_WATCHES_ID, THREE_WATCHES_VERSION, isThreeWatches, threeWatchesUnlocked,
  greatwoodVictoryRecorded,
} from './three-watches-map.js'
import {
  newGreatwoodState, updateGreatwoodVision, prepareGreatwoodWave, greatwoodTuning,
  greatwoodSeat, keepSpawnTiles, ringSpawnTiles, greatwoodOpeningStartTiles,
} from './greatwood.js'
import {
  newThreeWatchesState, threeWatchesTuning, threeWatchesWaves, threeWatchesSlotTotal,
  prepareThreeWatchesCheckpoint, prepareThreeWatchesStart,
} from './three-watches.js'
import { northWidth, roadRise, roadWidth, hashSeed, boardHeight, boardTiles, greatwoodKeepTile, greatwoodEntryTile } from './world.js'
import { checkpoints, install, saveCheckpoint, snapshotState } from './checkpoints.js'
export { checkpoints, install, saveCheckpoint, snapshotState } from './checkpoints.js'
import {
  modes, endlessAreas, worldAllowsBlueprint, endlessWorlds, endlessWorldName,
  worldDefFor, resolveMode, findWorld, legacyWorldForArea,
} from './modes.js'
export {
  modes, endlessAreas, worldAllowsBlueprint, endlessWorlds, endlessWorldName,
  worldDefFor, resolveMode,
} from './modes.js'
import {
  continuationOld, northOrigin, validContinuation, remapToContinuation,
  remapPositions, remapTiles,
} from './continuation.js'
import {
  isRecord, storedGame, validParty, validSavedCamp, validGreatwoodState, validThreeWatchesState,
} from './save-validation.js'
import {
  sanitizeCatalogState, normalizeBlueprintState, clearLegacyBuilds, migrateLegacyRelics,
  restoreRavines, migrateLegacyLoot, normalizeMoveState, restoreWalkers,
} from './save-normalize.js'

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

export const builtBuilds = (g, player) => usesBuildingShares(g)
  ? buildingSlotUsage(g)?.bySeat.get(player)?.built ?? 0
  : isGreatwood(g) || isThreeWatches(g)
    ? g.towers.filter(t => !t.fixed).length
    : isAct1(g)
      ? act1LocalTowers(g).filter(t => t.owner === player).length
      : g.towers.filter(t => t.owner === player).length

// Retained for callers that still use the old charge names.
export const usedBuilds = builtBuilds

function restoreGreatwoodWorld(world) {
  const saved = world.greatwood ?? {}
  const base = newGreatwoodState(world, { completed: !!saved.completed })
  world.mode = world.mode === 'endless' ? 'endless' : 'journey'
  if (world.mode === 'endless') world.world = GREATWOOD_ID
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
  world.branch = GREATWOOD_ID
  world.branchVersion = GREATWOOD_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
  delete world.outing
  world.greatwood = {
    ...base,
    ...saved,
    version: GREATWOOD_VERSION,
    rings: Array.isArray(saved.rings) && saved.rings.length === 3 ? saved.rings : base.rings,
    waves: Array.isArray(saved.waves) && saved.waves.length ? saved.waves : base.waves,
    tuning: { ...base.tuning, ...(saved.tuning ?? {}) },
    deaths: saved.deaths && typeof saved.deaths === 'object' && !Array.isArray(saved.deaths) ? saved.deaths : {},
    rifle: { ...base.rifle, ...(saved.rifle ?? {}) },
    explored: saved.explored ?? base.explored,
    sight: saved.sight ?? base.sight,
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
    spawnPreference: saved.spawnPreference && typeof saved.spawnPreference === 'object' ? saved.spawnPreference : {},
    supplies: { ...base.supplies, ...(saved.supplies ?? {}) },
    supplyProgress: { ...base.supplyProgress, ...(saved.supplyProgress ?? {}) },
    siege: { ...base.siege, ...(saved.siege ?? {}) },
  }
  world.party = Array.isArray(world.party) ? world.party : []
  world.pings = Array.isArray(world.pings) ? world.pings.filter(p => validPing(p, world)) : []
  if (!rules.wave.difficulties?.[world.difficulty]) world.difficulty = 'normal'
  if (!Number.isFinite(world.reviveAt)) world.reviveAt = 0
  clearLegacyBuilds(world)
  migrateLegacyRelics(world)
  sanitizeCatalogState(world)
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
  refreshRaiderRoute(world)
  restoreWalkers(world)
  updateGreatwoodVision(world)
  return world
}

function restoreThreeWatchesWorld(world) {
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

// Version 1 patrol saves are retired with their map and wave rules. Keep the
// party, progression and suspended Camp, but restart the outing in the new
// Greatwood from its opening clearing.
function isLegacyGreatwoodSave(state) {
  if (!isRecord(state) || state.branch !== GREATWOOD_ID) return false
  return state.branchVersion === 1 && state.greatwood?.version === 1 &&
    ['journey', 'endless'].includes(state.mode) && state.area === 'forest' &&
    Number.isInteger(state.seed) && state.seed >= 0 && state.seed <= 0xffffffff &&
    Array.isArray(state.party) && state.party.every(h => h?.type === 'ranger'
      ? Number.isInteger(h.player) && h.player > 0 : validParty(h, state))
}

function replaceLegacyGreatwoodWorld(saved) {
  const mode = saved.mode === 'endless' ? 'endless' : 'journey'
  const difficulty = rules.wave.difficulties?.[saved.difficulty] ? saved.difficulty : 'normal'
  const seed = Number.isInteger(saved.seed) ? saved.seed >>> 0 : 0
  const world = freshGreatwood(seed, difficulty, mode)
  if (isRecord(saved.savedCamp) && validSavedCamp(saved.savedCamp, ['threeWatches']))
    world.savedCamp = structuredClone(saved.savedCamp)
  world.branch = GREATWOOD_ID
  world.branchVersion = GREATWOOD_VERSION
  world.mode = mode
  if (mode === 'endless') world.world = GREATWOOD_ID
  else delete world.world
  world.difficulty = difficulty
  for (const key of ['frontier', 'depth', 'firstCamp']) {
    if (Number.isInteger(saved[key]) && saved[key] >= 1) world[key] = saved[key]
  }
  world.routeVersion = 1
  world.act1Economy = 1
  if (isRecord(saved.gates)) world.gates = structuredClone(saved.gates)
  if (Number.isInteger(saved.discovered)) world.discovered = saved.discovered
  if (isRecord(saved.heroProgress)) world.heroProgress = structuredClone(saved.heroProgress)
  if (isRecord(saved.playerStats)) world.playerStats = structuredClone(saved.playerStats)
  if (isRecord(saved.exploration)) world.exploration = structuredClone(saved.exploration)
  world.party = Array.isArray(saved.party) ? structuredClone(saved.party) : []
  for (const h of world.party) {
    h.active = h.active !== false
    h.respawn = 0
    h.ready = 0
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    clearOrders(h)
    clearStatus(h)
    clearBuffs(h)
    if (h.type === 'ranger') resetRangerKit(h)
  }
  normalizeHeroProgress(world)
  if (heroesAvailable(world)) meetHeroes(world)
  normalizeRangerSkills(world)
  if (world.camp) reconcileCampRoster(world)
  seatPartyAtOpening(world)
  refreshRaiderRoute(world)
  updateGreatwoodVision(world)
  for (const h of world.party) saveHeroProgress(world, h)
  return world
}

function isLegacyWorld10(world) {
  if (world.branch !== undefined || world.routeVersion !== 1 || world.depth !== 10) return false
  if (world.mode === 'journey' && world.frontier !== 10) return false
  if (world.mode === 'endless' && world.act1Economy === 1 && world.frontier !== 10) return false
  return !isRookArena(world)
}

// Old saves in World 10 restart at the beginning of the Rook arena. Earlier
// lands, exploration, hero progress and the deployed party carry over.
function resetWorld10(world) {
  const journey = world.mode === 'journey'
  const isolated = world.mode === 'endless'
  const currentSector = i => isolated
    ? true
    : !Number.isInteger(i) || sectorOf(world, i) === world.frontier
  world.towers = journey ? (world.towers ?? []).filter(t => !currentSector(t.i)) : []
  world.allies = journey ? (world.allies ?? []).filter(u => !currentSector(u.i)) : []
  world.units = []
  world.shots = []
  world.pings = []
  world.notices = []
  world.noticeSerial = 0
  world.blueprintJobs = []
  world.blueprintRequests = []
  world.towerMove = null
  world.combatMoveUsed = false
  delete world.rook
  delete world.gates
  delete world.outing
  delete world.worldScaling
  world.cleared = false
  world.phase = 'plan'
  world.countdown = 0
  world.wave = 0
  world.waveStart = 0
  world.spawned = 0
  world.reviveAt = 0
  world.epoch = (Number.isInteger(world.epoch) ? world.epoch : 0) + 1
  setupLight(world, { preserveGold: true })
  if (isAct1(world)) initializeAct1(world)
  else world.gold = Math.max(world.gold, rules.wave.act1Gold?.[9] ?? 0)
  refreshRaiderRoute(world)
  for (const h of world.party ?? []) {
    h.active = true
    h.respawn = 0
    h.ready = world.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    else h.cool = [0, 0, 0, 0]
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    clearOrders(h)
    clearStatus(h)
    clearBuffs(h)
    revive(world, h)
  }
}

function restoreWorld(saved) {
  const world = structuredClone(saved)
  if (world.branch === GREATWOOD_ID) {
    if (!validGreatwoodState(world)) throw new Error('Unknown mode')
    unfoldGreatwoodApproach(world)
    return restoreGreatwoodWorld(world)
  }
  if (world.branch === THREE_WATCHES_ID) {
    if (!validThreeWatchesState(world)) throw new Error('Unknown mode')
    return restoreThreeWatchesWorld(world)
  }
  if (world.branch !== undefined) throw new Error('Unknown mode')
  const resolved = resolveMode(world.mode, world.area, world.world)
  if (!resolved) throw new Error('Unknown mode')
  world.mode = resolved.mode
  if (world.mode === 'journey') world.blueprint = true
  world.area = resolved.area
  if (resolved.world) {
    world.depth = resolved.depth
    world.routeVersion = 1
    world.world = resolved.world
  }
  const legacyLoot = world.groundItems === undefined
  if (world.mode === 'journey' && !world.firstCamp) {
    world.firstCamp = world.frontier + ['camp', 'ruins', 'forest', 'ravine'].indexOf(world.area)
    delete world.forestStart
  }
  // Only legacy saves encode the shape of the cut in their routing table.
  if (!world.diagonalRoutes) {
    restoreRavines(world)
    if (world.mode !== 'camp') refreshRaiderRoute(world)
    world.diagonalRoutes = true
  }
  // Old detached battles had no position on the map. Resume at the camp reveal.
  if (world.camp?.fighters) {
    delete world.camp
    if (world.mode === 'journey') onward(world)
    else return fresh('camp', 1, world.seed)
  }
  if (world.camp && !world.camp.flags) {
    // Pre-expansion battles restart at the new spawn points. Keep the treasury and previous lands.
    world.blocks = [world.frontier, ...Array.from({ length: world.frontier }, (_, i) => world.frontier - i)]
    world.party = []
    remapTiles(world, world.width, world.width + W)
    world.width += W
    world.phase = 'plan'
    world.camp = newCamp(world)
    refreshRaiderRoute(world)
  }
  if (world.camp) {
    const c = world.camp
    if (!Array.isArray(c.tickets)) {
      const legacy = Array.isArray(c.score) ? c.score : [0, 0]
      c.tickets = legacy.map(v => Math.max(1, Math.round(ticketStart *
        (1 - Math.max(0, Math.min(1, (Number.isFinite(v) ? v : 0) / 1200))))))
      c.bleed = [0, 0]
    }
    delete c.score
    if (!Array.isArray(c.bleed) || c.bleed.length !== 2 || !c.bleed.every(Number.isFinite))
      c.bleed = [0, 0]
    c.bleed = c.bleed.map(v => Math.max(0, Math.min(bleedTicks - 1, Math.floor(v))))
    c.tickets = c.tickets.map(v => Math.max(0, Math.min(ticketStart, Math.round(v))))
    if (c.winner === 0) c.tickets[1] = 0
    else if (c.winner === 1) c.tickets[0] = 0
    c.intel ??= []
    c.deaths ??= []
  }
  world.pings = Array.isArray(world.pings)
    ? world.pings.filter(p => validPing(p, world))
    : []
  if (!rules.wave.difficulties?.[world.difficulty]) world.difficulty = 'normal'
  if (world.area === 'ruins' && !Number.isInteger(world.laneStart)) world.laneStart = world.tick
  if (!Number.isFinite(world.reviveAt)) world.reviveAt = 0
  clearLegacyBuilds(world)
  migrateLegacyRelics(world)
  sanitizeCatalogState(world)
  normalizeBlueprintState(world)
  normalizeMoveState(world)
  normalizeExploration(world)
  normalizeHeroProgress(world)
  normalizeGroundItems(world)
  if (legacyLoot) migrateLegacyLoot(world)
  if (heroesAvailable(world)) meetHeroes(world)
  world.playerStats = normalizePlayerStats(world.playerStats)
  ensureNotices(world)
  if (world.light) world.light.deaths ??= []
  if (isLegacyWorld10(world)) resetWorld10(world)
  else if (isRookArena(world)) normalizeRookState(world)
  if (world.light?.location === 'yard') syncYardRoute(world, true)
  else if (!world.camp) refreshRaiderRoute(world)
  if (!world.camp) restoreWalkers(world)
  normalizeRangerSkills(world)
  if (world.camp) reconcileCampRoster(world)
  else reconcileMixedFillers(world)
  return world
}


export function restoreState(g, snapshot) {
  if (!isRecord(snapshot?.game)) return false
  const { game, checkpoint: saved } = snapshot
  if (saved != null && (!isRecord(saved) || saved.mode !== game.mode ||
      saved.branch !== game.branch || saved.world !== game.world ||
      saved.seed !== game.seed)) return false
  if (isLegacyGreatwoodSave(game)) {
    if (!validSavedCamp(game.savedCamp, ['threeWatches']) ||
        (saved != null && !isLegacyGreatwoodSave(saved))) return false
    let world
    try {
      world = replaceLegacyGreatwoodWorld(snapshot.game)
    } catch {
      return false
    }
    install(g, world)
    checkpoints.delete(g)
    saveCheckpoint(g)
    return true
  }
  if (!storedGame(snapshot.game)) return false
  const branch = snapshot.game.branch !== undefined
  let checkpointInput = snapshot.checkpoint
  if (snapshot.checkpoint != null) {
    if (branch && saved.savedCamp === undefined)
      checkpointInput = { ...saved, savedCamp: game.savedCamp }
    if (!storedGame(checkpointInput)) return false
  }
  if (snapshot.checkpoint != null &&
      (snapshot.game.act1Economy !== snapshot.checkpoint.act1Economy ||
       snapshot.game.buildingShares !== snapshot.checkpoint.buildingShares)) return false
  let world, checkpoint
  try {
    world = restoreWorld(snapshot.game)
    checkpoint = checkpointInput ? restoreWorld(checkpointInput) : null
    if (checkpoint && (isGreatwood(checkpoint) || isThreeWatches(checkpoint))) delete checkpoint.savedCamp
  } catch {
    return false
  }
  install(g, world)
  if (checkpoint) {
    checkpoints.set(g, checkpoint)
  } else checkpoints.delete(g)
  return true
}


function campSnapshotWithoutBranch(g, branch = 'greatwood') {
  const snap = structuredClone(g)
  delete snap[branch]
  delete snap.savedCamp
  delete snap.run
  delete snap.connections
  return snap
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

function seatPartyAtOpening(g) {
  const used = new Set()
  const party = [...(g.party ?? [])]
  const fieldFighters = party.filter(h => !isBuilderType(h.type))
  const builders = party.filter(h => isBuilderType(h.type))
  const place = (list, tiles) => {
    for (const h of list) {
      let tile = tiles.find(candidate => !used.has(candidate))
      if (tile == null) tile = greatwoodKeepTile(g)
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
        Object.assign(h, { team: 0, z: surfaceGround(g, a, b), vz: 0, yaw: Math.PI / 2, pitch: 0, input: null, cooldown: 0, crouch: false, grounded: true })
      } else h.facing = Math.PI
    }
  }
  place(fieldFighters, fieldFighters.flatMap(h => greatwoodOpeningStartTiles(g, h)))
  place(builders, builders.flatMap(h => greatwoodOpeningStartTiles(g, h)))
}

function surfaceGround(g, a, b) {
  // All Greatwood terrain is level; grounded Ranger kits stand at zero.
  return 0
}

// A save made while walking out of Camp can still use the folded map.
// Keep the seed, inventory and discoveries, and muster at the new gate.
// Leave running battles and construction in their original coordinate space.
function unfoldGreatwoodApproach(g) {
  const c = g.continuation
  if (c?.version !== 1 || !c.approach || !c.old.fold || g.wave || g.phase !== 'plan' ||
      g.towers.some(t => !t.fixed) || g.blueprintJobs?.length || g.blueprintRequests?.length) return
  const { fold, ...old } = c.old
  const left = northOrigin(old), yOffset = GREATWOOD_HEIGHT + WOODS
  const width = northWidth(old, 1)
  remapPositions(g, width, false, (a, b) => {
    if (a < c.left) return [a + left, b]
    const col = a - c.left, row = b - c.yOffset
    return row < -WOODS ? [fold - 1 - col, yOffset + row + roadRise] : [fold + col, yOffset + row]
  })
  g.continuation = { version: 2, left, yOffset, old, forests: [], approach: true }
  g.width = width
  g.height = boardHeight(g)
  for (const ring of g.greatwood.rings) ring.a += left
  for (const [index, h] of g.party.entries()) {
    clearOrders(h)
    const tile = (yOffset + 10 + [0, -1, 1][Math.floor(index / 3) % 3]) * width + fold + 5 - index % 3
    Object.assign(h, station(tile, width))
    if (h.type === 'ranger') Object.assign(h, { yaw: 0, input: null, z: 0, vz: 0, grounded: true })
  }
  g.pings = []
}

export function enterGreatwood(g, { seed, parked = null } = {}) {
  if (isGreatwood(g)) return g
  const camp = campSnapshotWithoutBranch(g, 'greatwood')
  const branchMeta = g.greatwood && typeof g.greatwood === 'object' ? g.greatwood : null
  const parkedGame = parked?.game && isGreatwood({ ...parked.game, branch: parked.game.branch ?? GREATWOOD_ID })
    ? parked.game : null
  const legacyParked = parked?.game && !parkedGame ? parked.game : null
  const completed = !!((branchMeta && Number(branchMeta.version) === GREATWOOD_VERSION && branchMeta.completed) ||
    parkedGame?.greatwood?.secured)
  if (parkedGame) {
    const restored = structuredClone(parked.game)
    install(g, restored)
    g.branch = GREATWOOD_ID
    g.branchVersion = GREATWOOD_VERSION
    g.savedCamp = camp
    if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
    else checkpoints.delete(g)
    // Normalize the active battlefield without discarding its parked state.
    const world = restoreGreatwoodWorld(structuredClone(g))
    install(g, world)
    // restoreGreatwoodWorld normalized deep clones; refresh live checkpoint map separately.
    if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
    if (heroesAvailable(g)) meetHeroes(g)
    return g
  }
  const campSeed = (camp.seed ?? 0) >>> 0
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0
    : legacyParked && Number.isInteger(legacyParked.seed) ? legacyParked.seed >>> 0
      : hashSeed(campSeed, 0x6777)
  const tuning = greatwoodTuning()
  const parent = camp
  const continuous = camp.mode === 'journey' && camp.width > W && camp.frontier >= 10
  const oldMeta = continuous ? continuationOld(camp) : null
  const left = continuous ? northOrigin(oldMeta) : 0
  const yOffset = GREATWOOD_HEIGHT + WOODS
  const width = continuous ? northWidth(oldMeta, 1) : GREATWOOD_WIDTH
  if (continuous) remapToContinuation(g, oldMeta, 0, yOffset, width)
  // Keep the parent Journey's depth/frontier/routeVersion and gates untouched.
  g.branch = GREATWOOD_ID
  g.branchVersion = GREATWOOD_VERSION
  g.mode = parent.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = GREATWOOD_ID
  else delete g.world
  g.area = 'forest'
  g.width = width
  g.height = boardHeight(g)
  if (continuous) {
    g.continuation = { version: 2, left, yOffset, old: oldMeta, forests: [] }
  } else delete g.continuation
  g.seed = chosenSeed
  g.savedCamp = camp
  delete g.light
  delete g.camp
  delete g.blocks
  delete g.savedLanes
  delete g.laneStart
  delete g.outing
  g.greatwood = newGreatwoodState(g, { completed })
  g.greatwood.secured = false
  g.greatwood.completed = completed
  g.savedCamp = camp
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
  g.gold = tuning.gold ?? 380
  g.hp = rules.wave.hearts
  g.tick = 0
  g.wave = 0
  g.epoch = 0
  g.spawned = 0
  g.waveStart = 0
  g.phase = 'plan'
  g.paused = false
  g.countdown = 0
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
    g.units = []
    g.allies = (g.allies ?? []).filter(u => u.structure)
    g.blueprintRequests = []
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
    if (continuous) {
      clearOrders(h); clearStatus(h); clearBuffs(h)
      h.ready = 0
      h.destination = null
      h.attackMove = null
      h.patrol = null
      h.follow = null
      h.target = null
      if (Array.isArray(h.cool)) h.cool.fill(0)
      if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    }
  }
  g.next = Array(boardTiles(g)).fill(-1)
  if (!continuous) seatPartyAtOpening(g)
  normalizeHeroProgress(g)
  if (heroesAvailable(g)) meetHeroes(g)
  normalizeRangerSkills(g)
  if (g.camp) reconcileCampRoster(g)
  refreshRaiderRoute(g)
  updateGreatwoodVision(g)
  saveCheckpoint(g)
  return g
}

export function leaveGreatwood(g, { park = true } = {}) {
  if (!isGreatwood(g) || !g.savedCamp) return false
  const camp = structuredClone(g.savedCamp)
  const active = structuredClone(g)
  delete active.savedCamp
  delete active.run
  delete active.connections
  const checkpoint = checkpoints.has(g) ? structuredClone(checkpoints.get(g)) : null
  const completed = !!(g.greatwood?.completed || g.greatwood?.secured)
  const secured = !!g.greatwood?.secured
  install(g, camp)
  g.greatwood = {
    version: GREATWOOD_VERSION,
    completed,
    ...(park || secured ? { parked: { game: active, checkpoint, secured } } : {}),
  }
  checkpoints.delete(g)
  return true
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
  const g = fresh('journey', 1, seed, difficulty)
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

export function freshGreatwood(seed = randomSeed(), difficulty = 'normal', mode = 'journey') {
  const g = fresh('journey', 1, seed, difficulty)
  // A compact, valid Camp snapshot for the standalone branch fixture.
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
  if (mode === 'endless') {
    g.mode = 'endless'
    g.world = GREATWOOD_ID
  }
  return enterGreatwood(g, { seed: seed >>> 0 })
}

// A Journey started directly at a Camp branch still owns every earlier
// world on the route. Build the full Act I route, finish Rook into Camp, and
// keep the saved Camp snapshot as the parent of the outing.
function journeyCampBefore(worldId, seed, difficulty) {
  const g = fresh('journey', 1, seed, difficulty, undefined, 'blind-end')
  completeRookArena(g)
  g.area = 'camp'
  g.depth = 5
  delete g.outing
  g.light.location = 'timberwatch'
  if (worldId === 'three-watches')
    g.greatwood = { version: GREATWOOD_VERSION, completed: true }
  saveCheckpoint(g)
  return g
}

export function fresh(mode = 'journey', depth = 1, seed = randomSeed(), difficulty = 'normal', area, world, extra = {}) {
  if (mode === 'greatwood' || (isRecord(mode) && mode.mode === 'greatwood')) {
    const endless = isRecord(mode) && mode.mode === 'greatwood' && mode.endless === true
    if (isRecord(mode)) return freshGreatwood(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshGreatwood(seed, difficulty)
  }
  if (mode === 'three-watches' || (isRecord(mode) && mode.mode === 'three-watches')) {
    const endless = isRecord(mode) && mode.mode === 'three-watches' && mode.endless === true
    if (isRecord(mode)) return freshThreeWatches(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshThreeWatches(seed, difficulty)
  }
  if (isRecord(mode)) {
    const options = mode
    mode = options.mode ?? 'journey'
    depth = options.depth ?? 1
    seed = options.seed ?? randomSeed()
    difficulty = options.difficulty ?? 'normal'
    area = options.area ?? options.world ?? options.map
    world = options.world ?? options.map
  }
  const resolved = resolveMode(mode, area, world)
  if (!resolved) throw new Error(mode === 'endless' || endlessAreas.includes(mode) || endlessAreas.includes(area)
    ? 'Unknown world' : 'Unknown mode')
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  mode = resolved.mode
  if (resolved.world === 'greatwood') {
    if (mode === 'journey')
      return enterGreatwood(journeyCampBefore('greatwood', seed, difficulty), { seed: seed >>> 0 })
    return freshGreatwood(seed, difficulty, mode)
  }
  if (resolved.world === 'three-watches') {
    if (mode === 'journey')
      return enterThreeWatches(journeyCampBefore('three-watches', seed, difficulty), { seed: seed >>> 0 })
    return freshThreeWatches(seed, difficulty, mode)
  }
  const blueprintDef = resolved.world ? findWorld(resolved.world)
    : mode === 'journey' ? findWorld('ravine')
      : legacyWorldForArea(resolved.area)
  const blueprint = mode !== 'camp' && resolved.area !== 'camp' && blueprintDef?.blueprint === true
  const startDepth = mode === 'journey' && resolved.startWorld ? findWorld(resolved.startWorld)?.depth ?? 1 : 1
  const selectedEndless = mode === 'endless' && !!resolved.world
  area = mode === 'journey' ? areaAt(1) : resolved.area
  if (resolved.world && mode === 'endless') depth = resolved.depth
  const routeVersion = mode === 'journey' || resolved.world ? 1 : undefined
  const g = {
    mode, area,
    depth: mode === 'journey' ? 1 : depth,
    frontier: selectedEndless ? depth : 1,
    width: W,
    difficulty,
    ...(mode === 'journey' ? { discovered: 0 } : selectedEndless ? { discovered: 4 } : {}),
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
    g.blocks = selectedEndless ? [depth, depth] : [1, 1]
    g.width = 2 * W
    g.camp = newCamp(g)
  }
  if (area === 'ruins') setupLane(g)
  if (routeVersion && depth >= 6 && !g.camp) setupLight(g, { preserveGold: isAct1(g) })
  if (isAct1(g)) initializeAct1(g)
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
  if (mode === 'journey') {
    if (startDepth > 1) g.discovered = 4
    while (g.frontier < startDepth) onward(g)
    saveCheckpoint(g)
  }
  return g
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
function initializeAct1(g, { notice = false } = {}) {
  for (const h of g.party ?? []) clearOrders(h)
  for (const t of g.towers ?? []) if (t.building) t.building = 0
  const index = g.frontier - 1
  const base = rules.wave.act1Gold?.[index] ?? 0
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
  g.gold = 0
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
  for (const h of g.party ?? []) clearOrders(h)
  g.blueprintJobs = []
  for (const t of g.towers ?? []) if (t.building) t.building = 0
}

export function onward(g) {
  if (isGreatwood(g) || isThreeWatches(g)) return
  cancelTowerMove(g)
  g.towerMove = null
  g.combatMoveUsed = false
  if (g.mode !== 'journey') {
    const world = worldDefFor(g)?.id
    const blueprint = g.blueprint === true
    Object.assign(g, world
      ? fresh(g.mode, 1, undefined, g.difficulty, undefined, world, { blueprint })
      : fresh(g.mode, g.depth + 1, undefined, g.difficulty, g.area, undefined, { blueprint }))
    delete g.worldScaling
    return
  }
  const depth = g.frontier + 1
  delete g.worldScaling
  if (g.camp && depth !== 5) delete g.camp
  g.party = g.party.filter(h => h.type !== 'ranger')
  const wide = areaAt(depth, g) === 'camp'
  if (wide) g.blocks ??= Array.from({ length: g.frontier }, (_, i) => g.frontier - i)
  if (g.blocks) g.blocks.unshift(depth)
  if (wide) g.blocks.unshift(depth)
  const oldWidth = g.width, newWidth = oldWidth + (wide ? 2 * W : W)
  remapTiles(g, oldWidth, newWidth)
  g.width = newWidth
  g.frontier++
  g.depth = g.frontier
  g.area = areaAt(g.frontier, g)
  g.cleared = false
  ensureExploration(g)
  g.phase = 'plan'
  g.countdown = rules.wave.countdown
  g.wave = 0
  g.epoch++
  g.spawned = 0
  g.waveStart = 0
  g.units = []
  g.shots = []
  g.blueprintJobs = []
  for (const t of g.towers ?? []) delete t.focusId
  g.allies = g.allies.filter(u => u.structure)
  for (const u of g.allies) clearStatus(u)
  g.reviveAt = 0
  for (const h of g.party) {
    clearOrders(h)
    h.respawn = 0
    h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    h.ready = g.tick
    h.hp = heroStats(h).hp
    clearBuffs(h)
  }
  if (g.area === 'camp') {
    for (const h of g.party) saveHeroProgress(g, h)
    g.party = []
    g.camp = newCamp(g)
  }
  const act1 = isAct1(g)
  if (!act1) {
    const prospecting = buffTotal(g, 'coin')
    if (prospecting > 0) g.gold += prospecting * 20
  }
  if (g.routeVersion && g.frontier >= 6) setupLight(g, { preserveGold: act1 })
  if (g.area === 'ruins') setupLane(g)
  if (act1) initializeAct1(g, { notice: true })
  refreshRaiderRoute(g)
  if (heroesAvailable(g)) meetHeroes(g)
  saveCheckpoint(g)
}

// Run on the first peaceful tick, including when loading a cleared save.
// The Rook victory checkpoint remains a valid Act I save in its own right.
export function extendWest(g) {
  if (g.mode !== 'journey' || !g.gates || g.frontier !== 10 || g.phase !== 'plan') return false
  if (isThreeWatches(g)) return false
  if (isGreatwood(g)) {
    if (!g.continuation || !g.greatwood.secured || !g.savedCamp) return false
    enterThreeWatches(g, { parked: g.savedCamp.threeWatches?.parked })
  } else {
    if (!g.light || g.width <= W) return false
    g.area = 'camp'
    g.depth = 5
    g.light.location = 'timberwatch'
    delete g.outing
    for (const [index, h] of g.party.entries()) {
      clearOrders(h)
      const tile = sectorStart(g, 5) + 5 - index % 3 + [0, -1, 1][Math.floor(index / 3) % 3] * g.width
      Object.assign(h, station(tile, g.width), { hp: heroStats(h).hp, respawn: 0 })
      if (h.type === 'ranger')
        Object.assign(h, { input: null, yaw: 0, pitch: 0, z: 0, vz: 0, grounded: true })
    }
    const watches = g.threeWatches?.parked
    if (watches || (g.greatwood?.completed && !g.greatwood.parked))
      enterThreeWatches(g, { parked: watches })
    else enterGreatwood(g, { parked: g.greatwood?.parked })
  }
  if (g.continuation && !g.wave && g.phase === 'plan' && !g.greatwood?.secured && !g.threeWatches?.secured) {
    g.continuation.approach = true
    saveCheckpoint(g)
  }
  return true
}

export function completeRookArena(g) {
  if (!isRookArena(g) || !g.rook || g.rook.defeated) return
  routRookArena(g)
  const journey = g.mode === 'journey'
  const awarding = journey && !g.gates
  if (journey) g.gates ??= { west: {}, east: {} }
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.spawned = 0
  if (awarding && isAct1(g)) closeAct1Economy(g)
  if (journey) saveCheckpoint(g)
}

export function beginWave(g) {
  lockWorldScaling(g)
  g.combatMoveUsed = false
  if (isGreatwood(g)) {
    g.countdown = 0
    g.greatwood.windowTicks = 0
    g.waveStart = g.tick
    g.phase = 'play'
    prepareGreatwoodWave(g)
    updateGreatwoodVision(g)
    saveCheckpoint(g)
    return
  }
  if (isThreeWatches(g)) {
    g.countdown = 0
    g.waveStart = g.tick
    g.phase = 'play'
    beginThreeWatches(g)
    saveCheckpoint(g)
    return
  }
  if (g.area === 'ruins') syncLaneScaling(g)
  g.countdown = 0
  if (g.light) {
    startLight(g)
    if (g.depth === 8) g.laneStart = g.tick
  }
  g.waveStart = g.tick
  g.phase = 'play'
}

// Retry restores the world saved at its reveal, but each present player returns
// as the character they had when it was lost, alive at that world's keep.
function respawnLostParty(restored, lostParty) {
  const saved = new Map(restored.party.map(h => [h.player, h]))
  const party = []
  for (const member of lostParty) {
    if (!Number.isInteger(member?.player) || member.player <= 0) continue
    let h = saved.get(member.player)
    const savedType = h?.type
    const type = characterAvailable(restored, member.type)
      ? member.type
      : savedType != null && characterAvailable(restored, savedType)
        ? savedType
        : WORKER
    if (!h) {
      h = {
        player: member.player, active: true, respawn: -1, cool: [0, 0, 0, 0], ready: 0,
        level: 1, xp: 0, points: 1, learned: {},
      }
    }
    if (h.type !== type) {
      const previousType = h.type
      h.type = type
      if (previousType === 'ranger') clearPlayerRangerSkills(restored, member.player)
      if (type === 'ranger') {
        delete h.inventory
        delete h.itemCool
        Object.assign(h, {
          team: 0, slot: member.player, z: 0, vz: 0, yaw: -Math.PI / 2, pitch: 0,
          input: null, cooldown: 0,
        })
        resetRangerKit(h)
      } else {
        delete h.z
        delete h.team
        delete h.input
        if (isHeroChoice(type)) loadHeroProgress(restored, h)
        else {
          delete h.inventory
          delete h.itemCool
        }
      }
    }
    h.active = true
    h.respawn = -1
    h.cool = [0, 0, 0, 0]
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    h.ready = restored.tick
    clearOrders(h)
    clearStatus(h)
    clearBuffs(h)
    party.push(h)
  }
  restored.party = party
  for (const h of party) {
    h.respawn = 0
    revive(restored, h)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
  }
}

export function restoreCheckpoint(g) {
  const saved = checkpoints.get(g)
  if (!saved) {
    if (isGreatwood(g) || isThreeWatches(g)) {
      // No checkpoint yet: rebuild the wave start in place.
      g.units = []
      g.shots = []
      g.phase = 'plan'
      g.wave = 0
      g.spawned = 0
      if (isThreeWatches(g)) {
        g.threeWatches.schedule = []
        g.threeWatches.waveStarted = false
        g.threeWatches.combatTicks = 0
        g.threeWatches.nextGrant = 0
        g.countdown = g.threeWatches.tuning.planTicks ?? 600
      }
      saveCheckpoint(g)
      return
    }
    install(g, fresh('journey'))
    saveCheckpoint(g)
    return
  }
  const present = new Set(g.party.map(p => p.player))
  const lostParty = g.party.map(p => ({ player: p.player, type: p.type }))
  const savedCamp = isGreatwood(g) || isThreeWatches(g) ? g.savedCamp : null
  const restored = structuredClone(saved)
  if (isGreatwood(g)) {
    restored.savedCamp = structuredClone(savedCamp)
    restored.branch = GREATWOOD_ID
    restored.branchVersion = GREATWOOD_VERSION
  } else if (isThreeWatches(g)) {
    restored.savedCamp = structuredClone(savedCamp)
    restored.branch = THREE_WATCHES_ID
    restored.branchVersion = THREE_WATCHES_VERSION
  }
  const legacyLoot = restored.groundItems === undefined
  restored.party = restored.party.filter(p => present.has(p.player))
  restored.pings = []
  normalizeRangerSkills(restored)
  if (restored.camp) reconcileCampRoster(restored)
  if (isRookArena(restored)) normalizeRookState(restored)
  clearLegacyBuilds(restored)
  migrateLegacyRelics(restored)
  sanitizeCatalogState(restored)
  normalizeMoveState(restored)
  normalizeExploration(restored)
  normalizeHeroProgress(restored)
  normalizeGroundItems(restored)
  if (legacyLoot) migrateLegacyLoot(restored)
  if (heroesAvailable(restored)) meetHeroes(restored)
  ensureNotices(restored)
  if (isGreatwood(restored)) {
    restored.greatwood = { ...newGreatwoodState(restored, { completed: !!restored.greatwood?.completed }), ...(restored.greatwood ?? {}) }
    restored.greatwood.rings = restored.greatwood.rings ?? newGreatwoodState(restored).rings
    refreshRaiderRoute(restored)
    updateGreatwoodVision(restored)
  } else if (isThreeWatches(restored)) {
    restored.threeWatches = { ...newThreeWatchesState(restored, { completed: !!restored.threeWatches?.completed }), ...(restored.threeWatches ?? {}) }
  } else if (!restored.camp) {
    respawnLostParty(restored, lostParty)
  }
  install(g, restored)
  if (isGreatwood(g) || isThreeWatches(g)) checkpoints.set(g, structuredClone(saved))
}

// All players share one world. These helpers remain for callers that used
// the old per-area queries.
export const location = g => g
export function retreat(g, player) {
  if (g.camp) return retreatRanger(g, player)
  const h = g.party.find(p => p.player === player)
  if (!h || ((isGreatwood(g) || isThreeWatches(g)) && h.respawn > 0)) return false
  if (h.type === 'ranger') cancelRangerHold(h)
  cancelTowerMove(g, player)
  retreatHero(g, h)
  return true
}
export function depart(g, player) {
  cancelTowerMove(g, player)
  if (g.camp) releaseRanger(g, player)
  else {
    const held = g.party.find(p => p.player === player)
    if (held?.type === 'ranger') cancelRangerHold(held)
    const ranger = g.party.find(p => p.player === player)?.type === 'ranger'
    if (ranger) {
      const h = g.party.find(p => p.player === player)
      savePlayerInventory(g, player, h)
      clearPlayerRangerSkills(g, player)
    }
  }
  for (const h of g.party) if (h.player === player) saveHeroProgress(g, h)
  g.party = g.party.filter(p => p.player !== player)
  if (!g.camp) reconcileMixedFillers(g)
}

// Each world adds a party-wide slot budget when revealed. Worlds beyond the
// configured Journey list (later endless cycles) repeat the final entry.
export const partyBuildingCap = g => {
  if (isThreeWatches(g)) return threeWatchesSlotTotal(g)
  if (isGreatwood(g)) return greatwoodSlotTotal(g)
  if (isAct1(g)) return act1SlotsFor(g)
  const slots = rules.wave.buildingSlots
  const world = worldNumber(g)
  let cap = 0
  for (let i = 0; i < Math.min(world, slots.length); i++) cap += slots[i]
  if (world > slots.length) cap += (world - slots.length) * slots.at(-1)
  return cap
}
function partyPlayers(g) {
  const players = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0) players.add(h.player)
  return [...players].sort((a, b) => a - b)
}
// Split each world's team total evenly among deployed seats. New-version Act I
// and Greatwood runs enforce both the seat share and the world total; older
// modes keep their unrestricted pool or cumulative personal budget.
export function buildingCap(g, player) {
  if (usesBuildingShares(g)) return buildingShareCap(g, player)
  const total = partyBuildingCap(g)
  if (isGreatwood(g) || isThreeWatches(g) || isAct1(g)) return total
  const players = partyPlayers(g)
  const count = players.length || 1
  const base = Math.floor(total / count)
  const extra = total % count
  const index = Number.isInteger(player) ? players.indexOf(player) : -1
  if (index < 0) return base + (extra > 0 ? 1 : 0)
  return base + (index < extra ? 1 : 0)
}
// Older callers asked for the per-wave placement allowance; slots replaced it.
export const allowance = buildingCap
export const buildTime = g => Math.max(5, Math.round(rules.wave.buildTicks / (1 + buffTotal(g, 'build') * 0.5)))

export { isThreeWatches, threeWatchesUnlocked } from './three-watches-map.js'
export { threeWatchesSlotTotal, threeWatchesSchedule, threeWatchesWaves } from './three-watches.js'
