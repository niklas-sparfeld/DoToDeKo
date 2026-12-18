// Pure touch-gesture helpers shared by the map, minimap and tests.
export const TAP_SLOP = { mouse: 5, pen: 8, touch: 10 }
export const TAP_MS = 650
export const DOUBLE_TAP_MS = 320
export const DOUBLE_TAP_DIST = 30

export function slopFor(pointerType) {
  return TAP_SLOP[pointerType] ?? TAP_SLOP.touch
}

export function isTap(drag, now = performance.now()) {
  return !!drag && !drag.moved && now - drag.startTime <= TAP_MS
}

export function pinchGeometry(a, b) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  return {
    distance: Math.hypot(dx, dy),
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    angle: Math.atan2(dy, dx),
  }
}

export function pinchZoom(startZoom, startDistance, distance) {
  if (!(startDistance > 0) || !Number.isFinite(distance)) return startZoom
  const ratio = Math.max(0.05, Math.min(20, distance / startDistance))
  return startZoom * ratio
}

export function angleDelta(from, to) {
  let delta = (to - from) % (Math.PI * 2)
  if (delta > Math.PI) delta -= Math.PI * 2
  if (delta < -Math.PI) delta += Math.PI * 2
  return delta
}

export function isDoubleTap(previous, x, y, now = performance.now(), options = {}) {
  if (!previous) return false
  const ms = options.ms ?? DOUBLE_TAP_MS
  const distance = options.distance ?? DOUBLE_TAP_DIST
  return now - previous.time <= ms && Math.hypot(x - previous.x, y - previous.y) <= distance
}

export function rememberTap(x, y, now = performance.now()) {
  return { x, y, time: now }
}
