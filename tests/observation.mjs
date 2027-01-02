import { campaignBoardFor } from '../campaign.mjs'
import { findCampaignDestination } from '../public/campaign.js'
import { createObserver, setVisibility } from '../public/observation.js'
import { deploy, spawnEnemy } from './three-watches.mjs'

// A real campaign layout with an unlisted deployment rule. No permanent
// change to the encounter or to the campaign destination list.
export function planningBoard() {
  const g = campaignBoardFor(findCampaignDestination('three-watches'), 42, 'normal')
  const views = [createObserver(0), createObserver(1)]
  g.observation = { views, seats: { 1: 0, 2: 1 } }
  for (const side of [0, 1]) {
    deploy(g, -1, side + 1)
    g.party[side].side = side
    spawnEnemy(g, 'raider', g.party[0].i - 3 * g.width + (side ? 2 : -2), { side })
    setVisibility(g, views[side], 'scouted')
  }
  return g
}

export function showFormations(g, preset) {
  for (const view of g.observation.views) setVisibility(g, view, preset, { layers: ['units'] })
}
