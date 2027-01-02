import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { START, snapshotState } from './public/game.js'
import { observerSnapshot } from './public/observer-client.js'
import { planningBoard, showFormations } from './tests/observation.mjs'
import { campaignRun } from './tools/remote/scenario.mjs'
import { startServer, stopServer, login, api, seedMap, createRun, connect, action, beginRun, readState, readHistory, waitFor } from './tests/server.mjs'

test('server broadcasts pings to every player in the run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie, 'Pings')
    tabA = await connect(server.port, { cookie, run: run.id })
    tabB = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, [tabA, tabB])
    assert.equal(await action(server.port, tabA, { kind: 'ping', a: 12.5, b: 9.5 }), 204)
    assert.equal(await action(server.port, tabA, { kind: 'ping', a: -1, b: 9 }), 409)
    await waitFor(() => tabA.snapshot.pings?.length === 1 && tabB.snapshot.pings?.length === 1)
    const ping = tabB.snapshot.pings[0]
    assert.equal(ping.player, tabA.seat)
    assert.ok(ping.a >= 12 && ping.a <= 12.5 && ping.b >= 9 && ping.b <= 9.5)
    assert.ok(ping.ttl > 0 && ping.ttl <= 100)
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('server streams compact patches and full snapshots for joining tabs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tabA, tabB
  try {
    const run = seedMap(stateFile)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    tabA = await connect(server.port, { cookie, run: run.id })
    assert.equal(tabA.frames[0].patch, false)
    await beginRun(server.port, tabA, 'timberwatch')
    await waitFor(() => tabA.snapshot.party.some(p => p.player === 1 && p.type === 'ranger') &&
      tabA.snapshot.camp?.bots?.length === 9)
    const beforeA = tabA.frames.length
    await waitFor(() => tabA.frames.slice(beforeA).some(frame => frame.patch), 'Expected a patch frame')
    const patches = tabA.frames.slice(beforeA).filter(frame => frame.patch)
    assert.ok(patches.some(frame => !frame.keys.includes('next') && !frame.keys.includes('towers')))
    assert.ok(patches.some(frame => frame.keys.includes('camp') && !frame.keys.includes('towers')))
    // Merged snapshots retain the fields omitted by the patches.
    assert.ok(Array.isArray(tabA.snapshot.next) && tabA.snapshot.next.length > 0)
    assert.ok(Array.isArray(tabA.snapshot.towers))
    assert.ok(tabA.snapshot.camp.bots.every(bot => !('plan' in bot) && !('input' in bot)))
    assert.ok(patches.every(frame => frame.bytes < 15000), 'camp patches stay smaller than full snapshots')

    tabB = await connect(server.port, { cookie, run: run.id })
    assert.equal(tabB.frames[0].patch, false)
    assert.ok(Array.isArray(tabB.snapshot.next) && tabB.snapshot.next.length > 0)
    const beforeB = tabB.frames.length
    await waitFor(() => tabB.frames.slice(beforeB).some(frame => frame.patch), 'Expected patches for the new tab')
  } finally {
    tabA?.close()
    tabB?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('large forest snapshots continue as patches instead of resending every tick', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  try {
    const run = seedMap(stateFile)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    tab = await connect(server.port, { cookie, run: run.id })
    await beginRun(server.port, tab, 'greatwood')
    const baseline = tab.frames.findLastIndex(frame => !frame.patch)
    assert.ok(tab.frames[baseline].bytes > 20000)
    await waitFor(() => tab.frames.length >= baseline + 12)
    const afterJoin = tab.frames.slice(baseline + 1)
    assert.ok(afterJoin.every(frame => frame.patch), 'forest updates should stay patches after the initial snapshot')
    assert.ok(afterJoin.every(frame => frame.bytes < 5000), 'forest patches stay tiny next to full snapshots')
    assert.ok(Array.isArray(tab.snapshot.next) && tab.snapshot.next.length === tab.snapshot.width * tab.snapshot.height)
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('global history streams chat, run notices and validated skill info across restarts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, tab
  const streams = []
  async function subscribe(cookie) {
    const response = await fetch('http://127.0.0.1:' + server.port + '/messages', { headers: { Cookie: cookie } })
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    streams.push(reader)
    let buffer = ''
    return async () => {
      while (!buffer.includes('\n\n')) {
        const { value, done } = await reader.read()
        assert.ok(!done)
        buffer += value
      }
      const end = buffer.indexOf('\n\n')
      const data = buffer.slice(0, end).split('data: ')[1]
      buffer = buffer.slice(end + 2)
      return JSON.parse(data)
    }
  }
  try {
    const run = seedMap(stateFile, 'Pines')
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    assert.equal((await api(server.port, '', '/messages')).status, 401)
    const lobby = await subscribe(cookie)
    assert.deepEqual(await lobby(), [])
    await createRun(server.port, cookie, 'Pines')
    const notice = await lobby()
    assert.equal(notice.kind, 'system')
    assert.match(notice.text, /Pines/)
    tab = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    const playing = await subscribe(cookie)
    assert.deepEqual(await playing(), [notice])
    const post = text => api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'system', player: ' Alice ', text },
    })
    for (const text of ['  ', 'a'.repeat(281), null]) assert.equal((await post(text)).status, 400)
    assert.equal((await post(' Hi\n  Bob! ')).status, 204)
    const message = await lobby()
    assert.equal(message.kind, 'chat')
    assert.equal(message.player, 'Alice')
    assert.equal(message.text, 'Hi Bob!')
    assert.deepEqual(await playing(), message)
    await beginRun(server.port, tab, 'endless', 'sunken-road')
    const ping = { kind: 'skillInfo', slot: 0 }
    assert.equal(await action(server.port, tab, ping), 409)
    assert.equal(await action(server.port, tab, { kind: 'redeploy' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'deploy', type: 0 }), 204)
    assert.equal(await action(server.port, tab, { kind: 'learn', slot: 0 }), 204)
    assert.equal(await action(server.port, tab, ping), 204)
    const info = await lobby()
    assert.equal(info.kind, 'info')
    assert.equal(info.player, 'Bob')
    assert.match(info.text, /^Q .* ready .*Pines/)
    assert.equal(await action(server.port, tab, { kind: 'start' }), 204)
    assert.equal(await action(server.port, tab, { kind: 'cast', i: START + 26, slot: 0 }), 204)
    assert.equal(await action(server.port, tab, ping), 204)
    const cooldown = await lobby()
    assert.match(cooldown.text, /ready in [1-4]s/)
    tab.close()
    await stopServer(server)
    server = await startServer(stateFile)
    const restored = await subscribe((await login(server.port)).cookie)
    assert.deepEqual(await restored(), [notice, message, info, cooldown])
  } finally {
    tab?.close()
    for (const reader of streams) reader.cancel().catch(() => {})
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('global chat announces named readers joining and leaving once per nickname', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  const awayMs = 400
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
  let server
  const streams = []
  async function subscribe(name) {
    const query = name ? '?name=' + encodeURIComponent(name) : ''
    const response = await fetch('http://127.0.0.1:' + server.port + '/messages' + query, {
      headers: { Cookie: cookie },
    })
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    streams.push(reader)
    let buffer = ''
    return {
      async next() {
        while (!buffer.includes('\n\n')) {
          const { value, done } = await reader.read()
          assert.ok(!done)
          buffer += value
        }
        const end = buffer.indexOf('\n\n')
        const data = buffer.slice(0, end).split('data: ')[1]
        buffer = buffer.slice(end + 2)
        return JSON.parse(data)
      },
      cancel: () => reader.cancel().catch(() => {}),
    }
  }
  let cookie
  try {
    server = await startServer(stateFile, {
      BRAMBLEWATCH_RETREAT_MS: '150', BRAMBLEWATCH_RELEASE_MS: String(awayMs - 150),
    })
    ;({ cookie } = await login(server.port))
    const observer = await subscribe()
    assert.deepEqual(await observer.next(), [])
    const alice1 = await subscribe('  Alice  ')
    assert.deepEqual(await alice1.next(), [])
    const joined = await observer.next()
    assert.equal(joined.kind, 'presence')
    assert.equal(joined.player, 'Alice')
    assert.equal(joined.text, 'joined')
    assert.deepEqual(await alice1.next(), joined)
    const alice2 = await subscribe('Alice')
    assert.deepEqual(await alice2.next(), [joined])
    const bob = await subscribe('Bob')
    assert.deepEqual(await bob.next(), [joined])
    const bobJoined = await observer.next()
    assert.equal(bobJoined.player, 'Bob')
    assert.equal(bobJoined.text, 'joined')
    assert.deepEqual(await bob.next(), bobJoined)

    // Closing one of two tabs keeps Alice online; a reload during the away
    // grace reconnects without announcing a departure or a new arrival.
    await alice2.cancel()
    await alice1.cancel()
    await sleep(50)
    const alice3 = await subscribe('Alice')
    assert.deepEqual(await alice3.next(), [joined, bobJoined])
    await sleep(awayMs + 100)
    const check = await subscribe()
    assert.deepEqual(await check.next(), [joined, bobJoined])
    await check.cancel()

    await alice3.cancel()
    const aliceLeft = await observer.next()
    assert.equal(aliceLeft.kind, 'presence')
    assert.equal(aliceLeft.player, 'Alice')
    assert.equal(aliceLeft.text, 'left')
    await bob.cancel()
    const bobLeft = await observer.next()
    assert.equal(bobLeft.kind, 'presence')
    assert.equal(bobLeft.player, 'Bob')
    assert.equal(bobLeft.text, 'left')

    const bob2 = await subscribe('Bob')
    assert.deepEqual(await bob2.next(), [joined, bobJoined, aliceLeft, bobLeft])
    const bobRejoined = await observer.next()
    assert.equal(bobRejoined.kind, 'presence')
    assert.equal(bobRejoined.player, 'Bob')
    assert.equal(bobRejoined.text, 'joined')
    await bob2.cancel()
    const bobLeftAgain = await observer.next()
    assert.equal(bobLeftAgain.kind, 'presence')
    assert.equal(bobLeftAgain.player, 'Bob')
    assert.equal(bobLeftAgain.text, 'left')
    observer.cancel()
    await stopServer(server)
    server = null
    assert.deepEqual(readState(stateFile).messages.map(m => [m.kind, m.player, m.text]), [
      ['presence', 'Alice', 'joined'],
      ['presence', 'Bob', 'joined'],
      ['presence', 'Alice', 'left'],
      ['presence', 'Bob', 'left'],
      ['presence', 'Bob', 'joined'],
      ['presence', 'Bob', 'left'],
    ])
  } finally {
    for (const reader of streams) reader.cancel().catch(() => {})
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('idle chat and run streams keep alive with SSE comments', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, chatReq, gameReq, chatRes, gameRes
  try {
    server = await startServer(stateFile, { BRAMBLEWATCH_HEARTBEAT_MS: '40' })
    const { cookie } = await login(server.port)
    const run = await createRun(server.port, cookie)
    const open = path => new Promise((resolve, reject) => {
      const req = http.get({
        host: '127.0.0.1', port: server.port, path, headers: { Cookie: cookie },
      }, res => resolve({ req, res }))
      req.on('error', reject)
    })
    let chat = '', game = ''
    ;({ req: chatReq, res: chatRes } = await open('/messages'))
    chatRes.setEncoding('utf8')
    chatRes.on('data', chunk => { chat += chunk })
    ;({ req: gameReq, res: gameRes } = await open('/events?run=' + run.id))
    gameRes.setEncoding('utf8')
    gameRes.on('data', chunk => { game += chunk })
    await waitFor(() => chat.includes(': keepalive') && game.includes(': keepalive'))
    assert.match(chat, /event: history/)
    assert.match(game, /event: session/)
  } finally {
    chatReq?.destroy()
    gameReq?.destroy()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign map streams compact party snapshots and patches without board data and accepts chat', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b, c
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', name: 'Map stream' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(a.frames[0].patch, false)
    assert.equal(a.snapshot.stage, 'map')
    assert.equal('width' in a.snapshot, false)
    assert.equal('towers' in a.snapshot, false)
    assert.equal('game' in a.snapshot, false)
    assert.equal(a.snapshot.party.leader, 1)
    // The route graph and every visible destination travel with the map, but
    // no board snapshot does. Keep the payload bounded as the route grows.
    assert.ok(a.frames[0].bytes < 24000, 'map snapshots omit the parked board')

    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    assert.equal(b.frames[0].patch, false)
    assert.equal(b.snapshot.stage, 'map')
    assert.equal(b.snapshot.party.members.length, 2)
    await waitFor(() => a.snapshot.party.members.length === 2)
    const before = a.frames.length
    assert.equal(await action(server.port, a, { kind: 'transferLeader', target: 2 }), 204)
    await waitFor(() => a.snapshot.party.leader === 2)
    await waitFor(() => a.frames.slice(before).some(frame => frame.patch), 'Expected map party patch')
    const patches = a.frames.slice(before).filter(frame => frame.patch)
    assert.ok(patches.some(frame => frame.keys.includes('party')))
    assert.ok(patches.every(frame => frame.bytes < 2000))
    assert.equal(b.snapshot.party.leader, 2)

    c = await connect(server.port, { cookie, run: run.id, name: 'Carol' })
    assert.equal(c.frames[0].patch, false)
    assert.equal(c.snapshot.stage, 'map')
    assert.equal(c.snapshot.party.leader, 2)
    assert.deepEqual(c.snapshot.party.members.map(member => member.seat), [1, 2, 3])

    assert.equal((await api(server.port, cookie, '/messages', {
      method: 'POST', body: { kind: 'chat', player: 'Alice', text: 'Auf der Karte', run: run.id },
    })).status, 204)
    const history = await readHistory(server.port, cookie)
    assert.ok(history.some(message => message.kind === 'chat' && message.text === 'Auf der Karte'))
  } finally {
    a?.close()
    b?.close()
    c?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('campaign board replacement sends a fresh full baseline to connected tabs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a
  try {
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', name: 'Baseline', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'ravine', seed: 5, revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    assert.equal(await action(server.port, a, { kind: 'pause', paused: true }), 204)
    assert.equal(await action(server.port, a, { kind: 'suspend', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const before = a.frames.length
    assert.equal(await action(server.port, a, { kind: 'resume', destination: 'ravine', revision: a.snapshot.revision }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    await waitFor(() => a.frames.length > before)
    assert.equal(a.frames[before].patch, false, 'resume replaces the active stream with a full baseline')
    assert.equal(a.snapshot.stage, 'active')
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('two observers retain different formations through live patches and a full reconnect', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const file = join(dir, 'world.json')
  let server, a, b
  try {
    const g = planningBoard()
    showFormations(g, 'visible')
    showFormations(g, 'frozen')
    const opponent = g.units[1], previous = opponent.hp
    opponent.hp--
    const run = campaignRun('observe', 'three-watches', snapshotState(g))
    writeFileSync(file, JSON.stringify({ version: 5, runs: [run], messages: [] }))
    server = await startServer(file)
    const { cookie } = await login(server.port)
    const joinSeat = seat => connect(server.port, { run: run.id, cookie, seat })
    const seen = tab => observerSnapshot(tab.snapshot, tab.seat).units.find(u => u.id === opponent.id)
    a = await joinSeat(1)
    b = await joinSeat(2)
    assert.equal(seen(a).hp, previous)
    assert.equal(seen(b).hp, previous - 1)
    await waitFor(() => b.frames.some(f => f.patch))
    assert.equal(seen(b).remembered, undefined)
    a.close()
    await waitFor(() => b.snapshot.players === 1)
    a = await joinSeat(1)
    assert.equal(a.frames[0].patch, false)
    assert.equal(seen(a).hp, previous)
    assert.equal(seen(a).remembered, true)
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
