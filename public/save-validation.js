import { FOREST_REVISION, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { sharedGold } from './gold.js'
import { rules } from './config.js'
import {
  W, H, boardHeight, boardTiles, GREATWOOD_WIDTH, GREATWOOD_HEIGHT,
  GREATWOOD_ID, GREATWOOD_VERSION, THREE_WATCHES_ID, THREE_WATCHES_VERSION,
  FORKED_PATH_ID, FORKED_PATH_VERSION,
  IRONWOOD_ID, IRONWOOD_VERSION, GATHERING_STORM_ID, GATHERING_STORM_VERSION, isGreatwood,
} from './world.js'
import { GREATWOOD_MASK_CHARS } from './greatwood-map.js'
import { validGroundItems } from './inventory.js'
import { validExploration } from './explore.js'
import { validPing } from './ping.js'
import { isBuilderType } from './builders.js'
import { characterAvailable } from './expedition.js'
import { resolveMode, findWorld } from './modes.js'
import { validContinuation } from './continuation.js'
import { WATCH_TRADE_IDS } from './watch-trades.js'
import { SPRENGLPATZ_ID, TRENCHWORKS_ID, isSprengplatz, isTrenchworks } from './world-policy.js'
import { validateTrenchState } from './trench-ground.js'
import { validRangeState } from './range.js'
import { validMaulState } from './maul.js'
import { validBattleStats } from './battle-stats.js'

export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
export const isTile = (value, max) => Number.isInteger(value) && value >= 0 && value < max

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
  if (t.branch !== undefined) {
    if (typeof t.branch !== 'string' || !Number.isInteger(t.type)) return false
    const def = rules.towers[t.type]
    if (!def?.branches?.some(branch => branch.id === t.branch)) return false
  }
  if (t.priority !== undefined &&
      !['first', 'strongest', 'weakest', 'support'].includes(t.priority)) return false
  if (t.weapon !== undefined && (!Number.isInteger(t.weapon) || t.weapon <= 0)) return false
  if (t.weaponReady !== undefined && !Number.isFinite(t.weaponReady)) return false
  if (t.borrowed !== undefined && typeof t.borrowed !== 'boolean') return false
  return true
}

export function validParty(h, game) {
  if (!isRecord(h) || !Number.isInteger(h.player) || h.player <= 0) return false
  if (h.type === 'ranger') return isGreatwood(game) || game.mode === 'camp' || game.camp != null || isSprengplatz(game) || isTrenchworks(game) || !!game.light && characterAvailable(game, h.type)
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
    for (const key of ['captures', 'eliminations'])
      if (c[key] !== undefined &&
          (!Array.isArray(c[key]) || c[key].length !== 2 ||
           !c[key].every(v => Number.isInteger(v) && v >= 0))) return false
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

export function validSavedCamp(camp, allowedBranches = []) {
  if (!isRecord(camp)) return false
  if (camp.savedCamp !== undefined || camp.branch !== undefined) return false
  for (const key of ['greatwood', 'threeWatches', 'forkedPath', 'ironwood', 'gatheringStorm'])
    if (camp[key] !== undefined &&
        (!allowedBranches.includes(key) || !isRecord(camp[key]))) return false
  if (!Number.isInteger(camp.width) || camp.width < W || camp.width % W !== 0) return false
  if (!Number.isInteger(camp.seed) || camp.seed < 0 || camp.seed > 0xffffffff) return false
  if (!Array.isArray(camp.party) || !camp.party.every(isRecord)) return false
  if (!Array.isArray(camp.towers) || !Array.isArray(camp.units) || !Array.isArray(camp.allies)) return false
  return true
}

const validForestBounds = state => state.continuation ? validContinuation(state) : state.width === forestWidth(state)
const validForestParent = (state, allowed) => state.savedCamp === undefined
  ? typeof state.standalone === 'string'
  : validSavedCamp(state.savedCamp, allowed)

export function validGreatwoodState(state) {
  if (state.branch !== GREATWOOD_ID || state.branchVersion !== GREATWOOD_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== GREATWOOD_ID) ||
      state.area !== 'forest' || !validForestBounds(state)) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validForestParent(state, ['threeWatches', 'forkedPath', 'ironwood', 'gatheringStorm'])) return false
  if (state.gates !== undefined && typeof state.gates !== 'boolean') return false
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
    if (!isTile(ring.a, state.width) || !isTile(ring.b, forestDepth(state))) return false
    if (!Number.isFinite(ring.progress) || ring.progress < -60 || ring.progress > 60) return false
    if (typeof ring.powered !== 'boolean') return false
    if (!Array.isArray(ring.inside) || ring.inside.length !== 2 ||
        !ring.inside.every(v => Number.isFinite(v) && v >= 0)) return false
  }
  if (!Array.isArray(gw.waves) || gw.waves.length < 1 || gw.waves.length > (rebalancedForest(state) ? 20 : 26)) return false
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


export function validThreeWatchesState(state) {
  if (state.branch !== THREE_WATCHES_ID || state.branchVersion !== THREE_WATCHES_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== THREE_WATCHES_ID) ||
      state.area !== 'forest' || !validForestBounds(state)) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validForestParent(state, ['greatwood', 'forkedPath', 'ironwood', 'gatheringStorm'])) return false
  if (state.gates !== undefined && typeof state.gates !== 'boolean') return false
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
        !/^[1-9][0-9]*$/.test(key) || (value !== null && !WATCH_TRADE_IDS.includes(value))))) return false
  if (tw.lockedTrades !== undefined && (!isRecord(tw.lockedTrades) ||
      Object.entries(tw.lockedTrades).some(([key, value]) => !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean'))) return false
  if (!Array.isArray(tw.waves) || tw.waves.length < 1 || tw.waves.length > (rebalancedForest(state) ? 20 : 8)) return false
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


export function validForkedPathState(state) {
  if (state.branch !== FORKED_PATH_ID || state.branchVersion !== FORKED_PATH_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== FORKED_PATH_ID) ||
      state.area !== 'forest' || !validForestBounds(state)) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validForestParent(state, ['greatwood', 'threeWatches', 'ironwood', 'gatheringStorm'])) return false
  if (state.gates !== undefined && typeof state.gates !== 'boolean') return false
  const fp = state.forkedPath
  if (!isRecord(fp) || fp.version !== FORKED_PATH_VERSION) return false
  if (!validGreatwoodMask(fp.explored) || !validGreatwoodMask(fp.sight)) return false
  if (fp.completed !== undefined && typeof fp.completed !== 'boolean') return false
  if (fp.secured !== undefined && typeof fp.secured !== 'boolean') return false
  if (fp.waveStarted !== undefined && typeof fp.waveStarted !== 'boolean') return false
  if (!Number.isInteger(fp.combatTicks ?? 0) || (fp.combatTicks ?? 0) < 0) return false
  if (!Number.isInteger(fp.nextGrant ?? 0) || (fp.nextGrant ?? 0) < 0) return false
  if (!Number.isInteger(fp.fieldSerial ?? 0) || (fp.fieldSerial ?? 0) < 0) return false
  if (fp.trades !== undefined && (!isRecord(fp.trades) ||
      Object.entries(fp.trades).some(([key, value]) =>
        !/^[1-9][0-9]*$/.test(key) || (value !== null && !WATCH_TRADE_IDS.includes(value))))) return false
  if (fp.lockedTrades !== undefined && (!isRecord(fp.lockedTrades) ||
      Object.entries(fp.lockedTrades).some(([key, value]) => !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean'))) return false
  if (!Array.isArray(fp.waves) || fp.waves.length < 1 || fp.waves.length > (rebalancedForest(state) ? 20 : 8)) return false
  if (!Array.isArray(fp.schedule) || !fp.schedule.every(item => isRecord(item) &&
      Number.isFinite(item.at) && typeof item.type === 'string' &&
      ['north', 'middle', 'south'].includes(item.road))) return false
  if (fp.burnFields !== undefined && (!Array.isArray(fp.burnFields) || !fp.burnFields.every(field =>
      isRecord(field) && Number.isFinite(field.a) && Number.isFinite(field.b) &&
      Number.isFinite(field.radius) && Number.isFinite(field.magic) &&
      Number.isInteger(field.ticks) && Number.isInteger(field.intervalTicks)))) return false
  if (fp.tuning !== undefined) {
    if (!isRecord(fp.tuning)) return false
    for (const key of ['gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
      'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
      'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
      'damageBonus', 'leakSmall', 'leakHeavy'])
      if (!Number.isFinite(fp.tuning[key]) || fp.tuning[key] < 0) return false
  }
  return true
}

export function validIronwoodState(state) {
  if (state.branch !== IRONWOOD_ID || state.branchVersion !== IRONWOOD_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== IRONWOOD_ID) ||
      state.area !== 'forest' || !validForestBounds(state)) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validForestParent(state, ['greatwood', 'threeWatches', 'forkedPath', 'gatheringStorm'])) return false
  if (state.gates !== undefined && typeof state.gates !== 'boolean') return false
  const iw = state.ironwood
  if (!isRecord(iw) || iw.version !== IRONWOOD_VERSION) return false
  if (!validGreatwoodMask(iw.explored) || !validGreatwoodMask(iw.sight)) return false
  if (iw.completed !== undefined && typeof iw.completed !== 'boolean') return false
  if (iw.secured !== undefined && typeof iw.secured !== 'boolean') return false
  if (iw.waveStarted !== undefined && typeof iw.waveStarted !== 'boolean') return false
  if (!Number.isInteger(iw.combatTicks ?? 0) || (iw.combatTicks ?? 0) < 0) return false
  if (!Number.isInteger(iw.nextGrant ?? 0) || (iw.nextGrant ?? 0) < 0) return false
  if (!Number.isInteger(iw.fieldSerial ?? 0) || (iw.fieldSerial ?? 0) < 0) return false
  if (!Number.isInteger(iw.weaponSerial ?? 0) || (iw.weaponSerial ?? 0) < 0) return false
  if (!Number.isInteger(iw.planSerial ?? 0) || (iw.planSerial ?? 0) < 0) return false
  if (!Number.isInteger(iw.proposalSerial ?? 0) || (iw.proposalSerial ?? 0) < 0) return false
  if (!Number.isInteger(iw.markSerial ?? 0) || (iw.markSerial ?? 0) < 0) return false
  if (!Number.isInteger(iw.pulseSerial ?? 0) || (iw.pulseSerial ?? 0) < 0) return false
  if (iw.trades !== undefined && (!isRecord(iw.trades) ||
      Object.entries(iw.trades).some(([key, value]) =>
        !/^[1-9][0-9]*$/.test(key) || (value !== null && !WATCH_TRADE_IDS.includes(value))))) return false
  if (iw.lockedTrades !== undefined && (!isRecord(iw.lockedTrades) ||
      Object.entries(iw.lockedTrades).some(([key, value]) => !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean'))) return false
  if (!Array.isArray(iw.waves) || iw.waves.length < 1 || iw.waves.length > (rebalancedForest(state) ? 20 : 8)) return false
  if (!Array.isArray(iw.schedule) || !iw.schedule.every(item => isRecord(item) &&
      Number.isFinite(item.at) && typeof item.type === 'string' &&
      ['north', 'middle', 'south'].includes(item.road))) return false
  if (iw.burnFields !== undefined && (!Array.isArray(iw.burnFields) || !iw.burnFields.every(field =>
      isRecord(field) && Number.isFinite(field.a) && Number.isFinite(field.b) &&
      Number.isFinite(field.radius) && Number.isFinite(field.magic) &&
      Number.isInteger(field.ticks) && Number.isInteger(field.intervalTicks)))) return false
  if (!Array.isArray(iw.weapons ?? []) || !(iw.weapons ?? []).every(weapon =>
      isRecord(weapon) && Number.isInteger(weapon.id) && weapon.id > 0 &&
      typeof weapon.recipe === 'string' && Array.isArray(weapon.tiles) && weapon.tiles.length === 4 &&
      weapon.tiles.every(tile => isTile(tile, boardTiles(state))))) return false
  if (!Array.isArray(iw.recipePlans ?? []) || !(iw.recipePlans ?? []).every(plan =>
      isRecord(plan) && Number.isInteger(plan.id) && plan.id > 0 &&
      typeof plan.recipe === 'string' && Array.isArray(plan.tiles) && plan.tiles.length === 4 &&
      (plan.pending === undefined || (Array.isArray(plan.pending) && plan.pending.every(entry =>
        isRecord(entry) && isTile(entry.i, boardTiles(state)) && Number.isInteger(entry.type) &&
        !!rules.towers[entry.type]))))) return false
  if (!Array.isArray(iw.proposals ?? []) || !(iw.proposals ?? []).every(proposal =>
      isRecord(proposal) && Number.isInteger(proposal.id) && proposal.id > 0 &&
      ['combine', 'dismantle', 'mark'].includes(proposal.kind) &&
      Array.isArray(proposal.tiles) && proposal.tiles.length === 4)) return false
  if (!Array.isArray(iw.marks ?? []) || !(iw.marks ?? []).every(mark =>
      isRecord(mark) && Array.isArray(mark.tiles) && mark.tiles.length === 4)) return false
  if (!Array.isArray(iw.pulses ?? []) || !(iw.pulses ?? []).every(pulse =>
      isRecord(pulse) && Number.isFinite(pulse.at) && Number.isFinite(pulse.a) && Number.isFinite(pulse.b))) return false
  if (iw.tuning !== undefined) {
    if (!isRecord(iw.tuning)) return false
    for (const key of ['gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
      'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
      'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
      'damageBonus', 'leakSmall', 'leakHeavy', 'weaponFee'])
      if (!Number.isFinite(iw.tuning[key]) || iw.tuning[key] < 0) return false
    if (!Array.isArray(iw.tuning.recipes)) return false
  }
  return true
}

function validGatheringStormGroup(group, state) {
  if (!isRecord(group)) return false
  if (!Number.isInteger(group.id) || group.id <= 0) return false
  if (typeof group.type !== 'string' || !rules.wave.enemies?.[group.type]) return false
  if (!Number.isInteger(group.count) || group.count <= 0 || group.count > 20) return false
  if (!['left', 'center', 'right'].includes(group.road)) return false
  if (group.entry !== undefined && !['left', 'center', 'right'].includes(group.entry)) return false
  if (!Number.isInteger(group.rank) || group.rank < 0 || group.rank > 3) return false
  if (!Number.isFinite(group.offset)) return false
  if (!Number.isInteger(group.order) || group.order < 0) return false
  if (group.revealedRound !== undefined && !Number.isInteger(group.revealedRound)) return false
  if (group.starting !== undefined && typeof group.starting !== 'boolean') return false
  return true
}

export function validGatheringStormState(state) {
  if (state.branch !== GATHERING_STORM_ID || state.branchVersion !== GATHERING_STORM_VERSION) return false
  if ((state.mode !== 'journey' && state.mode !== 'endless') ||
      (state.mode === 'endless' && state.world !== GATHERING_STORM_ID) ||
      state.area !== 'forest' || !validForestBounds(state)) return false
  if (state.height !== undefined && state.height !== boardHeight(state)) return false
  if (!Number.isInteger(state.depth) || state.depth < 1 || !Number.isInteger(state.frontier) ||
      state.frontier < 1 || state.frontier > 10) return false
  if (state.routeVersion !== 1) return false
  if (state.light !== undefined || state.camp !== undefined) return false
  if (!validForestParent(state, ['greatwood', 'threeWatches', 'forkedPath', 'ironwood'])) return false
  if (state.gates !== undefined && typeof state.gates !== 'boolean') return false
  const gs = state.gatheringStorm
  if (!isRecord(gs) || gs.version !== GATHERING_STORM_VERSION) return false
  if (!validGreatwoodMask(gs.explored) || !validGreatwoodMask(gs.sight)) return false
  if (gs.completed !== undefined && typeof gs.completed !== 'boolean') return false
  if (gs.secured !== undefined && typeof gs.secured !== 'boolean') return false
  if (!['plan', 'reveal', 'fight', 'resolve', 'completed'].includes(gs.phase)) return false
  if (!Number.isInteger(gs.round) || gs.round < 0) return false
  if (!isRecord(gs.ready) || Object.entries(gs.ready).some(([key, value]) =>
      !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean')) return false
  if (!Array.isArray(gs.army) || !gs.army.every(group => validGatheringStormGroup(group, state))) return false
  if (!isRecord(gs.secret) || !Number.isInteger(gs.secret.seed) || gs.secret.seed < 0 ||
      gs.secret.seed > 0xffffffff) return false
  if (!Array.isArray(gs.secret.schedule) || !gs.secret.schedule.every(entry =>
      isRecord(entry) && Number.isInteger(entry.round) && Array.isArray(entry.groups) &&
      entry.groups.every(group => validGatheringStormGroup(group, state)))) return false
  if (!Array.isArray(gs.release ?? []) || !(gs.release ?? []).every(item =>
      isRecord(item) && Number.isFinite(item.at) && Number.isInteger(item.groupId) && item.groupId > 0 &&
      typeof item.type === 'string' && !!rules.wave.enemies?.[item.type] &&
      ['left', 'center', 'right'].includes(item.road))) return false
  if (gs.newcomerIds !== undefined && (!Array.isArray(gs.newcomerIds) ||
      !gs.newcomerIds.every(id => Number.isInteger(id) && id > 0))) return false
  for (const key of ['highlightUntil', 'combatTicks', 'roundCleared'])
    if (gs[key] !== undefined && (!Number.isFinite(gs[key]) || gs[key] < 0)) return false
  for (const key of ['groupSerial', 'orderSerial', 'fieldSerial', 'weaponSerial', 'planSerial',
    'proposalSerial', 'markSerial', 'pulseSerial', 'budgetRound'])
    if (gs[key] !== undefined && (!Number.isInteger(gs[key]) || gs[key] < 0)) return false
  if (gs.revealTicks !== undefined && (!Number.isInteger(gs.revealTicks) || gs.revealTicks < 0)) return false
  if (gs.bossSpawned !== undefined && typeof gs.bossSpawned !== 'boolean') return false
  if (gs.trades !== undefined && (!isRecord(gs.trades) ||
      Object.entries(gs.trades).some(([key, value]) =>
        !/^[1-9][0-9]*$/.test(key) || (value !== null && !WATCH_TRADE_IDS.includes(value))))) return false
  if (gs.lockedTrades !== undefined && (!isRecord(gs.lockedTrades) ||
      Object.entries(gs.lockedTrades).some(([key, value]) => !/^[1-9][0-9]*$/.test(key) || typeof value !== 'boolean'))) return false
  if (gs.burnFields !== undefined && (!Array.isArray(gs.burnFields) || !gs.burnFields.every(field =>
      isRecord(field) && Number.isFinite(field.a) && Number.isFinite(field.b) &&
      Number.isFinite(field.radius) && Number.isFinite(field.magic) &&
      Number.isInteger(field.ticks) && Number.isInteger(field.intervalTicks)))) return false
  if (!Array.isArray(gs.weapons ?? []) || !(gs.weapons ?? []).every(weapon =>
      isRecord(weapon) && Number.isInteger(weapon.id) && weapon.id > 0 &&
      typeof weapon.recipe === 'string' && Array.isArray(weapon.tiles) && weapon.tiles.length === 4 &&
      weapon.tiles.every(tile => isTile(tile, boardTiles(state))))) return false
  if (!Array.isArray(gs.recipePlans ?? []) || !(gs.recipePlans ?? []).every(plan =>
      isRecord(plan) && Number.isInteger(plan.id) && plan.id > 0 &&
      typeof plan.recipe === 'string' && Array.isArray(plan.tiles) && plan.tiles.length === 4 &&
      (plan.pending === undefined || (Array.isArray(plan.pending) && plan.pending.every(entry =>
        isRecord(entry) && isTile(entry.i, boardTiles(state)) && Number.isInteger(entry.type) &&
        !!rules.towers[entry.type]))))) return false
  if (!Array.isArray(gs.proposals ?? []) || !(gs.proposals ?? []).every(proposal =>
      isRecord(proposal) && Number.isInteger(proposal.id) && proposal.id > 0 &&
      ['combine', 'dismantle', 'mark'].includes(proposal.kind) &&
      Array.isArray(proposal.tiles) && proposal.tiles.length === 4)) return false
  if (!Array.isArray(gs.marks ?? []) || !(gs.marks ?? []).every(mark =>
      isRecord(mark) && Array.isArray(mark.tiles) && mark.tiles.length === 4)) return false
  if (!Array.isArray(gs.pulses ?? []) || !(gs.pulses ?? []).every(pulse =>
      isRecord(pulse) && Number.isFinite(pulse.at) && Number.isFinite(pulse.a) && Number.isFinite(pulse.b))) return false
  if (!isRecord(gs.tuning)) return false
  for (const key of ['gold', 'slots', 'hearts', 'roundGold', 'roundSlots', 'revealTicks',
    'releaseUnitGap', 'releaseGroupGap', 'newPlanCost', 'newPlanBuildTicks', 'auraRadius',
    'rangeBonus', 'delayReduction', 'damageBonus', 'leakSmall', 'leakHeavy', 'weaponFee'])
    if (!Number.isFinite(gs.tuning[key]) || gs.tuning[key] < 0) return false
  for (const key of ['recipes', 'rounds', 'initialArmy', 'trades'])
    if (!Array.isArray(gs.tuning[key])) return false
  if (gs.round >= Math.max(1, gs.tuning.rounds.length)) return false
  if (gs.secret.schedule.length !== 0 && gs.secret.schedule.length !== gs.tuning.rounds.length) return false
  return true
}

export function storedGame(state) {
  if (state?.forestRevision !== undefined && state.forestRevision !== FOREST_REVISION) return false
  if (!isRecord(state)) return false
  const branch = state.branch !== undefined
  if (branch && state.branch === GREATWOOD_ID) {
    if (!validGreatwoodState(state)) return false
  } else if (branch && state.branch === THREE_WATCHES_ID) {
    if (!validThreeWatchesState(state)) return false
  } else if (branch && state.branch === FORKED_PATH_ID) {
    if (!validForkedPathState(state)) return false
  } else if (branch && state.branch === IRONWOOD_ID) {
    if (!validIronwoodState(state)) return false
  } else if (branch && state.branch === GATHERING_STORM_ID) {
    if (!validGatheringStormState(state)) return false
  } else if (branch) return false
  const resolved = resolveMode(state.mode, state.area, state.world)
  if (!resolved) return false
  if (resolved.world !== SPRENGLPATZ_ID && state.range !== undefined) return false
  if (resolved.world !== TRENCHWORKS_ID && state.trench !== undefined) return false
  if (resolved.world === TRENCHWORKS_ID && !validateTrenchState(state)) return false
  if (resolved.world === SPRENGLPATZ_ID) {
    if (state.mode !== 'endless' || state.world !== SPRENGLPATZ_ID ||
        state.area !== 'range' || state.width !== W || state.depth !== 1 || state.frontier !== 1) return false
    if (state.routeVersion !== undefined && state.routeVersion !== 1) return false
    if (state.camp !== undefined || state.light !== undefined || state.branch !== undefined) return false
    if (!validRangeState(state)) return false
  } else if (!branch && (resolved.world || state.world !== undefined)) {
    const def = findWorld(resolved.world ?? state.world)
    if (!def || def.id === SPRENGLPATZ_ID || state.mode !== 'endless' || state.world !== def.id ||
        state.area !== def.area || state.depth !== def.depth) return false
  }
  if (!Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff) return false
  if (state.standalone !== undefined &&
      (typeof state.standalone !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(state.standalone) ||
       state.standalone.length > 64)) return false
  if (!branch && state.mode !== 'maul' && (!Number.isInteger(state.width) || state.width < W || state.width % W !== 0)) return false
  if (!['plan', 'play', 'lost'].includes(state.phase)) return false
  if (!branch && state.mode === 'endless' && state.act1Economy === 1 &&
      state.frontier !== state.depth) return false
  const tiles = state.width * (branch ? boardHeight(state) : H)
  if (![state.frontier, state.depth, state.tick, state.wave].every(Number.isInteger)) return false
  if (state.frontier < 1 || state.depth < 1 || state.tick < 0 || state.wave < 0) return false
  if (state.personalGold !== undefined && (!isRecord(state.personalGold) ||
      !Object.entries(state.personalGold).every(([seat, amount]) =>
        /^[1-9]\d*$/.test(seat) && Number.isSafeInteger(Number(seat)) &&
        Number.isFinite(amount) && amount >= 0 && Number.isSafeInteger(amount * 2)) ||
      sharedGold(state) < 0)) return false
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
    if (state.gates && (state.mode !== 'journey' || stage !== 10)) return false
  }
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
  if (state.battleStats !== undefined && !validBattleStats(state.battleStats)) return false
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
  if (state.mode === 'maul' && !validMaulState(state)) return false
  return true
}
