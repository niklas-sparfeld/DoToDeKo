import { initParty, cancelSwaps, requestFor, partyAction, assignRoles, playCompanions, syncSeats } from './companions.mjs'
import { configure, rules, ranger, skillRank, skillDef, skillId } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer as createHttpServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { isIP } from 'node:net'
import { loadEnvFile, prepareTls } from './cert.mjs'
import { readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fresh, act, step, depart, snapshotState, restoreState } from './public/game.js'
import {
  retreat, modes, endlessWorlds, endlessWorldName, resolveMode, worldDefFor, worldAllowsBlueprint,
  buildingCap, builtBuilds,
} from './public/state.js'
import { randomSeed } from './public/world.js'
import {
  CAMPAIGN_DESTINATIONS, CAMPAIGN_GEOGRAPHY_VERSION, attemptKey, attemptSummary,
  campaignBriefingFor, campaignDestinationCompleted, campaignDestinationState,
  campaignHasVictory, campaignLockReason, campaignMilestonesWire, campaignPartyPosition,
  campaignRecommendation, campaignRevealSummary, campaignRoadsWire, destinationUnlocked,
  findCampaignDestination, normalizeAttempt,
} from './public/campaign.js'
import { ensureBattlePlayers, ensureBattleStats } from './public/battle-stats.js'
import {
  applyCampaignToBoard, campaignBoardFor, campaignOutcome, captureCampaignFromBoard,
  clearCampaignTransient, commitCampaignPractice, commitCampaignVictory, packAttemptSnapshot,
  prepareCampaignAttempt, reconcileCampaignBoard, reconcileCampaignMaul, restoreCampaignSnapshot,
  restoreCompatibilitySnapshot, updateAttemptProgress, validateParkedAttempt,
} from './campaign.mjs'
import { convertSavedRun } from './campaign-migrate.mjs'
import { worldNumber, killStatsFor } from './public/stats.js'
import { serverErrorPayload } from './public/messages.js'
import { isAct1, act1Battlefield, act1TeamUsage } from './public/act1.js'
import { cancelPlayerHold } from './public/rifle-skills.js'
import { usesBuildingShares, buildingSlotUsage } from './public/building-slots.js'
import { WORKER, builderColor, builderName, isBuilderType } from './public/builders.js'
import { DEFAULT_SKIN, normalizeSkin } from './public/skins.js'
import { content, t } from './public/i18n.js'
import { isMaulMatch, maulSeatSide } from './public/maul.js'
import { isSprengplatz } from './public/world-policy.js'
import { invisibleRoundNumbers } from './public/invisible.js'
import {
  addPartyMember, createPartyRecord, normalizePartyRecord,
  normalizeRolePreference, partyMember, partyRecordSerial,
  roleTypeForPreference, seatColor,
} from './public/party.js'
const envDelay = (name, fallback) => {
  const value = Number(process.env[name])
  return Number.isFinite(value) && value >= 0 ? value : fallback
}
// Fill optional settings from a local .env without overriding real environment variables.
try {
  loadEnvFile(process.env.BRAMBLEWATCH_ENV_FILE || fileURLToPath(new URL('.env', import.meta.url)))
} catch (error) {
  console.warn('Could not read .env: ' + error.message)
}
const args = process.argv.slice(2)
const httpsRequested = args.includes('--https')
const lanRequested = args.includes('--lan')
// Plain localhost play needs no setup; exposing the server (or testing login) uses the password gate.
const AUTH_ENABLED = httpsRequested || lanRequested || args.includes('--auth')
const PASSWORD = process.env.BRAMBLEWATCH_PASSWORD || ''
if (AUTH_ENABLED && !PASSWORD) {
  console.error('Set BRAMBLEWATCH_PASSWORD in the environment or .env before using --lan, --https or --auth.')
  process.exit(1)
}
if (AUTH_ENABLED && PASSWORD.length < 8) console.warn('BRAMBLEWATCH_PASSWORD is shorter than 8 characters')
const allowedHosts = new Set()
const configuredHost = (process.env.BRAMBLEWATCH_HOST ?? '').trim().toLowerCase().replace(/\.$/, '')
if (configuredHost) allowedHosts.add(configuredHost)
const RETREAT_DELAY_MS = envDelay('BRAMBLEWATCH_RETREAT_MS', 5000)
const RELEASE_DELAY_MS = envDelay('BRAMBLEWATCH_RELEASE_MS', 10000)
const PRESENCE_AWAY_MS = RETREAT_DELAY_MS + RELEASE_DELAY_MS
const HEARTBEAT_MS = envDelay('BRAMBLEWATCH_HEARTBEAT_MS', 15000)
const TICK_SAVE_MS = envDelay('BRAMBLEWATCH_TICK_SAVE_MS', 2000)
// Only the isolated test harness can exercise predecessor creation and
// arbitrary board swaps. Never expose either on a shared server.
const fixtureServer = !httpsRequested && !lanRequested && process.env.PORT === '0' &&
  !!process.env.BRAMBLEWATCH_STATE
const legacyFixture = fixtureServer && args.includes('--fixture-legacy')
const boardFixture = fixtureServer && args.includes('--fixture-boards')
const CAMPAIGN_STATE_VERSION = 5
const LEGACY_STATE_VERSION = 4
const PREVIOUS_STATE_VERSION = 4
let stateVersion = !legacyFixture ? CAMPAIGN_STATE_VERSION : LEGACY_STATE_VERSION
const stateFile = process.env.BRAMBLEWATCH_STATE ||
  fileURLToPath(new URL('.bramblewatch-state.json', import.meta.url))
// Catalog edits reconcile through restoreState instead of invalidating saved worlds.
// configure() replaces the rules object on reload and restores it on rollback.
let hashedRules, catalogHash
function catalogKey() {
  if (hashedRules !== rules) {
    catalogHash = createHash('sha256').update(JSON.stringify(rules)).digest('hex')
    hashedRules = rules
  }
  return catalogHash
}

// Password login uses a signed, expiring cookie so sessions survive server restarts.
const AUTH_COOKIE = 'bramblewatch_auth'
const AUTH_TTL_MS = 30 * 24 * 60 * 60 * 1000
const authSecret = createHash('sha256').update('bramblewatch-auth:' + PASSWORD).digest()
const loginFailures = new Map()
function parseCookies(header = '') {
  const cookies = {}
  for (const part of header.split(';')) {
    const at = part.indexOf('=')
    if (at < 0) continue
    const key = part.slice(0, at).trim()
    if (!key) continue
    try {
      cookies[key] = decodeURIComponent(part.slice(at + 1).trim())
    } catch {
      cookies[key] = part.slice(at + 1).trim()
    }
  }
  return cookies
}
function signedAuthValue(expires) {
  return expires + '.' + createHmac('sha256', authSecret).update(String(expires)).digest('hex')
}
function authenticated(req) {
  if (!AUTH_ENABLED) return true
  const token = parseCookies(req.headers.cookie)[AUTH_COOKIE]
  if (!token) return false
  const at = token.indexOf('.')
  if (at < 1) return false
  const expires = Number(token.slice(0, at))
  if (!Number.isFinite(expires) || expires < Date.now()) return false
  const expected = createHmac('sha256', authSecret).update(String(token.slice(0, at))).digest()
  let provided
  try {
    provided = Buffer.from(token.slice(at + 1), 'hex')
  } catch {
    return false
  }
  return provided.length === expected.length && timingSafeEqual(provided, expected)
}
function passwordMatches(input) {
  const provided = createHash('sha256').update(String(input)).digest()
  const expected = createHash('sha256').update(PASSWORD).digest()
  return timingSafeEqual(provided, expected)
}
function loginPage(error = '') {
  return '<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<title>Bramblewatch</title><style>' +
    '*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(circle at 50% 20%,#254a55,#101920 70%);color:#fff0cd;font:16px/1.5 system-ui}' +
    'main{width:min(390px,92vw);padding:28px;border:2px solid #443425;border-radius:6px;background:linear-gradient(115deg,#344142,#1a262c 37%,#101920 80%,#29353b);box-shadow:0 0 0 1px #151719,0 10px 30px #0008,inset 0 0 0 2px #b58d50,inset 0 0 0 4px #15191b}' +
    'small{display:block;color:#ffda83;font:bold 11px system-ui;letter-spacing:2px;text-transform:uppercase}h1{margin:4px 0 6px;font:bold 32px Georgia,serif;color:#ffda83}p{margin:0 0 18px;color:#d3ded7}' +
    'label{display:block;margin-bottom:6px;font:bold 13px system-ui;color:#ffda83}input{width:100%;padding:11px 12px;border:1px solid #916d3b;border-radius:4px;background:#0d171c;color:#fff0cd;font:inherit;user-select:text}' +
    'button{width:100%;margin-top:12px;padding:10px 17px;border:1px solid #ffdb82;border-radius:4px;cursor:pointer;background:linear-gradient(#ffe49b,#e5ac4e);color:#35200d;font:bold 17px system-ui}' +
    '.error{color:#ff9b8d;margin:0 0 14px;font:bold 14px system-ui}</style>' +
    '<main><small>Bramblewatch</small><h1>Enter the watch</h1>' +
    '<p>This server is protected by a shared password. Ask the host for it.</p>' +
    (error ? '<p class="error" role="alert">' + error + '</p>' : '') +
    '<form method="post" action="/login"><label for="password">Password</label>' +
    '<input id="password" name="password" type="password" autocomplete="current-password" autofocus required>' +
    '<button type="submit">Enter</button></form></main></html>'
}
function sendLoginPage(res, status, error = '') {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(loginPage(error))
}
function hostName(value) {
  if (typeof value !== 'string') return null
  const host = value.trim().toLowerCase()
  if (!host || host.length > 255) return null
  if (host.startsWith('[')) {
    const close = host.indexOf(']')
    if (close < 0) return null
    const address = host.slice(1, close)
    if (isIP(address) !== 6) return null
    const rest = host.slice(close + 1)
    if (rest && !/^:\d{1,5}$/.test(rest)) return null
    return address
  }
  const colon = host.indexOf(':')
  const name = colon < 0 ? host : host.slice(0, colon)
  const port = colon < 0 ? '' : host.slice(colon + 1)
  if (port && !/^\d{1,5}$/.test(port)) return null
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(name)) return null
  return name
}
function allowedRequestHost(req) {
  const name = hostName(req.headers.host)
  if (!name) return false
  return name === 'localhost' || isIP(name) !== 0 || allowedHosts.has(name)
}
function requestOrigin(req) {
  return (req.socket.encrypted ? 'https' : 'http') + '://' + String(req.headers.host ?? '').trim().toLowerCase()
}
function sameOrigin(req) {
  const origin = req.headers.origin
  return !origin || origin === requestOrigin(req)
}
function authCookie(req, value, maxAge) {
  return AUTH_COOKIE + '=' + value + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge +
    (req.socket.encrypted ? '; Secure' : '')
}
async function readBody(req, limit) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > limit) throw new Error('too large')
  }
  return body
}
function sendCatalog(res) {
  res.write('event: catalog\ndata: ' + JSON.stringify(rules) + '\n\n')
}
// Keep idle SSE streams alive through NAT/proxies and drop stalled readers.
function keepAliveStream(res) {
  res.on('error', () => {})
  if (!HEARTBEAT_MS) return
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) return
    if (res.writableNeedDrain) {
      res.destroy()
      return
    }
    try {
      res.write(': keepalive\n\n')
    } catch {
      res.destroy()
    }
  }, HEARTBEAT_MS)
  timer.unref?.()
  res.on('close', () => clearInterval(timer))
}

// One feed across the lobby and every run. Readers never occupy a game seat.
const messages = []
const readers = new Set()
// nickname -> { count: open chat streams, away: pending offline timer }
const presence = new Map()
const historyLimit = 200
function publish(kind, text, player = '', extra = {}) {
  const entry = {
    kind, text, player, at: Date.now(),
    ...(extra.code ? { code: extra.code, params: extra.params ?? {} } : {}),
  }
  messages.push(entry)
  if (messages.length > historyLimit) messages.shift()
  const data = 'data: ' + JSON.stringify(entry) + '\n\n'
  for (const res of readers) {
    if (res.writableNeedDrain) res.destroy() // EventSource will reconnect with fresh history.
    else res.write(data)
  }
  saveSoon()
}

const runs = new Map()
const connections = new Map() // game token -> { token, run, seat, res }
// Newer high-frequency control packets supersede older ones that arrive late.
const INPUT_CHANNELS = {
  campInput: 'ranger',
  blueprintMove: 'blueprint',
  move: 'order', stop: 'order', follow: 'order',
  attack: 'order', attackMove: 'order', repair: 'order',
}
const commandChannel = kind => INPUT_CHANNELS[kind] ?? null
const modeLabels = {
  journey: t('lobby.journey'), endless: t('lobby.endless'), camp: t('lobby.timberwatch'), maul: t('lobby.maul'),
  campaign: t('lobby.campaign'),
}
const legacyWorldLabels = {
  ravine: content('world', 'ravine', 'name', 'The Ravine'),
  forest: content('world', 'mosswood-pass', 'name', 'Mosswood Pass'),
  ruins: content('world', 'sunken-road', 'name', 'The Sunken Road'),
}
function worldLabelFor(game) {
  const def = worldDefFor(game)
  if (def) return content('world', def.id, 'name', endlessWorldName(def.id))
  return legacyWorldLabels[game.area] ?? null
}
function worldListForApi() {
  return endlessWorlds().map(world => ({
    ...world,
    name: content('world', world.id, 'name', world.name),
    description: content('world', world.id, 'description', world.description ?? ''),
  }))
}
function cleanText(value, max) {
  if (typeof value !== 'string') return ''
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, max)
}
function cleanName(value) {
  return cleanText(value, 48)
}
function cleanNickname(value) {
  return cleanText(value, 24)
}
function defaultName(mode, area, world) {
  let base = modeLabels[mode] ?? 'Run'
  if (mode === 'endless' || mode === 'journey') {
    const label = world
      ? content('world', world, 'name', endlessWorldName(world))
      : mode === 'endless' ? legacyWorldLabels[area] ?? content('world', area, 'name', endlessWorldName(area)) : null
    if (label) base += ' · ' + label
  }
  const names = new Set([...runs.values()].map(run => run.name))
  if (!names.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = base + ' ' + n
    if (!names.has(candidate)) return candidate
  }
}
function seatInfo(h) {
  if (!h) return { role: 'Watching', color: '#a9c1bb', kind: null, level: null, team: null, deployed: false }
  if (h.type === 'ranger')
    return { role: ranger.name, color: ranger.color, kind: 'crew', level: null, team: h.team ? 1 : 0, deployed: true }
  if (isBuilderType(h.type)) {
    return {
      role: builderName(h.type),
      color: builderColor(h.type),
      kind: 'crew', level: null, team: null, deployed: true,
    }
  }
  const hero = rules.loadouts.heroes[h.type]
  return {
    role: hero?.name ?? 'Hero',
    color: hero?.color ?? '#ffda83',
    kind: 'warden',
    level: Number.isInteger(h.level) ? h.level : 1,
    team: null,
    deployed: true,
  }
}
const isCampaignRun = run => run?.kind === 'campaign'
const visibleRun = run => !!run && (!legacyFixture || !isCampaignRun(run))

function campaignConnectedSeats(run) {
  return [...new Set([...run.sessions].map(session => session.seat))]
    .filter(seat => Number.isInteger(seat) && seat > 0 && !partyMember(run.party, seat)?.bot)
    .sort((a, b) => a - b)
}
function seatOnline(run, seat) {
  return [...run.sessions].some(session => session.seat === seat)
}
function campaignRoleName(preference) {
  const type = roleTypeForPreference(preference)
  if (type === WORKER || type === -2) return type === -2 ? 'Blueprint' : 'Builder'
  if (type === 'ranger') return ranger.name
  if (Number.isInteger(type) && type >= 0)
    return rules.loadouts.heroes[type]?.name ?? 'Hero'
  return 'Watching'
}
function syncCampaignMaps(run) {
  const names = new Map()
  const skins = new Map()
  const previousBots = run.bots ?? new Map()
  const bots = new Map()
  for (const member of run.party.members) {
    if (member.bot) bots.set(member.seat, previousBots.get(member.seat) ?? null)
    else {
      if (member.name) names.set(member.seat, member.name)
      if (member.skin) skins.set(member.seat, member.skin)
    }
  }
  run.names = names
  run.skins = skins
  run.bots = bots
}
function campaignRosterFor(run) {
  const game = run.game
  const party = run.party
  const connected = new Set(campaignConnectedSeats(run))
  const world = game ? worldNumber(game) : 1
  const emptyStats = { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 }
  return party.members.slice().sort((a, b) => a.seat - b.seat).map(member => {
    const h = game?.party?.find(actor => actor.player === member.seat) ?? null
    const bot = !!member.bot || !!run.bots?.has(member.seat)
    const online = bot ? true : connected.has(member.seat)
    const info = h ? seatInfo(h)
      : { role: campaignRoleName(member.rolePreference), color: member.color, kind: null, level: null, team: null, deployed: false }
    return {
      seat: member.seat,
      name: bot ? 'AI ' + member.seat : run.names?.get(member.seat) ?? member.name ?? '',
      skin: bot ? '' : member.skin ?? '',
      bot,
      waiting: !online && !bot,
      swapFrom: requestFor(run, member.seat),
      online,
      ...info,
      color: member.color || seatColor(member.seat),
      rolePreference: member.rolePreference ?? null,
      replacement: member.replacement ?? null,
      leader: !bot && party.leader === member.seat,
      dead: !!h && (h.respawn !== 0 || !(h.hp > 0)),
      respawn: h && h.respawn > 0 ? Math.ceil(h.respawn / 20) : 0,
      slots: game && h ? { used: builtBuilds(game, member.seat), cap: buildingCap(game, member.seat) } : null,
      inventory: h && Number.isInteger(h.type) && h.type >= 0 && Array.isArray(h.inventory)
        ? h.inventory.map(id => Number.isInteger(id) && id > 0 ? id : null)
        : null,
      world,
      stats: game ? killStatsFor(game, member.seat, world) : emptyStats,
    }
  })
}
function campaignAttemptWire(attempt, { current = false } = {}) {
  const summary = attemptSummary(attempt)
  if (!summary) return null
  summary.resumable = !current && summary.status === 'suspended' && summary.hasSnapshot
  summary.retryable = summary.hasCheckpoint && summary.outcome?.result !== 'ended' &&
    (summary.status === 'defeated' ||
      (current && summary.status === 'result' && summary.outcome?.result !== 'victory'))
  if (current && summary.status === 'result') summary.restartable = true
  return summary
}

const optionalPartyMember = (party, seat) => partyMember(party, seat) ?? null
function campaignDestinationWire(run, destination, { includeBriefing = true } = {}) {
  const party = run.party
  const suggestions = party.campaign.suggestions ?? {}
  const selection = party.campaign.selection ?? null
  const recommended = campaignRecommendation(party.campaign)
  const key = attemptKey(destination.id, destination.variant)
  const parked = party.campaign.attempts[key] ?? null
  const lockedReason = campaignLockReason(destination, party.campaign)
  const available = destinationUnlocked(destination, party.campaign)
  const state = campaignDestinationState(destination, party.campaign)
  const hidden = state === 'hidden'
  const completed = campaignDestinationCompleted(destination, party.campaign)
  const selected = selection?.seat === party.leader &&
    selection.destination === destination.id && selection.variant === destination.variant
  if (hidden) {
    return {
      id: destination.id, variant: destination.variant, state: 'hidden', hidden: true, visible: false,
      available: false, titleKey: null, lockedReason,
    }
  }
  const record = party.campaign.records[
    destination.id + ':' + destination.variant + ':' + party.difficulty
  ]
  const completedDifficulties = [...new Set(Object.values(party.campaign.records ?? {})
    .filter(entry => entry?.destination === destination.id && entry.variant === destination.variant &&
      Number.isInteger(entry.wins) && entry.wins > 0 && typeof entry.difficulty === 'string')
    .map(entry => entry.difficulty))].sort()
  const suggestedBy = Object.entries(suggestions)
    .filter(([seat, choice]) => optionalPartyMember(party, Number(seat)) &&
      choice.destination === destination.id && choice.variant === destination.variant)
    .map(([seat]) => Number(seat))
    .sort((a, b) => a - b)
  const attemptWire = parked ? campaignAttemptWire(parked) : null
  const wire = {
    id: destination.id,
    variant: destination.variant,
    mode: destination.mode,
    group: destination.optional ? 'optional' : 'main',
    visible: true,
    state,
    titleKey: destination.titleKey,
    objectiveKey: destination.objectiveKey,
    mechanicKey: destination.mechanicKey,
    objectiveKind: destination.objectiveKind,
    available,
    completed,
    lockedReason,
    unlock: destination.unlock ?? null,
    recommended: recommended?.destination === destination.id &&
      recommended?.variant === destination.variant,
    attempt: attemptWire ?? null,
    resumable: attemptWire?.resumable === true,
    suggestedBy,
    selected,
    practice: !!destination.practice,
    survival: !!destination.survival,
  }
  if (record != null) wire.record = {
    wins: Number.isInteger(record.wins) ? record.wins : 0,
    firstWinAt: Number.isFinite(record.firstWinAt) ? record.firstWinAt : null,
    lastWinAt: Number.isFinite(record.lastWinAt) ? record.lastWinAt : null,
    lastPlayedAt: Number.isFinite(record.lastPlayedAt) ? record.lastPlayedAt : null,
    ...(record.bests && typeof record.bests === 'object' && !Array.isArray(record.bests)
      ? { bests: structuredClone(record.bests) } : {}),
  }
  if (destination.optional) wire.optional = true
  const worldId = destination.worldId ?? (destination.board === 'endless' ? destination.variant : null)
  if (worldId) {
    wire.worldId = worldId
    wire.variantTitle = content('world', worldId, 'name', worldId)
  }
  if (includeBriefing && destination.briefing) wire.briefing = structuredClone(destination.briefing)
  if (completedDifficulties.length) wire.completedDifficulties = completedDifficulties
  return wire
}

function campaignDestinationsWire(run) {
  return CAMPAIGN_DESTINATIONS.map(destination => {
    const wire = campaignDestinationWire(run, destination)
    if (Array.isArray(destination.variants) && wire.state !== 'hidden' && !wire.hidden) {
      wire.variants = destination.variants.map(variant =>
        campaignDestinationWire(run, findCampaignDestination(destination.id, variant), { includeBriefing: false }))
    }
    return wire
  })
}

function campaignVisibleAttempts(run) {
  return Object.values(run.party.campaign.attempts)
    .map(attempt => campaignAttemptWire(attempt))
    .filter(Boolean)
    .sort((a, b) => a.destination.localeCompare(b.destination) || a.variant.localeCompare(b.variant))
}

function partyWire(run, viewerSeat, stage = run.stage) {
  const party = run.party
  const connected = new Set(campaignConnectedSeats(run))
  const members = party.members.slice().sort((a, b) => a.seat - b.seat).map(member => ({
    seat: member.seat,
    name: member.bot ? 'AI ' + member.seat : member.name ?? '',
    skin: member.bot ? '' : member.skin ?? '',
    color: member.color || seatColor(member.seat),
    bot: !!member.bot,
    online: member.bot ? true : connected.has(member.seat),
    leader: !member.bot && party.leader === member.seat,
    rolePreference: member.rolePreference ?? null,
    replacement: member.replacement ?? null,
    swapFrom: requestFor(run, member.seat) ?? null,
  }))
  const isLeader = Number.isInteger(viewerSeat) && party.leader === viewerSeat && connected.has(viewerSeat)
  const isMember = connected.has(viewerSeat) &&
    !!partyMember(party, viewerSeat) && !partyMember(party, viewerSeat).bot
  const current = run.attempt ? campaignAttemptWire(run.attempt, { current: true }) : null
  const parked = campaignVisibleAttempts(run)
  const destinations = campaignDestinationsWire(run)
  const availableDestinations = destinations.filter(entry => entry.available)
  const roads = campaignRoadsWire(party.campaign)
  const milestones = campaignMilestonesWire(party.campaign)
  const reveal = campaignRevealSummary(party.campaign)
  const partyPosition = campaignPartyPosition(party.campaign)
  const recommended = campaignRecommendation(party.campaign)
  const suggestions = Object.entries(party.campaign.suggestions ?? {})
    .filter(([seat]) => !!optionalPartyMember(party, Number(seat)))
    .map(([seat, choice]) => ({ seat: Number(seat), ...choice }))
    .sort((a, b) => a.seat - b.seat)
  const choice = party.campaign.selection
  const selection = choice && choice.seat === party.leader ? { ...choice } : null
  const hasResume = isLeader && parked.some(attempt => attempt.resumable)
  const hasRetry = isLeader && (stage === 'map' ? parked.some(attempt => attempt.retryable) : !!current?.retryable)
  const currentOutcome = run.attempt?.outcome ? { ...run.attempt.outcome } : null
  const currentDestination = run.attempt
    ? findCampaignDestination(run.attempt.destination, run.attempt.variant) : null
  const currentCanMapReturn = stage === 'result' && isLeader
  const canAbandonCurrent = ['briefing', 'active', 'result'].includes(stage) && !!run.attempt
  const canEndSession = !!currentDestination?.practice && stage === 'active' && !!run.game
  const allowed = {
    launch: isLeader && stage === 'map',
    resume: stage === 'map' && hasResume,
    suspend: isLeader && (stage === 'active' || stage === 'briefing') && !!run.attempt,
    endSession: isLeader && canEndSession,
    abandon: isLeader && ((stage === 'map' && parked.length > 0) || canAbandonCurrent),
    retry: stage === 'map' || stage === 'result' ? hasRetry : false,
    restart: isLeader && stage === 'result' && destinationUnlocked(currentDestination, party.campaign),
    mapReturn: isLeader && currentCanMapReturn,
    ready: stage === 'briefing' && isMember,
    transferLeader: isLeader,
    difficulty: isLeader && stage === 'map',
    suggest: stage === 'map' && isMember,
    select: isLeader && stage === 'map',
    preference: isMember,
    companions: isMember,
    swap: isMember,
  }
  const reasons = {
    launch: !isLeader ? 'leaderOnly' : availableDestinations.length ? null : 'noDestination',
    resume: !isLeader ? 'leaderOnly' : hasResume ? null : 'noAttempt',
    suspend: !isLeader ? 'leaderOnly' : stage === 'active' || stage === 'briefing' ? null : 'stage',
    endSession: !isLeader ? 'leaderOnly' : canEndSession ? null : 'stage',
    abandon: !isLeader ? 'leaderOnly' : allowed.abandon ? null : 'noAttempt',
    retry: !isLeader ? 'leaderOnly' : hasRetry ? null : 'noAttempt',
    restart: !isLeader ? 'leaderOnly' : stage !== 'result' ? 'stage' : allowed.restart ? null : 'locked',
    mapReturn: !isLeader ? 'leaderOnly' : stage === 'result' ? null : 'stage',
    ready: stage === 'briefing' ? (isMember ? null : 'leaderOnly') : 'stage',
    transferLeader: !isLeader ? 'leaderOnly'
      : members.some(member => !member.bot && member.online && member.seat !== viewerSeat) ? null : 'noTarget',
    difficulty: !isLeader ? 'leaderOnly' : stage === 'map' ? null : 'stage',
    suggest: stage === 'map' ? (isMember ? null : 'leaderOnly') : 'stage',
    select: !isLeader ? 'leaderOnly' : stage === 'map' ? null : 'stage',
  }
  return {
    party: {
      version: party.version,
      leader: party.leader,
      difficulty: party.difficulty,
      members,
      campaign: {
        version: party.campaign.version,
        unlocked: party.campaign.unlocked.slice(),
        records: structuredClone(party.campaign.records),
        attempts: Object.fromEntries(Object.entries(party.campaign.attempts)
          .map(([key, attempt]) => [key, campaignAttemptWire(attempt)])),
        reveals: structuredClone(party.campaign.reveals ?? {}),
        suggestions: structuredClone(party.campaign.suggestions ?? {}),
        selection: party.campaign.selection ? { ...party.campaign.selection } : null,
      },
    },
    geographyVersion: CAMPAIGN_GEOGRAPHY_VERSION,
    roads,
    milestones,
    reveal,
    partyPosition,
    recommended,
    suggestions,
    selection,
    allowed,
    transfers: isLeader
      ? members.filter(member => !member.bot && member.online && member.seat !== viewerSeat).map(member => member.seat)
      : [],
    reasons,
    destinations,
    attempts: parked,
    currentAttempt: current,
    briefing: campaignBriefingFor(run.attempt?.destination),
    briefingReplay: !!run.attempt && campaignHasVictory(party.campaign, run.attempt.destination),
    ready: stage === 'briefing'
      ? members.filter(member => member.bot ||
        (member.online && run.ready?.has(member.seat))).map(member => member.seat)
      : [],
    outcome: currentOutcome,
  }
}

function clearCampaignLeaderTimer(run) {
  if (!run.leaderTimer) return
  clearTimeout(run.leaderTimer)
  run.leaderTimer = null
}
function electCampaignLeader(run) {
  const humans = campaignConnectedSeats(run)
  if (!humans.length) {
    if (run.party.leader == null) return false
    run.party.leader = null
    return true
  }
  const since = seat => run.connectedSince?.get(seat) ?? Number.POSITIVE_INFINITY
  const next = humans.slice().sort((a, b) => since(a) - since(b) || a - b)[0]
  if (run.party.leader === next) return false
  run.party.leader = next
  return true
}
function scheduleCampaignLeaderCheck(run) {
  clearCampaignLeaderTimer(run)
  const timer = setTimeout(() => {
    if (run.leaderTimer !== timer) return
    run.leaderTimer = null
    if (runs.get(run.id) !== run) return
    const leader = run.party.leader
    if (leader != null && seatOnline(run, leader)) return
    if (!electCampaignLeader(run)) return
    invalidateRun(run)
    broadcast(run)
    saveNow()
  }, PRESENCE_AWAY_MS)
  timer.unref?.()
  run.leaderTimer = timer
}
function noteCampaignConnect(run, seat) {
  const others = campaignConnectedSeats(run).filter(id => id !== seat)
  if (!run.connectedSince?.has(seat)) run.connectedSince?.set(seat, Date.now())
  if (!others.length) {
    clearCampaignLeaderTimer(run)
    if (run.party.leader !== seat) {
      run.party.leader = seat
      invalidateRun(run)
    }
    return
  }
  const leader = run.party.leader
  const leaderMember = leader == null ? null : partyMember(run.party, leader)
  if (!leaderMember || leaderMember.bot) {
    if (electCampaignLeader(run)) invalidateRun(run)
  } else if (leader === seat) {
    clearCampaignLeaderTimer(run)
  } else if (!seatOnline(run, leader) && !run.leaderTimer) {
    scheduleCampaignLeaderCheck(run)
  }
}

function campaignPartyCommand(run, seat, command) {
  const { kind } = command
  const party = run.party
  if (kind === 'transferLeader') {
    if (party.leader !== seat) return 'Leader only'
    const target = command.target
    if (!Number.isInteger(target) || target === seat) return 'Choose another player'
    const member = partyMember(party, target)
    if (!member || member.bot) return 'Choose another player'
    if (!seatOnline(run, target)) return 'That player is not connected'
    party.leader = target
    clearCampaignLeaderTimer(run)
    return
  }
  if (kind === 'difficulty') {
    if (party.leader !== seat) return 'Leader only'
    if (run.stage !== 'map') return 'Action unavailable'
    const difficulty = command.difficulty
    if (typeof difficulty !== 'string' || !Object.hasOwn(rules.wave.difficulties ?? {}, difficulty))
      return 'Unknown difficulty'
    party.difficulty = difficulty
    return
  }
  if (kind === 'setPreference') {
    const member = partyMember(party, seat)
    if (!member || member.bot) return 'Choose another player'
    const preference = normalizeRolePreference(command.preference)
    if (preference === undefined) return 'Unknown preference'
    member.rolePreference = preference
    member.replacement = null
    return
  }
  if (kind === 'suggest' || kind === 'select') {
    if (run.stage !== 'map') return 'Action unavailable'
    const member = partyMember(party, seat)
    if (!member || member.bot) return 'Invalid action'
    if (kind === 'select' && party.leader !== seat) return 'Leader only'
    const destination = findCampaignDestination(command.destination, command.variant ?? 'standard')
    if (!destination) return 'Unknown destination'
    if (!destinationUnlocked(destination, party.campaign)) return 'Destination locked'
    const choice = { destination: destination.id, variant: destination.variant }
    party.campaign.suggestions ??= {}
    if (kind === 'select') party.campaign.selection = { seat, ...choice }
    else party.campaign.suggestions[String(seat)] = choice
    return
  }
  if (kind === 'devBoard') {
    if (!boardFixture || run.attempt) return 'Action unavailable'
    if (party.leader !== seat) return 'Leader only'
    if (command.fixture === null) {
      detachCampaignBoard(run)
      return
    }
    if (!['ravine', 'forest', 'ruins', 'camp'].includes(command.fixture)) return 'Unknown fixture'
    attachCampaignBoard(run, command.fixture)
    return
  }
  return 'Action unavailable'
}

function bumpCampaignTransition(run) {
  run.transition = (Number.isInteger(run.transition) ? run.transition : 0) + 1
  for (const session of run.sessions) {
    session.needsFull = true
    session.wireState = null
  }
}

function campaignParkedTarget(run, command) {
  const attempts = run.party.campaign.attempts
  if (command.attemptId !== undefined) {
    for (const [key, attempt] of Object.entries(attempts))
      if (attempt.id === command.attemptId && campaignCurrentMatches(attempt, command)) return { key, attempt }
    return null
  }
  if (command.destination != null) {
    const destination = findCampaignDestination(command.destination, command.variant)
    if (!destination) return null
    const key = attemptKey(destination.id, destination.variant)
    return attempts[key] ? { key, attempt: attempts[key] } : null
  }
  return null
}

function campaignCurrentMatches(attempt, command) {
  if (!attempt) return false
  if (command.attemptId !== undefined && command.attemptId !== attempt.id) return false
  if (command.destination != null) {
    const destination = findCampaignDestination(command.destination, command.variant)
    if (!destination || destination.id !== attempt.destination || destination.variant !== attempt.variant)
      return false
  } else if (command.variant != null && command.variant !== attempt.variant) return false
  return true
}

function applyCampaignReplacements(run, replacements) {
  for (const member of run.party.members)
    member.replacement = replacements.get(member.seat) ?? null
}

function campaignBriefingComplete(run) {
  const humans = campaignConnectedSeats(run)
  return humans.length > 0 && humans.every(seat => run.ready.has(seat))
}

function startCampaignBriefing(run) {
  run.stage = 'active'
  run.active = true
  run.started = true
  if (run.attempt) run.attempt.status = 'active'
  run.ready.clear()
  clearCampaignTransient(run.game)
  cancelAllIdle(run)
  run.swaps.clear()
  syncSeats(run)
  bumpCampaignTransition(run)
  invalidateRun(run)
}

function campaignLifecycleCommand(run, seat, command) {
  const { kind } = command
  const party = run.party
  const isLeader = party.leader === seat
  if (kind === 'launch') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'map') return 'Action unavailable'
    const destination = findCampaignDestination(command.destination, command.variant ?? 'standard')
    if (!destination) return 'Unknown destination'
    if (!destinationUnlocked(destination, party.campaign)) return 'Destination locked'
    const key = attemptKey(destination.id, destination.variant)
    if (party.campaign.attempts[key]) return 'Attempt exists'
    const seed = command.seed === undefined ? randomSeed() : command.seed
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return 'Invalid seed'
    let prepared
    try {
      prepared = prepareCampaignAttempt(run, destination, {
        seed, difficulty: party.difficulty, id: randomUUID(),
      })
    } catch {
      return 'Could not prepare destination'
    }
    applyCampaignReplacements(run, prepared.replacements)
    run.attempt = prepared.attempt
    run.game = prepared.game
    run.stage = 'briefing'
    run.active = false
    run.started = true
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    clearCampaignTransient(run.game)
    syncSeats(run)
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'ready') {
    if (run.stage !== 'briefing' || !run.attempt) return 'Action unavailable'
    const member = partyMember(party, seat)
    if (!member || member.bot) return 'Invalid action'
    const ready = command.ready !== false
    if (ready) run.ready.add(seat)
    else run.ready.delete(seat)
    if (campaignBriefingComplete(run)) startCampaignBriefing(run)
    return
  }
  if (kind === 'endSession') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'active' || !run.attempt || !run.game) return 'Action unavailable'
    if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
    const destination = findCampaignDestination(run.attempt.destination, run.attempt.variant)
    if (!destination?.practice) return 'Action unavailable'
    const terminal = campaignOutcome(run.attempt, run.game)
    const outcome = terminal ?? {
      result: 'ended',
      reason: destination.board === 'range' ? 'practice' : 'session',
    }
    ensureBattleStats(run.game)
    ensureBattlePlayers(run.game, run.party.members.map(member => member.seat))
    captureCampaignFromBoard(run)
    run.attempt.status = 'result'
    run.attempt.outcome = { ...outcome }
    updateAttemptProgress(run.attempt, run.game)
    const snapshot = snapshotState(run.game)
    run.attempt.checkpoint = snapshot.checkpoint ?? null
    commitCampaignPractice(run, run.attempt, outcome, Date.now(), { game: run.game })
    if (!run.attempt.rewards) run.attempt.rewards = { unlocked: [], record: null }
    run.stage = 'result'
    run.active = false
    run.started = true
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    clearCampaignTransient(run.game)
    bumpCampaignTransition(run)
    invalidateRun(run)
    run.lastPlayedAt = Date.now()
    return
  }
  if (kind === 'suspend') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'active' && run.stage !== 'briefing') return 'Action unavailable'
    if (!run.attempt || !run.game) return 'Action unavailable'
    if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
    const key = attemptKey(run.attempt.destination, run.attempt.variant)
    if (party.campaign.attempts[key]) return 'Attempt exists'
    clearCampaignTransient(run.game)
    captureCampaignFromBoard(run)
    let packed
    try {
      packed = packAttemptSnapshot(run.attempt, run.game, { status: 'suspended', outcome: null })
    } catch {
      return 'Could not prepare destination'
    }
    if (run.stage === 'briefing') packed.pendingBriefing = true
    party.campaign.attempts[key] = packed
    run.game = null
    run.attempt = null
    run.stage = 'map'
    run.active = false
    run.ready.clear()
    run.swaps.clear()
    cancelAllIdle(run)
    for (const member of party.members) member.replacement = null
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'resume') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'map') return 'Action unavailable'
    const target = campaignParkedTarget(run, command)
    if (!target) return 'No attempt'
    if (target.attempt.status !== 'suspended') return 'Attempt is not resumable'
    const destination = findCampaignDestination(target.attempt.destination, target.attempt.variant)
    if (!destination) return 'Unknown destination'
    if (target.attempt.compatibility !== 'legacy' && !destinationUnlocked(destination, party.campaign)) return 'Destination locked'
    const compatibility = target.attempt.compatibility === 'legacy' ? 'legacy' : null
    if (!compatibility && target.attempt.mode !== destination.mode) return 'Attempt is not resumable'
    let game
    try {
      game = restoreCampaignSnapshot(destination, target.attempt, target.attempt.difficulty, { compatibility })
    } catch {
      return 'Could not restore attempt'
    }
    applyCampaignToBoard(run, game)
    clearCampaignTransient(game)
    const replacements = reconcileCampaignBoard(run, game)
    if (campaignOutcome(target.attempt, game)) return 'Attempt is not resumable'
    delete party.campaign.attempts[target.key]
    applyCampaignReplacements(run, replacements)
    run.attempt = normalizeAttempt({
      version: 1, id: target.attempt.id,
      destination: target.attempt.destination, variant: target.attempt.variant,
      mode: target.attempt.mode, seed: target.attempt.seed, difficulty: target.attempt.difficulty,
      ...(compatibility ? { compatibility } : {}),
      status: target.attempt.pendingBriefing ? 'briefing' : 'active', outcome: null,
      objectives: target.attempt.objectives, counters: target.attempt.counters,
      committed: false,
    })
    run.game = game
    updateAttemptProgress(run.attempt, game)
    run.stage = run.attempt.status
    run.active = run.stage === 'active'
    run.started = true
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    syncSeats(run)
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'retry') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'result' && run.stage !== 'map') return 'Action unavailable'
    let targetAttempt
    let targetKey
    if (run.stage === 'result') {
      if (!run.attempt || !run.game) return 'Action unavailable'
      if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
      if (run.attempt.outcome?.result === 'victory' || run.attempt.outcome?.result === 'ended')
        return 'Action unavailable'
      targetAttempt = run.attempt
      targetKey = attemptKey(targetAttempt.destination, targetAttempt.variant)
    } else {
      const target = campaignParkedTarget(run, command)
      if (!target) return 'No attempt'
      if (target.attempt.status !== 'defeated') return 'Attempt is not resumable'
      targetAttempt = target.attempt
      targetKey = target.key
    }
    const destination = findCampaignDestination(targetAttempt.destination, targetAttempt.variant)
    if (!destination) return 'Unknown destination'
    if (targetAttempt.compatibility !== 'legacy' && !destinationUnlocked(destination, party.campaign)) return 'Destination locked'
    const checkpoint = run.stage === 'result'
      ? snapshotState(run.game).checkpoint ?? targetAttempt.checkpoint
      : targetAttempt.checkpoint
    if (!checkpoint || !isPlainRecord(checkpoint)) return 'No checkpoint'
    const compatibility = targetAttempt.compatibility === 'legacy' ? 'legacy' : null
    let game
    try {
      game = restoreCampaignSnapshot(destination, {
        seed: targetAttempt.seed, game: checkpoint, checkpoint,
      }, targetAttempt.difficulty, { compatibility })
    } catch {
      return 'Could not restore attempt'
    }
    applyCampaignToBoard(run, game)
    clearCampaignTransient(game)
    const replacements = reconcileCampaignBoard(run, game, { clearAllOrders: true })
    if (run.stage === 'map') delete party.campaign.attempts[targetKey]
    applyCampaignReplacements(run, replacements)
    run.attempt = normalizeAttempt({
      version: 1, id: targetAttempt.id,
      destination: targetAttempt.destination, variant: targetAttempt.variant,
      mode: targetAttempt.mode, seed: targetAttempt.seed, difficulty: targetAttempt.difficulty,
      ...(compatibility ? { compatibility } : {}),
      status: 'active', outcome: null, objectives: targetAttempt.objectives,
      counters: targetAttempt.counters, committed: false,
    })
    run.game = game
    updateAttemptProgress(run.attempt, game)
    run.stage = 'active'
    run.active = true
    run.started = true
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    syncSeats(run)
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'restart') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'result' || !run.attempt) return 'Action unavailable'
    if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
    if (run.attempt.outcome?.result !== 'victory' && command.confirm !== true) return 'Confirmation required'
    const destination = findCampaignDestination(run.attempt.destination, run.attempt.variant)
    if (!destination) return 'Unknown destination'
    if (!destinationUnlocked(destination, party.campaign)) return 'Destination locked'
    const difficulty = command.difficulty ?? run.attempt.difficulty
    if (typeof difficulty !== 'string' || !Object.hasOwn(rules.wave.difficulties ?? {}, difficulty))
      return 'Unknown difficulty'
    const seed = command.seed === undefined ? randomSeed() : command.seed
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return 'Invalid seed'
    captureCampaignFromBoard(run)
    let prepared
    try {
      prepared = prepareCampaignAttempt(run, destination, {
        seed, difficulty, id: randomUUID(),
      })
    } catch {
      return 'Could not prepare destination'
    }
    applyCampaignReplacements(run, prepared.replacements)
    run.attempt = prepared.attempt
    run.game = prepared.game
    run.stage = 'briefing'
    run.active = false
    run.started = true
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    clearCampaignTransient(run.game)
    syncSeats(run)
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'abandon') {
    if (!isLeader) return 'Leader only'
    if (command.confirm !== true) return 'Confirmation required'
    if (run.stage === 'map') {
      const target = campaignParkedTarget(run, command)
      if (!target) return 'No attempt'
      delete party.campaign.attempts[target.key]
      run.swaps.clear()
      bumpCampaignTransition(run)
      return
    }
    if (!['briefing', 'active', 'result'].includes(run.stage) || !run.attempt) return 'Action unavailable'
    if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
    if (run.game) clearCampaignTransient(run.game)
    captureCampaignFromBoard(run)
    run.game = null
    run.attempt = null
    run.stage = 'map'
    run.active = false
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    for (const member of party.members) member.replacement = null
    bumpCampaignTransition(run)
    return
  }
  if (kind === 'mapReturn') {
    if (!isLeader) return 'Leader only'
    if (run.stage !== 'result' || !run.attempt || !run.game) return 'Action unavailable'
    if (!campaignCurrentMatches(run.attempt, command)) return 'Stale attempt'
    const key = attemptKey(run.attempt.destination, run.attempt.variant)
    const outcome = run.attempt.outcome
    if (!outcome) return 'Action unavailable'
    captureCampaignFromBoard(run)
    if (outcome.result !== 'victory' && outcome.result !== 'ended') {
      if (party.campaign.attempts[key]) return 'Attempt exists'
      let packed
      try {
        packed = packAttemptSnapshot(run.attempt, run.game, {
          status: 'defeated', outcome,
        })
      } catch {
        return 'Could not prepare destination'
      }
      party.campaign.attempts[key] = packed
    }
    run.game = null
    run.attempt = null
    run.stage = 'map'
    run.active = false
    run.ready.clear()
    cancelAllIdle(run)
    run.swaps.clear()
    for (const member of party.members) member.replacement = null
    bumpCampaignTransition(run)
    return
  }
  return 'Action unavailable'
}

function checkCampaignTerminal(run) {
  if (!isCampaignRun(run) || run.stage !== 'active' || !run.attempt || !run.game) return false
  const outcome = campaignOutcome(run.attempt, run.game)
  if (!outcome) return false
  const destination = findCampaignDestination(run.attempt.destination, run.attempt.variant)
  ensureBattleStats(run.game)
  ensureBattlePlayers(run.game, run.party.members.map(member => member.seat))
  captureCampaignFromBoard(run)
  run.attempt.status = 'result'
  run.attempt.outcome = { ...outcome }
  updateAttemptProgress(run.attempt, run.game)
  const snapshot = snapshotState(run.game)
  run.attempt.checkpoint = snapshot.checkpoint ?? null
  if (destination?.practice) commitCampaignPractice(run, run.attempt, outcome, Date.now(), { game: run.game })
  else commitCampaignVictory(run, run.attempt, outcome, Date.now(), { game: run.game })
  if (!run.attempt.rewards) run.attempt.rewards = { unlocked: [], record: null }
  run.stage = 'result'
  run.active = false
  run.started = true
  run.ready.clear()
  cancelAllIdle(run)
  run.swaps.clear()
  clearCampaignTransient(run.game)
  bumpCampaignTransition(run)
  invalidateRun(run)
  run.lastPlayedAt = Date.now()
  return true
}

// Connected tabs plus deployed seats still inside their disconnect grace period.
function rosterFor(run) {
  if (isCampaignRun(run)) return campaignRosterFor(run)
  const game = run.game
  const world = worldNumber(game)
  const range = isSprengplatz(game)
  const act1 = isAct1(game)
  const usage = act1 && act1Battlefield(game) ? act1TeamUsage(game) : null
  const teamSlots = usage ? { used: usage.used, cap: usage.cap, queued: usage.queued } : null
  const shareUsage = usesBuildingShares(game) ? buildingSlotUsage(game) : null
  const shares = shareUsage?.scope.active ? shareUsage : null
  const shareTeam = shares ? {
    used: shares.team.used, cap: shares.team.cap,
    built: shares.team.built, reserved: shares.team.reserved,
    queued: shares.team.reserved,
    free: shares.team.free, excess: shares.team.excess,
  } : null
  const party = new Map()
  for (const h of game.party ?? [])
    if (Number.isInteger(h.player) && h.player > 0) party.set(h.player, h)
  if (isMaulMatch(game) && !game.maul.captain?.enabled)
    for (const h of game.maul.rival.party ?? [])
      if (Number.isInteger(h.player) && h.player > 0) party.set(h.player, h)
  const seats = new Map()
  for (const session of run.sessions) seats.set(session.seat, true)
  for (const seat of run.bots.keys()) seats.set(seat, true)
  for (const seat of party.keys()) if (!seats.has(seat)) seats.set(seat, false)
  // A stopped run keeps its named human seats as waiting slots for the room.
  if (!run.active) {
    for (const [seat, name] of run.names) {
      if (name && !run.bots.has(seat) && !seats.has(seat)) seats.set(seat, false)
    }
  }
  return [...seats.entries()].sort((a, b) => a[0] - b[0]).map(([seat, online]) => {
    const h = party.get(seat)
    const bot = run.bots.has(seat)
    const warden = !!h && Number.isInteger(h.type) && h.type >= 0
    return {
      seat,
      name: bot ? 'AI ' + seat : run.names.get(seat) ?? '',
      skin: bot ? '' : run.skins?.get(seat) ?? '',
      bot,
      waiting: !online && !bot,
      ready: !run.active && !bot && online ? run.ready.has(seat) : undefined,
      swapFrom: requestFor(run, seat),
      online,
      ...seatInfo(h),
      dead: !!h && (h.respawn !== 0 || !(h.hp > 0)),
      respawn: h && h.respawn > 0 ? Math.ceil(h.respawn / 20) : 0,
      slots: shares
        ? (h && shares.bySeat.has(seat) ? {
            ...shares.bySeat.get(seat), queued: shares.bySeat.get(seat).reserved, team: shareTeam,
          } : null)
        : range
          ? null
          : act1
            ? teamSlots
            : (h && !game.camp ? { used: builtBuilds(game, seat), cap: buildingCap(game, seat) } : null),
      inventory: warden && Array.isArray(h.inventory)
        ? h.inventory.map(id => Number.isInteger(id) && id > 0 ? id : null)
        : null,
      world,
      stats: killStatsFor(game, seat, world),
    }
  })
}
function runInfo(run) {
  if (isCampaignRun(run)) {
    const game = run.game
    return {
      id: run.id,
      name: run.name,
      mode: 'campaign',
      difficulty: run.party.difficulty,
      blueprint: false,
      area: game?.area ?? null,
      depth: game?.depth ?? 0,
      worldId: game ? worldDefFor(game)?.id ?? null : null,
      worldName: game ? worldLabelFor(game) : null,
      frontier: game?.frontier ?? null,
      world: game ? worldNumber(game) : 0,
      phase: game?.phase ?? 'map',
      stage: run.stage,
      transition: run.transition,
      destination: run.attempt?.destination ?? null,
      variant: run.attempt?.variant ?? null,
      attemptId: run.attempt?.id ?? null,
      outcome: run.attempt?.outcome ? { ...run.attempt.outcome } : null,
      leader: run.party.leader,
      campaign: true,
      active: run.stage === 'active' ? run.active : false,
      started: !!run.started,
      players: run.sessions.size,
      roster: rosterFor(run),
      createdAt: run.createdAt,
      lastPlayedAt: run.lastPlayedAt,
      playedMs: Math.round(run.playedMs),
      createdBy: run.createdBy,
      lastPlayedBy: run.lastPlayedBy,
    }
  }
  return {
    id: run.id,
    name: run.name,
    mode: run.game.mode,
    difficulty: run.game.difficulty ?? 'normal',
    blueprint: run.game.blueprint === true,
    area: run.game.area,
    depth: run.game.depth,
    worldId: worldDefFor(run.game)?.id ?? null,
    worldName: worldLabelFor(run.game),
    frontier: run.game.frontier,
    world: worldNumber(run.game),
    phase: run.game.phase,
    active: run.active,
    started: !!run.started,
    players: run.sessions.size,
    roster: rosterFor(run),
    createdAt: run.createdAt,
    lastPlayedAt: run.lastPlayedAt,
    playedMs: Math.round(run.playedMs),
    createdBy: run.createdBy,
    lastPlayedBy: run.lastPlayedBy,
  }
}
function invalidateRun(run) {
  run.savedJson = null
}
function attachCampaignBoard(run, fixture) {
  captureCampaignFromBoard(run)
  run.swaps.clear()
  const game = fresh('endless', 1, undefined, run.party.difficulty, fixture)
  applyCampaignToBoard(run, game)
  const replacements = reconcileCampaignBoard(run, game)
  applyCampaignReplacements(run, replacements)
  for (const seat of run.bots.keys()) run.bots.set(seat, null)
  run.game = game
  run.attempt = null
  run.stage = 'active'
  run.active = true
  run.started = true
  run.ready.clear()
  clearCampaignTransient(game)
  cancelAllIdle(run)
  syncSeats(run)
  bumpCampaignTransition(run)
  invalidateRun(run)
}
function detachCampaignBoard(run) {
  if (run.game) clearCampaignTransient(run.game)
  captureCampaignFromBoard(run)
  run.game = null
  run.attempt = null
  run.stage = 'map'
  run.active = false
  run.ready.clear()
  cancelAllIdle(run)
  run.swaps.clear()
  for (const member of run.party.members) member.replacement = null
  bumpCampaignTransition(run)
  invalidateRun(run)
}
function serializeRun(run, catalog) {
  if (syncSeats(run)) run.savedJson = null
  if (run.savedJson != null && run.savedCatalog === catalog) return run.savedJson
  if (isCampaignRun(run)) {
    captureCampaignFromBoard(run)
    const saved = {
      id: run.id,
      name: run.name,
      createdAt: run.createdAt,
      lastPlayedAt: run.lastPlayedAt,
      playedMs: run.playedMs,
      createdBy: run.createdBy,
      lastPlayedBy: run.lastPlayedBy,
      catalog,
      serial: run.serial,
      kind: 'campaign',
      stage: run.stage,
      active: run.active,
      started: !!run.started,
      transition: run.transition,
      party: run.party,
      attempt: run.attempt ? (() => {
        const { game: _game, checkpoint: _checkpoint, ...meta } = run.attempt
        return meta
      })() : null,
      game: null,
      checkpoint: null,
    }
    if (run.game) {
      const snapshot = snapshotState(run.game, { clone: false })
      saved.game = snapshot.game
      saved.checkpoint = snapshot.checkpoint
    }
    run.savedJson = JSON.stringify(saved)
    run.savedCatalog = catalog
    return run.savedJson
  }
  const { game, checkpoint } = snapshotState(run.game, { clone: false })
  const saved = {
    id: run.id,
    name: run.name,
    createdAt: run.createdAt,
    lastPlayedAt: run.lastPlayedAt,
    playedMs: run.playedMs,
    createdBy: run.createdBy,
    lastPlayedBy: run.lastPlayedBy,
    catalog,
    serial: run.serial,
    active: run.active,
    started: !!run.started,
    bots: [...run.bots.keys()],
    names: Object.fromEntries(run.names),
    skins: Object.fromEntries(run.skins ?? []),
    game,
    checkpoint,
  }
  run.savedJson = JSON.stringify(saved)
  run.savedCatalog = catalog
  return run.savedJson
}
function writeStateText(file, data) {
  const temporary = file + '.tmp'
  try {
    writeFileSync(temporary, data)
    renameSync(temporary, file)
  } catch (error) {
    try { rmSync(temporary, { force: true }) } catch {}
    throw error
  }
}
function writeState() {
  try {
    const catalog = catalogKey()
    const list = [...runs.values()]
    const legacy = legacyFixture && list.some(run => !isCampaignRun(run))
    const version = legacy ? LEGACY_STATE_VERSION : stateVersion
    const saved = list.map(run => serializeRun(run, catalog))
    writeStateText(stateFile,
      '{"version":' + version + ',"runs":[' + saved.join(',') + '],"messages":' + JSON.stringify(messages) + '}')
  } catch (error) {
    console.warn('Could not save world state: ' + error.message)
  }
}
let saveTimer = null
function saveSoon() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    writeState()
  }, 200)
  saveTimer.unref?.()
}
function saveNow() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  writeState()
}
function serialFor(game, savedSerial) {
  let serial = Number.isInteger(savedSerial) && savedSerial >= 0 ? savedSerial : 0
  for (const id of [
    ...game.party.map(p => p.player),
    ...game.towers.map(t => t.owner),
  ])
    if (Number.isInteger(id) && id > serial) serial = id
  return serial
}
const isPlainRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

function prepareCampaignRun(saved, label) {
  if (!['map', 'briefing', 'active', 'result'].includes(saved.stage))
    throw new Error(label + ' has an unknown campaign stage')
  if (saved.stage === 'map' && saved.game != null)
    throw new Error(label + ' has a map stage with a saved board')
  if (saved.stage === 'map' && saved.checkpoint != null)
    throw new Error(label + ' has a map stage with a saved checkpoint')
  if (saved.stage === 'map' && saved.attempt != null)
    throw new Error(label + ' has a map stage with a saved attempt')
  if (saved.stage !== 'map' && !isPlainRecord(saved.game))
    throw new Error(label + ' has no saved game')
  if (saved.checkpoint != null && !isPlainRecord(saved.checkpoint))
    throw new Error(label + ' has an invalid checkpoint')
  if (saved.transition !== undefined &&
      (!Number.isInteger(saved.transition) || saved.transition < 0))
    throw new Error(label + ' has an invalid transition revision')
  const savedSerial = Number.isInteger(saved.serial) && saved.serial >= 0 ? saved.serial : 0
  let party
  try {
    party = normalizePartyRecord(saved.party, { serial: savedSerial })
  } catch (error) {
    throw new Error(label + ' has an invalid party record: ' + error.message)
  }
  for (const [key, attempt] of Object.entries(party.campaign.attempts)) {
    try {
      validateParkedAttempt(attempt)
    } catch (error) {
      throw new Error(label + ' has a corrupt parked attempt ' + key + ': ' + error.message)
    }
  }
  let game = null
  let attempt = null
  if (saved.stage !== 'map') {
    const savedGame = saved.game
    if (saved.attempt != null) {
      try {
        attempt = normalizeAttempt(saved.attempt)
      } catch (error) {
        throw new Error(label + ' has an invalid campaign attempt: ' + error.message)
      }
    }
    const destination = attempt ? findCampaignDestination(attempt.destination, attempt.variant) : null
    if (attempt?.compatibility === 'legacy' && !destination)
      throw new Error(label + ' has an unknown destination for its legacy attempt')
    let restored = false
    if (attempt?.compatibility === 'legacy') {
      try {
        game = restoreCompatibilitySnapshot({
          game: savedGame, checkpoint: saved.checkpoint ?? null,
        }, attempt.difficulty)
        restored = true
      } catch (error) {
        throw new Error(label + ' is invalid: could not be restored: ' + error.message)
      }
    } else {
      try {
        if (destination) {
          const legacy = savedGame.mode === 'endless' &&
            (destination.id === 'ravine' || destination.id === 'mosswood-pass')
          game = campaignBoardFor(destination, savedGame.seed ?? attempt.seed, attempt.difficulty, { legacy })
        } else {
          const resolved = resolveMode(savedGame.mode, savedGame.area, savedGame.world)
          if (!resolved) throw new Error(label + ' has an unknown mode or world')
          game = fresh(resolved.mode, 1, undefined, 'normal', resolved.area, resolved.world)
        }
      } catch (error) {
        throw new Error(label + ' could not be instantiated: ' + error.message)
      }
      try {
        restored = restoreState(game, { game: savedGame, checkpoint: saved.checkpoint ?? null })
      } catch (error) {
        throw new Error(label + ' could not be restored: ' + error.message)
      }
    }
    if (!restored) throw new Error(label + ' is invalid or has an invalid checkpoint')
    if (saved.attempt != null) {
      const expected = { briefing: 'briefing', active: 'active', result: 'result' }[saved.stage]
      if (attempt.status !== expected)
        throw new Error(label + ' has an attempt status that does not match its stage')
      if (saved.stage === 'result' && !attempt.outcome)
        throw new Error(label + ' has a result stage without an outcome')
      if (saved.stage !== 'active' && saved.checkpoint == null)
        throw new Error(label + ' has no checkpoint for its encounter')
    } else if (saved.stage === 'active') {
      // Older phase 1 campaigns saved a live fixture board without an attempt.
      attempt = normalizeAttempt({
        version: 1, id: 'legacy-attempt',
        destination: worldDefFor(game)?.id ?? 'ravine', variant: 'standard',
        mode: game.mode ?? 'endless', seed: game.seed ?? 1,
        difficulty: party.difficulty, status: 'active', outcome: null,
        objectives: [], counters: {}, committed: false,
      })
    } else {
      throw new Error(label + ' has no saved attempt')
    }
    game.difficulty = attempt.difficulty
    ensureBattleStats(game)
    ensureBattlePlayers(game, party.members.map(member => member.seat))
    attempt.checkpoint = snapshotState(game, { clone: false }).checkpoint ?? null
  }
  const now = Date.now()
  const name = cleanName(saved.name) || defaultName('campaign')
  const createdAt = Number.isFinite(saved.createdAt) ? saved.createdAt : now
  const lastPlayedAt = Number.isFinite(saved.lastPlayedAt) ? saved.lastPlayedAt : createdAt
  const playedMs = Number.isFinite(saved.playedMs) && saved.playedMs >= 0 ? saved.playedMs : 0
  const run = {
    id: saved.id,
    name, createdAt, lastPlayedAt, playedMs,
    createdBy: cleanNickname(saved.createdBy),
    lastPlayedBy: cleanNickname(saved.lastPlayedBy),
    kind: 'campaign',
    stage: saved.stage,
    transition: Number.isInteger(saved.transition) && saved.transition >= 0 ? saved.transition : 0,
    party,
    attempt,
    serial: partyRecordSerial(party, savedSerial),
    game,
    active: saved.stage === 'active' && saved.active === true,
    started: typeof saved.started === 'boolean' ? saved.started : true,
    ready: new Set(),
    names: new Map(),
    skins: new Map(),
    bots: new Map(),
    sessions: new Set(),
    idle: new Map(),
    swaps: new Map(),
    botTick: 0,
    connectedSince: new Map(),
    leaderTimer: null,
  }
  syncCampaignMaps(run)
  return run
}

function prepareRun(saved, label = 'Saved run') {
  if (!isPlainRecord(saved)) throw new Error(label + ' is not a run object')
  if (typeof saved.id !== 'string' || !saved.id.trim()) throw new Error(label + ' has no run id')
  if (saved.kind === 'campaign') return prepareCampaignRun(saved, label)
  if (!isPlainRecord(saved.game)) throw new Error(label + ' has no saved game')
  if (saved.checkpoint != null && !isPlainRecord(saved.checkpoint))
    throw new Error(label + ' has an invalid checkpoint')
  const savedGame = saved.game
  const resolved = resolveMode(savedGame.mode, savedGame.area, savedGame.world)
  if (!resolved) throw new Error(label + ' has an unknown mode or world')
  const { mode, area, world } = resolved
  let game
  try {
    game = fresh(mode, 1, undefined, 'normal', area, world)
  } catch (error) {
    throw new Error(label + ' could not be instantiated: ' + error.message)
  }
  let restored = false
  try {
    restored = restoreState(game, { game: savedGame, checkpoint: saved.checkpoint ?? null })
  } catch (error) {
    throw new Error(label + ' could not be restored: ' + error.message)
  }
  if (!restored) throw new Error(label + ' is invalid or has an invalid checkpoint')
  const now = Date.now()
  const name = cleanName(saved.name) || defaultName(mode, area, world)
  const createdAt = Number.isFinite(saved.createdAt) ? saved.createdAt : now
  const lastPlayedAt = Number.isFinite(saved.lastPlayedAt) ? saved.lastPlayedAt : createdAt
  const playedMs = Number.isFinite(saved.playedMs) && saved.playedMs >= 0
    ? saved.playedMs
    : Math.max(0, (game.tick ?? 0) * 50)
  const names = new Map()
  if (isPlainRecord(saved.names)) {
    for (const [key, value] of Object.entries(saved.names)) {
      const seat = Number(key)
      const nickname = cleanNickname(value)
      if (Number.isInteger(seat) && seat > 0 && nickname) names.set(seat, nickname)
    }
  }
  const skins = new Map()
  if (isPlainRecord(saved.skins)) {
    for (const [key, value] of Object.entries(saved.skins)) {
      const seat = Number(key)
      if (Number.isInteger(seat) && seat > 0 && typeof value === 'string') skins.set(seat, normalizeSkin(value))
    }
  }
  const createdBy = cleanNickname(saved.createdBy)
  const lastPlayedBy = cleanNickname(saved.lastPlayedBy)
  const started = typeof saved.started === 'boolean'
    ? saved.started
    : saved.active === true || (saved.playedMs ?? 0) > 0 || game.tick > 0 || game.wave > 0
  const run = {
    id: saved.id,
    name, createdAt, lastPlayedAt, playedMs, createdBy, lastPlayedBy, game,
    serial: serialFor(game, saved.serial),
    // The tick loop waits for a connection even when a live run was interrupted.
    active: saved.active === true,
    started,
    ready: new Set(),
    names,
    skins,
    sessions: new Set(),
    idle: new Map(),
  }
  initParty(run, saved.bots)
  syncSeats(run)
  return run
}

function migrateV4State(saved) {
  if (!Array.isArray(saved.runs))
    throw new Error('Format 4 saved world has no runs list')
  if (saved.messages !== undefined && !Array.isArray(saved.messages))
    throw new Error('Format 4 saved world has an invalid messages list')
  const now = Date.now()
  const converted = saved.runs.map((entry, index) => {
    const label = 'Format 4 saved run ' + (index + 1) +
      (isPlainRecord(entry) && typeof entry.id === 'string' && entry.id ? ' (' + entry.id + ')' : '')
    try {
      return convertSavedRun(entry, { now })
    } catch (error) {
      throw new Error(label + ' is invalid: ' + error.message)
    }
  })
  return {
    version: CAMPAIGN_STATE_VERSION,
    runs: converted,
    messages: saved.messages ?? [],
  }
}

function preserveMigrationBackup(raw) {
  const backupFile = stateFile + '.v' + PREVIOUS_STATE_VERSION + '.bak'
  let existing = null
  try {
    existing = readFileSync(backupFile)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (existing) {
    if (!existing.equals(raw))
      throw new Error('Migration backup already exists with different contents: ' + backupFile)
    return backupFile
  }
  writeStateText(backupFile, raw)
  return backupFile
}

function prepareLoadedState(saved, { requireCampaign = false } = {}) {
  if (!Array.isArray(saved.runs)) throw new Error('Saved world has no runs list')
  if (saved.messages !== undefined && !Array.isArray(saved.messages))
    throw new Error('Saved world has an invalid messages list')
  const prepared = []
  const ids = new Set()
  for (const [index, entry] of saved.runs.entries()) {
    const label = 'Saved run ' + (index + 1) +
      (isPlainRecord(entry) && typeof entry.id === 'string' && entry.id ? ' (' + entry.id + ')' : '')
    if (requireCampaign && (!isPlainRecord(entry) || entry.kind !== 'campaign'))
      throw new Error(label + ' is not a campaign run')
    const run = prepareRun(entry, label)
    if (ids.has(run.id)) throw new Error(label + ' duplicates another run id')
    ids.add(run.id)
    prepared.push(run)
  }
  const restoredMessages = []
  if (Array.isArray(saved.messages)) {
    for (const m of saved.messages.slice(-historyLimit)) {
      if (['chat', 'system', 'info', 'presence'].includes(m?.kind) && Number.isFinite(m.at) &&
          typeof m.text === 'string' && typeof m.player === 'string') restoredMessages.push(m)
    }
  }
  return { prepared, restoredMessages }
}

function applyLoadedState({ prepared, restoredMessages }) {
  for (const run of prepared) runs.set(run.id, run)
  for (const m of restoredMessages) messages.push(m)
  return prepared.length
}

function loadCurrentState(saved, options) {
  return applyLoadedState(prepareLoadedState(saved, options))
}

function loadState() {
  let raw
  try {
    raw = readFileSync(stateFile)
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw new Error('Could not read saved world ' + stateFile + ': ' + error.message)
  }
  let saved
  try {
    saved = JSON.parse(raw.toString('utf8'))
  } catch (error) {
    throw new Error('Saved world ' + stateFile + ' is corrupt: invalid JSON (' + error.message + ')')
  }
  if (!isPlainRecord(saved))
    throw new Error('Saved world ' + stateFile + ' is corrupt: expected a JSON object')
  if (!Number.isInteger(saved.version))
    throw new Error('Saved world ' + stateFile + ' is corrupt: missing format version')
  if (saved.version > CAMPAIGN_STATE_VERSION)
    throw new Error('Saved world ' + stateFile + ' uses future format version ' + saved.version +
      '; this server supports format ' + CAMPAIGN_STATE_VERSION + '. Move or restore the file before restarting.')
  if (saved.version < PREVIOUS_STATE_VERSION)
    throw new Error('Saved world ' + stateFile + ' uses unsupported older format version ' + saved.version +
      '; only format ' + PREVIOUS_STATE_VERSION + ' can be migrated to ' + CAMPAIGN_STATE_VERSION +
      '. Move or restore the file before restarting.')
  if (saved.version === CAMPAIGN_STATE_VERSION) {
    stateVersion = CAMPAIGN_STATE_VERSION
    const count = loadCurrentState(saved, { requireCampaign: true })
    if (count) console.log('Restored ' + count + ' run' + (count === 1 ? '' : 's') + ' from ' + stateFile)
    return
  }
  if (saved.version !== LEGACY_STATE_VERSION)
    throw new Error('Saved world ' + stateFile + ' uses unsupported format version ' + saved.version +
      '; this server supports format ' + CAMPAIGN_STATE_VERSION + ' and ' + LEGACY_STATE_VERSION + '.')
  if (legacyFixture) {
    stateVersion = LEGACY_STATE_VERSION
    const count = loadCurrentState(saved)
    if (count) console.log('Restored ' + count + ' run' + (count === 1 ? '' : 's') + ' from ' + stateFile)
    return
  }
  const converted = migrateV4State(saved)
  const loaded = prepareLoadedState(converted, { requireCampaign: true })
  const catalog = catalogKey()
  const serialized = loaded.prepared.map(run => serializeRun(run, catalog))
  const body = '{"version":' + CAMPAIGN_STATE_VERSION + ',"runs":[' + serialized.join(',') +
    '],"messages":' + JSON.stringify(loaded.restoredMessages) + '}'
  const backupFile = preserveMigrationBackup(raw)
  writeStateText(stateFile, body)
  stateVersion = CAMPAIGN_STATE_VERSION
  const count = applyLoadedState(loaded)
  console.log('Restored ' + count + ' run' + (count === 1 ? '' : 's') + ' from ' + stateFile +
    ' (migrated format ' + LEGACY_STATE_VERSION + ' to ' + CAMPAIGN_STATE_VERSION +
    ', backup at ' + backupFile + ')')
}

try {
  loadState()
} catch (error) {
  console.error('Saved world rejected: ' + error.message)
  process.exit(1)
}
const CAMP_BOT_WIRE = [
  'team', 'slot', 'type', 'active', 'a', 'b', 'z', 'hp', 'respawn',
  'yaw', 'crouch', 'markTicks', 'markTeam', 'vulnTicks', 'vuln', 'player', 'task',
]
function wireFighter(fighter) {
  if (fighter?.type !== 'ranger') return fighter
  const copy = { ...fighter }
  delete copy.plan
  delete copy.input
  return copy
}
function wireBot(fighter) {
  const bot = {}
  for (const key of CAMP_BOT_WIRE) if (fighter[key] !== undefined) bot[key] = fighter[key]
  return bot
}
function maulWireFilter(game, seat, snapshot) {
  const m = game.maul
  if (!m) return snapshot
  const viewerSide = Number.isInteger(seat) ? maulSeatSide(game, seat) : 0
  const rival = { ...m.rival }
  if (viewerSide === 1) {
    snapshot.gold = 0
    delete snapshot.personalGold
  } else {
    rival.gold = 0
    delete rival.personalGold
  }
  const sides = m.sides.map((state, side) => ({
    ...state,
    orderSerial: side === viewerSide ? state.orderSerial : 0,
    orders: side === viewerSide ? state.orders.map(order => ({ ...order })) : [],
    requestIds: side === viewerSide ? [...(state.requestIds ?? [])] : [],
    launches: state.launches.map(launch => ({
      ...launch,
      orders: launch.orders.map(order => ({ ...order })),
    })),
  }))
  const captain = m.captain ? {
    enabled: !!m.captain.enabled,
    side: m.captain.side ?? 1,
    style: m.captain.style,
    difficulty: m.captain.difficulty,
  } : null
  snapshot.maul = {
    ...m,
    rival,
    sides,
    captain,
    seatSides: { ...(m.seatSides ?? {}) },
    timeline: (m.timeline ?? []).map(entry => ({ ...entry })),
  }
  return snapshot
}

function snapshotForWire(run, seat = null) {
  if (isCampaignRun(run) && run.stage === 'map') {
    const runWire = runInfo(run)
    runWire.playedMs = Math.floor(runWire.playedMs / 1000) * 1000
    runWire.lastPlayedAt = Math.floor(runWire.lastPlayedAt / 1000) * 1000
    const wire = partyWire(run, seat)
    return {
      stage: 'map',
      revision: run.transition,
      run: runWire,
      party: wire.party,
      allowed: wire.allowed,
      transfers: wire.transfers,
      reasons: wire.reasons,
      destinations: wire.destinations,
      attempts: wire.attempts,
      geographyVersion: wire.geographyVersion,
      roads: wire.roads,
      milestones: wire.milestones,
      reveal: wire.reveal,
      partyPosition: wire.partyPosition,
      recommended: wire.recommended,
      suggestions: wire.suggestions,
      selection: wire.selection,
      encounter: null,
      ready: [],
      outcome: null,
      players: run.sessions.size,
    }
  }
  const game = run.game
  const runWire = runInfo(run)
  runWire.playedMs = Math.floor(runWire.playedMs / 1000) * 1000
  runWire.lastPlayedAt = Math.floor(runWire.lastPlayedAt / 1000) * 1000
  const snapshot = { ...game, run: runWire, players: run.sessions.size }
  if (isCampaignRun(run)) {
    const wire = partyWire(run, seat, run.stage)
    snapshot.stage = run.stage
    snapshot.revision = run.transition
    snapshot.encounter = wire.currentAttempt
    if (run.stage === 'active') updateAttemptProgress(snapshot.encounter, game)
    snapshot.allowed = wire.allowed
    snapshot.reasons = wire.reasons
    snapshot.ready = wire.ready
    snapshot.outcome = wire.outcome
    snapshot.briefing = wire.briefing
    snapshot.briefingReplay = wire.briefingReplay
    snapshot.geographyVersion = wire.geographyVersion
    snapshot.roads = wire.roads
    snapshot.milestones = wire.milestones
    snapshot.reveal = wire.reveal
    snapshot.partyPosition = wire.partyPosition
    snapshot.recommended = wire.recommended
  }
  if (Array.isArray(snapshot.party)) snapshot.party = snapshot.party.map(wireFighter)
  if (snapshot.camp) snapshot.camp = { ...snapshot.camp, bots: (snapshot.camp.bots ?? []).map(wireBot) }
  // The suspended camp is only needed by the server to return to it later.
  delete snapshot.savedCamp
  if (snapshot.gatheringStorm) {
    const state = snapshot.gatheringStorm
    const wire = { ...state }
    delete wire.secret
    delete wire.schedule
    snapshot.gatheringStorm = wire
  }
  for (const branch of ['greatwood', 'threeWatches', 'forkedPath', 'ironwood']) {
    const state = snapshot[branch]
    if (!state || !Array.isArray(state.waves)) continue
    if (JSON.stringify(state.waves) === JSON.stringify(rules.wave?.[branch]?.waves ?? null)) {
      snapshot[branch] = { ...state }
      delete snapshot[branch].waves
    }
  }
  if (isMaulMatch(game)) maulWireFilter(game, seat, snapshot)
  return snapshot
}
const WIRE_NONE = Symbol('no wire change')
const WIRE_REPLACE = '__replace'
const WIRE_ARRAY = '__array'
const WIRE_STRING = '__string'
function roundWireNumber(value) {
  if (!Number.isFinite(value) || Number.isInteger(value) || Math.abs(value) >= 1e6) return value
  const rounded = Math.round(value * 1000) / 1000
  return rounded === 0 ? 0 : rounded
}
function deepWireClone(value) {
  if (typeof value === 'number') return roundWireNumber(value)
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const out = new Array(value.length)
    for (let i = 0; i < value.length; i++) out[i] = deepWireClone(value[i])
    return out
  }
  const out = {}
  for (const key of Object.keys(value)) out[key] = deepWireClone(value[key])
  return out
}
function diffRouteArray(previous, current) {
  if (!Array.isArray(previous) || !Array.isArray(current)) return { [WIRE_REPLACE]: deepWireClone(current) }
  const common = Math.min(previous.length, current.length)
  const changes = {}
  let changed = previous.length !== current.length
  for (let i = 0; i < common; i++) {
    if (previous[i] !== current[i]) {
      changes[i] = current[i]
      changed = true
    }
  }
  for (let i = common; i < current.length; i++) {
    changes[i] = current[i]
    changed = true
  }
  if (!changed) return WIRE_NONE
  const spec = { length: current.length }
  if (Object.keys(changes).length) spec.changes = changes
  return { [WIRE_ARRAY]: spec }
}
function diffWireNode(previous, current) {
  if (typeof current === 'number') {
    const value = roundWireNumber(current)
    return Object.is(value, previous) ? WIRE_NONE : { patch: value, next: value }
  }
  if (typeof current === 'string') {
    if (previous === current) return WIRE_NONE
    if (typeof previous === 'string' && previous.length === current.length && current.length >= 128) {
      const edits = []
      for (let i = 0; i < current.length; i++)
        if (previous[i] !== current[i]) edits.push(i, current[i])
      if (!edits.length) return WIRE_NONE
      if (edits.length * 4 < current.length)
        return { patch: { [WIRE_STRING]: edits }, next: current }
    }
    return { patch: current, next: current }
  }
  if (current === null || typeof current !== 'object')
    return Object.is(current, previous) ? WIRE_NONE : { patch: current, next: current }
  if (Array.isArray(current)) {
    if (!Array.isArray(previous)) {
      const value = deepWireClone(current)
      return { patch: { [WIRE_REPLACE]: value }, next: value }
    }
    const common = Math.min(previous.length, current.length)
    let changes = null
    let nextList = null
    let changed = previous.length !== current.length
    for (let i = 0; i < common; i++) {
      const diff = diffWireNode(previous[i], current[i])
      if (diff === WIRE_NONE) continue
      changed = true
      changes ??= {}
      nextList ??= previous.slice()
      changes[i] = diff.patch
      nextList[i] = diff.next
    }
    for (let i = common; i < current.length; i++) {
      changed = true
      changes ??= {}
      nextList ??= previous.slice()
      const value = deepWireClone(current[i])
      // New elements are full values, not recursive patches. In particular
      // a newly deployed player's orders must stay an array on the client.
      changes[i] = { [WIRE_REPLACE]: value }
      nextList[i] = value
    }
    if (!changed) return WIRE_NONE
    if (!nextList) nextList = previous.slice(0, current.length)
    else if (nextList.length !== current.length) nextList.length = current.length
    const spec = { length: current.length }
    if (changes && Object.keys(changes).length) spec.changes = changes
    return { patch: { [WIRE_ARRAY]: spec }, next: nextList }
  }
  if (previous === null || typeof previous !== 'object' || Array.isArray(previous)) {
    const value = deepWireClone(current)
    return { patch: { [WIRE_REPLACE]: value }, next: value }
  }
  const previousKeys = Object.keys(previous)
  const currentKeys = Object.keys(current)
  if (previousKeys.length !== currentKeys.length ||
      !currentKeys.every(key => Object.hasOwn(previous, key))) {
    const value = deepWireClone(current)
    return { patch: { [WIRE_REPLACE]: value }, next: value }
  }
  let patch = null
  let next = null
  for (const key of currentKeys) {
    const diff = diffWireNode(previous[key], current[key])
    if (diff === WIRE_NONE) continue
    patch ??= {}
    next ??= { ...previous }
    patch[key] = diff.patch
    next[key] = diff.next
  }
  return patch ? { patch, next } : WIRE_NONE
}
function diffWireState(previous, current, keys) {
  let patch = null
  let next = null
  for (const key of keys) {
    const previousValue = previous[key]
    const currentValue = current[key]
    if (key === 'next') {
      if (previousValue === currentValue) continue
      const diff = diffRouteArray(previousValue, currentValue)
      next ??= { ...previous }
      next.next = Array.isArray(currentValue) ? currentValue : deepWireClone(currentValue)
      if (diff !== WIRE_NONE) {
        patch ??= {}
        patch.next = diff
      }
      continue
    }
    const diff = diffWireNode(previousValue, currentValue)
    if (diff === WIRE_NONE) continue
    patch ??= {}
    next ??= { ...previous }
    patch[key] = diff.patch
    next[key] = diff.next
  }
  return { patch, next: next ?? previous }
}
function fullWireState(snapshot) {
  // The route table is replaced rather than edited in place, so keep its
  // reference for cheap identity checks instead of cloning 60k numbers.
  const rest = { ...snapshot }
  delete rest.next
  const state = deepWireClone(rest)
  if (Object.hasOwn(snapshot, 'next')) state.next = snapshot.next
  return state
}
// Snapshot fields are diffed recursively with structural sharing. Each session
// keeps the last snapshot it was sent, so a backpressured stream coalesces its
// changes into the next patch instead of receiving a full snapshot every tick.
function broadcast(run) {
  syncSeats(run)
  invalidateRun(run)
  if (!run.sessions.size) return
  if (isMaulMatch(run.game) || isCampaignRun(run)) {
    for (const session of [...run.sessions]) {
      if (session.res.writableNeedDrain) {
        // Keep a pending full baseline for the next drain, even mid-replacement.
        if (!session.flushOnDrain) {
          session.flushOnDrain = true
          session.res.once('drain', () => {
            session.flushOnDrain = false
            if (run.sessions.has(session)) broadcast(run)
          })
        }
        continue
      }
      const snapshot = snapshotForWire(run, session.seat)
      const keys = Object.keys(snapshot)
      const previous = session.wireState
      const sameKeys = !!previous && Object.keys(previous).length === keys.length &&
        keys.every(key => Object.hasOwn(previous, key))
      if (session.needsFull || !sameKeys) {
        const fullState = fullWireState(snapshot)
        try {
          session.res.write('data: ' + JSON.stringify(fullState) + '\n\n')
          session.needsFull = false
          session.wireState = fullState
        } catch {
          session.needsFull = true
          session.wireState = null
        }
        continue
      }
      const result = diffWireState(previous, snapshot, keys)
      if (result.patch) {
        try {
          session.res.write('data: {"__patch":' + JSON.stringify(result.patch) + '}\n\n')
          session.wireState = result.next
        } catch {
          session.needsFull = true
          session.wireState = null
        }
      } else if (result.next !== previous) {
        session.wireState = result.next
      }
    }
    return
  }
  const snapshot = snapshotForWire(run)
  const keys = Object.keys(snapshot)
  let full = null
  let fullState = null
  const getFullState = () => fullState ??= fullWireState(snapshot)
  const fullMessage = () => full ??= 'data: ' + JSON.stringify(getFullState()) + '\n\n'
  let cachedPrevious = null
  let cachedResult = null
  let cachedMessage
  const loadDiff = previous => {
    if (previous !== cachedPrevious) {
      cachedPrevious = previous
      cachedResult = diffWireState(previous, snapshot, keys)
      cachedMessage = undefined
    }
    if (cachedMessage === undefined)
      cachedMessage = cachedResult.patch
        ? 'data: {"__patch":' + JSON.stringify(cachedResult.patch) + '}\n\n'
        : null
    return { result: cachedResult, message: cachedMessage }
  }
  for (const session of run.sessions) {
    if (session.res.writableNeedDrain) {
      // A catalog reload or first snapshot can fill the socket in a room
      // with no simulation ticks. Retry once the stream can take the update.
      if (!session.flushOnDrain) {
        session.flushOnDrain = true
        session.res.once('drain', () => {
          session.flushOnDrain = false
          if (run.sessions.has(session)) broadcast(run)
        })
      }
      continue
    }
    const previous = session.wireState
    const sameKeys = !!previous && Object.keys(previous).length === keys.length &&
      keys.every(key => Object.hasOwn(previous, key))
    if (session.needsFull || !sameKeys) {
      try {
        session.res.write(fullMessage())
        session.needsFull = false
        session.wireState = getFullState()
      } catch {
        session.needsFull = true
        session.wireState = null
      }
      continue
    }
    const { result, message } = loadDiff(previous)
    if (!message) {
      if (result.next !== previous) session.wireState = result.next
      continue
    }
    try {
      session.res.write(message)
      session.wireState = result.next
    } catch {
      session.needsFull = true
      session.wireState = null
    }
  }
}
let lastTickSave = 0
setInterval(() => {
  const now = Date.now()
  let ticked = false
  for (const run of runs.values()) {
    const game = run.game
    if (isCampaignRun(run)) {
      if (!game || !run.sessions.size || !run.active || run.stage !== 'active') continue
      syncSeats(run)
      if (game.paused) {
        if (checkCampaignTerminal(run)) {
          broadcast(run)
          saveNow()
          ticked = true
        }
        continue
      }
      if (game.phase !== 'lost' && !(game.camp && game.camp.winner !== null) &&
          !game.maul?.result) {
        playCompanions(run)
        step(game)
        run.playedMs += 50
        run.lastPlayedAt = now
      }
      const ended = checkCampaignTerminal(run)
      broadcast(run)
      if (ended) saveNow()
      ticked = true
      continue
    }
    if (!game || !run.sessions.size || !run.active || game.paused || game.phase === 'lost' ||
        (game.camp && game.camp.winner !== null)) continue
    syncSeats(run)
    playCompanions(run)
    step(game)
    run.playedMs += 50
    run.lastPlayedAt = now
    broadcast(run)
    ticked = true
  }
  if (ticked && now - lastTickSave >= TICK_SAVE_MS) {
    lastTickSave = now
    saveSoon()
  }
}, 50)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    // Sessions are runtime-only: serialize the stopped state so a restart
    // loads the same seats the next connected clients will derive.
    for (const run of runs.values()) run.sessions.clear()
    saveNow()
    process.exit(0)
  })

const seatTaken = (run, seat) => [...run.sessions].some(session => session.seat === seat)
function cancelIdle(run, seat) {
  const timers = run.idle.get(seat)
  if (!timers) return
  clearTimeout(timers.retreat)
  clearTimeout(timers.release)
  run.idle.delete(seat)
}
// A disconnected seat stays reserved. After 5s its character retreats to the
// nearest spawn; 10s later it is released so another player can choose it.
// Waiting rooms park characters instead, so a stopped run can show its old
// players and roles until the next session starts.
function scheduleIdle(run, seat) {
  if (!run.game || run.bots.has(seat) || !run.active) return
  cancelIdle(run, seat)
  const timers = {}
  timers.retreat = setTimeout(() => {
    if (run.idle.get(seat) !== timers || !run.active || seatTaken(run, seat) || runs.get(run.id) !== run) return
    if (!retreat(run.game, seat)) return
    run.lastPlayedAt = Date.now()
    broadcast(run)
    saveNow()
  }, RETREAT_DELAY_MS)
  timers.release = setTimeout(() => {
    if (run.idle.get(seat) !== timers || runs.get(run.id) !== run) return
    run.idle.delete(seat)
    if (!run.active || seatTaken(run, seat)) return
    depart(run.game, seat)
    run.lastPlayedAt = Date.now()
    broadcast(run)
    saveNow()
  }, RETREAT_DELAY_MS + RELEASE_DELAY_MS)
  run.idle.set(seat, timers)
}
function cancelAllIdle(run) {
  for (const seat of [...run.idle.keys()]) cancelIdle(run, seat)
}
// Leave the waiting room and let the simulation tick. Waiting humans who did
// not arrive give up their parked character now; their named seat remains
// claimable by a returning browser, or can be filled by AI in the room.
function startRoom(run, seat) {
  if (run.active) return 'Run already started'
  const humans = [...new Set([...run.sessions].map(session => session.seat))]
    .filter(id => Number.isInteger(id) && id > 0)
  if (!humans.includes(seat)) return 'Reconnect to start'
  if (humans.some(id => !run.ready.has(id))) return 'Everyone must be ready first'
  const present = new Set(humans)
  for (const h of [...run.game.party]) {
    if (present.has(h.player) || run.bots.has(h.player)) continue
    cancelIdle(run, h.player)
    depart(run.game, h.player)
  }
  run.active = true
  run.started = true
  run.ready.clear()
  assignRoles(run)
  return
}
async function chooseSeat(run, requested, nickname = '') {
  const m = run.game?.maul
  const reserved = m?.captain?.enabled ? m.sides[m.captain.side].seat : null
  const usable = requested !== reserved && Number.isInteger(requested) && requested > 0 && requested <= run.serial && !run.bots.has(requested)
  if (usable && !seatTaken(run, requested)) return { seat: requested }
  if (usable) {
    // Give a reloading tab a moment to drop its previous connection, then
    // reclaim the remembered seat from the stale stream instead of minting
    // a second seat and stranding the player's character.
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50))
      if (!seatTaken(run, requested)) return { seat: requested }
    }
    return { seat: requested, replace: [...run.sessions].filter(session => session.seat === requested) }
  }
  if (nickname) {
    for (const [seat, name] of run.names) {
      if (seat === reserved || name !== nickname || seat > run.serial || run.bots.has(seat) || seatTaken(run, seat)) continue
      return { seat }
    }
  }
  if (run.serial + 1 === reserved) run.serial++
  return { seat: ++run.serial }
}
function removeRun(run) {
  clearCampaignLeaderTimer(run)
  for (const session of [...run.sessions]) {
    try {
      session.res.write('event: deleted\ndata: ' + run.id + '\n\n')
    } catch {}
    connections.delete(session.token)
    run.sessions.delete(session)
    try {
      session.res.end()
    } catch {}
  }
  for (const timers of run.idle.values()) {
    clearTimeout(timers.retreat)
    clearTimeout(timers.release)
  }
  run.idle.clear()
  runs.delete(run.id)
}

// Serve the public directory directly. New browser modules only need to live under
// public/ with one of these extensions; no server edit or allowlist is required.
const publicRoot = fileURLToPath(new URL('./public', import.meta.url))
const types = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
}
function collectFiles(dir, prefix = '/') {
  const files = {}
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const path = prefix + entry.name
    if (entry.isDirectory()) Object.assign(files, collectFiles(join(dir, entry.name), path + '/'))
    else if (Object.hasOwn(types, extname(entry.name))) files[path] = join(dir, entry.name)
  }
  return files
}
let files, assets, importMap
function refreshPublicFiles() {
  const next = { ...collectFiles(publicRoot), '/': join(publicRoot, 'index.html') }
  if (files && Object.keys(next).length === Object.keys(files).length &&
      Object.keys(next).every(path => Object.hasOwn(files, path))) return false
  files = next
  // Hash every browser asset so restarts and reloads never mix old client modules with new server state.
  const hash = createHash('sha256')
  for (const path of Object.keys(files).sort()) {
    hash.update(path)
    hash.update(readFileSync(files[path]))
  }
  assets = hash.digest('hex').slice(0, 12)
  importMap = '<script type="importmap">' + JSON.stringify({
    imports: Object.fromEntries(
      Object.keys(files).filter(path => path.endsWith('.js')).map(path => [path, path + '?v=' + assets]),
    ),
  }) + '</script>'
  return true
}
refreshPublicFiles()
const route = async (req, res) => {
  const reply = (status, msg) => {
    res.writeHead(status)
    res.end(msg)
  }
  const replyActionError = (status, error) => {
    const payload = serverErrorPayload(error)
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(payload))
  }
  const url = new URL(req.url, 'http://localhost')
  if (!allowedRequestHost(req)) return reply(400, 'Bad host')
  if (req.method === 'POST' && url.pathname === '/login') {
    if (!AUTH_ENABLED) {
      res.writeHead(303, { Location: '/' })
      res.end()
      return
    }
    const ip = req.socket.remoteAddress ?? ''
    const now = Date.now()
    const failure = loginFailures.get(ip)
    if (failure?.blockedUntil > now) return sendLoginPage(res, 429, 'Too many attempts. Try again shortly.')
    let password = ''
    try {
      const body = await readBody(req, 2048)
      const type = req.headers['content-type'] ?? ''
      password = type.includes('application/json')
        ? String(JSON.parse(body).password ?? '')
        : new URLSearchParams(body).get('password') ?? ''
    } catch {
      return sendLoginPage(res, 400, 'Bad request')
    }
    if (!passwordMatches(password)) {
      const recent = failure && now - failure.at < 60000 ? failure.count : 0
      const count = recent + 1
      loginFailures.set(ip, { count, at: now, blockedUntil: count >= 8 ? now + 60000 : 0 })
      return sendLoginPage(res, 401, 'Wrong password')
    }
    loginFailures.delete(ip)
    const expires = Date.now() + AUTH_TTL_MS
    res.writeHead(303, {
      Location: '/',
      'Cache-Control': 'no-store',
      'Set-Cookie': authCookie(req, signedAuthValue(expires), Math.floor(AUTH_TTL_MS / 1000)),
    })
    res.end()
    return
  }
  if (req.method === 'POST' && url.pathname === '/logout') {
    if (!sameOrigin(req)) return reply(403, 'Forbidden')
    res.writeHead(303, {
      Location: '/',
      'Cache-Control': 'no-store',
      'Set-Cookie': authCookie(req, '', 0),
    })
    res.end()
    return
  }
  if (!authenticated(req)) {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html'))
      return sendLoginPage(res, 200)
    if (req.method === 'GET' && url.pathname === '/login') {
      res.writeHead(303, { Location: '/' })
      res.end()
      return
    }
    return reply(401, 'Login required')
  }
  if (req.method === 'GET' && url.pathname === '/login') {
    res.writeHead(303, { Location: '/' })
    res.end()
    return
  }
  if (req.method === 'GET' && url.pathname === '/messages') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    res.write('event: history\ndata: ' + JSON.stringify(messages) + '\n\n')
    keepAliveStream(res)
    const name = cleanNickname(url.searchParams.get('name'))
    readers.add(res)
    if (name) {
      let entry = presence.get(name)
      if (!entry) {
        entry = { count: 0, away: null }
        presence.set(name, entry)
        publish('presence', 'joined', name, { code: 'joined' })
      } else if (entry.away) {
        clearTimeout(entry.away)
        entry.away = null
      }
      entry.count++
    }
    res.on('close', () => {
      if (!readers.delete(res) || !name) return
      const entry = presence.get(name)
      if (!entry || --entry.count > 0) return
      // Keep a closed stream as away during the seat disconnect grace period so
      // a reload or brief reconnect does not announce that the player left.
      entry.away = setTimeout(() => {
        if (presence.get(name) !== entry || entry.count > 0) return
        presence.delete(name)
        publish('presence', 'left', name, { code: 'left' })
      }, PRESENCE_AWAY_MS)
      entry.away.unref?.()
    })
    return
  }
  if (req.method === 'POST' && url.pathname === '/messages') {
    if (!sameOrigin(req) || req.headers['content-type'] !== 'application/json')
      return reply(403, 'Forbidden')
    try {
      const body = JSON.parse(await readBody(req, 4096))
      const player = cleanNickname(body.player)
      const text = cleanText(body.text, 281)
      if (!player || !text || text.length > 280) return reply(400, 'Invalid chat message')
      if (text.toLowerCase() === '-invis') {
        const run = typeof body.run === 'string' ? runs.get(body.run) : null
        const rounds = invisibleRoundNumbers(run?.game).join(', ')
        publish('info', 'Invisible creeps come in rounds: ' + rounds + '.', player,
          { code: 'invisibleRounds', params: { rounds } })
        return reply(204, '')
      }
      publish('chat', text, player)
      return reply(204, '')
    } catch {
      return reply(400, 'Bad request')
    }
  }
  if (req.method === 'GET' && url.pathname === '/runs') {
    const list = [...runs.values()].filter(visibleRun).map(runInfo)
      .sort((a, b) => b.lastPlayedAt - a.lastPlayedAt || b.createdAt - a.createdAt)
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify({
      runs: list, auth: AUTH_ENABLED, campaign: !legacyFixture,
      difficulties: rules.wave.difficulties, modes, worlds: worldListForApi(),
    }))
    return
  }
  if (req.method === 'GET' && url.pathname === '/catalog') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(rules))
    return
  }
  if (req.method === 'POST' && url.pathname === '/runs') {
    if (!sameOrigin(req) || !(req.headers['content-type'] ?? '').startsWith('application/json'))
      return reply(403, 'Forbidden')
    try {
      const body = JSON.parse(await readBody(req, 8192))
      // Legacy mode and world aliases also start at the campaign map.
      if (!legacyFixture) {
        const requestedMode = body.mode ?? 'journey'
        if (requestedMode !== 'campaign' &&
            !resolveMode(requestedMode, body.area, body.world ?? body.map))
          return reply(400, requestedMode === 'endless' ? 'Unknown world' : 'Unknown mode')
        const difficulty = body.difficulty ?? 'normal'
        if (typeof difficulty !== 'string' || !Object.hasOwn(rules.wave.difficulties, difficulty)) return reply(400, 'Unknown difficulty')
        const now = Date.now()
        const run = {
          id: randomUUID(),
          name: cleanName(body.name) || defaultName('campaign'),
          createdAt: now,
          lastPlayedAt: now,
          playedMs: 0,
          createdBy: cleanNickname(body.player),
          lastPlayedBy: '',
          kind: 'campaign',
          stage: 'map',
          transition: 0,
          party: createPartyRecord({ difficulty }),
          attempt: null,
          game: null,
          serial: 0,
          active: false,
          started: true,
          ready: new Set(),
          names: new Map(),
          skins: new Map(),
          bots: new Map(),
          sessions: new Set(),
          idle: new Map(),
          swaps: new Map(),
          botTick: 0,
          connectedSince: new Map(),
          leaderTimer: null,
        }
        runs.set(run.id, run)
        publish('system', (run.createdBy || 'A player') + ' created “' + run.name + '”.', '', {
          code: 'createdRun',
          params: { player: run.createdBy || 'A player', name: run.name },
        })
        saveNow()
        res.writeHead(201, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(runInfo(run)))
        return
      }
      const requestedMode = body.mode ?? 'journey'
      const resolved = resolveMode(requestedMode, body.area, body.world ?? body.map)
      if (!resolved) return reply(400, requestedMode === 'endless' ? 'Unknown world' : 'Unknown mode')
      const { mode, area, world } = resolved
      const difficulty = body.difficulty ?? 'normal'
      if (!rules.wave.difficulties?.[difficulty]) return reply(400, 'Unknown difficulty')
      const blueprintAllowed = mode !== 'camp' && area !== 'camp' &&
        worldAllowsBlueprint(world ?? (mode === 'journey' ? 'ravine' : area))
      if (body.blueprint === true && !blueprintAllowed) {
        return reply(400, area === 'camp' || world === 'timberwatch'
          ? 'Timberwatch requires Rifleman' : 'Blueprint builder unavailable for this world')
      }
      const now = Date.now()
      const run = {
        id: randomUUID(),
        name: cleanName(body.name) || defaultName(mode, area, world),
        createdAt: now,
        lastPlayedAt: now,
        playedMs: 0,
        createdBy: cleanNickname(body.player),
        lastPlayedBy: '',
        game: fresh(mode, 1, undefined, difficulty, area, world),
        serial: 0,
        active: false,
        started: false,
        ready: new Set(),
        names: new Map(),
        skins: new Map(),
        sessions: new Set(),
        idle: new Map(),
      }
      initParty(run)
      runs.set(run.id, run)
      publish('system', (run.createdBy || 'A player') + ' created “' + run.name + '”.', '', {
        code: 'createdRun',
        params: { player: run.createdBy || 'A player', name: run.name },
      })
      saveNow()
      res.writeHead(201, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(runInfo(run)))
      return
    } catch {
      return reply(400, 'Bad request')
    }
  }
  const runMatch = /^\/runs\/([^/]+)$/.exec(url.pathname)
  if (runMatch && (req.method === 'PATCH' || req.method === 'DELETE')) {
    if (!sameOrigin(req)) return reply(403, 'Forbidden')
    let id
    try {
      id = decodeURIComponent(runMatch[1])
    } catch {
      return reply(400, 'Bad request')
    }
    const run = runs.get(id)
    if (!visibleRun(run)) return reply(404, 'Missing run')
    if (req.method === 'DELETE') {
      removeRun(run)
      saveNow()
      return reply(204, '')
    }
    if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
      return reply(403, 'Forbidden')
    try {
      const body = JSON.parse(await readBody(req, 4096))
      const name = cleanName(body.name)
      if (!name) return reply(400, 'Name required')
      run.name = name
      broadcast(run)
      saveNow()
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(runInfo(run)))
      return
    } catch {
      return reply(400, 'Bad request')
    }
  }
  if (req.method === 'GET' && url.pathname === '/events') {
    const runId = url.searchParams.get('run')
    if (!runId) {
      // Old clients that predate multiple runs reload into the new lobby.
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      res.write('event: reload\ndata: ' + assets + '\n\n')
      res.write('event: warning\ndata: Game updated · Refresh the page\n\n')
      res.end()
      return
    }
    const run = runs.get(runId)
    if (!visibleRun(run)) return reply(404, 'Missing run')
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
    if (url.searchParams.get('v') !== assets) {
      res.write('event: reload\ndata: ' + assets + '\n\n')
      res.write('event: warning\ndata: Game updated · Refresh the page\n\n')
      // A stale tab must reload before taking a seat. Its close would otherwise
      // stop a solo run before the updated page can reconnect.
      if (url.searchParams.has('v')) return res.end()
    }
    const token = randomUUID()
    const nickname = cleanNickname(url.searchParams.get('name'))
    const placement = await chooseSeat(run, Number(url.searchParams.get('seat')), nickname)
    if (res.destroyed) return
    const { seat } = placement
    if (isCampaignRun(run)) {
      const requestedSkin = url.searchParams.get('skin')
      let member = partyMember(run.party, seat)
      if (!member) {
        member = addPartyMember(run.party, {
          seat, bot: false, name: nickname,
          skin: normalizeSkin(requestedSkin || DEFAULT_SKIN),
          color: seatColor(seat), rolePreference: null, inventory: null, replacement: null,
        })
      } else {
        if (nickname) member.name = nickname
        if (requestedSkin) member.skin = normalizeSkin(requestedSkin)
        member.bot = false
      }
      syncCampaignMaps(run)
      if (nickname) run.lastPlayedBy = nickname
    } else if (nickname) {
      run.names.set(seat, nickname)
      run.skins.set(seat, normalizeSkin(url.searchParams.get('skin') || DEFAULT_SKIN))
      run.lastPlayedBy = nickname
    } else {
      run.names.delete(seat)
      run.skins.delete(seat)
    }
    const session = { token, run, seat, res, needsFull: true, wireState: null, controlSeq: {} }
    connections.set(token, session)
    run.sessions.add(session)
    for (const old of placement.replace ?? []) {
      if (old === session) continue
      connections.delete(old.token)
      run.sessions.delete(old)
      try {
        old.res.write('event: replaced\ndata: \n\n')
        old.res.end()
      } catch {}
    }
    if (isCampaignRun(run) && run.game &&
        (run.stage === 'active' || run.stage === 'briefing')) {
      const replacements = isMaulMatch(run.game)
        ? reconcileCampaignMaul(run.party, run.game)
        : reconcileCampaignBoard(run, run.game)
      applyCampaignReplacements(run, replacements)
      syncSeats(run)
      invalidateRun(run)
    }
    if (isCampaignRun(run)) {
      noteCampaignConnect(run, seat)
      cancelIdle(run, seat)
      if (run.stage === 'briefing' && run.attempt) {
        const member = partyMember(run.party, seat)
        if (member && !member.bot) {
          run.ready.add(seat)
          if (campaignBriefingComplete(run)) startCampaignBriefing(run)
        }
      }
      if (run.active && run.game && run.sessions.size === 1) {
        for (const h of run.game.party) if (h.player !== seat) scheduleIdle(run, h.player)
      }
    } else {
      if (run.active && run.sessions.size === 1) {
        // Start the disconnect grace period for teammates still reconnecting.
        for (const h of run.game.party) if (h.player !== seat) scheduleIdle(run, h.player)
      }
      cancelIdle(run, seat)
      if (!run.active) run.ready.add(seat)
    }
    res.write('event: seat\ndata: ' + seat + '\n\n')
    res.write('event: session\ndata: ' + token + '\n\n')
    sendCatalog(res)
    keepAliveStream(res)
    run.lastPlayedAt = Date.now()
    res.on('close', () => {
      if (connections.get(token) !== session) return
      connections.delete(token)
      run.sessions.delete(session)
      const player = run.game?.party.find(p => p.player === seat)
      if (player) {
        delete player.blueprintMove
        cancelPlayerHold(run.game, seat)
      }
      cancelSwaps(run, seat)
      if (runs.get(run.id) !== run) return
      if (isCampaignRun(run)) {
        if (!seatOnline(run, seat)) {
          run.connectedSince?.delete(seat)
          if (run.party.leader === seat) scheduleCampaignLeaderCheck(run)
        }
        if (!run.sessions.size) {
          if (run.stage !== 'active') run.active = false
          run.ready.clear()
          cancelAllIdle(run)
        } else if (run.active && run.game) scheduleIdle(run, seat)
        else {
          run.ready.delete(seat)
          if (run.stage === 'briefing' && campaignBriefingComplete(run)) startCampaignBriefing(run)
        }
        broadcast(run)
        saveNow()
        return
      }
      if (!run.sessions.size) {
        run.active = false
        run.ready.clear()
        cancelAllIdle(run)
      } else if (run.active) scheduleIdle(run, seat)
      else run.ready.delete(seat)
      broadcast(run)
      saveNow()
    })
    broadcast(run)
    saveNow()
    return
  }
  if (req.method === 'POST' && url.pathname === '/action') {
    if (
      req.headers.origin !== requestOrigin(req) ||
      req.headers['content-type'] !== 'application/json'
    )
      return replyActionError(403, 'Forbidden')
    let body = ''
    try {
      body = await readBody(req, 8192)
      const command = JSON.parse(body)
      const { token, kind } = command
      const session = connections.get(token)
      if (!session || runs.get(session.run.id) !== session.run) return replyActionError(403, 'Reconnect to play')
      const run = session.run
      const game = run.game
      if (isCampaignRun(run) && command.revision !== run.transition)
        return replyActionError(409, 'Stale revision')
      const channel = commandChannel(kind)
      if (channel && typeof command.seq === 'number' && Number.isFinite(command.seq)) {
        const last = session.controlSeq[channel]
        if (Number.isFinite(last) && command.seq <= last) return reply(204, '')
        session.controlSeq[channel] = command.seq
      }
      syncSeats(run)
      if (kind === 'skillInfo') {
        const { slot } = command
        const hero = game?.party.find(h => h.player === session.seat)
        if (!Number.isInteger(slot) || slot < 0 || slot > 3 ||
            !(hero?.type >= 0) || !skillRank(hero, slot)) return replyActionError(409, 'Learn this skill first')
        const seconds = Math.ceil(hero.cool[slot] / 20)
        const ability = 'QWER'[slot] + ' · ' + skillDef(hero, slot).name
        const params = {
          slot: 'QWER'[slot], skill: skillDef(hero, slot).name,
          skillId: skillId(hero, slot), run: run.name,
          ...(seconds ? { seconds } : {}),
        }
        publish('info', ability + (seconds ? ' ready in ' + seconds + 's' : ' ready') +
          ' · ' + run.name, run.names.get(session.seat) || 'Player ' + session.seat, {
          code: seconds ? 'skillReadyIn' : 'skillReady', params,
        })
        return reply(204, '')
      }
      if (kind === 'camera') return reply(204, '')
      if (kind === 'skin') {
        const skin = normalizeSkin(command.skin)
        if (isCampaignRun(run)) {
          const member = partyMember(run.party, session.seat)
          if (member && !member.bot) {
            member.skin = skin
            syncCampaignMaps(run)
          }
        } else if (run.names.has(session.seat)) run.skins.set(session.seat, skin)
        broadcast(run)
        saveSoon()
        return reply(204, '')
      }
      if (isCampaignRun(run)) {
        const campaignLifecycle = [
          'launch', 'ready', 'suspend', 'endSession', 'resume', 'retry', 'restart', 'abandon', 'mapReturn',
        ]
        const roundReady = kind === 'ready' && run.stage === 'active' && game?.gatheringStorm
        if (!roundReady && campaignLifecycle.includes(kind)) {
          const error = campaignLifecycleCommand(run, session.seat, command)
          if (error) return replyActionError(409, error)
          syncCampaignMaps(run)
          invalidateRun(run)
          const player = run.names.get(session.seat) || partyMember(run.party, session.seat)?.name
          if (player) run.lastPlayedBy = player
          run.lastPlayedAt = Date.now()
          broadcast(run)
          saveNow()
          return reply(204, '')
        }
        const campaignKinds = ['transferLeader', 'difficulty', 'setPreference', 'suggest', 'select', 'devBoard']
        if (campaignKinds.includes(kind)) {
          const error = campaignPartyCommand(run, session.seat, command)
          if (error) return replyActionError(409, error)
          syncCampaignMaps(run)
          invalidateRun(run)
          const player = run.names.get(session.seat) || partyMember(run.party, session.seat)?.name
          if (player) run.lastPlayedBy = player
          run.lastPlayedAt = Date.now()
          broadcast(run)
          saveNow()
          return reply(204, '')
        }
        const management = ['addBot', 'removeBot', 'swapRole', 'answerSwap'].includes(kind)
        if (run.stage !== 'active') {
          if (run.stage !== 'map' || !management)
            return replyActionError(409, 'Action unavailable')
          const error = partyAction(run, session.seat, command)
          if (error) return replyActionError(409, error)
          if (!run.party.leader) electCampaignLeader(run)
          syncCampaignMaps(run)
          invalidateRun(run)
          const player = run.names.get(session.seat) || partyMember(run.party, session.seat)?.name
          if (player) run.lastPlayedBy = player
          run.lastPlayedAt = Date.now()
          broadcast(run)
          saveNow()
          return reply(204, '')
        }
        if (!game) return replyActionError(409, 'Action unavailable')
        if (kind === 'mode') return replyActionError(409, 'Action unavailable')
      }
      if (kind === 'ready' && (!run.active || !game.gatheringStorm)) {
        if (run.active) return replyActionError(409, 'Run already started')
        if (command.ready === false) run.ready.delete(session.seat)
        else run.ready.add(session.seat)
        broadcast(run)
        saveSoon()
        return reply(204, '')
      }
      if (kind === 'startRun') {
        const error = startRoom(run, session.seat)
        if (error) return replyActionError(409, error)
        broadcast(run)
        saveNow()
        return reply(204, '')
      }
      const reloading = kind === 'reset' && game.phase === 'lost'
      const previousRules = rules
      if (reloading) {
        try {
          configure(readCatalog())
        } catch (error) {
          console.warn(error.message)
          for (const client of run.sessions)
            client.res.write('event: warning\ndata: Config rejected · Keeping previous rules\n\n')
        }
      }
      const management = ['addBot', 'removeBot', 'swapRole', 'answerSwap'].includes(kind)
      const receipt = kind === 'blueprint' && command.receipt === true ? { cells: [] } : undefined
      const error = management ? partyAction(run, session.seat, command)
        : act(game, command, undefined, session.seat, receipt)
      if (error) {
        if (reloading && rules !== previousRules) configure(previousRules)
        return replyActionError(409, error)
      }
      if (isCampaignRun(run) && management) {
        if (!run.party.leader) electCampaignLeader(run)
        if (run.game && isMaulMatch(run.game) &&
            (run.stage === 'active' || run.stage === 'briefing')) {
          const replacements = reconcileCampaignMaul(run.party, run.game)
          applyCampaignReplacements(run, replacements)
          syncSeats(run)
        }
        syncCampaignMaps(run)
      }
      // Switching an existing room can put a connected human in the default AI seat.
      if ((kind === 'mode' || kind === 'reset') && game.maul?.captain?.enabled) {
        const m = game.maul
        const captain = m.sides[m.captain.side]
        if (seatTaken(run, captain.seat)) {
          const builder = m.rival.party.find(h => h.player === captain.seat)
          delete m.seatSides[captain.seat]
          captain.seat = builder.player = run.serial + 1
          captain.seats = [captain.seat]
          m.seatSides[captain.seat] = captain.side
        }
      }
      if (['deploy', 'redeploy', 'reset', 'mode'].includes(kind)) cancelSwaps(run, session.seat)
      if (management || ['departGate', 'deploy', 'discover', 'reset', 'trade', 'chooseTrade', 'pickTrade', 'combine', 'combineRecipe', 'combineTowers', 'buildRecipe', 'recipe', 'placeRecipe', 'proposeRecipe', 'accept', 'acceptProposal', 'decline', 'declineProposal', 'dismantle', 'mark', 'markSquare', 'cancelRecipePlan', 'cancelRecipeOrder', 'cancelRecipe'].includes(kind)) assignRoles(run)
      const campaignEnded = isCampaignRun(run) && checkCampaignTerminal(run)
      invalidateRun(run)
      if (reloading) for (const client of run.sessions) sendCatalog(client.res)
      // Continuous controls and active-run move steering are reflected by the
      // next simulation tick; avoid a duplicate snapshot for every input.
      if (kind === 'campInput' || kind === 'blueprintMove' ||
          (kind === 'move' && run.active && !game.paused)) {
        return reply(204, '')
      }
      const player = run.names.get(session.seat)
      if (player) run.lastPlayedBy = player
      run.lastPlayedAt = Date.now()
      if (kind === 'reset' || kind === 'mode' || kind === 'pause' || campaignEnded) saveNow()
      else saveSoon()
      broadcast(run)
      if (receipt) {
        res.setHeader('Content-Type', 'application/json')
        return reply(200, JSON.stringify(receipt))
      }
      return reply(204, '')
    } catch {
      return replyActionError(400, 'Bad request')
    }
  }
  if (url.pathname === '/' || !Object.hasOwn(files, url.pathname)) refreshPublicFiles()
  if (!Object.hasOwn(files, url.pathname)) return reply(404, 'Missing')
  const file = files[url.pathname]
  res.setHeader('Content-Type', types[extname(file)])
  res.setHeader('Cache-Control', 'no-store')
  if (file === files['/']) {
    const html = (await readFile(file, 'utf8'))
      .replace(/href="(\/[^"]+\.css)"/g, 'href="$1?v=' + assets + '"')
      .replace(
        '<script type="module" src="/client.js"></script>',
        importMap + '\n  <script type="module" src="/client.js?v=' + assets + '"></script>',
      )
    res.end(html)
    return
  }
  res.end(await readFile(file))
}
const handler = (req, res) => {
  route(req, res).catch(error => {
    try {
      if (!res.headersSent) {
        res.writeHead(400)
        res.end('Bad request')
      } else if (!res.writableEnded) res.end()
    } catch {}
  })
}
const argValue = flag => {
  const index = args.indexOf(flag)
  const value = index === -1 ? undefined : args[index + 1]
  return value && !value.startsWith('--') ? value : undefined
}
const port = process.env.PORT !== undefined ? Number(process.env.PORT) : httpsRequested ? 8443 : 8080

let server
let tls = null
if (httpsRequested) {
  try {
    tls = await prepareTls({
      host: argValue('--https'),
      zone: argValue('--zone'),
      staging: args.includes('--staging'),
    })
  } catch (error) {
    console.error('Could not start HTTPS: ' + error.message)
    process.exit(1)
  }
  allowedHosts.add(tls.host)
  server = createHttpsServer({ key: tls.key, cert: tls.cert }, handler)
} else {
  server = createHttpServer(handler)
}
server.on('connection', socket => socket.setKeepAlive(true, 15000))

server.listen(port, httpsRequested || lanRequested ? '0.0.0.0' : '127.0.0.1', () => {
  if (httpsRequested) {
    const actual = server.address().port
    console.log('Bramblewatch at https://' + tls.host + (actual === 443 ? '' : ':' + actual))
  } else {
    console.log('Bramblewatch at http://127.0.0.1:' + server.address().port)
  }
})

if (httpsRequested) {
  const syncEvery = envDelay('BRAMBLEWATCH_IP_SYNC_MS', 15 * 60 * 1000)
  const certEvery = envDelay('BRAMBLEWATCH_CERT_CHECK_MS', 6 * 60 * 60 * 1000)
  if (syncEvery > 0) {
    let syncing = false
    setInterval(async () => {
      if (syncing) return
      syncing = true
      try {
        const address = await tls.syncAddress()
        if (address.action !== 'unchanged')
          console.log(`A record ${tls.host} -> ${address.ip} (${address.action}${address.previous ? ' from ' + address.previous : ''})`)
      } catch (error) {
        console.warn('Could not update A record: ' + error.message)
      } finally {
        syncing = false
      }
    }, syncEvery).unref?.()
  }
  if (certEvery > 0) {
    let renewing = false
    setInterval(async () => {
      if (renewing) return
      renewing = true
      try {
        const updated = await tls.renewCertificate()
        if (updated.renewed) server.setSecureContext({ key: updated.key, cert: updated.cert })
      } catch (error) {
        console.warn('Could not renew certificate: ' + error.message)
      } finally {
        renewing = false
      }
    }, certEvery).unref?.()
  }
}
