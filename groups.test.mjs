import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { workerSelection, towerSelection } from './public/selection.js'
import {
  cycleSubgroup, resolveGroup, scopedTowers, storeGroup, towerTypes,
} from './public/groups.js'

test('control groups store, add and recall only live own members', () => {
  const g = fresh('journey', 1, 7)
  g.phase = 'plan'
  g.party.push({ player: 1, active: true, respawn: 0, type: -1, orders: [] })
  const a = { id: 4, i: 10, type: 0, level: 0, owner: 1 }
  const b = { id: 5, i: 11, type: 1, level: 0, owner: 1 }
  g.towers = [a, b]

  let groups = {}
  let result = storeGroup(groups, 1, workerSelection(1), { seat: 1 })
  groups = result.groups
  assert.equal(result.changed, true)
  assert.deepEqual(groups['1'], { worker: 1, towers: [] })
  assert.deepEqual(resolveGroup(groups['1'], g, 1), { worker: 1, towers: [] })

  result = storeGroup(groups, 1, towerSelection([a]), { seat: 1, add: true })
  groups = result.groups
  assert.equal(groups['1'].worker, 1)
  assert.deepEqual(groups['1'].towers.map(t => t.id), [4])

  result = storeGroup(groups, 1, towerSelection([b]), { seat: 1, add: true })
  groups = result.groups
  assert.deepEqual(groups['1'].towers.map(t => t.id), [4, 5])
  result = storeGroup(groups, 1, towerSelection([{ ...a, level: 1 }]), { seat: 1, add: true })
  assert.equal(result.groups['1'].towers.length, 2, 'adding an existing tower replaces its reference')
  assert.equal(result.groups['1'].towers[0].level, 1)

  // Missing worker or sold and rebuilt towers are skipped.
  const gone = resolveGroup(groups['1'], { ...g, party: [], towers: [{ ...a, id: 9 }] }, 1)
  assert.equal(gone, null)
  const partial = resolveGroup(groups['1'], { ...g, party: [], towers: [b] }, 1)
  assert.deepEqual(partial.towers.map(t => t.id), [5])
  assert.equal(partial.worker, null)
  assert.equal(storeGroup(groups, 'x', towerSelection([a]), { seat: 1 }).changed, false)
})

test('subgroups cycle by tower type and scoped commands filter the active type', () => {
  const towers = [
    { id: 1, i: 1, type: 0 }, { id: 2, i: 2, type: 1 }, { id: 3, i: 3, type: 0 },
  ]
  assert.deepEqual(towerTypes(towers), [0, 1])
  assert.equal(cycleSubgroup(towers, null), 0)
  assert.equal(cycleSubgroup(towers, 0), 1)
  assert.equal(cycleSubgroup(towers, 1), 0)
  assert.equal(cycleSubgroup([towers[0]], null), 0)
  assert.deepEqual(scopedTowers(towers, 1, true).map(t => t.id), [2])
  assert.deepEqual(scopedTowers(towers, 1, false).map(t => t.id), [1, 2, 3])
})
