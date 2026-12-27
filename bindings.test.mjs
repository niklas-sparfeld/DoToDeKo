import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  BINDING_STORAGE, assignBinding, bindingLabel, cloneBindings, defaultBindings, eventKeyCode,
  matchesBinding, normalizeBindingCode, normalizeBindings, readBindings, writeBindings,
} from './public/bindings.js'
import { pickAttackTarget } from './public/targeting.js'

const root = fileURLToPath(new URL('.', import.meta.url))

test('bindings merge defaults, normalize physical codes and persist locally', () => {
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  }
  const defaults = defaultBindings()
  assert.equal(defaults.builder.tower0, 'KeyY')
  assert.equal(defaults.builder.tower1, 'KeyX')
  assert.equal(defaults.builder.tower2, 'KeyC')
  assert.equal(defaults.builder.tower3, 'KeyV')
  assert.equal(defaults.builder.tower4, 'KeyT')
  assert.equal(defaults.builder.trade0, 'KeyA')
  assert.equal(defaults.builder.trade1, 'KeyS')
  assert.equal(defaults.builder.repair, 'KeyR')
  assert.equal(defaults.builder.rush, 'KeyE')
  assert.equal(defaults.builder.stop, undefined)
  assert.equal(defaults.builder.idleWorker, undefined)
  assert.equal(defaults.builder.idleGrid, undefined)
  assert.equal(defaults.builder.queueToggle, undefined)
  assert.equal(defaults.builder.queue, undefined)
  // Old default builder keys migrate, while custom bindings are preserved.
  const migrated = normalizeBindings({ builder: {
    tower0: 'KeyQ', tower1: 'KeyW', tower2: 'KeyE', tower3: 'KeyR',
    repair: 'KeyA', rush: 'KeyT', queueToggle: 'KeyD', stop: 'KeyS',
  } })
  assert.equal(migrated.builder.tower0, 'KeyY')
  assert.equal(migrated.builder.tower1, 'KeyX')
  assert.equal(migrated.builder.tower2, 'KeyC')
  assert.equal(migrated.builder.tower3, 'KeyV')
  assert.equal(migrated.builder.repair, 'KeyR')
  assert.equal(migrated.builder.rush, 'KeyE')
  assert.equal(migrated.builder.queueToggle, undefined)
  assert.equal(migrated.builder.stop, undefined)
  assert.equal(normalizeBindings({ builder: { repair: 'KeyR' } }).builder.repair, 'KeyR')
  assert.equal(normalizeBindings({ builder: { repair: 'KeyL' } }).builder.repair, 'KeyL')
  assert.equal(defaults.hero.attackMove, 'KeyA')
  assert.equal(defaults.hero.attackMoveAlt, undefined)
  for (const id of ['attackOnly', 'attackMoveStep', 'suspend']) assert.equal(defaults.hero[id], '')
  assert.equal(defaults.hero.stats, 'KeyC')
  assert.equal(defaults.builder.centerSelection, 'KeyC')
  assert.equal(defaults.builder.alerts, 'KeyB')
  assert.equal(defaults.builder.bases, 'Backspace')
  assert.equal(defaults.common.deployment, '')
  assert.equal(defaults.hero.cast0, 'KeyQ')
  assert.equal(defaults.hero.item3, 'Digit5')
  assert.equal(defaults.common.ping, 'KeyG')
  assert.equal(defaults.common.follow, 'Space')
  const migratedCamera = normalizeBindings({ builder: { alerts: 'Space' }, common: { follow: 'KeyY' } })
  assert.equal(migratedCamera.common.follow, 'Space')
  assert.equal(migratedCamera.builder.alerts, 'KeyB')
  assert.equal(defaults.common.pause, 'KeyP')
  assert.equal(defaults.hero.center, 'F1')
  assert.equal(defaults.hero.ally4, 'F5')
  assert.equal(defaults.common.zoomIn, 'PageUp')
  assert.equal(normalizeBindingCode('ShiftLeft'), 'Shift')
  assert.equal(normalizeBindingCode('ControlRight'), 'Control')
  assert.equal(eventKeyCode({ key: 'Shift', code: 'ShiftLeft' }), 'Shift')
  assert.equal(eventKeyCode({ key: 'å', code: 'KeyA' }), 'KeyA')

  const custom = assignBinding(defaults, 'builder', 'tower0', 'KeyN')
  assert.equal(custom.builder.tower0, 'KeyN')
  assert.equal(defaults.builder.tower0, 'KeyY', 'assigning returns a new map')
  const swapped = assignBinding(custom, 'builder', 'tower1', 'KeyN')
  assert.equal(swapped.builder.tower1, 'KeyN')
  assert.equal(swapped.builder.tower0, 'KeyX', 'conflicting bindings swap within the role')
  writeBindings(storage, swapped)
  assert.equal(JSON.parse(memory.get(BINDING_STORAGE)).builder.tower0, 'KeyX')
  assert.deepEqual(readBindings(storage), swapped)
  memory.set(BINDING_STORAGE, '{bad json')
  assert.deepEqual(readBindings(storage), defaults)
  assert.deepEqual(normalizeBindings({ hero: { suspend: 'KeyL' } }).hero.suspend, 'KeyL')
  assert.equal(matchesBinding('KeyA', 'KeyA'), true)
  assert.equal(matchesBinding('KeyA', ''), false)
})

test('binding labels use compact human key names', () => {
  assert.equal(bindingLabel('KeyA'), 'A')
  assert.equal(bindingLabel('Digit5'), '5')
  assert.equal(bindingLabel('Shift'), 'Shift')
  assert.equal(bindingLabel('Backquote'), '`')
  assert.equal(bindingLabel('F8'), 'F8')
  assert.equal(bindingLabel('PageUp'), 'PgUp')
  assert.equal(bindingLabel(''), 'Unbound')
})

test('keybindings live in the overhead-only settings tab', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  const menuStart = html.indexOf('<dialog id="menu"')
  const menu = html.slice(menuStart, html.indexOf('</dialog>', menuStart))
  assert.doesNotMatch(menu, /id="openKeybindings"/)
  assert.doesNotMatch(menu, /id="bindingRows"/)
  assert.doesNotMatch(html, /<dialog id="keybindings"/)
  const dialogStart = html.indexOf('<dialog id="settings"')
  assert.ok(dialogStart > 0)
  const dialog = html.slice(dialogStart, html.indexOf('</dialog>', dialogStart))
  assert.match(dialog, /id="settingsTabKeys"[^>]*aria-controls="settingsPanelKeys"[^>]*hidden/)
  assert.match(dialog, /id="settingsPanelKeys"[^>]*aria-labelledby="settingsTabKeys"/)
  assert.match(dialog, /id="bindingRows"/)
  assert.match(dialog, /id="resetBindings"/)
  assert.match(dialog, /Belegung anklicken und dann eine Taste drücken\. Esc bricht ab\./)
  const css = readFileSync(join(root, 'public/styles/overlays.css'), 'utf8')
  assert.match(css, /#settings\s*\{[^}]*width:\s*min\(700px, 94vw\)/s)
  assert.match(css, /#bindingRows\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit/s)
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  const settings = readFileSync(join(root, 'public/client-settings.js'), 'utf8')
  assert.match(client, /import \{ createSettingsUi, settingsTabs \} from '\.\/client-settings\.js'/)
  assert.match(settings, /function renderBindings\(\)/)
  assert.match(settings, /if \(activeSettingsTab === 'keys'\) renderBindings\(\)/)
  assert.match(settings, /cursor\.beginBindingCapture\(group\.role, item\.id\)/)
  assert.match(settings, /row\.dataset\.role = group\.role/)
  assert.match(settings, /row\.dataset\.id = item\.id/)
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  assert.match(input, /const anyDialogOpen = \(\) =>/)
  assert.match(input, /bindBinding = \{ role, id \}/)
  assert.match(input, /document\.pointerLockElement === map/)
})

test('attack-move cursor priority prefers nearby cursor targets with hero fallback', () => {
  const origin = { a: 0, b: 0 }
  const cursor = { a: 10, b: 0 }
  const nearHero = { id: 1, a: 1, b: 0 }
  const nearCursor = { id: 9, a: 9.5, b: 0 }
  const far = { id: 2, a: 20, b: 0 }
  assert.equal(pickAttackTarget([nearHero, nearCursor, far], origin, cursor, false).id, 1)
  assert.equal(pickAttackTarget([nearHero, nearCursor, far], origin, cursor, true).id, 9)
  assert.equal(pickAttackTarget([nearHero, far], origin, cursor, true).id, 1)
  assert.equal(pickAttackTarget([
    { id: 9, a: 2, b: 0 }, { id: 3, a: -2, b: 0 },
  ], origin, origin, false).id, 3, 'equal distance breaks by lower id')
  assert.equal(pickAttackTarget([], origin, cursor, true), null)
  assert.deepEqual(cloneBindings(defaultBindings()), defaultBindings())
})
