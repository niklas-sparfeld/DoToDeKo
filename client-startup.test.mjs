import { registerHooks } from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('the client wires the menu and reaches profile selection on first visit', async t => {
  // Run the real entry point up to the first animation frame, before joining a run.
  class Element extends EventTarget {
    dataset = {}
    style = {}
    classList = { add() {}, remove() {}, toggle() {} }
    children = []
    setAttribute() {}
    querySelectorAll() { return [] }
    querySelector() { return new Element() }
    append() {}
    replaceChildren() {}
    select() {}
    closest() { return null }
    focus() { document.activeElement = this }
    showModal() { this.open = true }
  }
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const elements = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) =>
    [id, Object.assign(new Element(), { id })]))
  const document = Object.assign(new Element(), {
    getElementById: id => elements.get(id), createElement: () => new Element(),
    body: new Element(), documentElement: new Element(),
  })
  const storage = new Map([['bramblewatch.clay', 'false']])
  const globals = {
    document, EventSource: EventTarget, window: new EventTarget(), Element, HTMLElement: Element,
    MutationObserver: class { observe() {} }, innerWidth: 1440, innerHeight: 900, matchMedia: () => new EventTarget(),
    requestAnimationFrame() {}, localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  const client = new URL('./public/client.js', import.meta.url).href
  const scene = new URL('./public/scene.js', import.meta.url).href
  const hooks = registerHooks({
    load(url, context, next) {
      if (url === client) {
        const module = next(url, context)
        return { ...module, source: module.source + '\nexport { resetBattleHud }' }
      }
      if (url === scene)
        return { shortCircuit: true, format: 'module', source: `export const battlefield = (_canvas, { clayEnabled }) => {
          window.clayAtStartup = clayEnabled()
          window.currentClay = clayEnabled
          return {}
        }` }
      return next(url, context)
    },
  })
  t.after(() => hooks.deregister())
  const { resetBattleHud } = await import('./public/client.js')
  assert.equal(elements.get('profile').open, true)
  assert.equal(document.activeElement, elements.get('nickname'))
  assert.equal(typeof elements.get('restartConfirmButton').onclick, 'function')
  assert.equal(window.clayAtStartup, false)
  elements.get('clayEnabled').onchange({ target: { checked: true } })
  assert.equal(window.currentClay(), true)
  assert.equal(storage.get('bramblewatch.clay'), 'true')

  // Suspending Maul must release the map's recovery buttons in the same session.
  elements.get('barracks').hidden = false
  resetBattleHud()
  assert.equal(elements.get('barracks').hidden, true)
})
