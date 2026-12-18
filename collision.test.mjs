import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { tower } from './public/voxel-models.js'
import { compile, columnTop, traceTile } from './public/voxel-grid.js'
import { raycast, topAt } from './public/voxel-world.js'
import { Batch } from './public/voxels.js'
import { cell } from './public/world.js'

test('all tower ranks compile to the rendered bounds, including construction scale', () => {
  for (const model of rules.towers) for (const level of model.levels.keys()) {
    const batch = new Batch()
    tower(batch.at(0, 0), model, level)
    const geo = batch.geometry()
    geo.computeBoundingBox()
    const { min, max } = geo.boundingBox
    for (const scale of [1, 0.4]) {
      const tiles = compile(box => tower((x, y, z, w, h, d, color) =>
        box(x, y * scale, z, w, h * scale, d, color), model, level))
      assert.deepEqual([...tiles.keys()], [0])
      const xs = [], zs = []
      let height = 0
      for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) {
        const h = columnTop(tiles.get(0), x, z)
        if (!h) continue
        xs.push(x)
        zs.push(z)
        height = Math.max(height, h)
      }
      assert.deepEqual([Math.min(...xs), Math.max(...xs) + 1, Math.min(...zs), Math.max(...zs) + 1],
        [Math.floor(min.x * 32) + 16, Math.ceil(max.x * 32) + 16,
          Math.floor(min.z * 32) + 16, Math.ceil(max.z * 32) + 16])
      assert.equal(height * 32, Math.ceil(max.y * scale * 32))
    }
    geo.dispose()
  }
})

test('live rune volumes follow construction, rank and sale without persisting caches', () => {
  const g = fresh('forest', 1, 7)
  const t = { i: cell(15, 10), type: 1, level: 0 }
  g.towers.push(t)
  for (const [type, heights] of [[1, [17, 22, 27]], [3, [18, 25, 32]]]) {
    t.type = type
    for (const level of heights.keys()) {
      t.level = level
      for (const building of [true, false]) {
        t.building = building
        const before = JSON.stringify(g)
        const height = Math.ceil(heights[level] * (building ? 0.4 : 1)) / 32
        for (const a of [14.625, 15.375]) for (const b of [9.625, 10.375]) {
          assert.equal(topAt(g, a, b), height)
          assert.equal(raycast(g, { a, b, z: 2 }, { a, b, z: 0 }), 1 - height / 2)
        }
        assert.equal(topAt(g, 15, 10), 1 / 32)
        assert.equal(JSON.stringify(g), before)
      }
    }
  }
  g.towers.pop()
  assert.equal(topAt(g, 15.375, 10.375), 0)
})

test('DDA crosses holes, thin solids, signed boundaries and tied edges deterministically', () => {
  const tile = compile(box => box(0.5, 32, 0.5, 1, 1, 1, '#fff')).get(0)
  const cast = (...args) => traceTile(tile, ...args, 0, 1)
  assert.equal(cast(0, 31, 16, 32, 0, 0), Infinity)
  assert.equal(cast(0, 32, 16, 32, 0, 0), 0.5)
  assert.equal(cast(17, 32, 16, -1, 0, 0), 0)
  assert.equal(cast(16, 32, 16, -1, 0, 0), Infinity)
  assert.equal(cast(0, 16, 0, 32, 32, 32), 0.5)
  assert.equal(cast(0, 32, 32, 32, 0, -32), Infinity)
})

test('a tent ridge spans multiple tiles and blocks low but not high shots', () => {
  const g = fresh('camp', 1, 7)
  const shot = z => raycast(g, { a: 8, b: 5, z }, { a: 12, b: 5, z })
  assert.equal(shot(0.53), 0.125)
  assert.equal(shot(1.4), 0.375 / 4)
  assert.equal(shot(1.5), Infinity)
})

test('the sightline along the end of the camp palisade is clear in both directions', () => {
  const g = fresh('camp', 1, 1)
  for (const [a, end] of [[24.72, 37], [37, 24.72]]) {
    const shot = b => raycast(g, { a, b, z: 0.53 }, { a: end, b, z: 0.4 })
    assert.equal(shot(8), Infinity)
    assert.ok(shot(8 - 1 / 32) < 1)
  }
})
