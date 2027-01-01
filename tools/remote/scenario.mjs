import { saveCheckpoint } from '../../public/checkpoints.js'
import assert from 'node:assert/strict'
import { act, step, snapshotState } from '../../public/game.js'
import { seededRandom, H } from '../../public/world.js'
import { campaignBoardFor } from '../../campaign.mjs'
import {
  attemptKey, findCampaignDestination, normalizeAttempt,
} from '../../public/campaign.js'
import {
  createPartyRecord, normalizePartyRecord, partyRecordSerial,
} from '../../public/party.js'

// Wrap a current board snapshot in the format 5 campaign run envelope.
export function campaignRun(id, destinationId, snapshot, { variant = null } = {}) {
  assert.ok(snapshot?.game && snapshot?.checkpoint !== undefined, 'board snapshot required')
  const destination = findCampaignDestination(destinationId, variant)
  assert.ok(destination, 'unknown campaign destination: ' + destinationId)
  const game = snapshot.game
  const difficulty = game.difficulty && ['easy', 'normal', 'hard', 'brutal', 'nightmare'].includes(game.difficulty)
    ? game.difficulty : 'normal'
  const seats = [...new Set((game.party ?? [])
    .map(actor => actor?.player)
    .filter(seat => Number.isInteger(seat) && seat > 0))].sort((a, b) => a - b)
  const members = (seats.length ? seats : [1]).map(seat => ({
    seat, bot: false, name: 'Perf', skin: 'classic', inventory: null,
  }))
  const rawParty = createPartyRecord({ difficulty })
  rawParty.members = members
  rawParty.leader = members[0]?.seat ?? null
  const serial = Math.max(1, ...members.map(member => member.seat))
  const party = normalizePartyRecord(rawParty, { serial })
  const { game: _game, checkpoint: _checkpoint, ...attempt } = normalizeAttempt({
    version: 1,
    id: id + '-attempt',
    destination: destination.id,
    variant: destination.variant,
    mode: destination.mode,
    seed: game.seed,
    difficulty,
    status: 'active',
    outcome: null,
    objectives: [],
    counters: {},
    committed: false,
  })
  return {
    id,
    name: 'Perf',
    createdAt: 1,
    lastPlayedAt: 1,
    playedMs: 0,
    createdBy: '',
    lastPlayedBy: '',
    catalog: null,
    serial: partyRecordSerial(party, serial),
    kind: 'campaign',
    stage: 'active',
    active: true,
    started: true,
    transition: 0,
    party,
    attempt,
    game: snapshot.game,
    checkpoint: snapshot.checkpoint,
  }
}

export function fixture(world, seed, players) {
  const camp = world === 'camp'
  const destination = camp
    ? findCampaignDestination('timberwatch')
    : findCampaignDestination('endless', 'mosswood-pass')
  const g = campaignBoardFor(destination, seed, 'normal')
  for (let seat = 1; seat <= players; seat++)
    assert.equal(act(g, { kind: 'deploy', type: camp ? 'ranger' : -1 }, undefined, seat), undefined)
  saveCheckpoint(g)
  if (!camp) {
    // Skip the economy ramp. Scatter legal builds up to the current campaign
    // building-slot limit and populate the combat snapshot.
    g.gold = 2000
    g.wave = 15
    for (let n = 0; n < g.width * H && g.towers.length < 50; n++)
      act(g, { kind: 'build', i: n * 37 % (g.width * H) }, undefined, 1 + n % players)
    assert.equal(act(g, { kind: 'start' }, undefined, 1), undefined)
  }
  for (let i = 0; i < (camp ? 30 : 230); i++) step(g)
  assert.ok(camp || (g.towers.length && g.units.length), 'empty combat fixture')
  return snapshotState(g)
}

export const profiles = {
  clean: { delay: 0, jitter: 0, loss: 0, retry: 0 },
  remote: { delay: 45, jitter: 25, loss: 0.04, retry: 160 },
}

// Loss on a reliable stream holds subsequent updates behind the retry.
// Independent HTTP requests may overtake each other.
export function link(profile, seed, ordered = false) {
  const random = seededRandom(seed)
  let tail = 0, retries = 0
  return {
    get retries() { return retries },
    arrival(now) {
      const lost = random.next() < profile.loss
      if (lost) retries++
      const due = now + profile.delay + random(2 * profile.jitter + 1) - profile.jitter +
        (lost ? profile.retry : 0)
      tail = ordered ? Math.max(tail, due) : due
      return tail
    },
  }
}

export function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  const at = p => Number(sorted[Math.ceil(sorted.length * p) - 1]?.toFixed(2)) || 0
  return { n: sorted.length, p50: at(.5), p95: at(.95), max: at(1) }
}
