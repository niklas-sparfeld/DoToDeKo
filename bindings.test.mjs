import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BINDING_STORAGE, assignBinding, bindingLabel, cloneBindings, defaultBindings, eventKeyCode,
  matchesBinding, normalizeBindingCode, normalizeBindings, readBindings, writeBindings,
} from './public/bindings.js'
import { pickAttackTarget } from './public/targeting.js'

test('bindings merge defaults, normalize physical codes and persist locally', () => {
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  }
  const defaults = defaultBindings()
  assert.equal(defaults.builder.tower4, undefined)
  const stored = normalizeBindings({ builder: {
    tower0: 'KeyQ', tower1: 'KeyW', tower2: 'KeyE', tower3: 'KeyR',
    repair: 'KeyA', rush: 'KeyT', alerts: 'Space', queueToggle: 'KeyD', stop: 'KeyS',
  }, common: { follow: 'KeyY' } })
  assert.equal(stored.builder.tower0, 'KeyQ')
  assert.equal(stored.builder.tower1, 'KeyW')
  assert.equal(stored.builder.tower2, 'KeyE')
  assert.equal(stored.builder.tower3, 'KeyR')
  assert.equal(stored.builder.repair, 'KeyA')
  assert.equal(stored.builder.rush, 'KeyT')
  assert.equal(stored.builder.alerts, 'Space')
  assert.equal(stored.common.follow, 'KeyY')
  assert.equal(stored.builder.queueToggle, undefined)
  assert.equal(stored.builder.stop, undefined)
  assert.equal(normalizeBindings({ builder: { repair: 'KeyR' } }).builder.repair, 'KeyR')
  assert.equal(normalizeBindings({ builder: { repair: 'KeyL' } }).builder.repair, 'KeyL')
  assert.equal(normalizeBindingCode('ShiftLeft'), 'Shift')
  assert.equal(normalizeBindingCode('ControlRight'), 'Control')
  assert.equal(eventKeyCode({ key: 'Shift', code: 'ShiftLeft' }), 'Shift')
  assert.equal(eventKeyCode({ key: 'å', code: 'KeyA' }), 'KeyA')

  const original = defaults.builder.tower0
  const custom = assignBinding(defaults, 'builder', 'tower0', 'KeyN')
  assert.equal(custom.builder.tower0, 'KeyN')
  assert.equal(defaults.builder.tower0, original, 'assigning returns a new map')
  const swapped = assignBinding(custom, 'builder', 'tower1', 'KeyN')
  assert.equal(swapped.builder.tower1, 'KeyN')
  assert.equal(swapped.builder.tower0, defaults.builder.tower1, 'conflicting bindings swap within the role')
  writeBindings(storage, swapped)
  assert.deepEqual(readBindings(storage), swapped)
  const assignedBuilder = assignBinding(defaults, 'builder', 'tower0', 'KeyQ')
  const assignedCamera = assignBinding(assignedBuilder, 'common', 'follow', 'KeyY')
  const assignedAlerts = assignBinding(assignedCamera, 'builder', 'alerts', 'Space')
  writeBindings(storage, assignedAlerts)
  assert.deepEqual(readBindings(storage), assignedAlerts)
  assert.equal(readBindings(storage).builder.tower0, 'KeyQ')
  assert.equal(readBindings(storage).common.follow, 'KeyY')
  assert.equal(readBindings(storage).builder.alerts, 'Space')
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
