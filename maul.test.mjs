import { orderQueue, marchGoal } from './public/command-groups.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { storeGroup, resolveGroup } from './public/groups.js'
import { createSelection, SELECTION } from './public/selection.js'
import { ensureBattleStats } from './public/battle-stats.js'
import { damage } from './public/combat.js'
import { configure, rules } from './public/config.js'
import { readCatalog, validate } from './catalog.mjs'
import {
  fresh, act as rawAct, step, snapshotState, restoreState, depart, maulObservation, maulOrderCatalog,
  maulSlotsAt, maulPreviewBuild, maulCaptainPlan,
} from './public/game.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { maulSeatSide } from './public/maul.js'
import { sectorStart, sectorEnd, x, y, MAUL_WIDTH as W, H, maulOffset } from './public/world.js'

configure(readCatalog())

import { station } from './public/units.js'
import { defenseObjective, planDefenseRoutes } from './public/defense-routes.js'
import { walk } from './public/sim.js'
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
const T = (col, row = 10) => row * W + col

function finishOrder(g, side = 0) {
  const builder = g.party.find(h => h.side === side)
  for (let i = 0; i < 1000 && orderQueue(g, builder).length; i++) walk(g, g.maul)
  assert.equal(orderQueue(g, builder).length, 0)
}

function freshDuel(overrides = {}, seed = 42, difficulty = 'normal') {
  return fresh('maul', 1, seed, difficulty, undefined, undefined,
    { captain: false, ...overrides })
}

function advanceTo(g, tick) {
  let guard = 0
  while (g.tick < tick && !g.maul.result && guard++ < 50000) step(g)
  return g
}

test('whole-map building: separate routes in one world; build, upgrade, route preview and blocked entrance', () => {
  const g = freshDuel()
  assert.equal('rival' in g.maul, false)
  assert.equal(g.mode, 'maul')
  assert.equal(g.area, 'maul')
  assert.equal(g.maul.sides[0].next[g.maul.sides[1].entrance], -1)
  assert.equal(g.maul.sides[1].next[sectorEnd(g)], -1)
  assert.equal(act(g, { kind: 'build', i: T(40), type: 0 }), 'No construction here')
  assert.ok(act(g, { kind: 'move', i: T(40) }))
  const h = g.party[0], from = h.a
  assert.equal(act(g, { kind: 'move', i: T(18) }), undefined)
  assert.equal(h.a, from)
  step(g)
  assert.ok(h.a < from && h.a > 18)
  act(g, { kind: 'stop' })
  assert.equal(g.width, W)
  assert.equal(g.maul.sides[0].next.length, W * H)
  assert.equal(maulSeatSide(g, 1), 0)
  assert.equal(maulSeatSide(g, 2), 1)
  assert.deepEqual(g.party.map(p => [p.player, p.type]), [[1, -1], [2, -1]])
  assert.equal(g.maul.sides[0].gold, rules.wave.maul.openingGold)
  assert.equal(g.maul.sides[1].gold, rules.wave.maul.openingGold)
  assert.equal(g.maul.sides[0].hp, rules.wave.maul.lives)
  assert.equal(g.maul.sides[1].hp, rules.wave.maul.lives)
  assert.deepEqual(g.maul.sides[0].seats, [1])
  assert.deepEqual(g.maul.sides[1].seats, [2])
  assert.deepEqual(maulOrderCatalog(g).filter(o => o.tier === 0).map(o => o.orderId),
    ['patrol', 'skitters', 'runners', 'guard', 'ox'])

  // A placement on the lane is previewed with the resulting route and start tick.
  const preview = maulPreviewBuild(g, 0, 1, T(15), 0)
  assert.equal(preview.error, null)
  assert.ok(preview.route.length > 30, 'the wall forces a detour')
  assert.ok(preview.startsFiringTick > g.tick + preview.buildTicks)
  assert.equal(act(g, { kind: 'build', i: T(15), type: 0 }), undefined)
  assert.equal(g.towers.length, 0)
  for (let tick = 0; tick < 500 && !g.towers.length; tick++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.maul.sides[0].gold, rules.wave.maul.openingGold - 10)
  assert.equal(g.towers[0].building, rules.wave.buildTicks)

  // Normal construction time elapses during combat, then the tower fires.
  g.towers[0].building = 2
  const before = g.maul.sides[0].gold
  const upgraded = act(g, { kind: 'upgrade', id: g.towers[0].id })
  assert.equal(upgraded, undefined)
  assert.equal(g.towers[0].level, 1)
  assert.equal(g.maul.sides[0].gold, before - 8)
  step(g)
  step(g)
  assert.equal(g.towers[0].building, 0)

  // Occupied tiles, rock outcrops and insufficient gold are rejected before mutation.
  const gold = g.maul.sides[0].gold
  assert.equal(act(g, { kind: 'build', i: T(15), type: 0 }), 'Occupied tile')
  assert.equal(act(g, { kind: 'build', i: T(8, 4), type: 0 }), 'No construction here')
  assert.equal(g.maul.sides[0].gold, gold)

  assert.equal(act(g, { kind: 'sell', id: g.towers[0].id }), undefined)
  assert.equal(g.towers.length, 0)
  assert.ok(g.maul.sides[0].gold > gold)

  // Placements around the single entrance close it off; the last is rejected.
  const entrance = freshDuel()
  assert.equal(act(entrance, { kind: 'build', i: T(1, 9), type: 0 }), undefined)
  finishOrder(entrance)
  const blocked = act(entrance, { kind: 'build', i: T(1, 10), type: 0 })
  assert.equal(blocked, 'Keep a path open')
  assert.equal(entrance.towers.length, 1)
  assert.ok(entrance.maul.sides[0].next[sectorStart(entrance)] >= 0)

  // A tile occupied by a moving column cannot be built upon.
  const crossing = freshDuel()
  assert.equal(act(crossing, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  advanceTo(crossing, 361)
  const unit = crossing.units[0]
  assert.ok(unit)
  const crossError = act(crossing, { kind: 'build', i: unit.to, type: 0 }, 2)
  assert.match(crossError, /crossing/i)
})

test('one proposed layout protects both keeps and the column between entrance and goal', () => {
  const g = freshDuel()
  const rival = g.maul.sides[1]
  const west = defenseObjective(g)
  const east = defenseObjective(g, 1)
  const tower = i => ({ i, type: 0 })
  const detour = tower(T(15))
  const plan = planDefenseRoutes(g, [detour], [west, east])
  assert.equal(plan.error, null)
  assert.notDeepEqual(plan.routes.get(west.goal), g.maul.sides[0].next)
  assert.deepEqual(plan.routes.get(east.goal), rival.next)
  const entrance = rival.entrance
  const blocked = [detour, tower(entrance + 1), tower(entrance + 1 - W)]
  assert.equal(planDefenseRoutes(g, blocked, [west, east]).error, 'Keep a path open')

  // Closing this pocket leaves the entrance connected but strands a live send.
  const pocket = []
  for (let x = 10; x <= 16; x++) {
    pocket.push(tower(entrance + x - W), tower(entrance + x + W))
  }
  pocket.push(tower(entrance + 10), tower(entrance + 16))
  assert.equal(planDefenseRoutes(g, pocket, [west, east]).error, null)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }), undefined)
  while (g.tick < 1200 && g.units[0]?.i !== entrance + 12) step(g)
  assert.equal(g.units[0]?.i, entrance + 12)
  const before = snapshotState(g)
  const result = planDefenseRoutes(g, pocket, [defenseObjective(g), defenseObjective(g, 1)])
  assert.equal(result.error, 'Keep a path open')
  assert.deepEqual(snapshotState(g), before)
})

test('orders reserve and refund gold, reorder and cancel before lock, commit once, pay income before new bonuses and reveal', () => {
  const g = freshDuel()
  const startGold = g.maul.sides[0].gold
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(g.maul.sides[0].gold, startGold - 15)
  assert.equal(g.maul.sides[0].orders.length, 1)
  assert.equal(act(g, { kind: 'send', orderId: 'skitters' }, 1), undefined)
  assert.equal(g.maul.sides[0].gold, startGold - 15 - 24)
  const [first, second] = g.maul.sides[0].orders
  assert.equal(act(g, { kind: 'send', action: 'move', id: first.id, to: 1 }, 1), undefined)
  assert.deepEqual(g.maul.sides[0].orders.map(o => o.orderId), ['skitters', 'patrol'])
  assert.equal(act(g, { kind: 'send', action: 'cancel', id: second.id }, 1), undefined)
  assert.equal(g.maul.sides[0].gold, startGold - 15)
  assert.equal(act(g, { kind: 'send', action: 'clear' }, 1), undefined)
  assert.equal(g.maul.sides[0].gold, startGold)
  assert.equal(g.maul.sides[0].orders.length, 0)

  // Duplicate request ids commit once; two distinct identical orders are legal.
  assert.equal(act(g, { kind: 'send', orderId: 'patrol', requestId: 'same' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol', requestId: 'same' }, 1), undefined)
  assert.equal(g.maul.sides[0].orders.length, 1)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(g.maul.sides[0].orders.length, 2)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol', requestId: 'same' }), undefined)
  assert.equal(g.maul.sides[0].gold, startGold - 30)
  assert.equal(act(g, { kind: 'send', orderId: 'runners' }, 1), 'Order locked')
  assert.equal(act(g, { kind: 'send', orderId: 'guard' }, 1), 'Order locked')

  // Lock at 15 seconds pays the previous income before adding new bonuses.
  advanceTo(g, rules.wave.maul.openingTicks)
  step(g)
  assert.equal(g.maul.sides[0].launches.length, 1)
  assert.equal(g.maul.sides[0].orders.length, 0)
  assert.equal(g.maul.sides[0].gold, startGold - 30 + rules.wave.maul.baseIncome)
  assert.equal(g.maul.sides[0].income, 6)
  assert.equal(g.maul.sides[0].lastPayout, rules.wave.maul.baseIncome)
  assert.equal(g.maul.sides[0].nextPayout, rules.wave.maul.baseIncome + 6)
  assert.equal(g.maul.sides[1].income, 0)
  const launch = g.maul.sides[0].launches[0]
  assert.equal(launch.orders.length, 2)
  assert.equal(launch.orders.every(o => o.spawned === 0), true)
  assert.equal(launch.healthScale, 1)
  // Locking again on the next tick does not reprocess the same launch.
  step(g)
  assert.equal(g.maul.sides[0].launches.length, 1)

  // Committed orders can longer be cancelled from the draft.
  assert.notEqual(act(g, { kind: 'send', action: 'cancel', id: launch.orders[0].id }, 1), undefined)
  assert.equal(g.maul.sides[0].launches[0].orders.length, 2)
})

test('muster delay, ordered releases with intervals, simultaneous lock and empty orders are legal', () => {
  const g = freshDuel()
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'skitters' }, 1), undefined)
  advanceTo(g, rules.wave.maul.openingTicks)
  step(g)
  const launch = g.maul.sides[0].launches[0]
  const release = launch.lockTick + rules.wave.maul.musterTicks
  assert.equal(launch.nextReleaseTick, release)
  assert.equal(g.units.length, 0)
  advanceTo(g, release - 1)
  assert.equal(g.units.length, 0, 'no creep spawns during muster')
  advanceTo(g, release + 1)
  assert.equal(g.units.length, 1)
  assert.equal(g.units[0].type, 'raider')
  // Every unit in the first group dispatches before the next group begins.
  advanceTo(g, release + rules.wave.maul.groupIntervalTicks)
  assert.equal(g.units.every(u => u.type === 'raider'), true)
  assert.ok(g.units.length > 1)
  assert.equal(new Set(g.units.map(u => u.commandGroup)).size, 1)
  assert.equal(orderQueue(g, g.units[0]).length, 1)
  assert.ok(g.units.every(u => marchGoal(g, u) === launch.goalTile))
  advanceTo(g, release + rules.wave.maul.groupIntervalTicks + 1)
  assert.ok(g.units.some(u => u.type === 'skitter'))
  assert.equal(new Set(g.units.map(u => u.commandGroup)).size, 2)
  const copy = freshDuel()
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  for (const game of [g, copy]) {
    const first = game.units[0].commandGroup
    game.units[0].hp = 0
    step(game)
    assert.ok(game.commandGroups.queues[first])
    for (const u of game.units) if (u.commandGroup === first) u.hp = 0
    step(game)
    assert.equal(game.commandGroups.queues[first], undefined)
    assert.ok(game.units.every(u => u.type === 'skitter'))
  }
  assert.deepEqual(copy.commandGroups, g.commandGroups)
  assert.deepEqual(copy.units, g.units)
  assert.equal(g.maul.sides[0].launches.length, 1)
  assert.equal(g.maul.sides[1].launches.length, 1, 'both sides lock simultaneously even with empty orders')
  assert.equal(g.maul.sides[1].launches[0].orders.length, 0)
})

test('slot cap expands on the public clock and heavy/veteran orders unlock by time with unchanged income', () => {
  const g = freshDuel()
  assert.equal(maulSlotsAt(g, 0), 3)
  assert.equal(maulSlotsAt(g, 1800), 4)
  assert.equal(maulSlotsAt(g, 3600), 5)
  g.maul.sides[0].gold = 200
  for (let n = 0; n < 3; n++) assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), 'Send queue full')
  assert.equal(act(g, { kind: 'send', orderId: 'guard' }, 1), 'Order locked')
  g.tick = 1800
  g.maul.nextLockTick = 2100
  assert.equal(act(g, { kind: 'send', orderId: 'guard' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'ox' }, 1), 'Order locked')
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), 'Send queue full')
  g.tick = 3000
  g.maul.nextLockTick = 3300
  assert.equal(act(g, { kind: 'send', action: 'clear' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'ox' }, 1), undefined)
  g.tick = 3600
  const catalog = maulOrderCatalog(g)
  const patrol = catalog.find(o => o.key === 'patrol')
  const veteran = catalog.find(o => o.key === 'patrol:veteran')
  assert.equal(veteran.locked, false)
  assert.equal(veteran.income, patrol.income)
  assert.ok(veteran.cost > patrol.cost)
  assert.ok(veteran.unitStats.hp > patrol.unitStats.hp)
  assert.ok(veteran.leakDamage === patrol.leakDamage)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol', tier: 'veteran' }, 1), undefined)
})

test('leaks cost the displayed lives, kills grant no gold, XP or income, and simultaneous lethal damage draws', () => {
  const g = freshDuel()
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  const rivalGold = g.maul.sides[1].gold
  const rivalIncome = g.maul.sides[1].income
  const rivalXp = g.party.find(h => h.side === 1).xp ?? 0
  advanceTo(g, 361)
  // No defense: three raiders leak and cost three lives.
  while (g.units.length && g.maul.sides[1].hp > 0 && !g.maul.result) step(g)
  assert.equal(g.maul.sides[1].hp, rules.wave.maul.lives - 3)
  assert.equal(g.maul.sides[1].gold >= rivalGold, true)
  assert.equal(g.maul.sides[1].income, rivalIncome)
  assert.equal(g.party.find(h => h.side === 1).xp ?? 0, rivalXp)

  // A tower killing a group still pays no bounty, XP or extra income.
  const kill = freshDuel()
  assert.equal(act(kill, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  // Put three spires on side 2's board with its opening purse.
  assert.equal(act(kill, { kind: 'build', i: T(5, 9) + maulOffset(1), type: 2 }, 2), undefined)
  finishOrder(kill, 1)
  assert.equal(act(kill, { kind: 'build', i: T(7, 9) + maulOffset(1), type: 2 }, 2), undefined)
  finishOrder(kill, 1)
  assert.equal(act(kill, { kind: 'build', i: T(9, 9) + maulOffset(1), type: 2 }, 2), undefined)
  finishOrder(kill, 1)
  advanceTo(kill, 361)
  const goldBefore = kill.maul.sides[1].gold
  const incomeBefore = kill.maul.sides[1].income
  while (kill.maul.sides[0].launches[0].orders[0].killed === 0 &&
         kill.maul.sides[0].launches[0].orders[0].leaked === 0 &&
         !kill.maul.result && kill.tick < 1600) step(kill)
  assert.ok(kill.maul.sides[0].launches[0].orders[0].killed > 0)
  // Stop before the next payday so only kill rewards could change gold.
  if (kill.tick < 600) {
    assert.equal(kill.maul.sides[1].gold, goldBefore)
    assert.equal(kill.maul.sides[1].income, incomeBefore)
    assert.equal(kill.party.find(h => h.side === 1).xp ?? 0, 0)
  }

  // Both sides send lethal columns to undefended keeps with three lives.
  const draw = freshDuel()
  draw.maul.sides[0].hp = 3
  draw.maul.sides[1].hp = 3
  assert.equal(act(draw, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(draw, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  let guard = 0
  while (!draw.maul.result && guard++ < 2000) step(draw)
  assert.equal(draw.maul.result.winner, null)
  assert.equal(draw.maul.result.draw, true)
  assert.equal(draw.maul.result.reason, 'simultaneous')
  assert.equal(draw.phase, 'lost')
})

test('final stretch scales new groups, cutoff closes orders, finishes committed groups and compares lives without gold tiebreak', () => {
  const cutoff = freshDuel()
  cutoff.tick = rules.wave.maul.finalCutoffTick
  cutoff.maul.nextLockTick = cutoff.tick + rules.wave.maul.incomeTicks
  cutoff.maul.sides[0].gold = 999
  cutoff.maul.sides[1].gold = 0
  step(cutoff)
  assert.ok(cutoff.maul.result)
  assert.equal(cutoff.maul.result.reason, 'cutoff')
  assert.equal(cutoff.maul.result.timeout, true)
  assert.equal(cutoff.maul.result.draw, true)
  assert.equal(cutoff.maul.result.winner, null)

  const lives = freshDuel()
  lives.tick = rules.wave.maul.finalCutoffTick
  lives.maul.nextLockTick = lives.tick + rules.wave.maul.incomeTicks
  lives.maul.sides[1].hp = 6
  step(lives)
  assert.equal(lives.maul.result.winner, 0)
  assert.equal(lives.maul.result.lives[0], rules.wave.maul.lives)
  assert.equal(lives.maul.result.lives[1], 6)

  const stretch = freshDuel()
  stretch.maul.sides[0].gold = 200
  assert.equal(act(stretch, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(stretch, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  stretch.tick = rules.wave.maul.finalStretchTick
  stretch.maul.nextLockTick = stretch.tick
  step(stretch)
  assert.equal(stretch.maul.finalStretchAnnounced, true)
  const first = stretch.maul.sides[0].launches.at(-1)
  assert.equal(first.healthScale, 1 + rules.wave.maul.stretchHealthStep)
  assert.equal(stretch.maul.sides[1].launches.at(-1).healthScale, first.healthScale)
  // Next launch grows equally.
  stretch.maul.sides[0].gold = 200
  assert.equal(act(stretch, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  stretch.tick = rules.wave.maul.finalStretchTick + rules.wave.maul.incomeTicks
  stretch.maul.nextLockTick = stretch.tick
  step(stretch)
  const second = stretch.maul.sides[0].launches.at(-1)
  assert.ok(second.healthScale > first.healthScale)
})

test('one marching roster feeds both keeps and each captain sees its incoming column', () => {
  const g = freshDuel()
  const rivalRoute = [...g.maul.sides[1].next]
  const rivalGold = g.maul.sides[1].gold
  assert.equal(act(g, { kind: 'build', i: T(12), type: 0 }, 1), undefined)
  assert.deepEqual(g.maul.sides[1].next, rivalRoute)
  assert.equal(g.towers.filter(t => t.side === 1).length, 0)
  assert.equal(g.maul.sides[1].gold, rivalGold)
  assert.notDeepEqual(g.maul.sides[0].next, rivalRoute)

  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  advanceTo(g, rules.wave.maul.openingTicks)
  step(g)
  advanceTo(g, 361)
  assert.deepEqual(new Set(g.units.map(u => u.side)), new Set([0, 1]))
  assert.ok(!('units' in g.maul.sides[1]))
  for (const side of [0, 1]) {
    const observation = maulObservation(g, side)
    const goal = g.maul.sides[side].goal
    const incoming = g.units.filter(u => marchGoal(g, u) === goal)
    assert.ok(incoming.length && incoming.every(u => u.side !== side))
    assert.deepEqual(observation.own.units.map(u => u.id), incoming.map(u => u.id))
  }
  assert.equal(g.maul.sides[1].next[g.maul.sides[1].entrance] >= 0, true)
})

test('relocation only resynchronizes marchers assigned to the edited keep', () => {
  const g = freshDuel()
  assert.equal(act(g, { kind: 'build', i: T(15), type: 0 }), undefined)
  for (const seat of [1, 2]) assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, seat), undefined)
  advanceTo(g, rules.wave.maul.openingTicks + rules.wave.maul.musterTicks + 1)
  const control = freshDuel()
  assert.ok(restoreState(control, snapshotState(g)))
  const tower = g.towers[0]
  assert.equal(act(g, { kind: 'relocate', id: tower.id, to: T(15, 9) }), undefined)
  for (let n = 0; g.maul.sides[0].towerMove && n < 200; n++) {
    step(g)
    step(control)
  }
  assert.equal(tower.i, T(15, 9))
  const outgoing = game => game.units.filter(u => marchGoal(game, u) === game.maul.sides[1].goal)
  assert.ok(outgoing(g).length)
  assert.deepEqual(outgoing(g), outgoing(control))
})

test('tower allegiance survives a builder changing sides and protects allies sharing the blast', () => {
  const g = freshDuel()
  const ember = rules.towers.findIndex(t => t.id === 'ember')
  assert.equal(act(g, { kind: 'build', i: T(5, 9), type: ember }), undefined)
  finishOrder(g)
  const tower = g.towers[0]
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 2), undefined)
  assert.equal(act(g, { kind: 'joinSide', side: 1 }, 1), undefined)
  assert.equal(act(g, { kind: 'joinSide', side: 0 }, 3), undefined)
  while (!g.units.length && g.tick < 1000) step(g)
  const enemy = g.units[0]
  assert.equal(enemy.side, 1)
  // Exercise mixed occupancy without opening the live map's dividing forest.
  const ally = { ...enemy, side: 0, id: 10000 }
  g.units.unshift(ally)
  const focus = { kind: 'focus', i: tower.i, target: ally.id, side: 1, player: 1 }
  assert.equal(act(g, focus, 3), 'Target unavailable')
  const hp = enemy.hp
  while (enemy.hp === hp && g.tick < 1000) step(g)
  assert.ok(enemy.hp < hp)
  assert.equal(ally.hp, hp)
  assert.equal(tower.owner, 1)
  assert.equal(tower.side, 0)
  const rivalGold = g.maul.sides[1].gold
  const teamGold = g.maul.sides[0].gold
  assert.equal(act(g, { kind: 'sell', i: tower.i }, 3), undefined)
  assert.ok(g.maul.sides[0].gold > teamGold)
  assert.equal(g.maul.sides[1].gold, rivalGold)
})

test('a mixed roster cannot sell, upgrade, rush or focus a foreign tower using its original builder', () => {
  const g = freshDuel()
  assert.equal(act(g, { kind: 'build', i: T(15), type: 0 }), undefined)
  finishOrder(g)
  const tower = g.towers[0]
  assert.equal(act(g, { kind: 'joinSide', side: 1 }), undefined)
  const balances = g.maul.sides.map(team => team.gold)
  for (const kind of ['sell', 'upgrade', 'rush', 'clearFocus']) {
    assert.equal(act(g, { kind, id: tower.id, i: tower.i, side: 0 }), 'Not your tower')
  }
  assert.deepEqual(g.maul.sides.map(team => team.gold), balances)
  assert.equal(tower.level, 0)
  assert.equal(g.towers.length, 1)
})

test('builders share terrain but follow their own keep routes and relocate concurrently', () => {
  const g = freshDuel()
  for (const side of [0, 1]) {
    const seat = side + 1
    assert.ok(act(g, { kind: 'follow', follow: { player: 3 - seat } }, seat))
    assert.ok(act(g, { kind: 'move', i: T(15) + maulOffset(1 - side) }, seat))
    assert.equal(act(g, { kind: 'build', i: T(15) + maulOffset(side), type: 0 }, seat), undefined)
  }
  advanceTo(g, 240)
  assert.equal(g.towers.length, 2)
  for (const { id, side } of g.towers) {
    assert.equal(act(g, { kind: 'relocate', id, to: T(16, 9) + maulOffset(side) }, side + 1), undefined)
  }
  step(g)
  const copy = freshDuel()
  assert.ok(restoreState(copy, snapshotState(g)))
  assert.equal(act(copy, { kind: 'stop' }, 2), undefined)
  assert.equal(copy.maul.sides[1].towerMove, null)
  assert.ok(copy.maul.sides[0].towerMove)
  for (const game of [g, copy]) {
    advanceTo(game, 310)
    assert.equal(game.towers.find(t => t.side === 0).i, T(16, 9))
    assert.equal(game.towers.find(t => t.side === 1).i, (game === g ? T(16, 9) : T(15)) + maulOffset(1))
    assert.deepEqual(game.maul.sides.map(s => s.combatMoveUsed), [true, game === g])
    assert.ok(game.maul.sides.every(s => s.next[s.entrance] >= 0))
  }
})

test('both armies share stable tower and marcher IDs through commands and combat restore', () => {
  const g = freshDuel()
  for (const side of [0, 1]) {
    const i = T(15) + maulOffset(side)
    assert.equal(act(g, { kind: 'build', i, type: 0 }, side + 1), undefined)
    assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, side + 1), undefined)
  }
  advanceTo(g, rules.wave.maul.openingTicks + rules.wave.maul.musterTicks + 1)
  const ids = game => [...game.units, ...game.towers].map(e => e.id)
  const live = ids(g)
  assert.ok(live.every(id => Number.isSafeInteger(id) && id > 0))
  assert.equal(new Set(live).size, live.length)
  const tower = g.towers.find(t => t.side === 0)
  assert.equal(act(g, { kind: 'sell', id: g.towers.find(t => t.side === 1).id }), 'Not your tower')
  assert.equal(g.towers.length, 2)
  const focus = { kind: 'focus', i: tower.i }
  assert.equal(act(g, { ...focus, target: g.units.find(u => u.side === 0).id }), 'Target unavailable')
  assert.equal(act(g, { ...focus, target: g.units.find(u => u.side === 1).id }), undefined)
  const saved = snapshotState(g)
  const copy = freshDuel()
  assert.ok(restoreState(copy, saved))
  assert.equal(copy.towers.find(t => t.id === tower.id).focusId, copy.units.find(u => u.side === 1).id)
  const later = g.tick + rules.wave.maul.unitGapTicks + 1
  advanceTo(g, later)
  advanceTo(copy, later)
  assert.ok(ids(copy).some(id => id > Math.max(...live)))
  assert.deepEqual(ids(copy), ids(g))

  for (const corrupt of [
    game => { delete game.maul.sides[0].launches[0].orders[0].nextSpawnTick },
    game => { delete game.maul.sides[0].launches[0].orders[0].unitGapTicks },
    game => { game.units[0].orderIndex = 99 },
    game => { game.units[0].commandGroup = game.party[0].commandGroup },
    game => { game.party[1].commandGroup = game.party[0].commandGroup },
    game => { delete game.commandGroups.queues[game.units[0].commandGroup] },
    game => { game.commandGroups.queues[++game.commandGroups.serial] = [] },
  ]) {
    const broken = structuredClone(saved)
    corrupt(broken.game)
    assert.equal(restoreState(freshDuel(), broken), false)
  }
  const redirected = structuredClone(saved)
  redirected.game.commandGroups.queues[redirected.game.units[0].commandGroup][0].goalTile = marchGoal(redirected.game, redirected.game.units[1])
  assert.equal(restoreState(freshDuel(), redirected), false)
  const wrongKeep = structuredClone(saved)
  wrongKeep.game.maul.sides[0].launches[0].goalTile = sectorEnd(g)
  assert.equal(restoreState(freshDuel(), wrongKeep), false)
  const collision = structuredClone(saved)
  collision.game.units[0].id = tower.id
  assert.equal(restoreState(freshDuel(), collision), false)
  saved.game.maul.entitySerial = Math.max(...live) - 1
  assert.equal(restoreState(freshDuel(), saved), false)
})

test('snapshots restore during muster and combat with identical deterministic replay and reject corrupt maul state', () => {
  const g = fresh('maul', 1, 7, 'normal')
  // Advance into muster after the first lock.
  advanceTo(g, rules.wave.maul.openingTicks + 20)
  const muster = snapshotState(g)
  const clone = fresh('maul', 1, 8)
  assert.equal(restoreState(clone, muster), true)
  assert.equal(clone.tick, g.tick)
  for (let i = 0; i < 500; i++) {
    step(g)
    step(clone)
  }
  assert.deepEqual(clone.maul.result, g.maul.result)
  assert.deepEqual(clone.units, g.units)
  assert.deepEqual(clone.maul.captain, g.maul.captain)
  // Restore again mid-combat with live units and pending releases.
  const combat = snapshotState(g)
  const wrongTeam = structuredClone(combat)
  const marcher = wrongTeam.game.units[0]
  marcher.side = 1 - marcher.side
  assert.equal(restoreState(freshDuel(), wrongTeam), false)
  const clone2 = fresh('maul', 1, 9)
  assert.equal(restoreState(clone2, combat), true)
  for (let i = 0; i < 400; i++) {
    step(g)
    step(clone2)
  }
  assert.equal(clone2.tick, g.tick)
  assert.deepEqual(clone2.maul, g.maul)
  assert.deepEqual(clone2.towers, g.towers)
  assert.deepEqual(clone2.units, g.units)

  const noPurse = structuredClone(combat)
  delete noPurse.game.maul.sides[1].gold
  assert.equal(restoreState(freshDuel(), noPurse), false)
  const wrongBuilder = structuredClone(combat)
  wrongBuilder.game.party[0].side = 1
  assert.equal(restoreState(freshDuel(), wrongBuilder), false)
  const bad = structuredClone(combat)
  bad.game.maul.version = 99
  assert.equal(restoreState(fresh('maul', 1, 10), bad), false)
  const badRival = structuredClone(combat)
  badRival.game.maul.sides[1].goal = badRival.game.maul.sides[0].goal
  assert.equal(restoreState(fresh('maul', 1, 11), badRival), false)
})

test('filtered observation hides drafts, gold, cursors and captain intentions, and identical hidden drafts leave captain actions unchanged', () => {
  const a = freshDuel({ captain: true, captainStyle: 'mason' }, 11)
  const b = freshDuel({ captain: true, captainStyle: 'mason' }, 11)
  // Side 0 drafts completely different orders and spends its gold.
  assert.equal(act(a, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  assert.equal(act(b, { kind: 'send', orderId: 'skitters' }, 1), undefined)
  assert.equal(act(b, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  // Side 1's captain observation is identical for both games.
  const obsA = maulObservation(a, 1)
  const obsB = maulObservation(b, 1)
  assert.deepEqual(obsA, obsB)
  assert.equal(obsA.opponent.gold, undefined)
  assert.equal(obsA.opponent.orders, undefined)
  assert.equal(obsA.captain, undefined)
  assert.equal(obsA.observationTick, a.tick)
  assert.equal(a.maul.sides[1].gold, b.maul.sides[1].gold)
  for (let i = 0; i < 80; i++) {
    step(a)
    step(b)
  }
  assert.deepEqual(a.towers, b.towers)
  assert.deepEqual(a.maul.sides[1].orders, b.maul.sides[1].orders)
  assert.deepEqual(a.maul.sides[1].launches, b.maul.sides[1].launches)
  assert.equal(a.maul.captain.rngState, b.maul.captain.rngState)
  assert.equal(a.maul.captain.lastObservationTick, b.maul.captain.lastObservationTick)
})

function captainFixture(towers, { tick = 4000, gold = 120, style = 'mason', seed = 42 } = {}) {
  const g = freshDuel({ captainStyle: style }, seed)
  g.tick = tick
  g.maul.nextLockTick = (Math.floor(tick / rules.wave.maul.incomeTicks) + 1) * rules.wave.maul.incomeTicks
  g.maul.sides[0].gold = 300
  g.maul.sides[1].gold = gold
  for (const [col, type, row = 10] of towers) {
    Object.assign(g.party[0], station(T(28), W))
    const error = act(g, { kind: 'build', i: T(col, row), type }, 1)
    finishOrder(g)
    assert.equal(error, undefined)
  }
  g.maul.captain.style = style
  return g
}

function sendSignature(plan) {
  return plan.chosen.actions.filter(action => action.kind === 'send')
    .map(action => action.orderId + (action.tier ? ':veteran' : '')).sort()
}

test('captain changes sends with splash coverage, plate vulnerability and exit coverage, and saves a legal wall prefix', () => {
  const dense = [
    [3, 0, 9], [3, 0, 11], [6, 0, 9], [6, 0, 11], [9, 0, 9], [9, 0, 11], [12, 0, 9], [12, 0, 11],
  ]
  const watch = captainFixture(dense)
  const spire = captainFixture(dense.map(([col, , row]) => [col, 2, row]))
  const ember = captainFixture(dense.map(([col, , row]) => [col, 1, row]))
  const watchPlan = maulCaptainPlan(watch, 1)
  const spirePlan = maulCaptainPlan(spire, 1)
  const emberPlan = maulCaptainPlan(ember, 1)
  assert.ok(sendSignature(watchPlan).some(k => k.startsWith('guard')))
  assert.ok(sendSignature(emberPlan).some(k => k.startsWith('ox')))
  assert.notDeepEqual(sendSignature(watchPlan), sendSignature(spirePlan))
  assert.notDeepEqual(sendSignature(watchPlan), sendSignature(emberPlan))

  // Exit coverage fixture: early-only towers leave the exit bare and invite runners.
  const weakExit = captainFixture([[3, 0], [5, 0], [7, 0], [9, 0]])
  const strongExit = captainFixture([[21, 0], [23, 0], [25, 0], [27, 0]])
  assert.notDeepEqual(sendSignature(maulCaptainPlan(weakExit, 1)), sendSignature(maulCaptainPlan(strongExit, 1)))

  // A two-tile wall prefix is legal at every step, even if the first tile changes no path.
  const prefixPlan = maulCaptainPlan(ember, 1)
  const builds = prefixPlan.chosen.actions.filter(action => action.kind === 'build')
  assert.ok(builds.length >= 1)
  const test = captainFixture([], { gold: 60 })
  for (const action of builds) {
    const next = maulPreviewBuild(test, 1, 2, action.i, action.type)
    assert.equal(next.error, null)
    assert.equal(act(test, { kind: 'build', i: action.i, type: action.type }, 2), undefined)
  }
})

test('captain counterbuilds a revealed skitter pack and all styles still operate with equal resources', () => {
  for (const difficulty of ['hard', 'normal', 'easy']) {
    const g = fresh('maul', 1, 42, difficulty, undefined, undefined, { captain: true, captainStyle: 'mason' })
    assert.equal(act(g, { kind: 'build', i: T(5), type: 0 }, 1), undefined)
    assert.equal(act(g, { kind: 'send', orderId: 'skitters' }, 1), undefined)
    advanceTo(g, rules.wave.maul.openingTicks + 240)
    const rivalTowers = g.towers.filter(t => t.side === 1)
    assert.ok(rivalTowers.length > 0,
      difficulty + ' should at least begin a visible defensive response')
    if (difficulty !== 'easy') assert.ok(rivalTowers.some(t => t.type === 1), 'Ember answers the skitter pack')
    assert.equal(g.maul.sides[1].hp, rules.wave.maul.lives)
  }
  const styles = new Set(['saver', 'raider', 'mason'].map((style, index) => {
    const g = freshDuel({ captain: true, captainStyle: style }, 30 + index)
    g.maul.captain.style = style
    for (let i = 0; i < 40; i++) step(g)
    return g.maul.captain.style
  }))
  assert.deepEqual([...styles].sort(), ['mason', 'raider', 'saver'])
  // Saver banks for a named burst instead of feeding light probes into a full splash line.
  const splashLine = [[2, 1, 9], [2, 1, 11], [4, 1, 9], [4, 1, 11],
    [6, 1, 9], [6, 1, 11], [8, 1, 9], [8, 1, 11], [10, 1, 9], [10, 1, 11]]
  const saver = captainFixture(splashLine, { tick: 30, gold: 45, style: 'saver' })
  const saverPlan = maulCaptainPlan(saver, 1)
  assert.equal(saverPlan.chosen.save?.orderId, 'ox')
  assert.equal(saverPlan.chosen.actions.some(action => action.kind === 'send'), false)
  const bank = fresh('maul', 1, 3, 'normal', undefined, undefined,
    { captain: true, captainStyle: 'saver', captainDelay: 0 })
  bank.maul.sides[0].gold = 300
  for (const [col, type, row] of splashLine) {
    Object.assign(bank.party[0], station(T(28), W))
    assert.equal(act(bank, { kind: 'build', i: T(col, row), type }, 1), undefined)
    finishOrder(bank)
  }
  for (let i = 0; i < rules.wave.maul.openingTicks + 60; i++) step(bank)
  assert.equal(bank.maul.captain.save?.orderId, 'ox')
  assert.equal(bank.maul.sides[1].launches[0].orders.length, 0)
  assert.ok(bank.maul.sides[1].gold > 0, 'saver keeps a bank instead of spending it on probes')
})

test('co-op shares one budget and queue, tracks issuer editing and preserves committed sends on disconnect', () => {
  const g = freshDuel()
  // A second human joins side 0.
  g.maul.seatSides['3'] = 0
  g.maul.sides[0].seats.push(3)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
  assert.equal(maulSeatSide(g, 3), 0)
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  const goldAfter = g.maul.sides[0].gold
  assert.equal(g.maul.sides[0].orders[0].issuer, 1)
  assert.equal(act(g, { kind: 'send', action: 'cancel', id: g.maul.sides[0].orders[0].id }, 3), 'Not your order')
  assert.equal(act(g, { kind: 'clearSend', __maulCaptain: true }, 3), undefined)
  assert.equal(g.maul.sides[0].orders.length, 1)
  assert.equal(g.maul.sides[0].gold, goldAfter)
  assert.equal(act(g, { kind: 'send', action: 'cancel', id: g.maul.sides[0].orders[0].id }, 1), undefined)
  assert.equal(g.maul.sides[0].gold, rules.wave.maul.openingGold)
  // Both seats share the building slot split.
  const usage = buildingSlotUsage(g)
  assert.equal(usage.bySeat.get(1).cap + usage.bySeat.get(3).cap, rules.wave.maul.buildingSlots)
  // Committed sends survive a disconnect.
  assert.equal(act(g, { kind: 'send', orderId: 'patrol' }, 1), undefined)
  advanceTo(g, rules.wave.maul.openingTicks)
  step(g)
  assert.equal(g.maul.sides[0].launches.length, 1)
  depart(g, 1)
  assert.equal(g.maul.sides[0].launches.length, 1)
  assert.equal(g.maul.sides[0].launches[0].orders.length, 1)
  assert.equal(g.party.some(h => h.player === 1), false)
})

test('barracks selection persists in control groups only in Maul', () => {
  const g = freshDuel()
  const { groups } = storeGroup({}, 3, createSelection(SELECTION.BARRACKS), { seat: 1 })
  assert.ok(resolveGroup(groups[3], g, 1).barracks)
  assert.equal(resolveGroup(groups[3], {}, 1), null)
})

test('queued walking and construction survive a save and stop cancels pending work', () => {
  const g = freshDuel()
  assert.equal(act(g, { kind: 'move', i: T(20) }), undefined)
  assert.equal(act(g, { kind: 'build', i: T(10), type: 0, queue: true }), undefined)
  advanceTo(g, 9)
  const before = structuredClone(g.commandGroups)
  const { groups } = storeGroup({}, 1, createSelection(SELECTION.WORKER), { seat: 1 })
  assert.equal(resolveGroup(groups[1], g, 1).worker, 1)
  assert.deepEqual(g.commandGroups, before)
  assert.equal(buildingSlotUsage(g).team.reserved, 1)
  const copy = freshDuel()
  assert.ok(restoreState(copy, snapshotState(g)))
  assert.equal(act(g, { kind: 'stop' }), undefined)
  assert.equal(buildingSlotUsage(g).team.reserved, 0)
  assert.equal(buildingSlotUsage(copy).team.reserved, 1)
  advanceTo(g, 210)
  advanceTo(copy, 210)
  assert.equal(g.towers.length, 0)
  assert.equal(copy.towers[0].i, T(10))
  assert.equal(copy.towers[0].building, 0)
})

test('a corrupted keep route rejects without changing the active duel', () => {
  const saved = snapshotState(freshDuel())
  saved.game.maul.sides[1].next.pop()
  const target = freshDuel()
  const before = structuredClone(target)
  assert.equal(restoreState(target, saved), false)
  assert.notEqual(target.maul.result, undefined)
  assert.equal(target.width, W)
  assert.deepEqual(target, before)
})

test('a splitter purchase keeps its launch, route and issuer through death and restore', t => {
  const original = rules
  t.after(() => configure(original))
  const catalog = structuredClone(original)
  const order = catalog.wave.maul.orders.find(o => o.id === 'patrol')
  Object.assign(order, { type: 'splitter', count: 1 })
  validate(catalog)
  configure(catalog)
  const g = freshDuel()
  ensureBattleStats(g)
  for (const seat of [1, 2]) assert.equal(act(g, { kind: 'send', orderId: order.id }, seat), undefined)
  advanceTo(g, rules.wave.maul.openingTicks + rules.wave.maul.musterTicks + 2)
  const [parent, rival] = g.units
  assert.equal(parent.type, 'splitter')
  assert.ok(parent.p > 0)
  const keep = g.maul.sides[1]
  const group = g.maul.sides[0].launches[0].orders[0]
  const gold = keep.gold
  // One casualty and one successful arrival in the same pass.
  damage(parent, { attack: parent.hp * 2 }, null, 'tower', { player: 2, source: 'tower' })
  rival.i = rival.to = marchGoal(g, rival)
  rival.p = 0
  step(g)
  const split = rules.wave.enemies.splitter.split
  assert.equal(g.units.length, split.count)
  assert.equal(group.spawned, 1)
  assert.equal(group.killed, 1)
  assert.equal(g.maul.sides[1].launches[0].orders[0].leaked, 1)
  assert.equal(keep.gold, gold)
  assert.equal(g.battleStats.players[1].friendlyKills, 1)
  for (const child of g.units) {
    assert.equal(child.type, split.type)
    assert.equal(child.side, parent.side)
    assert.equal(child.parent, parent.id)
    assert.equal(child.launchId, parent.launchId)
    assert.equal(marchGoal(g, child), keep.goal)
    assert.deepEqual([child.i, child.to, child.p], [parent.i, parent.to, parent.p])
  }
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const copy = freshDuel()
  assert.ok(restoreState(copy, saved))
  saved.game.units[0].type = 'raider'
  assert.equal(restoreState(freshDuel(), saved), false)
  for (const game of [g, copy]) {
    game.units[0].hp = 0
    step(game)
    assert.equal(game.units.length, split.count - 1)
    assert.equal(game.battleStats.players[1].friendlyKills, 2)
    assert.equal(game.maul.sides[0].launches[0].orders[0].killed, 1)
    advanceTo(game, 1700)
    assert.equal(game.units.length, 0)
    assert.equal(game.battleStats.players[1].livesTaken, split.count - 1)
  }
  assert.deepEqual(copy.battleStats, g.battleStats)
})
