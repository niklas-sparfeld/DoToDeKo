import { rules, heroStats, saveHeroProgress, normalizeHeroProgress, meetHeroes } from './config.js'
import { W, x, y, WOODS, northWidth, hashSeed, boardHeight, boardTiles, greatwoodKeepTile, isGreatwood } from './world.js'
import {
  isBuilderType,
} from './builders.js'
import { normalizeExploration } from './explore.js'
import { normalizeGroundItems } from './inventory.js'
import { ensureNotices } from './notices.js'
import { heroesAvailable } from './expedition.js'
import { normalizeRangerSkills, resetRangerKit } from './rifle-skills.js'
import { reconcileCampRoster } from './camp.js'
import { normalizePlayerStats } from './stats.js'
import { refreshRaiderRoute } from './pathing.js'
import { validPing } from './ping.js'
import { station, clearOrders, clearStatus, clearBuffs } from './units.js'
import { GREATWOOD_ID, GREATWOOD_VERSION, GREATWOOD_WIDTH, GREATWOOD_HEIGHT } from './greatwood-map.js'
import {
  newGreatwoodState, updateGreatwoodVision, greatwoodTuning, greatwoodOpeningStartTiles,
} from './greatwood.js'
import { validContinuation, continuationOld, northOrigin, remapToContinuation, remapPositions } from './continuation.js'
import { isRecord, validParty, validSavedCamp } from './save-validation.js'
import {
  clearLegacyBuilds, migrateLegacyRelics, sanitizeCatalogState, normalizeBlueprintState,
  normalizeMoveState, restoreWalkers,
} from './save-normalize.js'
import { checkpoints, install, saveCheckpoint } from './checkpoints.js'
import { freshBase } from './fresh.js'

export function restoreGreatwoodWorld(world) {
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

// Version 1 patrol saves are retired with their map and wave rules. Keep the
// party, progression and suspended Camp, but restart the outing in the new
// Greatwood from its opening clearing.
export function isLegacyGreatwoodSave(state) {
  if (!isRecord(state) || state.branch !== GREATWOOD_ID) return false
  return state.branchVersion === 1 && state.greatwood?.version === 1 &&
    ['journey', 'endless'].includes(state.mode) && state.area === 'forest' &&
    Number.isInteger(state.seed) && state.seed >= 0 && state.seed <= 0xffffffff &&
    Array.isArray(state.party) && state.party.every(h => h?.type === 'ranger'
      ? Number.isInteger(h.player) && h.player > 0 : validParty(h, state))
}

export function replaceLegacyGreatwoodWorld(saved) {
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

function campSnapshotWithoutBranch(g, branch = 'greatwood') {
  const snap = structuredClone(g)
  delete snap[branch]
  delete snap.savedCamp
  delete snap.run
  delete snap.connections
  return snap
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
export function unfoldGreatwoodApproach(g) {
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

export function freshGreatwood(seed = randomSeed(), difficulty = 'normal', mode = 'journey') {
  const g = freshBase('journey', 1, seed, difficulty)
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
