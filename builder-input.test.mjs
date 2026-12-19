import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHud } from './public/hud.js'
import { fresh, START } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { createInput } from './public/input.js'
import { workerSelection } from './public/selection.js'

// Exercise the actual dispatchers together. Pure group and queue helpers
// cannot catch shortcuts intercepted earlier in the event path.
function controls(t) {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const elements = new Map()
  class Element extends EventTarget {
    setAttribute() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 } }
  }
  function get(id) {
    if (!html.includes(`id="${id}"`)) return null
    if (!elements.has(id)) elements.set(id, Object.assign(new Element(), { id }))
    return elements.get(id)
  }
  const map = get('map')
  const document = Object.assign(new EventTarget(), {
    getElementById: get, querySelector: () => get('help'), elementFromPoint: () => map,
  })
  const window = new EventTarget()
  for (const [key, value] of Object.entries({ document, window, Element, HTMLElement: Element, localStorage: { getItem: () => null } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const g = fresh('forest', 1, 6)
  act(g, { kind: 'deploy', type: -1 })
  g.hero = g.party[0]
  g.gold = 100
  const app = { g, seat: 1, online: true, keys: new Set(), arrows: new Set(), selection: workerSelection(1) }
  const calls = []
  const view = {
    a: 400, b: 300, w: 800, h: 600, z: 1, margin: 0, cancelGuide() {},
    world(x, y) { return [x + this.a - 400, y] },
    project: (x, y) => [20 * x, 20 * y],
    ground: (x, y) => [x / 20, y / 20],
    surfacePoint: (x, y) => [x / 20, y / 20],
    move(a, b) { this.a = a; this.b = b },
  }
  const send = (...args) => calls.push(args)
  const { manageTowers } = createHud(app, { send })
  const input = createInput(app, { view, update() {}, toast() {}, manageTowers, send })
  function press(key, ctrlKey = false) {
    const code = /^\d$/.test(key) ? 'Digit' + key : key.length === 1 ? 'Key' + key.toUpperCase() : key
    document.onkeydown({ key, code, ctrlKey, preventDefault() {} })
  }
  function pointer(x, options = {}) {
    return { clientX: x, clientY: 200, pointerId: 1, pointerType: 'mouse', button: 0, preventDefault() {}, ...options }
  }
  function click(x, options) {
    const event = pointer(x, options)
    map.onpointerdown(event)
    map.onpointerup(event)
  }
  return { app, calls, click, press, pointer, map, input, window }
}

test('builder Ctrl-click gathers towers, Ctrl+digit stores and Ctrl+Q/R scope to the active type', t => {
  const { app, calls, click, press } = controls(t)
  app.g.towers = [0, 0, 1].map((type, n) => ({ type, i: START + 10 + n, id: n + 1, level: 0 }))
  click(200, { ctrlKey: true })
  assert.equal(app.selection.towers.length, 2)
  click(240, { shiftKey: true })
  press('1', true)
  press('Escape')
  press('1')
  assert.equal(app.selection.towers.length, 3)
  press('Tab')
  press('q', true)
  press('r', true)
  const selection = [[START + 12, 1, 0]]
  assert.deepEqual(calls, [['upgrade', null, { selection }], ['sell', null, { selection }]])
  click(320, { ctrlKey: true })
  assert.equal(calls.at(-1)[2].pingKind, 'caution')
})

test('bare terrain retains worker, off-map orders approach and placement checks both previews', t => {
  const { app, calls, click, press } = controls(t)
  click(320)
  assert.equal(app.selection.kind, 'worker')
  click(760, { button: 2 })
  press('m')
  click(760)
  assert.equal(calls.length, 2)
  for (const [kind, i, data] of calls) {
    assert.equal(kind, 'move')
    assert.equal(i, null)
    assert.equal(data.nearest, true)
    assert.equal(act(app.g, { kind, i, ...data }), undefined)
    assert.ok(app.g.hero.destination[0] < app.g.width)
  }
  for (const queue of [false, true]) {
    app.tool = 'build'
    app.type = 0
    click(320, { shiftKey: queue })
    assert.deepEqual(calls.at(-1), ['build', START + 16, { type: 0, queue }])
  }
})

test('marquee edge scrolling reprojects the start and selects across frames without pointer motion', t => {
  const { app, map, pointer, input, window } = controls(t)
  app.g.hero.b = 5 // A worker in the box would take precedence over towers.
  app.g.towers = [{ i: START + 12, type: 0, id: 1 }]
  map.onpointerdown(pointer(200))
  const edge = pointer(799)
  window.dispatchEvent(Object.assign(new Event('pointermove'), edge))
  map.onpointermove(edge)
  for (let n = 0; n < 3; n++) assert.equal(input.frame(50).owner, 'edge')
  assert.ok(app.marquee.left < 150)
  map.onpointerup(edge)
  assert.equal(app.selection.towers[0]?.id, 1)
})
