import { registerHooks } from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('a first-time player saves a profile and changes settings from the lobby', async t => {
  // Run the real entry point up to the first animation frame, before joining a run.
  class Element extends EventTarget {
    dataset = {}
    style = {}
    classList = { add() {}, remove() {}, toggle() {} }
    children = []
    hidden = false
    elements = []
    setAttribute() {}
    querySelectorAll() { return [] }
    querySelector() { return new Element() }
    contains(node) { return this.children.includes(node) }
    close() { this.open = false; this.dispatchEvent(new Event('close')) }
    append(...items) { this.children.push(...items) }
    replaceChildren(...items) { this.children = items }
    select() {}
    click() { this.onclick?.(); this.dispatchEvent(new Event('click')) }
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
    fetch: async () => Response.json({ runs: [] }),
    setInterval: () => 1, clearInterval() {},
    document, EventSource: class extends EventTarget { close() {} }, window: new EventTarget(), Element, HTMLElement: Element,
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
  const scene = new URL('./public/scene.js', import.meta.url).href
  const hooks = registerHooks({
    load(url, context, next) {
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
  await import('./public/client.js')
  const get = id => elements.get(id)
  assert.equal(get('profile').open, true)
  assert.equal(document.activeElement, get('nickname'))
  get('nickname').value = ' Ada '
  get('skin').value = 'santa'
  get('profileForm').dispatchEvent(new Event('submit', { cancelable: true }))
  assert.equal(get('lobby').open, true)
  get('lobbyHelp').click()
  assert.equal(get('howToPlay').open, true)
  get('howToPlay').close()
  assert.equal(get('lobby').open, true)
  get('lobbySettings').click()
  assert.equal(get('settings').open, true)
  assert.equal(get('settingsPanelMouse').hidden, false)
  assert.equal(get('settingsTabHero').hidden, true)
  get('settingsTabProfile').click()
  assert.equal(get('settingsPanelMouse').hidden, true)
  assert.equal(get('settingsNickname').value, 'Ada')
  assert.equal(get('settingsSkin').value, 'santa')
  get('settingsNickname').value = 'Grace'
  get('settingsNickname').dispatchEvent(new Event('change'))
  assert.deepEqual(JSON.parse(storage.get('bramblewatch.profile')), { nickname: 'Grace', skin: 'santa' })
  get('settingsTabGeneral').click()
  assert.equal(get('settingsPanelGeneral').hidden, false)
  get('effectsVolume').value = '0.35'
  get('effectsVolume').dispatchEvent(new Event('input'))
  assert.match(get('effectsVolumeValue').textContent, /35/)

  assert.equal(window.clayAtStartup, false)
  get('clayEnabled').onchange({ target: { checked: true } })
  assert.equal(window.currentClay(), true)
  assert.equal(storage.get('bramblewatch.clay'), 'true')

  get('settingsBack').click()
  assert.equal(get('lobby').open, true)
  get('lobbySettings').click()
  get('settingsTabGeneral').click()
  assert.equal(get('effectsVolume').value, '0.35')
  assert.equal(get('clayEnabled').checked, true)

  get('settingsBack').click()

  // Leaving a run clears the Maul HUD before the next game.
  get('barracks').hidden = false
  get('runs').click()
  assert.equal(get('lobby').open, true)
  assert.equal(get('barracks').hidden, true)
})
