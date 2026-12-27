// Run, world and Camp command family. act keeps the public entry and ordering;
// this owner reads only its own command payload fields for pause, world travel,
// starting, mode, ping, difficulty, Camp, retry, deploy and trade commands.
import {
  rules, heroStats, saveHeroProgress, loadHeroProgress, meetHeroes, difficultyAvailable,
} from './config.js'
import { availableCharacters, isHeroChoice } from './expedition.js'
import { nextForest } from './deep-wood.js'
import { lightReady } from './light.js'
import { newCamp, campAction } from './camp.js'
import { resetRangerKit, clearPlayerRangerSkills, savePlayerInventory, restorePlayerInventory } from './rifle-skills.js'
import { adoptMixedFiller, reconcileMixedFillers } from './rifle-fillers.js'
import { clearBuilderCombat } from './builder-health.js'
import {
  W, isForestBoard, isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, x, y, worldCell, sectorStart, sectorEnd, mapAt,
} from './world.js'
import { WORKER, isBlueprintType, isBuilderType } from './builders.js'
import { clearOrders, halt, station, revive } from './units.js'
import { cancelTowerMove } from './relocate.js'
import {
  onward, resolveMode, checkpoints, install, saveCheckpoint, restoreCheckpoint, fresh,
  beginWave, enterGreatwood, leaveGreatwood, enterThreeWatches, leaveThreeWatches,
  enterForkedPath, leaveForkedPath, enterIronwood, leaveIronwood, enterGatheringStorm, leaveGatheringStorm,
} from './state.js'
import { greatwoodDeath, updateGreatwoodVision, greatwoodPhase, greatwoodOpeningStartTiles } from './greatwood.js'
import { threeWatchesUnlocked } from './three-watches-map.js'
import { forkedPathUnlocked } from './forked-path-map.js'
import { ironwoodUnlocked, IRONWOOD_VERSION } from './ironwood-map.js'
import { gatheringStormUnlocked, GATHERING_STORM_VERSION } from './gathering-storm-map.js'
import { markGatheringStormReady } from './command-gathering-storm.js'
import { cleanupIronwoodProposals } from './ironwood.js'
import { chooseWatchTrade, isWatchWorld } from './watch-trades.js'
import { addPing } from './ping.js'
import { clearBlueprintJobs } from './blueprint-jobs.js'
import { UNHANDLED, commandDetails } from './command-utils.js'
import { SPRENGLPATZ_ID, isSprengplatz } from './world-policy.js'
import { resetRange, deployRange, redeployRange } from './range.js'

function deploy(g, player, type) {
  if (!Number.isInteger(player)) return 'Missing player'
  if (type !== 'ranger' && (!Number.isInteger(type) || (!isBuilderType(type) && !rules.loadouts.heroes[type]))) return 'Unknown character'
  const choices = availableCharacters(g)
  if (!choices.includes(type))
    return isHeroChoice(type) && !choices.some(isHeroChoice) ? 'Unlock heroes first' : 'Choose an available character'
  let h = g.party.find(p => p.player === player)
  const alive = !!h && !h.respawn
  if (alive && h.type === type) return 'Redeploy first'
  // Journey objectives can require leaving construction for a combat role.
  const leavingForCombat = (g.mode === 'journey' || isForestBoard(g) ||
    (g.mode === 'endless' && g.act1Economy === 1)) && !isBuilderType(type)
  if (g.phase === 'play' && h && h.type !== type && !leavingForCombat &&
      (isBlueprintType(h.type) || isBlueprintType(type)))
    return 'Builder choice is locked during a wave'
  if (isHeroChoice(type) && g.party.some(p => p !== h && p.type === type)) return 'Already taken'
  const seatHistory = isGreatwood(g) ? g.greatwood?.deaths?.[String(player)] : null
  const returningDown = !h && isGreatwood(g) && seatHistory?.remaining > 0
  if (!h) {
    h = {
      player, active: true, respawn: returningDown ? seatHistory.remaining : 0, cool: [0, 0, 0, 0], ready: 0,
      level: 1, xp: 0, points: 1, learned: {},
    }
    g.party.push(h)
  } else saveHeroProgress(g, h)
  // Giving up a living character (or choosing after an explicit redeploy)
  // starts the respawn wait when the new character is selected.
  const wasDown = h.respawn < 0
  if (returningDown) {
    const { a, b } = seatHistory
    const tile = Number.isFinite(a) && Number.isFinite(b) ? worldCell(g, a, b) : null
    Object.assign(h, station(tile ?? sectorEnd(g), g.width), { hp: 0 })
  }
  const switching = alive
  const wasRanger = h.type === 'ranger'
  if (switching) {
    halt(h)
    h.hp = 0
  }
  if (type !== 'ranger' && wasRanger) {
    savePlayerInventory(g, player, h)
    clearPlayerRangerSkills(g, player)
  }
  clearOrders(h)
  cancelTowerMove(g, player)
  clearBlueprintJobs(g, player)
  clearBuilderCombat(h)
  h.type = type
  if (type === 'ranger') {
    delete h.inventory
    delete h.itemCool
    Object.assign(h, { team: 0, slot: player, z: 0, vz: 0, yaw: -Math.PI / 2, pitch: 0, input: null, cooldown: 0 })
    if (!wasRanger && !restorePlayerInventory(g, player, h)) resetRangerKit(h)
  } else {
    delete h.z
    delete h.team
    delete h.input
    loadHeroProgress(g, h)
    if (isBuilderType(type)) {
      delete h.inventory
      delete h.itemCool
    }
  }
  if (isHeroChoice(type)) meetHeroes(g)
  if (g.continuation?.approach) {
    const { left, yOffset } = g.continuation
    const camp = mapAt(g, 0).camp
    const tile = h.i ?? ((yOffset + 10) * g.width + (camp?.a ?? left) + 5)
    if (type === 'ranger' && camp?.north) h.yaw = 0
    Object.assign(h, station(tile, g.width), { hp: heroStats(h).hp, respawn: 0 })
    reconcileMixedFillers(g)
    return
  }
  if (isGreatwood(g)) {
    // Changing roles must never clear or restart a running death timer.
    if (!(h.respawn > 0)) {
      if ((wasDown || switching) && g.phase === 'play') greatwoodDeath(g, h, { voluntary: true })
      else {
        h.respawn = 0
        revive(g, h)
      }
      if (greatwoodPhase(g) === 'opening' &&
          g.phase === 'plan' && g.wave === 0) {
        const used = new Set(g.party.filter(p => p !== h && p.active !== false && !p.respawn).map(p => p.i))
        const tile = greatwoodOpeningStartTiles(g, h).find(i => !used.has(i))
        if (tile != null) {
          const a = x(tile, g.width), b = y(tile, g.width)
          Object.assign(h, station(tile, g.width), { a, b, hp: heroStats(h).hp, respawn: 0 })
          if (h.type === 'ranger')
            Object.assign(h, { team: 0, z: 0, vz: 0, yaw: Math.PI / 2, pitch: 0, input: null, cooldown: 0, crouch: false, grounded: true })
        }
      }
    }
    if (type === 'ranger') adoptMixedFiller(g, h)
    reconcileMixedFillers(g)
    updateGreatwoodVision(g)
    return
  }
  if (wasDown || switching) h.respawn = g.phase === 'plan' ? 0 : rules.wave.respawn
  else if (h.respawn && g.phase === 'plan') h.respawn = 0
  if (!h.respawn) revive(g, h)
  if (type === 'ranger') adoptMixedFiller(g, h)
  reconcileMixedFillers(g)
}

function travelToGate(g, offset) {
  const tile = sectorStart(g, 5) + W + offset * g.width
  for (const p of g.party) {
    clearOrders(p)
    Object.assign(p, station(tile, g.width))
  }
}

export function runWorldCommand(g, command, player, receipt) {
  const {
    kind, mode, area, world, map, input, i, type = 0, difficulty, a, b, id, slot = 0,
    yaw, pitch, paused, action, site, spawn, clear, enemyId,
  } = command
  if (kind === 'pause') {
    if (g.phase === 'lost') return 'Round over'
    g.paused = typeof paused === 'boolean' ? paused : !g.paused
    if (g.paused) for (const p of g.party) delete p.blueprintMove
    return
  }
  if (isSprengplatz(g)) {
    if (kind === 'reset') return resetRange(g)
    if (kind === 'deploy') return deployRange(g, player, type)
    if (kind === 'redeploy') return redeployRange(g, player)
  }
  let travelingParty
  if (isForestBoard(g) && (kind === 'returnCamp' || kind === 'departGate')) {
    if (g.mode === 'endless') return 'No camp in Endless'
    // Validate before parking. A second player's stale click cannot skip a forest.
    if (kind === 'departGate' && nextForest(g)?.id !== type) return 'Trail locked'
    // Fresh forests seat the live team, including players who joined after Camp.
    travelingParty = g.party
    const left = isThreeWatches(g) ? leaveThreeWatches(g)
      : isForkedPath(g) ? leaveForkedPath(g)
        : isIronwood(g) ? leaveIronwood(g)
          : isGatheringStorm(g) ? leaveGatheringStorm(g) : leaveGreatwood(g)
    if (!left) return 'Trail locked'
    if (kind === 'returnCamp') {
      saveCheckpoint(g)
      return
    }
    // Complete the normal Camp departure within this same command.
  }
  if (!isForestBoard(g) && g.gates && g.depth === 5 && !g.outing && g.area === 'camp') {
    if (kind === 'scout' && type === 'greatwood') {
      g.greatwood ??= { version: 2, completed: false }
      g.greatwood.scouted = true
      return
    }
    if (['departGreatwood', 'greatwood', 'startGreatwood', 'scoutGreatwood', 'patrol'].includes(kind) ||
        kind === 'departGate' && type === 'greatwood') {
      enterGreatwood(g, { parked: g.greatwood?.parked })
      return
    }
    const watchNames = ['three-watches', 'watches', 'threewatches', 'threeWatches', 'three_watches']
    if (['departThreeWatches', 'scoutThreeWatches', 'startThreeWatches', ...watchNames].includes(kind) ||
        ((kind === 'scout' || kind === 'departGate' || kind === 'departTrail') && watchNames.includes(type))) {
      if (!threeWatchesUnlocked(g)) return 'Trail locked'
      if (kind === 'scout' || kind === 'scoutThreeWatches') {
        g.threeWatches ??= { version: 1, completed: false }
        g.threeWatches.scouted = true
        return
      }
      enterThreeWatches(g, { parked: g.threeWatches?.parked, party: travelingParty })
      return
    }
    const forkNames = ['forked-path', 'fork', 'forked', 'forkedpath', 'forkedPath', 'forked_path']
    if (['departForkedPath', 'scoutForkedPath', 'startForkedPath', ...forkNames].includes(kind) ||
        ((kind === 'scout' || kind === 'departGate' || kind === 'departTrail') && forkNames.includes(type))) {
      if (!forkedPathUnlocked(g)) return 'Trail locked'
      if (kind === 'scout' || kind === 'scoutForkedPath') {
        g.forkedPath ??= { version: 1, completed: false }
        g.forkedPath.scouted = true
        return
      }
      enterForkedPath(g, { parked: g.forkedPath?.parked, party: travelingParty })
      return
    }
    const ironNames = ['ironwood', 'iron', 'iron-wood', 'ironwoodPath', 'ironwood_path']
    if (['departIronwood', 'scoutIronwood', 'startIronwood', ...ironNames].includes(kind) ||
        ((kind === 'scout' || kind === 'departGate' || kind === 'departTrail') && ironNames.includes(type))) {
      if (!ironwoodUnlocked(g)) return 'Trail locked'
      if (kind === 'scout' || kind === 'scoutIronwood') {
        g.ironwood ??= { version: IRONWOOD_VERSION, completed: false }
        g.ironwood.scouted = true
        return
      }
      enterIronwood(g, { parked: g.ironwood?.parked, party: travelingParty })
      return
    }
    const stormNames = ['gathering-storm', 'storm', 'gather', 'gathering', 'gatheringStorm', 'gathering_storm']
    if (['departGatheringStorm', 'scoutGatheringStorm', 'startGatheringStorm', ...stormNames].includes(kind) ||
        ((kind === 'scout' || kind === 'departGate' || kind === 'departTrail') && stormNames.includes(type))) {
      if (!gatheringStormUnlocked(g)) return 'Trail locked'
      if (kind === 'scout' || kind === 'scoutGatheringStorm') {
        g.gatheringStorm ??= { version: GATHERING_STORM_VERSION, completed: false }
        g.gatheringStorm.scouted = true
        return
      }
      enterGatheringStorm(g, { parked: g.gatheringStorm?.parked, party: travelingParty })
      return
    }
  }
  if (g.gates && kind === 'returnCamp' && (g.depth !== 5 || g.outing)) {
    g.area = 'camp'
    g.depth = 5
    delete g.outing
    g.light.location = 'timberwatch'
    travelToGate(g, 0)
    saveCheckpoint(g)
    return
  }
  if (!isForestBoard(g) && g.gates && g.depth === 5 && !g.outing && ['west', 'east'].includes(type)) {
    const gate = g.gates[type]
    if (kind === 'scout') {
      gate.scouted = true
      return
    }
    if (kind === 'departGate' && gate.scouted) {
      g.outing = g.light.location = type
      gate.visited = true
      travelToGate(g, type === 'west' ? -7 : 7)
      return
    }
  }
  if (kind === 'start') {
    if (g.continuation?.approach) return g.continuation.version === 2 ? 'Follow the north road' : 'Follow the west road'
    if (g.phase === 'lost') return 'Round over'
    if (isGatheringStorm(g)) return markGatheringStormReady(g, player, true)
    if (isForestBoard(g) && (g.greatwood?.secured || g.threeWatches?.secured || g.forkedPath?.secured || g.ironwood?.secured || g.gatheringStorm?.secured)) return 'Patrol secured'
    if (g.camp) return 'No wave to start'
    if (g.phase !== 'plan') return 'Wave already started'
    if (isGreatwood(g) && greatwoodPhase(g) === 'reveal' && (g.greatwood?.revealTicks ?? 0) > 0)
      return 'Watch the northern muster'
    const error = g.light && lightReady(g)
    if (error) return error
    beginWave(g)
    return
  }
  if (kind === 'mode') {
    const resolved = resolveMode(mode, area, world ?? map)
    if (!resolved) return mode === 'endless' || ['ravine', 'forest', 'ruins'].includes(mode)
      ? 'Unknown world' : 'Unknown mode'
    if (isSprengplatz(g) && resolved.world === SPRENGLPATZ_ID) return resetRange(g)
    install(g, fresh(resolved.mode, 1, undefined, g.difficulty, resolved.area, resolved.world,
      { blueprint: g.blueprint === true }))
    checkpoints.delete(g)
    if (g.mode === 'journey') saveCheckpoint(g)
    return
  }
  if (kind === 'ping') {
    if (g.phase === 'lost') return 'Round over'
    return addPing(g, player, a, b, command.pingKind)
  }
  if (kind === 'difficulty') {
    if (typeof difficulty !== 'string' || !Object.hasOwn(rules.wave.difficulties ?? {}, difficulty))
      return 'Unknown difficulty'
    if (!difficultyAvailable(g)) return 'Difficulty locked for this world'
    g.difficulty = difficulty
    // Keep the reveal's economy, countdown and party intact for retries.
    const checkpoint = checkpoints.get(g)
    if (checkpoint) checkpoint.difficulty = difficulty
    return
  }
  if (g.camp) {
    if (kind === 'finishCamp' && g.camp.winner !== null) {
      g.party = []
      g.phase = 'plan'
      if (g.mode === 'journey' && g.camp.winner === 0) {
        delete g.camp
        onward(g)
      } else g.camp = newCamp(g)
      return
    }
    return campAction(g, player, kind, type, input, slot, yaw, pitch, commandDetails(command))
  }
  if (g.phase === 'lost') {
    if (kind !== 'reset') return 'Round over'
    if (g.mode === 'journey' || isForestBoard(g)) restoreCheckpoint(g)
    else install(g, fresh(g.mode, 1, undefined, g.difficulty, g.area, g.world,
      { blueprint: g.blueprint === true }))
    return
  }
  if (kind === 'deploy') {
    const result = deploy(g, player, type)
    if (!result && (isIronwood(g) || isGatheringStorm(g))) cleanupIronwoodProposals(g)
    return result
  }
  if (kind === 'trade' || kind === 'chooseTrade' || kind === 'pickTrade') {
    if (!isWatchWorld(g)) return 'Action unavailable'
    if (!Number.isInteger(player) || player <= 0) return 'Missing player'
    return chooseWatchTrade(g, player, command.trade ?? type ?? id)
  }
  return UNHANDLED
}
