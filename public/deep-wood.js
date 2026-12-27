import { threeWatchesUnlocked } from './three-watches-map.js'
import { forkedPathUnlocked } from './forked-path-map.js'
import { ironwoodUnlocked } from './ironwood-map.js'
import { gatheringStormUnlocked } from './gathering-storm-map.js'

// Ordered Camp destinations. Keep branch IDs and serialized keys stable.
export const deepWood = [
  { id: 'greatwood', key: 'greatwood', unlocked: () => true },
  { id: 'three-watches', key: 'threeWatches', unlocked: threeWatchesUnlocked },
  { id: 'forked-path', key: 'forkedPath', unlocked: forkedPathUnlocked },
  { id: 'ironwood', key: 'ironwood', unlocked: ironwoodUnlocked },
  { id: 'gathering-storm', key: 'gatheringStorm', unlocked: gatheringStormUnlocked },
]

// First arrival after Rook still follows the north road automatically.
// Returning with a parked battlefield leaves time to choose a destination.
export function atForestCamp(g) {
  return g.mode === 'journey' && !g.branch && g.gates && g.area === 'camp' &&
    g.depth === 5 && !g.outing && deepWood.some(({ key }) => g[key]?.parked)
}
