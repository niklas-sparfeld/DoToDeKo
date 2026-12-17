import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, depart, step, snapshotState, restoreState } from './public/game.js'
import { capture, target } from './public/camp.js'
import { onward, retreat } from './public/state.js'
import { areaOf, W, sectorEnd, sectorStart } from './public/world.js'
import { act } from './tests/helpers.mjs'

const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false }
function battle(players = 1) {
  const g = fresh('camp')
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  return g
}
function ticks(g, n) {
  for (let i = 0; i < n; i++) step(g)
}

test('teams stay even as seats join and disconnect, with bots holding open slots', () => {
  const g = battle(10)
  const c = g.camp
  assert.deepEqual(g.party.map(f => f.team), [0,1,0,1,0,1,0,1,0,1])
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 11), 'Squad full')
  depart(g, 2)
  assert.equal(c.bots[0].team, 1)
  act(g, { kind: 'deploy', type: 'ranger' }, 11)
  assert.equal(g.party.at(-1).player, 11)
  for (const f of [...g.party]) depart(g, f.player)
  step(g)
  assert.equal(c.time, 0)
})

test('idle rangers retreat to their team spawn point', () => {
  const g = battle(2)
  const [a, b] = g.party
  const spawnA = [a.a, a.b], spawnB = [b.a, b.b]
  Object.assign(a, { a: 15, b: 10, z: 0.68, grounded: false, vz: -0.2, hp: 5, respawn: 12, cooldown: 8 })
  Object.assign(b, { a: 15, b: 10, hp: 5 })
  assert.equal(retreat(g, 1), true)
  assert.equal(retreat(g, 2), true)
  assert.deepEqual([a.a, a.b], spawnA)
  assert.deepEqual([b.a, b.b], spawnB)
  assert.equal(a.player, 1)
  assert.equal(b.player, 2)
  assert.equal(a.hp, 100)
  assert.equal(a.respawn, 0)
  assert.equal(a.z, 0)
  assert.equal(a.grounded, true)
  assert.equal(a.cooldown, 0)
})

test('camp commands are seat-bound, expire and respect pause, cover and respawns', () => {
  const g = battle(10), [a, b] = g.party
  const send = options => act(g, { kind: 'campInput', input: { ...input, ...options } })
  assert.ok(send({ right: 3 }))
  assert.ok(send({ yaw: NaN }))
  assert.ok(act(g, { kind: 'build', i: 18 }))
  a.b = b.b = 6
  send({ forward: 1, fire: true })
  step(g)
  assert.ok(g.camp.shots[0].to[0] >= 22)
  ticks(g, 11)
  assert.equal(b.hp, 100)
  assert.ok(a.a < 25)
  const at = a.a
  ticks(g, 12)
  assert.equal(a.a, at)
  a.b = b.b = 10
  for (let i = 0; i < 3; i++) {
    send({ fire: true })
    ticks(g, 9)
  }
  assert.equal(b.hp, 0)
  const wait = b.respawn
  act(g, { kind: 'pause' })
  step(g)
  assert.equal(b.respawn, wait)
  act(g, { kind: 'pause' })
  ticks(g, wait)
  assert.equal(b.hp, 100)
})

test('flag ownership flips through neutral, ties freeze scoring and replay resets the battle', () => {
  const g = battle(10), c = g.camp, [a, b] = g.party
  a.a = 17
  ticks(g, capture)
  assert.equal(c.score[0], 1)
  b.a = 13
  ticks(g, 30)
  assert.deepEqual(c.score, [1, 0])
  a.a = 23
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

test('a Ranger must jump onto a crate, can fire down and falls back to the ground', () => {
  const g = battle(10), [f, enemy] = g.party
  Object.assign(f, { a: 18.4, b: 7 })
  Object.assign(enemy, { a: 15, b: 7 })
  const walk = jump => act(g, { kind: 'campInput', input: { ...input, forward: 1, jump } })
  walk(false)
  ticks(g, 6)
  assert.ok(f.a > 17.5)
  walk(true)
  ticks(g, 5)
  assert.ok(f.z > 0.68)
  assert.ok(!f.grounded)
  walk(true)
  ticks(g, 16)
  assert.ok(f.grounded)
  assert.equal(f.z, 0.68)
  act(g, { kind: 'campInput', input: { ...input, pitch: -0.5, fire: true } })
  step(g)
  assert.equal(enemy.hp, 60)
  walk(false)
  ticks(g, 20)
  assert.equal(f.z, 0)
  assert.equal(f.vz, 0)
})

test('the Ranger can cross into the siege sector and Timberwatch remains after victory', () => {
  const g = fresh('journey', 1, 42)
  for (let i = 0; i < 4; i++) onward(g)
  assert.equal(g.area, 'camp')
  assert.equal(g.width, W * 5)
  assert.equal(g.next[sectorStart(g)] >= 0, true)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  const f = g.party[0]
  for (let n = 0; n < 42; n++) {
    act(g, { kind: 'campInput', input: { ...input, forward: -1 } })
    step(g)
  }
  assert.equal(areaOf(g, f.i), 'ruins')
  assert.equal(f.i, sectorEnd(g) + 1)
  g.camp.winner = 0
  act(g, { kind: 'finishCamp' })
  assert.equal(g.width, W * 6)
  assert.equal(areaOf(g, sectorStart(g, 5)), 'camp')
  assert.equal(areaOf(g, sectorStart(g, 4)), 'ruins')
})
