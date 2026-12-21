// Renders a static lo-fi overview snapshot for a world card in the run dialog.
import { fresh, freshGreatwood } from './state.js'
import { renderWorldPreview } from './mapart.js'

const PREVIEW_SEED = 7

function previewGame(world) {
  if (world?.id === 'greatwood') return freshGreatwood(PREVIEW_SEED, 'normal')
  return fresh('endless', 1, PREVIEW_SEED, 'normal', undefined, world?.id)
}

export function renderWorldPreviewFor(canvas, world) {
  const game = previewGame(world)
  renderWorldPreview(canvas, game, { width: 640, height: 360 })
}
