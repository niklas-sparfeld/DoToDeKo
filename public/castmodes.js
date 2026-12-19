// Local per-slot hero cast mode preferences. Normal aims and confirms, Quick
// fires on press, and Quick + indicator previews while held and commits on release.
export const CAST_MODE_STORAGE = 'bramblewatch.castModes.v1'
export const CAST_MODES = Object.freeze(['normal', 'quick', 'quickIndicator'])
export const CAST_MODE_LABELS = Object.freeze({
  normal: 'Normal',
  quick: 'Quick',
  quickIndicator: 'Quick + indicator',
})

export function defaultCastModes() {
  return { 0: 'normal', 1: 'normal', 2: 'normal', 3: 'normal' }
}

export function normalizeCastMode(mode) {
  return CAST_MODES.includes(mode) ? mode : 'normal'
}

export function normalizeCastModes(data) {
  const out = defaultCastModes()
  if (!data || typeof data !== 'object') return out
  for (let slot = 0; slot < 4; slot++) {
    if (Object.hasOwn(data, slot)) out[slot] = normalizeCastMode(data[slot])
    else if (Array.isArray(data) && data[slot] != null) out[slot] = normalizeCastMode(data[slot])
  }
  return out
}

export function readCastModes(storage) {
  try {
    const raw = storage?.getItem(CAST_MODE_STORAGE)
    return raw ? normalizeCastModes(JSON.parse(raw)) : defaultCastModes()
  } catch {
    return defaultCastModes()
  }
}

export function writeCastModes(storage, modes) {
  try { storage?.setItem(CAST_MODE_STORAGE, JSON.stringify(normalizeCastModes(modes))) } catch {}
}

export function cycleCastMode(modes, slot) {
  const next = normalizeCastModes(modes)
  if (!Object.hasOwn(next, slot)) return next
  const index = CAST_MODES.indexOf(next[slot])
  next[slot] = CAST_MODES[(index + 1) % CAST_MODES.length]
  return next
}

export function castModeLabel(mode) {
  return CAST_MODE_LABELS[normalizeCastMode(mode)]
}

// Resolve a key press into the immediate client action. Modifiers keep their
// existing meaning: Shift quick-casts, Alt self-casts and Ctrl learns.
export function castPressAction(mode, { shape = 'circle', shift = false, alt = false, ctrl = false } = {}) {
  if (ctrl) return 'learn'
  if (alt) return 'self'
  if (shift) return 'quick'
  const resolved = normalizeCastMode(mode)
  if (shape === 'self') return 'quick'
  if (resolved === 'quick') return 'quick'
  if (resolved === 'quickIndicator') return 'hold'
  return 'aim'
}
