import { FOREST_REVISION, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { rules, heroStats, normalizeHeroProgress, meetHeroes } from './config.js'
import {
  W, x, y, hashSeed, randomSeed, boardHeight, boardTiles,
  greatwoodKeepTile, isIronwood,
} from './world.js'
import { GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION } from './greatwood-map.js'
import { THREE_WATCHES_VERSION } from './three-watches-map.js'
import { FORKED_PATH_VERSION } from './forked-path-map.js'
import { IRONWOOD_ID, IRONWOOD_VERSION } from './ironwood-map.js'
import {
  newIronwoodState, prepareIronwoodStart, ironwoodRecipe, ironwoodRecipes,
  ironwoodSquareTiles, ironwoodWeaponFee,
} from './ironwood.js'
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

function normalizeWeapons(raw, world) {
  if (!Array.isArray(raw)) return []
  const out = []
  let serial = 0
  const seenIds = new Set()
  for (const weapon of raw) {
    if (!isRecord(weapon) || !Number.isInteger(weapon.id) || weapon.id <= 0 || seenIds.has(weapon.id)) continue
    const recipe = ironwoodRecipe(weapon.recipe, world) ?? ironwoodRecipes(world).find(r => r.id === weapon.recipe)
    if (!recipe) continue
    const tiles = Array.isArray(weapon.tiles) ? weapon.tiles : []
    if (tiles.length !== 4 || new Set(tiles).size !== 4 || !tiles.every(t => Number.isInteger(t) && t >= 0 && t < boardTiles(world))) continue
    const expected = ironwoodSquareTiles(world, [...tiles].sort((a, b) => a - b)[0])
    if (!expected || [...expected].sort((a, b) => a - b).join(',') !== [...tiles].sort((a, b) => a - b).join(',')) continue
    const center = Array.isArray(weapon.center) && weapon.center.length === 2 &&
      weapon.center.every(Number.isFinite) ? weapon.center : (() => {
        const width = world.width
        return [
          tiles.reduce((sum, tile) => sum + (tile % width), 0) / 4,
          tiles.reduce((sum, tile) => sum + Math.floor(tile / width), 0) / 4,
        ]
      })()
    const owners = Array.isArray(weapon.owners)
      ? weapon.owners.filter(owner => Number.isInteger(owner) && owner > 0) : []
    seenIds.add(weapon.id)
    serial = Math.max(serial, weapon.id)
    out.push({
      id: weapon.id,
      recipe: recipe.id,
      tiles: [...tiles],
      center,
      owners: [...new Set(owners)].sort((a, b) => a - b),
      ready: Number.isFinite(weapon.ready) ? weapon.ready : world.tick ?? 0,
      createdAt: Number.isFinite(weapon.createdAt) ? weapon.createdAt : world.tick ?? 0,
    })
  }
  return { weapons: out, serial }
}

function normalizeRecipePlans(raw, world) {
  if (!Array.isArray(raw)) return []
  const out = []
  let serial = 0
  for (const plan of raw) {
    if (!isRecord(plan) || !Number.isInteger(plan.id) || plan.id <= 0) continue
    const recipe = ironwoodRecipe(plan.recipe, world)
    if (!recipe) continue
    const tiles = Array.isArray(plan.tiles) ? plan.tiles : []
    if (tiles.length !== 4 || new Set(tiles).size !== 4 ||
        !tiles.every(t => Number.isInteger(t) && t >= 0 && t < boardTiles(world))) continue
    const missing = Array.isArray(plan.missing)
      ? plan.missing.filter(entry => isRecord(entry) && Number.isInteger(entry.i) &&
          tiles.includes(entry.i) && Number.isInteger(entry.type) && rules.towers[entry.type])
        .map(entry => ({ i: entry.i, type: entry.type }))
      : []
    const existing = {}
    if (isRecord(plan.existing)) {
      for (const [key, value] of Object.entries(plan.existing))
        if (/^[0-9]+$/.test(key) && Number.isInteger(value) && value > 0) existing[key] = value
    }
    const pending = Array.isArray(plan.pending)
      ? plan.pending.filter(entry => isRecord(entry) && Number.isInteger(entry.i) &&
          tiles.includes(entry.i) && Number.isInteger(entry.type) && rules.towers[entry.type])
        .map(entry => ({ i: entry.i, type: entry.type }))
      : []
    serial = Math.max(serial, plan.id)
    out.push({
      id: plan.id, recipe: recipe.id, anchor: tiles[0], tiles: [...tiles],
      player: Number.isInteger(plan.player) ? plan.player : 1,
      missing, existing, pending,
      fee: Number.isFinite(plan.fee) ? plan.fee : ironwoodWeaponFee(world),
      createdTick: Number.isFinite(plan.createdTick) ? plan.createdTick : world.tick ?? 0,
    })
  }
  return { plans: out, serial }
}

function normalizeProposals(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  let serial = 0
  for (const proposal of raw) {
    if (!isRecord(proposal) || !Number.isInteger(proposal.id) || proposal.id <= 0) continue
    const kind = proposal.kind === 'dismantle' ? 'dismantle' : proposal.kind === 'mark' ? 'mark' : 'combine'
    const tiles = Array.isArray(proposal.tiles)
      ? proposal.tiles.filter(tile => Number.isInteger(tile) && tile >= 0) : []
    if (tiles.length !== 4 || new Set(tiles).size !== 4) continue
    const owners = Array.isArray(proposal.owners)
      ? proposal.owners.filter(owner => Number.isInteger(owner) && owner > 0) : []
    const approved = Array.isArray(proposal.approved)
      ? proposal.approved.filter(owner => Number.isInteger(owner) && owner > 0) : []
    const declined = Array.isArray(proposal.declined)
      ? proposal.declined.filter(owner => Number.isInteger(owner) && owner > 0) : []
    serial = Math.max(serial, proposal.id)
    out.push({
      id: proposal.id, kind,
      recipe: typeof proposal.recipe === 'string' ? proposal.recipe : null,
      weaponId: Number.isInteger(proposal.weaponId) ? proposal.weaponId : null,
      tiles: [...tiles],
      player: Number.isInteger(proposal.player) ? proposal.player : owners[0] ?? 1,
      owners: [...new Set(owners)].sort((a, b) => a - b),
      approved: [...new Set(approved)].sort((a, b) => a - b),
      declined: [...new Set(declined)].sort((a, b) => a - b),
      phase: typeof proposal.phase === 'string' ? proposal.phase : 'plan',
      signature: typeof proposal.signature === 'string' ? proposal.signature : '',
      cost: Number.isFinite(proposal.cost) ? proposal.cost : 0,
      createdAt: Number.isFinite(proposal.createdAt) ? proposal.createdAt : 0,
    })
  }
  return { proposals: out, serial }
}

function normalizeMarks(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  let serial = 0
  for (const mark of raw) {
    if (!isRecord(mark)) continue
    const tiles = Array.isArray(mark.tiles)
      ? mark.tiles.filter(tile => Number.isInteger(tile) && tile >= 0) : []
    if (tiles.length !== 4 || new Set(tiles).size !== 4) continue
    serial = Math.max(serial, Number.isInteger(mark.id) ? mark.id : 0)
    out.push({
      id: Number.isInteger(mark.id) ? mark.id : 0,
      player: Number.isInteger(mark.player) ? mark.player : 1,
      recipe: typeof mark.recipe === 'string' ? mark.recipe : null,
      tiles: [...tiles],
      createdAt: Number.isFinite(mark.createdAt) ? mark.createdAt : 0,
    })
  }
  return { marks: out, serial }
}

function normalizePulses(raw) {
  if (!Array.isArray(raw)) return []
  const out = []
  let serial = 0
  for (const pulse of raw) {
    if (!isRecord(pulse) || !Number.isFinite(pulse.at) || !Number.isFinite(pulse.a) ||
        !Number.isFinite(pulse.b) || !(pulse.radius > 0)) continue
    serial = Math.max(serial, Number.isInteger(pulse.id) ? pulse.id : 0)
    out.push({
      id: Number.isInteger(pulse.id) ? pulse.id : 0,
      at: pulse.at, a: pulse.a, b: pulse.b, radius: pulse.radius,
      attack: Number.isFinite(pulse.attack) ? pulse.attack : 0,
      magic: Number.isFinite(pulse.magic) ? pulse.magic : 0,
      stun: Number.isFinite(pulse.stun) ? pulse.stun : 0,
      owner: Number.isInteger(pulse.owner) ? pulse.owner : 1,
      color: typeof pulse.color === 'string' ? pulse.color : '#ffd27a',
    })
  }
  return { pulses: out, serial }
}

export function restoreIronwoodWorld(world) {
  const saved = world.ironwood ?? {}
  const base = newIronwoodState(world, { completed: !!saved.completed })
  world.mode = world.mode === 'endless' ? 'endless' : 'journey'
  if (world.mode === 'endless') world.world = IRONWOOD_ID
  else delete world.world
  world.area = 'forest'
  world.width = forestWidth(world)
  world.height = forestDepth(world)
  delete world.continuation
  world.branch = IRONWOOD_ID
  world.branchVersion = IRONWOOD_VERSION
  world.routeVersion = 1
  delete world.light
  delete world.camp
  delete world.blocks
  delete world.savedLanes
  delete world.laneStart
  delete world.outing
  delete world.greatwood
  delete world.threeWatches
  delete world.forkedPath
  const tuning = { ...base.tuning, ...(isRecord(saved.tuning) ? saved.tuning : {}) }
  if (!Array.isArray(tuning.trades) || !tuning.trades.length) tuning.trades = base.tuning.trades
  if (!Array.isArray(tuning.recipes) || !tuning.recipes.length) tuning.recipes = base.tuning.recipes
  const weapons = normalizeWeapons(saved.weapons, world)
  const plans = normalizeRecipePlans(saved.recipePlans, world)
  const proposals = normalizeProposals(saved.proposals)
  const marks = normalizeMarks(saved.marks)
  const pulses = normalizePulses(saved.pulses)
  world.ironwood = {
    ...base,
    ...saved,
    version: IRONWOOD_VERSION,
    trades: normalizeTrades(saved.trades),
    lockedTrades: normalizeLocks(saved.lockedTrades),
    waves: Array.isArray(saved.waves) && saved.waves.length ? saved.waves : base.waves,
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
    burnFields: normalizeBurnFields(saved.burnFields),
    fieldSerial: Number.isInteger(saved.fieldSerial) && saved.fieldSerial >= 0 ? saved.fieldSerial : 0,
    weapons: weapons.weapons,
    weaponSerial: Number.isInteger(saved.weaponSerial) ? Math.max(saved.weaponSerial, weapons.serial) : weapons.serial,
    recipePlans: plans.plans,
    planSerial: Number.isInteger(saved.planSerial) ? Math.max(saved.planSerial, plans.serial) : plans.serial,
    proposals: proposals.proposals,
    proposalSerial: Number.isInteger(saved.proposalSerial) ? Math.max(saved.proposalSerial, proposals.serial) : proposals.serial,
    marks: marks.marks,
    markSerial: Number.isInteger(saved.markSerial) ? Math.max(saved.markSerial, marks.serial) : marks.serial,
    pulses: pulses.pulses,
    pulseSerial: Number.isInteger(saved.pulseSerial) ? Math.max(saved.pulseSerial, pulses.serial) : pulses.serial,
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
  const towerBefore = (world.towers ?? []).map(t => t?.i + ':' + t?.type + ':' + (t?.branch ?? '') + ':' + (t?.weapon ?? '')).join(',')
  sanitizeCatalogState(world)
  const towerAfter = (world.towers ?? []).map(t => t?.i + ':' + t?.type + ':' + (t?.branch ?? '') + ':' + (t?.weapon ?? '')).join(',')
  // Reapply weapon links to component towers after catalog sanitation.
  const byTile = new Map((world.towers ?? []).map(t => [t.i, t]))
  for (const tower of world.towers ?? []) {
    if (tower.weapon != null) {
      const weapon = world.ironwood.weapons.find(w => w.id === tower.weapon)
      if (!weapon || !weapon.tiles.includes(tower.i)) {
        delete tower.weapon
        delete tower.weaponReady
      }
    }
  }
  for (const weapon of world.ironwood.weapons) {
    for (const tile of weapon.tiles) {
      const tower = byTile.get(tile)
      if (tower) {
        tower.weapon = weapon.id
        if (!Number.isFinite(tower.weaponReady)) tower.weaponReady = tower.ready ?? world.tick ?? 0
      }
    }
  }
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

export function enterIronwood(g, { seed, parked = null, party = g.party, revision = FOREST_REVISION } = {}) {
  if (isIronwood(g)) return g
  const camp = campSnapshotWithoutBranch(g, 'ironwood')
  const branchMeta = g.ironwood && typeof g.ironwood === 'object' ? g.ironwood : null
  const parkedGame = parked?.game && parked.game.branch === IRONWOOD_ID ? parked.game : null
  const completed = !!((branchMeta && Number(branchMeta.version) === IRONWOOD_VERSION && branchMeta.completed) ||
    parkedGame?.ironwood?.secured)
  if (parkedGame) {
    installParkedForest(g, parked, {
      branch: IRONWOOD_ID,
      branchVersion: IRONWOOD_VERSION,
      savedCamp: camp,
      restoreWorld: restoreIronwoodWorld,
    })
    return g
  }
  const campSeed = (camp.seed ?? 0) >>> 0
  const chosenSeed = Number.isInteger(seed) ? seed >>> 0
    : Number.isInteger(parked?.seed) ? parked.seed >>> 0
      : hashSeed(campSeed, 0x4977)
  const parent = camp
  if (revision) g.forestRevision = revision
  else delete g.forestRevision
  g.branch = IRONWOOD_ID
  g.branchVersion = IRONWOOD_VERSION
  g.mode = parent.mode === 'endless' ? 'endless' : 'journey'
  if (g.mode === 'endless') g.world = IRONWOOD_ID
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
  g.ironwood = newIronwoodState(g, { completed })
  g.ironwood.secured = false
  g.ironwood.completed = completed
  delete g.personalGold
  g.gold = g.ironwood.tuning.gold
  g.hp = g.ironwood.tuning.hearts
  g.tick = 0
  g.wave = 0
  g.epoch = 0
  g.spawned = 0
  g.waveStart = 0
  g.phase = 'plan'
  g.paused = false
  g.countdown = g.ironwood.tuning.planTicks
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

export function leaveIronwood(g, { park = true } = {}) {
  if (!isIronwood(g) || !g.savedCamp) return false
  return parkForestBranch(g, 'ironwood', IRONWOOD_VERSION, park)
}

export function freshIronwood(seed = randomSeed(), difficulty = 'normal', mode = 'journey', revision = FOREST_REVISION) {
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
  g.threeWatches = { version: THREE_WATCHES_VERSION, completed: true }
  g.forkedPath = { version: FORKED_PATH_VERSION, completed: true }
  if (mode === 'endless') {
    g.mode = 'endless'
    g.world = IRONWOOD_ID
  }
  return enterIronwood(g, { seed: seed >>> 0, revision })
}

export function beginIronwood(g) {
  if (!isIronwood(g) || !g.ironwood) return
  prepareIronwoodStart(g)
}
