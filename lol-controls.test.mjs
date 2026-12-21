import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readCatalog } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { fresh } from './public/game.js'
import { basicStatPages, nextBasicStatPage, normalizeBasicStatPage } from './public/hero-stats.js'
import {
  clearOverviewState, createOverviewState, overviewVisible, setOverviewHeld, toggleOverviewPinned,
} from './public/overview.js'
import { hasKeyboardFocus, isButtonLike, isEditableTarget, isNativeActivation } from './public/keyboard.js'

configure(readCatalog())
const root = fileURLToPath(new URL('.', import.meta.url))

test('Ctrl+C basic stat pages cycle Combat and Vitals with live hero values', () => {
  const g = fresh('forest', 1, 6)
  const hero = { type: 0, player: 1, level: 1, xp: 0, points: 0, learned: {}, inventory: [1, 0, 0, 0], hp: 90 }
  const pages = basicStatPages(g, hero)
  assert.deepEqual(pages.map(page => page.key), ['combat', 'vitals'])
  assert.deepEqual(pages[0].stats.map(stat => stat.key), ['damage', 'speed', 'range', 'armor'])
  assert.deepEqual(pages[1].stats.map(stat => stat.key), ['hp', 'move', 'physical', 'magic'])
  assert.equal(pages[1].stats[0].value, '90/' + rules.loadouts.heroes[0].hp)
  assert.ok(pages[0].stats[0].value >= rules.loadouts.heroes[0].attack + 2)
  assert.equal(normalizeBasicStatPage(3), 1)
  assert.equal(normalizeBasicStatPage(-1), 0)
  assert.equal(nextBasicStatPage(0), 1)
  assert.equal(nextBasicStatPage(1), 0)
  assert.deepEqual(basicStatPages(g, { type: -1 }), [])
})

test('hero Tab holds a stats glance while O or the player count pins it', () => {
  let state = createOverviewState()
  assert.equal(overviewVisible(state), false)
  state = setOverviewHeld(state, true)
  assert.equal(overviewVisible(state), true)
  assert.equal(state.pinned, false)
  state = setOverviewHeld(state, false)
  assert.equal(overviewVisible(state), false, 'releasing Tab hides an unpinned glance')
  state = toggleOverviewPinned(state)
  assert.equal(state.pinned, true)
  state = setOverviewHeld(state, true)
  state = setOverviewHeld(state, false)
  assert.equal(overviewVisible(state), true, 'a pinned overlay survives Tab release')
  state = clearOverviewState(state)
  assert.equal(overviewVisible(state), false)
})

test('keyboard helpers keep editable fields and keyboard-focused buttons native', () => {
  const input = {
    matches: sel => sel.includes('input'),
    closest: sel => sel.includes('input') ? input : null,
  }
  assert.equal(isEditableTarget(input), true)
  assert.equal(isEditableTarget({ matches: () => false, closest: () => null }), false)
  const button = {
    matches: sel => sel === ':focus-visible',
    closest: sel => sel.includes('button') ? button : null,
  }
  assert.equal(isButtonLike(button), true)
  assert.equal(hasKeyboardFocus(button), true)
  assert.equal(isNativeActivation(button, ' '), true)
  assert.equal(isNativeActivation(button, 'Enter'), true)
  assert.equal(isNativeActivation(button, 'KeyQ'), false)
  assert.equal(hasKeyboardFocus({ matches: () => false, closest: () => null }), false)
})

test('completed League controls are wired without global context-menu capture', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  const overview = readFileSync(join(root, 'public/overview.js'), 'utf8')
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  const hud = readFileSync(join(root, 'public/hud.js'), 'utf8')
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  assert.doesNotMatch(html, /window\.addEventListener\('contextmenu'/)
  assert.match(input, /GAME_SURFACE_SELECTOR = '#map, #mini, #route, #overview, #world, #woods, #camp'/)
  assert.match(input, /contextmenu/)
  assert.match(input, /matchesBinding\(bcode, bindings\.hero\.stats\)[\s\S]*cycleHeroBasicStats/)
  assert.match(input, /return openMenu\?\.\(\)/)
  assert.match(client, /basicStatsPage: 0/)
  assert.match(client, /openMenu,/)
  assert.match(html, /id="viewCenter"/)
  assert.match(hud, /renderBasicStats/)
  assert.match(html, /Ctrl\+C cycles/)
  assert.match(overview, /setOverviewHeld/)
  assert.match(overview, /stopImmediatePropagation/)
  assert.match(readme, /Ctrl\+C\*\* cycles/)
  assert.match(readme, /heroes hold \*\*Tab\*\*/i)
})
