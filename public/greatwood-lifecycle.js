import { normalizeHeroProgress, meetHeroes } from './config.js'
import { randomSeed } from './world.js'
import { normalizeExploration } from './explore.js'
import { normalizeGroundItems } from './inventory.js'
import { ensureNotices } from './notices.js'
import { heroesAvailable } from './expedition.js'
import { normalizeRangerSkills } from './rifle-skills.js'
import { normalizePlayerStats } from './stats.js'
import { refreshRaiderRoute } from './pathing.js'
import { validPing } from './ping.js'
import { GREATWOOD_ID, GREATWOOD_VERSION } from './greatwood-map.js'
import { newGreatwoodState, updateGreatwoodVision, greatwoodTuning } from './greatwood.js'
import { sanitizeCatalogState, normalizeBlueprintState, normalizeMoveState, restoreWalkers } from './save-normalize.js'
import { saveCheckpoint } from './checkpoints.js'
import { freshForestBase } from './fresh.js'

export function restoreGreatwoodWorld(world) {
  const saved = world.greatwood
  const base = newGreatwoodState(world, { completed: !!saved.completed })
  world.greatwood = {
    ...base,
    ...saved,
    version: GREATWOOD_VERSION,
    rings: Array.isArray(saved.rings) && saved.rings.length === 3 ? saved.rings : base.rings,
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
  world.pings = Array.isArray(world.pings) ? world.pings.filter(p => validPing(p, world)) : []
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
  world.playerStats = normalizePlayerStats(world.playerStats)
  refreshRaiderRoute(world)
  restoreWalkers(world)
  updateGreatwoodVision(world)
  return world
}

export function freshGreatwood(seed = randomSeed(), difficulty = 'normal', mode = 'journey', { standalone = null } = {}) {
  const g = freshForestBase(seed, difficulty, mode, GREATWOOD_ID, standalone)
  g.greatwood = newGreatwoodState(g)
  g.gold = greatwoodTuning().gold ?? 380
  g.countdown = 0
  normalizeHeroProgress(g)
  meetHeroes(g)
  normalizeRangerSkills(g)
  refreshRaiderRoute(g)
  updateGreatwoodVision(g)
  saveCheckpoint(g)
  return g
}
