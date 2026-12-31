import test from 'node:test'
import assert from 'node:assert/strict'
import { step, sectorEnd } from './public/game.js'
import { mapAt, greatwoodLocal } from './public/world.js'
import { FOREST_HEIGHT, FOREST_WIDTH } from './public/forest-layout.js'
import { watches } from './tools/remote/watches.mjs'
import { waves } from './public/config.js'
import { nextForest } from './public/deep-wood.js'
import { createBot } from './balance/bot.mjs'
import { act } from './tests/helpers.mjs'
import { walkTo } from './tests/journey.mjs'
import { FORESTS } from './tests/forest.mjs'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { action, api, connect, login, readState, startServer, stopServer, waitFor } from './tests/server.mjs'
import { campaignOutcome, restoreCampaignSnapshot } from './campaign.mjs'
import { CAMPAIGN_DESTINATIONS } from './public/campaign.js'
import { snapshotState } from './public/checkpoints.js'
import { playGreatwood, playUntil, checkNorthRoad, securedGreatwood } from './tests/playthrough.mjs'

function playWatch(g, { id, stateKey }) {
  assert.equal(nextForest(g)?.id, id)
  if (id === 'three-watches') {
    const { a, b } = g.party[0]
    step(g)
    checkNorthRoad(g, 2)
    assert.deepEqual([g.party[0].a, g.party[0].b], [a, b + FOREST_HEIGHT])
  } else {
    assert.equal(act(g, { kind: 'departGate', type: id }), undefined)
    assert.deepEqual([g.width, g.height], [FOREST_WIDTH, FOREST_HEIGHT])
    assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
    assert.equal(g.party[0].i, sectorEnd(g) - 2)
  }
  assert.equal(g.branch, id)
  assert.equal(g.party[0].player, 1)
  assert.equal(g[stateKey].secured, false)
  walkTo(g, sectorEnd(g))
  assert.ok(!g.continuation?.approach)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }), undefined)
  const bot = createBot({ towerWeights: [1, 1, 1], diversity: 0.3 }, { role: -1 })
  playUntil(g, 'secure ' + id, 50000, () => g[stateKey].secured, () => bot.act(g))
  assert.ok(g.cleared && g.hp > 0)
  assert.equal(g.wave, waves(g).length - 1, id + ' reached the final wave')
}

test('complete Journey from the Ravine to Gathering Storm (Easy, seed 1)', () => {
  const g = securedGreatwood()
  // Reuse the expensive campaign replay and leave its live party untouched.
  const retained = watches(42, 2, structuredClone(g)).game
  const isolated = watches(42, 2).game
  const layout = game => game.towers.filter(t => !t.fixed).map(t => [greatwoodLocal(game, t.i), t.type, t.owner])
  const wave = game => game.units.map(u => [u.road, u.type, greatwoodLocal(game, u.i), u.hp])
  assert.deepEqual(layout(retained), layout(isolated))
  assert.deepEqual(wave(retained), wave(isolated))
  assert.equal(retained.towers.length, g.towers.length + isolated.towers.length)
  for (const forest of FORESTS.slice(1)) playWatch(g, forest)
  assert.equal(g.gatheringStorm.phase, 'completed')
  assert.equal(nextForest(g), undefined)
})

test('isolated campaign earns the entire main road through map commands and seeded play', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramble-route-'))
  const path = join(dir, 'state.json')
  const start = () => startServer(path)
  let server = await start(), tab
  try {
    const { cookie } = await login(server.port)
    const run = (await api(server.port, cookie, '/runs', {
      method: 'POST', body: { mode: 'campaign', difficulty: 'easy', name: 'Route', player: 'Alice' },
    })).data
    const joinRun = () => connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    tab = await joinRun()
    for (const destination of CAMPAIGN_DESTINATIONS.filter(d => !d.optional)) {
      const { id } = destination
      assert.ok(tab.snapshot.destinations.find(d => d.id === id)?.available, id)
      assert.equal(await action(server.port, tab, { kind: 'launch', destination: id, seed: 1 }), 204)
      await waitFor(() => tab.snapshot.stage === 'briefing')
      if (id === 'three-watches')
        assert.equal(await action(server.port, tab, { kind: 'chooseTrade', trade: 'bowyer' }), 204)
      assert.equal(await action(server.port, tab, { kind: 'ready' }), 204)
      await waitFor(() => tab.snapshot.stage === 'active')
      tab.close()
      await stopServer(server)
      server = null
      // Run the deployed board at simulation speed between server restarts.
      const state = readState(path)
      const saved = state.runs.find(r => r.id === run.id)
      const g = restoreCampaignSnapshot(destination, { ...saved, seed: 1 }, 'easy')
      if (id === 'greatwood') playGreatwood(g)
      else {
        const bot = g.branch ? createBot({ towerWeights: [1, 1, 1], diversity: 0.3 }, { role: -1 }) : createBot()
        if (g.branch && id !== 'three-watches')
          assert.equal(act(g, { kind: 'trade', type: 'bowyer' }), undefined)
        playUntil(g, id, 50000, () => !!campaignOutcome(saved.attempt, g), () => bot.act(g))
      }
      assert.equal(campaignOutcome(saved.attempt, g)?.result, 'victory', id)
      Object.assign(saved, snapshotState(g))
      writeFileSync(path, JSON.stringify(state))
      server = await start()
      tab = await joinRun()
      await waitFor(() => tab.snapshot.stage === 'result')
      assert.equal(tab.snapshot.outcome.result, 'victory', id)
      if (id === 'timberwatch') assert.equal(tab.snapshot.encounter.rewards.reveal.source, id)
      assert.equal(await action(server.port, tab, { kind: 'mapReturn' }), 204)
      await waitFor(() => tab.snapshot.stage === 'map')
      assert.ok(tab.snapshot.destinations.find(d => d.id === id).completed, id)
    }
  } finally {
    tab?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
