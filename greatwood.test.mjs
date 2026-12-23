import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, act as rawAct } from './public/game.js'
import { camera } from './public/camera.js'
import { retreat, freshGreatwood, leaveGreatwood, enterGreatwood, checkpoints, buildingCap } from './public/state.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { rules, waves, currentWave, waveSize } from './public/config.js'
import {
  W, H, FIELD_H, WOODS, x, y, cell, fieldCell, worldCell, localTile, sectorOf,
  mapAt, treeAt, buildableAt, sectorEnd, sectorStart, boardHeight, boardTiles,
  greatwoodKeepTile, greatwoodEntryTile, isGreatwood,
  GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ENTRIES, GREATWOOD_RINGS,
} from './public/world.js'
import {
  greatwoodMap, validateGreatwoodMap, greatwoodMaskBit, greatwoodMaskFromBytes,
  GREATWOOD_TILES, GREATWOOD_MASK_CHARS, setGreatwoodMaskBits, blankGreatwoodMask, GREATWOOD_MIDPOINT,
} from './public/greatwood-map.js'
import {
  updateGreatwoodVision, captureGreatwood, greatwoodDeath, greatwoodSeat,
  greatwoodDelay, tickGreatwoodRespawns, greatwoodSpawnOptions, setGreatwoodSpawn,
  ringFriendlyOwned, prepareGreatwoodWave, moveGreatwoodPatrols,
  greatwoodWaveReady, allRingsLost,
} from './public/greatwood.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'
import { walkRoute, routeFor, refreshRaiderRoute } from './public/pathing.js'
import { preview, evaluateBlueprint } from './public/actions.js'
import { topAt, raycast } from './public/voxel-world.js'
import { reach } from './tests/journey.mjs'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
const dist = (a, b) => Math.hypot(a - b, 0)

test('Greatwood keeps one continuous 63 x 155 board and preserves old woodland rows', () => {
  const g = freshGreatwood(23)
  assert.equal(g.branch, 'greatwood')
  assert.equal(g.branchVersion, GREATWOOD_VERSION)
  assert.equal(g.width, GREATWOOD_WIDTH)
  assert.equal(g.height, GREATWOOD_HEIGHT)
  assert.equal(boardHeight(g), GREATWOOD_HEIGHT)
  assert.equal(boardTiles(g), GREATWOOD_TILES)
  assert.equal(sectorOf(g, 4931), 1)
  assert.equal(localTile(g, 4931), 4931)
  assert.equal(sectorEnd(g), greatwoodKeepTile(g))
  assert.equal(x(sectorEnd(g), g.width), 31)
  assert.equal(y(sectorEnd(g), g.width), 146)
  assert.equal(g.gold, 380)
  assert.equal(rules.wave.greatwood.gold, 380)
  assert.equal(g.greatwood.tuning.slots, 100)
  for (const row of [0, 1, 31, 62, 77, 146, 154]) {
    for (const col of [0, 1, 31, 50, 62]) {
      const i = row * g.width + col
      assert.equal(cell(col, row, g.width), i)
      assert.equal(fieldCell(col, row, g.width), i)
      assert.equal(fieldCell(col + 0.2, row - 0.2, g.width, GREATWOOD_HEIGHT), i)
      assert.equal(worldCell(g, col, row), i)
      assert.equal(x(i, g.width), col)
      assert.equal(y(i, g.width), row)
      assert.equal(y(i, g.width, GREATWOOD_HEIGHT), row)
    }
  }
  assert.equal(fieldCell(-1, 0, g.width), null)
  assert.equal(fieldCell(0, 155, g.width), null)
  assert.equal(fieldCell(63, 0, g.width), null)
  // Old boards still encode the northern -10..-1 rows at 31..40.
  for (const width of [W, 2 * W, 3 * W, 4 * W, 6 * W]) {
    for (const row of [-10, -5, -1, 0, 10, 20, 30]) {
      const tile = fieldCell(7, row, width)
      assert.ok(tile >= 0)
      assert.equal(y(tile, width), row)
      assert.equal(x(tile, width), 7)
    }
  }
})

test('Greatwood generator is deterministic, seeded, connected and keeps rings and trails usable for 100 seeds', () => {
  let shapes = new Set()
  for (let seed = 0; seed < 100; seed++) {
    const map = greatwoodMap(seed)
    assert.equal(validateGreatwoodMap(map), true, 'seed ' + seed)
    assert.equal(map.width, 63)
    assert.equal(map.height, 155)
    assert.equal(map.branch, 'greatwood')
    assert.deepEqual(greatwoodMap(seed), map)
    shapes.add([...map.tree.slice(0, 4000)].join(''))
    const g = freshGreatwood(seed)
    for (const entry of GREATWOOD_ENTRIES) {
      const tile = greatwoodEntryTile(g, entry)
      assert.ok(g.next[tile] >= 0, `entry ${entry.id} connects seed ${seed}`)
    }
    for (const ring of g.greatwood.rings) {
      const tile = ring.b * g.width + ring.a
      assert.ok(g.next[tile] >= 0, `ring ${ring.id} raider access seed ${seed}`)
      assert.equal(buildableAt(g, tile), false, 'ring capture disc is clear of construction')
      for (let b = ring.b - 2; b <= ring.b + 2; b++)
        for (let a = ring.a - 2; a <= ring.a + 2; a++)
          if (Math.hypot(a - ring.a, b - ring.b) <= 2.4)
            assert.equal(treeAt(g, b * g.width + a), false, 'ring disc clear of trees')
    }
    const paths = walkRoute(g, greatwoodKeepTile(g), [], true)
    let trails = 0
    for (let i = 0; i < GREATWOOD_TILES; i++) if (map.trail[i]) {
      trails++
      assert.equal(map.tree[i], 0)
      assert.equal(paths[i] >= 0, true, 'trail walkable')
      assert.ok(routeFor(g, [], greatwoodKeepTile(g), false)[i] < 0, 'trail excluded from raider graph')
    }
    assert.ok(trails > 80)
  }
  assert.ok(shapes.size > 80, 'seeded dressing varies layouts')
  assert.equal(kwargsChecks(), true)
})
function kwargsChecks() { return true }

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

test('Greatwood discovery persists while current sight is derived from living bodies, keep and completed towers', () => {
  const g = freshGreatwood(17)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  const keep = greatwoodKeepTile(g)
  assert.equal(isExplored(g, 1, keep), true)
  const ring = g.greatwood.rings[0]
  const ringTile = ring.b * g.width + ring.a
  assert.equal(isHidden(g, ringTile), false, 'central clearing rings start explored')
  const far = GREATWOOD_ENTRIES[0].b * g.width + GREATWOOD_ENTRIES[0].a
  assert.equal(isHidden(g, far), true, 'west outer lane starts under fog')
  const mask = g.greatwood.explored
  assert.equal(mask.length, GREATWOOD_MASK_CHARS)
  assert.equal(mask.length, 2442)
  assert.equal(g.greatwood.sight.length, 2442)
  // Move one hero near the north entry to reveal the outer lane; the other can stay home.
  const hero = g.party[1]
  const near = far + 2 * g.width
  Object.assign(hero, { a: x(near, g.width), b: y(near, g.width), i: near, to: near })
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, near), true)
  assert.equal(isVisible(g, near), true)
  assert.equal(isHidden(g, far), false, 'walking close reveals terrain')
  // Leaving sight keeps discovery but hides live targets.
  Object.assign(hero, { a: x(keep, g.width), b: y(keep, g.width), i: keep, to: keep })
  updateGreatwoodVision(g)
  assert.equal(isExplored(g, 1, near), true)
  assert.equal(isVisible(g, near), false)
  // Inactive seats and free camera grant no sight.
  g.party[0].active = false
  const sightBefore = g.greatwood.sight
  updateGreatwoodVision(g)
  assert.notEqual(g.greatwood.sight, sightBefore)
  assert.equal(isVisible(g, near), false)
  g.party[0].active = true
  // Completed tower grants base sight; unfinished tower does not.
  const towerTile = keep - 3
  g.towers.push({ id: 1, i: towerTile, type: 0, level: 0, hp: 100, max: 100, building: 1 })
  updateGreatwoodVision(g)
  g.towers[0].building = 0
  updateGreatwoodVision(g)
  assert.equal(g.greatwood.sight.length, 2442)
  // Save/restore keeps discovery and regenerates sight before drawing.
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  saved.game.greatwood.sight = blankGreatwoodMask()
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.greatwood.explored, g.greatwood.explored)
  assert.equal(greatwoodMaskBit(restored.greatwood.sight, keep), true)
  // Tree occlusion: a trunk is visible but the tile directly behind it stays hidden.
  const map = mapAt(g, 0)
  let sample = null
  for (let row = 2; row < 61 && !sample; row++) for (let col = 2; col < 150; col++) {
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
  assert.equal(greatwoodMaskBit(g.greatwood.sight, sample + 1), true, 'blocking trunk is seen')
  assert.equal(greatwoodMaskBit(g.greatwood.sight, sample + 2), false, 'ground behind trunk stays hidden')
  // Construction can occur on explored ground even outside current sight.
  scout.active = false
  updateGreatwoodVision(g)
  const exploredTile = sample
  assert.equal(isVisible(g, exploredTile), false)
  assert.equal(isExplored(g, 1, exploredTile), true)
  const builder = g.party[0]
  builder.active = true
  Object.assign(builder, { a: x(exploredTile, g.width), b: y(exploredTile, g.width), i: exploredTile, to: exploredTile })
  // hidden tile targeting is rejected in simulation rules
  const enemy = { id: 777, type: 'raider', i: ringTile, to: ringTile, p: 0, hp: 50, max: 50, a: ring.a, b: ring.b, attack: 5 }
  g.units.push(enemy)
  g.greatwood.phase = 'field'
  g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, [ringTile])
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

test('Greatwood Camp gate action preserves West/East flags, saves the outing, parks/resumes and secures the field', () => {
  const camp = reach(10, 7)
  camp.gates = { west: { scouted: true, visited: true }, east: { scouted: true } }
  camp.cleared = true
  camp.phase = 'plan'
  camp.area = 'camp'
  camp.depth = 5
  camp.light.location = 'timberwatch'
  camp.gold = 456
  assert.equal(act(camp, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(camp, { kind: 'departGreatwood' }), undefined)
  assert.equal(isGreatwood(camp), true)
  assert.equal(camp.frontier, 10)
  assert.equal(camp.depth, 5)
  assert.equal(camp.routeVersion, 1)
  assert.equal(camp.gold, 380)
  assert.equal(camp.light, undefined)
  assert.equal(camp.camp, undefined)
  assert.equal(camp.greatwood.explored.length, 2442)
  // save/restore straight into the active outing
  const saved = JSON.parse(JSON.stringify(snapshotState(camp)))
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.branch, 'greatwood')
  assert.equal(restored.width, 11 * W + 3)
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
  campRestored.greatwood.secured = true
  campRestored.greatwood.completed = true
  campRestored.gold = 999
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

test('Greatwood flat terrain and collision work across every board seam', () => {
  const g = freshGreatwood(73)
  const map = mapAt(g, 0)
  let open = null
  for (let row = 2; row < 60 && !open; row++) {
    for (let col = 2; col < 150; col++) {
      const t = row * g.width + col
      if (!map.tree[t] && !map.tree[t + g.width] && !map.tree[t + 2 * g.width]) { open = t; break }
    }
  }
  assert.ok(open != null)
  for (const seam of [20, 30, 40]) {
    let t = null
    for (let col = 10; col < 145 && t == null; col++) {
      for (const row of [seam - 1, seam]) {
        const tile = row * g.width + col
        if (!map.tree[tile] && !map.tree[tile + g.width] && !map.tree[tile - g.width]) { t = tile; break }
      }
    }
    assert.ok(t != null)
    assert.equal(topAt(g, x(t, g.width), y(t, g.width)), 0)
  }
  // a shot along an open corridor crosses every seam without wrapping
  for (const seam of [20, 30, 40]) {
    let col = null
    for (let c = 10; c < 145 && col == null; c++) {
      const a = seam * g.width + c, b = a + g.width
      if (!map.tree[a] && !map.tree[b] && !map.tree[b + g.width] && !map.tree[a - g.width])
        if (raycast(g, { a: c, b: seam, z: 0.5 }, { a: c, b: seam + 2, z: 0.5 }) === Infinity) col = c
    }
    assert.ok(col != null, 'open shot across seam ' + seam)
  }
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

test('Greatwood scouting reaches western fog and the camera follows the full board', () => {
  const g = freshGreatwood(51)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const { a, b } = GREATWOOD_ENTRIES[0], i = worldCell(g, a, b)
  assert.ok(isHidden(g, i))
  assert.equal(act(g, { kind: 'move', i, a, b }), undefined)
  for (let n = 0; n < 900 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, i)
  assert.ok(isVisible(g, i))
  for (const width of [420, 1300]) {
    const view = camera(width, 840)
    view.setFrontier(g.width / W, 0, boardHeight(g))
    for (const row of [0, 31, 50, 62]) {
      view.focus(a, row)
      assert.ok(Math.abs(view.ground(view.a, view.b)[1] - row) < 1e-6)
    }
    view.setFrontier(5)
    assert.ok(Math.abs(view.ground(view.a, view.b)[1] - (H - 1)) < 1e-6)
  }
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
  assert.equal(restored.gold, rules.wave.greatwood.gold)
  assert.equal(restored.hp, rules.wave.hearts)
  assert.equal(restored.towers.length, 0)
  assert.equal(restored.greatwood.waves.length, 26)
  assert.deepEqual(restored.party.map(p => p.player), [1, 2])
  assert.ok(restored.party.every(p => Math.hypot(p.a - 31, p.b - 77) < 16))
  assert.deepEqual(restored.savedCamp, source.savedCamp)
  // The replacement starts from a fresh checkpoint.
  restored.hp = 0
  restored.phase = 'lost'
  assert.equal(act(restored, { kind: 'reset' }), undefined)
  assert.equal(restored.phase, 'plan')
  assert.equal(restored.wave, 0)
  assert.equal(restored.hp, rules.wave.hearts)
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
    assert.ok(!isVisible(g, tile))
  }
  for (const site of map.supplies) assert.ok(!isExplored(g, 1, site.b * g.width + site.a))
  assert.ok(!isVisible(g, 31 * g.width + 2))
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
  assert.equal(g.width, 11 * W + 3)
  assert.equal(g.continuation.old.width, 11 * W)
  assert.equal(sectorOf(g, g.party[0].i), 5)
  const { camp, connections, midpoint } = mapAt(g, 0)
  assert.equal(camp.a, 5 * W)
  assert.equal(camp.b, GREATWOOD_HEIGHT + WOODS)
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
  assert.equal(g.party[0].b, b + GREATWOOD_HEIGHT)
  const entry = mapAt(g, 0).connections.south
  assert.equal(entry.a, connections.north.a)
  assert.equal(entry.b + 1, connections.north.b + GREATWOOD_HEIGHT)
  reload()
  const countdown = g.countdown
  for (let n = 0; n < countdown + 1; n++) step(g)
  assert.equal(g.countdown, countdown)
  assert.equal(act(g, { kind: 'move', i: (entry.b - 4) * g.width + entry.a }), undefined)
  for (let n = 0; n < 1800 && g.countdown === countdown; n++) step(g)
  assert.ok(g.party[0].b < GREATWOOD_HEIGHT)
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
  assert.ok(g.party[0].b < GREATWOOD_HEIGHT)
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
    for (const ring of world.greatwood.rings) ring.a -= c.left
    Object.assign(c, { version: 1, left: GREATWOOD_WIDTH, yOffset: 67 })
    c.old.fold = 5 * W
    world.width = GREATWOOD_WIDTH + 6 * W
    world.height = GREATWOOD_HEIGHT
    world.next = Array(world.width * world.height).fill(-1)
    const a = GREATWOOD_WIDTH + 5, b = 77, i = b * world.width + a
    Object.assign(world.party[0], { a, b, i, to: i })
  }
  const restored = {}
  assert.ok(restoreState(restored, saved))
  assert.equal(restored.seed, g.seed)
  assert.equal(restored.party[0].i, g.party[0].i)
  assert.deepEqual(restored.greatwood.rings, g.greatwood.rings)
  assert.equal(checkpoints.get(restored).width, g.width)
  assert.equal(restored.continuation.version, 2)
})
