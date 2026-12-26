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

// Only Journey and Endless are advertised as run-creation modes. Legacy camp
// saves and commands still resolve through resolveMode.
export const modes = ['journey', 'endless']
export const endlessAreas = ['ravine', 'forest', 'ruins']
const legacyEndless = new Set(endlessAreas)
const worldDefs = () => Array.isArray(rules.worlds) ? rules.worlds : []
function worldTitle(def) {
  return rules.progression?.[def.progressionIndex ?? def.depth - 1]?.title ?? def.name
}
function slug(value) {
  return typeof value === 'string'
    ? value.trim().toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    : ''
}
function findWorld(value) {
  const defs = worldDefs()
  if (value == null) return null
  if (typeof value === 'number' || /^\d+$/.test(String(value).trim())) {
    const numeric = Number(value)
    const byNumber = defs.find(def => def.world === numeric)
    if (byNumber) return byNumber
    const byDepth = defs.find(def => def.depth === numeric)
    if (byDepth) return byDepth
    if (numeric === 0) return defs.find(def => def.id === 'ravine') ?? defs[0] ?? null
  }
  const key = slug(value)
  if (!key) return null
  return defs.find(def => {
    const title = worldTitle(def)
    return def.id === key || slug(def.name) === key || (title && slug(title) === key) ||
      def.aliases?.includes(key)
  }) ?? null
}
function legacyWorldForArea(area) {
  const id = area === 'forest' ? 'mosswood-pass'
    : area === 'ruins' ? 'sunken-road'
      : area === 'camp' ? 'timberwatch'
        : area === 'ravine' ? 'ravine' : null
  return id ? findWorld(id) : null
}
export function worldAllowsBlueprint(value) {
  const def = typeof value === 'object' && value !== null
    ? value : findWorld(value) ?? legacyWorldForArea(value)
  return def?.blueprint === true
}
export function endlessWorlds() {
  return worldDefs().map(def => {
    const entry = rules.progression?.[def.progressionIndex ?? def.depth - 1]
    return {
      id: def.id,
      name: worldTitle(def),
      area: def.area,
      depth: def.depth,
      act: def.act,
      world: def.world,
      description: def.description,
      blueprint: def.blueprint,
      characters: Array.isArray(entry?.characters) ? entry.characters.slice() : [],
    }
  })
}
export function endlessWorldName(value) {
  const def = findWorld(value)
  return def ? worldTitle(def) : null
}
export function worldDefFor(g) {
  if (!g) return null
  if (isThreeWatches(g)) return findWorld('three-watches')
  if (isGreatwood(g)) return findWorld('greatwood')
  if (g.mode === 'endless') {
    if (g.world) return findWorld(g.world)
    if (!g.routeVersion) return g.depth === 1 && g.area === 'ravine' ? findWorld('ravine') : null
    return worldDefs().find(def => def.depth === g.depth && def.area === g.area &&
      def.id !== 'greatwood' && def.id !== 'three-watches') ?? null
  }
  if (g.mode === 'journey' && Number.isInteger(g.frontier)) {
    return worldDefs().find(def => def.depth === g.frontier &&
      def.id !== 'greatwood' && def.id !== 'three-watches') ?? null
  }
  if (g.mode === 'camp') return findWorld('timberwatch')
  return null
}
// Resolve the general Endless mode and its chosen world. Older saves and
// clients named area families or the world directly; keep accepting aliases.
export function resolveMode(mode, area, world) {
  if (legacyEndless.has(mode)) return { mode: 'endless', area: mode, world: null }
  if (mode === 'endless') {
    if (world != null) {
      const def = findWorld(world)
      if (def) return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
      if (endlessAreas.includes(world)) return { mode, area: world, world: null }
      return null
    }
    if (area != null) {
      if (endlessAreas.includes(area)) return { mode, area, world: null }
      const def = findWorld(area)
      if (def) return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
    }
    return null
  }
  if (mode === 'journey') {
    if (world != null) {
      const def = findWorld(world)
      if (!def) return null
      return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id, startWorld: def.id }
    }
    return { mode, area, world: null }
  }
  if (mode === 'camp') return { mode, area: 'camp', world: null }
  return null
}
// Journey checkpoints live outside the serialized state. Each area reveal saves
// one; a loss restores its world, then respawns present seats at that world's
// keep as the characters they had when defeated.
export const checkpoints = new WeakMap()

export function install(g, state) {
  for (const key of Object.keys(g)) delete g[key]
  Object.assign(g, state)
}

export function saveCheckpoint(g) {
  for (const h of g.party) saveHeroProgress(g, h)
  const saved = structuredClone(g)
  // Branch checkpoints hold only the battlefield wave start, never the
  // suspended Camp snapshot or recursive run containers.
  if (isGreatwood(g) || isThreeWatches(g)) {
    delete saved.savedCamp
    delete saved.run
    delete saved.connections
  }
  checkpoints.set(g, saved)
}

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const isTile = (value, max) => Number.isInteger(value) && value >= 0 && value < max

function validTower(t, tiles) {
  if (!isRecord(t) || !isTile(t.i, tiles)) return false
  if (t.type !== undefined && (!Number.isInteger(t.type) || !rules.towers[t.type])) return false
  if (t.level !== undefined && (!Number.isInteger(t.level) || t.level < 0)) return false
  if (t.owner !== undefined && (!Number.isInteger(t.owner) || t.owner <= 0)) return false
  if (t.spent !== undefined && !Number.isFinite(t.spent)) return false
  if (t.epoch !== undefined && !Number.isInteger(t.epoch)) return false
  if (t.ready !== undefined && !Number.isFinite(t.ready)) return false
  if (t.hp !== undefined && !(Number.isFinite(t.hp) && t.hp >= 0)) return false
  if (t.max !== undefined && !(Number.isFinite(t.max) && t.max > 0)) return false
  if (t.id !== undefined && (!Number.isInteger(t.id) || t.id <= 0)) return false
  if (t.robot !== undefined && typeof t.robot !== 'boolean') return false
  if (t.focusId !== undefined && !Number.isInteger(t.focusId)) return false
  return true
}

function validParty(h, game) {
  if (!isRecord(h) || !Number.isInteger(h.player) || h.player <= 0) return false
  if (h.type === 'ranger') return isGreatwood(game) || game.mode === 'camp' || game.camp != null || !!game.light && characterAvailable(game, h.type)
  if (isBuilderType(h.type)) return true
  return Number.isInteger(h.type) && h.type >= 0 && !!rules.loadouts.heroes[h.type]
}

function validShot(shot) {
  return isRecord(shot) &&
    [shot.fromZ, shot.targetZ].every(z => z == null || Number.isFinite(z)) &&
    (shot.contacts == null || (Array.isArray(shot.contacts) && shot.contacts.every(Number.isFinite))) &&
    [shot.from, shot.target, shot.point].every(v => v == null || Array.isArray(v))
}

function validSeats(seats) {
  if (!isRecord(seats)) return false
  const list = value => Array.isArray(value) &&
    value.every(seat => Number.isInteger(seat) && seat > 0) &&
    new Set(value).size === value.length
  return list(seats.humans) && list(seats.bots)
}

function validWorldScaling(scaling) {
  return isRecord(scaling) &&
    Number.isInteger(scaling.world) && scaling.world >= 1 &&
    (scaling.kind === null || scaling.kind === 'builder' || scaling.kind === 'heroes') &&
    Number.isInteger(scaling.humans) && scaling.humans >= 0 &&
    Number.isInteger(scaling.bots) && scaling.bots >= 0
}

function validCamp(c) {
  if (c == null) return true
  if (!isRecord(c)) return false
  if (c.fighters !== undefined) return true
  if (c.flags !== undefined) {
    if (!Array.isArray(c.flags) || !c.flags.every(f =>
      isRecord(f) && Number.isFinite(f.progress) &&
      Array.isArray(f.inside) && f.inside.length === 2 && f.inside.every(Number.isFinite))) return false
    if (!Array.isArray(c.bots) || !c.bots.every(isRecord)) return false
    // Older saves tracked climbing points in score; current saves track the
    // Battlefield-style ticket countdown in tickets and bleed remainders.
    if (c.score !== undefined &&
        (!Array.isArray(c.score) || c.score.length !== 2 || !c.score.every(Number.isFinite))) return false
    if (c.tickets !== undefined &&
        (!Array.isArray(c.tickets) || c.tickets.length !== 2 ||
         !c.tickets.every(v => Number.isFinite(v) && v >= 0))) return false
    if (c.bleed !== undefined &&
        (!Array.isArray(c.bleed) || c.bleed.length !== 2 ||
         !c.bleed.every(v => Number.isFinite(v) && v >= 0))) return false
    if (c.tickets === undefined && c.score === undefined) return false
    if (!Number.isFinite(c.time)) return false
  }
  if (Array.isArray(c.bots) && !c.bots.every(isRecord)) return false
  if (c.bots !== undefined && !Array.isArray(c.bots)) return false
  if (Array.isArray(c.shots) && !c.shots.every(isRecord)) return false
  if (c.shots !== undefined && !Array.isArray(c.shots)) return false
  if (Array.isArray(c.intel) && !c.intel.every(isRecord)) return false
  if (c.intel !== undefined && !Array.isArray(c.intel)) return false
  if (Array.isArray(c.deaths) && !c.deaths.every(isRecord)) return false
  if (c.deaths !== undefined && !Array.isArray(c.deaths)) return false
  return true
}

function validNotices(list) {
  return list === undefined || Array.isArray(list) && list.every(isRecord)
}


function validGreatwoodMask(value) {
  return typeof value === 'string' && value.length === GREATWOOD_MASK_CHARS && /^[0-9a-f]+$/.test(value)
}

function validSavedCamp(camp, allowedBranches = []) {
  if (!isRecord(camp)) return false
  if (camp.savedCamp !== undefined || camp.branch !== undefined) return false
  for (const key of ['greatwood', 'threeWatches'])
    if (camp[key] !== undefined &&
        (!allowedBranches.includes(key) || !isRecord(camp[key]))) return false
  if (!Number.isInteger(camp.width) || camp.width < W || camp.width % W !== 0) return false
  if (!Number.isInteger(camp.seed) || camp.seed < 0 || camp.seed > 0xffffffff) return false
  if (!Array.isArray(camp.party) || !camp.party.every(isRecord)) return false
  if (!Array.isArray(camp.towers) || !Array.isArray(camp.units) || !Array.isArray(camp.allies)) return false
  return true
}

function validGreatwoodState(state) {
  if (state.branch !== GREATWOOD_ID || state.branchVersion !== GREATWOOD_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== GREATWOOD_ID) ||
      state.area !== 'forest' || (state.width !== GREATWOOD_WIDTH && !validContinuation(state))) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validSavedCamp(state.savedCamp, ['threeWatches'])) return false
  if (state.gates !== undefined && (!isRecord(state.gates) || !isRecord(state.gates.east) || !isRecord(state.gates.west))) return false
  const gw = state.greatwood
  if (!isRecord(gw) || gw.version !== GREATWOOD_VERSION) return false
  if (!validGreatwoodMask(gw.explored) || !validGreatwoodMask(gw.sight)) return false
  if (!Number.isInteger(gw.worldPlayTicks) || gw.worldPlayTicks < 0) return false
  if (gw.completed !== undefined && typeof gw.completed !== 'boolean') return false
  if (gw.secured !== undefined && typeof gw.secured !== 'boolean') return false
  if (!Array.isArray(gw.rings) || gw.rings.length !== 3) return false
  const tileCount = boardTiles(state)
  for (const ring of gw.rings) {
    if (!isRecord(ring) || typeof ring.id !== 'string' || typeof ring.name !== 'string' ||
        typeof ring.band !== 'string') return false
    if (!isTile(ring.a, state.width) || !isTile(ring.b, GREATWOOD_HEIGHT)) return false
    if (!Number.isFinite(ring.progress) || ring.progress < -60 || ring.progress > 60) return false
    if (typeof ring.powered !== 'boolean') return false
    if (!Array.isArray(ring.inside) || ring.inside.length !== 2 ||
        !ring.inside.every(v => Number.isFinite(v) && v >= 0)) return false
  }
  if (!Array.isArray(gw.waves) || gw.waves.length < 1 || gw.waves.length > 26) return false
  if (!Array.isArray(gw.schedule) || !gw.schedule.every(s => isRecord(s) &&
      Number.isFinite(s.at) && typeof s.type === 'string' && ['north', 'centre', 'south'].includes(s.band) &&
      (s.role === 'column' || s.role === 'bearer'))) return false
  if (!isRecord(gw.deaths)) return false
  for (const entry of Object.values(gw.deaths)) {
    if (!isRecord(entry)) return false
    if (!Number.isInteger(entry.deaths) || entry.deaths < 0) return false
    if (!Number.isFinite(entry.total) || !Number.isFinite(entry.remaining)) return false
    if (entry.total < 0 || entry.remaining < 0) return false
    if (entry.a !== null && entry.a !== undefined && !Number.isFinite(entry.a)) return false
    if (entry.b !== null && entry.b !== undefined && !Number.isFinite(entry.b)) return false
    if (entry.spawn !== null && entry.spawn !== undefined && typeof entry.spawn !== 'string') return false
  }
  if (gw.tuning !== undefined) {
    if (!isRecord(gw.tuning)) return false
    if (!Number.isFinite(gw.tuning.respawn) || !Number.isFinite(gw.tuning.slots) ||
        !Number.isFinite(gw.tuning.gold) || !Number.isFinite(gw.tuning.deathDelay) ||
        !Number.isFinite(gw.tuning.deathTimeDivisor)) return false
  }
  if (!['opening', 'reveal', 'field'].includes(gw.phase)) return false
  if (!Number.isInteger(gw.holdTicks) || gw.holdTicks < 0) return false
  if (typeof gw.holdBanked !== 'boolean') return false
  if (!Number.isInteger(gw.revealTicks) || gw.revealTicks < 0) return false
  if (typeof gw.revealDone !== 'boolean') return false
  if (!isRecord(gw.supplies) || Object.values(gw.supplies).some(v => typeof v !== 'boolean')) return false
  if (!isRecord(gw.supplyProgress) || Object.values(gw.supplyProgress).some(v => !Number.isFinite(v) || v < 0)) return false
  if (!isRecord(gw.siege) || typeof gw.siege.active !== 'boolean' ||
      typeof gw.siege.warned !== 'boolean' || typeof gw.siege.started !== 'boolean') return false
  if (!Number.isInteger(gw.cycle) || gw.cycle < 0) return false
  if (!Number.isFinite(gw.cycleEarned) || gw.cycleEarned < 0) return false
  return true
}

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

function validThreeWatchesState(state) {
  if (state.branch !== THREE_WATCHES_ID || state.branchVersion !== THREE_WATCHES_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== THREE_WATCHES_ID) ||
      state.area !== 'forest' || (state.width !== GREATWOOD_WIDTH && !validContinuation(state))) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validSavedCamp(state.savedCamp, ['greatwood'])) return false
  if (state.gates !== undefined && (!isRecord(state.gates) || !isRecord(state.gates.east) || !isRecord(state.gates.west))) return false
  const tw = state.threeWatches
  if (!isRecord(tw) || tw.version !== THREE_WATCHES_VERSION) return false
  if (!validGreatwoodMask(tw.explored) || !validGreatwoodMask(tw.sight)) return false
  if (tw.completed !== undefined && typeof tw.completed !== 'boolean') return false
  if (tw.secured !== undefined && typeof tw.secured !== 'boolean') return false
  if (tw.waveStarted !== undefined && typeof tw.waveStarted !== 'boolean') return false
  if (tw.solo !== undefined && typeof tw.solo !== 'boolean') return false
  if (!Number.isInteger(tw.combatTicks ?? 0) || (tw.combatTicks ?? 0) < 0) return false
  if (!Number.isInteger(tw.nextGrant ?? 0) || (tw.nextGrant ?? 0) < 0) return false
  if (tw.trades !== undefined && (!isRecord(tw.trades) ||
      Object.entries(tw.trades).some(([key, value]) =>
        !/^[1-9][0-9]*$/.test(key) || (value !== null && !['rigger', 'bowyer', 'bellfounder'].includes(value))))) return false
  if (tw.lockedTrades !== undefined && (!isRecord(tw.lockedTrades) ||
      Object.entries(tw.lockedTrades).some(([key, value]) => !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean'))) return false
  if (!Array.isArray(tw.waves) || tw.waves.length < 1 || tw.waves.length > 8) return false
  if (!Array.isArray(tw.schedule) || !tw.schedule.every(item => isRecord(item) &&
      Number.isFinite(item.at) && typeof item.type === 'string' &&
      ['north', 'middle', 'south'].includes(item.road))) return false
  if (tw.tuning !== undefined) {
    if (!isRecord(tw.tuning)) return false
    for (const key of ['gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
      'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
      'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
      'damageBonus', 'leakSmall', 'leakHeavy'])
      if (!Number.isFinite(tw.tuning[key]) || tw.tuning[key] < 0) return false
  }
  return true
}

function storedGame(state) {
  if (!isRecord(state)) return false
  const branch = state.branch !== undefined
  if (branch && state.branch === GREATWOOD_ID) {
    if (!validGreatwoodState(state)) return false
  } else if (branch && state.branch === THREE_WATCHES_ID) {
    if (!validThreeWatchesState(state)) return false
  } else if (branch) return false
  const resolved = resolveMode(state.mode, state.area, state.world)
  if (!resolved) return false
  if (!branch && (resolved.world || state.world !== undefined)) {
    const def = findWorld(resolved.world ?? state.world)
    if (!def || state.mode !== 'endless' || state.world !== def.id ||
        state.area !== def.area || state.depth !== def.depth) return false
  }
  if (!Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff) return false
  if (branch) {
    if (state.width !== GREATWOOD_WIDTH && !validContinuation(state)) return false
  } else if (!Number.isInteger(state.width) || state.width < W || state.width % W !== 0) return false
  if (!['plan', 'play', 'lost'].includes(state.phase)) return false
  if (!branch && state.mode === 'endless' && state.act1Economy === 1 &&
      state.frontier !== state.depth) return false
  const tiles = state.width * (branch ? boardHeight(state) : H)
  if (![state.frontier, state.depth, state.tick, state.wave].every(Number.isInteger)) return false
  if (state.frontier < 1 || state.depth < 1 || state.tick < 0 || state.wave < 0) return false
  if (!Number.isFinite(state.gold) || !Number.isFinite(state.hp)) return false
  if (state.difficulty !== undefined && !rules.wave.difficulties?.[state.difficulty]) return false
  if (!Number.isFinite(state.countdown)) return false
  if (state.itemSerial !== undefined && (!Number.isInteger(state.itemSerial) || state.itemSerial < 0)) return false
  if (state.towerSerial !== undefined && (!Number.isInteger(state.towerSerial) || state.towerSerial < 0)) return false
  if (!validGroundItems(state.groundItems)) return false
  if (state.relics !== undefined &&
      (!Array.isArray(state.relics) || state.relics.length !== 3 ||
       !state.relics.every(v => Number.isInteger(v) && v >= 0))) return false
  if (state.exploration !== undefined && !validExploration(state.exploration)) return false
  if (!Array.isArray(state.party) || !state.party.every(h => validParty(h, state))) return false
  if (!Array.isArray(state.towers) || !state.towers.every(t => validTower(t, tiles))) return false
  if (!Array.isArray(state.units) || !state.units.every(isRecord)) return false
  if (!Array.isArray(state.allies) || !state.allies.every(isRecord)) return false
  if (!Array.isArray(state.shots) || !state.shots.every(validShot)) return false
  if (state.pings !== undefined &&
      (!Array.isArray(state.pings) || !state.pings.every(p => validPing(p, state)))) return false
  if (!validNotices(state.notices)) return false
  if (state.noticeSerial !== undefined && (!Number.isInteger(state.noticeSerial) || state.noticeSerial < 0)) return false
  if (!Array.isArray(state.next) || state.next.length !== tiles ||
      !state.next.every(v => Number.isInteger(v) && v >= -1 && v < tiles)) return false
  if (!validCamp(state.camp)) return false
  if (branch && (state.camp !== undefined || state.savedLanes !== undefined || state.blocks !== undefined)) return false
  const stage = state.mode === 'journey' ? state.frontier : state.depth
  if (state.routeVersion !== undefined &&
      (state.routeVersion !== 1 || (state.mode === 'journey' ? state.frontier > 10 : !state.world))) return false
  const sharedEconomy = state.mode === 'journey' || branch ||
    (state.mode === 'endless' && state.routeVersion === 1 && !!state.world)
  if (state.act1Economy !== undefined &&
      (state.act1Economy !== 1 || !sharedEconomy || state.routeVersion !== 1 ||
       state.frontier > 10)) return false
  if (state.buildingShares !== undefined &&
      (state.buildingShares !== 1 || state.act1Economy !== 1 || !sharedEconomy ||
       state.routeVersion !== 1 || state.frontier > 10)) return false
  if (state.pendingFindGold !== undefined &&
      (!Number.isInteger(state.pendingFindGold) || state.pendingFindGold < 0 || state.act1Economy !== 1)) return false
  if (!branch && state.routeVersion && stage >= 6) {
    const l = state.light
    if (!isRecord(l) || !Array.isArray(l.sites) ||
        !l.sites.every(s => isRecord(s) && Number.isInteger(s.a) && Number.isInteger(s.b))) return false
    if (l.deaths !== undefined && (!Array.isArray(l.deaths) || !l.deaths.every(isRecord))) return false
    if (stage === 10) {
      if (l.location === 'rook') {
        if (!isRecord(state.rook) || !Number.isInteger(state.rook.bossId) || state.rook.bossId <= 0) return false
        if (!Number.isInteger(state.rook.phase) || state.rook.phase < 0 || state.rook.phase > 3) return false
        if (!Array.isArray(state.rook.bolts)) return false
      } else if (l.location !== 'blind' && !['timberwatch', 'west', 'east'].includes(l.location)) return false
      // Old Blind End saves are accepted only so restoreWorld can reset them to Rook.
    }
    if (state.gates && (state.mode !== 'journey' || !isRecord(state.gates.east) || !isRecord(state.gates.west) ||
        stage !== 10)) return false
  }
  if (branch && state.gates && (!isRecord(state.gates.east) || !isRecord(state.gates.west))) return false
  if (state.discovered !== undefined &&
      (!Number.isInteger(state.discovered) || state.discovered < 0 || state.discovered > 4)) return false
  if (state.firstCamp !== undefined && (!Number.isInteger(state.firstCamp) || state.firstCamp < 1)) return false
  if (state.laneStart !== undefined && (!Number.isInteger(state.laneStart) || state.laneStart < 0)) return false
  if (!branch && state.blocks !== undefined) {
    if (!Array.isArray(state.blocks) || state.blocks.length !== state.width / W ||
        !state.blocks.every(d => Number.isInteger(d) && d >= 1)) return false
  }
  if (state.savedLanes !== undefined) {
    if (!isRecord(state.savedLanes)) return false
    for (const lane of Object.values(state.savedLanes))
      if (!Array.isArray(lane) || !lane.every(id => isTile(id, W * H))) return false
  }
  if (state.playerStats !== undefined && !isRecord(state.playerStats)) return false
  if (state.seats !== undefined && !validSeats(state.seats)) return false
  if (state.worldScaling !== undefined && !validWorldScaling(state.worldScaling)) return false
  if (state.blueprint !== undefined && typeof state.blueprint !== 'boolean') return false
  if (state.blueprintSerial !== undefined && (!Number.isInteger(state.blueprintSerial) || state.blueprintSerial < 0)) return false
  if (state.blueprintBatchSerial !== undefined &&
      (!Number.isInteger(state.blueprintBatchSerial) || state.blueprintBatchSerial < 0)) return false
  if (state.blueprintRequests !== undefined &&
      (!Array.isArray(state.blueprintRequests) || !state.blueprintRequests.every(v => typeof v === 'string'))) return false
  if (state.combatMoveUsed !== undefined && typeof state.combatMoveUsed !== 'boolean') return false
  if (state.towerMove !== undefined && state.towerMove !== null) {
    const m = state.towerMove
    if (!isRecord(m) || !Number.isInteger(m.id) || m.id <= 0 ||
        !Number.isInteger(m.player) || m.player <= 0 ||
        !isTile(m.from, tiles) || !isTile(m.to, tiles) ||
        !['approach', 'carry'].includes(m.stage)) return false
  }
  if (state.blueprintJobs !== undefined && (!Array.isArray(state.blueprintJobs) ||
      !state.blueprintJobs.every(job => isRecord(job) &&
        Number.isInteger(job.id) && job.id > 0 &&
        Number.isInteger(job.batch) && job.batch > 0 &&
        Number.isInteger(job.player) && job.player > 0 &&
        isTile(job.i, tiles) && Number.isInteger(job.type) && !!rules.towers[job.type]))) return false
  return true
}

// Reconcile saved structures and deployments with the active catalog. This is
// needed when a checkpoint is replayed after a catalog edit.
function sanitizeCatalogState(g) {
  if (Array.isArray(g.towers)) {
    const towers = []
    let dropped = false
    const tiles = boardTiles(g)
    if (!Number.isInteger(g.towerSerial) || g.towerSerial < 0) g.towerSerial = 0
    for (const t of g.towers) {
      // Retire the old flag-reward signal towers; Halyards flags raise barricades only.
      if (isRecord(t) && t.fixed && t.signal) {
        dropped = true
        continue
      }
      if (!isRecord(t) || !isTile(t.i, tiles) || !Number.isInteger(t.type) || !rules.towers[t.type]) {
        dropped = true
        continue
      }
      const levels = rules.towers[t.type].levels
      const previous = t.level
      if (!Number.isInteger(t.level) || t.level < 0) t.level = 0
      if (t.level >= levels.length) t.level = levels.length - 1
      if (previous !== t.level || !Number.isFinite(t.spent))
        t.spent = levels.slice(0, t.level + 1).reduce((sum, level) => sum + level.cost, 0)
      if (!Number.isInteger(t.owner) || t.owner <= 0) delete t.owner
      if (!Number.isInteger(t.id) || t.id <= 0) t.id = ++g.towerSerial
      else if (t.id > g.towerSerial) g.towerSerial = t.id
      if (t.epoch !== undefined && !Number.isInteger(t.epoch)) t.epoch = g.epoch
      if (!Number.isFinite(t.ready)) t.ready = g.tick
      if (!(Number.isFinite(t.max) && t.max > 0)) t.max = rules.wave.towerHealth
      if (!(Number.isFinite(t.hp) && t.hp >= 0)) t.hp = t.max
      if (t.hp > t.max) t.hp = t.max
      if (t.robot !== undefined && typeof t.robot !== 'boolean') delete t.robot
      towers.push(t)
    }
    g.towers = towers
    if (dropped) refreshRaiderRoute(g)
  }
  if (Array.isArray(g.party)) {
    g.party = g.party.filter(p => {
      if (!isRecord(p)) return false
      delete p.blueprintMove
      if (p.type === 'ranger') return isGreatwood(g) || !!g.camp || !!g.light && characterAvailable(g, p.type)
      if (p.type === WORKER) return characterAvailable(g, WORKER)
      if (p.type === BLUEPRINT) return g.blueprint === true && characterAvailable(g, BLUEPRINT)
      return Number.isInteger(p.type) && p.type >= 0 && !!rules.loadouts.heroes[p.type] &&
        characterAvailable(g, p.type)
    })
    for (const p of g.party) {
      if (p.type === 'ranger') continue
      if (Array.isArray(p.inventory)) p.inventory = normalizeInventory(p.inventory)
      if (!Array.isArray(p.cool) || p.cool.length !== 4 || !p.cool.every(Number.isFinite))
        p.cool = [0, 0, 0, 0]
      if (!Array.isArray(p.orders)) p.orders = []
      if (!isRecord(p.learned)) p.learned = {}
      if (p.windup != null &&
          (!isRecord(p.windup) || !Number.isInteger(p.windup.target) || !Number.isFinite(p.windup.at)))
        p.windup = null
    }
  }
}

function normalizeBlueprintState(g) {
  if (g.blueprint === true) g.blueprint = true
  else delete g.blueprint
  if (!Number.isInteger(g.blueprintSerial) || g.blueprintSerial < 0) g.blueprintSerial = 0
  if (!Number.isInteger(g.blueprintBatchSerial) || g.blueprintBatchSerial < 0) g.blueprintBatchSerial = 0
  g.blueprintRequests = Array.isArray(g.blueprintRequests)
    ? g.blueprintRequests.filter(v => typeof v === 'string').slice(-128)
    : []
  const tiles = boardTiles(g)
  const owners = new Set((g.party ?? []).filter(p => p.type === BLUEPRINT).map(p => p.player))
  const seenIds = new Set(), seenTiles = new Set()
  const jobs = []
  for (const raw of Array.isArray(g.blueprintJobs) ? g.blueprintJobs : []) {
    if (!isRecord(raw) || !Number.isInteger(raw.id) || raw.id <= 0 ||
        !Number.isInteger(raw.batch) || raw.batch <= 0 ||
        !owners.has(raw.player) || !isTile(raw.i, tiles) || seenIds.has(raw.id) || seenTiles.has(raw.i) ||
        !Number.isInteger(raw.type) || !rules.towers[raw.type] ||
        g.towers.some(t => t.i === raw.i)) continue
    seenIds.add(raw.id)
    seenTiles.add(raw.i)
    if (raw.id > g.blueprintSerial) g.blueprintSerial = raw.id
    if (raw.batch > g.blueprintBatchSerial) g.blueprintBatchSerial = raw.batch
    jobs.push({ id: raw.id, batch: raw.batch, player: raw.player, i: raw.i, type: raw.type,
      ...(isTile(raw.goal, tiles) ? { goal: raw.goal } : {}),
      kind: 'blueprint', planned: true, request: typeof raw.request === 'string' ? raw.request.slice(0, 80) : '' })
  }
  g.blueprintJobs = jobs
}

function clearLegacyBuilds(g) {
  delete g.placements
  for (const h of g.party) delete h.used
}

// Old runs picked one of three relics after each frontier. Preserve those
// bonuses as legacy exploration finds when loading an older snapshot.
function migrateLegacyRelics(g) {
  if (Array.isArray(g.relics)) {
    ensureExploration(g)
    const ids = ['clockwork', 'quickdraw', 'prospector']
    g.relics.forEach((count, slot) => {
      if (!Number.isInteger(count) || count <= 0) return
      for (let n = 0; n < count; n++)
        g.exploration.found.push({ site: 'legacy-' + slot + '-' + n, treasure: ids[slot] })
    })
    delete g.relics
  }
  delete g.reward
  ensureExploration(g)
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

export function snapshotState(g, { clone = true } = {}) {
  for (const h of g.party) saveHeroProgress(g, h)
  const checkpoint = checkpoints.has(g) ? checkpoints.get(g) : null
  return {
    game: clone ? structuredClone(g) : g,
    checkpoint: checkpoint == null ? null : clone ? structuredClone(checkpoint) : checkpoint,
  }
}

// A saved road may predate the wider bends. Preserve it under existing
// defenses and moving raiders, including in sectors behind the frontier.
function restoreRavines(world) {
  if (world.mode !== 'journey' && world.area !== 'ravine') return
  const journey = world.mode === 'journey'
  const last = journey ? world.frontier : world.depth
  for (let depth = journey ? 1 : last; depth <= last; depth++) {
    if (world.savedLanes?.[depth]) continue
    if (journey && areaAt(depth, world) !== 'ravine') continue
    const reverse = journey && depth < world.frontier
    const start = sectorStart(world, depth), end = sectorEnd(world, depth)
    const goal = reverse ? start : end
    const path = []
    let at = reverse ? end : start
    while (at >= 0 && at < world.next.length && path.length < W * H) {
      if (journey && sectorOf(world, at) !== depth) break
      path.push(localTile(world, at))
      if (at === goal) {
        if (reverse) path.reverse()
        const current = lanePath(world.seed, 'ravine', depth)
        if (path.length !== current.length || path.some((id, i) => id !== current[i])) {
          world.savedLanes ??= {}
          world.savedLanes[depth] = path
        }
        break
      }
      at = world.next[at]
    }
  }
}

function migrateLegacyLoot(g) {
  normalizeGroundItems(g)
  const found = g.exploration?.found
  if (!Array.isArray(found)) return
  const held = new Set()
  for (const entry of Object.values(g.heroProgress ?? {}))
    for (const id of entry?.inventory ?? []) if (Number.isInteger(id)) held.add(id)
  for (const entry of g.groundItems) held.add(entry.item)
  const end = sectorEnd(g)
  for (const entry of found) {
    const treasure = rules.exploration?.treasures?.[entry?.treasure]
    if (treasure?.kind !== 'item') continue
    const id = treasure.item
    if (!(Number.isInteger(id) && id > 0 && rules.loadouts.items[id]) || held.has(id)) continue
    held.add(id)
    spawnGroundItem(g, id, x(end, g.width), y(end, g.width))
  }
}

function normalizeMoveState(g) {
  g.combatMoveUsed = g.combatMoveUsed === true
  if (!g.towerMove) {
    g.towerMove = null
    return
  }
  const move = g.towerMove
  const tower = g.towers?.find(t => t.id === move.id)
  const owner = g.party?.find(p => p.player === move.player && p.type === WORKER)
  const hasOrder = owner?.orders?.some(o => o.kind === 'relocate' && o.id === move.id)
  if (!tower || tower.i !== move.from || !owner || !hasOrder) g.towerMove = null
  else move.stage = move.stage === 'carry' ? 'carry' : 'approach'
}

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

// Legacy lanes spawned creeps inside a Nexus. Old orders may also end
// inside a newly solid post. Only move bodies whose position is invalid.
function restoreWalkers(g) {
  let paths
  for (const u of [...g.party, ...g.units, ...g.allies]) {
    if (u.structure || u.respawn || u.type === 'ranger' ||
        !Number.isFinite(u.a) || !Number.isFinite(u.b)) continue
    paths ??= walkRoute(g)
    if (!pointOpen(g, paths, u.a, u.b)) {
      const [a,b] = closestGround(paths, u, u.a, u.b, g)
      u.a = a
      u.b = b
      u.i = u.to = fieldCell(a,b,g.width)
    }
    if (u.destination && !pointOpen(g, paths, ...u.destination))
      u.destination = closestGround(paths, u, ...u.destination, g)
  }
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

function continuationOld(game) {
  return {
    width: game.width,
    seed: game.seed >>> 0,
    mode: game.mode,
    frontier: game.frontier,
    depth: game.depth,
    area: game.area,
    discovered: game.discovered ?? null,
    firstCamp: game.firstCamp ?? null,
    routeVersion: game.routeVersion ?? 0,
    blocks: Array.isArray(game.blocks) ? [...game.blocks] : null,
    savedLanes: game.savedLanes ? structuredClone(game.savedLanes) : null,
  }
}

// Align the south entrance with the muster point five tiles into Timberwatch.
function northOrigin(old) {
  return (old.blocks?.indexOf(5) ?? old.frontier - 5) * W + 5 - GREATWOOD_KEEP.col
}
function validContinuation(state) {
  const c = state?.continuation
  if (!isRecord(c) || ![1, 2].includes(c.version) || !isRecord(c.old)) return false
  if (!Number.isInteger(c.left) || c.left <= 0 || (c.version === 1 && c.left % GREATWOOD_WIDTH !== 0)) return false
  if (!Number.isInteger(c.yOffset) || c.yOffset < 0) return false
  const old = c.old
  if (!Number.isInteger(old.width) || old.width < W || old.width % W !== 0) return false
  if (!Number.isInteger(old.seed) || old.seed < 0 || old.seed > 0xffffffff) return false
  if (!Number.isInteger(old.frontier) || old.frontier < 1) return false
  if (old.blocks !== null && old.blocks !== undefined &&
      (!Array.isArray(old.blocks) || !old.blocks.every(d => Number.isInteger(d) && d >= 1))) return false
  if (!Array.isArray(c.forests ?? []) || !(c.forests ?? []).every(forest =>
    isRecord(forest) && Number.isInteger(forest.left) && forest.left >= 0 &&
    (forest.branch === GREATWOOD_ID || forest.branch === THREE_WATCHES_ID) &&
    Number.isInteger(forest.seed))) return false
  if (old.fold != null && (!Number.isInteger(old.fold) || old.fold <= 0 ||
      old.fold % W || old.fold > old.width / 2)) return false
  if (c.version === 2) {
    const count = state.branch === THREE_WATCHES_ID ? 2 : 1
    return !old.fold && c.left === northOrigin(old) && c.left + GREATWOOD_WIDTH <= old.width &&
      c.yOffset === count * GREATWOOD_HEIGHT + WOODS && state.width === northWidth(old, count) &&
      c.forests?.length === count - 1 && c.forests.every(f => f.top === GREATWOOD_HEIGHT &&
        f.left === c.left && f.branch === GREATWOOD_ID)
  }
  return state.width === c.left + roadWidth(old)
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

// Only the first expansion needs to decode the old wrapped rows.
function remapToContinuation(g, old, left, yOffset, newWidth) {
  remapPositions(g, newWidth, !!old, (a, b) => [a + left, b + yOffset])
}
function remapPositions(g, newWidth, wrapped, point) {
  const oldWidth = g.width
  function locate(u) {
    if (Number.isFinite(u.a) && Number.isFinite(u.b)) [u.a, u.b] = point(u.a, u.b)
  }
  const mapId = i => {
    if (!Number.isInteger(i) || i < 0) return i
    const row = Math.floor(i / oldWidth)
    const [a, b] = point(i % oldWidth, wrapped && row >= H + WOODS ? row - FIELD_H : row)
    return b * newWidth + a
  }
  for (const t of g.towers ?? []) {
    t.i = mapId(t.i)
    t.fixed = true
  }
  for (const h of g.party ?? []) {
    h.i = mapId(h.i)
    h.to = mapId(h.to)
    locate(h)
  }
  // Orders, attackers, projectiles and transient jobs expire on expansion.
  for (const u of g.allies ?? []) {
    if (!u.structure) continue
    u.i = mapId(u.i)
    if (u.to != null) u.to = mapId(u.to)
    locate(u)
  }
  for (const item of g.groundItems ?? []) {
    locate(item)
    if (Number.isFinite(item.sourceA) && Number.isFinite(item.sourceB))
      [item.sourceA, item.sourceB] = point(item.sourceA, item.sourceB)
  }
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

function remapTiles(g, oldWidth, newWidth) {
  const shiftX = newWidth - oldWidth
  const map = i => {
    if (i == null) return i
    const col = i % oldWidth, row = Math.floor(i / oldWidth)
    return row * newWidth + col + shiftX
  }
  const shift = point => {
    if (point) point[0] += shiftX
    return point
  }
  for (const t of g.towers) t.i = map(t.i)
  for (const h of g.party) {
    h.i = map(h.i)
    h.to = map(h.to)
    if (Number.isFinite(h.a)) h.a += shiftX
    shift(h.destination)
    if (h.attackMove) {
      if (h.attackMove.i != null) h.attackMove.i = map(h.attackMove.i)
      if (Number.isFinite(h.attackMove.a)) h.attackMove.a += shiftX
    }
    if (h.patrol) {
      shift(h.patrol.from)
      shift(h.patrol.to)
    }
    for (const o of h.orders ?? []) {
      if (o.i != null) o.i = map(o.i)
      if (o.goal != null) o.goal = map(o.goal)
      if (Number.isInteger(o.to)) o.to = map(o.to)
      if (Number.isFinite(o.a)) o.a += shiftX
    }
  }
  for (const u of [...g.units, ...g.allies]) {
    if (u.i != null) u.i = map(u.i)
    if (u.to != null) u.to = map(u.to)
    if (Number.isFinite(u.a)) u.a += shiftX
  }
  for (const s of g.shots) {
    if (s.i != null) s.i = map(s.i)
    shift(s.from)
    shift(s.target)
    shift(s.point)
  }
  for (const job of g.blueprintJobs ?? []) job.i = map(job.i)
  if (g.towerMove) {
    g.towerMove.from = map(g.towerMove.from)
    g.towerMove.to = map(g.towerMove.to)
  }
  for (const p of g.pings ?? []) p.a += shiftX
  remapGroundItems(g, shiftX)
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
