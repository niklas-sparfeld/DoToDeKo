import { FOREST_WIDTH, FOREST_HEIGHT } from './public/forest-layout.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { freshIronwood } from './public/state.js'
import { mapAt, buildableAt, boardTiles, boardRow, sectorEnd, sectorOf, localTile, greatwoodEntryTile, isForestBoard, isForestMap, isIronwood, IRONWOOD_ROADS, IRONWOOD_KEEP, IRONWOOD_WIDTH, IRONWOOD_HEIGHT } from './public/world.js'
import { fresh } from './public/game.js'
import { ironwoodMap, validateIronwoodMap, gladeSquareSites } from './public/ironwood-map.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'
import { walkRoute } from './public/pathing.js'

test('Ironwood map validates wide clearings with viable 2x2 weapon squares for 100 seeds', () => {
  for (let seed = 0; seed < 100; seed++) {
    const map = ironwoodMap(seed)
    assert.equal(validateIronwoodMap(map), true, 'seed ' + seed)
    assert.equal(map.branch, 'ironwood')
    assert.equal(map.glades.length, 9)
    for (const glade of map.glades) {
      const squares = gladeSquareSites(map, glade)
      assert.ok(squares.length >= 3, `2x2 sites in ${glade.id} seed ${seed}`)
    }
    assert.deepEqual(IRONWOOD_ROADS.map(road => road.name), ['North road', 'Middle road', 'South road'])
    assert.equal(new Set(IRONWOOD_ROADS.map(road => road.shortcut)).size, 3)
  }
  const g = freshIronwood(7)
  assert.equal(g.width, FOREST_WIDTH)
  assert.equal(g.height, FOREST_HEIGHT)
  assert.equal(sectorOf(g, 1), 1)
  assert.equal(localTile(g, 100), 100)
  assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
  for (const road of IRONWOOD_ROADS) {
    const entry = greatwoodEntryTile(g, road.entry)
    assert.ok(g.next[entry] >= 0, road.id + ' entry connected')
  }
  const map = mapAt(g, 0)
  const outside = [...Array(boardTiles(g)).keys()].find(i => !map.gladeMask[i] && !map.tree[i])
  assert.equal(buildableAt(g, outside), false, 'open ground outside clearings is not buildable')
  const gladeTile = [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i))
  assert.ok(gladeTile != null)
  assert.equal(isVisible(g, gladeTile), true)
  assert.equal(isHidden(g, gladeTile), false)
  assert.equal(isExplored(g, 1, gladeTile), true)
})

test('Ironwood shares forest queries and excludes Journey boards', () => {
  const g = freshIronwood(7)
  assert.equal(isIronwood(g), true)
  assert.equal(isForestBoard(g), true)
  assert.equal(isForestMap(mapAt(g, 0)), true)
  for (const i of [0, 1, 3000, boardTiles(g) - 1])
    assert.equal(boardRow(g, i), Math.floor(i / g.width))
  assert.ok(walkRoute(g).some(value => value >= 0))
  const journey = fresh('journey', 1, 7)
  assert.equal(isForestBoard(journey), false)
  assert.equal(isForestMap(mapAt(journey, 0)), false)
})
