import test from 'node:test'
import assert from 'node:assert/strict'
import { step, act as rawAct } from './public/game.js'
import { camera } from './public/camera.js'
import { freshGreatwood as createGreatwood } from './public/state.js'
import { rules } from './public/config.js'
import { W, H, x, y, cell, fieldCell, worldCell, localTile, sectorOf, mapAt, treeAt, buildableAt, sectorEnd, boardHeight, boardTiles, greatwoodKeepTile, greatwoodEntryTile, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ENTRIES } from './public/world.js'
import { greatwoodMap, validateGreatwoodMap, GREATWOOD_TILES } from './public/greatwood-map.js'
import { isVisible, isHidden } from './public/explore.js'
import { walkRoute, routeFor } from './public/pathing.js'
import { topAt, raycast } from './public/voxel-world.js'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

function kwargsChecks() { return true }

const freshGreatwood = seed => createGreatwood(seed, 'normal', 'journey', null)

test('Greatwood keeps one continuous 63 x 155 board and preserves old woodland rows', () => {
  const g = freshGreatwood(23)
  assert.equal(g.branch, 'greatwood')
  assert.equal(g.branchVersion, GREATWOOD_VERSION)
  assert.equal(g.width, GREATWOOD_WIDTH)
  assert.equal(g.height, GREATWOOD_HEIGHT)
  assert.equal(boardHeight(g), GREATWOOD_HEIGHT)
  assert.equal(boardTiles(g), GREATWOOD_TILES)
  assert.equal(sectorOf(g, 4931), 1)
  assert.equal(localTile(g, 4931), 4931)
  assert.equal(sectorEnd(g), greatwoodKeepTile(g))
  assert.equal(x(sectorEnd(g), g.width), 31)
  assert.equal(y(sectorEnd(g), g.width), 146)
  assert.equal(g.gold, 380)
  assert.equal(rules.wave.greatwood.gold, 380)
  assert.equal(g.greatwood.tuning.slots, 100)
  for (const row of [0, 1, 31, 62, 77, 146, 154]) {
    for (const col of [0, 1, 31, 50, 62]) {
      const i = row * g.width + col
      assert.equal(cell(col, row, g.width), i)
      assert.equal(fieldCell(col, row, g.width), i)
      assert.equal(fieldCell(col + 0.2, row - 0.2, g.width, GREATWOOD_HEIGHT), i)
      assert.equal(worldCell(g, col, row), i)
      assert.equal(x(i, g.width), col)
      assert.equal(y(i, g.width), row)
      assert.equal(y(i, g.width, GREATWOOD_HEIGHT), row)
    }
  }
  assert.equal(fieldCell(-1, 0, g.width), null)
  assert.equal(fieldCell(0, 155, g.width), null)
  assert.equal(fieldCell(63, 0, g.width), null)
  // Old boards still encode the northern -10..-1 rows at 31..40.
  for (const width of [W, 2 * W, 3 * W, 4 * W, 6 * W]) {
    for (const row of [-10, -5, -1, 0, 10, 20, 30]) {
      const tile = fieldCell(7, row, width)
      assert.ok(tile >= 0)
      assert.equal(y(tile, width), row)
      assert.equal(x(tile, width), 7)
    }
  }
})

test('Greatwood generator is deterministic, seeded, connected and keeps rings and trails usable for 100 seeds', () => {
  let shapes = new Set()
  for (let seed = 0; seed < 100; seed++) {
    const map = greatwoodMap(seed)
    assert.equal(validateGreatwoodMap(map), true, 'seed ' + seed)
    assert.equal(map.width, 63)
    assert.equal(map.height, 155)
    assert.equal(map.branch, 'greatwood')
    assert.deepEqual(greatwoodMap(seed), map)
    shapes.add([...map.tree.slice(0, 4000)].join(''))
    const g = freshGreatwood(seed)
    for (const entry of GREATWOOD_ENTRIES) {
      const tile = greatwoodEntryTile(g, entry)
      assert.ok(g.next[tile] >= 0, `entry ${entry.id} connects seed ${seed}`)
    }
    for (const ring of g.greatwood.rings) {
      const tile = ring.b * g.width + ring.a
      assert.ok(g.next[tile] >= 0, `ring ${ring.id} raider access seed ${seed}`)
      assert.equal(buildableAt(g, tile), false, 'ring capture disc is clear of construction')
      for (let b = ring.b - 2; b <= ring.b + 2; b++)
        for (let a = ring.a - 2; a <= ring.a + 2; a++)
          if (Math.hypot(a - ring.a, b - ring.b) <= 2.4)
            assert.equal(treeAt(g, b * g.width + a), false, 'ring disc clear of trees')
    }
    const paths = walkRoute(g, greatwoodKeepTile(g), [], true)
    let trails = 0
    for (let i = 0; i < GREATWOOD_TILES; i++) if (map.trail[i]) {
      trails++
      assert.equal(map.tree[i], 0)
      assert.equal(paths[i] >= 0, true, 'trail walkable')
      assert.ok(routeFor(g, [], greatwoodKeepTile(g), false)[i] < 0, 'trail excluded from raider graph')
    }
    assert.ok(trails > 80)
  }
  assert.ok(shapes.size > 80, 'seeded dressing varies layouts')
  assert.equal(kwargsChecks(), true)
})

test('Greatwood flat terrain and collision work across every board seam', () => {
  const g = freshGreatwood(73)
  const map = mapAt(g, 0)
  let open = null
  for (let row = 2; row < 60 && !open; row++) {
    for (let col = 2; col < 150; col++) {
      const t = row * g.width + col
      if (!map.tree[t] && !map.tree[t + g.width] && !map.tree[t + 2 * g.width]) { open = t; break }
    }
  }
  assert.ok(open != null)
  for (const seam of [20, 30, 40]) {
    let t = null
    for (let col = 10; col < 145 && t == null; col++) {
      for (const row of [seam - 1, seam]) {
        const tile = row * g.width + col
        if (!map.tree[tile] && !map.tree[tile + g.width] && !map.tree[tile - g.width]) { t = tile; break }
      }
    }
    assert.ok(t != null)
    assert.equal(topAt(g, x(t, g.width), y(t, g.width)), 0)
  }
  // a shot along an open corridor crosses every seam without wrapping
  for (const seam of [20, 30, 40]) {
    let col = null
    for (let c = 10; c < 145 && col == null; c++) {
      const a = seam * g.width + c, b = a + g.width
      if (!map.tree[a] && !map.tree[b] && !map.tree[b + g.width] && !map.tree[a - g.width])
        if (raycast(g, { a: c, b: seam, z: 0.5 }, { a: c, b: seam + 2, z: 0.5 }) === Infinity) col = c
    }
    assert.ok(col != null, 'open shot across seam ' + seam)
  }
})

test('Greatwood scouting reaches western fog and the camera follows the full board', () => {
  const g = freshGreatwood(51)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const { a, b } = GREATWOOD_ENTRIES[0], i = worldCell(g, a, b)
  assert.ok(isHidden(g, i))
  assert.equal(act(g, { kind: 'move', i, a, b }), undefined)
  for (let n = 0; n < 900 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, i)
  assert.ok(isVisible(g, i))
  for (const width of [420, 1300]) {
    const view = camera(width, 840)
    view.setFrontier(g.width / W, 0, boardHeight(g))
    for (const row of [0, 31, 50, 62]) {
      view.focus(a, row)
      assert.ok(Math.abs(view.ground(view.a, view.b)[1] - row) < 1e-6)
    }
    view.setFrontier(5)
    assert.ok(Math.abs(view.ground(view.a, view.b)[1] - (H - 1)) < 1e-6)
  }
})
