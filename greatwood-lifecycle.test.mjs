import { FOREST_HEIGHT } from './public/forest-layout.js'
import { GREATWOOD_RINGS } from './public/greatwood-map.js'
import { northOrigin } from './public/continuation.js'
import { northWidth } from './public/world.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, act as rawAct } from './public/game.js'
import { retreat, freshGreatwood, checkpoints } from './public/state.js'
import { rules, waves } from './public/config.js'
import { W, WOODS, x, y, worldCell, sectorOf, mapAt, treeAt, greatwoodKeepTile, greatwoodEntryTile, isGreatwood, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ENTRIES } from './public/world.js'
import { greatwoodMaskBit, setGreatwoodMaskBits } from './public/greatwood-map.js'
import { greatwoodDeath, greatwoodSeat } from './public/greatwood.js'
import { isVisible, isHidden } from './public/explore.js'
import { walkRoute } from './public/pathing.js'
import { reach } from './tests/journey.mjs'
import { legalCamp, secureGreatwood } from './tests/forest.mjs'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

test('standalone Greatwood can generate its own seed', () => {
  const g = freshGreatwood()
  assert.ok(Number.isInteger(g.seed))
  assert.ok(isGreatwood(g))
})

test('Greatwood Camp gate action preserves West/East flags, saves the outing, parks/resumes and secures the field', () => {
  const camp = legalCamp({
    seed: 7,
    difficulty: 'normal',
    gates: { west: { scouted: true, visited: true }, east: { scouted: true } },
    roles: [[1, -1]],
  })
  camp.gold = 456
  assert.equal(act(camp, { kind: 'departGreatwood' }), undefined)
  assert.equal(isGreatwood(camp), true)
  assert.equal(camp.frontier, 10)
  assert.equal(camp.depth, 5)
  assert.equal(camp.routeVersion, 1)
  assert.equal(camp.gold, 480)
  assert.equal(camp.light, undefined)
  assert.equal(camp.camp, undefined)
  assert.equal(camp.greatwood.explored.length, 2442)
  // save/restore straight into the active outing
  const saved = JSON.parse(JSON.stringify(snapshotState(camp)))
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.branch, 'greatwood')
  assert.equal(restored.width, 11 * W + 5)
  assert.equal(restored.continuation?.old?.width, 341)
  assert.equal(restored.greatwood.explored.length, 2442)
  assert.equal('savedCamp' in saved.checkpoint, false, 'checkpoint holds the battlefield only')
  // modify the field, return to Camp unchanged, then resume exact outing
  camp.gold = 275
  camp.towers.push({ id: 1, i: greatwoodKeepTile(camp) - 2, type: 0, level: 0, hp: 100, max: 100, spent: 10, owner: 1, ready: 0 })
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.branch, undefined)
  assert.equal(camp.area, 'camp')
  assert.equal(camp.gold, 456)
  assert.deepEqual(camp.gates, { west: { scouted: true, visited: true }, east: { scouted: true } })
  assert.equal(camp.greatwood.parked.game.gold, 275)
  assert.equal(camp.greatwood.parked.game.towers.length, 1)
  const campSaved = JSON.parse(JSON.stringify(snapshotState(camp)))
  const campRestored = {}
  assert.equal(restoreState(campRestored, campSaved), true)
  assert.equal(act(campRestored, { kind: 'departGreatwood' }), undefined)
  assert.equal(campRestored.branch, 'greatwood')
  assert.equal(campRestored.gold, 275)
  assert.equal(campRestored.towers.length, 1)
  // win and revisit retains secured field without exporting local gold
  campRestored.gold = 999
  secureGreatwood(campRestored)
  assert.equal(act(campRestored, { kind: 'returnCamp' }), undefined)
  assert.equal(campRestored.gold, 456)
  assert.equal(campRestored.greatwood.completed, true)
  assert.equal(campRestored.greatwood.parked.secured, true)
  assert.equal(act(campRestored, { kind: 'departGreatwood' }), undefined)
  assert.equal(campRestored.greatwood.secured, true)
  assert.equal(campRestored.gold, 999)
  assert.equal(act(campRestored, { kind: 'start' }), 'Patrol secured')
  // old saves without branch fields remain valid
  const old = fresh('journey', 1, 7)
  const oldCopy = JSON.parse(JSON.stringify(snapshotState(old)))
  assert.equal(restoreState({}, oldCopy), true)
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

test('retired Greatwood v1 saves restart the new version at its opening', () => {
  const source = freshGreatwood(43)
  assert.equal(act(source, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(source, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  source.gold = 999
  source.hp = 1
  source.wave = 5
  source.phase = 'play'
  source.towers = [{ id: 1, i: greatwoodKeepTile(source) - 2, type: 0, level: 0, hp: 100, max: 100, spent: 10, owner: 1, ready: 0 }]
  const saved = JSON.parse(JSON.stringify(snapshotState(source)))
  saved.game.branchVersion = 1
  saved.game.greatwood.version = 1
  saved.game.greatwood.rings = [
    { id: 'north', band: 'north', name: 'North', a: 78, b: 12, entry: 'north', progress: 60, powered: true, inside: [1, 0] },
    { id: 'centre', band: 'centre', name: 'Home', a: 111, b: 31, entry: 'centre', progress: 60, powered: true, inside: [1, 0] },
    { id: 'south', band: 'south', name: 'South', a: 87, b: 50, entry: 'south', progress: 60, powered: true, inside: [1, 0] },
  ]
  saved.game.greatwood.waves = saved.game.greatwood.waves.slice(0, 16)
  delete saved.game.greatwood.phase
  delete saved.game.greatwood.supplies
  delete saved.game.greatwood.supplyProgress
  delete saved.game.greatwood.siege
  delete saved.game.greatwood.cycle
  saved.checkpoint = structuredClone(saved.game)
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.branchVersion, GREATWOOD_VERSION)
  assert.equal(restored.greatwood.version, GREATWOOD_VERSION)
  assert.equal(restored.greatwood.phase, 'opening')
  assert.equal(restored.wave, 0)
  assert.equal(restored.phase, 'plan')
  assert.equal(restored.gold, rules.wave.forestRebalance.greatwood.gold)
  assert.equal(restored.hp, rules.wave.hearts)
  assert.equal(restored.towers.length, 0)
  assert.equal(restored.greatwood.waves.length, 20)
  assert.deepEqual(restored.party.map(p => p.player), [1, 2])
  const midpoint = mapAt(restored, 0).midpoint
  assert.ok(restored.party.every(p => Math.hypot(p.a - midpoint.a, p.b - midpoint.b) < 16))
  assert.deepEqual(restored.savedCamp, source.savedCamp)
  // The replacement starts from a fresh checkpoint.
  restored.hp = 0
  restored.phase = 'lost'
  assert.equal(act(restored, { kind: 'reset' }), undefined)
  assert.equal(restored.phase, 'plan')
  assert.equal(restored.wave, 0)
  assert.equal(restored.hp, rules.wave.hearts)
})

test('Rook opens a walk from Timberwatch to Greatwood and the Nexus extends it into Three Watches', () => {
  const g = reach(10, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.units.find(u => u.arenaBoss).hp = 0
  step(g)
  const reload = () => {
    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    assert.ok(restoreState(g, saved))
  }
  reload()
  step(g)
  assert.equal(g.branch, 'greatwood')
  assert.equal(g.width, 11 * W + 5)
  assert.equal(g.continuation.old.width, 11 * W)
  assert.equal(sectorOf(g, g.party[0].i), 5)
  const { camp, connections, midpoint } = mapAt(g, 0)
  assert.equal(camp.a, 5 * W)
  assert.equal(camp.b, FOREST_HEIGHT + WOODS)
  assert.equal(g.party[0].a, midpoint.a)
  assert.equal(g.party[0].b, camp.b + 10)
  const gate = connections.south.b * g.width + connections.south.a
  assert.equal(sectorOf(g, gate + g.width), 5)
  for (const entry of GREATWOOD_ENTRIES) assert.ok(g.next[greatwoodEntryTile(g, entry)] >= 0)
  assert.equal(treeAt(g, gate), false)
  assert.equal(isHidden(g, gate), false)
  const clearing = midpoint.b * g.width + midpoint.a
  const route = walkRoute(g, clearing)
  assert.ok(route[g.party[0].i] >= 0)
  const rook = (camp.b + 10) * g.width + 15
  assert.equal(sectorOf(g, rook), 10)
  assert.ok(route[rook] >= 0)
  assert.ok(act(g, { kind: 'start' }))
  reload()
  assert.equal(act(g, { kind: 'move', i: clearing }), undefined)
  for (let n = 0; n < 1800 && g.phase === 'plan'; n++) step(g)
  assert.equal(g.phase, 'play')
  assert.ok(g.party[0].b <= midpoint.b + 8)
  const seed = g.seed
  g.greatwood.phase = 'field'
  g.greatwood.siege.started = true
  g.units = []
  step(g)
  assert.equal(g.greatwood.secured, true)
  const before = g.party[0].a, b = g.party[0].b
  step(g)
  assert.equal(g.branch, 'three-watches')
  assert.equal(g.continuation.forests[0].seed, seed)
  assert.equal(g.party[0].a, before)
  assert.equal(g.party[0].b, b + FOREST_HEIGHT)
  const entry = mapAt(g, 0).connections.south
  assert.equal(entry.a, connections.north.a)
  assert.equal(entry.b + 1, connections.north.b + FOREST_HEIGHT)
  reload()
  const countdown = g.countdown
  for (let n = 0; n < countdown + 1; n++) step(g)
  assert.equal(g.countdown, countdown)
  assert.equal(act(g, { kind: 'move', i: (entry.b - 4) * g.width + entry.a }), undefined)
  for (let n = 0; n < 1800 && g.countdown === countdown; n++) step(g)
  assert.ok(g.party[0].b < FOREST_HEIGHT)
  assert.equal(g.countdown, countdown - 1)
})

test('Rifleman can walk through the open north gate, and bots cannot trigger the fight alone', () => {
  const g = reach(10, 7)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  g.seats = { humans: [1], bots: [2] }
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.units.find(u => u.arenaBoss).hp = 0
  step(g)
  step(g)
  const { a, b } = mapAt(g, 0).midpoint
  assert.equal(act(g, { kind: 'move', i: b * g.width + a }, 2), undefined)
  for (let n = 0; n < 1200; n++) step(g)
  assert.ok(Math.hypot(g.party[1].a - a, g.party[1].b - b) < 1)
  assert.equal(g.phase, 'plan')
  for (let n = 0; n < 210 && g.phase === 'plan'; n++) {
    assert.equal(act(g, { kind: 'campInput', input: {
      forward: 1, right: 0, yaw: 0, pitch: 0, fire: false,
    } }), undefined)
    step(g)
  }
  assert.ok(g.party[0].b < FOREST_HEIGHT)
  assert.equal(g.phase, 'plan')
  const paths = walkRoute(g, b * g.width + a)
  for (let n = 0; n < 1200 && g.phase === 'plan'; n++) {
    const h = g.party[0], next = paths[h.i]
    const yaw = Math.atan2(x(next, g.width) - h.a, h.b - y(next, g.width))
    assert.equal(act(g, { kind: 'campInput', input: { forward: 1, right: 0, yaw, pitch: 0, fire: false } }), undefined)
    step(g)
  }
  assert.equal(g.phase, 'play')
})

test('a folded post-Rook approach reloads at the north gate with its original forest and checkpoint', () => {
  const g = reach(10, 7)
  act(g, { kind: 'deploy', type: -1 })
  act(g, { kind: 'start' })
  g.units.find(u => u.arenaBoss).hp = 0
  step(g)
  step(g)
  const saved = snapshotState(g)
  for (const world of [saved.game, saved.checkpoint]) {
    const c = world.continuation
    delete world.forestRevision
    world.greatwood.rings.forEach((ring, index) => {
      ring.a = GREATWOOD_RINGS[index].a
      ring.b = GREATWOOD_RINGS[index].b
    })
    Object.assign(c, { version: 1, left: GREATWOOD_WIDTH, yOffset: 67 })
    c.old.fold = 5 * W
    world.width = GREATWOOD_WIDTH + 6 * W
    world.height = GREATWOOD_HEIGHT
    world.next = Array(world.width * world.height).fill(-1)
    // A party still on the folded road needs the vertical offset before mustering.
    const a = GREATWOOD_WIDTH + 5, b = c.yOffset - WOODS - 1, i = b * world.width + a
    Object.assign(world.party[0], { a, b, i, to: i })
  }
  const restored = {}
  assert.ok(restoreState(restored, saved))
  assert.equal(restored.seed, g.seed)
  const old = restored.continuation.old
  const width = northWidth(old, 1)
  assert.equal(restored.party[0].i, (GREATWOOD_HEIGHT + WOODS + 10) * width + 5 * W + 5)
  assert.deepEqual(restored.greatwood.rings.map(ring => [ring.a, ring.b]),
    GREATWOOD_RINGS.map(ring => [northOrigin(old) + ring.a, ring.b]))
  assert.equal(checkpoints.get(restored).width, width)
  assert.equal(restored.continuation.version, 2)
})
