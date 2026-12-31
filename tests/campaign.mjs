// Reproducible campaign-slice fixtures. They edit only saved isolated
// development runs between server restarts; normal play uses real commands.
import { emptyBattleStats } from '../public/battle-stats.js'
import {
  CAMPAIGN_MAIN_DESTINATIONS, recordCampaignReveal, unlockCampaignVictory,
} from '../public/campaign.js'

export function seedSavedBattleStats(state, runId, { team = {}, players = {}, activeTicks = 0 } = {}) {
  const saved = state.runs.find(run => run.id === runId)
  if (!saved?.game) return null
  const stats = emptyBattleStats()
  stats.activeTicks = activeTicks
  Object.assign(stats.team, team)
  for (const [seat, row] of Object.entries(players)) {
    stats.players[String(seat)] = { ...emptyBattleStats().team, ...row }
  }
  saved.game.battleStats = stats
  return saved
}

export function seedTimberwatchVictory(state, runId, difficulty = 'normal', now = 1000) {
  const saved = state.runs.find(run => run.id === runId)
  if (!saved?.party?.campaign) return null
  saved.party.campaign.records['timberwatch:standard:' + difficulty] = {
    destination: 'timberwatch', variant: 'standard', difficulty,
    wins: 1, firstWinAt: now, lastWinAt: now,
  }
  return saved
}

export function finishSavedSliceBoard(state, runId, result = 'victory') {
  const saved = state.runs.find(run => run.id === runId)
  if (!saved?.game) return null
  if (result === 'victory') {
    saved.game.phase = 'plan'
    saved.game.hp = 5
    saved.game.wave = 4
    saved.game.cleared = true
  } else {
    saved.game.phase = 'lost'
    saved.game.hp = 0
  }
  return saved
}

export function finishSavedMaul(state, runId, winner = 0, reason = 'breach') {
  const saved = state.runs.find(run => run.id === runId)
  if (!saved?.game?.maul) return null
  const game = saved.game
  game.maul.result = {
    winner,
    draw: winner == null,
    reason,
    tick: game.tick,
    lives: [game.hp, game.maul.rival.hp],
    timeout: reason === 'cutoff',
  }
  game.phase = 'lost'
  game.cleared = winner === 0
  return saved
}

// Seed a reproducible campaign route up to a destination. Passing null leaves
// a fresh before-victory map; { reveal: false } omits the stored reveal event
// to exercise derived geography after reconnect.
export function seedCampaignRoute(state, runId, through, difficulty = 'easy', {
  now = 1000, reveal = true, unlocked = true,
} = {}) {
  const saved = state.runs.find(run => run.id === runId)
  const campaign = saved?.party?.campaign
  if (!campaign) return null
  campaign.records ??= {}
  campaign.unlocked ??= []
  campaign.reveals ??= {}
  if (through == null) return saved
  const index = CAMPAIGN_MAIN_DESTINATIONS.indexOf(through)
  if (index < 0) throw new Error('Unknown campaign route destination: ' + through)
  const visited = CAMPAIGN_MAIN_DESTINATIONS.slice(0, index + 1)
  let at = now
  for (const id of visited) {
    const key = id + ':standard:' + difficulty
    if (!campaign.records[key]) {
      campaign.records[key] = {
        destination: id, variant: 'standard', difficulty,
        wins: 1, firstWinAt: at, lastWinAt: at,
      }
    }
    if (unlocked) unlockCampaignVictory(campaign, id)
    at += 1
    if (id === 'timberwatch' && reveal) {
      recordCampaignReveal(campaign, 'timberwatch', at, { first: true })
      at += 1
    }
  }
  return saved
}
