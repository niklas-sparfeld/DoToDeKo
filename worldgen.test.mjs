import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fresh, act, step, snapshotState, restoreState, W, H, START, END,
} from './public/game.js'
import {
  buildable, buildableAt, sectorMap, specialAt, treeAt, elevation, trees, isTree, lanePath, x, y,
} from './public/world.js'
import { turf } from './public/land.js'
import { rules, waveSize } from './public/config.js'

test('seed fixes generated trees, special tiles, flowers and elevation per sector', () => {
  const map = sectorMap(101, 'forest', 1)
  assert.deepEqual(sectorMap(101, 'forest', 1), map)
  assert.notDeepEqual(sectorMap(202, 'forest', 1).tree, map.tree)
  assert.ok(map.tree.some(Boolean))
  assert.deepEqual(trees('forest', 101), trees('forest', 101))
  for (const def of rules.terrain)
    assert.equal(map.terrain.filter((tile) => tile?.name === def.name).length, def.count)
  const other = sectorMap(202, 'forest', 1)
  assert.notDeepEqual(map.terrain, other.terrain)
  assert.notDeepEqual(map.flora, other.flora)
  assert.ok(map.flora.some((flower) => flower?.bloom))

  const sameA = turf([], 'forest', 101, 1).ground
  const sameB = turf([], 'forest', 101, 1).ground
  const different = turf([], 'forest', 202, 1).ground
  let differences = 0
  for (let a = 0; a < W; a += 0.25)
    for (let b = 0; b < H; b += 0.25) {
      assert.equal(sameA(a, b), sameB(a, b))
      if (sameA(a, b) !== different(a, b)) differences++
    }
  assert.ok(differences > 0)

  const bank = 4 * W + 5
  assert.notEqual(
    elevation('ravine', bank, W, 101, 3),
    elevation('ravine', bank, W, 202, 3),
  )
})

test('ravine lanes meander deterministically between portal and keep', () => {
  const shapes = new Set()
  for (const seed of [0, 1, 2, 3, 17, 99, 101, 202, 4242]) {
    const path = lanePath(seed, 'ravine', 1)
    assert.deepEqual(lanePath(seed, 'ravine', 1), path)
    assert.equal(path[0], START)
    assert.equal(path.at(-1), END)
    for (let n = 1; n < path.length; n++) {
      const a = path[n - 1], b = path[n]
      assert.equal(Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b)), 1)
      assert.ok(x(b) >= x(a))
    }
    assert.ok(path.some(id => y(id) <= 7) && path.some(id => y(id) >= 13))
    shapes.add(path.map((id) => y(id)).join())
    const g = fresh('ravine', 1, seed)
    let diagonal = false, at = START
    for (let n = 0; n < W * H && at !== END; n++) {
      const next = g.next[at]
      assert.ok(next >= 0)
      if (x(next) !== x(at) && y(next) !== y(at)) {
        diagonal = true
        assert.ok(g.next[y(at) * W + x(next)] >= 0)
        assert.ok(g.next[y(next) * W + x(at)] >= 0)
      }
      at = next
    }
    assert.equal(at, END)
    assert.ok(diagonal)
    const map = sectorMap(seed, 'ravine', 1)
    for (const id of path) {
      assert.ok(map.lane[id - W] && map.lane[id] && map.lane[id + W])
    }
    const restored = fresh()
    assert.ok(restoreState(restored, snapshotState(g)))
    assert.equal(restored.savedLanes, undefined)
    assert.deepEqual(restored.next, g.next)
    for (let id = 0; id < W * H; id++) {
      const bank = !map.lane[id] && !map.tree[id]
      assert.equal(buildableAt(g, id), bank)
      assert.equal(buildable('ravine', id, seed), bank)
      const side = Math.min(x(id), W - 1 - x(id))
      if (side === 0) assert.equal(map.elevation[id], 0)
      if (side >= 3) assert.equal(map.elevation[id] === 0, !!map.lane[id])
      if (map.lane[id]) assert.equal(elevation('ravine', id, W, seed, 1), 0)
      else assert.equal(g.next[id], -1)
    }
  }
  assert.ok(shapes.size > 1)
})

test('restoring an older Ravine keeps the saved road clear of existing towers', () => {
  const g = fresh('ravine', 1, 6)
  const road = Array.from({ length: W }, (_, col) => START + col)
  const bank = lanePath(g.seed, g.area).find(id => y(id) <= 7)
  g.towers.push({ i: bank, type: 0 })
  delete g.diagonalRoutes
  g.next.fill(-1)
  for (const id of road) g.next[id] = Math.min(id + 1, END)
  const restored = fresh()
  assert.ok(restoreState(restored, snapshotState(g)))
  assert.deepEqual(restored.savedLanes[1], road)
  assert.ok(buildableAt(restored, bank))
  assert.ok(road.every(id => !buildableAt(restored, id)))
  assert.equal(buildableAt(fresh('ravine', 1, 6), bank), false)
})

test('forest biomes stay dense, open into the verge, and leave lane detours for mazing', () => {
  const reachable = (tree, blocked) => {
    const seen = new Uint8Array(W * 21)
    const queue = [START]
    seen[START] = 1
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head], col = i % W, row = Math.floor(i / W)
      if (i === END) return true
      for (const [next, ok] of [
        [i - 1, col > 0], [i + 1, col < W - 1],
        [i - W, row > 0], [i + W, row < 21],
      ])
        if (ok && !tree[next] && next !== blocked && !seen[next]) {
          seen[next] = 1
          queue.push(next)
        }
    }
    return !!seen[END]
  }
  for (const seed of [0, 1, 2, 42, 101, 202, 987654321]) {
    const map = sectorMap(seed, 'forest', 1)
    const treeCount = map.tree.reduce((sum, value) => sum + value, 0)
    assert.ok(treeCount >= 320, 'forest has enough trees to maze: ' + treeCount)
    const g = fresh('forest', 1, seed)
    for (let i = 0; i < W * H; i++) {
      if (!map.tree[i]) assert.ok(g.next[i] >= 0, 'every clearing connects to the keep')
    }
    assert.ok(map.tree.some((tree, i) => !tree && (x(i) === 0 || x(i) === W - 1) && y(i) !== 10))
    for (let col = 1; col < W - 1; col++) assert.equal(map.tree[10 * W + col], 0)
    for (let col = 2; col < W - 2; col++)
      assert.ok(reachable(map.tree, 10 * W + col), 'lane detour exists at column ' + col)
  }
  for (const seed of [1, 2, 42]) {
    for (const area of ['forest', 'ruins', 'ravine', 'camp']) {
      const map = sectorMap(seed, area, area === 'ravine' ? 3 : 2)
      for (const row of [map.tree.slice(0, W), map.tree.slice(-W)]) {
        assert.ok(row.includes(0), area + ' has clearings at the edge')
        assert.ok(row.includes(1), area + ' keeps groves at the edge')
      }
    }
  }
})

test('generated forest sectors keep a route from portal to keep', () => {
  for (const seed of [1, 2, 3, 17, 99, 101, 202, 123456789]) {
    const g = fresh('forest', 1, seed)
    let at = START
    for (let steps = 0; at !== END && steps < W * 21; steps++) {
      at = g.next[at]
      assert.ok(at >= 0, 'route reaches the keep for seed ' + seed)
    }
    assert.equal(at, END, 'route reaches the keep for seed ' + seed)
    assert.equal(treeAt(g, START), false)
    assert.equal(treeAt(g, END), false)
  }
})

test('seed survives snapshot restore, reveal checkpoints and new-run generation', () => {
  const g = fresh('journey', 1, 4242)
  assert.equal(g.seed, 4242)
  const sectorOne = [...sectorMap(4242, 'ravine', 1).tree]
  assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
  g.wave = rules.wave.forest.length - 1
  g.phase = 'play'
  g.waveStart = g.tick
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.frontier, 2)
  assert.equal(g.seed, 4242)
  assert.deepEqual([...sectorMap(4242, 'ravine', 1).tree], sectorOne)
  assert.ok(sectorMap(4242, 'forest', 2).tree.some(Boolean))
  assert.equal(specialAt(g, g.towers[0]?.i ?? 0) ?? null, null)

  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest', 1, 7)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.seed, 4242)
  assert.deepEqual(snapshotState(restored), saved)

  const broken = structuredClone(saved)
  delete broken.game.seed
  assert.equal(restoreState(restored, broken), false)

  const mode = fresh('endless', 1, 5, 'normal', 'forest')
  const previousSeed = mode.seed
  assert.equal(act(mode, { kind: 'mode', mode: 'endless', area: 'ravine' }, undefined, 1), undefined)
  assert.equal(mode.mode, 'endless')
  assert.equal(mode.area, 'ravine')
  assert.ok(Number.isInteger(mode.seed) && mode.seed >= 0 && mode.seed <= 0xffffffff)
  assert.notEqual(mode.seed, previousSeed)
})

test('restoreState rejects malformed nested saves and leaves the target untouched', () => {
  const valid = JSON.parse(JSON.stringify(snapshotState(fresh('journey', 1, 4242))))
  const cases = [
    s => { s.game.party = [null] },
    s => { s.game.towers = [null] },
    s => { s.game.units = [null] },
    s => { s.game.allies = [null] },
    s => { s.game.shots = [null] },
    s => { s.game.shots = [{ from: 'bad' }] },
    s => { s.game.relics = [0, 0] },
    s => { s.game.exploration = { explored: { 1: 'not-hex' }, found: [] } },
    s => { s.game.exploration = { explored: {}, found: [{ site: '1:N', treasure: 4 }] } },
    s => { s.game.next = [...s.game.next.slice(0, -1), 'x'] },
    s => { s.game.blocks = [1, 2] },
    s => { s.game.width = W + 1 },
    s => { s.game.camp = { flags: [{}] } },
    s => { s.game.savedLanes = { 1: [W * H] } },
    s => { s.game.discovered = 9 },
    s => { s.checkpoint.party = [null] },
  ]
  for (const mutate of cases) {
    const candidate = structuredClone(valid)
    mutate(candidate)
    const target = fresh('forest', 1, 7)
    const before = structuredClone(target)
    assert.equal(restoreState(target, candidate), false)
    assert.deepEqual(target, before)
  }
})

test('special tile queries stay sector-aware across a reveal', () => {
  const g = fresh('journey', 1, 99)
  assert.equal(isTree('ravine', 0, 99, 1), treeAt(g, 0))
  const map = sectorMap(99, 'ravine', 1)
  const special = map.terrain.findIndex(Boolean)
  assert.ok(special >= 0)
  assert.equal(specialAt(g, special), map.terrain[special])
  const oldTower = {
    i: special, type: 0, level: 0, hp: 100, spent: 10, ready: 0, rangeBonus: map.terrain[special].range,
  }
  g.towers.push(oldTower)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
  g.wave = rules.wave.forest.length - 1
  g.phase = 'play'
  g.waveStart = g.tick
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.frontier, 2)
  const row = Math.floor(special / W), col = special % W
  assert.equal(g.towers[0].i, row * 2 * W + col + W)
  assert.equal(specialAt(g, g.towers[0].i), map.terrain[special])
  const newSector = sectorMap(99, 'forest', 2)
  assert.equal(specialAt(g, W * 2 * 21 - 1), newSector.terrain[W * 21 - 1])
})
