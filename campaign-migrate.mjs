// Format 4 -> format 5 conversion: turn every legacy standalone run and
// existing campaign record into the unified campaign envelope while preserving
// run identity, seats, character progress, route evidence and unfinished
// battlefields. Converted boards keep their original coordinates and remain
// readable through the scoped legacy compatibility flag.
import { normalizeHeroProgress, rules } from './public/config.js'
import {
  emptyCampaignRecord, normalizePartyRecord, partyRecordSerial, seatColor,
} from './public/party.js'
import {
  attemptKey, findCampaignDestination, normalizeAttempt, recordKey, unlockCampaignVictory,
} from './public/campaign.js'
import { campaignOutcome as boardOutcome, restoreCompatibilitySnapshot, updateAttemptProgress } from './campaign.mjs'
import { findWorld, legacyWorldForArea } from './public/modes.js'
import { deepWood } from './public/deep-wood.js'
import { normalizePlayerStats } from './public/stats.js'
import { DEFAULT_SKIN, normalizeSkin } from './public/skins.js'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clone = value => structuredClone(value)
const MAIN_ORDER = Object.freeze([
  'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
  'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end',
  'greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm',
])
const MAIN_DEPTHS = Object.freeze({
  ravine: 1, 'mosswood-pass': 2, 'old-foundry': 3, 'sunken-road': 4,
  timberwatch: 5, 'rime-cut': 6, halyards: 7, 'ferry-bell': 8,
  'lamp-house': 9, 'blind-end': 10,
})
// Only lands reachable before the forest road (and the forests themselves).
const BEFORE_FORESTS = Object.freeze(MAIN_ORDER.slice(0, 10))
const BRANCH_KEYS = Object.freeze({
  greatwood: 'greatwood',
  threeWatches: 'three-watches',
  forkedPath: 'forked-path',
  ironwood: 'ironwood',
  gatheringStorm: 'gathering-storm',
})
const BRANCH_KEY_BY_ID = Object.freeze(Object.fromEntries(
  Object.entries(BRANCH_KEYS).map(([key, id]) => [id, key])))
const FOREST_IDS = Object.freeze(new Set(Object.values(BRANCH_KEYS)))

const validDifficulty = value => typeof value === 'string' &&
  Object.hasOwn(rules.wave?.difficulties ?? {}, value)

function cleanId(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 48) || 'run'
}

// Format 4 can carry retired parked snapshots and gate records. Drop those
// fields before converting or validating the snapshot.
function stripLegacySaveFields(state, depth = 0) {
  if (!isRecord(state) || depth > 16) return
  for (const key of Object.keys(BRANCH_KEYS)) {
    const meta = state[key]
    if (isRecord(meta)) delete meta.parked
  }
  if (isRecord(state.gates)) state.gates = true
  if (isRecord(state.savedCamp)) stripLegacySaveFields(state.savedCamp, depth + 1)
}

function legacyAttemptId(runId, destination, suffix) {
  const variant = destination.variant && destination.variant !== 'standard'
    ? '-' + destination.variant : ''
  return ('legacy-' + cleanId(runId) + '-' + destination.id + variant + (suffix ? '-' + suffix : ''))
    .slice(0, 128)
}

function cleanSnapshot(input, destination, { stripParent = true } = {}) {
  const snapshot = clone(input)
  stripLegacySaveFields(snapshot)
  delete snapshot.run
  delete snapshot.connections
  if (destination?.id && snapshot.standalone === undefined)
    snapshot.standalone = destination.id
  if (stripParent && (snapshot.branch !== undefined ||
      (destination && FOREST_IDS.has(destination.id)))) {
    delete snapshot.savedCamp
  }
  return snapshot
}

function legacyDestination(game) {
  if (!isRecord(game)) return null
  if (game.mode === 'maul' || game.maul) return findCampaignDestination('maul')
  if (game.world === 'sprengplatz' || game.area === 'range' || game.range)
    return findCampaignDestination('sprengplatz')
  if (game.world === 'trenchworks' || game.area === 'trench' || game.trench)
    return findCampaignDestination('feldstellung')
  if (game.branch) {
    if (!FOREST_IDS.has(game.branch)) return null
    if (game.mode === 'endless')
      return findCampaignDestination('endless', game.branch)
    return findCampaignDestination(game.branch)
  }
  if (game.mode === 'endless') {
    let variant = typeof game.world === 'string' ? game.world : null
    if (!variant || !findCampaignDestination('endless', variant)) {
      variant = legacyWorldForArea(game.area)?.id ?? 'ravine'
    }
    return findCampaignDestination('endless', variant)
  }
  if (game.mode === 'camp') return findCampaignDestination('timberwatch')
  if (game.mode === 'journey') {
    if (game.gates && game.area === 'camp') return null
    if (game.camp && game.frontier === 5) return findCampaignDestination('timberwatch')
    const frontier = Number.isInteger(game.frontier) ? game.frontier : 1
    const id = Object.keys(MAIN_DEPTHS).find(key => MAIN_DEPTHS[key] === frontier)
    return id ? findCampaignDestination(id) : null
  }
  return null
}

function scanCompleted(game, add, depth = 0) {
  if (!isRecord(game) || depth > 8) return
  for (const [key, id] of Object.entries(BRANCH_KEYS)) {
    const meta = game[key]
    if (!isRecord(meta)) continue
    if (meta.completed === true || meta.secured === true) add(id)
    const parked = meta.parked
    if (isRecord(parked)) {
      if (parked.secured === true) add(id)
      const parkedGame = parked.game
      if (isRecord(parkedGame)) {
        const parkedMeta = parkedGame[key]
        if (isRecord(parkedMeta) &&
            (parkedMeta.completed === true || parkedMeta.secured === true)) add(id)
        if (isRecord(parkedGame.savedCamp)) scanCompleted(parkedGame.savedCamp, add, depth + 1)
      }
    }
  }
  if (isRecord(game.savedCamp)) scanCompleted(game.savedCamp, add, depth + 1)
}

// Completion is inferred only from progress that proves an earlier land was
// passed. Current-board wins are committed once by the board result below.
function inferCompletions(game, { currentId = null, currentVictory = false } = {}) {
  const completed = new Set()
  const add = id => {
    if (!id || (currentVictory && id === currentId)) return
    completed.add(id)
  }
  if (game.mode === 'journey') {
    scanCompleted(game, add)
    const branchIndex = deepWood.findIndex(entry => entry.id === game.branch)
    if (branchIndex >= 0) {
      for (const id of BEFORE_FORESTS) add(id)
      for (let index = 0; index < branchIndex; index++) add(deepWood[index].id)
    } else {
      const frontier = Number.isInteger(game.frontier) ? game.frontier : 1
      for (const id of BEFORE_FORESTS) {
        const depth = MAIN_DEPTHS[id] ?? findWorld(id)?.depth
        if (Number.isInteger(depth) && frontier > depth) add(id)
      }
      if (game.gates === true || isRecord(game.gates)) {
        for (const id of BEFORE_FORESTS) add(id)
      }
      if (game.camp?.winner === 0) add('timberwatch')
    }
  }
  return completed
}

function addCompletionRecord(campaign, id, difficulty) {
  const key = recordKey(id, 'standard', difficulty)
  let record = campaign.records[key]
  if (!isRecord(record)) {
    record = { destination: id, variant: 'standard', difficulty, wins: 1 }
    campaign.records[key] = record
  }
  const unlocked = unlockCampaignVictory(campaign, id)
  return { key, record, unlocked }
}

function collectMemberSeats(raw, game) {
  const names = isRecord(raw.names) ? raw.names : {}
  const skins = isRecord(raw.skins) ? raw.skins : {}
  const bots = new Set((Array.isArray(raw.bots) ? raw.bots : [])
    .filter(seat => Number.isInteger(seat) && seat > 0))
  const actors = new Map()
  for (const actor of Array.isArray(game?.party) ? game.party : []) {
    if (isRecord(actor) && Number.isInteger(actor.player) && actor.player > 0)
      actors.set(actor.player, actor)
  }
  const seats = new Set([...Object.keys(names).map(Number), ...bots.keys(), ...actors.keys()])
  const members = []
  for (const seat of [...seats].filter(seat => Number.isInteger(seat) && seat > 0).sort((a, b) => a - b)) {
    const bot = bots.has(seat)
    const store = game?.camp ?? game?.range ?? game?.trench ??
      game?.light ?? game?.greatwood?.rifle ?? null
    const saved = isRecord(store?.saved) && isRecord(store.saved[String(seat)])
      ? clone(store.saved[String(seat)]) : null
    const rawName = names[String(seat)] ?? names[seat]
    const rawSkin = skins[String(seat)] ?? skins[seat]
    members.push({
      seat,
      bot,
      name: bot ? '' : typeof rawName === 'string' ? rawName.slice(0, 48) : '',
      skin: bot ? '' : normalizeSkin(rawSkin || DEFAULT_SKIN),
      color: seatColor(seat),
      inventory: saved,
    })
  }
  return members
}

function boardStats(game) {
  const holder = {
    heroProgress: clone(isRecord(game.heroProgress) ? game.heroProgress : {}),
    party: clone(Array.isArray(game.party) ? game.party : []),
  }
  normalizeHeroProgress(holder)
  return {
    heroProgress: holder.heroProgress,
    playerStats: normalizePlayerStats(game.playerStats),
  }
}

function buildAttempt({ id, destination, snapshot, checkpoint, difficulty, status, outcome = null, committed = false }) {
  const attempt = normalizeAttempt({
    version: 1,
    id,
    destination: destination.id,
    variant: destination.variant,
    mode: destination.mode,
    seed: snapshot.seed,
    difficulty,
    status,
    compatibility: 'legacy',
    outcome,
    objectives: [],
    counters: {},
    committed,
    game: snapshot,
    checkpoint,
  })
  updateAttemptProgress(attempt, attempt.game)
  return attempt
}

function collectParkedAttempts(raw, rootGame, runId, difficulty) {
  const attempts = {}
  const visited = new Set()
  const visit = (container, depth = 0) => {
    if (!isRecord(container) || depth > 8) return
    for (const [key, id] of Object.entries(BRANCH_KEYS)) {
      const meta = container[key]
      if (!isRecord(meta) || !isRecord(meta.parked)) continue
      const parked = meta.parked
      if (!isRecord(parked.game))
        throw new Error('Parked ' + id + ' has no saved game')
      const saved = parked.game
      if (saved.branch !== undefined && saved.branch !== id)
        throw new Error('Parked ' + id + ' has the wrong branch')
      const destination = legacyDestination(saved)
      if (!destination)
        throw new Error('Parked ' + id + ' has an unknown destination')
      const checkpointInput = parked.checkpoint ?? meta.checkpoint ?? null
      if (checkpointInput != null && !isRecord(checkpointInput))
        throw new Error('Parked ' + id + ' has an invalid checkpoint')
      const finished = parked.secured === true || saved.cleared === true ||
        (pathMeta(saved, key)?.secured === true)
      const keyName = attemptKey(destination.id, destination.variant)
      if (finished || attempts[keyName]) {
        restoreCompatibilitySnapshot({
          game: cleanSnapshot(saved, destination),
          checkpoint: checkpointInput && cleanSnapshot(checkpointInput, destination),
        }, difficulty)
      } else {
        const snapshot = cleanSnapshot(saved, destination)
        const checkpoint = checkpointInput ? cleanSnapshot(checkpointInput, destination) : null
        const effectiveCheckpoint = checkpoint ?? clone(snapshot)
        attempts[keyName] = buildAttempt({
          id: legacyAttemptId(runId, destination, 'parked'),
          destination,
          snapshot,
          checkpoint: effectiveCheckpoint,
          difficulty,
          status: snapshot.phase === 'lost' ? 'defeated' : 'suspended',
        })
      }
      if (isRecord(saved.savedCamp) && !visited.has(keyName)) {
        visited.add(keyName)
        visit(saved.savedCamp, depth + 1)
      }
    }
    if (isRecord(container.savedCamp)) visit(container.savedCamp, depth + 1)
  }
  visit(rootGame)
  return attempts
}

function pathMeta(game, key) {
  const meta = game?.[key]
  return isRecord(meta) ? meta : null
}

function convertLegacyRun(raw, { now = Date.now() } = {}) {
  if (!isRecord(raw)) throw new Error('Saved run is not an object')
  if (typeof raw.id !== 'string' || !raw.id.trim()) throw new Error('Saved run has no run id')
  if (!isRecord(raw.game)) throw new Error('Saved run has no saved game')
  if (raw.checkpoint != null && !isRecord(raw.checkpoint))
    throw new Error('Saved run has an invalid checkpoint')
  const source = clone(raw.game)
  const sourceCheckpoint = raw.checkpoint == null ? null : clone(raw.checkpoint)
  const destination = legacyDestination(source)
  // A post-Rook Camp browsing board carries no active encounter. Its route
  // evidence still unlocks the forests, while its seats and progress are kept.
  if (!destination && !(source.mode === 'journey' && source.gates && source.area === 'camp'))
    throw new Error('Saved run has an unknown destination')

  const difficulty = validDifficulty(source.difficulty) ? source.difficulty
    : validDifficulty(raw.difficulty) ? raw.difficulty : 'normal'
  // Check the original before dropping the Camp board or a forest parent.
  const check = clone(source)
  stripLegacySaveFields(check)
  const checkCheckpoint = sourceCheckpoint == null ? null : clone(sourceCheckpoint)
  if (checkCheckpoint) stripLegacySaveFields(checkCheckpoint)
  restoreCompatibilitySnapshot({ game: check, checkpoint: checkCheckpoint }, difficulty)
  const snapshot = destination ? cleanSnapshot(source, destination) : null
  const checkpoint = destination
    ? (sourceCheckpoint ? cleanSnapshot(sourceCheckpoint, destination) : clone(snapshot))
    : null

  let attempt = destination ? buildAttempt({
    id: legacyAttemptId(raw.id, destination, 'current'),
    destination,
    snapshot,
    checkpoint,
    difficulty,
    status: 'active',
  }) : null
  const outcome = attempt ? boardOutcome(attempt, snapshot) : null
  const currentMainVictory = !!destination && outcome?.result === 'victory' &&
    !destination.practice && !destination.optional
  const completed = inferCompletions(source, {
    currentId: destination?.id ?? null,
    currentVictory: currentMainVictory,
  })

  const campaign = emptyCampaignRecord()
  campaign.attempts = collectParkedAttempts(raw, source, raw.id, difficulty)
  const progress = boardStats(source)
  campaign.heroProgress = progress.heroProgress
  campaign.playerStats = progress.playerStats
  for (const id of MAIN_ORDER) {
    if (completed.has(id)) addCompletionRecord(campaign, id, difficulty)
  }
  if (currentMainVictory) {
    const added = addCompletionRecord(campaign, destination.id, difficulty)
    attempt = {
      ...attempt,
      status: 'result',
      outcome,
      committed: true,
      rewards: {
        unlocked: added.unlocked,
        record: {
          key: added.key,
          destination: destination.id,
          variant: 'standard',
          difficulty,
          wins: added.record.wins,
        },
      },
    }
    updateAttemptProgress(attempt, snapshot)
  } else if (outcome) {
    attempt = {
      ...attempt,
      status: 'result',
      outcome,
      committed: false,
      rewards: { unlocked: [], record: null },
    }
    updateAttemptProgress(attempt, snapshot)
  }

  const members = collectMemberSeats(raw, source)
  const serial = Math.max(
    Number.isInteger(raw.serial) && raw.serial > 0 ? raw.serial : 0,
    ...members.map(member => member.seat),
  )
  const party = {
    version: 1,
    difficulty,
    leader: null,
    members,
    campaign,
  }
  const normalizedParty = normalizePartyRecord(party, { serial })

  let stage, active, game, savedCheckpoint, savedAttempt
  if (!destination) {
    stage = 'map'
    active = false
    game = null
    savedCheckpoint = null
    savedAttempt = null
  } else if (outcome) {
    stage = 'result'
    active = false
    game = snapshot
    savedCheckpoint = checkpoint
    savedAttempt = attempt
  } else {
    stage = 'active'
    active = true
    game = snapshot
    savedCheckpoint = checkpoint
    savedAttempt = attempt
  }
  const attemptMeta = savedAttempt
    ? (() => {
        const { game: _game, checkpoint: _checkpoint, ...meta } = savedAttempt
        return meta
      })()
    : null
  const created = Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : now
  const lastPlayed = Number.isFinite(raw.lastPlayedAt) && raw.lastPlayedAt > 0
    ? raw.lastPlayedAt : created
  const playedMs = Number.isFinite(raw.playedMs) && raw.playedMs >= 0 ? raw.playedMs : 0
  const started = typeof raw.started === 'boolean' ? raw.started
    : raw.active === true || playedMs > 0 || (game?.tick ?? 0) > 0 || (game?.wave ?? 0) > 0
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : 'Kampagne',
    createdAt: created,
    lastPlayedAt: lastPlayed,
    playedMs,
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : '',
    lastPlayedBy: typeof raw.lastPlayedBy === 'string' ? raw.lastPlayedBy : '',
    catalog: raw.catalog ?? null,
    serial: partyRecordSerial(normalizedParty, serial),
    kind: 'campaign',
    stage,
    active,
    started,
    transition: 0,
    party: normalizedParty,
    attempt: attemptMeta,
    game,
    checkpoint: savedCheckpoint,
  }
}

export function convertSavedRun(raw, options = {}) {
  if (!isRecord(raw)) throw new Error('Saved run is not an object')
  if (typeof raw.id !== 'string' || !raw.id.trim()) throw new Error('Saved run has no run id')
  if (raw.kind === 'campaign') {
    if (!['map', 'briefing', 'active', 'result'].includes(raw.stage))
      throw new Error('Campaign run has an unknown stage')
    if (!isRecord(raw.party)) throw new Error('Campaign run has no party')
    return clone(raw)
  }
  return convertLegacyRun(raw, options)
}
