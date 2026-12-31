// Reproducible campaign-slice fixtures. They edit only saved isolated
// development runs between server restarts; normal play uses real commands.
import { emptyBattleStats } from '../public/battle-stats.js'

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
