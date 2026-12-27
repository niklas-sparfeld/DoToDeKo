import { readFileSync } from 'node:fs'
import { createHud } from '../public/hud.js'
import { fresh, act as applyAction } from '../public/game.js'
import { act, heroWorld } from './helpers.mjs'
import { createInput } from '../public/input.js'
import { workerSelection, noneSelection } from '../public/selection.js'

// Exercise the actual dispatchers together. Pure group and queue helpers
// cannot catch shortcuts intercepted earlier in the event path.
export function controls(t, { hero = false, blueprint = false, settings = {}, openDraft } = {}) {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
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
  for (const [key, value] of Object.entries({ document, window, Element, HTMLElement: Element, localStorage: { getItem: key => JSON.stringify(settings[key]) } })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const g = hero ? heroWorld('ravine', 6)
    : blueprint ? fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
      : fresh('forest', 1, 6)
  act(g, { kind: 'deploy', type: hero ? 0 : blueprint ? -2 : -1 })
  g.hero = g.party[0]
  g.gold = 100
  const app = {
    g, seat: 1, online: true, keys: new Set(), arrows: new Set(), hero,
    selection: hero || blueprint ? noneSelection() : workerSelection(1), tool: hero ? 'move' : null,
  }
  const calls = []
  const view = {
    a: 400, b: 300, w: 800, h: 600, z: 1, margin: 0, cancelGuide() {},
    world(x, y) { return [x + this.a - 400, y] },
    project: (x, y) => [20 * x, 20 * y],
    ground: (x, y) => [x / 20, y / 20],
    surfacePoint: (x, y) => [x / 20, y / 20],
    move(a, b) { this.a = a; this.b = b },
    focus(a, b) { this.focused = [a, b] },
  }
  const send = async (...args) => {
    calls.push(args)
    const [kind, i, data] = args
    if (kind === 'blueprint') {
      const receipt = {}
      if (!applyAction(g, { kind, i, ...data }, undefined, app.seat, receipt)) return receipt
    }
  }
  const { manageTowers } = createHud(app, { send })
  const input = createInput(app, { view, update() {}, toast() {}, manageTowers, send, openDraft })
  function press(key, ctrlKey = false, shiftKey = false, altKey = false) {
    const code = key === ' ' ? 'Space' : /^\d$/.test(key) ? 'Digit' + key : key.length === 1 ? 'Key' + key.toUpperCase() : key
    let prevented = false
    document.onkeydown({ key, code, ctrlKey, shiftKey, altKey, preventDefault() { prevented = true } })
    return prevented
  }
  function pointer(x, options = {}) {
    return { clientX: x, clientY: 200, pointerId: 1, pointerType: 'mouse', button: 0, preventDefault() {}, ...options }
  }
  function click(x, options) {
    const event = pointer(x, options)
    map.onpointerdown(event)
    map.onpointerup(event)
  }
  function move(x) {
    window.dispatchEvent(Object.assign(new Event('pointermove'), pointer(x)))
  }
  function release(key) {
    document.onkeyup({ key, code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase() })
  }
  return { app, calls, click, press, release, pointer, map, input, window, move, view }
}
