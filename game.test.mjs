import { ruinTile, availableCharacters, areaName } from './public/expedition.js'
import { rules, waveSize, currentWave, waves, waveScale } from './public/config.js'
const PRICE = rules.towers[0].levels[0].cost
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fresh, step, START, END, W, buildingCap, builtBuilds, buildTime, restoreState, snapshotState, endlessWorlds,
} from './public/game.js'
import { cell, x, y } from './public/world.js'
import { content } from './public/i18n.js'
import { onward } from './public/state.js'
import { act, start, deployAt, heroWorld, slots } from './tests/helpers.mjs'

function deployed(type = -1, offset = 6, seed) {
  return deployAt(type === -1 ? fresh('forest', 1, seed) : heroWorld('forest', seed), type, offset)
}

test('new runs default to Journey and reject the retired mode without resetting play', () => {
  const g = fresh()
  assert.equal(g.mode, 'journey')
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'mode', mode: 'classic' }), 'Unknown mode')
  assert.deepEqual(g, before)
  assert.throws(() => fresh('classic'), /Unknown mode/)
})

test('Endless chooses a world and rejects unknown worlds without resetting play', () => {
  for (const area of ['ravine', 'forest', 'ruins']) {
    const g = fresh('endless', 1, 7, 'normal', area)
    assert.equal(g.mode, 'endless')
    assert.equal(g.area, area)
  }
  const g = fresh('endless', 1, 7, 'normal', 'ravine')
  assert.equal(act(g, { kind: 'mode', mode: 'endless', area: 'forest' }), undefined)
  assert.equal(g.mode, 'endless')
  assert.equal(g.area, 'forest')
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'mode', mode: 'endless', area: 'missing' }), 'Unknown world')
  assert.deepEqual(g, before)
  assert.throws(() => fresh('endless'), /Unknown world/)
  assert.throws(() => fresh('endless', 1, 7, 'normal', 'missing'), /Unknown world/)
  // Earlier mode names remain usable as aliases for existing clients and saves.
  const legacy = fresh('ruins', 1, 7)
  assert.equal(legacy.mode, 'endless')
  assert.equal(legacy.area, 'ruins')
})

test('Endless offers every campaign world with its map, roster and rules', () => {
  const worlds = endlessWorlds()
  assert.deepEqual(worlds.map(world => world.name), [
    ...rules.progression.slice(0, 10).map(entry => entry.title),
    rules.progression[11].title,
    rules.progression[12].title,
    rules.progression[13].title,
    rules.progression[14].title,
    rules.progression[15].title,
    'Feldstellung',
    'Sprengplatz',
  ])
  assert.equal(worlds.at(-1).id, 'sprengplatz')
  for (const world of worlds) {
    const g = fresh('endless', 1, 7, 'normal', undefined, world.id)
    assert.equal(g.mode, 'endless', world.id)
    assert.equal(g.world, world.id)
    assert.equal(g.area, world.area)
    assert.equal(g.depth, world.depth)
    assert.equal(g.routeVersion, 1)
    assert.equal(areaName(g), content('world', world.id, 'name', world.name))
    if (world.id === 'sprengplatz') {
      assert.equal(world.world, null)
      assert.deepEqual(availableCharacters(g), ['ranger'])
      assert.equal(g.phase, 'play')
      const restoredRange = {}
      assert.equal(restoreState(restoredRange, JSON.parse(JSON.stringify(snapshotState(g)))), true, 'sprengplatz')
      assert.equal(restoredRange.world, 'sprengplatz')
      assert.equal(restoredRange.area, 'range')
      continue
    }
    if (world.id === 'trenchworks') {
      assert.equal(world.world, null)
      assert.deepEqual(availableCharacters(g), [-1, 'ranger'])
      assert.equal(g.phase, 'plan')
      const restoredTrench = {}
      assert.equal(restoreState(restoredTrench, JSON.parse(JSON.stringify(snapshotState(g)))), true, 'trenchworks')
      assert.equal(restoredTrench.world, 'trenchworks')
      assert.equal(restoredTrench.area, 'trenchworks')
      continue
    }
    if (world.id === 'greatwood') {
      assert.equal(g.branch, 'greatwood')
      assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2, 'ranger'])
    } else if (world.id === 'three-watches') {
      assert.equal(g.branch, 'three-watches')
      assert.equal(g.gold, rules.wave.threeWatches.gold)
      assert.equal(g.hp, rules.wave.threeWatches.hearts)
      assert.deepEqual(availableCharacters(g), [-1, -2])
    } else if (world.id === 'forked-path') {
      assert.equal(g.branch, 'forked-path')
      assert.equal(g.gold, rules.wave.forestRebalance.forkedPath.gold)
      assert.equal(g.hp, rules.wave.forkedPath.hearts)
      assert.deepEqual(availableCharacters(g), [-1, -2])
    } else if (world.id === 'ironwood') {
      assert.equal(g.branch, 'ironwood')
      assert.equal(g.gold, rules.wave.forestRebalance.ironwood.gold)
      assert.equal(g.hp, rules.wave.ironwood.hearts)
      assert.deepEqual(availableCharacters(g), [-1, -2])
    } else if (world.id === 'gathering-storm') {
      assert.equal(g.branch, 'gathering-storm')
      assert.equal(g.gold, rules.wave.gatheringStorm.gold)
      assert.equal(g.hp, rules.wave.gatheringStorm.hearts)
      assert.deepEqual(availableCharacters(g), [-1, -2])
    } else {
      if (world.depth <= 3) assert.deepEqual(availableCharacters(g), [-1, -2])
      if (world.depth === 4) assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])
      if (world.depth === 5) assert.deepEqual(availableCharacters(g), ['ranger'])
      if (world.depth >= 6) assert.ok(availableCharacters(g).includes(0), world.id)
    }
    if (world.depth >= 6 && world.id !== 'greatwood' && world.id !== 'three-watches' && world.id !== 'forked-path' && world.id !== 'ironwood' && world.id !== 'gathering-storm') {
      assert.equal(g.light?.location, ['rime', 'yard', 'ferry', 'lamp', 'rook'][world.depth - 6])
      assert.ok(g.light.sites.length > 0)
    }
    const restored = {}
    assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true, world.id)
    assert.equal(restored.world, world.id)
    assert.equal(restored.depth, world.depth)
    assert.equal(restored.area, world.area)
  }
  const switched = fresh('endless', 1, 7, 'normal', undefined, 'ravine')
  assert.equal(act(switched, { kind: 'mode', mode: 'endless', world: 'old-foundry' }), undefined)
  assert.equal(switched.world, 'old-foundry')
  assert.equal(switched.depth, 3)
  assert.equal(switched.area, 'ravine')
})

test('Journey can start at any selected world and Greatwood runs in both modes', () => {
  const foundry = fresh('journey', 1, 7, 'hard', undefined, 'old-foundry')
  assert.equal(foundry.mode, 'journey')
  assert.equal(foundry.frontier, 3)
  assert.equal(foundry.depth, 3)
  assert.equal(foundry.area, 'ravine')
  assert.equal(foundry.difficulty, 'hard')
  assert.equal(foundry.discovered, 4)
  assert.equal(foundry.blueprint, true)
  assert.equal(areaName(foundry), 'Die Alte Gießerei')
  const timberwatch = fresh('journey', 1, 7, 'normal', undefined, 'timberwatch')
  assert.equal(timberwatch.frontier, 5)
  assert.ok(timberwatch.camp)
  assert.equal(timberwatch.blueprint, undefined)
  const greatwood = fresh('journey', 1, 7, 'normal', undefined, 'greatwood')
  assert.equal(greatwood.branch, 'greatwood')
  assert.equal(greatwood.mode, 'journey')
  assert.equal(areaName(greatwood), 'Die Greatwood')

  const endless = fresh('endless', 1, 7, 'normal', undefined, 'greatwood')
  assert.equal(endless.branch, 'greatwood')
  assert.equal(endless.mode, 'endless')
  assert.equal(endless.world, 'greatwood')
  assert.equal(act(endless, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(buildingCap(endless, 1), rules.wave.forestRebalance.greatwood.slots)
  const endlessBefore = JSON.stringify(snapshotState(endless))
  assert.notEqual(act(endless, { kind: 'returnCamp' }), undefined)
  assert.equal(JSON.stringify(snapshotState(endless)), endlessBefore)
  endless.greatwood.phase = 'field'
  endless.wave = endless.greatwood.tuning.siegeWave - 1
  assert.equal(act(endless, { kind: 'start' }), undefined)
  const nexus = endless.units.find(u => u.structure === 'Nexus')
  assert.ok(nexus)
  endless.wave = waves(endless).length - 1
  endless.spawned = waveSize(endless)
  endless.greatwood.schedule = []
  endless.greatwood.waveEndsAt = endless.tick
  step(endless)
  assert.equal(endless.phase, 'play')
  assert.ok(endless.units.includes(nexus))
  assert.equal(endless.greatwood.secured, false)
  assert.equal(endless.wave, waves(endless).length)
  assert.equal(waveScale(endless).cycle, 1)
})

test('Journey starts at later branch worlds with predecessor worlds and a full Camp', () => {
  const rook = fresh('journey', 1, 7, 'normal', undefined, 'blind-end')
  assert.equal(rook.frontier, 10)
  assert.equal(rook.width, 11 * W)
  assert.equal(rook.blocks.length, 11)
  assert.equal(act(rook, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(rook, { kind: 'start' }), undefined)
  rook.units.find(u => u.arenaBoss).hp = 0
  step(rook)
  assert.ok(rook.gates)
  step(rook)
  assert.equal(rook.branch, 'greatwood')
  assert.equal(rook.depth, 5)
  assert.equal(rook.area, 'forest')
  assert.equal(rook.savedCamp.width, 11 * W)
  assert.equal(rook.savedCamp.frontier, 10)
  assert.equal(rook.savedCamp.depth, 5)
  assert.equal(rook.savedCamp.area, 'camp')
  assert.equal(rook.savedCamp.blocks.length, 11)
  assert.ok(rook.savedCamp.gates)

  for (const [id, completed] of [['greatwood', false], ['three-watches', true]]) {
    const g = fresh('journey', 1, 7, 'normal', undefined, id)
    assert.equal(g.branch, id)
    assert.equal(g.savedCamp.width, 11 * W)
    assert.equal(g.savedCamp.frontier, 10)
    assert.equal(g.savedCamp.depth, 5)
    assert.equal(g.savedCamp.area, 'camp')
    assert.equal(g.savedCamp.blocks.length, 11)
    assert.ok(g.savedCamp.gates)
    assert.equal(g.savedCamp.greatwood?.completed === true, completed)
    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    const restored = {}
    assert.equal(restoreState(restored, saved), true)
    assert.equal(restored.branch, id)
    const before = JSON.stringify(snapshotState(g))
    assert.notEqual(act(g, { kind: 'returnCamp' }), undefined)
    assert.equal(JSON.stringify(snapshotState(g)), before)
  }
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
  assert.deepEqual({ ...g, party: [] }, { ...fresh('journey', 1, seed), discovered: 1 })
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].i, END - 2)
})
test('a lone builder cannot clear the opener with the eight-tower starting budget', () => {
  const g = deployed(-1, 8, 6)
  for (const i of [0, W, 2 * W, 3 * W, 3, 3 - W, 3 - 2 * W, 3 - 3 * W].map(
    (offset) => START + 6 + offset,
  ))
    assert.equal(act(g, { kind: 'build', i }), undefined)
  assert.equal(g.gold, 0)
  run(g)
  assert.equal(g.phase, 'lost')
  assert.equal(g.hp, 0)
  assert.equal(g.towers.length, 8)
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

test('raiders walk past heroes and builders, biting once per pass in reach', () => {
  for (const type of [-1, 0]) {
    const g = deployed(type, 6, 6)
    start(g)
    g.spawned = waveSize(g)
    const h = g.party[0]
    const u = { id: 900, type: 'raider', i: START + 5, to: h.i, p: 0.5, hp: 1000, max: 1000, attack: 16 }
    g.units = [u]
    const hp = h.hp
    let last = hp, hits = 0
    for (let n = 0; n < 80; n++) {
      const before = u.p
      step(g)
      if (h.hp < last) {
        hits++
        last = h.hp
      }
      if (n === 0) assert.ok(u.p > before, 'the raider keeps moving while in reach')
    }
    assert.equal(hits, 1, 'only one bite during the pass')
    assert.ok(last < hp, 'the bite reduced health during the pass')
    assert.equal(u.struck, false, 'a later pass can bite again after leaving reach')
    assert.ok(u.i > START + 6, 'the raider walked past the defender')
  }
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
  assert.equal(g.units[0].type, currentWave(g).pattern[0])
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
})

test('countdowns always advance without deployed players or discovery', () => {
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
})

test('building slots split a configured party budget evenly across players', () => {
  const slots = rules.wave.buildingSlots
  const totalAt = (world) => {
    let cap = 0
    for (let i = 0; i < world; i++) cap += slots[Math.min(i, slots.length - 1)]
    return cap
  }
  const share = (total, players, player) => {
    const ids = [...players].sort((a, b) => a - b)
    const base = Math.floor(total / ids.length)
    const extra = total % ids.length
    return base + (ids.indexOf(player) < extra ? 1 : 0)
  }
  const g = fresh('forest', 1, 6)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(buildingCap(g, 1), totalAt(1))
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  for (const player of [1, 2]) assert.equal(buildingCap(g, player), share(totalAt(1), [1, 2], player))
  assert.equal(buildingCap(g, 1), buildingCap(g, 2))
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
  const shares = [1, 2, 3].map((player) => buildingCap(g, player))
  assert.equal(shares.reduce((sum, value) => sum + value, 0), totalAt(1))
  assert.ok(Math.max(...shares) - Math.min(...shares) <= 1)
  g.wave = rules.wave.forest.length
  assert.equal(buildingCap(g, 1), share(totalAt(2), [1, 2, 3], 1))
  const journey = fresh('journey', 1, 6)
  delete journey.act1Economy // Legacy cumulative Journey keeps personal shares
  assert.equal(act(journey, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(buildingCap(journey, 1), totalAt(1))
  journey.frontier = 3
  assert.equal(buildingCap(journey, 1), totalAt(3))
  journey.frontier = 7
  assert.equal(buildingCap(journey, 1), totalAt(7))
})

test('one builder can upgrade and sell a mixed selection from across the map', () => {
  const g = deployed(-1, 8, 6)
  g.gold = 1000
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(g, { kind: 'build', i: START + 6 }, 1), undefined)
  assert.equal(act(g, { kind: 'build', i: START + 6 + W }, 2), undefined)
  for (let n = 0; n < 180 && g.towers.length < 2; n++) step(g)
  assert.deepEqual(g.towers.map(t => t.owner), [1, 2])
  const far = START + 24
  Object.assign(g.party[0], { i: far, to: far, a: x(far, g.width), b: y(far, g.width) })
  const selection = () => g.towers.map(t => [t.i, t.type, t.level])
  const original = selection()
  const gold = g.gold
  assert.equal(act(g, { kind: 'upgrade', selection: original }, 1), undefined)
  assert.deepEqual(g.towers.map(t => [t.owner, t.level]), [[1, 1], [2, 1]])
  assert.equal(g.gold, gold - 2 * rules.towers[0].levels[1].cost)
  assert.equal(act(g, { kind: 'sell', selection: original }, 2), 'Selection changed')
  assert.equal(act(g, { kind: 'sell', selection: selection() }, 1), undefined)
  assert.equal(g.gold, 1000)
  assert.equal(builtBuilds(g, 1), 0)
  assert.equal(builtBuilds(g, 2), 0)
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

test('exploration buffs stack construction speed, basic attack cooldown and prospecting grants', () => {
  const g = heroWorld('forest', 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  g.exploration.found = [
    { site: 'test:1', treasure: 'clockwork' },
    { site: 'test:2', treasure: 'clockwork' },
    { site: 'test:3', treasure: 'quickdraw' },
    { site: 'test:4', treasure: 'quickdraw' },
    { site: 'test:5', treasure: 'prospector' },
    { site: 'test:6', treasure: 'prospector' },
  ]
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
  journey.exploration.found = [
    { site: 'test:5', treasure: 'prospector' },
    { site: 'test:6', treasure: 'prospector' },
  ]
  onward(journey)
  assert.equal(journey.gold, rules.wave.act1Gold[1] + 40)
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
  const g = deployAt(heroWorld('forest', 6), -1, 8)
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
  assert.equal(hero.inventory[0], 1)
  assert.equal(act(g, { kind: 'drop', slot: 0 }, 2), undefined)
  assert.deepEqual(hero.inventory, slots())
  assert.equal(g.groundItems.length, 1)
  assert.equal(act(g, { kind: 'pickup', id: g.groundItems[0].id }, 2), undefined)
  assert.equal(hero.inventory[0], 1)
  assert.equal(g.groundItems.length, 0)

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
