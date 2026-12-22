// Cursor position, edge scrolling and camera ownership helpers.
// Keep these pure so camera behavior can be tested without a browser.
export const EDGE_BAND = 10
export const PAN_SPEED = 1100
export const MAX_FRAME_MS = 50
export const DEFAULT_SENSITIVITY = 1
export const MIN_SENSITIVITY = 0.25
export const MAX_SENSITIVITY = 4
export const DEFAULT_EDGE_SENSITIVITY = 1
export const MIN_EDGE_SENSITIVITY = 0.25
export const MAX_EDGE_SENSITIVITY = 4
export const TRACKPAD_WHEEL_LIMIT = 60

// Firefox suppresses non-primary mouse buttons while the pointer is locked,
// so right-click ground orders cannot work in confined mode there.
export function supportsPointerLockRightClick(userAgent = '') {
  return !/\bFirefox\//i.test(String(userAgent ?? ''))
}

export function clampSensitivity(value) {
  const n = Number(value)
  return Number.isFinite(n)
    ? Math.max(MIN_SENSITIVITY, Math.min(MAX_SENSITIVITY, n))
    : DEFAULT_SENSITIVITY
}

export function clampEdgeSensitivity(value) {
  const n = Number(value)
  return Number.isFinite(n)
    ? Math.max(MIN_EDGE_SENSITIVITY, Math.min(MAX_EDGE_SENSITIVITY, n))
    : DEFAULT_EDGE_SENSITIVITY
}

export function inBounds(x, y, rect) {
  return Number.isFinite(x) && Number.isFinite(y) &&
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

export function clampCursor(x, y, rect) {
  return {
    x: Math.max(rect.left, Math.min(rect.right, Number.isFinite(x) ? x : rect.left)),
    y: Math.max(rect.top, Math.min(rect.bottom, Number.isFinite(y) ? y : rect.top)),
  }
}

// Apply one relative sample to a confined cursor, discarding overflow at each
// edge so reversing direction moves immediately.
export function moveLogicalCursor(position, dx, dy, rect, sensitivity = DEFAULT_SENSITIVITY) {
  const scale = clampSensitivity(sensitivity)
  return clampCursor(position.x + (dx || 0) * scale, position.y + (dy || 0) * scale, rect)
}

// An edge direction only exists while the pointer is inside the playable rect.
// Returning to the interior clears both axes; no last direction is retained.
export function edgeIntent(x, y, rect, band = EDGE_BAND) {
  if (!inBounds(x, y, rect)) return { x: 0, y: 0 }
  return {
    x: x < rect.left + band ? -1 : x > rect.right - band ? 1 : 0,
    y: y < rect.top + band ? -1 : y > rect.bottom - band ? 1 : 0,
  }
}

// Resolve one camera owner per frame. Inactive/modal/text entry blocks camera
// input; minimap scrub or field drag owns it next, then temporary focus and
// persistent lock. Arrow keys override the corresponding edge axis.
export function resolveCamera({
  blocked = false,
  minimap = false,
  mmb = false,
  focus = false,
  lock = false,
  arrows = { x: 0, y: 0 },
  edge = { x: 0, y: 0 },
} = {}) {
  if (blocked) return { owner: 'inactive', x: 0, y: 0 }
  if (minimap) return { owner: 'minimap', x: 0, y: 0 }
  if (mmb) return { owner: 'mmb', x: 0, y: 0 }
  if (focus) return { owner: 'focus', x: 0, y: 0 }
  if (lock) return { owner: 'lock', x: 0, y: 0 }
  const ax = Math.sign(arrows.x || 0), ay = Math.sign(arrows.y || 0)
  const ex = Math.sign(edge.x || 0), ey = Math.sign(edge.y || 0)
  const x = ax || ex, y = ay || ey
  return { owner: ax || ay ? 'arrows' : x || y ? 'edge' : 'idle', x, y }
}

// Screen-space pan distance for one frame. Diagonals are normalized and long
// frames are capped so a hidden tab cannot jump the camera.
export function panVector(
  intent,
  dtMs,
  { speed = PAN_SPEED, sensitivity = DEFAULT_EDGE_SENSITIVITY, maxMs = MAX_FRAME_MS } = {},
) {
  const ms = Math.max(0, Math.min(maxMs, Number.isFinite(dtMs) ? dtMs : 0))
  const length = Math.hypot(intent.x || 0, intent.y || 0)
  if (!length || !ms) return { x: 0, y: 0 }
  const distance = (speed * clampEdgeSensitivity(sensitivity) * ms) / 1000 / length
  return { x: intent.x * distance, y: intent.y * distance }
}

export function wheelDelta(value, mode = 0) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return mode === 1 ? n * 16 : mode === 2 ? n * 300 : n
}

// Classify an overhead wheel sample. Fine pixel-mode scrolling (small or
// fractional deltas, or any horizontal component) comes from a trackpad and
// pans the field; discrete mouse-wheel events and pinch gestures zoom. Shift
// also pans a wheel, and Alt turns any wheel into orbit/tilt.
export function wheelCameraAction(event = {}) {
  const rawX = Number(event.deltaX) || 0
  const rawY = Number(event.deltaY) || 0
  const mode = Number.isFinite(event.deltaMode) ? event.deltaMode : 0
  const dx = wheelDelta(rawX, mode)
  const dy = wheelDelta(rawY, mode)
  if (event.ctrlKey) return { kind: 'zoom', dx: 0, dy: 0 }
  if (event.altKey) return { kind: 'orbit', dx, dy }
  const fine = mode === 0 && (
    Math.abs(rawX) > 0 ||
    (Math.abs(rawY) > 0 && (!Number.isInteger(rawY) || Math.abs(rawY) < TRACKPAD_WHEEL_LIMIT))
  )
  if (event.shiftKey || fine) return { kind: 'pan', dx, dy }
  return { kind: 'zoom', dx: 0, dy: 0 }
}

// Move the camera once using its existing zoom conversion. screen.x/y are CSS
// pixels in projected view space, independent of rotation and tilt.
export function panCamera(view, intent, dtMs, options = {}) {
  const screen = panVector(intent, dtMs, options)
  if (!screen.x && !screen.y) return false
  const z = Number.isFinite(options.zoom) ? options.zoom : view.z
  view.move(view.a + screen.x / z, view.b + screen.y / z)
  return true
}
