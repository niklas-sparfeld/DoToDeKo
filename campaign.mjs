// Server-side campaign encounter lifecycle: board creation, checkpoint
// restore, party reconciliation, monotonic campaign rewards and terminal
// result detection. Wire snapshots and commands stay in server.mjs.
import { act, fresh, restoreState, snapshotState, resolveMode } from './public/game.js'
import { freshCampaignBoard } from './public/fresh.js'
import { freshGreatwood, freshThreeWatches, freshForkedPath, freshIronwood, freshGatheringStorm } from './public/state.js'
import { freshMaul, isMaulMatch } from './public/maul.js'
import { saveCheckpoint } from './public/checkpoints.js'
import { availableCharacters, isHeroChoice } from './public/expedition.js'
import {
  defaultHeroProgress, normalizeHeroProgress, normalizeInventory, rules, waves,
} from './public/config.js'
import { loadHeroProgress, saveHeroProgress } from './public/config.js'
import { normalizePlayerStats } from './public/stats.js'
import { savePlayerInventory } from './public/rifle-skills.js'
import { depart } from './public/state.js'
import { ticketStart } from './public/camp-map.js'
import { clearOrders } from './public/units.js'
import {
  legalRoleForPreference, rolePreferenceForType, roleTypeForPreference,
} from './public/party.js'
import {
  attemptKey, campaignHasVictory, findCampaignDestination, normalizeAttempt,
  recordCampaignReveal, recordKey, unlockCampaignVictory,
} from './public/campaign.js'
import {
  battleStatsSnapshot, ensureBattlePlayers, ensureBattleStats,
} from './public/battle-stats.js'

const isPlainRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function campaignBattleStore(game) {
  return game?.camp ?? game?.range ?? game?.trench ?? game?.light ?? game?.greatwood?.rifle ?? null
}

function mergeHeroRecord(base, incoming) {
  if (!isPlainRecord(incoming)) return base
  const merged = { ...defaultHeroProgress(), ...(isPlainRecord(base) ? base : {}) }
  const levels = [merged.level, incoming.level].filter(value => Number.isInteger(value) && value >= 1)
  merged.level = levels.length ? Math.max(...levels) : 1
  const xps = [merged.xp, incoming.xp].filter(value => Number.isFinite(value) && value >= 0)
  merged.xp = xps.length ? Math.max(...xps) : 0
  const points = [merged.points, incoming.points].filter(value => Number.isInteger(value) && value >= 0)
  merged.points = points.length ? Math.max(...points) : 0
  const learned = {}
  for (const source of [merged.learned, incoming.learned])
    if (isPlainRecord(source))
      for (const [id, rank] of Object.entries(source))
        if (Number.isInteger(rank) && rank > 0)
          learned[id] = Math.max(learned[id] ?? 0, rank)
  merged.learned = learned
  const inventory = normalizeInventory(merged.inventory)
  for (const id of normalizeInventory(incoming.inventory))
    if (Number.isInteger(id) && id > 0 && !inventory.includes(id)) {
      const slot = inventory.indexOf(null)
      if (slot >= 0) inventory[slot] = id
    }
  merged.inventory = inventory
  return merged
}

function mergeHeroProgress(base, incoming) {
  const merged = {}
  for (const source of [base, incoming])
    if (isPlainRecord(source))
      for (const [key, value] of Object.entries(source))
        if (isPlainRecord(value)) merged[key] = mergeHeroRecord(merged[key], value)
  // Let config.js sanitize malformed fields without touching a deployed party.
  const holder = { heroProgress: merged, party: [] }
  normalizeHeroProgress(holder)
  return holder.heroProgress
}

function mergePlayerStats(base, incoming) {
  const merged = normalizePlayerStats(base)
  const clean = normalizePlayerStats(incoming)
  for (const [world, players] of Object.entries(clean))
    for (const [seat, stats] of Object.entries(players)) {
      merged[world] ??= {}
      const entry = merged[world][seat] ?? {
        minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0,
      }
      for (const key of ['minionKills', 'heroKills', 'towerMinionKills', 'towerHeroKills'])
        entry[key] = Math.max(entry[key] ?? 0, stats[key] ?? 0)
      merged[world][seat] = entry
    }
  return merged
}

// Bring shared campaign rewards onto a board without rolling back progress
// earned in another parked encounter.
export function applyCampaignToBoard(run, game) {
  const campaign = run.party.campaign
  normalizeHeroProgress(game)
  game.heroProgress = mergeHeroProgress(game.heroProgress, campaign.heroProgress)
  game.playerStats = mergePlayerStats(game.playerStats, campaign.playerStats)
  for (const h of game.party ?? []) {
    if (Number.isInteger(h?.type) && h.type >= 0) loadHeroProgress(game, h)
  }
  const store = campaignBattleStore(game)
  if (store) {
    store.saved ??= {}
    for (const member of run.party.members) {
      if (member.inventory == null) continue
      store.saved[String(member.seat)] = structuredClone(member.inventory)
    }
  }
}

// Monotonic merge from the live board into the shared campaign record.
export function captureCampaignFromBoard(run) {
  const game = run.game
  if (!game) return
  for (const h of game.party ?? []) {
    saveHeroProgress(game, h)
    if (h.type === 'ranger') savePlayerInventory(game, h.player, h)
  }
  const campaign = run.party.campaign
  campaign.heroProgress = mergeHeroProgress(campaign.heroProgress, game.heroProgress)
  campaign.playerStats = mergePlayerStats(campaign.playerStats, game.playerStats)
  const store = campaignBattleStore(game)
  if (isPlainRecord(store?.saved)) {
    for (const member of run.party.members) {
      const saved = store.saved[String(member.seat)]
      if (isPlainRecord(saved)) member.inventory = structuredClone(saved)
    }
  }
}

export function campaignBoardFor(destination, seed, difficulty, { legacy = false } = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  let game
  if (destination.id === 'maul' || destination.mode === 'maul')
    game = freshMaul(seed, difficulty, { captain: true, captainSide: 1 })
  else if (destination.id === 'ravine')
    game = legacy ? fresh('endless', 1, seed, difficulty, 'ravine')
      : freshCampaignBoard(destination.local ?? { id: 'ravine', area: 'ravine', depth: 1, frontier: 1, discovered: 0 }, seed, difficulty)
  else if (destination.id === 'mosswood-pass')
    game = legacy ? fresh('endless', 1, seed, difficulty, 'forest')
      : freshCampaignBoard(destination.local ?? { id: 'mosswood-pass', area: 'forest', depth: 2, frontier: 2, discovered: 1 }, seed, difficulty)
  else if (destination.board === 'sector' || destination.board === 'camp')
    game = freshCampaignBoard(destination.local, seed, difficulty)
  else if (destination.board === 'forest') {
    const options = { standalone: destination.id }
    if (destination.id === 'greatwood') game = freshGreatwood(seed, difficulty, 'journey', undefined, options)
    else if (destination.id === 'three-watches') game = freshThreeWatches(seed, difficulty, 'journey', undefined, options)
    else if (destination.id === 'forked-path') game = freshForkedPath(seed, difficulty, 'journey', undefined, options)
    else if (destination.id === 'ironwood') game = freshIronwood(seed, difficulty, 'journey', undefined, options)
    else if (destination.id === 'gathering-storm') game = freshGatheringStorm(seed, difficulty, 'journey', undefined, options)
    else throw new Error('Unknown destination board')
  } else if (destination.board === 'endless') {
    const world = destination.worldId ?? destination.variant
    const options = { standalone: destination.id }
    if (world === 'greatwood') game = freshGreatwood(seed, difficulty, 'endless', undefined, options)
    else if (world === 'three-watches') game = freshThreeWatches(seed, difficulty, 'endless', undefined, options)
    else if (world === 'forked-path') game = freshForkedPath(seed, difficulty, 'endless', undefined, options)
    else if (world === 'ironwood') game = freshIronwood(seed, difficulty, 'endless', undefined, options)
    else if (world === 'gathering-storm') game = freshGatheringStorm(seed, difficulty, 'endless', undefined, options)
    else {
      game = fresh('endless', 1, seed, difficulty, undefined, world)
      game.standalone = destination.id
    }
  } else if (destination.board === 'range') {
    game = fresh('endless', 1, seed, difficulty, undefined, 'sprengplatz')
    game.standalone = destination.id
  } else if (destination.board === 'trench') {
    game = fresh('endless', 1, seed, difficulty, undefined, 'trenchworks')
    game.standalone = destination.id
  }
  // Retired development fixtures remain readable until their saves expire.
  else if (destination.fixture === 'ravine') game = fresh('endless', 1, seed, difficulty, 'ravine')
  else if (destination.fixture === 'forest') game = fresh('endless', 1, seed, difficulty, 'forest')
  else if (destination.fixture === 'camp') game = fresh('endless', 1, seed, difficulty, 'camp')
  else throw new Error('Unknown destination board')
  if (destination.id && game.standalone == null) game.standalone = destination.id
  ensureBattleStats(game)
  return game
}

// Campaign Maul keeps every party seat on the home side while the captain owns
// the opposing side from a reserved seat outside the party.
export function reconcileCampaignMaul(party, game, { clearAllOrders = false } = {}) {
  if (!isMaulMatch(game)) return new Map()
  if (game.battleStats) ensureBattlePlayers(game, party.members.map(member => member.seat))
  const m = game.maul
  const members = party.members.slice().sort((a, b) => a.seat - b.seat)
  const seats = new Set(members.map(member => member.seat))
  m.captain ??= {}
  m.captain.enabled = true
  m.captain.side = 1
  m.sides[0].controller = 'human'
  m.sides[1].controller = 'captain'
  m.seatSides ??= {}
  let captainSeat = m.sides[1].seat
  if (!Number.isInteger(captainSeat) || seats.has(captainSeat)) {
    const used = new Set([
      ...seats, ...(m.sides[0].seats ?? []), ...(m.sides[1].seats ?? []),
      ...(game.party ?? []).map(h => h.player), ...(m.rival.party ?? []).map(h => h.player),
    ])
    const next = Math.max(1, ...used) + 1
    const rivalActor = m.rival.party.find(h => h.player === captainSeat) ?? m.rival.party[0]
    if (rivalActor) rivalActor.player = next
    delete m.seatSides[String(captainSeat)]
    captainSeat = next
    m.sides[1].seat = next
  }
  m.sides[0].seats = [...seats].sort((a, b) => a - b)
  m.sides[1].seats = [captainSeat]
  m.seatSides = {}
  for (const seat of seats) m.seatSides[String(seat)] = 0
  m.seatSides[String(captainSeat)] = 1
  game.party = (game.party ?? []).filter(h => seats.has(h.player))
  m.rival.party = (m.rival.party ?? []).filter(h => h.player === captainSeat)
  const choices = availableCharacters(game)
  const builder = choices[0] ?? -1
  const replacements = new Map()
  for (const member of members) {
    let actor = game.party.find(h => h.player === member.seat)
    if (!actor || actor.type !== builder) {
      act(game, { kind: 'deploy', type: builder }, undefined, member.seat)
      actor = game.party.find(h => h.player === member.seat)
    }
    const result = legalRoleForPreference(member.rolePreference, choices, new Set())
    replacements.set(member.seat, result.replacement)
  }
  if (clearAllOrders) {
    for (const h of game.party) clearOrders(h)
    for (const side of [0, 1]) {
      const state = m.sides[side]
      const board = side === 0 ? game : m.rival
      for (const entry of state.orders ?? []) board.gold += entry.cost
      state.orders = []
      state.requestIds = []
    }
  }
  return replacements
}

function deployCampaignParty(party, game) {
  if (isMaulMatch(game)) return reconcileCampaignMaul(party, game)
  const choices = availableCharacters(game)
  const usedHeroes = new Set()
  const replacements = new Map()
  for (const member of party.members.slice().sort((a, b) => a.seat - b.seat)) {
    const result = legalRoleForPreference(member.rolePreference, choices, usedHeroes)
    let type = result.type
    let replacement = result.replacement
    if (type == null) {
      replacements.set(member.seat, replacement)
      continue
    }
    let error = act(game, { kind: 'deploy', type }, undefined, member.seat)
    if (error) {
      const fallback = legalRoleForPreference(null, choices, usedHeroes)
      if (fallback.type == null || fallback.type === type) {
        replacements.set(member.seat, replacement)
        continue
      }
      type = fallback.type
      replacement = member.rolePreference
        ? { preference: member.rolePreference, reason: 'unavailable', actual: rolePreferenceForType(type) }
        : null
      error = act(game, { kind: 'deploy', type }, undefined, member.seat)
    }
    replacements.set(member.seat, replacement)
    if (!error && isHeroChoice(type)) usedHeroes.add(type)
  }
  return replacements
}

function preparationParty(run) {
  return { ...run.party, members: structuredClone(run.party.members) }
}

export function prepareCampaignAttempt(run, destination, { seed, difficulty, id }) {
  const game = campaignBoardFor(destination, seed, difficulty)
  ensureBattleStats(game)
  ensureBattlePlayers(game, run.party.members.map(member => member.seat))
  const party = preparationParty(run)
  const tempRun = { ...run, party, game }
  applyCampaignToBoard(tempRun, game)
  const replacements = deployCampaignParty(party, game)
  saveCheckpoint(game)
  const snapshot = snapshotState(game)
  // Prove the prepared board restores before touching the live run.
  const check = campaignBoardFor(destination, seed, difficulty)
  if (!restoreState(check, { game: snapshot.game, checkpoint: snapshot.checkpoint }))
    throw new Error('Could not prepare destination')
  const attempt = normalizeAttempt({
    version: 1, id, destination: destination.id, variant: destination.variant, mode: destination.mode,
    seed, difficulty, status: 'briefing', outcome: null, objectives: [], counters: {}, committed: false,
  })
  updateAttemptProgress(attempt, game)
  return { attempt, game, replacements }
}

function computeReplacement(member, actor, choices) {
  const preference = member.rolePreference ?? null
  if (!preference) return null
  const preferred = roleTypeForPreference(preference)
  if (preferred != null && preferred === actor.type) return null
  const result = legalRoleForPreference(preference, choices, new Set())
  return {
    preference,
    reason: result.replacement?.reason ?? 'unavailable',
    actual: rolePreferenceForType(actor.type),
  }
}

// Restore the live seats onto a saved board. New members and bots are
// deployed with legal fallbacks; departed seats lose actors and queued work,
// while standing towers and parked board state stay intact.
export function reconcileCampaignBoard(run, game, { clearAllOrders = false } = {}) {
  if (isMaulMatch(game)) return reconcileCampaignMaul(run.party, game, { clearAllOrders })
  if (game.battleStats) ensureBattlePlayers(game, run.party.members.map(member => member.seat))
  const live = new Map(run.party.members.map(member => [member.seat, member]))
  for (const actor of [...(game.party ?? [])]) {
    if (live.has(actor.player)) continue
    depart(game, actor.player)
  }
  if (Array.isArray(game.blueprintJobs))
    game.blueprintJobs = game.blueprintJobs.filter(job => live.has(job?.player))
  if (game.towerMove && !live.has(game.towerMove.player)) game.towerMove = null
  const choices = availableCharacters(game)
  const usedHeroes = new Set()
  const replacements = new Map()
  for (const member of run.party.members.slice().sort((a, b) => a.seat - b.seat)) {
    let actor = game.party.find(h => h.player === member.seat)
    const legal = !!actor && choices.includes(actor.type) &&
      !(isHeroChoice(actor.type) && usedHeroes.has(actor.type))
    if (!legal) {
      if (actor) {
        if (!actor.respawn) act(game, { kind: 'redeploy' }, undefined, member.seat)
        else depart(game, member.seat)
        actor = game.party.find(h => h.player === member.seat)
      }
      const result = legalRoleForPreference(member.rolePreference, choices, usedHeroes)
      let type = result.type
      let replacement = result.replacement
      let error = type == null ? 'Unavailable' : act(game, { kind: 'deploy', type }, undefined, member.seat)
      if (error) {
        const fallback = legalRoleForPreference(null, choices, usedHeroes)
        if (fallback.type != null && fallback.type !== type) {
          type = fallback.type
          replacement = member.rolePreference
            ? { preference: member.rolePreference, reason: 'unavailable', actual: rolePreferenceForType(type) }
            : null
          error = act(game, { kind: 'deploy', type }, undefined, member.seat)
        }
      }
      actor = game.party.find(h => h.player === member.seat)
      replacements.set(member.seat, error ? replacement : replacement)
    } else {
      replacements.set(member.seat, computeReplacement(member, actor, choices))
    }
    actor = game.party.find(h => h.player === member.seat)
    if (actor && isHeroChoice(actor.type)) usedHeroes.add(actor.type)
  }
  if (clearAllOrders) {
    for (const h of game.party ?? []) clearOrders(h)
    if (Array.isArray(game.blueprintJobs)) game.blueprintJobs = []
    game.towerMove = null
  }
  return replacements
}

export function clearCampaignTransient(game) {
  if (!game) return
  for (const h of game.party ?? []) {
    delete h.blueprintMove
    if (h?.type !== 'ranger') continue
    h.trigger = false
    h.triggerSource = null
    h.fireQueued = false
    h.semiHeld = false
    delete h.triggerUntil
    h.input = null
  }
  if (Array.isArray(game.pings)) game.pings = []
}

// Converted connected boards keep their original coordinates, routes, orders
// and checkpoint. Only the lightweight carrier differs from an isolated board.
export function restoreCompatibilitySnapshot(snapshot, difficulty) {
  const saved = snapshot?.game
  if (!isPlainRecord(saved)) throw new Error('Legacy attempt has no board')
  const resolved = resolveMode(saved.mode, saved.area, saved.world)
  if (!resolved) throw new Error('Unknown legacy mode')
  const game = fresh(resolved.mode, 1, undefined, difficulty, resolved.area, resolved.world,
    saved.blueprint === true ? { blueprint: true } : {})
  if (!restoreState(game, { game: saved, checkpoint: snapshot.checkpoint ?? null }))
    throw new Error('Could not restore attempt')
  game.difficulty = difficulty
  ensureBattleStats(game)
  const seats = (game.party ?? []).map(h => h.player).filter(seat => Number.isInteger(seat) && seat > 0)
  ensureBattlePlayers(game, seats)
  return game
}

export function restoreCampaignSnapshot(destination, snapshot, difficulty, { compatibility = null } = {}) {
  if (compatibility === 'legacy') return restoreCompatibilitySnapshot(snapshot, difficulty)
  const legacy = snapshot?.game?.mode === 'endless' &&
    (destination.id === 'ravine' || destination.id === 'mosswood-pass')
  const game = campaignBoardFor(destination, snapshot.seed, difficulty, { legacy })
  if (!restoreState(game, { game: snapshot.game, checkpoint: snapshot.checkpoint ?? null }))
    throw new Error('Could not restore attempt')
  game.difficulty = difficulty
  ensureBattleStats(game)
  return game
}

export function validateParkedAttempt(attempt) {
  const destination = findCampaignDestination(attempt.destination, attempt.variant)
  if (!destination) throw new Error('Unknown destination in parked attempt')
  const legacy = attempt.game?.mode === 'endless' &&
    (destination.id === 'ravine' || destination.id === 'mosswood-pass')
  const compatibility = attempt.compatibility === 'legacy' ? 'legacy' : null
  if (!compatibility && destination.mode !== attempt.mode && !legacy)
    throw new Error('Parked attempt mode does not match destination')
  const snap = attempt.game
  const saved = snap && isPlainRecord(snap) ? snap : null
  if (!saved) throw new Error('Parked attempt has no board snapshot')
  const checkpoint = attempt.checkpoint && isPlainRecord(attempt.checkpoint) ? attempt.checkpoint : null
  restoreCampaignSnapshot(destination, {
    seed: attempt.seed,
    game: saved,
    checkpoint,
  }, attempt.difficulty, { compatibility })
  return destination
}

export function fixtureKind(attempt) {
  const destination = findCampaignDestination(attempt?.destination, attempt?.variant)
  return destination?.fixture ?? null
}

function wavesTarget(game) {
  const list = waves(game)
  return Array.isArray(list) ? list.length : 0
}

export function campaignOutcome(attempt, game) {
  if (!game) return null
  const destination = attempt ? findCampaignDestination(attempt.destination, attempt.variant) : null
  if (destination?.practice) {
    if (game.phase === 'lost') return { result: 'defeat', reason: 'keep' }
    // Finite practice boards (Rook and forest finales) stop ticking on clear.
    if (game.cleared) return { result: 'ended', reason: 'session' }
    if (game.camp && game.camp.winner != null) {
      return game.camp.winner === 0
        ? { result: 'ended', reason: 'session' }
        : { result: 'defeat', reason: 'tickets' }
    }
    return null
  }
  if (game.maul?.result) {
    const winner = game.maul.result.winner
    return {
      result: winner === 0 ? 'victory' : winner == null ? 'draw' : 'defeat',
      reason: game.maul.result.reason ?? 'cutoff',
    }
  }
  if (game.camp && (game.camp.winner != null || game.phase === 'lost')) {
    return {
      result: game.camp.winner === 0 ? 'victory' : 'defeat',
      reason: 'tickets',
    }
  }
  if (game.phase === 'lost') {
    const reason = game.light?.flagsLost ? 'flagsLost'
      : destination?.objectiveKind === 'boss' ? 'rook'
        : destination?.objectiveKind === 'nexus' || game.area === 'ruins' ? 'nexus' : 'keep'
    return { result: 'defeat', reason }
  }
  if (game.cleared === true) {
    const reason = destination?.board === 'forest'
      ? (destination?.objectiveKind === 'rounds' ? 'rounds' : 'secured')
      : destination?.objectiveKind === 'waves' ? 'waves'
        : destination?.objectiveKind === 'nexus' ? 'nexus'
          : destination?.objectiveKind === 'boss' ? 'rook'
            : destination?.objectiveKind === 'tickets' ? 'tickets'
              : fixtureKind(attempt) === 'ravine' || fixtureKind(attempt) === 'forest' ? 'waves' : 'objective'
    return { result: 'victory', reason }
  }
  // Early slice saves finished by clearing the last generated wave in place.
  const kind = fixtureKind(attempt)
  if ((kind === 'ravine' || kind === 'forest') && game.mode === 'endless' &&
      wavesTarget(game) > 0 && (game.wave ?? 0) >= wavesTarget(game))
    return { result: 'victory', reason: 'waves' }
  return null
}

function highestWave(game) {
  return Number.isInteger(game?.wave) ? Math.max(0, game.wave) : 0
}

export function updateAttemptProgress(attempt, game) {
  if (!attempt || !game) return
  const destination = findCampaignDestination(attempt.destination, attempt.variant)
  const objectiveKind = destination?.objectiveKind ?? (fixtureKind(attempt) === 'maul' || game.maul ? 'lives'
    : fixtureKind(attempt) === 'ravine' || fixtureKind(attempt) === 'forest' ? 'waves'
      : fixtureKind(attempt) === 'camp' ? 'tickets' : null)
  const stats = battleStatsSnapshot(game.battleStats)
  if (objectiveKind === 'lives') {
    const result = game.maul?.result ?? null
    const target = Math.max(1, rules.wave.maul?.lives ?? 10)
    const remaining = Number.isFinite(game.maul?.rival?.hp) ? Math.max(0, game.maul.rival.hp) : target
    const progress = Math.min(target, Math.max(0, target - remaining))
    attempt.objectives = [{
      id: 'duel', kind: 'lives', target, progress,
      done: result?.winner === 0,
    }]
  } else if (objectiveKind === 'tickets') {
    const tickets = Array.isArray(game.camp?.tickets) ? game.camp.tickets.slice() : []
    attempt.objectives = [{
      id: 'tickets', kind: 'tickets', target: ticketStart,
      progress: Number.isFinite(tickets[1]) ? Math.max(0, Math.round(ticketStart - tickets[1])) : 0,
      done: game.camp?.winner === 0,
    }]
  } else if (objectiveKind === 'nexus') {
    const done = game.cleared === true
    attempt.objectives = [{ id: 'nexus', kind: 'nexus', target: 1, progress: done ? 1 : 0, done }]
  } else if (objectiveKind === 'boss') {
    const done = game.cleared === true || game.rook?.defeated === true
    const phase = Number.isInteger(game.rook?.phase) ? Math.max(0, Math.min(2, game.rook.phase)) : 0
    attempt.objectives = [{
      id: 'rook', kind: 'boss', target: 3, progress: done ? 3 : phase, done,
    }]
  } else if (objectiveKind === 'rounds') {
    const target = Math.max(1, game.gatheringStorm?.tuning?.rounds?.length ??
      rules.wave.gatheringStorm?.rounds?.length ?? 0)
    const done = game.cleared === true || game.gatheringStorm?.secured === true
    const progress = done ? target : Math.max(0, Math.min(target, game.gatheringStorm?.roundCleared ?? 0))
    attempt.objectives = [{ id: 'rounds', kind: 'rounds', target, progress, done }]
  } else if (objectiveKind === 'survival') {
    attempt.objectives = [{
      id: 'survive', kind: 'survival', target: 0,
      progress: highestWave(game), seconds: Math.floor(stats.activeTicks / 20), done: false,
    }]
  } else if (objectiveKind === 'practice') {
    attempt.objectives = [{
      id: 'practice', kind: 'practice', target: 0, progress: 0,
      seconds: Math.floor(stats.activeTicks / 20), done: false,
    }]
  } else if (objectiveKind === 'waves') {
    const target = Math.max(1, wavesTarget(game))
    const progress = game.cleared === true
      ? target : Math.min(target, Math.max(0, game.wave ?? 0))
    attempt.objectives = [{
      id: 'hold', kind: 'waves', target, progress,
      done: progress >= target || game.cleared === true,
    }]
  } else if (!Array.isArray(attempt.objectives)) {
    attempt.objectives = []
  }
  const towersBySeat = new Map()
  for (const tower of Array.isArray(game.towers) ? game.towers : [])
    if (Number.isInteger(tower?.owner) && tower.owner > 0)
      towersBySeat.set(tower.owner, (towersBySeat.get(tower.owner) ?? 0) + 1)
  const players = stats.players.map(row => ({
    ...row,
    towers: towersBySeat.get(row.seat) ?? 0,
  }))
  const counters = {
    ticks: Number.isInteger(game.tick) ? game.tick : 0,
    activeTicks: stats.activeTicks,
    wave: Number.isInteger(game.wave) ? game.wave : 0,
    highestWave: highestWave(game),
    survivalTicks: stats.activeTicks,
    hearts: Number.isFinite(game.hp) ? game.hp : 0,
    towers: Array.isArray(game.towers) ? game.towers.length : 0,
    team: stats.team,
    players,
  }
  if (destination?.practice) counters.practice = true
  if (Array.isArray(game.camp?.tickets)) counters.tickets = game.camp.tickets.slice()
  if (Array.isArray(game.camp?.captures)) counters.captures = game.camp.captures.slice()
  if (Array.isArray(game.camp?.eliminations)) counters.eliminations = game.camp.eliminations.slice()
  if (game.maul) {
    counters.enemyLives = game.maul.rival?.hp ?? null
    counters.lives = game.hp
    counters.orders = game.maul.sides?.[0]?.orders?.length ?? 0
    counters.launches = game.maul.sides?.[0]?.launches?.length ?? 0
  }
  if (game.maul?.result) counters.result = { ...game.maul.result }
  attempt.counters = counters
}

function currentBests(attempt, game) {
  if (!game) return null
  const destination = findCampaignDestination(attempt.destination, attempt.variant)
  const stats = battleStatsSnapshot(game.battleStats)
  if (destination?.practice) {
    if (destination.survival) {
      return {
        highestWave: highestWave(game),
        survivalTicks: stats.activeTicks,
        kills: stats.team.kills,
        damage: stats.team.damage,
      }
    }
    return { kills: stats.team.kills, damage: stats.team.damage }
  }
  const bests = {
    activeTicks: stats.activeTicks,
    lives: Number.isFinite(game.hp) ? game.hp : 0,
  }
  if (attempt.mode === 'maul') {
    bests.sends = stats.team.sends
    bests.income = stats.team.income
    bests.livesTaken = stats.team.livesTaken
    bests.defended = stats.team.defended
  } else if (attempt.mode === 'camp') {
    bests.kills = stats.team.kills
    bests.damage = stats.team.damage
    bests.tickets = Array.isArray(game.camp?.tickets)
      ? Math.max(0, ticketStart - game.camp.tickets[1]) : 0
    bests.captures = Array.isArray(game.camp?.captures) ? game.camp.captures[0] : 0
    bests.eliminations = Array.isArray(game.camp?.eliminations) ? game.camp.eliminations[0] : 0
  } else {
    bests.kills = stats.team.kills
    bests.damage = stats.team.damage
    bests.towers = Array.isArray(game.towers) ? game.towers.length : 0
  }
  return bests
}

function mergeBests(existing, current) {
  if (!current) return isPlainRecord(existing) ? { ...existing } : null
  const merged = {}
  for (const [key, value] of Object.entries(current)) {
    if (!Number.isFinite(value)) continue
    const previous = existing?.[key]
    merged[key] = Number.isFinite(previous)
      ? (key === 'activeTicks' ? Math.min(previous, value) : Math.max(previous, value))
      : value
  }
  if (isPlainRecord(existing))
    for (const [key, value] of Object.entries(existing))
      if (merged[key] === undefined && Number.isFinite(value)) merged[key] = value
  return merged
}

export function commitCampaignPractice(run, attempt, outcome, now = Date.now(), { game = null } = {}) {
  if (!attempt || attempt.committed) return false
  const destination = findCampaignDestination(attempt.destination, attempt.variant)
  if (!destination?.practice) return false
  attempt.committed = true
  const campaign = run.party.campaign
  const key = recordKey(attempt.destination, attempt.variant, attempt.difficulty)
  const existing = isPlainRecord(campaign.records[key]) ? campaign.records[key] : null
  const bests = mergeBests(existing?.bests, currentBests(attempt, game))
  const updated = {
    ...(existing ?? {}),
    destination: attempt.destination,
    variant: attempt.variant,
    difficulty: attempt.difficulty,
    wins: Number.isInteger(existing?.wins) && existing.wins >= 0 ? existing.wins : 0,
    lastPlayedAt: now,
    ...(bests && Object.keys(bests).length ? { bests } : {}),
  }
  campaign.records[key] = updated
  attempt.rewards = {
    unlocked: [],
    record: {
      key, destination: attempt.destination, variant: attempt.variant,
      difficulty: attempt.difficulty, wins: updated.wins,
      ...(updated.bests ? { bests: { ...updated.bests } } : {}),
    },
  }
  return true
}

export function commitCampaignVictory(run, attempt, outcome, now = Date.now(), { game = null } = {}) {
  if (!attempt || attempt.committed) return false
  const destination = findCampaignDestination(attempt.destination, attempt.variant)
  // Practice and survival boards never produce campaign victories or records here.
  if (destination?.practice || outcome?.result !== 'victory' ||
      (attempt.destination === 'timberwatch' && outcome.reason !== 'tickets')) {
    attempt.rewards = { unlocked: [], record: null }
    return false
  }
  attempt.committed = true
  const campaign = run.party.campaign
  const key = recordKey(attempt.destination, attempt.variant, attempt.difficulty)
  const existing = isPlainRecord(campaign.records[key]) ? campaign.records[key] : null
  const firstDestinationWin = !campaignHasVictory(campaign, attempt.destination)
  const previousWins = Number.isInteger(existing?.wins) && existing.wins >= 0 ? existing.wins : 0
  const wins = previousWins + 1
  const bests = mergeBests(existing?.bests, currentBests(attempt, game))
  const updated = {
    ...(existing ?? {}),
    destination: attempt.destination,
    variant: attempt.variant,
    difficulty: attempt.difficulty,
    wins,
    lastWinAt: now,
    ...(Number.isFinite(existing?.firstWinAt) ? {} : { firstWinAt: now }),
  }
  if (bests && Object.keys(bests).length) updated.bests = bests
  campaign.records[key] = updated
  const unlocked = firstDestinationWin ? unlockCampaignVictory(campaign, attempt.destination) : []
  const reveal = recordCampaignReveal(campaign, attempt.destination, now, { first: firstDestinationWin })
  attempt.rewards = {
    unlocked,
    record: {
      key, destination: attempt.destination, variant: attempt.variant,
      difficulty: attempt.difficulty, wins,
      ...(updated.bests ? { bests: { ...updated.bests } } : {}),
    },
    ...(reveal ? { reveal } : {}),
  }
  return true
}

export function packAttemptSnapshot(attempt, game, { status, outcome = null } = {}) {
  const snapshot = snapshotState(game)
  const checkpoint = snapshot.checkpoint ?? structuredClone(snapshot.game)
  if (status) attempt.status = status
  attempt.outcome = outcome ? { ...outcome } : null
  updateAttemptProgress(attempt, game)
  return {
    ...normalizeAttempt({
      ...attempt,
      game: snapshot.game,
      checkpoint,
    }, { key: attemptKey(attempt.destination, attempt.variant), requireSnapshot: true }),
  }
}
