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

test('Space toggles persistent camera follow on the player character', t => {
  const { app, input, press, view } = controls(t, { hero: true })
  assert.equal(input.followLocked(), false)
  assert.equal(input.focusTarget(1), null)
  assert.equal(press(' '), true)
  assert.equal(input.followLocked(), true)
  assert.deepEqual(view.focused, [app.g.hero.a, app.g.hero.b])
  assert.equal(input.focusTarget(1).kind, 'follow')
  app.g.hero.a += 2.5
  assert.equal(input.focusTarget(1).a, app.g.hero.a, 'follow tracks movement')
  press(' ')
  assert.equal(input.followLocked(), false)
  assert.equal(input.focusTarget(1), null)
  app.g.hero.a += 1
  assert.equal(input.focusTarget(1), null)
})

test('Ctrl+skill learns or upgrades without entering cast targeting', t => {
  const { app, calls, press } = controls(t, { hero: true })
  for (const key of 'qwer') {
    assert.equal(press(key, true), true, 'Ctrl+key prevents the browser default')
  }
  assert.deepEqual(calls, [
    ['learn', null, { slot: 0 }],
    ['learn', null, { slot: 1 }],
    ['learn', null, { slot: 2 }],
    ['learn', null, { slot: 3 }],
  ])
  assert.equal(app.tool, 'move')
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
  const seqs = calls.map(call => call[2].seq)
  assert.ok(seqs.every(Number.isInteger))
  assert.ok(seqs.every((seq, index) => !index || seq > seqs[index - 1]))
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
