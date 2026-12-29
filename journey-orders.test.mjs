import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, END, W, x, depart, snapshotState, restoreState, sectorEnd, builtBuilds } from './public/game.js'
import { plannedBuilds, ghostBlocked } from './public/actions.js'
import { buildingCap, onward, retreat } from './public/state.js'
import { rules, waveSize, heroStats, configure } from './public/config.js'
import { treeAt, y } from './public/world.js'
import { validate } from './catalog.mjs'
import { start, heroWorld, act as play } from './tests/helpers.mjs'
import { discover, tile, move, walkTo, forestSave } from './tests/journey.mjs'

test('deployment reserves heroes during cooldown and leaves other players in control', () => {
  const g = heroWorld('forest')
  const pick = (player, type) => play(g, { kind: 'deploy', type }, player)
  assert.equal(pick(1, 0), undefined)
  assert.ok(pick(2, 0))
  assert.equal(pick(2, 1), undefined)
  assert.ok(play(g, { kind: 'build', i: START + 26 }))
  assert.equal(g.phase, 'plan')
  assert.ok(g.countdown > 0)
  start(g)
  assert.equal(g.phase, 'play')
  const [a, b] = g.party
  assert.equal(pick(1, 2), undefined)
  assert.equal(a.type, 2)
  assert.equal(a.hp, 0)
  assert.equal(a.respawn, rules.wave.respawn)
  assert.equal(pick(3, 0), undefined)
  assert.ok(pick(1, 1))
  assert.equal(pick(1, -1), undefined)
  assert.ok(pick(3, 0))
  assert.ok(play(g, { kind: 'move', i: START + 20 }))
  assert.equal(play(g, { kind: 'move', i: START + 20 }, 2), undefined)
  step(g)
  assert.equal(a.respawn, rules.wave.respawn - 1)
  assert.ok(b.a < 29)
  for (let i = 1; i < rules.wave.respawn; i++) step(g)
  assert.equal(a.hp, rules.loadouts.builder.hp)
  assert.equal(a.type, -1)
  assert.ok(play(g, { kind: 'cast', i: a.i }))
})

test('slots count standing towers through sales, role changes and wave boundaries', () => {
  const ravine = fresh('ravine')
  assert.equal(play(ravine, { kind: 'deploy', type: -1 }), undefined)
  assert.match(play(ravine, { kind: 'build', i: START + 26 }), /Ravine floor.*raised banks/)

  const g = heroWorld('forest', 6)
  g.gold = 100
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  const site = START + 10
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
  assert.equal(play(g, { kind: 'sell', i: site }), undefined)
  assert.equal(builtBuilds(g, 1), 0)
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
  start(g)
  assert.equal(play(g, { kind: 'sell', i: site }), undefined)
  assert.equal(builtBuilds(g, 1), 0)
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
  play(g, { kind: 'redeploy' })
  play(g, { kind: 'deploy', type: 0 })
  play(g, { kind: 'deploy', type: -1 })
  for (let j = 0; j < rules.wave.respawn; j++) step(g)
  g.units = []
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.wave, 1)
  assert.equal(builtBuilds(g, 1), 1)
})

test('built counter totals personal buildings across waves and sales', () => {
  const g = fresh('forest', 1, 6)
  g.gold = 100
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  const first = START + 10, second = START + 12
  assert.equal(play(g, { kind: 'build', i: first }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, queue: true }), undefined)
  for (let n = 0; n < 5 && g.towers.length < 2; n++) step(g)
  assert.equal(g.towers.length, 2)
  assert.equal(builtBuilds(g, 1), 2)

  assert.equal(play(g, { kind: 'sell', i: first }), undefined)
  assert.equal(builtBuilds(g, 1), 1)

  start(g)
  g.units = []
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.wave, 1)
  assert.equal(builtBuilds(g, 1), 1)
  assert.equal(play(g, { kind: 'build', i: first }), undefined)
  assert.equal(builtBuilds(g, 1), 2)
})

test('unused Journey building slots carry over to the next frontier', () => {
  const original = rules,
    c = structuredClone(original)
  c.wave.buildingSlots = [2, 2, ...Array(8).fill(0)]
  validate(c)
  try {
    configure(c)
    const g = fresh('journey', 1, 1)
    delete g.act1Economy // Legacy cumulative-slot Journey
    assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
    discover(g)
    walkTo(g, tile(g, 1, START + 14 + W))
    assert.equal(buildingCap(g), 2)
    assert.equal(play(g, { kind: 'build', i: tile(g, 1, START + 14) }), undefined)
    assert.equal(builtBuilds(g, 1), 1)

    onward(g)
    discover(g)
    assert.equal(g.frontier, 2)
    assert.equal(buildingCap(g), 4)
    walkTo(g, tile(g, 2, START + 8))
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6 + W) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6 + 2 * W) }), undefined)
    assert.equal(builtBuilds(g, 1), 4)
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6 + 3 * W) }), 'Building limit reached')
  } finally {
    configure(original)
  }
})

test('slot ownership survives departures, sales and snapshot restores', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy', type: -1 })
  const pad = START + 22 + 2 * W
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
  depart(g, 1)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  saved.game.placements = { 1: 4 }
  const restored = fresh('forest')
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.placements, undefined)
  assert.equal(play(restored, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(builtBuilds(restored, 1), 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)

  start(g)
  assert.equal(play(g, { kind: 'sell', i: pad }), undefined)
  assert.equal(g.towers.length, 0)
  assert.equal(builtBuilds(g, 1), 0)
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  assert.equal(builtBuilds(g, 1), 1)
})

test('idle characters retreat to the nearest spawn point and clear orders', () => {
  const g = heroWorld('forest')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  const at = START + 5
  Object.assign(h, {
    i: at, to: at, a: x(at, g.width), b: y(at, g.width), hp: 10, respawn: 50,
    destination: [x(START + 8, g.width), y(START + 8, g.width)], target: 7,
    orders: [{ kind: 'move', i: START + 8 }], stun: 4, slow: 30, slowTicks: 20,
    vuln: 10, vulnTicks: 20, shield: 20, shieldTicks: 30,
  })
  assert.equal(retreat(g, 1), true)
  assert.ok(Math.hypot(x(h.i, g.width) - x(END, g.width), y(h.i, g.width) - y(END, g.width)) <= 3)
  assert.equal(h.hp, heroStats(h).hp)
  assert.equal(h.respawn, 0)
  assert.equal(h.destination, null)
  assert.equal(h.target, null)
  assert.deepEqual(h.orders, [])
  assert.equal(h.stun, 0)
  assert.equal(h.slowTicks, 0)
  assert.equal(h.vulnTicks, 0)
  assert.equal(h.shieldTicks, 0)
})

test('an idle character in an older Journey sector retreats to that sector keep', () => {
  const g = forestSave(6)
  onward(g)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const h = g.party[0]
  const at = tile(g, 1, START + 28)
  Object.assign(h, { i: at, to: at, a: x(at, g.width), b: y(at, g.width), destination: null })
  assert.equal(retreat(g, 1), true)
  assert.equal(h.i, sectorEnd(g, 1) - 2)
  assert.notEqual(h.i, sectorEnd(g) - 2)
})

test('planning sales refund gold and free the owner slot after disconnect', () => {
  const g = fresh('ruins')
  for (const player of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, player), undefined)
  const pad = START + 22 + 2 * W
  assert.equal(play(g, { kind: 'build', i: pad }, 1), undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), 'Redeploy first')
  const gold = g.gold
  depart(g, 1)
  assert.equal(play(g, { kind: 'sell', i: pad }, 2), undefined)
  assert.equal(g.gold, gold + rules.towers[0].levels[0].cost)
  assert.equal(builtBuilds(g, 1), 0)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(builtBuilds(g, 1), 0)
})

test('ruins allow only marked pads and nearby repairs', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy', type: -1 })
  const tower = g.allies[0]
  tower.hp -= 50
  assert.ok(play(g, { kind: 'repair', id: tower.id }))
  move(g, START + 22)
  assert.ok(play(g, { kind: 'build', i: START + 22 + W }))
  assert.equal(play(g, { kind: 'build', i: START + 22 + 2 * W }), undefined)
  assert.equal(play(g, { kind: 'repair', id: tower.id }), undefined)
  assert.equal(tower.hp, tower.max - 15)
  assert.equal(g.gold, rules.wave.gold - 15)
  assert.equal(builtBuilds(g, 1), 1)
})

test('builders stop within seven tiles, then follow mixed orders without waiting for construction', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: -1 })
  const [h] = g.party
  const site = START + 10
  const second = site + 1
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  assert.equal(play(g, { kind: 'move', i: START + 16, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, type: 1, queue: true }), undefined)
  assert.equal(play(g, { kind: 'move', i: START + 21, queue: true }), undefined)
  assert.equal(g.gold, rules.wave.gold)
  assert.equal(builtBuilds(g, 1), 0)
  for (let n = 0; n < 100 && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0].i, site)
  assert.ok(h.a <= 17 && h.a > 16.7)
  for (let n = 0; n < 20 && g.towers.length < 2; n++) step(g)
  assert.equal(h.a, 16)
  assert.equal(g.towers[1].type, 1)
  assert.ok(g.towers[0].building)
  assert.equal(builtBuilds(g, 1), 2)
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(h.i, START + 21)
  assert.equal(h.orders.length, 0)
})

test('shift-queued buildings wait as shared ghosts until gold is available', () => {
  const g = fresh('forest')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  g.gold = 10
  const first = START + 10, second = START + 12
  assert.equal(play(g, { kind: 'build', i: first, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, type: 1, queue: true }), undefined)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, 10)
  let plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.equal(ghostBlocked(g, plans.find(o => o.i === first).order), false)
  assert.equal(ghostBlocked(g, plans.find(o => o.i === second).order), true)
  step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, first)
  assert.equal(g.gold, 0)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 1)
  assert.equal(plans[0].i, second)
  assert.ok(ghostBlocked(g, plans[0].order))
  for (let n = 0; n < 5; n++) step(g)
  assert.equal(g.towers.length, 1)
  g.gold = rules.towers[1].levels[0].cost
  assert.equal(ghostBlocked(g, plans[0].order), false)
  step(g)
  assert.equal(g.towers.length, 2)
  assert.equal(g.towers[1].i, second)
  assert.equal(g.towers[1].type, 1)
  assert.equal(g.gold, 0)
  assert.equal(plannedBuilds(g).length, 0)
})

test('red planned buildings wait for enemies and characters to clear the site', () => {
  const g = fresh('forest', 1, 6)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  const site = START + 10
  const enemy = { id: -901, type: 'raider', i: site, to: site, p: 0, hp: 100, max: 100, pause: 1000 }
  g.units.push(enemy)
  assert.equal(play(g, { kind: 'build', i: site, queue: true }), undefined)
  assert.ok(ghostBlocked(g, plannedBuilds(g)[0].order))
  for (let n = 0; n < 4; n++) step(g)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, rules.wave.gold)
  enemy.i = enemy.to = site + 1
  assert.equal(ghostBlocked(g, plannedBuilds(g)[0].order), false)
  step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, site)

  const h = fresh('forest', 1, 6)
  for (const player of [1, 2]) assert.equal(play(h, { kind: 'deploy', type: -1 }, player), undefined)
  move(h, START + 8)
  const [first, other] = h.party
  Object.assign(other, {
    i: site, to: site, a: x(site, h.width), b: y(site, h.width),
    destination: null, target: null, moving: false, orders: [],
  })
  assert.equal(play(h, { kind: 'build', i: site, queue: true }, 1), undefined)
  assert.ok(ghostBlocked(h, plannedBuilds(h)[0].order))
  for (let n = 0; n < 4; n++) step(h)
  assert.equal(h.towers.length, 0)
  Object.assign(other, {
    i: site + 1, to: site + 1, a: x(site + 1, h.width), b: y(site + 1, h.width),
  })
  step(h)
  assert.equal(h.towers.length, 1)
  assert.equal(h.towers[0].i, site)
  assert.equal(h.party.find(p => p.player === 1), first)
})

test('planned ghost tiles block every players building plans and new commands clear the queue', () => {
  const g = fresh('forest')
  for (const player of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, player), undefined)
  move(g, START + 8)
  g.gold = 0
  const first = START + 10, second = START + 12, third = START + 14
  assert.equal(play(g, { kind: 'build', i: first, queue: true }, 1), undefined)
  assert.equal(play(g, { kind: 'build', i: first, queue: true }, 2), 'Occupied tile')
  assert.equal(play(g, { kind: 'build', i: first }, 2), 'Occupied tile')
  assert.equal(play(g, { kind: 'build', i: second, queue: true }, 2), undefined)
  let plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.deepEqual(new Set(plans.map(o => o.player)), new Set([1, 2]))
  assert.ok(plans.every(o => ghostBlocked(g, o.order)))
  assert.equal(play(g, { kind: 'move', i: START + 20 }, 2), undefined)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 1)
  assert.equal(plans[0].player, 1)
  g.gold = 100
  assert.equal(play(g, { kind: 'build', i: third, queue: true }, 1), undefined)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.ok(plans.some(o => o.i === third && !ghostBlocked(g, o.order)))
  assert.equal(play(g, { kind: 'move', i: START + 24 }, 1), undefined)
  assert.equal(plannedBuilds(g).length, 0)
  for (let n = 0; n < 10; n++) step(g)
  assert.equal(g.towers.length, 0)
})

test('a ghost on the builders own tile makes the builder step aside before building', () => {
  const g = fresh('forest')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 10)
  const site = START + 10
  assert.equal(play(g, { kind: 'build', i: site, queue: true }), undefined)
  assert.equal(g.towers.length, 0)
  assert.ok(ghostBlocked(g, plannedBuilds(g)[0].order))
  for (let n = 0; n < 80 && !g.towers.length; n++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, site)
  assert.notEqual(g.party[0].i, site)
  assert.equal(plannedBuilds(g).length, 0)
})

test('two builders racing for one site pay once and the other continues walking', () => {
  const g = fresh('forest')
  for (const player of [1, 2]) {
    play(g, { kind: 'deploy', type: -1 }, player)
    play(g, { kind: 'build', i: START + 12 }, player)
    play(g, { kind: 'move', i: START + 22, queue: true }, player)
  }
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.gold, rules.wave.gold - g.towers[0].spent)
  assert.equal(g.party.find(h => builtBuilds(g, h.player) === 0).reason, 'Occupied tile')
  assert.ok(g.party.every(h => h.i === START + 22))
})

test('a builder survives one pass from a group but later raiders kill and cancel work', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: -1 })
  start(g)
  g.spawned = waveSize(g)
  const [h] = g.party
  for (let n = 0; n < 4; n++)
    g.units.push({ id: -1 - n, type: 'guard', i: h.i, to: h.i, p: 0, hp: 42, pause: 100 })
  for (let n = 0; n < 40; n++) step(g)
  assert.ok(h.hp > 0 && h.hp < rules.loadouts.builder.hp)
  play(g, { kind: 'build', i: START + 5 })
  const damage = Math.max(1, Math.round(
    rules.wave.enemies.guard.attack * (100 - heroStats(h).armor) / 100 * rules.wave.heroDamageScale,
  ))
  for (let n = 0; n < Math.ceil(h.hp / damage); n++)
    g.units.push({ id: -100 - n, type: 'guard', i: h.i, to: h.i, p: 0, hp: 42, pause: 100 })
  step(g)
  assert.ok(h.respawn)
  assert.equal(h.orders.length, 0)
})

test('right-click approaches forest and map edges while preserving precise open coordinates', () => {
  const g = heroWorld('forest', 7)
  play(g, { kind: 'deploy', type: 0 })
  const [h] = g.party
  function approach(i, a, b) {
    assert.equal(play(g, { kind: 'move', nearest: true, i, a, b }), undefined)
    for (let n = 0; n < 180 && h.destination; n++) step(g)
    assert.equal(h.destination, null)
  }
  approach(null, 33, 10.1)
  assert.ok(h.a > 30 && h.a < 30.5)
  assert.equal(h.b, 10.1)
  const blocked = [...Array(W * 21).keys()].find((i) => treeAt(g, i))
  assert.ok(blocked != null, 'forest has generated trees')
  approach(blocked, blocked % W, Math.floor(blocked / W))
  assert.ok(!treeAt(g, h.i))
  approach(START + 27, 27.1, 10.25)
  assert.deepEqual([h.a, h.b], [27.1, 10.25])
  assert.ok(play(g, { kind: 'move', nearest: true, i: null, a: null, b: 10 }))
})

test('queued right-click approaches a new tower instead of skipping the walk', () => {
  const g = fresh('forest')
  for (const seat of [1, 2]) play(g, { kind: 'deploy', type: -1 }, seat)
  const i = START + 24
  play(g, { kind: 'move', i: START + 26 })
  assert.equal(play(g, { kind: 'move', i, nearest: true, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i }, 2), undefined)
  for (let n = 0; n < 50; n++) step(g)
  const [h] = g.party
  assert.equal(h.i, i + 1)
  assert.equal(h.a, 24.625, 'torso stops flush with the blocked tile')
  assert.equal(h.skipped, undefined)
})

test('hero queues a cast from a future position, attacks until the kill and resumes walking', () => {
  const g = heroWorld('forest')
  play(g, { kind: 'deploy', type: 1 })
  start(g)
  const [h] = g.party
  assert.equal(play(g, { kind: 'learn', slot: 0 }), undefined)
  const queue = command => assert.equal(play(g, { ...command, queue: true }), undefined)
  const i = START + 17
  g.units.push({ id: -1, type: 'raider', hp: 3, max: 3, i, to: i, p: 0, pause: 200 })
  queue({ kind: 'move', i: START + 20 })
  queue({ kind: 'cast', i: START + 14, slot: 0 })
  queue({ kind: 'attack', id: -1 })
  queue({ kind: 'move', i: START + 22 })
  assert.equal(h.cool[0], 0)
  for (let n = 0; n < 35; n++) step(g)
  assert.ok(h.cool[0] > 0)
  assert.equal(h.target, -1)
  assert.equal(h.a, 20)
  for (let n = 0; n < 90 && (h.destination || h.target != null || h.orders.length); n++) step(g)
  assert.equal(h.target, null)
  assert.equal(h.a, 22)
  assert.equal(h.orders.length, 0)
})

test('queued hero skips a vanished target and invalid cast without losing later orders', () => {
  const g = heroWorld('forest')
  play(g, { kind: 'deploy', type: 0 })
  start(g)
  step(g)
  assert.equal(play(g, { kind: 'learn', slot: 1 }), undefined)
  const tree = [...Array(W * 21).keys()].find(i => treeAt(g, i))
  play(g, { kind: 'move', i: START + 26 })
  play(g, { kind: 'attack', id: g.units[0].id, queue: true })
  play(g, { kind: 'cast', slot: 1, i: tree, queue: true })
  play(g, { kind: 'move', i: START + 24, queue: true })
  g.units = []
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(g.party[0].skipped, 2)
  assert.equal(g.party[0].a, 24)
  assert.equal(g.party[0].cool[1], 0)
})

test('planning role switches take effect immediately without a respawn wait', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), 'Redeploy first')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  assert.equal(g.party[0].hp, rules.loadouts.builder.hp)
  assert.equal(play(g, { kind: 'build', i: START + 22 + 2 * W }), undefined)
  assert.equal(g.towers.length, 1)

  const f = heroWorld('forest')
  play(f, { kind: 'deploy', type: 0 }, 1)
  const a = f.party[0]
  assert.equal(play(f, { kind: 'redeploy' }), undefined)
  assert.ok(a.respawn < 0)
  for (let n = 0; n < rules.wave.respawn; n++) step(f)
  assert.ok(a.respawn < 0)
  assert.equal(a.hp, 0)
  assert.equal(play(f, { kind: 'deploy', type: 1 }), undefined)
  assert.equal(a.respawn, 0)
  assert.equal(a.type, 1)
  assert.equal(a.hp, rules.loadouts.heroes[1].hp)
})

test('combat respawn countdown starts only after selecting a new role', () => {
  const g = heroWorld('forest')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  start(g)
  const h = g.party[0]
  assert.equal(play(g, { kind: 'move', i: START + 20 }), undefined)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), 'Redeploy first')
  assert.ok(h.hp > 0)
  assert.equal(h.respawn, 0)
  assert.equal(play(g, { kind: 'deploy', type: 1 }), undefined)
  assert.equal(h.type, 1)
  assert.equal(h.hp, 0)
  assert.equal(h.respawn, rules.wave.respawn)
  assert.equal(h.destination, null)
  step(g)
  assert.equal(h.respawn, rules.wave.respawn - 1)
  for (let n = 1; n < rules.wave.respawn; n++) step(g)
  assert.equal(h.respawn, 0)
  assert.equal(h.hp, rules.loadouts.heroes[1].hp)
})
