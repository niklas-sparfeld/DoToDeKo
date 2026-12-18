import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDetail, coarseTerrain, nearTerrain, terrainBytes, trimDetails, unpackMesh } from './public/terrain-lod.js'
import { lightTrails, terrainGround } from './public/land.js'
import { sectorMap, areaAt, W } from './public/world.js'
import { ruinGeometry } from './public/ruins.js'
import { fresh } from './public/game.js'
import { ruinFootprint } from './public/expedition.js'

test('detail hysteresis covers sector boundaries and wide views stay coarse', () => {
  assert.equal(nearTerrain(0, 20, true), false)
  assert.equal(nearTerrain(0, 24, false), false)
  assert.equal(nearTerrain(0, 24, true), true)
  assert.equal(nearTerrain(10, 30, true), true)
  assert.equal(nearTerrain(10, 30, false), false)
  assert.equal(nearTerrain(9, 30, false), true)
  assert.equal(nearTerrain(14, 30, true), false)
  assert.equal(nearTerrain(0, 1, false, true), true)
  assert.equal(Array.from({ length: 10 }, (_, d) => nearTerrain(d * W, 18, true)).some(Boolean), false)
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
