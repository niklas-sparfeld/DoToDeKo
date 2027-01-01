import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  act as gameAct, fresh, restoreState, snapshotState, step,
} from './public/game.js'
import { freshMaul } from './public/maul.js'
import { savePlayerInventory } from './public/rifle-skills.js'
import { ensureBattlePlayers, ensureBattleStats } from './public/battle-stats.js'
import { convertSavedRun } from './campaign-migrate.mjs'
import { onward, restoreCheckpoint, extendWest } from './public/state.js'
import { restoreCampaignSnapshot, restoreCompatibilitySnapshot } from './campaign.mjs'
import { createPartyRecord, normalizePartyRecord } from './public/party.js'
import { findCampaignDestination, recordCampaignReveal, unlockCampaignVictory } from './public/campaign.js'
import { campDeparture, legalCamp } from './tests/forest.mjs'
import { deployAt } from './tests/helpers.mjs'
import {
  action, api, connect, expectStartupRejected, listRuns, login, predecessorBackup,
  readState, savedRun, startServer, stopServer, waitFor,
} from './tests/server.mjs'

function legacyRun(id, { game, checkpoint, ...overrides }) {
  return {
    id,
    name: overrides.name ?? id,
    createdAt: 1000,
    lastPlayedAt: 2000,
    playedMs: 400,
    createdBy: 'Alice',
    lastPlayedBy: 'Alice',
    catalog: 'old-catalog',
    serial: 1,
    active: false,
    started: true,
    bots: [],
    names: { 1: 'Alice' },
    skins: { 1: 'classic' },
    game,
    checkpoint,
    ...overrides,
  }
}

function activeJourney(seed = 42, world = 'old-foundry') {
  const g = fresh('journey', 1, seed, 'normal', undefined, world)
  g.discovered = 4
  deployAt(g, -1, 6)
  g.tick += 30
  g.paused = true
  const next = g.next[g.party[0].i]
  assert.ok(Number.isInteger(next) && next >= 0)
  assert.equal(gameAct(g, { kind: 'move', i: next }, undefined, 1), undefined)
  const snapshot = snapshotState(g)
  assert.ok(snapshot.game.party[0].destination)
  return snapshot
}

function writeFormat4(stateFile, runs) {
  const raw = JSON.stringify({ version: 4, runs, messages: [
    { kind: 'chat', text: 'Bis morgen', player: 'Alice', at: 1500 },
  ] }) + '\n'
  writeFileSync(stateFile, raw)
  return raw
}

test('format 4 conversion unifies every supported save shape without inventing wins', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-launch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    const journey = activeJourney()
    const defeated = snapshotState(fresh('journey', 1, 5, 'easy'))
    defeated.game.phase = 'lost'
    defeated.game.hp = 0
    const ticket = snapshotState(fresh('journey', 1, 6, 'normal', undefined, 'timberwatch'))
    const camp = snapshotState(fresh('camp', 1, 7, 'normal'))
    assert.equal(gameAct(camp.game, { kind: 'deploy', type: 'ranger' }, undefined, 1), undefined)
    savePlayerInventory(camp.game, 1, camp.game.party[0])
    const maul = snapshotState(freshMaul(11, 'normal', { captain: true }))
    const endless = snapshotState(fresh('endless', 1, 12, 'hard', undefined, 'rime-cut'))
    const legacyArea = snapshotState(fresh('endless', 1, 13, 'easy', 'forest'))
    const range = snapshotState(fresh('endless', 1, 14, 'normal', undefined, 'sprengplatz'))
    const trench = snapshotState(fresh('endless', 1, 15, 'normal', undefined, 'trenchworks'))
    const campMap = snapshotState(legalCamp({ seed: 16 }))
    const later = snapshotState(fresh('journey', 1, 17, 'easy', undefined, 'ferry-bell'))

    const existing = {
      id: 'existing-map',
      name: 'Evening map',
      createdAt: 900,
      lastPlayedAt: 1900,
      playedMs: 1200,
      createdBy: 'Bob',
      lastPlayedBy: 'Bob',
      catalog: 'old-catalog',
      serial: 2,
      kind: 'campaign',
      stage: 'map',
      active: false,
      started: true,
      transition: 4,
      party: (() => {
        const party = createPartyRecord({ difficulty: 'hard' })
        party.members = [
          {
            seat: 1, bot: false, name: 'Bob', skin: 'classic', color: '#51f8d6',
            rolePreference: 'hero:rowan', inventory: null, replacement: null,
          },
        ]
        party.campaign.unlocked = ['mosswood-pass']
        party.campaign.records['ravine:standard:hard'] = {
          destination: 'ravine', variant: 'standard', difficulty: 'hard', wins: 1,
          firstWinAt: 910, lastWinAt: 910,
        }
        party.campaign.records['timberwatch:standard:hard'] = {
          destination: 'timberwatch', variant: 'standard', difficulty: 'hard', wins: 1,
          firstWinAt: 920, lastWinAt: 920,
        }
        unlockCampaignVictory(party.campaign, 'timberwatch')
        recordCampaignReveal(party.campaign, 'timberwatch', 920)
        return normalizePartyRecord(party, { serial: 2 })
      })(),
      attempt: null,
      game: null,
      checkpoint: null,
    }

    const runs = [
      legacyRun('journey-active', { ...journey, names: { 1: 'Alice', 2: 'Bob' }, bots: [2], serial: 2 }),
      legacyRun('journey-defeat', { ...defeated, names: { 1: 'Alice' } }),
      legacyRun('ticket-active', { ...ticket, names: { 1: 'Ranger' } }),
      legacyRun('camp-standalone', { ...camp, names: { 1: 'Ranger' } }),
      legacyRun('maul-active', { ...maul, names: { 1: 'Duelist' } }),
      legacyRun('endless-world', { ...endless, names: { 1: 'Hard' } }),
      legacyRun('endless-area', { ...legacyArea, names: { 1: 'Area' } }),
      legacyRun('range-active', { ...range, names: { 1: 'Range' } }),
      legacyRun('trench-active', { ...trench, names: { 1: 'Trench' } }),
      legacyRun('post-rook-camp', { ...campMap, names: { 1: 'Walker' } }),
      legacyRun('later-gates', { ...later, names: { 1: 'Late' } }),
      existing,
    ]
    const raw = writeFormat4(stateFile, runs)
    const backup = predecessorBackup(stateFile)

    server = await startServer(stateFile)
    assert.equal(readFileSync(backup, 'utf8'), raw, 'untouched format 4 backup')
    const state = readState(stateFile)
    assert.equal(state.version, 5)
    assert.equal(state.runs.length, runs.length)
    assert.equal(state.messages[0].text, 'Bis morgen')
    assert.deepEqual(readdirSync(dir).sort(), ['world.json', 'world.json.v4.bak'])

    const byId = id => state.runs.find(run => run.id === id)
    const active = byId('journey-active')
    assert.equal(active.kind, 'campaign')
    assert.equal(active.stage, 'active')
    assert.equal(active.attempt.destination, 'old-foundry')
    assert.equal(active.attempt.compatibility, 'legacy')
    assert.deepEqual(active.party.members.map(member => [member.seat, member.bot, member.name]), [
      [1, false, 'Alice'], [2, true, ''],
    ])
    assert.equal(active.party.campaign.records['ravine:standard:normal'].wins, 1)
    assert.equal(active.party.campaign.records['mosswood-pass:standard:normal'].wins, 1)
    assert.equal(active.party.campaign.records['old-foundry:standard:normal'], undefined)
    assert.equal(active.party.campaign.records['ravine:standard:normal'].firstWinAt, undefined)
    assert.deepEqual(active.game.next, journey.game.next)
    assert.deepEqual(active.game.party[0].destination, journey.game.party[0].destination)
    assert.equal(active.game.savedCamp, undefined)

    const defeat = byId('journey-defeat')
    assert.equal(defeat.stage, 'result')
    assert.equal(defeat.attempt.outcome.result, 'defeat')
    assert.equal(defeat.attempt.compatibility, 'legacy')
    assert.equal(defeat.party.campaign.records['ravine:standard:easy'], undefined)
    assert.ok(defeat.checkpoint)

    const ticketRun = byId('ticket-active')
    assert.equal(ticketRun.attempt.destination, 'timberwatch')
    assert.equal(ticketRun.attempt.compatibility, 'legacy')
    assert.equal(ticketRun.stage, 'active')
    assert.equal(ticketRun.party.campaign.records['sunken-road:standard:normal'].wins, 1)
    assert.equal(ticketRun.party.campaign.records['timberwatch:standard:normal'], undefined)

    const campRun = byId('camp-standalone')
    assert.equal(campRun.attempt.destination, 'timberwatch')
    assert.equal(campRun.game.party[0].type, 'ranger')
    assert.equal(Object.hasOwn(campRun.party.members[0], 'rolePreference'), false)
    assert.ok(campRun.party.members[0].inventory)

    const maulRun = byId('maul-active')
    assert.equal(maulRun.attempt.destination, 'maul')
    assert.equal(maulRun.party.campaign.records['maul:standard:normal'], undefined)
    assert.equal(maulRun.attempt.compatibility, 'legacy')

    const endlessRun = byId('endless-world')
    assert.equal(endlessRun.attempt.destination, 'endless')
    assert.equal(endlessRun.attempt.variant, 'rime-cut')
    assert.equal(endlessRun.party.difficulty, 'hard')
    assert.equal(Object.keys(endlessRun.party.campaign.records).length, 0)

    const areaRun = byId('endless-area')
    assert.equal(areaRun.attempt.destination, 'endless')
    assert.equal(areaRun.attempt.variant, 'mosswood-pass')
    assert.equal(areaRun.party.difficulty, 'easy')

    const rangeRun = byId('range-active')
    assert.equal(rangeRun.attempt.destination, 'sprengplatz')
    const trenchRun = byId('trench-active')
    assert.equal(trenchRun.attempt.destination, 'feldstellung')

    const postRook = byId('post-rook-camp')
    assert.equal(postRook.stage, 'map')
    assert.equal(postRook.game, null)
    assert.equal(postRook.attempt, null)
    assert.equal(postRook.party.campaign.records['blind-end:standard:normal'].wins, 1)
    assert.ok(postRook.party.campaign.records['gathering-storm:standard:normal'] === undefined)
    assert.ok(postRook.party.campaign.unlocked.includes('greatwood'))
    assert.ok(postRook.party.campaign.unlocked.includes('maul'))

    const laterRun = byId('later-gates')
    assert.equal(laterRun.attempt.destination, 'ferry-bell')
    assert.equal(laterRun.party.campaign.records['halyards:standard:easy'].wins, 1)
    assert.equal(laterRun.party.campaign.records['ferry-bell:standard:easy'], undefined)

    const preserved = byId('existing-map')
    assert.equal(preserved.stage, 'map')
    assert.equal(preserved.transition, 4)
    assert.deepEqual(preserved.party.campaign.reveals.timberwatch.roads, [
      'maul', 'endless', 'sprengplatz', 'feldstellung',
    ])
    assert.equal(preserved.party.campaign.records['timberwatch:standard:hard'].wins, 1)

    // Every converted run reconnects through the campaign shell, preserving seats.
    const { cookie } = await login(server.port)
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, runs.length)
    tab = await connect(server.port, { cookie, run: 'journey-active', seat: 1, name: 'Alice' })
    assert.equal(tab.snapshot.stage, 'active')
    assert.equal(tab.snapshot.encounter.destination, 'old-foundry')
    assert.equal(tab.snapshot.encounter.compatibility, 'legacy')
    assert.ok(tab.snapshot.party.some(actor => actor.player === 1))
    tab.close()
    await stopServer(server)
    server = null

    server = await startServer(stateFile)
    // A converted standalone may resume its exact attempt before the party
    // earns optional roads, but it cannot launch a fresh variant.
    tab = await connect(server.port, { cookie, run: 'endless-world', seat: 1, name: 'Hard' })
    const attemptId = tab.snapshot.encounter.id
    assert.equal(await action(server.port, tab, { kind: 'suspend', attemptId }), 204)
    await waitFor(() => tab.snapshot.stage === 'map')
    assert.equal(tab.snapshot.destinations.find(d => d.id === 'endless').hidden, true)
    assert.equal(tab.snapshot.attempts[0].compatibility, 'legacy')
    assert.equal(await action(server.port, tab, { kind: 'launch', destination: 'endless', variant: 'ravine' }), 409)
    assert.equal(await action(server.port, tab, { kind: 'resume', attemptId }), 204)
    await waitFor(() => tab.snapshot.stage === 'active')
    assert.equal(tab.snapshot.encounter.id, attemptId)
    tab.close()
    await stopServer(server)
    server = null

    // A second start neither reconverts nor duplicates inferred unlocks.
    const before = readFileSync(stateFile)
    const backupBefore = readFileSync(backup)
    server = await startServer(stateFile)
    const again = await listRuns(server.port, cookie)
    assert.equal(again.length, runs.length)
    await stopServer(server)
    assert.equal(readFileSync(backup).equals(backupBefore), true)
    assert.equal(readFileSync(stateFile).equals(before), true)
    const reloaded = savedRun(stateFile, 'journey-active')
    assert.equal(reloaded.party.campaign.records['ravine:standard:normal'].wins, 1)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('parked forests flatten into attempts, keep sibling checkpoints and drop parent snapshots', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-parked-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    const fork = campDeparture('forked-path', { seed: 7, difficulty: 'normal', roles: [[1, -1]] })
    const three = campDeparture('three-watches', { seed: 8, difficulty: 'normal', roles: [[1, -1]] })
    const parkedGame = structuredClone(snapshotState(three).game)
    delete parkedGame.savedCamp
    const parkedCheckpoint = structuredClone(snapshotState(three).checkpoint)
    parkedCheckpoint.tick = 4321
    fork.savedCamp.threeWatches = {
      version: 1, completed: false,
      parked: { game: parkedGame, checkpoint: parkedCheckpoint, secured: false },
    }
    const root = snapshotState(fork)
    const raw = writeFormat4(stateFile, [
      legacyRun('parked-root', { ...root, names: { 1: 'Alice' } }),
    ])

    server = await startServer(stateFile)
    assert.equal(readFileSync(predecessorBackup(stateFile), 'utf8'), raw)
    const saved = savedRun(stateFile, 'parked-root')
    assert.equal(saved.attempt.destination, 'forked-path')
    assert.equal(saved.attempt.compatibility, 'legacy')
    assert.equal(saved.game.savedCamp, undefined, 'root parent snapshot removed')
    assert.equal(saved.game.standalone, 'forked-path')
    assert.equal(saved.party.campaign.records['greatwood:standard:normal'].wins, 1)
    assert.equal(saved.party.campaign.records['three-watches:standard:normal'].wins, 1)
    assert.equal(saved.party.campaign.records['forked-path:standard:normal'], undefined)
    const parked = saved.party.campaign.attempts['three-watches:standard']
    assert.ok(parked, 'sibling parked forest becomes a campaign attempt')
    assert.equal(parked.status, 'suspended')
    assert.equal(parked.compatibility, 'legacy')
    assert.equal(parked.game.savedCamp, undefined, 'flattened board has no parent copy')
    assert.equal(parked.game.standalone, 'three-watches')
    assert.equal(parked.checkpoint.tick, 4321, 'sibling checkpoint is retained')
    for (const attempt of [saved, parked]) {
      const destination = findCampaignDestination(attempt.game.standalone)
      const restore = input => restoreCampaignSnapshot(destination, input, 'normal', { compatibility: 'legacy' })
      const g = restore(attempt)
      g.tick += 100
      restoreCheckpoint(g)
      assert.equal(g.tick, attempt.checkpoint.tick)
      assert.equal(g.standalone, destination.id)
      assert.equal(g.savedCamp, undefined)
      assert.deepEqual(g.continuation, attempt.checkpoint.continuation)
      assert.equal(extendWest(g), false)
      assert.throws(() => restore({ ...attempt, checkpoint: { ...attempt.checkpoint, savedCamp: {} } }),
        /Converted board/)
    }
    assert.equal(saved.party.campaign.attempts['forked-path:standard'], undefined)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('compatibility reader preserves a live connected board and lets it finish in place', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-compat-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    const source = activeJourney(42, 'old-foundry')
    const raw = writeFormat4(stateFile, [
      legacyRun('compat-run', { ...source, names: { 1: 'Alice' } }),
    ])
    server = await startServer(stateFile)
    assert.equal(readFileSync(predecessorBackup(stateFile), 'utf8'), raw)
    const saved = savedRun(stateFile, 'compat-run')
    assert.deepEqual(saved.game.next, source.game.next)
    assert.deepEqual(saved.game.towers, source.game.towers)
    assert.deepEqual(saved.game.units, source.game.units)
    assert.deepEqual(saved.game.party.map(actor => [actor.player, actor.type, actor.i, actor.destination]), [
      [1, -1, source.game.party[0].i, source.game.party[0].destination],
    ])
    assert.deepEqual(saved.checkpoint.next, source.checkpoint.next)

    // Seed an identical uninterrupted board from the original snapshot and step both.
    const original = fresh('journey', 1, 42, 'normal', undefined, 'old-foundry')
    assert.ok(restoreState(original, source))
    original.standalone = 'old-foundry'
    const before = structuredClone(original)
    onward(original)
    assert.deepEqual(original, before)
    original.paused = false
    ensureBattleStats(original)
    ensureBattlePlayers(original, [1])
    const converted = restoreCompatibilitySnapshot({
      game: saved.game, checkpoint: saved.checkpoint,
    }, saved.attempt.difficulty)
    converted.paused = false
    for (let tick = 0; tick < 120; tick++) {
      step(original)
      step(converted)
    }
    for (const key of ['tick', 'wave', 'gold', 'hp', 'units', 'towers', 'party', 'next',
      'groundItems', 'heroProgress', 'battleStats']) {
      assert.deepEqual(converted[key], original[key], key)
    }
    const restored = restoreCompatibilitySnapshot({
      game: saved.game, checkpoint: saved.checkpoint,
    }, saved.attempt.difficulty)
    assert.deepEqual(restored.party, saved.game.party, 'inventory and orders survive restore')

    // The live attempt can finish on the original board, then return to the map.
    const { cookie } = await login(server.port)
    tab = await connect(server.port, { cookie, run: 'compat-run', seat: 1, name: 'Alice' })
    await waitFor(() => tab.snapshot.stage === 'active')
    tab.close()
    await stopServer(server)
    const edit = readState(stateFile)
    const current = edit.runs.find(run => run.id === 'compat-run')
    current.game.phase = 'plan'
    current.game.hp = 5
    current.game.cleared = true
    current.game.wave = 4
    writeFileSync(stateFile, JSON.stringify(edit))
    server = await startServer(stateFile)
    tab = await connect(server.port, { cookie, run: 'compat-run', seat: 1, name: 'Alice' })
    await waitFor(() => tab.snapshot.stage === 'result')
    assert.equal(tab.snapshot.outcome.result, 'victory')
    assert.equal(savedRun(stateFile, 'compat-run').party.campaign.records['old-foundry:standard:normal'].wins, 1)
    assert.equal(await action(server.port, tab, { kind: 'mapReturn' }), 204)
    await waitFor(() => tab.snapshot.stage === 'map')
    assert.equal(savedRun(stateFile, 'compat-run').game, null)
    assert.equal(await action(server.port, tab, { kind: 'launch', destination: 'sunken-road', seed: 9 }), 204)
    await waitFor(() => tab.snapshot.stage === 'briefing')
    const nextAttempt = savedRun(stateFile, 'compat-run').attempt
    assert.equal(nextAttempt.destination, 'sunken-road')
    assert.equal(nextAttempt.compatibility, undefined, 'new attempts use isolated boards')
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('default creation sends every new run to the map and blocks connected boards and lock bypasses', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-cutover-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const info = await api(server.port, cookie, '/runs')
    assert.equal(info.data.campaign, true)
    assert.equal('worlds' in info.data, false)
    assert.equal('modes' in info.data, false)
    for (const body of [
      { mode: 'journey', world: 'gathering-storm', name: 'Late shortcut', player: 'Alice' },
      { mode: 'endless', world: 'blind-end', name: 'Practice shortcut', player: 'Bob' },
      { mode: 'camp', name: 'Ticket shortcut', player: 'Carol' },
      { mode: 'maul', name: 'Duel shortcut', player: 'Dave' },
      { mode: 'ruins', name: 'Alias shortcut', player: 'Eve' },
      { mode: 'campaign', world: 'gathering-storm' },
    ]) {
      assert.equal((await api(server.port, cookie, '/runs', { method: 'POST', body })).status, 400)
    }
    for (const body of [
      { name: 'Default map' },
      { mode: 'campaign', difficulty: 'easy', name: 'Direct map', player: 'Frank' },
    ]) {
      const created = await api(server.port, cookie, '/runs', { method: 'POST', body })
      assert.equal(created.status, 201, created.text)
      assert.equal(created.data.mode, 'campaign')
      assert.equal(created.data.stage, 'map')
      assert.equal(created.data.destination, null)
      assert.equal(created.data.frontier, null)
    }
    assert.equal((await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'endless' },
    })).status, 400)
    assert.equal((await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'constructor' },
    })).status, 400)
    const state = readState(stateFile)
    assert.equal(state.version, 5)
    assert.ok(state.runs.every(run => run.kind === 'campaign' && run.stage === 'map' &&
      run.game === null && run.checkpoint === null))

    const run = state.runs.find(entry => entry.name === 'Direct map')
    tab = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(tab.snapshot.stage, 'map')
    const gathering = tab.snapshot.destinations.find(entry => entry.id === 'gathering-storm')
    assert.equal(await action(server.port, tab, { kind: 'devBoard', fixture: 'ravine' }), 409)
    assert.equal(gathering.available, false)
    assert.equal(gathering.lockedReason, 'ironwoodVictory')
    assert.equal(tab.snapshot.destinations.find(entry => entry.id === 'ravine').available, true)
    assert.equal(await action(server.port, tab, { kind: 'launch', destination: 'gathering-storm' }), 409)
    assert.equal(await action(server.port, tab, { kind: 'launch', destination: 'ravine', seed: 3 }), 204)
    await waitFor(() => tab.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, tab, { kind: 'ready' }), 204)
    await waitFor(() => tab.snapshot.stage === 'active')
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'maul' }), 409)
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'journey' }), 409)
    for (const kind of ['departGate', 'discover', 'finishCamp', 'startRun', 'reset'])
      assert.equal(await action(server.port, tab, { kind, type: 'greatwood' }), 409, kind)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('converted ticket victory records once, reveals optional roads and returning humans reclaim seats', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-seats-'))
  const stateFile = join(dir, 'world.json')
  let server, ticketTab, bobTab
  try {
    const ticket = snapshotState(fresh('journey', 1, 21, 'easy', undefined, 'timberwatch'))
    ticket.game.camp.winner = 0
    ticket.game.camp.tickets[1] = 0
    const returning = activeJourney(22, 'old-foundry')
    writeFormat4(stateFile, [
      legacyRun('ticket-win', { ...ticket, names: { 1: 'Ranger' } }),
      legacyRun('returning-humans', {
        ...returning, names: { 1: 'Alice', 2: 'Bob' }, serial: 2,
      }),
    ])

    server = await startServer(stateFile)
    const convertedTicket = savedRun(stateFile, 'ticket-win')
    assert.equal(convertedTicket.stage, 'result')
    assert.equal(convertedTicket.attempt.outcome.result, 'victory')
    assert.equal(convertedTicket.party.campaign.records['timberwatch:standard:easy'].wins, 1)
    assert.ok(convertedTicket.party.campaign.unlocked.includes('maul'))
    assert.ok(convertedTicket.party.campaign.unlocked.includes('rime-cut'))

    const { cookie } = await login(server.port)
    ticketTab = await connect(server.port, { cookie, run: 'ticket-win', seat: 1, name: 'Ranger' })
    assert.equal(ticketTab.snapshot.stage, 'result')
    assert.equal(await action(server.port, ticketTab, { kind: 'mapReturn' }), 204)
    await waitFor(() => ticketTab.snapshot.stage === 'map')
    const afterReturn = savedRun(stateFile, 'ticket-win')
    assert.equal(afterReturn.party.campaign.records['timberwatch:standard:easy'].wins, 1)
    assert.equal(afterReturn.party.campaign.records['maul:standard:easy'], undefined)

    bobTab = await connect(server.port, { cookie, run: 'returning-humans', name: 'Bob' })
    assert.equal(bobTab.seat, 2, 'returning human keeps the converted seat for their nickname')
    await waitFor(() => bobTab.snapshot.party.some(actor => actor.player === 1))
    assert.ok(bobTab.snapshot.party.some(actor => actor.player === 2))
  } finally {
    ticketTab?.close()
    bobTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('malformed format 4 runs and nested checkpoints fail with a diagnostic and no backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-bad-'))
  const stateFile = join(dir, 'world.json')
  try {
    const good = activeJourney(3)
    const badCheckpoint = snapshotState(fresh('journey', 1, 4))
    badCheckpoint.game.party = [null]
    const badParked = campDeparture('forked-path', { seed: 5, roles: [[1, -1]] })
    const parkedThree = campDeparture('three-watches', { seed: 6, roles: [[1, -1]] })
    const parkedGame = structuredClone(snapshotState(parkedThree).game)
    delete parkedGame.savedCamp
    badParked.savedCamp.threeWatches = {
      version: 1, completed: false,
      parked: {
        game: parkedGame,
        checkpoint: { ...parkedGame, party: [null] },
        secured: false,
      },
    }
    const cases = [
      ['orphan map checkpoint', [{
        id: 'bad-map', kind: 'campaign', stage: 'map', party: createPartyRecord(),
        checkpoint: good.game,
      }], /map stage with a saved checkpoint/],
      ['invalid discarded Camp checkpoint', [legacyRun('bad-gates', { game: legalCamp({ seed: 16 }), checkpoint: badCheckpoint.game })], /invalid/],
      ['corrupt current board', [legacyRun('bad-board', badCheckpoint)], /invalid/],
      ['corrupt nested checkpoint', [legacyRun('bad-check', { ...good, checkpoint: { ...good.checkpoint, party: [null] } })], /invalid/],
      ['corrupt parked attempt', [legacyRun('bad-parked', snapshotState(badParked))], /corrupt parked attempt/],
      ['partial batch', [
        legacyRun('good-run', good),
        legacyRun('bad-run', badCheckpoint),
      ], /Format 4 saved run 2 \(bad-run\).*invalid/],
    ]
    for (const [, runs, pattern] of cases) {
      const raw = writeFormat4(stateFile, runs)
      await expectStartupRejected(stateFile, pattern)
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(predecessorBackup(stateFile)), false)
      assert.equal(readdirSync(dir).some(name => name.endsWith('.tmp')), false)
    }
    const legacyInV5 = JSON.stringify({
      version: 5, runs: [legacyRun('legacy-in-v5', good)], messages: [],
    })
    writeFileSync(stateFile, legacyInV5)
    await expectStartupRejected(stateFile, /not a campaign run/)
    assert.equal(readFileSync(stateFile, 'utf8'), legacyInV5)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
