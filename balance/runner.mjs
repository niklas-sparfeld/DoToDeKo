// Deterministic headless match runner and aggregation for balancing.
import { fresh } from '../public/state.js'
import { step } from '../public/sim.js'
import { rules } from '../public/config.js'
import { killStatKeys, killStatsFor } from '../public/stats.js'
import { CAMPAIGN_MAIN_DESTINATIONS, findCampaignDestination } from '../public/campaign.js'
import { createPartyRecord } from '../public/party.js'
import { campaignOutcome, captureCampaignFromBoard, prepareCampaignAttempt } from '../campaign.mjs'
import { defaultPolicy, createBot } from './bot.mjs'
import { discoveryStage } from '../public/world.js'

const round = (value, digits = 3) => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
const mean = (values) => values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0
const median = (values) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function towerSummary(towers) {
  const byType = {}, byLevel = {}
  let investment = 0
  for (const t of towers) {
    byType[t.type] = (byType[t.type] ?? 0) + 1
    byLevel[t.level] = (byLevel[t.level] ?? 0) + 1
    investment += t.spent ?? 0
  }
  return { count: towers.length, byType, byLevel, investment }
}

function partySummary(party) {
  return party.map((p) => ({
    player: p.player,
    type: p.type,
    level: p.level ?? 1,
    hp: Math.round(p.hp ?? 0),
  }))
}

function capturePre(g) {
  return {
    phase: g.phase, wave: g.wave, frontier: g.frontier, area: g.area, depth: g.depth,
    hp: g.hp, gold: g.gold, discovered: discoveryStage(g),
    found: (g.exploration?.found ?? []).map(entry => entry.treasure),
    towers: g.towers.map((t) => ({ i: t.i, type: t.type, level: t.level, spent: t.spent ?? 0 })),
    party: partySummary(g.party),
    camp: g.camp ? { winner: g.camp.winner, tickets: [...g.camp.tickets], time: g.camp.time } : null,
  }
}

function makeBots(job, policy) {
  if (Array.isArray(job.players) && job.players.length) {
    return job.players.map((entry, index) => {
      const seat = entry.seat ?? index + 1
      const hero = entry.hero ?? job.hero ?? 0
      const role = entry.role === 'hero' ? hero : entry.role
      return createBot({ ...policy, hero }, { seat, role, idle: !!entry.idle })
    })
  }
  return [createBot(policy, { seat: 1 })]
}

function contributionSummary(g) {
  const seats = new Set()
  for (const p of g.party) if (Number.isInteger(p.player) && p.player > 0) seats.add(p.player)
  for (const t of g.towers) if (Number.isInteger(t.owner) && t.owner > 0) seats.add(t.owner)
  const worlds = Object.keys(g.playerStats ?? {})
    .map(Number).filter((world) => Number.isInteger(world) && world > 0)
  return [...seats].sort((a, b) => a - b).map((seat) => {
    const h = g.party.find((p) => p.player === seat)
    const towers = g.towers.filter((t) => t.owner === seat)
    const stats = {}
    for (const key of killStatKeys) stats[key] = 0
    for (const world of worlds) {
      const entry = killStatsFor(g, seat, world)
      for (const key of killStatKeys) stats[key] += entry[key] ?? 0
    }
    return {
      seat,
      role: h?.type === -1 ? 'builder' : h?.type === 'ranger' ? 'ranger' : h ? rules.loadouts.heroes[h.type]?.name ?? 'hero' : null,
      heroLevel: h && Number.isInteger(h.type) && h.type >= 0 ? h.level ?? 1 : null,
      towers: towers.length,
      towerInvestment: towers.reduce((sum, t) => sum + (t.spent ?? 0), 0),
      ...stats,
    }
  })
}

function defaultTicks(job) {
  if (job.maxTicks) return job.maxTicks
  switch (job.mode) {
    case 'ruins': return 25000
    case 'camp': return 12000
    case 'journey': return 12000 * (job.frontiers ?? 5) + 10000
    default: return 6000 * (job.waves ?? 4) + 2000
  }
}

// Run one complete headless match. Every bot decision goes through `act`;
// the runner only observes state transitions and records metrics.
export function runMatch(job) {
  const mode = job.mode
  const seed = job.seed ?? 1
  const wavesTarget = job.waves ?? 4
  const frontiersTarget = job.frontiers ?? 5
  const policy = defaultPolicy({ ...(job.policy ?? {}), hero: job.hero ?? job.policy?.hero ?? 0 })
  const difficulty = job.difficulty ?? 'normal'
  const campaignDestinations = mode === 'journey'
    ? CAMPAIGN_MAIN_DESTINATIONS
      .slice(0, Math.max(1, Math.min(frontiersTarget, CAMPAIGN_MAIN_DESTINATIONS.length)))
      .map(id => findCampaignDestination(id))
    : null
  const campaignRun = campaignDestinations
    ? { party: createPartyRecord({ difficulty }), game: null, attempt: null }
    : null
  let campaignIndex = 0
  let campaignAttempt = null
  const beginBoard = () => {
    if (!campaignDestinations) return fresh(mode, 1, seed, difficulty)
    const destination = campaignDestinations[campaignIndex]
    const prepared = prepareCampaignAttempt(campaignRun, destination, {
      seed, difficulty, id: destination.id + '-balance',
    })
    campaignRun.attempt = prepared.attempt
    campaignRun.game = prepared.game
    campaignAttempt = prepared.attempt
    return prepared.game
  }
  let g = beginBoard()
  let bots = makeBots(job, policy)
  const maxTicks = defaultTicks(job)
  const startDepth = g.depth
  const waves = []
  const areas = []
  let outcome = null
  let failure = null
  let campResult = null
  let endPre = null
  let ticks = 0
  let maxHeroLevel = 0

  let areaStartTick = 0
  let areaStartHp = g.hp
  let areaStartGold = g.gold
  let waveStartTick = 0
  let waveStartHp = g.hp

  const updateHeroLevel = () => {
    for (const p of g.party) {
      if (Number.isInteger(p.type) && p.type >= 0)
        maxHeroLevel = Math.max(maxHeroLevel, p.level ?? 1)
    }
  }

  for (; ticks < maxTicks;) {
    const pre = capturePre(g)
    updateHeroLevel()
    for (const bot of bots) bot.act(g)
    step(g)
    ticks++
    const tick = ticks
    const frontierChanged = g.frontier !== pre.frontier

    // Record completed defense waves, including partial waves that end in a loss.
    if (pre.phase === 'play' && pre.area !== 'ruins' && pre.area !== 'camp' &&
        (g.phase === 'plan' || frontierChanged || g.phase === 'lost')) {
      waves.push({
        frontier: pre.frontier, area: pre.area, wave: pre.wave,
        ticks: Math.max(1, tick - waveStartTick),
        hpLost: Math.max(0, waveStartHp - g.hp),
        hpAfter: g.hp,
        goldAfter: g.gold,
        towers: g.towers.length,
        cleared: g.phase !== 'lost',
      })
    }
    if (pre.phase === 'plan' && g.phase === 'play' && g.area !== 'ruins' && g.area !== 'camp') {
      waveStartTick = tick
      waveStartHp = g.hp
    }

    // Campaign boards complete independently in place. Record each destination
    // before preparing the next one.
    if (campaignDestinations) {
      const terminal = campaignAttempt ? campaignOutcome(campaignAttempt, g) : null
      if (terminal) {
        areas.push({
          frontier: g.frontier,
          area: g.area,
          ticks: Math.max(1, tick - areaStartTick),
          hpStart: areaStartHp,
          hpEnd: g.hp,
          hpLost: Math.max(0, areaStartHp - g.hp),
          goldStart: areaStartGold,
          goldEnd: g.gold,
          towers: towerSummary(g.towers),
          party: partySummary(g.party).map((p) => ({ player: p.player, type: p.type, level: p.level })),
          found: (g.exploration?.found ?? []).map(entry => entry.treasure),
          camp: g.area === 'camp' && g.camp
            ? { winner: g.camp.winner, tickets: [...g.camp.tickets], time: g.camp.time }
            : null,
        })
        if (terminal.result === 'victory') {
          captureCampaignFromBoard(campaignRun)
          campaignIndex++
          if (campaignIndex >= campaignDestinations.length) {
            outcome = 'win'
            endPre = pre
            break
          }
          g = beginBoard()
          bots = makeBots(job, policy)
          areaStartTick = tick
          areaStartHp = g.hp
          areaStartGold = g.gold
          waveStartTick = tick
          waveStartHp = g.hp
          continue
        }
        outcome = 'loss'
        failure = {
          frontier: g.frontier, area: g.area, wave: g.wave,
          cause: terminal.reason ?? 'defeat',
        }
        endPre = pre
        break
      }
    }

    // Victory/loss detection.
    if (mode === 'ruins') {
      if (g.depth > startDepth) {
        outcome = 'win'
        endPre = pre
        for (const p of pre.party)
          if (Number.isInteger(p.type) && p.type >= 0)
            maxHeroLevel = Math.max(maxHeroLevel, p.level ?? 1)
        break
      }
      if (g.phase === 'lost') {
        outcome = 'loss'
        failure = { area: 'ruins', cause: 'nexus' }
        endPre = pre
        break
      }
    } else if (mode === 'camp') {
      if (g.camp?.winner != null) {
        campResult = { winner: g.camp.winner, tickets: [...g.camp.tickets], time: g.camp.time }
        outcome = g.camp.winner === 0 ? 'win' : 'loss'
        break
      }
    } else if (mode === 'greatwood') {
      if (g.phase === 'lost') {
        outcome = 'loss'
        failure = { area: 'greatwood', wave: g.wave, cause: 'hearts' }
        endPre = pre
        break
      }
      if (g.greatwood?.secured) {
        outcome = 'win'
        endPre = pre
        break
      }
    } else if (mode === 'journey') {
      // Campaign destinations are handled above before this branch.
    } else {
      if (g.phase === 'lost') {
        outcome = 'loss'
        failure = { frontier: 1, area: g.area, wave: g.wave, cause: 'hearts' }
        endPre = pre
        break
      }
      if (g.phase === 'plan' && g.wave >= wavesTarget) {
        outcome = 'win'
        break
      }
    }
  }
  updateHeroLevel()
  if (!outcome) {
    outcome = 'timeout'
    failure = { frontier: g.frontier, area: g.area, wave: g.wave, cause: 'timeout' }
  } else if (outcome === 'loss' && mode === 'camp' && g.camp) {
    failure = { area: 'camp', cause: 'camp', winner: g.camp.winner }
  }

  const final = endPre ?? capturePre(g)
  const finalTowers = final.towers
  const finalParty = final.party
  const finalCamp = campResult ?? (g.camp ? { winner: g.camp.winner, tickets: [...g.camp.tickets], time: g.camp.time } : null)
  const reached = {
    frontier: final.frontier,
    area: final.area,
    wave: final.wave,
    depth: final.depth,
    frontiersCleared: areas.length,
  }
  if (mode === 'camp' || final.area === 'camp') {
    if (finalCamp) {
      reached.campWinner = finalCamp.winner
      reached.campTickets = [...finalCamp.tickets]
      reached.campTime = finalCamp.time
    }
  }
  const result = {
    id: job.scenario ?? job.id ?? mode,
    scenario: job.scenario ?? job.id ?? mode,
    kind: job.kind ?? mode,
    mode,
    seed,
    difficulty,
    strategy: job.strategy ?? null,
    policyProfile: job.policyProfile ?? null,
    hero: Number.isInteger(job.hero) ? job.hero : null,
    heroName: job.heroName ?? null,
    players: Array.isArray(job.players) ? job.players.length : 1,
    outcome,
    ticks,
    seconds: round(ticks / 20, 2),
    reached,
    failures: failure,
    hpEnd: final.hp,
    hpStart: rules.wave.hearts,
    heartsLost: Math.max(0, rules.wave.hearts - final.hp),
    goldEnd: final.gold,
    goldStart: rules.wave.gold,
    towers: towerSummary(finalTowers),
    party: finalParty,
    heroLevel: maxHeroLevel,
    found: final.found,
    waves,
    areas,
    camp: finalCamp ? { ...finalCamp, tickets: [...finalCamp.tickets] } : null,
    bots: bots.length,
    contributions: contributionSummary(g),
  }
  return result
}

function failureLabel(result) {
  if (result.outcome === 'win') return null
  const f = result.failures ?? {}
  if (result.mode === 'journey' || result.mode === 'camp' || result.mode === 'ruins') {
    if (result.outcome === 'timeout') return `timeout@${f.area ?? '?'}${f.frontier ? ':' + f.frontier : ''}`
    if (f.area === 'camp') return `camp@${f.frontier ?? '?'}`
    if (f.area === 'ruins') return `ruins:${f.cause ?? 'loss'}`
    return `${f.area ?? '?'}:${f.cause ?? 'loss'}@f${f.frontier ?? '?'}:w${(f.wave ?? 0) + 1}`
  }
  if (result.outcome === 'timeout') return 'timeout'
  if (result.mode === 'camp') return f.cause ?? 'camp'
  return `wave${(f.wave ?? 0) + 1}`
}

// Aggregate runs by scenario key. Summary fields are kept stable for baseline
// diffs and history trends.
export function aggregate(runs) {
  const groups = new Map()
  for (const run of runs) {
    if (!groups.has(run.scenario)) groups.set(run.scenario, [])
    groups.get(run.scenario).push(run)
  }
  const summary = {}
  for (const [key, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const n = group.length
    const wins = group.filter((r) => r.outcome === 'win').length
    const failures = {}
    for (const r of group) {
      const label = failureLabel(r)
      if (label) failures[label] = (failures[label] ?? 0) + 1
    }
    const entry = {
      kind: group[0].kind,
      runs: n,
      wins,
      losses: group.filter((r) => r.outcome === 'loss').length,
      timeouts: group.filter((r) => r.outcome === 'timeout').length,
      winRate: round(wins / n, 4),
      meanHearts: round(mean(group.map((r) => r.hpEnd)), 3),
      minHearts: Math.min(...group.map((r) => r.hpEnd)),
      meanHeartsLost: round(mean(group.map((r) => r.heartsLost)), 3),
      meanTicks: round(mean(group.map((r) => r.ticks)), 1),
      medianTicks: round(median(group.map((r) => r.ticks)), 1),
      meanSeconds: round(mean(group.map((r) => r.ticks)) / 20, 2),
      meanGold: round(mean(group.map((r) => r.goldEnd)), 2),
      meanTowers: round(mean(group.map((r) => r.towers.count)), 2),
      meanTowerInvestment: round(mean(group.map((r) => r.towers.investment)), 2),
      meanHeroLevel: round(mean(group.map((r) => r.heroLevel)), 3),
      meanFrontier: round(mean(group.map((r) => r.reached.frontier)), 2),
      meanFrontiersCleared: round(mean(group.map((r) => r.reached.frontiersCleared)), 2),
      meanWave: round(mean(group.map((r) => r.reached.wave)), 2),
      failureCounts: failures,
      seeds: [...new Set(group.map((r) => r.seed))].sort((a, b) => a - b),
    }
    if (group[0].kind === 'camp' || group.some((r) => r.kind === 'camp')) {
      const team0Wins = group.filter((r) => (r.camp?.winner ?? r.reached.campWinner) === 0).length
      entry.campTeam0Wins = team0Wins
      entry.meanCampTime = round(mean(group.filter((r) => r.camp).map((r) => r.camp.time)), 1)
      const diff = group.filter((r) => r.camp).map((r) => r.camp.tickets[0] - r.camp.tickets[1])
      entry.meanCampTicketDiff = round(mean(diff), 1)
    }
    summary[key] = entry
  }
  return summary
}
