import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { onward, checkpoints } from './public/state.js'
import { availableCharacters, ruinTile, levelLimit, towerLimit } from './public/expedition.js'
import { worldProgressionIndex } from './public/modes.js'
import {
  discoveryAction, discoveryCopy, discoveryReady, discoverySlot,
} from './public/discovery.js'
import { act, start } from './tests/helpers.mjs'
import { discover } from './tests/journey.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8')

function station(g, type = -1, player = 1) {
  assert.equal(act(g, { kind: 'deploy', type }, player), undefined)
  return g.party.find(h => h.player === player)
}

test('progression keeps the ordered campaign fields and world picker indexes', () => {
  const expected = [
    ['ravine', 'The Ravine', ['builder'], 2, 1, 0.1],
    ['mosswood-pass', 'Mosswood Pass', ['builder'], 3, 2, 0.18],
    ['old-foundry', 'The Old Foundry', ['builder'], 3, 3, 0.24],
    ['sunken-road', 'The Sunken Road', ['builder', 'heroes']],
    ['timberwatch', 'Timberwatch', ['ranger']],
    ['rime-cut', 'Rime Cut', ['builder', 'heroes']],
    ['halyards', 'The Halyards', ['builder', 'heroes', 'ranger']],
    ['ferry-bell', 'The Ferry Bell', ['builder', 'heroes', 'ranger']],
    ['lamp-house', 'The Lamp House', ['builder', 'heroes']],
    ['blind-end', 'Rook', ['builder', 'heroes', 'ranger']],
    ['timberwatch-roads', 'Timberwatch', ['builder', 'heroes']],
    ['greatwood', 'The Greatwood', ['builder', 'heroes', 'ranger']],
    ['three-watches', 'The Three Watches', ['builder']],
    ['forked-path', 'The Forked Path', ['builder']],
    ['ironwood', 'The Ironwood', ['builder']],
    ['gathering-storm', 'The Gathering Storm', ['builder']],
  ]
  assert.equal(rules.progression.length, 16)
  for (const [index, [id, title, characters, towers, levels, scale]] of expected.entries()) {
    const entry = rules.progression[index]
    assert.equal(entry.id, id)
    assert.equal(entry.title, title)
    assert.deepEqual(entry.characters, characters)
    assert.equal(entry.day, undefined)
    assert.equal(entry.text, undefined)
    if (index < 3) {
      assert.equal(entry.towers, towers)
      assert.equal(entry.levels, levels)
      assert.equal(entry.scale, scale)
    } else {
      assert.equal(entry.towers, undefined)
      assert.equal(entry.levels, undefined)
      assert.equal(entry.scale, undefined)
    }
    if (index < 3) assert.ok(entry.site)
    else assert.equal(entry.site, undefined)
    if (index < 4) assert.ok(entry.reward)
    else assert.equal(entry.reward, undefined)
    assert.ok(entry.hint)
  }
  assert.deepEqual(
    rules.worlds.map(world => [world.id, world.progressionIndex]),
    [
      ['ravine', 0], ['mosswood-pass', 1], ['old-foundry', 2], ['sunken-road', 3],
      ['timberwatch', 4], ['rime-cut', 5], ['halyards', 6], ['ferry-bell', 7],
      ['lamp-house', 8], ['blind-end', 9], ['greatwood', 11], ['three-watches', 12],
      ['forked-path', 13], ['ironwood', 14], ['gathering-storm', 15],
    ],
  )
  assert.equal(rules.worlds.length, 15)
  assert.equal(rules.worlds.find(world => world.id === 'blind-end').progressionIndex, 9)
  assert.equal(rules.worlds.find(world => world.id === 'blind-end').world, 10)
  assert.equal(rules.worlds.some(world => world.id === 'timberwatch-roads'), false)
})

test('world progression lookup keeps branch worlds and legacy practice rows aligned', () => {
  for (const id of ['greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm']) {
    const world = rules.worlds.find(entry => entry.id === id)
    const g = fresh('endless', 1, 7, 'normal', undefined, id)
    assert.equal(worldProgressionIndex(g), world.progressionIndex)
  }
  for (const [area, index] of [['ravine', 0], ['forest', 1], ['ruins', 3], ['camp', 4]]) {
    const g = fresh(area, 1, 7)
    assert.equal(worldProgressionIndex(g), index, area + ' practice row')
  }
  const journey = fresh('journey', 1, 7)
  assert.equal(worldProgressionIndex(journey), 0)
  journey.frontier = 3
  assert.equal(worldProgressionIndex(journey), 2)
  journey.frontier = 10
  journey.gates = true
  assert.equal(worldProgressionIndex(journey), 9)
})

test('discovery helpers address the four unlock slots and preserve their copy', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(discoveryReady(g), false, 'a deployed player is required')
  assert.equal(discoverySlot(g), 1)
  assert.deepEqual(discoveryAction(g, 1), { slot: 1, i: ruinTile(g, 1) })
  assert.equal(discoveryAction(g, 2), null)

  station(g)
  g.hero = g.party.find(h => h.player === 1)
  assert.equal(discoveryReady(g), true)
  assert.equal(discoveryReady(g, { active: true, respawn: 1 }), false, 'respawning hero is not ready')
  assert.equal(discoveryReady(g, { active: false, respawn: 0 }), false, 'inactive hero is not ready')
  assert.equal(discoveryCopy(1).reward, 'Wachturm & Glut')
  assert.equal(discoveryCopy(1).site, 'Verlassener Außenposten')
  assert.equal(discoveryCopy(1).hint, 'Wähle einen Turm und platziere ihn auf freiem Boden.')
  assert.equal(discoveryCopy(4).site, '')

  discover(g)
  onward(g)
  assert.equal(discoverySlot(g), 2)
  assert.deepEqual(discoveryAction(g), { slot: 2, i: ruinTile(g, 2) })
  assert.equal(discoveryCopy(2).reward, 'Turmspitze und Stufe II')
  assert.match(discoveryCopy(2).hint, /Wähle einen deiner Türme in diesem Land und klicke auf Verbessern/)
  discover(g)
  onward(g)
  assert.equal(discoverySlot(g), 3)
  assert.equal(discoveryCopy(3).reward, 'Upgrades auf Stufe III')
  assert.match(discoveryCopy(3).hint, /Turm auf Stufe II.*Verbessern.*Stufe III/i)
  discover(g)
  onward(g)
  assert.equal(discoverySlot(g), 4)
  assert.deepEqual(discoveryAction(g), { slot: 4, i: null })
  assert.equal(discoveryCopy(4).reward, 'Rowan, Vela & Bram')
  assert.match(discoveryCopy(4).hint, /Charakterauswahl.*Helden/i)

  const legacy = fresh('journey', 1, 7)
  delete legacy.discovered
  assert.equal(discoverySlot(legacy), null)
  assert.equal(discoveryAction(legacy), null)
})

test('discover accepts only the current slot and tile, once per frontier', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  station(g)
  assert.equal(act(g, { kind: 'discover', slot: 2, i: ruinTile(g, 2) }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) + 1 }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: null }), 'No discovery here')
  assert.equal(g.discovered, 0)
  g.party[0].respawn = 1
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].respawn = 0
  g.party[0].active = false
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].active = true
  assert.equal(g.discovered, 0)
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
  assert.equal(g.discovered, 1)
  assert.equal(checkpoints.get(g).discovered, 1)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'No discovery here')
  assert.equal(g.discovered, 1, 'duplicate clicks cannot reward twice')
  assert.deepEqual({ ...g, party: before.party.map(h => ({ ...h })) }, { ...before, discovered: 1 })
  assert.equal(towerLimit(g), rules.progression[0].towers)
  assert.equal(levelLimit(g), rules.progression[0].levels)
})

test('heroes unlock on the shared Sunken Road action and a second player cannot duplicate it', () => {
  const g = fresh('journey', 1, 7)
  station(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2])
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(g, { kind: 'discover', slot: 4, i: 0 }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 5, i: null }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }, 2), undefined)
  assert.equal(g.discovered, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }), 'No discovery here')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
})

test('discovery and help replace the story surfaces without touching gameplay routes', () => {
  const html = read('public/index.html')
  assert.match(html, /href="\/styles\/discovery\.css"/)
  assert.match(html, /<button id="ruin" hidden><\/button>/)
  assert.match(html, /<button id="deployUnlockHeroes"[^>]*hidden/)
  const dialog = html.slice(html.indexOf('<dialog id="discovery"'), html.indexOf('</dialog>', html.indexOf('<dialog id="discovery"')) + 9)
  assert.equal((dialog.match(/<button\b/g) ?? []).length, 1, 'one Got it button')
  assert.match(dialog, /id="discoveryGotIt"/)
  assert.match(html, /id="openHowTo"[^>]*>[\s\S]*?<span>So wird gespielt<\/span>/)
  assert.match(html, /id="lobbyHelp"/)
  assert.match(html, /id="lobbyHelp"[\s\S]*?<span>So wird gespielt<\/span>/)
  const help = html.slice(html.indexOf('<dialog id="howToPlay"'), html.indexOf('</dialog>', html.indexOf('<dialog id="howToPlay"')))
  assert.match(help, /id="replayGuide"/)
  assert.match(help, /Setzt die frühen Hinweise und Markierungen zurück\./)
  for (const stale of ['journal', 'storyIntro', 'storyHelp', 'intro.css', 'journal.css', 'openBook', 'replayIntro', 'replayEnding', 'lobby.story']) {
    assert.equal(html.includes(stale), false, 'stale markup ' + stale)
  }
  assert.match(html, /Unter „So wird gespielt“ kannst du sie mit „Tutorial-Tipps wiederholen“ zurücksetzen\./)
  assert.match(html, /Schaltet den Spielton stumm\./)

  const client = read('public/client.js')
  assert.match(client, /from '\.\/discovery\.js'/)
  assert.match(client, /discovery = createDiscovery\(app, view, net\.send, toast/)
  assert.match(client, /discovery\?\.update\(previous\)/)
  assert.match(client, /discovery\?\.position\(\)/)
  assert.match(client, /discovery\?\.reset\(\)/)
  assert.match(client, /room = createRoom\(app, \{ send: net\.send, onLeave: openRuns \}\)/)
  assert.match(client, /\$\('lobbyHelp'\)\.onclick = \(\) => openLobbySubview\('lobbyHelp'/)
  assert.match(client, /\$\('openHowTo'\)\.onclick = \(\) => openHowTo\(\{ view: 'menu', focus: 'openHowTo' \}\)/)
  assert.match(client, /\$\('help'\)\.onclick = \(\) => openHowTo\(\{ view: 'play', focus: 'help' \}\)/)
  for (const stale of ['createIntro', 'createJournal', 'playJourneyIntro', 'beforeStart', 'journalButton', 'storyHelp', 'lobbyStory', 'replayEnding']) {
    assert.equal(client.includes(stale), false, 'stale client hook ' + stale)
  }

  const discovery = read('public/discovery.js')
  assert.equal((discovery.match(/send\('discover'/g) ?? []).length, 1)
  assert.match(discovery, /marker\?\.addEventListener\('click'/)
  assert.match(discovery, /deployButton\?\.addEventListener\('click'/)
  assert.doesNotMatch(discovery, /requestDiscovery\('marker'\)[\s\S]*update\(/)
  assert.match(discovery, /guideRoad\(\)/)
  assert.match(discovery, /guideTo\(x\(road, g\.width\)/)
  assert.match(discovery, /dialog\?\.addEventListener\('cancel'/)
  assert.match(discovery, /focusSoon\(gotIt\)/)
  assert.match(discovery, /otherNotice\(slot\)/)
  assert.doesNotMatch(discovery, /journal|story|book|copyPlan|plans/i)

  const input = read('public/input.js')
  assert.match(input, /'howToPlay', 'discovery', 'deploy', 'menu'/)
  assert.doesNotMatch(input, /journal|storyIntro|storyHelp/)
  const bindings = read('public/bindings.js')
  assert.doesNotMatch(bindings, /id: 'journal'/)
  const coach = read('public/coach.js')
  assert.match(coach, /#deployUnlockHeroes/)
  assert.doesNotMatch(coach, /journal|Story & Help/)

  for (const retired of [
    'public/journal.js', 'public/intro.js', 'public/intro', 'public/audio/intro',
    'public/styles/intro.css', 'public/styles/journal.css', 'tools/story-voice.py',
    'docs/lore.md', 'docs/design/acts.md', 'docs/design/remove-story.md', 'config/journal.json',
  ]) assert.equal(existsSync(join(root, retired)), false, retired + ' is retired')
  const archive = read('AGENTS.md')
  assert.match(archive, /archive\/story-before-removal/)
  assert.match(archive, /ONLY on explicit user request/)
})

class FakeElement {
  constructor(id, tag = 'div') {
    this.id = id
    this.tagName = tag.toUpperCase()
    this.hidden = false
    this.disabled = false
    this.open = false
    this.textContent = ''
    this.dataset = {}
    this.attrs = {}
    this.style = {}
    this.listeners = {}
    this.isConnected = true
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  dispatch(type, event = {}) {
    const e = { target: this, preventDefault() {}, stopImmediatePropagation() {}, ...event }
    for (const fn of this.listeners[type] ?? []) fn(e)
  }
  setAttribute(name, value) { this.attrs[name] = String(value) }
  focus() { FakeElement.focused = this }
  getClientRects() { return this.hidden || this.disabled ? [] : [{}] }
  showModal() { if (this.tagName === 'DIALOG') this.open = true }
  close() {
    if (!this.open) return
    this.open = false
    this.dispatch('close')
  }
}

function discoveryDom() {
  const elements = new Map()
  const add = (id, tag) => {
    const el = new FakeElement(id, tag)
    elements.set(id, el)
    return el
  }
  add('discovery', 'dialog')
  add('deploy', 'dialog')
  add('ruin', 'button')
  add('deployUnlockHeroes', 'button')
  add('discoveryTitle', 'h2')
  add('discoveryHint', 'p')
  add('discoveryGotIt', 'button')
  add('role', 'button')
  const previous = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    HTMLElement: Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement'),
  }
  globalThis.HTMLElement = FakeElement
  globalThis.document = {
    activeElement: new FakeElement('body', 'body'),
    getElementById: id => elements.get(id) ?? null,
    querySelectorAll: selector => selector === 'dialog' ? [...elements.values()].filter(el => el.tagName === 'DIALOG') : [],
    querySelector: selector => {
      if (selector === 'dialog[open]') return [...elements.values()].find(el => el.tagName === 'DIALOG' && el.open) ?? null
      return null
    },
  }
  return {
    el: id => elements.get(id),
    restore() {
      for (const [key, descriptor] of Object.entries(previous)) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else delete globalThis[key]
      }
    },
  }
}

function deferredSend() {
  const calls = []
  const send = (kind, i, data, options) => {
    let resolve
    const promise = new Promise(done => { resolve = done })
    calls.push({ kind, i, data, options, resolve })
    return promise
  }
  return { calls, send }
}

const tick = () => Promise.resolve().then(() => Promise.resolve())

function discoveryHarness({ g, send, toasts }) {
  const guides = []
  const app = {
    g, online: true, seat: 1, site: null,
    hero: g.hero ?? { active: true },
    keys: new Set(['KeyW']), arrows: new Set(['ArrowRight']), pointer: { clientX: 1 },
  }
  const view = {
    z: 2, w: 800, h: 600, tilt: 0, a: 0, b: 0,
    guideTo(...args) { guides.push(args) },
    project: () => [0, 0],
  }
  const opened = []
  return {
    app, guides, opened,
    make: createDiscovery => createDiscovery(app, view, send, message => toasts.push(message), {
      onOpen: () => opened.push(true),
    }),
  }
}

test('discovery controller guards in-flight clicks and opens only on authoritative success', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  const dom = discoveryDom()
  const toasts = []
  try {
    const g = fresh('journey', 1, 7)
    act(g, { kind: 'deploy', type: -1 })
    g.hero = g.party[0]
    const { calls, send } = deferredSend()
    const run = discoveryHarness({ g, send, toasts })
    const discovery = run.make(createDiscovery)
    discovery.update(undefined)
    const marker = dom.el('ruin')
    assert.equal(marker.hidden, false)
    assert.match(marker.textContent, /Verlassener Außenposten/)
    marker.dispatch('click')
    assert.equal(calls.length, 1)
    assert.deepEqual({ kind: calls[0].kind, i: calls[0].i, slot: calls[0].data.slot, result: calls[0].options.result },
      { kind: 'discover', i: ruinTile(g, 1), slot: 1, result: true })
    assert.equal(marker.disabled, true)
    marker.dispatch('click')
    assert.equal(calls.length, 1, 'repeat click is disabled in flight')
    calls[0].resolve({ ok: true })
    await tick()
    assert.equal(dom.el('discovery').open, false, 'authoritative snapshot has not advanced yet')
    const previous = { ...g, discovered: 0, hero: { active: true } }
    g.discovered = 1
    discovery.update(previous)
    assert.equal(dom.el('discovery').open, true)
    assert.equal(dom.el('discoveryTitle').textContent, 'Wachturm & Glut freigeschaltet')
    assert.match(dom.el('discoveryHint').textContent, /auf freiem Boden/)
    assert.equal(run.opened.length, 1)
    assert.equal(run.app.keys.size, 0)
    assert.equal(run.guides.length, 2, 'entry focuses the ruin, then discovery returns to the road')
    assert.equal(marker.hidden, true)
    dom.el('discoveryGotIt').dispatch('click')
    assert.equal(dom.el('discovery').open, false)
  } finally { dom.restore() }
})

test('discovery controller clears rejection for retry and ignores late duplicate replies', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  const dom = discoveryDom()
  const toasts = []
  try {
    const g = fresh('journey', 1, 7)
    act(g, { kind: 'deploy', type: -1 })
    g.hero = g.party[0]
    const { calls, send } = deferredSend()
    const run = discoveryHarness({ g, send, toasts })
    const discovery = run.make(createDiscovery)
    discovery.update(undefined)
    const marker = dom.el('ruin')
    marker.dispatch('click')
    calls[0].resolve({ ok: false, error: 'No discovery here' })
    await tick()
    assert.equal(marker.disabled, false)
    assert.equal(marker.hidden, false)
    assert.equal(g.discovered, 0)
    assert.equal(dom.el('discovery').open, false)
    marker.dispatch('click')
    assert.equal(calls.length, 2, 'a rejected request may be retried while still pending')
    const previous = { ...g, discovered: 0, hero: { active: true } }
    g.discovered = 1
    discovery.update(previous)
    calls[1].resolve({ ok: false, error: 'No discovery here' })
    await tick()
    assert.equal(dom.el('discovery').open, false, 'a failed request never promises success')
    assert.equal(toasts.length, 1)
    assert.match(toasts[0], /von einem anderen Spieler freigeschaltet/)
    marker.dispatch('click')
    assert.equal(calls.length, 2, 'completed discovery cannot be clicked again')
  } finally { dom.restore() }
})

test('another player unlocks without stealing focus and simultaneous requests stay clean', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  const dom = discoveryDom()
  const toasts = []
  try {
    const g = fresh('journey', 1, 7)
    act(g, { kind: 'deploy', type: -1 })
    g.hero = g.party[0]
    const { calls, send } = deferredSend()
    const run = discoveryHarness({ g, send, toasts })
    const discovery = run.make(createDiscovery)
    discovery.update(undefined)
    const previous = { ...g, discovered: 0, hero: { active: true } }
    g.discovered = 1
    discovery.update(previous)
    assert.equal(dom.el('discovery').open, false)
    assert.equal(run.opened.length, 0)
    assert.deepEqual(toasts, ['Wachturm & Glut wurde von einem anderen Spieler freigeschaltet'])

    const g2 = fresh('journey', 1, 7)
    act(g2, { kind: 'deploy', type: -1 })
    g2.hero = g2.party[0]
    run.app.g = g2
    discovery.sync()
    dom.el('ruin').dispatch('click')
    assert.equal(calls.length, 1)
    const prev2 = { ...g2, discovered: 0, hero: { active: true } }
    g2.discovered = 1
    discovery.update(prev2)
    assert.equal(dom.el('discovery').open, false, 'wait for the reply before opening a result')
    calls[0].resolve({ ok: false, error: 'No discovery here' })
    await tick()
    assert.equal(dom.el('discovery').open, false)
    assert.equal(toasts.at(-1), 'Wachturm & Glut wurde von einem anderen Spieler freigeschaltet')

    const g3 = fresh('journey', 1, 7)
    act(g3, { kind: 'deploy', type: -1 })
    g3.hero = g3.party[0]
    run.app.g = g3
    discovery.sync()
    dom.el('ruin').dispatch('click')
    const late = calls.at(-1)
    discovery.reset()
    g3.phase = 'lost'
    discovery.update({ ...g3, phase: 'plan' })
    late.resolve({ ok: true })
    await tick()
    assert.equal(dom.el('discovery').open, false, 'late replies after loss or reset are ignored')
    assert.equal(dom.el('ruin').hidden, true)
  } finally { dom.restore() }
})

test('slots two and three send their own ruin tile and only open on authoritative progress', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  for (const slot of [2, 3]) {
    const dom = discoveryDom()
    try {
      const g = fresh('journey', 1, 20 + slot)
      act(g, { kind: 'deploy', type: -1 })
      while (g.frontier < slot) { discover(g); onward(g) }
      assert.equal(g.frontier, slot)
      assert.equal(g.discovered, slot - 1)
      g.hero = g.party[0]
      const { calls, send } = deferredSend()
      const run = discoveryHarness({ g, send, toasts: [] })
      const discovery = run.make(createDiscovery)
      discovery.update(undefined)
      discovery.position()
      discovery.sync()
      assert.equal(calls.length, 0, 'rendering and camera updates never send discover')
      const marker = dom.el('ruin')
      assert.equal(marker.hidden, false)
      assert.equal(marker.textContent, '✦  ' + discoveryCopy(slot).site)
      marker.dispatch('click')
      assert.equal(calls.length, 1)
      assert.deepEqual({ kind: calls[0].kind, i: calls[0].i, slot: calls[0].data.slot, result: calls[0].options.result },
        { kind: 'discover', i: ruinTile(g, slot), slot, result: true })
      calls[0].resolve({ ok: true })
      await tick()
      assert.equal(dom.el('discovery').open, false)
      const previous = { ...g, discovered: slot - 1, hero: { active: true } }
      g.discovered = slot
      discovery.update(previous)
      assert.equal(dom.el('discovery').open, true)
      const copy = discoveryCopy(slot)
      assert.equal(dom.el('discoveryTitle').textContent, copy.reward + ' freigeschaltet')
      assert.equal(dom.el('discoveryHint').textContent, copy.hint)
      assert.equal(run.guides.length, 2, 'camera returns to the road after the unlock')
      let canceled = false
      dom.el('discovery').dispatch('cancel', { preventDefault() { canceled = true } })
      assert.equal(canceled, true, 'Escape dismisses the result without closing unrelated UI')
      assert.equal(dom.el('discovery').open, false)
      assert.equal(calls.length, 1, 'closing or dismissing never resends discover')
    } finally { dom.restore() }
  }
})

test('an unlock queued behind another dialog opens once it closes and returns focus', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  const dom = discoveryDom()
  const toasts = []
  try {
    const g = fresh('journey', 1, 7)
    act(g, { kind: 'deploy', type: -1 })
    g.hero = g.party[0]
    const { calls, send } = deferredSend()
    const run = discoveryHarness({ g, send, toasts })
    const discovery = run.make(createDiscovery)
    discovery.update(undefined)
    const role = dom.el('role')
    globalThis.document.activeElement = role
    dom.el('ruin').dispatch('click')
    assert.equal(calls.length, 1)
    const deploy = dom.el('deploy')
    deploy.open = true
    const previous = { ...g, discovered: 0, hero: { active: true } }
    g.discovered = 1
    discovery.update(previous)
    assert.equal(dom.el('discovery').open, false, 'a blocking dialog delays the result')
    calls[0].resolve({ ok: true })
    await tick()
    assert.equal(dom.el('discovery').open, false, 'the result stays queued while the dialog remains open')
    deploy.close()
    assert.equal(dom.el('discovery').open, true, 'closing the other dialog offers the unlock result')
    assert.equal(run.guides.length, 2)
    dom.el('discoveryGotIt').dispatch('click')
    assert.equal(dom.el('discovery').open, false)
    assert.equal(FakeElement.focused, role, 'focus returns to the previously focused control')
    assert.equal(calls.length, 1, 'no discovery action is sent just by opening or closing')
  } finally { dom.restore() }
})

test('the Sunken Road explicit action sends null site and a pending deploy dialog offers it once', async () => {
  const { createDiscovery } = await import('./public/discovery.js')
  const dom = discoveryDom()
  const toasts = []
  try {
    const g = fresh('journey', 1, 7)
    act(g, { kind: 'deploy', type: -1 })
    discover(g)
    onward(g)
    discover(g)
    onward(g)
    discover(g)
    onward(g)
    assert.equal(g.frontier, 4)
    g.hero = g.party[0]
    const { calls, send } = deferredSend()
    const run = discoveryHarness({ g, send, toasts })
    const discovery = run.make(createDiscovery)
    discovery.update(undefined)
    const marker = dom.el('ruin'), deployButton = dom.el('deployUnlockHeroes')
    assert.equal(marker.hidden, false)
    assert.equal(marker.textContent, 'Helden freischalten')
    assert.equal(deployButton.hidden, false)
    assert.equal(deployButton.textContent, 'Helden freischalten')
    dom.el('deploy').open = true
    deployButton.dispatch('click')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].kind, 'discover')
    assert.equal(calls[0].i, null)
    assert.equal(calls[0].data.slot, 4)
    deployButton.dispatch('click')
    assert.equal(calls.length, 1, 'deployment action disables repeat clicks')
    calls[0].resolve({ ok: true })
    await tick()
    const previous = { ...g, discovered: 3, hero: { active: true } }
    g.discovered = 4
    discovery.update(previous)
    assert.equal(dom.el('deploy').open, false, 'the launching deployment dialog closes before the result')
    assert.equal(dom.el('discovery').open, true)
    assert.equal(dom.el('discoveryTitle').textContent, 'Rowan, Vela & Bram freigeschaltet')
    assert.match(dom.el('discoveryHint').textContent, /Charakterauswahl.*Helden/i)
  } finally { dom.restore() }
})
