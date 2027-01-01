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
  const game = saved.game
  if (game.maul) return finishSavedMaul(state, runId,
    result === 'victory' ? 0 : 1, result === 'victory' ? 'breach' : 'cutoff')
  if (game.camp) {
    game.camp.winner = result === 'victory' ? 0 : 1
    if (result === 'victory') {
      game.camp.tickets[1] = 0
      game.camp.winTick = game.tick
    } else game.camp.tickets[0] = 0
    return saved
  }
  if (result === 'victory') {
    game.phase = 'plan'
    game.hp = 5
    game.wave = Math.max(4, game.wave ?? 0)
    game.cleared = true
    if (game.rook) game.rook.defeated = true
    if (game.branch === 'greatwood') {
      game.greatwood.secured = true
      game.greatwood.completed = true
    } else if (game.branch === 'three-watches') {
      game.threeWatches.secured = true
      game.threeWatches.completed = true
    } else if (game.branch === 'forked-path') {
      game.forkedPath.secured = true
      game.forkedPath.completed = true
    } else if (game.branch === 'ironwood') {
      game.ironwood.secured = true
      game.ironwood.completed = true
    } else if (game.branch === 'gathering-storm') {
      game.gatheringStorm.secured = true
      game.gatheringStorm.completed = true
      game.gatheringStorm.phase = 'completed'
    }
  } else {
    game.phase = 'lost'
    game.hp = 0
  }
  return saved
}

// Seed the survival/practice outcomes that have no victory signal.
export function finishSavedPractice(state, runId, result = 'ended') {
  const saved = state.runs.find(run => run.id === runId)
  if (!saved?.game) return null
  const game = saved.game
  if (result === 'defeat') {
    game.phase = 'lost'
    game.hp = 0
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
    lives: game.maul.sides.map(team => team.hp),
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
