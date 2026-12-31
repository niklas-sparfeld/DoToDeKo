import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { START } from './public/game.js'
import { rules } from './public/config.js'
import { copyProject, startLegacyServer, stopServer, login, createRun, listRuns, connect, action, readState, savedRun, waitFor } from './tests/server.mjs'

test('server restores runs saved under any earlier catalog', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startLegacyServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'endless', undefined, 'forest')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'build', i: START + 25 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).catalog = 'catalog-from-an-older-version'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startLegacyServer(stateFile)
    assert.equal((await listRuns(server.port, cookie)).length, 1)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === -1))
    assert.equal(tab.snapshot.towers.length, 1)
    assert.equal(tab.snapshot.towers[0].i, START + 25)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('replay restores the checkpoint and shares the edited catalog with new connections across runs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  copyProject(dir)
  const stateFile = join(dir, 'world.json')
  let server, tab, freshTab, otherTab
  try {
    server = await startLegacyServer(stateFile, {}, dir)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    const saved = state.runs.find(item => item.id === run.id)
    const seed = saved.game.seed
    saved.game.phase = 'lost'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startLegacyServer(stateFile, {}, dir)
    tab = await connect(server.port, { cookie, run: run.id })
    const other = await createRun(server.port, cookie, 'endless', undefined, 'forest')
    const wavePath = join(dir, 'config', 'wave.json')
    const wave = JSON.parse(readFileSync(wavePath, 'utf8'))
    wave.gold = tab.catalog.wave.gold + 1
    writeFileSync(wavePath, JSON.stringify(wave))
    assert.equal(await action(server.port, tab, { kind: 'reset' }), 204)
    await waitFor(() => tab.catalog.wave.gold === wave.gold, 'Replay did not update the connected player')
    otherTab = await connect(server.port, { cookie, run: other.id })
    assert.equal(otherTab.catalog.wave.gold, wave.gold)
    freshTab = await connect(server.port, { cookie, run: run.id })
    assert.equal(freshTab.catalog.wave.gold, wave.gold)
    const hash = createHash('sha256').update(JSON.stringify(freshTab.catalog)).digest('hex')
    assert.notEqual(hash, saved.catalog)
    assert.equal(savedRun(stateFile, run.id).catalog, hash)
    assert.equal(freshTab.snapshot.phase, 'plan')
    assert.equal(freshTab.snapshot.frontier, 1)
    assert.equal(freshTab.snapshot.seed, seed)
  } finally {
    tab?.close()
    freshTab?.close()
    otherTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps previous rules when replay rejects an edited catalog', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  copyProject(dir)
  const stateFile = join(dir, 'world.json')
  let server, tab, freshTab
  try {
    server = await startLegacyServer(stateFile, {}, dir)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'journey')
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: -1 }), 204)
    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).game.phase = 'lost'
    writeFileSync(stateFile, JSON.stringify(state))

    server = await startLegacyServer(stateFile, {}, dir)
    tab = await connect(server.port, { cookie, run: run.id })
    writeFileSync(join(dir, 'config', 'wave.json'), '{broken')
    assert.equal(await action(server.port, tab, { kind: 'reset' }), 204)
    freshTab = await connect(server.port, { cookie, run: run.id })
    assert.equal(freshTab.catalog.wave.gold, 80)
    assert.equal(freshTab.snapshot.phase, 'plan')
    assert.equal(freshTab.snapshot.frontier, 1)
  } finally {
    tab?.close()
    freshTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
