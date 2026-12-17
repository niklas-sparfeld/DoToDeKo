import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, depart, step, snapshotState, restoreState } from './public/game.js'
import { capture, target } from './public/camp.js'
import { act } from './tests/helpers.mjs'

const input = { yaw: 0, pitch: 0, forward: 0, right: 0, fire: false }
function battle(players = 1) {
  const g = fresh('camp')
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'joinCamp' }, player), undefined)
  return g
}
function ticks(g, n) {
  for (let i = 0; i < n; i++) step(g)
}

test('teams stay even as seats join and disconnect, with bots holding open slots', () => {
  const g = battle(10)
  const c = g.camp
  assert.deepEqual(c.fighters.map(f => f.team), [0,1,0,1,0,1,0,1,0,1])
  assert.equal(act(g, { kind: 'joinCamp' }, 11), 'Squad full')
  depart(g, 2)
  assert.equal(c.fighters[1].player, null)
  act(g, { kind: 'joinCamp' }, 11)
  assert.equal(c.fighters[1].player, 11)
  for (const f of c.fighters) depart(g, f.player)
  step(g)
  assert.equal(c.time, 0)
})

test('camp commands are seat-bound, expire and respect pause, cover and respawns', () => {
  const g = battle(10), [a, b] = g.camp.fighters
  const send = options => act(g, { kind: 'campInput', input: { ...input, ...options } })
  assert.ok(send({ right: 3 }))
  assert.ok(send({ yaw: NaN }))
  assert.ok(act(g, { kind: 'build', i: 18 }))
  a.x = b.x = 6
  send({ forward: 1, fire: true })
  step(g)
  assert.ok(g.camp.shots[0].endZ >= 10)
  ticks(g, 11)
  assert.equal(b.hp, 100)
  assert.ok(a.z < 14)
  const at = a.z
  ticks(g, 12)
  assert.equal(a.z, at)
  a.x = b.x = 0
  for (let i = 0; i < 3; i++) {
    send({ fire: true })
    ticks(g, 9)
  }
  assert.equal(b.hp, 0)
  const wait = b.wait
  act(g, { kind: 'pause' })
  step(g)
  assert.equal(b.wait, wait)
  act(g, { kind: 'pause' })
  ticks(g, wait)
  assert.equal(b.hp, 100)
})

test('flag ownership flips through neutral, ties freeze scoring and replay resets the battle', () => {
  const g = battle(10), c = g.camp, [a, b] = c.fighters
  a.z = 2
  ticks(g, capture)
  assert.equal(c.score[0], 1)
  b.z = -2
  ticks(g, 30)
  assert.deepEqual(c.score, [1, 0])
  a.z = 8
  ticks(g, capture)
  assert.equal(c.flag, 0)
  ticks(g, capture + target - 1)
  assert.equal(c.winner, 1)
  act(g, { kind: 'finishCamp' })
  assert.equal(g.camp.winner, null)
  assert.deepEqual(g.camp.score, [0, 0])
})

test('solo battle is deterministic across a saved game and bots can win', () => {
  const g = battle()
  ticks(g, 150)
  const restored = fresh()
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  ticks(g, 1800)
  ticks(restored, 1800)
  assert.deepEqual(g.camp, restored.camp)
  assert.equal(g.camp.winner, 1)
})
