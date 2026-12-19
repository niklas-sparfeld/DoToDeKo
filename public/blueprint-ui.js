// Live local preview for Blueprint Builder. Uses the same validator as the
// server-side batch request so range, slots, path and overlap states match.
import { H } from './world.js'
import { isBlueprintType } from './builders.js'
import { patternCellsAt, interpolateLine, MAX_BLUEPRINT_CELLS } from './blueprint.js'
import { isHidden } from './explore.js'
import { evaluateBlueprint, plannedBuilds } from './actions.js'

// Only the two corner hits depend on the camera. Include both boundary tiles.
export function blueprintCopyBox(g, start, end) {
  const width = g.width
  if (![start, end].every(i => Number.isInteger(i) && i >= 0 && i < width * H)) return null
  const left = Math.min(start % width, end % width), right = Math.max(start % width, end % width)
  const top = Math.floor(Math.min(start, end) / width), bottom = Math.floor(Math.max(start, end) / width)
  const cells = new Map()
  for (const { i, type, fixed } of [...g.towers, ...plannedBuilds(g)]) {
    const col = i % width, row = Math.floor(i / width)
    if (col < left || col > right || row < top || row > bottom) continue
    if (!fixed && !isHidden(g, i) && !cells.has(i)) cells.set(i, { i, type })
  }
  return { left, right, top, bottom, end, cells }
}

// Sample pointer events as well as camera motion under a stationary cursor.
// Keep one overflow tile so an oversized stroke fails as a whole.
export function extendStroke(drag, tile, width) {
  if (drag?.kind !== 'blueprint-paint' || !Number.isInteger(tile) || tile >= width * H || drag.last === tile) return
  drag.tiles ??= new Set()
  for (const i of interpolateLine(drag.last ?? tile, tile, width)) {
    if (drag.tiles.size > MAX_BLUEPRINT_CELLS) break
    drag.tiles.add(i)
  }
  drag.last = tile
}

export function blueprintCellsFor(g, state, hoverI) {
  if (!g || !state?.hand) return null
  const width = g.width
  if (state.hand.kind === 'type') {
    const drag = state.drag
    if (drag?.tiles?.size)
      return { cells: Array.from(drag.tiles, i => ({ i, type: state.hand.type })) }
    return Number.isInteger(hoverI) ? { cells: [{ i: hoverI, type: state.hand.type }] } : null
  }
  if (state.hand.kind === 'layout') {
    const anchor = hoverI
    if (!Number.isInteger(anchor)) return null
    const result = patternCellsAt(state.hand.pattern, anchor, width, H)
    if (result.outOfBounds) {
      return {
        cells: result.cells.map(cell => ({ ...cell, state: 'blocked' })),
        error: 'Blueprint crosses the map edge',
        outOfBounds: true,
      }
    }
    return { cells: result.cells.map(({ i, type }) => ({ i, type })) }
  }
  return null
}

export function blueprintPreviewFor(g, state, hoverI) {
  if (!isBlueprintType(g?.hero?.type)) return null
  if (state?.copyBox) {
    const box = blueprintCopyBox(g, state.drag?.startI ?? state.copyStart, hoverI)
    return box ? { copy: box } : null
  }
  if (!state?.hand || state.walk) return null
  const built = blueprintCellsFor(g, state, hoverI)
  if (!built) return null
  if (built.error)
    return { error: built.error, cells: built.cells ?? [], newCells: [], cost: 0, slots: 0, waiting: false }
  return evaluateBlueprint(g, g.hero, built.cells)
}
