import test from 'node:test'
import assert from 'node:assert/strict'
import { freshGreatwood } from './public/state.js'
import { act as rawAct } from './public/actions.js'
import { step } from './public/sim.js'
import { rules, waveSize } from './public/config.js'
import { isExplored, isVisible } from './public/explore.js'
import {
  GREATWOOD_TILES, greatwoodMaskFromBytes, setGreatwoodMaskBits, blankGreatwoodMask,
} from './public/greatwood-map.js'
import {
  updateGreatwoodVision, greatwoodRingAt, greatwoodDeath, greatwoodSeat, greatwoodSpawnOptions,
} from './public/greatwood.js'
import { mapAt, worldCell } from './public/world.js'
import {
  createBot, greatwoodRegion, greatwoodChooseSpawn, greatwoodAnnouncedBands,
} from './balance/bot.mjs'
import { initParty, assignRoles, syncSeats, playCompanions, partyAction, requestFor } from './companions.mjs'
import {
  runGreatwoodMatch, runGreatwoodSuite, summarizeGreatwoodRuns, entrySummary, campDeparture,
} from './balance/greatwood.mjs'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function greatwoodRun(humanRole, botCount = 2) {
  const g = freshGreatwood(1)
  const seats = [2, 3, 4].slice(0, botCount)
  const run = {
    game: g, serial: Math.max(1, ...seats), sessions: new Set([{ seat: 1 }]),
    bots: new Map(), swaps: new Map(), botTick: 0,
  }
  initParty(run)
  for (const seat of seats) partyAction(run, 1, { kind: 'addBot', target: seat })
  if (humanRole !== undefined) assert.equal(act(g, { kind: 'deploy', type: humanRole }, 1), undefined)
  syncSeats(run)
  assignRoles(run)
  return { g, run }
}

function fillBoard(g) {
  g.greatwood.explored = greatwoodMaskFromBytes(new Uint8Array(GREATWOOD_TILES).fill(1))
  updateGreatwoodVision(g)
}

test('Greatwood companions reserve missing roles, keep scarce construction first and preserve work and timers', () => {
  const builderHuman = greatwoodRun(-1, 2)
  assert.deepEqual(builderHuman.g.party.map(h => h.type).sort(), ['ranger', 0, -1].sort())
  const heroHuman = greatwoodRun(0, 2)
  assert.deepEqual(heroHuman.g.party.map(h => h.type).sort(), [-1, 'ranger', 0].sort())
  const rangerHuman = greatwoodRun('ranger', 2)
  assert.deepEqual(rangerHuman.g.party.map(h => h.type).sort(), [-1, 0, 'ranger'].sort())

  // One vacancy and both missing: construction is preferred; the human hero
  // or Rifleman covers the remaining job.
  const scarceHero = greatwoodRun(0, 1)
  assert.deepEqual(scarceHero.g.party.map(h => [h.player, h.type]), [[1, 0], [2, -1]])
  const scarceRanger = greatwoodRun('ranger', 1)
  assert.deepEqual(scarceRanger.g.party.map(h => [h.player, h.type]), [[1, 'ranger'], [2, -1]])

  // Queued human work moves with a swap instead of being erased.
  const swapped = greatwoodRun(-1, 2), g = swapped.g
  const human = g.party.find(h => h.player === 1)
  let tile = null
  for (let i = 0; i < g.width * g.height && tile == null; i++) {
    if (isExplored(g, 1, i) && i !== human.i && i !== human.to &&
        !g.towers.some(t => t.i === i)) {
      const err = act(g, { kind: 'build', i, type: 0, queue: true }, 1)
      if (err === undefined && human.orders.length) tile = i
    }
  }
  assert.ok(tile != null)
  const heroSeat = g.party.find(h => h.player !== 1 && h.type === 0).player
  // Swapping with an AI companion takes over immediately and hands the human
  // builder character (with queued work intact) to the companion seat.
  assert.equal(partyAction(swapped.run, 1, { kind: 'swapRole', target: heroSeat, type: 0 }), undefined)
  assignRoles(swapped.run)
  assert.equal(g.party.find(h => h.player === 1).type, 0)
  const former = g.party.find(h => h.player === heroSeat)
  assert.equal(former.type, -1)
  assert.ok(former.orders.some(order => order.kind === 'build' && order.i === tile))

  // A downed companion keeps the exact death timer across a role change.
  const down = greatwoodRun(0, 1)
  const bot = down.g.party.find(h => h.player === 2)
  greatwoodDeath(down.g, bot)
  const remaining = bot.respawn
  assignRoles(down.run)
  assert.equal(bot.respawn, remaining)
  assert.equal(greatwoodSeat(down.g, 2).deaths, 1)
})

test('Greatwood observation decisions ignore unseen threats until reveal', () => {
  function setup() {
    const g = freshGreatwood(9)
    const run = {
      game: g, serial: 3, sessions: new Set([{ seat: 1 }]),
      bots: new Map(), swaps: new Map(), botTick: 0,
    }
    initParty(run)
    partyAction(run, 1, { kind: 'addBot', target: 2 })
    partyAction(run, 1, { kind: 'addBot', target: 3 })
    act(g, { kind: 'deploy', type: -1 }, 1)
    act(g, { kind: 'deploy', type: 'ranger' }, 2)
    act(g, { kind: 'deploy', type: 0 }, 3)
    assignRoles(run)
    syncSeats(run)
    return { g, run }
  }
  const a = setup(), b = setup()
  // Hidden bearer differs in position and existence, but neither can see it.
  b.g.units = [{
    id: 999, type: 'guard', task: 'bearer', ring: 'north', goal: 'North',
    i: 700, to: 700, a: 70, b: 7, p: 0, hp: 100, max: 100, attack: 5, arrivalAt: 1000,
  }]
  for (let t = 0; t < 40; t++) {
    for (const side of [a, b]) {
      syncSeats(side.run)
      playCompanions(side.run)
      step(side.g)
    }
  }
  const observable = g => ({
    party: g.party.map(h => [h.player, h.type, h.a, h.b, h.destination, h.target, h.orders]),
    towers: g.towers.map(t => [t.i, t.type, t.level]),
    gold: g.gold,
    explored: g.greatwood.explored,
  })
  assert.deepEqual(observable(a.g), observable(b.g))
})

test('Greatwood strategies produce different legal forward and fallback layouts on the same map', () => {
  function layout(strategy, wave) {
    const g = freshGreatwood(17)
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    fillBoard(g)
    g.wave = wave
    const bot = createBot({ greatwoodStrategy: strategy, towerWeights: [1, 1, 1], diversity: 0.2 }, { seat: 1, role: -1 })
    for (let t = 0; t < 700; t++) { bot.act(g); step(g) }
    return {
      towers: g.towers.map(t => [t.i, t.type, t.level]),
      regions: g.towers.reduce((map, t) => {
        const region = greatwoodRegion(g, t.i)
        map[region] = (map[region] ?? 0) + 1
        return map
      }, {}),
    }
  }
  for (const wave of [0, 3]) {
    const home = layout('home', wave)
    const mixed = layout('mixed', wave)
    const split = layout('split', wave)
    assert.ok(home.towers.length > 0 && mixed.towers.length > 0 && split.towers.length > 0)
    assert.notDeepEqual(home.towers, mixed.towers)
    assert.notDeepEqual(home.towers, split.towers)
    assert.notDeepEqual(mixed.towers, split.towers)
    assert.ok((home.regions.home ?? 0) > (mixed.regions.home ?? 0), 'home concentrates on common approach')
    assert.ok((mixed.regions.home ?? 0) > 0, 'mixed keeps a common fallback')
    assert.ok((mixed.regions.north ?? 0) + (mixed.regions.centre ?? 0) + (mixed.regions.south ?? 0) > 0)
    assert.ok((split.regions.home ?? 0) === 0, 'split invests forward instead of home')
  }
})

test('Greatwood rotation holds ties, recovers red rings and intercepts without a Rifleman', () => {
  function rangerState(progress) {
    const g = freshGreatwood(3)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
    fillBoard(g)
    assert.equal(act(g, { kind: 'start' }), undefined)
    g.greatwood.schedule = []
    g.spawned = waveSize(g)
    g.greatwood.lastBearerArrival = 1
    for (const [id, value] of Object.entries(progress)) {
      const ring = greatwoodRingAt(g, id)
      ring.progress = value
      ring.inside = [value === 60 ? 1 : 0, 0]
    }
    return g
  }
  const tie = rangerState({ north: 30, centre: 60, south: 60 })
  const th = tie.party[0], north = greatwoodRingAt(tie, 'north')
  north.inside = [1, 1]
  th.a = north.a; th.b = north.b
  th.i = th.to = Math.round(north.b) * tie.width + Math.round(north.a)
  updateGreatwoodVision(tie)
  const tbot = createBot({ greatwoodStrategy: 'mixed' }, { seat: 1, role: 'ranger' })
  tbot.act(tie)
  assert.equal(th.input?.fire, false)
  assert.ok(Math.abs(th.input?.forward ?? 0) < 0.01 && Math.abs(th.input?.right ?? 0) < 0.01,
    'holds the tied ring instead of wandering')

  const red = rangerState({ north: -60, centre: 60, south: 60 })
  const home = greatwoodRingAt(red, 'centre'), rh = red.party[0]
  rh.a = home.a; rh.b = home.b
  rh.i = rh.to = Math.round(home.b) * red.width + Math.round(home.a)
  updateGreatwoodVision(red)
  const rbot = createBot({ greatwoodStrategy: 'mixed' }, { seat: 1, role: 'ranger' })
  rbot.act(red)
  const moved = Math.abs(rh.input?.forward ?? 0) + Math.abs(rh.input?.right ?? 0)
  assert.ok(moved > 0.05, 'moves to recover a fully red ring once the field is safe')

  // No-Rifleman interception: a visible bearer on the approach is killed
  // before it enters the capture radius.
  const g = freshGreatwood(31)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  fillBoard(g)
  const ring = greatwoodRingAt(g, 'north')
  const path = mapAt(g, 0).pathTiles.north
  const approach = path.filter(i => {
    const col = i % g.width, row = Math.floor(i / g.width)
    return col <= ring.a - 5 && col >= ring.a - 18 && Math.abs(row - ring.b) <= 4
  })
  assert.ok(approach.length >= 5)
  const h = g.party[0]
  const heroTile = approach[Math.floor(approach.length * 0.35)]
  const bearerTile = approach[Math.floor(approach.length * 0.05)]
  h.level = 3; h.points = 2
  h.a = heroTile % g.width; h.b = Math.floor(heroTile / g.width)
  h.i = h.to = heroTile
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.greatwood.lastBearerArrival = 1e9
  g.units = [{
    id: 900, type: 'guard', task: 'bearer', ring: 'north', goal: 'North',
    i: bearerTile, to: bearerTile,
    a: bearerTile % g.width, b: Math.floor(bearerTile / g.width),
    p: 0, hp: 128, max: 128, attack: 16, arrivalAt: 1e9,
  }]
  updateGreatwoodVision(g)
  const hbot = createBot({ greatwoodStrategy: 'mixed', hero: 0 }, { seat: 1, role: 0 })
  let entered = false, killed = false
  for (let t = 0; t < 220; t++) {
    hbot.act(g); step(g)
    const unit = g.units[0]
    if (unit && Math.hypot(unit.a - ring.a, unit.b - ring.b) <= 2.4) entered = true
    if (!unit) { killed = !entered && ring.progress !== -60; break }
  }
  assert.equal(entered, false)
  assert.equal(killed, true)
})

test('Greatwood respawn choices use forward rings when safe and fall back to keep when contested', () => {
  const g = freshGreatwood(51)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  fillBoard(g)
  const h = g.party[0], ring = greatwoodRingAt(g, 'north')
  ring.progress = 60
  ring.inside = [1, 0]
  h.a = ring.a - 10; h.b = ring.b
  h.i = h.to = worldCell(g, h.a, h.b)
  assert.equal(act(g, { kind: 'start' }), undefined)
  greatwoodDeath(g, h)
  const bot = createBot({ hero: 0 }, { seat: 1, role: 0 })
  greatwoodChooseSpawn(g, 1, h, bot)
  assert.equal(greatwoodSeat(g, 1).spawn, 'north')

  const contested = freshGreatwood(51)
  assert.equal(act(contested, { kind: 'deploy', type: 0 }), undefined)
  fillBoard(contested)
  const ch = contested.party[0], cr = greatwoodRingAt(contested, 'north')
  cr.progress = 60
  cr.inside = [1, 0]
  ch.a = cr.a - 10; ch.b = cr.b
  contested.units = [{
    id: 9, type: 'guard', task: 'bearer', ring: 'north', i: worldCell(contested, cr.a, cr.b),
    to: worldCell(contested, cr.a, cr.b), a: cr.a, b: cr.b, hp: 10, max: 10, attack: 1,
  }]
  assert.equal(act(contested, { kind: 'start' }), undefined)
  greatwoodDeath(contested, ch)
  assert.equal(greatwoodSpawnOptions(contested, ch)[0].id, 'keep')
  const cbot = createBot({ hero: 0 }, { seat: 1, role: 0 })
  greatwoodChooseSpawn(contested, 1, ch, cbot)
  assert.equal(greatwoodSeat(contested, 1).spawn, 'keep')
})

test('live runner records one host start per wave, reconciles the ledger and reports diagnostics separately', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: 'ranger', human: false },
    { seat: 3, role: 0, human: false },
  ]
  const result = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed',
    planningTicks: 80, maxTicks: 1800,
  })
  assert.equal(new Set(result.startLogs.map(log => log.wave)).size, result.startLogs.length)
  assert.ok(result.startLogs.every(log => log.accepted))
  assert.equal(result.economy.reconciliation.delta, 0)
  assert.equal(result.economy.startingGold, rules.wave.greatwood.gold)
  assert.ok(result.clocks.planningTicks > 0 && result.clocks.playTicks > 0)
  assert.equal(Array.isArray(result.bearers), true)

  const stalled = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed',
    planningTicks: 20, maxTicks: 300, hostStall: true,
  })
  assert.equal(stalled.outcome, 'timeout')
  assert.equal(stalled.timeoutKind, 'planning-stall')
  assert.equal(stalled.diagnostic.seed, 1)
  assert.ok(Array.isArray(stalled.diagnostic.recentCommands))
  assert.ok(stalled.diagnostic.recentCommands.length > 0)

  const rejected = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed',
    planningTicks: 20, maxTicks: 300, rejectStart: true,
  })
  assert.equal(rejected.outcome, 'invalid')
  assert.equal(rejected.failureType, 'rejected-start')
  assert.equal(rejected.failure?.cause, 'rejected-start')
  const summary = summarizeGreatwoodRuns([stalled, rejected])
  assert.equal(Object.values(summary)[0].losses, 0)
  assert.equal(Object.values(summary)[0].wins, 0)
})

test('fresh fixture and legal Day 37 Camp departure match entry scaling and first spawns', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: 'ranger', human: false },
    { seat: 3, role: 0, human: false },
  ]
  const fresh = freshGreatwood(1, 'normal')
  const g = fresh
  const run = {
    game: g, serial: 3, sessions: new Set([{ seat: 1 }]),
    bots: new Map(), swaps: new Map(), botTick: 0,
  }
  initParty(run)
  partyAction(run, 1, { kind: 'addBot', target: 2 })
  partyAction(run, 1, { kind: 'addBot', target: 3 })
  act(g, { kind: 'deploy', type: -1 }, 1)
  act(g, { kind: 'deploy', type: 'ranger' }, 2)
  act(g, { kind: 'deploy', type: 0 }, 3)
  syncSeats(run)
  const freshEntry = entrySummary(g)
  const camp = campDeparture({ seed: 1, difficulty: 'normal', hero: 0, roster })
  const campEntry = entrySummary(camp)
  assert.deepEqual(campEntry.waveScale, freshEntry.waveScale)
  assert.deepEqual(campEntry.firstSpawns, freshEntry.firstSpawns)
  assert.equal(campEntry.gold, freshEntry.gold)
  assert.equal(campEntry.slots, freshEntry.slots)
  assert.ok(campEntry.resources.kit.heroes['0'].level > 1, 'Camp carries earned progression')
  const freshHero = freshEntry.resources.party.find(h => h.role === 'Rowan')
  assert.equal(freshHero.level, 1, 'fresh fixture remains the lower-progression sensitivity case')
})
