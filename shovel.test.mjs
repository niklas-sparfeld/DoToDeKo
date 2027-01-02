import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, preview, act as rawAct } from './public/game.js'
import { planPreview } from './public/actions.js'
import { TRENCHWORKS_ID, worldPolicy } from './public/world-policy.js'
import { trenchDepthAt, createTrenchGroundState, attachTrenchGround, MAX_TRENCH_DEPTH } from './public/trench-ground.js'
import { applyRangeWorldBatch } from './public/range-terrain.js'
import { RAIDER_MOVEMENT_PROFILE, DEEP_MOVEMENT_PROFILE } from './public/movement.js'
import { directedEdge, walker } from './public/navigation.js'
import { routeFor } from './public/pathing.js'
import { groundFloor, topAt, raycast } from './public/voxel-world.js'
import { eyeOf, rifleRadius, rangerHeight, rangerEye } from './public/camp-map.js'
import { soilLeveling, SOIL_LEVEL_DEEP_EXTRA_TICKS } from './public/construction.js'
import { placeTower as placeTowerDirect } from './public/command-construction.js'
import { buildTime } from './public/state.js'
import { shopState } from './public/rifle-skills.js'
import { position, cell, sectorStart, sectorEnd, W, H } from './public/world.js'
import { rules } from './public/config.js'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
const trench = (seed = 7) => fresh('endless', 1, seed, 'normal', undefined, TRENCHWORKS_ID)
const ticks = (g, n) => { for (let i = 0; i < n; i++) step(g) }
const tile = (col, row) => row * W + col

function place(g, actor, a, b) {
  Object.assign(actor, {
    a, b, i: cell(a, b, g.width), to: cell(a, b, g.width),
    z: groundFloor(g, a, b), vz: 0, grounded: true,
  })
}

function aimAtTile(g, actor, col, row) {
  const dist = Math.hypot(col - actor.a, row - actor.b)
  const floor = groundFloor(g, col, row)
  actor.yaw = Math.atan2(col - actor.a, -(row - actor.b))
  actor.pitch = Math.atan2(floor + 0.02 - (actor.z + eyeOf(actor)), dist)
}

function swing(g, actor, col, row, { fill = false, player = actor.player } = {}) {
  aimAtTile(g, actor, col, row)
  const command = { kind: 'rangerTrigger', down: true, yaw: actor.yaw, pitch: actor.pitch }
  if (fill) command.fill = true
  assert.equal(act(g, command, player), undefined)
  const up = { kind: 'rangerTrigger', down: false, yaw: actor.yaw, pitch: actor.pitch, press: actor.pressId }
  if (fill) up.fill = true
  assert.equal(act(g, up, player), undefined)
  step(g)
}

function readyTrench(seed = 7, players = 1) {
  const g = trench(seed)
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  for (const r of g.party) {
    assert.equal(act(g, { kind: 'buy', item: 'shovel' }, r.player), undefined)
    assert.equal(act(g, { kind: 'select', slot: 3 }, r.player), undefined)
  }
  assert.equal(act(g, { kind: 'deploy', type: -1 }, players + 1), undefined)
  return g
}

test('Feldstellung is an opt-in versioned Endless TD world with soil policy and shovel kit', () => {
  const g = trench()
  assert.equal(g.mode, 'endless')
  assert.equal(g.world, TRENCHWORKS_ID)
  assert.equal(g.area, 'trenchworks')
  assert.equal(g.phase, 'plan')
  assert.deepEqual(worldPolicy(g), {
    launcher: true, structural: false, movementProfiles: true, excavation: true,
  })
  assert.equal(worldPolicy(fresh('journey', 1, 7)).excavation, false)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  const f = g.party[0]
  assert.equal(f.meleeItem, 'knife')
  assert.equal(f.weapon, 'pistol')
  const gold = g.gold
  assert.equal(act(g, { kind: 'buy', item: 'shovel' }, 1), undefined)
  assert.equal(g.gold, gold - 10)
  assert.equal(f.meleeItem, 'shovel')
  assert.equal(act(g, { kind: 'buy', item: 'shovel' }, 1), 'Already owned')
  assert.equal(g.gold, gold - 10)
  assert.equal(act(g, { kind: 'select', slot: 3 }, 1), undefined)
  assert.equal(f.weapon, 'shovel')
  // Respawn keeps the shovel in the same encounter.
  f.hp = 0
  f.respawn = 1
  step(g)
  assert.equal(f.meleeItem, 'shovel')
  // Sprengplatz issues it for free in slot 3; old non-range saves default to knife.
  const rangeGame = fresh('endless', 1, 7, 'normal', undefined, 'sprengplatz')
  assert.equal(act(rangeGame, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  assert.equal(rangeGame.party[0].meleeItem, 'shovel')
  assert.equal(act(rangeGame, { kind: 'select', slot: 3 }, 1), undefined)
  assert.equal(rangeGame.party[0].weapon, 'shovel')
  const camp = fresh('camp', 1, 7)
  assert.equal(act(camp, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  assert.equal(camp.party[0].meleeItem, 'knife')
  assert.ok(!shopState(camp, camp.party[0]).items.some(item => item.id === 'shovel'))
  assert.equal(act(camp, { kind: 'buy', item: 'shovel' }), 'Unknown item')
  assert.equal(camp.party[0].meleeItem, 'knife')
})

test('the same Rifleman input moves and digs once during practice and TD planning', () => {
  const practice = fresh('endless', 1, 7, 'normal', undefined, 'sprengplatz')
  assert.equal(act(practice, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(act(practice, { kind: 'select', slot: 3 }), undefined)
  for (const g of [practice, readyTrench()]) {
    const f = g.party[0]
    const store = g.trench ?? g.range
    ticks(g, 25)
    place(g, f, 9, 10)
    assert.equal(act(g, { kind: 'campInput', input: {
      forward: 1, right: 0, yaw: Math.PI / 2, pitch: 0, fire: false,
    } }), undefined)
    step(g)
    assert.ok(f.a > 9)
    ticks(g, 6)
    place(g, f, 9, 10)
    const before = store.time
    swing(g, f, 10, 10)
    assert.equal(store.time, before + 1)
    assert.equal(store.soilEvents.at(-1)?.tick, store.time)
    assert.equal(store.soilEvents.at(-1).depth, 2)
    if (g.trench) assert.equal(trenchDepthAt(g, tile(10, 10)), 2)
    const edits = store.soilEvents.length
    step(g)
    assert.equal(store.soilEvents.length, edits)
  }
})

test('rifle tracing keeps moving raiders on their route coordinates', () => {
  const g = readyTrench()
  g.countdown = 1
  for (let n = 0; n < 200 && !g.units.length; n++) step(g)
  const u = g.units[0]
  assert.ok(u)
  step(g)
  const before = position(u, g)
  ticks(g, 5)
  assert.notDeepEqual(position(u, g), before)
  assert.equal(u.a, undefined)
  assert.equal(u.b, undefined)
})

test('digging lowers in stages with the last swing closing raider footing; filling restores it', () => {
  const g = readyTrench()
  const f = g.party.find(h => h.player === 1)
  place(g, f, 9, 10)
  const target = tile(10, 10)
  const stageDepths = []
  for (let n = 1; n <= 6; n++) {
    swing(g, f, 10, 10)
    ticks(g, 10)
    stageDepths.push(trenchDepthAt(g, target))
    const inEdge = directedEdge(g, tile(9, 10), target, RAIDER_MOVEMENT_PROFILE, { body: walker })
    const outEdge = directedEdge(g, target, tile(9, 10), RAIDER_MOVEMENT_PROFILE, { body: walker })
    if (n < 6) {
      assert.ok(inEdge !== null && outEdge !== null, 'earlier stage ' + n + ' stays crossable')
    } else {
      assert.equal(inEdge, null, 'last swing closes the tile for raiders')
      assert.equal(outEdge, null)
      assert.equal(g.next[target], -1, 'live raiders use the validated route')
    }
  }
  assert.deepEqual(stageDepths, [2, 4, 5, 6, 7, MAX_TRENCH_DEPTH])
  // The deeper layout keeps the Rifleman able to walk in, along and out.
  assert.ok(directedEdge(g, tile(9, 10), target, DEEP_MOVEMENT_PROFILE, { body: { radius: rifleRadius, height: 0.66 } }) > 0)
  assert.ok(directedEdge(g, target, tile(9, 10), DEEP_MOVEMENT_PROFILE, { body: { radius: rifleRadius, height: 0.66 } }) > 0)
  // Three right-click swings refill a full cut; a filled tile is intact.
  for (let n = 0; n < 3; n++) {
    swing(g, f, 10, 10, { fill: true })
    ticks(g, 10)
  }
  assert.equal(trenchDepthAt(g, target), 0)
  assert.equal(directedEdge(g, tile(9, 10), target, RAIDER_MOVEMENT_PROFILE, { body: walker }), 0)
  swing(g, f, 10, 10, { fill: true })
  assert.equal(trenchDepthAt(g, target), 0)
  assert.equal(g.trench.terrain.depths.some(([id]) => id === target), false, 'fully restored entries are dropped')
  assert.deepEqual(g.trench.soilEvents.slice(-4).map(e => e.mode), ['fill', 'fill', 'fill', 'fill'])
})

test('an off-centre cut crosses tile seams, drops the digger and grows to standing cover', () => {
  const g = readyTrench()
  const f = g.party[0]
  place(g, f, 10.37, 10)
  const a = 10.42, b = 10
  // Look almost straight down under the Rifleman's footprint.
  f.yaw = Math.PI / 2
  f.pitch = -1.3
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw: f.yaw, pitch: f.pitch }), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, press: f.pressId }), undefined)
  step(g)
  assert.equal(f.grounded, false)
  assert.equal(f.z, 0, 'the edit removes support')
  step(g)
  assert.ok(f.z < 0 && !f.grounded, 'gravity moves the player on the next tick')
  ticks(g, 9)
  assert.equal(f.z, -2 / 32)
  assert.equal(groundFloor(g, 10, 9.54), 0, 'the tile corner remains intact')
  assert.ok(groundFloor(g, 10.5, 10) < 0 && groundFloor(g, 10.6, 10) < 0, 'one cut spans the seam')

  place(g, f, 9.6, 10)
  for (let n = 0; n < 5; n++) {
    swing(g, f, a, b)
    ticks(g, 10)
  }
  const floor = groundFloor(g, a, b, rifleRadius)
  assert.equal(floor, -MAX_TRENCH_DEPTH / 32)
  assert.ok(floor + rangerHeight < 0)
  const head = { a, b, z: floor + rangerHeight }
  assert.ok(raycast(g, { a: 27, b, z: rangerEye }, head) < 1, 'the rim occludes a standing Rifleman')
  place(g, f, a, b)
  swing(g, f, a + 0.16, b, { fill: true })
  assert.equal(g.trench.soilEvents.at(-1)?.blocked, true)
  assert.equal(groundFloor(g, a, b, rifleRadius), floor, 'fill is blocked under the Rifleman')
  const restored = {}
  assert.equal(restoreState(restored, structuredClone(snapshotState(g))), true)
  assert.equal(groundFloor(restored, a, b, rifleRadius), floor)
})

test('shovel actions reject forged tiles, stale generations and blocked or protected ground', () => {
  const g = readyTrench()
  const f = g.party.find(h => h.player === 1)
  place(g, f, 8, 10)
  // Client-supplied remote tile and depth are ignored; aiming at the sky does nothing.
  assert.equal(act(g, {
    kind: 'rangerTrigger', down: true, yaw: Math.PI / 2, pitch: 1.3,
    i: tile(20, 10), depth: 16, a: 20, b: 10,
  }, 1), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, press: f.pressId }, 1), undefined)
  step(g)
  assert.equal(g.trench.terrain, undefined)
  assert.equal(g.notices.at(-1)?.code, 'shovelBlocked')
  assert.equal(g.notices.at(-1)?.text, 'Weg versperrt')
  // Protected edge/spawn/rock ground cannot be dug.
  const before = JSON.stringify(g.trench.terrain ?? null)
  const candidate = createTrenchGroundState(g, { generation: g.trench.generation })
  candidate.depths.set(tile(0, 10), 4)
  attachTrenchGround(g, candidate)
  assert.equal(g.notices.length > 0, true)
  const stale = applyRangeWorldBatch(g, {
    generation: g.trench.generation + 1,
    tick: 1,
    impacts: [{
      tick: 1, projectileId: 1, shooterId: 1, role: 'ranger', weapon: 'explosive',
      origin: { a: 10, b: 10, z: 0.1 }, direction: { a: 0, b: 0, z: 0 },
      radiusVoxels: 102, energy: 120,
    }],
  })
  assert.equal(stale, null)
  assert.equal(JSON.stringify(g.trench.terrain ?? null), before)
})

test('blasts cut soil with TD route validation and preserve the last valid terrain', () => {
  const g = readyTrench()
  const r = g.party.find(h => h.player === 1)
  place(g, r, 8, 10)
  const result = applyRangeWorldBatch(g, {
    generation: g.trench.generation,
    tick: 1,
    impacts: [{
      tick: 1, projectileId: 1, shooterId: 1, role: 'ranger', weapon: 'explosive',
      origin: { a: 10, b: 10, z: 0.1 }, direction: { a: 0, b: 0, z: 0 },
      radiusVoxels: 80, energy: 120,
    }],
  })
  assert.equal(result.terrain.changed, true)
  assert.ok(trenchDepthAt(g, tile(10, 10)) > 0)
  // This open patch overlaps a building foundation on the practice layout.
  // Its central columns must all be cut on this board.
  applyRangeWorldBatch(g, {
    generation: g.trench.generation, tick: 2,
    impacts: [{
      tick: 2, projectileId: 2, shooterId: 1, role: 'ranger', weapon: 'explosive',
      origin: { a: 20, b: 3, z: 0.02 }, direction: { a: 0, b: 0, z: -1 },
      radiusVoxels: 32, energy: 120,
    }],
  })
  for (const dx of [-0.1, 0, 0.1]) for (const dy of [-0.1, 0, 0.1])
    assert.ok(groundFloor(g, 20 + dx, 3 + dy) < 0, 'no phantom foundation')
  const revision = g.trench.terrain.revision
  // Build a barrier with only a single gap, then seal that gap with a blast.
  g.towers = []
  for (let row = 0; row < H; row++) {
    if (row === 10) continue
    g.towers.push({ id: row + 1, i: tile(15, row), type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 })
  }
  const blocker = createTrenchGroundState(g, { generation: g.trench.generation, revision: g.trenchGroundState.revision })
  blocker.depths.set(tile(15, 10), 7)
  attachTrenchGround(g, blocker)
  const sealed = applyRangeWorldBatch(g, {
    generation: g.trench.generation,
    tick: 2,
    impacts: [{
      tick: 2, projectileId: 2, shooterId: 1, role: 'ranger', weapon: 'explosive',
      origin: { a: 15, b: 10, z: 0.1 }, direction: { a: 0, b: 0, z: 0 },
      radiusVoxels: 32, energy: 120,
    }],
  })
  assert.equal(sealed.terrain.changed, false)
  assert.equal(sealed.terrain.rejected, 'raiders')
  assert.equal(g.trench.terrain.revision, revision)
  assert.equal(trenchDepthAt(g, tile(15, 10)), 7, 'rejected blast leaves the last valid depth')
})

test('simultaneous last-gap closures reject atomically while parallel tiles both apply', () => {
  const g = readyTrench(7, 2)
  const [a, b] = g.party.filter(h => h.player <= 2)
  place(g, a, 14, 9)
  place(g, b, 14, 11)
  // Block the map column except for two gaps on rows 9 and 11.
  g.towers = []
  for (let row = 0; row < H; row++) {
    if (row === 9 || row === 11) continue
    g.towers.push({ id: row + 1, i: tile(15, row), type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 })
  }
  const state = createTrenchGroundState(g, { generation: g.trench.generation, revision: g.trenchGroundState.revision })
  state.depths.set(tile(15, 9), 7)
  state.depths.set(tile(15, 11), 7)
  attachTrenchGround(g, state)
  // Both final swings land on the same tick: together they close the last path.
  aimAtTile(g, a, 15, 9)
  aimAtTile(g, b, 15, 11)
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw: a.yaw, pitch: a.pitch }, 1), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw: b.yaw, pitch: b.pitch }, 2), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, press: a.pressId }, 1), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, press: b.pressId }, 2), undefined)
  step(g)
  assert.equal(trenchDepthAt(g, tile(15, 9)), 7)
  assert.equal(trenchDepthAt(g, tile(15, 11)), 7)
  assert.deepEqual(g.trench.soilEvents.map(e => [e.player, e.blocked]), [[1, true], [2, true]])
  // One closing swing is valid because the other gap remains open.
  for (let n = 0; n < 10; n++) step(g)
  swing(g, a, 15, 9, { player: 1 })
  assert.equal(trenchDepthAt(g, tile(15, 9)), MAX_TRENCH_DEPTH)
  // Parallel work on two different safe tiles succeeds.
  const g2 = readyTrench(7, 2)
  const [a2, b2] = g2.party.filter(h => h.player <= 2)
  place(g2, a2, 8, 10)
  place(g2, b2, 8, 12)
  aimAtTile(g2, a2, 10, 10)
  aimAtTile(g2, b2, 10, 12)
  act(g2, { kind: 'rangerTrigger', down: true, yaw: a2.yaw, pitch: a2.pitch }, 1)
  act(g2, { kind: 'rangerTrigger', down: true, yaw: b2.yaw, pitch: b2.pitch }, 2)
  act(g2, { kind: 'rangerTrigger', down: false, press: a2.pressId }, 1)
  act(g2, { kind: 'rangerTrigger', down: false, press: b2.pressId }, 2)
  step(g2)
  assert.equal(trenchDepthAt(g2, tile(10, 10)), 2)
  assert.equal(trenchDepthAt(g2, tile(10, 12)), 2)
  // Two swings on the same tile in one tick advance only one stage.
  const g3 = readyTrench(7, 2)
  const [a3, b3] = g3.party.filter(h => h.player <= 2)
  place(g3, a3, 8, 10)
  place(g3, b3, 8.4, 10)
  aimAtTile(g3, a3, 10, 10)
  aimAtTile(g3, b3, 10, 10)
  act(g3, { kind: 'rangerTrigger', down: true, yaw: a3.yaw, pitch: a3.pitch }, 1)
  act(g3, { kind: 'rangerTrigger', down: true, yaw: b3.yaw, pitch: b3.pitch }, 2)
  act(g3, { kind: 'rangerTrigger', down: false, press: a3.pressId }, 1)
  act(g3, { kind: 'rangerTrigger', down: false, press: b3.pressId }, 2)
  step(g3)
  assert.equal(trenchDepthAt(g3, tile(10, 10)), 2)
})

test('building levels shallow cuts at reservation and deep cuts after the extra five seconds', () => {
  const g = readyTrench()
  const r = g.party.find(h => h.player === 1)
  const builder = g.party.find(h => h.player === 2)
  place(g, r, 9, 10)
  place(g, builder, 8, 10)
  g.gold = 300
  const shallow = tile(10, 10)
  for (let n = 0; n < 2; n++) { swing(g, r, 10, 10); ticks(g, 10) }
  assert.equal(trenchDepthAt(g, shallow), 4)
  const shallowPreview = preview(g, shallow, 0, builder)
  assert.equal(thickObject(shallowPreview).leveling.mode, 'shallow')
  assert.equal(trenchDepthAt(g, shallow), 4, 'preview changes nothing')
  assert.equal(act(g, { kind: 'build', i: shallow, type: 0 }, 2), undefined)
  assert.equal(trenchDepthAt(g, shallow), 0)
  assert.equal(g.towers[0].building, buildTime(g))
  assert.equal(g.towers[0].levelExtra, undefined)

  // Deep cut: extra 100 ticks with the footprint blocked and the cut retained.
  const deep = tile(10, 11)
  place(g, r, 9, 11)
  place(g, builder, 8, 10)
  for (let n = 0; n < 6; n++) { swing(g, r, 10, 11); ticks(g, 10) }
  assert.equal(trenchDepthAt(g, deep), MAX_TRENCH_DEPTH)
  const deepPreview = preview(g, deep, 0, builder)
  assert.equal(thickObject(deepPreview).leveling.mode, 'deep')
  assert.equal(thickObject(deepPreview).leveling.extraTicks, SOIL_LEVEL_DEEP_EXTRA_TICKS)
  assert.equal(trenchDepthAt(g, deep), MAX_TRENCH_DEPTH)
  const queued = planPreview(g, deep, 0, builder)
  assert.equal(thickObject(queued).leveling.mode, 'deep')
  assert.equal(trenchDepthAt(g, deep), MAX_TRENCH_DEPTH)
  assert.equal(act(g, { kind: 'build', i: deep, type: 0 }, 2), undefined)
  const tower = g.towers.find(t => t.i === deep)
  assert.equal(tower.building, buildTime(g) + SOIL_LEVEL_DEEP_EXTRA_TICKS)
  assert.equal(tower.levelExtra, SOIL_LEVEL_DEEP_EXTRA_TICKS)
  assert.equal(trenchDepthAt(g, deep), MAX_TRENCH_DEPTH)
  ticks(g, SOIL_LEVEL_DEEP_EXTRA_TICKS - 1)
  assert.equal(trenchDepthAt(g, deep), MAX_TRENCH_DEPTH)
  step(g)
  assert.equal(trenchDepthAt(g, deep), 0)
  assert.equal(tower.levelExtra, undefined)
  // Selling/destroying after leveling leaves the ground level.
  g.towers = g.towers.filter(t => t !== tower)
  ticks(g, 5)
  assert.equal(trenchDepthAt(g, deep), 0)
})

function thickObject(value) {
  assert.equal(typeof value, 'object')
  return value
}

test('early cancellation and failed purchase leave a deep cut untouched and remove no slot', () => {
  const g = readyTrench()
  const r = g.party.find(h => h.player === 1)
  const builder = g.party.find(h => h.player === 2)
  place(g, r, 9, 10)
  place(g, builder, 8, 10)
  const target = tile(10, 10)
  for (let n = 0; n < 6; n++) { swing(g, r, 10, 10); ticks(g, 10) }
  assert.equal(trenchDepthAt(g, target), MAX_TRENCH_DEPTH)
  // Failed purchase leaves the cut untouched.
  const gold = g.gold
  g.gold = 0
  assert.match(act(g, { kind: 'build', i: target, type: 0 }, 2), /Need/)
  assert.equal(trenchDepthAt(g, target), MAX_TRENCH_DEPTH)
  assert.equal(g.towers.length, 0)
  g.gold = gold
  // Queue away from the site, then cancel: no leveling, no reserved slot.
  const before = g.gold
  assert.equal(act(g, { kind: 'build', i: target, type: 0, queue: true }, 2), undefined)
  const order = builder.orders.find(o => o.kind === 'build')
  assert.ok(order)
  assert.equal(trenchDepthAt(g, target), MAX_TRENCH_DEPTH)
  assert.equal(act(g, { kind: 'stop' }, 2), undefined)
  assert.equal(builder.orders.length, 0)
  assert.equal(g.gold, before)
  // A tower sold/destroyed before the extra time leaves the cut untouched.
  g.gold = 300
  assert.equal(act(g, { kind: 'build', i: target, type: 0 }, 2), undefined)
  const tower = g.towers.find(t => t.i === target)
  assert.ok(tower?.levelExtra)
  g.towers = g.towers.filter(t => t !== tower)
  ticks(g, SOIL_LEVEL_DEEP_EXTRA_TICKS + 2)
  assert.equal(trenchDepthAt(g, target), MAX_TRENCH_DEPTH)
  // Direct placement with insufficient funds rolls back a shallow leveling.
  const small = tile(10, 12)
  place(g, r, 9, 12)
  for (let n = 0; n < 2; n++) { swing(g, r, 10, 12); ticks(g, 10) }
  assert.equal(trenchDepthAt(g, small), 4)
  const saved = g.gold
  g.gold = 1
  const failed = placeTowerDirect(g, builder, small, 0, {})
  assert.equal(failed, undefined)
  assert.equal(trenchDepthAt(g, small), 4)
  assert.equal(g.towers.some(t => t.i === small), false)
  assert.equal(g.gold, 1)
  g.gold = saved
})


test('reset clears trench geometry and ordnance with a new generation', () => {
  const g = readyTrench()
  const r = g.party.find(h => h.player === 1)
  place(g, r, 9, 10)
  swing(g, r, 10, 10)
  ticks(g, 10)
  assert.ok(trenchDepthAt(g, tile(10, 10)) > 0)
  const generation = g.trench.generation
  assert.equal(act(g, { kind: 'reset' }, 1), undefined)
  assert.equal(g.trench.generation, generation + 1)
  assert.equal(trenchDepthAt(g, tile(10, 10)), 0)
  assert.equal(g.trench.terrain, undefined)
  assert.equal(g.phase, 'plan')
  const stale = applyRangeWorldBatch(g, {
    generation,
    tick: 1,
    impacts: [{
      tick: 1, projectileId: 1, shooterId: 1, role: 'ranger', weapon: 'explosive',
      origin: { a: 10, b: 10, z: 0.1 }, direction: { a: 0, b: 0, z: 0 },
      radiusVoxels: 32, energy: 120,
    }],
  })
  assert.equal(stale, null)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const copy = {}
  assert.equal(restoreState(copy, snapshot), true)
  assert.equal(copy.trench.generation, g.trench.generation)
})
