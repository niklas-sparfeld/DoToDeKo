import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, MeshBasicMaterial } from './public/vendor/three.module.min.js'
import { fresh } from './public/game.js'
import { compile, traceTile } from './public/voxel-grid.js'
import { topAt, raycast, resolve, moveBody } from './public/voxel-world.js'
import { W, sectorMap } from './public/world.js'
import { rifleRadius, rangerHeight } from './public/camp-map.js'
import {
  bakeBlueprint, bakeTowerBlueprint, bakeLandmarkBlueprint, bakeGateBlueprint,
  bakeBarricadeBlueprint, bakeCoverBlueprints, bakeTreeBlueprint,
  validateBlueprint, structuralSupport, cellChunkLinear,
} from './public/structure-blueprint.js'
import {
  createStructureState, placeStructure, applyImpactBatch, structureHealth,
  encodeStructureEdits, decodeStructureEdits, restoreStructureEdits,
  setStructureWidth, structureEditsEnabled, cellGlobalPosition,
} from './public/structure-damage.js'
import {
  changedStructureChunks, buildStructureChunkMesh, structureMeshGeometry, replaceStructureMesh,
  MAX_CHUNK_FLAMES,
} from './public/structure-mesh.js'
import { STRUCTURE_MATERIALS, parseStructureColor } from './public/structure-material.js'

const timber = { material: 'timber', role: 'structure' }
const stone = { material: 'stone', role: 'structure' }
const cellBox = (x, y, z, meta = timber, color = '#825032', anchor) =>
  [x + 0.5, y, z + 0.5, 1, 1, 1, color, 1, anchor ? { ...meta, anchor } : meta]

function bakeCells(id, cells, options = {}) {
  return bakeBlueprint({
    id,
    version: options.version ?? 1,
    groundY: options.groundY ?? 0,
    validate: options.validate !== false,
    build: emit => {
      for (const cell of cells) emit(...cell)
    },
  })
}

function cellCenter(owner, cell) {
  const pos = cellGlobalPosition(owner, cell)
  return {
    a: owner.col + (cell.x + 0.5) / 32,
    b: owner.row + (cell.z + 0.5) / 32,
    z: (owner.baseY + cell.y + 0.5) / 32,
  }
}

function airImpact(id, origin, options = {}) {
  return {
    tick: options.tick ?? 1,
    projectileId: id,
    shooterId: options.shooterId ?? 'ranger-1',
    role: options.role ?? 'ranger',
    weapon: options.weapon ?? 'explosive',
    origin,
    direction: options.direction ?? { a: 0, b: 0, z: 0 },
    radiusVoxels: options.radiusVoxels ?? 1,
    energy: options.energy ?? 100,
    ...(options.hit ? { hit: options.hit } : {}),
    ...(options.runId != null ? { runId: options.runId } : {}),
    ...(options.layoutGeneration != null ? { layoutGeneration: options.layoutGeneration } : {}),
  }
}

function countOccupied(tiles) {
  let count = 0
  for (const tile of tiles.values())
    for (const layer of tile.layers ?? []) if (layer)
      for (let i = 0; i < 1024; i++) count += layer[i] ? 0 : 0
  // Count from tile.cells for our blueprints and from bit masks for compile.
  return count
}

function occupancyCount(tile) {
  let count = 0
  for (const layer of tile.layers) {
    if (!layer) continue
    for (let i = 0; i < 1024; i++) {
      let bits = layer[i]
      while (bits) { bits &= bits - 1; count++ }
    }
  }
  return count
}

test('blueprints resolve material metadata, priority and colors independently of armor', () => {
  const base = bakeCells('colors', [
    cellBox(0, 0, 0, { ...timber, priority: 1 }, '#ff0000', 'base'),
  ])
  const recolored = bakeCells('colors', [
    cellBox(0, 0, 0, { ...timber, priority: 1 }, '#00ff00', 'base'),
  ])
  const cell = [...base.cells.values()][0]
  const other = [...recolored.cells.values()][0]
  assert.equal(cell.material, 'timber')
  assert.equal(cell.durability, STRUCTURE_MATERIALS.timber.durability)
  assert.equal(cell.armor, STRUCTURE_MATERIALS.timber.armor)
  assert.equal(other.armor, cell.armor)
  assert.equal(other.durability, cell.durability)
  assert.notEqual(cell.color, other.color)

  const overlap = bakeCells('overlap', [
    cellBox(0, 0, 0, { material: 'timber', role: 'structure', priority: 3 }, '#aa0000'),
    cellBox(0, 0, 0, { material: 'stone', role: 'structure', priority: 5 }, '#00aa00'),
  ])
  assert.equal(overlap.cells.size, 1)
  assert.equal([...overlap.cells.values()][0].material, 'stone')
  const late = bakeCells('late', [
    cellBox(0, 0, 0, { material: 'timber', role: 'structure', priority: 2 }, '#aa0000'),
    cellBox(0, 0, 0, { material: 'timber', role: 'structure', priority: 2 }, '#00aa00'),
  ])
  assert.equal([...late.cells.values()][0].color, '#00aa00')

  const trim = bakeCells('trim', [
    cellBox(0, 0, 0, { material: 'timber', role: 'structure', priority: 2 }, '#111111', 'base'),
    cellBox(0, 0, 0, { material: 'timber', role: 'trim', priority: 1 }, '#222222'),
  ])
  assert.equal([...trim.cells.values()][0].role, 'structure')

  // Colored cell still uses the material durability when damaged.
  const state = createStructureState({ permission: true })
  const owner = placeStructure(state, base, { ownerId: 'a' })
  const result = applyImpactBatch(state, [
    airImpact('hit', cellCenter(owner, cell), { energy: 11, radiusVoxels: 1 }),
  ])
  assert.equal(result.changed, true)
  assert.equal(structureHealth(owner).remainingUnits, STRUCTURE_MATERIALS.timber.durability - 10)
})

test('blueprint validation checks anchors, islands, floating cosmetics and fractional boxes', () => {
  const fractional = 0.2
  const tiles = compile(box => box(0.5, 0, 0.5, fractional * 32, 1, 1, '#fff'))
  const bp = bakeBlueprint({
    id: 'fractional',
    build: emit => emit(0.5, 0, 0.5, fractional * 32, 1, 1, '#ffffff', 1, { ...timber, anchor: 'base' }),
  })
  assert.equal(bp.cells.size, occupancyCount(tiles.get(0)))

  const floating = bakeCells('floating', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
    cellBox(0, 5, 0, { material: 'timber', role: 'trim', floating: true }),
  ])
  assert.equal(floating.validation.ok, true)
  assert.equal(validateBlueprint(floating).errors.length, 0)

  const island = bakeCells('island', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
    cellBox(0, 5, 0, timber),
  ], { validate: false })
  assert.equal(island.validation.ok, false)
  assert.ok(island.validation.errors.some(e => e.type === 'unsupported-island'))
  assert.throws(() => bakeCells('island', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
    cellBox(0, 5, 0, timber),
  ]), /unsupported-island/)

  const missing = bakeCells('missing', [cellBox(0, 5, 0, timber)], { validate: false })
  assert.ok(missing.validation.errors.some(e => e.type === 'missing-anchor'))
  assert.throws(() => bakeBlueprint({
    id: 'bad-color',
    build: emit => emit(0.5, 0, 0.5, 1, 1, 1, '#zzzzzz', 1, { ...timber, anchor: 'base' }),
  }), /Invalid structure color|validation failed/)
})

test('model emitters produce valid addressable structural blueprints including one-owner trees', () => {
  const tower = bakeTowerBlueprint({ structure: 'rune', color: '#ff0000', levels: [{}, {}, {}] }, 1)
  assert.equal(tower.validation.ok, true)
  assert.ok([...tower.cells.values()].some(c => c.material === 'stone'))
  assert.ok([...tower.cells.values()].some(c => c.role === 'structure'))

  const landmark = bakeLandmarkBlueprint('Cannon')
  assert.equal(landmark.validation.ok, true)
  assert.equal(bakeGateBlueprint(true).validation.ok, true)
  assert.equal(bakeBarricadeBlueprint(0.8).validation.ok, true)

  const cover = bakeCoverBlueprints(W)
  assert.ok(cover.length > 5, 'clearing solids are split into addressable owners')
  assert.equal(new Set(cover.map(o => o.id)).size, cover.length)
  assert.ok(cover.every(o => o.blueprint.validation.ok))
  assert.ok(cover.some(o => o.kind === 'crate'))
  const yard = bakeCoverBlueprints(W, { yard: true })
  assert.ok(yard.length > 5)
  assert.equal(new Set(yard.map(o => o.id)).size, yard.length)

  const map = sectorMap(42, 'forest', 1)
  const treeId = [...Array(W * 21).keys()].find(i => map.tree[i])
  const tree = bakeTreeBlueprint(map, treeId, [])
  assert.equal(tree.validation.ok, true)
  assert.ok(tree.tiles.size >= 1)
  assert.ok([...tree.cells.values()].some(c => c.material === 'timber'))
  assert.ok([...tree.cells.values()].some(c => c.role === 'foliage'))
  // A 3x3 tree owner keeps one owner identity across all nine possible tiles.
  const surrounding = bakeCells('tree-nine', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
    ...[-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dz =>
      cellBox(dx * 32 - 14, 4, dz * 32 - 14, { material: 'timber', role: 'foliage' }))),
  ], { validate: false })
  assert.equal(surrounding.tiles.size, 9)
  const reach = structuralSupport(surrounding, new Set())
  assert.ok(reach.size >= 1)
})

test('ray queries report owner, face and local cell while preserving fractions and clearance', () => {
  const g = fresh('camp', 1, 7)
  const wallCells = []
  for (let y = 0; y < 16; y++) for (let z = -5; z <= 5; z++) wallCells.push(cellBox(0, y, z, timber, '#825032', y === 0 ? 'base' : false))
  const wall = bakeCells('wall', wallCells)
  const state = createStructureState({ width: W, permission: { structures: true } })
  g.structureState = state
  const owner = placeStructure(state, wall, { ownerId: 'wall', col: 4, row: 3 })

  const origin = { a: 3.5, b: 3 + 0.5 / 32, z: 8.5 / 32 }
  const end = { a: 4.5, b: origin.b, z: origin.z }
  const query = {}
  const before = raycast(g, origin, end, query)
  assert.ok(before < 1)
  assert.equal(query.owner, 'wall')
  assert.equal(query.ownerId, 'wall')
  assert.deepEqual(query.face, { a: -1, b: 0, z: 0 })
  assert.deepEqual(query.localCell, { x: 0, y: 8, z: 0 })
  const direct = {}
  const trace = traceTile(wall.tiles.get('0,0'),
    (origin.a + 0.5 - 4) * 32, 8.5, (origin.b + 0.5 - 3) * 32, 32, 0, 0, 0, 1, direct)
  assert.equal(before, trace)
  assert.deepEqual(direct.face, { a: -1, b: 0, z: 0 })
  assert.deepEqual(direct.localCell, { x: 16, y: 8, z: 16 })

  // From the opposite side the outward face flips.
  const reverse = {}
  assert.ok(raycast(g, end, origin, reverse) < 1)
  assert.deepEqual(reverse.face, { a: 1, b: 0, z: 0 })
  assert.deepEqual(reverse.localCell, { x: 0, y: 8, z: 0 })

  // A pistol-sized slit lets a ray pass while a body footprint still fails.
  const hole = [...wall.cells.values()].find(c => c.x === 0 && c.y === 8 && c.z === 0)
  const slit = applyImpactBatch(state, [
    airImpact('slit', cellCenter(owner, hole), { energy: 100, radiusVoxels: 1 }),
  ])
  assert.equal(slit.changed, true)
  const holeQuery = {}
  assert.equal(raycast(g, origin, end, holeQuery), Infinity)
  assert.equal(holeQuery.owner, null)
  const bodyA = owner.col + 0.5 / 32, bodyB = owner.row + 0.5 / 32
  assert.equal(topAt(g, bodyA, bodyB, 0.16), 0.5, 'swept body still hits surrounding wall')
  const move = moveBody(g, { a: bodyA, b: bodyB, z: 0, grounded: true, vz: 0 }, 0.1, 0, 0, rifleRadius, rangerHeight)
  assert.equal(move.ground, 0.5)
  assert.equal(move.ground > 0.16, true)

  // Widen the opening with a larger blast until the footprint is clear.
  const widen = applyImpactBatch(state, [
    airImpact('widen', cellCenter(owner, hole), { energy: 100000, radiusVoxels: 12 }),
  ])
  assert.equal(widen.changed, true)
  assert.equal(topAt(g, bodyA, bodyB, 0.16), 0, 'body can now walk through the breach')
  const wideQuery = {}
  assert.equal(raycast(g, origin, end, wideQuery), Infinity)
  assert.equal(structureHealth(owner).remainingUnits, 0)
})

test('impacts accept only authorized ranger HE and rockets, and missing permission allocates no edits', () => {
  const wall = bakeCells('permission-wall', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
  ])
  for (const permission of [undefined, false, {}, { launcher: true }, { structures: false }]) {
    assert.equal(structureEditsEnabled(permission), false)
    const state = createStructureState({ permission })
    const owner = placeStructure(state, wall, { ownerId: 'wall' })
    const impact = airImpact('a', cellCenter(owner, [...wall.cells.values()][0]), { energy: 100 })
    const result = applyImpactBatch(state, [impact])
    assert.equal(result.permission, false)
    assert.equal(result.accepted, 0)
    assert.equal(result.changed, false)
    assert.equal(result.revision, 0)
    assert.equal(owner.removed, null)
    assert.equal(owner.durability, null)
    assert.equal(structureHealth(owner).remainingUnits, wall.initialUnits)
  }
  for (const permission of [true, { structures: true }, { structuralEdits: true }])
    assert.equal(structureEditsEnabled(permission), true)

  const state = createStructureState({ permission: { structures: true }, runId: 'run-a', layoutGeneration: 3 })
  const owner = placeStructure(state, wall, { ownerId: 'wall' })
  const origin = cellCenter(owner, [...wall.cells.values()][0])
  const rejected = applyImpactBatch(state, [
    airImpact('role', origin, { role: 'guard' }),
    airImpact('pistol', origin, { weapon: 'pistol' }),
    airImpact('rifle', origin, { weapon: 'rifle' }),
    airImpact('mortar', origin, { weapon: 'mortar' }),
    airImpact('radius', origin, { radiusVoxels: 999 }),
    airImpact('energy', origin, { energy: 0 }),
    airImpact('run', origin, { runId: 'run-b' }),
    airImpact('generation', origin, { layoutGeneration: 2 }),
    { ...airImpact('bad-hit', origin), hit: { ownerId: 'missing', localCell: { x: 0, y: 0, z: 0 }, face: '-x' } },
  ])
  assert.equal(rejected.accepted, 0)
  assert.equal(rejected.changed, false)
  assert.deepEqual(rejected.rejected.map(r => r.reason),
    ['role', 'weapon', 'weapon', 'weapon', 'radius', 'energy', 'run', 'generation', 'owner'])
  assert.equal(owner.removed, null)

  const duplicate = applyImpactBatch(state, [
    airImpact('same', origin, { energy: 100 }),
    airImpact('same', origin, { energy: 100 }),
  ])
  assert.equal(duplicate.accepted, 1)
  assert.equal(duplicate.rejected.length, 1)
  assert.equal(duplicate.rejected[0].reason, 'duplicate')

  const rocketState = createStructureState({ permission: true })
  const rocketOwner = placeStructure(rocketState, wall, { ownerId: 'wall' })
  const rocket = applyImpactBatch(rocketState, [
    airImpact('rocket', cellCenter(rocketOwner, [...wall.cells.values()][0]), { weapon: 'rocket', energy: 100 }),
  ])
  assert.equal(rocket.accepted, 1)
  assert.equal(rocket.changed, true)
})

test('range-sized HE impacts accept world-axis faces and tile-local hit cells', () => {
  const wallCells = []
  for (let y = 0; y < 16; y++) for (let z = -5; z <= 5; z++)
    wallCells.push(cellBox(0, y, z, timber, '#825032', y === 0 ? 'base' : false))
  const wall = bakeCells('range-wall', wallCells)
  const state = createStructureState({ width: W, permission: { structural: true } })
  const owner = placeStructure(state, wall, { ownerId: 'wall', col: 4, row: 3 })
  const cell = [...wall.cells.values()].find(c => c.x === 0 && c.y === 8 && c.z === 0)
  const origin = cellCenter(owner, cell)
  const impact = airImpact('he', origin, {
    radiusVoxels: 102, energy: 120, direction: { a: 1, b: 0, z: 0 },
    hit: {
      ownerId: 'wall',
      localCell: { x: 16, y: 8, z: 16, a: 4, b: 3 },
      face: { a: -1, b: 0, z: 0 },
    },
  })
  const result = applyImpactBatch(state, [impact])
  assert.equal(result.accepted, 1)
  assert.equal(result.changed, true)
  assert.equal(owner.removed.has(cell.key), true)
  assert.ok(result.events.length <= 64)
})

test('directional blasts shield the far side of a wall and repeated hits deepen the breach', () => {
  const cells = []
  for (let x = 0; x < 3; x++) for (let y = 0; y < 9; y++) for (let z = -4; z <= 4; z++)
    cells.push(cellBox(x, y, z, timber, '#825032', y === 0 ? 'base' : false))
  const wall = bakeCells('thick-wall', cells)
  const state = createStructureState({ permission: true })
  const owner = placeStructure(state, wall, { ownerId: 'wall', col: 6, row: 6 })
  const target = [...wall.cells.values()].find(c => c.x === 0 && c.y === 4 && c.z === 0)
  const behind = [...wall.cells.values()].find(c => c.x === 1 && c.y === 4 && c.z === 0)
  const behind2 = [...wall.cells.values()].find(c => c.x === 2 && c.y === 4 && c.z === 0)
  const center = cellCenter(owner, target)
  const hit = {
    ownerId: 'wall',
    localCell: { x: target.x, y: target.y, z: target.z },
    face: '-x',
  }
  const strike = (id, targetCell = target) => airImpact(id, { a: center.a - 0.5, b: center.b, z: center.z }, {
    direction: { a: 1, b: 0, z: 0 }, radiusVoxels: 2, energy: 80,
    hit: targetCell === target ? hit : {
      ownerId: 'wall', localCell: { x: targetCell.x, y: targetCell.y, z: targetCell.z }, face: '-x',
    },
  })
  const first = applyImpactBatch(state, [strike('one')])
  assert.equal(first.changed, true)
  assert.equal(owner.removed.has(target.key), true)
  assert.equal(owner.removed.has(behind.key), false)
  assert.equal(owner.durability?.get(behind.key) ?? behind.durability, behind.durability)
  assert.equal(owner.durability?.get(behind2.key) ?? behind2.durability, behind2.durability)

  const second = applyImpactBatch(state, [strike('two', behind)])
  assert.equal(second.changed, true)
  assert.ok(owner.removed.has(behind.key) || (owner.durability?.get(behind.key) ?? behind.durability) < behind.durability,
    'a second hit enters the opened hole')
  assert.ok(owner.removed.has(target.key))
})

test('impact damage shells are deterministic but have noisy rims', () => {
  const cells = []
  for (let x = -5; x <= 5; x++) for (let y = 0; y <= 5; y++)
    cells.push(cellBox(x, y, 0, { ...timber, durability: 60, anchor: y === 0 ? 'base' : false }))
  const fixture = bakeCells('noisy-shell', cells)
  const applySeed = id => {
    const state = createStructureState({ width: W, permission: true })
    const owner = placeStructure(state, fixture, { ownerId: 'wall', col: 6, row: 6 })
    const center = [...fixture.cells.values()].find(c => c.x === 0 && c.y === 2 && c.z === 0)
    const result = applyImpactBatch(state, [
      airImpact(id, cellCenter(owner, center), { radiusVoxels: 6, energy: 300 }),
    ])
    return {
      removed: [...(owner.removed ?? [])].sort((a, b) => a - b),
      durability: [...(owner.durability ?? [])].sort((a, b) => a[0] - b[0]),
      changed: result.changed,
    }
  }
  const first = applySeed('rim-a')
  assert.equal(first.changed, true)
  assert.ok(first.removed.length > 0)
  assert.deepEqual(applySeed('rim-a'), first, 'same impact repeats the same damage')
  assert.notDeepEqual(applySeed('rim-b'), first, 'different impacts use independent rim noise')
})

test('air bursts, overlapping owners and reversed simultaneous impact order agree', () => {
  const cells = [
    cellBox(0, 0, 0, { ...timber, durability: 100 }, '#825032', 'base'),
    cellBox(0, 1, 0, { ...timber, durability: 100 }),
    cellBox(0, 2, 0, { ...timber, durability: 100 }),
  ]
  const wall = bakeCells('burst', cells)
  const makeState = () => {
    const state = createStructureState({ width: W, permission: true })
    const a = placeStructure(state, wall, { ownerId: 'owner-a', col: 3, row: 3 })
    const b = placeStructure(state, wall, { ownerId: 'owner-b', col: 3, row: 3 })
    return { state, a, b }
  }
  const one = makeState()
  const targetA = [...wall.cells.values()].find(c => c.y === 1)
  const origin = cellCenter(one.a, targetA)
  const impacts = [
    airImpact('air', origin, { energy: 120, radiusVoxels: 2 }),
    { ...airImpact('direct', origin, { energy: 150, radiusVoxels: 1 }), hit: {
      ownerId: 'owner-b', localCell: { x: targetA.x, y: targetA.y, z: targetA.z }, face: '+y',
    } },
  ]
  const forward = applyImpactBatch(one.state, impacts)
  const two = makeState()
  const reversed = applyImpactBatch(two.state, [...impacts].reverse())
  assert.equal(forward.changed, true)
  assert.equal(forward.accepted, 2)
  assert.deepEqual(forward.dirtyTiles, reversed.dirtyTiles)
  assert.equal(forward.revision, reversed.revision)
  assert.deepEqual(forward.events, reversed.events)
  assert.deepEqual(forward.edits, reversed.edits)
  assert.equal(structureHealth(one.a).hp, structureHealth(two.a).hp)
  assert.equal(structureHealth(one.b).hp, structureHealth(two.b).hp)
  assert.ok(one.a.removed?.size || one.a.durability?.size)
  assert.ok(one.b.removed?.size || one.b.durability?.size)
  assert.ok(forward.events.length <= 64)
})

test('derived health counts removed, cracked and detached remaining units once', () => {
  const boxes = [
    cellBox(0, 0, 0, { ...timber, durability: 100, anchor: 'base' }),
    cellBox(1, 0, 0, { ...timber, durability: 470, anchor: 'base' }),
    cellBox(0, 1, 0, { ...timber, durability: 80 }),
  ]
  for (let y = 2; y < 9; y++) boxes.push(cellBox(0, y, 0, { ...timber, durability: 50 }))
  const fixture = bakeCells('health', boxes)
  assert.equal(fixture.initialUnits, 1000)
  const state = createStructureState({ permission: true })
  const owner = placeStructure(state, fixture, { ownerId: 'tower', col: 5, row: 5 })
  const bridge = [...fixture.cells.values()].find(c => c.x === 0 && c.y === 1)
  const side = [...fixture.cells.values()].find(c => c.x === 1 && c.y === 0)
  const result = applyImpactBatch(state, [
    airImpact('cut', cellCenter(owner, bridge), { energy: 200, radiusVoxels: 1 }),
    airImpact('crack', cellCenter(owner, side), { energy: 21, radiusVoxels: 1 }),
  ])
  assert.equal(result.changed, true)
  const health = structureHealth(owner)
  assert.equal(health.remainingUnits, 550)
  assert.equal(health.hp, 55)
  assert.equal(health.maxHp, 100)
  assert.equal(result.owners[0].detached, 7)
  assert.equal(result.owners[0].health.hp, 55)
  assert.ok(result.events.some(e => e.type === 'collapse'))
})

test('cross-seam collapse removes disconnected matter across tiles and marks seam neighbors dirty', () => {
  const cells = []
  for (let y = 0; y <= 10; y++) cells.push(cellBox(15, y, 0, {
    ...timber, durability: 100, anchor: y === 0 ? 'base' : false,
  }))
  // Bridge cell in the next tile, with a suspended block hanging from it.
  cells.push(cellBox(16, 10, 0, { ...timber, durability: 30 }))
  for (let z = -1; z <= 1; z++) for (let y = 8; y <= 10; y++)
    cells.push(cellBox(17, y, z, { ...timber, durability: 30 }))
  const fixture = bakeCells('seam', cells)
  assert.ok(fixture.tiles.has('0,0'))
  assert.ok(fixture.tiles.has('1,0'))
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, fixture, { ownerId: 'seam', col: 5, row: 5 })
  const bridge = [...fixture.cells.values()].find(c => c.x === 16 && c.y === 10 && c.z === 0)
  const result = applyImpactBatch(state, [
    airImpact('bridge', cellCenter(owner, bridge), { energy: 100, radiusVoxels: 1 }),
  ])
  assert.equal(result.changed, true)
  assert.ok(owner.removed.has(bridge.key))
  const hanging = [...fixture.cells.values()].find(c => c.x === 17 && c.y === 8 && c.z === 0)
  assert.ok(owner.removed.has(hanging.key), 'disconnected block across the seam falls')
  assert.ok(result.owners[0].detached >= 9)
  const leftTile = 5 * W + 5, rightTile = 5 * W + 6
  assert.ok(result.dirtyTiles.includes(leftTile))
  assert.ok(result.dirtyTiles.includes(rightTile))
  // Local coordinates stay stable when the world width changes.
  setStructureWidth(state, W + 10)
  const crackCell = [...fixture.cells.values()].find(c => c.x === 15 && c.y === 5)
  const next = applyImpactBatch(state, [
    airImpact('crack', cellCenter(owner, crackCell), { energy: 21, radiusVoxels: 1 }),
  ])
  assert.equal(next.changed, true)
  assert.ok(next.dirtyTiles.includes(5 * (W + 10) + 5))
})

test('edit codec round-trips cracks, removals, tombstones and rejects mismatches', () => {
  const makeFixture = () => {
    const cells = [
      cellBox(0, 0, 0, { ...timber, durability: 100, anchor: 'base' }),
      cellBox(0, 1, 0, { ...timber, durability: 100 }),
      cellBox(1, 0, 0, { ...timber, durability: 100, anchor: 'base' }),
      cellBox(1, 1, 0, { ...timber, durability: 100 }),
      cellBox(2, 0, 0, { ...timber, durability: 100, anchor: 'base' }),
      cellBox(2, 1, 0, { ...timber, durability: 100 }),
    ]
    return bakeCells('codec', cells)
  }
  const fixture = makeFixture()
  const state = createStructureState({ width: W, permission: true, runId: 'run', layoutGeneration: 2, world: 'range' })
  const owner = placeStructure(state, fixture, { ownerId: 'building', col: 8, row: 8 })
  const target = [...fixture.cells.values()].find(c => c.x === 0 && c.y === 1)
  const crack = [...fixture.cells.values()].find(c => c.x === 1 && c.y === 1)
  applyImpactBatch(state, [
    airImpact('remove', cellCenter(owner, target), { energy: 1000, radiusVoxels: 1 }),
    airImpact('crack', cellCenter(owner, crack), { energy: 21, radiusVoxels: 1 }),
  ])
  // Remove the right-hand bottom anchor by a second impact.
  const right = [...fixture.cells.values()].find(c => c.x === 2 && c.y === 0)
  applyImpactBatch(state, [airImpact('right', cellCenter(owner, right), { energy: 100, radiusVoxels: 1 })])
  const payload = encodeStructureEdits(state)
  assert.equal(payload.version, 1)
  assert.equal(payload.world, 'range')
  assert.equal(payload.generation, 2)
  assert.equal(payload.owners.length, 1)
  assert.equal(payload.owners[0].blueprint.id, 'codec')
  assert.equal(payload.owners[0].blueprint.revision, 1)
  const text = JSON.stringify(payload)
  const decoded = decodeStructureEdits(text, { blueprints: { codec: fixture }, world: 'range', generation: 2 })
  assert.ok(decoded.owners.get('building').removed.size > 0)
  assert.ok(decoded.owners.get('building').durability.size > 0)

  const restoredState = createStructureState({
    width: W, permission: true, runId: 'run', layoutGeneration: 2, world: 'range',
  })
  placeStructure(restoredState, fixture, { ownerId: 'building', col: 8, row: 8 })
  restoreStructureEdits(restoredState, payload, { blueprints: { codec: fixture } })
  const restored = restoredState.owners.get('building')
  assert.deepEqual(structureHealth(restored), structureHealth(owner))
  assert.deepEqual(JSON.parse(JSON.stringify(encodeStructureEdits(restoredState))), payload)
  assert.equal(restored.viewCache.size, 0)

  // A second untouched state shares the intact blueprint without edit maps.
  const twin = createStructureState({ width: W, permission: true })
  const twinOwner = placeStructure(twin, fixture, { ownerId: 'twin', col: 8, row: 8 })
  assert.equal(twinOwner.removed, null)
  assert.equal(twinOwner.durability, null)
  const tile = twin.partsAt(8, 8)[0]
  assert.equal(tile.layers, fixture.tiles.get('0,0').layers)

  // Tombstone for a fully removed object.
  const small = bakeCells('small', [cellBox(0, 0, 0, { ...timber, durability: 40, anchor: 'base' })])
  const tombState = createStructureState({ width: W, permission: true })
  const tombOwner = placeStructure(tombState, small, { ownerId: 'small', col: 3, row: 3 })
  applyImpactBatch(tombState, [airImpact('tomb', cellCenter(tombOwner, [...small.cells.values()][0]), { energy: 500 })])
  const tombPayload = encodeStructureEdits(tombState)
  assert.equal(tombPayload.owners[0].tombstone, true)
  assert.equal(tombPayload.owners[0].chunks, undefined)
  const tombRestored = createStructureState({ width: W, permission: true })
  placeStructure(tombRestored, small, { ownerId: 'small', col: 3, row: 3 })
  restoreStructureEdits(tombRestored, tombPayload, { blueprints: { small } })
  assert.equal(structureHealth(tombRestored.owners.get('small')).dead, true)
  assert.equal(tombRestored.owners.get('small').removed.size, small.cells.size)

  // Explicit validation failures.
  assert.throws(() => decodeStructureEdits({ ...payload, version: 99 }, { blueprints: { codec: fixture } }),
    /Unsupported structure edit version/)
  assert.throws(() => decodeStructureEdits(text, { blueprints: { codec: { ...fixture, version: 2 } } }),
    /blueprint revision mismatch/)
  assert.throws(() => decodeStructureEdits({ ...payload, owners: [{ ...payload.owners[0], blueprint: { id: 'codec', revision: 2 } }] },
    { blueprints: { codec: fixture } }), /blueprint revision mismatch/)
  assert.throws(() => decodeStructureEdits(text, { blueprints: { codec: fixture }, generation: 3 }),
    /generation mismatch/)
  assert.throws(() => decodeStructureEdits({ ...payload, revision: -1 }, { blueprints: { codec: fixture } }),
    /revision/)
  assert.throws(() => decodeStructureEdits(text, { blueprints: { codec: fixture }, maxDecodedCells: 1 }),
    /decoded cell limit/)
  const outOfBounds = {
    version: 1, revision: 1, owners: [{
      id: 'building', blueprint: { id: 'codec', revision: 1 },
      chunks: [{ chunk: [9, 9, 9], removed: { runs: [0, 1] } }],
    }],
  }
  assert.throws(() => decodeStructureEdits(outOfBounds, { blueprints: { codec: fixture } }), /out of bounds/)
  const validLinear = cellChunkLinear([...fixture.cells.values()][0])
  const badDurability = {
    version: 1, revision: 1, owners: [{
      id: 'building', blueprint: { id: 'codec', revision: 1 },
      chunks: [{ chunk: [0, 0, 0], durability: [validLinear, 999] }],
    }],
  }
  assert.throws(() => decodeStructureEdits(badDurability, { blueprints: { codec: fixture } }), /Invalid durability/)
  const missingOwner = createStructureState({
    width: W, permission: true, world: 'range', runId: 'run', layoutGeneration: 2,
  })
  assert.throws(() => restoreStructureEdits(missingOwner, payload, { blueprints: { codec: fixture } }),
    /owner missing/)
})

test('packed masks bound fragmented edits and decoded data stays deterministic', () => {
  const cells = []
  for (let y = 0; y < 8; y++) for (let z = -16; z < 16; z++) for (let x = -16; x < 16; x++)
    cells.push(cellBox(x, y, z, { ...timber, durability: 60, anchor: 'base' }))
  const grid = bakeCells('fragmented', cells, { validate: false })
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, grid, { ownerId: 'fragmented', col: 0, row: 0 })
  // 16 * 32 * 8 isolated removals -> more than MAX_RUN_ENTRIES (1024) runs.
  owner.removed = new Set()
  owner.removedByTile = new Map([['0,0', owner.removed]])
  for (const cell of grid.cells.values()) {
    if ((cell.x + 16) % 2) continue
    owner.removed.add(cell.key)
  }
  assert.equal(owner.removed.size, 16 * 32 * 8)
  const payload = encodeStructureEdits(state, { owners: [owner] })
  const chunk = payload.owners[0].chunks[0]
  assert.ok(chunk.removed.mask, 'fragmented removals use the dense packed fallback')
  assert.equal(chunk.removed.runs, undefined)
  const decoded = decodeStructureEdits(payload, { blueprints: { fragmented: grid }, maxDecodedCells: 200000 })
  assert.equal(decoded.owners.get('fragmented').removed.size, owner.removed.size)
  const again = encodeStructureEdits(state, { owners: [owner] })
  assert.deepEqual(again, payload)
})

test('chunk meshes merge faces, expose cut faces, tint damage and dispose replaced buffers', () => {
  const cells = []
  for (let z = -3; z <= 3; z++) for (let y = 0; y < 7; y++)
    cells.push(cellBox(0, y, z, { ...timber, durability: 100, anchor: y === 0 ? 'base' : false }, '#806040'))
  const wall = bakeCells('mesh-wall', cells)
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, wall, { ownerId: 'wall', col: 4, row: 4 })
  const intact = buildStructureChunkMesh(owner, [0, 0, 0])
  assert.ok(intact.positions.length > 0)
  assert.ok(intact.quads <= 6, 'coplanar runs of equal finish merge into a box')
  assert.equal(intact.cutFaces, 0)
  assert.equal(intact.flames.length, 0)
  assert.ok(intact.positions.every(Number.isFinite))
  assert.ok(intact.normals.every(Number.isFinite))
  assert.ok(intact.colors.every(Number.isFinite))

  const center = [...wall.cells.values()].find(c => c.x === 0 && c.y === 3 && c.z === 0)
  const origin = cellCenter(owner, center)
  // Crack the center badly while keeping it alive -> tint, cracks and flames.
  applyImpactBatch(state, [airImpact('crack', origin, { energy: 66, radiusVoxels: 1 })])
  const cracked = buildStructureChunkMesh(owner, [0, 0, 0])
  assert.ok(cracked.positions.length > 0)
  assert.notDeepEqual([...cracked.colors], [...intact.colors])
  assert.ok(cracked.flames.length > 0 && cracked.flames.length <= MAX_CHUNK_FLAMES)
  const low = buildStructureChunkMesh(owner, [0, 0, 0], { detail: 'low' })
  assert.equal(low.flames.length, 0)
  assert.equal(low.cracks, 0)

  // Remove the center cell -> cut faces expose fresh inner material.
  applyImpactBatch(state, [airImpact('cut', origin, { energy: 200, radiusVoxels: 1 })])
  const cut = buildStructureChunkMesh(owner, [0, 0, 0])
  assert.ok(cut.cutFaces >= 4)
  assert.ok(cut.quads > cracked.quads)
  const inner = parseStructureColor(STRUCTURE_MATERIALS.timber.innerColor)
  const innerColor = [inner.r / 255, inner.g / 255, inner.b / 255]
  let foundInner = false
  for (let i = 0; i < cut.colors.length; i += 3) {
    const r = cut.colors[i], g = cut.colors[i + 1], b = cut.colors[i + 2]
    const max = Math.max(r, g, b) || 1
    if (Math.abs(r / max - innerColor[0] / Math.max(...innerColor)) < 0.02 &&
        Math.abs(g / max - innerColor[1] / Math.max(...innerColor)) < 0.02 &&
        Math.abs(b / max - innerColor[2] / Math.max(...innerColor)) < 0.02) foundInner = true
  }
  assert.ok(foundInner, 'cut faces use the fresh inner material colour')

  const geometry = structureMeshGeometry(intact)
  assert.equal(geometry.attributes.position.count, intact.positions.length / 3)
  assert.equal(geometry.index.count, intact.indices.length)
  assert.equal(geometry.attributes.position.count, intact.quads * 4)
  geometry.dispose()

  const group = new Group()
  const material = new MeshBasicMaterial({ vertexColors: true })
  const first = replaceStructureMesh(group, null, intact, material, { position: [4, 0, 4] })
  assert.equal(group.children.length, 1)
  assert.equal(first.position.x, 4)
  let disposedFirst = false
  first.geometry.addEventListener('dispose', () => { disposedFirst = true })
  const second = replaceStructureMesh(group, first, cut, material)
  assert.equal(disposedFirst, true)
  assert.equal(group.children.length, 1)
  assert.equal(group.children[0], second)
  let disposedSecond = false
  second.geometry.addEventListener('dispose', () => { disposedSecond = true })
  assert.equal(replaceStructureMesh(group, second, null, material), null)
  assert.equal(disposedSecond, true)
  assert.equal(group.children.length, 0)
})

test('fractional-box blueprints generate the same first-hit silhouette as the occupancy grid', () => {
  const boxes = [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }, '#806040'),
    [1.5, 0, 0.5, 0.3, 1, 1, '#806040', 1, timber],
    [1.5, 1, 0.5, 1.2, 1, 0.4, '#806040', 1, timber],
  ]
  const slope = bakeBlueprint({ id: 'fractional-mesh', build: emit => { for (const b of boxes) emit(...b) } })
  const tiles = compile(emit => {
    for (const b of boxes) emit(b[0], b[1], b[2], b[3], b[4], b[5], b[6])
  })
  assert.equal(slope.cells.size, occupancyCount(tiles.get(0)))
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, slope, { ownerId: 'slope' })
  const mesh = buildStructureChunkMesh(owner, [0, 0, 0])
  const minX = Math.min(...[...slope.cells.values()].map(c => c.x)) / 32
  const maxX = Math.max(...[...slope.cells.values()].map(c => c.x + 1)) / 32
  const minZ = Math.min(...[...slope.cells.values()].map(c => c.z)) / 32
  const maxZ = Math.max(...[...slope.cells.values()].map(c => c.z + 1)) / 32
  assert.equal(mesh.bounds.minX, minX)
  assert.equal(mesh.bounds.maxX, maxX)
  assert.equal(mesh.bounds.minZ, minZ)
  assert.equal(mesh.bounds.maxZ, maxZ)
})

test('tree trunk cuts detach the crown while ground shrubs and floating trim behave independently', () => {
  const cells = []
  for (let y = 0; y < 10; y++) cells.push(cellBox(0, y, 0, { ...timber, durability: 60 }, '#65452e'))
  for (let z = -3; z <= 3; z++) for (let y = 10; y < 13; y++)
    cells.push(cellBox(0, y, z, { material: 'timber', role: 'foliage', durability: 12 }, '#487648'))
  cells.push(cellBox(1, 11, 0, { material: 'timber', role: 'trim', durability: 8 }, '#cc9966'))
  cells.push(cellBox(-5, 0, 0, { material: 'foliage', role: 'foliage', durability: 12, floating: true }, '#4d7634'))
  cells.push(cellBox(-6, 4, 0, { material: 'timber', role: 'trim', durability: 8, floating: true }, '#cc9966'))
  const tree = bakeCells('tree', cells)
  assert.equal(tree.validation.ok, true)
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, tree, { ownerId: 'tree', col: 10, row: 10 })
  const trunk = [...tree.cells.values()].find(c => c.x === 0 && c.y === 4 && c.z === 0)
  const result = applyImpactBatch(state, [
    airImpact('cut-trunk', cellCenter(owner, trunk), { energy: 200, radiusVoxels: 1 }),
  ])
  assert.equal(result.changed, true)
  assert.ok(owner.removed.has(trunk.key))
  const crown = [...tree.cells.values()].find(c => c.x === 0 && c.y === 11 && c.z === 0)
  assert.ok(owner.removed.has(crown.key), 'severed crown detaches')
  const attachedTrim = [...tree.cells.values()].find(c => c.x === 1 && c.y === 11)
  assert.ok(owner.removed.has(attachedTrim.key), 'trim attached to the severed crown detaches')
  const shrub = [...tree.cells.values()].find(c => c.x === -5 && c.y === 0)
  assert.equal(owner.removed.has(shrub.key), false, 'intentionally floating shrub stays cosmetic')
  const trim = [...tree.cells.values()].find(c => c.x === -6 && c.y === 4)
  assert.equal(owner.removed.has(trim.key), false)
})

test('intact local-cell helpers map between owners and world tiles consistently', () => {
  const bp = bakeCells('local', [
    cellBox(0, 0, 0, { ...timber, anchor: 'base' }),
    cellBox(15, 0, 0, timber),
    cellBox(16, 0, 0, timber),
    cellBox(0, 0, 15, timber),
    cellBox(0, 0, 16, timber),
  ])
  const state = createStructureState({ width: W, permission: true })
  const owner = placeStructure(state, bp, { ownerId: 'local', col: 7, row: 9 })
  for (const cell of bp.cells.values()) {
    const g = cellGlobalPosition(owner, cell)
    assert.equal(g.x, owner.col * 32 + 16 + cell.x)
    assert.equal(g.z, owner.row * 32 + 16 + cell.z)
    assert.equal(cellChunkLinear(cell), (cell.y & 31) * 1024 +
      (cell.z - cell.tileDy * 32 + 16) * 32 + (cell.x - cell.tileDx * 32 + 16))
  }
  const left = state.partsAt(7, 9)[0]
  const right = state.partsAt(8, 9)[0]
  assert.ok(left && right)
  assert.equal(left.toLocalCell({ x: 16, y: 0, z: 16 }).x, 0)
  assert.equal(right.toLocalCell({ x: 0, y: 0, z: 16 }).x, 16)
})

test('a wire damage patch remeshes its exposed seams and skips unrelated chunks', () => {
  const keys = ['0,0,0', '1,0,0', '0,0,1', '0,-1,0', '0,0,2', '1,1,0']
  const blueprint = { chunks: new Map(keys.map(key => [key, {}])) }
  const untouched = { chunk: [0, 0, 2] }
  const before = { chunks: [untouched] }
  const after = { chunks: [untouched, { chunk: [0, 0, 0] }] }
  assert.deepEqual(changedStructureChunks(blueprint, before, after).sort(), keys.slice(0, 4).sort())
  assert.deepEqual(changedStructureChunks(blueprint, after, before).sort(), keys.slice(0, 4).sort())
  assert.deepEqual(changedStructureChunks(blueprint, after, { tombstone: true }), keys)
})
