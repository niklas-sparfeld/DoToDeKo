import test from 'node:test'
import assert from 'node:assert/strict'
import { act, fresh, restoreState, step } from './public/game.js'
import { report, run, save, treeReport } from './tools/client/scenarios.mjs'

test('one stalled frame fails even when p95 stays smooth', () => {
  const frames = Array.from({ length: 100 }, (_, i) => ({ at: i * 16, gap: 16, render: 3 }))
  frames.at(-1).gap = 1000
  const sample = { frames, ticks: 32, snapshots: [2], tasks: [{ at: 1600, ms: 950 }], impacts: [1590] }
  const r = report(sample, 250, 1)
  assert.equal(r.gaps.p95, 16)
  assert.equal(r.gaps.max, 1000)
  assert.deepEqual(r.worst[0].impacts, sample.impacts)
  assert.deepEqual(r.worst[0].longTasks, sample.tasks)
  assert.equal(r.failures.length, 1)
  frames.at(-1).gap = 16
  assert.deepEqual(report(sample, 250, 1).failures, [])
  assert.equal(report(sample, 250, 1, 15).failures.length, 1)
  assert.equal(report(sample, 250, 2).failures.length, 1)
  assert.equal(report({ ...sample, ticks: 0 }, 250, 1).failures.length, 1)
})

test('client benchmark starts with the intended active roles', () => {
  assert.equal(save('rockets').game.party[0].weapon, 'rocket')
  assert.equal(save('hero').game.party[0].type, 0)
  const rockets = run('rockets')
  assert.equal(rockets.kind, 'campaign')
  assert.equal(rockets.stage, 'active')
  assert.equal(rockets.attempt.destination, 'sprengplatz')
  const forest = run('forest')
  assert.equal(forest.attempt.destination, 'endless')
  assert.equal(forest.attempt.variant, 'mosswood-pass')
})

test('the tree volley repeatedly removes thousands of voxels without clearing the tree', () => {
  const g = fresh('endless', 1, 42, 'normal', undefined, 'sprengplatz')
  assert.ok(restoreState(g, JSON.parse(JSON.stringify(save('trees')))))
  const { yaw, pitch } = g.party[0]
  let removed = 0
  for (let press = 1; press <= 3; press++) {
    for (const down of [true, false])
      assert.equal(act(g, { kind: 'rangerTrigger', yaw, pitch, down, press }, undefined, 1), undefined)
    for (let i = 0; i < 24; i++) step(g)
    const tree = g.structureState.ownerAt('tree:0')
    assert.ok(tree.removed.size - removed > 1000)
    assert.ok(tree.removed.size < tree.blueprint.cells.size)
    removed = tree.removed.size
  }
})

test('tree timing includes a frame spanning the hit and requires replacement geometry', () => {
  const hit = { at: 100, removed: 4000, remaining: 5000, meshMs: 52 }
  const frames = [{ at: 90, gap: 65 }, { at: 160, gap: 16 }, { at: 1000, gap: 500 }]
  const sample = { hits: [hit], frames }
  const result = treeReport(sample, 1)
  assert.deepEqual(result.failures, [])
  assert.equal(result.impactGap.max, 65)
  assert.equal(result.meshMs.max, 52)
  delete hit.meshMs
  assert.equal(treeReport(sample, 1).failures.length, 1)
  hit.remaining = 0
  assert.equal(treeReport(sample, 1).failures.length, 1)
})
