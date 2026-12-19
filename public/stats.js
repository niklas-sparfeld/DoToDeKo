import { rules, enemy, ranger, worldNumber } from './config.js'
import { builderName, isBuilderType } from './builders.js'
import { pushNotice } from './notices.js'

// Per-player, per-world combat tallies. Journey frontiers and endless wave
// cycles are separate worlds; other practice runs play in world 1.
export const killStatKeys = ['minionKills', 'heroKills', 'towerMinionKills', 'towerHeroKills']
export { worldNumber }

export function emptyKillStats() {
  return { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 }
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
function victimLabel(g, victim) {
  if (victim.type === 'ranger') return (victim.team === 1 ? 'Red' : 'Teal') + ' Rifleman'
  if (victim.task === 'bearer' && g.light) return 'Red Rifleman'
  return enemy(victim).name ?? victim.type ?? 'enemy'
}

function killNotice(g, victim, killer, player, hero) {
  const source = killer.source === 'tower' ? 'tower'
    : killer.source === 'rifle' ? 'rifle'
      : killer.source === 'mine' ? 'mine'
        : killer.source === 'grenade' ? 'grenade' : 'hero'
  const rangerKill = victim.type === 'ranger' || victim.task === 'bearer' && !!g.light
  const elite = hero && !rangerKill
  if (source === 'tower' && !elite) return
  const member = g.party?.find(h => h.player === player)
  let actor
  if (source === 'rifle') actor = ranger.name
  else if (source === 'mine') actor = 'Trip Mine'
  else if (source === 'grenade') actor = 'Watch Grenade'
  else if (source === 'tower') actor = 'Tower'
  else if (Number.isInteger(member?.type) && member.type >= 0)
    actor = rules.loadouts.heroes[member.type]?.name ?? 'Hero'
  else actor = isBuilderType(member?.type) ? builderName(member.type) : 'Hero'
  pushNotice(g, {
    kind: 'kill',
    source,
    team: member?.team === 1 ? 1 : 0,
    player,
    actor,
    victim: victimLabel(g, victim),
    elite,
    ...(killer.zone ? { zone: killer.zone } : {}),
  })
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
  killNotice(g, victim, killer, player, hero)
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
