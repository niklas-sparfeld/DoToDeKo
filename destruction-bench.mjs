// Repeatable headless structural destruction benchmark.
// Run from the checkout being measured; the optional argument selects another
// checkout for before/after comparison using this same workload.
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(process.argv[2] ?? '.')
const load = name => import(pathToFileURL(resolve(root, 'public/' + name + '.js')))
const { bakeBlueprint } = await load('structure-blueprint')
const {
  createStructureState, placeStructure, applyImpactBatch,
  encodeStructureEdits, decodeStructureEdits, structureHealth,
} = await load('structure-damage')
const { buildStructureChunkMesh } = await load('structure-mesh')

const timber = { material: 'timber', role: 'structure' }
const cellBox = (x, y, z, meta = timber, color = '#825032', anchor) =>
  [x + 0.5, y, z + 0.5, 1, 1, 1, color, 1, anchor ? { ...meta, anchor } : meta]

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(3)
}

function resetOwner(owner) {
  owner.removed = null
  owner.durability = null
  owner.removedByTile = null
  owner.viewCache.clear()
  owner.remainingUnits = owner.initialUnits
  owner.revision = 0
}

function impactFor(id, owner, cell, radius, energy, face = '-x') {
  return {
    tick: 1, projectileId: id, shooterId: 'bench', role: 'ranger', weapon: 'explosive',
    origin: {
      a: owner.col + (cell.x + 0.5) / 32,
      b: owner.row + (cell.z + 0.5) / 32,
      z: (owner.baseY + cell.y + 0.5) / 32,
    },
    direction: face === '-x' ? { a: 1, b: 0, z: 0 } : { a: 0, b: 0, z: 0 },
    radiusVoxels: radius, energy,
    hit: { ownerId: owner.id, localCell: { x: cell.x, y: cell.y, z: cell.z }, face },
  }
}

// Carve a thick timber wall with bounded blasts and rebuild support every time.
const wall = bakeBlueprint({
  id: 'bench-wall', version: 1,
  build: emit => emit(0, 0, 0, 48, 32, 16, '#825032', 1, { ...timber, anchor: 'base' }),
  groundY: 0,
})
const wallState = createStructureState({ width: 31, permission: true, maxHp: 100 })
const wallOwner = placeStructure(wallState, wall, { ownerId: 'wall', col: 15, row: 10 })
const wallTarget = [...wall.cells.values()].find(c => c.x === -24 && c.y === 16 && c.z === 0)
const carve = impactFor('carve', wallOwner, wallTarget, 4, 500)
const carveTimes = [], carveDirty = []
for (let i = 0; i < 320; i++) {
  if (i >= 20) resetOwner(wallOwner)
  // Keep projectile ids unique across warmup ticks while measuring one batch.
  const start = performance.now()
  const result = applyImpactBatch(wallState, [carve])
  const elapsed = performance.now() - start
  if (i >= 100) {
    carveTimes.push(elapsed)
    carveDirty.push(result.dirtyTiles.length)
  }
}
carveTimes.sort((a, b) => a - b)
console.log(wall.cells.size, 'wall cells; blast batch p50/p95/p99/max (ms)',
  ...[0.5, 0.95, 0.99, 1].map(p => percentile(carveTimes, p)),
  'dirty tiles', Math.max(...carveDirty))

// Sever a thin post under a wide platform to time whole-owner collapse.
const platformCells = []
for (let y = 0; y < 12; y++) platformCells.push(cellBox(0, y, 0, timber, '#825032', y === 0 ? 'base' : false))
for (let y = 12; y < 20; y++) for (let z = -16; z < 16; z++) for (let x = -16; x < 16; x++)
  platformCells.push(cellBox(x, y, z, timber, '#825032'))
const platform = bakeBlueprint({
  id: 'bench-platform', version: 1,
  build: emit => { for (const cell of platformCells) emit(...cell) },
})
const collapseState = createStructureState({ width: 31, permission: true })
const collapseOwner = placeStructure(collapseState, platform, { ownerId: 'platform', col: 15, row: 10 })
const post = [...platform.cells.values()].find(c => c.x === 0 && c.y === 4 && c.z === 0)
const cut = impactFor('cut', collapseOwner, post, 1, 200, '+y')
const collapseTimes = []
let detached = 0
for (let i = 0; i < 180; i++) {
  if (i >= 10) resetOwner(collapseOwner)
  const start = performance.now()
  const result = applyImpactBatch(collapseState, [cut])
  const elapsed = performance.now() - start
  if (i >= 40) {
    collapseTimes.push(elapsed)
    detached = result.owners[0]?.detached ?? detached
  }
}
collapseTimes.sort((a, b) => a - b)
console.log(platform.cells.size, 'platform cells;', detached, 'detached; collapse batch p50/p95/p99 (ms)',
  ...[0.5, 0.95, 0.99].map(p => percentile(collapseTimes, p)))

// Mesh build, edit codec, and decoded payload size on a damaged chunk.
resetOwner(wallOwner)
applyImpactBatch(wallState, [carve])
const damagedChunk = wallTarget.chunk
const meshTimes = []
for (let i = 0; i < 160; i++) {
  const start = performance.now()
  buildStructureChunkMesh(wallOwner, damagedChunk)
  if (i >= 20) meshTimes.push(performance.now() - start)
}
meshTimes.sort((a, b) => a - b)
const mesh = buildStructureChunkMesh(wallOwner, damagedChunk)
console.log('damaged chunk mesh p50/p95 (ms)', percentile(meshTimes, 0.5), percentile(meshTimes, 0.95),
  'quads', mesh.quads, 'cut faces', mesh.cutFaces, 'flames', mesh.flames.length)

const encodeTimes = [], decodeTimes = []
let encodedText = ''
for (let i = 0; i < 160; i++) {
  let start = performance.now()
  const payload = encodeStructureEdits(wallState)
  if (i >= 20) encodeTimes.push(performance.now() - start)
  encodedText = JSON.stringify(payload)
  start = performance.now()
  decodeStructureEdits(payload, { blueprints: { 'bench-wall': wall } })
  if (i >= 20) decodeTimes.push(performance.now() - start)
}
encodeTimes.sort((a, b) => a - b)
decodeTimes.sort((a, b) => a - b)
console.log('edit codec p50/p95 encode (ms)', percentile(encodeTimes, 0.5), percentile(encodeTimes, 0.95),
  'decode', percentile(decodeTimes, 0.5), percentile(decodeTimes, 0.95),
  'chars', encodedText.length, 'hp', structureHealth(wallOwner).hp)

// The small synthetic blast above misses the long shielding rays of an
// actual grenade. Include simulation and edit encoding for a whole breach.
const { fresh, act, step, snapshotState, restoreState } = await load('game')
const { ensureRangeStructure } = await load('range-structure')
const soil = existsSync(resolve(root, 'public/range-ground.js')) ? await load('range-ground') : null
const { RANGE_GRENADE_REFILL_TICKS } = await load('range-impact')
const cold = performance.now()
const range = fresh('endless', 1, 7, 'normal', undefined, 'sprengplatz')
console.log('cold range creation (ms)', (performance.now() - cold).toFixed(3))
function command(data) {
  const error = act(range, data, undefined, 1)
  if (error) throw Error(error)
}
command({ kind: 'deploy', type: 'ranger' })
const ordinary = [], impacts = [], rebuild = []
for (let i = 0; i < 5; i++) {
  command({ kind: 'select', slot: 4 })
  for (const down of [true, false])
    command({ kind: 'rangerTrigger', down, yaw: Math.PI / 2, pitch: 0 })
  for (let j = 0; j < RANGE_GRENADE_REFILL_TICKS + 10; j++) {
    const start = performance.now()
    step(range)
    const elapsed = performance.now() - start
    if (range.range.lastBatch?.tick !== range.tick) {
      ordinary.push(elapsed)
      continue
    }
    impacts.push(elapsed.toFixed(3))
    const snapshot = structuredClone(range)
    const before = performance.now()
    ensureRangeStructure(snapshot)
    soil?.ensureRangeGround(snapshot)
    rebuild.push((performance.now() - before).toFixed(3))
  }
}
if (impacts.length !== 5 || !range.range.edits || !restoreState({}, snapshotState(range)))
  throw Error('Expected five HE impacts and a restorable breach')
ordinary.sort((a, b) => a - b)
console.log('range ordinary tick p95/p99 (ms)', percentile(ordinary, 0.95), percentile(ordinary, 0.99),
  'HE ticks (ms)', ...impacts, 'snapshot rebuild (ms)', ...rebuild,
  'rigid bytes', Buffer.byteLength(JSON.stringify(range.range.edits)),
  'soil bytes', range.range.terrain ? Buffer.byteLength(JSON.stringify(range.range.terrain)) : 0)

// Fill every wholly editable tile to a climbable depth. Measure the complete soil
// record separately from the rigid payload and from transport compression.
if (soil && range.range.terrain) {
  const { ensureRangeGround, encodeRangeGroundEdits } = soil
  const { validateRangeTerrainExits, RANGE_MOVEMENT_PROFILE } = await load('range-terrain')
  const { rangeProtectedTile } = await load('range-models')
  const { rangeStaticVolume } = await load('voxel-world')
  const { W, H } = await load('world')
  const dense = fresh('endless', 1, 7, 'normal', undefined, 'sprengplatz')
  if (act(dense, { kind: 'deploy', type: 'ranger' }, undefined, 1)) throw Error('Dense range deploy failed')
  const ground = ensureRangeGround(dense)
  for (let i = 0; i < W * H; i++) {
    const col = i % W, row = Math.floor(i / W)
    if (!rangeProtectedTile(col, row) && !rangeStaticVolume().has(i) && !dense.structureState.partsAt(col, row).length)
      ground.depths.set(i, RANGE_MOVEMENT_PROFILE.maxUp)
  }
  dense.range.terrain = encodeRangeGroundEdits(ground, { revision: 1 })
  if (!restoreState(dense, snapshotState(dense))) throw Error('Dense terrain failed restore')
  const exits = [], decode = [], ticks = []
  for (let i = 0; i < 50; i++) {
    const snapshot = structuredClone(dense)
    const start = performance.now()
    ensureRangeGround(snapshot)
    const decoded = performance.now()
    if (!validateRangeTerrainExits(dense).ok) throw Error('Dense terrain blocked an exit')
    const validated = performance.now()
    step(dense)
    ticks.push(performance.now() - validated)
    exits.push(validated - decoded)
    decode.push(decoded - start)
  }
  const p95 = values => percentile(values.sort((a, b) => a - b), 0.95)
  console.log('dense terrain tiles', ground.depths.size, 'soil bytes', Buffer.byteLength(JSON.stringify(dense.range.terrain)),
    'p95 (ms) decode', p95(decode), 'return paths', p95(exits), 'ordinary tick', p95(ticks))
}
