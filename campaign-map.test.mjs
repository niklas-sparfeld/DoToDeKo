import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { configure } from './public/config.js'
import { readCatalog } from './catalog.mjs'
import {
  CAMPAIGN_DESTINATIONS, CAMPAIGN_MAIN_DESTINATIONS, CAMPAIGN_MAIN_ROUTE,
  CAMPAIGN_MILESTONES, CAMPAIGN_OPTIONAL_DESTINATIONS, CAMPAIGN_ROADS,
  campaignDestinationCompleted, campaignDestinationState, campaignHasVictory,
  campaignLockReason, campaignMilestonesWire, campaignPartyPosition,
  campaignRecommendation, campaignRevealSummary, campaignRoadsRevealed,
  campaignRoadsWire, destinationUnlocked, findCampaignDestination,
  recordCampaignReveal, validateCampaignGeography,
} from './public/campaign.js'
import { commitCampaignVictory as commitVictory } from './campaign.mjs'
import { createPartyRecord, normalizePartyRecord } from './public/party.js'
import {
  startServer, stopServer, login, api, connect, action, readState, savedRun, waitFor,
} from './tests/server.mjs'
import {
  finishSavedMaul, seedCampaignRoute,
} from './tests/campaign.mjs'

configure(readCatalog())

function victoryRecord(campaign, id, difficulty = 'easy', wins = 1) {
  campaign.records[id + ':standard:' + difficulty] = {
    destination: id, variant: 'standard', difficulty,
    wins, firstWinAt: 1000, lastWinAt: 1000,
  }
  return campaign
}

function campaignThrough(ids, difficulty = 'easy') {
  const campaign = createPartyRecord({ difficulty }).campaign
  for (const id of ids) victoryRecord(campaign, id, difficulty)
  return campaign
}

test('campaign geography follows the real route and validates references, aliases and cycles', () => {
  assert.deepEqual([...CAMPAIGN_MAIN_ROUTE], [
    'ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch',
    'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end',
    'timberwatch-roads', 'greatwood', 'three-watches', 'forked-path',
    'ironwood', 'gathering-storm',
  ])
  assert.deepEqual([...CAMPAIGN_MAIN_DESTINATIONS], CAMPAIGN_MAIN_ROUTE.filter(id => id !== 'timberwatch-roads'))
  assert.deepEqual([...CAMPAIGN_OPTIONAL_DESTINATIONS], ['maul', 'endless', 'sprengplatz', 'feldstellung'])
  assert.equal(findCampaignDestination('timberwatch-roads'), null, 'navigation milestone is not launchable')
  assert.equal(findCampaignDestination('feldstellung')?.id, 'feldstellung')
  assert.equal(findCampaignDestination('trenchworks')?.id, 'feldstellung')
  assert.equal(findCampaignDestination('maul-war')?.id, 'maul')
  assert.deepEqual(CAMPAIGN_MILESTONES.map(entry => entry.id), ['timberwatch-roads'])
  assert.equal(validateCampaignGeography(), true)

  for (const invalid of [{ aliases: 'xyz' }, { unlocks: ['ravine'] }, { reveal: 'maul' }]) {
    assert.throws(() => validateCampaignGeography({
      destinations: CAMPAIGN_DESTINATIONS.map(entry => entry.id === 'maul'
        ? { ...entry, ...invalid } : entry),
    }), /invalid aliases|prerequisite cycle/)
  }
  assert.throws(() => validateCampaignGeography({
    roads: CAMPAIGN_ROADS.map(edge => edge.to === 'maul' ? { ...edge, reveal: 'missing' } : edge),
  }), /missing road reveal/)
  const cloneDestinations = CAMPAIGN_DESTINATIONS.map(entry => ({ ...entry, aliases: [...entry.aliases], unlocks: [...entry.unlocks] }))
  assert.throws(() => validateCampaignGeography({
    destinations: cloneDestinations.map(entry => entry.id === 'halyards' ? { ...entry, unlock: 'missing-node' } : entry),
  }), /missing unlock id missing-node/)
  assert.throws(() => validateCampaignGeography({
    destinations: cloneDestinations.map(entry => entry.id === 'old-foundry' ? { ...entry, unlock: 'sunken-road' } : entry),
  }), /cycle/)
  assert.throws(() => validateCampaignGeography({
    roads: CAMPAIGN_ROADS.map(edge => edge.id === 'ravine-mosswood-pass' ? { ...edge, to: 'missing-road-node' } : edge),
  }), /missing road target missing-road-node/)
  assert.throws(() => validateCampaignGeography({
    roads: [...CAMPAIGN_ROADS, {
      id: 'gathering-storm-ravine', from: 'gathering-storm', to: 'ravine',
      kind: 'main', optional: false, reveal: null,
    }],
  }), /road cycle/)
  assert.throws(() => validateCampaignGeography({
    roads: CAMPAIGN_ROADS.filter(edge => edge.id !== 'ravine-mosswood-pass'),
  }), /unreachable destination mosswood-pass/)
  assert.throws(() => validateCampaignGeography({
    destinations: cloneDestinations.map(entry => entry.id === 'sunken-road'
      ? { ...entry, aliases: ['rook'] } : entry),
  }), /duplicate alias rook/)
  assert.throws(() => validateCampaignGeography({
    destinations: cloneDestinations.map(entry => entry.id === 'sunken-road'
      ? { ...entry, aliases: ['ravine'] } : entry),
  }), /collides with a node id/)
  assert.throws(() => validateCampaignGeography({
    destinations: cloneDestinations.map(entry => entry.id === 'sunken-road'
      ? { ...entry, aliases: ['Bad Alias'] } : entry),
  }), /invalid alias/)
})

test('destination states distinguish hidden, locked, available and completed with main-route recommendations', () => {
  const fresh = createPartyRecord({ difficulty: 'easy' }).campaign
  assert.equal(campaignDestinationState(findCampaignDestination('ravine'), fresh), 'available')
  assert.equal(campaignDestinationState(findCampaignDestination('mosswood-pass'), fresh), 'locked')
  assert.equal(campaignLockReason(findCampaignDestination('mosswood-pass'), fresh), 'ravineVictory')
  for (const id of CAMPAIGN_OPTIONAL_DESTINATIONS) {
    const entry = findCampaignDestination(id)
    assert.equal(destinationUnlocked(entry, fresh), false, id + ' locked before victory')
    assert.equal(campaignDestinationState(entry, fresh), 'hidden')
    assert.equal(campaignLockReason(entry, fresh), 'timberwatchVictory')
  }
  assert.equal(campaignRoadsWire(fresh).some(edge => edge.to === 'maul'), false,
    'hidden side roads are absent from the wire')
  assert.equal(campaignRoadsWire(fresh).some(edge => edge.to === 'rime-cut'), true)
  assert.deepEqual(campaignRecommendation(fresh), { destination: 'ravine', variant: 'standard' })
  assert.deepEqual(campaignPartyPosition(fresh), { destination: 'ravine', variant: 'standard' })

  const afterRavine = campaignThrough(['ravine'])
  assert.equal(campaignDestinationState(findCampaignDestination('mosswood-pass'), afterRavine), 'available')
  assert.equal(campaignDestinationState(findCampaignDestination('ravine'), afterRavine), 'completed')
  assert.equal(campaignDestinationCompleted(findCampaignDestination('ravine'), afterRavine), true)
  assert.deepEqual(campaignRecommendation(afterRavine), { destination: 'mosswood-pass', variant: 'standard' })
  assert.deepEqual(campaignPartyPosition(afterRavine), { destination: 'ravine', variant: 'standard' })

  const afterMosswood = campaignThrough(['ravine', 'mosswood-pass'])
  const foundry = findCampaignDestination('old-foundry')
  assert.equal(campaignLockReason(foundry, afterMosswood), null)
  assert.equal(destinationUnlocked(foundry, afterMosswood), true)
  assert.equal(campaignDestinationState(foundry, afterMosswood), 'available')
  assert.deepEqual(campaignRecommendation(afterMosswood), { destination: 'old-foundry', variant: 'standard' })

  const opening = CAMPAIGN_MAIN_DESTINATIONS.slice(0, CAMPAIGN_MAIN_DESTINATIONS.indexOf('timberwatch') + 1)
  const afterVictory = campaignThrough(opening)
  assert.equal(campaignRoadsRevealed(afterVictory), true)
  const maul = findCampaignDestination('maul')
  assert.equal(campaignDestinationState(maul, afterVictory), 'available')
  assert.equal(destinationUnlocked(maul, afterVictory), true)
  for (const id of ['endless', 'sprengplatz', 'feldstellung']) {
    const entry = findCampaignDestination(id)
    assert.equal(campaignDestinationState(entry, afterVictory), 'available')
    assert.equal(campaignLockReason(entry, afterVictory), null)
  }
  assert.equal(campaignLockReason(findCampaignDestination('rime-cut'), afterVictory), null)
  assert.equal(campaignRoadsWire(afterVictory).some(edge => edge.to === 'maul'), true)
  assert.equal(campaignRoadsWire(afterVictory).some(edge => edge.to === 'sprengplatz'), true)
  assert.deepEqual(campaignRecommendation(afterVictory), { destination: 'rime-cut', variant: 'standard' },
    'the onward main route stays recommended instead of optional roads')
  assert.deepEqual(campaignPartyPosition(afterVictory), { destination: 'timberwatch', variant: 'standard' })
  assert.deepEqual(campaignRevealSummary(afterVictory).roads, [...CAMPAIGN_OPTIONAL_DESTINATIONS])

  const beforeRook = campaignThrough([
    ...opening, 'rime-cut', 'halyards', 'ferry-bell', 'lamp-house',
  ])
  assert.equal(campaignLockReason(findCampaignDestination('greatwood'), beforeRook), 'blindEndVictory')
  assert.equal(campaignMilestonesWire(beforeRook).find(entry => entry.id === 'timberwatch-roads').available, false)

  const afterRook = campaignThrough([
    ...opening, 'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end',
  ])
  assert.equal(campaignLockReason(findCampaignDestination('greatwood'), afterRook), null)
  assert.equal(destinationUnlocked(findCampaignDestination('greatwood'), afterRook), true)
  assert.equal(campaignMilestonesWire(afterRook).find(entry => entry.id === 'timberwatch-roads').available, true)
  assert.deepEqual(campaignRecommendation(afterRook), { destination: 'greatwood', variant: 'standard' })
  assert.deepEqual(campaignPartyPosition(afterRook), { destination: 'blind-end', variant: 'standard' })
  assert.deepEqual(
    CAMPAIGN_MAIN_DESTINATIONS.slice(CAMPAIGN_MAIN_DESTINATIONS.indexOf('greatwood')),
    ['greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm'],
    'five forests keep their order',
  )

  const completed = campaignThrough(CAMPAIGN_MAIN_DESTINATIONS)
  assert.equal(campaignRecommendation(completed), null)
  assert.deepEqual(campaignPartyPosition(completed), { destination: 'gathering-storm', variant: 'standard' })
  assert.equal(campaignDestinationState(findCampaignDestination('gathering-storm'), completed), 'completed')
  assert.equal(campaignHasVictory(completed, 'ravine'), true)
})

test('every road and destination has a landscape anchor and inspection hooks', async () => {
  const { sites, width, height } = await import('./public/campaign-landscape.js')
  for (const id of [...CAMPAIGN_MAIN_ROUTE, ...CAMPAIGN_OPTIONAL_DESTINATIONS]) {
    const [x, y] = sites[id]
    assert.ok(x > 0 && x < width && y > 0 && y < height, id)
  }
  const { readFileSync } = await import('node:fs')
  const html = readFileSync('public/index.html', 'utf8')
  const source = readFileSync('public/party-map.js', 'utf8')
  for (const id of ['partyMapDestinations', 'partyDestinationDetails', 'partyMapReveal', 'partyMapRoads']) {
    assert.match(html, new RegExp('id="' + id + '"'))
  }
  assert.match(source, /renderRoads\(snapshot, allEntries, milestones\)/)
  assert.match(source, /partyDestinationResumableBadge-/)
  assert.match(source, /partyDestinationRecommendedBadge-/)
  assert.match(source, /entry\.hidden &&/)
  assert.match(source, /item\.dataset\.state = entry\.state/)
})

test('campaign relief builds finite clay geometry before and after the Timberwatch reveal', async () => {
  const { relief } = await import('./public/campaign-landscape.js')
  for (const ids of [[], ['timberwatch']]) {
    const roads = campaignRoadsWire(campaignThrough(ids))
    const entries = [...new Set(roads.flatMap(edge => [edge.from, edge.to]))]
      .filter(id => id !== 'timberwatch-roads')
      .map(id => ({ id, completed: ids.includes(id), optional: CAMPAIGN_OPTIONAL_DESTINATIONS.includes(id) }))
    const geometry = relief(roads, entries)
    assert.equal(geometry.userData.rounded, true)
    assert.ok(geometry.attributes.position.count > 0)
    for (const name of ['position', 'color', 'normal'])
      assert.ok(geometry.attributes[name].array.every(Number.isFinite), name)
    geometry.dispose()
  }
})

test('Timberwatch reveal is granted once, persists separately from unlocks and ignores practice or replay', () => {
  const attempt = id => ({
    version: 1, id, destination: 'timberwatch', variant: 'standard', mode: 'camp',
    seed: 1, difficulty: 'easy', status: 'result',
    outcome: { result: 'victory', reason: 'tickets' },
    objectives: [], counters: {}, committed: false,
  })
  const party = createPartyRecord({ difficulty: 'easy' })
  const campaign = party.campaign
  const run = { party }
  for (const reason of ['practice', 'waves', undefined]) {
    assert.equal(commitVictory(run, attempt('invalid'), { result: 'victory', reason }), false)
    assert.equal(campaignRoadsRevealed(campaign), false)
    assert.equal(campaignRevealSummary(campaign), null)
  }
  const first = attempt('timberwatch-1')
  assert.equal(commitVictory(run, first, first.outcome, 1000), true)
  assert.deepEqual(first.rewards.unlocked, ['rime-cut', 'maul', 'endless', 'sprengplatz', 'feldstellung'])
  assert.equal(first.rewards.reveal.source, 'timberwatch')
  assert.equal(first.rewards.reveal.at, 1000)
  assert.deepEqual(first.rewards.reveal.roads, [...CAMPAIGN_OPTIONAL_DESTINATIONS])
  assert.equal(campaign.reveals.timberwatch.at, 1000)
  assert.deepEqual(campaign.unlocked, ['rime-cut', 'maul', 'endless', 'sprengplatz', 'feldstellung'])

  const second = attempt('timberwatch-2')
  assert.equal(commitVictory(run, second, second.outcome, 5000), true)
  assert.equal(campaign.records['timberwatch:standard:easy'].wins, 2)
  assert.deepEqual(second.rewards.unlocked, [], 'replay cannot grant unlocks twice')
  assert.equal(second.rewards.reveal, undefined, 'replay cannot create another reveal award')
  assert.equal(campaign.reveals.timberwatch.at, 1000, 'original reveal timestamp is kept')

  const defeat = {
    ...attempt('timberwatch-loss'),
    outcome: { result: 'defeat', reason: 'tickets' },
  }
  assert.equal(commitVictory(run, defeat, defeat.outcome, 6000), false)
  assert.deepEqual(defeat.rewards, { unlocked: [], record: null })
  assert.equal(campaign.reveals.timberwatch.at, 1000)

  // Deleting the visual reveal keeps the geography because victory records and
  // unlocks persist separately; a legacy victory derives a summary.
  delete campaign.reveals.timberwatch
  assert.equal(campaignRoadsRevealed(campaign), true)
  assert.equal(destinationUnlocked(findCampaignDestination('maul'), campaign), true)
  const derived = campaignRevealSummary(campaign)
  assert.equal(derived.derived, true)
  assert.equal(derived.at, null)
  assert.deepEqual(derived.roads, [...CAMPAIGN_OPTIONAL_DESTINATIONS])

  // Practice/optional results never trigger the Timberwatch award.
  const practice = createPartyRecord({ difficulty: 'easy' }).campaign
  victoryRecord(practice, 'maul')
  assert.equal(campaignRoadsRevealed(practice), false)
  assert.equal(campaignRevealSummary(practice), null)
  assert.equal(campaignDestinationState(findCampaignDestination('maul'), practice), 'hidden')

  // A reveal event alone without a victory record cannot bypass the gate.
  const forged = createPartyRecord({ difficulty: 'easy' }).campaign
  recordCampaignReveal(forged, 'timberwatch', 100)
  assert.equal(campaignRoadsRevealed(forged), false)
  assert.equal(campaignRevealSummary(forged), null)
  assert.equal(campaignDestinationState(findCampaignDestination('maul'), forged), 'hidden')

  assert.throws(() => normalizePartyRecord({
    ...party,
    campaign: { ...campaign, reveals: { timberwatch: { source: 'timberwatch', at: 'bad', main: 'rime-cut', roads: [] } } },
  }), /Invalid campaign reveal/)
  assert.throws(() => normalizePartyRecord({
    ...party,
    campaign: { ...campaign, reveals: { timberwatch: { source: 'timberwatch', at: 1, main: 'rime-cut', roads: ['maul', 'maul'] } } },
  }), /Invalid campaign reveal/)
})

test('campaign geography fixtures survive reconnect, hide optional roads before victory and preserve optional results', async () => {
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
      method: 'POST',
      body: { mode: 'campaign', difficulty: 'easy', name: 'Geography', player: 'Alice' },
    })).data
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    await waitFor(() => a.snapshot.party.leader === 1)
    assert.equal(a.snapshot.reveal, null)
    const before = a.snapshot.destinations.find(entry => entry.id === 'maul')
    assert.equal(before.state, 'hidden')
    assert.equal(before.visible, false)
    assert.equal(before.titleKey, null)
    assert.equal(before.available, false)
    assert.equal(a.snapshot.roads.some(edge => edge.to === 'maul'), false,
      'side roads stay hidden before the Timberwatch victory')
    assert.equal(a.snapshot.recommended.destination, 'ravine')
    assert.equal(await action(server.port, a, { kind: 'suggest', destination: 'maul' }), 409)
    assert.equal(await action(server.port, a, { kind: 'select', destination: 'maul' }), 409)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'maul' }), 409)
    assert.equal(a.snapshot.party.campaign.unlocked.length, 0)

    a.close()
    await stopServer(server)
    edit(state => seedCampaignRoute(state, run.id, 'timberwatch', 'easy', { now: 2000 }))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.reveal.source, 'timberwatch')
    assert.equal(a.snapshot.reveal.main, 'rime-cut')
    assert.equal(Number.isFinite(a.snapshot.reveal.at), true)
    assert.deepEqual(a.snapshot.reveal.roads, [...CAMPAIGN_OPTIONAL_DESTINATIONS])
    const maul = a.snapshot.destinations.find(entry => entry.id === 'maul')
    assert.equal(maul.visible, true)
    assert.equal(maul.state, 'available')
    assert.equal(maul.available, true)
    assert.equal(maul.titleKey, 'party.destination.maul')
    assert.equal(maul.recommended, false)
    for (const id of ['endless', 'sprengplatz', 'feldstellung']) {
      const entry = a.snapshot.destinations.find(item => item.id === id)
      assert.equal(entry.visible, true)
      assert.equal(entry.state, 'available')
      assert.equal(entry.lockedReason, null)
      assert.equal(entry.available, true)
    }
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'rime-cut').lockedReason, null)
    assert.equal(a.snapshot.recommended.destination, 'rime-cut')
    assert.equal(a.snapshot.partyPosition.destination, 'timberwatch')
    assert.equal(a.snapshot.roads.find(edge => edge.to === 'maul').state, 'available')
    assert.equal(a.snapshot.roads.find(edge => edge.to === 'endless').state, 'available')
    assert.equal(a.snapshot.party.campaign.reveals.timberwatch.source, 'timberwatch')
    const revealAt = a.snapshot.reveal.at

    // Reload during/after reveal keeps the same reveal event and final geography.
    a.close()
    await stopServer(server)
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.reveal.at, revealAt)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, true)

    assert.equal(await action(server.port, a, { kind: 'suggest', destination: 'maul' }), 204)
    await waitFor(() => a.snapshot.destinations.find(entry => entry.id === 'maul').suggestedBy.includes(1))
    assert.equal(await action(server.port, a, { kind: 'suggest', destination: 'endless' }), 204)
    assert.equal(await action(server.port, a, { kind: 'launch', destination: 'maul', seed: 11 }), 204)
    await waitFor(() => a.snapshot.stage === 'briefing')
    assert.equal(await action(server.port, a, { kind: 'ready' }), 204)
    await waitFor(() => a.snapshot.stage === 'active')
    a.close()
    await stopServer(server)
    edit(state => finishSavedMaul(state, run.id, 0, 'breach'))
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'result')
    assert.equal(a.snapshot.outcome.result, 'victory')
    assert.equal(await action(server.port, a, { kind: 'mapReturn' }), 204)
    await waitFor(() => a.snapshot.stage === 'map')
    const saved = savedRun(stateFile, run.id)
    assert.equal(saved.party.campaign.records['maul:standard:easy'].wins, 1)
    assert.equal(saved.party.campaign.records['timberwatch:standard:easy'].wins, 1)
    assert.equal(saved.party.campaign.reveals.timberwatch.at, revealAt)
    assert.equal(a.snapshot.recommended.destination, 'rime-cut',
      'optional result cannot advance the main route')
    assert.equal(a.snapshot.reveal.at, revealAt)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').state, 'completed')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').completed, true)

    // Unlocks persist independently: remove the stored visual reveal, restart
    // and confirm the final geography still derives from victory records.
    a.close()
    await stopServer(server)
    edit(state => {
      const savedRun = state.runs.find(item => item.id === run.id)
      delete savedRun.party.campaign.reveals.timberwatch
    })
    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1, name: 'Alice' })
    await waitFor(() => a.snapshot.stage === 'map')
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').visible, true)
    assert.equal(a.snapshot.destinations.find(entry => entry.id === 'maul').available, true)
    assert.equal(a.snapshot.reveal.derived, true)
    assert.equal(a.snapshot.reveal.at, null)
    assert.deepEqual(a.snapshot.reveal.roads, [...CAMPAIGN_OPTIONAL_DESTINATIONS])
  } finally {
    a?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('roads follow tile axes between rounded bends and join at shared grid sites', async () => {
  const { roadPath } = await import('./public/campaign-landscape.js')
  const anchors = new Map()
  for (const edge of CAMPAIGN_ROADS) {
    const path = roadPath(edge)
    for (const [id, point] of [[edge.from, path[0]], [edge.to, path.at(-1)]]) {
      assert.ok(point.every(n => Number.isInteger(n / 32)), id)
      if (anchors.has(id)) assert.deepEqual(point, anchors.get(id))
      anchors.set(id, point)
    }
    let straight = 0
    for (let i = 1; i < path.length; i++) {
      const [x, z] = path[i], [a, b] = path[i - 1]
      assert.ok(Math.hypot(x - a, z - b) <= 8.001, edge.id)
      if (x === a || z === b) {
        assert.equal(Math.abs((x === a ? x : z) % 32), 0, edge.id)
        straight++
      }
    }
    assert.ok(straight, edge.id)
  }
})

test('map patches preserve the road caption until a new arrival', async () => {
  const { updateRevealCaption } = await import('./public/party-map.js')
  const title = { textContent: '' }
  const panel = { querySelector: () => title }
  updateRevealCaption(panel, true, ['maul'])
  const caption = title.textContent
  assert.ok(caption)
  updateRevealCaption(panel, false, false)
  assert.equal(title.textContent, caption)
  updateRevealCaption(panel, true, undefined)
  assert.equal(title.textContent, '')
})
