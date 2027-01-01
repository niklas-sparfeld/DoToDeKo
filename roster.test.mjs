import { confirmationValid, createPartyMap, renderPartyStrip } from './public/party-map.js'
import test from 'node:test'
import { createHud, resourceSlots } from './public/hud.js'
import { fresh, step } from './public/game.js'
import { maulOffset } from './public/world.js'
import { act } from './tests/helpers.mjs'
import { noneSelection } from './public/selection.js'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  battleState, characterKind, characterTitle, controllerName, inventoryEntries, memberKind,
  partyMemberState, playerState, renderPartyRoster, slotSummary,
} from './public/roster.js'

test('roster status labels dead players with their respawn countdown or pending choice', () => {
  assert.deepEqual(playerState({ dead: true, respawn: 5, online: true }), ['Besiegt · 5s', 'down'])
  assert.deepEqual(playerState({ dead: true, respawn: 0, online: true }), ['Besiegt · Auswahl', 'down'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: true, ready: true }), ['Bereit', 'ready'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: false }), ['Abwesend', 'away'])
})

test('battle dashboard status labels alive, respawning, downed and undeployed players', () => {
  assert.deepEqual(battleState({ deployed: true, online: true, dead: false, respawn: 0, role: 'Rowan' }), ['Lebendig', 'alive'])
  assert.deepEqual(battleState({ deployed: true, online: true, dead: true, respawn: 4, role: 'Rowan' }), ['Respawn · 4s', 'down'])
  assert.deepEqual(battleState({ deployed: true, online: true, dead: true, respawn: 0, role: 'Rowan' }), ['Besiegt · Auswahl', 'down'])
  assert.deepEqual(battleState({ deployed: false, online: true, dead: false, respawn: 0, role: 'Watching' }), ['Nicht eingesetzt', 'away'])
  assert.deepEqual(battleState({ deployed: false, online: true, dead: false, respawn: 0, waiting: true }), ['Wartet', 'away'])
})

test('the gold panel contains the personal and team building counters and seat dots', () => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const panel = html.match(/^([ \t]*)<div class="panel resources"[^>]*>([\s\S]*?)^\1<\/div>/m)?.[2]
  assert.ok(panel)
  for (const id of ['gold', 'ownGold', 'teamGold', 'hp', 'hearts', 'builds', 'buildsYou', 'buildsTeam', 'youCharges', 'charges', 'buildDots', 'buildsBreakdown']) {
    const attr = 'id="' + id + '"'
    assert.equal(html.split(attr).length - 1, 1, id)
    assert.ok(panel.includes(attr), id + ' belongs beside gold')
  }
  assert.doesNotMatch(panel, /id="players"/)
  assert.doesNotMatch(panel, /id="buildsTeam"[^>]*hidden/)
  assert.equal(slotSummary({ used: 3, cap: 7, queued: 1, team: { used: 5, cap: 20 } }), '3/7 · Team 5/20')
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
    querySelectorAll() { return [] }
    closest() { return null }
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

test('team building counter stays visible in every shared building mode', t => {
  const { elements } = fakeDom(t)
  const worlds = [
    fresh('journey', 1, 7),
    fresh('endless', 1, 7, 'normal', 'forest'),
    fresh('endless', 1, 7, 'normal', undefined, 'trenchworks'),
    fresh('journey', 1, 7, 'normal', undefined, 'greatwood'),
    fresh('endless', 1, 7, 'normal', undefined, 'greatwood'),
    fresh('journey', 1, 7, 'normal', undefined, 'three-watches'),
    fresh('endless', 1, 7, 'normal', undefined, 'three-watches'),
  ]
  for (const g of worlds) {
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    g.hero = g.party[0]
    g.personalGold = { 1: 3.5, 2: 5 }
    const app = {
      g, seat: 1, online: true, selection: noneSelection(), keys: new Set(), arrows: new Set(),
    }
    const hud = createHud(app, { send() {}, toast() {}, drafting() {} })
    hud.refreshCatalog()
    hud.update()
    assert.equal(Number(elements.get('gold').textContent), g.gold - 5)
    assert.equal(Number(elements.get('ownGold').textContent), 3.5)
    assert.equal(Number(elements.get('teamGold').textContent), g.gold - 8.5)
    assert.equal(elements.get('resourcePanel').hidden, false)
    if (g.world === 'trenchworks') {
      assert.equal(elements.get('phase').textContent, 'Graben-TD')
      assert.equal(elements.get('buildsYou').hidden, false)
    }
    assert.equal(elements.get('buildsTeam').hidden, false, `${g.mode} ${g.branch ?? g.area}`)
  }
})

test('Maul counts pending builds and completed towers only for the local team', () => {
  const g = fresh('maul', 1, 42, 'normal', undefined, undefined, { captain: false })
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
  const tile = 10 * g.width + 12
  assert.equal(act(g, { kind: 'build', i: tile, type: 0 }), undefined)
  assert.equal(act(g, { kind: 'build', i: tile + maulOffset(1), type: 0 }, 2), undefined)
  const pending = resourceSlots(g)
  assert.deepEqual(pending.seats, [1, 3])
  assert.equal(pending.team.reserved, 1)
  for (let n = 0; n < 200 && g.towers.length < 2; n++) step(g)
  assert.equal(g.towers.filter(t => t.side === 1).length, 1)
  const usage = resourceSlots(g)
  assert.equal(usage.team.built, 1)
  assert.equal(usage.team.reserved, 0)
  assert.equal(usage.bySeat.get(1).used, 1)
  assert.equal(usage.bySeat.get(3).used, 0)
  assert.equal(usage.bySeat.get(1).cap + usage.bySeat.get(3).cap, usage.team.cap)
})

test('the practice range hides building resources and wave controls', t => {
  const { elements } = fakeDom(t)
  const g = fresh('endless', 1, 7, 'normal', undefined, 'sprengplatz')
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  g.hero = g.party[0]
  const app = { g, seat: 1, online: true, selection: noneSelection(), keys: new Set(), arrows: new Set() }
  const hud = createHud(app, { send() {}, toast() {}, drafting() {} })
  hud.refreshCatalog()
  hud.update()
  assert.equal(elements.get('resourcePanel').hidden, true)
  assert.equal(elements.get('wavePanel').hidden, true)
})

test('dashboard summarizes tower slots and normalized Warden items', () => {
  assert.equal(slotSummary({ used: 2, cap: 5 }), '2 / 5')
  assert.equal(slotSummary(null), null)
  assert.equal(slotSummary({ used: 0 }), null)
  assert.equal(inventoryEntries(null), null)
  const items = inventoryEntries([1, null, 2, 0])
  assert.equal(items.length, 4)
  assert.equal(items[0].name, 'Fang')
  assert.equal(items[1], null)
  assert.equal(items[2].name, 'Prism')
  assert.equal(items[3], null)
})

test('controller labels resolve player names, AI seats and fallbacks', () => {
  const roster = [
    { seat: 1, name: 'Mira', bot: false },
    { seat: 2, name: '', bot: false },
    { seat: 3, name: 'AI 3', bot: true },
  ]
  assert.equal(controllerName(roster, 1), 'Mira')
  assert.equal(controllerName(roster, 2), 'Spieler 2')
  assert.equal(controllerName(roster, 3), 'AI 3')
  assert.equal(controllerName(roster, 9), 'Spieler 9')
  assert.equal(controllerName(undefined, 1), 'Spieler 1')
  assert.equal(controllerName(roster, null), '')
})

test('personal crew and shared Wardens get distinct kinds and titles', () => {
  assert.equal(characterKind(-1), 'crew')
  assert.equal(characterKind('ranger'), 'crew')
  assert.equal(characterKind(0), 'warden')
  assert.equal(characterKind(undefined), null)
  assert.equal(characterTitle(-1), 'Baumeister')
  assert.equal(characterTitle('ranger'), 'Schütze')
  assert.equal(characterTitle(0), 'Archer')
})

test('roster member kind uses server metadata and falls back to the role name', () => {
  assert.equal(memberKind({ role: 'Rowan', kind: 'warden' }), 'warden')
  assert.equal(memberKind({ role: 'Builder', kind: 'crew' }), 'crew')
  assert.equal(memberKind({ role: 'Watching', kind: null }), null)
  assert.equal(memberKind({ role: 'Rowan' }), 'warden')
  assert.equal(memberKind({ role: 'Rifleman' }), 'crew')
  assert.equal(memberKind({ role: 'Builder' }), 'crew')
  assert.equal(memberKind(null), null)
})

test('gold panel counts the whole team in Journey and Endless, including reservations from other seats', () => {
  for (const g of [fresh('journey', 1, 7), fresh('endless', 1, 7, 'normal', 'forest')]) {
    g.party = [{ player: 1, type: 0 }, { player: 2, type: -1, orders: [{ kind: 'build', planned: true, i: 18 }] }]
    g.towers = [{ owner: 1, i: 17 }]
    const slots = resourceSlots(g)
    assert.equal(slots.scope.active, true)
    assert.deepEqual(slots.rows.map(row => [row.used, row.cap]), [[1, 10], [1, 10]])
    assert.deepEqual([slots.team.built, slots.team.reserved, slots.team.used, slots.team.cap], [1, 1, 2, 20])
  }
})

test('campaign party roster exposes leadership, companions and offline state', t => {
  assert.deepEqual(partyMemberState({ bot: true }), ['KI-Begleiter', 'ready'])
  assert.deepEqual(partyMemberState({ online: false }), ['Nicht verbunden', 'away'])
  assert.deepEqual(partyMemberState({ online: true }), ['Verbunden', 'ready'])

  fakeDom(t)
  const list = document.createElement('ul')
  const clicks = []
  renderPartyRoster(list, {
    leader: 1,
    members: [
      {
        seat: 1, name: 'Alice', color: '#51f8d6', bot: false, online: true, leader: true,
      },
      {
        seat: 2, name: 'Bob', color: '#ffda83', bot: false, online: false, leader: false,
      },
      {
        seat: 3, name: 'AI 3', color: '#ff9c7a', bot: true, online: true, leader: false,
      },
    ],
  }, {
    seat: 1,
    onAction: member => member.seat === 2
      ? [{ label: 'Bot übernimmt', onclick: () => clicks.push(member.seat) }]
      : [],
  })
  assert.equal(list.children.length, 3)
  const [alice, bob, bot] = list.children
  assert.ok(alice.children.some(child => child.textContent === 'Anführer'))
  assert.ok(!alice.children.some(child => child.className === 'player-role'))
  assert.ok(bob.children.some(child => child.textContent === 'Nicht verbunden'))
  assert.ok(bob.children.some(child => child.className === 'room-actions'))
  assert.ok(bot.children.some(child => child.className === 'player-tag ai'))
  const actionRow = bob.children.find(child => child.className === 'room-actions')
  actionRow.children[0].onclick()
  assert.deepEqual(clicks, [2])
})

test('party strip follows leadership, disconnected seats and bot replacement', t => {
  fakeDom(t)
  const strip = document.createElement('ul')
  const alice = { seat: 1, name: 'Alice', online: true, leader: true }
  const bob = { seat: 2, name: 'Bob', online: false }
  renderPartyStrip(strip, [alice, bob], 1)
  assert.equal(strip.children[0].className, 'leader mine')
  assert.equal(strip.children[1].children[1].textContent, 'Nicht verbunden')
  renderPartyStrip(strip, [{ ...alice, leader: false, online: false }, { ...bob, online: true, leader: true }], 1)
  assert.equal(strip.children[0].className, 'offline mine')
  assert.equal(strip.children[1].className, 'leader')
  renderPartyStrip(strip, [{ seat: 2, bot: true }], 1)
  assert.equal(strip.children[0].children[0].textContent, 'KI 2')
})

test('active campaign exposes the suspend controls and closes them cleanly', t => {
  fakeDom(t)
  const controls = document.getElementById('campaignControls')
  controls.hidden = true
  const sent = []
  const app = { online: true, seat: 1 }
  const map = createPartyMap(app, {
    drawLandscape() {},
    send: (...args) => sent.push(args),
    onMenu() {},
    releaseGameplayInput() {},
  })
  const encounter = {
    id: 'attempt-1', destination: 'ravine', variant: 'standard', mode: 'journey', difficulty: 'easy',
    objectives: [{ kind: 'waves', progress: 0, target: 4 }],
  }
  const snapshot = {
    stage: 'active', revision: 7, encounter,
    allowed: { suspend: true, abandon: true, endSession: false }, reasons: {},
  }
  map.updateActive(snapshot)
  assert.equal(controls.hidden, false)
  const suspend = document.getElementById('campaignControlsSuspend')
  assert.equal(suspend.disabled, false)
  suspend.onclick()
  assert.deepEqual(sent, [['suspend', null, { destination: 'ravine', variant: 'standard', attemptId: 'attempt-1' }]])
  map.closeControls()
  assert.equal(controls.hidden, true)
})

test('discard consent expires with the leader, revision or selected attempt', () => {
  const attempt = { id: 'a', destination: 'ravine', variant: 'standard' }
  const target = { kind: 'abandon', revision: 3, attemptId: 'a', destination: 'ravine', variant: 'standard' }
  const map = { revision: 3, allowed: { abandon: true }, attempts: [attempt] }
  assert.ok(confirmationValid(target, map))
  assert.ok(confirmationValid(target, { ...map, encounter: attempt }))
  assert.equal(confirmationValid(target, { ...map, allowed: { abandon: false } }), false)
  assert.equal(confirmationValid(target, { ...map, revision: 4 }), false)
  assert.equal(confirmationValid(target, { ...map, attempts: [{ ...attempt, id: 'b' }] }), false)
  assert.equal(confirmationValid(target, { ...map, encounter: { ...attempt, variant: 'other' } }), false)
})
