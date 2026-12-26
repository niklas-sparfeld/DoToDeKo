import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { camera } from './public/camera.js'
import {
  DEFAULT_EDGE_SENSITIVITY, EDGE_BAND, MAX_EDGE_SENSITIVITY, MAX_FRAME_MS, MIN_EDGE_SENSITIVITY,
  PAN_SPEED, clampCursor, clampEdgeSensitivity, clampSensitivity, edgeIntent, inBounds,
  moveLogicalCursor, panCamera, panVector, resolveCamera, supportsPointerLockRightClick,
  wheelCameraAction, wheelDelta,
} from './public/cursor.js'

const rect = { left: 0, top: 0, right: 1279, bottom: 719 }
const root = fileURLToPath(new URL('.', import.meta.url))

test('battlefield click resumes confinement and Escape releases it without a header toggle', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.doesNotMatch(html, /id="confineCursor"/)
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  assert.match(input, /window\.addEventListener\('pointerup',[\s\S]*?GAME_SURFACE_SELECTOR[\s\S]*?requestConfine\(\)/)
  assert.match(input, /event\.code === 'Escape'[\s\S]*?releaseConfine\('escape'\)/)
  assert.doesNotMatch(input, /confineCursor|PREFERRED_STORAGE/)
  for (const file of ['public/client.js', 'public/hud.js', 'public/styles/overlays.css', 'public/styles/responsive.css']) {
    assert.doesNotMatch(readFileSync(join(root, file), 'utf8'), /confineCursor/)
  }
})

test('Firefox stays on the native cursor because pointer lock drops right-click orders', () => {
  assert.equal(supportsPointerLockRightClick('Mozilla/5.0 (Macintosh; rv:140.0) Gecko/20100101 Firefox/140.0'), false)
  assert.equal(supportsPointerLockRightClick('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0'), false)
  assert.equal(supportsPointerLockRightClick('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36'), true)
  assert.equal(supportsPointerLockRightClick(''), true)
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  const pointer = readFileSync(join(root, 'public/input-pointer.js'), 'utf8')
  assert.match(pointer, /supportsPointerLockRightClick\(navigator\.userAgent\)/)
  assert.match(pointer, /function requestConfine\(\) \{[\s\S]*?supportsPointerLockRightClick\(navigator\.userAgent\)/)
  assert.match(pointer, /function lockAcquired\(\) \{[\s\S]*?supportsPointerLockRightClick\(navigator\.userAgent\)[\s\S]*?exitPointerLock/)
  assert.match(input, /pointer\.requestConfine/)
  assert.match(input, /pointer\.lockAcquired/)
})

test('locked pointer handlers keep Firefox compatibility mouse movement alive', () => {
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  const handlers = {
    pointermove: "window.addEventListener('pointermove'",
    pointerdown: "window.addEventListener('pointerdown'",
    pointerup: "window.addEventListener('pointerup'",
    pointercancel: "window.addEventListener('pointercancel'",
  }
  for (const [type, marker] of Object.entries(handlers)) {
    const start = input.indexOf(marker)
    assert.ok(start >= 0, type)
    const end = input.indexOf('}, true)', start)
    assert.ok(end > start, type)
    const block = input.slice(start, end)
    assert.match(block, /isLocked\(\)/, type)
    assert.doesNotMatch(block, /event\.preventDefault/, type)
  }
  const down = input.slice(input.indexOf(handlers.pointerdown), input.indexOf('}, true)', input.indexOf(handlers.pointerdown)))
  assert.match(down, /handleLockedDown\(event\)/)
  assert.match(input, /addEventListener\('mousemove',[\s\S]*?handleLockedMove\(event\)/)
})

test('confined cursor clamps each axis and discards boundary overflow', () => {
  assert.deepEqual(clampCursor(-20, 900, rect), { x: 0, y: 719 })
  assert.equal(inBounds(0, 0, rect), true)
  assert.equal(inBounds(1280, 0, rect), false)
  // Pushing far past the right edge then reversing moves immediately.
  const atEdge = moveLogicalCursor({ x: 1270, y: 300 }, 500, 0, rect)
  assert.equal(atEdge.x, rect.right)
  const back = moveLogicalCursor(atEdge, -4, 0, rect)
  assert.equal(back.x, rect.right - 4)
  const scaled = moveLogicalCursor({ x: 100, y: 100 }, 10, -10, rect, 0.5)
  assert.deepEqual(scaled, { x: 105, y: 95 })
  assert.equal(clampSensitivity(Infinity), 1)
})

test('edge intent starts inside the band and clears outside the playable rect', () => {
  assert.deepEqual(edgeIntent(120, 120, rect), { x: 0, y: 0 })
  assert.deepEqual(edgeIntent(EDGE_BAND - 1, EDGE_BAND - 1, rect), { x: -1, y: -1 })
  assert.deepEqual(edgeIntent(rect.right - EDGE_BAND + 1, rect.bottom - EDGE_BAND + 1, rect), { x: 1, y: 1 })
  assert.deepEqual(edgeIntent(-1, 300, rect), { x: 0, y: 0 })
  assert.deepEqual(edgeIntent(1280, 300, rect), { x: 0, y: 0 })
  assert.deepEqual(edgeIntent(300, 720, rect), { x: 0, y: 0 })
})

test('camera owners resolve by priority and arrows override edge axes', () => {
  const all = {
    blocked: true, minimap: true, mmb: true, focus: true, lock: true,
    arrows: { x: 1, y: -1 }, edge: { x: -1, y: 1 },
  }
  assert.deepEqual(resolveCamera(all), { owner: 'inactive', x: 0, y: 0 })
  assert.deepEqual(resolveCamera({ ...all, blocked: false }), { owner: 'minimap', x: 0, y: 0 })
  assert.deepEqual(resolveCamera({ ...all, blocked: false, minimap: false }), { owner: 'mmb', x: 0, y: 0 })
  assert.deepEqual(resolveCamera({ ...all, blocked: false, minimap: false, mmb: false }), { owner: 'focus', x: 0, y: 0 })
  assert.deepEqual(resolveCamera({ ...all, blocked: false, minimap: false, mmb: false, focus: false }), { owner: 'lock', x: 0, y: 0 })
  assert.deepEqual(
    resolveCamera({ arrows: { x: 1, y: 0 }, edge: { x: -1, y: 1 } }),
    { owner: 'arrows', x: 1, y: 1 },
  )
  assert.deepEqual(resolveCamera({ edge: { x: 0, y: -1 } }), { owner: 'edge', x: 0, y: -1 })
  assert.deepEqual(resolveCamera(), { owner: 'idle', x: 0, y: 0 })
})

test('pan speed normalizes diagonals, caps long frames and uses zoom conversion', () => {
  const straight = panVector({ x: 1, y: 0 }, 25)
  const diagonal = panVector({ x: 1, y: 1 }, 25)
  assert.ok(Math.abs(Math.hypot(straight.x, straight.y) - PAN_SPEED * 0.025) < 1e-9)
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.y) - PAN_SPEED * 0.025) < 1e-9)
  assert.ok(Math.abs(diagonal.x - diagonal.y) < 1e-9)
  const capped = panVector({ x: 1, y: 0 }, 500)
  assert.ok(Math.abs(capped.x - PAN_SPEED * MAX_FRAME_MS / 1000) < 1e-9)
  assert.deepEqual(panVector({ x: 0, y: 0 }, 16), { x: 0, y: 0 })

  const view = camera(1280, 800)
  view.rotate(-0.7, 0.9)
  const before = [view.a, view.b]
  assert.equal(panCamera(view, { x: 1, y: 0 }, 50), true)
  const moved = [view.a - before[0], view.b - before[1]]
  const expected = PAN_SPEED * 0.05 / view.z
  assert.ok(Math.abs(Math.hypot(...moved) - expected) < 1e-9)
  assert.equal(panCamera(view, { x: 0, y: 0 }, 50), false)
})

test('wheel actions zoom by default while Shift pans and Alt orbits', () => {
  assert.equal(wheelDelta(3, 1), 48)
  assert.equal(wheelDelta(2, 2), 600)
  assert.equal(wheelDelta(Infinity, 0), 0)
  assert.equal(wheelCameraAction({ deltaX: 4, deltaY: -12, deltaMode: 0 }).kind, 'zoom')
  assert.equal(wheelCameraAction({ deltaX: 4, deltaY: 0, deltaMode: 0 }).kind, 'zoom')
  assert.equal(wheelCameraAction({ deltaY: 100, deltaMode: 0 }).kind, 'zoom')
  assert.equal(wheelCameraAction({ deltaY: 3, deltaMode: 1 }).kind, 'zoom')
  assert.equal(wheelCameraAction({ deltaY: 12, deltaMode: 0, ctrlKey: true }).kind, 'zoom')
  assert.deepEqual(wheelCameraAction({ deltaX: 4, deltaY: -12, deltaMode: 0, shiftKey: true }), {
    kind: 'pan', dx: 4, dy: -12,
  })
  assert.deepEqual(wheelCameraAction({ deltaX: 2, deltaY: 3, deltaMode: 1, altKey: true }), {
    kind: 'orbit', dx: 32, dy: 48,
  })
})

test('edge scroll sensitivity scales camera pan speed within clamps', () => {
  assert.equal(PAN_SPEED, 1430, 'default 1× matches the previous 1.3× speed (1100 × 1.3)')
  assert.equal(DEFAULT_EDGE_SENSITIVITY, 1)
  assert.equal(clampEdgeSensitivity(2), 2)
  assert.equal(clampEdgeSensitivity(Infinity), DEFAULT_EDGE_SENSITIVITY)
  assert.equal(clampEdgeSensitivity(0), MIN_EDGE_SENSITIVITY)
  assert.equal(clampEdgeSensitivity(99), MAX_EDGE_SENSITIVITY)
  const base = panVector({ x: 1, y: 0 }, 25)
  const fast = panVector({ x: 1, y: 0 }, 25, { sensitivity: 2 })
  assert.ok(Math.abs(fast.x - base.x * 2) < 1e-9)
  assert.deepEqual(
    panVector({ x: 1, y: 0 }, 25, { sensitivity: 0 }),
    panVector({ x: 1, y: 0 }, 25, { sensitivity: MIN_EDGE_SENSITIVITY }),
  )
  const view = camera(1280, 800)
  view.rotate(-0.7, 0.9)
  const before = [view.a, view.b]
  assert.equal(panCamera(view, { x: 1, y: 0 }, 50, { sensitivity: 2 }), true)
  const moved = Math.hypot(view.a - before[0], view.b - before[1])
  assert.ok(Math.abs(moved - (PAN_SPEED * 0.05 * 2) / view.z) < 1e-9)
})
