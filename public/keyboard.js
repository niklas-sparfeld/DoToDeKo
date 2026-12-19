// Keyboard dispatcher helpers. Native fields, modal controls and keyboard
// focused buttons take precedence over gameplay hotkeys.
export function isEditableTarget(target) {
  if (!target) return false
  if (target.matches?.('input, textarea, select, [contenteditable]')) return true
  return !!target.closest?.('input, textarea, select, [contenteditable]')
}

export function isButtonLike(target) {
  return !!target?.closest?.('button, a[href], summary, [role="button"]')
}

export function hasKeyboardFocus(target) {
  const control = target?.closest?.('button, a[href], summary, [role="button"]')
  if (!control || typeof control.matches !== 'function') return false
  try {
    return control.matches(':focus-visible')
  } catch {
    return false
  }
}

export function isNativeActivation(target, key) {
  if (key !== ' ' && key !== 'Enter' && key !== 'Spacebar') return false
  if (!isButtonLike(target)) return false
  if (hasKeyboardFocus(target)) return true
  return typeof document !== 'undefined' && target === document.activeElement
}
