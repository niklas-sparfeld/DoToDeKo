import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHud } from './public/hud.js'
import { fresh, freshThreeWatches } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { workerSelection } from './public/selection.js'

function fakeDom(t) {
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
      this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false } }
    }
    setAttribute(name, value) { this.attributes[name] = String(value) }
    getAttribute(name) { return this.attributes[name] ?? null }
    removeAttribute(name) { delete this.attributes[name] }
    append(...nodes) { this.children.push(...nodes) }
    replaceChildren(...nodes) { this.children = [...nodes] }
    querySelector() { return this.children[0] ?? null }
    querySelectorAll() { return [] }
    closest() { return null }
    addEventListener(...args) { super.addEventListener(...args) }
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
  return { elements, document }
}

function hudFor(t, g, onOpen) {
  const { elements } = fakeDom(t)
  const app = { g, seat: 1, online: true, selection: workerSelection(1), keys: new Set(), arrows: new Set() }
  const hud = createHud(app, { send() {}, toast() {}, openDraft: onOpen })
  hud.refreshCatalog()
  return { app, hud, elements }
}

test('the worker card has an empty ASDF trade row and a YXCVT simple row', t => {
  const g = fresh('forest', 1, 6)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  g.hero = g.party[0]
  const { hud, elements } = hudFor(t, g)
  hud.refreshCatalog()
  const simple = elements.get('towers').children
  assert.deepEqual(simple.map(button => button.dataset.index), ['0', '1', '2', '3', '10'])
  assert.deepEqual(simple.map(button => button.dataset.simpleSlot), ['0', '1', '2', '3', '4'])
  for (const [slot, key] of [...'YXCVT'].entries()) {
    assert.match(simple[slot].dataset.description, new RegExp('\\((' + key + ')\\)'))
  }
  const trade = elements.get('tradeTowers').children
  assert.equal(trade.length, 4)
  assert.deepEqual(trade.map(button => button.children[0]?.textContent), ['A', 'S', 'D', 'F'])
  assert.ok(trade.every(button => button.disabled && button.className === 'empty'))
})

test('The Three Watches trade row offers trade selection until a trade is picked, then shows A/S towers', t => {
  const g = freshThreeWatches(11)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  g.hero = g.party[0]
  let opened = 0
  const { hud, elements } = hudFor(t, g, () => { opened++ })
  hud.refreshCatalog()
  let trade = elements.get('tradeTowers').children
  assert.equal(trade.length, 1)
  assert.equal(trade[0].className, 'choose-trade')
  assert.equal(trade[0].dataset.chooseTrade, 'true')
  assert.match(trade[0].textContent, /Element wählen/i)
  trade[0].onclick()
  assert.equal(opened, 1)

  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  hud.refreshCatalog()
  trade = elements.get('tradeTowers').children
  assert.equal(trade.length, 4)
  assert.deepEqual(trade.slice(0, 2).map(button => button.dataset.index), ['4', '5'])
  assert.deepEqual(trade.slice(0, 2).map(button => button.dataset.tradeSlot), ['0', '1'])
  assert.match(trade[0].dataset.description, /Root-Turm[\s\S]*\(A\)/)
  assert.match(trade[1].dataset.description, /Reichweiten-Aura[\s\S]*\(S\)/)
  assert.deepEqual(trade.slice(2).map(button => button.children[0]?.textContent), ['D', 'F'])
  assert.ok(trade.slice(2).every(button => button.disabled && button.className === 'empty'))
  const simple = elements.get('towers').children
  assert.deepEqual(simple.map(button => button.dataset.index), ['0', '1', '2', '3', '10'])
})
