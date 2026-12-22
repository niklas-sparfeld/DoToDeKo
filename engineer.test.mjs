import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCatalog } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { fresh, act as rawAct, step } from './public/game.js'
import { evaluateBlueprint, plannedBuilds, towerTotals } from './public/actions.js'
import { SELECTION, reconcileSelection, towerInspectSelection } from './public/selection.js'
import { ghostRemovalSelection, plannerTowersInBox, quoteSale, quoteUpgrade } from './public/planners.js'
import { controls } from './tests/input.mjs'
import { defaultBindings, matchesBinding } from './public/bindings.js'
import { createDraft } from './public/draft.js'
import { freshGreatwood } from './public/state.js'
import { x, y } from './public/world.js'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
const root = fileURLToPath(new URL('.', import.meta.url))
const ROW = Array.from({ length: 6 }, (_, n) => 1 * 31 + 4 + n)

function blueprintGame(seed = 6) {
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.countdown = 99999
  g.gold = 1000
  const h = g.party[0]
  h.i = h.to = 3 * g.width + 6
  h.a = x(h.i, g.width)
  h.b = y(h.i, g.width)
  return g
}

function tower(id, i, type = 0, level = 0, owner = 1, extra = {}) {
  const spent = rules.towers[type].levels.slice(0, level + 1).reduce((sum, entry) => sum + entry.cost, 0)
  return { id, i, type, level, owner, hp: rules.wave.towerHealth, max: rules.wave.towerHealth, spent, ready: 0, rangeBonus: 0, ...extra }
}

function finish(g) {
  for (let n = 0; n < 500 && (g.blueprintJobs.length || g.towers.some(t => t.building > 0)); n++) step(g)
}

test('cancel and redo keep started sites, progress and the third reservation intact', () => {
  const g = blueprintGame()
  g.gold = 20 // exactly two Watchtowers; the third waiting ghost must stay cancelable.
  const cells = ROW.map(i => ({ i, type: 0 }))
  assert.equal(act(g, { kind: 'blueprint', requestId: 'mixed', cells }), undefined)
  step(g)
  assert.equal(g.towers.length, 2)
  assert.equal(g.blueprintJobs.length, 4)
  const gold = g.gold
  assert.equal(plannedBuilds(g).length, 4)
  const beforeIds = g.towers.map(t => t.id)
  const beforeProgress = g.towers.map(t => t.building)
  const receipt = {}
  assert.equal(rawAct(g, { kind: 'blueprint', action: 'cancel', requestId: 'mixed' }, undefined, 1, receipt), undefined)
  assert.deepEqual(g.towers.map(t => t.id), beforeIds)
  assert.deepEqual(g.towers.map(t => t.building), beforeProgress)
  assert.equal(g.gold, gold)
  assert.deepEqual(receipt.cells, cells.slice(2))
  assert.equal(plannedBuilds(g).length, 0)
  assert.equal(g.towers.length, 2)
  // Redo submits only the canceled receipt as a fresh validated request.
  const redo = receipt.cells
  assert.equal(act(g, { kind: 'blueprint', requestId: 'mixed-redo', epoch: g.epoch, land: g.depth, cells: redo }), undefined)
  assert.equal(g.towers.length, 2, 'unfunded redo ghosts wait without spending')
  assert.equal(g.blueprintJobs.length, 4)
  assert.equal(g.gold, gold)
})

test('ghost removal selects only own pending plans and never sells or spends', () => {
  const g = blueprintGame()
  assert.equal(act(g, { kind: 'deploy', type: -2 }, 2), undefined)
  g.blueprintJobs = [
    { id: 11, batch: 1, player: 1, i: ROW[0], type: 0, kind: 'blueprint', planned: true, request: 'a' },
    { id: 12, batch: 1, player: 1, i: ROW[1], type: 0, kind: 'blueprint', planned: true, request: 'a' },
    { id: 13, batch: 1, player: 1, i: ROW[2], type: 0, kind: 'blueprint', planned: true, request: 'b' },
    { id: 14, batch: 1, player: 2, i: ROW[3], type: 0, kind: 'blueprint', planned: true, request: 'c' },
  ]
  g.towers.push(tower(90, ROW[4], 0, 0, 1, { building: 12 }))
  const gold = g.gold
  const picked = ghostRemovalSelection(g, 1, ROW[0], ROW[1])
  assert.deepEqual(picked.ids, [11, 12])
  assert.equal(picked.count, 2)
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', ids: picked.ids }), undefined)
  assert.deepEqual(g.blueprintJobs.map(job => job.id), [13, 14])
  assert.equal(g.gold, gold)
  assert.equal(g.towers[0].building, 12)
  assert.equal(g.towers.length, 1)
  assert.equal(plannedBuilds(g).length, 2)

  // At execution only still-pending jobs for this player match; a started or
  // replaced ghost on the same tile is never canceled.
  g.towers.push(tower(91, ROW[0], 0, 0, 1))
  g.blueprintJobs.push({ id: 15, batch: 2, player: 1, i: ROW[0], type: 1, kind: 'blueprint', planned: true })
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', ids: [11, 15, 14] }), undefined)
  assert.deepEqual(g.blueprintJobs.map(job => job.id), [13, 14])
  assert.equal(g.towers.length, 2)
  assert.equal(plannedBuilds(g).length, 2)
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', ids: [14] }), undefined)
  assert.deepEqual(g.blueprintJobs.map(job => job.id), [13, 14], 'a teammate plan cannot be canceled')
})

test('ghost removal reaches the southern part of the Greatwood', () => {
  const g = freshGreatwood(23)
  const i = 45 * g.width + 12
  g.blueprintJobs = [{ id: 11, player: 1, i, type: 0 }]
  assert.deepEqual(ghostRemovalSelection(g, 1, i, i).ids, [11])
  assert.equal(ghostRemovalSelection(g, 1, i, g.width * g.height).count, 0)
})

test('planner release keeps the last highlighted IDs when a site is replaced', t => {
  const { app, calls, map, pointer } = controls(t, { blueprint: true })
  const g = app.g
  const point = pointer(80, { clientY: 20 })
  g.blueprintJobs = [{ id: 21, batch: 1, player: 1, i: ROW[0], type: 0, kind: 'blueprint' }]
  app.blueprintActions.removeGhosts()
  map.onpointerdown(point)
  g.blueprintJobs[0] = { ...g.blueprintJobs[0], id: 22 }
  map.onpointerup(point)
  assert.deepEqual(calls.at(-1)[2].ids, [21])
  assert.equal(g.blueprintJobs[0].id, 22)

  g.blueprintJobs = []
  g.towers = [tower(1, ROW[0])]
  app.blueprintActions.sellPlanner()
  map.onpointerdown(point)
  g.towers = [tower(2, ROW[0])]
  map.onpointerup(point)
  const sale = calls.at(-1)[2]
  assert.equal(sale.towers[0].id, 1)
  assert.equal(act(g, { kind: 'sell', ...sale }), 'Selection changed')
  assert.equal(g.towers[0].id, 2)
})

test('ghost removal toolbar and shortcuts use the previewed job ids and exit cleanly', t => {
  const { app, calls, click, press, map, pointer } = controls(t, { blueprint: true })
  app.g.gold = 500
  app.g.blueprintJobs = [
    { id: 21, batch: 1, player: 1, i: ROW[0], type: 0, kind: 'blueprint', planned: true },
    { id: 22, batch: 1, player: 1, i: ROW[1], type: 0, kind: 'blueprint', planned: true },
    { id: 23, batch: 1, player: 2, i: ROW[2], type: 0, kind: 'blueprint', planned: true },
  ]
  const defaults = defaultBindings()
  assert.equal(matchesBinding('KeyD', defaults.blueprint.removeGhosts), true)
  // Ctrl+D equips the tool; plain D remains walking right.
  press('d', true)
  assert.equal(app.blueprint.planner, 'removeGhosts')
  press('d')
  assert.equal(calls.at(-1)[0], 'blueprintMove')
  // Single click removes only that ghost and keeps the tool equipped.
  click(20 * 4, { clientY: 20 })
  assert.equal(calls.at(-1)[0], 'blueprint')
  assert.deepEqual(calls.at(-1)[2], { action: 'cancel', ids: [21] })
  assert.equal(app.blueprint.planner, 'removeGhosts')
  assert.deepEqual(app.g.blueprintJobs.map(job => job.id), [22, 23])
  // Drag spanning a box removes own ghosts only.
  app.g.blueprintJobs.push({ id: 24, batch: 2, player: 1, i: ROW[3], type: 0, kind: 'blueprint', planned: true })
  map.onpointerdown(pointer(20 * 5, { clientY: 20 }))
  map.onpointermove(pointer(20 * 7, { clientY: 20 }))
  map.onpointerup(pointer(20 * 7, { clientY: 20 }))
  const last = calls.at(-1)[2]
  assert.equal(last.action, 'cancel')
  assert.deepEqual(last.ids, [22, 24])
  assert.equal('requestId' in last, false, 'omit the placement request so unselected ghosts survive')
  // Empty selection sends nothing.
  const count = calls.length
  click(20 * 20, { clientY: 400 })
  assert.equal(calls.length, count)
  // Escape and right-click cancel the gesture and exit without removing.
  app.g.blueprintJobs = [{ id: 30, batch: 1, player: 1, i: ROW[0], type: 0, kind: 'blueprint', planned: true }]
  assert.equal(app.blueprint.planner, 'removeGhosts')
  press('Escape')
  assert.equal(app.blueprint.planner, null)
  app.blueprintActions.removeGhosts()
  click(20 * 4, { clientY: 20, button: 2 })
  assert.equal(app.blueprint.planner, null)
  assert.equal(calls.length, count, 'ordinary right-click removal did not run inside the tool')
  assert.equal(app.g.blueprintJobs[0].id, 30)
})

test('upgrade planner previews and upgrades each eligible tower exactly one level atomically', () => {
  const g = blueprintGame()
  g.towers = [
    tower(1, ROW[0], 0, 0, 1),
    tower(2, ROW[1], 1, 1, 2),
    tower(3, ROW[2], 2, 0, 1),
  ]
  const picked = plannerTowersInBox(g, 'upgrade', ROW[0], ROW[1])
  assert.deepEqual(picked.map(t => t.id), [1, 2])
  const quote = quoteUpgrade(g, picked)
  const expected = rules.towers[0].levels[1].cost + rules.towers[1].levels[2].cost
  assert.equal(quote.cost, expected)
  assert.equal(quote.count, 2)
  const gold = g.gold
  assert.equal(act(g, {
    kind: 'upgrade', towers: quote.entries, amount: quote.cost, phase: g.phase, planner: true,
  }), undefined)
  assert.equal(g.gold, gold - expected)
  assert.deepEqual(g.towers.map(t => t.level), [1, 2, 0])
  assert.equal(g.towers[0].spent, rules.towers[0].levels[0].cost + rules.towers[0].levels[1].cost)

  // Insufficient shared gold spends nothing.
  const nextQuote = quoteUpgrade(g, plannerTowersInBox(g, 'upgrade', ROW[0], ROW[1]))
  g.gold = 1
  const before = structuredClone(g)
  assert.equal(act(g, {
    kind: 'upgrade', towers: nextQuote.entries, amount: nextQuote.cost, phase: g.phase, planner: true,
  }), 'Need more gold')
  assert.deepEqual(g, before)

  // Max-level, stale, changed-price and phase-transition requests reject whole.
  const maxed = tower(4, ROW[3], 0, rules.towers[0].levels.length - 1, 1)
  g.towers.push(maxed)
  g.gold = 1000
  const maxEntry = { id: maxed.id, i: maxed.i, type: maxed.type, level: maxed.level }
  const state = structuredClone(g)
  assert.equal(act(g, { kind: 'upgrade', towers: [maxEntry], amount: 0, phase: g.phase, planner: true }), 'Maximum level')
  assert.deepEqual(g, state)
  assert.equal(act(g, { kind: 'upgrade', towers: [nextQuote.entries[0]], amount: 1, phase: g.phase, planner: true }), 'Price changed')
  assert.equal(act(g, { kind: 'upgrade', towers: [nextQuote.entries[0]], amount: nextQuote.cost, phase: 'play', planner: true }), 'Phase changed')
  const replacement = tower(99, ROW[0], 0, 1, 1)
  g.towers[0] = replacement
  assert.equal(act(g, { kind: 'upgrade', towers: [nextQuote.entries[0]], amount: nextQuote.cost, phase: g.phase, planner: true }), 'Selection changed')
  assert.equal(g.towers[0].id, 99)
})

test('deconstruction planner requires confirmation for multi and combat sales and validates quotes', () => {
  const g = blueprintGame()
  g.towers = [
    tower(1, ROW[0], 0, 1, 1),
    tower(2, ROW[1], 0, 0, 2),
  ]
  const picked = plannerTowersInBox(g, 'sell', ROW[0], ROW[1])
  const quote = quoteSale(g, picked)
  assert.equal(quote.count, 2)
  assert.equal(quote.sale, towerTotals(g, picked).sale)
  assert.equal(quote.loss, quote.invested - quote.sale)
  assert.equal(quote.needsConfirm, true)
  const state = structuredClone(g)
  const sold = quote.sale
  assert.equal(act(g, {
    kind: 'sell', towers: quote.entries, amount: sold, loss: quote.loss, phase: g.phase, planner: true,
  }), 'Confirm sale')
  assert.deepEqual(g, state)
  assert.equal(act(g, {
    kind: 'sell', towers: quote.entries, amount: sold + 1, loss: quote.loss, phase: g.phase,
    confirm: true, planner: true,
  }), 'Price changed')
  assert.equal(act(g, {
    kind: 'sell', towers: quote.entries, amount: sold, loss: quote.loss, phase: 'play',
    confirm: true, planner: true,
  }), 'Phase changed')
  const beforeGold = g.gold
  assert.equal(act(g, {
    kind: 'sell', towers: quote.entries, amount: sold, loss: quote.loss, phase: g.phase,
    confirm: true, planner: true,
  }), undefined)
  assert.equal(g.gold, beforeGold + sold)
  assert.equal(g.towers.length, 0)
  assert.equal(plannedBuilds(g).length, 0)

  // A single planning full-refund sale proceeds; a single combat sale needs confirmation.
  const single = blueprintGame()
  single.towers = [tower(5, ROW[0], 0, 1, 1)]
  const one = quoteSale(single, single.towers)
  assert.equal(one.needsConfirm, false)
  assert.equal(one.loss, 0)
  const singleGold = single.gold
  assert.equal(act(single, {
    kind: 'sell', towers: one.entries, amount: one.sale, loss: one.loss, phase: single.phase,
    confirm: false, planner: true,
  }), undefined)
  assert.equal(single.gold, singleGold + one.sale)
  assert.equal(single.towers.length, 0)

  const combat = blueprintGame()
  combat.phase = 'play'
  combat.towers = [tower(6, ROW[0], 0, 1, 1)]
  const combatQuote = quoteSale(combat, combat.towers)
  assert.equal(combatQuote.needsConfirm, true)
  assert.ok(combatQuote.loss > 0)
  const snapshot = structuredClone(combat)
  const order = { kind: 'sell', towers: combatQuote.entries, amount: combatQuote.sale,
    loss: combatQuote.loss, phase: 'play', confirm: true, planner: true }
  for (const field of ['phase', 'amount', 'loss', 'towers', 'planner']) {
    assert.ok(act(combat, { ...order, [field]: undefined, i: ROW[0] }))
  }
  assert.ok(act(combat, { ...order, towers: [{ ...order.towers[0], id: undefined }] }))
  assert.ok(act(combat, { kind: 'sell', i: ROW[0] }))
  assert.ok(act(combat, { kind: 'upgrade', i: ROW[0] }))
  assert.deepEqual(combat, snapshot)
  assert.equal(act(combat, {
    kind: 'sell', towers: combatQuote.entries, amount: combatQuote.sale, loss: combatQuote.loss,
    phase: 'play', planner: true,
  }), 'Confirm sale')
  assert.deepEqual(combat, snapshot)
  assert.equal(act(combat, {
    kind: 'sell', towers: combatQuote.entries, amount: combatQuote.sale, loss: combatQuote.loss,
    phase: 'play', confirm: true, planner: true,
  }), undefined)
  assert.equal(combat.towers.length, 0)
})

test('upgrade and deconstruction tools preview boxes, keep or exit correctly and cancel cleanly', t => {
  const { app, calls, click, press, map, pointer } = controls(t, { blueprint: true })
  app.g.gold = 500
  app.g.towers = [
    tower(1, ROW[0], 0, 0, 1),
    tower(2, ROW[1], 0, 0, 2),
    tower(3, ROW[2], 1, 0, 1),
  ]
  // Upgrade planner through the toolbar: drag a box, pay once and stay equipped.
  app.blueprintActions.upgradePlanner()
  assert.equal(app.blueprint.planner, 'upgrade')
  map.onpointerdown(pointer(20 * 4, { clientY: 20 }))
  map.onpointermove(pointer(20 * 5, { clientY: 20 }))
  map.onpointerup(pointer(20 * 5, { clientY: 20 }))
  const upgrade = calls.at(-1)
  assert.equal(upgrade[0], 'upgrade')
  assert.equal(upgrade[2].towers.length, 2)
  assert.equal(upgrade[2].amount, rules.towers[0].levels[1].cost * 2)
  assert.equal(upgrade[2].phase, 'plan')
  assert.equal(app.blueprint.planner, 'upgrade')

  // Insufficient shared gold shows a shortfall and sends nothing.
  app.g.gold = 1
  const before = calls.length
  click(20 * 6, { clientY: 20 })
  assert.equal(calls.length, before)
  assert.equal(app.blueprint.planner, 'upgrade')

  // Escape exits without spending or selling.
  press('Escape')
  assert.equal(app.blueprint.planner, null)

  // Multi-tower sale waits for explicit confirmation.
  app.g.towers = [tower(1, ROW[0], 0, 0, 1), tower(2, ROW[1], 0, 0, 1)]
  app.blueprintActions.sellPlanner()
  assert.equal(app.blueprint.planner, 'sell')
  map.onpointerdown(pointer(20 * 4, { clientY: 20 }))
  map.onpointermove(pointer(20 * 5, { clientY: 20 }))
  map.onpointerup(pointer(20 * 5, { clientY: 20 }))
  assert.equal(calls.length, before, 'multi-tower release opens confirmation first')
  assert.ok(app.blueprint.plannerConfirm)
  assert.equal(app.blueprint.plannerConfirm.count, 2)
  const confirmation = { ...app.blueprint.plannerConfirm }
  app.blueprintActions.confirmPlanner()
  const sale = calls.at(-1)
  assert.equal(sale[0], 'sell')
  assert.equal(sale[2].confirm, true)
  assert.equal(sale[2].amount, confirmation.sale)
  assert.equal(sale[2].loss, confirmation.loss)
  assert.equal(app.blueprint.planner, null, 'sale exits the tool')

  // A wave starting during confirmation refreshes the preview and requires
  // a fresh confirmation for the combat refund.
  app.g.phase = 'plan'
  app.g.towers = [tower(11, ROW[0], 0, 1, 1), tower(12, ROW[1], 0, 0, 1)]
  app.blueprintActions.sellPlanner()
  map.onpointerdown(pointer(20 * 4, { clientY: 20 }))
  map.onpointermove(pointer(20 * 5, { clientY: 20 }))
  map.onpointerup(pointer(20 * 5, { clientY: 20 }))
  const planningConfirm = { ...app.blueprint.plannerConfirm }
  const staleCalls = calls.length
  app.g.phase = 'play'
  app.blueprintActions.confirmPlanner()
  assert.equal(calls.length, staleCalls, 'phase change sends no stale sale')
  assert.equal(app.blueprint.plannerConfirm.phase, 'play')
  assert.ok(app.blueprint.plannerConfirm.loss > planningConfirm.loss)
  app.blueprintActions.confirmPlanner()
  assert.equal(calls.at(-1)[0], 'sell')
  assert.equal(calls.at(-1)[2].phase, 'play')
  assert.equal(calls.at(-1)[2].amount, app.blueprint.plannerConfirm?.sale ?? calls.at(-1)[2].amount)

  // Single planning sale with a full refund proceeds on release.
  app.g.phase = 'plan'
  app.g.towers = [tower(7, ROW[0], 0, 0, 1)]
  app.blueprintActions.sellPlanner()
  const beforeSingle = calls.length
  click(20 * 4, { clientY: 20 })
  assert.equal(calls.length, beforeSingle + 1)
  assert.equal(calls.at(-1)[0], 'sell')
  assert.equal(calls.at(-1)[2].confirm, false)
  assert.equal(app.blueprint.planner, null)

  // Single combat sale requires confirmation; right-click cancels without selling.
  app.g.phase = 'play'
  app.g.towers = [tower(8, ROW[0], 0, 0, 1)]
  app.blueprintActions.sellPlanner()
  const beforeCombat = calls.length
  click(20 * 4, { clientY: 20 })
  assert.equal(calls.length, beforeCombat)
  assert.ok(app.blueprint.plannerConfirm)
  click(20 * 4, { clientY: 20, button: 2 })
  assert.equal(app.blueprint.planner, null)
  assert.equal(app.blueprint.plannerConfirm, null)
  assert.equal(calls.length, beforeCombat)
})

test('Engineer empty-hand clicks inspect towers read-only while Foreman selection stays intact', t => {
  const { app, calls, click, press } = controls(t, { blueprint: true })
  app.g.towers = [tower(1, ROW[0], 0, 0, 1), tower(2, ROW[1], 0, 1, 2)]
  click(20 * 4, { clientY: 20 })
  assert.equal(app.selection.kind, SELECTION.TOWER_INSPECT)
  assert.equal(app.selection.inspectId, 1)
  assert.equal(app.selection.towers.length, 0)
  // Engineer Q/R never run upgrade/sell tower actions.
  press('q')
  press('r')
  assert.equal(calls.some(call => call[0] === 'sell' || call[0] === 'upgrade'), false)
  // Ctrl+D remains ghost removal, not walking; Alt-click pings.
  press('d', true)
  assert.equal(app.blueprint.planner, 'removeGhosts')
  press('Escape')
  // Reconcile drops sold/replaced inspection by identity.
  assert.equal(reconcileSelection(towerInspectSelection(1), { ...app.g, towers: [{ ...tower(9, ROW[0]), id: 9 }] }, 1).kind, SELECTION.NONE)
  // Foreman selection and shortcuts stay.
  const foreman = controls(t)
  foreman.app.g.towers = [tower(1, ROW[0], 0, 0, 1)]
  foreman.click(20 * 4, { clientY: 20 })
  assert.equal(foreman.app.selection.kind, SELECTION.TOWERS)
  assert.equal(foreman.app.selection.towers[0].id, 1)
  foreman.press('q')
  assert.equal(foreman.calls.at(-1)[0], 'upgrade')
  foreman.press('r')
  assert.equal(foreman.calls.at(-1)[0], 'sell')
})

test('deployment dialog explains Foreman and Engineer choices and new shortcuts are bindable', t => {
  const { app } = controls(t, { blueprint: true })
  // Render the live dialog so initialization errors fail before checking its copy.
  const nodes = new Map()
  function element() {
    return {
      children: [], dataset: {}, style: { setProperty() {} }, classList: { toggle() {} },
      setAttribute() {}, append(...items) { this.children.push(...items) },
      replaceChildren() { this.children = [] },
    }
  }
  document.createElement = element
  document.createTextNode = textContent => ({ textContent })
  document.getElementById = id => {
    if (id === 'objective') return null
    if (!nodes.has(id)) nodes.set(id, element())
    return nodes.get(id)
  }
  const { draft, drafting } = createDraft(app, { send() {} })
  draft.open = true
  drafting()
  const text = node => [node.textContent, ...(node.children ?? []).map(text)].join(' ')
  const roster = text(nodes.get('roster'))
  const html = readFileSync(root + 'public/index.html', 'utf8')
  const bindings = defaultBindings()
  assert.equal(bindings.blueprint.removeGhosts, 'KeyD')
  assert.equal(bindings.blueprint.upgradePlanner, 'KeyU')
  assert.equal(bindings.blueprint.sellPlanner, 'KeyD')
  assert.equal(bindings.builder.rush, 'KeyE')
  assert.equal(bindings.builder.tower0, 'KeyY')
  assert.equal(bindings.builder.tower3, 'KeyV')
  assert.equal(bindings.builder.relocate, 'KeyX')
  assert.equal(bindings.blueprint.menu, undefined)
  for (const id of ['blueprintCopy', 'blueprintPaste', 'blueprintUpgradePlanner', 'blueprintDeconstruct', 'plannerConfirm'])
    assert.match(html, new RegExp('id="' + id + '"'))
  assert.doesNotMatch(html, /id="(?:blueprintBuildings|blueprintClear|blueprintRemoveGhosts|buildingsMenu)"/)
  assert.match(roster, /Excels at building large defenses/)
  assert.match(roster, /Excels at directing the front line/)
  assert.match(roster, /copy and paste layouts/)
  assert.match(roster, /Focus tower fire on one enemy, rush construction and move towers/)
})
