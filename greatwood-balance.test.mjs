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
  runGreatwoodMatch, runGreatwoodSuite, summarizeGreatwoodRuns, compareGreatwoodReports,
  entrySummary, campDeparture,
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
    if (wave === 0) {
      assert.ok(home.towers.length > mixed.towers.length && mixed.towers.length >= split.towers.length,
        'opening strategies split the first bend differently')
    } else {
      assert.ok((home.regions.home ?? 0) > (mixed.regions.home ?? 0), 'home concentrates on common approach')
      assert.ok((mixed.regions.home ?? 0) > 0, 'mixed keeps a common fallback')
      assert.ok((mixed.regions.north ?? 0) + (mixed.regions.centre ?? 0) + (mixed.regions.south ?? 0) > 0)
      assert.ok((split.regions.home ?? 0) === 0, 'split invests forward instead of home')
    }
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
  const tie = rangerState({ a: 30, b: 60, c: 60 })
  const th = tie.party[0], north = greatwoodRingAt(tie, 'a')
  north.inside = [1, 1]
  th.a = north.a; th.b = north.b
  th.i = th.to = Math.round(north.b) * tie.width + Math.round(north.a)
  updateGreatwoodVision(tie)
  const tbot = createBot({ greatwoodStrategy: 'mixed' }, { seat: 1, role: 'ranger' })
  tbot.act(tie)
  assert.equal(th.input?.fire, false)
  assert.ok(Math.abs(th.input?.forward ?? 0) < 0.01 && Math.abs(th.input?.right ?? 0) < 0.01,
    'holds the tied ring instead of wandering')

  const red = rangerState({ a: -60, b: 60, c: 60 })
  const home = greatwoodRingAt(red, 'b'), rh = red.party[0]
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
  const ring = greatwoodRingAt(g, 'a')
  const { a, b } = mapAt(g, 0).midpoint
  const mid = b * g.width + a
  const h = g.party[0]
  const heroTile = (b + 2) * g.width + a
  const bearerTile = mid
  h.level = 3; h.points = 2
  h.a = heroTile % g.width; h.b = Math.floor(heroTile / g.width)
  h.i = h.to = heroTile
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.greatwood.lastBearerArrival = 1e9
  g.units = [{
    id: 900, type: 'guard', task: 'bearer', ring: 'a', goal: 'A',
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
  const h = g.party[0], ring = greatwoodRingAt(g, 'a')
  ring.progress = 60
  ring.inside = [1, 0]
  h.a = ring.a - 4; h.b = ring.b
  h.i = h.to = worldCell(g, h.a, h.b)
  assert.equal(act(g, { kind: 'start' }), undefined)
  greatwoodDeath(g, h)
  const bot = createBot({ hero: 0 }, { seat: 1, role: 0 })
  greatwoodChooseSpawn(g, 1, h, bot)
  assert.equal(greatwoodSeat(g, 1).spawn, 'a')

  const contested = freshGreatwood(51)
  assert.equal(act(contested, { kind: 'deploy', type: 0 }), undefined)
  fillBoard(contested)
  const ch = contested.party[0], cr = greatwoodRingAt(contested, 'a')
  cr.progress = 60
  cr.inside = [1, 0]
  ch.a = cr.a - 4; ch.b = cr.b
  contested.units = [{
    id: 9, type: 'guard', task: 'bearer', ring: 'a', i: worldCell(contested, cr.a, cr.b),
    to: worldCell(contested, cr.a, cr.b), a: cr.a, b: cr.b, hp: 10, max: 10, attack: 1,
  }]
  assert.equal(act(contested, { kind: 'start' }), undefined)
  greatwoodDeath(contested, ch)
  assert.equal(greatwoodSpawnOptions(contested, ch)[0].id, 'keep')
  const cbot = createBot({ hero: 0 }, { seat: 1, role: 0 })
  greatwoodChooseSpawn(contested, 1, ch, cbot)
  assert.equal(greatwoodSeat(contested, 1).spawn, 'keep')
})

test('live runner tracks automatic columns after a single host start, reconciles the ledger and reports diagnostics separately', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: 'ranger', human: false },
    { seat: 3, role: 0, human: false },
  ]
  const result = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed',
    planningTicks: 80, maxTicks: 1800,
  })
  assert.deepEqual(result.startLogs.map(log => log.wave), [0])
  assert.deepEqual(result.waveStarts.map(log => log.wave), [0, 1])
  assert.ok(result.startLogs.every(log => log.accepted))
  assert.equal(result.economy.reconciliation.delta, 0)
  assert.equal(result.economy.startingGold, rules.wave.forestRebalance.greatwood.gold)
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
  const fresh = freshGreatwood(1, 'easy')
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
  const camp = campDeparture({ seed: 1, difficulty: 'easy', hero: 0, roster })
  const campEntry = entrySummary(camp)
  assert.deepEqual(campEntry.waveScale, freshEntry.waveScale)
  assert.deepEqual(campEntry.firstSpawns, freshEntry.firstSpawns)
  assert.equal(campEntry.gold, freshEntry.gold)
  assert.equal(campEntry.slots, freshEntry.slots)
  assert.ok(campEntry.resources.kit.heroes['0'].level > 1, 'Camp carries earned progression')
  const freshHero = freshEntry.resources.party.find(h => h.role === 'Rowan')
  assert.equal(freshHero.level, 1, 'fresh fixture remains the lower-progression sensitivity case')
})


test('Greatwood wave survival uses actual starts and clears and reports incomplete observations separately', () => {
  const win = {
    scenario: 's', outcome: 'win', wavesCleared: 4, completedWaves: 4,
    waveStarts: [0, 1, 2, 3].map(wave => ({ wave })),
    waves: [0, 1, 2, 3].map(wave => ({ wave, cleared: true })),
    hearts: 5,
  }
  const firstLoss = {
    scenario: 's', outcome: 'loss', wavesCleared: 0, failingWave: 0,
    waveStarts: [{ wave: 0 }], waves: [{ wave: 0, cleared: false }], hearts: 5,
  }
  const rejected = {
    scenario: 's', outcome: 'invalid', failureType: 'rejected-start', wavesCleared: 0,
    waveStarts: [], waves: [], hearts: 5,
  }
  const incomplete = {
    scenario: 's', outcome: 'timeout', timeoutKind: 'play-timeout', failingWave: 1,
    waveStarts: [{ wave: 0 }, { wave: 1 }], waves: [{ wave: 0, cleared: true }],
    incompleteWaves: [{ wave: 1, reason: 'timeout' }], hearts: 5,
  }
  const summary = summarizeGreatwoodRuns([win, firstLoss, rejected]).s
  assert.deepEqual(summary.waveSurvival, {
    0: { reached: 2, survived: 1, rate: 0.5 },
    1: { reached: 1, survived: 1, rate: 1 },
    2: { reached: 1, survived: 1, rate: 1 },
    3: { reached: 1, survived: 1, rate: 1 },
  })
  const withIncomplete = summarizeGreatwoodRuns([win, firstLoss, rejected, incomplete]).s
  assert.deepEqual(withIncomplete.incompleteWaveObservations, { 1: 1 })
  assert.equal(withIncomplete.waveSurvival[1].reached, 1)
  // Synthetic legacy rows without wave arrays still avoid the phantom index 4.
  const legacyWin = { scenario: 's', outcome: 'win', wavesCleared: 4, hearts: 5 }
  const legacyLoss = { scenario: 's', outcome: 'loss', wavesCleared: 0, failingWave: 0, hearts: 5 }
  assert.deepEqual(summarizeGreatwoodRuns([legacyWin, legacyLoss]).s.waveSurvival, summary.waveSurvival)
})

test('Greatwood report comparison pairs unique decisive rows, records exclusions, duplicates and config changes', () => {
  const run = (seed, outcome, extra = {}) => ({
    scenario: 's', seed, mode: 'live', roster: [{ seat: 1, role: -1, human: true }],
    outcome, settings: { humanCadence: 5, planningBudget: 1000, strategy: 'mixed' },
    fixture: 'fresh', difficulty: 'normal', hero: 0,
    fixtureIdentity: { fixture: 'fresh', progression: 'lower-fresh', hero: 0 },
    entry: { seed }, hearts: 5, playSeconds: 10, towers: 1, ...extra,
  })
  const report = (runs, meta = {}) => ({
    runs, meta: {
      configHash: 'aaa', humanCadence: 5, planningTicks: 1000,
      strategy: 'mixed', fixture: 'fresh', difficulty: 'normal', ...meta,
    },
  })
  const compared = compareGreatwoodReports(
    report([run(1, 'win'), run(2, 'loss')]),
    report([run(1, 'invalid'), run(2, 'win')]),
  )
  assert.equal(compared.validPairs, 1)
  assert.equal(compared.winRateDelta, 1)
  assert.deepEqual(compared.paired, {
    valid: 1, both: 1, same: 0, gained: 1, lost: 0, excluded: 1, duplicates: 0, missing: 0,
  })
  assert.ok(compared.excluded[0].reason.includes('invalid'))

  const noPairs = compareGreatwoodReports(report([run(1, 'timeout')]), report([run(1, 'win')]))
  assert.equal(noPairs.validPairs, 0)
  assert.equal(noPairs.winRateDelta, null)

  const duplicates = compareGreatwoodReports(
    report([run(1, 'win'), run(1, 'loss'), run(2, 'win')]),
    report([run(1, 'win'), run(3, 'win')]),
  )
  assert.equal(duplicates.duplicates.base[0].count, 2)
  assert.ok(duplicates.missing.base.some(entry => entry.key.includes('|3|')))
  assert.ok(duplicates.missing.current.some(entry => entry.key.includes('|2|')))
  assert.equal(duplicates.validPairs, 0)
  assert.equal(duplicates.winRateDelta, null)

  const mismatch = compareGreatwoodReports(
    report([run(1, 'win')]),
    report([run(1, 'win', { settings: { humanCadence: 10, planningBudget: 1000, strategy: 'mixed' } })]),
  )
  assert.equal(mismatch.compatible, false)
  assert.equal(mismatch.validPairs, 0)
  assert.equal(mismatch.winRateDelta, null)
  assert.ok(mismatch.excluded[0].mismatches.includes('cadence'))

  const strategyMismatch = compareGreatwoodReports(
    report([run(1, 'win')]),
    report([run(1, 'win', { strategy: 'home' })], { strategy: 'home' }),
  )
  assert.equal(strategyMismatch.validPairs, 0)
  assert.ok(strategyMismatch.compatibility.dimensions.includes('strategy'))

  const mapMismatch = compareGreatwoodReports(
    report([run(1, 'win', { boardSeed: 11 })]),
    report([run(1, 'win', { boardSeed: 12 })]),
  )
  assert.equal(mapMismatch.validPairs, 0)
  assert.ok(mapMismatch.compatibility.dimensions.includes('map'))

  const config = compareGreatwoodReports(
    report([run(1, 'win')], { configHash: 'aaa' }),
    report([run(1, 'win')], { configHash: 'bbb', configDiff: 'greatwood gold 380 -> 400' }),
  )
  assert.equal(config.validPairs, 1)
  assert.equal(config.configChanged, true)
  assert.equal(config.config.intendedDifference, 'greatwood gold 380 -> 400')
})

test('Greatwood ledger independently checks kill payouts, refunds and unexplained credits', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: null, human: false },
    { seat: 3, role: null, human: false },
  ]
  const result = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed', planningTicks: 60, maxTicks: 1600,
  })
  assert.equal(result.economy.reconciliation.ok, true)
  assert.equal(result.economy.reconciliation.mismatches.length, 0)
  assert.equal(result.economy.rewards,
    result.economy.rewardEvents.reduce((sum, entry) => sum + entry.reward, 0))
  assert.equal(result.economy.refunds,
    result.economy.refundEvents.reduce((sum, entry) => sum + entry.refund, 0))
  assert.equal(result.economy.reconciliation.expected,
    result.economy.startingGold + result.economy.rewards + result.economy.refunds -
    result.economy.placedPurchases - result.economy.upgrades)
  assert.equal(result.economy.reconciliation.actual, result.economy.endingGold)

  let credited = false
  const unexplained = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed', planningTicks: 20, maxTicks: 120,
    hiddenThreatProbe: (g) => {
      if (credited) return
      credited = true
      g.gold += 13
    },
  })
  assert.equal(credited, true)
  assert.equal(unexplained.economy.reconciliation.ok, false)
  assert.equal(unexplained.economy.reconciliation.delta, 13)
  assert.ok(unexplained.economy.reconciliation.mismatches.length >= 1)
})

test('Greatwood automatic live roles fill inherited duplicate bot heroes at a safe planning boundary', () => {
  const g = freshGreatwood(1)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 3), undefined)
  const run = {
    game: g, serial: 3, sessions: new Set([{ seat: 1 }]),
    bots: new Map([[2, null], [3, null]]), swaps: new Map(), botTick: 0,
  }
  syncSeats(run)
  // One bot hero has queued work; the other is healthy and covers the gap.
  const queued = g.party.find(h => h.player === 2)
  queued.orders = [{ kind: 'move', i: queued.i }]
  assignRoles(run)
  assert.equal(g.party.find(h => h.player === 1).type, -1, 'human seat stays Builder')
  assert.equal(queued.type, 0, 'queued hero keeps its orders and role')
  assert.equal(g.party.find(h => h.player === 3).type, 'ranger', 'free bot hero covers Rifleman duty')

  // A downed bot keeps its timer when another seat is unavailable; no role
  // change may clear the countdown.
  const down = freshGreatwood(1)
  assert.equal(act(down, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(down, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(down, { kind: 'deploy', type: 1 }, 3), undefined)
  const downRun = {
    game: down, serial: 3, sessions: new Set([{ seat: 1 }]),
    bots: new Map([[2, null], [3, null]]), swaps: new Map(), botTick: 0,
  }
  syncSeats(downRun)
  const timed = down.party.find(h => h.player === 2)
  greatwoodDeath(down, timed)
  const remaining = timed.respawn
  down.party.find(h => h.player === 3).orders = [{ kind: 'move', i: 1 }]
  assignRoles(downRun)
  assert.equal(timed.respawn, remaining)
  assert.equal(down.party.find(h => h.player === 1).type, -1)
  assert.equal(down.party.find(h => h.player === 3).orders.length, 1)
})

test('Greatwood fixtures retain input and board seeds and record missing Camp fixtures', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: null, human: false },
    { seat: 3, role: null, human: false },
  ]
  const camp = campDeparture({ seed: 1, difficulty: 'easy', hero: 0, roster })
  const campEntry = entrySummary(camp)
  assert.equal(campEntry.inputSeed, 1)
  assert.equal(campEntry.seed, camp.seed)
  assert.notEqual(campEntry.seed, campEntry.inputSeed)
  const fresh = freshGreatwood(campEntry.seed, 'easy')
  for (const seat of roster) {
    if (seat.role != null) assert.equal(act(fresh, { kind: 'deploy', type: seat.role }, seat.seat), undefined)
  }
  const freshEntry = entrySummary(fresh, { inputSeed: campEntry.seed })
  assert.equal(freshEntry.seed, campEntry.seed)
  assert.deepEqual(freshEntry.waveScale, campEntry.waveScale)
  assert.deepEqual(freshEntry.firstSpawns, campEntry.firstSpawns)
  assert.ok(campEntry.resources.kit.heroes['0'].level > 1)
  assert.equal(freshEntry.resources.kit.heroes['0']?.level ?? 1, 1)

  const missing = runGreatwoodMatch({ seed: 3, fixture: 'camp', difficulty: 'nightmare' })
  assert.equal(missing.outcome, 'invalid')
  assert.equal(missing.failureType, 'fixture-missing')
  assert.equal(missing.inputSeed, 3)
  assert.equal(missing.boardSeed, null)
  assert.equal(missing.fixtureIdentity.status, 'missing')
  assert.equal(missing.fixtureIdentity.inputSeed, 3)
  const suite = runGreatwoodSuite({
    seeds: [3], mode: 'live', scenarios: [{ id: 'missing', fixture: 'camp' }],
    difficulty: 'nightmare',
  })
  assert.equal(suite.meta.seeds.includes(3), true)
  assert.equal(suite.runs.length, 1)
  assert.equal(suite.runs[0].fixtureIdentity.status, 'missing')
  assert.equal(suite.meta.missingFixtures[0].seed, 3)
  assert.equal(suite.meta.missingFixtures[0].inputSeed, 3)
})


test('live automatic presets log filled roles at start and sales refund independently', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: null, human: false },
    { seat: 3, role: null, human: false },
  ]
  const short = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed', planningTicks: 5, maxTicks: 40,
  })
  assert.ok(short.startLogs.length > 0)
  assert.deepEqual(short.startLogs[0].actualRoles.map(row => [row.seat, row.role]), [
    [1, 'builder'], [2, 'ranger'], [3, 'Rowan'],
  ])

  let sold = false, soldSpent = 0
  const sale = runGreatwoodMatch({
    seed: 1, mode: 'live', roster, strategy: 'mixed', planningTicks: 120, maxTicks: 500,
    hiddenThreatProbe: (g) => {
      if (sold || !g.towers.length || g.phase !== 'plan') return
      const tower = g.towers[0]
      const error = act(g, { kind: 'sell', i: tower.i, confirm: true, phase: g.phase }, 1)
      if (!error) { sold = true; soldSpent = tower.spent }
    },
  })
  assert.equal(sold, true)
  assert.equal(sale.economy.salesCount, 1)
  assert.equal(sale.economy.refundEvents.length, 1)
  assert.equal(sale.economy.refunds, soldSpent)
  assert.equal(sale.economy.reconciliation.ok, true)
})

test('matched-board fresh and Camp fixtures spawn the same HP under locked wave scaling', () => {
  const roster = [
    { seat: 1, role: -1, human: true },
    { seat: 2, role: null, human: false },
    { seat: 3, role: null, human: false },
  ]
  const camp = runGreatwoodMatch({
    seed: 1, mode: 'live', fixture: 'camp', roster, strategy: 'mixed', difficulty: 'easy',
    planningTicks: 300, maxTicks: 60000,
  })
  const fresh = runGreatwoodMatch({
    seed: camp.boardSeed, mode: 'live', fixture: 'fresh', roster, strategy: 'mixed', difficulty: 'easy',
    planningTicks: 300, maxTicks: 60000,
  })
  // The two matches can end at different times. Compare only observed
  // columns present in both reports, including the opening columns.
  const commonWave = Math.min(camp.waveScaling.at(-1)?.wave ?? -1, fresh.waveScaling.at(-1)?.wave ?? -1)
  assert.ok(commonWave >= 1)
  assert.deepEqual(
    fresh.waveScaling.filter(w => w.wave <= commonWave)
      .map(w => ({ wave: w.wave, world: w.worldScaling, scale: w.waveScale })),
    camp.waveScaling.filter(w => w.wave <= commonWave)
      .map(w => ({ wave: w.wave, world: w.worldScaling, scale: w.waveScale })),
  )
  // The last common column may be interrupted. Every earlier column
  // had finished spawning when the next column was observed.
  const signature = run => [...new Set(run.spawns
    .filter(spawn => spawn.wave < commonWave)
    .map(spawn => `${spawn.wave}:${spawn.unitType}:${spawn.maxHp}`))].sort()
  assert.deepEqual(signature(fresh), signature(camp))
  assert.ok(camp.entry.resources.kit.heroes['0'].level > (fresh.entry.resources.kit.heroes['0']?.level ?? 1))
})

test('Greatwood rotates a nearly full companion Builder out during the construction window', () => {
  const { g, run } = greatwoodRun(0, 2)
  g.greatwood.phase = 'field'
  g.wave = g.greatwood.tuning.windows[0]
  g.greatwood.windowTicks = 200
  const builder = g.party.find(h => h.type === -1)
  const ranger = g.party.find(h => h.type === 'ranger')
  g.towers = Array.from({ length: Math.floor(g.greatwood.tuning.slots / g.party.length) - 5 }, (_, n) => ({
    i: n + 1, type: 0, level: 0, owner: builder.player,
  }))
  for (let i = 0; i < 3; i++) assignRoles(run)
  assert.equal(g.party.find(h => h.player === 1).type, 0)
  assert.equal(builder.type, 'ranger')
  assert.equal(ranger.type, -1)
})

test('Greatwood hero follows the public siege marker out of sight and breaks the shield', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  g.greatwood.phase = 'field'
  g.wave = g.greatwood.tuning.siegeWave - 1
  assert.equal(act(g, { kind: 'start' }), undefined)
  // Isolate the sortie from lane defenses. All movement and damage use
  // ordinary commands, including the return trip after a death.
  g.greatwood.schedule = []
  const bot = createBot({ hero: 0 }, { seat: 1, role: 0 })
  for (let t = 0; t < 4500 && !g.greatwood.secured; t++) {
    if (t % 5 === 0) bot.act(g)
    step(g)
  }
  assert.ok(g.greatwood.siege.towersDown >= 2)
  assert.ok(g.greatwood.secured)
})

test('Greatwood keeps a spare companion on the assault through the final window', () => {
  const { g, run } = greatwoodRun(-1, 2)
  const ranger = g.party.find(h => h.type === 'ranger')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, ranger.player), undefined)
  g.greatwood.phase = 'field'
  g.wave = 20
  g.greatwood.windowTicks = 200
  g.towers = Array.from({ length: 34 }, (_, n) => ({
    i: n + 1, type: 0, level: 0, owner: 1,
  }))
  for (let i = 0; i < 3; i++) assignRoles(run)
  assert.equal(ranger.type, 'ranger')
  assert.equal(g.party.filter(h => h.type === -1).length, 1)
})
