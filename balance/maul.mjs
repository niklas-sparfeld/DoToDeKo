#!/usr/bin/env node
import { orderQueue } from '../public/command-groups.js'
// Dedicated headless Maul War runner. Drives the live captain and scripted
// one-note opponents through the same validated act/step contract as the game.
import { writeFileSync } from 'node:fs'
import { readCatalog } from '../catalog.mjs'
import { configure, rules } from '../public/config.js'
import { fresh, act, step, maulSlotsAt, maulOrderCatalog } from '../public/game.js'

import { MAUL_WIDTH as W, maulOffset } from '../public/world.js'
const T = (col, row = 10) => row * W + col

const FIXED_MAZE = [
  [T(4, 9), 0], [T(4, 11), 0], [T(7, 9), 1], [T(7, 11), 1],
  [T(10, 9), 2], [T(10, 11), 2], [T(13, 9), 0], [T(13, 11), 0],
  [T(16, 9), 1], [T(16, 11), 1], [T(19, 9), 2], [T(19, 11), 2],
]

function parseSeeds(value) {
  if (!value) return [1, 2, 3, 4]
  const list = []
  for (const part of String(value).split(',')) {
    const range = /^(\d+)-(\d+)$/.exec(part.trim())
    if (range) {
      for (let n = Number(range[1]); n <= Number(range[2]); n++) list.push(n)
    } else if (/^\d+$/.test(part.trim())) {
      list.push(Number(part.trim()))
    }
  }
  if (!list.length) return [1, 2, 3, 4]
  return list.length === 1 && Number(value) > 1
    ? Array.from({ length: Number(value) }, (_, i) => i + 1)
    : list
}

function parseArgs(argv) {
  const args = {
    seeds: [1, 2, 3, 4], difficulty: 'normal', style: null,
    opponent: 'mixed', bothSides: false, scout: true, greedy: false,
    maxTicks: 24000, json: null, help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--seeds') args.seeds = parseSeeds(next())
    else if (arg === '--seed') args.seeds = [Number(next())]
    else if (arg === '--difficulty') args.difficulty = next()
    else if (arg === '--style') args.style = next()
    else if (arg === '--opponent') args.opponent = next()
    else if (arg === '--both-sides' || arg === '--swap') args.bothSides = true
    else if (arg === '--no-scout') args.scout = false
    else if (arg === '--greedy') args.greedy = true
    else if (arg === '--max-ticks') args.maxTicks = Number(next())
    else if (arg === '--json') args.json = next()
    else throw new Error('Unknown option: ' + arg)
  }
  return args
}

function help() {
  console.log(`Usage: node balance/maul.mjs [options]

Runs deterministic Maul War duels with the shared captain and scripted opponents.

Options:
  --seeds <N|list|range>     Default 1,2,3,4
  --difficulty <name>        Captain difficulty (default normal)
  --style saver|raider|mason Captain preference (default seeded)
  --opponent <name>          economy|rush|turtle|mixed|fixed (default mixed)
  --both-sides               Run both side assignments for each seed
  --no-scout                 Disable public-maze scouting for the captain comparison
  --greedy                   Restrict the captain to greedy single-tile building
  --max-ticks <N>            Tick limit (default 24000)
  --json <path>              Write full per-run data
`)
}

const strategies = {
  economy: () => ({ orders: ['patrol', 'patrol', 'skitters'], towers: false }),
  rush: tick => ({ orders: tick < 900 ? ['patrol', 'patrol'] : ['runners', 'runners', 'patrol'], towers: 'one' }),
  turtle: () => ({ orders: ['patrol'], towers: 'full' }),
  mixed: tick => ({
    orders: tick < 900 ? ['patrol', 'skitters', 'patrol']
      : tick < 1800 ? ['runners', 'skitters', 'patrol']
        : tick < 3000 ? ['guard', 'runners', 'patrol']
          : ['ox', 'guard', 'runners', 'patrol'],
    towers: 'full',
  }),
  fixed: tick => ({
    orders: tick < 900 ? ['patrol', 'skitters', 'patrol']
      : tick < 1800 ? ['runners', 'patrol', 'skitters']
        : tick < 3000 ? ['guard', 'patrol', 'runners']
          : ['ox', 'guard', 'runners', 'skitters', 'patrol'],
    towers: 'full',
  }),
}

function opponentAct(g, side, seat, strategyName, tick, state) {
  const plan = (strategies[strategyName] ?? strategies.mixed)(tick)
  const towers = g.towers.filter(t => t.side === side)
  const sideState = g.maul.sides[side]
  const slots = maulSlotsAt(g, tick)
  const catalog = maulOrderCatalog(g)
  const countOrders = () => sideState.orders.length
  // Priority: build the fixed maze unless the strategy is pure economy.
  if (plan.towers && !g.maul.ordersClosed) {
    const budgetTowers = towers.length < (plan.towers === 'one' ? 1 : FIXED_MAZE.length)
    if (budgetTowers && !g.party.some(h => h.side === side && orderQueue(g, h).length)) {
      for (const [local, type] of FIXED_MAZE) {
        const tile = local + maulOffset(side)
        if (towers.some(t => t.i === tile)) continue
        const cost = rules.towers[type].levels[0].cost
        if (sideState.gold < cost) break
        const error = act(g, { kind: 'build', i: tile, type }, undefined, seat)
        if (error) continue
        break
      }
    }
  }
  if (g.maul.ordersClosed || g.maul.result) return
  // A distant order is charged on arrival. Keep its gold while the worker walks.
  const actor = g.party.find(h => h.player === seat)
  const pending = actor && orderQueue(g, actor).find(o => o.kind === 'build')
  const reserved = pending ? rules.towers[pending.type].levels[0].cost : 0
  // Fill free queue slots in the strategy's preferred order.
  while (countOrders() < slots) {
    const index = countOrders() % plan.orders.length
    const priorities = [...plan.orders.slice(index), ...plan.orders.slice(0, index)]
    const orderId = priorities.find(id => catalog.some(order =>
      order.orderId === id && order.tier === 0 && !order.locked && order.cost <= sideState.gold - reserved))
    if (!orderId) break
    if (act(g, { kind: 'send', action: 'queue', orderId }, undefined, seat)) {
      state.failedOrders++
      break
    }
  }
}

function runDuel({ seed, difficulty, style, opponent, captainSide, scout, greedy, maxTicks }) {
  configure(readCatalog())
  const options = {
    captain: true, captainStyle: style ?? undefined, captainSide,
    captainScout: scout, captainGreedy: greedy, captainDelay: 0,
  }
  const g = fresh('maul', 1, seed, difficulty, undefined, undefined, options)
  const opponentSide = 1 - captainSide
  const opponentSeat = opponentSide === 0 ? 1 : 2
  const state = { failedOrders: 0 }
  let firstLeakCaptain = null, firstLeakOpponent = null
  let maxOrdersCaptain = 0, maxOrdersOpponent = 0
  let stepMs = 0
  let decisions = 0
  for (let tick = 0; tick < maxTicks && !g.maul.result; tick++) {
    opponentAct(g, opponentSide, opponentSeat, opponent, g.tick, state)
    const hpBeforeCaptain = g.maul.sides[captainSide].hp
    const hpBeforeOpponent = g.maul.sides[opponentSide].hp
    const t0 = performance.now()
    step(g)
    stepMs += performance.now() - t0
    decisions = g.maul.captain.decisions
    if (firstLeakCaptain == null && (g.maul.sides[captainSide].hp) < hpBeforeCaptain)
      firstLeakCaptain = g.tick
    if (firstLeakOpponent == null && (g.maul.sides[opponentSide].hp) < hpBeforeOpponent)
      firstLeakOpponent = g.tick
    for (const side of [0, 1]) {
      const launch = g.maul.sides[side].launches.at(-1)
      if (!launch) continue
      if (side === captainSide) maxOrdersCaptain = Math.max(maxOrdersCaptain, launch.orders.length)
      else maxOrdersOpponent = Math.max(maxOrdersOpponent, launch.orders.length)
    }
  }
  if (!g.maul.result) {
    g.maul.result = {
      winner: null, draw: true, reason: 'timeout', tick: g.tick,
      lives: g.maul.sides.map(team => team.hp), timeout: true,
    }
  }
  const result = g.maul.result
  const towers = side => g.towers.filter(t => t.side === side)
  const sideInvestment = side => towers(side).reduce((sum, t) => sum + (t.spent ?? 0), 0)
  const sendSpend = side => g.maul.sides[side].launches
    .flatMap(launch => launch.orders)
    .reduce((sum, order) => sum + (order.cost ?? 0), 0)
  const income = side => rules.wave.maul.baseIncome + (g.maul.sides[side].income ?? 0)
  const slots = maulSlotsAt(g, g.tick)
  const actualCaptainLoss = Math.max(0, rules.wave.maul.lives - g.maul.sides[captainSide].hp)
  const actualOpponentLoss = Math.max(0, rules.wave.maul.lives - g.maul.sides[opponentSide].hp)
  const prediction = g.maul.captain.lastPrediction
  return {
    seed, difficulty, style: style ?? g.maul.captain.style, opponent,
    captainSide, opponentSide,
    scout, greedy,
    outcome: result.draw ? 'draw' : result.winner === captainSide ? 'win' : 'loss',
    reason: result.reason,
    ticks: result.tick ?? g.tick,
    seconds: Math.round((result.tick ?? g.tick) / 20 * 100) / 100,
    lives: { captain: g.maul.sides[captainSide].hp, opponent: g.maul.sides[opponentSide].hp },
    firstLeak: { captainTick: firstLeakCaptain, opponentTick: firstLeakOpponent },
    income: { captain: income(captainSide), opponent: income(opponentSide) },
    incomeLead: income(captainSide) - income(opponentSide),
    spend: {
      captainTowers: sideInvestment(captainSide),
      captainSends: sendSpend(captainSide),
      opponentTowers: sideInvestment(opponentSide),
      opponentSends: sendSpend(opponentSide),
    },
    unusedSlots: {
      captain: Math.max(0, slots - maxOrdersCaptain),
      opponent: Math.max(0, slots - maxOrdersOpponent),
    },
    predicted: prediction ? {
      ownLeak: prediction.ownLeak, enemyLeaks: prediction.enemyLeaks,
      tick: prediction.tick, actualOwnLoss: actualCaptainLoss, actualEnemyLoss: actualOpponentLoss,
    } : null,
    failedOrders: g.maul.captain.failures,
    decisions,
    decisionMs: decisions ? Math.round(stepMs / decisions * 1000) / 1000 : 0,
    timeout: result.timeout === true,
    failedCaptainOrders: g.maul.sides[captainSide].rejected ?? 0,
    failedOpponentOrders: state.failedOrders,
    towers: { captain: towers(captainSide).length, opponent: towers(opponentSide).length },
  }
}

function summarize(runs) {
  const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
  const groups = new Map()
  for (const run of runs) {
    const key = `${run.opponent}:${run.style}`
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(run)
  }
  return [...groups.entries()].map(([key, list]) => ({
    key,
    runs: list.length,
    winRate: mean(list.map(r => r.outcome === 'win' ? 1 : r.outcome === 'draw' ? 0.5 : 0)),
    meanSeconds: mean(list.map(r => r.seconds)),
    timeouts: list.filter(r => r.timeout).length,
    meanIncomeLead: mean(list.map(r => r.incomeLead)),
    meanTowerSpend: mean(list.map(r => r.spend.captainTowers)),
    meanSendSpend: mean(list.map(r => r.spend.captainSends)),
    meanUnusedSlots: mean(list.map(r => r.unusedSlots.captain)),
    meanFailedOrders: mean(list.map(r => r.failedOrders)),
    meanDecisionMs: mean(list.map(r => r.decisionMs)),
  }))
}

const args = parseArgs(process.argv.slice(2))
if (args.help) {
  help()
} else {
  const runs = []
  for (const seed of args.seeds) {
    const sides = args.bothSides ? [1, 0] : [1]
    for (const captainSide of sides) {
      runs.push(runDuel({
        seed, difficulty: args.difficulty, style: args.style, opponent: args.opponent,
        captainSide, scout: args.scout, greedy: args.greedy, maxTicks: args.maxTicks,
      }))
    }
  }
  const summary = summarize(runs)
  const width = Math.max(20, ...summary.map(row => row.key.length)) + 2
  console.log('Maul War balance simulation')
  console.log('Scenario'.padEnd(width) + 'Runs'.padStart(5) + 'Win%'.padStart(7) +
    'Time'.padStart(8) + 'Timeout'.padStart(8) + 'Income'.padStart(8) +
    'Towers'.padStart(8) + 'Sends'.padStart(8) + 'Free'.padStart(6) + 'Fail'.padStart(6) + 'ms/dec'.padStart(8))
  for (const row of summary) {
    console.log(
      row.key.padEnd(width) + String(row.runs).padStart(5) +
      (Math.round(row.winRate * 100) + '%').padStart(7) +
      (row.meanSeconds.toFixed(1) + 's').padStart(8) +
      String(row.timeouts).padStart(8) +
      row.meanIncomeLead.toFixed(1).padStart(8) +
      row.meanTowerSpend.toFixed(1).padStart(8) +
      row.meanSendSpend.toFixed(1).padStart(8) +
      row.meanUnusedSlots.toFixed(1).padStart(6) +
      row.meanFailedOrders.toFixed(1).padStart(6) +
      row.meanDecisionMs.toFixed(2).padStart(8),
    )
  }
  if (args.json) writeFileSync(args.json, JSON.stringify({ args, summary, runs }, null, 2) + '\n')
}
