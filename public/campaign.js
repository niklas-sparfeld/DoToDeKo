// Shared campaign encounter definitions, attempt records and small client/
// server selectors. Phase 2 keeps the playable destinations as development
// fixtures until phase 3 replaces them with the real slice boards and route.
import { rules } from './config.js'

export const CAMPAIGN_STAGE_VALUES = Object.freeze(['map', 'briefing', 'active', 'result'])
export const ATTEMPT_VERSION = 1
export const ATTEMPT_STATUS_VALUES = Object.freeze([
  'briefing', 'active', 'result', 'suspended', 'defeated',
])
export const ATTEMPT_OUTCOME_VALUES = Object.freeze(['victory', 'defeat', 'draw'])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clone = value => structuredClone(value)
const cleanToken = (value, max = 64) => typeof value === 'string' &&
  /^[a-z0-9][a-z0-9-]*$/.test(value) && value.length <= max ? value : null
const cleanId = value => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= 128 && /^[A-Za-z0-9_.:-]+$/.test(value) ? value : null

// Development fixtures for phases 1–2. `timberwatch` stays locked until its
// explicit unlock record exists so lock validation can be exercised without a
// public shortcut; phase 3 replaces this catalog with the real slice rows.
export const CAMPAIGN_DESTINATIONS = Object.freeze([
  Object.freeze({
    id: 'ravine', variant: 'standard', mode: 'endless', fixture: 'ravine',
    titleKey: 'party.destination.ravine', objectiveKey: 'party.objective.ravine',
    aliases: Object.freeze([]), locked: false,
  }),
  Object.freeze({
    id: 'mosswood-pass', variant: 'standard', mode: 'endless', fixture: 'forest',
    titleKey: 'party.destination.mosswood-pass', objectiveKey: 'party.objective.mosswood-pass',
    aliases: Object.freeze(['forest']), locked: false,
  }),
  Object.freeze({
    id: 'timberwatch', variant: 'standard', mode: 'camp', fixture: 'camp',
    titleKey: 'party.destination.timberwatch', objectiveKey: 'party.objective.timberwatch',
    aliases: Object.freeze(['camp']), locked: true,
  }),
])

export function attemptKey(destination, variant = 'standard') {
  return destination + ':' + variant
}

export function recordKey(destination, variant = 'standard', difficulty = 'normal') {
  return destination + ':' + variant + ':' + difficulty
}

export function findCampaignDestination(value, variant = 'standard') {
  const token = cleanToken(value)
  if (!token) return null
  const wantedVariant = variant == null || variant === '' ? 'standard' : cleanToken(variant)
  if (!wantedVariant) return null
  for (const destination of CAMPAIGN_DESTINATIONS) {
    if (destination.variant !== wantedVariant) continue
    if (destination.id === token || destination.aliases.includes(token)) return destination
  }
  return null
}

export function destinationUnlocked(destination, campaign) {
  if (!destination) return false
  if (!destination.locked) return true
  const unlocked = Array.isArray(campaign?.unlocked) ? campaign.unlocked : []
  return unlocked.includes(destination.id)
}

export function normalizeAttempt(raw, { key = null, requireSnapshot = false } = {}) {
  if (!isRecord(raw)) throw new Error('Invalid campaign attempt')
  if (raw.version !== ATTEMPT_VERSION) throw new Error('Unsupported campaign attempt version')
  const id = cleanId(raw.id)
  if (!id) throw new Error('Invalid campaign attempt id')
  const destination = cleanToken(raw.destination)
  const variant = raw.variant == null ? 'standard' : cleanToken(raw.variant)
  if (!destination || !variant) throw new Error('Invalid campaign attempt destination')
  if (key != null && key !== attemptKey(destination, variant))
    throw new Error('Campaign attempt key does not match its destination')
  const mode = cleanToken(raw.mode)
  if (!mode) throw new Error('Invalid campaign attempt mode')
  if (!Number.isInteger(raw.seed) || raw.seed < 0 || raw.seed > 0xffffffff)
    throw new Error('Invalid campaign attempt seed')
  if (typeof raw.difficulty !== 'string' || !Object.hasOwn(rules.wave?.difficulties ?? {}, raw.difficulty))
    throw new Error('Unknown campaign attempt difficulty')
  if (!ATTEMPT_STATUS_VALUES.includes(raw.status)) throw new Error('Invalid campaign attempt status')
  let outcome = null
  if (raw.outcome != null) {
    if (!isRecord(raw.outcome) || !ATTEMPT_OUTCOME_VALUES.includes(raw.outcome.result))
      throw new Error('Invalid campaign attempt outcome')
    outcome = {
      result: raw.outcome.result,
      ...(typeof raw.outcome.reason === 'string' && raw.outcome.reason.length <= 64
        ? { reason: raw.outcome.reason } : {}),
    }
  }
  if (raw.objectives !== undefined && !Array.isArray(raw.objectives))
    throw new Error('Invalid campaign attempt objectives')
  const objectives = raw.objectives === undefined ? [] : clone(raw.objectives)
  if (!objectives.every(isRecord)) throw new Error('Invalid campaign attempt objectives')
  if (raw.counters !== undefined && !isRecord(raw.counters))
    throw new Error('Invalid campaign attempt counters')
  const counters = raw.counters === undefined ? {} : clone(raw.counters)
  if (raw.committed !== undefined && typeof raw.committed !== 'boolean')
    throw new Error('Invalid campaign attempt commit flag')
  const game = raw.game == null ? null : (() => {
    if (!isRecord(raw.game)) throw new Error('Invalid campaign attempt board')
    return clone(raw.game)
  })()
  if (requireSnapshot && !game) throw new Error('Campaign attempt has no board snapshot')
  const checkpoint = raw.checkpoint == null ? null : (() => {
    if (!isRecord(raw.checkpoint)) throw new Error('Invalid campaign attempt checkpoint')
    return clone(raw.checkpoint)
  })()
  return {
    version: ATTEMPT_VERSION,
    id,
    destination,
    variant,
    mode,
    seed: raw.seed,
    difficulty: raw.difficulty,
    status: raw.status,
    outcome,
    objectives,
    counters,
    committed: raw.committed === true,
    game,
    checkpoint,
  }
}

// Wire summaries deliberately omit board and checkpoint snapshots.
export function attemptSummary(raw) {
  if (!isRecord(raw)) return null
  return {
    version: ATTEMPT_VERSION,
    id: raw.id,
    destination: raw.destination,
    variant: raw.variant,
    mode: raw.mode,
    seed: raw.seed,
    difficulty: raw.difficulty,
    status: raw.status,
    outcome: raw.outcome == null ? null : { ...raw.outcome },
    objectives: clone(raw.objectives ?? []),
    counters: clone(raw.counters ?? {}),
    committed: raw.committed === true,
    hasSnapshot: isRecord(raw.game),
    hasCheckpoint: isRecord(raw.checkpoint),
  }
}
