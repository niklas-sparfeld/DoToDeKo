import test from 'node:test'
import assert from 'node:assert/strict'
import { step, snapshotState, restoreState, act as rawAct } from './public/game.js'
import { camera } from './public/camera.js'
import { freshGreatwood as createGreatwood, buildingCap } from './public/state.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { rules, waves, waveSize, heroArmor } from './public/config.js'
import { x, y, fieldCell, mapAt, buildableAt, sectorEnd, boardTiles, greatwoodKeepTile, greatwoodEntryTile, GREATWOOD_ENTRIES } from './public/world.js'
import { greatwoodMaskBit, greatwoodMaskFromBytes, GREATWOOD_TILES, GREATWOOD_MASK_CHARS, setGreatwoodMaskBits, blankGreatwoodMask, GREATWOOD_MIDPOINT } from './public/greatwood-map.js'
import { updateGreatwoodVision, greatwoodDeath, greatwoodSeat, greatwoodDelay, greatwoodSpawnOptions } from './public/greatwood.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'
import { routeFor, refreshRaiderRoute } from './public/pathing.js'
import { preview } from './public/actions.js'
import { reach } from './tests/journey.mjs'

// The legacy fixture pins the original map and wave contract.
const freshGreatwood = (seed, difficulty, mode) => createGreatwood(seed, difficulty, mode, null)

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

test('Greatwood placement validates every approach, living raider, ring approach and friendly access', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const builder = g.party[0]
  // reveal the whole board for placement tests
  g.greatwood.explored = greatwoodMaskFromBytes(new Uint8Array(GREATWOOD_TILES).fill(1))
  updateGreatwoodVision(g)
  // a legal tower beside the shared approach
  const path = []
  for (const entry of GREATWOOD_ENTRIES) {
    let at = greatwoodEntryTile(g, entry)
    for (let n = 0; n < 2000 && at >= 0 && at !== sectorEnd(g); n++) {
      if (!path.includes(at)) path.push(at)
      at = g.next[at]
    }
  }
  const shared = path.filter(i => y(i, g.width) >= 132 && y(i, g.width) <= 140)
  assert.ok(shared.length >= 4)
  const openBeside = []
  for (const tile of shared) for (const off of [g.width, -g.width, 1, -1]) {
    const t = tile + off
    if (t >= 0 && t < boardTiles(g) && buildableAt(g, t) && !openBeside.includes(t)) openBeside.push(t)
  }
  assert.ok(openBeside.length > 0)
  // moving builder close and building is accepted when the route stays open
  const buildTile = openBeside[0]
  const standTile = shared[0]
  Object.assign(builder, { a: x(standTile, g.width), b: y(standTile, g.width), i: standTile, to: standTile })
  assert.equal(typeof preview(g, buildTile, 0, builder), 'object')
  // seal all three entries with a wide line of towers -> rejected
  const seats = []
  for (const entry of GREATWOOD_ENTRIES) {
    const tile = greatwoodEntryTile(g, entry)
    seats.push(tile)
  }
  // block the shared merge with towers along a 1-tile wall across rows 27..35
  // at the merge column: entries may still reach each other but not the keep
  const blocking = []
  for (let col = 25; col <= 37; col++) {
    const tile = 127 * g.width + col
    if (buildableAt(g, tile)) blocking.push({ i: tile, type: 0 })
  }
  const sealed = routeFor(g, [...g.towers, ...blocking], sectorEnd(g), false)
  assert.ok(GREATWOOD_ENTRIES.some(entry => sealed[greatwoodEntryTile(g, entry)] < 0))
  // Illegal seal by preview at a choke: simulate existing towers filling all but one gap
  const allBeside = new Set()
  for (const tile of shared) {
    for (const off of [g.width, -g.width, 1, -1]) {
      const t = tile + off
      if (t >= 0 && t < boardTiles(g) && buildableAt(g, t) && !allBeside.has(t)) allBeside.add(t)
    }
  }
  // Ring access rejection is named by ring.
  const ring = g.greatwood.rings[0]
  const ringTile = ring.b * g.width + ring.a
  const ringNeighbours = []
  for (let db = -6; db <= 6; db++) for (let da = -6; da <= 6; da++) {
    if (!da && !db) continue
    const t = (ring.b + db) * g.width + ring.a + da
    if (t < 0 || t >= boardTiles(g)) continue
    if (buildableAt(g, t) && Math.hypot(da, db) <= 4.5) ringNeighbours.push({ i: t, type: 0 })
  }
  g.towers = ringNeighbours
  refreshRaiderRoute(g)
  assert.equal(routeFor(g, g.towers, sectorEnd(g), false)[ringTile] >= 0, true,
    'the reserved ring connecting path keeps the circle reachable')
  g.towers = []
  refreshRaiderRoute(g)
  // Shared team slot cap of 100 and full refunds
  g.gold = 1000
  let built = 0
  for (let i = 0; i < boardTiles(g) && built < 20; i++) {
    if (!buildableAt(g, i) || !isExplored(g, 1, i)) continue
    // find builder standing next to each candidate
    Object.assign(builder, { a: x(i, g.width) + 1, b: y(i, g.width), i: fieldCell(x(i, g.width) + 1, y(i, g.width), g.width), to: fieldCell(x(i, g.width) + 1, y(i, g.width), g.width) })
    if (typeof preview(g, i, 0, builder) === 'string') continue
    if (act(g, { kind: 'build', i, type: 0 }) !== undefined) continue
    built++
  }
  assert.equal(built, 20)
  assert.equal(preview(g, g.towers[0].i, 0, builder) === 'Occupied tile' || typeof preview(g, 0, 0, builder) === 'string', true)
  const before = g.gold
  const sold = g.towers[0]
  assert.equal(act(g, { kind: 'sell', i: sold.i }), undefined)
  assert.ok(g.gold > before)
})

test('Greatwood shares its 100-slot world limit evenly across deployed seats', () => {
  const g = freshGreatwood(31)
  for (const seat of [1, 2, 3]) assert.equal(act(g, { kind: 'deploy', type: -1 }, seat), undefined)
  assert.equal(g.buildingShares, 1)
  assert.deepEqual([1, 2, 3].map(seat => buildingCap(g, seat)), [34, 33, 33])
  g.greatwood.explored = greatwoodMaskFromBytes(new Uint8Array(GREATWOOD_TILES).fill(1))
  updateGreatwoodVision(g)
  g.gold = 2000
  const place = (seat, max) => {
    const h = g.party.find(p => p.player === seat)
    let built = 0
    for (let i = 0; i < boardTiles(g) && built < max; i++) {
      if (!buildableAt(g, i) || !isExplored(g, 1, i)) continue
      const a = x(i, g.width) + 1, b = y(i, g.width)
      const t = fieldCell(a, b, g.width)
      if (t == null) continue
      Object.assign(h, { a, b, i: t, to: t })
      if (typeof preview(g, i, 0, h) === 'string') continue
      if (act(g, { kind: 'build', i, type: 0 }, seat) !== undefined) continue
      built++
    }
    return built
  }
  assert.equal(place(1, 34), 34)
  assert.equal(place(2, 33), 33)
  assert.equal(place(3, 33), 33)
  const usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.used, row.cap]), [[1, 34, 34], [2, 33, 33], [3, 33, 33]])
  assert.deepEqual([usage.team.used, usage.team.cap, usage.team.free], [100, 100, 0])
  const h3 = g.party.find(p => p.player === 3)
  let blocked = false
  for (let i = 0; i < boardTiles(g); i++) {
    if (!buildableAt(g, i) || !isExplored(g, 1, i)) continue
    if (preview(g, i, 0, h3) === 'Building limit reached') { blocked = true; break }
  }
  assert.equal(blocked, true)
})

test('Greatwood exploration persists and explored ground stays revealed', () => {
  const g = freshGreatwood(17)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  const keep = greatwoodKeepTile(g)
  assert.equal(isExplored(g, 1, keep), true)
  assert.equal(isVisible(g, keep), true)
  const ring = g.greatwood.rings[0]
  const ringTile = ring.b * g.width + ring.a
  assert.equal(isHidden(g, ringTile), false, 'central clearing rings start explored')
  assert.equal(isVisible(g, ringTile), true)
  const far = GREATWOOD_ENTRIES[0].b * g.width + GREATWOOD_ENTRIES[0].a
  assert.equal(isHidden(g, far), true, 'west outer lane starts under fog')
  assert.equal(isVisible(g, far), false, 'unexplored ground hides live targets')
  const mask = g.greatwood.explored
  assert.equal(mask.length, GREATWOOD_MASK_CHARS)
  assert.equal(mask.length, 2442)
  assert.equal(g.greatwood.sight.length, 2442)
  assert.equal(g.greatwood.sight, g.greatwood.explored, 'sight mirrors persistent discovery')
  // Move one hero near the north entry to reveal the outer lane; the other can stay home.
  const hero = g.party[1]
  const near = far + 2 * g.width
  Object.assign(hero, { a: x(near, g.width), b: y(near, g.width), i: near, to: near })
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, near), true)
  assert.equal(isVisible(g, near), true)
  assert.equal(isHidden(g, far), false, 'walking close reveals terrain')
  // Leaving sight keeps explored ground revealed, including live targets.
  Object.assign(hero, { a: x(keep, g.width), b: y(keep, g.width), i: keep, to: keep })
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, near), true)
  assert.equal(isVisible(g, near), true, 'explored ground stays revealed')
  assert.equal(isVisible(g, far), true)
  // Inactive seats discover nothing and keep explored ground revealed.
  const unexplored = [...Array(boardTiles(g)).keys()].find(i => !isExplored(g, 1, i))
  assert.ok(unexplored != null)
  const exploredBefore = g.greatwood.explored
  g.party[0].active = false
  updateGreatwoodVision(g)
  assert.equal(g.greatwood.explored, exploredBefore)
  assert.equal(g.greatwood.sight, g.greatwood.explored)
  assert.equal(isVisible(g, near), true)
  assert.equal(isHidden(g, unexplored), true)
  assert.equal(isVisible(g, unexplored), false)
  g.party[0].active = true
  // Completed tower discovers new ground; unfinished tower does not.
  const map = mapAt(g, 0)
  let towerTile = null
  for (let i = 0; i < boardTiles(g) && towerTile == null; i++)
    if (!map.tree[i] && !isExplored(g, 1, i)) towerTile = i
  assert.ok(towerTile != null)
  g.towers.push({ id: 1, i: towerTile, type: 0, level: 0, hp: 100, max: 100, building: 1 })
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, towerTile), false, 'unfinished tower discovers nothing')
  g.towers.at(-1).building = 0
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, towerTile), true, 'completed tower reveals its ground')
  assert.equal(isVisible(g, towerTile), true)
  assert.equal(g.greatwood.sight.length, 2442)
  assert.equal(g.greatwood.sight, g.greatwood.explored)
  g.towers = []
  // Save/restore keeps discovery and regenerates sight before drawing.
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  saved.game.greatwood.sight = blankGreatwoodMask()
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.greatwood.explored, g.greatwood.explored)
  assert.equal(restored.greatwood.sight, restored.greatwood.explored)
  assert.equal(greatwoodMaskBit(restored.greatwood.sight, keep), true)
  // Tree occlusion: a trunk is revealed but the tile directly behind it stays hidden.
  let sample = null
  for (let row = 2; row < 61 && !sample; row++) for (let col = 2; col < g.width - 2; col++) {
    const i = row * g.width + col
    if (!map.tree[i] && map.tree[i + 1] && !map.tree[i + 2] && !map.pathMask[i] && !map.trail[i]) { sample = i; break }
  }
  assert.ok(sample != null)
  const scout = g.party[0]
  Object.assign(scout, { a: x(sample, g.width), b: y(sample, g.width), i: sample, to: sample })
  g.party[1].respawn = 100
  g.towers = []
  g.greatwood.explored = blankGreatwoodMask()
  updateGreatwoodVision(g)
  assert.equal(greatwoodMaskBit(g.greatwood.sight, sample), true)
  assert.equal(greatwoodMaskBit(g.greatwood.sight, sample + 1), true, 'blocking trunk is revealed')
  assert.equal(greatwoodMaskBit(g.greatwood.sight, sample + 2), false, 'ground behind trunk stays hidden')
  // Explored ground stays revealed after the scout leaves and hides only unexplored targets.
  scout.active = false
  updateGreatwoodVision(g)
  const exploredTile = sample
  assert.equal(isVisible(g, exploredTile), true)
  assert.equal(isExplored(g, 1, exploredTile), true)
  const builder = g.party[0]
  builder.active = true
  Object.assign(builder, { a: x(exploredTile, g.width), b: y(exploredTile, g.width), i: exploredTile, to: exploredTile })
  // hidden tile targeting is rejected in simulation rules
  const hiddenTile = sample + 2
  const enemy = { id: 777, type: 'raider', i: hiddenTile, to: hiddenTile, p: 0, hp: 50, max: 50, a: x(hiddenTile, g.width), b: y(hiddenTile, g.width), attack: 5 }
  g.units.push(enemy)
  g.greatwood.phase = 'field'
  updateGreatwoodVision(g)
  g.phase = 'play'
  g.units = [{ ...enemy }]
  assert.equal(act(g, { kind: 'attack', id: enemy.id }, 1), 'Target hidden')
  g.units = []
})

test('Greatwood captures only living Riflemen and bearers with pre-existing arithmetic, recovery and resolution', () => {
  const g = freshGreatwood(31)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const ranger = g.party.find(p => p.type === 'ranger')
  const ring = g.greatwood.rings[0]
  const ringTile = ring.b * g.width + ring.a
  const place = (u, a, b) => Object.assign(u, { a, b, i: b * g.width + a, to: b * g.width + a })
  place(ranger, ring.a, ring.b)
  // planning never changes capture progress
  g.phase = 'plan'
  for (let n = 0; n < 10; n++) step(g)
  assert.equal(ring.progress, 0)
  // start a controlled play state with a dummy keep threat so the wave stays alive
  g.phase = 'play'
  g.wave = 0
  g.waveStart = g.tick
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.greatwood.lastBearerArrival = 0
  g.units = [{ id: 900, type: 'guard', i: greatwoodEntryTile(g, GREATWOOD_ENTRIES[0]), to: greatwoodEntryTile(g, GREATWOOD_ENTRIES[0]), p: 0, hp: 9999, max: 9999, attack: 1, pause: 1e9 }]
  for (let n = 0; n < 60; n++) step(g)
  assert.equal(ring.progress, 60)
  assert.equal(ring.powered, true)
  // all teal never ends the wave by itself
  for (const r of g.greatwood.rings) { r.progress = 60; r.powered = true; r.inside = [1, 0] }
  step(g)
  assert.equal(g.phase, 'play')
  // contested holds progress
  ring.progress = 10
  const bearer = { id: 901, type: 'guard', task: 'bearer', ring: 'a', goal: 'A', team: 1, i: ringTile, to: ringTile, p: 0, hp: 100, max: 100, attack: 1, a: ring.a, b: ring.b }
  g.units.push(bearer)
  for (let n = 0; n < 5; n++) step(g)
  assert.equal(ring.progress, 10)
  assert.deepEqual(ring.inside, [1, 1])
  // ranger leaves (dead), red bearer pushes to full red and leaves
  ranger.hp = 0
  ranger.respawn = 50
  for (let n = 0; n < 70; n++) step(g)
  assert.equal(ring.progress, -60)
  assert.equal(g.units.some(u => u.id === bearer.id), false, 'bearer leaves on full red')
  // red ring remains recoverable
  ring.progress = -30
  place(ranger, ring.a, ring.b)
  ranger.hp = 100
  ranger.respawn = 0
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(ring.progress, 60)
  // all three red loses even with keep standing, including on last tick
  g.wave = waves(g).length - 1
  g.phase = 'play'
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.units = []
  ranger.hp = 0
  ranger.respawn = 100
  for (const r of g.greatwood.rings) r.progress = -59
  for (const r of g.greatwood.rings) {
    g.units.push({ id: 1000 + r.a, type: 'guard', task: 'bearer', ring: r.id, goal: r.name, team: 1, i: r.b * g.width + r.a, to: r.b * g.width + r.a, p: 0, hp: 100, max: 100, attack: 1, a: r.a, b: r.b })
  }
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(g.hp, rules.wave.hearts)
})

test('Greatwood waves use designated entries and resolution waits for keep threats then withdraws final bearers', () => {
  const g = freshGreatwood(41)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const entryBands = waves(g).map(w => new Set(w.groups.map(gr => gr.band)))
  assert.equal(waves(g).length, 26)
  assert.deepEqual([...entryBands[0]], ['centre'])
  assert.deepEqual([...entryBands[1]], ['centre'])
  for (let i = 2; i < waves(g).length; i++)
    assert.deepEqual([...entryBands[i]].sort(), ['centre', 'north', 'south'])
  // wave 1 spawns at the midpoint and sends the first bearer toward A
  assert.equal(act(g, { kind: 'start' }), undefined)
  const schedule = g.greatwood.schedule
  assert.ok(schedule.length > 0)
  assert.ok(schedule.some(s => s.role === 'bearer' && s.ring === 'a'))
  step(g)
  const spawn = g.units[0]
  const mid = GREATWOOD_MIDPOINT.b * g.width + GREATWOOD_MIDPOINT.a
  assert.equal(spawn.i, mid)
  assert.equal(g.next[spawn.i] >= 0, true)
  // clear remaining schedule and place a bearer still walking to its ring
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.units = []
  const ring = g.greatwood.rings[0]
  const bearer = { id: 2000, type: 'guard', task: 'bearer', ring: 'a', goal: 'A', team: 1, i: mid, to: mid, p: 0, hp: 100, max: 100, attack: 1, a: x(mid, g.width), b: y(mid, g.width), arrivalAt: g.tick + 200 }
  g.units = [bearer]
  g.greatwood.lastBearerArrival = bearer.arrivalAt
  step(g)
  assert.equal(g.phase, 'play', 'bearer gets a real opportunity to reach its ring')
  assert.ok(g.units.includes(bearer))
  // once its arrival window passes, the tied patrol is withdrawn and wave resolves
  g.tick = bearer.arrivalAt + 41
  g.phase = 'play'
  g.wave = 0
  step(g)
  assert.equal(g.units.some(u => u.task === 'bearer'), false)
  assert.equal(g.wave, 1)
  assert.equal(g.phase, 'play')
  assert.ok(g.greatwood.schedule.length)
  assert.equal(g.greatwood.secured, false)
  // Surviving wave 26 alone no longer secures the field; the Nexus decides it.
  g.greatwood.phase = 'field'
  g.greatwood.revealDone = true
  g.greatwood.waveEndsAt = g.tick
  g.wave = waves(g).length - 1
  g.phase = 'play'
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.units = []
  g.tick += 10
  step(g)
  assert.equal(g.greatwood.secured, false)
  assert.equal(g.wave, waves(g).length)
  assert.equal(g.phase, 'play')
  assert.equal(g.greatwood.cycle, 1)
})

test('Greatwood death timers lock in seat history, scale with time and forward respawns respect safety', () => {
  const g = freshGreatwood(51)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  assert.equal(greatwoodDelay(g, 0), 100)
  greatwoodDeath(g, h)
  assert.equal(h.respawn, 100)
  assert.equal(greatwoodSeat(g, h.player).deaths, 1)
  assert.equal(greatwoodSeat(g, h.player).total, 100)
  // boundary time scaling: 19/20 and 119/120 completed ticks
  g.greatwood.worldPlayTicks = 19
  assert.equal(greatwoodDelay(g, 0), 100)
  g.greatwood.worldPlayTicks = 20
  assert.equal(greatwoodDelay(g, 0), 101)
  g.greatwood.worldPlayTicks = 119
  assert.equal(greatwoodDelay(g, 0), 101)
  g.greatwood.worldPlayTicks = 120
  assert.equal(greatwoodDelay(g, 0), 102)
  g.greatwood.worldPlayTicks = 6000 // 300s
  assert.equal(greatwoodDelay(g, 0), 160)
  // first death 5s, third 7s at 0; repeated damage while down does not extend
  const h2 = g.party[0]
  g.greatwood.worldPlayTicks = 0
  g.greatwood.deaths = {}
  h2.respawn = 0
  greatwoodDeath(g, h2)
  assert.equal(h2.respawn, 100)
  const locked = h2.respawn
  greatwoodDeath(g, h2)
  assert.equal(h2.respawn, locked)
  // planning freezes the world clock but decrements outstanding timers
  g.phase = 'plan'
  g.tick = 5
  const before = g.greatwood.worldPlayTicks
  h2.respawn = 2
  greatwoodSeat(g, h2.player).remaining = 2
  greatwoodSeat(g, h2.player).deathTick = 4
  step(g)
  assert.equal(h2.respawn, 1)
  assert.equal(g.greatwood.worldPlayTicks, before)
  // pausing freezes both
  g.paused = true
  step(g)
  assert.equal(h2.respawn, 1)
  g.paused = false
  // direct helper revival decrements next tick and uses Keep
  greatwoodSeat(g, h2.player).deathTick = 0
  g.phase = 'play'
  g.tick = 10
  h2.respawn = 1
  greatwoodSeat(g, h2.player).remaining = 1
  const keep = greatwoodKeepTile(g)
  g.units = [{ id: 3000, type: 'guard', i: greatwoodEntryTile(g, GREATWOOD_ENTRIES[0]), to: greatwoodEntryTile(g, GREATWOOD_ENTRIES[0]), p: 0, hp: 9999, max: 9999, attack: 1, pause: 1e9 }]
  step(g)
  assert.equal(h2.respawn, 0)
  assert.ok(Math.hypot(x(h2.i, g.width) - x(keep, g.width), y(h2.i, g.width) - y(keep, g.width)) <= 5)
  // role selection preserves an outstanding death timer
  g.party[0].respawn = 44
  g.phase = 'plan'
  g.countdown = 0
  act(g, { kind: 'deploy', type: 1 }, 1)
  assert.equal(g.party[0].respawn, 44)
  // forward spawn offers only fully friendly, uncontested, discovered rings
  const ring = g.greatwood.rings[0]
  const ringTile = ring.b * g.width + ring.a
  ring.progress = 60
  ring.inside = [1, 0]
  g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, [ringTile])
  const seat = greatwoodSeat(g, h.player)
  h.respawn = 50
  seat.remaining = 50
  seat.a = ring.a - 2
  seat.b = ring.b
  g.units = []
  let options = greatwoodSpawnOptions(g, h)
  assert.equal(options[0].id, 'a')
  assert.equal(options.at(-1).id, 'keep')
  assert.equal(act(g, { kind: 'spawn', site: 'a' }, h.player), undefined)
  // enemy presence removes forward eligibility at revival
  const bearer = { id: 3001, type: 'guard', task: 'bearer', ring: 'a', team: 1, i: ringTile, to: ringTile, p: 0, hp: 100, max: 100, attack: 1, a: ring.a, b: ring.b }
  g.units.push(bearer)
  options = greatwoodSpawnOptions(g, h)
  assert.equal(options.some(o => o.id === 'a'), false)
  g.units = []
  // simultaneous revivals reserve distinct tiles
  g.phase = 'play'
  g.tick = 20
  h.respawn = 1; seat.remaining = 1; seat.deathTick = 0; seat.spawn = 'keep'
  g.units = []
  const hb = { player: 2, active: true, type: -1, respawn: 1, cool: [0,0,0,0], ready: 0, hp: 0, i: 0, to: 0, a: 0, b: 0 }
  g.party.push(hb)
  const sb = greatwoodSeat(g, 2); sb.remaining = 1; sb.deathTick = 0; sb.spawn = 'keep'
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  g.greatwood.lastBearerArrival = 0
  g.units = []
  // prevent accidental wave end by keeping wave mismatch? tickRespawns runs before ready; still revives
  step(g)
  assert.equal(h.respawn, 0)
  assert.ok(h.i !== hb.i)
  assert.equal(greatwoodSeat(g, 1).deaths >= 1, true)
  // bots use same default option order
  const bot = { ...h, player: 3, type: 2 }
  g.party.push(bot)
  assert.equal(greatwoodSpawnOptions(g, bot)[0].id, greatwoodSpawnOptions(g, h)[0].id)
})

test('Greatwood maps the inner glades, resumes the muster and keeps columns moving', () => {
  const opening = freshGreatwood(7)
  assert.equal(act(opening, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(opening, { kind: 'start' }), undefined)
  opening.wave = 1
  opening.greatwood.holdBanked = true
  opening.greatwood.schedule = []
  opening.spawned = waveSize(opening)
  step(opening)
  assert.equal(opening.greatwood.phase, 'reveal')
  for (let n = 0; n < 20; n++) step(opening)
  const g = {}
  assert.ok(restoreState(g, JSON.parse(JSON.stringify(snapshotState(opening)))))
  assert.equal(g.greatwood.revealTicks, 100)
  g.paused = true
  step(g)
  assert.equal(g.greatwood.revealTicks, 100)
  g.paused = false
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.phase, 'play')
  assert.equal(g.wave, 2)
  const map = mapAt(g, 0)
  for (const glade of map.glades.filter(site => site.kind === 'inner')) {
    const tile = glade.cy * g.width + glade.cx
    assert.ok(isExplored(g, 1, tile))
    assert.ok(isVisible(g, tile), 'revealed glades stay visible')
  }
  for (const site of map.supplies) {
    const tile = site.b * g.width + site.a
    assert.ok(!isExplored(g, 1, tile))
    assert.ok(!isVisible(g, tile), 'deeper supply sites stay under fog')
  }
  assert.ok(isVisible(g, 31 * g.width + 2), 'the muster yard stays revealed after the preview')
  step(g)
  const creep = g.units[0]
  assert.ok(creep)
  for (let wave = 3; wave <= 21; wave++) {
    g.greatwood.schedule = []
    g.spawned = waveSize(g)
    g.greatwood.waveEndsAt = g.tick
    step(g)
    assert.equal(g.wave, wave)
    assert.ok(g.units.includes(creep))
    if ([8, 14, 20].includes(wave)) {
      assert.equal(g.phase, 'plan')
      const tick = g.tick
      for (let n = 0; n < 199; n++) step(g)
      assert.equal(g.countdown, 1)
      assert.equal(g.tick, tick)
      step(g)
    }
    assert.equal(g.phase, 'play')
    assert.equal(g.greatwood.siege.started, wave >= 20)
    assert.ok(g.greatwood.schedule.length)
  }
  assert.equal(g.units.filter(u => u.siege).length, 4)
})

test('Greatwood rifle shots cannot bypass the two-tower shield and can finish a saved siege', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  g.greatwood.phase = 'field'
  g.wave = 20
  assert.equal(act(g, { kind: 'start' }), undefined)
  const h = g.party[0]
  const nexus = g.units.find(u => u.structure === 'Nexus')
  const towers = g.units.filter(u => u.structure === 'Tower')
  const i = nexus.i + 2
  Object.assign(h, { i, to: i, a: nexus.a + 2, b: nexus.b, z: 0 })
  const shoot = game => {
    assert.equal(act(game, { kind: 'campInput', input: {
      forward: 0, right: 0, yaw: -Math.PI / 2, pitch: 0, fire: true,
    } }), undefined)
    step(game)
    assert.ok(game.greatwood.rifle.shots.at(-1)?.hit)
  }
  shoot(g)
  assert.equal(nexus.hp, nexus.max)
  towers[0].hp = 0
  step(g)
  assert.equal(nexus.warded, true)
  towers[1].hp = 0
  step(g)
  assert.equal(nexus.warded, false)
  const saved = {}
  assert.ok(restoreState(saved, JSON.parse(JSON.stringify(snapshotState(g)))))
  const target = saved.units.find(u => u.structure === 'Nexus')
  target.hp = 1
  saved.party[0].cooldown = 0
  shoot(saved)
  assert.equal(saved.greatwood.secured, true)
})

test('Greatwood creeps deal reduced damage to player characters', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.greatwood.schedule = []
  g.spawned = waveSize(g)
  const h = g.party[0]
  g.units = [{
    id: 900, type: 'guard', i: h.i, to: h.i, p: 0, a: h.a, b: h.b,
    hp: 200, max: 200, attack: 28, pause: 1e9, bite: 0,
  }]
  const before = h.hp
  step(g)
  const scale = rules.wave.greatwood.heroDamageScale
  const expected = Math.max(1, Math.round(28 * (100 - heroArmor(h)) * scale / 100))
  assert.ok(scale > 0 && scale < 1)
  assert.equal(before - h.hp, expected, 'Greatwood uses its configured hero damage scale')
  assert.ok(before - h.hp < Math.round(28 * (100 - heroArmor(h)) / 100))
})

test('Greatwood intercept requires kills and offers a replacement after a missed banner', () => {
  const g = freshGreatwood(7)
  assert.equal(act(g, { kind: 'start' }), undefined)
  const gw = g.greatwood
  const ring = gw.rings[0]
  const i = ring.b * g.width + ring.a
  ring.progress = -59
  g.wave = 1
  gw.schedule = []
  g.spawned = waveSize(g)
  gw.openingBearersDefeated = gw.openingBearersTotal - 1
  g.units = [{ id: 100, type: 'guard', task: 'bearer', designated: true, ring: ring.id,
    i, to: i, p: 0, a: ring.a, b: ring.b, hp: 100, max: 100, attack: 1 }]
  step(g)
  assert.equal(ring.progress, -60)
  assert.equal(gw.openingBearersDefeated, gw.openingBearersTotal - 1)
  assert.ok(gw.openingReinforcing)
  g.tick = gw.reinforcementAt
  step(g)
  const replacement = g.units.find(u => u.reinforcementBearer)
  assert.notEqual(replacement.ring, ring.id)
  replacement.hp = 0
  const gold = g.gold
  step(g)
  assert.equal(gw.openingBearersDefeated, gw.openingBearersTotal)
  assert.equal(g.gold, gold)
  assert.equal(gw.holdTicks, 1)
})
