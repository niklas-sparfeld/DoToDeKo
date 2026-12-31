import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { START, fresh, act as simAct, restoreState, step, snapshotState } from './public/game.js'
import { startServer, stopServer, login, api, createRun, listRuns, connect, action, beginRun, readState, savedRun, predecessorState, predecessorBackup, expectStartupRejected, readHistory, waitFor } from './tests/server.mjs'
import { campDeparture } from './tests/forest.mjs'

test('server persists a run and its tab seats across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab1, tab2
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    assert.equal(run.name, 'Reise')
    assert.ok(Number.isFinite(run.createdAt) && Number.isFinite(run.lastPlayedAt))
    tab1 = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'journey')
    assert.equal(tab1.snapshot.run.name, 'Reise')
    assert.ok(Number.isInteger(tab1.snapshot.seed))
    assert.equal(await action(server.port, tab1, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    assert.equal(await action(server.port, tab1, { kind: 'deploy', type: -1 }), 204)
    const site = START + 25
    assert.equal(await action(server.port, tab1, { kind: 'build', i: site }), 204)

    await stopServer(server)
    tab1.close()
    const state = readState(stateFile)
    assert.equal(state.version, 4)
    assert.equal(state.runs.length, 1)
    const saved = savedRun(stateFile, run.id)
    const seed = saved.game.seed
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
    assert.equal(saved.id, run.id)
    assert.ok(saved.createdAt > 0 && saved.lastPlayedAt > 0 && saved.playedMs >= 0)
    server = await startServer(stateFile)
    tab1 = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab1.seat, 1)
    assert.equal(tab1.snapshot.mode, 'endless')
    assert.equal(tab1.snapshot.area, 'forest')
    assert.equal(tab1.snapshot.seed, seed)
    assert.equal(tab1.snapshot.gold, 70)
    assert.equal(tab1.snapshot.towers.length, 1)
    assert.equal(tab1.snapshot.towers[0].i, site)
    assert.ok(tab1.snapshot.party.some(p => p.player === 1 && p.type === -1))
    tab2 = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab2.seat, 2)
  } finally {
    tab1?.close()
    tab2?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server persists multiple runs independently across restarts and migrates format 4 with a backup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const alpha = await createRun(server.port, cookie, 'journey', 'Alpha')
    const beta = await createRun(server.port, cookie, 'endless', 'Beta', 'forest')
    tabA = await connect(server.port, { cookie, run: alpha.id })
    assert.equal(await action(server.port, tabA, { kind: 'mode', mode: 'endless', area: 'forest' }), 204)
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    tabB = await connect(server.port, { cookie, run: beta.id })
    assert.equal(await action(server.port, tabB, { kind: 'deploy', type: -1 }), 204)
    const site = START + 25
    assert.equal(await action(server.port, tabB, { kind: 'build', i: site }), 204)
    await stopServer(server)
    tabA.close()
    tabB.close()

    server = await startServer(stateFile)
    const persisted = await listRuns(server.port, cookie)
    assert.deepEqual(persisted.map(run => run.name).sort(), ['Alpha', 'Beta'])
    tabA = await connect(server.port, { cookie, run: alpha.id })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
    assert.equal(tabA.snapshot.towers.length, 0)
    tabB = await connect(server.port, { cookie, run: beta.id })
    assert.equal(tabB.snapshot.mode, 'endless')
    assert.equal(tabB.snapshot.area, 'forest')
    assert.equal(tabB.snapshot.towers.length, 1)
    assert.equal(tabB.snapshot.towers[0].i, site)
    tabA.close()
    tabB.close()
    await stopServer(server)

    // Convert the file to the predecessor format 4 and verify the cutover migration.
    const predecessor = predecessorState(savedRun(stateFile, alpha.id))
    const raw = JSON.stringify(predecessor, null, 2) + '\n'
    const backupFile = predecessorBackup(stateFile)
    writeFileSync(stateFile, raw)
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const migrated = await listRuns(server.port, cookie)
    assert.equal(migrated.length, 1)
    assert.equal(migrated[0].mode, 'campaign')
    assert.equal(migrated[0].stage, 'active')
    assert.equal(migrated[0].destination, 'endless')
    assert.equal(migrated[0].variant, 'mosswood-pass')
    assert.equal(migrated[0].name, 'Alpha')
    assert.equal(readFileSync(backupFile, 'utf8'), raw, 'migration preserves the original bytes')
    const converted = readState(stateFile)
    assert.equal(converted.version, 5)
    assert.equal(converted.runs.length, 1)
    assert.deepEqual(converted.messages, [])
    assert.deepEqual(readdirSync(dir).filter(name => name.endsWith('.bak')), ['world.json.v4.bak'])
    tabA = await connect(server.port, { cookie, run: migrated[0].id })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
    tabA.close()
    await stopServer(server)

    // A second restart loads the current format directly without rewriting or reconverting it.
    const currentBytes = readFileSync(stateFile)
    const backupBytes = readFileSync(backupFile)
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const again = await listRuns(server.port, cookie)
    assert.equal(again.length, 1)
    assert.equal(again[0].id, migrated[0].id)
    await stopServer(server)
    assert.equal(readFileSync(backupFile).equals(backupBytes), true, 'backup stays untouched')
    assert.equal(readFileSync(stateFile).equals(currentBytes), true, 'current file loads without rewriting')
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    tabA = await connect(server.port, { cookie, run: migrated[0].id, seat: 1 })
    assert.equal(tabA.snapshot.mode, 'endless')
    assert.equal(tabA.snapshot.area, 'forest')
    assert.ok(tabA.snapshot.party.some(p => p.player === 1))
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server loads active and stopped current runs with bots, chat and Endless directly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, activeTab, stoppedTab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const active = await createRun(server.port, cookie, 'endless', 'Running', 'forest')
    const stopped = await createRun(server.port, cookie, 'journey', 'Waiting')
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(await action(server.port, activeTab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, activeTab, { kind: 'addBot' }), 204)
    assert.equal((await api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'chat', player: 'Alice', text: 'Hello after restart' },
    })).status, 204)
    await beginRun(server.port, activeTab)
    assert.equal(activeTab.snapshot.run.active, true)
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)

    stoppedTab = await connect(server.port, { cookie, run: stopped.id, seat: 1, name: 'Bob' })
    assert.equal(await action(server.port, stoppedTab, { kind: 'deploy', type: -1 }), 204)
    await beginRun(server.port, stoppedTab)
    stoppedTab.close()
    await waitFor(() => savedRun(stateFile, stopped.id)?.active === false)
    await stopServer(server)
    activeTab.close()

    const raw = readFileSync(stateFile)
    const saved = JSON.parse(raw.toString('utf8'))
    assert.equal(saved.version, 4)
    assert.equal(saved.runs.length, 2)
    const savedActive = saved.runs.find(run => run.id === active.id)
    const savedStopped = saved.runs.find(run => run.id === stopped.id)
    assert.equal(savedActive.active, true)
    assert.deepEqual(savedActive.bots, [2])
    assert.equal(savedActive.game.mode, 'endless')
    assert.equal(savedActive.game.area, 'forest')
    assert.equal(savedStopped.active, false)
    assert.equal(savedStopped.started, true)
    assert.ok(saved.messages.some(m => m.kind === 'chat' && m.player === 'Alice' && m.text === 'Hello after restart'))

    server = await startServer(stateFile)
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 2)
    assert.equal(listed.find(run => run.id === active.id).active, true)
    assert.equal(listed.find(run => run.id === stopped.id).active, false)
    assert.equal(readFileSync(stateFile).equals(raw), true, 'current format loads without rewriting')
    const history = await readHistory(server.port, cookie)
    assert.ok(history.some(m => m.kind === 'chat' && m.text === 'Hello after restart'))
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(activeTab.snapshot.mode, 'endless')
    assert.equal(activeTab.snapshot.area, 'forest')
    assert.equal(activeTab.snapshot.run.active, true)
    assert.ok(activeTab.snapshot.party.some(p => p.player === 1))
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
    stoppedTab = await connect(server.port, { cookie, run: stopped.id, seat: 1, name: 'Bob' })
    assert.equal(stoppedTab.snapshot.run.active, false)
    assert.equal(stoppedTab.snapshot.run.started, true)
    assert.ok(stoppedTab.snapshot.party.some(p => p.player === 1))
    await stopServer(server)
    activeTab.close()
    stoppedTab.close()

    server = await startServer(stateFile)
    activeTab = await connect(server.port, { cookie, run: active.id, seat: 1, name: 'Alice' })
    assert.equal(activeTab.snapshot.mode, 'endless')
    assert.ok(activeTab.snapshot.party.some(p => p.player === 1))
    assert.equal(activeTab.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
    assert.ok(readState(stateFile).messages.some(m => m.kind === 'chat' && m.text === 'Hello after restart'))
  } finally {
    activeTab?.close()
    stoppedTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server migrates a format 4 checkpoint and retries after conversion', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey', 'Retry')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const saved = savedRun(stateFile, run.id)
    saved.game.phase = 'lost'
    const predecessor = predecessorState(saved)
    const raw = JSON.stringify(predecessor) + '\n'
    writeFileSync(stateFile, raw)

    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const migrated = await listRuns(server.port, cookie)
    assert.equal(migrated.length, 1)
    assert.equal(migrated[0].mode, 'campaign')
    assert.equal(migrated[0].stage, 'result')
    assert.equal(migrated[0].phase, 'lost')
    assert.equal(readFileSync(predecessorBackup(stateFile), 'utf8'), raw)
    tab = await connect(server.port, { cookie, run: migrated[0].id, seat: 1 })
    assert.equal(tab.snapshot.stage, 'result')
    assert.equal(tab.snapshot.outcome.result, 'defeat')
    assert.equal(await action(server.port, tab, { kind: 'retry' }), 204)
    await waitFor(() => tab.snapshot.stage === 'active' && tab.snapshot.phase !== 'lost')
    assert.ok(tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects older, future and partially unconvertible state files without changing them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  try {
    const branch = snapshotState(fresh('journey', 1, 42, 'normal', undefined, 'greatwood'))
    const legacyEntry = (id, game, checkpoint) => ({
      id, name: id, createdAt: 1, lastPlayedAt: 1, playedMs: 0,
      createdBy: '', lastPlayedBy: '', catalog: 'old', serial: 1,
      active: false, started: true, bots: [], names: {}, skins: {}, game, checkpoint,
    })
    const badBranch = (game, checkpoint) => JSON.stringify({
      version: 4, runs: [legacyEntry('branch', game, checkpoint)], messages: [],
    })
    const cases = [
      ['missing battlefield', badBranch({ ...branch.game, greatwood: null }, branch.checkpoint), /invalid/, { BRAMBLEWATCH_PARTY_MAP: '1' }],
      ['future branch', badBranch({ ...branch.game, branchVersion: 3 }, branch.checkpoint), /invalid/, { BRAMBLEWATCH_PARTY_MAP: '1' }],
      ['future checkpoint', badBranch(branch.game, { ...branch.checkpoint, branchVersion: 3 }), /invalid/, { BRAMBLEWATCH_PARTY_MAP: '1' }],
      ['wrong checkpoint', badBranch(branch.game, snapshotState(fresh()).game), /invalid/, { BRAMBLEWATCH_PARTY_MAP: '1' }],
      ['older version', JSON.stringify({ version: 2, catalog: 'old', serial: 0, game: {}, checkpoint: null }), /unsupported older format version 2/, {}],
      ['future version', JSON.stringify({ version: 6, runs: [], messages: [] }), /future format version 6/, {}],
      ['missing version', JSON.stringify({ runs: [], messages: [] }), /missing format version/, {}],
      ['missing runs', JSON.stringify({ version: 4, messages: [] }), /no runs list/, {}],
    ]
    for (const [, raw, pattern, env] of cases) {
      writeFileSync(stateFile, raw)
      await expectStartupRejected(stateFile, pattern, env)
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(predecessorBackup(stateFile)), false)
    }

    rmSync(stateFile, { force: true })
    let source
    {
      let server = await startServer(stateFile)
      const { cookie } = await login(server.port)
      const run = await createRun(server.port, cookie, 'journey')
      const tab = await connect(server.port, { cookie, run: run.id })
      await action(server.port, tab, { kind: 'deploy', type: -1 })
      await stopServer(server)
      tab.close()
      source = savedRun(stateFile, run.id)
    }
    const badRun = JSON.parse(JSON.stringify({ version: 4, runs: [{ ...source, id: 'bad-run' }], messages: [] }))
    badRun.runs[0].game.party = [null]
    badRun.runs.push({ ...JSON.parse(JSON.stringify(source)), id: 'good-run' })
    let raw = JSON.stringify(badRun, null, 2)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Saved run 1 \(bad-run\).*invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)

    const badCheckpoint = JSON.parse(JSON.stringify({
      version: 4, runs: [{ ...source, id: 'bad-checkpoint', checkpoint: { ...source.game, party: [null] } }], messages: [],
    }))
    raw = JSON.stringify(badCheckpoint)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Saved run 1 \(bad-checkpoint\).*invalid/, {
      BRAMBLEWATCH_PARTY_MAP: '1',
    })
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)

    const duplicate = JSON.parse(JSON.stringify({ version: 4, runs: [source, source], messages: [] }))
    raw = JSON.stringify(duplicate)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /duplicates another run id/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server strips retired parked snapshots and old gate records from saved games', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    const fork = campDeparture('forked-path', { seed: 7, difficulty: 'normal', roles: [[1, -1]] })
    const three = campDeparture('three-watches', { seed: 7, difficulty: 'normal', roles: [[1, -1]] })
    const parkedGame = structuredClone(snapshotState(three).game)
    delete parkedGame.savedCamp
    const parkedCheckpoint = structuredClone(snapshotState(three).checkpoint)
    parkedCheckpoint.party = [null]
    fork.savedCamp.threeWatches = {
      version: 1, completed: false,
      parked: { game: parkedGame, checkpoint: parkedCheckpoint, secured: false },
    }
    fork.gates = { west: { scouted: true, visited: true }, east: { scouted: true } }
    const now = Date.now()
    const run = {
      id: 'legacy-parked', name: 'Legacy parked', createdAt: now, lastPlayedAt: now, playedMs: 0,
      catalog: 'old-catalog', serial: 1, active: false, started: true, bots: [], names: {}, skins: {},
      ...JSON.parse(JSON.stringify(snapshotState(fork))),
    }
    const raw = JSON.stringify({ version: 4, runs: [run], messages: [] })
    writeFileSync(stateFile, raw)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 1)
    assert.equal(listed[0].id, 'legacy-parked')
    await stopServer(server)
    server = null
    const saved = JSON.parse(readFileSync(stateFile, 'utf8'))
    assert.equal(saved.runs[0].game.gates, true)
    assert.equal('parked' in (saved.runs[0].game.savedCamp.threeWatches ?? {}), false)
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
test('server preserves state on failed writes and refuses to replace a rejected migration', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey', 'Safe')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const before = readFileSync(stateFile)

    chmodSync(dir, 0o555)
    try {
      server = await startServer(stateFile)
      const newTab = await connect(server.port, { cookie, run: run.id, seat: 1 })
      assert.equal(newTab.snapshot.run.name, 'Safe')
      await action(server.port, newTab, { kind: 'deploy', type: -1 })
      await new Promise(resolve => setTimeout(resolve, 50))
      assert.equal(readFileSync(stateFile).equals(before), true, 'failed autosave leaves the file intact')
      newTab.close()
      await stopServer(server)
      server = null
      assert.equal(readFileSync(stateFile).equals(before), true)
    } finally {
      chmodSync(dir, 0o755)
    }

    const predecessor = predecessorState(savedRun(stateFile, run.id))
    const raw = JSON.stringify(predecessor) + '\n'
    writeFileSync(stateFile, raw)
    chmodSync(dir, 0o555)
    try {
      await expectStartupRejected(stateFile, /EACCES|permission denied|Could not|backup/i, {
        BRAMBLEWATCH_PARTY_MAP: '1',
      })
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(predecessorBackup(stateFile)), false)
      assert.equal(readdirSync(dir).some(name => name.endsWith('.tmp') || name.endsWith('.bak')), false)
    } finally {
      chmodSync(dir, 0o755)
    }
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects structurally invalid saved runs without overwriting state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    await action(server.port, tab, { kind: 'deploy', type: -1 })
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    const saved = state.runs.find(item => item.id === run.id)
    saved.game.party = [null]
    saved.game.towers = [null]
    const raw = JSON.stringify(state, null, 2)
    writeFileSync(stateFile, raw)
    await expectStartupRejected(stateFile, /Saved run 1 .*invalid/)
    assert.equal(readFileSync(stateFile, 'utf8'), raw)
    assert.equal(existsSync(predecessorBackup(stateFile)), false)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects corrupt saved files without overwriting them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  try {
    writeFileSync(stateFile, '{broken')
    await expectStartupRejected(stateFile, /corrupt: invalid JSON/)
    assert.equal(readFileSync(stateFile, 'utf8'), '{broken')
    assert.equal(existsSync(predecessorBackup(stateFile)), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps Timberwatch riflemen across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '10000', BRAMBLEWATCH_RELEASE_MS: '10000' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'mode', mode: 'camp' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: 'ranger' }), 204)
    assert.equal(await action(server.port, tab, {
      kind: 'campInput',
      input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false },
    }), 204)
    await stopServer(server)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.equal(tab.snapshot.mode, 'camp')
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === 'ranger'))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign map survives restart without a board, retains difficulty and party identity and accepts chat', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    const { cookie } = await login(server.port)
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Evening map', player: 'Alice' },
    })
    assert.equal(created.status, 201, created.text)
    const run = created.data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    await waitFor(() => a.snapshot.party.members.length === 2)
    assert.equal(await action(server.port, b, { kind: 'setPreference', preference: 'hero:rowan' }), 204)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.party.members.length === 3)
    assert.equal(await action(server.port, a, { kind: 'transferLeader', target: 2 }), 204)
    await waitFor(() => a.snapshot.party.leader === 2)
    assert.equal((await api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'chat', player: 'Alice', text: 'Bis morgen', run: run.id },
    })).status, 204)
    await waitFor(() => readState(stateFile).messages.some(message => message.text === 'Bis morgen'))
    a.close()
    b.close()
    await stopServer(server)
    const saved = savedRun(stateFile, run.id)
    assert.equal(saved.kind, 'campaign')
    assert.equal(saved.stage, 'map')
    assert.equal(saved.game, null)
    assert.equal(saved.checkpoint, null)
    assert.equal(saved.party.difficulty, 'easy')
    assert.equal(saved.party.leader, 2)
    assert.deepEqual(saved.party.members.map(member => [member.seat, member.bot, member.name, member.rolePreference]), [
      [1, false, 'Alice', null],
      [2, false, 'Bob', 'hero:rowan'],
      [3, true, '', null],
    ])
    for (const member of saved.party.members) assert.match(member.color, /^#[0-9a-f]{6}$/)
    assert.equal(Object.hasOwn(saved, 'sessions'), false)
    assert.equal(Object.hasOwn(saved, 'connectedSince'), false)
    assert.equal(Object.hasOwn(saved, 'leaderTimer'), false)
    assert.equal(Object.hasOwn(saved.party.members[0], 'online'), false)
    const raw = readFileSync(stateFile)

    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '0' })
    assert.deepEqual(await listRuns(server.port, cookie), [])
    assert.equal((await api(server.port, cookie, '/events?run=' + run.id)).status, 404)
    await stopServer(server)

    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    assert.equal(readFileSync(stateFile).equals(raw), true, 'campaign map loads without rewriting')
    const listed = (await listRuns(server.port, cookie)).find(item => item.id === run.id)
    assert.equal(listed.stage, 'map')
    assert.equal(listed.difficulty, 'easy')
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    assert.equal(a.snapshot.stage, 'map')
    assert.equal(a.snapshot.width, undefined)
    assert.equal(a.snapshot.party.difficulty, 'easy')
    assert.deepEqual(a.snapshot.party.members.map(member => [member.seat, member.name, member.bot, member.rolePreference]), [
      [1, 'Alice', false, null],
      [2, 'Bob', false, 'hero:rowan'],
      [3, 'AI 3', true, null],
    ])
    const played = savedRun(stateFile, run.id).playedMs
    await new Promise(resolve => setTimeout(resolve, 180))
    const idle = savedRun(stateFile, run.id)
    assert.equal(idle.game, null)
    assert.equal(idle.playedMs, played)
    assert.equal(idle.party.leader, 1)
    const history = await readHistory(server.port, cookie)
    assert.ok(history.some(message => message.kind === 'chat' && message.text === 'Bis morgen'))
    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Bob' })
    await waitFor(() => b.snapshot.party.leader === 1 && b.snapshot.party.members.length === 3)
    assert.equal(b.snapshot.party.members.find(member => member.seat === 3).bot, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign suspends A, plays and wins B, survives restart and resumes A with fixed parked ticks', async () => {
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
      method: 'POST', body: { mode: 'campaign', dev: true, difficulty: 'easy', name: 'Parked', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'start', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.tick > 2)
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    await waitFor(() => a.snapshot.paused === true)
    assert.equal(await action(server.port, a, { kind: 'move', i: START + 6 }), 204)
    await waitFor(() => !!savedRun(stateFile, run.id).game.party[0]?.destination)
    const uninterrupted = fresh()
    assert.ok(restoreState(uninterrupted, savedRun(stateFile, run.id)))
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const parkedSnapshot = structuredClone(savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'].game)
    const parkedTicks = parkedSnapshot.tick
    assert.equal(parkedSnapshot.seed, 42)
    assert.ok(parkedSnapshot.party[0]?.destination)

    // Fixture unlock for the parked-Worlds persistence check; the real Ravine
    // victory unlock is covered by the slice loop test.
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = state.runs.find(item => item.id === run.id)
      saved.party.campaign.records['ravine:standard:easy'] = {
        destination: 'ravine', variant: 'standard', difficulty: 'easy', wins: 1,
        firstWinAt: 1000, lastWinAt: 1000,
      }
    })
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass', seed: 7, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = state.runs.find(item => item.id === run.id)
      saved.game.phase = 'plan'
      saved.game.wave = 4
      saved.game.hp = 5
      saved.game.cleared = true
    })
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    assert.equal(savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'].counters.ticks, parkedTicks)
    assert.equal(await action(server.port, a, { kind: 'mapReturn', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    let saved = savedRun(stateFile, run.id)
    assert.equal(saved.party.campaign.attempts['ravine:standard'].counters.ticks, parkedTicks)
    assert.equal(saved.party.campaign.records['mosswood-pass:standard:easy'].wins, 1)
    assert.equal(saved.party.campaign.attempts['mosswood-pass:standard'], undefined)

    a.close()
    await stopServer(server)
    server = await startServer(stateFile, { BRAMBLEWATCH_PARTY_MAP: '1' })
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    saved = savedRun(stateFile, run.id)
    assert.equal(saved.party.campaign.attempts['ravine:standard'].counters.ticks, parkedTicks)
    assert.equal(saved.party.campaign.records['mosswood-pass:standard:easy'].wins, 1)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').record.wins, 1)
    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    await waitFor(() => savedRun(stateFile, run.id).game?.seed === 42)
    await waitFor(() => a.snapshot.paused === true || a.snapshot.tick >= parkedTicks)
    const resumed = savedRun(stateFile, run.id).game
    for (const key of ['seed', 'difficulty', 'phase', 'wave', 'gold', 'hp', 'towers', 'party', 'next'])
      assert.deepEqual(resumed[key], parkedSnapshot[key], key)
    const continued = fresh()
    assert.ok(restoreState(continued, savedRun(stateFile, run.id)))
    for (const board of [uninterrupted, continued]) {
      board.paused = false
      for (let tick = 0; tick < 100; tick++) step(board)
    }
    assert.ok(continued.tick > parkedTicks)
    assert.deepEqual(snapshotState(continued).game, snapshotState(uninterrupted).game)
    assert.equal(savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'], undefined)

    a.close()
    await stopServer(server)
    edit(state => {
      state.runs.find(item => item.id === run.id).party.campaign.attempts['mosswood-pass:standard'] = {
        version: 1, id: 'bad', destination: 'mosswood-pass', variant: 'standard', mode: 'endless',
        seed: 1, difficulty: 'easy', status: 'suspended', outcome: null,
        objectives: [], counters: {}, committed: false,
        game: { mode: 'endless', area: 'forest', party: [null] }, checkpoint: null,
      }
    })
    const raw = readFileSync(stateFile)
    await expectStartupRejected(stateFile, /corrupt parked attempt mosswood-pass:standard/)
    assert.equal(readFileSync(stateFile).equals(raw), true, 'corrupt parked attempt is never overwritten')
    server = null
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
