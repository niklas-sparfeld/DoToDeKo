// Authoritative per-encounter battle counters for party-map results.
// Only campaign boards carry this state. Counters are stored on the board so
// checkpoints restore them and fresh replays start from zero.
export const BATTLE_STATS_VERSION = 1
export const BATTLE_STAT_KEYS = Object.freeze([
  'kills', 'damage', 'leaks', 'despawns', 'friendlyKills',
  'sends', 'unitsSent', 'income', 'livesTaken', 'defended',
])

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validCount = value => Number.isFinite(value) && value >= 0
const cleanSeat = value => Number.isInteger(value) && value > 0 ? value : null

function emptyStatRow() {
  const row = {}
  for (const key of BATTLE_STAT_KEYS) row[key] = 0
  return row
}

export function emptyBattleStats() {
  return {
    version: BATTLE_STATS_VERSION,
    activeTicks: 0,
    team: emptyStatRow(),
    players: {},
  }
}

function normalizeRow(raw) {
  const row = emptyStatRow()
  if (!isRecord(raw)) return row
  for (const key of BATTLE_STAT_KEYS)
    if (validCount(raw[key])) row[key] = raw[key]
  return row
}

export function normalizeBattleStats(raw) {
  if (!isRecord(raw) || raw.version !== BATTLE_STATS_VERSION) return emptyBattleStats()
  const stats = emptyBattleStats()
  if (Number.isInteger(raw.activeTicks) && raw.activeTicks >= 0) stats.activeTicks = raw.activeTicks
  stats.team = normalizeRow(raw.team)
  if (isRecord(raw.players)) {
    for (const [key, value] of Object.entries(raw.players)) {
      if (!/^[1-9][0-9]*$/.test(key)) continue
      stats.players[key] = normalizeRow(value)
    }
  }
  return stats
}

export function validBattleStats(raw) {
  if (!isRecord(raw) || raw.version !== BATTLE_STATS_VERSION) return false
  if (!Number.isInteger(raw.activeTicks) || raw.activeTicks < 0) return false
  if (!isRecord(raw.team) || !isRecord(raw.players)) return false
  const validRow = row => isRecord(row) && BATTLE_STAT_KEYS.every(key => validCount(row[key]))
  if (!validRow(raw.team)) return false
  for (const [key, row] of Object.entries(raw.players)) {
    if (!/^[1-9][0-9]*$/.test(key) || !validRow(row)) return false
  }
  return true
}

export function ensureBattleStats(g) {
  if (!g || typeof g !== 'object') return null
  if (!g.battleStats || !validBattleStats(g.battleStats))
    g.battleStats = normalizeBattleStats(g.battleStats)
  return g.battleStats
}

export function ensureBattlePlayer(g, seat) {
  const stats = ensureBattleStats(g)
  if (!stats || !cleanSeat(seat)) return
  const key = String(seat)
  stats.players[key] ??= emptyStatRow()
}

export function ensureBattlePlayers(g, seats) {
  for (const seat of seats ?? []) ensureBattlePlayer(g, seat)
}

function bump(g, key, amount = 1, player = null, extra = null) {
  if (!g?.battleStats) return
  const stats = ensureBattleStats(g)
  const value = Number.isFinite(amount) && amount > 0 ? amount : 0
  if (!value) return
  stats.team[key] += value
  if (extra) stats.team[extra] += value
  const seat = cleanSeat(player)
  if (!seat) return
  const row = stats.players[String(seat)] ??= emptyStatRow()
  row[key] += value
  if (extra) row[extra] += value
}

export function recordBattleDamage(g, player, amount) {
  bump(g, 'damage', amount, player)
}

export function recordBattleKill(g, player, { defended = false } = {}) {
  bump(g, 'kills', 1, player, defended ? 'defended' : null)
}

export function recordBattleLeak(g, player = null) {
  bump(g, 'leaks', 1, player)
}

export function recordBattleDespawn(g, player = null) {
  bump(g, 'despawns', 1, player)
}

// Friendly-unit casualties stay separate from enemy deaths. In Maul this is a
// sent group killed on the rival board; player is the order issuer when known.
export function recordBattleFriendlyKill(g, player = null) {
  bump(g, 'friendlyKills', 1, player)
}

export function recordBattleSend(g, player, units = 1) {
  bump(g, 'sends', 1, player)
  bump(g, 'unitsSent', units, player)
}

export function recordBattleIncome(g, player, amount) {
  bump(g, 'income', amount, player)
}

export function recordBattleLivesTaken(g, player, amount) {
  bump(g, 'livesTaken', amount, player)
}

export function battleStatsSnapshot(raw) {
  const stats = normalizeBattleStats(raw)
  const players = Object.entries(stats.players)
    .map(([seat, row]) => ({ seat: Number(seat), ...normalizeRow(row) }))
    .sort((a, b) => a.seat - b.seat)
  return {
    activeTicks: stats.activeTicks,
    team: { ...stats.team },
    players,
  }
}
