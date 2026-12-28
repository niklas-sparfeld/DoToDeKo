import assert from 'node:assert/strict'
import { act, fresh, snapshotState } from '../../public/game.js'
import { heroWorld } from '../../tests/helpers.mjs'
import { fixture, stats } from '../remote/scenario.mjs'
import { watches } from '../remote/watches.mjs'

export const scenarios = ['rockets', 'grenades', 'camp', 'forest', 'hero', 'watches', 'camera']

export function save(name) {
  if (name === 'hero') {
    const g = heroWorld('forest', 42)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, undefined, 1), undefined)
    assert.equal(act(g, { kind: 'start' }, undefined, 1), undefined)
    return snapshotState(g)
  }
  if (name === 'watches' || name === 'camera') return watches(42, 2)
  if (name === 'camp' || name === 'forest') return fixture(name, 42, 2)
  assert.ok(['rockets', 'grenades'].includes(name))
  const g = fresh('endless', 1, 42, 'normal', undefined, 'sprengplatz')
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, undefined, 1), undefined)
  return snapshotState(g)
}

export function report({ frames, impacts, snapshots, tasks, heap, ticks }, limit, minimum, p95 = 50) {
  const failures = []
  if (frames.length < 10 || ticks < 10 || !snapshots.length) failures.push('insufficient live frames or ticks')
  if (impacts.length < minimum) failures.push('expected at least ' + minimum + ' impacts')
  const gaps = stats(frames.map(f => f.gap))
  if (gaps.p95 > p95) failures.push('p95 frame gap > ' + p95 + 'ms')
  const stalls = frames.filter(f => f.gap >= limit)
  if (stalls.length) failures.push(stalls.length + ' frame gaps >= ' + limit + 'ms')
  // An impact may arrive during a blocked frame or render on the next one.
  const worst = frames.slice().sort((a, b) => b.gap - a.gap).slice(0, 5).map(f => ({
    ...f, impacts: impacts.filter(t => t >= f.at - 500 && t <= f.at + f.gap),
    longTasks: tasks.filter(t => t.at < f.at + f.gap && t.at + t.ms > f.at),
  }))
  return { ticks, gaps, render: stats(frames.map(f => f.render)),
    snapshot: stats(snapshots), longTasks: stats(tasks.map(t => t.ms)), heap, impacts, worst, failures }
}
