import test from 'node:test'
import assert from 'node:assert/strict'
import { START, freshThreeWatches } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { controls } from './tests/input.mjs'

test('builder Ctrl-click gathers towers, Ctrl+digit stores and Ctrl+Q/R scope to the active type', t => {
  const { app, calls, click, press, view } = controls(t)
  app.g.towers = [0, 0, 1].map((type, n) => ({ type, i: START + 10 + n, id: n + 1, level: 0 }))
  click(200, { ctrlKey: true })
  assert.equal(app.selection.towers.length, 2)
  press('c', true)
  assert.deepEqual(view.focused, [10.5, 10])
  click(240, { shiftKey: true })
  press('1', true)
  press('Escape')
  press('1')
  assert.equal(app.selection.towers.length, 3)
  press('Tab', false, true)
  press('q', true)
  press('r', true)
  const selection = [[START + 12, 1, 0]]
  assert.deepEqual(calls, [['upgrade', null, { selection }], ['sell', null, { selection }]])
  click(320, { ctrlKey: true })
  assert.equal(calls.at(-1)[2].pingKind, 'caution')
})

test('bare terrain retains worker, off-map orders approach and placement checks both previews', t => {
  const { app, calls, click } = controls(t)
  click(320)
  assert.equal(app.selection.kind, 'worker')
  click(760, { button: 2 })
  assert.equal(calls.length, 1)
  assert.equal(calls[0][1], null)
  for (const [kind, i, data] of calls) {
    assert.equal(kind, 'move')
    assert.equal(data.nearest, true)
    assert.equal(act(app.g, { kind, i, ...data }), undefined)
    assert.ok(app.g.hero.destination[0] < app.g.width)
  }
  for (const queue of [false, true]) {
    app.tool = 'build'
    app.type = 0
    click(320, { shiftKey: queue })
    assert.deepEqual(calls.at(-1), ['build', START + 16, { type: 0, queue }])
  }
})

test('the worker card routes E Rush, R Repair and YXCV simple towers while Q/W and Stop/Idle/Queue stay unbound', t => {
  const { app, calls, press } = controls(t)
  const slots = []
  document.getElementById('towers').children = [...'yxcv'].map((_, i) => ({
    click() { slots.push(i) },
  }))
  for (const key of 'ywx') press(key)
  assert.deepEqual(slots, [0, 1])
  assert.equal(app.tool, null)
  for (const key of 'sdf') press(key)
  assert.equal(app.tool, null)
  assert.deepEqual(calls, [])
  press('e')
  assert.equal(app.tool, 'rush')
  press('Escape')
  press('r')
  assert.equal(app.tool, 'repair')
  press('Escape')
  press('q')
  assert.equal(app.tool, null)
  for (const key of 'cv') press(key)
  assert.deepEqual(slots, [0, 1, 2, 3])
  assert.equal(press('t'), false, 'the removed Eye Tower shortcut stays unbound')
  assert.deepEqual(slots, [0, 1, 2, 3])
  assert.ok(!app.menu)
})

test('marquee edge scrolling reprojects the start and selects across frames without pointer motion', t => {
  const { app, map, pointer, input, window } = controls(t)
  app.g.hero.b = 5 // A worker in the box would take precedence over towers.
  app.g.towers = [{ i: START + 12, type: 0, id: 1 }]
  map.onpointerdown(pointer(200))
  const edge = pointer(799)
  window.dispatchEvent(Object.assign(new Event('pointermove'), edge))
  map.onpointermove(edge)
  for (let n = 0; n < 3; n++) assert.equal(input.frame(50).owner, 'edge')
  assert.ok(app.marquee.left < 150)
  map.onpointerup(edge)
  assert.equal(app.selection.towers[0]?.id, 1)
})

test('Space toggles persistent camera follow for the builder too', t => {
  const { app, input, press } = controls(t)
  press(' ')
  assert.equal(input.followLocked(), true)
  assert.equal(input.focusTarget(1).kind, 'follow')
  app.g.hero.a += 2
  assert.equal(input.focusTarget(1).a, app.g.hero.a)
  press(' ')
  assert.equal(input.followLocked(), false)
  assert.equal(input.focusTarget(1), null)
})

test('builder tower shortcuts still fire programmatic button clicks while the cursor is confined', t => {
  const { map, window, press } = controls(t)
  const doc = globalThis.document
  const previousLock = Object.getOwnPropertyDescriptor(doc, 'pointerLockElement')
  Object.defineProperty(doc, 'pointerLockElement', { value: map, configurable: true })
  t.after(() => previousLock
    ? Object.defineProperty(doc, 'pointerLockElement', previousLock)
    : delete doc.pointerLockElement)
  const slots = []
  document.getElementById('towers').children = [...'yxcv'].map((_, i) => ({
    click() { slots.push(i) },
  }))
  press('y')
  assert.deepEqual(slots, [0], 'shortcut invokes its tower button while confined')

  let clicks = 0
  const listener = () => { clicks++ }
  window.addEventListener('click', listener)
  t.after(() => window.removeEventListener('click', listener))
  const programmatic = new Event('click', { bubbles: true, cancelable: true })
  window.dispatchEvent(programmatic)
  assert.equal(programmatic.defaultPrevented, false)
  assert.equal(clicks, 1, 'programmatic clicks are not swallowed while confined')
  const native = new Event('click', { bubbles: true, cancelable: true })
  Object.defineProperty(native, 'isTrusted', { value: true })
  window.dispatchEvent(native)
  assert.equal(native.defaultPrevented, true)
  assert.equal(clicks, 1, 'native battlefield clicks stay suppressed while confined')
})

test('the removed D queue shortcut leaves Shift as the queue modifier', t => {
  const { app, calls, click, press } = controls(t)
  press('d')
  assert.equal(app.queueModifier, undefined)
  click(320, { button: 2 })
  assert.equal(calls.at(-1)[2].queue, false)
  click(320, { button: 2, shiftKey: true })
  assert.equal(calls.at(-1)[2].queue, true)
})

test('trade keys A/S click the chosen trade towers and offer Choose trade while undecided', t => {
  const { app, press } = controls(t)
  const g = freshThreeWatches(11)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  g.hero = g.party[0]
  app.g = g
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  const clicks = []
  document.getElementById('tradeTowers').children = [
    { dataset: { index: '4' }, click() { clicks.push('a') } },
    { dataset: { index: '5' }, click() { clicks.push('s') } },
  ]
  press('a')
  press('s')
  assert.deepEqual(clicks, ['a', 's'])

  const undecided = freshThreeWatches(12)
  assert.equal(act(undecided, { kind: 'deploy', type: -1 }), undefined)
  undecided.hero = undecided.party[0]
  app.g = undecided
  let opened = 0
  document.getElementById('tradeTowers').children = [
    { dataset: { chooseTrade: 'true' }, click() { opened++ } },
  ]
  press('a')
  assert.equal(opened, 1)
})

test('P toggles shared pause and ignores offline or repeated keydowns', t => {
  const { app, calls, press } = controls(t)
  press('p')
  assert.deepEqual(calls.at(-1), ['pause', null, { paused: true }])
  app.g.paused = true
  press('p')
  assert.deepEqual(calls.at(-1), ['pause', null, { paused: false }])
  app.online = false
  press('p')
  assert.equal(calls.filter(call => call[0] === 'pause').length, 2)
})

test('builder letter shortcuts follow the printed key on QWERTZ layouts', t => {
  const { app } = controls(t)
  const slots = []
  document.getElementById('towers').children = [...'yxcv'].map((_, i) => ({
    click() { slots.push(i) },
  }))
  document.onkeydown({ key: 'y', code: 'KeyZ', preventDefault() {} })
  assert.deepEqual(slots, [0])
  assert.equal(app.tool, null)
})
