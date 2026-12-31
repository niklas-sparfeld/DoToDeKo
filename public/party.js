// Campaign party record shared by the server and the plain map view.
// Everything persisted here survives battlefield replacement. Live connections,
// connected timestamps and companion controllers stay on the runtime run.
import { rules } from './config.js'
import { BLUEPRINT, WORKER } from './builders.js'
import { DEFAULT_SKIN, normalizeSkin } from './skins.js'
import { attemptKey, normalizeAttempt } from './campaign.js'

export const PARTY_VERSION = 1
export const CAMPAIGN_VERSION = 1
export const PARTY_COLORS = Object.freeze([
  '#51f8d6', '#ffda83', '#ff9c7a', '#9ecbff',
  '#c6a8ff', '#a7e8ba', '#ffb86b', '#f58fb8',
])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clone = value => structuredClone(value)
const cleanText = (value, max) => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max)
  : ''

export function seatColor(seat) {
  const index = Number.isInteger(seat) && seat > 0 ? (seat - 1) % PARTY_COLORS.length : 0
  return PARTY_COLORS[index]
}

export function emptyCampaignRecord() {
  return {
    version: CAMPAIGN_VERSION,
    heroProgress: {},
    playerStats: {},
    unlocked: [],
    records: {},
    attempts: {},
    reveals: {},
    suggestions: {},
    selection: null,
  }
}

export function createPartyRecord({ difficulty = 'normal' } = {}) {
  return {
    version: PARTY_VERSION,
    difficulty,
    leader: null,
    members: [],
    campaign: emptyCampaignRecord(),
  }
}

export function partyMember(party, seat) {
  if (!party || !Array.isArray(party.members)) return null
  return party.members.find(member => member.seat === seat) ?? null
}

export function addPartyMember(party, member) {
  party.members.push(member)
  party.members.sort((a, b) => a.seat - b.seat)
  return member
}

export function removePartyMember(party, seat) {
  const index = party.members.findIndex(member => member.seat === seat)
  if (index < 0) return null
  const [member] = party.members.splice(index, 1)
  return member
}

export function rolePreferenceForType(type) {
  if (type === WORKER) return 'builder'
  if (type === BLUEPRINT) return 'blueprint'
  if (type === 'ranger') return 'ranger'
  if (Number.isInteger(type) && type >= 0 && rules?.loadouts?.heroes?.[type])
    return 'hero:' + rules.loadouts.heroes[type].id
  return null
}

export function roleTypeForPreference(preference) {
  if (!preference) return null
  if (preference === 'builder') return WORKER
  if (preference === 'blueprint') return BLUEPRINT
  if (preference === 'ranger') return 'ranger'
  if (typeof preference === 'string' && preference.startsWith('hero:')) {
    const id = preference.slice(5)
    const index = rules?.loadouts?.heroes?.findIndex?.(hero => hero.id === id) ?? -1
    return index >= 0 ? index : null
  }
  return null
}

// Returns undefined for an invalid command value, null for "no preference".
export function normalizeRolePreference(value) {
  if (value == null || value === '' || value === 'auto' || value === 'none') return null
  if (typeof value !== 'string') return undefined
  const key = value.trim().toLowerCase()
  if (key === 'builder' || key === 'blueprint' || key === 'ranger') return key
  if (key.startsWith('hero:')) {
    const id = key.slice(5)
    const hero = rules?.loadouts?.heroes?.find?.(entry => entry.id === id)
    if (hero) return 'hero:' + id
  }
  return undefined
}

function storedRolePreference(value) {
  if (value == null) return null
  if (typeof value !== 'string') throw new Error('Invalid party member preference')
  if (value === 'builder' || value === 'blueprint' || value === 'ranger') return value
  if (/^hero:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 48) return value
  throw new Error('Invalid party member preference')
}

// Pick one legal actor for a saved preference. Unavailable or already claimed
// roles fall back to a legal role and report the replacement for the UI.
export function legalRoleForPreference(preference, choices, usedHeroes = new Set()) {
  const available = Array.isArray(choices) ? choices : []
  const preferred = roleTypeForPreference(preference)
  const heroTaken = type => Number.isInteger(type) && type >= 0 && usedHeroes.has(type)
  if (preferred != null && available.includes(preferred) && !heroTaken(preferred))
    return { type: preferred, replacement: null }
  const reason = !preference ? null
    : preferred == null ? 'unknown'
      : heroTaken(preferred) ? 'duplicate' : 'unavailable'
  let fallback = available.find(type => type === WORKER)
  if (fallback === undefined)
    fallback = available.find(type => !(Number.isInteger(type) && type >= 0))
  if (fallback === undefined)
    fallback = available.find(type => !usedHeroes.has(type))
  if (fallback === undefined) fallback = available[0]
  if (fallback === undefined) {
    return {
      type: null,
      replacement: preference ? { preference, reason: reason ?? 'unavailable', actual: null } : null,
    }
  }
  return {
    type: fallback,
    replacement: preference
      ? { preference, reason: reason ?? 'unavailable', actual: rolePreferenceForType(fallback) }
      : null,
  }
}

function normalizeCampaign(raw) {
  const campaign = raw == null ? emptyCampaignRecord() : raw
  if (!isRecord(campaign)) throw new Error('Invalid campaign record')
  if (campaign.version !== undefined && campaign.version !== CAMPAIGN_VERSION)
    throw new Error('Unsupported campaign record version')
  if (campaign.heroProgress !== undefined && !isRecord(campaign.heroProgress))
    throw new Error('Invalid campaign hero progress')
  if (campaign.playerStats !== undefined && !isRecord(campaign.playerStats))
    throw new Error('Invalid campaign player stats')
  if (campaign.unlocked !== undefined &&
      (!Array.isArray(campaign.unlocked) || !campaign.unlocked.every(id => typeof id === 'string')))
    throw new Error('Invalid campaign unlocks')
  if (campaign.records !== undefined && !isRecord(campaign.records))
    throw new Error('Invalid campaign records')
  if (campaign.attempts !== undefined && !isRecord(campaign.attempts))
    throw new Error('Invalid campaign attempts')
  if (campaign.reveals !== undefined && !isRecord(campaign.reveals))
    throw new Error('Invalid campaign reveals')
  const reveals = {}
  for (const [key, rawReveal] of Object.entries(campaign.reveals ?? {})) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(key) || key.length > 64)
      throw new Error('Invalid campaign reveal key')
    if (!isRecord(rawReveal) || rawReveal.source !== key ||
        !Number.isFinite(rawReveal.at) || rawReveal.at < 0 ||
        typeof rawReveal.main !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(rawReveal.main) ||
        !Array.isArray(rawReveal.roads) ||
        !rawReveal.roads.every(id => typeof id === 'string' &&
          /^[a-z0-9][a-z0-9-]*$/.test(id) && id.length <= 64) ||
        new Set(rawReveal.roads).size !== rawReveal.roads.length)
      throw new Error('Invalid campaign reveal')
    reveals[key] = {
      version: Number.isInteger(rawReveal.version) ? rawReveal.version : 1,
      source: key,
      at: rawReveal.at,
      main: rawReveal.main,
      roads: rawReveal.roads.slice(),
    }
  }
  const attempts = {}
  for (const [key, rawAttempt] of Object.entries(campaign.attempts ?? {})) {
    const attempt = normalizeAttempt(rawAttempt, { key, requireSnapshot: true })
    if (attemptKey(attempt.destination, attempt.variant) !== key)
      throw new Error('Invalid campaign attempt key')
    if (!['suspended', 'defeated'].includes(attempt.status))
      throw new Error('Invalid parked campaign attempt status')
    attempts[key] = attempt
  }
  const destinationChoice = value => {
    if (!isRecord(value)) return null
    const destination = typeof value.destination === 'string' &&
      /^[a-z0-9][a-z0-9-]*$/.test(value.destination) && value.destination.length <= 64
      ? value.destination : null
    const variant = value.variant == null ? 'standard' : value.variant
    if (!destination || typeof variant !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(variant) ||
        variant.length > 64) return null
    return { destination, variant }
  }
  const suggestions = {}
  if (campaign.suggestions != null) {
    if (!isRecord(campaign.suggestions)) throw new Error('Invalid campaign suggestions')
    for (const [key, value] of Object.entries(campaign.suggestions)) {
      if (!/^[1-9][0-9]*$/.test(key)) throw new Error('Invalid campaign suggestion seat')
      const choice = destinationChoice(value)
      if (!choice) throw new Error('Invalid campaign suggestion')
      suggestions[key] = choice
    }
  }
  let selection = null
  if (campaign.selection != null) {
    const choice = destinationChoice(campaign.selection)
    const seat = campaign.selection.seat
    if (!choice || !Number.isInteger(seat) || seat <= 0)
      throw new Error('Invalid campaign selection')
    selection = { seat, ...choice }
  }
  return {
    version: CAMPAIGN_VERSION,
    heroProgress: clone(campaign.heroProgress ?? {}),
    playerStats: clone(campaign.playerStats ?? {}),
    unlocked: [...new Set(campaign.unlocked ?? [])],
    records: clone(campaign.records ?? {}),
    attempts,
    reveals,
    suggestions,
    selection,
  }
}

export function normalizePartyRecord(raw, { serial = 0 } = {}) {
  if (!isRecord(raw)) throw new Error('Invalid party record')
  if (raw.version !== PARTY_VERSION) throw new Error('Unsupported party record version')
  if (!rules?.wave?.difficulties?.[raw.difficulty]) throw new Error('Unknown party difficulty')
  if (!Array.isArray(raw.members)) throw new Error('Invalid party members')
  const seen = new Set()
  let maxSeat = Number.isInteger(serial) && serial > 0 ? serial : 0
  const members = []
  for (const entry of raw.members) {
    if (!isRecord(entry)) throw new Error('Invalid party member')
    const seat = entry.seat
    if (!Number.isInteger(seat) || seat <= 0 || seen.has(seat))
      throw new Error('Invalid party member seat')
    if (typeof entry.bot !== 'boolean') throw new Error('Invalid party member kind')
    seen.add(seat)
    if (seat > maxSeat) maxSeat = seat
    const color = typeof entry.color === 'string' && /^#[0-9a-f]{6}$/i.test(entry.color)
      ? entry.color.toLowerCase() : seatColor(seat)
    const preference = storedRolePreference(entry.rolePreference)
    const replacement = entry.replacement == null ? null : (() => {
      if (!isRecord(entry.replacement)) throw new Error('Invalid party replacement')
      const preferred = storedRolePreference(entry.replacement.preference)
      if (!preferred) throw new Error('Invalid party replacement preference')
      const reason = ['unknown', 'unavailable', 'duplicate'].includes(entry.replacement.reason)
        ? entry.replacement.reason : 'unavailable'
      const actual = entry.replacement.actual == null ? null : storedRolePreference(entry.replacement.actual)
      return { preference: preferred, reason, actual }
    })()
    if (entry.inventory != null && !isRecord(entry.inventory))
      throw new Error('Invalid party member inventory')
    members.push({
      seat,
      bot: entry.bot,
      name: entry.bot ? '' : cleanText(entry.name, 48),
      skin: entry.bot ? '' : normalizeSkin(entry.skin || DEFAULT_SKIN),
      color,
      rolePreference: preference,
      inventory: entry.inventory == null ? null : clone(entry.inventory),
      replacement,
    })
  }
  members.sort((a, b) => a.seat - b.seat)
  let leader = raw.leader ?? null
  if (leader !== null) {
    if (!Number.isInteger(leader) || leader <= 0) throw new Error('Invalid party leader')
    const member = members.find(entry => entry.seat === leader)
    if (!member || member.bot) throw new Error('Invalid party leader')
  }
  return {
    version: PARTY_VERSION,
    difficulty: raw.difficulty,
    leader,
    members,
    campaign: normalizeCampaign(raw.campaign),
  }
}

export function partyRecordSerial(party, serial = 0) {
  let max = Number.isInteger(serial) && serial > 0 ? serial : 0
  for (const member of party?.members ?? [])
    if (Number.isInteger(member.seat) && member.seat > max) max = member.seat
  return max
}
