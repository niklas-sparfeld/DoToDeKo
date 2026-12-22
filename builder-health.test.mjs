import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { heroStats, waveSize } from './public/config.js'
import { cell } from './public/world.js'
import { BUILDER_COMBAT_DELAY, BUILDER_REGEN_TICKS } from './public/builder-health.js'
import { createHud } from './public/hud.js'
import { workerSelection, noneSelection } from './public/selection.js'
import { act, start, heroWorld } from './tests/helpers.mjs'

function builderArena() {
  const g = fresh('forest', 1, 6)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  start(g)
  g.spawned = waveSize(g)
  g.units = [{
    id: 999, type: 'guard', i: cell(1, 10, g.width), to: cell(1, 10, g.width),
    p: 0, hp: 100, max: 100, attack: 1, task: 'officer',
  }]
  return g
}

test('builders regenerate health quickly after remaining out of combat', () => {
  const g = builderArena()
  const h = g.party[0]
  const max = heroStats(h).hp
  h.hp = max - 30
  for (let n = 0; n < BUILDER_COMBAT_DELAY - 1; n++) step(g)
  assert.equal(h.hp, max - 30, 'no healing during the out-of-combat wait')
  step(g)
  assert.ok(h.hp > max - 30, 'healing begins once the delay expires')
  for (let n = 0; n < BUILDER_REGEN_TICKS + 5 && h.hp < max; n++) step(g)
  assert.equal(h.hp, max)
  assert.equal(h.combatTicks, undefined)
})

test('builder combat recovery state survives save and restore', () => {
  const g = builderArena()
  const h = g.party[0]
  const max = heroStats(h).hp
  const damaged = max - 30
  h.hp = damaged
  for (let n = 0; n < 20; n++) step(g)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  const rh = restored.party[0]
  const before = rh.hp
  for (let n = 0; n < BUILDER_COMBAT_DELAY - 21; n++) step(restored)
  assert.equal(rh.hp, before, 'remaining out-of-combat delay is kept')
  step(restored)
  assert.ok(rh.hp > before)
})

test('taking damage resets the builder out-of-combat timer', () => {
  const g = builderArena()
  const h = g.party[0]
  const max = heroStats(h).hp
  h.hp = max - 20
  for (let n = 0; n < 30; n++) step(g)
  const guard = {
    id: 901, type: 'guard', i: h.i, to: h.i, a: h.a, b: h.b,
    p: 0, hp: 100, max: 100, attack: 20,
  }
  g.units.push(guard)
  step(g)
  const damaged = h.hp
  assert.ok(damaged < max - 20, 'builder takes damage')
  assert.equal(h.combatTicks, BUILDER_COMBAT_DELAY)
  g.units = [g.units[0]]
  for (let n = 0; n < BUILDER_COMBAT_DELAY - 1; n++) step(g)
  assert.equal(h.hp, damaged, 'taking damage restarts the wait')
  step(g)
  assert.ok(h.hp > damaged, 'healing starts after the reset delay')
})

test('dealing damage keeps the builder in combat', () => {
  const g = builderArena()
  const h = g.party[0]
  const max = heroStats(h).hp
  const damaged = max - 20
  h.hp = damaged
  for (let n = 0; n < 40; n++) step(g)
  const a = h.a + 2
  const target = {
    id: 902, type: 'raider', i: cell(a, h.b, g.width), to: cell(a, h.b, g.width),
    a, b: h.b, p: 0, hp: 500, max: 500, attack: 1, task: 'officer',
  }
  g.units.push(target)
  assert.equal(act(g, { kind: 'attack', id: target.id }), undefined)
  for (let n = 0; n < 25 && target.hp === 500; n++) step(g)
  assert.ok(target.hp < 500, 'builder deals damage')
  assert.equal(h.combatTicks, BUILDER_COMBAT_DELAY)
  for (let n = 0; n < 90; n++) step(g)
  assert.ok(target.hp < 500)
  assert.equal(h.hp, damaged, 'attacking enemies keeps the builder in combat')
  const wait = h.combatTicks
  assert.ok(wait > 0)
  h.target = h.windup = h.attackMove = h.destination = null
  h.orders = []
  g.units = [g.units[0]]
  for (let n = 0; n < wait - 1; n++) step(g)
  assert.equal(h.hp, damaged)
  step(g)
  assert.ok(h.hp > damaged)
})

test('named heroes keep their existing health behavior', () => {
  const g = heroWorld('forest')
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  start(g)
  g.spawned = waveSize(g)
  g.units = [{
    id: 999, type: 'guard', i: cell(1, 10, g.width), to: cell(1, 10, g.width),
    p: 0, hp: 100, max: 100, attack: 1, task: 'officer',
  }]
  const h = g.party[0]
  const damaged = heroStats(h).hp - 20
  h.hp = damaged
  for (let n = 0; n < BUILDER_COMBAT_DELAY * 2; n++) step(g)
  assert.equal(h.hp, damaged)
})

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
      if (!html.includes(`id="${id}"`) && !/^(?:cast|learn)[0-3]$/.test(id)) return null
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
  return elements
}

test('the builder health bar lives at the top centre and is not in the vitals pane', () => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const topStart = html.indexOf('<div class="top-center">')
  const topEnd = html.indexOf('<aside id="rosterPanel"', topStart)
  const top = html.slice(topStart, topEnd)
  assert.match(top, /id="builderHealth"/)
  assert.match(top, /id="healthBar"/)
  assert.ok(top.indexOf('id="builderHealth"') < top.indexOf('id="choices"'))

  const vitalsStart = html.indexOf('<div class="vitals" id="vitals"')
  const vitalsEnd = html.indexOf('<div id="workerCommands"', vitalsStart)
  const vitals = html.slice(vitalsStart, vitalsEnd)
  assert.doesNotMatch(vitals, /id="healthBar"/)
  assert.doesNotMatch(vitals, /id="hpFill"/)
  assert.doesNotMatch(vitals, /id="hpText"/)
  assert.match(vitals, /id="heroHpTrack"/)
})

test('the HUD shows the top-centre health bar only while a builder is damaged or healing', t => {
  const elements = fakeDom(t)
  const g = builderArena()
  g.hero = g.party[0]
  const app = { g, seat: 1, online: true, selection: workerSelection(1), keys: new Set(), arrows: new Set() }
  const hud = createHud(app, { send() {}, toast() {}, drafting() {} })
  hud.refreshCatalog()
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, true)
  assert.equal(elements.get('healthBar').hidden, true)
  assert.equal(elements.get('heroHpTrack').hidden, true)

  g.hero.hp = 90
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, false)
  assert.equal(elements.get('healthBar').hidden, false)
  assert.equal(elements.get('hpText').textContent, '90 / 180 HP')
  assert.equal(elements.get('heroHpTrack').hidden, true)

  g.hero.hp = 175
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, false, 'still visible while healing')
  g.hero.hp = heroStats(g.hero).hp
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, true, 'hidden again at full health')

  g.hero.hp = 0
  g.hero.respawn = 20
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, true, 'hidden while respawning')

  const hero = heroWorld('forest')
  assert.equal(act(hero, { kind: 'deploy', type: 0 }), undefined)
  hero.hero = hero.party[0]
  app.g = hero
  app.hero = true
  app.selection = noneSelection()
  hud.refreshCatalog()
  hud.update()
  assert.equal(elements.get('builderHealth').hidden, true)
  assert.equal(elements.get('heroHpTrack').hidden, false)
})

test('the first-person health box drops the team Rifleman label and enlarges health info', t => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const vitalsStart = html.indexOf('<div class="vitals" id="vitals"')
  const vitalsEnd = html.indexOf('<div id="workerCommands"', vitalsStart)
  const vitals = html.slice(vitalsStart, vitalsEnd)
  assert.doesNotMatch(vitals, /id="level"|id="roleGlyph"|role-glyph/)
  const css = readFileSync(new URL('./public/styles/hud.css', import.meta.url), 'utf8')
  assert.match(css, /body:has\(#camp:not\(\[hidden\]\)\) \.commands \.vitals\s*\{[^}]*min-width:\s*224px/s)
  assert.match(css, /body:has\(#camp:not\(\[hidden\]\)\) \.vitals #heroHpTrack\s*\{[^}]*height:\s*24px/s)
  assert.match(css, /body:has\(#camp:not\(\[hidden\]\)\) \.vitals #heroHpText\s*\{[^}]*font-size:\s*13px/s)

  const elements = fakeDom(t)
  const g = fresh('camp', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  g.hero = g.party[0]
  const app = { g, seat: 1, online: true, selection: noneSelection(), keys: new Set(), arrows: new Set() }
  const hud = createHud(app, { send() {}, toast() {}, drafting() {} })
  hud.refreshCatalog()
  hud.update()
  assert.equal(elements.get('vitalsRole').hidden, true)
  assert.equal(elements.get('points').textContent, '')
  assert.equal(elements.get('heroHpTrack').hidden, false)
  assert.equal(elements.get('heroHpText').textContent, heroStats(g.hero).hp + ' / ' + heroStats(g.hero).hp + ' HP')

  g.hero.crouch = true
  g.hero.slow = true
  hud.update()
  assert.equal(elements.get('vitalsRole').hidden, false)
  assert.equal(elements.get('points').textContent, 'Crouched · Slow')
})
