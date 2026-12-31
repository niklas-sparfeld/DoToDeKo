import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configure, rules, waves, waveSize } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { act as rawAct, step, snapshotState } from './public/game.js'
import { restoreCheckpoint, saveCheckpoint } from './public/state.js'
import { impact } from './public/combat.js'
import { reap } from './public/rewards.js'
import {
  campaignBoardFor, campaignOutcome, commitCampaignVictory, prepareCampaignAttempt,
} from './campaign.mjs'
import {
  CAMPAIGN_DESTINATIONS, campaignBriefingFor, campaignHasVictory, findCampaignDestination,
} from './public/campaign.js'
import { battleStatsSnapshot, emptyBattleStats } from './public/battle-stats.js'
import { modeIcons, statIcons, towerIcons, uiIcons } from './public/icons.js'
import { hasTranslation } from './public/i18n.js'
import { addPartyMember, createPartyRecord } from './public/party.js'
import { sectorEnd } from './public/world.js'
import {
  startServer, stopServer, login, api, connect, action, readState, savedRun, waitFor,
} from './tests/server.mjs'
import {
  finishSavedMaul, finishSavedSliceBoard, seedSavedBattleStats, seedTimberwatchVictory,
} from './tests/campaign.mjs'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function makeUnit(g, id, i, hp = 1, extra = {}) {
  return {
    id, type: 'raider', i, to: i, p: 0, hp, max: hp, attack: 1,
    side: 1, ...extra,
  }
}

test('campaign destinations supply concise German briefings with controls and model references', () => {
  for (const { id } of CAMPAIGN_DESTINATIONS) {
    const briefing = campaignBriefingFor(id)
    assert.ok(briefing, id + ' briefing')
    assert.equal(hasTranslation(briefing.goalKey), true, id + ' goal')
    assert.equal(hasTranslation(briefing.noveltyKey), true, id + ' novelty')
    assert.ok(briefing.steps.length >= 1 && briefing.steps.length <= 3, id + ' instructions')
    for (const step of briefing.steps) {
      assert.equal(hasTranslation(step.textKey), true, id + ' ' + step.textKey)
      assert.ok(towerIcons[step.icon] ?? uiIcons[step.icon] ?? statIcons[step.icon] ?? modeIcons[step.icon], id + ' icon ' + step.icon)
      assert.equal(hasTranslation('party.briefing.model.' + step.model), true, id + ' model ' + step.model)
      assert.ok(step.controls.length > 0, id + ' controls')
      for (const token of step.controls)
        assert.equal(hasTranslation('party.control.' + token), true, id + ' control ' + token)
    }
  }
  assert.ok(campaignBriefingFor('ravine').steps.some(step => step.textKey === 'content.progression.ravine.hint'))
  assert.ok(campaignBriefingFor('mosswood-pass').steps.some(step =>
    step.textKey === 'content.progression.mosswood-pass.hint'))
  assert.ok(campaignBriefingFor('maul').steps.some(step => step.textKey === 'lobby.maulHint'))

  const html = readFileSync('public/index.html', 'utf8')
  const source = readFileSync('public/party-map.js', 'utf8')
  for (const id of ['campaignBriefing', 'campaignBriefingSteps', 'campaignResult',
    'campaignResultTeam', 'campaignResultPlayers', 'campaignResultRewards',
    'campaignHelpToggle', 'campaignHelpPanel', 'campaignHelpSteps']) {
    assert.match(html, new RegExp('id="' + id + '"'))
  }
  assert.match(source, /fillBriefing\(briefing/)
  assert.match(source, /renderResultSummary\(encounter, members\)/)
  assert.match(source, /recappedAttempts/)
  const client = readFileSync('public/client.js', 'utf8')
  const active = client.indexOf('partyMap?.updateActive(snapshot)')
  const rifle = client.indexOf('camp.update()', client.indexOf('function handleSnapshot'))
  assert.ok(active >= 0 && active < rifle, 'campaign controls must run before the Rifleman HUD returns')
})

test('battle counters resolve simultaneous kills once, separate events and restore with checkpoints', () => {
  const ravine = findCampaignDestination('ravine')
  const g = campaignBoardFor(ravine, 42, 'easy')
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  assert.ok(g.battleStats)
  const start = sectorEnd(g) - 6
  const units = [
    makeUnit(g, 1, start, 1), makeUnit(g, 2, start, 1), makeUnit(g, 3, start, 1),
  ]
  g.units = units
  impact(g, units[0], { attack: 10, radius: 4 }, g.width, { player: 1, source: 'tower' })
  assert.deepEqual(units.map(u => u.hp), [0, 0, 0], 'splash kills the whole cluster')
  reap(g)
  assert.equal(g.battleStats.team.kills, 3)
  assert.equal(g.battleStats.team.damage, 3)
  assert.equal(g.battleStats.players['1'].kills, 3)
  reap(g)
  assert.equal(g.battleStats.team.kills, 3, 'resolved deaths are counted once')
  g.units = [makeUnit(g, 4, start, 0)]
  reap(g)
  assert.equal(g.battleStats.team.kills, 4, 'unattributed kills stay in the team total')
  assert.equal(g.battleStats.players['1'].kills, 3)

  g.phase = 'play'
  g.wave = 0
  g.spawned = waveSize(g)
  const end = sectorEnd(g)
  g.units = [makeUnit(g, 5, end, 10, { reachedKeep: true })]
  step(g)
  assert.equal(g.battleStats.team.leaks, 1)
  assert.equal(g.battleStats.team.kills, 4, 'leaks are not deaths')
  g.phase = 'play'
  g.paused = true
  const frozenTicks = g.battleStats.activeTicks
  step(g)
  assert.equal(g.battleStats.activeTicks, frozenTicks, 'pauses do not add active time')
  g.paused = false
  step(g)
  assert.ok(g.battleStats.activeTicks > frozenTicks, 'active simulation time advances')

  g.battleStats.team.despawns = 1
  g.battleStats.team.friendlyKills = 2
  assert.equal(battleStatsSnapshot(g.battleStats).team.despawns, 1)
  assert.equal(battleStatsSnapshot(g.battleStats).team.friendlyKills, 2)

  // Checkpoint replay keeps the captured counters; a fresh replay starts at zero.
  const checkpointBoard = campaignBoardFor(ravine, 7, 'easy')
  act(checkpointBoard, { kind: 'deploy', type: -1 })
  checkpointBoard.units = [makeUnit(checkpointBoard, 1, start, 0)]
  reap(checkpointBoard)
  assert.equal(checkpointBoard.battleStats.team.kills, 1)
  saveCheckpoint(checkpointBoard)
  checkpointBoard.units = [makeUnit(checkpointBoard, 2, start, 0)]
  reap(checkpointBoard)
  assert.equal(checkpointBoard.battleStats.team.kills, 2)
  restoreCheckpoint(checkpointBoard)
  assert.equal(checkpointBoard.battleStats.team.kills, 1)
  const replay = campaignBoardFor(ravine, 7, 'easy')
  assert.equal(replay.battleStats.team.kills, 0)
  assert.equal(replay.battleStats.activeTicks, 0)
})

test('the last kill is counted, the standalone board freezes and no next wave starts', () => {
  const ravine = findCampaignDestination('ravine')
  const g = campaignBoardFor(ravine, 11, 'easy')
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const target = waves(g).length
  g.phase = 'play'
  g.wave = target - 1
  g.spawned = waveSize(g)
  const unit = makeUnit(g, 1, 0, 1)
  g.units = [unit]
  impact(g, unit, { attack: 5 }, g.width, { player: 1, source: 'tower' })
  assert.equal(unit.hp, 0)
  step(g)
  assert.equal(g.battleStats.team.kills, 1, 'the final kill is counted')
  assert.equal(g.battleStats.team.damage, 1)
  assert.equal(g.cleared, true)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, target)
  assert.equal(g.countdown, 0)
  assert.equal(g.units.length, 0)
  assert.deepEqual(campaignOutcome({ destination: ravine.id, variant: ravine.variant }, g), {
    result: 'victory', reason: 'waves',
  })
  const frozen = snapshotState(g).game
  const ticks = g.battleStats.activeTicks
  step(g)
  assert.deepEqual(snapshotState(g).game, frozen)
  assert.equal(g.battleStats.activeTicks, ticks, 'the result board never ticks behind the overlay')
})

test('Maul counters attribute sends, income, defended kills, friendly losses and lives taken by seat', () => {
  const maul = findCampaignDestination('maul')
  const party = createPartyRecord({ difficulty: 'easy' })
  addPartyMember(party, {
    seat: 1, bot: false, name: 'Alice', skin: '', color: '#51f8d6',
    rolePreference: null, inventory: null, replacement: null,
  })
  addPartyMember(party, {
    seat: 2, bot: false, name: 'Bob', skin: '', color: '#ffda83',
    rolePreference: null, inventory: null, replacement: null,
  })
  const prepared = prepareCampaignAttempt({ party }, maul, { seed: 11, difficulty: 'easy', id: 'maul-stats' })
  const g = prepared.game
  g.gold = 200
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'skitters' }, 1), undefined)
  const extra = g.maul.sides[0].orders.find(order => order.issuer === 1)
  assert.equal(act(g, { kind: 'cancelSend', action: 'cancel', id: extra.id }, 1), undefined)
  for (let tick = 0; tick <= 300; tick++) step(g)
  let stats = battleStatsSnapshot(g.battleStats)
  assert.equal(stats.team.sends, 1)
  assert.equal(stats.team.unitsSent, 3)
  assert.equal(stats.team.income, 3)
  const alice = stats.players.find(row => row.seat === 1)
  const bob = stats.players.find(row => row.seat === 2)
  assert.equal(bob.sends, 1)
  assert.equal(bob.unitsSent, 3)
  assert.equal(bob.income, 3)
  assert.equal(alice.sends, 0)

  const launch = g.maul.sides[0].launches[0]
  assert.ok(launch)
  const end = sectorEnd(g)
  const rivalEnd = sectorEnd(g.maul.rival)
  g.units = [makeUnit(g, 101, 0, 1, { side: 1 })]
  impact(g, g.units[0], { attack: 5 }, g.width, { player: 1, source: 'tower' })
  g.maul.rival.units = [{
    ...makeUnit(g, 102, 0, 1, { side: 0 }),
    launchId: launch.id, groupIndex: 0,
  }]
  impact(g.maul.rival, g.maul.rival.units[0], { attack: 5 }, g.width,
    { player: g.maul.sides[1].seat, source: 'tower' }, null)
  step(g)
  stats = battleStatsSnapshot(g.battleStats)
  assert.equal(stats.team.kills, 1)
  assert.equal(stats.team.defended, 1)
  assert.equal(stats.players.find(row => row.seat === 1).defended, 1)
  assert.equal(stats.team.friendlyKills, 1, 'our sent unit killed on the rival board is not a defended kill')
  assert.equal(stats.players.find(row => row.seat === 2).friendlyKills, 1)
  assert.equal(stats.team.kills, 1)

  g.units = []
  g.maul.rival.units = [{
    ...makeUnit(g, 103, rivalEnd, 10, { side: 0, reachedKeep: true, leak: 2 }),
    launchId: launch.id, groupIndex: 0,
  }]
  const rivalHp = g.maul.rival.hp
  step(g)
  stats = battleStatsSnapshot(g.battleStats)
  assert.equal(stats.team.livesTaken, 2)
  assert.equal(stats.players.find(row => row.seat === 2).livesTaken, 2)
  assert.equal(g.maul.rival.hp, rivalHp - 2)
  assert.equal(stats.team.kills, 1)

  g.units = [makeUnit(g, 104, end, 10, { side: 1, reachedKeep: true, leak: 1 })]
  g.maul.rival.units = []
  const hp = g.hp
  step(g)
  stats = battleStatsSnapshot(g.battleStats)
  assert.equal(stats.team.leaks, 1)
  assert.equal(g.hp, hp - 1)
  assert.equal(stats.team.kills, 1)

  g.maul.rival.hp = 1
  g.maul.rival.units = [{
    ...makeUnit(g, 105, rivalEnd, 10, { side: 0, reachedKeep: true, leak: 3 }),
    launchId: launch.id, groupIndex: 0,
  }]
  step(g)
  assert.equal(g.maul.rival.hp, 0)
  assert.equal(g.battleStats.team.livesTaken, 3, 'only remaining lives count on a lethal breach')
  assert.equal(g.battleStats.players[2].livesTaken, 3)
  const pausedTicks = g.battleStats.activeTicks
  g.paused = true
  step(g)
  assert.equal(g.battleStats.activeTicks, pausedTicks)
})

test('readiness waits for connected humans, readies bots, joins briefing readiness and recaps late joiners', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b, carol, dave
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Briefing', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    await waitFor(() => a.snapshot.party.members.length === 2 && a.snapshot.party.leader === 1)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.party.members.some(member => member.bot))
    const botSeat = a.snapshot.party.members.find(member => member.bot).seat
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine' }), 204)
    await waitFor(() => a.snapshot.stage !== 'map')
    assert.equal(a.snapshot.stage, 'briefing', 'parking before readiness cannot skip the briefing')
    assert.ok(a.snapshot.briefing.steps.length > 0)
    assert.deepEqual(a.snapshot.ready, [botSeat], 'bots are ready automatically')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.ready.includes(1) && a.snapshot.ready.includes(botSeat))
    assert.equal(a.snapshot.stage, 'briefing', 'other connected humans still block launch')

    carol = await connect(server.port, { cookie, run: run.id, name: 'Carol' })
    const carolSeat = carol.seat
    await waitFor(() => a.snapshot.ready.includes(carolSeat))
    assert.equal(a.snapshot.stage, 'briefing', 'a briefing joiner joins the ready set')
    carol.close()
    await waitFor(() => !a.snapshot.ready.includes(carolSeat))
    assert.equal(a.snapshot.stage, 'briefing', 'a disconnect leaves the ready set')
    carol = await connect(server.port, { cookie, run: run.id, seat: carolSeat, name: 'Carol' })
    await waitFor(() => a.snapshot.ready.includes(carolSeat))
    b.close()
    await waitFor(() => a.snapshot.stage === 'active',
      'disconnecting the last unready human lets the ready humans start')
    const beforeTicks = a.snapshot.encounter.counters.activeTicks
    await waitFor(() => a.snapshot.encounter.counters.activeTicks > beforeTicks)
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    await waitFor(() => a.snapshot.paused === true)
    const pausedTicks = a.snapshot.encounter.counters.activeTicks
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(a.snapshot.encounter.counters.activeTicks, pausedTicks, 'pause excludes active time')
    assert.equal(await action(server.port, a, { kind: 'pause', paused: false }), 204)
    await waitFor(() => a.snapshot.encounter.counters.activeTicks > pausedTicks)

    dave = await connect(server.port, { cookie, run: run.id, name: 'Dave' })
    await waitFor(() => a.snapshot.party.some(actor => actor.player === dave.seat))
    await waitFor(() => a.snapshot.encounter.counters.players.some(row => row.seat === dave.seat))
    assert.equal(a.snapshot.stage, 'active', 'late joiners do not stop the encounter')
    assert.ok(a.snapshot.briefing, 'late joiners can read the recap')
    assert.equal(dave.snapshot.stage, 'active')
    assert.equal(dave.snapshot.briefing.noveltyKey, 'party.briefing.ravine.novelty')

    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const parkedTicks = savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'].counters.activeTicks
    await new Promise(resolve => setTimeout(resolve, 150))
    assert.equal(savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'].counters.activeTicks,
      parkedTicks, 'suspension excludes active time')
    assert.ok(parkedTicks > 0)
    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    await waitFor(() => a.snapshot.encounter.counters.activeTicks > parkedTicks)
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')

    // A bot-only briefing must not start without a human.
    b.close()
    carol.close()
    dave.close()
    await stopServer(server)
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const soloRun = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Human check', player: 'Eve' },
    })).data.id
    a = await connect(server.port, { cookie, run: soloRun, name: 'Eve' })
    await waitFor(() => a.snapshot.party.leader === 1 && a.snapshot.party.members.length === 1)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.party.members.some(member => member.bot))
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 5 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    a.close()
    await waitFor(() => savedRun(stateFile, soloRun).party.campaign !== undefined)
    await new Promise(resolve => setTimeout(resolve, 120))
    assert.equal(readState(stateFile).runs.find(item => item.id === soloRun).stage, 'briefing')
    assert.equal(savedRun(stateFile, soloRun).stage, 'briefing', 'no human means no automatic start')
    a = await connect(server.port, { cookie, run: soloRun, seat: 1, name: 'Eve' })
    await waitFor(() => a.snapshot.stage === 'active', 'rejoining briefing readies the human')
  } finally {
    a?.close()
    b?.close()
    carol?.close()
    dave?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign results persist totals, rewards and bests, freeze once and reject duplicate final commands', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  const edit = fn => {
    const state = readState(stateFile)
    fn(state)
    writeFileSync(stateFile, JSON.stringify(state))
  }
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Results four', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const attemptId = a.snapshot.encounter.id
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = seedSavedBattleStats(state, run.id, {
        activeTicks: 246,
        team: { kills: 12, damage: 345, towers: 0 },
        players: { 1: { kills: 12, damage: 345, towers: 0 } },
      })
      saved.game.hp = 4
      finishSavedSliceBoard(state, run.id, 'victory')
    })
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Bob' })
    await waitFor(() => a.snapshot.stage === 'result' && b.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    assert.equal(a.snapshot.encounter.id, attemptId)
    assert.equal(a.snapshot.encounter.counters.team.kills, 12)
    assert.equal(a.snapshot.encounter.counters.team.damage, 345)
    assert.equal(a.snapshot.encounter.counters.activeTicks, 246)
    assert.deepEqual(a.snapshot.encounter.rewards.unlocked, ['mosswood-pass'])
    assert.equal(a.snapshot.encounter.rewards.record.wins, 1)
    assert.equal(a.snapshot.encounter.rewards.record.bests.activeTicks, 246)
    assert.equal(a.snapshot.encounter.rewards.record.bests.kills, 12)
    assert.equal(b.snapshot.stage, 'result', 'clients can inspect the frozen result')
    assert.equal(b.snapshot.allowed.mapReturn, false)
    assert.equal(b.snapshot.reasons.mapReturn, 'leaderOnly')
    assert.equal(await action(server.port, b, { kind: 'mapReturn' }), 409)
    const savedAtResult = savedRun(stateFile, run.id)
    assert.equal(savedAtResult.party.campaign.records['ravine:standard:easy'].wins, 1)
    assert.equal(savedAtResult.party.campaign.records['ravine:standard:easy'].bests.activeTicks, 246)
    assert.equal(savedAtResult.attempt.status, 'result')
    assert.equal(savedAtResult.attempt.committed, true)
    assert.equal(savedAtResult.attempt.rewards.record.wins, 1)
    const staleRevision = a.snapshot.revision
    assert.equal(await action(server.port, a, { kind: 'mapReturn', revision: staleRevision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(await action(server.port, a, { kind: 'mapReturn', revision: staleRevision }), 409)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 1,
      'duplicate final commands cannot grant rewards twice')
    const ravine = a.snapshot.destinations.find(entry => entry.id === 'ravine')
    assert.equal(ravine.record.wins, 1)
    assert.deepEqual(ravine.completedDifficulties, ['easy'])
    assert.equal(ravine.record.bests.activeTicks, 246)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, true)
    b.close()
    await waitFor(() => a.snapshot.party.members.find(member => member.seat === 2)?.online === false)

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 99 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.briefingReplay, true)
    assert.deepEqual(a.snapshot.ready, [])
    assert.notEqual(a.snapshot.encounter.id, attemptId)
    assert.equal(a.snapshot.encounter.counters.team.kills, 0)
    assert.equal(a.snapshot.encounter.counters.activeTicks, 0)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 1)
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const replayAttemptId = a.snapshot.encounter.id
    a.close()
    b.close()
    await stopServer(server)
    edit(state => {
      seedSavedBattleStats(state, run.id, {
        activeTicks: 50,
        team: { kills: 2, damage: 40 },
        players: { 1: { kills: 2, damage: 40 } },
      })
      finishSavedSliceBoard(state, run.id, 'victory')
    })
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 2)
    assert.equal(await action(server.port, a, { kind: 'restart' }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.notEqual(a.snapshot.encounter.id, replayAttemptId)
    assert.deepEqual(a.snapshot.ready, [], 'readiness resets on a new launch')
    assert.equal(a.snapshot.encounter.counters.team.kills, 0, 'fresh replay resets counters')
    assert.equal(a.snapshot.encounter.counters.activeTicks, 0)
    assert.equal(a.snapshot.briefingReplay, true)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 2)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Maul draw keeps the record isolated, offers checkpoint retry and resets counters on restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a
  const edit = fn => {
    const state = readState(stateFile)
    fn(state)
    writeFileSync(stateFile, JSON.stringify(state))
  }
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', dev: true, difficulty: 'hard', name: 'Draw', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    a.close()
    await stopServer(server)
    edit(state => seedTimberwatchVictory(state, run.id, 'hard'))
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'maul', seed: 11 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    const attemptId = a.snapshot.encounter.id
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = seedSavedBattleStats(state, run.id, {
        activeTicks: 120,
        team: { sends: 4, income: 12, livesTaken: 3, defended: 7 },
        players: { 1: { sends: 4, income: 12, livesTaken: 3, defended: 7 } },
      })
      saved.game.hp = 3
      saved.game.maul.rival.hp = 3
      finishSavedMaul(state, run.id, null, 'cutoff')
    })
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'draw')
    assert.equal(a.snapshot.encounter.counters.team.sends, 4)
    assert.equal(a.snapshot.encounter.rewards.unlocked.length, 0)
    assert.equal(a.snapshot.encounter.rewards.record, null)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['maul:standard:hard'], undefined)
    assert.equal(a.snapshot.allowed.retry, true)
    assert.equal(await action(server.port, a, { kind: 'restart' }), 409)
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const maulEntry = a.snapshot.destinations.find(entry => entry.id === 'maul')
    assert.equal(maulEntry.attempt.status, 'defeated')
    assert.equal(maulEntry.attempt.outcome.result, 'draw')
    assert.equal(maulEntry.attempt.retryable, true)
    assert.equal(await action(server.port, a, {
      kind: 'retry', destination: 'maul', attemptId,
    }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.encounter.id, attemptId)
    assert.equal(a.snapshot.battleStats.team.sends, 0, 'checkpoint retry restores checkpoint counters')
    assert.equal(a.snapshot.battleStats.team.defended, 0)
    assert.equal(a.snapshot.encounter.counters.team.defended, 0)
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(await action(server.port, a, { kind: 'retry', destination: 'maul' }), 409)
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('comparable records keep victories and bests without inventing old totals', () => {
  const campaign = createPartyRecord({ difficulty: 'easy' }).campaign
  const run = { party: { campaign } }
  const attempt = {
    version: 1, id: 'best-attempt', destination: 'ravine', variant: 'standard', mode: 'journey',
    seed: 42, difficulty: 'easy', status: 'result', outcome: { result: 'victory', reason: 'waves' },
    objectives: [], counters: {}, committed: false,
  }
  const board = campaignBoardFor(findCampaignDestination('ravine'), 42, 'easy')
  board.battleStats = emptyBattleStats()
  board.battleStats.activeTicks = 400
  board.battleStats.team.kills = 10
  board.battleStats.team.damage = 200
  board.hp = 2
  assert.equal(commitCampaignVictory(run, attempt, attempt.outcome, 1000, { game: board }), true)
  assert.equal(campaign.records['ravine:standard:easy'].wins, 1)
  assert.equal(campaign.records['ravine:standard:easy'].bests.activeTicks, 400)
  assert.equal(campaign.records['ravine:standard:easy'].bests.lives, 2)
  assert.equal(campaignHasVictory(campaign, 'ravine'), true)
  assert.equal(attempt.rewards.record.bests.activeTicks, 400)

  const second = { ...attempt, id: 'best-attempt-2', committed: false }
  const better = campaignBoardFor(findCampaignDestination('ravine'), 43, 'easy')
  better.battleStats = emptyBattleStats()
  better.battleStats.activeTicks = 300
  better.battleStats.team.kills = 8
  better.battleStats.team.damage = 500
  better.hp = 5
  assert.equal(commitCampaignVictory(run, second, second.outcome, 2000, { game: better }), true)
  const record = campaign.records['ravine:standard:easy']
  assert.equal(record.wins, 2)
  assert.equal(record.bests.activeTicks, 300, 'fastest win improves')
  assert.equal(record.bests.kills, 10, 'more kills are kept')
  assert.equal(record.bests.damage, 500)
  assert.equal(record.bests.lives, 5)
  assert.equal(campaign.records['ravine:standard:normal'], undefined, 'records stay keyed by difficulty')

  const seeded = createPartyRecord({ difficulty: 'easy' }).campaign
  seeded.records['ravine:standard:easy'] = {
    destination: 'ravine', variant: 'standard', difficulty: 'easy', wins: 3,
    firstWinAt: 10, lastWinAt: 20,
  }
  const freshAttempt = { ...attempt, id: 'old-record', committed: false }
  assert.equal(commitCampaignVictory({ party: { campaign: seeded } }, freshAttempt,
    freshAttempt.outcome, 3000, { game: board }), true)
  assert.equal(seeded.records['ravine:standard:easy'].wins, 4)
  assert.equal(seeded.records['ravine:standard:easy'].firstWinAt, 10)
  assert.equal(seeded.records['ravine:standard:easy'].bests.activeTicks, 400)
})
