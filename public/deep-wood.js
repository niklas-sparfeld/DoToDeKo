// Ordered Deep Wood progression. Keep branch IDs and serialized keys stable.
export const deepWood = [
  { id: 'greatwood', key: 'greatwood' },
  { id: 'three-watches', key: 'threeWatches' },
  { id: 'forked-path', key: 'forkedPath' },
  { id: 'ironwood', key: 'ironwood' },
  { id: 'gathering-storm', key: 'gatheringStorm' },
]

// The client has no savedCamp. Derive the next stop from the live victory.
export function nextForest(g) {
  if (g.standalone || g.mode !== 'journey' || g.phase !== 'plan') return
  const index = deepWood.findIndex(world => world.id === g.branch)
  if (index >= 0 && g[deepWood[index].key]?.secured) return deepWood[index + 1]
}
