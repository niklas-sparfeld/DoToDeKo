import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configure, waves, waveSize } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import { onward, saveCheckpoint, restoreCheckpoint } from './public/state.js'
import {
  campaignBoardFor, campaignOutcome, commitCampaignPractice, commitCampaignVictory,
  packAttemptSnapshot, prepareCampaignAttempt, restoreCampaignSnapshot, updateAttemptProgress,
} from './campaign.mjs'
import {
  CAMPAIGN_DESTINATIONS, campaignDestinationVariants, campaignHasVictory, campaignRecommendation,
  destinationUnlocked, findCampaignDestination,
} from './public/campaign.js'
import { addPartyMember, createPartyRecord } from './public/party.js'
import { availableCharacters, levelLimit } from './public/expedition.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { worldPolicy, shovelAllowed } from './public/world-policy.js'
import { W, H, mapAt, localTile, sectorOf } from './public/world.js'
import { completeGatheringStorm } from './public/gathering-storm.js'
import { freshGreatwood, freshThreeWatches, freshForkedPath, freshIronwood, freshGatheringStorm } from './public/state.js'
import { secureGreatwood, secureThreeWatches, secureForkedPath, secureIronwood } from './tests/forest.mjs'
import {
  startServer, stopServer, login, api, connect, action, readState, savedRun, waitFor,
} from './tests/server.mjs'
import {
  finishSavedPractice, finishSavedSliceBoard, seedCampaignRoute, seedSavedBattleStats,
} from './tests/campaign.mjs'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function attemptFor(destination, difficulty = 'easy', extra = {}) {
  return {
    version: 1, id: 'attempt-' + destination.id, destination: destination.id,
    variant: destination.variant, mode: destination.mode, seed: 42, difficulty,
    status: 'active', outcome: null, objectives: [], counters: {}, committed: false, ...extra,
  }
}

function realJourneyTo(target, seed = 42) {
  const g = fresh('journey', 1, seed, 'easy')
  const discovered = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4, 10: 4 }
  for (let depth = 1; depth < target; depth++) {
    g.discovered = discovered[depth + 1] ?? 4
    onward(g)
  }
  if (target <= 3) g.discovered = target - 1
  else if (target === 4) g.discovered = 3
  else g.discovered = 4
  return g
}

// Compare the isolated sector with the real leftmost Journey frontier block.
function sectorParity(real, stand, depth) {
  for (let row = 0; row < H; row++) {
    for (let col = 0; col < W; col++) {
      const local = row * W + col
      const global = row * real.width + col
      const a = mapAt(real, global), b = mapAt(stand, local)
      assert.equal(!!a.tree[local], !!b.tree[local], 'tree ' + row + ',' + col)
      assert.equal(a.terrain[local]?.id ?? null, b.terrain[local]?.id ?? null, 'terrain ' + row + ',' + col)
      assert.equal(a.lane?.[local] ?? 0, b.lane?.[local] ?? 0, 'lane ' + row + ',' + col)
      assert.equal(a.elevation[local], b.elevation[local], 'elevation ' + row + ',' + col)
      const realNext = real.next[global]
      const expected = realNext < 0 ? -1
        : (depth === 5 ? Math.floor(realNext / real.width) * stand.width + realNext % real.width
          : localTile(real, realNext))
      assert.equal(stand.next[row * stand.width + col], expected, 'route ' + row + ',' + col)
    }
  }
}

test('later main-route boards match their legal Journey sectors without old sectors', () => {
  const cases = [
    ['old-foundry', 3, { gold: 100, chars: [-1, -2] }],
    ['sunken-road', 4, { gold: 60, chars: [-1, -2, 0, 1, 2] }],
    ['timberwatch', 5, { gold: 0, chars: ['ranger'] }],
    ['rime-cut', 6, { gold: 400, light: 'rime' }],
    ['halyards', 7, { gold: 380, light: 'yard' }],
    ['ferry-bell', 8, { gold: 40, light: 'ferry' }],
    ['lamp-house', 9, { gold: 120, light: 'lamp' }],
    ['blind-end', 10, { gold: 220, light: 'rook' }],
  ]
  for (const [id, depth, expected] of cases) {
    const destination = findCampaignDestination(id)
    const real = realJourneyTo(depth)
    const stand = campaignBoardFor(destination, 42, 'easy')
    assert.equal(stand.standalone, id)
    assert.equal(stand.area, real.area, id + ' area')
    assert.equal(stand.depth, depth, id + ' depth')
    assert.equal(stand.frontier, depth, id + ' frontier')
    assert.equal(stand.gold, expected.gold, id + ' budget')
    assert.equal(stand.hp, 5, id + ' hearts')
    assert.equal(stand.act1Economy, 1, id + ' shared economy')
    assert.equal(stand.buildingShares, 1, id + ' building shares')
    assert.equal(waves(stand).length, waves(real).length, id + ' waves')
    if (expected.chars) assert.deepEqual(availableCharacters(stand), expected.chars, id + ' roles')
    if (expected.light) {
      assert.equal(stand.light?.location, expected.light, id + ' light objective')
      assert.deepEqual(
        stand.light.sites.map(site => [site.name, site.a, site.b]),
        real.light.sites.map(site => [site.name, site.a, site.b]),
        id + ' light sites',
      )
    }
    if (id === 'timberwatch') {
      assert.equal(stand.width, 2 * W)
      assert.equal(stand.camp.flags.length, 3)
      assert.deepEqual(stand.camp.tickets, real.camp.tickets)
    } else {
      assert.equal(stand.width, W, id + ' contains only its local sector')
      for (let i = 0; i < W * H; i++) assert.equal(sectorOf(stand, i), depth, id + ' sector ' + i)
    }
    sectorParity(real, stand, depth)
    const copy = {}
    assert.equal(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(stand)))), true, id + ' restore')
    assert.equal(copy.standalone, id)
  }

  // Old Foundry and Sunken Road start with their local upgrades and heroes.
  const foundry = campaignBoardFor(findCampaignDestination('old-foundry'), 42, 'easy')
  assert.equal(act(foundry, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(foundry.discovered, 3)
  assert.equal(levelLimit(foundry), 3)
  const road = campaignBoardFor(findCampaignDestination('sunken-road'), 42, 'easy')
  assert.equal(act(road, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(road.discovered, 4)
  assert.deepEqual(availableCharacters(road).filter(type => Number.isInteger(type) && type >= 0), [0, 1, 2])
})

test('Timberwatch tracks tickets, flag captures and eliminations and finishes in place', () => {
  const destination = findCampaignDestination('timberwatch')
  const g = campaignBoardFor(destination, 42, 'easy')
  const attempt = attemptFor(destination)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(g.phase, 'play')
  g.camp.captures = [2, 1]
  g.camp.eliminations = [4, 3]
  g.camp.tickets = [250, 120]
  updateAttemptProgress(attempt, g)
  assert.deepEqual(attempt.counters.tickets, [250, 120])
  assert.deepEqual(attempt.counters.captures, [2, 1])
  assert.deepEqual(attempt.counters.eliminations, [4, 3])
  assert.equal(attempt.objectives[0].progress, 180)

  // A real capture notice increments the capture counter.
  const idle = g.camp.bots
  for (const bot of idle) { bot.hp = 0; bot.respawn = 99999 }
  const ranger = g.party.find(h => h.player === 1)
  const flag = g.camp.flags[0]
  ranger.a = flag.a
  ranger.b = flag.b
  flag.progress = 59
  g.camp.captures = [0, 0]
  step(g)
  assert.equal(g.camp.captures[0], 1, 'flag capture is tracked')

  g.camp.winner = 0
  g.camp.tickets[1] = 0
  const packed = packAttemptSnapshot({ ...attempt, status: 'active' }, g, {
    status: 'suspended', outcome: null,
  })
  const restored = restoreCampaignSnapshot(destination, packed, 'easy')
  assert.equal(restored.camp.winner, 0)
  assert.deepEqual(campaignOutcome(attempt, g), { result: 'victory', reason: 'tickets' })
  assert.deepEqual(campaignOutcome(attempt, { ...g, camp: { ...g.camp, winner: 1 } }), {
    result: 'defeat', reason: 'tickets',
  })
  // A standalone ticket board never clears its party or expands into later lands.
  assert.equal(act(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.camp.winner, 0)
  assert.equal(g.branch, undefined)
  assert.equal(g.frontier, 5)
})

test('later light, nexus and Rook objectives resolve to their exact completion or failure', () => {
  const settle = (id) => {
    const destination = findCampaignDestination(id)
    const g = campaignBoardFor(destination, 11, 'easy')
    assert.equal(act(g, { kind: 'deploy', type: id === 'ferry-bell' ? 'ranger' : -1 }), undefined)
    return { destination, g, attempt: attemptFor(destination, 'easy', { seed: 11 }) }
  }
  for (const id of ['rime-cut', 'halyards', 'lamp-house']) {
    const { g, attempt } = settle(id)
    g.phase = 'play'
    g.wave = waves(g).length - 1
    g.spawned = waveSize(g)
    g.units = []
    g.waveStart = g.tick - 1
    if (g.light?.location === 'lamp') g.light.open = true
    step(g)
    assert.equal(g.cleared, true, id + ' completes in place')
    assert.equal(g.phase, 'plan')
    assert.deepEqual(campaignOutcome(attempt, g), { result: 'victory', reason: 'waves' })
    updateAttemptProgress(attempt, g)
    assert.equal(attempt.objectives[0].done, true)
    assert.equal(attempt.objectives[0].progress, waves(g).length)
  }
  {
    const { g, attempt } = settle('halyards')
    g.phase = 'play'
    for (const site of g.light.sites) { site.progress = -60; site.powered = false }
    step(g)
    assert.equal(g.phase, 'lost')
    assert.deepEqual(campaignOutcome(attempt, g), { result: 'defeat', reason: 'flagsLost' })
  }
  for (const id of ['sunken-road', 'ferry-bell']) {
    const { g, attempt } = settle(id)
    assert.equal(act(g, { kind: 'start' }), undefined)
    g.units.find(u => u.structure === 'Nexus').hp = 0
    step(g)
    assert.equal(g.cleared, true)
    assert.equal(g.phase, 'plan')
    assert.equal(g.width, W, id + ' finishes without old sectors')
    assert.deepEqual(campaignOutcome(attempt, g), { result: 'victory', reason: 'nexus' })
    updateAttemptProgress(attempt, g)
    assert.equal(attempt.objectives[0].kind, 'nexus')
    assert.equal(attempt.objectives[0].done, true)
  }
  {
    const { g, attempt } = settle('blind-end')
    assert.equal(act(g, { kind: 'start' }), undefined)
    const boss = g.units.find(u => u.arenaBoss)
    assert.ok(boss)
    boss.hp = boss.max * 0.6
    step(g)
    assert.equal(g.rook.phase, 1, 'Rook phases remain live')
    saveCheckpoint(g)
    const checkpoint = snapshotState(g).checkpoint
    const defeated = g.units.find(u => u.arenaBoss)
    defeated.hp = 0
    step(g)
    assert.equal(g.cleared, true)
    assert.equal(g.phase, 'plan')
    assert.equal(g.gates, undefined, 'no post-Rook gate walking')
    assert.equal(g.camp, undefined)
    const outcome = campaignOutcome(attempt, g)
    assert.deepEqual(outcome, { result: 'victory', reason: 'rook' })
    updateAttemptProgress(attempt, g)
    assert.equal(attempt.objectives[0].kind, 'boss')
    assert.equal(attempt.objectives[0].progress, 3)
    // The checkpoint retry point keeps the Rook encounter state.
    restoreCheckpoint(g)
    assert.equal(g.rook.defeated, false)
    assert.ok(g.units.some(u => u.arenaBoss && u.hp > 0))
    assert.ok(checkpoint)
  }
})

test('all five forests are isolated lifecycle boards and open their successors in order', () => {
  const cases = [
    ['greatwood', freshGreatwood, secureGreatwood],
    ['three-watches', freshThreeWatches, secureThreeWatches],
    ['forked-path', freshForkedPath, secureForkedPath],
    ['ironwood', freshIronwood, secureIronwood],
    ['gathering-storm', freshGatheringStorm, g => completeGatheringStorm(g)],
  ]
  let campaign = createPartyRecord({ difficulty: 'easy' }).campaign
  for (const id of ['ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
    'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end']) {
    campaign.records[id + ':standard:easy'] = {
      destination: id, variant: 'standard', difficulty: 'easy', wins: 1, firstWinAt: 1, lastWinAt: 1,
    }
  }
  for (const [index, [id, referenceFresh, secure]] of cases.entries()) {
    const destination = findCampaignDestination(id)
    const g = campaignBoardFor(destination, 42, 'easy')
    const reference = referenceFresh(42, 'easy')
    assert.equal(g.standalone, id)
    assert.equal(g.savedCamp, undefined, id + ' has no nested Camp snapshot')
    assert.equal(g.gates, undefined, id + ' has no gate walking')
    for (const key of ['branch', 'branchVersion', 'mode', 'area', 'width', 'height', 'depth', 'frontier',
      'gold', 'hp', 'towerSerial', 'act1Economy', 'buildingShares', 'blueprint']) {
      assert.deepEqual(g[key], reference[key], id + ' ' + key)
    }
    assert.deepEqual(g.next, reference.next, id + ' route')
    if (g.greatwood) {
      assert.deepEqual(g.greatwood.rings, reference.greatwood.rings)
      assert.deepEqual(g.greatwood.supplies, reference.greatwood.supplies)
      assert.equal(g.greatwood.siege.started, false)
    }
    if (g.threeWatches) assert.deepEqual(g.threeWatches.tuning, reference.threeWatches.tuning)
    if (g.forkedPath) assert.deepEqual(g.forkedPath.burnFields, [])
    if (g.ironwood) {
      assert.deepEqual(g.ironwood.weapons, [])
      assert.deepEqual(g.ironwood.proposals, [])
    }
    if (g.gatheringStorm) {
      assert.deepEqual(g.gatheringStorm.ready, {})
      assert.equal(g.gatheringStorm.phase, 'plan')
    }
    const copy = {}
    assert.equal(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))), true, id + ' restore')
    assert.equal(copy.savedCamp, undefined)
    assert.equal(copy.standalone, id)

    if (id === 'gathering-storm') assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    else assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    secure(g)
    step(g)
    const attempt = attemptFor(destination)
    updateAttemptProgress(attempt, g)
    const outcome = campaignOutcome(attempt, g)
    assert.equal(outcome.result, 'victory', id + ' victory')
    assert.equal(attempt.objectives[0].done, true)
    assert.equal(commitCampaignVictory({ party: { campaign } }, attempt, outcome, 1000 + index), true)
    const next = index + 1 < cases.length ? cases[index + 1][0] : null
    if (next) {
      assert.equal(destinationUnlocked(findCampaignDestination(next), campaign), true,
        id + ' opens ' + next)
      assert.deepEqual(campaignRecommendation(campaign), { destination: next, variant: 'standard' })
    } else {
      assert.equal(campaignRecommendation(campaign), null)
      assert.equal(attempt.rewards.unlocked.length, 0)
    }
    // Replays start fresh even after completion.
    const replay = campaignBoardFor(destination, 7, 'easy')
    assert.equal(replay.cleared, false, id + ' replay is fresh')
    assert.equal(replay.standalone, id)
  }
})

test('optional roads resolve special IDs, keep variant records separate and never grant progress', () => {
  const custom = createPartyRecord({ difficulty: 'easy' }).campaign
  const endless = findCampaignDestination('endless')
  assert.equal(endless.variant, 'ravine')
  assert.deepEqual(campaignDestinationVariants(endless).slice(0, 3), ['ravine', 'mosswood-pass', 'old-foundry'])
  assert.equal(campaignDestinationVariants(endless).includes('sprengplatz'), false)
  assert.equal(campaignDestinationVariants(endless).includes('trenchworks'), false)
  assert.equal(findCampaignDestination('endless', 'sprengplatz'), null)
  assert.equal(findCampaignDestination('feldstellung', 'trenchworks'), null)
  assert.equal(findCampaignDestination('trenchworks').id, 'feldstellung')
  assert.equal(findCampaignDestination('trench').id, 'feldstellung')

  for (const variant of campaignDestinationVariants(findCampaignDestination('endless'))) {
    const destination = findCampaignDestination('endless', variant)
    const party = createPartyRecord({ difficulty: 'easy' })
    addPartyMember(party, { seat: 1, name: 'Alice' })
    const { game, attempt } = prepareCampaignAttempt({ party }, destination,
      { id: 'practice', seed: 1, difficulty: 'easy' })
    assert.equal(game.world, variant)
    assert.ok(availableCharacters(game).includes(game.party[0].type))
    if (variant === 'greatwood') {
      secureGreatwood(game)
      assert.deepEqual(campaignOutcome(attempt, game), { result: 'ended', reason: 'session' })
    }
  }

  // Endless variants use the existing Endless world boards and building shares.
  for (const variant of ['ravine', 'greatwood']) {
    const destination = findCampaignDestination('endless', variant)
    const g = campaignBoardFor(destination, 42, 'easy')
    const reference = fresh('endless', 1, 42, 'easy', undefined, variant)
    assert.equal(g.mode, 'endless')
    assert.equal(g.world, variant)
    assert.equal(g.standalone, 'endless')
    for (const key of ['area', 'depth', 'frontier', 'gold', 'hp', 'act1Economy', 'buildingShares', 'blueprint'])
      assert.deepEqual(g[key], reference[key], 'endless ' + variant + ' ' + key)
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    if (variant !== 'ravine') assert.ok(buildingSlotUsage(g)?.scope.active)
    const attempt = attemptFor(destination, 'easy', { seed: 42 })
    g.wave = 5
    g.battleStats.activeTicks = 400
    g.battleStats.team.kills = 3
    updateAttemptProgress(attempt, g)
    assert.equal(attempt.objectives[0].kind, 'survival')
    assert.equal(campaignOutcome(attempt, g), null, 'endless survival has no victory')
    assert.equal(commitCampaignPractice({ party: { campaign: custom } }, attempt,
      { result: 'ended', reason: 'session' }, 1000, { game: g }), true)
    const record = custom.records['endless:' + variant + ':easy']
    assert.equal(record.wins, 0)
    assert.equal(record.bests.highestWave, 5)
    assert.equal(record.bests.survivalTicks, 400)
    assert.equal(campaignHasVictory(custom, 'endless'), false)
    assert.equal(destinationUnlocked(findCampaignDestination('rime-cut'), custom), false)
  }
  // A better survival run keeps the highest wave/time maxima, not fastest win minima.
  const better = campaignBoardFor(findCampaignDestination('endless', 'ravine'), 7, 'easy')
  better.wave = 8
  better.battleStats.activeTicks = 600
  const betterAttempt = attemptFor(findCampaignDestination('endless', 'ravine'), 'easy', { id: 'better', seed: 7 })
  updateAttemptProgress(betterAttempt, better)
  commitCampaignPractice({ party: { campaign: custom } }, betterAttempt,
    { result: 'defeat', reason: 'keep' }, 2000, { game: better })
  assert.equal(custom.records['endless:ravine:easy'].bests.highestWave, 8)
  assert.equal(custom.records['endless:ravine:easy'].bests.survivalTicks, 600)
  assert.equal(custom.records['endless:greatwood:easy'].bests.highestWave, 5, 'variants keep separate records')

  // The two playgrounds resolve through policy owners and are separate destinations.
  const range = campaignBoardFor(findCampaignDestination('sprengplatz'), 42, 'easy')
  assert.equal(range.area, 'range')
  assert.equal(range.world, 'sprengplatz')
  assert.deepEqual(availableCharacters(range), ['ranger'])
  assert.equal(worldPolicy(range).launcher, true)
  assert.equal(worldPolicy(range).structural, true)
  assert.equal(shovelAllowed(range), true)
  const trench = campaignBoardFor(findCampaignDestination('feldstellung'), 42, 'easy')
  assert.equal(trench.area, 'trenchworks')
  assert.equal(trench.world, 'trenchworks')
  assert.deepEqual(availableCharacters(trench), [-1, 'ranger'])
  assert.equal(worldPolicy(trench).structural, false)
  assert.equal(worldPolicy(trench).excavation, true)
  assert.equal(shovelAllowed(trench), true)
  const trenchAttempt = attemptFor(findCampaignDestination('feldstellung'), 'easy')
  trench.wave = 4
  trench.battleStats.activeTicks = 250
  updateAttemptProgress(trenchAttempt, trench)
  assert.equal(campaignOutcome(trenchAttempt, trench), null)
  commitCampaignPractice({ party: { campaign: custom } }, trenchAttempt,
    { result: 'ended', reason: 'session' }, 3000, { game: trench })
  assert.equal(custom.records['feldstellung:standard:easy'].bests.highestWave, 4)
  assert.equal(custom.records['feldstellung:standard:easy'].bests.survivalTicks, 250)
  assert.equal(campaignHasVictory(custom, 'feldstellung'), false)
  for (const id of ['maul', 'endless', 'sprengplatz', 'feldstellung'])
    assert.equal(findCampaignDestination(id).practice, id !== 'maul')

  // Even a fabricated practice victory cannot unlock campaign progress.
  const forged = attemptFor(findCampaignDestination('endless', 'greatwood'), 'easy', { id: 'forged', seed: 42 })
  assert.equal(commitCampaignVictory({ party: { campaign: custom } }, forged,
    { result: 'victory', reason: 'waves' }, 4000), false)
  assert.equal(forged.rewards.unlocked.length, 0)
  assert.equal(custom.records['endless:greatwood:easy'].wins, 0)
  assert.equal(destinationUnlocked(findCampaignDestination('halyards'), custom), false)
  assert.equal(campaignHasVictory(custom, 'endless'), false)
})

test('campaign map enters later lands, observes results and returns with reveal roads available', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  const edit = fn => {
    const state = readState(stateFile)
    fn(state)
    writeFileSync(stateFile, JSON.stringify(state))
  }
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', difficulty: 'easy', name: 'Worlds', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    a.close()
    await stopServer(server)
    edit(state => seedCampaignRoute(state, run.id, 'sunken-road', 'easy', { now: 1000 }))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').state, 'completed')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'sunken-road').state, 'completed')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'timberwatch').available, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'rime-cut').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').hidden, true)

    // Real ticket victory opens all four optional roads and Rime Cut.
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'timberwatch', seed: 42 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.run.roster.length === 2 && a.snapshot.ready.includes(b.seat))
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.standalone, 'timberwatch')
    assert.equal(a.snapshot.mode, 'journey')
    assert.equal(a.snapshot.area, 'camp')
    assert.equal(a.snapshot.width, 2 * W)
    assert.equal(a.snapshot.camp.flags.length, 3)
    assert.equal(a.snapshot.gold, 0)
    assert.equal(a.snapshot.encounter.objectives[0].kind, 'tickets')
    a.close(); b.close()
    await stopServer(server)
    edit(state => {
      seedSavedBattleStats(state, run.id, {
        activeTicks: 300,
        team: { kills: 6, damage: 900 },
        players: { 1: { kills: 4, damage: 600 }, 2: { kills: 2, damage: 300 } },
      })
      finishSavedSliceBoard(state, run.id, 'victory')
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.deepEqual(a.snapshot.outcome, { result: 'victory', reason: 'tickets' })
    assert.deepEqual(a.snapshot.encounter.rewards.unlocked,
      ['rime-cut', 'maul', 'endless', 'sprengplatz', 'feldstellung'])
    assert.equal(a.snapshot.encounter.rewards.reveal.source, 'timberwatch')
    assert.equal(a.snapshot.encounter.counters.tickets[1], 0)
    assert.equal(a.snapshot.encounter.counters.team.kills, 6)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    for (const id of ['rime-cut', 'maul', 'endless', 'sprengplatz', 'feldstellung'])
      assert.equal(a.snapshot.destinations.find(entry => entry.id === id).available, true, id)
    assert.equal(a.snapshot.recommended.destination, 'rime-cut')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'timberwatch').state, 'completed')

    // A defeat on a later land does not unlock its successor.
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'rime-cut', seed: 9 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.briefing.goalKey, 'party.objective.rime-cut')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.standalone, 'rime-cut')
    assert.equal(a.snapshot.depth, 6)
    assert.equal(a.snapshot.light.location, 'rime')
    assert.equal(a.snapshot.gold, 400)
    a.close()
    await stopServer(server)
    edit(state => finishSavedSliceBoard(state, run.id, 'defeat'))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'defeat')
    assert.equal(a.snapshot.encounter.rewards.unlocked.length, 0)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'halyards').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'rime-cut').attempt.status, 'defeated')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'rime-cut').attempt.retryable, true)
  } finally {
    a?.close(); b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('practice roads offer reset, suspend and neutral end session without campaign progress', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a
  const edit = fn => {
    const state = readState(stateFile)
    fn(state)
    writeFileSync(stateFile, JSON.stringify(state))
  }
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', difficulty: 'easy', name: 'Practice', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    a.close()
    await stopServer(server)
    edit(state => seedCampaignRoute(state, run.id, 'timberwatch', 'easy', { now: 1000 }))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'map')
    const endless = a.snapshot.destinations.find(entry => entry.id === 'endless')
    assert.equal(endless.variants.length, 15)
    assert.equal(endless.variants.some(entry => entry.variant === 'sprengplatz'), false)
    const beforeUnlocked = a.snapshot.party.campaign.unlocked.slice()

    // A selected Endless variant keeps its own record and building shares.
    assert.equal(await action(server.port, a, {
      kind: 'select', destination: 'endless', variant: 'greatwood',
    }), 204)
    await waitFor(() => a.snapshot.selection?.variant === 'greatwood')
    assert.equal(await action(server.port, a, {
      kind: 'launch', destination: 'endless', variant: 'greatwood', seed: 42,
    }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const sessionId = a.snapshot.encounter.id
    assert.equal(a.snapshot.standalone, 'endless')
    assert.equal(a.snapshot.world, 'greatwood')
    assert.equal(a.snapshot.mode, 'endless')
    assert.equal(a.snapshot.encounter.objectives[0].kind, 'survival')
    assert.equal(a.snapshot.allowed.endSession, true)
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = seedSavedBattleStats(state, run.id, {
        activeTicks: 400, team: { kills: 5, damage: 70 }, players: { 1: { kills: 5, damage: 70 } },
      })
      saved.game.wave = 6
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'active' && a.snapshot.encounter.id === sessionId)
    assert.equal(await action(server.port, a, { kind: 'endSession' }), 204)
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'ended')
    assert.equal(a.snapshot.outcome.reason, 'session')
    assert.equal(a.snapshot.encounter.rewards.record.wins, 0)
    assert.equal(a.snapshot.encounter.rewards.record.bests.highestWave, 6)
    // The restarted server can tick between reconnect and endSession.
    const elapsed = a.snapshot.encounter.counters.activeTicks
    assert.ok(elapsed >= 400)
    assert.equal(a.snapshot.encounter.rewards.record.bests.survivalTicks, elapsed)
    assert.equal(a.snapshot.encounter.counters.practice, true)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'endless').attempt, null)
    assert.deepEqual(a.snapshot.party.campaign.unlocked, beforeUnlocked)
    assert.equal(a.snapshot.recommended.destination, 'rime-cut')
    assert.equal(a.snapshot.party.campaign.records['endless:greatwood:easy'].wins, 0)
    const afterEndless = savedRun(stateFile, run.id).party.campaign
    const endlessWire = a.snapshot.destinations.find(entry => entry.id === 'endless')
    const greatwoodVariant = endlessWire.variants.find(entry => entry.variant === 'greatwood')
    assert.equal(greatwoodVariant.record.bests.highestWave, 6)
    assert.equal(greatwoodVariant.record.bests.survivalTicks, elapsed)
    assert.equal(afterEndless.unlocked.includes('halyards'), false)

    // Suspend preserves a selected variant attempt; resume continues the same one.
    assert.equal(await action(server.port, a, {
      kind: 'launch', destination: 'endless', variant: 'ravine', seed: 5,
    }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const ravineEndlessId = a.snapshot.encounter.id
    assert.equal(a.snapshot.world, 'ravine')
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const pendingEndless = a.snapshot.destinations.find(entry => entry.id === 'endless')
      .variants.find(entry => entry.variant === 'ravine')
    assert.equal(pendingEndless.resumable, true)
    assert.equal(pendingEndless.attempt.id, ravineEndlessId)
    assert.equal(await action(server.port, a, {
      kind: 'resume', destination: 'endless', variant: 'ravine',
    }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.encounter.id, ravineEndlessId)
    assert.equal(await action(server.port, a, { kind: 'endSession' }), 204)
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'ended')
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.party.campaign.records['endless:ravine:easy'].wins, 0)
    assert.equal(a.snapshot.party.campaign.records['endless:greatwood:easy'].wins, 0)
    assert.deepEqual(a.snapshot.party.campaign.unlocked, beforeUnlocked)

    // Sprengplatz reset is in-world; ending the session is separate.
    assert.equal(await action(server.port, a, {
      kind: 'launch', destination: 'sprengplatz', seed: 4,
    }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const rangeAttempt = a.snapshot.encounter.id
    assert.equal(a.snapshot.area, 'range')
    assert.equal(a.snapshot.world, 'sprengplatz')
    assert.equal(a.snapshot.party[0]?.type, 'ranger')
    const rangeGeneration = a.snapshot.range.generation
    assert.equal(await action(server.port, a, { kind: 'reset' }), 204)
    await waitFor(() => a.snapshot.range.generation > rangeGeneration)
    assert.equal(a.snapshot.stage, 'active', 'reset stays in the world')
    assert.equal(a.snapshot.encounter.id, rangeAttempt)
    assert.equal(await action(server.port, a, { kind: 'mode', mode: 'endless', world: 'ravine' }), 409)
    assert.equal(await action(server.port, a, { kind: 'endSession' }), 204)
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'ended')
    assert.equal(a.snapshot.outcome.reason, 'practice')
    assert.equal(a.snapshot.encounter.rewards.record.wins, 0)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'sprengplatz').attempt, null)
    assert.deepEqual(a.snapshot.party.campaign.unlocked, beforeUnlocked)

    // Feldstellung keeps its permission-owned trench loop and neutral end.
    assert.equal(await action(server.port, a, {
      kind: 'launch', destination: 'feldstellung', seed: 6,
    }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.area, 'trenchworks')
    assert.equal(a.snapshot.world, 'trenchworks')
    assert.equal(a.snapshot.encounter.objectives[0].kind, 'survival')
    assert.equal(a.snapshot.party[0]?.type, -1)
    assert.equal(await action(server.port, a, { kind: 'reset' }), 204)
    await waitFor(() => a.snapshot.tick === 0)
    assert.equal(a.snapshot.stage, 'active', 'trench reset stays in the world')
    a.close()
    await stopServer(server)
    edit(state => finishSavedPractice(state, run.id, 'defeat'))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'defeat')
    assert.equal(a.snapshot.encounter.rewards.record.wins, 0)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'feldstellung').attempt.status, 'defeated')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'feldstellung').attempt.retryable, true)
    assert.deepEqual(a.snapshot.party.campaign.unlocked, beforeUnlocked)
    assert.equal(a.snapshot.recommended.destination, 'rime-cut')
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Gathering Storm accepts round readiness after the campaign briefing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-storm-'))
  const path = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(path)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', { method: 'POST', body: {} })).data
    await stopServer(server)
    const state = readState(path)
    seedCampaignRoute(state, run.id, 'ironwood', 'normal', { now: 1000 })
    writeFileSync(path, JSON.stringify(state))
    server = await startServer(path)
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'gathering-storm', seed: 1 }), 204)
    for (const tab of [a, b]) {
      await waitFor(() => tab.snapshot.stage === 'briefing')
      assert.equal(await action(server.port, tab, { kind: 'ready' }), 204)
    }
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'ready', ready: true }), 204)
    await waitFor(() => b.snapshot.gatheringStorm?.ready?.[a.seat])
    assert.equal(await action(server.port, a, { kind: 'ready', ready: false }), 204)
    await waitFor(() => !b.snapshot.gatheringStorm.ready[a.seat])
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Three Watches needs each connected builder’s trade and saves the choices for retries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-trades-'))
  const path = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(path)
    const { cookie } = await login(server.port)
    const { data: run } = await api(server.port, cookie, '/runs', { method: 'POST', body: {} })
    await stopServer(server)
    const state = readState(path)
    seedCampaignRoute(state, run.id, 'greatwood', 'normal')
    writeFileSync(path, JSON.stringify(state))

    server = await startServer(path)
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'three-watches', seed: 1 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(b.snapshot.stage, 'briefing')
    assert.deepEqual(b.snapshot.ready, [])
    assert.deepEqual(b.snapshot.tradeChoices.map(trade => trade.id), ['rigger', 'bowyer', 'bellfounder'])
    assert.equal(b.snapshot.allowed.ready, false)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 409)
    assert.equal(await action(server.port, b, { kind: 'chooseTrade', trade: 'unknown' }), 409)

    assert.equal(await action(server.port, a, { kind: 'chooseTrade', trade: 'rigger' }), 204)
    await waitFor(() => a.snapshot.chosenTrade === 'rigger')
    assert.equal(b.snapshot.chosenTrade, null)
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => b.snapshot.ready.includes(a.seat))
    assert.equal(await action(server.port, a, { kind: 'chooseTrade', trade: 'bowyer' }), 204)
    await waitFor(() => a.snapshot.chosenTrade === 'bowyer' && !a.snapshot.ready.includes(a.seat))

    const seats = [a.seat, b.seat]
    a.close()
    b.close()
    await stopServer(server)
    server = await startServer(path)
    a = await connect(server.port, { cookie, run: run.id, seat: seats[0], name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, seat: seats[1], name: 'Bob' })
    assert.equal(a.snapshot.chosenTrade, 'bowyer')
    assert.equal(b.snapshot.chosenTrade, null)
    assert.equal(await action(server.port, b, { kind: 'chooseTrade', trade: 'bellfounder' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.ready.includes(b.seat))
    assert.equal(a.snapshot.stage, 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'chooseTrade', trade: 'rigger' }), 409)
    const saved = savedRun(path, run.id)
    const picks = { [a.seat]: 'bowyer', [b.seat]: 'bellfounder' }
    assert.deepEqual(saved.game.threeWatches.trades, picks)
    assert.deepEqual(saved.checkpoint.threeWatches.trades, picks)
    assert.deepEqual(saved.checkpoint.threeWatches.lockedTrades, { [a.seat]: true, [b.seat]: true })
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
