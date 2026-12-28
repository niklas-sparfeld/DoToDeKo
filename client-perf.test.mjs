import test from 'node:test'
import assert from 'node:assert/strict'
import { report, save } from './tools/client/scenarios.mjs'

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
})
