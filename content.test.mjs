import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import {
  rules, configure, range, waveSize, waves, waveComposition, waveSummary, heroStats, skill,
  expectedLevel, xpScale, partyHealthScale, waveScale,
} from './public/config.js'
import {
  fresh, step, preview, snapshotState, restoreState, START, W, x, y,
} from './public/game.js'
import { buildableAt, specialAt } from './public/world.js'
import { act, start, deployAt, heroWorld, slots } from './tests/helpers.mjs'

function deployed(type = -1, offset = 6, seed) {
  return deployAt(type === -1 ? fresh('forest', 1, seed) : heroWorld('forest', seed), type, offset)
}
function stand(g, i) {
  const h = g.party[0]
  Object.assign(h, {
    i, to: i, a: x(i, g.width), b: y(i, g.width), destination: null, target: null, moving: false, orders: [],
  })
  return i
}
function buildOn(g, i, type) {
  const width = g.width
  const stands = [...Array(width * 21).keys()]
    .filter((tile) => tile !== i && buildableAt(g, tile))
    .sort((a, b) =>
      Math.hypot(x(a, width) - x(i, width), y(a, width) - y(i, width)) -
      Math.hypot(x(b, width) - x(i, width), y(b, width) - y(i, width)))
  for (const standTile of stands) {
    if (Math.hypot(x(standTile, width) - x(i, width), y(standTile, width) - y(i, width)) > rules.wave.buildRange)
      break
    stand(g, standTile)
    if (typeof preview(g, i, type, g.party[0]) === 'string') continue
    assert.equal(act(g, { kind: 'build', i, type }), undefined)
    return true
  }
  return false
}

function unit(offset, type = 'raider') {
  return { i: START + offset, to: START + offset + 1, p: 0, type, hp: 100, max: 100 }
}
test('reject invalid stats, fields, references and overlapping tiles before installation', () => {
  for (const change of [
    (c) => c.wave.forest[1].pattern.push('missing'),
    (c) => (c.wave.forest = []),
    (c) => (c.wave.forest[1].minionScale = 0),
    (c) => (c.wave.styles = []),
    (c) => (c.wave.styles[0].health = 0),
    (c) => (c.wave.styles[0].duration = 0),
    (c) => (c.wave.styles[0].pure = 'yes'),
    (c) => (c.wave.styles[1].id = c.wave.styles[0].id),
    (c) => (c.loadouts.heroes[0].skills[0] = 'missing'),
    (c) => (c.towers[0].levels[1].delay = 0),
    (c) => (c.loadouts.heroes[0].damge = 42),
    (c) => (c.terrain[0].count = 0),
    (c) => (c.wave.enemies.raider.speed = -1),
    (c) => (c.wave.lane.guardMax = 0),
    (c) => (c.wave.enemies.raider.xp = -1),
    (c) => (c.wave.lane.goldBudget = 0),
    (c) => (c.wave.towerHealth = 0),
    (c) => (c.wave.breachTowerMultiplier = 0),
    (c) => (c.wave.heroDamageScale = 0),
    (c) => (c.wave.heroDamageScale = 1.5),
    (c) => (c.wave.buildingSlots = []),
    (c) => (c.wave.buildingSlots = c.wave.buildingSlots.slice(0, 9)),
    (c) => (c.wave.buildingSlots[0] = 0),
    (c) => (c.wave.buildingSlots[1] = -1),
    (c) => (c.wave.buildingSlots[1] = 1.5),
    (c) => (c.wave.lane.overGoldScale = 1),
    (c) => (c.wave.lane.minGoldScale = 0),
    (c) => (c.loadouts.heroes[0].growth.hp = -1),
    (c) => (c.loadouts.skills.eclipse.unlockLevel = 0),
    (c) => (c.loadouts.skills.eclipse.rankLevelStep = 0),
    (c) => (c.loadouts.leveling.levelsPerArea = 0),
    (c) => (c.loadouts.leveling.overLevelScale = 1),
    (c) => (c.loadouts.leveling.minXpScale = 0),
    (c) => (c.loadouts.leveling.benchXpShare = 1.5),
    (c) => (c.wave.difficulties.easy.health = 0),
    (c) => delete c.wave.difficulties.normal,
    (c) => (c.wave.difficulties.nightmare.attack = 0),
    (c) => (c.wave.areaHealth.forest = 0),
    (c) => (c.wave.areaHealth.lava = 1),
    (c) => (c.wave.partyHealth.heroes['4'] = 0),
    (c) => (c.wave.partyHealth.builder['0'] = 1),
    (c) => delete c.wave.partyHealth.heroes,
    (c) => (c.wave.partyHealth.wizards = { 3: 1 }),
    (c) => (c.wave.partyAreaHealth.builder.ravine = 0),
    (c) => (c.wave.partyAreaHealth.builder.lava = 1),
    (c) => (c.wave.partyAreaHealth.wizards = { forest: 1 }),
    (c) => (c.wave.partyWeights.human = 0),
    (c) => (c.wave.partyWeights.bot = 3),
    (c) => (c.wave.partyWeights.wizard = 1),
    (c) => delete c.wave.partyWeights.bot,
    (c) => (c.worlds[0].blueprint = 'yes'),
    (c) => (c.worlds[0].description = ''),
    (c) => (c.worlds[1].id = c.worlds[0].id),
    (c) => (c.worlds[0].name = 'Wrong title'),
    (c) => (c.worlds[0].progressionIndex = 99),
    (c) => (c.worlds[0].area = 'lava'),
    (c) => (c.worlds[0].journal = 0),
    (c) => (c.progression[0].day = 1),
    (c) => (c.progression[0].text = 'Story prose'),
    (c) => (c.progression[0].site = ''),
    (c) => (c.progression[0].hint = ''),
    (c) => (c.progression[4].site = 'Unused site'),
    (c) => (c.progression[4].reward = 'Unused reward'),
    (c) => delete c.progression[0].towers,
    (c) => (c.progression[3].towers = 2),
    (c) => (c.progression[0].characters = []),
  ]) {
    const candidate = structuredClone(rules)
    change(candidate)
    assert.throws(() => validate(candidate))
  }
})
test('new JSON entries drive the next wave, enemy stats, towers and starting resources', () => {
  const original = rules,
    c = structuredClone(original)
  c.wave.gold = 103
  c.wave.enemies.ghost = { ...c.wave.enemies.guard, hp: 123 }
  c.wave.forest[0].pattern = ['ghost']
  c.towers[3] = { ...c.towers[0], name: 'Echo' }
  validate(c)
  try {
    configure(c)
    const g = deployed()
    assert.equal(g.gold, 103)
    assert.equal(waveSize(g), c.wave.forest[0].repeats)
    assert.equal(act(g, { kind: 'build', i: START + 2, type: 3 }), undefined)
    start(g)
    step(g)
    assert.equal(g.units[0].max, Math.max(1, Math.round(123 * c.wave.areaHealth.forest * c.wave.difficulties.normal.health)))
  } finally {
    configure(original)
  }
})
test('seeded worlds keep stable wave decks with single-type variants and a next-wave summary', () => {
  const g = fresh('forest', 1, 42)
  const deck = waves(g)
  assert.equal(deck.length, rules.wave.forest.length)
  assert.deepEqual(waves(fresh('forest', 1, 42)), deck)
  assert.notDeepEqual(waves(fresh('forest', 1, 43)), deck)
  assert.deepEqual(new Set(deck.map(w => w.variant)), new Set(['mixed', 'line', 'swarm', 'heavy']))
  for (const wave of deck) {
    for (const id of wave.pattern) assert.ok(rules.wave.enemies[id])
    if (wave.variant === 'mixed') continue
    assert.equal(new Set(wave.pattern).size, 1)
    assert.deepEqual(waveComposition(wave), [{
      type: wave.pattern[0], name: rules.wave.enemies[wave.pattern[0]].name, count: wave.repeats,
    }])
  }
  assert.equal(waveSummary(deck[0]), 'Mixed · 8 Raider & 4 Runner & 4 Guard')
  assert.match(waveSummary(deck[1]), /^(Swarm|Column|Heavy) · \d+ (Raider|Runner|Guard)s?$/)
  assert.deepEqual(waveComposition({ pattern: ['raider', 'guard', 'raider'], repeats: 2 }), [
    { type: 'raider', count: 4, name: 'Raider' },
    { type: 'guard', count: 2, name: 'Guard' },
  ])
  const swarm = deck.find(w => w.variant === 'swarm')
  const heavy = deck.find(w => w.variant === 'heavy')
  assert.ok(swarm.minionScale < 1 && heavy.minionScale > 1)
  assert.ok(swarm.repeats > heavy.repeats, 'swarm sends many fragile units while heavy sends a few tough ones')
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest', 1, 99)
  assert.equal(restoreState(restored, saved), true)
  assert.deepEqual(waves(restored), deck)
  const nextWorld = fresh('journey', 1, 42)
  nextWorld.frontier = 2
  assert.notDeepEqual(waves(nextWorld), waves(fresh('journey', 1, 42)))
})
test('buildingSlots caps standing personal buildings and sales free a slot', () => {
  const original = rules,
    c = structuredClone(original)
  c.wave.buildingSlots = [1, ...Array(9).fill(0)]
  validate(c)
  try {
    configure(c)
    const g = deployed(-1, 8, 6)
    g.gold = 100
    const first = START + 6, second = START + 6 + W, third = START + 6 + 2 * W
    assert.equal(act(g, { kind: 'build', i: first }), undefined)
    assert.equal(act(g, { kind: 'build', i: second }), 'Building limit reached')
    assert.equal(act(g, { kind: 'build', i: second, queue: true }), 'Building limit reached')
    assert.equal(act(g, { kind: 'sell', i: first }), undefined)
    assert.equal(act(g, { kind: 'build', i: second }), undefined)
    assert.equal(act(g, { kind: 'build', i: third }), 'Building limit reached')
  } finally {
    configure(original)
  }
})
test('upgrade cost, caps and refund apply to the entire tower investment', () => {
  for (const [type, t] of rules.towers.entries()) {
    if (t.trade) continue
    const g = deployed()
    let i
    for (const tile of [...Array(W * 21).keys()])
      if ((specialAt(g, tile)?.range ?? 0) > 0 && buildOn(g, tile, type)) {
        i = tile
        break
      }
    assert.ok(i != null, 'generated highland tile is usable')
    assert.ok(act(g, { kind: 'build', i, type: 99 }))
    for (let n = 1; n < t.levels.length; n++) assert.equal(act(g, { kind: 'upgrade', i }), undefined)
    const spent = t.levels.reduce((sum, v) => sum + v.cost, 0)
    assert.equal(g.gold, 80 - spent)
    assert.equal(range(g.towers[0]), t.levels.at(-1).range + specialAt(g, i).range)
    const before = structuredClone(g)
    assert.ok(act(g, { kind: 'upgrade', i }))
    assert.deepEqual(g, before)
    act(g, { kind: 'sell', i })
    assert.equal(g.gold, 80)
    before.phase = 'play'
    act(before, { kind: 'sell', i })
    assert.equal(before.gold, 80 - spent + Math.floor(spent / 2))
  }
})
test('bog slows the crossing and Ember splash respects resistance', () => {
  const g = deployed()
  let bog
  for (const tile of [...Array(W * 21).keys()])
    if ((specialAt(g, tile)?.speed ?? 1) < 1 && buildOn(g, tile, 1)) {
      bog = tile
      break
    }
  assert.ok(bog != null, 'generated bog tile is usable')
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  g.party[0].active = false
  g.phase = 'play'
  g.tick = 1
  const at = (i, type, dx = 0) => ({
    i, to: i, p: 0, type, hp: 100, max: 100,
    a: x(i, g.width) + dx, b: y(i, g.width),
  })
  const far = [...Array(W * 21).keys()].find(
    (tile) => !(specialAt(g, tile)?.speed < 1) &&
      Math.hypot(x(tile) - x(bog), y(tile) - y(bog)) > 4,
  )
  g.units = [at(bog, 'guard'), at(bog, 'runner', 0.5), at(far, 'raider')]
  step(g)
  assert.deepEqual(
    g.units.map((u) => u.hp),
    [92, 94, 100],
  )
  assert.equal(g.units[0].p, 0.056 * specialAt(g, bog).speed)
  assert.equal(g.units[2].p, 0.075)
})
test('Singularity range, starting Prism, Hook pull and armor', () => {
  for (const type of [1, 2]) {
    const g = deployed(type)
    assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
    assert.deepEqual(g.party[0].inventory, type === 1 ? slots(2) : slots(3))
    start(g)
    g.units = [unit(6, 'guard'), unit(11)]
    if (type === 1) assert.ok(act(g, { kind: 'cast', i: START + 15 }))
    assert.equal(act(g, { kind: 'cast', i: START + 11 }), undefined)
    assert.deepEqual(
      g.units.map((u) => u.hp),
      type === 1 ? [100, 96] : [98, 98],
    )
    if (type === 1) {
      assert.equal(g.units[1].slow, 35)
      assert.equal(g.units[1].slowTicks, 40)
    } else {
      assert.ok(g.units[1].i < START + 11, 'Hook pulls the raider toward Bram')
      step(g)
      const bram = g.party[0]
      const damage = Math.max(1, Math.round(
        rules.wave.enemies.guard.attack * (100 - heroStats(bram).armor - rules.loadouts.items[3].armor) / 100 * rules.wave.heroDamageScale,
      ))
      assert.equal(bram.hp, heroStats(bram).hp - damage)
    }
  }
})
test('group upgrades skip maxed towers and group sales refund each investment', () => {
  const g = deployed()
  const selection = () => g.towers.map((t) => [t.i, t.type, t.level])
  act(g, { kind: 'build', i: START + 2 })
  act(g, { kind: 'build', i: START + 3, type: 1 })
  act(g, { kind: 'upgrade', i: START + 2 })
  assert.equal(act(g, { kind: 'upgrade', selection: selection() }), undefined)
  assert.deepEqual(
    g.towers.map((t) => t.level),
    [2, 1],
  )
  assert.equal(g.gold, 22)
  assert.equal(act(g, { kind: 'upgrade', selection: selection() }), undefined)
  assert.equal(g.gold, 6)
  assert.equal(act(g, { kind: 'sell', selection: selection() }), undefined)
  const expected = deployed(undefined, 6, g.seed)
  expected.towerSerial = g.towerSerial
  assert.deepEqual(g, expected)
})

test('catalog growth and skill ranks drive leveled stats and damage', () => {
  const original = rules,
    c = structuredClone(original)
  c.loadouts.heroes[0].growth.hp = 20
  c.loadouts.skills.pin.growth.attack = 10
  c.loadouts.leveling.levelsPerArea = 2
  c.loadouts.leveling.overLevelScale = 0.5
  c.loadouts.leveling.minXpScale = 0.1
  validate(c)
  try {
    configure(c)
    const g = heroWorld('ravine')
    assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
    const h = g.party[0]
    Object.assign(h, { level: 2, points: 4, hp: heroStats(h).hp })
    assert.equal(heroStats(h).hp, c.loadouts.heroes[0].hp + 20)
    assert.equal(expectedLevel(g), 2)
    assert.equal(xpScale(g, h), 0.5)
    for (let n = 0; n < 4; n++) assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
    assert.equal(skill(h, 0).attack, c.loadouts.skills.pin.attack + 30)
  } finally {
    configure(original)
  }
})

test('catalog replay sanitizes checkpoint towers and inventories', () => {
  const original = rules
  const g = fresh('journey', 1, 33)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  g.party[0].inventory = slots(1)
  g.heroProgress = { 0: { level: 1, xp: 0, points: 1, learned: {}, inventory: slots(1, 5) } }
  g.towers.push({
    i: START + 14 - W, type: 1, level: 0, spent: 16, owner: 1, epoch: 0, ready: 0,
    hp: 100, building: 0, rangeBonus: 0,
  })
  g.wave = rules.wave.forest.length - 1
  g.phase = 'play'
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.frontier, 2)
  g.phase = 'play'
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  const c = structuredClone(rules)
  c.towers = [c.towers[0]]
  c.loadouts.items = [c.loadouts.items[0]]
  for (const hero of c.loadouts.heroes) delete hero.startingItems
  for (const [id, treasure] of Object.entries(c.exploration.treasures))
    if (treasure.kind === 'item' && !c.loadouts.items[treasure.item]) delete c.exploration.treasures[id]
  validate(c)
  try {
    configure(c)
    assert.equal(act(g, { kind: 'reset' }), undefined)
    assert.equal(g.phase, 'plan')
    assert.equal(g.towers.length, 0)
    assert.equal(g.party.length, 1)
    assert.deepEqual(g.party[0].inventory, slots())
    assert.deepEqual(g.heroProgress[0].inventory, slots())
  } finally {
    configure(original)
  }
})

test('difficulty survives snapshots and old saves default to normal', () => {
  const easy = fresh('forest', 1, 6, 'easy')
  assert.equal(easy.difficulty, 'easy')
  const snapshot = JSON.parse(JSON.stringify(snapshotState(easy)))
  const restored = fresh('forest', 1, 6)
  assert.equal(restoreState(restored, snapshot), true)
  assert.equal(restored.difficulty, 'easy')
  const legacy = JSON.parse(JSON.stringify(snapshotState(fresh('forest', 1, 6))))
  delete legacy.game.difficulty
  const migrated = fresh('forest', 1, 6)
  assert.equal(restoreState(migrated, legacy), true)
  assert.equal(migrated.difficulty, 'normal')
  assert.equal(fresh('forest', 1, 6, 'hard').difficulty, 'hard')
})

test('old standalone mode saves restore as Endless on their chosen world', () => {
  for (const area of ['ravine', 'forest', 'ruins']) {
    const legacy = JSON.parse(JSON.stringify(snapshotState(fresh('endless', 1, 11, 'normal', area))))
    legacy.game.mode = area
    legacy.game.area = area
    delete legacy.game.world
    delete legacy.game.routeVersion
    const restored = fresh('endless', 1, 7, 'normal', 'forest')
    assert.equal(restoreState(restored, legacy), true)
    assert.equal(restored.mode, 'endless')
    assert.equal(restored.area, area)
  }
  const broken = JSON.parse(JSON.stringify(snapshotState(fresh('endless', 1, 11, 'normal', 'forest'))))
  broken.game.area = 'camp'
  const target = fresh('endless', 1, 7, 'normal', 'forest')
  const before = structuredClone(target)
  assert.equal(restoreState(target, broken), false)
  assert.deepEqual(target, before)
})

test('party health scales builder-only and hero parties by size and area', () => {
  const forest = fresh('forest', 1, 6)
  assert.equal(partyHealthScale(forest), 1)
  for (let seat = 1; seat <= 3; seat++)
    assert.equal(act(forest, { kind: 'deploy', type: -1 }, seat), undefined)
  assert.equal(partyHealthScale(forest), rules.wave.partyHealth.builder['3'])
  assert.ok(Math.abs(waveScale(forest).healthScale -
    rules.wave.difficulties.normal.health * rules.wave.areaHealth.forest * rules.wave.partyHealth.builder['3']) < 1e-9)
  assert.equal(act(forest, { kind: 'deploy', type: -1 }, 4), undefined)
  assert.equal(partyHealthScale(forest), rules.wave.partyHealth.builder['4'])
  const ravine = fresh('ravine', 1, 6)
  for (let seat = 1; seat <= 3; seat++)
    assert.equal(act(ravine, { kind: 'deploy', type: -1 }, seat), undefined)
  assert.ok(Math.abs(partyHealthScale(ravine) -
    rules.wave.partyHealth.builder['3'] * rules.wave.partyAreaHealth.builder.ravine) < 1e-9)
  const heroes = fresh('ruins', 1, 6)
  assert.equal(act(heroes, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(heroes, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(heroes, { kind: 'deploy', type: 1 }, 3), undefined)
  assert.equal(act(heroes, { kind: 'deploy', type: 2 }, 4), undefined)
  assert.equal(partyHealthScale(heroes), rules.wave.partyHealth.heroes['4'])
  assert.equal(act(heroes, { kind: 'deploy', type: -1 }, 5), undefined)
  assert.equal(partyHealthScale(heroes), rules.wave.partyHealth.heroes['5'])
})

test('dynamic scaling weights human and AI seats and locks once per world', () => {
  const g = fresh('forest', 1, 6)
  for (let seat = 1; seat <= 4; seat++)
    assert.equal(act(g, { kind: 'deploy', type: -1 }, seat), undefined)
  g.seats = { humans: [1, 2, 3], bots: [4] }
  const builder = rules.wave.partyHealth.builder
  const weights = rules.wave.partyWeights
  assert.ok(Math.abs(partyHealthScale(g) -
    (builder['3'] + (builder['4'] - builder['3']) * (3 * weights.human + weights.bot - 3))) < 1e-9)
  g.seats = { humans: [1, 2], bots: [3, 4] }
  assert.equal(partyHealthScale(g), builder['3'])
  g.seats = { humans: [1, 2], bots: [] }
  assert.equal(partyHealthScale(g), 1, 'offline or unrostered seats do not count')
  g.seats = { humans: [1, 2, 3, 4], bots: [] }
  const before = partyHealthScale(g)
  assert.equal(before, builder['4'])
  act(g, { kind: 'start' })
  assert.equal(partyHealthScale(g), before, 'the world keeps its locked scaling')
  g.seats = { humans: [1], bots: [] }
  assert.equal(partyHealthScale(g), before)
  g.phase = 'plan'
  g.wave = 1
  assert.equal(act(g, { kind: 'start' }), undefined)
  assert.equal(partyHealthScale(g), before, 'starting wave two must not relock the roster')
  g.wave = 4
  assert.equal(partyHealthScale(g), 1, 'the next endless world reads the current roster')
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest', 1, 6)
  assert.equal(restoreState(restored, snapshot), true)
  assert.equal(restored.worldScaling.world, 1)
  assert.equal(restored.seats.humans.length, 1)
})

test('only heroes manage inventory and carried items work during combat', () => {
  const builder = fresh('forest', 1, 6)
  assert.equal(act(builder, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(builder, { kind: 'drop', slot: 0 }), 'Heroes only')
  assert.equal(act(builder, { kind: 'useItem', slot: 0 }), 'Heroes only')
  const hero = heroWorld('forest', 6)
  assert.equal(act(hero, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(act(hero, { kind: 'useItem', slot: 0 }), 'Item is passive')
  start(hero)
  assert.equal(act(hero, { kind: 'drop', slot: 0 }), undefined)
  assert.deepEqual(hero.party[0].inventory, slots())
  assert.equal(hero.groundItems.length, 1)
  assert.deepEqual(
    { item: hero.groundItems[0].item, source: hero.groundItems[0].source },
    { item: 1, source: 1 },
  )
})

test('stale, duplicate and unaffordable group actions leave the whole maze unchanged', () => {
  const g = deployed()
  act(g, { kind: 'build', i: START + 2 })
  act(g, { kind: 'build', i: START + 3 })
  g.gold = 10
  const before = structuredClone(g)
  const first = [START + 2, 0, 0]
  for (const second of [first, [2, 0, 0], [START + 3, 0, 1], [START + 3, 1, 0], null]) {
    assert.ok(act(g, { kind: 'sell', selection: [first, second] }))
  }
  assert.equal(act(g, { kind: 'upgrade', selection: [first, [START + 3, 0, 0]] }), 'Need more gold')
  assert.deepEqual(g, before)
})
