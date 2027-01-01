import { FOREST_REVISION, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { rules, heroStats, saveHeroProgress, normalizeHeroProgress, meetHeroes } from './config.js'
import { x, y, hashSeed, randomSeed, boardTiles, greatwoodKeepTile, isGreatwood } from './world.js'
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
import { isRecord } from './save-validation.js'
import {
  sanitizeCatalogState, normalizeBlueprintState,
  normalizeMoveState, restoreWalkers,
} from './save-normalize.js'
import { saveCheckpoint } from './checkpoints.js'
import { freshForestBase } from './fresh.js'

export function restoreGreatwoodWorld(world) {
  const saved = world.greatwood ?? {}
  const base = newGreatwoodState(world, { completed: !!saved.completed })
  world.mode = world.mode === 'endless' ? 'endless' : 'journey'
  if (world.mode === 'endless') world.world = GREATWOOD_ID
  else delete world.world
  world.area = 'forest'
  world.width = forestWidth(world)
  world.height = forestDepth(world)
  world.branch = GREATWOOD_ID
  world.branchVersion = GREATWOOD_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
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

export function enterGreatwood(g, { seed, revision = FOREST_REVISION, standalone = null } = {}) {
  if (isGreatwood(g)) return g
  const branchMeta = g.greatwood && typeof g.greatwood === 'object' ? g.greatwood : null
  const completed = !!(branchMeta && Number(branchMeta.version) === GREATWOOD_VERSION && branchMeta.completed)
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0 : hashSeed((g.seed ?? 0) >>> 0, 0x6777)
  const layout = { forestRevision: revision }
  const tuning = greatwoodTuning(layout)
  if (revision) g.forestRevision = revision
  else delete g.forestRevision
  g.branch = GREATWOOD_ID
  g.branchVersion = GREATWOOD_VERSION
  g.mode = g.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = GREATWOOD_ID
  else delete g.world
  g.area = 'forest'
  g.width = forestWidth(layout)
  g.height = forestDepth(layout)
  g.seed = chosenSeed
  g.standalone = standalone ?? GREATWOOD_ID
  delete g.light
  delete g.camp
  delete g.blocks
  delete g.savedLanes
  delete g.laneStart
  const found = Array.isArray(g.exploration?.found) ? structuredClone(g.exploration.found) : []
  const heroProgress = g.heroProgress && typeof g.heroProgress === 'object'
    ? structuredClone(g.heroProgress) : {}
  const party = Array.isArray(g.party) ? g.party : []
  g.greatwood = newGreatwoodState(g, { completed })
  g.greatwood.secured = false
  g.greatwood.completed = completed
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
  delete g.personalGold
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
  g.party = party
  for (const h of g.party) {
    h.active = h.active !== false
    h.respawn = 0
  }
  g.next = Array(boardTiles(g)).fill(-1)
  seatPartyAtOpening(g)
  normalizeHeroProgress(g)
  if (heroesAvailable(g)) meetHeroes(g)
  normalizeRangerSkills(g)
  if (g.camp) reconcileCampRoster(g)
  refreshRaiderRoute(g)
  updateGreatwoodVision(g)
  saveCheckpoint(g)
  return g
}

export function freshGreatwood(seed = randomSeed(), difficulty = 'normal', mode = 'journey', revision = FOREST_REVISION, { standalone = null } = {}) {
  const g = freshForestBase(seed, difficulty, mode, GREATWOOD_ID, standalone)
  return enterGreatwood(g, { seed: seed >>> 0, revision, standalone })
}
