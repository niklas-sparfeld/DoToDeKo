import { MAX_SOIL_DEPTH } from './public/soil-ground.js'
import { claySoil } from './public/clay-soil.js'
import { grassShade, earthShade, earthTone } from './public/range-tone.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDetail, buildMedium, coarseTerrain, nearTerrain, terrainBytes, terrainLod, trimDetails, unpackMesh } from './public/terrain-lod.js'
import { Vector3 } from './public/vendor/three.module.min.js'
import { Batch, setClayEdges } from './public/voxels.js'
import { lightTrails, terrainGround } from './public/land.js'
import { sectorMap, areaAt, W, H, routeRevision } from './public/world.js'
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
      version: routeRevision(g), footprint: ruinFootprint(g, depth) })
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
  const turf = unpackMesh(result.turf)
  assert.equal(turf.hasAttribute('clayCorner'), false)
  assert.equal(turf.attributes.claySlope.count, turf.attributes.position.count)
  assert.ok(turf.attributes.claySlope.array.some(n => n !== 0 && n !== 127))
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

test('clay rounds packed foliage and exposed bank lips and restores voxels without drift', () => {
  const batch = new Batch({ foliage: true })
  batch.box(0, 0, 0, 12, 8, 10, '#759641', 1, { role: 'foliage' })
  batch.box(32, 6, 0, 32, 2, 32, '#759641', 1, { bank: 2 })
  batch.box(64, 0, 0, 4, 4, 4, '#885633')
  for (const geo of [batch.geometry(), unpackMesh(batch.packed())]) {
    const { position } = geo.attributes
    const original = position.array.slice()
    const indices = geo.index
    for (let pass = 0; pass < 3; pass++) {
      setClayEdges(geo, true)
      assert.equal(geo.drawRange.count, indices.count)
      assert.notDeepEqual(position.array.slice(0, 72), original.slice(0, 72))
      assert.deepEqual(position.array.slice(144), original.slice(144))
      // Only the east edge of the upper face may move.
      let moved = 0
      for (let i = 24; i < 48; i++) {
        const [x, y, z] = original.subarray(3 * i, 3 * i + 3)
        assert.equal(position.getZ(i), z)
        if (x === position.getX(i) && y === position.getY(i)) continue
        assert.equal(x, 1.5)
        assert.equal(y, 0.25)
        moved++
      }
      assert.equal(moved, 4)
      setClayEdges(geo, false)
      assert.equal(geo.index, indices)
      assert.equal(geo.drawRange.count, batch.iCount)
      assert.deepEqual(position.array, original)
    }
  }
})

test('rounded foliage forms a closed shell with outward-facing joins', () => {
  const batch = new Batch({ foliage: true })
  batch.box(0, -5, 0, 7, 10, 15, '#779955', 1, { role: 'foliage' })
  const geo = unpackMesh(batch.packed())
  setClayEdges(geo, true)
  const edges = new Map()
  const point = i => new Vector3().fromBufferAttribute(geo.attributes.position, i)
  for (let i = 0; i < geo.index.count; i += 3) {
    const [a, b, c] = geo.index.array.subarray(i, i + 3)
    const p = point(a)
    assert.ok(point(b).sub(p).cross(point(c).sub(p)).dot(p) > 0)
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = Math.min(u, v) + '/' + Math.max(u, v)
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
  }
  for (const n of edges.values()) assert.equal(n, 2)
})

test('range grass and exposed earth share deterministic organic pigment variation', () => {
  const grass = [], earth = [], sides = []
  for (let i = 0; i < 40; i++) {
    const u = (i % 8) * 0.63 + 1.25, v = Math.floor(i / 8) * 0.71 + 2.5
    grass.push(grassShade(u, v))
    earth.push(earthShade(u, v, 3))
    sides.push(earthTone(u, v))
  }
  for (const tones of [grass, earth, sides]) {
    assert.ok(tones.every(Number.isFinite))
    assert.ok(Math.max(...tones) - Math.min(...tones) > 0.12, 'adjacent patches vary visibly')
  }
  assert.equal(grassShade(2.25, 3.75), grassShade(2.25, 3.75))
  assert.equal(earthShade(2.25, 3.75, 3), earthShade(2.25, 3.75, 3))
  assert.equal(earthTone(2.25, 3.75), earthTone(2.25, 3.75))
  // Depth still darkens fresh cuts while the pigment field breaks up flat soil.
  assert.ok(earthShade(2.25, 3.75, 7) < earthShade(2.25, 3.75, 1))
  const deep = earthShade(2.25, 3.75, MAX_SOIL_DEPTH)
  assert.ok(deep > 0 && deep < 0.65 * earthShade(2.25, 3.75, MAX_SOIL_DEPTH - 1))
})

test('clay soil joins across chunk corners without changing the excavated cells', () => {
  const depths = new Uint8Array(W * H)
  const id = 6 * W + 6
  depths[id] = 2
  const grid = new Uint8Array(32 * 32).fill(2)
  grid[0] = 0
  grid[1] = 1
  const original = grid.slice()
  const relief = new Map([[id, { grid }]])
  const tile = (col, row) => {
    const mesh = new Batch()
    assert.ok(claySoil(mesh, col, row, depths, relief, () => 1))
    return mesh
  }
  const nw = tile(5, 5), ne = tile(6, 5), sw = tile(5, 6), se = tile(6, 6)
  for (const key of ['vertices', 'normals', 'colors']) {
    const point = (mesh, i) => mesh[key].slice(i * 3, i * 3 + 3)
    assert.deepEqual(point(nw, 33 * 33 - 1), point(se, 0))
    for (let i = 0; i < 33; i++) {
      assert.deepEqual(point(ne, 32 * 33 + i), point(se, i))
      assert.deepEqual(point(sw, 33 * i + 32), point(se, 33 * i))
    }
  }
  assert.ok(se.vertices[1] < 0 && se.vertices[1] > -2 / 32)
  assert.ok(se.normals[1] > 0 && se.normals[1] < 1)
  assert.ok(se.vertices.at(-2) === 0)
  assert.deepEqual(original, grid)
  assert.equal(claySoil(new Batch(), 4, 4, depths, relief, () => 1), false)
})
