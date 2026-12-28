import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDetail, buildMedium, coarseTerrain, nearTerrain, terrainBytes, terrainLod, trimDetails, unpackMesh } from './public/terrain-lod.js'
import { lightTrails, terrainGround } from './public/land.js'
import { sectorMap, areaAt, W } from './public/world.js'
import { ruinGeometry } from './public/ruins.js'
import { fresh } from './public/game.js'
import { ruinFootprint } from './public/expedition.js'

test('three LOD tiers keep close sectors detailed and hysteresis covers sector boundaries', () => {
  // Full detail: tighter promotion than retention.
  assert.equal(terrainLod(0, 24, 0), 2)
  assert.equal(terrainLod(0, 19, 0), 1)
  assert.equal(terrainLod(0, 19, 2), 2)
  assert.equal(terrainLod(0, 15, 2), 2)
  assert.equal(terrainLod(0, 14, 2), 1)
  assert.equal(terrainLod(9, 30, 0), 2)
  assert.equal(terrainLod(10, 30, 0), 1)
  assert.equal(terrainLod(14, 30, 2), 2)
  assert.equal(terrainLod(15, 30, 2), 1)
  // Mid LOD: keeps adjacent and close worlds out of the lowest tier.
  assert.equal(terrainLod(0, 6, 0), 0)
  assert.equal(terrainLod(0, 6, 1), 1)
  assert.equal(terrainLod(0, 7, 0), 1)
  assert.equal(terrainLod(32, 30, 0), 1)
  assert.equal(terrainLod(33, 30, 0), 0)
  assert.equal(terrainLod(44, 30, 1), 1)
  assert.equal(terrainLod(45, 30, 1), 0)
  // Ranger view bypasses the pixel threshold but still respects distance.
  assert.equal(terrainLod(0, 1, 0, true), 2)
  assert.equal(terrainLod(20, 1, 0, true), 1)
  assert.equal(terrainLod(45, 1, 0, true), 0)
  // Wide views stay coarse far from the focus or when tiles are very small.
  assert.equal(Array.from({ length: 10 }, (_, d) => terrainLod((d + 2) * W, 18, 2)).some(Boolean), false)
  assert.equal(terrainLod(0, 4, 2), 0)
  // Boolean helper remains equivalent to reaching full detail.
  assert.equal(nearTerrain(0, 19, false), false)
  assert.equal(nearTerrain(0, 19, true), true)
})

test('byte pressure drops oldest inactive detail first and protects active terrain', () => {
  const cache = new Map([5, 2, 8, 1].map(bytes => [bytes, { bytes }]))
  const removed = []
  const trim = budget => trimDetails(cache, new Set([5]), budget, g => removed.push(g.bytes))
  assert.equal(trim(14), 14)
  assert.deepEqual(removed, [2])
  assert.equal(trim(7), 6)
  assert.deepEqual(removed, [2, 8])
  assert.deepEqual([...cache.keys()], [5, 1])
})

test('coarse campaign boards and trail buffers fit two MB per sector including shared GPU copies', () => {
  const g = fresh('journey', 1, 42)
  for (let depth = 1; depth <= 10; depth++) {
    const { board, trails, portal } = coarseTerrain({ seed: g.seed, depth, area: areaAt(depth, g),
      version: g.routeVersion, footprint: ruinFootprint(g, depth) })
    const children = [board, trails, portal].filter(b => b.vertexCount).map(b => ({ geometry: unpackMesh(b.packed()) }))
    lightTrails(children[1].geometry, g, depth)
    if (depth <= 3) {
      const geometry = ruinGeometry(depth, true)
      assert.ok(geometry.index.count > 0)
      children.push({ geometry })
    }
    const bytes = terrainBytes({ children })
    assert.ok(bytes < 2000000)
    assert.equal(terrainBytes({ children: [...children, ...children] }), bytes)
    assert.equal(children[0].geometry.index.array.constructor, Uint16Array)
  }
})

test('worker payload transfers packed, relightable trails and supports turf-only tower edits', () => {
  const request = { seed: 42, depth: 2, area: 'forest', version: 1, footprint: ruinFootprint(fresh('journey', 1, 42), 2), towers: [], explored: '' }
  const { data, transfer } = buildDetail(request)
  const result = structuredClone(data, { transfer })
  assert.ok(transfer.every(buffer => !buffer.byteLength))
  const ruin = unpackMesh(result.ruin)
  assert.equal(ruin.attributes.uv.count, ruin.attributes.position.count)
  const geo = unpackMesh(result.trails)
  assert.ok(geo.attributes.color.normalized && geo.attributes.normal.normalized)
  assert.ok(geo.attributes.normal.array instanceof Int8Array)
  assert.ok(geo.attributes.color.array instanceof Uint8Array)
  assert.equal(geo.index.array.constructor, Uint32Array)
  const canopy = geo.getAttribute('clayCorner')
  assert.equal(canopy.count, geo.attributes.position.count)
  assert.ok(canopy.array.some(value => value > 0) && canopy.array.some(value => value === 0))
  assert.ok(canopy.array.every(value => value <= 8))
  assert.equal(unpackMesh(result.turf).hasAttribute('clayCorner'), false)
  const before = geo.attributes.color.array.slice()
  lightTrails(geo, { exploration: { explored: { 2: 'f'.repeat(318) } } }, 2)
  assert.notDeepEqual(geo.attributes.color.array, before)
  lightTrails(geo, {}, 2)
  assert.deepEqual(geo.attributes.color.array, before)
  const edit = buildDetail({ ...request, turfOnly: true, towers: [{ i: 315 }] })
  assert.equal(edit.data.batches, undefined)
  const ground = terrainGround(sectorMap(42, 'forest', 2, undefined, 1), edit.data.heights)
  assert.equal(ground(5, 10), 0)
})

test('mid LOD cuts rendered geometry while keeping smooth ground, trails and turf edits', () => {
  const request = { seed: 42, depth: 2, area: 'forest', version: 1, footprint: ruinFootprint(fresh('journey', 1, 42), 2), towers: [], explored: '' }
  const full = buildDetail({ ...request })
  const mid = buildMedium({ ...request })
  const vertices = data => {
    let count = unpackMesh(data.turf).attributes.position.count
    for (const batch of data.batches) count += unpackMesh(batch).attributes.position.count
    for (const mesh of [data.portal, data.sides, data.trails, ...data.ends])
      if (mesh) count += unpackMesh(mesh).attributes.position.count
    return count
  }
  assert.ok(vertices(mid.data) < vertices(full.data) * 0.5)
  assert.ok(mid.data.batches.length > 0)
  assert.equal(mid.data.heights.byteLength, full.data.heights.byteLength)
  const result = structuredClone(mid.data, { transfer: mid.transfer })
  assert.ok(mid.transfer.every(buffer => !buffer.byteLength))
  const geo = unpackMesh(result.trails)
  const before = geo.attributes.color.array.slice()
  lightTrails(geo, { exploration: { explored: { 2: 'f'.repeat(318) } } }, 2)
  assert.notDeepEqual(geo.attributes.color.array, before)
  const edit = buildMedium({ ...request, turfOnly: true, towers: [{ i: 315 }] })
  assert.equal(edit.data.batches, undefined)
  const ground = terrainGround(sectorMap(42, 'forest', 2, undefined, 1), edit.data.heights)
  assert.equal(ground(5, 10), 0)
})
