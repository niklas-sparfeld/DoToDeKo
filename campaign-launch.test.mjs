import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  action, api, connect, expectStartupRejected, login, readState, startServer, stopServer, waitFor,
} from './tests/server.mjs'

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

test('current state rejects unsupported versions, malformed boards and compatibility attempts unchanged', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-reject-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  const backupFile = stateFile + '.v4.bak'
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', name: 'Reject', player: 'Alice' },
    })
    assert.equal(created.status, 201, created.text)
    tab = await connect(server.port, { cookie, run: created.data.id, name: 'Alice' })
    assert.equal(await action(server.port, tab, { kind: 'launch', destination: 'ravine', seed: 3 }), 204)
    await waitFor(() => tab.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, tab, { kind: 'ready' }), 204)
    await waitFor(() => tab.snapshot.stage === 'active')
    tab.close()
    tab = null
    await stopServer(server)
    server = null

    const original = readState(stateFile)
    assert.equal(original.version, 5)
    const cases = [
      ['older format', JSON.stringify({ version: 4, runs: original.runs, messages: [] }), /unsupported format version 4/],
      ['older minimal', JSON.stringify({ version: 2, runs: [], messages: [] }), /unsupported format version 2/],
      ['future format', JSON.stringify({ version: 6, runs: [], messages: [] }), /future format version 6/],
      ['missing version', JSON.stringify({ runs: [], messages: [] }), /missing format version/],
      ['missing runs', JSON.stringify({ version: 5, messages: [] }), /no runs list/],
      ['non-campaign run', JSON.stringify({
        version: 5, runs: [{ id: 'legacy', kind: 'journey' }], messages: [],
      }), /not a campaign run/],
    ]
    for (const [, raw, pattern] of cases) {
      writeFileSync(stateFile, raw)
      await expectStartupRejected(stateFile, pattern)
      assert.equal(readFileSync(stateFile, 'utf8'), raw)
      assert.equal(existsSync(backupFile), false)
      assert.equal(readdirSync(dir).some(name => name.endsWith('.tmp')), false)
    }

    const mutations = [
      ['missing serial', state => { delete state.runs[0].serial }, /incomplete run metadata/],
      ['missing campaign', state => { delete state.runs[0].party.campaign }, /invalid party record/],
      ['missing attempts', state => { delete state.runs[0].party.campaign.attempts }, /invalid campaign attempts/i],
      ['invalid chat history', state => { state.messages.unshift(null) }, /invalid message/],
      ['missing checkpoint', state => { delete state.runs[0].checkpoint }, /no checkpoint/],
      ['wrong mode', state => { state.runs[0].attempt.mode = 'maul' }, /attempt mode/],
      ['wrong seed', state => { state.runs[0].attempt.seed++ }, /does not match destination/],
      ['wrong stage', state => { state.runs[0].checkpoint.frontier++ }, /does not match destination/],
      ['corrupt board', state => { state.runs[0].game.party = [null] }, /Saved run 1 .*invalid/],
      ['corrupt checkpoint', state => { state.runs[0].checkpoint.party = [null] }, /Saved run 1 .*invalid/],
      ['compatibility attempt', state => {
        state.runs[0].attempt.compatibility = 'legacy'
      }, /compatibility/i],
      ['mixed valid and invalid runs', state => {
        state.runs.push({
          ...structuredClone(state.runs[0]),
          id: 'broken-second',
          game: { ...structuredClone(state.runs[0].game), party: [null] },
        })
      }, /Saved run 2 \(broken-second\).*invalid/],
    ]
    for (const [label, mutate, pattern] of mutations) {
      const candidate = structuredClone(original)
      mutate(candidate)
      const raw = JSON.stringify(candidate, null, 2) + '\n'
      writeFileSync(stateFile, raw)
      await expectStartupRejected(stateFile, pattern)
      assert.equal(readFileSync(stateFile, 'utf8'), raw, label + ' preserves bytes')
      assert.equal(existsSync(backupFile), false, label + ' creates no migration backup')
      assert.equal(readdirSync(dir).some(name => name.endsWith('.tmp')), false, label + ' creates no temp file')
    }
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
