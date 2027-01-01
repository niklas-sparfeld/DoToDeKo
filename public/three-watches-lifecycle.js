import { normalizeHeroProgress, meetHeroes } from './config.js'
import { randomSeed, boardTiles, isThreeWatches } from './world.js'
import { THREE_WATCHES_ID, THREE_WATCHES_VERSION } from './three-watches-map.js'
import { newThreeWatchesState, prepareThreeWatchesStart } from './three-watches.js'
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

function normalizeWatchTrades(raw) {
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
  const saved = world.threeWatches
  const base = newThreeWatchesState(world, { completed: !!saved.completed })
  const tuning = { ...base.tuning, ...(isRecord(saved.tuning) ? saved.tuning : {}) }
  if (!Array.isArray(tuning.trades) || !tuning.trades.length) tuning.trades = base.tuning.trades
  world.threeWatches = {
    ...base,
    ...saved,
    version: THREE_WATCHES_VERSION,
    trades: normalizeWatchTrades(saved.trades),
    lockedTrades: normalizeWatchLocks(saved.lockedTrades),
    schedule: Array.isArray(saved.schedule) ? saved.schedule : [],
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
  world.playerStats = normalizePlayerStats(world.playerStats)
  if (!validSavedRoute || towerBefore !== towerAfter) refreshRaiderRoute(world)
  else restoreWalkers(world)
  return world
}

export function freshThreeWatches(seed = randomSeed(), difficulty = 'normal', mode = 'journey', { standalone = null } = {}) {
  const g = freshForestBase(seed, difficulty, mode, THREE_WATCHES_ID, standalone)
  g.threeWatches = newThreeWatchesState(g)
  const tuning = g.threeWatches.tuning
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

export function beginThreeWatches(g) {
  if (!isThreeWatches(g) || !g.threeWatches) return
  prepareThreeWatchesStart(g)
}
