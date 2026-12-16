import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, END, W } from './public/game.js'

import { act as action } from './public/game.js'

function act(g, command, player = 1) {
  return action(g, command, undefined, player)
}
function start(g) {
  if (g.phase === 'plan') {
    g.countdown = 1
    step(g)
  }
  assert.equal(g.phase, 'play')
}
function party(type = 0, offset = 6) {
  const g = fresh()
  assert.equal(act(g, { kind: 'deploy', type }), undefined)
  assert.equal(act(g, { kind: 'move', i: START + offset }), undefined)
  for (let n = 0; n < 180 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, START + offset)
  return g
}

function enemy(i, hp = 20) {
  return { i, to: i + 1, p: 0, hp, max: hp }
}

test('only the deployed player can act and skills respect cooldowns', () => {
  const g = party()
  assert.ok(act(g, { kind: 'move', i: END }, 2))
  assert.ok(act(g, { kind: 'build', i: 0 }))
  start(g)
  assert.equal(act(g, { kind: 'cast', i: START }), undefined)
  assert.ok(act(g, { kind: 'cast', i: START }))
  assert.equal(g.party[0].cool[0], 80)
})
test('walk around a new tower while planning, protect current edge', () => {
  const g = party()
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  act(g, { kind: 'move', i: START + 11 }, 2)
  for (let n = 0; n < 100; n++) step(g)
  const i = g.party[0].i
  act(g, { kind: 'move', i: i + 3 })
  step(g)
  assert.equal(act(g, { kind: 'build', i: i + 1 }, 2), 'Rowan crossing')
  assert.equal(act(g, { kind: 'build', i: i + 2 }, 2), undefined)
  for (let n = 0; n < 20; n++) {
    step(g)
    assert.notEqual(g.party[0].to, i + 2)
  }
  assert.equal(g.party[0].i, i + 3)
  assert.equal(g.tick, 0)
})
test('piercing shot rewards kills in a finite forward line only', () => {
  const g = party()
  start(g)
  const i = g.party[0].i
  g.units = [i + 1, i + 5, i + 9, i - 1, i + W].map((j) => enemy(j))
  assert.ok(act(g, { kind: 'cast', i }))
  act(g, { kind: 'cast', i: i + 1 })
  assert.deepEqual(
    g.units.map((u) => u.i),
    [i + 9, i - 1, i + W],
  )
  assert.equal(g.gold, 84)
})
test('no idle fire, contact damage, five second respawn at keep', () => {
  const g = party()
  start(g)
  g.units = [enemy(g.party[0].i)]
  step(g)
  assert.equal(g.units[0].hp, 20)
  assert.ok(g.party[0].hp < 100)
  g.party[0].hp = 1
  g.units = [enemy(g.party[0].i)]
  step(g)
  assert.equal(g.party[0].respawn, 100)
  assert.ok(act(g, { kind: 'move', i: START }))
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.party[0].hp, 100)
  assert.equal(g.party[0].i, START + 2)
})

test('free movement accepts sub-tile goals, turns immediately and validates coordinates', () => {
  const g = party()
  const i = g.party[0].i
  const move = (a, b) => act(g, { kind: 'move', i, a, b })
  assert.ok(move(7, 10))
  assert.ok(move(null, 10))
  assert.equal(move(6.4, 10.3), undefined)
  step(g)
  assert.equal(g.party[0].a, 6.2)
  assert.equal(g.party[0].b, 10.15)
  assert.equal(move(5.8, 10.3), undefined)
  step(g)
  assert.ok(g.party[0].a < 6.2)
  step(g)
  assert.equal(g.party[0].a, 5.8)
  assert.equal(g.party[0].b, 10.3)
  assert.equal(g.party[0].destination, null)
})

test('Bram chases only the selected unit, then stops attacking on a ground order', () => {
  const g = party(2)
  start(g)
  const other = { ...enemy(START + 6, 90), id: 8 }
  const target = { ...enemy(START + 9, 90), id: 9 }
  g.units = [other, target]
  assert.ok(act(g, { kind: 'attack', id: 100 }))
  assert.ok(act(g, { kind: 'attack', id: 8 }, 2))
  assert.equal(act(g, { kind: 'attack', id: 9 }), undefined)
  step(g)
  assert.equal(target.hp, 90)
  assert.ok(g.party[0].a > 6)
  for (let n = 0; n < 16; n++) step(g)
  assert.equal(target.hp, 76)
  assert.equal(other.hp, 90)
  act(g, { kind: 'move', i: START + 11 })
  for (let n = 0; n < 15; n++) step(g)
  assert.equal(target.hp, 76)
  assert.equal(g.party[0].target, null)
})

test('QWER share map targeting with independent cooldowns and precise area centers', () => {
  const g = party()
  start(g)
  const cast = (slot) => act(g, { kind: 'cast', slot, i: START + 8, a: 8.3, b: 10.2 })
  assert.ok(cast(4))
  for (const slot of [1, 0, 3, 2]) {
    assert.equal(cast(slot), undefined)
    assert.ok(cast(slot))
  }
  assert.deepEqual(g.shots[0].point, [8.3, 10.2])
  assert.deepEqual(g.party[0].cool, [80, 110, 65, 240])
})

test('one attack order follows a moving enemy through repeated hits and stops on its death', () => {
  for (const type of [0, 1, 2]) {
    const g = party(type)
    start(g)
    step(g)
    const target = g.units[0]
    assert.equal(act(g, { kind: 'attack', id: target.id }), undefined)
    let hits = 0
    for (let n = 0; n < 300 && target.hp > 0; n++) {
      assert.equal(g.party[0].target, target.id)
      const hp = target.hp
      step(g)
      if (target.hp < hp) hits++
    }
    assert.ok(hits > 1)
    assert.equal(target.hp, 0)
    assert.equal(g.party[0].target, null)
    assert.ok(g.units.length > 0)
    step(g)
    assert.equal(g.party[0].target, null)
  }
})

test('deployed hero stays locked until redeployment', () => {
  const g = fresh()
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), 'Redeploy first')
  assert.equal(act(g, { kind: 'deploy', type: -1 }), 'Redeploy first')
  assert.equal(g.party[0].type, 0)
  start(g)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), 'Redeploy first')
  assert.equal(act(g, { kind: 'redeploy' }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
  assert.equal(g.party[0].type, 1)
})

test('hero follows queued waypoints in planning and drops pending orders on redeployment', () => {
  const g = party()
  const move = (offset, queue = true) => act(g, { kind: 'move', i: START + offset, queue })
  move(8)
  move(5)
  for (let n = 0; n < 8; n++) step(g)
  assert.equal(g.party[0].a, 8)
  for (let n = 0; n < 15; n++) step(g)
  assert.equal(g.party[0].a, 5)
  move(7)
  move(8)
  move(9, false)
  assert.deepEqual(g.party[0].destination, [9, 10])
  assert.equal(g.party[0].orders.length, 0)
  move(10)
  assert.ok(act(g, { kind: 'deploy', type: 1 }))
  start(g)
  assert.equal(act(g, { kind: 'redeploy' }), undefined)
  assert.equal(g.party[0].orders.length, 0)
  assert.equal(g.party[0].destination, null)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
})
