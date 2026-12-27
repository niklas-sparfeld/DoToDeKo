// Local keyboard bindings per role plus shared menu bindings. Bindings are
// stored in the browser only and matched by physical key code where possible.
export const BINDING_STORAGE = 'bramblewatch.bindings.v1'

export const BINDING_GROUPS = [
  {
    role: 'builder',
    title: 'Builder commands',
    items: [
      { id: 'worker', label: 'Select builder', key: 'F1' },
      { id: 'tower0', label: 'Build Watchtower', key: 'KeyY' },
      { id: 'tower1', label: 'Build Ember', key: 'KeyX' },
      { id: 'tower2', label: 'Build Spire', key: 'KeyC' },
      { id: 'tower3', label: 'Build Frost', key: 'KeyV' },
      { id: 'tower4', label: 'Build Eye Tower', key: 'KeyT' },
      { id: 'trade0', label: 'Build trade attack tower', key: 'KeyA' },
      { id: 'trade1', label: 'Build trade aura tower', key: 'KeyS' },
      { id: 'repair', label: 'Repair', key: 'KeyR' },
      { id: 'rush', label: 'Rush construction', key: 'KeyE' },
      { id: 'relocate', label: 'Relocate tower', key: 'KeyX' },
      { id: 'centerSelection', label: 'Center selection (Ctrl/Alt)', key: 'KeyC' },
      { id: 'alerts', label: 'Cycle recent alerts', key: 'KeyB' },
      { id: 'bases', label: 'Cycle keeps / bases', key: 'Backspace' },
    ],
  },
  {
    role: 'hero',
    title: 'Hero commands',
    items: [
      { id: 'attackMove', label: 'Attack-move targeting', key: 'KeyA' },
      { id: 'stats', label: 'Show detailed stats (hold)', key: 'KeyC' },
      { id: 'stop', label: 'Stop', key: 'KeyS' },
      { id: 'center', label: 'Center on hero (hold)', key: 'F1' },
      { id: 'ally1', label: 'View teammate 1 (hold)', key: 'F2' },
      { id: 'ally2', label: 'View teammate 2 (hold)', key: 'F3' },
      { id: 'ally3', label: 'View teammate 3 (hold)', key: 'F4' },
      { id: 'ally4', label: 'View teammate 4 (hold)', key: 'F5' },
      { id: 'cast0', label: 'Skill 1', key: 'KeyQ' },
      { id: 'cast1', label: 'Skill 2', key: 'KeyW' },
      { id: 'cast2', label: 'Skill 3', key: 'KeyE' },
      { id: 'cast3', label: 'Skill 4', key: 'KeyR' },
      { id: 'item0', label: 'Item slot 1', key: 'Digit1' },
      { id: 'item1', label: 'Item slot 2', key: 'Digit2' },
      { id: 'item2', label: 'Item slot 3', key: 'Digit3' },
      { id: 'item3', label: 'Item slot 4', key: 'Digit5' },
      { id: 'useItem', label: 'Use selected item', key: 'KeyU' },
      { id: 'attackMoveStep', label: 'Instant attack-move', key: '', optional: true },
      { id: 'attackOnly', label: 'Attack enemies only', key: '', optional: true },
      { id: 'suspend', label: 'Suspend orders (hold)', key: '', optional: true },
    ],
  },
  {
    role: 'blueprint',
    title: 'Blueprint builder',
    items: [
      { id: 'pick', label: 'Pick tower type / clear hand', key: 'KeyQ' },
      { id: 'up', label: 'Walk up', key: 'KeyW' },
      { id: 'left', label: 'Walk left', key: 'KeyA' },
      { id: 'down', label: 'Walk down', key: 'KeyS' },
      { id: 'right', label: 'Walk right', key: 'KeyD' },
      { id: 'copy', label: 'Copy layout (Ctrl)', key: 'KeyC' },
      { id: 'paste', label: 'Recall latest layout (Ctrl)', key: 'KeyV' },
      { id: 'rotate', label: 'Rotate layout (Shift reverses)', key: 'KeyR' },
      { id: 'flipH', label: 'Mirror horizontally', key: 'KeyH' },
      { id: 'flipV', label: 'Mirror vertically', key: 'KeyV' },
      { id: 'undo', label: 'Undo unstarted ghosts (Ctrl)', key: 'KeyZ' },
      { id: 'removeGhosts', label: 'Remove ghosts (Ctrl)', key: 'KeyD' },
      { id: 'upgradePlanner', label: 'Upgrade tool (Alt)', key: 'KeyU' },
      { id: 'sellPlanner', label: 'Deconstruction tool (Alt)', key: 'KeyD' },
    ],
  },
  {
    role: 'common',
    title: 'Camera, ping and visible buttons',
    items: [
      { id: 'ping', label: 'Ping location', key: 'KeyG' },
      { id: 'follow', label: 'Toggle camera follow', key: 'Space' },
      { id: 'pause', label: 'Pause / resume for everyone', key: 'KeyP' },
      { id: 'zoomIn', label: 'Zoom in', key: 'PageUp' },
      { id: 'zoomOut', label: 'Zoom out', key: 'PageDown' },
      { id: 'rotateLeft', label: 'Rotate view left (hold)', key: 'Insert' },
      { id: 'rotateRight', label: 'Rotate view right (hold)', key: 'Delete' },
      { id: 'deployment', label: 'Open deployment', key: '' },
    ],
  },
]

export function defaultBindings() {
  const out = {}
  for (const group of BINDING_GROUPS) {
    out[group.role] = {}
    for (const item of group.items) out[group.role][item.id] = item.key
  }
  return out
}

export function normalizeBindingCode(code) {
  if (code == null) return ''
  const value = String(code)
  if (value === 'ShiftLeft' || value === 'ShiftRight' || value === 'Shift') return 'Shift'
  if (value === 'ControlLeft' || value === 'ControlRight' || value === 'Control') return 'Control'
  if (value === 'AltLeft' || value === 'AltRight' || value === 'Alt') return 'Alt'
  if (value === 'MetaLeft' || value === 'MetaRight' || value === 'Meta') return 'Meta'
  if (value === ' ') return 'Space'
  return value
}

export function eventKeyCode(event) {
  if (!event) return ''
  if (event.key === 'Shift' || event.key === 'Control' || event.key === 'Alt' || event.key === 'Meta')
    return event.key
  return normalizeBindingCode(event.code || event.key || '')
}

// Old default builder keys migrate once when profiles still hold them.
const LEGACY_BUILDER_KEYS = {
  tower0: { KeyQ: 'KeyY' },
  tower1: { KeyW: 'KeyX' },
  tower2: { KeyE: 'KeyC' },
  tower3: { KeyR: 'KeyV' },
  repair: { KeyA: 'KeyR' },
  rush: { KeyT: 'KeyE' },
}

export function normalizeBindings(data) {
  const base = defaultBindings()
  if (!data || typeof data !== 'object') return base
  for (const group of BINDING_GROUPS) {
    const stored = data[group.role]
    if (!stored || typeof stored !== 'object') continue
    const legacyBuilder = group.role === 'builder' &&
      !Object.hasOwn(stored, 'trade0') && !Object.hasOwn(stored, 'trade1')
    for (const item of group.items) {
      if (!Object.hasOwn(stored, item.id)) continue
      const value = stored[item.id]
      if (typeof value !== 'string') continue
      const normalized = normalizeBindingCode(value)
      const migrated = legacyBuilder ? LEGACY_BUILDER_KEYS[item.id]?.[normalized] : null
      const oldFollow = group.role === 'common' && item.id === 'follow' && normalized === 'KeyY'
      const oldAlerts = group.role === 'builder' && item.id === 'alerts' && normalized === 'Space'
      base[group.role][item.id] = migrated ?? (oldFollow ? 'Space' : oldAlerts ? 'KeyB' : normalized)
    }
  }
  return base
}

export function readBindings(storage) {
  try {
    const raw = storage?.getItem(BINDING_STORAGE)
    return raw ? normalizeBindings(JSON.parse(raw)) : defaultBindings()
  } catch {
    return defaultBindings()
  }
}

export function writeBindings(storage, bindings) {
  try { storage?.setItem(BINDING_STORAGE, JSON.stringify(bindings)) } catch {}
}

export function cloneBindings(bindings) {
  return normalizeBindings(bindings)
}

export function assignBinding(bindings, role, id, code) {
  const next = cloneBindings(bindings)
  if (!next[role] || !Object.hasOwn(next[role], id)) return next
  const normalized = normalizeBindingCode(code)
  const previous = next[role][id]
  if (!normalized) {
    next[role][id] = ''
    return next
  }
  for (const [otherId, otherCode] of Object.entries(next[role])) {
    if (otherId !== id && otherCode === normalized) next[role][otherId] = previous ?? ''
  }
  next[role][id] = normalized
  return next
}

export function matchesBinding(code, binding) {
  if (!binding) return false
  return normalizeBindingCode(code) === normalizeBindingCode(binding)
}

export function bindingLabel(code) {
  if (!code) return 'Unbound'
  if (code === 'Shift') return 'Shift'
  if (code === 'Control') return 'Ctrl'
  if (code === 'Alt') return 'Alt'
  if (code === 'Meta') return 'Meta'
  if (code === 'Space') return 'Space'
  if (code === 'Backquote') return '`'
  if (code === 'Escape') return 'Esc'
  if (code === 'Enter') return 'Enter'
  if (code === 'Tab') return 'Tab'
  if (code === 'Backspace') return 'Backspace'
  if (code === 'PageUp') return 'PgUp'
  if (code === 'PageDown') return 'PgDn'
  if (code === 'Insert') return 'Ins'
  if (code === 'Delete') return 'Del'
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6)
  if (code.startsWith('Arrow')) return { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[code] ?? code
  return code.replace(/^F(\d+)$/, 'F$1')
}

export function bindingItems() {
  return BINDING_GROUPS.flatMap(group => group.items.map(item => ({
    role: group.role, title: group.title, id: item.id, label: item.label, defaultKey: item.key,
  })))
}
