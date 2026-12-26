import test from 'node:test'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCatalog } from './catalog.mjs'
import { configure } from './public/config.js'
import { fresh, freshThreeWatches, act as rawAct, step } from './public/game.js'
import { createHud } from './public/hud.js'
import { createBlueprintLocalState, patternFromCells } from './public/blueprint.js'
import { START, x, y } from './public/world.js'
import { blueprintPreviewFor } from './public/blueprint-ui.js'
import { controls } from './tests/input.mjs'
configure(readCatalog())

const act = (g, command, player = 1) => rawAct(g, command, undefined, player)

const root = fileURLToPath(new URL('.', import.meta.url))

const cellsOf = (tiles, type = 0) => tiles.map(i => ({ i, type }))

function fakeHudDom(t) {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const elements = new Map()
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super()
      this.tagName = tag.toUpperCase()
      this.children = []
      this.dataset = {}
      this.style = { setProperty() {} }
      this.attributes = {}
      this.className = ''
      this.textContent = ''
      this.innerHTML = ''
      this.disabled = false
      this.hidden = false
      this.parentElement = { title: '' }
      this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false } }
    }
    setAttribute(name, value) { this.attributes[name] = String(value) }
    getAttribute(name) { return this.attributes[name] ?? null }
    removeAttribute(name) { delete this.attributes[name] }
    append(...nodes) { this.children.push(...nodes) }
    replaceChildren(...nodes) { this.children = [...nodes] }
    querySelector() { return this.children[0] ?? new Element() }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 } }
  }
  const document = Object.assign(new EventTarget(), {
    getElementById(id) {
      if (!html.includes(`id="${id}"`)) return null
      if (!elements.has(id)) elements.set(id, Object.assign(new Element(), { id }))
      return elements.get(id)
    },
    querySelector: () => null,
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: String(text) }),
    elementFromPoint: () => elements.get('map') ?? null,
  })
  const window = new EventTarget()
  for (const [key, value] of Object.entries({ document, window, Element, HTMLElement: Element })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  return { elements }
}

function blueprintHud(g, openDraft) {
  const app = {
    g, seat: 1, online: true, selection: { kind: 'none', towers: [], worker: null, inspectId: null },
    keys: new Set(), arrows: new Set(),
    bindingLabel: (role, id) => ({
      copy: 'C', paste: 'V', upgradePlanner: 'U', sellPlanner: 'D',
      pick: 'Q', up: 'W', left: 'A', down: 'S', right: 'D',
    })[id] ?? '?',
  }
  const hud = createHud(app, { send() {}, toast() {}, drafting() {}, openDraft })
  hud.refreshCatalog()
  return { app, hud }
}

function standNearRow(g, h = g.party[0]) {
  h.i = h.to = 3 * g.width + 6
  h.a = x(h.i, g.width)
  h.b = y(h.i, g.width)
}

test('empty-hand Blueprint repair uses the nearby structure command', t => {
  const { app, calls, click } = controls(t, { blueprint: true })
  app.g.allies = [{ id: 8, i: START + 10, structure: 'Tower', hp: 20, max: 40 }]
  click(200, { button: 2 })
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [['repair', null]])
  assert.equal(calls[0][2].id, 8)
  assert.ok(Number.isInteger(calls[0][2].seq))
})

test('blueprint UI exposes the icon bar, tools and live controls without status labels', () => {
  const html = readFileSync(root + 'public/index.html', 'utf8')
  const hud = readFileSync(root + 'public/hud.js', 'utf8')
  const input = readFileSync(root + 'public/input.js', 'utf8')
  const art = readFileSync(root + 'public/art.js', 'utf8')
  const css = readFileSync(root + 'public/styles/commands.css', 'utf8')
  for (const id of ['blueprintBar', 'blueprintQuickbar', 'blueprintTools', 'blueprintCopy', 'blueprintPaste',
    'blueprintUpgradePlanner', 'blueprintDeconstruct'])
    assert.match(html, new RegExp('id="' + id + '"'))
  for (const id of ['blueprintCommands', 'blueprintBuildings', 'blueprintClear',
    'blueprintRemoveGhosts', 'blueprintRobots', 'buildingsMenu', 'buildingsGrid', 'plannerConfirm',
    'blueprintStatus', 'workerStatus'])
    assert.doesNotMatch(html, new RegExp('id="' + id + '"'))
  const healthAt = html.indexOf('id="healthBar"')
  const barAt = html.indexOf('id="blueprintBar"')
  const xpAt = html.indexOf('id="xpTrack"')
  assert.ok(healthAt > 0 && barAt > healthAt && barAt < xpAt, 'blueprint bar sits directly right of the health bar')
  const tools = html.slice(html.indexOf('id="blueprintTools"'), html.indexOf('</div>', html.indexOf('id="blueprintTools"')))
  assert.equal((tools.match(/<button\b/g) ?? []).length, 4, 'copy, paste, upgrade and delete fill a 2x2 grid')
  assert.deepEqual([...tools.matchAll(/id="(blueprint(?:Copy|Paste|UpgradePlanner|Deconstruct))"/g)].map(match => match[1]),
    ['blueprintCopy', 'blueprintPaste', 'blueprintUpgradePlanner', 'blueprintDeconstruct'])
  assert.match(tools, /id="blueprintCopy"[\s\S]*class="blueprint-tool clipboard copy"/)
  assert.match(tools, /id="blueprintPaste"[\s\S]*class="blueprint-tool clipboard paste"/)
  assert.match(tools, /id="blueprintUpgradePlanner"[\s\S]*class="blueprint-tool upgrade"/)
  assert.match(tools, /id="blueprintDeconstruct"[\s\S]*class="blueprint-tool delete"/)
  assert.match(css, /#blueprintQuickbar\s*\{[^}]*repeat\(6,\s*var\(--slot\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*var\(--item-size\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*grid-template-rows:\s*repeat\(2,\s*var\(--item-size\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*gap:\s*var\(--item-gap\)/s)
  assert.match(css, /#blueprintTools button\.blueprint-tool\s*\{[^}]*background:\s*transparent/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.clipboard\s*\{[^}]*color:\s*#b8c2c7/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.upgrade\s*\{[^}]*color:\s*#8bff7f/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.delete\s*\{[^}]*color:\s*#ff857d/s)
  assert.doesNotMatch(css, /\.blueprint-tool\.(?:clipboard|upgrade|delete)\s*\{[^}]*linear-gradient/s)
  assert.doesNotMatch(hud, /blueprintWalkHint|copyDragBox|upgradeToolHint|deconstructToolHint/)
  assert.doesNotMatch(hud, /updateBlueprintPreview|updateWorkerPreview|blueprintHandText|blueprintStatus|workerStatus/)
  assert.doesNotMatch(css, /#(?:blueprintStatus|workerStatus)/)
  assert.doesNotMatch(input, /input\.copyLayout|input\.upgradeToolHint|input\.deconstructToolHint|input\.removeGhostsTool/)
  assert.match(art, /blueprint\?\.kind === 'planner'/)
  assert.match(art, /drawCopyBox\(g, view, box, palette\.frame\)/)
  assert.doesNotMatch(html, /id="newRunBlueprint"/)
  for (const id of ['createRun', 'createRunForm', 'newRunWorlds'])
    assert.match(html, new RegExp('id="' + id + '"'))
  assert.match(html, /name="newRunMode"/)
  assert.match(hud, /renderBlueprintQuickbar/)
  assert.doesNotMatch(hud, /renderBlueprintMenu/)
  assert.match(input, /startBlueprintCopy/)
  assert.match(input, /blueprintWheel/)
  assert.match(input, /finishBlueprintPointer/)
  assert.match(art, /blueprint\?\.cells/)
  assert.match(input, /GAME_SURFACE_SELECTOR/)
  const draft = readFileSync(root + 'public/draft.js', 'utf8')
  assert.match(draft, /isBlueprint/)
  assert.match(draft, /BUILDING|Buildings|Blueprint/)
})

test('blueprint quickbar always has six slots and reacts to the Watch trade choice', t => {
  const { elements } = fakeHudDom(t)
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  blueprintHud(g)
  let buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.deepEqual(buttons.slice(0, 4).map(button => button.dataset.index), ['0', '1', '2', '3'])
  assert.deepEqual(buttons.slice(0, 4).map(button => /<kbd>(\d+)<\/kbd>/.exec(button.innerHTML)?.[1]),
    ['1', '2', '3', '4'])
  assert.ok(buttons.slice(4).every(button => button.disabled && button.className === 'empty'))
  assert.deepEqual(buttons.slice(4).map(button => button.children[0]?.textContent), ['5', '6'])

  const tw = freshThreeWatches(11)
  assert.equal(act(tw, { kind: 'deploy', type: -2 }), undefined)
  tw.hero = tw.party[0]
  let opened = 0
  const { hud } = blueprintHud(tw, () => { opened++ })
  buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.equal(buttons[4].className, 'choose-trade')
  assert.equal(buttons[4].dataset.chooseTrade, 'true')
  assert.match(buttons[4].textContent, /Wachberuf wählen/i)
  buttons[4].onclick()
  assert.equal(opened, 1)
  assert.ok(buttons[5].disabled && buttons[5].className === 'empty')
  assert.equal(buttons[5].children[0].textContent, '6')

  assert.equal(act(tw, { kind: 'trade', type: 'rigger' }), undefined)
  hud.refreshCatalog()
  buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.deepEqual(buttons.slice(4).map(button => button.dataset.index), ['4', '5'])
  assert.match(buttons[4].dataset.description, /Dornenranke[\s\S]*\(5\)/)
  assert.match(buttons[5].dataset.description, /Knotenpfosten[\s\S]*\(6\)/)
  assert.deepEqual(buttons.slice(4).map(button => /<kbd>(\d+)<\/kbd>/.exec(button.innerHTML)?.[1]),
    ['5', '6'])
})

test('Blueprint tool hover texts show each modifier once', t => {
  const { elements } = fakeHudDom(t)
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  const { app, hud } = blueprintHud(g)
  app.blueprint = createBlueprintLocalState()
  hud.update()
  assert.equal(elements.get('blueprintCopy').title, 'Rechteckiges Layout kopieren (Strg+C)')
  assert.equal(elements.get('blueprintPaste').title, 'Zuletzt kopiertes Layout einfügen (Strg+V)')
  assert.equal(elements.get('blueprintUpgradePlanner').title, 'Türme aufwerten · klicken oder Rahmen ziehen (Alt+U)')
  assert.equal(elements.get('blueprintUpgradePlanner').getAttribute('aria-label'), 'Upgrade-Tool (Alt+U)')
  assert.equal(elements.get('blueprintDeconstruct').title, 'Türme löschen · klicken oder Rahmen ziehen (Alt+D)')
  assert.equal(elements.get('blueprintDeconstruct').getAttribute('aria-label'), 'Löschen (Alt+D)')
})

test('Blueprint number keys 1-6 map to fixed slots and 5 opens the trade choice while undecided', t => {
  let opened = 0
  const { app, press } = controls(t, { blueprint: true, openDraft: () => { opened++ } })
  const g = freshThreeWatches(11)
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  app.g = g
  press('5')
  assert.equal(opened, 1)
  assert.equal(app.blueprint.hand, null)
  press('6')
  assert.equal(app.blueprint.hand, null)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  press('5')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 4 })
  press('6')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 5 })
  press('4')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 3 })
  press('7')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 3 })
  press('e')
  assert.equal(app.menu, null)
})

test('blueprint pointer controls stamp, paint, copy, paste, transform, undo and walk', async t => {
  const { app, calls, click, press, move, window, map, pointer } = controls(t, { blueprint: true })
  // E is unbound; the fixed quickbar equips directly.
  press('e')
  assert.ok(!app.menu)
  assert.equal(app.blueprint.hand, null)
  app.blueprintActions.equip(0)
  assert.equal(app.menu, null)
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 0 })
  assert.equal(calls.length, 0, 'choosing a building type does not build')

  // Single click on open ground stamps one tile; drag paints a continuous row.
  const y1 = 20 // row 1, col 4 = x 80
  click(80, { clientY: y1 })
  assert.equal(calls.at(-1)[0], 'blueprint')
  assert.equal(calls.at(-1)[2].cells.length, 1)
  const firstBatch = calls.length
  map.onpointerdown(pointer(80, { clientY: y1 }))
  map.onpointermove(pointer(180, { clientY: y1 }))
  map.onpointerup(pointer(180, { clientY: y1 }))
  assert.equal(calls.length, firstBatch + 1)
  assert.equal(calls.at(-1)[2].cells.length, 6, 'dragging interpolates the whole row and one batch')
  assert.equal(app.blueprint.hand.kind, 'type', 'the tool stays equipped')

  // Quickbar number, Q clears, Q over a tower picks its type.
  app.g.towers.push({ id: 777, i: 1 * 31 + 4, type: 1, level: 0, hp: 10, max: 10, spent: 16, owner: 1 })
  press('q')
  assert.equal(app.blueprint.hand, null)
  move(80)
  window.dispatchEvent(Object.assign(new Event('pointermove'), pointer(80, { clientY: y1 })))
  // Pick directly using pointer snapshot.
  app.pointer = { clientX: 80, clientY: y1 }
  press('q')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 })
  press('2')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 })
  press('5')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 }, 'empty trade slots do nothing')

  // Copy box captures standing towers and ghost plans, dedupes and holds the layout.
  app.g.towers = [{ id: 1, i: 1 * 31 + 4, type: 0, level: 2, hp: 10, max: 10, spent: 30, owner: 1 },
    { id: 2, i: 1 * 31 + 6, type: 1, level: 0, hp: 10, max: 10, spent: 16, owner: 2 }]
  app.g.blueprintJobs = [{ id: 8, batch: 1, player: 2, i: 1 * 31 + 5, type: 0, kind: 'blueprint', planned: true }]
  press('c', true)
  assert.equal(app.blueprint.copyBox, true)
  map.onpointerdown(pointer(70, { clientY: 10 }))
  map.onpointermove(pointer(140, { clientY: 40 }))
  map.onpointerup(pointer(140, { clientY: 40 }))
  assert.equal(app.blueprint.copyBox, false)
  assert.equal(app.blueprint.hand.kind, 'layout')
  assert.equal(app.blueprint.hand.pattern.cells.length, 3)
  assert.equal(app.blueprint.history.length, 1)
  const copied = JSON.stringify(app.blueprint.hand.pattern)
  press('r')
  assert.notEqual(JSON.stringify(app.blueprint.hand.pattern), copied)
  press('r', false, true)
  assert.equal(JSON.stringify(app.blueprint.hand.pattern), copied, 'Shift+R reverses the quarter turn')
  press('h')
  assert.notEqual(JSON.stringify(app.blueprint.hand.pattern), copied)
  press('v', true)
  assert.equal(JSON.stringify(app.blueprint.hand.pattern), copied, 'Ctrl+V recalls latest layout')
  // Copies never store level/HP/owner metadata.
  assert.equal(/(level|owner|hp|spent)/.test(JSON.stringify(app.blueprint.hand.pattern)), false)

  // Stamp layout once, undo cancels only its unstarted ghosts, redo requests them fresh.
  map.onpointerdown(pointer(220, { clientY: 100 }))
  map.onpointermove(pointer(260, { clientY: 140 }))
  map.onpointerup(pointer(260, { clientY: 140 }))
  const stampCall = calls.at(-1)
  assert.equal(stampCall[0], 'blueprint')
  press('z', true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.at(-1)[2].action, 'cancel')
  assert.equal(calls.at(-1)[2].requestId, stampCall[2].requestId)
  press('z', true, true)
  assert.equal(calls.at(-1)[2].action, 'place')
  assert.notEqual(calls.at(-1)[2].requestId, stampCall[2].requestId)

  // RMB removes only an own pending ghost.
  app.g.blueprintJobs = [{ id: 12, batch: 3, player: 1, i: 1 * 31 + 8, type: 0, kind: 'blueprint', planned: true }]
  click(160, { clientY: 20, button: 2 })
  assert.deepEqual(calls.at(-1), ['blueprint', null, { action: 'remove', i: 1 * 31 + 8, jobId: 12 }])

})

test('Blueprint keeps turns, deduplicates backtracking and cancels HUD releases', t => {
  const { app, calls, press, map, pointer, window } = controls(t, { blueprint: true })
  press('1')
  assert.equal(app.menu, null)
  const at = (col, row) => pointer(20 * col, { clientY: 20 * row })
  map.onpointerdown(at(6, 1))
  map.onpointermove(at(8, 1))
  map.onpointermove(at(7, 1))
  map.onpointermove(at(7, 3))
  assert.equal(calls.length, 0)
  map.onpointerup(at(7, 3))
  assert.deepEqual(calls[0][2].cells, cellsOf([37, 38, 39, 69, 100]))
  map.onpointerdown(at(9, 1))
  map.onpointerup(at(90, 1))
  map.onpointerdown(at(9, 1))
  document.elementFromPoint = () => document.getElementById('blueprintCopy')
  map.onpointerup(at(9, 1))
  assert.equal(calls.length, 1)
  window.dispatchEvent(new Event('blur'))
  assert.ok(app.blueprint.undo)
  app.blueprintActions.clear()
  assert.equal(app.blueprint.hand, null)
})

test('Blueprint undo and redo only use ghosts canceled by the server', async t => {
  const { app, calls, press, map, pointer, click } = controls(t, { blueprint: true })
  press('1')
  map.onpointerdown(pointer(80, { clientY: 20 }))
  map.onpointerup(pointer(120, { clientY: 20 }))
  click(80, { clientY: 20, button: 2 })
  app.g.gold = 10
  standNearRow(app.g)
  step(app.g)
  assert.deepEqual(app.g.blueprintJobs.map(job => job.i), [37])
  await app.blueprintActions.undo()
  assert.deepEqual(app.blueprint.redo.cells, cellsOf([37]))
  press('z', true, true)
  assert.deepEqual(calls.at(-1)[2].cells, cellsOf([37]))
  click(120, { clientY: 20, button: 2 })
  await app.blueprintActions.undo()
  assert.equal(app.blueprint.redo, null)
})

test('camera movement during copy preserves the tile anchor and matches preview', t => {
  const { app, calls, press, map, pointer, view } = controls(t, { blueprint: true })
  const g = app.g
  g.towers = [{ i: 0, type: 0 }, { i: 2, type: 1 }, { i: 3, type: 0 }]
  g.blueprintJobs = [{ kind: 'blueprint', i: 33, type: 0, player: 2 }]
  press('c', true)
  map.onpointerdown(pointer(1, { clientY: 1 }))
  // Rotate the camera axes after the press and move the origin off screen.
  view.surfacePoint = (x, y) => [y / 20, 6 - x / 20]
  const end = pointer(100, { clientY: 40 })
  map.onpointermove(end)
  assert.equal(app.marquee, null)
  const { copy } = blueprintPreviewFor(g, app.blueprint, 33)
  assert.deepEqual([...copy.cells.keys()], [0, 2, 33])
  map.onpointerup(end)
  const pattern = patternFromCells([...copy.cells.values()], g.width)
  assert.deepEqual(app.blueprint.hand.pattern, pattern)
  assert.equal(calls.length, 0)
})

test('Blueprint builder locks the camera follow on its builder automatically', t => {
  const { app, input } = controls(t, { blueprint: true })
  assert.equal(input.followLocked(), false)
  assert.equal(input.focusTarget(1).kind, 'follow')
  assert.deepEqual([input.focusTarget(1).a, input.focusTarget(1).b], [app.g.hero.a, app.g.hero.b])
  app.g.hero.a += 1.5
  assert.equal(input.focusTarget(1).a, app.g.hero.a, 'the locked camera tracks the builder as it walks')
  assert.equal(input.focusTarget(1).kind, 'follow')
})

test('Blueprint WASD steers relative to the camera without clearing the hand or triggering clipboard actions', t => {
  const { app, calls, press, release, view, window } = controls(t, { blueprint: true })
  press('1')
  const hand = app.blueprint.hand
  press('w')
  assert.equal(calls.at(-1)[0], 'blueprintMove')
  assert.ok(calls.at(-1)[2].b < 0)
  press('a')
  assert.ok(calls.at(-1)[2].a < 0 && calls.at(-1)[2].b < 0)
  const direction = () => {
    const { seq, ...data } = calls.at(-1)[2]
    assert.ok(Number.isInteger(seq))
    return data
  }
  release('w')
  assert.equal(calls.at(-1)[2].b, 0)
  release('a')
  assert.deepEqual(direction(), { a: 0, b: 0 })
  view.ground = (x, y) => [y, -x]
  press('s')
  assert.deepEqual(direction(), { a: 1, b: 0 })
  press('d')
  assert.deepEqual(direction(), { a: 1, b: -1 })
  assert.equal(app.blueprint.hand, hand)
  assert.equal(app.blueprint.copyBox, false)
  document.getElementById('softwareCursor').classList = { remove() {} }
  window.onblur()
  assert.deepEqual(direction(), { a: 0, b: 0 })
  press('a')
  const walking = direction()
  press('e')
  assert.deepEqual(direction(), walking, 'E is unbound and does not clear a held walk key')
  assert.equal(app.menu, null)
  release('a')
  assert.deepEqual(direction(), { a: 0, b: 0 })
})

test('Blueprint controls keep modal and editable precedence and cancel held input', t => {
  const { app, calls, press, map, pointer, window } = controls(t, { blueprint: true })
  press('1')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 0 })
  const dialog = document.getElementById('howToPlay')
  dialog.open = true
  press('c', true)
  assert.equal(app.blueprint.copyBox, false, 'an open modal blocks Blueprint shortcuts')
  dialog.open = false
  press('w')
  const walking = calls.length
  assert.ok(calls.at(-1)[2].b < 0)
  // A pointer gesture is canceled on pointercancel and window blur.
  map.onpointerdown(pointer(80, { clientY: 20 }))
  assert.equal(app.blueprint.drag.kind, 'blueprint-paint')
  map.onpointercancel(pointer(80, { clientY: 20 }))
  assert.equal(app.drag, null)
  assert.equal(app.blueprint.drag, null)
  assert.equal(calls.length, walking, 'canceling a paint drag does not send a batch')
  document.getElementById('softwareCursor').classList = { remove() {} }
  window.onblur()
  assert.ok(calls.length > walking)
  assert.equal(calls.at(-1)[2].a, 0)
  assert.equal(calls.at(-1)[2].b, 0)
})

test('Blueprint role behavior and panel stay in blueprint-ui while input dispatches events', () => {
  const input = readFileSync(root + 'public/input.js', 'utf8')
  const hud = readFileSync(root + 'public/hud.js', 'utf8')
  const ui = readFileSync(root + 'public/blueprint-ui.js', 'utf8')
  assert.match(ui, /export function createBlueprintControls\(/)
  assert.match(ui, /export function createBlueprintHud\(/)
  for (const owner of [
    'function commitBlueprintCells(', 'function executePlannerSelection(', 'function sendBlueprintWalk(',
    'function startBlueprintPointer(', 'function finishBlueprintPointer(', 'function handleRightClick(',
  ]) assert.ok(ui.includes(owner), 'owner implementation ' + owner)
  assert.match(input, /import \{ createBlueprintControls \} from '\.\/blueprint-ui\.js'/)
  assert.match(input, /const blueprint = createBlueprintControls\(app/)
  for (const moved of [
    'function commitBlueprintCells(', 'function executePlannerSelection(', 'function sendBlueprintWalk(',
    'function startBlueprintPointer(', 'function finishBlueprintPointer(', 'function cancelBlueprintDrag(',
    'function blueprintTileAt(',
  ]) assert.equal(input.includes(moved), false, 'input no longer owns ' + moved)
  assert.match(hud, /import \{ createBlueprintHud \} from '\.\/blueprint-ui\.js'/)
  assert.match(hud, /const blueprintHud = createBlueprintHud\(/)
  assert.doesNotMatch(hud, /blueprintQuickbarSlots/)
  assert.match(ui, /blueprintQuickbarSlots/)
})

test('Blueprint Copy and Paste are separate buttons', t => {
  const { app, press, map, pointer } = controls(t, { blueprint: true })
  app.g.towers = [{ id: 1, i: 1 * 31 + 4, type: 0, level: 0, hp: 10, max: 10, spent: 10, owner: 1 }]
  app.blueprintActions.copy()
  assert.equal(app.blueprint.copyBox, true)
  map.onpointerdown(pointer(70, { clientY: 10 }))
  map.onpointerup(pointer(90, { clientY: 30 }))
  assert.equal(app.blueprint.hand.kind, 'layout')
  press('q')
  assert.equal(app.blueprint.hand, null)
  app.blueprintActions.paste()
  assert.equal(app.blueprint.hand.kind, 'layout', 'Paste recalls the latest layout')
  assert.equal(app.blueprint.copyBox, false)
  assert.equal(app.blueprintActions.copyOrPaste, undefined)
})

test('Blueprint command panel contains no explanatory status labels', () => {
  const html = readFileSync(root + 'public/index.html', 'utf8')
  const css = readFileSync(root + 'public/styles/commands.css', 'utf8')
  assert.doesNotMatch(html, /id="(?:blueprintStatus|workerStatus|plannerConfirm)"/)
  assert.doesNotMatch(html, /data-i18n="hud\.(?:blueprintLayoutHint|blueprintPaintHint|cell|sell|upgrade|removeGhost|goldNow|costNow|walkTo)/)
  assert.doesNotMatch(css, /#(?:blueprintStatus|workerStatus)|\.planner-confirm/)
})
