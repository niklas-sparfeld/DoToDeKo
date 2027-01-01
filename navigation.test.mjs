import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { station } from './public/units.js'
import { pointOpen, sweep } from './public/navigation.js'
import { walkRoute, clearPath } from './public/pathing.js'
import { raycast, topAt } from './public/voxel-world.js'
import { ruinFootprint } from './public/expedition.js'
import { siteApproach } from './public/light.js'
import { reach } from './tests/journey.mjs'
import { W, FIELD_H, cell, mapAt, globalTile, sectorEnd, sectorStart, x, y } from './public/world.js'

test('a candidate rune reserves its posts, while the actual path remains clear until placement', () => {
  const g = fresh('forest', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const i = cell(24,10), t = { i, type: 1, level: 2 }
  const corner = { a: 24.375, b: 10.375 }
  const original = walkRoute(g), preview = walkRoute(g, sectorEnd(g), [t])
  assert.notEqual(original, preview)
  assert.ok(pointOpen(g, original, corner.a, corner.b))
  assert.ok(!pointOpen(g, preview, corner.a, corner.b))
  assert.equal(sweep(g, preview, 23,10,25,10), 1)
  assert.ok(sweep(g, preview, 23,10.375,25,10.375) < 1)
  g.towers.push(t)
  assert.equal(act(g, { kind: 'move', i, ...corner }), 'Choose open ground')
  assert.equal(act(g, { kind: 'move', i, ...corner, nearest: true }), undefined)
  const h = g.party[0]
  assert.deepEqual(h.destination, [24.625,10.375])
  for (let n = 0; n < 100 && h.destination; n++) {
    step(g)
    assert.ok(pointOpen(g, preview, h.a,h.b))
  }
  assert.equal(h.destination, null)
  assert.equal(act(g, { kind: 'move', i: cell(23,10) }), undefined)
  for (let n = 0; n < 100 && h.destination; n++) {
    step(g)
    assert.ok(pointOpen(g, preview, h.a,h.b))
  }
  assert.equal(h.a, 23)
  g.towers.pop()
  assert.equal(walkRoute(g), original)
})

test('lane pulls stop at the first occupied tile even when the endpoint beyond it is clear', () => {
  const g = fresh('ruins', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: 2 }), undefined)
  // The beam skims past the tower but the wider walking body catches its corner.
  Object.assign(g.party[0], station(cell(12,11)), { b: 10.55 })
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  g.phase = 'play'
  const creep = { ...station(cell(9,11)), b: 10.55, id: ++g.serial, hp: 100, max: 100, type: 'raider' }
  g.units.push(creep)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: cell(8,11), a: 8, b: 10.55 }), undefined)
  assert.ok(creep.a > 9.37 && creep.a <= 9.375)
  assert.ok(pointOpen(g,walkRoute(g),creep.a,creep.b))
})

test('a legacy creep inside the Nexus is moved clear on restore and lane walkers stay clear', () => {
  const g = fresh('ruins', 1, 7)
  g.units.push({ ...station(cell(1,10)), id: ++g.serial, hp: 100, max: 100, type: 'guard', ready: 0 })
  const restored = {}
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.ok(pointOpen(restored,walkRoute(restored),restored.units.at(-1).a,restored.units.at(-1).b))
  restored.countdown = 1
  for (let n = 0; n < 350; n++) {
    step(restored)
    const paths = walkRoute(restored)
    for (const u of [...restored.units, ...restored.allies]) if (!u.structure)
      assert.ok(pointOpen(restored, paths, u.a, u.b), u.type + ' at ' + [u.a,u.b])
  }
})

test('discovery meshes block shots at their actual heights on each early destination', () => {
  for (const [id, depth] of [['ravine', 1], ['mosswood-pass', 2], ['old-foundry', 3]]) {
    const g = fresh('journey', 1, 7, 'normal', undefined, id)
    const site = ruinFootprint(g, depth)
    const offset = site.length === 4 ? 0.5 : 0
    const a = x(site[0]) - offset, b = y(site[0]) - offset
    const saved = JSON.stringify(g)
    const height = topAt(g, a, b)
    assert.ok(height > 1)
    assert.equal(raycast(g, { a, b, z: 4 }, { a, b, z: 0 }), 1 - height / 4)
    assert.equal(raycast(g, { a, b, z: 4 }, { a: a + 0.1, b, z: 4 }), Infinity)
    assert.ok(!pointOpen(g, walkRoute(g), a, b))
    assert.equal(JSON.stringify(g), saved)
    const restored = {}
    assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
    assert.equal(topAt(restored, a, b), height)
  }
})

test('seeded edges, glades and device approaches stay connected across all ten main destinations', () => {
  for (const seed of [0, 7, 42]) {
    for (let d = 1; d <= 10; d++) {
      const g = reach(d, seed)
      const map = mapAt(g, 0)
      if (map.explore) g.exploration.explored[d] = 'f'.repeat(Math.ceil(W * FIELD_H / 4))
      const paths = walkRoute(g)
      assert.ok(paths[sectorEnd(g)] >= 0, [seed, d, 'keep'].join('/'))
      for (const site of map.explore?.sites ?? [])
        assert.ok(paths[globalTile(g, site.local, g.frontier)] >= 0, [seed, d, 'glade'].join('/'))
      for (const site of g.light?.sites ?? []) {
        const point = siteApproach(g, paths, site)
        assert.ok(point && pointOpen(g, paths, ...point), [seed, d, 'device'].join('/'))
      }
      for (let i = 0; i < paths.length; i++) {
        if (paths[i] < 0) continue
        const u = station(i, g.width)
        assert.ok(clearPath(u, [x(paths[i], g.width), y(paths[i], g.width)], paths, g), [seed, d, i].join('/'))
      }
      let at = sectorStart(g)
      for (let n = 0; at !== sectorEnd(g) && n < g.next.length; n++) {
        const next = g.next[at]
        assert.ok(next >= 0, [seed, d, at].join('/'))
        assert.equal(sweep(g, g.next, x(at, g.width), y(at, g.width), x(next, g.width), y(next, g.width)), 1)
        at = next
      }
      assert.equal(at, sectorEnd(g), [seed, d, 'path'].join('/'))
    }
  }
})

test('a queued builder steps clear even when only their footprint overlaps the site', () => {
  const g = fresh('forest', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const h = g.party[0], i = cell(24,10)
  Object.assign(h, station(i + 1), { a: 24.55 })
  assert.equal(act(g, { kind: 'build', i, queue: true }), undefined)
  for (let n = 0; n < 20 && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0]?.i, i)
  assert.ok(h.a >= 24.625)
  assert.ok(pointOpen(g, walkRoute(g), h.a, h.b))
})
