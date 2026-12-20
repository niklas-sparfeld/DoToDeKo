import test from 'node:test'
import assert from 'node:assert/strict'
import { controls } from './tests/input.mjs'

test('middle mouse drag rotates and tilts the world while Shift+middle drag pans', t => {
  const { app, map, pointer, view } = controls(t)
  const calls = []
  const startAngle = -0.4, startTilt = 0.8
  view.angle = startAngle
  view.tilt = startTilt
  view.rotate = (angle, tilt) => calls.push(['rotate', angle, tilt])
  view.anchor = (point, x, y) => calls.push(['anchor', point, x, y])

  const down = pointer(200, { pointerId: 7, button: 1, clientX: 200, clientY: 200 })
  map.onpointerdown(down)
  assert.equal(app.drag.kind, 'rotate')
  map.onpointermove(pointer(250, { pointerId: 7, button: 1, clientX: 250, clientY: 230 }))
  assert.equal(calls[0][0], 'rotate')
  assert.ok(Math.abs(calls[0][1] - (startAngle - 50 * Math.PI / 600)) < 1e-9)
  assert.ok(Math.abs(calls[0][2] - (startTilt + 30 * Math.PI / 900)) < 1e-9)
  map.onpointerup(pointer(250, { pointerId: 7, button: 1 }))
  assert.equal(app.drag, null)

  const panDown = pointer(300, { pointerId: 8, button: 1, clientX: 300, clientY: 300, shiftKey: true })
  map.onpointerdown(panDown)
  assert.equal(app.drag.kind, 'pan')
  map.onpointermove(pointer(340, { pointerId: 8, button: 1, clientX: 340, clientY: 300, shiftKey: true }))
  assert.equal(calls.at(-1)[0], 'anchor')
  assert.equal(calls.at(-1)[2], 340)
  map.onpointerup(pointer(340, { pointerId: 8, button: 1, shiftKey: true }))
})
