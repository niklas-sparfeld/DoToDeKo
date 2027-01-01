import test from 'node:test'
import assert from 'node:assert/strict'
import { createBot } from './balance/bot.mjs'
import { act } from './tests/helpers.mjs'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { action, api, connect, login, readState, startServer, stopServer, waitFor } from './tests/server.mjs'
import { campaignOutcome, restoreCampaignSnapshot } from './campaign.mjs'
import { CAMPAIGN_DESTINATIONS } from './public/campaign.js'
import { snapshotState } from './public/checkpoints.js'
import { playGreatwood, playUntil } from './tests/playthrough.mjs'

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
      assert.equal(g.standalone, id)
      assert.ok(!g.continuation && !g.savedCamp)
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
