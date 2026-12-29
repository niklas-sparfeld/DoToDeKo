import { FOREST_WIDTH, FOREST_HEIGHT } from './public/forest-layout.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { freshThreeWatches, freshGreatwood } from './public/state.js'
import { mapAt, buildableAt, boardTiles, boardRow, sectorEnd, sectorOf, localTile, greatwoodEntryTile, isForestBoard, isForestMap, THREE_WATCHES_ROADS, THREE_WATCHES_KEEP, THREE_WATCHES_WIDTH, THREE_WATCHES_HEIGHT } from './public/world.js'
import { fresh } from './public/game.js'
import { threeWatchesMap, validateThreeWatchesMap } from './public/three-watches-map.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'

function gladeTiles(source, id) {
  const map = source.glades ? source : mapAt(source, 0)
  const glade = map.glades.find(item => item.id === id)
  const width = map.width
  const tiles = []
  for (let b = Math.floor(glade.cy - glade.ry); b <= Math.ceil(glade.cy + glade.ry); b++)
    for (let a = Math.floor(glade.cx - glade.rx); a <= Math.ceil(glade.cx + glade.rx); a++) {
      const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
      if (u * u + v * v <= 1) tiles.push(b * width + a)
    }
  return tiles
}

test('Three Watches map validates six glades, restricted sites and separated roads for 100 seeds', () => {
  for (let seed = 0; seed < 100; seed++) {
    const map = threeWatchesMap(seed)
    assert.equal(validateThreeWatchesMap(map), true, 'seed ' + seed)
    assert.equal(map.branch, 'three-watches')
    assert.equal(map.glades.length, 6)
    const byBand = new Map()
    for (const glade of map.glades) {
      byBand.set(glade.band, (byBand.get(glade.band) ?? 0) + 1)
      let buildable = 0
      for (const tile of gladeTiles(map, glade.id)) {
        if (!map.tree[tile] && !map.unbuildable[tile]) buildable++
      }
      assert.ok(buildable >= 6, `usable glade ${glade.id} seed ${seed}`)
    }
    assert.deepEqual([...byBand.values()], [2, 2, 2])
    assert.deepEqual(THREE_WATCHES_ROADS.map(road => road.name), ['North road', 'Middle road', 'South road'])
    assert.equal(new Set(THREE_WATCHES_ROADS.map(road => road.shortcut)).size, 3)
  }
  const g = freshThreeWatches(7)
  assert.equal(g.width, FOREST_WIDTH)
  assert.equal(g.height, FOREST_HEIGHT)
  assert.equal(sectorOf(g, 1), 1)
  assert.equal(localTile(g, 100), 100)
  assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
  for (const road of THREE_WATCHES_ROADS) {
    const entry = greatwoodEntryTile(g, road.entry)
    assert.ok(g.next[entry] >= 0, road.id + ' entry connected')
  }
  const outside = [...Array(boardTiles(g)).keys()].find(i =>
    !mapAt(g, 0).gladeMask[i] && !mapAt(g, 0).tree[i])
  assert.equal(buildableAt(g, outside), false, 'open ground outside the six glades is not buildable')
  const gladeTile = [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i))
  assert.ok(gladeTile != null)
  assert.equal(isVisible(g, gladeTile), true)
  assert.equal(isHidden(g, gladeTile), false)
  assert.equal(isExplored(g, 1, gladeTile), true)
})

test('Three Watches does not inherit or rewrite Greatwood terrain specials', () => {
  const greatwood = freshGreatwood(7)
  assert.ok(mapAt(greatwood, 0).terrain.some(Boolean), 'Greatwood generated its special terrain')
  const g = freshThreeWatches(7)
  const map = mapAt(g, 0)
  assert.equal(map.terrain.every(tile => tile === null), true)
  const fill = map.terrain.fill
  let fills = 0
  map.terrain.fill = (...args) => { fills++; return fill.apply(map.terrain, args) }
  for (const i of [0, 1, 3000, boardTiles(g) - 1]) assert.equal(mapAt(g, i), map)
  assert.equal(fills, 0, 'map lookups do not rewrite the terrain')
  map.terrain.fill = fill
})

test('shared forest board queries agree across both branch worlds and exclude Journey boards', () => {
  for (const g of [freshGreatwood(7), freshThreeWatches(7)]) {
    assert.equal(isForestBoard(g), true)
    assert.equal(isForestMap(mapAt(g, 0)), true)
    for (const i of [0, 1, 3000, boardTiles(g) - 1])
      assert.equal(boardRow(g, i), Math.floor(i / g.width))
  }
  const journey = fresh('journey', 1, 7)
  assert.equal(isForestBoard(journey), false)
  assert.equal(isForestMap(mapAt(journey, 0)), false)
})
