// Scenario rules stay outside the saved game. A defense owns its schedule,
// weapons and breach cost. The simulation owns movement and combat ordering.
import { isThreeWatches, isForkedPath, isIronwood, isGatheringStorm } from './world.js'
import { enemy, heroStats, rules } from './config.js'
import { spawnRoadChild } from './watch-waves.js'
import { saveCheckpoint } from './checkpoints.js'
import { clearBuilderCombat } from './builder-health.js'
import { pushNotice } from './notices.js'
import { impact } from './combat.js'
import { deriveWatchAuras, isAuraTower } from './watch-trades.js'
import {
  prepareThreeWatchesStart, tickThreeWatchesClock,
  fireWatchTower, fireOrdinaryWatchTower,
} from './three-watches.js'
import {
  prepareForkedPathStart, tickForkedPathClock,
  tickForkedPathEffects, fireForkedTower,
} from './forked-path.js'
import {
  prepareIronwoodStart, tickIronwoodClock, tickIronwoodEffects,
  fireIronwoodWeapons, tickIronwoodRecipes, cleanupIronwoodProposals,
} from './ironwood.js'
import {
  tickGatheringStormReveal, tickGatheringStormPlan, spawnGatheringStormRelease,
  finishGatheringStormTick,
} from './gathering-storm.js'

function leakCost(u) {
  return Math.max(1, u.leak ?? enemy(u)?.leak ?? (u.type === 'ox' ? 4 : 1))
}

function secureDefense(g, state, victory) {
  state.secured = state.completed = true
  if (state.burnFields) state.burnFields = []
  if (state.pulses) state.pulses = []
  g.cleared = true
  g.phase = 'plan'
  g.countdown = g.spawned = 0
  g.shots = []
  for (const h of g.party) {
    h.ready = g.tick
    h.cool?.fill(0)
    h.itemCool?.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', ...victory })
  saveCheckpoint(g)
}

function timedDefense({ state, prepare, clock, victory, planning, effects, weapons }) {
  // Process arrivals due at the opening boundary and again after time advances.
  // A horn checkpoint includes the grant and newly released units.
  function release(g) {
    if (clock(g)) saveCheckpoint(g)
  }
  return {
    weapons, leakCost, spawnChild: spawnRoadChild,
    start(g) {
      prepare(g)
      saveCheckpoint(g)
    },
    ready(g) {
      if (state(g).secured) return false
      planning?.(g)
      if (g.countdown > 0) g.countdown--
      return !g.countdown
    },
    open: release,
    beforeMovement: effects,
    finish(g) {
      const local = state(g)
      local.combatTicks++
      release(g)
      if (local.waveStarted && !local.schedule.length && !g.units.length)
        secureDefense(g, local, victory)
    },
  }
}

function fireTradeTower(g, tower, bonus) {
  const id = rules.towers[tower.type].id
  if (id === 'briar-patch' || id === 'skipping-bow' || id === 'thunder-bell')
    fireWatchTower(g, tower, bonus)
  else fireOrdinaryWatchTower(g, tower, impact, bonus)
}

const branchWeapons = {
  fire: (g, tower, bonus) => fireForkedTower(g, tower, impact, bonus),
}
const recipeWeapons = {
  ...branchWeapons,
  fireGroups: fireIronwoodWeapons,
  grouped: t => t.weapon != null || t.borrowed,
}

const watches = timedDefense({
  state: g => g.threeWatches, prepare: prepareThreeWatchesStart,
  clock: tickThreeWatchesClock,
  victory: { text: 'The Three Watches are held', code: 'threeWatchesHeld' },
  weapons: { fire: fireTradeTower },
})
const fork = timedDefense({
  state: g => g.forkedPath, prepare: prepareForkedPathStart,
  clock: tickForkedPathClock,
  victory: { text: 'The Forked Path is held', code: 'forkedPathHeld' },
  effects: tickForkedPathEffects, weapons: branchWeapons,
})
const ironwood = timedDefense({
  state: g => g.ironwood, prepare: prepareIronwoodStart,
  clock: tickIronwoodClock,
  victory: { text: 'The Ironwood is held', code: 'ironwoodHeld' },
  planning(g) {
    cleanupIronwoodProposals(g)
    tickIronwoodRecipes(g)
  },
  effects: tickIronwoodEffects, weapons: recipeWeapons,
})

// A ready vote commits a round. Reveal consumes the whole tick, including
// the transition to fight. Never start a timed wave here.
const storm = {
  spawnChild: spawnRoadChild,
  weapons: recipeWeapons,
  leakCost: u => u.boss || enemy(u)?.boss ? Infinity : leakCost(u),
  reveal: tickGatheringStormReveal,
  ready(g) {
    if (tickGatheringStormPlan(g)) saveCheckpoint(g)
    return false
  },
  beforeMovement(g) {
    spawnGatheringStormRelease(g)
    tickIronwoodEffects(g)
  },
  finish(g) {
    if (finishGatheringStormTick(g)) saveCheckpoint(g)
  },
}

export function watchDefense(g) {
  if (isThreeWatches(g)) return watches
  if (isForkedPath(g)) return fork
  if (isIronwood(g)) return ironwood
  if (isGatheringStorm(g)) return storm
  return null
}

export function prepareWatchFire(g, weapons) {
  weapons.fireGroups?.(g)
  const bonuses = deriveWatchAuras(g)
  return tower => {
    if (!isAuraTower(tower.type)) weapons.fire(g, tower, bonuses.get(tower.id ?? tower.i) ?? null)
  }
}
