import test from 'node:test'
import assert from 'node:assert/strict'
import { step, START, W, playerRoute } from './public/game.js'
import { treeAt, x, y } from './public/world.js'
import { skill, waveSize } from './public/config.js'
import { act, start, deployAt, heroWorld } from './tests/helpers.mjs'

function party(type = 0, offset = 6) {
  return deployAt(heroWorld('ravine'), type, offset)
}

function enemy(i, hp = 20) {
  return { i, to: i + 1, p: 0, hp, max: hp }
}

test('walk around a new tower while planning, protect current edge', () => {
  const g = deployAt(heroWorld('forest'), 0)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  act(g, { kind: 'move', i: START + 11 }, 2)
  for (let n = 0; n < 100; n++) step(g)
  const i = g.party[0].i
  act(g, { kind: 'move', i: i + 3 })
  step(g)
  assert.equal(act(g, { kind: 'build', i: i + 1 }, 2), 'Rowan crossing')
  assert.equal(act(g, { kind: 'build', i: i + 2 }, 2), undefined)
  g.countdown = 100000
  for (let n = 0; n < 2000 && g.party[0].destination; n++) {
    step(g)
    assert.notEqual(g.party[0].to, i + 2)
  }
  assert.equal(g.party[0].destination, null)
  assert.equal(g.party[0].i, i + 3)
  assert.equal(g.tick, 0)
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
  assert.ok(act(g, { kind: 'deploy', type: 0 }))
  start(g)
  assert.equal(act(g, { kind: 'redeploy' }), undefined)
  assert.equal(g.party[0].orders.length, 0)
  assert.equal(g.party[0].destination, null)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
})

test('queued out-of-range casts walk into range before casting, even behind another order', () => {
  {
    const g = party()
    start(g)
    g.spawned = waveSize(g)
    const [h] = g.party
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    const target = { ...enemy(START + 20, 100), id: 701, type: 'raider', pause: 1e9 }
    g.units = [target]
    const range = skill(h, 2).range
    const distance = () => Math.hypot(h.a - 20, h.b - 10)
    assert.ok(distance() > range)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 20, a: 20, b: 10, queue: true }), undefined)
    assert.equal(h.cool[2], 0, 'not cast while out of range')
    assert.equal(target.hp, 100)
    assert.equal(h.orders.length, 1)
    for (let n = 0; n < 200 && h.orders.length; n++) {
      step(g)
      if (h.orders.length && distance() > range + 1e-9)
        assert.equal(h.cool[2], 0, 'still walking while out of range')
    }
    assert.equal(h.orders.length, 0)
    assert.ok(h.a > 6, 'the hero walked toward the target')
    assert.ok(distance() <= range + 1e-9)
    assert.ok(h.cool[2] > 0, 'cast after entering range')
    assert.ok(target.hp < 100)
  }
  {
    const g = party()
    start(g)
    g.spawned = waveSize(g)
    g.units = [{ ...enemy(START + 28, 1000), id: 702, type: 'raider', pause: 1e9 }]
    const [h] = g.party
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    assert.equal(act(g, { kind: 'move', i: START + 8 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 20, a: 20, b: 10, queue: true }), undefined)
    assert.equal(h.orders.length, 1)
    for (let n = 0; n < 200 && h.orders.length; n++) step(g)
    assert.equal(h.orders.length, 0)
    assert.ok(h.a > 8, 'the hero continued from the queued move into cast range')
    assert.ok(h.cool[2] > 0)
  }
})

test('queued out-of-range leap walks into range before landing at the target', () => {
  const g = party()
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ ...enemy(START + 28, 1000), id: 703, type: 'raider', pause: 1e9 }]
  const [h] = g.party
  assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
  assert.ok(Math.hypot(h.a - 13, h.b - 10) > skill(h, 1).range)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: START + 13, a: 13, b: 10, queue: true }), undefined)
  for (let n = 0; n < 100 && h.orders.length; n++) step(g)
  assert.equal(h.orders.length, 0)
  assert.equal(h.i, START + 13)
  assert.equal(h.a, 13)
  assert.ok(h.cool[1] > 0)
})

test('a destination redirected to closest ground still clears on arrival', () => {
  const g = heroWorld('forest', 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const paths = playerRoute(g)
  let tree, stand
  for (let i = 0; i < W * 21 && stand == null; i++) {
    if (!treeAt(g, i)) continue
    for (const n of [i + 1, i - 1, i + W, i - W]) {
      const adjacent = Math.abs((n % W) - (i % W)) +
        Math.abs(Math.floor(n / W) - Math.floor(i / W)) === 1
      if (adjacent && paths[n] >= 0) {
        tree = i
        stand = n
        break
      }
    }
  }
  assert.ok(tree != null && stand != null)
  const h = g.party[0]
  Object.assign(h, {
    i: stand, to: stand, a: x(stand, g.width), b: y(stand, g.width),
    destination: [x(tree, g.width), y(tree, g.width)], target: null, orders: [], moving: false,
  })
  for (let n = 0; n < 30 && h.destination; n++) step(g)
  assert.equal(h.destination, null)
  assert.equal(h.moving, false)
})
