// Campaign party record shared by the server and the plain map view.
// Everything persisted here survives battlefield replacement. Live connections,
// connected timestamps and companion controllers stay on the runtime run.
import { rules } from './config.js'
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
    if (entry.inventory != null && !isRecord(entry.inventory))
      throw new Error('Invalid party member inventory')
    members.push({
      seat,
      bot: entry.bot,
      name: entry.bot ? '' : cleanText(entry.name, 48),
      skin: entry.bot ? '' : normalizeSkin(entry.skin || DEFAULT_SKIN),
      color,
      inventory: entry.inventory == null ? null : clone(entry.inventory),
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
