// Shared campaign destination definitions, attempt records and small client/
// server selectors for the isolated slice map.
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

const frozenBriefing = (goalKey, noveltyKey, steps) => Object.freeze({
  goalKey,
  noveltyKey,
  steps: Object.freeze(steps.map(step => Object.freeze({
    textKey: step.textKey,
    controls: Object.freeze(step.controls ?? []),
    model: step.model,
    icon: step.icon,
  }))),
})

// Playable campaign slice. Ravine and Mosswood Pass are independent local
// Journey sectors; Old Foundry is the explicit end of the slice. Maul War is
// the optional duel gated on a Timberwatch ticket-battle victory.
export const CAMPAIGN_DESTINATIONS = Object.freeze([
  Object.freeze({
    id: 'ravine', variant: 'standard', mode: 'journey', fixture: 'ravine',
    titleKey: 'party.destination.ravine', objectiveKey: 'party.objective.ravine',
    mechanicKey: 'party.mechanic.ravine',
    aliases: Object.freeze([]), unlock: null, unlocks: Object.freeze(['mosswood-pass']),
    unavailable: null,
    briefing: frozenBriefing('party.objective.ravine', 'party.briefing.ravine.novelty', [
      { textKey: 'party.briefing.ravine.steps.ruin', controls: ['lmb'], model: 'ruin', icon: 'gold' },
      { textKey: 'content.progression.ravine.hint', controls: ['lmb'], model: 'watchtower', icon: 'deck' },
      { textKey: 'party.briefing.ravine.steps.team', controls: ['tab', 'g'], model: 'party', icon: 'crew' },
    ]),
  }),
  Object.freeze({
    id: 'mosswood-pass', variant: 'standard', mode: 'journey', fixture: 'forest',
    titleKey: 'party.destination.mosswood-pass', objectiveKey: 'party.objective.mosswood-pass',
    mechanicKey: 'party.mechanic.mosswood-pass',
    aliases: Object.freeze(['forest', 'mosswood']), unlock: 'ravine', unlocks: Object.freeze([]),
    unavailable: null,
    briefing: frozenBriefing('party.objective.mosswood-pass', 'party.briefing.mosswood-pass.novelty', [
      { textKey: 'party.briefing.mosswood-pass.steps.ruin', controls: ['lmb'], model: 'ruin', icon: 'gold' },
      { textKey: 'content.progression.mosswood-pass.hint', controls: ['lmb'], model: 'spire', icon: 'solid' },
      { textKey: 'party.briefing.mosswood-pass.steps.defend', controls: ['lmb'], model: 'ember', icon: 'rune' },
    ]),
  }),
  Object.freeze({
    id: 'old-foundry', variant: 'standard', mode: 'journey', fixture: null,
    titleKey: 'party.destination.old-foundry', objectiveKey: 'party.objective.old-foundry',
    mechanicKey: 'party.mechanic.old-foundry',
    aliases: Object.freeze(['foundry']), unlock: 'mosswood-pass', unlocks: Object.freeze([]),
    unavailable: 'sliceEnd', briefing: null,
  }),
  Object.freeze({
    id: 'maul', variant: 'standard', mode: 'maul', fixture: 'maul',
    titleKey: 'party.destination.maul', objectiveKey: 'party.objective.maul',
    mechanicKey: 'party.mechanic.maul',
    aliases: Object.freeze(['maul-war']), unlock: 'timberwatch', unlocks: Object.freeze([]),
    unavailable: null,
    briefing: frozenBriefing('party.objective.maul', 'party.briefing.maul.novelty', [
      { textKey: 'party.briefing.maul.steps.economy', controls: ['lmb'], model: 'gold', icon: 'gold' },
      { textKey: 'lobby.maulHint', controls: ['lmb'], model: 'orders', icon: 'crew' },
      { textKey: 'party.briefing.maul.steps.captain', controls: ['lmb'], model: 'keep', icon: 'shield' },
    ]),
  }),
])

export function campaignBriefingFor(destinationId) {
  const destination = findCampaignDestination(destinationId)
  return destination?.briefing ?? null
}

const VICTORY_UNLOCKS = Object.freeze({
  ravine: Object.freeze(['mosswood-pass']),
  timberwatch: Object.freeze(['maul']),
})

export function campaignHasVictory(campaign, destinationId) {
  const records = campaign?.records
  if (!isRecord(records)) return false
  for (const [key, record] of Object.entries(records)) {
    if (!isRecord(record) || !(Number.isInteger(record.wins) && record.wins > 0)) continue
    if (record.destination === destinationId && key.startsWith(destinationId + ':')) return true
  }
  return false
}

export function campaignUnlocksFor(destinationId) {
  return VICTORY_UNLOCKS[destinationId] ?? []
}

export function unlockCampaignVictory(campaign, destinationId) {
  const added = []
  campaign.unlocked = Array.isArray(campaign.unlocked) ? campaign.unlocked : []
  for (const id of campaignUnlocksFor(destinationId)) {
    if (!campaign.unlocked.includes(id)) {
      campaign.unlocked.push(id)
      added.push(id)
    }
  }
  return added
}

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
  if (!destination || destination.unavailable) return false
  return !destination.unlock || campaignHasVictory(campaign, destination.unlock)
}

export function campaignLockReason(destination, campaign) {
  if (!destination) return 'unknown'
  if (destinationUnlocked(destination, campaign)) return null
  if (destination.unavailable) return destination.unavailable
  if (destination.unlock === 'ravine') return 'ravineVictory'
  if (destination.unlock === 'timberwatch') return 'timberwatchVictory'
  return 'locked'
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
  let rewards = null
  if (raw.rewards != null) {
    if (!isRecord(raw.rewards) || !Array.isArray(raw.rewards.unlocked) ||
        !raw.rewards.unlocked.every(id => typeof id === 'string' && id.length > 0 && id.length <= 64) ||
        (raw.rewards.record != null && !isRecord(raw.rewards.record)))
      throw new Error('Invalid campaign attempt rewards')
    rewards = {
      unlocked: [...new Set(raw.rewards.unlocked)],
      record: raw.rewards.record == null ? null : clone(raw.rewards.record),
    }
  }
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
    ...(raw.pendingBriefing === true ? { pendingBriefing: true } : {}),
    outcome,
    objectives,
    counters,
    rewards,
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
    rewards: raw.rewards == null ? null : clone(raw.rewards),
    committed: raw.committed === true,
    hasSnapshot: isRecord(raw.game),
    hasCheckpoint: isRecord(raw.checkpoint),
  }
}
