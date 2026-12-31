import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configure, waves, waveSize } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import { fresh, act as rawAct, step, snapshotState, restoreState } from './public/game.js'
import {
  campaignBoardFor, campaignOutcome, commitCampaignVictory, packAttemptSnapshot,
  prepareCampaignAttempt, reconcileCampaignBoard, restoreCampaignSnapshot, updateAttemptProgress,
} from './campaign.mjs'
import {
  destinationUnlocked, findCampaignDestination, campaignLockReason,
} from './public/campaign.js'
import { addPartyMember, createPartyRecord } from './public/party.js'
import { availableCharacters, levelLimit, ruinTile, towerLimit } from './public/expedition.js'
import { mapAt, localTile, sectorEnd, sectorOf, W, H } from './public/world.js'
import { onward } from './public/fresh.js'
import {
  startServer, stopServer, login, api, connect, action, readState, savedRun, waitFor,
} from './tests/server.mjs'
import {
  finishSavedMaul, finishSavedSliceBoard, seedTimberwatchVictory,
} from './tests/campaign.mjs'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function localMapEquals(real, stand, depth) {
  for (let row = 0; row < H; row++) {
    for (let col = 0; col < W; col++) {
      const local = row * W + col
      const global = row * real.width + col
      const a = mapAt(real, global), b = mapAt(stand, local)
      assert.equal(!!a.tree[local], !!b.tree[local], `tree ${row},${col}`)
      assert.equal(a.terrain[local]?.id ?? null, b.terrain[local]?.id ?? null, `terrain ${row},${col}`)
      assert.equal(a.lane?.[local] ?? 0, b.lane?.[local] ?? 0, `lane ${row},${col}`)
      assert.equal(a.elevation[local], b.elevation[local], `elevation ${row},${col}`)
      const route = stand.next[local]
      if (depth === 1) {
        assert.equal(real.next[global], route, `route ${row},${col}`)
      } else {
        const realRoute = real.next[global]
        assert.equal(realRoute < 0 ? -1 : localTile(real, realRoute), route, `route ${row},${col}`)
      }
    }
  }
}

test('slice boards are independent Ravine and Mosswood sectors with real local opening rules', () => {
  const ravine = findCampaignDestination('ravine')
  const mosswood = findCampaignDestination('mosswood-pass')
  assert.equal(ravine.mode, 'journey')
  assert.equal(mosswood.mode, 'journey')
  assert.equal(ravine.unlock, null)
  assert.equal(mosswood.unlock, 'ravine')

  const realRavine = fresh('journey', 1, 42, 'easy')
  const standRavine = campaignBoardFor(ravine, 42, 'easy')
  assert.equal(standRavine.standalone, 'ravine')
  assert.equal(standRavine.mode, 'journey')
  assert.equal(standRavine.area, 'ravine')
  for (const key of ['depth', 'frontier', 'width', 'discovered', 'gold', 'hp', 'firstCamp',
    'act1Economy', 'buildingShares', 'routeVersion', 'blueprint', 'countdown']) {
    assert.deepEqual(standRavine[key], realRavine[key], 'Ravine ' + key)
  }
  assert.deepEqual(standRavine.next, realRavine.next)
  assert.deepEqual(waves(standRavine), waves(realRavine))
  localMapEquals(realRavine, standRavine, 1)
  assert.equal(ruinTile(standRavine, 1), ruinTile(realRavine, 1))
  assert.deepEqual(availableCharacters(standRavine), availableCharacters(realRavine))
  assert.equal(towerLimit(standRavine), 0)
  assert.equal(levelLimit(standRavine), 0)
  assert.equal(act(standRavine, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(standRavine.party[0].i, sectorEnd(standRavine) - 2)
  assert.equal(act(standRavine, { kind: 'discover', slot: 1, i: ruinTile(standRavine, 1) }), undefined)
  assert.equal(standRavine.discovered, 1)
  assert.equal(towerLimit(standRavine), 2)
  assert.equal(levelLimit(standRavine), 1)
  assert.deepEqual(availableCharacters(standRavine), availableCharacters(realRavine))

  const realJourney = fresh('journey', 1, 42, 'easy')
  realJourney.discovered = 1
  onward(realJourney)
  const standMosswood = campaignBoardFor(mosswood, 42, 'easy')
  assert.equal(standMosswood.standalone, 'mosswood-pass')
  assert.equal(standMosswood.width, W, 'Mosswood contains only its local sector')
  for (let row = 0; row < H; row++) for (let col = 0; col < W; col++)
    assert.equal(sectorOf(standMosswood, row * W + col), 2)
  for (const key of ['mode', 'area', 'depth', 'frontier', 'discovered', 'gold', 'hp', 'firstCamp',
    'act1Economy', 'buildingShares', 'routeVersion', 'blueprint', 'countdown']) {
    assert.deepEqual(standMosswood[key], realJourney[key], 'Mosswood ' + key)
  }
  assert.deepEqual(waves(standMosswood), waves(realJourney))
  localMapEquals(realJourney, standMosswood, 2)
  assert.equal(ruinTile(standMosswood, 2), localTile(realJourney, ruinTile(realJourney, 2)))
  assert.equal(act(standMosswood, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(standMosswood.party[0].i, sectorEnd(standMosswood) - 2)
  assert.equal(standMosswood.party[0].i, localTile(realJourney, sectorEnd(realJourney) - 2))
  assert.equal(towerLimit(standMosswood), 2)
  assert.equal(levelLimit(standMosswood), 1)
  assert.equal(act(standMosswood, { kind: 'discover', slot: 2, i: ruinTile(standMosswood, 2) }), undefined)
  assert.equal(standMosswood.discovered, 2)
  assert.equal(towerLimit(standMosswood), 3)
  assert.equal(levelLimit(standMosswood), 2)
})

test('slice victory completes in place while defeat does not advance the campaign', () => {
  const campaign = createPartyRecord({ difficulty: 'easy' }).campaign
  const ravine = findCampaignDestination('ravine')
  const mosswood = findCampaignDestination('mosswood-pass')
  const foundry = findCampaignDestination('old-foundry')
  const maul = findCampaignDestination('maul')
  assert.equal(destinationUnlocked(ravine, campaign), true)
  assert.equal(destinationUnlocked(mosswood, campaign), false)
  assert.equal(campaignLockReason(mosswood, campaign), 'ravineVictory')
  assert.equal(destinationUnlocked(foundry, campaign), false)
  assert.equal(campaignLockReason(foundry, campaign), 'mosswoodPassVictory')
  assert.equal(destinationUnlocked(maul, campaign), false)
  assert.equal(campaignLockReason(maul, campaign), 'timberwatchVictory')

  const g = campaignBoardFor(ravine, 42, 'easy')
  const attempt = {
    version: 1, id: 'ravine-attempt', destination: 'ravine', variant: 'standard', mode: 'journey',
    seed: 42, difficulty: 'easy', status: 'active', outcome: null, objectives: [], counters: {},
    committed: false,
  }
  const target = waves(g).length
  g.phase = 'play'
  g.wave = target - 1
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.cleared, true)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, target)
  assert.equal(g.frontier, 1, 'Ravine completes without generating Mosswood')
  assert.equal(g.width, W)
  assert.deepEqual(campaignOutcome(attempt, g), { result: 'victory', reason: 'waves' })
  updateAttemptProgress(attempt, g)
  assert.deepEqual(attempt.objectives[0], { id: 'hold', kind: 'waves', target, progress: target, done: true })
  const frozen = snapshotState(g).game
  step(g)
  assert.deepEqual(snapshotState(g).game, frozen, 'completed slice board stays frozen')

  g.phase = 'lost'
  g.hp = 0
  assert.deepEqual(campaignOutcome(attempt, g), { result: 'defeat', reason: 'keep' })
  const run = { party: { campaign } }
  const won = { ...attempt, id: 'winner', committed: false }
  assert.equal(commitCampaignVictory(run, won, { result: 'victory', reason: 'waves' }, 1000), true)
  assert.equal(campaign.records['ravine:standard:easy'].wins, 1)
  assert.equal(destinationUnlocked(mosswood, campaign), true)
  assert.equal(destinationUnlocked(maul, campaign), false)
  assert.equal(commitCampaignVictory(run, won, { result: 'victory' }, 2000), false)

  const mossAttempt = {
    ...attempt, id: 'moss', destination: 'mosswood-pass', committed: false,
  }
  assert.equal(commitCampaignVictory(run, mossAttempt, { result: 'victory' }, 3000), true)
  assert.equal(destinationUnlocked(foundry, campaign), false)
  assert.equal(campaignLockReason(foundry, campaign), 'unconverted')
  assert.equal(destinationUnlocked(maul, campaign), false, 'Mosswood cannot grant Timberwatch victory')

  const maulAttempt = {
    ...attempt, id: 'maul', destination: 'maul', variant: 'standard', mode: 'maul', committed: false,
  }
  assert.equal(commitCampaignVictory(run, maulAttempt, { result: 'victory' }, 4000), true)
  assert.equal(campaign.records['maul:standard:easy'].wins, 1)
  assert.equal(destinationUnlocked(mosswood, campaign), true)
  assert.equal(destinationUnlocked(foundry, campaign), false)
  const unlocksBefore = campaign.unlocked.slice()
  assert.deepEqual(unlocksBefore, ['mosswood-pass', 'old-foundry'])
  assert.equal(commitCampaignVictory(run, maulAttempt, { result: 'victory' }, 5000), false)

  const seededUnlock = createPartyRecord({ difficulty: 'easy' }).campaign
  seededUnlock.unlocked.push('timberwatch', 'maul', 'ravine', 'mosswood-pass')
  assert.equal(destinationUnlocked(maul, seededUnlock), false)
  assert.equal(destinationUnlocked(mosswood, seededUnlock), false)
  const seededRecord = createPartyRecord({ difficulty: 'easy' }).campaign
  seededRecord.records['timberwatch:standard:normal'] = {
    destination: 'timberwatch', variant: 'standard', difficulty: 'normal', wins: 1,
  }
  assert.equal(destinationUnlocked(maul, seededRecord), true)
  assert.equal(destinationUnlocked(mosswood, seededRecord), false, 'Timberwatch does not skip the opening chain')
})

test('campaign Maul uses the real duel, shared side, reserved captain and isolated records', () => {
  const maul = findCampaignDestination('maul')
  const party = createPartyRecord({ difficulty: 'hard' })
  addPartyMember(party, {
    seat: 1, bot: false, name: 'Alice', skin: '', color: '#51f8d6',
    rolePreference: 'ranger', inventory: null, replacement: null,
  })
  addPartyMember(party, {
    seat: 2, bot: false, name: 'Bob', skin: '', color: '#ffda83',
    rolePreference: 'builder', inventory: null, replacement: null,
  })
  const run = { party }
  const prepared = prepareCampaignAttempt(run, maul, { seed: 11, difficulty: 'hard', id: 'maul-1' })
  const g = prepared.game
  assert.equal(g.mode, 'maul')
  assert.equal(g.difficulty, 'hard')
  assert.equal(g.maul.captain.enabled, true)
  assert.equal(g.maul.captain.side, 1)
  assert.equal(g.maul.captain.difficulty, 'hard')
  const captainSeat = g.maul.sides[1].seat
  assert.ok(![1, 2].includes(captainSeat), 'captain owns a reserved seat outside the party')
  assert.deepEqual(g.party.map(h => h.player), [1, 2])
  assert.deepEqual(g.maul.sides[0].seats, [1, 2])
  assert.deepEqual(g.maul.rival.party.map(h => h.player), [captainSeat])
  assert.equal(prepared.replacements.get(1).preference, 'ranger')
  assert.equal(prepared.replacements.get(1).actual, 'builder')
  assert.equal(g.gold, 45)
  const opening = g.gold
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  assert.equal(g.gold, opening - 15)
  assert.equal(g.maul.sides[0].orders[0].issuer, 2)
  const site = 10 * g.width + 15
  assert.equal(act(g, { kind: 'build', i: site, type: 0 }, 1), undefined)
  assert.equal(g.towers.length, 0, 'a distant site requires walking')
  assert.equal(g.gold, opening - 15)
  assert.equal(g.maul.rival.gold, 45, 'rival captain keeps its own purse')
  for (let tick = 0; tick < 100 && !g.towers.length; tick++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, site)

  const packed = packAttemptSnapshot(
    { ...prepared.attempt, status: 'active' },
    g, { status: 'suspended', outcome: null },
  )
  const restored = restoreCampaignSnapshot(maul, packed, 'hard')
  assert.equal(restored.maul.sides[1].seat, captainSeat)
  assert.deepEqual(restored.maul.sides[0].seats, [1, 2])
  assert.equal(restored.maul.sides[0].orders[0].issuer, 2)
  assert.equal(restored.gold, opening - 25)
  assert.equal(restoreState(fresh('maul', 1, 11, 'hard'), snapshotState(g)), true)

  g.maul.result = { winner: 0, draw: false, reason: 'breach', tick: g.tick }
  g.phase = 'lost'
  g.cleared = true
  updateAttemptProgress({ ...prepared.attempt }, g)
  const outcome = campaignOutcome(prepared.attempt, g)
  assert.deepEqual(outcome, { result: 'victory', reason: 'breach' })
  const campaign = createPartyRecord({ difficulty: 'hard' }).campaign
  campaign.unlocked.push('timberwatch')
  const winning = { ...prepared.attempt, outcome, committed: false }
  commitCampaignVictory({ party: { campaign } }, winning, outcome, 1000)
  assert.equal(campaign.records['maul:standard:hard'].wins, 1)
  assert.equal(destinationUnlocked(findCampaignDestination('old-foundry'), campaign), false)
  assert.equal(destinationUnlocked(findCampaignDestination('mosswood-pass'), campaign), false)
})

test('two-client campaign slice wins Ravine, suspends Mosswood, replays Ravine and resumes Mosswood', async () => {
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
      body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Slice', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    await waitFor(() => a.snapshot.party.members.length === 2 && a.snapshot.party.leader === 1)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'ravine').available, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, false)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass' }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'old-foundry' }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'maul' }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'not-a-place' }), 409)
    assert.equal(await action(server.port, b, { kind: 'launch', destination: 'ravine' }), 409)

    assert.equal(await action(server.port, b, { kind: 'suggest', destination: 'ravine' }), 204)
    await waitFor(() => a.snapshot.suggestions.some(entry => entry.seat === 2 && entry.destination === 'ravine'))
    assert.deepEqual(a.snapshot.destinations.find(entry => entry.id === 'ravine').suggestedBy, [2])
    assert.equal(await action(server.port, b, { kind: 'suggest', destination: 'mosswood-pass' }), 409)
    assert.equal(await action(server.port, b, { kind: 'select', destination: 'ravine' }), 409)
    assert.equal(a.snapshot.selection, null)
    assert.equal(await action(server.port, a, { kind: 'select', destination: 'ravine' }), 204)
    await waitFor(() => a.snapshot.selection?.seat === 1 &&
      a.snapshot.destinations.find(entry => entry.id === 'ravine').selected === true)
    assert.deepEqual(a.snapshot.destinations.find(entry => entry.id === 'ravine').suggestedBy, [2])

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.encounter.destination, 'ravine')
    assert.equal(a.snapshot.encounter.mode, 'journey')
    assert.equal(a.snapshot.difficulty, 'easy')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.ready.includes(1))
    assert.equal(a.snapshot.stage, 'briefing', 'all connected humans must be ready')
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.mode, 'journey')
    assert.equal(a.snapshot.area, 'ravine')
    assert.equal(a.snapshot.depth, 1)
    assert.equal(a.snapshot.frontier, 1)
    assert.equal(a.snapshot.width, W)
    assert.equal(a.snapshot.standalone, 'ravine')
    assert.equal(a.snapshot.discovered, 0)
    assert.equal(a.snapshot.gold, 40)
    assert.equal(a.snapshot.hp, 5)
    assert.equal(towerLimit(a.snapshot), 0)
    assert.equal(await action(server.port, a, { kind: 'start' }), 204)
    await waitFor(() => a.snapshot.tick > 1)
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    await waitFor(() => a.snapshot.paused === true)

    a.close()
    b.close()
    await stopServer(server)
    edit(state => finishSavedSliceBoard(state, run.id, 'victory'))
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Bob' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 1)
    assert.equal(a.snapshot.stage, 'result')
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'ravine').record.wins, 1)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, false)

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass', seed: 7 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.mode, 'journey')
    assert.equal(a.snapshot.area, 'forest')
    assert.equal(a.snapshot.depth, 2)
    assert.equal(a.snapshot.frontier, 2)
    assert.equal(a.snapshot.width, W)
    assert.equal(a.snapshot.standalone, 'mosswood-pass')
    assert.equal(a.snapshot.discovered, 1)
    assert.equal(a.snapshot.gold, 65)
    assert.equal(towerLimit(a.snapshot), 2)
    assert.equal(levelLimit(a.snapshot), 1)
    assert.equal(await action(server.port, a, {
      kind: 'discover', slot: 2, i: ruinTile(a.snapshot, 2),
    }), 204)
    await waitFor(() => a.snapshot.discovered === 2)
    assert.equal(towerLimit(a.snapshot), 3)
    assert.equal(levelLimit(a.snapshot), 2)
    const mosswoodRevision = a.snapshot.revision
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: mosswoodRevision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').attempt.status, 'suspended')
    assert.equal(JSON.stringify(a.snapshot).includes('"checkpoint"'), false)

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 99 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.seed, 99)
    assert.equal(a.snapshot.standalone, 'ravine')
    assert.equal(a.snapshot.frontier, 1)
    assert.equal(a.snapshot.width, W)
    assert.equal(a.snapshot.discovered, 0)
    assert.equal(a.snapshot.gold, 40)
    assert.equal(towerLimit(a.snapshot), 0)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 1)
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.deepEqual(Object.keys(savedRun(stateFile, run.id).party.campaign.attempts).sort(),
      ['mosswood-pass:standard', 'ravine:standard'])

    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'mosswood-pass' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.seed, 7)
    assert.equal(a.snapshot.standalone, 'mosswood-pass')
    assert.equal(a.snapshot.area, 'forest')
    assert.equal(a.snapshot.frontier, 2)
    assert.equal(a.snapshot.width, W)
    assert.equal(a.snapshot.discovered, 2)
    await waitFor(() => b.snapshot.stage === 'active' && b.snapshot.seed === 7)
    assert.equal(b.snapshot.width, W)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('seeded post-Timberwatch campaign unlocks Maul, keeps captain and resumption, and never advances Journey', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b, c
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
      body: { mode: 'campaign', dev: true, difficulty: 'hard', name: 'Maul slice', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, false)
    a.close()
    await stopServer(server)
    edit(state => seedTimberwatchVictory(state, run.id, 'hard'))
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Bob' })
    await waitFor(() => a.snapshot.party.members.length === 2)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').available, false)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'old-foundry', seed: 1 }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass', seed: 1 }), 409)

    // Park a campaign attempt before switching to the Maul detour.
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 33 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.ok(savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'])

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'maul', seed: 11 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.mode, 'maul')
    assert.equal(a.snapshot.encounter.destination, 'maul')
    assert.equal(a.snapshot.encounter.mode, 'maul')
    assert.equal(a.snapshot.difficulty, 'hard')
    assert.equal(a.snapshot.maul.captain.enabled, true)
    assert.equal(a.snapshot.maul.captain.side, 1)
    assert.equal(a.snapshot.maul.captain.difficulty, 'hard')
    const captainSeat = a.snapshot.maul.sides[1].seat
    assert.ok(![1, 2].includes(captainSeat))
    assert.deepEqual(a.snapshot.maul.sides[0].seats, [1, 2])
    assert.deepEqual(a.snapshot.maul.rival.party.map(actor => actor.player), [captainSeat])
    assert.deepEqual(a.snapshot.party.map(actor => actor.player), [1, 2])
    assert.equal(a.snapshot.gold, 45)
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, b, { kind: 'send', orderId: 'patrol' }), 204)
    await waitFor(() => a.snapshot.maul.sides[0].orders[0]?.issuer === 2)
    assert.equal(a.snapshot.gold, 30)
    assert.equal(await action(server.port, a, { kind: 'build', i: 10 * a.snapshot.width + 15, type: 0 }), 204)
    await waitFor(() => a.snapshot.towers.some(tower => tower.owner === 1))
    await waitFor(() => a.snapshot.run.roster.find(member => member.seat === 1)?.slots?.used === 1)
    assert.deepEqual(a.snapshot.run.roster.find(member => member.seat === 1).slots, { used: 1, cap: 6 })
    assert.deepEqual(a.snapshot.run.roster.find(member => member.seat === 2).slots, { used: 0, cap: 6 })

    c = await connect(server.port, { cookie, run: run.id, name: 'Carol' })
    const carolSeat = c.seat
    assert.notEqual(carolSeat, captainSeat)
    await waitFor(() => a.snapshot.run.roster.some(member => member.seat === carolSeat))
    await waitFor(() => a.snapshot.party.some(actor => actor.player === carolSeat))
    assert.ok(a.snapshot.maul.sides[0].seats.includes(carolSeat))
    assert.equal(a.snapshot.maul.sides[1].seat, captainSeat)
    assert.equal(a.snapshot.gold, 20, 'late join shares the existing side gold')
    assert.deepEqual(a.snapshot.run.roster.find(member => member.seat === 1).slots, { used: 1, cap: 4 })
    assert.deepEqual(a.snapshot.run.roster.find(member => member.seat === carolSeat).slots, { used: 0, cap: 4 })
    c.close()
    await waitFor(() => a.snapshot.run.roster.find(member => member.seat === carolSeat)?.online === false)
    assert.equal(await action(server.port, a, { kind: 'addBot', target: carolSeat }), 204)
    await waitFor(() => a.snapshot.run.roster.find(member => member.seat === carolSeat)?.bot === true)
    assert.ok(a.snapshot.party.some(actor => actor.player === carolSeat && actor.type === -1))
    assert.ok(a.snapshot.maul.sides[0].seats.includes(carolSeat))
    assert.equal(a.snapshot.maul.sides[1].seat, captainSeat)
    assert.equal(a.snapshot.run.roster.find(member => member.seat === carolSeat).bot, true)

    a.close()
    b.close()
    await stopServer(server)
    edit(state => finishSavedMaul(state, run.id, 0, 'breach'))
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Bob' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    let saved = savedRun(stateFile, run.id)
    assert.equal(saved.party.campaign.records['maul:standard:hard'].wins, 1)
    assert.equal(saved.party.campaign.unlocked.includes('mosswood-pass'), false)
    assert.ok(saved.party.campaign.attempts['ravine:standard'])

    const attemptId = a.snapshot.encounter.id
    assert.equal(await action(server.port, a, { kind: 'restart', seed: 99 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.notEqual(a.snapshot.encounter.id, attemptId)
    assert.equal(a.snapshot.encounter.seed, 99)
    assert.equal(a.snapshot.encounter.difficulty, 'hard')
    assert.equal(a.snapshot.maul.captain.enabled, true)
    const rematchCaptain = a.snapshot.maul.sides[1].seat
    assert.ok(![1, 2, carolSeat].includes(rematchCaptain))
    assert.equal(rematchCaptain, a.snapshot.maul.rival.party[0].player)
    assert.deepEqual(a.snapshot.maul.sides[0].seats.slice(0, 2), [1, 2])
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.seed, 99)
    assert.equal(a.snapshot.gold, 45)
    assert.equal(a.snapshot.maul.sides[0].orders.length, 0)
    assert.equal(a.snapshot.maul.captain.side, 1)
    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, true)

    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.mode, 'journey')
    assert.equal(a.snapshot.area, 'ravine')
    assert.equal(a.snapshot.seed, 33)
    assert.equal(a.snapshot.difficulty, 'hard')
    assert.equal(a.snapshot.standalone, 'ravine')
    assert.equal(a.snapshot.frontier, 1)
    assert.equal(a.snapshot.width, W)
    assert.equal(a.snapshot.maul, undefined)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['maul:standard:hard'].wins, 1)
  } finally {
    a?.close()
    b?.close()
    c?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
