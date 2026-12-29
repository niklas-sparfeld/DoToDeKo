import { FOREST_WIDTH, FOREST_HEIGHT } from './public/forest-layout.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { freshGatheringStorm } from './public/state.js'
import {
  mapAt, buildableAt, boardTiles, boardRow, sectorEnd, sectorOf, localTile,
  greatwoodEntryTile, isForestBoard, isForestMap, isGatheringStorm,
  GATHERING_STORM_ROADS, GATHERING_STORM_KEEP, GATHERING_STORM_WIDTH,
  GATHERING_STORM_HEIGHT, GATHERING_STORM_STRIP, deploymentSlot, formationPosition,
} from './public/world.js'
import {
  gatheringStormMap, validateGatheringStormMap, gladeSquareSites,
} from './public/gathering-storm-map.js'
import { fresh } from './public/game.js'
import { isVisible, isHidden, isExplored } from './public/explore.js'
import { walkRoute } from './public/pathing.js'

test('Gathering Storm map validates the reserved deployment strip and three separated approaches for 100 seeds', () => {
  for (let seed = 0; seed < 100; seed++) {
    const map = gatheringStormMap(seed)
    assert.equal(validateGatheringStormMap(map), true, 'seed ' + seed)
    assert.equal(map.branch, 'gathering-storm')
    assert.equal(map.glades.length, 9)
    const strip = GATHERING_STORM_STRIP
    for (let row = strip.firstRow; row <= strip.lastRow; row++) {
      for (let col = 1; col < GATHERING_STORM_WIDTH - 1; col++) {
        const i = row * map.width + col
        assert.equal(map.deploymentMask[i], 1, `strip ${col},${row} seed ${seed}`)
        assert.equal(map.unbuildable[i], 1)
        assert.equal(map.tree[i], 0)
        assert.equal(map.pathMask[i], 0)
      }
    }
    for (const road of GATHERING_STORM_ROADS) {
      for (let slot = 0; slot < strip.slotsPerRoad; slot++) {
        const pos = deploymentSlot(road.id, slot)
        assert.ok(pos.a > 0 && pos.a < map.width - 1)
        assert.ok(pos.row >= strip.firstRow && pos.row <= strip.lastRow)
        const group = { road: road.id, entry: road.id, rank: pos.rank, offset: pos.offset, count: 4 }
        for (let n = 0; n < 4; n++) {
          const [a, b] = formationPosition(map, group, n)
          assert.ok(a > 0 && a < map.width - 1, `formation a seed ${seed}`)
          assert.ok(b >= strip.firstRow - 0.5 && b <= strip.lastRow + 0.5, `formation b seed ${seed}`)
        }
      }
    }
    for (const glade of map.glades) {
      const squares = gladeSquareSites(map, glade)
      assert.ok(squares.length >= 3, `2x2 sites in ${glade.id} seed ${seed}`)
    }
    assert.deepEqual(GATHERING_STORM_ROADS.map(road => road.id), ['left', 'center', 'right'])
    assert.equal(new Set(GATHERING_STORM_ROADS.map(road => road.shortcut)).size, 3)
  }
  const g = freshGatheringStorm(7)
  assert.equal(g.width, FOREST_WIDTH)
  assert.equal(g.height, FOREST_HEIGHT)
  assert.equal(sectorOf(g, 1), 1)
  assert.equal(localTile(g, 100), 100)
  assert.equal(sectorEnd(g), mapAt(g, 0).keep.row * g.width + mapAt(g, 0).keep.col)
  for (const road of GATHERING_STORM_ROADS) {
    const entry = greatwoodEntryTile(g, road.entry)
    assert.ok(g.next[entry] >= 0, road.id + ' entry connected')
  }
  const map = mapAt(g, 0)
  const stripTile = 2 * map.width + 20
  assert.equal(map.deploymentMask[stripTile], 1)
  assert.equal(buildableAt(g, stripTile), false, 'deployment strip is not buildable')
  const gladeTile = [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i))
  assert.ok(gladeTile != null)
  assert.equal(isVisible(g, gladeTile), true)
  assert.equal(isHidden(g, gladeTile), false)
  assert.equal(isExplored(g, 1, gladeTile), true)
})

test('Gathering Storm shares forest queries and excludes Journey boards', () => {
  const g = freshGatheringStorm(7)
  assert.equal(isGatheringStorm(g), true)
  assert.equal(isForestBoard(g), true)
  assert.equal(isForestMap(mapAt(g, 0)), true)
  for (const i of [0, 1, 3000, boardTiles(g) - 1])
    assert.equal(boardRow(g, i), Math.floor(i / g.width))
  assert.ok(walkRoute(g).some(value => value >= 0))
  const journey = fresh('journey', 1, 7)
  assert.equal(isForestBoard(journey), false)
  assert.equal(isForestMap(mapAt(journey, 0)), false)
})
