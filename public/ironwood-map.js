import { roadDistances, shorterMiddleRoad, gladeUsable, gladeTiles, inEllipse } from './forest-validation.js'
// World 14 · The Ironwood. Wide forest clearings around the same three
// approaches give players room for viable 2x2 trade-weapon squares and long
// detours around them.
import {
  GREATWOOD_KEEP, GREATWOOD_MASK_CHARS, GREATWOOD_TILES,
} from './greatwood-map.js'
import { forkedPathMap, FORKED_PATH_CONNECTIONS, FORKED_PATH_ROADS, FORKED_PATH_ENTRIES } from './forked-path-map.js'

export const IRONWOOD_ID = 'ironwood'
export const IRONWOOD_VERSION = 1

export const IRONWOOD_KEEP = GREATWOOD_KEEP
export const IRONWOOD_CONNECTIONS = FORKED_PATH_CONNECTIONS
export const IRONWOOD_ROADS = FORKED_PATH_ROADS
export const IRONWOOD_ENTRIES = FORKED_PATH_ENTRIES
export const IRONWOOD_GLADE_DEFS = Object.freeze([
  ...['north', 'middle', 'south'].flatMap((band, index) => {
    const cx = [52, 31, 10][index]
    return [
      Object.freeze({ id: `${band}-hairpin`, band, road: band, kind: 'hairpin', name: `${band} court`, cx, cy: 27, rx: 6.6, ry: 11.5 }),
      Object.freeze({ id: `${band}-straight`, band, road: band, kind: 'straight', name: `${band} straight`, cx, cy: 60, rx: 6.8, ry: 13 }),
      Object.freeze({ id: `${band}-return`, band, road: band, kind: 'return', name: `${band} return`, cx, cy: 99, rx: 6.8, ry: 13 }),
    ]
  }),
])

export const isIronwood = g => g?.branch === IRONWOOD_ID &&
  Number(g.branchVersion) === IRONWOOD_VERSION

// A recorded win in The Forked Path opens this trail from Camp.
export function forkedPathVictoryRecorded(g) {
  const fork = g?.forkedPath
  return fork?.completed === true || fork?.secured === true
}

export function ironwoodUnlocked(g) {
  if (!g) return false
  if (isIronwood(g)) return true
  return forkedPathVictoryRecorded(g)
}

const id = (a, b, width = IRONWOOD_WIDTH) => b * width + a
export function ironwoodMap(seed = 0) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const base = forkedPathMap(cleanSeed)
  const total = IRONWOOD_WIDTH * IRONWOOD_HEIGHT
  const tree = base.tree.slice()
  const trail = base.trail.slice()
  const trailMask = base.trailMask.slice()
  const pathMask = base.pathMask.slice()
  const unbuildable = new Uint8Array(total).fill(1)
  const gladeMask = new Uint8Array(total)
  const terrain = new Array(total).fill(null)
  const elevation = base.elevation.slice()
  const flora = base.flora ? base.flora.slice() : null
  const glades = IRONWOOD_GLADE_DEFS.map(glade => ({ ...glade }))

  for (const glade of glades) {
    for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(IRONWOOD_HEIGHT - 2, Math.ceil(glade.cy + glade.ry)); b++) {
      for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(IRONWOOD_WIDTH - 2, Math.ceil(glade.cx + glade.rx)); a++) {
        if (!inEllipse(glade, a, b)) continue
        const i = id(a, b)
        if (tree[i]) {
          tree[i] = 0
          if (flora) flora[i] = null
        }
        gladeMask[i] = 1
        unbuildable[i] = pathMask[i] ? 0 : trail[i] ? 1 : 0
      }
    }
  }
  unbuildable[id(IRONWOOD_KEEP.col, IRONWOOD_KEEP.row)] = 1
  for (const entry of IRONWOOD_ENTRIES) unbuildable[id(entry.a, entry.b)] = 1

  const renamePaths = source => ({
    ...source,
    north: source.north ?? [],
    middle: source.centre ?? source.middle ?? [],
    south: source.south ?? [],
    shared: source.shared ?? [],
  })
  const map = {
    ...base,
    branch: IRONWOOD_ID,
    version: IRONWOOD_VERSION,
    area: 'forest',
    depth: 1,
    width: IRONWOOD_WIDTH,
    height: IRONWOOD_HEIGHT,
    tree, trail, trailMask, pathMask, unbuildable, gladeMask,
    terrain, elevation, flora,
    keep: { ...IRONWOOD_KEEP },
    entries: IRONWOOD_ENTRIES.map(entry => ({ ...entry })),
    roads: IRONWOOD_ROADS.map(road => ({ ...road, entry: { ...road.entry } })),
    glades,
    rings: [],
    ringList: {},
    supplies: [],
    siege: null,
    signs: [],
    midpoint: null,
    clearing: null,
    paths: renamePaths(base.paths ?? {}),
    pathTiles: renamePaths(base.pathTiles ?? {}),
    connections: IRONWOOD_CONNECTIONS,
  }
  delete map.openingExplored
  delete map.openingExploredBytes
  delete map.revealExplored
  delete map.revealExploredBytes
  return map
}

export function gladeSquareSites(map, glade) {
  const tiles = gladeTiles(map, glade)
  const set = new Set(tiles.map(([a, b]) => a + ',' + b))
  const squares = []
  for (const [a, b] of tiles) {
    if (set.has((a + 1) + ',' + b) && set.has(a + ',' + (b + 1)) && set.has((a + 1) + ',' + (b + 1)))
      squares.push(id(a, b, map.width))
  }
  return squares
}

export function validateIronwoodMap(map) {
  if (!map || map.branch !== IRONWOOD_ID || map.width !== IRONWOOD_WIDTH || map.height !== IRONWOOD_HEIGHT)
    return false
  if (!map.tree || map.tree.length !== IRONWOOD_WIDTH * IRONWOOD_HEIGHT) return false
  const keep = id(IRONWOOD_KEEP.col, IRONWOOD_KEEP.row)
  const distances = roadDistances(map, keep)
  if (!Number.isFinite(distances[keep])) return false
  for (const entry of IRONWOOD_ENTRIES) {
    const i = id(entry.a, entry.b)
    if (!Number.isFinite(distances[i])) return false
  }
  const glades = map.glades ?? []
  if (glades.length !== 9) return false
  const byBand = new Map()
  for (const glade of glades) {
    if (!['north', 'middle', 'south'].includes(glade.band)) return false
    if (map.tree[id(Math.round(glade.cx), Math.round(glade.cy))]) return false
    const usable = gladeUsable(map, glade)
    if (usable.count < 40 || gladeSquareSites(map, glade).length < 3 || !usable.roadReach || usable.auraSites < 6) return false
    const list = byBand.get(glade.band) ?? []
    list.push(glade)
    byBand.set(glade.band, list)
  }
  for (const band of ['north', 'middle', 'south']) {
    const list = byBand.get(band) ?? []
    if (list.length !== 3 || !list.some(g => g.kind === 'hairpin') ||
        !list.some(g => g.kind === 'straight') || !list.some(g => g.kind === 'return')) return false
  }
  const buildableBands = new Map()
  for (let i = 0; i < map.tree.length; i++) {
    if (map.tree[i] || map.unbuildable[i]) continue
    const a = i % map.width, b = Math.floor(i / map.width)
    const glade = glades.find(gd => inEllipse(gd, a, b))
    if (!glade) return false
    if (!buildableBands.has(glade.band)) buildableBands.set(glade.band, [])
    buildableBands.get(glade.band).push([a, b])
  }
  for (const [bandA, listA] of buildableBands) {
    for (const [bandB, listB] of buildableBands) {
      if (bandA >= bandB) continue
      let close = false
      for (const [a, b] of listA) {
        for (const [c, d] of listB) {
          if (Math.hypot(a - c, b - d) <= 7) { close = true; break }
        }
        if (close) break
      }
      if (close) return false
    }
  }
  for (const road of IRONWOOD_ROADS) {
    const entry = road.entry.b * map.width + road.entry.a
    if (!Number.isFinite(distances[entry])) return false
    for (const glade of glades.filter(gd => gd.band === road.id)) {
      let touches = false
      const tiles = gladeTiles(map, glade)
      for (const [a, b] of tiles) {
        const i = id(a, b)
        if (map.pathMask[i] && Number.isFinite(distances[i])) { touches = true; break }
      }
      if (!touches) return false
    }
  }
  return shorterMiddleRoad(map, distances, IRONWOOD_ROADS)
}

const cache = new Map()
const MAX_CACHE = 64
export function cachedIronwoodMap(seed) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const hit = cache.get(cleanSeed)
  if (hit) return hit
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  const map = ironwoodMap(cleanSeed)
  cache.set(cleanSeed, map)
  return map
}

export const IRONWOOD_WIDTH = 63
export const IRONWOOD_HEIGHT = 155
export const IRONWOOD_TILES = GREATWOOD_TILES
export const IRONWOOD_MASK_CHARS = GREATWOOD_MASK_CHARS
