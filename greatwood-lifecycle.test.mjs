import test from 'node:test'
import assert from 'node:assert/strict'
import { step, snapshotState, restoreState, act as rawAct } from './public/game.js'
import { retreat, freshGreatwood } from './public/state.js'
import { rules, waves } from './public/config.js'
import { W, WOODS, x, y, worldCell, sectorOf, mapAt, treeAt, greatwoodKeepTile, greatwoodEntryTile, isGreatwood, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ENTRIES } from './public/world.js'
import { greatwoodMaskBit, setGreatwoodMaskBits } from './public/greatwood-map.js'
import { greatwoodDeath, greatwoodSeat } from './public/greatwood.js'
import { isVisible, isHidden } from './public/explore.js'
import { walkRoute } from './public/pathing.js'
import { reach } from './tests/journey.mjs'
import { secureGreatwood } from './tests/forest.mjs'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

test('Greatwood can generate its own seed', () => {
  const g = freshGreatwood()
  assert.ok(Number.isInteger(g.seed))
  assert.ok(isGreatwood(g))
})

test('Greatwood saves the active field and secures it in place', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  g.gold = 456
  assert.equal(isGreatwood(g), true)
  assert.equal(g.frontier, 10)
  assert.equal(g.depth, 5)
  assert.equal(g.routeVersion, 1)
  assert.equal(g.light, undefined)
  assert.equal(g.camp, undefined)
  assert.equal(g.savedCamp, undefined)
  assert.equal(g.continuation, undefined)
  assert.equal(g.greatwood.explored.length, 2442)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.branch, 'greatwood')
  assert.equal(restored.width, saved.game.width)
  assert.equal(restored.greatwood.explored.length, 2442)
  assert.equal('savedCamp' in saved.checkpoint, false, 'checkpoint holds the battlefield only')
  g.gold = 275
  g.towers.push({ id: 1, i: greatwoodKeepTile(g) - 2, type: 0, level: 0, hp: 100, max: 100, spent: 10, owner: 1, ready: 0 })
  const activeSaved = JSON.parse(JSON.stringify(snapshotState(g)))
  const activeRestored = {}
  assert.equal(restoreState(activeRestored, activeSaved), true)
  assert.equal(activeRestored.branch, 'greatwood')
  assert.equal(activeRestored.gold, 275)
  assert.equal(activeRestored.towers.length, 1)
  g.gold = 999
  secureGreatwood(g)
  assert.equal(g.greatwood.secured, true)
  assert.equal(g.greatwood.completed, true)
  assert.equal(g.gold, 999)
  assert.equal(act(g, { kind: 'start' }), 'Round over')
})

test('Greatwood retry restores the wave-start battlefield, discovery and death history', () => {
  const g = freshGreatwood(71)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  assert.equal(act(g, { kind: 'start' }), undefined)
  const checkpointExplored = g.greatwood.explored
  const scheduleLength = g.greatwood.schedule.length
  for (let n = 0; n < 12; n++) step(g)
  // reveal extra ground during the failed attempt
  const extra = 10 * g.width + 20
  g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, [extra])
  const beforeDeath = g.greatwood.worldPlayTicks
  greatwoodDeath(g, h)
  h.respawn = 77
  greatwoodSeat(g, h.player).remaining = 77
  greatwoodSeat(g, h.player).total = 120
  g.phase = 'lost'
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.equal(g.phase, 'play')
  assert.equal(g.wave, 0)
  assert.equal(g.units.length, 0)
  assert.equal(g.greatwood.schedule.length, scheduleLength)
  assert.equal(greatwoodMaskBit(g.greatwood.explored, extra), false, 'failed discovery is discarded')
  assert.equal(g.greatwood.explored, checkpointExplored)
  assert.equal(g.greatwood.worldPlayTicks, 0)
  assert.equal(g.party.find(p => p.player === 1).respawn, 0)
  assert.equal(greatwoodSeat(g, 1).deaths, 0)
  // two seats keep independent history
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const a = g.party.find(p => p.player === 1)
  const b = g.party.find(p => p.player === 2)
  g.phase = 'play'
  greatwoodDeath(g, a)
  greatwoodDeath(g, b)
  greatwoodDeath(g, b)
  g.party.find(p => p.player === 2).respawn = 0
  greatwoodDeath(g, g.party.find(p => p.player === 2))
  assert.equal(greatwoodSeat(g, 1).deaths, 1)
  assert.equal(greatwoodSeat(g, 2).deaths, 2)
  assert.ok(greatwoodSeat(g, 2).total > greatwoodSeat(g, 1).total)
  // reconnecting a seat restores its outstanding timer instead of clearing it
  const seat = greatwoodSeat(g, 2)
  seat.remaining = 45
  g.party = g.party.filter(p => p.player !== 2)
  g.difficulty = 'normal'
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const rejoined = g.party.find(p => p.player === 2)
  assert.equal(rejoined.respawn, 45)
  assert.equal(rejoined.i, worldCell(g, seat.a, seat.b))
})

test('Greatwood Rifleman can select a spawn, survive idle retreat and resume a saved countdown', () => {
  const g = freshGreatwood(51)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  const h = g.party[0], ring = g.greatwood.rings[2]
  ring.progress = 60
  const tile = ring.b * g.width + ring.a
  g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, [tile])
  assert.equal(act(g, { kind: 'start' }), undefined)
  step(g)
  greatwoodDeath(g, h)
  assert.equal(act(g, { kind: 'spawn', site: ring.id }), undefined)
  assert.equal(act(g, { kind: 'spawn', site: 'north' }), 'Choose an eligible site')
  assert.equal(act(g, { kind: 'redeploy' }), 'Deploy first')
  step(g)
  assert.equal(h.respawn, 100)
  step(g)
  assert.equal(retreat(g, 1), false)
  assert.equal(h.respawn, 99)
  const restored = {}
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  const rifle = restored.party[0]
  assert.equal(greatwoodSeat(restored, 1).spawn, ring.id)
  for (let n = 0; n < 98; n++) step(restored)
  assert.equal(rifle.respawn, 1)
  step(restored)
  assert.equal(rifle.respawn, 0)
  assert.ok(rifle.hp > 0 && rifle.grounded)
  assert.ok(Math.hypot(rifle.a - ring.a, rifle.b - ring.b) <= 5)
  assert.ok(isVisible(restored, rifle.i))
  assert.equal(greatwoodSeat(restored, 1).deaths, 1)
})
