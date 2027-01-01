import assert from 'node:assert/strict'
import { step, W } from '../public/game.js'
import { heroStats } from '../public/config.js'
import { regionX } from '../public/world.js'
import { act as play } from './helpers.mjs'
import { campaignBoardFor } from '../campaign.mjs'
import { CAMPAIGN_DESTINATIONS } from '../public/campaign.js'

const mainBoards = new Map(CAMPAIGN_DESTINATIONS
  .filter(destination => destination.local)
  .map(destination => [destination.local.depth, destination]))

// Current isolated campaign board for a main-route destination.
export function reach(depth, seed = 7) {
  const destination = mainBoards.get(depth)
  assert.ok(destination, `Unknown main destination depth: ${depth}`)
  return campaignBoardFor(destination, seed, 'normal')
}

export function tile(g, depth, local) {
  return Math.floor(local / W) * g.width + (local % W) + regionX(depth, g.frontier, g)
}

export function move(g, i) {
  assert.equal(play(g, { kind: 'move', i }), undefined)
  for (let n = 0; n < 180 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, i)
}

export function walkTo(g, i, player = 1) {
  const h = g.party.find(p => p.player === player)
  assert.equal(play(g, { kind: 'move', i }, player), undefined)
  for (let n = 0; n < 10000 && (h.destination || h.orders.length); n++) {
    const a = h.a, b = h.b
    step(g)
    assert.ok(Math.hypot(h.a - a, h.b - b) <= heroStats(h).speed + 1e-9)
  }
  assert.equal(h.i, i)
}

export function winCamp(g) {
  assert.ok(g.camp)
  g.camp.winner = 0
  assert.equal(play(g, { kind: 'finishCamp' }), undefined)
}
