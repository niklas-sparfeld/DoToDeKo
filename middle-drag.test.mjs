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

test('trackpad drags pan and rotate without a middle button while Alt+click still pings', t => {
  const { app, map, pointer, view, calls } = controls(t)
  const startAngle = -0.4, startTilt = 0.8
  view.angle = startAngle
  view.tilt = startTilt
  view.rotate = (angle, tilt) => calls.push(['rotate', angle, tilt])
  view.anchor = (point, x, y) => calls.push(['anchor', point, x, y])

  const rotateDown = pointer(200, { pointerId: 9, button: 0, clientX: 200, clientY: 200, altKey: true, shiftKey: true })
  map.onpointerdown(rotateDown)
  assert.equal(app.drag.kind, 'rotate')
  map.onpointermove(pointer(250, { pointerId: 9, button: 0, clientX: 250, clientY: 230, altKey: true, shiftKey: true }))
  const rotated = calls.at(-1)
  assert.equal(rotated[0], 'rotate')
  assert.ok(Math.abs(rotated[1] - (startAngle - 50 * Math.PI / 600)) < 1e-9)
  assert.ok(Math.abs(rotated[2] - (startTilt + 30 * Math.PI / 900)) < 1e-9)
  map.onpointerup(pointer(250, { pointerId: 9, button: 0, clientX: 250, clientY: 230, altKey: true, shiftKey: true }))
  assert.equal(calls.some(call => call[0] === 'ping'), false)

  const panDown = pointer(300, { pointerId: 10, button: 0, clientX: 300, clientY: 300, altKey: true })
  map.onpointerdown(panDown)
  assert.equal(app.drag.kind, 'pan')
  map.onpointermove(pointer(340, { pointerId: 10, button: 0, clientX: 340, clientY: 300, altKey: true }))
  assert.equal(calls.at(-1)[0], 'anchor')
  assert.equal(calls.at(-1)[2], 340)
  map.onpointerup(pointer(340, { pointerId: 10, button: 0, clientX: 340, clientY: 300, altKey: true }))

  const tap = pointer(320, { pointerId: 11, button: 0, clientX: 320, clientY: 200, altKey: true })
  map.onpointerdown(tap)
  map.onpointerup(tap)
  assert.equal(calls.at(-1)[0], 'ping')
})

test('trackpad scroll, mouse wheel and pinch zoom as before while Alt+scroll orbits', t => {
  const { map, view, calls } = controls(t)
  view.angle = -0.4
  view.tilt = 0.8
  view.move = (a, b) => {
    view.a = a
    view.b = b
    calls.push(['pan', a, b])
  }
  view.rotate = (angle, tilt) => calls.push(['rotate', angle, tilt])
  view.zoom = (z, x, y) => calls.push(['zoom', z, x, y])
  const wheel = (options) => map.onwheel({
    preventDefault() {}, clientX: 400, clientY: 300, deltaMode: 0, ...options,
  })

  wheel({ deltaX: 12, deltaY: -8 })
  const trackpadZoom = calls.at(-1)
  assert.equal(trackpadZoom[0], 'zoom')
  assert.ok(Math.abs(trackpadZoom[1] - Math.exp(8 * 0.0018)) < 1e-9)
  assert.equal(trackpadZoom[2], 400)
  assert.equal(trackpadZoom[3], 300)

  wheel({ deltaY: 100 })
  assert.equal(calls.at(-1)[0], 'zoom')
  wheel({ deltaY: 12, ctrlKey: true })
  assert.equal(calls.at(-1)[0], 'zoom')

  wheel({ deltaX: 12, deltaY: -8, shiftKey: true })
  const pan = calls.at(-1)
  assert.equal(pan[0], 'pan')
  assert.ok(Math.abs(view.a - 412) < 1e-9)
  assert.ok(Math.abs(view.b - 292) < 1e-9)

  wheel({ deltaX: 30, deltaY: -20, altKey: true })
  const orbit = calls.at(-1)
  assert.equal(orbit[0], 'rotate')
  assert.ok(Math.abs(orbit[1] - (-0.4 - 30 * Math.PI / 600)) < 1e-9)
  assert.ok(Math.abs(orbit[2] - (0.8 - 20 * Math.PI / 900)) < 1e-9)
})
