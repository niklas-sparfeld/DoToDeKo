import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { camera } from './public/camera.js'
import { START } from './public/game.js'
import { x, y, W } from './public/world.js'
import {
  SELECTION, boxFromPoints, boxSelection, builderCommandFocus, createSelection,
  doubleClickTowerSelection, inspectSelection, manageableTower, noneSelection, queueAllowed, reconcileSelection,
  towerOnScreen, towerSelection, visibleTowersOfType, workerInBox, workerSelection,
} from './public/selection.js'

test('selection constructors keep one explicit kind', () => {
  assert.deepEqual(workerSelection(2), { kind: 'worker', worker: 2, towers: [], inspectId: null })
  const t = { id: 4, i: 12, type: 1 }
  assert.deepEqual(towerSelection([t]), { kind: 'towers', worker: null, towers: [t], inspectId: null })
  assert.deepEqual(inspectSelection(9), { kind: 'inspect', worker: null, towers: [], inspectId: 9 })
  assert.equal(builderCommandFocus(workerSelection(1)), true)
  assert.equal(builderCommandFocus(towerSelection([t])), false)
  assert.equal(builderCommandFocus(inspectSelection(9)), false)
  assert.equal(builderCommandFocus(createSelection()), false)
})

test('reconciliation keeps live towers by instance identity and never falls back to worker', () => {
  const g = fresh('journey', 1, 7)
  g.phase = 'plan'
  g.party.push({ player: 1, active: true, respawn: 0, type: -1, orders: [] })
  const a = { id: 1, i: 10, type: 0, level: 0, owner: 1 }
  const b = { id: 2, i: 11, type: 0, level: 0, owner: 1 }
  g.towers = [a, b]
  const selected = towerSelection([a, b])
  const kept = reconcileSelection(selected, { ...g, towers: [{ ...a, level: 1 }, { ...b }] }, 1)
  assert.equal(kept.kind, SELECTION.TOWERS)
  assert.equal(kept.towers.length, 2)
  assert.equal(kept.towers[0].level, 1)

  // Sold and rebuilt on the same tile with a new id invalidates the old order.
  const rebuilt = reconcileSelection(towerSelection([a, b]), { ...g, towers: [{ ...a, id: 9 }, b] }, 1)
  assert.deepEqual(rebuilt.towers.map(t => t.id), [2])
  assert.equal(reconcileSelection(towerSelection([a]), { ...g, towers: [] }, 1).kind, SELECTION.NONE)

  // Losing the inspected enemy clears inspection without selecting a worker.
  assert.equal(reconcileSelection(inspectSelection(77), { ...g, units: [] }, 1).kind, SELECTION.NONE)
  assert.equal(reconcileSelection(workerSelection(1), { ...g, party: [] }, 1).kind, SELECTION.NONE)
  assert.equal(reconcileSelection(workerSelection(1), g, 1).kind, SELECTION.WORKER)
})

test('projected double-click and boxes only collect on-screen towers', () => {
  const g = fresh('journey', 1, 7)
  const view = camera(800, 600)
  const tile = START + 10
  view.focus(x(tile, W), y(tile, W))
  const near = { id: 1, i: START + 10, type: 0, level: 0 }
  const far = { id: 2, i: START + 900, type: 0, level: 0 }
  g.towers = [near, far]
  assert.equal(towerOnScreen(near, g, view), true)
  assert.equal(towerOnScreen(far, g, view), false)
  assert.deepEqual(visibleTowersOfType(g, 0, view).map(t => t.id), [1])
  const all = doubleClickTowerSelection(g, near, view, workerSelection(1), false)
  assert.deepEqual(all.towers.map(t => t.id), [1])
  const other = { id: 3, i: START + 9, type: 1, level: 0 }
  const added = doubleClickTowerSelection(g, near, view, towerSelection([other]), true)
  assert.deepEqual(added.towers.map(t => t.id), [3, 1])
  const replaced = doubleClickTowerSelection(g, near, view, towerSelection([far]), false)
  assert.deepEqual(replaced.towers.map(t => t.id), [1])

  const box = boxFromPoints([[0, 0], [800, 600]])
  const worker = { active: true, respawn: 0, a: 15, b: 10 }
  g.towers = [near, far]
  assert.equal(workerInBox(worker, box, view), true)
  const picked = boxSelection(noneSelection(), {
    worker: workerInBox(worker, box, view),
    towers: g.towers.filter(t => manageableTower(g, t) && towerOnScreen(t, g, view)),
    shift: false,
  })
  assert.equal(picked.kind, SELECTION.WORKER)
  assert.equal(manageableTower(g, { ...near, fixed: true }), false)
})

test('shift-removing removes the last member and queueing is builder-only', () => {
  const one = { id: 1, i: 10, type: 0, level: 0 }
  const selected = towerSelection([one])
  assert.equal(boxSelection(selected, { towers: [one], shift: true }).kind, SELECTION.NONE)
  assert.equal(boxSelection(selected, { towers: [], shift: false }).kind, SELECTION.TOWERS)
  assert.equal(boxSelection(workerSelection(1), { worker: true, shift: true }).kind, SELECTION.NONE)
  assert.equal(queueAllowed('builder', true, false), true)
  assert.equal(queueAllowed('builder', false, true), true)
  assert.equal(queueAllowed('hero', true, true), false)
})
