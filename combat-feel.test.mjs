import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, START } from './public/game.js'
import { attackTiming, waveSize } from './public/config.js'
import { act, start, deployAt, heroWorld } from './tests/helpers.mjs'

function arena() {
  const g = deployAt(heroWorld('ravine'), 0, 6)
  start(g)
  g.spawned = waveSize(g)
  const anchor = { id: 900, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100, attack: 1, pause: 1e9 }
  const target = { id: 901, type: 'raider', i: START + 8, to: START + 8, p: 0, hp: 1000, max: 1000, attack: 1, pause: 1e9 }
  g.units = [anchor, target]
  const h = g.party[0]
  h.target = target.id
  h.ready = g.tick
  return { g, h, target, timing: attackTiming(h, g) }
}

test('basic attacks run deterministic windup, release and recovery at 20 Hz', () => {
  const { g, h, target, timing } = arena()
  const startTick = g.tick
  step(g)
  assert.deepEqual(h.windup, { target: target.id, at: startTick + timing.windup, started: startTick })
  assert.equal(h.ready, startTick + timing.delay)
  assert.equal(target.hp, 1000, 'windup does not deal damage')

  let releaseTick = null
  for (let n = 0; n < timing.windup + 4 && target.hp === 1000; n++) {
    step(g)
    if (target.hp < 1000) releaseTick = g.tick
  }
  assert.equal(releaseTick, startTick + timing.windup + 1)
  assert.equal(h.windup, null)
  assert.equal(h.ready, startTick + timing.delay, 'release preserves the scheduled next-ready tick')
  assert.ok(g.shots.length > 0, 'release emits the shot effect')

  let nextStart = null
  for (let n = 0; n < timing.delay + 4 && !nextStart; n++) {
    step(g)
    if (h.windup) nextStart = h.windup.started
  }
  assert.equal(nextStart, startTick + timing.delay)
  assert.equal(h.ready, startTick + timing.delay * 2)
})

test('moving before release cancels the attack and never resets the cooldown', () => {
  const { g, h, target, timing } = arena()
  const startTick = g.tick
  step(g)
  assert.ok(h.windup)
  const readyAt = h.ready
  assert.equal(act(g, { kind: 'move', i: START + 5 }), undefined)
  assert.equal(h.windup, null)
  assert.equal(h.ready, readyAt)
  step(g)
  assert.equal(target.hp, 1000, 'a canceled windup deals no damage')
  assert.equal(h.windup, null)
  assert.equal(h.ready, readyAt)

  assert.equal(act(g, { kind: 'attack', id: target.id }), undefined)
  step(g)
  assert.ok(g.tick < readyAt, 'cooldown has not finished yet')
  assert.equal(h.windup, null, 'reissue cannot start before the original cooldown')
  assert.equal(h.ready, readyAt)
  for (let n = 0; n < 20 && !h.windup; n++) step(g)
  assert.ok(h.windup)
  assert.equal(h.windup.started, readyAt)
  assert.equal(h.ready, readyAt + timing.delay)
})

test('moving after release preserves damage and next-ready time', () => {
  const { g, h, target, timing } = arena()
  const startTick = g.tick
  step(g)
  const readyAt = h.ready
  for (let n = 0; n < timing.windup + 4 && target.hp === 1000; n++) step(g)
  const hpAfter = target.hp
  assert.ok(hpAfter < 1000)
  assert.equal(h.windup, null)
  assert.equal(act(g, { kind: 'move', i: START + 5 }), undefined)
  step(g)
  assert.equal(target.hp, hpAfter)
  assert.equal(h.ready, readyAt)
  assert.ok(h.a < 6, 'the move began after release')
})

test('repeated pre-release kiting does not gain attack speed', () => {
  const { g, h, target, timing } = arena()
  let hits = 0
  let hp = target.hp
  let nextMove = START + 5
  for (let n = 0; n < 200; n++) {
    if (h.windup && g.tick < h.windup.at) {
      act(g, { kind: 'move', i: nextMove })
      nextMove = nextMove === START + 5 ? START + 6 : START + 5
      act(g, { kind: 'attack', id: target.id })
    }
    step(g)
    if (target.hp < hp) {
      hits++
      hp = target.hp
    }
  }
  assert.equal(hits, 0, 'canceling before release never deals damage')

  if (h.target !== target.id) act(g, { kind: 'attack', id: target.id })
  for (let n = 0; n < 200; n++) {
    step(g)
    if (target.hp < hp) {
      hits++
      hp = target.hp
    }
  }
  const maxHits = Math.floor(200 / timing.delay) + 2
  assert.ok(hits > 0)
  assert.ok(hits <= maxHits, `standing attacks produced ${hits} hits over 200 ticks (max ${maxHits})`)
})

test('mid-windup snapshots restore deterministically', () => {
  const { g, h, target, timing } = arena()
  step(g)
  assert.ok(h.windup)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  const rh = restored.party[0]
  const rt = restored.units.find(u => u.id === target.id)
  for (let n = 0; n < timing.windup + 3 && rt.hp === 1000; n++) step(restored)
  assert.ok(rt.hp < 1000)
  assert.equal(rh.windup, null)
  assert.equal(rh.ready, h.ready)
})


test('reissuing attack retargets the windup without resetting release or cooldown', () => {
  const { g, h, target, timing } = arena()
  const other = { id: 902, type: 'raider', i: START + 7, to: START + 7, p: 0, hp: 1000, max: 1000, attack: 1, pause: 1e9 }
  g.units.push(other)
  const startTick = g.tick
  step(g)
  const original = { ...h.windup }
  const readyAt = h.ready
  assert.equal(act(g, { kind: 'attack', id: other.id }), undefined)
  assert.deepEqual(h.windup, { ...original, target: other.id })
  assert.equal(h.ready, readyAt)
  for (let n = 0; n < timing.windup + 4 && other.hp === 1000; n++) step(g)
  assert.ok(other.hp < 1000)
  assert.equal(target.hp, 1000)
  assert.equal(h.windup, null)
  assert.equal(h.ready, startTick + timing.delay)
})

test('a target lost before release cancels the windup and keeps the cooldown', () => {
  const { g, h, target, timing } = arena()
  const startTick = g.tick
  step(g)
  const readyAt = h.ready
  g.units = g.units.filter(u => u.id !== target.id)
  step(g)
  assert.equal(h.windup, null)
  assert.equal(h.ready, readyAt)
  assert.equal(g.shots.length, 0)
  assert.equal(h.ready, startTick + timing.delay)
})

test('a delayed hit still leaves full recovery before the next windup', () => {
  for (const reason of ['chase', 'suspend']) {
    const { g, h, target, timing } = arena()
    step(g)
    if (reason === 'chase') target.i = target.to = START + 23
    else assert.equal(act(g, { kind: 'suspend', ticks: 35 }), undefined)
    for (let n = 0; n < 22; n++) step(g)
    assert.equal(target.hp, 1000)
    if (reason === 'chase') target.i = target.to = h.i + 1
    else act(g, { kind: 'suspend', suspended: false })
    const release = g.tick
    step(g)
    const hp = target.hp
    assert.ok(hp < 1000)
    assert.equal(h.ready, release + timing.recovery)
    while (g.tick < release + timing.delay) step(g)
    assert.equal(target.hp, hp)
    step(g)
    assert.ok(target.hp < hp)
  }
})
