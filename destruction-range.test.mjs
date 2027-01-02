import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fresh, step, snapshotState, restoreState, endlessWorlds, resolveMode } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { waves, currentWave, waveSize } from './public/config.js'
import { isAct1 } from './public/building-slots.js'
import { worldPolicy, resolveWorldPolicy, SPRENGLPATZ_ID } from './public/world-policy.js'
import { queueRangeImpact, createRangeImpact, RANGE_GRENADE_REFILL_TICKS } from './public/range-impact.js'
import { SHOP_ITEMS, GUNS, PRIMARIES, WEAPONS } from './public/rifle.js'
import { shopState } from './public/rifle-skills.js'
import { raycast, topAt, moveBody, groundFloor } from './public/voxel-world.js'
import { rifleRadius, rangerHeight } from './public/camp-map.js'
import { ensureRangeStructure, applyRangeStructureBatch } from './public/range-structure.js'
import { structureHealth, encodeStructureEdits, decodeStructureEdits } from './public/structure-damage.js'
import { cell } from './public/world.js'
import { content } from './public/i18n.js'
import {
  startServer, stopServer, login, seedMap, connect, action, beginRun, savedRun, waitFor,
} from './tests/server.mjs'

const input = { yaw: Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false, reload: false, jump: false, crouch: false, slow: false }
const range = (seed = 7) => fresh('endless', 1, seed, 'normal', undefined, SPRENGLPATZ_ID)
const ticks = (g, n) => { for (let i = 0; i < n; i++) step(g) }
function deploy(g, player = 1) {
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  return g.party.find(h => h.player === player)
}
function aim(g, player, extra = {}) {
  return act(g, { kind: 'campInput', input: { ...input, ...extra } }, player)
}
function fire(g, player, yaw = Math.PI / 2, pitch = 0) {
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw, pitch }, player), undefined)
  const f = g.party.find(h => h.player === player)
  assert.equal(act(g, { kind: 'rangerTrigger', down: false, yaw, pitch, press: f.pressId }, player), undefined)
}
function throwGrenade(g, player = 1, yaw = Math.PI / 2, pitch = 0) {
  assert.equal(act(g, { kind: 'select', slot: 4 }, player), undefined)
  fire(g, player, yaw, pitch)
}

test('Sprengplatz is an Endless-only, non-numbered entry with explicit policy', () => {
  const worlds = endlessWorlds()
  assert.equal(worlds.at(-1).id, 'sprengplatz')
  assert.equal(worlds.at(-1).world, null)
  assert.deepEqual(worlds.at(-1).characters, ['ranger'])
  assert.equal(resolveMode('endless', undefined, 'sprengplatz')?.world, 'sprengplatz')
  assert.equal(resolveMode('journey', undefined, 'sprengplatz'), null)
  assert.equal(resolveMode('camp', undefined, 'sprengplatz'), null)
  assert.throws(() => fresh('journey', 1, 7, 'normal', undefined, 'sprengplatz'))
  const g = range()
  assert.equal(g.mode, 'endless')
  assert.equal(g.area, 'range')
  assert.equal(g.world, 'sprengplatz')
  assert.equal(g.phase, 'play')
  assert.equal(g.camp, undefined)
  assert.deepEqual(waves(g), [])
  assert.equal(currentWave(g), null)
  assert.equal(waveSize(g), 0)
  assert.equal(isAct1(g), false)
  assert.equal(content('world', 'sprengplatz', 'name'), 'Sprengplatz')
  assert.deepEqual(worldPolicy(g), {
    launcher: true, structural: true, movementProfiles: true, excavation: true,
  })
  assert.deepEqual(worldPolicy(fresh('journey', 1, 7)), {
    launcher: false, structural: false, movementProfiles: false, excavation: false,
  })
  assert.equal(resolveWorldPolicy({ id: 'x', permissions: { structural: true } }).structural, false)
})

test('the range spawns directly as Rifleman with launcher, pistol and refilling explosive', () => {
  const g = range()
  const f = deploy(g)
  assert.equal(f.type, 'ranger')
  assert.equal(f.primary, 'rocket')
  assert.equal(f.weapon, 'rocket')
  assert.equal(f.ammo, WEAPONS.rocket.magazine)
  assert.equal(f.grenades.explosive, 1)
  assert.equal(f.grenades.flash, 0)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), 'Choose Rifleman')
  assert.equal(shopState(g, f).open, false)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), 'No supply economy')
  // Slot switching keeps the launcher primary and the pistol available.
  assert.equal(act(g, { kind: 'select', slot: 2 }, 1), undefined)
  assert.equal(f.weapon, 'pistol')
  assert.equal(act(g, { kind: 'select', slot: 1 }, 1), undefined)
  assert.equal(f.weapon, 'rocket')
  // Normal reload restores the launcher magazine.
  f.ammoByGun.rocket = 1
  f.ammo = 1
  assert.equal(act(g, { kind: 'campInput', input: { ...input, reload: true } }, 1), undefined)
  step(g)
  assert.ok(f.reload > 0)
  ticks(g, WEAPONS.rocket.reload)
  assert.equal(f.ammo, WEAPONS.rocket.magazine)
  // Grenade refills automatically after its cooldown.
  throwGrenade(g, 1)
  assert.equal(f.grenades.explosive, 0)
  ticks(g, RANGE_GRENADE_REFILL_TICKS + 2)
  assert.equal(f.grenades.explosive, 1)
})

test('two simultaneous rockets resume in flight and settle in one batch without starting a wave', () => {
  const g = range()
  for (const seat of [1, 2]) {
    deploy(g, seat)
    fire(g, seat)
  }
  step(g)
  assert.equal(g.range.rockets.length, 2)
  assert.equal(act(g, { kind: 'pause', paused: true }, 1), undefined)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  ticks(g, 10)
  assert.deepEqual(JSON.parse(JSON.stringify(snapshotState(g))), snapshot)
  const restored = {}
  assert.equal(restoreState(restored, snapshot), true)
  for (const board of [g, restored]) {
    assert.equal(act(board, { kind: 'pause', paused: false }, 1), undefined)
    ticks(board, 12)
    assert.equal(board.range.rockets.length, 0)
    assert.deepEqual(board.range.lastBatch.impacts.map(hit => hit.shooterId), [1, 2])
    assert.equal(board.range.time, board.tick)
    assert.equal(board.units.length, 0)
    assert.equal(board.phase, 'play')
  }
  assert.deepEqual(restored.range.lastBatch, g.range.lastBatch)
  assert.deepEqual(restored.range.edits, g.range.edits)
})

test('rocket and explosive impacts use the authoritative shape and edit cover', () => {
  const g = range()
  const f = deploy(g)
  const blockedShot = raycast(g, { a: 3.5, b: 10, z: 0.53 }, { a: 18, b: 10, z: 0.53 })
  assert.ok(blockedShot < 1, 'intact wall blocks the line of fire')
  const control = g.structureState.ownerAt('wall:control')
  const controlBefore = structureHealth(control)
  const controlRay = () => raycast(g, { a: 3.5, b: 16, z: 0.53 }, { a: 18, b: 16, z: 0.53 })
  const intact = controlRay()
  assert.ok(intact < 1)

  assert.equal(aim(g, 1, { yaw: Math.PI / 2 }), undefined)
  fire(g, 1)
  // The projectile exists in flight before it reaches the wall.
  step(g)
  assert.equal(g.range.rockets.length, 1)
  const projectile = g.range.rockets[0]
  assert.equal(projectile.role, 'ranger')
  assert.equal(projectile.weapon, 'rocket')
  assert.equal(projectile.owner, 1)
  assert.equal(projectile.shooterId, 1)
  // Switching weapons after launch cannot change the projectile's source.
  f.weapon = 'pistol'
  ticks(g, 12)
  const rocketImpact = g.range.lastBatch?.impacts.find(i => i.weapon === 'rocket')
  assert.ok(rocketImpact, 'rocket detonated on the wall')
  assert.equal(rocketImpact.tick, g.range.lastBatch.tick)
  assert.equal(rocketImpact.projectileId, projectile.id)
  assert.equal(rocketImpact.role, 'ranger')
  assert.equal(rocketImpact.player, undefined)
  assert.equal(rocketImpact.shooterId, 1)
  assert.equal(rocketImpact.direction.a, 1)
  assert.equal(rocketImpact.radiusVoxels, 32)
  assert.ok(Number.isInteger(rocketImpact.energy) && rocketImpact.energy > 0)
  assert.equal(rocketImpact.hit.ownerId, 'wall:front')
  assert.equal(rocketImpact.hit.face.a, -1)
  assert.ok(Number.isInteger(rocketImpact.hit.localCell.x))
  assert.ok(rocketImpact.origin.a > 11.5 && rocketImpact.origin.a < 12.1)

  const wall = g.structureState.ownerAt('wall:front')
  assert.ok(wall.removed?.size > 0, 'the authoritative front wall loses cells')
  assert.ok(g.range.edits && g.range.edits.revision > 0, 'the edit payload is persisted')
  assert.equal(g.range.edits.generation, g.range.generation)
  assert.deepEqual(structureHealth(control), controlBefore, 'the twin control wall is untouched')
  assert.equal(controlRay(), intact)

  // The airborne HE burst has zero direction and no direct hit.
  throwGrenade(g, 1, Math.PI / 2, 1.2)
  ticks(g, 45)
  const heImpact = g.range.lastBatch?.impacts.find(i => i.weapon === 'explosive')
  assert.ok(heImpact, 'explosive detonated')
  assert.equal(heImpact.role, 'ranger')
  assert.equal(heImpact.shooterId, 1)
  assert.deepEqual(heImpact.direction, { a: 0, b: 0, z: 0 })
  assert.equal(heImpact.hit, undefined)
  assert.ok(Number.isInteger(heImpact.radiusVoxels) && heImpact.radiusVoxels > 0)
  assert.ok(Number.isInteger(heImpact.energy) && heImpact.energy > 0)

  // Flash and ordinary weapons never queue impacts or edit the world.
  const editsBefore = JSON.stringify(g.range.edits)
  const impactsBefore = JSON.stringify(g.range.lastBatch)
  f.grenades.flash = 1
  if (f.weapon !== 'flash') f.weapon = 'flash'
  fire(g, 1, Math.PI / 2, 0)
  ticks(g, 60)
  assert.equal(JSON.stringify(g.range.lastBatch), impactsBefore, 'flash never queued an impact')
  assert.equal(JSON.stringify(g.range.edits), editsBefore, 'flash never edited the world')
  assert.equal(g.range.grenadeBursts.some(b => b.kind === 'flash'), false)
})

test('rockets excavate the exposed lane and wall tile without digging through intact cover', () => {
  for (const [row, pitch] of [[10, 0], [16, -0.065]]) {
    const g = range()
    const f = deploy(g)
    Object.assign(f, { a: 3.5, b: row, z: 0, grounded: true })
    fire(g, 1, Math.PI / 2, pitch)
    ticks(g, 12)
    const impact = g.range.lastBatch.impacts[0]
    if (pitch === 0) assert.equal(impact.hit.ownerId, 'wall:front')
    else assert.equal(impact.origin.z, 0)
    for (const a of [11.4, 11.6, 11.8])
      assert.ok(groundFloor(g, a, row) < 0, 'exposed soil at ' + [a, row])
    assert.equal(groundFloor(g, 12, row), 0)
    assert.equal(groundFloor(g, 12.2, row), 0)
    const saved = structuredClone(snapshotState(g))
    const copy = {}
    assert.equal(restoreState(copy, saved), true)
    assert.equal(groundFloor(copy, 11.8, row), groundFloor(g, 11.8, row))
    const wall = saved.game.range.terrain.depths.find(([id]) => id === row * g.width + 12)
    wall.pop() // Flattening the entire tile would undercut the remaining posts.
    assert.equal(restoreState({}, saved), false)
  }
})

test('HE cracks the wall, opens a sight line before a body fits, then widens a walkable breach', () => {
  const g = range()
  const f = deploy(g)
  const control = g.structureState.ownerAt('wall:control')
  const controlBefore = JSON.stringify(structureHealth(control))
  const sight = { a: 3.5, b: 10, z: 0.53 }
  const beyond = { a: 17, b: 10, z: 0.53 }
  const walk = () => {
    const body = { a: 10.5, b: 10, z: 0, vz: 0, grounded: true }
    for (let i = 0; i < 100; i++) {
      const result = moveBody(g, body, 0.05, 0, 0, rifleRadius, rangerHeight)
      if (!Number.isFinite(result.ground) || result.ground > 0.16) break
    }
    return body.a > 13.5
  }
  assert.ok(raycast(g, sight, beyond) < 1)
  assert.equal(walk(), false)

  let cracked = false, opened = false, blocked = false
  for (let shot = 0; shot < 6 && !walk(); shot++) {
    Object.assign(f, {
      a: 3.5, b: 10, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0,
      hp: 100, respawn: 0, moveDebt: 0,
    })
    f.grenades.explosive = 1
    f.grenades.flash = 0
    throwGrenade(g, 1, Math.PI / 2, 0)
    ticks(g, 50)
    assert.ok(g.range.edits?.revision > 0)
    const wall = g.structureState.ownerAt('wall:front')
    if (wall.durability?.size) cracked = true
    if (raycast(g, sight, beyond) === Infinity) opened = true
    const floor = topAt(g, 12, 10, 0.16, rangerHeight)
    if (opened && floor > 0.16) blocked = true
  }
  assert.equal(cracked, true, 'the first HE hit leaves cracked cells')
  assert.equal(opened, true, 'a sight line opens through the wall')
  assert.equal(blocked, true, 'the sight-line opening is still too narrow for a body')
  assert.equal(walk(), true, 'repeated HE widens a walkable breach')
  assert.equal(control.removed, null)
  assert.equal(control.durability, null)
  assert.equal(JSON.stringify(structureHealth(control)), controlBefore)
  assert.equal(g.range.edits.owners.some(o => o.id === 'wall:control'), false)
})

test('a rocket severs a tree trunk and detaches its cross-seam crown', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, {
    a: 5.5, b: 3.5, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0,
    hp: 100, respawn: 0, moveDebt: 0,
  })
  fire(g, 1, Math.PI / 2, 0)
  ticks(g, 15)
  const tree = g.structureState.ownerAt('tree:0')
  const hit = g.range.lastBatch?.impacts?.[0]
  assert.equal(hit?.hit?.ownerId, 'tree:0')
  assert.ok(tree.removed?.size > 0)
  assert.equal(structureHealth(tree).dead, false)
  assert.ok(g.range.structureEvents.some(e => e.type === 'collapse' && e.ownerId === 'tree:0'))
  assert.deepEqual(tree.removedByTile && [...tree.removedByTile.keys()].length >= 1, true)
  // The seam tree owns all tiles its crown touches, including the neighbour tile.
  const seam = g.structureState.ownerAt('tree:4')
  assert.ok(seam.blueprint.tiles.size > 1)
  assert.equal(g.range.edits.owners.some(o => o.id === 'tree:0'), true)
})

test('rocket out of bounds expires harmlessly and can still hit the control wall', () => {
  const g = range()
  deploy(g)
  // Face away from the map; the rocket leaves the playable bounds.
  aim(g, 1, { yaw: -Math.PI / 2 })
  fire(g, 1, -Math.PI / 2, 0)
  ticks(g, 15)
  assert.equal(g.range.rockets.length, 0)
  assert.equal(g.range.lastBatch, null)
  // Aim at the identical control wall north of the spawn lane.
  const f = g.party[0]
  Object.assign(f, { a: 3.5, b: 16, yaw: Math.PI / 2, pitch: 0, cooldown: 0, reload: 0 })
  fire(g, 1, Math.PI / 2, 0)
  ticks(g, 10)
  const impact = g.range.lastBatch?.impacts.find(i => i.weapon === 'rocket')
  assert.ok(impact, 'control wall is reachable at its own lane')
  assert.ok(impact.origin.b > 13.5 && impact.origin.b < 18.5)
})

test('a rocket hits a rim post before the same swept segment leaves the board', () => {
  const g = range()
  const f = deploy(g)
  Object.assign(f, { a: 2.3, b: 2, z: 0 })
  fire(g, 1, -Math.PI / 2)
  ticks(g, 3)
  const impact = g.range.lastBatch?.impacts[0]
  assert.ok(impact?.origin.a > 0.5 && impact.origin.a < 0.7)
  assert.equal(impact.hit, undefined)
  assert.equal(g.range.edits, undefined)
})

test('forged launcher commands and saves stay unavailable outside Sprengplatz', () => {
  assert.equal(SHOP_ITEMS.some(item => item.id === 'rocket'), false)
  assert.deepEqual(GUNS, ['ak', 'awp', 'pump', 'pistol'])
  assert.deepEqual(PRIMARIES, ['ak', 'awp', 'pump'])
  const g = fresh('camp', 1, 7)
  const f = deploy(g)
  assert.equal(f.primary, null)
  assert.equal(f.weapon, 'pistol')
  assert.equal('rocket' in f.ammoByGun, false)
  assert.equal(act(g, { kind: 'buy', item: 'rocket' }, 1), 'Launcher unavailable')
  assert.equal(act(g, { kind: 'select', item: 'rocket' }, 1), 'Not owned')
  assert.equal(f.weapon, 'pistol')
  // A forged save cannot retain a launcher in an ordinary world.
  const raw = JSON.parse(JSON.stringify(snapshotState(g)))
  raw.game.party[0].primary = 'rocket'
  raw.game.party[0].weapon = 'rocket'
  raw.game.party[0].lastWeapon = 'rocket'
  raw.game.party[0].ammoByGun.rocket = 4
  const restored = {}
  assert.equal(restoreState(restored, raw), true)
  const h = restored.party[0]
  assert.equal(h.primary, null)
  assert.equal(h.weapon, 'pistol')
  assert.equal('rocket' in h.ammoByGun, false)
})

test('missing structural permission returns before allocating edit state', () => {
  const g = fresh('journey', 1, 7)
  const before = JSON.stringify(g)
  assert.equal(queueRangeImpact(g, {
    tick: 1, projectileId: 1, shooterId: 1, role: 'ranger', weapon: 'explosive',
    origin: { a: 1, b: 1, z: 0 }, direction: { a: 0, b: 0, z: 0 },
    radiusVoxels: 102, energy: 120,
  }), false)
  assert.equal(JSON.stringify(g), before)
  assert.equal(g.range, undefined)
  assert.equal(createRangeImpact({
    tick: 1, projectileId: 1, shooterId: 1, role: 'ranger', weapon: 'rocket',
    origin: { a: 1, b: 2, z: 3 }, direction: { a: 0, b: 0, z: 1 },
    radiusVoxels: 32, energy: 240,
  }).weapon, 'rocket')
})

test('wire reconstruction isolates runs and rejects unversioned structural dispatch', () => {
  const g = range()
  const a = structuredClone(g), b = structuredClone(g)
  const state = ensureRangeStructure(a)
  assert.notEqual(state, ensureRangeStructure(b))
  deploy(g)
  fire(g, 1)
  ticks(g, 12)
  const wire = new WeakMap()
  const old = structuredClone(g)
  const first = ensureRangeStructure(old, wire)
  const next = { ...old, range: { ...old.range, terrain: { revision: first.revision + 1 } } }
  const second = ensureRangeStructure(next, wire)
  assert.equal(second.revision, first.revision + 1)
  assert.equal(second.ownerAt('wall:front').removed, first.ownerAt('wall:front').removed)
  assert.notEqual(ensureRangeStructure(structuredClone(g), wire).ownerAt('wall:front').removed,
    first.ownerAt('wall:front').removed)
  delete a.range.version
  assert.equal(applyRangeStructureBatch(a, g.range.lastBatch), null)
  assert.equal(state.revision, 0)
})

test('a heavily destroyed range round-trips with a partially damaged final wall', () => {
  const g = range()
  const state = g.structureState
  state.revision = 2
  for (const owner of state.owners.values()) {
    owner.revision = 1
    owner.removed = new Set(owner.blueprint.cells.keys())
  }
  const last = state.ownerAt('wall:front')
  last.removed = null
  last.revision = 2
  last.durability = new Map([[last.blueprint.cells.keys().next().value, 1]])
  g.range.edits = encodeStructureEdits(state)
  const copy = {}
  assert.equal(restoreState(copy, snapshotState(g)), true)
  assert.equal(copy.structureState.ownerAt('building').revision, 1)
  assert.equal(copy.structureState.ownerAt(last.id).revision, 2)
  assert.deepEqual(ensureRangeStructure(structuredClone(g)).ownerAt(last.id).durability, last.durability)
  assert.throws(() => decodeStructureEdits(g.range.edits, {
    blueprints: new Map([...state.owners].map(([id, owner]) => [id, owner.blueprint])),
    maxDecodedCells: 1,
  }), /decoded cell limit/)
})

test('stale or misattributed ordnance cannot resume from a save', () => {
  const g = range()
  deploy(g)
  fire(g, 1)
  step(g)
  throwGrenade(g)
  const saved = snapshotState(g)
  assert.equal(restoreState({}, saved), true)
  for (const alter of [
    r => r.rockets[0].generation++,
    r => r.rockets[0].weapon = 'explosive',
    r => r.grenades[0].role = 'builder',
    r => r.grenades[0].id = r.rockets[0].id,
  ]) {
    const bad = structuredClone(saved)
    alter(bad.game.range)
    assert.equal(restoreState({}, bad), false)
  }
})

test('shared reset increments generation, clears edits, ordnance and effects and respawns everyone', () => {
  const g = range()
  const [a, b] = [deploy(g, 1), deploy(g, 2)]
  Object.assign(a, { a: 3.5, b: 10, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  aim(g, 1, { yaw: Math.PI / 2 })
  fire(g, 1)
  ticks(g, 12)
  assert.ok(g.range.edits && g.range.edits.revision > 0, 'a rocket edits the wall before reset')
  throwGrenade(g, 2, Math.PI / 2, 0.4)
  step(g)
  assert.ok(g.range.grenades.length > 0)
  Object.assign(a, { a: 9, b: 5, hp: 42 })
  Object.assign(b, { a: 8, b: 11 })
  const generation = g.range.generation
  assert.equal(act(g, { kind: 'reset' }, 1), undefined)
  assert.equal(g.range.generation, generation + 1)
  assert.equal(g.party.length, 2)
  assert.ok(g.party.every(h => h.hp === 100 && h.respawn === 0))
  assert.equal(g.range.rockets.length, 0)
  assert.equal(g.range.grenades.length, 0)
  assert.equal(g.range.rocketBursts.length, 0)
  assert.equal(g.range.grenadeBursts.length, 0)
  assert.equal(g.range.shots.length, 0)
  assert.equal(g.range.impacts.length, 0)
  assert.equal(g.range.lastBatch, null)
  assert.equal(g.range.edits, undefined)
  assert.deepEqual(g.range.structureEvents, [])
  assert.equal(g.structureState.revision, 0)
  assert.equal(g.structureState.ownerAt('wall:front').removed, null)
  assert.equal(g.structureState.layoutGeneration, generation + 1)
  assert.ok(g.party.every(h => h.a < 5.5 && h.b >= 6.5 && h.b <= 13.5))
  // Save and restore preserves in-flight ordnance, structure edits and never resets the map.
  Object.assign(g.party[0], { a: 3.5, b: 10, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  fire(g, 1)
  ticks(g, 12)
  assert.ok(g.range.edits && g.range.edits.revision > 0)
  const removedBefore = g.structureState.ownerAt('wall:front').removed.size
  Object.assign(g.party[0], { a: 3.5, b: 10, z: 0, vz: 0, grounded: true, cooldown: 0, reload: 0 })
  fire(g, 1)
  step(g)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const copy = {}
  assert.equal(restoreState(copy, snapshot), true)
  assert.equal(copy.range.generation, g.range.generation)
  assert.deepEqual(copy.range.rockets, g.range.rockets)
  assert.equal(copy.structureState.ownerAt('wall:front').removed.size, removedBefore)
  assert.equal(raycast(copy, { a: 3.5, b: 10, z: 0.53 }, { a: 18, b: 10, z: 0.53 }),
    raycast(g, { a: 3.5, b: 10, z: 0.53 }, { a: 18, b: 10, z: 0.53 }))
  ticks(g, 10)
  ticks(copy, 10)
  assert.deepEqual(copy.range.lastBatch, g.range.lastBatch)
  assert.equal(copy.structureState.revision, g.structureState.revision)
  // Tampered edit payloads are rejected before restoring the world.
  const badGeneration = JSON.parse(JSON.stringify(snapshot))
  badGeneration.game.range.edits.generation += 1
  assert.equal(restoreState({}, badGeneration), false)
  const badOwner = JSON.parse(JSON.stringify(snapshot))
  badOwner.game.range.edits.owners[0].id = 'missing:owner'
  assert.equal(restoreState({}, badOwner), false)
})

test('Sprengplatz creates, fires, saves, reconnects and resets across the server', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-'))
  const stateFile = join(dir, 'world.json')
  let server, a, b
  try {
    const run = seedMap(stateFile)
    server = await startServer(stateFile)
    const { cookie } = await login(server.port)
    a = await connect(server.port, { cookie, run: run.id, name: 'Alice' })
    b = await connect(server.port, { cookie, run: run.id, name: 'Bob' })
    await beginRun(server.port, [a, b], 'sprengplatz')
    assert.equal(a.snapshot.area, 'range')
    assert.equal(await action(server.port, a, { kind: 'addBot' }), 409)
    assert.equal(await action(server.port, a, { kind: 'deploy', type: -1 }), 409)
    assert.equal(await action(server.port, a, {
      kind: 'campInput',
      input: { ...input, yaw: Math.PI / 2 },
    }), 204)
    assert.equal(await action(server.port, a, { kind: 'rangerTrigger', down: true, yaw: Math.PI / 2, pitch: 0 }), 204)
    assert.equal(await action(server.port, a, { kind: 'rangerTrigger', down: false, yaw: Math.PI / 2, pitch: 0, press: 1 }), 204)
    await waitFor(() => savedRun(stateFile, run.id)?.game.range?.lastBatch?.impacts?.some(i => i.weapon === 'rocket'))
    const wallRevision = savedRun(stateFile, run.id).game.range.terrain.revision
    // A second player throws HE onto exposed soil, independent of the wall hit.
    assert.equal(await action(server.port, b, { kind: 'select', slot: 4 }), 204)
    for (const down of [true, false]) assert.equal(await action(server.port, b, {
      kind: 'rangerTrigger', down, yaw: Math.PI / 2, pitch: 0, press: 1,
    }), 204)
    await waitFor(() => savedRun(stateFile, run.id)?.game.range?.terrain?.revision > wallRevision)
    const saved = savedRun(stateFile, run.id).game
    assert.ok(saved.range.edits.revision > 0)
    await waitFor(() => b.snapshot.range.edits?.revision === saved.range.edits.revision)
    assert.deepEqual(b.snapshot.range.edits, saved.range.edits)
    for (const tab of [a, b]) {
      await waitFor(() => tab.snapshot.range.terrain?.revision === saved.range.terrain.revision)
      assert.deepEqual(tab.snapshot.range.terrain, saved.range.terrain)
    }
    await stopServer(server)
    a.close(); b.close()

    server = await startServer(stateFile)
    a = await connect(server.port, { cookie, run: run.id, seat: 1 })
    assert.deepEqual(a.snapshot.range.edits, saved.range.edits)
    assert.deepEqual(a.snapshot.range.terrain, saved.range.terrain)
    b = await connect(server.port, { cookie, run: run.id, seat: 2 })
    assert.deepEqual(b.snapshot.range.terrain, saved.range.terrain)
    assert.equal(a.snapshot.world, 'sprengplatz')
    assert.equal(a.snapshot.party.filter(p => p.type === 'ranger').length, 2)
    assert.ok(a.snapshot.run.active)
    const generation = a.snapshot.range.generation
    assert.equal(await action(server.port, a, { kind: 'reset' }), 204)
    await waitFor(() => a.snapshot.range.generation === generation + 1)
    assert.equal(a.snapshot.party.length, 2, 'all present seats are respawned')
    assert.ok(a.snapshot.party.every(p => p.hp === 100 && p.respawn === 0))
    assert.equal(a.snapshot.range.rockets.length, 0)
    await waitFor(() => b.snapshot.range.generation === generation + 1)
    for (const tab of [a, b]) assert.equal(tab.snapshot.range.terrain, undefined)
    assert.ok(!JSON.stringify(savedRun(stateFile, run.id)).includes('Infinity'))
  } finally {
    a?.close()
    b?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
})
