import test from 'node:test'
import assert from 'node:assert/strict'
import { BINDING_STORAGE } from './public/bindings.js'
import { CAST_MODE_STORAGE } from './public/castmodes.js'
import { controls } from './tests/input.mjs'

test('hero shortcuts ignore builder rebinds and Ctrl+C cycles both basic stat pages', t => {
  const settings = { [BINDING_STORAGE]: { builder: { worker: 'KeyA', idleWorker: 'KeyV' }, hero: { attackOnly: 'KeyV' } } }
  const { app, press } = controls(t, { hero: true, settings })
  press('a')
  assert.equal(app.tool, 'attackMove')
  press('v')
  assert.equal(app.tool, 'attackOnly')
  press('c', true)
  assert.equal(app.basicStatsPage, 1)
  press('c', true)
  assert.equal(app.basicStatsPage, 0)
})

test('hero defaults leave specialist commands unbound and reset only the visible groups', t => {
  const settings = { [BINDING_STORAGE]: { builder: { tower0: 'KeyN' }, common: { ping: 'KeyB' } } }
  const { app, calls, press, input } = controls(t, { hero: true, settings })
  for (const key of 'xtvj') press(key)
  assert.equal(app.tool, 'move')
  assert.deepEqual(calls, [])
  input.resetBindings('hero')
  assert.equal(input.bindingLabel('builder', 'tower0'), 'N')
  assert.equal(input.bindingLabel('common', 'ping'), 'G')
})

test('Stop cancels active steering and pending updates until another right press', t => {
  const { click, move, press, calls } = controls(t, { hero: true })
  click(160, { button: 2 })
  move(220)
  move(260)
  press('s')
  move(300)
  click(320, { button: 2 })
  assert.deepEqual(calls.map(c => c[0]), ['move', 'stop', 'move'])
  assert.equal(calls.at(-1)[2].a, 16)
})

test('a quick cast replaces attack-move targeting and the next right click moves', t => {
  const { app, calls, click, press, move } = controls(t, { hero: true })
  move(260)
  press('a')
  press('e', false, true)
  assert.equal(app.tool, 'move')
  click(320, { button: 2 })
  assert.deepEqual(calls.map(c => c[0]), ['cast', 'move'])
})

test('indicator only commits on keyup at the latest pointer and can be canceled or superseded', t => {
  const settings = { [CAST_MODE_STORAGE]: { 2: 'quickIndicator' } }
  const { app, calls, click, press, release, move } = controls(t, { hero: true, settings })
  move(260)
  press('e')
  click(260)
  assert.equal(app.tool, 2)
  assert.equal(calls.length, 0)
  move(300)
  release('e')
  assert.equal(calls[0][2].a, 15)
  assert.equal(app.tool, 'move')
  press('e')
  click(300, { button: 2 })
  release('e')
  press('e')
  press('q', false, true)
  release('e')
  assert.deepEqual(calls.map(c => c[2].slot), [2, 0])
})

test('a touch tap supplies the indicator aim point without committing before keyup', t => {
  const settings = { [CAST_MODE_STORAGE]: { 2: 'quickIndicator' } }
  const { calls, click, press, release } = controls(t, { hero: true, settings })
  press('e')
  click(280, { pointerType: 'touch' })
  assert.equal(calls.length, 0)
  release('e')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'cast')
  assert.equal(calls[0][2].a, 14)
})

test('Warden ASDF targets, stops, toggles stats and focuses the hero', t => {
  const { app, calls, press, view } = controls(t, { hero: true })
  press('a')
  assert.equal(app.tool, 'attackMove')
  press('s')
  assert.equal(calls.at(-1)[0], 'stop')
  press('d')
  assert.equal(app.statsHeld, true)
  press('d')
  assert.equal(app.statsHeld, false)
  press('f')
  assert.deepEqual(view.focused, [app.g.hero.a, app.g.hero.b])
})
