import { normalizeHeroProgress, meetHeroes } from './config.js'
import { randomSeed, boardTiles, isForkedPath } from './world.js'
import { FORKED_PATH_ID, FORKED_PATH_VERSION } from './forked-path-map.js'
import { newForkedPathState, prepareForkedPathStart } from './forked-path.js'
import { WATCH_TRADE_IDS } from './watch-trades.js'
import { normalizeExploration } from './explore.js'
import { normalizeGroundItems } from './inventory.js'
import { ensureNotices } from './notices.js'
import { heroesAvailable } from './expedition.js'
import { normalizeRangerSkills } from './rifle-skills.js'
import { normalizePlayerStats } from './stats.js'
import { refreshRaiderRoute } from './pathing.js'
import { validPing } from './ping.js'
import { isRecord } from './save-validation.js'
import { sanitizeCatalogState, normalizeBlueprintState, normalizeMoveState, restoreWalkers } from './save-normalize.js'
import { saveCheckpoint } from './checkpoints.js'
import { freshForestBase } from './fresh.js'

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
  const saved = world.forkedPath
  const base = newForkedPathState(world, { completed: !!saved.completed })
  const tuning = { ...base.tuning, ...(isRecord(saved.tuning) ? saved.tuning : {}) }
  if (!Array.isArray(tuning.trades) || !tuning.trades.length) tuning.trades = base.tuning.trades
  world.forkedPath = {
    ...base,
    ...saved,
    version: FORKED_PATH_VERSION,
    trades: normalizeTrades(saved.trades),
    lockedTrades: normalizeLocks(saved.lockedTrades),
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
    burnFields: normalizeBurnFields(saved.burnFields),
    fieldSerial: Number.isInteger(saved.fieldSerial) && saved.fieldSerial >= 0 ? saved.fieldSerial : 0,
    tuning,
    explored: saved.explored ?? base.explored,
    sight: saved.explored ?? base.explored,
  }
  world.pings = Array.isArray(world.pings) ? world.pings.filter(p => validPing(p, world)) : []
  if (!Number.isFinite(world.reviveAt)) world.reviveAt = 0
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
  world.playerStats = normalizePlayerStats(world.playerStats)
  if (!validSavedRoute || towerBefore !== towerAfter) refreshRaiderRoute(world)
  else restoreWalkers(world)
  return world
}

export function freshForkedPath(seed = randomSeed(), difficulty = 'normal', mode = 'journey', { standalone = null } = {}) {
  const g = freshForestBase(seed, difficulty, mode, FORKED_PATH_ID, standalone)
  g.forkedPath = newForkedPathState(g)
  const tuning = g.forkedPath.tuning
  g.gold = tuning.gold
  g.hp = tuning.hearts
  g.countdown = tuning.planTicks
  normalizeHeroProgress(g)
  meetHeroes(g)
  normalizeRangerSkills(g)
  refreshRaiderRoute(g)
  saveCheckpoint(g)
  return g
}

export function beginForkedPath(g) {
  if (!isForkedPath(g) || !g.forkedPath) return
  prepareForkedPathStart(g)
}
