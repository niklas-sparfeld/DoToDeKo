import { saveCheckpoint } from '../../public/checkpoints.js'
import assert from 'node:assert/strict'
import { act, snapshotState } from '../../public/game.js'
import { rangerEye } from '../../public/camp-map.js'
import { campaignBoardFor } from '../../campaign.mjs'
import { findCampaignDestination } from '../../public/campaign.js'
import { campaignRun, fixture, stats } from '../remote/scenario.mjs'
import { watches } from '../remote/watches.mjs'

export const scenarios = ['rockets', 'trees', 'grenades', 'camp', 'forest', 'hero', 'watches', 'camera']

const destinations = {
  camp: ['timberwatch', null],
  forest: ['endless', 'mosswood-pass'],
  hero: ['halyards', null],
  watches: ['three-watches', null],
  camera: ['three-watches', null],
  rockets: ['sprengplatz', null],
  trees: ['sprengplatz', null],
  grenades: ['sprengplatz', null],
}

export function save(name) {
  if (name === 'hero') {
    const g = campaignBoardFor(findCampaignDestination('halyards'), 42, 'normal')
    assert.equal(act(g, { kind: 'deploy', type: 0 }, undefined, 1), undefined)
    assert.equal(act(g, { kind: 'start' }, undefined, 1), undefined)
    return snapshotState(g)
  }
  if (name === 'watches' || name === 'camera') return watches(42, 2)
  if (name === 'camp' || name === 'forest') return fixture(name, 42, 2)
  assert.ok(['rockets', 'trees', 'grenades'].includes(name))
  const g = campaignBoardFor(findCampaignDestination('sprengplatz'), 42, 'normal')
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, undefined, 1), undefined)
  saveCheckpoint(g)
  if (name === 'trees') {
    // Keep the first-person camera on the crown throughout each volley.
    const actor = g.party[0], dx = 7.5 - actor.a, dy = 3.5 - actor.b
    actor.yaw = Math.atan2(dx, -dy)
    actor.pitch = Math.atan2(1.9 - actor.z - rangerEye, Math.hypot(dx, dy))
  }
  return snapshotState(g)
}

export function run(name) {
  const [destination, variant] = destinations[name]
  return campaignRun('perf', destination, save(name), { variant })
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

export function treeReport({ hits, frames }, minimum) {
  const failures = []
  const partial = hits.filter(h => h.removed > 0 && h.remaining > 0)
  if (partial.length < minimum) failures.push('insufficient partial tree hits')
  if (partial.some(h => h.meshMs == null)) failures.push('missing tree mesh update')
  for (const hit of hits) {
    const nearby = frames.filter(f => f.at + f.gap >= hit.at && f.at <= hit.at + 750)
    hit.maxGap = stats(nearby.map(f => f.gap)).max
  }
  return { hits, failures, removed: stats(hits.map(h => h.removed)),
    meshMs: stats(partial.flatMap(h => h.meshMs ?? [])), impactGap: stats(hits.map(h => h.maxGap)) }
}
