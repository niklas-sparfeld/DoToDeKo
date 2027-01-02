import { seedCampaignRoute } from './tests/campaign.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { newGatheringStormState } from './public/gathering-storm.js'
import { START, W } from './public/game.js'
import { heroStats } from './public/config.js'
import { x, y } from './public/world.js'
import { startServer, stopServer, login, api, seedMap, createRun, listRuns, connect, action, beginRun, readState, savedRun, waitFor } from './tests/server.mjs'

test('server creates runs at the selected difficulty and rejects unknown levels', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const list = await api(server.port, cookie, '/runs')
    assert.equal(list.status, 200)
    assert.deepEqual(Object.keys(list.data.difficulties), ['easy', 'normal', 'hard', 'brutal', 'nightmare'])
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy' },
    })
    assert.equal(created.status, 201, created.text)
    assert.equal(created.data.difficulty, 'easy')
    const bad = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'impossible' },
    })
    assert.equal(bad.status, 400)
    for (const body of [{ mode: 'journey' }, { mode: 'campaign', world: 'old-foundry' }]) {
      assert.equal((await api(server.port, cookie, '/runs', { method: 'POST', body })).status, 400)
    }
  } finally {
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server batches player commands even when simulation ticks are paused', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    a = await connect(server.port, { cookie, run: run.id })
    b = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, [a, b])
    const savedGame = () => savedRun(stateFile, run.id).game
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    assert.equal(savedGame().paused, true)
    const move = tab => action(server.port, tab, { kind: 'move', i: START + 10 })
    assert.deepEqual(await Promise.all([move(a), move(b)]), [204, 204])
    assert.ok(savedGame().party.every(h => !h.destination))
    await waitFor(() => savedGame().party.every(h => h.destination))
    for (const tab of [a, b]) {
      await waitFor(() => tab.snapshot.party.every(h => h.destination))
    }
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server ignores stale sequenced controls but keeps unsequenced commands working', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, moveTab
  try {
    const run = seedMap(stateFile)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    tab = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab, 'timberwatch')
    const input = { pitch: 0, forward: 0, right: 0, fire: false, reload: false, jump: false, crouch: false, slow: false }
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: 1 }, seq: 2 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: -1 }, seq: 1 }), 204)
    await waitFor(() => tab.snapshot.party.find(p => p.player === 1)?.yaw === 1)
    assert.equal(await action(server.port, tab, { kind: 'campInput', input: { ...input, yaw: 0.5 } }), 204)
    await waitFor(() => tab.snapshot.party.find(p => p.player === 1)?.yaw === 0.5)

    const moveRun = await createRun(server.port, cookie)
    moveTab = await connect(server.port, { cookie, run: moveRun.id })
    await beginRun(server.port, moveTab)
    const first = START + 10, second = START + 14
    assert.equal(await action(server.port, moveTab, { kind: 'move', i: first, seq: 2 }), 204)
    const width = moveTab.snapshot.width
    await waitFor(() => moveTab.snapshot.party.find(p => p.player === 1)?.destination)
    assert.deepEqual(moveTab.snapshot.party.find(p => p.player === 1).destination, [x(first, width), y(first, width)])
    assert.equal(await action(server.port, moveTab, { kind: 'move', i: second, seq: 1 }), 204)
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.deepEqual(moveTab.snapshot.party.find(p => p.player === 1).destination, [x(first, width), y(first, width)])
  } finally {
    tab?.close()
    moveTab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server lists players with names, roles and presence in run rosters', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    const run = seedMap(stateFile, 'Roster')
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    assert.deepEqual((await listRuns(server.port, cookie))[0].roster, [])
    tabA = await connect(server.port, { cookie, run: run.id, name: '  Alice   Smith  ', skin: 'santa' })
    assert.equal(tabA.snapshot.run.roster[0].skin, 'santa')
    assert.equal(await action(server.port, tabA, { kind: 'skin', skin: 'frost' }), 204)
    tabB = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    let roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.deepEqual(roster.map(p => [p.seat, p.name, p.online, p.role, p.deployed, p.kind]), [
      [1, 'Alice Smith', true, 'Watching', false, null],
      [2, 'Bob', true, 'Watching', false, null],
    ])
    await beginRun(server.port, [tabA, tabB], 'endless', 'sunken-road')
    assert.equal(await action(server.port, tabB, { kind: 'redeploy' }), 204)
    assert.equal(await action(server.port, tabB, { kind: 'deploy', type: 0 }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.deepEqual(roster.map(p => [p.seat, p.name, p.online, p.role, p.level, p.deployed, p.kind]), [
      [1, 'Alice Smith', true, 'Builder', null, true, 'crew'],
      [2, 'Bob', true, 'Rowan', 1, true, 'warden'],
    ])
    assert.equal(roster[0].skin, 'frost')
    assert.equal(roster[1].color, tabB.snapshot.run.roster[1].color)
    assert.equal(roster[0].world, 4)
    assert.equal(roster[0].dead, false)
    assert.equal(roster[0].respawn, 0)
    assert.deepEqual(roster[0].slots, { used: 0, cap: 1 })
    assert.equal(roster[0].inventory, null)
    assert.deepEqual(roster[1].slots, { used: 0, cap: 1 })
    assert.deepEqual(roster[1].inventory, [1, null, null, null])
    assert.deepEqual(roster[0].stats, { minionKills: 0, heroKills: 0, towerMinionKills: 0, towerHeroKills: 0 })
    assert.equal(await action(server.port, tabA, { kind: 'redeploy' }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.equal(roster[0].dead, true)
    assert.equal(roster[0].respawn, 0)
    assert.equal(await action(server.port, tabA, { kind: 'deploy', type: -1 }), 204)
    roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
    assert.equal(roster[0].dead, false)
    tabB.close()
    let away
    for (let n = 0; n < 100; n++) {
      roster = (await listRuns(server.port, cookie)).find(r => r.id === run.id).roster
      away = roster.find(p => p.seat === 2)
      if (away && !away.online) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(away.name, 'Bob')
    assert.equal(away.online, false)
    assert.equal(away.role, 'Rowan')
    await stopServer(server)
    tabA.close()
    server = await startServer(stateFile)
    const restored = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    const alice = restored.roster.find(p => p.seat === 1)
    assert.equal(alice.name, 'Alice Smith')
    assert.equal(alice.online, false)
    assert.equal(alice.role, 'Builder')
    assert.equal(alice.skin, 'frost')
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server records who created a run and who last played it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabAlice, tabBob
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST',
      body: { mode: 'campaign', name: 'History', player: '  Alice   Smith  ' },
    })
    assert.equal(created.status, 201, created.text)
    assert.equal(created.data.createdBy, 'Alice Smith')
    assert.equal(created.data.lastPlayedBy, '')
    const run = created.data
    tabAlice = await connect(server.port, { cookie, run: run.id, name: 'Alice Smith' })
    await beginRun(server.port, tabAlice)
    tabBob = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    let info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.createdBy, 'Alice Smith')
    assert.equal(info.lastPlayedBy, 'Bob')
    assert.equal(await action(server.port, tabAlice, { kind: 'pause', paused: true }), 204)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.lastPlayedBy, 'Alice Smith')
    assert.equal(await action(server.port, tabBob, { kind: 'camera', x: 1, y: 1 }), 204)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.lastPlayedBy, 'Alice Smith')
    await stopServer(server)
    tabAlice.close()
    tabBob.close()
    server = await startServer(stateFile)
    info = (await listRuns(server.port, cookie)).find(r => r.id === run.id)
    assert.equal(info.createdBy, 'Alice Smith')
    assert.equal(info.lastPlayedBy, 'Alice Smith')
  } finally {
    tabAlice?.close()
    tabBob?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps runs independent and supports listing, renaming and deleting', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run1 = await createRun(server.port, cookie)
    const run2 = await createRun(server.port, cookie)
    const run3 = await createRun(server.port, cookie)
    assert.equal(run1.name, 'Kampagne')
    assert.equal(run3.name, 'Kampagne 3')
    assert.equal(run2.name, 'Kampagne 2')
    const listed = await listRuns(server.port, cookie)
    assert.equal(listed.length, 3)
    for (const run of listed) {
      assert.ok(run.id && run.name && run.mode)
      assert.ok(Number.isFinite(run.createdAt) && Number.isFinite(run.lastPlayedAt))
      assert.ok(Number.isFinite(run.playedMs))
      assert.equal(run.players, 0)
    }

    tabA = await connect(server.port, { cookie, run: run1.id })
    tabB = await connect(server.port, { cookie, run: run2.id })
    assert.equal(tabA.seat, 1)
    assert.equal(tabB.seat, 1)
    await beginRun(server.port, tabA)
    await beginRun(server.port, tabB)
    assert.equal(tabA.snapshot.mode, 'journey')
    assert.notEqual(tabA.snapshot.encounter.id, tabB.snapshot.encounter.id)
    const running = await listRuns(server.port, cookie)
    assert.equal(running.find(run => run.id === run1.id).players, 1)
    assert.equal(running.find(run => run.id === run2.id).players, 1)
    assert.equal(running.find(run => run.id === run3.id).players, 0)
    await waitFor(() => savedRun(stateFile, run2.id).game.party.some(p => p.player === 1))
    assert.equal(savedRun(stateFile, run1.id).game.towers.length, 0)

    const renamed = await api(server.port, cookie, '/runs/' + run2.id, {
      method: 'PATCH', body: { name: 'Night shift' },
    })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.data.name, 'Night shift')
    assert.equal(savedRun(stateFile, run2.id).name, 'Night shift')
    assert.equal((await api(server.port, cookie, '/runs/' + run2.id, {
      method: 'PATCH', body: { name: '   ' },
    })).status, 400)

    const deleted = await api(server.port, cookie, '/runs/' + run1.id, { method: 'DELETE' })
    assert.equal(deleted.status, 204)
    const gone = await new Promise(resolve => {
      const req = http.get({
        host: '127.0.0.1', port: server.port, path: '/events?run=' + run1.id,
        headers: { Cookie: cookie },
      }, res => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', () => resolve('error'))
    })
    assert.equal(gone, 404)
    assert.deepEqual((await listRuns(server.port, cookie)).map(run => run.id).sort(), [run2.id, run3.id].sort())
    assert.equal((await api(server.port, cookie, '/runs/' + run1.id, { method: 'DELETE' })).status, 404)
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server simulates a run only while at least one player is connected', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '60000', BRAMBLEWATCH_RELEASE_MS: '60000' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    const { cookie } = await login(server.port)
    const active = await createRun(server.port, cookie, 'Active')
    const idle = await createRun(server.port, cookie, 'Idle')
    tab = await connect(server.port, { cookie, run: active.id })
    await beginRun(server.port, tab)
    await waitFor(() => savedRun(stateFile, active.id).playedMs > 0)
    assert.ok(savedRun(stateFile, active.id).playedMs > 0)
    assert.equal(savedRun(stateFile, idle.id).game, null)
    assert.equal(savedRun(stateFile, idle.id).playedMs, 0)
    const activeInfo = (await listRuns(server.port, cookie)).find(run => run.id === active.id)
    assert.equal(activeInfo.players, 1)
    assert.ok(activeInfo.playedMs > 0)

    tab.close()
    await new Promise(resolve => setTimeout(resolve, 120))
    const stoppedPlayed = savedRun(stateFile, active.id).playedMs
    await new Promise(resolve => setTimeout(resolve, 220))
    assert.equal(savedRun(stateFile, active.id).playedMs, stoppedPlayed)
    tab = await connect(server.port, { cookie, run: active.id, seat: 1 })
    assert.equal(tab.snapshot.run.active, true)
    await waitFor(() => savedRun(stateFile, active.id).playedMs > stoppedPlayed)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('briefing requires every connected human and exposes AI slots', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'Ready room')
    assert.equal(run.active, false)
    assert.equal(run.players, 0)
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(a.snapshot.run.active, false)
    await waitFor(() => a.snapshot.run.roster.length === 2)
    assert.equal(await action(server.port, b, { kind: 'startRun' }), 409)
    assert.equal(await action(server.port, a, { kind: 'addBot', target: 1 }), 409)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.run.roster.some(p => p.seat === 3 && p.bot))
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine' }), 204)
    await waitFor(() => b.snapshot.stage === 'briefing' && a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', ready: true }), 204)
    await waitFor(() => b.snapshot.ready.includes(a.seat))
    assert.equal(b.snapshot.run.active, false)
    assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    await waitFor(() => b.snapshot.stage === 'active')
    assert.equal(b.snapshot.run.active, true)
    assert.equal(b.snapshot.run.started, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reconnecting party can hand an absent human seat to AI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'Continue room')
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Timon' })
    await beginRun(server.port, [a, b])
    a.close()
    b.close()
    await waitFor(() => savedRun(stateFile, run.id).game.seats.humans.length === 0)
    const stopped = (await listRuns(server.port, cookie)).find(item => item.id === run.id)
    assert.equal(stopped.players, 0)
    assert.equal(stopped.active, true)

    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(a.snapshot.run.active, true)
    assert.equal(a.snapshot.run.started, true)
    const waiting = a.snapshot.run.roster.find(p => p.seat === 2)
    assert.equal(waiting.name, 'Timon')
    assert.equal(waiting.online, false)
    assert.equal(waiting.waiting, true)
    assert.equal(waiting.role, 'Builder')
    assert.equal(await action(server.port, a, { kind: 'addBot', target: 2 }), 204)
    await waitFor(() => {
      const ai = a.snapshot.run.roster.find(p => p.seat === 2)
      return ai?.bot && ai.role === 'Builder' && ai.name === 'AI 2'
    })
    assert.equal(a.snapshot.run.roster.find(p => p.seat === 2).skin, '')
    assert.ok(!a.snapshot.run.roster.some(p => p.waiting))

    b = await connect(server.port, { cookie, run: run.id, seat: 2, name: 'Timon' })
    assert.notEqual(b.seat, 2)
    await waitFor(() => a.snapshot.run.roster.some(p => p.seat === b.seat && p.name === 'Timon' && p.online))
    assert.equal(a.snapshot.run.active, true)
    assert.equal(a.snapshot.run.roster.find(p => p.seat === 2)?.bot, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a live run survives deployment and resumes ticking when its tab reconnects', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'Resume room')
    assert.equal(run.stage, 'map')
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.snapshot.stage, 'map')
    await beginRun(server.port, tab)
    assert.equal(tab.snapshot.run.started, true)
    await stopServer(server)
    tab.close()
    assert.equal(savedRun(stateFile, run.id).started, true)
    const saved = savedRun(stateFile, run.id)
    server = await startServer(stateFile)
    const stale = await fetch('http://127.0.0.1:' + server.port + '/events?v=old&run=' + run.id + '&seat=1', {
      headers: { Cookie: cookie }, signal: AbortSignal.timeout(2000),
    })
    assert.match(await stale.text(), /event: reload/)
    const [idle] = await listRuns(server.port, cookie)
    assert.equal(idle.players, 0)
    assert.equal(idle.playedMs, saved.playedMs)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    assert.equal(tab.snapshot.run.active, true)
    assert.equal(tab.snapshot.run.started, true)
    assert.equal(tab.seat, 1)
    const played = tab.snapshot.run.playedMs
    await waitFor(() => tab.snapshot.run.playedMs > played)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps a seat and character across a page reload', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.seat, 1)
    await beginRun(server.port, tab)
    await waitFor(() => savedRun(stateFile, run.id).game.party.some(p => p.player === 1 && p.type === -1))

    tab.close()
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1 && p.type === -1))
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 21 }), 204)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server retreats an idle character before freeing it after the grace periods', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, keeper
  const savedHero = (runId) => savedRun(stateFile, runId).game.party.find(p => p.player === 1)
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '1000' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    keeper = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, [tab, keeper])
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
    tab.close()
    await waitFor(() => savedHero(run.id)?.destination)
    await waitFor(() => savedHero(run.id) && !savedHero(run.id).destination)
    const retreated = savedHero(run.id)
    assert.equal(retreated.hp, heroStats(retreated).hp)
    assert.deepEqual(retreated.orders, [])
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))

    tab.close()
    await waitFor(() => !savedHero(run.id))
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    keeper?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server frees building slots after combat sales across disconnects and restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, keeper
  const idleEnv = { BRAMBLEWATCH_RETREAT_MS: '50', BRAMBLEWATCH_RELEASE_MS: '100' }
  try {
    server = await startServer(stateFile, idleEnv)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab)
    const pad = START + 12
    assert.equal(await action(server.port, tab, { kind: 'build', i: pad }), 204)
    await waitFor(() => tab.snapshot.towers.length === 1)

    await stopServer(server)
    tab.close()
    const state = readState(stateFile)
    state.runs.find(item => item.id === run.id).game.phase = 'play'
    state.runs.find(item => item.id === run.id).game.countdown = 0
    writeFileSync(stateFile, JSON.stringify(state))
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    keeper = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.seat, 1)
    assert.equal(await action(server.port, tab, { kind: 'sell', i: pad }), 204)
    await waitFor(() => savedRun(stateFile, run.id).game.towers.length === 0)

    tab.close()
    await waitFor(() => !savedRun(stateFile, run.id).game.party.some(p => p.player === 1))
    await stopServer(server)
    keeper.close()
    server = await startServer(stateFile, idleEnv)
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.seat, 1)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))
    assert.equal(await action(server.port, tab, { kind: 'build', i: pad }), 204)
    await waitFor(() => savedRun(stateFile, run.id).game.towers.length === 1)
    const afterRestart = savedRun(stateFile, run.id).game
    assert.equal(afterRestart.towers.length, 1)
    assert.equal(afterRestart.towers[0].owner, 1)
  } finally {
    tab?.close()
    keeper?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server restores absent characters and starts their grace period on reconnect', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const env = { BRAMBLEWATCH_RETREAT_MS: '100', BRAMBLEWATCH_RELEASE_MS: '300' }
  let server, tab
  try {
    server = await startServer(stateFile, env)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    const savedParty = () => savedRun(stateFile, run.id).game.party.find(p => p.player === 1)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Timon' })
    await beginRun(server.port, tab)
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
    await stopServer(server)
    assert.ok(savedParty()?.destination)
    tab.close()
    server = await startServer(stateFile, env)
    tab = await connect(server.port, { cookie, run: run.id })
    assert.equal(tab.seat, 2)
    assert.equal(tab.snapshot.run.active, true)
    const waiting = tab.snapshot.run.roster.find(p => p.seat === 1)
    assert.equal(waiting.name, 'Timon')
    assert.equal(waiting.online, false)
    assert.equal(waiting.waiting, true)
    assert.equal(waiting.role, 'Builder')
    assert.equal(waiting.deployed, true)
    await waitFor(() => !savedParty())
    tab.close()
    tab = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.equal(tab.snapshot.run.active, true)
    assert.ok(tab.snapshot.party.some(p => p.player === 1))
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server mirrors connected humans and AI companions into world scaling', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const file = join(dir, 'world.json')
  const tabs = []
  let server
  try {
    server = await startServer(file)
    const { cookie } = await login(server.port)
    const run = (await createRun(server.port, cookie)).id
    for (let seat = 0; seat < 3; seat++) tabs.push(await connect(server.port, { cookie, run }))
    await beginRun(server.port, tabs)
    const [a] = tabs
    await action(server.port, a, { kind: 'addBot' })
    await waitFor(() => a.snapshot.seats?.humans?.length === 3 &&
      a.snapshot.seats?.bots?.length === 1 && a.snapshot.party.length === 4)
    await action(server.port, a, { kind: 'start' })
    await waitFor(() => a.snapshot.worldScaling?.world === 1)
    assert.deepEqual(a.snapshot.worldScaling, { world: 1, kind: 'builder', humans: 3, bots: 1 })
  } finally {
    for (const tab of tabs) tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('companions fill gaps, swap by consent, persist and cannot be claimed by reconnecting tabs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const file = join(dir, 'world.json')
  let server, a, b
  try {
    const { id: run } = seedMap(file)
    server = await startServer(file)
    const { cookie } = await login(server.port)
    a = await connect(server.port, { cookie, run })
    b = await connect(server.port, { cookie, run })
    const send = async (tab, kind, data = {}, status = 204) =>
      assert.equal(await action(server.port, tab, { kind, ...data }), status, kind)
    const role = seat => a.snapshot.party.find(p => p.player === seat)?.type
    await beginRun(server.port, [a, b], 'endless', 'sunken-road')
    await send(a, 'pause', { paused: true })
    await send(a, 'addBot')
    await send(a, 'addBot')
    await waitFor(() => role(3) === 0 && role(4) === 1)
    const gold = a.snapshot.gold
    const i = START + 22 + 2 * W
    await send(a, 'build', { i })
    await waitFor(() => b.snapshot.towers.length === 1 && b.snapshot.gold === a.snapshot.gold)
    assert.ok(b.snapshot.gold < gold)
    await send(b, 'upgrade', { i })
    await waitFor(() => b.snapshot.towers[0]?.level === 1)
    await send(a, 'sell', { i })
    await waitFor(() => b.snapshot.towers.length === 0)
    await send(b, 'build', { i })
    await waitFor(() => a.snapshot.towers.length === 1 && b.snapshot.gold === a.snapshot.gold)
    await send(a, 'swapRole', { target: 3, type: 0 })
    await waitFor(() => role(1) === 0)
    await send(b, 'swapRole', { target: 1, type: 0 })
    await waitFor(() => a.snapshot.run.roster[0].swapFrom === 2)
    assert.equal(role(2), -1)
    await send(b, 'answerSwap', { target: 1, accept: true }, 409)
    await send(a, 'answerSwap', { target: 2, accept: false })
    await send(a, 'answerSwap', { target: 2, accept: true }, 409)
    await send(b, 'swapRole', { target: 1, type: 0 })
    await send(a, 'answerSwap', { target: 2, accept: true })
    await waitFor(() => role(1) === -1 && role(2) === 0)
    assert.equal(a.snapshot.towers[0].owner, 1)
    await send(a, 'removeBot', { target: 2 }, 409)
    await send(a, 'removeBot', { target: 4 })
    await send(a, 'redeploy')
    await send(a, 'deploy', { type: 1 })
    await waitFor(() => role(3) === -1 && role(4) === undefined)
    await send(a, 'start')
    await send(b, 'pause', { paused: false })
    await waitFor(() => a.snapshot.tick > 0)
    await stopServer(server)
    a.close()
    b.close()
    server = await startServer(file)
    a = await connect(server.port, { cookie, run, seat: 1 })
    b = await connect(server.port, { cookie, run, seat: 3 })
    assert.notEqual(b.seat, 3)
    assert.equal(a.snapshot.run.roster.find(p => p.seat === 3)?.bot, true)
    await send(b, 'removeBot', { target: 3 })
    await waitFor(() => role(3) === undefined)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a returning browser reclaims its named seat without duplicating it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, second
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.seat, 1)
    tab.close()
    let roster
    for (let n = 0; n < 100; n++) {
      roster = (await listRuns(server.port, cookie)).find(item => item.id === run.id).roster
      if (roster.find(player => player.seat === 1)?.online === false) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(roster.find(player => player.seat === 1)?.online, false)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(tab.seat, 1)
    roster = (await listRuns(server.port, cookie)).find(item => item.id === run.id).roster
    assert.deepEqual(roster.filter(player => player.name === 'Alice').map(player => [player.seat, player.online]), [
      [1, true],
    ])
    second = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(second.seat, 2)
  } finally {
    tab?.close()
    second?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a reconnecting tab reclaims its remembered seat from a lingering stream', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, oldTab, tab
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_HEARTBEAT_MS: '0' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    oldTab = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await beginRun(server.port, oldTab)
    tab = await connect(server.port, { cookie, run: run.id, seat: oldTab.seat, name: 'Alice' })
    assert.equal(tab.seat, oldTab.seat)
    assert.equal(tab.snapshot.run.active, true)
    assert.ok(tab.snapshot.party.some(p => p.player === tab.seat && p.type === -1))
    const info = (await listRuns(server.port, cookie)).find(item => item.id === run.id)
    assert.equal(info.players, 1)
    assert.equal(await action(server.port, tab, { kind: 'move', i: START + 6 }), 204)
  } finally {
    oldTab?.close()
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server keeps the Gathering Storm schedule server-side and accepts active round readiness', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab, reconnect
  try {
    const run = seedMap(stateFile)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    tab = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab, 'gathering-storm')
    assert.equal(tab.snapshot.branch, 'gathering-storm')
    assert.equal(tab.snapshot.gatheringStorm.phase, 'plan')
    assert.equal(tab.snapshot.gatheringStorm.army.length, 1)
    assert.equal('secret' in tab.snapshot.gatheringStorm, false)
    assert.equal('schedule' in tab.snapshot.gatheringStorm, false)
    assert.equal(JSON.stringify(tab.snapshot.gatheringStorm).includes('"secret"'), false)
    await waitFor(() => tab.snapshot.party.some(p => p.player === tab.seat && p.type === -1))
    const rounds = tab.snapshot.gatheringStorm.tuning.rounds
    assert.ok(rounds.every(round => !round.groups && !round.name && !round.id))
    assert.ok(rounds.at(-1).final)
    await waitFor(() => savedRun(stateFile, run.id).game?.gatheringStorm)
    const secret = savedRun(stateFile, run.id).game.gatheringStorm.secret
    assert.notEqual(secret.seed, newGatheringStormState(tab.snapshot).secret.seed)
    assert.deepEqual(secret, newGatheringStormState(tab.snapshot, { reinforcementSeed: secret.seed }).secret)
    const before = tab.snapshot.gatheringStorm.army.length
    assert.equal(await action(server.port, tab, { kind: 'ready' }), 204)
    await waitFor(() => tab.snapshot.gatheringStorm.phase === 'reveal')
    assert.ok(tab.snapshot.gatheringStorm.army.length > before)
    assert.equal('secret' in tab.snapshot.gatheringStorm, false)
    assert.equal('schedule' in tab.snapshot.gatheringStorm, false)
    reconnect = await connect(server.port, { cookie, run: run.id })
    assert.equal('secret' in reconnect.snapshot.gatheringStorm, false)
    assert.equal('schedule' in reconnect.snapshot.gatheringStorm, false)
    const storm = reconnect.snapshot.gatheringStorm
    assert.deepEqual(storm.army, tab.snapshot.gatheringStorm.army)
    assert.deepEqual(storm.army.slice(before), secret.schedule[0].groups)
    assert.equal(storm.tuning.rounds[0].name, secret.schedule[0].name)
    assert.ok(storm.tuning.rounds.slice(1).every(round => !round.groups && !round.name && !round.id))
    assert.equal(await action(server.port, tab, { kind: 'build', i: 0, type: 0 }), 409)
  } finally {
    tab?.close()
    reconnect?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server rejects returnCamp and keeps the active forest instead of teleporting', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  let server, tab
  try {
    const run = seedMap(join(dir, 'world.json'))
    server = await startServer(join(dir, 'world.json'))
    const { port } = server
    const { cookie } = await login(port)
    tab = await connect(port, { cookie, run: run.id })
    await beginRun(port, tab, 'gathering-storm')
    const army = structuredClone(tab.snapshot.gatheringStorm.army)
    assert.equal(await action(port, tab, { kind: 'returnCamp' }), 409)
    assert.equal(tab.snapshot.branch, 'gathering-storm')
    assert.equal(tab.snapshot.area, 'forest')
    assert.deepEqual(tab.snapshot.gatheringStorm.army, army)
    assert.equal(tab.snapshot.gatheringStorm.secret, undefined)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Maul War teammates share orders without taking over the captain on join or reconnect', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  let server, a, b, c
  try {
    const run = seedMap(join(dir, 'world.json'))
    server = await startServer(join(dir, 'world.json'))
    const { cookie } = await login(server.port)
    const joinRoom = seat => connect(server.port, { cookie, run: run.id, seat })
    a = await joinRoom()
    b = await joinRoom()
    await beginRun(server.port, [a, b], 'maul')
    const captain = a.snapshot.maul.sides[1].seat
    assert.notEqual(b.seat, captain)
    assert.equal(await action(server.port, b, { kind: 'send', orderId: 'patrol' }), 204)
    await waitFor(() => a.snapshot.maul.sides[0].orders[0]?.issuer === b.seat)
    assert.equal(await action(server.port, a, { kind: 'send', action: 'clear', __maulCaptain: true }), 204)
    c = await joinRoom(captain)
    assert.notEqual(c.seat, captain)
    await waitFor(() => a.snapshot.party.some(h => h.player === c.seat))
    for (const tab of [a, b, c]) {
      assert.equal(tab.snapshot.maul.captain.enabled, true)
      assert.equal('rival' in tab.snapshot.maul, false)
      assert.equal('commandGroups' in tab.snapshot, false)
      assert.ok(tab.snapshot.party.every(h => !('commandGroup' in h) && !('orderIndex' in h)))
      assert.deepEqual(tab.snapshot.party.find(h => h.side === 1).orders, [])
      for (const team of tab.snapshot.maul.sides) assert.equal(Object.hasOwn(team, 'gold'), false)
      assert.deepEqual(tab.snapshot.maul.sides[1].orders, [])
      assert.equal(tab.snapshot.maul.sides[0].orders[0].issuer, b.seat)
    }
  } finally {
    a?.close()
    b?.close()
    c?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('launching Maul War keeps both human seats', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  let server, a, b
  try {
    const run = seedMap(join(dir, 'world.json'))
    server = await startServer(join(dir, 'world.json'))
    const { cookie } = await login(server.port)
    a = await connect(server.port, { cookie, run: run.id })
    b = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, [a, b], 'maul')
    await waitFor(() => b.snapshot.maul && b.snapshot.party.some(h => h.player === b.seat))
    const { captain, sides } = b.snapshot.maul
    assert.equal(captain.enabled, true)
    assert.notEqual(sides[1].seat, b.seat)
    assert.equal(sides[1].seat, b.snapshot.party.find(h => h.side === 1).player)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign map records party identity, leader and companions without a board', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b, carol
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const cutover = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy' },
    })
    assert.equal(cutover.status, 201, cutover.text)
    assert.equal(cutover.data.mode, 'campaign')
    assert.equal(cutover.data.stage, 'map')
    assert.equal((await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'constructor' },
    })).status, 400)
    const created = await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', player: 'Alice' },
    })
    assert.equal(created.status, 201, created.text)
    const run = created.data
    assert.equal(run.mode, 'campaign')
    assert.equal(run.stage, 'map')
    assert.equal(run.difficulty, 'easy')
    assert.equal(run.active, false)

    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(a.seat, 1)
    assert.equal(a.snapshot.stage, 'map')
    assert.equal(a.snapshot.width, undefined)
    assert.equal(a.snapshot.towers, undefined)
    assert.equal(a.snapshot.run.active, false)
    assert.deepEqual(a.snapshot.destinations.map(entry => [entry.id, entry.available, entry.lockedReason]), [
      ['ravine', true, null],
      ['mosswood-pass', false, 'ravineVictory'],
      ['old-foundry', false, 'mosswoodPassVictory'],
      ['sunken-road', false, 'oldFoundryVictory'],
      ['timberwatch', false, 'sunkenRoadVictory'],
      ['rime-cut', false, 'timberwatchVictory'],
      ['halyards', false, 'rimeCutVictory'],
      ['ferry-bell', false, 'halyardsVictory'],
      ['lamp-house', false, 'ferryBellVictory'],
      ['blind-end', false, 'lampHouseVictory'],
      ['greatwood', false, 'blindEndVictory'],
      ['three-watches', false, 'greatwoodVictory'],
      ['forked-path', false, 'threeWatchesVictory'],
      ['ironwood', false, 'forkedPathVictory'],
      ['gathering-storm', false, 'ironwoodVictory'],
      ['maul', false, 'timberwatchVictory'],
      ['endless', false, 'timberwatchVictory'],
      ['sprengplatz', false, 'timberwatchVictory'],
      ['feldstellung', false, 'timberwatchVictory'],
    ])
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').hidden, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').titleKey, null)
    assert.equal(a.snapshot.reveal, null)
    assert.equal(a.snapshot.recommended.destination, 'ravine')
    assert.equal(a.snapshot.roads.some(edge => edge.to === 'maul'), false)
    const ravine = a.snapshot.destinations.find(entry => entry.id === 'ravine')
    assert.equal(ravine.mode, 'journey')
    assert.equal(ravine.titleKey, 'party.destination.ravine')
    assert.equal(ravine.objectiveKey, 'party.objective.ravine')
    assert.equal(ravine.mechanicKey, 'party.mechanic.ravine')
    assert.equal(ravine.selected, false)
    assert.deepEqual(ravine.suggestedBy, [])
    assert.equal(a.snapshot.allowed.suggest, true)
    assert.equal(a.snapshot.allowed.select, true)
    assert.deepEqual(a.snapshot.suggestions, [])
    assert.equal(a.snapshot.selection, null)
    assert.equal(a.snapshot.party.leader, 1)
    assert.equal(a.snapshot.party.difficulty, 'easy')
    assert.equal(a.snapshot.allowed.launch, true)
    assert.equal(a.snapshot.reasons.launch, null)
    assert.match(a.snapshot.party.members[0].color, /^#[0-9a-f]{6}$/)
    assert.equal(a.snapshot.party.members[0].online, true)

    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(b.seat, 2)
    await waitFor(() => a.snapshot.party.members.length === 2 && a.snapshot.transfers.includes(2))
    assert.equal(a.snapshot.party.leader, 1)
    assert.equal(b.snapshot.party.leader, 1)
    assert.deepEqual(b.snapshot.transfers, [])
    assert.equal(b.snapshot.allowed.transferLeader, false)

    const rosterBob = a.snapshot.run.roster.find(member => member.seat === 2)
    assert.equal(rosterBob.name, 'Bob')
    assert.equal(rosterBob.online, true)
    assert.equal(rosterBob.leader, false)
    assert.equal(Object.hasOwn(rosterBob, 'rolePreference'), false)
    assert.equal(a.snapshot.run.roster.find(member => member.seat === 1).leader, true)

    assert.equal(await action(server.port, b, { kind: 'transferLeader', target: 1 }), 409)
    assert.equal(await action(server.port, b, { kind: 'launch' }), 409)
    assert.equal(await action(server.port, b, { kind: 'devBoard', fixture: 'ravine' }), 409)
    assert.equal(await action(server.port, b, { kind: 'difficulty', difficulty: 'hard' }), 409)
    assert.equal(a.snapshot.party.leader, 1)
    assert.equal(await action(server.port, a, { kind: 'transferLeader', target: 9 }), 409)
    assert.equal(await action(server.port, a, { kind: 'transferLeader', target: 2 }), 204)
    await waitFor(() => b.snapshot.party.leader === 2 && b.snapshot.transfers.includes(1))
    assert.equal(a.snapshot.allowed.transferLeader, false)
    assert.equal(b.snapshot.allowed.launch, true)
    assert.equal(await action(server.port, b, { kind: 'difficulty', difficulty: 'hard' }), 204)
    await waitFor(() => a.snapshot.party.difficulty === 'hard' &&
      savedRun(stateFile, run.id).party.difficulty === 'hard')

    assert.equal(await action(server.port, b, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.party.members.some(member => member.seat === 3 && member.bot))
    assert.equal(await action(server.port, b, { kind: 'addBot', target: 1 }), 409)
    assert.equal(await action(server.port, b, { kind: 'removeBot', target: 3 }), 204)
    await waitFor(() => a.snapshot.party.members.length === 2)

    carol = await connect(server.port, { cookie, run: run.id, name: 'Carol' })
    const carolSeat = carol.seat
    carol.close()
    await waitFor(() => a.snapshot.run.roster.find(member => member.seat === carolSeat)?.online === false)
    assert.equal(await action(server.port, b, { kind: 'addBot', target: carolSeat }), 204)
    await waitFor(() => a.snapshot.party.members.find(member => member.seat === carolSeat)?.bot === true)
    assert.equal(a.snapshot.party.members.find(member => member.seat === carolSeat).name, 'AI ' + carolSeat)
  } finally {
    a?.close()
    b?.close()
    carol?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign leadership survives reconnect grace, elects the longest connected and allows the next human after emptiness', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  const tabs = []
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_RETREAT_MS: '120', BRAMBLEWATCH_RELEASE_MS: '120' })
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    tabs.push(a, b)
    await waitFor(() => a.snapshot.party.members.length === 2 && a.snapshot.party.leader === 1)
    a.close()
    await waitFor(() => !b.snapshot.party.members[0].online)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    tabs.push(a)
    await sleep(300)
    assert.equal(a.snapshot.allowed.transferLeader, true)
    a.close()
    await sleep(30)
    assert.equal(b.snapshot.party.leader, 1)
    await waitFor(() => b.snapshot.party.leader === 2)
    assert.equal(b.snapshot.transfers.includes(1), false)

    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    tabs.push(a)
    await waitFor(() => a.snapshot.party.leader === 2 && a.snapshot.party.members.length === 2)
    assert.equal(a.snapshot.allowed.transferLeader, false)
    assert.equal(await action(server.port, a, { kind: 'transferLeader', target: 1 }), 409)
    assert.equal(a.snapshot.party.leader, 2)

    a.close()
    await sleep(50)
    assert.equal(b.snapshot.party.leader, 2)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    tabs.push(a)
    await waitFor(() => a.snapshot.party.leader === 2)
    assert.equal(a.snapshot.party.leader, 2)

    a.close()
    b.close()
    await waitFor(() => savedRun(stateFile, run.id).party.leader === null)
    const next = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    tabs.push(next)
    await waitFor(() => next.snapshot.party.leader === 1)
    assert.equal(next.snapshot.party.members.length, 2)
  } finally {
    for (const tab of tabs) tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign launches three destinations without losing late joiners, companions or seat identity', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    server = await startServer(stateFile)
    const run = (await api(server.port, (await login(server.port)).cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', name: 'Swap', player: 'Alice' },
    })).data
    await stopServer(server)
    const state = readState(stateFile)
    seedCampaignRoute(state, run.id, 'old-foundry', 'normal')
    writeFileSync(stateFile, JSON.stringify(state))
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    async function launch(destination) {
      if (a.snapshot.stage === 'active') {
        assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
        await waitFor(() => a.snapshot.stage === 'map')
      }
      assert.equal(await action(server.port, a, { kind: 'launch', destination }), 204)
      await waitFor(() => a.snapshot.stage === 'briefing' && (!b || b.snapshot.stage === 'briefing'))
      assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
      if (b) assert.equal(await action(server.port, b, { kind: 'ready' }), 204)
    }
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 204)
    await waitFor(() => a.snapshot.party.members.some(member => member.seat === 2 && member.bot))

    await launch('ravine')
    await waitFor(() => a.snapshot.stage === 'active' && a.snapshot.area === 'ravine')
    assert.equal(a.snapshot.run.id, run.id)
    assert.deepEqual(a.snapshot.party.map(actor => actor.player), [1, 2])
    assert.deepEqual(a.snapshot.party.map(actor => actor.type), [-1, -1])
    assert.equal(a.snapshot.run.roster.find(member => member.seat === 2).bot, true)

    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(b.seat, 3)
    await waitFor(() => a.snapshot.run.roster.some(member => member.seat === 3 && member.name === 'Bob'))

    await launch('mosswood-pass')
    await waitFor(() => a.snapshot.stage === 'active' && a.snapshot.area === 'forest')
    assert.equal(a.snapshot.run.id, run.id)
    assert.deepEqual(a.snapshot.party.map(actor => actor.player), [1, 2, 3])
    const bobForest = a.snapshot.run.roster.find(member => member.seat === 3)
    assert.equal(bobForest.name, 'Bob')
    assert.equal(bobForest.online, true)
    assert.equal(a.snapshot.run.roster.find(member => member.seat === 2).bot, true)

    await launch('sunken-road')
    await waitFor(() => a.snapshot.stage === 'active' && a.snapshot.area === 'ruins' && b.snapshot.stage === 'active')
    assert.equal(a.snapshot.run.id, run.id)
    assert.deepEqual(a.snapshot.party.map(actor => actor.player), [2])
    assert.equal(await action(server.port, a, { kind: 'start' }), 409)
    assert.equal(await action(server.port, a, { kind: 'deploy', type: -1 }), 204)
    assert.equal(await action(server.port, b, { kind: 'deploy', type: -1 }), 204)
    await waitFor(() => a.snapshot.party.map(actor => actor.player).sort().join(',') === '1,2,3')
    await waitFor(() => b.snapshot.party.find(actor => actor.player === 2)?.type === 0)
    assert.equal(await action(server.port, b, { kind: 'swapRole', target: 2, type: 0 }), 204)
    await waitFor(() => a.snapshot.party.find(actor => actor.player === 3)?.type === 0)
    const bobRuins = a.snapshot.run.roster.find(member => member.seat === 3)
    assert.equal(bobRuins.name, 'Bob')
    assert.equal(bobRuins.online, true)
    assert.equal(a.snapshot.run.roster.find(member => member.seat === 2).bot, true)
    await waitFor(() => savedRun(stateFile, run.id).party.campaign.heroProgress?.['0'])

    assert.equal(await action(server.port, a, { kind: 'suspend' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.width, undefined)
    assert.ok(savedRun(stateFile, run.id).party.campaign.heroProgress['0'])
    assert.equal(a.snapshot.run.id, run.id)
    assert.deepEqual(a.snapshot.party.members.map(member => [member.seat, member.name, member.bot]), [
      [1, 'Alice', false],
      [2, 'AI 2', true],
      [3, 'Bob', false],
    ])
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign lifecycle parks attempts, validates launches and resumes by destination', async () => {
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
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', name: 'Lifecycle', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'timberwatch' }), 409)
    assert.equal(a.snapshot.stage, 'map')
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', revision: 99 }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.encounter.destination, 'ravine')
    assert.equal(a.snapshot.encounter.seed, 42)
    assert.equal(a.snapshot.allowed.ready, true)
    assert.equal(a.snapshot.run.active, false)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine' }), 409)
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active' && a.snapshot.run.active)
    const activeRevision = a.snapshot.revision
    assert.equal(await action(server.port, a, { kind: 'devBoard', fixture: null }), 409)
    assert.equal(await action(server.port, a, { kind: 'start' }), 204)
    await waitFor(() => a.snapshot.tick > 2)
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: activeRevision - 1 }), 409)
    assert.equal(a.snapshot.stage, 'active')
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const parkedTicks = a.snapshot.destinations.find(entry => entry.id === 'ravine').attempt.counters.ticks
    assert.ok(parkedTicks > 0)
    const saved = savedRun(stateFile, run.id)
    const parked = saved.party.campaign.attempts['ravine:standard']
    assert.equal(parked.status, 'suspended')
    assert.equal(parked.seed, 42)
    assert.equal(parked.difficulty, 'easy')
    assert.ok(parked.game && parked.checkpoint)
    assert.ok(Array.isArray(parked.objectives) && parked.objectives.length > 0)
    assert.ok(parked.counters && parked.counters.ticks === parkedTicks)
    for (const summary of Object.values(a.snapshot.party.campaign.attempts)) {
      assert.equal('game' in summary, false)
      assert.equal('checkpoint' in summary, false)
    }
    assert.equal(JSON.stringify(a.snapshot).includes('"checkpoint"'), false)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine' }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass' }), 409)

    // Fixture unlock for the multi-world parking check; the real Ravine victory
    // unlock is covered by the slice loop test.
    a.close()
    await stopServer(server)
    edit(state => {
      const saved = state.runs.find(item => item.id === run.id)
      saved.party.campaign.records['ravine:standard:easy'] = {
        destination: 'ravine', variant: 'standard', difficulty: 'easy', wins: 1,
        firstWinAt: 1000, lastWinAt: 1000,
      }
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })

    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'mosswood-pass', seed: 7, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'start' }), 204)
    await waitFor(() => a.snapshot.tick > 1)
    assert.equal(a.snapshot.encounter.counters.ticks, a.snapshot.tick)
    assert.equal(JSON.stringify(a.snapshot).includes('ravine:standard'), false)
    await waitFor(() => savedRun(stateFile, run.id).party.campaign.attempts['ravine:standard'].counters.ticks === parkedTicks)
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(Object.keys(savedRun(stateFile, run.id).party.campaign.attempts).length, 2)

    const discard = { kind: 'abandon', destination: 'mosswood-pass', confirm: true }
    assert.equal(await action(server.port, a, { ...discard, revision: undefined }), 409)
    assert.equal(await action(server.port, a, { ...discard, attemptId: parked.id }), 409)
    assert.equal(await action(server.port, a, { kind: 'abandon', destination: 'mosswood-pass' }), 409)
    assert.equal(Object.keys(savedRun(stateFile, run.id).party.campaign.attempts).length, 2)
    assert.equal(await action(server.port, a, { kind: 'abandon', destination: 'mosswood-pass', confirm: true }), 204)
    await waitFor(() => Object.keys(a.snapshot.party.campaign.attempts).length === 1)
    assert.deepEqual(Object.keys(savedRun(stateFile, run.id).party.campaign.attempts), ['ravine:standard'])

    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.seed, 42)
    assert.equal(a.snapshot.difficulty, 'easy')
    assert.ok(a.snapshot.tick >= parkedTicks)
    assert.equal(Object.keys(savedRun(stateFile, run.id).party.campaign.attempts).length, 0)
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign defeat keeps a checkpoint retry and victory records once with fresh replay', async () => {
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
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', name: 'Results', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 42, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'start', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.tick > 1)
    a.close()
    await stopServer(server)
    edit(state => {
      const game = state.runs.find(item => item.id === run.id).game
      game.phase = 'lost'
      game.hp = 0
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'defeat')
    assert.equal(a.snapshot.allowed.retry, true)
    assert.equal(await action(server.port, a, { kind: 'restart' }), 409)
    assert.equal(await action(server.port, a, { kind: 'mapReturn', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const defeated = a.snapshot.destinations.find(entry => entry.id === 'ravine').attempt
    assert.equal(defeated.status, 'defeated')
    assert.equal(defeated.retryable, true)
    assert.equal(defeated.committed, false)
    assert.equal(await action(server.port, a, { kind: 'retry', destination: 'ravine', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(a.snapshot.phase, 'plan')
    assert.equal(a.snapshot.hp, 5)
    assert.equal(a.snapshot.seed, 42)
    const retriedRevision = a.snapshot.revision
    assert.equal(await action(server.port, a, { kind: 'retry', revision: retriedRevision }), 409)
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: retriedRevision - 1 }), 409)
    a.close()
    await stopServer(server)
    edit(state => {
      const game = state.runs.find(item => item.id === run.id).game
      game.phase = 'plan'
      game.hp = 5
      game.wave = 4
      game.cleared = true
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    assert.equal(a.snapshot.allowed.retry, false)
    const records = savedRun(stateFile, run.id).party.campaign.records
    assert.equal(records['ravine:standard:easy'].wins, 1)
    assert.equal(await action(server.port, a, { kind: 'mapReturn', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const won = a.snapshot.destinations.find(entry => entry.id === 'ravine')
    assert.equal(won.attempt, null)
    assert.equal(won.record.wins, 1)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'mosswood-pass').available, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'old-foundry').available, false)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, false)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 99, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(a.snapshot.encounter.seed, 99)
    assert.equal(savedRun(stateFile, run.id).party.campaign.records['ravine:standard:easy'].wins, 1)
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
