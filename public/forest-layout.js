import { GREATWOOD_WIDTH, GREATWOOD_HEIGHT } from './greatwood-map.js'

// Fresh Deep Wood outings use this layout revision. Legacy saves omit it.
export const FOREST_REVISION = 1
export const FOREST_WIDTH = 47
export const FOREST_HEIGHT = 117
export const FOREST_EYE_RANGE = 2.25
export const rebalancedForest = game => game?.forestRevision === FOREST_REVISION

const removedColumns = new Set([1, 2, 16, 17, 18, 19, 20, 21, 41, 42, 43, 44, 45, 46, 60, 61])
const removedRows = new Set([
  12, 13, 14, 15, 16, 17, 18, 19, 20, 39, 40, 41, 42, 43, 44, 45, 46, 47,
  61, 62, 63, 64, 65, 66, 91, 92, 93, 94, 108, 109, 110, 111, 112, 113, 132, 133, 134, 135,
])

function axis(length, removed) {
  let index = -1
  return Array.from({ length }, (_, oldIndex) => {
    if (!removed.has(oldIndex)) index++
    return index
  })
}

const columns = axis(GREATWOOD_WIDTH, removedColumns)
const rows = axis(GREATWOOD_HEIGHT, removedRows)
export const forestColumn = (game, a) => rebalancedForest(game) ? columns[a] : a
export const forestRow = (game, b) => rebalancedForest(game) ? rows[b] : b

const tileAt = (a, b) => b * FOREST_WIDTH + a
const point = p => ({ ...p, a: columns[p.a], b: rows[p.b] })
const tiles = path => [...new Set(path.map(i => tileAt(columns[i % GREATWOOD_WIDTH], rows[Math.floor(i / GREATWOOD_WIDTH)])))]

function greatwoodBends(map) {
  const centre = map.keep.col
  const keepRow = map.keep.row
  // The straight approach retains two small shoulders. The opposing banks
  // stay walkable for defenders, but can't become a second line of towers.
  for (let b = keepRow - 10; b <= keepRow + 4; b++) {
    for (let a = 1; a < map.width - 1; a++) {
      const i = tileAt(a, b)
      const shoulder = Math.abs(a - centre) >= 1 && Math.abs(a - centre) <= 2 &&
        b >= keepRow - 4 && b < keepRow
      map.unbuildable[i] = shoulder ? 0 : 1
      if (shoulder || a === centre) {
        map.tree[i] = map.trail[i] = 0
        map.pathMask[i] = 1
        map.terrain[i] = null
        map.elevation[i] = 0
      }
    }
  }

  for (const glade of map.glades) {
    // Open a second pass across each pocket while leaving the woods
    // between different roads intact.
    for (let b = glade.cy - 5; b <= glade.cy + 5; b++) {
      for (let a = glade.cx - 4; a <= glade.cx + 4; a++) {
        if (a < 1 || a >= map.width - 1 || ((a - glade.cx) / 4) ** 2 + ((b - glade.cy) / 5) ** 2 > 1) continue
        const i = tileAt(a, b)
        map.tree[i] = map.trail[i] = map.unbuildable[i] = 0
        map.gladeMask[i] = 1
        map.terrain[i] = null
        map.elevation[i] = 0
      }
    }
  }
}

export function compactForest(source) {
  const total = FOREST_WIDTH * FOREST_HEIGHT
  const map = {
    ...source, forestRevision: FOREST_REVISION, width: FOREST_WIDTH, height: FOREST_HEIGHT,
    tree: new Uint8Array(total).fill(1), trail: new Uint8Array(total),
    trailMask: new Uint8Array(total), unbuildable: new Uint8Array(total).fill(1),
    pathMask: new Uint8Array(total), gladeMask: new Uint8Array(total),
    terrain: new Array(total).fill(null), elevation: new Uint8Array(total), flora: new Array(total).fill(null),
  }
  if (source.deploymentMask) map.deploymentMask = new Uint8Array(total)
  for (let b = 0; b < source.height; b++) {
    for (let a = 0; a < source.width; a++) {
      const src = b * source.width + a
      const dst = tileAt(columns[a], rows[b])
      if (source.tree[src]) {
        if (map.tree[dst]) map.flora[dst] = source.flora?.[src] ?? null
        continue
      }
      const trail = source.trail[src]
      // When a shortcut row is removed, an open raider cell takes
      // precedence over a defender-only trail at the same coordinate.
      if (map.tree[dst] || !trail) map.trail[dst] = trail
      map.tree[dst] = 0
      map.flora[dst] = null
      map.unbuildable[dst] &= source.unbuildable[src]
      map.pathMask[dst] |= source.pathMask[src]
      map.trailMask[dst] |= source.trailMask[src]
      if (map.deploymentMask) map.deploymentMask[dst] |= source.deploymentMask[src]
      map.gladeMask[dst] |= source.gladeMask?.[src] ?? 0
      if (!removedColumns.has(a) && !removedRows.has(b)) {
        map.terrain[dst] = source.terrain[src]
        map.elevation[dst] = source.elevation[src]
      }
    }
  }
  map.keep = { col: columns[source.keep.col], row: rows[source.keep.row] }
  for (const key of ['entries', 'rings', 'supplies', 'signs', 'cover'])
    if (source[key]) map[key] = source[key].map(point)
  if (source.roads) map.roads = source.roads.map(road => ({ ...road, entry: point(road.entry) }))
  if (source.rings) map.ringList = Object.fromEntries(map.rings.map(ring => [ring.id, ring]))
  for (const key of ['midpoint', 'clearing']) if (source[key]) map[key] = point(source[key])
  if (source.siege) map.siege = { nexus: point(source.siege.nexus), towers: source.siege.towers.map(point) }
  for (const key of ['paths', 'pathTiles'])
    if (source[key]) map[key] = Object.fromEntries(Object.entries(source[key]).map(([id, path]) => [id, tiles(path)]))
  map.glades = (source.glades ?? []).map(glade => {
    const { cx, cy, rx, ry } = glade
    return { ...glade, cx: columns[cx], cy: rows[cy],
      rx: (columns[Math.ceil(cx + rx)] - columns[Math.floor(cx - rx)]) / 2,
      ry: (rows[Math.ceil(cy + ry)] - rows[Math.floor(cy - ry)]) / 2 }
  })
  if (source.connections) map.connections = Object.fromEntries(Object.entries(source.connections).map(([id, p]) => [id, point(p)]))
  if (source.branch === 'greatwood') greatwoodBends(map)
  return map
}
