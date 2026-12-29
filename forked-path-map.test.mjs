import { FOREST_WIDTH, FOREST_HEIGHT } from './public/forest-layout.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { freshForkedPath } from './public/state.js'
import { mapAt, buildableAt, boardTiles, boardRow, sectorEnd, sectorOf, localTile, greatwoodEntryTile, isForestBoard, isForestMap, isForkedPath, FORKED_PATH_ROADS, FORKED_PATH_KEEP, FORKED_PATH_WIDTH, FORKED_PATH_HEIGHT } from './public/world.js'
import { fresh } from './public/game.js'
import { forkedPathMap, validateForkedPathMap } from './public/forked-path-map.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'
import { routeFor, walkRoute } from './public/pathing.js'

function gladeTiles(source, glade) {
  const width = source.width
  const tiles = []
  for (let b = Math.floor(glade.cy - glade.ry); b <= Math.ceil(glade.cy + glade.ry); b++)
    for (let a = Math.floor(glade.cx - glade.rx); a <= Math.ceil(glade.cx + glade.rx); a++) {
      const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
      if (u * u + v * v <= 1) tiles.push(b * width + a)
    }
  return tiles
}

test('Forked Path map validates nine adjoining clearings and short/long approaches for 100 seeds', () => {
  for (let seed = 0; seed < 100; seed++) {
    const map = forkedPathMap(seed)
    assert.equal(validateForkedPathMap(map), true, 'seed ' + seed)
    assert.equal(map.branch, 'forked-path')
    assert.equal(map.glades.length, 9)
    const byBand = new Map()
    for (const glade of map.glades) {
      const list = byBand.get(glade.band) ?? []
      list.push(glade.kind)
      byBand.set(glade.band, list)
      let buildable = 0
      for (const tile of gladeTiles(map, glade)) {
        if (!map.tree[tile] && !map.unbuildable[tile]) buildable++
      }
      assert.ok(buildable >= 24, `usable glade ${glade.id} seed ${seed}`)
    }
    assert.deepEqual([...byBand.keys()], ['north', 'middle', 'south'])
    for (const kinds of byBand.values()) assert.deepEqual(kinds.sort(), ['hairpin', 'return', 'straight'])
    assert.deepEqual(FORKED_PATH_ROADS.map(road => road.name), ['North road', 'Middle road', 'South road'])
    assert.equal(new Set(FORKED_PATH_ROADS.map(road => road.shortcut)).size, 3)
  }
  const g = freshForkedPath(7)
  assert.equal(g.width, FOREST_WIDTH)
  assert.equal(g.height, FOREST_HEIGHT)
  assert.equal(sectorOf(g, 1), 1)
  assert.equal(localTile(g, 100), 100)
  assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
  for (const road of FORKED_PATH_ROADS) {
    const entry = greatwoodEntryTile(g, road.entry)
    assert.ok(g.next[entry] >= 0, road.id + ' entry connected')
  }
  const map = mapAt(g, 0)
  const outside = [...Array(boardTiles(g)).keys()].find(i => !map.gladeMask[i] && !map.tree[i])
  assert.equal(buildableAt(g, outside), false, 'open ground outside the clearings is not buildable')
  const gladeTile = [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i))
  assert.ok(gladeTile != null)
  assert.equal(isVisible(g, gladeTile), true)
  assert.equal(isHidden(g, gladeTile), false)
  assert.equal(isExplored(g, 1, gladeTile), true)
})

test('Forked Path middle route is a short straight while north and south stay long hairpins', () => {
  for (const seed of [0, 7, 41]) {
    const map = forkedPathMap(seed)
    for (let row = 8; row < 130; row++) assert.equal(map.pathMask[row * map.width + 31], 1)
    const g = freshForkedPath(seed)
    const pathLength = road => {
      const entry = greatwoodEntryTile(g, road.entry)
      const next = routeFor(g, [], sectorEnd(g), false)
      let at = entry, steps = 0
      const seen = new Set()
      while (at !== sectorEnd(g) && !seen.has(at)) {
        seen.add(at)
        const step = next[at]
        assert.ok(step >= 0)
        at = step
        steps++
      }
      assert.equal(at, sectorEnd(g))
      return steps
    }
    const north = pathLength(FORKED_PATH_ROADS[0])
    const middle = pathLength(FORKED_PATH_ROADS[1])
    const south = pathLength(FORKED_PATH_ROADS[2])
    assert.ok(middle < north - 8, `middle short seed ${seed}: ${middle} vs ${north}`)
    assert.ok(middle < south - 8, `middle short seed ${seed}: ${middle} vs ${south}`)
    assert.equal(map.terrain.every(tile => tile === null), true)
  }
})

test('Forked Path shares forest queries and excludes Journey boards', () => {
  const g = freshForkedPath(7)
  assert.equal(isForkedPath(g), true)
  assert.equal(isForestBoard(g), true)
  assert.equal(isForestMap(mapAt(g, 0)), true)
  for (const i of [0, 1, 3000, boardTiles(g) - 1])
    assert.equal(boardRow(g, i), Math.floor(i / g.width))
  assert.ok(walkRoute(g).some(value => value >= 0))
  const journey = fresh('journey', 1, 7)
  assert.equal(isForestBoard(journey), false)
  assert.equal(isForestMap(mapAt(journey, 0)), false)
})
