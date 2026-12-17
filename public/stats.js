import { rules, enemy } from './config.js'

// Per-player, per-world combat tallies. Journey frontiers and endless wave
// cycles are separate worlds; other practice runs play in world 1.
export const killStatKeys = ['minionKills', 'heroKills', 'towerMinionKills', 'towerHeroKills']

export function emptyKillStats() {
  return { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 }
}

export function worldNumber(g) {
  if (g.mode === 'journey') return Math.max(1, g.frontier ?? 1)
  if (g.mode === 'forest' || g.mode === 'ravine')
    return 1 + Math.floor((g.wave ?? 0) / (rules.wave.forest.length || 1))
  return 1
}

export function killStatsFor(g, player, world = worldNumber(g)) {
  const stats = g.playerStats?.[world]?.[player]
  const entry = emptyKillStats()
  if (stats && typeof stats === 'object' && !Array.isArray(stats))
    for (const key of killStatKeys)
      if (Number.isInteger(stats[key]) && stats[key] > 0) entry[key] = stats[key]
  return entry
}

// Credit a killing blow to the player or their tower. Victim role defaults to
// the catalog's heroFinish flag; Timberwatch passes heroVictim for riflemen.
export function creditKill(g, victim, killer) {
  if (!victim || victim.structure || !killer) return false
  const player = killer.player
  if (!Number.isInteger(player) || player <= 0) return false
  const hero = killer.heroVictim ?? !!enemy(victim).heroFinish
  const key = killer.source === 'tower'
    ? (hero ? 'towerHeroKills' : 'towerMinionKills')
    : (hero ? 'heroKills' : 'minionKills')
  if (!g.playerStats || typeof g.playerStats !== 'object' || Array.isArray(g.playerStats))
    g.playerStats = {}
  const world = worldNumber(g)
  const byPlayer = g.playerStats[world] ??= {}
  const stats = byPlayer[player] ??= emptyKillStats()
  stats[key] = (Number.isInteger(stats[key]) && stats[key] >= 0 ? stats[key] : 0) + 1
  return true
}

export function normalizePlayerStats(raw) {
  const clean = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean
  for (const [worldKey, players] of Object.entries(raw)) {
    const world = Number(worldKey)
    if (!Number.isInteger(world) || world <= 0 || !players || typeof players !== 'object' || Array.isArray(players))
      continue
    const cleanPlayers = {}
    for (const [playerKey, stats] of Object.entries(players)) {
      const player = Number(playerKey)
      if (!Number.isInteger(player) || player <= 0 || !stats || typeof stats !== 'object' || Array.isArray(stats))
        continue
      const entry = emptyKillStats()
      let any = false
      for (const key of killStatKeys) {
        const value = stats[key]
        if (Number.isInteger(value) && value > 0) {
          entry[key] = value
          any = true
        }
      }
      if (any) cleanPlayers[player] = entry
    }
    if (Object.keys(cleanPlayers).length) clean[world] = cleanPlayers
  }
  return clean
}
