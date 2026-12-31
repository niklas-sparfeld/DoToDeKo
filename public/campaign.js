// Shared campaign destination definitions, route geography, attempt records and
// small client/server selectors for the isolated campaign map.
import { rules } from './config.js'

export const CAMPAIGN_STAGE_VALUES = Object.freeze(['map', 'briefing', 'active', 'result'])
export const ATTEMPT_VERSION = 1
export const ATTEMPT_STATUS_VALUES = Object.freeze([
  'briefing', 'active', 'result', 'suspended', 'defeated',
])
export const ATTEMPT_OUTCOME_VALUES = Object.freeze(['victory', 'defeat', 'draw'])
export const CAMPAIGN_GEOGRAPHY_VERSION = 1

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

const destination = fields => Object.freeze({
  variant: 'standard',
  mode: 'journey',
  fixture: null,
  aliases: Object.freeze([]),
  unlock: null,
  unlockReason: null,
  unlocks: Object.freeze([]),
  unavailable: null,
  optional: false,
  reveal: null,
  worldId: null,
  briefing: null,
  ...fields,
  aliases: Object.freeze(fields.aliases ?? []),
  unlocks: Object.freeze(fields.unlocks ?? []),
})

// Authoritative campaign geography. Main route ids follow the live Journey
// route and the five forest branches keep their existing order. The four side
// roads from Timberwatch stay hidden until its first campaign ticket victory.
// Destinations without an isolated board remain visible but unavailable.
export const CAMPAIGN_DESTINATIONS = Object.freeze([
  destination({
    id: 'ravine', mode: 'journey', fixture: 'ravine',
    titleKey: 'party.destination.ravine', objectiveKey: 'party.objective.ravine',
    mechanicKey: 'party.mechanic.ravine',
    aliases: [], unlock: null, unlocks: ['mosswood-pass'], unavailable: null,
    briefing: frozenBriefing('party.objective.ravine', 'party.briefing.ravine.novelty', [
      { textKey: 'party.briefing.ravine.steps.ruin', controls: ['lmb'], model: 'ruin', icon: 'gold' },
      { textKey: 'content.progression.ravine.hint', controls: ['lmb'], model: 'watchtower', icon: 'deck' },
      { textKey: 'party.briefing.ravine.steps.team', controls: ['tab', 'g'], model: 'party', icon: 'crew' },
    ]),
  }),
  destination({
    id: 'mosswood-pass', mode: 'journey', fixture: 'forest',
    titleKey: 'party.destination.mosswood-pass', objectiveKey: 'party.objective.mosswood-pass',
    mechanicKey: 'party.mechanic.mosswood-pass',
    aliases: ['forest', 'mosswood'], unlock: 'ravine', unlockReason: 'ravineVictory',
    unlocks: ['old-foundry'], unavailable: null,
    briefing: frozenBriefing('party.objective.mosswood-pass', 'party.briefing.mosswood-pass.novelty', [
      { textKey: 'party.briefing.mosswood-pass.steps.ruin', controls: ['lmb'], model: 'ruin', icon: 'gold' },
      { textKey: 'content.progression.mosswood-pass.hint', controls: ['lmb'], model: 'spire', icon: 'solid' },
      { textKey: 'party.briefing.mosswood-pass.steps.defend', controls: ['lmb'], model: 'ember', icon: 'rune' },
    ]),
  }),
  destination({
    id: 'old-foundry', mode: 'journey', fixture: null,
    titleKey: 'party.destination.old-foundry', objectiveKey: 'party.objective.old-foundry',
    mechanicKey: 'party.mechanic.old-foundry',
    aliases: ['foundry'], unlock: 'mosswood-pass', unlockReason: 'mosswoodPassVictory',
    unlocks: ['sunken-road'], unavailable: 'unconverted',
  }),
  destination({
    id: 'sunken-road', mode: 'journey', fixture: null,
    titleKey: 'party.destination.sunken-road', objectiveKey: 'party.objective.sunken-road',
    mechanicKey: 'party.mechanic.sunken-road',
    aliases: [], unlock: 'old-foundry', unlockReason: 'oldFoundryVictory',
    unlocks: ['timberwatch'], unavailable: 'unconverted',
  }),
  destination({
    id: 'timberwatch', mode: 'camp', fixture: null,
    titleKey: 'party.destination.timberwatch', objectiveKey: 'party.objective.timberwatch',
    mechanicKey: 'party.mechanic.timberwatch',
    aliases: ['camp'], unlock: 'sunken-road', unlockReason: 'sunkenRoadVictory',
    unlocks: ['rime-cut', 'maul', 'endless', 'sprengplatz', 'feldstellung'],
    unavailable: 'unconverted',
  }),
  destination({
    id: 'rime-cut', mode: 'journey', fixture: null,
    titleKey: 'party.destination.rime-cut', objectiveKey: 'party.objective.rime-cut',
    mechanicKey: 'party.mechanic.rime-cut',
    aliases: ['rime'], unlock: 'timberwatch', unlockReason: 'timberwatchVictory',
    unlocks: ['halyards'], unavailable: 'unconverted',
  }),
  destination({
    id: 'halyards', mode: 'journey', fixture: null,
    titleKey: 'party.destination.halyards', objectiveKey: 'party.objective.halyards',
    mechanicKey: 'party.mechanic.halyards',
    aliases: [], unlock: 'rime-cut', unlockReason: 'rimeCutVictory',
    unlocks: ['ferry-bell'], unavailable: 'unconverted',
  }),
  destination({
    id: 'ferry-bell', mode: 'journey', fixture: null,
    titleKey: 'party.destination.ferry-bell', objectiveKey: 'party.objective.ferry-bell',
    mechanicKey: 'party.mechanic.ferry-bell',
    aliases: ['ferry'], unlock: 'halyards', unlockReason: 'halyardsVictory',
    unlocks: ['lamp-house'], unavailable: 'unconverted',
  }),
  destination({
    id: 'lamp-house', mode: 'journey', fixture: null,
    titleKey: 'party.destination.lamp-house', objectiveKey: 'party.objective.lamp-house',
    mechanicKey: 'party.mechanic.lamp-house',
    aliases: ['lamp'], unlock: 'ferry-bell', unlockReason: 'ferryBellVictory',
    unlocks: ['blind-end'], unavailable: 'unconverted',
  }),
  destination({
    id: 'blind-end', mode: 'journey', fixture: null,
    titleKey: 'party.destination.blind-end', objectiveKey: 'party.objective.blind-end',
    mechanicKey: 'party.mechanic.blind-end',
    aliases: ['rook'], unlock: 'lamp-house', unlockReason: 'lampHouseVictory',
    unlocks: ['greatwood'], unavailable: 'unconverted',
  }),
  destination({
    id: 'greatwood', mode: 'journey', fixture: null,
    titleKey: 'party.destination.greatwood', objectiveKey: 'party.objective.greatwood',
    mechanicKey: 'party.mechanic.greatwood',
    aliases: [], unlock: 'blind-end', unlockReason: 'blindEndVictory',
    unlocks: ['three-watches'], unavailable: 'unconverted',
  }),
  destination({
    id: 'three-watches', mode: 'journey', fixture: null,
    titleKey: 'party.destination.three-watches', objectiveKey: 'party.objective.three-watches',
    mechanicKey: 'party.mechanic.three-watches',
    aliases: ['watches'], unlock: 'greatwood', unlockReason: 'greatwoodVictory',
    unlocks: ['forked-path'], unavailable: 'unconverted',
  }),
  destination({
    id: 'forked-path', mode: 'journey', fixture: null,
    titleKey: 'party.destination.forked-path', objectiveKey: 'party.objective.forked-path',
    mechanicKey: 'party.mechanic.forked-path',
    aliases: ['fork', 'forked'], unlock: 'three-watches', unlockReason: 'threeWatchesVictory',
    unlocks: ['ironwood'], unavailable: 'unconverted',
  }),
  destination({
    id: 'ironwood', mode: 'journey', fixture: null,
    titleKey: 'party.destination.ironwood', objectiveKey: 'party.objective.ironwood',
    mechanicKey: 'party.mechanic.ironwood',
    aliases: ['iron', 'iron-wood'], unlock: 'forked-path', unlockReason: 'forkedPathVictory',
    unlocks: ['gathering-storm'], unavailable: 'unconverted',
  }),
  destination({
    id: 'gathering-storm', mode: 'journey', fixture: null,
    titleKey: 'party.destination.gathering-storm', objectiveKey: 'party.objective.gathering-storm',
    mechanicKey: 'party.mechanic.gathering-storm',
    aliases: ['storm', 'gather', 'gathering'], unlock: 'ironwood', unlockReason: 'ironwoodVictory',
    unlocks: [], unavailable: 'unconverted',
  }),
  destination({
    id: 'maul', mode: 'maul', fixture: 'maul',
    titleKey: 'party.destination.maul', objectiveKey: 'party.objective.maul',
    mechanicKey: 'party.mechanic.maul',
    aliases: ['maul-war'], unlock: 'timberwatch', unlockReason: 'timberwatchVictory',
    unlocks: [], unavailable: null, optional: true, reveal: 'timberwatch',
    briefing: frozenBriefing('party.objective.maul', 'party.briefing.maul.novelty', [
      { textKey: 'party.briefing.maul.steps.economy', controls: ['lmb'], model: 'gold', icon: 'gold' },
      { textKey: 'lobby.maulHint', controls: ['lmb'], model: 'orders', icon: 'crew' },
      { textKey: 'party.briefing.maul.steps.captain', controls: ['lmb'], model: 'keep', icon: 'shield' },
    ]),
  }),
  destination({
    id: 'endless', mode: 'endless', fixture: null,
    titleKey: 'party.destination.endless', objectiveKey: 'party.objective.endless',
    mechanicKey: 'party.mechanic.endless',
    aliases: [], unlock: 'timberwatch', unlockReason: 'timberwatchVictory',
    unlocks: [], unavailable: 'unconverted', optional: true, reveal: 'timberwatch',
  }),
  destination({
    id: 'sprengplatz', mode: 'endless', fixture: null, worldId: 'sprengplatz',
    titleKey: 'party.destination.sprengplatz', objectiveKey: 'party.objective.sprengplatz',
    mechanicKey: 'party.mechanic.sprengplatz',
    aliases: [], unlock: 'timberwatch', unlockReason: 'timberwatchVictory',
    unlocks: [], unavailable: 'unconverted', optional: true, reveal: 'timberwatch',
  }),
  destination({
    id: 'feldstellung', mode: 'endless', fixture: null, worldId: 'trenchworks',
    titleKey: 'party.destination.feldstellung', objectiveKey: 'party.objective.feldstellung',
    mechanicKey: 'party.mechanic.feldstellung',
    aliases: ['trenchworks', 'trench'], unlock: 'timberwatch', unlockReason: 'timberwatchVictory',
    unlocks: [], unavailable: 'unconverted', optional: true, reveal: 'timberwatch',
  }),
])

// timberwatch-roads is a navigation milestone, never a playable destination.
export const CAMPAIGN_MILESTONES = Object.freeze([
  Object.freeze({
    id: 'timberwatch-roads', kind: 'milestone', group: 'main',
    titleKey: 'content.progression.timberwatch-roads.title',
    unlock: 'blind-end', unlockReason: 'blindEndVictory',
  }),
])

export const CAMPAIGN_MAIN_ROUTE = Object.freeze([
  'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
  'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end',
  'timberwatch-roads', 'greatwood', 'three-watches', 'forked-path',
  'ironwood', 'gathering-storm',
])
export const CAMPAIGN_MAIN_DESTINATIONS = Object.freeze([
  'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
  'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end',
  'greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm',
])
export const CAMPAIGN_OPTIONAL_DESTINATIONS = Object.freeze([
  'maul', 'endless', 'sprengplatz', 'feldstellung',
])

const road = (from, to, { optional = false, reveal = null } = {}) => Object.freeze({
  id: from + '-' + to, from, to,
  kind: optional ? 'optional' : 'main',
  optional, reveal,
})

export const CAMPAIGN_ROADS = Object.freeze([
  road('ravine', 'mosswood-pass'),
  road('mosswood-pass', 'old-foundry'),
  road('old-foundry', 'sunken-road'),
  road('sunken-road', 'timberwatch'),
  road('timberwatch', 'rime-cut'),
  road('rime-cut', 'halyards'),
  road('halyards', 'ferry-bell'),
  road('ferry-bell', 'lamp-house'),
  road('lamp-house', 'blind-end'),
  road('blind-end', 'timberwatch-roads'),
  road('timberwatch-roads', 'greatwood'),
  road('greatwood', 'three-watches'),
  road('three-watches', 'forked-path'),
  road('forked-path', 'ironwood'),
  road('ironwood', 'gathering-storm'),
  road('timberwatch', 'maul', { optional: true, reveal: 'timberwatch' }),
  road('timberwatch', 'endless', { optional: true, reveal: 'timberwatch' }),
  road('timberwatch', 'sprengplatz', { optional: true, reveal: 'timberwatch' }),
  road('timberwatch', 'feldstellung', { optional: true, reveal: 'timberwatch' }),
])

// Fail closed if authored geography drifts: bad aliases, missing prerequisite
// or road ids, prerequisite/road cycles and unreachable destinations all throw.
export function validateCampaignGeography({
  destinations = CAMPAIGN_DESTINATIONS,
  milestones = CAMPAIGN_MILESTONES,
  roads = CAMPAIGN_ROADS,
  root = 'ravine',
} = {}) {
  const errors = []
  if (!Array.isArray(destinations) || destinations.length === 0)
    errors.push('destinations must be a non-empty list')
  if (!Array.isArray(milestones)) errors.push('milestones must be a list')
  if (!Array.isArray(roads) || roads.length === 0)
    errors.push('roads must be a non-empty list')
  if (errors.length) throw new Error('Invalid campaign geography: ' + errors.join('; '))

  const nodes = new Map()
  const aliases = new Map()
  for (const entry of [...destinations, ...milestones]) {
    if (!isRecord(entry)) {
      errors.push('node must be an object')
      continue
    }
    const id = cleanToken(entry.id)
    if (!id) {
      errors.push('invalid node id ' + String(entry.id))
      continue
    }
    if (nodes.has(id)) errors.push('duplicate node id ' + id)
    nodes.set(id, entry)
    if (entry.aliases != null && !Array.isArray(entry.aliases)) {
      errors.push('invalid aliases on ' + id)
      continue
    }
    for (const alias of entry.aliases ?? []) {
      const key = cleanToken(alias)
      if (!key) {
        errors.push('invalid alias ' + String(alias) + ' on ' + id)
        continue
      }
      if (aliases.has(key)) errors.push('duplicate alias ' + key)
      aliases.set(key, id)
    }
  }
  for (const [alias, id] of aliases) {
    if (nodes.has(alias)) errors.push('alias ' + alias + ' collides with a node id (' + id + ')')
  }
  if (!nodes.has(root)) errors.push('missing root ' + root)

  for (const entry of destinations) {
    if (!isRecord(entry) || !cleanToken(entry.id)) continue
    if (entry.variant !== 'standard')
      errors.push('unexpected variant on ' + entry.id)
    if (entry.unlock != null && !nodes.has(entry.unlock))
      errors.push('missing unlock id ' + entry.unlock + ' for ' + entry.id)
    if (entry.reveal != null && !nodes.has(entry.reveal))
      errors.push('missing reveal id ' + entry.reveal + ' for ' + entry.id)
    for (const next of entry.unlocks ?? []) {
      if (typeof next !== 'string' || !nodes.has(next))
        errors.push('missing unlock target ' + String(next) + ' for ' + entry.id)
      if (next === entry.id)
        errors.push('self prerequisite on ' + entry.id)
    }
  }
  for (const entry of milestones) {
    if (!isRecord(entry) || !cleanToken(entry.id)) continue
    if (entry.unlock != null && !nodes.has(entry.unlock))
      errors.push('missing unlock id ' + entry.unlock + ' for milestone ' + entry.id)
  }

  const adjacency = new Map([...nodes.keys()].map(id => [id, []]))
  const roadIds = new Set()
  for (const edge of roads) {
    if (!isRecord(edge)) {
      errors.push('road must be an object')
      continue
    }
    const id = cleanToken(edge.id)
    if (!id) errors.push('invalid road id ' + String(edge.id))
    else if (roadIds.has(id)) errors.push('duplicate road id ' + id)
    else roadIds.add(id)
    if (!nodes.has(edge.from))
      errors.push('missing road source ' + String(edge.from) + ' on ' + String(edge.id))
    if (!nodes.has(edge.to))
      errors.push('missing road target ' + String(edge.to) + ' on ' + String(edge.id))
    if (edge.reveal != null && !nodes.has(edge.reveal))
      errors.push('missing road reveal ' + String(edge.reveal) + ' on ' + id)
    if (edge.from === edge.to)
      errors.push('road cycle on ' + String(edge.id))
    if (nodes.has(edge.from) && nodes.has(edge.to))
      adjacency.get(edge.from).push(edge.to)
  }

  // Directed acyclic checks for roads and prerequisite links.
  const visit = (graph, label) => {
    const state = new Map()
    const walk = id => {
      if (state.get(id) === 1) {
        errors.push(label + ' cycle at ' + id)
        return
      }
      if (state.get(id) === 2) return
      state.set(id, 1)
      for (const next of graph.get(id) ?? []) walk(next)
      state.set(id, 2)
    }
    for (const id of graph.keys()) walk(id)
  }
  visit(adjacency, 'road')
  const prereq = new Map([...nodes.keys()].map(id => [id, []]))
  for (const entry of [...destinations, ...milestones]) {
    if (!isRecord(entry) || !cleanToken(entry.id)) continue
    if (entry.unlock != null && nodes.has(entry.unlock))
      prereq.get(entry.id).push(entry.unlock)
    if (entry.reveal != null && nodes.has(entry.reveal))
      prereq.get(entry.id).push(entry.reveal)
    for (const next of entry.unlocks ?? []) prereq.get(next)?.push(entry.id)
  }
  visit(prereq, 'prerequisite')

  if (nodes.has(root)) {
    const reached = new Set([root])
    const queue = [root]
    while (queue.length) {
      const id = queue.shift()
      for (const next of adjacency.get(id) ?? []) {
        if (reached.has(next)) continue
        reached.add(next)
        queue.push(next)
      }
    }
    for (const id of nodes.keys())
      if (!reached.has(id)) errors.push('unreachable destination ' + id)
  }

  if (errors.length)
    throw new Error('Invalid campaign geography: ' + errors.join('; '))
  return true
}

validateCampaignGeography()

export function campaignBriefingFor(destinationId) {
  const destination = findCampaignDestination(destinationId)
  return destination?.briefing ?? null
}

const VICTORY_UNLOCKS = Object.freeze(Object.fromEntries(
  CAMPAIGN_DESTINATIONS.map(entry => [entry.id, entry.unlocks]),
))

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

export function campaignOptionalReveal(campaign) {
  const reveals = campaign?.reveals
  return isRecord(reveals) && isRecord(reveals.timberwatch) ? reveals.timberwatch : null
}

// Unlocks and reveal events persist independently. Geography derives from the
// authoritative victory record, so deleting or skipping a reveal event never
// hides unlocked roads again; a legacy victory still yields a derived summary.
export function campaignRoadsRevealed(campaign) {
  return campaignHasVictory(campaign, 'timberwatch')
}

export function campaignRevealSummary(campaign) {
  if (!campaignHasVictory(campaign, 'timberwatch')) return null
  const saved = campaignOptionalReveal(campaign)
  if (saved) {
    return {
      version: CAMPAIGN_GEOGRAPHY_VERSION,
      source: 'timberwatch',
      at: Number.isFinite(saved.at) ? saved.at : null,
      main: typeof saved.main === 'string' ? saved.main : 'rime-cut',
      roads: Array.isArray(saved.roads) ? saved.roads.slice() : [...CAMPAIGN_OPTIONAL_DESTINATIONS],
    }
  }
  return {
    version: CAMPAIGN_GEOGRAPHY_VERSION,
    source: 'timberwatch', at: null, main: 'rime-cut',
    roads: [...CAMPAIGN_OPTIONAL_DESTINATIONS], derived: true,
  }
}

export function recordCampaignReveal(campaign, source, now = Date.now(), { first = true } = {}) {
  if (!first || source !== 'timberwatch') return null
  campaign.reveals ??= {}
  if (isRecord(campaign.reveals[source])) return null
  const reveal = {
    version: CAMPAIGN_GEOGRAPHY_VERSION,
    source,
    at: Number.isFinite(now) ? now : Date.now(),
    main: 'rime-cut',
    roads: [...CAMPAIGN_OPTIONAL_DESTINATIONS],
  }
  campaign.reveals[source] = reveal
  return clone(reveal)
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

export function campaignDestinationVisible(destination, campaign) {
  if (!destination) return false
  if (!destination.reveal) return true
  return campaignRoadsRevealed(campaign)
}

export function destinationUnlocked(destination, campaign) {
  if (!destination || destination.unavailable) return false
  if (!campaignDestinationVisible(destination, campaign)) return false
  return !destination.unlock || campaignHasVictory(campaign, destination.unlock)
}

export function campaignLockReason(destination, campaign) {
  if (!destination) return 'unknown'
  const unmet = destination.unlock && !campaignHasVictory(campaign, destination.unlock)
  if (unmet) return destination.unlockReason ?? 'locked'
  if (!campaignDestinationVisible(destination, campaign)) return 'hidden'
  if (destination.unavailable) return destination.unavailable
  return null
}

export function campaignDestinationCompleted(destination, campaign) {
  return !!destination && campaignHasVictory(campaign, destination.id)
}

// Exclusive map state: hidden, visible locked, available or completed.
export function campaignDestinationState(destination, campaign) {
  if (!destination || !campaignDestinationVisible(destination, campaign)) return 'hidden'
  if (campaignDestinationCompleted(destination, campaign)) return 'completed'
  return destinationUnlocked(destination, campaign) ? 'available' : 'locked'
}

export function campaignDestinationEligible(destination, campaign) {
  if (!destination || destination.optional || !campaignDestinationVisible(destination, campaign))
    return false
  if (campaignDestinationCompleted(destination, campaign)) return false
  return !destination.unlock || campaignHasVictory(campaign, destination.unlock)
}

export function campaignRecommendation(campaign) {
  for (const id of CAMPAIGN_MAIN_DESTINATIONS) {
    const entry = findCampaignDestination(id)
    if (entry && campaignDestinationEligible(entry, campaign))
      return { destination: entry.id, variant: entry.variant }
  }
  return null
}

export function campaignPartyPosition(campaign) {
  let current = 'ravine'
  for (const id of CAMPAIGN_MAIN_DESTINATIONS) {
    if (!campaignHasVictory(campaign, id)) break
    current = id
  }
  const entry = findCampaignDestination(current)
  return { destination: entry?.id ?? 'ravine', variant: entry?.variant ?? 'standard' }
}

export function campaignRoadsWire(campaign) {
  const revealed = campaignRoadsRevealed(campaign)
  return CAMPAIGN_ROADS.flatMap(edge => {
    // Hidden side roads are omitted from the wire entirely, not just masked.
    if (edge.reveal && !revealed) return []
    const to = findCampaignDestination(edge.to)
    const state = to ? campaignDestinationState(to, campaign)
      : (() => {
          const milestone = CAMPAIGN_MILESTONES.find(entry => entry.id === edge.to)
          const unlocked = !milestone?.unlock || campaignHasVictory(campaign, milestone.unlock)
          return unlocked ? 'available' : 'locked'
        })()
    return [{
      id: edge.id, from: edge.from, to: edge.to,
      kind: edge.kind, state,
    }]
  })
}

export function campaignMilestonesWire(campaign) {
  return CAMPAIGN_MILESTONES.map(milestone => {
    const unlocked = !milestone.unlock || campaignHasVictory(campaign, milestone.unlock)
    return {
      id: milestone.id, kind: milestone.kind, group: milestone.group,
      titleKey: milestone.titleKey,
      available: unlocked, lockedReason: unlocked ? null : (milestone.unlockReason ?? 'locked'),
    }
  })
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
        (raw.rewards.record != null && !isRecord(raw.rewards.record)) ||
        (raw.rewards.reveal != null && !isRecord(raw.rewards.reveal)))
      throw new Error('Invalid campaign attempt rewards')
    rewards = {
      unlocked: [...new Set(raw.rewards.unlocked)],
      record: raw.rewards.record == null ? null : clone(raw.rewards.record),
      ...(raw.rewards.reveal == null ? {} : { reveal: clone(raw.rewards.reveal) }),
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
