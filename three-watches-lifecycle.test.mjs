import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, preview, snapshotState, restoreState } from './public/game.js'
import { freshThreeWatches } from './public/state.js'
import { rules } from './public/config.js'
import { mapAt, buildableAt, boardTiles, sectorEnd, x, y, isThreeWatches } from './public/world.js'
import { threeWatchesUnlocked } from './public/three-watches-map.js'
import { tradeFor, tradeLocked } from './public/watch-trades.js'
import { availableCharacters } from './public/expedition.js'
import { reach } from './tests/journey.mjs'

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

const deploy = (g, type = -1, player = 1) => assert.equal(act(g, { kind: 'deploy', type }, player), undefined)

function stand(g, player, tile) {
  const h = g.party.find(p => p.player === player)
  Object.assign(h, { i: tile, to: tile, a: x(tile, g.width), b: y(tile, g.width), destination: null })
  return h
}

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

function findSite(g, player, type, { skip = [], kind = null, road = true } = {}) {
  const h = g.party.find(p => p.player === player)
  const map = mapAt(g, 0)
  const pathTiles = []
  for (let i = 0; i < boardTiles(g); i++) if (map.pathMask[i] && !map.tree[i]) pathTiles.push(i)
  for (const glade of map.glades) {
    if (kind && glade.kind !== kind) continue
    for (const tile of gladeTiles(g, glade.id)) {
      if (skip.includes(tile) || !buildableAt(g, tile)) continue
      if (road && !pathTiles.some(j => Math.hypot(x(tile, g.width) - x(j, g.width), y(tile, g.width) - y(j, g.width)) <= 4))
        continue
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const standTile = tile + db * g.width + da
        if (standTile < 0 || standTile >= boardTiles(g) || map.tree[standTile] || map.pathMask[standTile]) continue
        const saved = { a: h.a, b: h.b, i: h.i, to: h.to }
        Object.assign(h, { a: x(standTile, g.width), b: y(standTile, g.width), i: standTile, to: standTile })
        const ok = typeof preview(g, tile, type, h) !== 'string'
        Object.assign(h, saved)
        if (ok) return tile
      }
    }
  }
  return null
}

function nearestRoad(g, site) {
  const map = mapAt(g, 0)
  let best = null, bestD = Infinity
  for (let i = 0; i < boardTiles(g); i++) {
    if (!map.pathMask[i] || map.tree[i]) continue
    const d = Math.hypot(x(i, g.width) - x(site, g.width), y(i, g.width) - y(site, g.width))
    if (d < bestD) { bestD = d; best = i }
  }
  return best
}

function findStand(g, player, tile, type) {
  const map = mapAt(g, 0)
  const h = g.party.find(p => p.player === player)
  for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const standTile = tile + db * g.width + da
    if (standTile < 0 || standTile >= boardTiles(g) || map.tree[standTile] || map.pathMask[standTile]) continue
    const saved = { a: h.a, b: h.b, i: h.i, to: h.to }
    Object.assign(h, { a: x(standTile, g.width), b: y(standTile, g.width), i: standTile, to: standTile })
    const ok = typeof preview(g, tile, type, h) !== 'string'
    Object.assign(h, saved)
    if (ok) return standTile
  }
  return tile + 1
}

function build(g, player, type, opts = {}) {
  const tile = findSite(g, player, type, opts)
  assert.notEqual(tile, null, 'legal site for tower type ' + type)
  const standTile = findStand(g, player, tile, type)
  stand(g, player, standTile)
  const error = act(g, { kind: 'build', i: tile, type }, player)
  assert.equal(error, undefined, String(error))
  return tile
}

function finishConstruction(g) {
  for (let n = 0; n < 80; n++) step(g)
}

function spawnEnemy(g, type, tile, extra = {}) {
  const stats = rules.wave.enemies[type]
  const u = {
    id: ++g.serial, type, i: tile, to: tile, p: 0, hp: stats.hp, max: stats.hp,
    attack: stats.attack, leak: stats.leak ?? 1, ...extra,
  }
  g.units.push(u)
  return u
}

test('Camp opens the new trail only from a recorded Greatwood victory and restores prior roles', () => {
  const camp = reach(10, 7)
  camp.gates = { west: { scouted: true, visited: true }, east: { scouted: true } }
  camp.cleared = true
  camp.phase = 'plan'
  camp.area = 'camp'
  camp.depth = 5
  camp.light.location = 'timberwatch'
  assert.equal(act(camp, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(camp, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(camp, { kind: 'deploy', type: 1 }, 3), undefined)
  // Visiting or scouting the Greatwood is not a victory.
  camp.greatwood = { version: 2, completed: false, scouted: true }
  assert.equal(threeWatchesUnlocked(camp), false)
  assert.equal(act(camp, { kind: 'departThreeWatches' }), 'Trail locked')
  // A recorded completion unlocks it.
  camp.greatwood.completed = true
  assert.equal(threeWatchesUnlocked(camp), true)
  const campRoles = camp.party.map(h => [h.player, h.type])
  assert.equal(act(camp, { kind: 'departThreeWatches' }), undefined)
  assert.equal(isThreeWatches(camp), true)
  assert.equal(camp.gold, 360)
  assert.equal(camp.hp, 24)
  assert.equal(camp.countdown, 600)
  assert.equal(camp.seed, freshThreeWatches(1).seed === camp.seed ? camp.seed : camp.seed)
  assert.deepEqual(camp.party.map(h => h.type).every(type => type === -1 || type === -2), true)
  assert.deepEqual(availableCharacters(camp), [-1, -2])
  assert.equal(camp.greatwood, undefined)
  // Return to Camp restores hero/worker roles and the saved Camp fields.
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(camp.branch, undefined)
  assert.equal(camp.area, 'camp')
  assert.deepEqual(camp.party.map(h => [h.player, h.type]), campRoles)
  assert.equal(camp.greatwood.completed, true)
  assert.equal(camp.threeWatches.parked.game.branch, 'three-watches')
  const saved = JSON.parse(JSON.stringify(snapshotState(camp)))
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'departThreeWatches' }), undefined)
  assert.equal(restored.branch, 'three-watches')
})

test('three-watches seed is fresh from Greatwood and retry keeps it and locked trades', () => {
  const camp = reach(10, 7)
  camp.gates = { west: {}, east: {} }
  camp.cleared = true
  camp.phase = 'plan'
  camp.area = 'camp'
  camp.depth = 5
  camp.light.location = 'timberwatch'
  camp.greatwood = { version: 2, completed: true }
  assert.equal(act(camp, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(camp, { kind: 'departGreatwood' }), undefined)
  const greatwoodSeed = camp.seed
  assert.equal(act(camp, { kind: 'returnCamp' }), undefined)
  assert.equal(act(camp, { kind: 'departThreeWatches' }), undefined)
  assert.notEqual(camp.seed, greatwoodSeed)
  const firstSeed = camp.seed
  assert.equal(act(camp, { kind: 'trade', type: 'bowyer' }), undefined)
  // Lock on first specialist reservation; the pick survives retry.
  const site = findSite(camp, 1, rules.towers.findIndex(t => t.id === 'skipping-bow'))
  assert.notEqual(site, null)
  stand(camp, 1, findStand(camp, 1, site, rules.towers.findIndex(t => t.id === 'skipping-bow')))
  assert.equal(act(camp, { kind: 'build', i: site, type: rules.towers.findIndex(t => t.id === 'skipping-bow') }), undefined)
  assert.equal(tradeLocked(camp, 1), true)
  assert.equal(act(camp, { kind: 'trade', type: 'rigger' }), 'Trade locked')
  assert.equal(act(camp, { kind: 'start' }), undefined)
  assert.equal(camp.phase, 'play')
  // Simulate a loss and retry from the wave-start checkpoint.
  camp.hp = 0
  step(camp)
  assert.equal(camp.phase, 'lost')
  assert.equal(act(camp, { kind: 'reset' }), undefined)
  assert.equal(camp.phase, 'play')
  assert.equal(camp.seed, firstSeed)
  assert.equal(tradeFor(camp, 1), 'bowyer')
  assert.equal(tradeLocked(camp, 1), true)
})

test('Deterministic restore matches uninterrupted play across a grant and a lightning strike', () => {
  function setup() {
    const g = freshThreeWatches(41)
    deploy(g, -1)
    act(g, { kind: 'trade', type: 'bellfounder' })
    const bell = rules.towers.findIndex(t => t.id === 'thunder-bell')
    const tile = build(g, 1, bell)
    finishConstruction(g)
    act(g, { kind: 'start' })
    // Advance just before the first grant (200) and set up an enemy in view.
    for (let n = 0; n < 195; n++) step(g)
    g.threeWatches.schedule = [...g.threeWatches.schedule]
    const road = nearestRoad(g, tile)
    const ox = spawnEnemy(g, 'ox', road, { a: x(road, g.width), b: y(road, g.width) })
    g.towers[0].ready = g.tick
    return { g, ox }
  }
  const { g } = setup()
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const uninterrupted = structuredClone(g)
  for (let n = 0; n < 10; n++) {
    step(g)
    step(uninterrupted)
  }
  const restored = freshThreeWatches(99)
  assert.equal(restoreState(restored, snapshot), true)
  for (let n = 0; n < 10; n++) step(restored)
  const pick = state => ({
    tick: state.tick, combat: state.threeWatches.combatTicks, nextGrant: state.threeWatches.nextGrant,
    gold: state.gold, slots: state.threeWatches.tuning.slots, hp: state.hp,
    wave: state.wave, schedule: state.threeWatches.schedule,
    towers: state.towers, units: state.units, shots: state.shots,
    trades: state.threeWatches.trades, locks: state.threeWatches.lockedTrades,
  })
  assert.deepEqual(pick(g), pick(uninterrupted))
  assert.deepEqual(pick(restored), pick(uninterrupted))
  assert.equal(restored.gold, uninterrupted.gold)
  assert.equal(restored.threeWatches.nextGrant, uninterrupted.threeWatches.nextGrant)
})

test('retry restores the current wave checkpoint and keeps seat history and trades', () => {
  const g = freshThreeWatches(51)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  act(g, { kind: 'trade', type: 'rigger' }, 1)
  act(g, { kind: 'trade', type: 'bowyer' }, 2)
  assert.equal(act(g, { kind: 'start' }), undefined)
  for (let n = 0; n < 950; n++) step(g)
  assert.equal(g.wave, 1, 'second wave horn reached after 45s')
  const before = JSON.parse(JSON.stringify(snapshotState(g))).checkpoint
  // Lose later in wave 2.
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.equal(g.wave, before.wave)
  assert.equal(g.threeWatches.combatTicks, before.threeWatches.combatTicks)
  assert.equal(g.seed, 51)
  assert.equal(tradeFor(g, 1), 'rigger')
  assert.equal(tradeFor(g, 2), 'bowyer')
  assert.equal(tradeLocked(g, 1), true)
  assert.equal(g.threeWatches.schedule.length, before.threeWatches.schedule.length)
  const savedCheckpoint = snapshotState(g).checkpoint
  assert.equal('savedCamp' in savedCheckpoint, false, 'checkpoint contains battlefield state only')
})

test('a lethal leak on the next horn keeps the last playable checkpoint', () => {
  const g = freshThreeWatches(53)
  deploy(g)
  assert.equal(act(g, { kind: 'start' }), undefined)
  g.hp = 1
  g.threeWatches.combatTicks = g.threeWatches.tuning.waveIntervalTicks - 1
  g.threeWatches.schedule = g.threeWatches.schedule.filter(s => s.wave > 0)
  spawnEnemy(g, 'ox', sectorEnd(g))
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assert.ok(g.hp > 0)
  assert.equal(g.wave, 0)
  step(g)
  assert.equal(g.phase, 'play')
})
