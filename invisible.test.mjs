import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, freshThreeWatches, act, step } from './public/game.js'
import { rules, waveSize } from './public/config.js'
import { simpleTowerIndices, towerAllowed } from './public/expedition.js'
import { blueprintQuickbarSlots } from './public/expedition.js'
import { buildableAt, H, laneAt, x, boardRow } from './public/world.js'
import {
  INVISIBLE_ENEMY, INVISIBLE_INTERVAL, invisibleRoundFor, invisibleRoundNumbers, isInvisibleRound,
  isInvisibleUnit, revealedByEye, targetableUnit, waveSpawnType,
} from './public/invisible.js'

test('invisible creeps enter only on every eighth round', () => {
  for (let round = 1; round <= 24; round++) {
    assert.equal(isInvisibleRound(round), round % INVISIBLE_INTERVAL === 0)
  }
  assert.equal(waveSpawnType(7, 0, 'runner'), 'runner')
  assert.equal(waveSpawnType(8, 0, 'runner'), INVISIBLE_ENEMY)
  assert.equal(waveSpawnType(8, 1, 'runner'), 'runner')
  assert.equal(waveSpawnType(16, 3, 'guard'), INVISIBLE_ENEMY)
  assert.equal(invisibleRoundFor({ wave: 7 }), 8)
  assert.equal(invisibleRoundFor({ wave: 6 }), 7)
  assert.ok(rules.wave.enemies[INVISIBLE_ENEMY].invisible)
  assert.deepEqual(invisibleRoundNumbers(freshThreeWatches(11)), [5, 10, 15])
  assert.deepEqual(invisibleRoundNumbers(fresh('endless', 1, 7, 'normal', undefined, 'old-foundry')),
    [8, 16, 24, 32, 40, 48])
})

test('an eighth wave spawns a shade on a TD map', () => {
  const g = fresh('ravine', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
  g.phase = 'play'
  g.wave = 7
  g.waveStart = g.tick
  g.spawned = 0
  g.units = []
  step(g)
  assert.equal(g.units.length, 1)
  assert.equal(g.units[0].type, INVISIBLE_ENEMY)
  assert.equal(isInvisibleUnit(g.units[0]), true)
})

test('an Eye Tower is a trade support plan and reveals invisible creeps for every tower', () => {
  const eye = rules.towers.findIndex(tower => tower.id === 'eye')
  assert.ok(eye > 0)
  const g0 = fresh('endless', 1, 7, 'normal', undefined, 'old-foundry')
  assert.equal(towerAllowed(g0, eye, 1), false)
  assert.ok(!simpleTowerIndices().includes(eye))
  assert.ok(!blueprintQuickbarSlots(g0, 1).some(slot => slot?.kind === 'tower' && slot.index === eye))

  let site = null, lane = null, best = Infinity
  for (let i = 0; i < g0.width * H; i++) {
    if (!buildableAt(g0, i)) continue
    for (let j = 0; j < g0.width * H; j++) {
      if (!laneAt(g0, j)) continue
      const d = Math.hypot(x(i, g0.width) - x(j, g0.width), boardRow(g0, i) - boardRow(g0, j))
      if (d < 1.5 && d < best) { site = i; lane = j; best = d }
    }
  }
  assert.ok(site != null && lane != null)

  const eyeSite = [...Array(g0.width * H).keys()].find(i =>
    i !== site && buildableAt(g0, i) &&
    Math.hypot(x(i, g0.width) - x(lane, g0.width), boardRow(g0, i) - boardRow(g0, lane)) <= 2)
  assert.ok(eyeSite != null)
  const run = (withEye) => {
    const g = fresh('ravine', 1, 7)
    assert.equal(act(g, { kind: 'deploy', type: -1 }, undefined, 1), undefined)
    g.towers = [{ id: 1, i: site, type: 0, level: 0, owner: 1, spent: 10, ready: 0, hp: 100, max: 100, building: 0, epoch: 0 }]
    if (withEye)
      g.towers.push({ id: 2, i: eyeSite, type: eye, level: 0, owner: 1, spent: 16, ready: 0, hp: 100, max: 100, building: 0, epoch: 0 })
    const unit = { id: 99, type: INVISIBLE_ENEMY, i: lane, to: lane, p: 0, hp: 110, max: 110, attack: 14, invisible: true, a: x(lane, g.width), b: boardRow(g, lane) }
    g.units = [unit]
    g.phase = 'play'
    g.wave = 7
    g.spawned = waveSize(g)
    g.tick = 10
    g.waveStart = 10
    return { g, unit }
  }

  const hidden = run(false)
  assert.equal(targetableUnit(hidden.g, hidden.unit), false)
  step(hidden.g)
  assert.equal(hidden.unit.hp, 110, 'ordinary towers cannot hit an unrevealed shade')

  const revealed = run(true)
  assert.equal(revealedByEye(revealed.g, revealed.unit), true)
  assert.equal(targetableUnit(revealed.g, revealed.unit), true)
  step(revealed.g)
  assert.ok(revealed.unit.hp < 110, 'other towers hit the shade inside the eye radius')
})
