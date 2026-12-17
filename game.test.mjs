import { ruinTile } from './public/expedition.js'
import { rules, waveSize } from './public/config.js'
const PRICE = rules.towers[0].levels[0].cost
import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, END, W, buildingCap, builtBuilds, buildTime, restoreState } from './public/game.js'
import { cell, x, y } from './public/world.js'
import { onward } from './public/state.js'
import { act, start, deployAt } from './tests/helpers.mjs'

function deployed(type = -1, offset = 6, seed) {
  return deployAt(fresh('forest', 1, seed), type, offset)
}

test('new runs default to Journey and reject the retired mode without resetting play', () => {
  const g = fresh()
  assert.equal(g.mode, 'journey')
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'mode', mode: 'classic' }), 'Unknown mode')
  assert.deepEqual(g, before)
  assert.throws(() => fresh('classic'), /Unknown mode/)
})

function run(g) {
  start(g)
  for (let n = 0; n < 2000 && g.phase === 'play'; n++) {
    step(g)
  }
}
test('empty map loses and can restart', () => {
  const g = deployAt(fresh())
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
  run(g)
  assert.equal(g.phase, 'lost')
  const seed = g.seed
  act(g, { kind: 'reset' })
  assert.deepEqual(g, { ...fresh('journey', 1, seed), discovered: 1 })
})
test('eight staggered towers clear the opener and preserve the keep', () => {
  const g = deployed(-1, 8, 6)
  for (const i of [0, W, 2 * W, 3 * W, 3, 3 - W, 3 - 2 * W, 3 - 3 * W].map(
    (offset) => START + 6 + offset,
  ))
    assert.equal(act(g, { kind: 'build', i }), undefined)
  assert.equal(g.gold, 0)
  run(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, 1)
  assert.equal(g.hp, 5)
  assert.equal(g.towers.length, 8)
  assert.equal(g.gold, 40)
  const before = structuredClone(g)
  step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, before.wave)
  assert.equal(g.units.length, 0)
  assert.equal(g.countdown, before.countdown - 1)
})
test('raiders cross grass diagonally at normal speed and reserve both sides of the corner', () => {
  const g = deployed(-1, 8, 6)
  assert.equal(act(g, { kind: 'build', i: START + 6 }), undefined)
  start(g)
  step(g)
  const u = g.units[0]
  for (let n = 0; n < 100 && Math.abs(u.to - u.i) === 1; n++) step(g)
  assert.equal(Math.abs(u.to - u.i), W - 1)
  const before = u.p
  step(g)
  assert.ok(Math.abs((u.p - before) * Math.SQRT2 - rules.wave.enemies[u.type].speed) < 1e-9)
  for (const i of [u.i - W, u.i + 1])
    assert.equal(act(g, { kind: 'build', i }), 'Enemy crossing')
})

test('closing the entrance is rejected atomically', () => {
  const g = deployed()
  for (const i of [START - W, START + W]) act(g, { kind: 'build', i })
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'build', i: START + 1 }), 'Keep a path open')
  assert.deepEqual(g, before)
})
test('occupied tiles and duplicate commands never charge twice', () => {
  const g = deployed()
  const initial = g.gold
  for (const i of [START, END, START + 2, START + 2, -1, 1.5, 999]) act(g, { kind: 'build', i })
  assert.equal(g.gold, initial - PRICE)
  act(g, { kind: 'sell', i: START + 2 })
  assert.equal(g.gold, initial)
  start(g)
  step(g)
  assert.equal(act(g, { kind: 'build', i: START + 1 }), 'Enemy crossing')
  const after = structuredClone(g)
  assert.equal(act(g, { kind: 'strike', i: START }), 'Action unavailable')
  assert.deepEqual(g, after)
})
test('a live raider cannot be sealed off even when the entrance stays connected', () => {
  const g = deployed(-1, 9, 6)
  g.phase = 'play'
  const i = START + 4
  g.units.push({ i, to: i + 1, p: 0.5, hp: 3, max: 3 })
  for (const tile of [i - 1, i - W, i + W, i + 1 - W, i + 1 + W]) assert.equal(act(g, { kind: 'build', i: tile }), undefined)
  assert.equal(act(g, { kind: 'build', i: i + 2 }), 'Keep a path open')
})

test('intermission restores heroes and the next wave follows a fresh countdown', () => {
  const g = deployed(0)
  start(g)
  g.tick = 11
  g.spawned = waveSize(g)
  g.hp = 3
  g.party[0].cool[3] = 100
  g.party[0].hp = 12
  step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.countdown, rules.wave.countdown)
  assert.equal(g.hp, 3)
  assert.equal(g.party[0].hp, rules.loadouts.heroes[0].hp)
  assert.equal(g.party[0].cool[3], 0)
  start(g)
  step(g)
  assert.equal(g.units[0].type, rules.wave.forest[1].pattern[0])
})

test('waves start automatically when the countdown ends and can be started early', () => {
  const auto = fresh('ravine')
  assert.equal(auto.countdown, rules.wave.countdown)
  assert.equal(act(auto, { kind: 'deploy', type: -1 }), undefined)
  for (let n = 0; n < rules.wave.countdown; n++) {
    assert.equal(auto.phase, 'plan')
    step(auto)
  }
  assert.equal(auto.phase, 'play')
  assert.equal(auto.countdown, 0)
  assert.equal(auto.waveStart, 0)
  step(auto)
  assert.ok(auto.units.length > 0)

  const g = fresh('ravine')
  assert.equal(g.party.length, 0)
  assert.ok(g.countdown > 1)
  assert.equal(act(g, { kind: 'start' }), undefined)
  assert.equal(g.phase, 'play')
  assert.equal(g.countdown, 0)
  assert.equal(g.waveStart, g.tick)
  step(g)
  assert.ok(g.units.length > 0)
  const started = structuredClone(g)
  assert.equal(act(g, { kind: 'start' }), 'Wave already started')
  assert.deepEqual(g, started)

  const journey = fresh()
  assert.equal(act(journey, { kind: 'start' }), undefined)
  assert.equal(journey.phase, 'play')

  const reward = fresh('ravine')
  reward.reward = true
  assert.equal(act(reward, { kind: 'start' }), undefined)
  assert.equal(reward.phase, 'play')
})

test('countdowns always advance without deployed players, discovery or relic choice', () => {
  const g = fresh()
  assert.equal(g.party.length, 0)
  assert.equal(g.discovered, 0)
  for (let n = 0; n < 10; n++) step(g)
  assert.equal(g.countdown, rules.wave.countdown - 10)
  for (let n = 10; n < rules.wave.countdown; n++) step(g)
  assert.equal(g.countdown, 0)
  assert.equal(g.phase, 'play')
  step(g)
  assert.ok(g.units.length > 0)

  const reward = fresh('forest', 1, 6)
  reward.reward = true
  const countdown = reward.countdown
  step(reward)
  assert.equal(reward.countdown, countdown - 1)
})

test('building slots are personal and grow with Journey frontiers and endless cycles', () => {
  const g = fresh('forest', 1, 6)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(buildingCap(g), rules.wave.maxBuildings)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(buildingCap(g), rules.wave.maxBuildings)
  g.wave = rules.wave.forest.length
  assert.equal(buildingCap(g), rules.wave.maxBuildings * 2)
  const journey = fresh('journey', 1, 6)
  assert.equal(act(journey, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(buildingCap(journey), rules.wave.maxBuildings)
  journey.frontier = 3
  assert.equal(buildingCap(journey), rules.wave.maxBuildings * 3)
})

test('selling and upgrading require a builder within range and leave the maze unchanged otherwise', () => {
  const g = deployed(-1, 8, 6)
  g.gold = 100
  assert.equal(act(g, { kind: 'build', i: START + 6 }), undefined)
  const tower = g.towers[0]
  const h = g.party[0]
  const far = START + 24
  Object.assign(h, { i: far, to: far, a: x(far, g.width), b: y(far, g.width), destination: null, moving: false })
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'sell', i: tower.i }), 'Move closer to sell')
  assert.equal(act(g, { kind: 'upgrade', i: tower.i }), 'Move closer to upgrade')
  assert.deepEqual(g, before)
  Object.assign(h, { i: START + 8, to: START + 8, a: x(START + 8, g.width), b: y(START + 8, g.width) })
  assert.equal(act(g, { kind: 'upgrade', i: tower.i }), undefined)
  assert.equal(tower.level, 1)
  assert.equal(act(g, { kind: 'sell', i: tower.i }), undefined)
  assert.equal(g.towers.length, 0)
})

test('builders can fill several slots in one wave without a per-wave placement limit', () => {
  const g = deployed(-1, 8, 6)
  g.gold = 1000
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  for (const offset of [0, W, 2 * W, 3 * W, 3, 3 - W])
    assert.equal(act(g, { kind: 'build', i: START + 6 + offset }), undefined)
  assert.equal(g.towers.length, 6)
  assert.equal(builtBuilds(g, 1), 6)
})

test('relics stack construction speed, basic attack cooldown and treasury grants', () => {
  const g = fresh('forest', 1, 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  g.relics = [2, 2, 2]
  assert.equal(buildTime(g), Math.max(5, Math.round(rules.wave.buildTicks / (1 + 2 * 0.5))))
  start(g)
  const h = g.party[0]
  g.units = [{ id: 900, type: 'raider', i: h.i, to: h.i, a: h.a, b: h.b, hp: 1000, max: 1000, p: 0, pause: 1e9 }]
  h.target = 900
  h.ready = 0
  const tick = g.tick
  step(g)
  assert.equal(h.ready, tick + Math.max(3, rules.loadouts.heroes[0].delay - 2))

  const journey = fresh('journey', 1, 7)
  assert.equal(act(journey, { kind: 'deploy', type: -1 }), undefined)
  journey.relics = [0, 0, 2]
  const gold = journey.gold
  onward(journey)
  assert.equal(journey.gold, gold + 40)
})

test('legacy journeys without newer fields restore and migrate', () => {
  const legacy = fresh('forest', 1, 6)
  legacy.mode = 'journey'
  delete legacy.discovered
  delete legacy.firstCamp
  delete legacy.diagonalRoutes
  delete legacy.heroProgress
  legacy.placements = { 1: 2 }
  delete legacy.reviveAt
  const restored = fresh()
  assert.equal(restoreState(restored, { game: legacy, checkpoint: legacy }), true)
  assert.equal(restored.firstCamp, 3)
  assert.equal(restored.area, 'forest')
  assert.equal(restored.placements, undefined)
  const ruins = fresh('ruins', 1, 6)
  delete ruins.laneStart
  delete ruins.reviveAt
  ruins.tick = 40
  const restoredRuins = fresh()
  assert.equal(restoreState(restoredRuins, { game: ruins, checkpoint: null }), true)
  assert.equal(restoredRuins.laneStart, 40)
})

test('pause freezes simulation while management controls keep working', () => {
  const g = deployAt(fresh('forest', 1, 6), -1, 8)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(g, { kind: 'pause' }, 2), undefined)
  assert.equal(g.paused, true)
  const frozen = structuredClone(g)
  for (let n = 0; n < rules.wave.countdown + 5; n++) step(g)
  assert.deepEqual(g, frozen)

  const builder = g.party.find(p => p.player === 1)
  const hero = g.party.find(p => p.player === 2)
  assert.equal(act(g, { kind: 'move', i: START + 10 }, 1), undefined)
  assert.ok(builder.destination)
  assert.equal(act(g, { kind: 'build', i: START + 6 }, 1), undefined)
  const tower = g.towers[0]
  assert.ok(tower)
  assert.equal(act(g, { kind: 'upgrade', selection: [[tower.i, tower.type, tower.level]] }, 1), undefined)
  assert.equal(tower.level, 1)
  assert.equal(act(g, { kind: 'sell', selection: [[tower.i, tower.type, tower.level]] }, 1), undefined)
  assert.equal(g.towers.length, 0)
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 2), undefined)
  assert.equal(act(g, { kind: 'equip', type: 1 }, 2), undefined)
  assert.equal(hero.item, 1)

  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  assert.equal(g.phase, 'play')
  assert.equal(g.paused, true)
  const point = [hero.a - 4, hero.b]
  assert.equal(act(g, { kind: 'cast', slot: 0, i: cell(...point, g.width), a: point[0], b: point[1] }, 2), undefined)
  assert.equal(g.shots.length, 0)
  assert.equal(hero.cool[0], 0)
  assert.equal(hero.orders.length, 1)
  const after = structuredClone(g)
  step(g)
  assert.deepEqual(g, after)
  assert.equal(act(g, { kind: 'mode', mode: 'forest' }, 1), undefined)
  assert.equal(g.paused, false)
  assert.equal(g.phase, 'plan')

  const resumed = fresh('ravine')
  assert.equal(act(resumed, { kind: 'deploy', type: -1 }, 1), undefined)
  const countdown = resumed.countdown
  assert.equal(act(resumed, { kind: 'pause' }, 2), undefined)
  assert.equal(act(resumed, { kind: 'pause', paused: false }, 1), undefined)
  step(resumed)
  assert.equal(resumed.countdown, countdown - 1)
})
