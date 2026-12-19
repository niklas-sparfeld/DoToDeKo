// Live local preview for Blueprint Builder. Uses the same validator as the
// server-side batch request so range, slots, path and overlap states match.
import { H } from './world.js'
import { isBlueprintType } from './builders.js'
import { patternCellsAt, lineStrokeCells } from './blueprint.js'
import { evaluateBlueprint } from './actions.js'

export function blueprintCellsFor(g, state, hoverI) {
  if (!g || !state?.hand) return null
  const width = g.width
  if (state.hand.kind === 'type') {
    const drag = state.drag
    if (drag?.kind === 'blueprint-paint' && Number.isInteger(drag.startI) && Number.isInteger(drag.endI))
      return { cells: lineStrokeCells(drag.startI, drag.endI, width, H, state.hand.type) }
    return Number.isInteger(hoverI) ? { cells: [{ i: hoverI, type: state.hand.type }] } : null
  }
  if (state.hand.kind === 'layout') {
    const anchor = state.drag?.kind === 'blueprint-layout' ? state.drag.anchorI : hoverI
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
  if (!state?.hand || state.copyBox || state.walk) return null
  const built = blueprintCellsFor(g, state, hoverI)
  if (!built) return null
  if (built.error)
    return { error: built.error, cells: built.cells ?? [], newCells: [], cost: 0, slots: 0, waiting: false }
  return evaluateBlueprint(g, g.hero, built.cells)
}
