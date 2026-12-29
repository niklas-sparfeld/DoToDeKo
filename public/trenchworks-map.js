// Small deterministic Endless TD layout for the opt-in shovel world. One
// entry on the western edge, one keep tile on the eastern edge, open
// buildable soil between and a handful of permanent rock outcrops.
export const TRENCHWORKS_WIDTH = 31
export const TRENCHWORKS_HEIGHT = 21

const ROCKS = [
  [5, 4], [6, 4], [5, 16], [6, 16],
  [10, 6], [10, 14], [15, 3], [15, 17],
  [20, 5], [20, 15], [25, 4], [25, 16],
]

const cache = new Map()

export function createTrenchworksMap(seed = 0) {
  const key = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const cached = cache.get(key)
  if (cached) return cached
  const size = TRENCHWORKS_WIDTH * TRENCHWORKS_HEIGHT
  const tree = new Uint8Array(size)
  for (let col = 0; col < TRENCHWORKS_WIDTH; col++) {
    tree[col] = 1
    tree[(TRENCHWORKS_HEIGHT - 1) * TRENCHWORKS_WIDTH + col] = 1
  }
  for (const [col, row] of ROCKS) tree[row * TRENCHWORKS_WIDTH + col] = 1
  const map = {
    seed: key,
    seedSource: key,
    area: 'trenchworks',
    depth: 1,
    width: TRENCHWORKS_WIDTH,
    height: TRENCHWORKS_HEIGHT,
    tree,
    terrain: new Array(size).fill(null),
    elevation: new Uint8Array(size),
    lane: null,
    lanePath: null,
    flora: null,
    explore: null,
    routeVersion: 1,
    arena: false,
  }
  cache.set(key, map)
  return map
}
