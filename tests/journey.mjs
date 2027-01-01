import assert from 'node:assert/strict'
import { fresh, step, W, restoreState } from '../public/game.js'
import { heroStats } from '../public/config.js'
import { regionX } from '../public/world.js'
import { act as play } from './helpers.mjs'
import { ruinTile } from '../public/expedition.js'
import { campaignBoardFor } from '../campaign.mjs'
import { CAMPAIGN_DESTINATIONS } from '../public/campaign.js'

const mainBoards = new Map(CAMPAIGN_DESTINATIONS
  .filter(destination => destination.local)
  .map(destination => [destination.local.depth, destination]))

// Skip encounters for tests that need a later site. Use real progression to test unlocks.
export function reach(depth, seed = 7) {
  const destination = mainBoards.get(depth)
  assert.ok(destination, `Unknown main destination depth: ${depth}`)
  const local = { ...destination.local, discovered: 4 }
  return campaignBoardFor({ ...destination, local }, seed, 'normal')
}

export function discover(g) {
  const i = g.frontier <= 3 ? ruinTile(g, g.frontier) : null
  assert.equal(play(g, { kind: 'discover', slot: g.frontier, i }), undefined)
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

// Pre-Ravine saves have a forest at depth one, including in their checkpoint.
export function forestSave(seed) {
  const opening = fresh('forest', 1, seed)
  opening.mode = 'journey'
  const g = fresh()
  assert.ok(restoreState(g, { game: opening, checkpoint: opening }))
  assert.equal(g.firstCamp, 3)
  return g
}
