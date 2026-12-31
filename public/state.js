import { rules, heroStats, saveHeroProgress, loadHeroProgress, normalizeHeroProgress, meetHeroes, lockWorldScaling, buffTotal } from './config.js'
import { normalizeGroundItems } from './inventory.js'
import { normalizeExploration } from './explore.js'
import { newCamp, releaseRanger, retreatRanger, reconcileCampRoster } from './camp.js'
import { ticketStart, bleedTicks } from './camp-map.js'
import { normalizeRangerSkills, clearPlayerRangerSkills, resetRangerKit, savePlayerInventory, cancelRangerHold } from './rifle-skills.js'
import { reconcileMixedFillers } from './rifle-fillers.js'
import { setupLight, startLight, syncYardRoute } from './light.js'
import { isRookArena, normalizeRookState, routRookArena } from './rook.js'
import { syncLaneScaling } from './lane.js'
import { W, randomSeed, sectorStart, sectorOf, isForestBoard } from './world.js'
import { refreshRaiderRoute } from './pathing.js'
import { clearOrders, clearStatus, clearBuffs, retreatHero, station, revive } from './units.js'
import { worldNumber, normalizePlayerStats } from './stats.js'
import { validPing } from './ping.js'
import { ensureNotices } from './notices.js'
import { characterAvailable, heroesAvailable, isHeroChoice } from './expedition.js'
import { isAct1, act1SlotsFor, act1LocalTowers } from './act1.js'
import { usesBuildingShares, buildingShareCap, buildingSlotUsage, threeWatchesSlotTotal, forkedPathSlotTotal, ironwoodSlotTotal, gatheringStormSlotTotal } from './building-slots.js'
import { WORKER } from './builders.js'
import { cancelTowerMove } from './relocate.js'
import { isGreatwood, GREATWOOD_ID, GREATWOOD_VERSION, greatwoodSlotTotal } from './greatwood-map.js'
import { THREE_WATCHES_ID, THREE_WATCHES_VERSION, isThreeWatches } from './three-watches-map.js'
import { FORKED_PATH_ID, FORKED_PATH_VERSION, isForkedPath } from './forked-path-map.js'
import { IRONWOOD_ID, IRONWOOD_VERSION, isIronwood } from './ironwood-map.js'
import { GATHERING_STORM_ID, GATHERING_STORM_VERSION, isGatheringStorm } from './gathering-storm-map.js'
import { SPRENGLPATZ_ID, TRENCHWORKS_ID, isSprengplatz, isTrenchworks } from './world-policy.js'
import { freshMaul, validMaulState, normalizeMaulState, isMaulMatch, departMaul, retreatMaul } from './maul.js'
import { normalizeTrenchState, validateTrenchState } from './trench-ground.js'
import { freshRangeState, normalizeRangeState, resetRange, retreatRange } from './range.js'
import { newGreatwoodState, updateGreatwoodVision, prepareGreatwoodWave } from './greatwood.js'
import { newThreeWatchesState } from './three-watches.js'
import { newForkedPathState } from './forked-path.js'
import { newIronwoodState } from './ironwood.js'
import { newGatheringStormState, clearGatheringStormReady } from './gathering-storm.js'
import { checkpoints, install, saveCheckpoint } from './checkpoints.js'
export { checkpoints, install, saveCheckpoint, snapshotState } from './checkpoints.js'
import { endlessAreas, resolveMode } from './modes.js'
export {
  modes, endlessAreas, worldAllowsBlueprint, endlessWorlds, endlessWorldName,
  worldDefFor, resolveMode,
} from './modes.js'
import { remapTiles } from './continuation.js'
import { isRecord, storedGame, validSavedCamp, validGreatwoodState, validThreeWatchesState, validForkedPathState, validIronwoodState, validGatheringStormState } from './save-validation.js'
import {
  sanitizeCatalogState, normalizeBlueprintState, clearLegacyBuilds, migrateLegacyRelics,
  restoreRavines, migrateLegacyLoot, normalizeMoveState, restoreWalkers, stripLegacySaveFields,
} from './save-normalize.js'
import { freshBase, onward, initializeAct1, closeAct1Economy } from './fresh.js'
export { onward, closeAct1Economy } from './fresh.js'
import {
  restoreGreatwoodWorld, unfoldGreatwoodApproach, isLegacyGreatwoodSave,
  replaceLegacyGreatwoodWorld, enterGreatwood, freshGreatwood,
} from './greatwood-lifecycle.js'
export { enterGreatwood, leaveGreatwood, freshGreatwood } from './greatwood-lifecycle.js'
import {
  restoreThreeWatchesWorld, enterThreeWatches, freshThreeWatches, beginThreeWatches,
} from './three-watches-lifecycle.js'
export {
  enterThreeWatches, leaveThreeWatches, freshThreeWatches, beginThreeWatches,
} from './three-watches-lifecycle.js'
import {
  restoreForkedPathWorld, enterForkedPath, freshForkedPath, beginForkedPath,
} from './forked-path-lifecycle.js'
export {
  enterForkedPath, leaveForkedPath, freshForkedPath, beginForkedPath,
} from './forked-path-lifecycle.js'
import {
  restoreIronwoodWorld, enterIronwood, freshIronwood, beginIronwood,
} from './ironwood-lifecycle.js'
export {
  enterIronwood, leaveIronwood, freshIronwood, beginIronwood,
} from './ironwood-lifecycle.js'
import {
  restoreGatheringStormWorld, enterGatheringStorm, freshGatheringStorm, beginGatheringStorm,
} from './gathering-storm-lifecycle.js'
export {
  enterGatheringStorm, leaveGatheringStorm, freshGatheringStorm, beginGatheringStorm,
} from './gathering-storm-lifecycle.js'

export const builtBuilds = (g, player) => usesBuildingShares(g)
  ? buildingSlotUsage(g)?.bySeat.get(player)?.built ?? 0
  : isForestBoard(g)
    ? g.towers.filter(t => !t.fixed).length
    : isAct1(g)
      ? act1LocalTowers(g).filter(t => t.owner === player).length
      : g.towers.filter(t => t.owner === player).length

// Retained for callers that still use the old charge names.
export const usedBuilds = builtBuilds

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
  if (world.mode === 'maul') {
    if (!validMaulState(world)) throw new Error('Unknown mode')
    return normalizeMaulState(world)
  }
  if (world.branch === GREATWOOD_ID) {
    if (!validGreatwoodState(world)) throw new Error('Unknown mode')
    unfoldGreatwoodApproach(world)
    return restoreGreatwoodWorld(world)
  }
  if (world.branch === THREE_WATCHES_ID) {
    if (!validThreeWatchesState(world)) throw new Error('Unknown mode')
    return restoreThreeWatchesWorld(world)
  }
  if (world.branch === FORKED_PATH_ID) {
    if (!validForkedPathState(world)) throw new Error('Unknown mode')
    return restoreForkedPathWorld(world)
  }
  if (world.branch === IRONWOOD_ID) {
    if (!validIronwoodState(world)) throw new Error('Unknown mode')
    return restoreIronwoodWorld(world)
  }
  if (world.branch === GATHERING_STORM_ID) {
    if (!validGatheringStormState(world)) throw new Error('Unknown mode')
    return restoreGatheringStormWorld(world)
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
  const rangeWorld = isSprengplatz(world)
  if (rangeWorld) {
    world.mode = 'endless'
    world.area = 'range'
    world.depth = 1
    world.frontier = 1
    world.world = SPRENGLPATZ_ID
    world.routeVersion = 1
    world.phase = 'play'
    world.countdown = 0
    world.wave = 0
  }
  const legacyLoot = world.groundItems === undefined
  if (!rangeWorld && world.mode === 'journey' && !world.firstCamp) {
    world.firstCamp = world.frontier + ['camp', 'ruins', 'forest', 'ravine'].indexOf(world.area)
    delete world.forestStart
  }
  // Only legacy saves encode the shape of the cut in their routing table.
  if (!world.diagonalRoutes) {
    if (!rangeWorld) {
      restoreRavines(world)
      if (world.mode !== 'camp') refreshRaiderRoute(world)
    }
    world.diagonalRoutes = true
  }
  // Old detached battles had no position on the map. Resume at the camp reveal.
  if (!rangeWorld && world.camp?.fighters) {
    delete world.camp
    if (world.mode === 'journey') onward(world)
    else return fresh('camp', 1, world.seed)
  }
  if (!rangeWorld && world.camp && !world.camp.flags) {
    // Pre-expansion battles restart at the new spawn points. Keep the treasury and previous lands.
    world.blocks = [world.frontier, ...Array.from({ length: world.frontier }, (_, i) => world.frontier - i)]
    world.party = []
    remapTiles(world, world.width, world.width + W)
    world.width += W
    world.phase = 'plan'
    world.camp = newCamp(world)
    refreshRaiderRoute(world)
  }
  if (!rangeWorld && world.camp) {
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
    if (!Array.isArray(c.captures) || c.captures.length !== 2)
      c.captures = [0, 0]
    if (!Array.isArray(c.eliminations) || c.eliminations.length !== 2)
      c.eliminations = [0, 0]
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
  if (rangeWorld) {
    normalizeRangeState(world)
    world.pings = world.pings.filter(p => validPing(p, world))
  } else if (isTrenchworks(world)) {
    if (!validateTrenchState(world)) throw new Error('Unknown mode')
    normalizeTrenchState(world)
    refreshRaiderRoute(world)
  } else if (world.light?.location === 'yard') syncYardRoute(world, true)
  else if (!world.camp) refreshRaiderRoute(world)
  if (!rangeWorld && !isTrenchworks(world) && !world.camp) restoreWalkers(world)
  normalizeRangerSkills(world)
  if (world.camp) reconcileCampRoster(world)
  else if (!rangeWorld && !isTrenchworks(world)) reconcileMixedFillers(world)
  return world
}


export function restoreState(g, snapshot) {
  if (!isRecord(snapshot?.game)) return false
  const game = structuredClone(snapshot.game)
  stripLegacySaveFields(game)
  let saved = snapshot.checkpoint
  if (isRecord(saved)) {
    saved = structuredClone(saved)
    stripLegacySaveFields(saved)
  }
  if (saved != null && (!isRecord(saved) || saved.mode !== game.mode ||
      saved.branch !== game.branch || saved.world !== game.world ||
      saved.seed !== game.seed)) return false
  if (isLegacyGreatwoodSave(game)) {
    if (!validSavedCamp(game.savedCamp, ['threeWatches', 'forkedPath', 'ironwood', 'gatheringStorm']) ||
        (saved != null && !isLegacyGreatwoodSave(saved))) return false
    let world
    try {
      world = replaceLegacyGreatwoodWorld(game)
    } catch {
      return false
    }
    install(g, world)
    checkpoints.delete(g)
    saveCheckpoint(g)
    return true
  }
  if (!storedGame(game)) return false
  const branch = game.branch !== undefined
  let checkpointInput = saved
  if (saved != null) {
    if (branch && saved.savedCamp === undefined)
      checkpointInput = { ...saved, savedCamp: game.savedCamp }
    if (!storedGame(checkpointInput)) return false
  }
  if (saved != null &&
      (game.act1Economy !== saved.act1Economy ||
       game.buildingShares !== saved.buildingShares)) return false
  let world, checkpoint
  try {
    world = restoreWorld(game)
    checkpoint = checkpointInput ? restoreWorld(checkpointInput) : null
    if (checkpoint && isForestBoard(checkpoint)) delete checkpoint.savedCamp
  } catch {
    return false
  }
  install(g, world)
  if (checkpoint) {
    checkpoints.set(g, checkpoint)
  } else checkpoints.delete(g)
  return true
}


// A Journey started directly at a Camp branch still owns every earlier
// world on the route. Build the full Act I route, finish Rook into Camp, and
// keep the saved Camp snapshot as the parent of the outing.
function journeyCampBefore(worldId, seed, difficulty) {
  const g = fresh('journey', 1, seed, difficulty, undefined, 'blind-end')
  completeRookArena(g)
  g.area = 'camp'
  g.depth = 5
  g.light.location = 'timberwatch'
  if (worldId === THREE_WATCHES_ID)
    g.greatwood = { version: GREATWOOD_VERSION, completed: true }
  if (worldId === FORKED_PATH_ID) {
    g.greatwood = { version: GREATWOOD_VERSION, completed: true }
    g.threeWatches = { version: THREE_WATCHES_VERSION, completed: true }
  }
  if (worldId === IRONWOOD_ID) {
    g.greatwood = { version: GREATWOOD_VERSION, completed: true }
    g.threeWatches = { version: THREE_WATCHES_VERSION, completed: true }
    g.forkedPath = { version: FORKED_PATH_VERSION, completed: true }
  }
  if (worldId === GATHERING_STORM_ID) {
    g.greatwood = { version: GREATWOOD_VERSION, completed: true }
    g.threeWatches = { version: THREE_WATCHES_VERSION, completed: true }
    g.forkedPath = { version: FORKED_PATH_VERSION, completed: true }
    g.ironwood = { version: IRONWOOD_VERSION, completed: true }
  }
  saveCheckpoint(g)
  return g
}

export function fresh(mode = 'journey', depth = 1, seed = randomSeed(), difficulty = 'normal', area, world, extra = {}) {
  if (mode === GREATWOOD_ID || (isRecord(mode) && mode.mode === GREATWOOD_ID)) {
    const endless = isRecord(mode) && mode.mode === GREATWOOD_ID && mode.endless === true
    if (isRecord(mode)) return freshGreatwood(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshGreatwood(seed, difficulty)
  }
  if (mode === THREE_WATCHES_ID || (isRecord(mode) && mode.mode === THREE_WATCHES_ID)) {
    const endless = isRecord(mode) && mode.mode === THREE_WATCHES_ID && mode.endless === true
    if (isRecord(mode)) return freshThreeWatches(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshThreeWatches(seed, difficulty)
  }
  if (mode === FORKED_PATH_ID || (isRecord(mode) && mode.mode === FORKED_PATH_ID)) {
    const endless = isRecord(mode) && mode.mode === FORKED_PATH_ID && mode.endless === true
    if (isRecord(mode)) return freshForkedPath(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshForkedPath(seed, difficulty)
  }
  if (mode === IRONWOOD_ID || (isRecord(mode) && mode.mode === IRONWOOD_ID)) {
    const endless = isRecord(mode) && mode.mode === IRONWOOD_ID && mode.endless === true
    if (isRecord(mode)) return freshIronwood(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshIronwood(seed, difficulty)
  }
  if (mode === GATHERING_STORM_ID || (isRecord(mode) && mode.mode === GATHERING_STORM_ID)) {
    const endless = isRecord(mode) && mode.mode === GATHERING_STORM_ID && mode.endless === true
    if (isRecord(mode)) return freshGatheringStorm(mode.seed ?? randomSeed(), mode.difficulty ?? 'normal', endless ? 'endless' : 'journey')
    return freshGatheringStorm(seed, difficulty)
  }
  if (isRecord(mode)) {
    const options = mode
    mode = options.mode ?? 'journey'
    depth = options.depth ?? 1
    seed = options.seed ?? randomSeed()
    difficulty = options.difficulty ?? 'normal'
    area = options.area ?? options.world ?? options.map
    world = options.world ?? options.map
    extra = { ...options, ...extra }
  }
  const resolved = resolveMode(mode, area, world)
  if (!resolved) throw new Error(mode === 'endless' || endlessAreas.includes(mode) || endlessAreas.includes(area)
    ? 'Unknown world' : 'Unknown mode')
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  if (resolved.mode === 'maul') return freshMaul(seed, difficulty, extra)
  mode = resolved.mode
  if (resolved.world === SPRENGLPATZ_ID) return freshRangeState(seed, difficulty)
  if (resolved.world === GREATWOOD_ID) {
    if (mode === 'journey')
      return enterGreatwood(journeyCampBefore(GREATWOOD_ID, seed, difficulty), { seed: seed >>> 0 })
    return freshGreatwood(seed, difficulty, mode)
  }
  if (resolved.world === THREE_WATCHES_ID) {
    if (mode === 'journey')
      return enterThreeWatches(journeyCampBefore(THREE_WATCHES_ID, seed, difficulty), { seed: seed >>> 0 })
    return freshThreeWatches(seed, difficulty, mode)
  }
  if (resolved.world === FORKED_PATH_ID) {
    if (mode === 'journey')
      return enterForkedPath(journeyCampBefore(FORKED_PATH_ID, seed, difficulty), { seed: seed >>> 0 })
    return freshForkedPath(seed, difficulty, mode)
  }
  if (resolved.world === IRONWOOD_ID) {
    if (mode === 'journey')
      return enterIronwood(journeyCampBefore(IRONWOOD_ID, seed, difficulty), { seed: seed >>> 0 })
    return freshIronwood(seed, difficulty, mode)
  }
  if (resolved.world === GATHERING_STORM_ID) {
    if (mode === 'journey')
      return enterGatheringStorm(journeyCampBefore(GATHERING_STORM_ID, seed, difficulty), { seed: seed >>> 0 })
    return freshGatheringStorm(seed, difficulty, mode)
  }
  return freshBase(mode, depth, seed, difficulty, resolved.area, resolved.world, extra)
}

// Run on the first peaceful tick, including when loading a cleared save.
// The Rook victory checkpoint remains a valid Act I save in its own right.
export function extendWest(g) {
  if (g.standalone) return false
  if (g.mode !== 'journey' || !g.gates || g.frontier !== 10 || g.phase !== 'plan') return false
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return false
  if (isGreatwood(g)) {
    if (!g.continuation || !g.greatwood.secured || !g.savedCamp) return false
    enterThreeWatches(g)
  } else {
    if (!g.light || g.width <= W) return false
    g.area = 'camp'
    g.depth = 5
    g.light.location = 'timberwatch'
    for (const [index, h] of g.party.entries()) {
      clearOrders(h)
      const tile = sectorStart(g, 5) + 5 - index % 3 + [0, -1, 1][Math.floor(index / 3) % 3] * g.width
      Object.assign(h, station(tile, g.width), { hp: heroStats(h).hp, respawn: 0 })
      if (h.type === 'ranger')
        Object.assign(h, { input: null, yaw: 0, pitch: 0, z: 0, vz: 0, grounded: true })
    }
    enterGreatwood(g)
  }
  if (g.continuation && !g.wave && g.phase === 'plan' && !g.greatwood?.secured && !g.threeWatches?.secured && !g.forkedPath?.secured && !g.ironwood?.secured && !g.gatheringStorm?.secured) {
    g.continuation.approach = true
    saveCheckpoint(g)
  }
  return true
}

export function completeRookArena(g) {
  if (!isRookArena(g) || !g.rook || g.rook.defeated) return
  routRookArena(g)
  const journey = g.mode === 'journey'
  const awarding = journey && !g.gates && !g.standalone
  if (journey && !g.gates && !g.standalone) g.gates = true
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.spawned = 0
  if (awarding && isAct1(g)) closeAct1Economy(g)
  if (journey && !g.standalone) saveCheckpoint(g)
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
  if (isForkedPath(g)) {
    g.countdown = 0
    g.waveStart = g.tick
    g.phase = 'play'
    beginForkedPath(g)
    saveCheckpoint(g)
    return
  }
  if (isIronwood(g)) {
    g.countdown = 0
    g.waveStart = g.tick
    g.phase = 'play'
    beginIronwood(g)
    saveCheckpoint(g)
    return
  }
  if (isGatheringStorm(g)) {
    beginGatheringStorm(g)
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
  if (isSprengplatz(g)) {
    resetRange(g)
    return
  }
  const saved = checkpoints.get(g)
  if (!saved) {
    if (isForestBoard(g)) {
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
      } else if (isForkedPath(g)) {
        g.forkedPath.schedule = []
        g.forkedPath.waveStarted = false
        g.forkedPath.combatTicks = 0
        g.forkedPath.nextGrant = 0
        g.forkedPath.burnFields = []
        g.countdown = g.forkedPath.tuning.planTicks ?? 600
      } else if (isIronwood(g)) {
        g.ironwood.schedule = []
        g.ironwood.waveStarted = false
        g.ironwood.combatTicks = 0
        g.ironwood.nextGrant = 0
        g.ironwood.burnFields = []
        g.ironwood.pulses = []
        g.countdown = g.ironwood.tuning.planTicks ?? 600
      } else if (isGatheringStorm(g)) {
        g.gatheringStorm.phase = 'plan'
        g.gatheringStorm.release = []
        g.gatheringStorm.combatTicks = 0
        g.gatheringStorm.burnFields = []
        g.gatheringStorm.pulses = []
        g.gatheringStorm.newcomerIds = []
        g.gatheringStorm.highlightUntil = 0
        g.gatheringStorm.revealTicks = 0
        g.gatheringStorm.ready = {}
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
  const savedCamp = isForestBoard(g) ? g.savedCamp : null
  const restored = structuredClone(saved)
  const restoreBranch = (branch, version) => {
    if (savedCamp !== undefined) restored.savedCamp = structuredClone(savedCamp)
    else delete restored.savedCamp
    restored.branch = branch
    restored.branchVersion = version
  }
  if (isGreatwood(g)) restoreBranch(GREATWOOD_ID, GREATWOOD_VERSION)
  else if (isThreeWatches(g)) restoreBranch(THREE_WATCHES_ID, THREE_WATCHES_VERSION)
  else if (isForkedPath(g)) restoreBranch(FORKED_PATH_ID, FORKED_PATH_VERSION)
  else if (isIronwood(g)) restoreBranch(IRONWOOD_ID, IRONWOOD_VERSION)
  else if (isGatheringStorm(g)) restoreBranch(GATHERING_STORM_ID, GATHERING_STORM_VERSION)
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
  } else if (isForkedPath(restored)) {
    restored.forkedPath = { ...newForkedPathState(restored, { completed: !!restored.forkedPath?.completed }), ...(restored.forkedPath ?? {}) }
  } else if (isIronwood(restored)) {
    restored.ironwood = { ...newIronwoodState(restored, { completed: !!restored.ironwood?.completed }), ...(restored.ironwood ?? {}) }
  } else if (isGatheringStorm(restored)) {
    restored.gatheringStorm = { ...newGatheringStormState(restored, { completed: !!restored.gatheringStorm?.completed }), ...(restored.gatheringStorm ?? {}) }
  } else if (!restored.camp) {
    respawnLostParty(restored, lostParty)
  }
  install(g, restored)
  if (isForestBoard(g)) checkpoints.set(g, structuredClone(saved))
}

// All players share one world. These helpers remain for callers that used
// the old per-area queries.
export const location = g => g
export function retreat(g, player) {
  if (isMaulMatch(g)) return retreatMaul(g, player)
  if (isSprengplatz(g)) return retreatRange(g, player)
  if (g.camp) return retreatRanger(g, player)
  const h = g.party.find(p => p.player === player)
  if (!h || (isForestBoard(g) && h.respawn > 0)) return false
  if (h.type === 'ranger') cancelRangerHold(h)
  cancelTowerMove(g, player)
  retreatHero(g, h)
  return true
}
export function depart(g, player) {
  if (isMaulMatch(g)) {
    departMaul(g, player)
    return
  }
  cancelTowerMove(g, player)
  if (isSprengplatz(g)) {
    const held = g.party.find(p => p.player === player)
    if (held?.type === 'ranger') cancelRangerHold(held)
    if (held?.type === 'ranger') clearPlayerRangerSkills(g, player)
  } else if (g.camp) releaseRanger(g, player)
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
  if (!isSprengplatz(g))
    for (const h of g.party) if (h.player === player) saveHeroProgress(g, h)
  g.party = g.party.filter(p => p.player !== player)
  if (!g.camp && !isSprengplatz(g)) reconcileMixedFillers(g)
  if (isGatheringStorm(g)) clearGatheringStormReady(g)
}

// Each world adds a party-wide slot budget when revealed. Worlds beyond the
// configured Journey list (later endless cycles) repeat the final entry.
export const partyBuildingCap = g => {
  if (g?.mode === 'maul') return rules.wave.maul?.buildingSlots ?? 12
  if (isThreeWatches(g)) return threeWatchesSlotTotal(g)
  if (isForkedPath(g)) return forkedPathSlotTotal(g)
  if (isIronwood(g)) return ironwoodSlotTotal(g)
  if (isGatheringStorm(g)) return gatheringStormSlotTotal(g)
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
  if (isForestBoard(g) || isAct1(g)) return total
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
export { isForkedPath, forkedPathUnlocked } from './forked-path-map.js'
export { isIronwood, ironwoodUnlocked } from './ironwood-map.js'
export { isGatheringStorm, gatheringStormUnlocked } from './gathering-storm-map.js'
export { threeWatchesSlotTotal, threeWatchesSchedule, threeWatchesWaves } from './three-watches.js'
export { forkedPathSlotTotal, forkedPathSchedule, forkedPathWaves } from './forked-path.js'
export { ironwoodSlotTotal, ironwoodSchedule, ironwoodWaves } from './ironwood.js'
export { gatheringStormSlotTotal, gatheringStormRounds } from './gathering-storm.js'
