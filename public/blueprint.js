// Local Factorio-style blueprint geometry and clipboard history. These helpers
// are pure and shared by the browser preview and tests.
import { H } from './world.js'
export const MAX_BLUEPRINT_CELLS = 64
export const BLUEPRINT_HISTORY_LIMIT = 20

export function createBlueprintLocalState() {
  return {
    hand: null,
    history: [],
    historyIndex: -1,
    copyBox: false,
    copyStart: null,
    preview: null,
    drag: null,
    previousHand: null,
    walk: false,
    requestSerial: 0,
    undo: null,
    redo: null,
  }
}

export function resetBlueprintGesture(state) {
  if (!state) return state
  state.preview = null
  state.drag = null
  return state
}

export function resetBlueprintLocal(state) {
  if (!state) return state
  Object.assign(state, createBlueprintLocalState())
  return state
}

export function patternFromCells(cells, width) {
  if (!Array.isArray(cells) || !cells.length || !Number.isInteger(width) || width <= 0) return null
  const occupied = new Map()
  for (const cell of cells) {
    if (!cell || !Number.isInteger(cell.type)) continue
    let col, row
    if (Number.isInteger(cell.i)) {
      if (cell.i < 0) continue
      col = cell.i % width
      row = Math.floor(cell.i / width)
    } else if (Number.isInteger(cell.x) && Number.isInteger(cell.y)) {
      col = cell.x
      row = cell.y
    } else continue
    if (col < 0 || row < 0) continue
    occupied.set(row * width + col, { x: col, y: row, type: cell.type })
  }
  const list = [...occupied.values()]
  if (!list.length || list.length > MAX_BLUEPRINT_CELLS) return null
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const cell of list) {
    if (cell.x < minX) minX = cell.x
    if (cell.x > maxX) maxX = cell.x
    if (cell.y < minY) minY = cell.y
    if (cell.y > maxY) maxY = cell.y
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2
  let anchor = null, best = Infinity
  for (const cell of list) {
    const dx = cell.x - cx, dy = cell.y - cy
    const dist = dx * dx + dy * dy
    if (dist < best - 1e-9 ||
        (Math.abs(dist - best) <= 1e-9 && anchor &&
          (cell.y < anchor.y || (cell.y === anchor.y && cell.x < anchor.x)))) {
      best = dist
      anchor = cell
    }
  }
  if (!anchor) return null
  const offsets = list.map(cell => ({
    x: cell.x - anchor.x,
    y: cell.y - anchor.y,
    type: cell.type,
  }))
  offsets.sort((a, b) => a.y - b.y || a.x - b.x || a.type - b.type)
  return { cells: offsets }
}

export function rotatePattern(pattern, turns = 1) {
  if (!pattern?.cells?.length) return pattern
  const count = ((Math.trunc(turns) % 4) + 4) % 4
  if (!count) return { cells: pattern.cells.map(cell => ({ ...cell })) }
  return {
    cells: pattern.cells.map(({ x, y, type }) => {
      let nx = x, ny = y
      for (let n = 0; n < count; n++) [nx, ny] = [-ny, nx]
      return { x: nx, y: ny, type }
    }).sort((a, b) => a.y - b.y || a.x - b.x || a.type - b.type),
  }
}

export function mirrorPattern(pattern, axis = 'x') {
  if (!pattern?.cells?.length) return pattern
  return {
    cells: pattern.cells.map(cell => ({
      x: axis === 'x' ? -cell.x : cell.x,
      y: axis === 'y' ? -cell.y : cell.y,
      type: cell.type,
    })).sort((a, b) => a.y - b.y || a.x - b.x || a.type - b.type),
  }
}

export function patternKey(pattern) {
  if (!pattern?.cells?.length) return ''
  return pattern.cells
    .map(cell => `${cell.x},${cell.y},${cell.type}`)
    .sort()
    .join(';')
}

export function addPatternHistory(history, pattern, limit = BLUEPRINT_HISTORY_LIMIT) {
  if (!pattern?.cells?.length) return Array.isArray(history) ? [...history] : []
  const key = patternKey(pattern)
  const next = [{ pattern: { cells: pattern.cells.map(cell => ({ ...cell })) }, key }]
  for (const entry of Array.isArray(history) ? history : []) {
    if (!entry?.pattern?.cells?.length) continue
    const entryKey = entry.key ?? patternKey(entry.pattern)
    if (entryKey === key) continue
    next.push({ pattern: { cells: entry.pattern.cells.map(cell => ({ ...cell })) }, key: entryKey })
    if (next.length >= limit) break
  }
  return next
}

export function cyclePatternHistory(history, index, delta) {
  if (!Array.isArray(history) || !history.length) return { index: -1, pattern: null }
  const base = Number.isInteger(index) && index >= 0 && index < history.length ? index : 0
  const next = (base + (delta < 0 ? -1 : 1) + history.length * 10) % history.length
  return { index: next, pattern: history[next].pattern }
}

// Map a pattern onto a target anchor tile without ever wrapping rows.
export function patternCellsAt(pattern, originI, width, height = H) {
  if (!pattern?.cells?.length || !Number.isInteger(originI) || originI < 0) {
    return { cells: [], outOfBounds: true }
  }
  const originX = originI % width, originY = Math.floor(originI / width)
  const cells = []
  let outOfBounds = false
  for (const cell of pattern.cells) {
    const col = originX + cell.x, row = originY + cell.y
    if (col < 0 || col >= width || row < 0 || row >= height) {
      outOfBounds = true
      continue
    }
    cells.push({ i: row * width + col, type: cell.type, x: col, y: row })
  }
  return { cells, outOfBounds }
}

export function interpolateLine(startI, endI, width, height = H) {
  if (!Number.isInteger(startI) || !Number.isInteger(endI) || !Number.isInteger(width)) return []
  let x0 = startI % width, y0 = Math.floor(startI / width)
  let x1 = endI % width, y1 = Math.floor(endI / width)
  const out = []
  const seen = new Set()
  const add = (col, row) => {
    if (col < 0 || col >= width || row < 0 || row >= height) return
    const i = row * width + col
    if (seen.has(i)) return
    seen.add(i)
    out.push(i)
  }
  const dx = x1 - x0, dy = y1 - y0
  const steps = Math.max(Math.abs(dx), Math.abs(dy))
  if (!steps) {
    add(x0, y0)
    return out
  }
  // Dominant axis first; diagonal ties step on x so rows never wrap.
  const xDominant = Math.abs(dx) >= Math.abs(dy)
  for (let n = 0; n <= steps; n++) {
    const t = n / steps
    if (xDominant) add(x0 + Math.round(dx * t), y0 + Math.round(dy * t))
    else add(x0 + Math.round(dx * t), y0 + Math.round(dy * t))
  }
  return out
}

export function lineStrokeCells(startI, endI, width, height = H, type = 0) {
  return interpolateLine(startI, endI, width, height).map(i => ({ i, type }))
}

export function stampCellsForHand(hand, pointedI, width, height = H) {
  if (!hand || !Number.isInteger(pointedI)) return { cells: [], outOfBounds: false }
  if (hand.kind === 'type') {
    return { cells: Number.isInteger(pointedI) ? [{ i: pointedI, type: hand.type }] : [], outOfBounds: false }
  }
  if (hand.kind === 'layout') return patternCellsAt(hand.pattern, pointedI, width, height)
  return { cells: [], outOfBounds: false }
}

export function editingLayout(state) {
  return state.hand?.kind === 'layout' && !state.walk && !state.copyBox
}
