import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DOUBLE_TAP_MS,
  angleDelta,
  isDoubleTap,
  isTap,
  pinchGeometry,
  pinchZoom,
  rememberTap,
  slopFor,
} from './public/gestures.js'

test('tap slop is larger for touch and pen than mouse', () => {
  assert.equal(slopFor('mouse'), 5)
  assert.equal(slopFor('touch'), 10)
  assert.ok(slopFor('pen') > slopFor('mouse'))
  assert.equal(slopFor('unknown'), 10)
})

test('a short unmoved press is a tap, a drag or long press is not', () => {
  const start = 1000
  const drag = { startTime: start, moved: false }
  assert.equal(isTap(drag, start + 180), true)
  assert.equal(isTap({ ...drag, moved: true }, start + 180), false)
  assert.equal(isTap(drag, start + 900), false)
})

test('pinch geometry and zoom ratio follow two pointers', () => {
  const geometry = pinchGeometry({ x: 0, y: 0 }, { x: 60, y: 80 })
  assert.equal(geometry.distance, 100)
  assert.equal(geometry.x, 30)
  assert.equal(geometry.y, 40)
  assert.equal(pinchZoom(2, 100, 150), 3)
  assert.equal(pinchZoom(2, 100, 50), 1)
  assert.equal(pinchZoom(2, 0, 50), 2)
})

test('angle delta takes the short way around', () => {
  assert.ok(Math.abs(angleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9)
  assert.ok(Math.abs(angleDelta(0, Math.PI / 2) - Math.PI / 2) < 1e-9)
})

test('double tap requires nearby taps inside the window', () => {
  const previous = rememberTap(100, 100, 1000)
  assert.equal(isDoubleTap(previous, 110, 108, 1000 + DOUBLE_TAP_MS - 1), true)
  assert.equal(isDoubleTap(previous, 180, 100, 1100), false)
  assert.equal(isDoubleTap(previous, 100, 100, 1000 + DOUBLE_TAP_MS + 1), false)
  assert.equal(isDoubleTap(null, 100, 100, 1100), false)
})
