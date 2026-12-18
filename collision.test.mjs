import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { tower } from './public/voxel-models.js'
import { compile, columnTop, traceTile } from './public/voxel-grid.js'
import { raycast, topAt, moveBody, roadsideAt } from './public/voxel-world.js'
import { Batch } from './public/voxels.js'
import { cell, W, H, x, y, treeAt, worldCell, mapAt, pads } from './public/world.js'
import { onward } from './public/state.js'
import { turf } from './public/land.js'
import { rifleRadius, rangerHeight } from './public/camp-map.js'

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

test('terrain steps, banks and trail columns match the rendered turf and downward shots', () => {
  for (const [area, depth] of [['forest', 2], ['ravine', 1], ['camp', 5], ['ruins', 4]]) {
    const g = fresh(area, depth, 7)
    const { ground } = turf([], area, g.seed, depth)
    const map = mapAt(g, 0)
    const levels = new Set()
    let trails = 0
    for (let b = -10; b < H + 10; b++) for (let a = 1; a < W - 1; a++) {
      const i = worldCell(g, a, b)
      if (i == null || treeAt(g, i) || area === 'ruins' &&
          (b >= 8 && b <= 12 || roadsideAt(map, i)?.length)) continue
      const u = a + 0.125, v = b - 0.125
      const h = ground(u, v)
      // Exclude the separately rendered camp props and overhanging crowns.
      if (topAt(g, u, v) > 0.375 || area === 'camp' && topAt(g, u, v) > 2 / 32) continue
      assert.equal(topAt(g, u, v), h)
      assert.equal(raycast(g, { a: u, b: v, z: 1 }, { a: u, b: v, z: -1 }), (1 - h) / 2)
      levels.add(h)
      if (b < 0 || b >= H) trails++
    }
    assert.ok(levels.size > 1)
    if (map.explore) assert.ok(trails > 0)
    if (area === 'ravine') assert.ok(Math.max(...levels) >= 0.25)
  }
})

test('tree crowns stop rising heads and bullets but leave space below and above', () => {
  const g = fresh('camp', 1, 7)
  const a = 28.3125, b = 1, z = 1 / 32
  const f = { a, b, z, grounded: true, vz: 0.207 }
  const jump = moveBody(g, f, 0, 0, z + f.vz, rifleRadius, rangerHeight)
  assert.equal(jump.ground, z)
  assert.equal(jump.z + rangerHeight, 26 / 32)
  assert.equal(f.vz, 0)
  assert.equal(topAt(g, a, b, rifleRadius), 45 / 32)
  assert.equal(raycast(g, { a, b, z: 8 }, { a: a + 1, b, z: 8 }), Infinity)
  for (const bot of g.camp.bots) {
    assert.equal(bot.z, topAt(g, bot.a, bot.b, rifleRadius))
    assert.ok(bot.z <= 2 / 32)
  }
})

test('tree overhangs attach across Journey seams and shift with the frontier', () => {
  const g = fresh('journey', 1, 7)
  onward(g)
  for (const a of [W - 0.48, 2 * W - 0.48]) {
    const b = 9
    assert.ok(!treeAt(g, worldCell(g, a, b)))
    assert.equal(topAt(g, a, b), 28 / 32)
    assert.equal(raycast(g, { a, b, z: 1 }, { a, b, z: 0 }), 4 / 32)
    assert.equal(raycast(g, { a, b, z: 0.5 }, { a: a + 0.1, b, z: 0.5 }), Infinity)
    onward(g)
  }
})

test('both lane teams use live landmark bases, corner posts and open gem space', () => {
  const g = fresh('ruins', 1, 7)
  for (const team of [g.units, g.allies]) for (const u of [...team]) {
    if (!u.structure) continue
    const { a, b } = u, deck = u.structure === 'Nexus' ? 10 : 43
    assert.equal(topAt(g, a, b), deck / 32)
    assert.equal(topAt(g, a + 0.375, b + 0.375), (deck + 12) / 32)
    assert.equal(topAt(g, a + 0.53, b), 5 / 32)
    const shot = () => raycast(g, { a, b, z: 2 }, { a, b, z: 0 })
    assert.equal(shot(), 1 - deck / 64)
    team.splice(team.indexOf(u), 1)
    assert.ok(shot() > 0.95)
    assert.ok(topAt(g, a + 0.53, b) < 5 / 32)
  }
  assert.equal(topAt(g, 14, 10), 1 / 32, 'plank')
  assert.equal(topAt(g, 14.125, 10), 0, 'gap between planks')
  for (const id of pads) assert.equal(topAt(g, x(id), y(id)), 4 / 32)
})
