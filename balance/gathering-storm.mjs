// Dedicated World 15 · The Gathering Storm balance runner.
import { freshGatheringStorm } from '../public/state.js'
import { act } from '../public/actions.js'
import { step } from '../public/sim.js'
import { rules } from '../public/config.js'
import { createBot } from './bot.mjs'

export const GATHERING_STORM_TRADES = {
  'solo-rigger': ['rigger'],
  'solo-bowyer': ['bowyer'],
  'solo-bellfounder': ['bellfounder'],
  'duplicate-rigger': ['rigger', 'rigger'],
  'duplicate-bowyer': ['bowyer', 'bowyer'],
  'duplicate-bellfounder': ['bellfounder', 'bellfounder'],
  'mixed-rigger-bowyer': ['rigger', 'bowyer'],
  'mixed-rigger-bellfounder': ['rigger', 'bellfounder'],
  'mixed-bowyer-bellfounder': ['bowyer', 'bellfounder'],
  'three-trades': ['rigger', 'bowyer', 'bellfounder'],
  'four-seats': ['rigger', 'bowyer', 'bellfounder', 'bowyer'],
}

export const GATHERING_STORM_PROFILES = Object.keys(GATHERING_STORM_TRADES)

export function runGatheringStormMatch({
  seed = 1, difficulty = 'normal', profile = 'solo-bowyer',
  trades = null, maxTicks = 65000, policy = {},
} = {}) {
  const picks = trades ?? GATHERING_STORM_TRADES[profile]
  if (!picks?.length) throw new Error('Unknown Gathering Storm profile: ' + profile)
  const g = freshGatheringStorm(seed, difficulty)
  const bots = picks.map((trade, index) => {
    const seat = index + 1
    const bot = createBot({ towerWeights: [1, 1, 1], diversity: 0.3, ...policy }, { seat, role: -1 })
    const error = act(g, { kind: 'trade', type: trade }, undefined, seat)
    if (error) throw new Error('Could not choose trade: ' + error)
    bot.act(g)
    return { seat, trade, bot }
  })
  let ticks = 0
  const leaks = []
  let lastHp = g.hp
  for (; ticks < maxTicks; ticks++) {
    for (const { bot } of bots) bot.act(g)
    step(g)
    if (g.hp !== lastHp) {
      leaks.push({
        tick: ticks, round: g.gatheringStorm.round + 1,
        phase: g.gatheringStorm.phase,
        loss: lastHp - g.hp, hearts: g.hp,
      })
      lastHp = g.hp
    }
    if (g.gatheringStorm?.secured || g.phase === 'lost') break
  }
  const byType = {}
  const byRoad = {}
  for (const group of g.gatheringStorm.army ?? []) {
    const type = rules.wave.enemies?.[group.type]?.name ?? group.type
    byType[group.type] = (byType[group.type] ?? 0) + group.count
    byRoad[group.road] = (byRoad[group.road] ?? 0) + group.count
  }
  const byWeapon = {}
  for (const weapon of g.gatheringStorm.weapons ?? [])
    byWeapon[weapon.recipe] = (byWeapon[weapon.recipe] ?? 0) + 1
  return {
    scenario: profile, seed, difficulty, trades: [...picks],
    outcome: g.gatheringStorm?.secured ? 'win' : g.phase === 'lost' ? 'loss' : 'timeout',
    hearts: g.hp, round: g.gatheringStorm.round + 1,
    roundsCleared: g.gatheringStorm.roundCleared ?? 0,
    ticks, gold: g.gold, towers: g.towers.length, byType, byRoad,
    weapons: (g.gatheringStorm.weapons ?? []).length, byWeapon, leaks,
  }
}

export function summarizeGatheringStorm(results) {
  const summary = {}
  for (const result of results) {
    const key = result.difficulty + ':' + result.scenario
    const entry = summary[key] ??= {
      scenario: result.scenario, difficulty: result.difficulty, runs: 0,
      wins: 0, losses: 0, timeouts: 0, hearts: 0, minHearts: Infinity,
      meanTicks: 0, meanTowers: 0, meanWeapons: 0, meanRound: 0,
    }
    entry.runs++
    if (result.outcome === 'win') entry.wins++
    else if (result.outcome === 'loss') entry.losses++
    else entry.timeouts++
    entry.hearts += result.hearts
    entry.minHearts = Math.min(entry.minHearts, result.hearts)
    entry.meanTicks += result.ticks
    entry.meanTowers += result.towers
    entry.meanWeapons += result.weapons
    entry.meanRound += result.round
  }
  for (const entry of Object.values(summary)) {
    entry.winRate = entry.wins / entry.runs
    entry.meanHearts = entry.hearts / entry.runs
    entry.meanTicks /= entry.runs
    entry.meanTowers /= entry.runs
    entry.meanWeapons /= entry.runs
    entry.meanRound /= entry.runs
    delete entry.hearts
  }
  return summary
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = { seeds: [1], difficulty: 'normal', profiles: GATHERING_STORM_PROFILES, json: null }
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--seeds' || arg === '--seed') {
      const raw = next()
      const range = raw.match(/^(\d+)-(\d+)$/)
      args.seeds = range
        ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 },
          (_, index) => Number(range[1]) + index)
        : raw.split(',').map(Number).filter(Number.isInteger)
    } else if (arg === '--difficulty') args.difficulty = next()
    else if (arg === '--profile') args.profiles = [next()]
    else if (arg === '--json') args.json = next()
    else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node balance/gathering-storm.mjs [--seed N|--seeds 1,2|1-4] [--difficulty normal] [--profile name] [--json path]')
      process.exit(0)
    } else throw new Error('Unknown option: ' + arg)
  }
  const results = []
  for (const profile of args.profiles) {
    for (const seed of args.seeds) {
      const result = runGatheringStormMatch({ seed, difficulty: args.difficulty, profile })
      results.push(result)
      console.log(
        profile.padEnd(26), 'seed', String(seed).padStart(2), result.outcome.padEnd(4),
        'hearts', String(result.hearts).padStart(2), 'round', result.round,
        'ticks', String(result.ticks).padStart(5), 'gold', String(result.gold).padStart(4),
        'towers', String(result.towers).padStart(3), 'weapons', result.weapons,
      )
    }
  }
  if (args.json) {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(args.json, JSON.stringify({
      meta: { difficulty: args.difficulty, seeds: args.seeds, profiles: args.profiles },
      summary: summarizeGatheringStorm(results), results,
    }, null, 2))
  }
}
