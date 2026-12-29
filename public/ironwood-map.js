// World 14 · The Ironwood. Wide forest clearings around the same three
// approaches give players room for viable 2x2 trade-weapon squares and long
// detours around them.
import {
  GREATWOOD_KEEP, GREATWOOD_ENTRIES, GREATWOOD_MASK_CHARS, GREATWOOD_TILES,
} from './greatwood-map.js'
import { forkedPathMap } from './forked-path-map.js'

export const IRONWOOD_ID = 'ironwood'
export const IRONWOOD_VERSION = 1

export const IRONWOOD_KEEP = GREATWOOD_KEEP
export const IRONWOOD_CONNECTIONS = Object.freeze({
  east: Object.freeze({ a: 62, b: 88 }),
  west: Object.freeze({ a: 0, b: 88 }),
})
export const IRONWOOD_ROADS = Object.freeze([
  Object.freeze({
    id: 'north', name: 'North road', short: 'North', shortcut: 'F6', length: 'long',
    entry: Object.freeze({ ...GREATWOOD_ENTRIES[0] }),
  }),
  Object.freeze({
    id: 'middle', name: 'Middle road', short: 'Middle', shortcut: 'F7', length: 'short',
    entry: Object.freeze({ ...GREATWOOD_ENTRIES[1] }),
  }),
  Object.freeze({
    id: 'south', name: 'South road', short: 'South', shortcut: 'F9', length: 'long',
    entry: Object.freeze({ ...GREATWOOD_ENTRIES[2] }),
  }),
])
export const IRONWOOD_ENTRIES = Object.freeze(IRONWOOD_ROADS.map(road => road.entry))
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
  const parked = fork?.parked
  return fork?.completed === true || fork?.secured === true ||
    parked?.secured === true ||
    parked?.game?.forkedPath?.completed === true || parked?.game?.forkedPath?.secured === true ||
    g?.savedCamp?.forkedPath?.completed === true || g?.savedCamp?.forkedPath?.secured === true
}

export function ironwoodUnlocked(g) {
  if (!g) return false
  if (isIronwood(g)) return true
  return forkedPathVictoryRecorded(g)
}

const id = (a, b, width = IRONWOOD_WIDTH) => b * width + a
const inEllipse = (glade, a, b) => {
  const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
  return u * u + v * v <= 1
}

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

function connected(map, start, open) {
  const seen = new Uint8Array(map.width * map.height)
  if (!open(start)) return seen
  const queue = [start]
  seen[start] = 1
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], a = i % map.width, b = Math.floor(i / map.width)
    for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const na = a + da, nb = b + db
      if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
      const n = id(na, nb)
      if (!seen[n] && open(n)) { seen[n] = 1; queue.push(n) }
    }
  }
  return seen
}
const raiderOpen = map => i => map.tree[i] === 0 && !map.trail[i]

function gladeTiles(map, glade) {
  const tiles = []
  for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry)); b++) {
    for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx)); a++) {
      if (!inEllipse(glade, a, b)) continue
      const i = id(a, b, map.width)
      if (!map.tree[i] && !map.unbuildable[i]) tiles.push([a, b])
    }
  }
  return tiles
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

function gladeUsable(map, glade) {
  const tiles = gladeTiles(map, glade)
  const squares = gladeSquareSites(map, glade)
  let roadReach = false
  for (const [a, b] of tiles) {
    for (let db = -4; db <= 4 && !roadReach; db++) for (let da = -4; da <= 4; da++) {
      if (da * da + db * db > 16) continue
      const na = a + da, nb = b + db
      if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
      if (map.pathMask[id(na, nb)]) { roadReach = true; break }
    }
    if (roadReach) break
  }
  let auraSites = 0
  for (const [a, b] of tiles) {
    let nearby = 0
    for (const [c, d] of tiles) {
      if (a === c && b === d) continue
      if (Math.hypot(a - c, b - d) <= 3) nearby++
    }
    if (nearby >= 2) auraSites++
  }
  return { count: tiles.length, squares, roadReach, auraSites, tiles }
}

function routeLength(map, entry, keep) {
  const open = raiderOpen(map)
  const dist = new Map([[entry, 0]])
  const queue = [entry]
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]
    if (i === keep) return dist.get(i)
    const a = i % map.width, b = Math.floor(i / map.width)
    for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const na = a + da, nb = b + db
      if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
      const n = nb * map.width + na
      if (!open(n) || dist.has(n)) continue
      dist.set(n, dist.get(i) + 1)
      queue.push(n)
    }
  }
  return Infinity
}

export function validateIronwoodMap(map) {
  if (!map || map.branch !== IRONWOOD_ID || map.width !== IRONWOOD_WIDTH || map.height !== IRONWOOD_HEIGHT)
    return false
  if (!map.tree || map.tree.length !== IRONWOOD_WIDTH * IRONWOOD_HEIGHT) return false
  const keep = id(IRONWOOD_KEEP.col, IRONWOOD_KEEP.row)
  if (!raiderOpen(map)(keep) || map.tree[keep]) return false
  const raider = connected(map, keep, raiderOpen(map))
  for (const entry of IRONWOOD_ENTRIES) {
    const i = id(entry.a, entry.b)
    if (!raiderOpen(map)(i) || !raider[i]) return false
  }
  const glades = map.glades ?? []
  if (glades.length !== 9) return false
  const byBand = new Map()
  for (const glade of glades) {
    if (!['north', 'middle', 'south'].includes(glade.band)) return false
    if (map.tree[id(Math.round(glade.cx), Math.round(glade.cy))]) return false
    const usable = gladeUsable(map, glade)
    if (usable.count < 40 || usable.squares.length < 3 || !usable.roadReach || usable.auraSites < 6) return false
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
    if (!raider[entry]) return false
    for (const glade of glades.filter(gd => gd.band === road.id)) {
      let touches = false
      const tiles = gladeTiles(map, glade)
      for (const [a, b] of tiles) {
        const i = id(a, b)
        if (map.pathMask[i] && raider[i]) { touches = true; break }
      }
      if (!touches) return false
    }
  }
  const lengths = IRONWOOD_ROADS.map(road => routeLength(map, road.entry.b * map.width + road.entry.a, keep))
  if (!lengths.every(Number.isFinite)) return false
  if (!(lengths[1] < lengths[0] - 8 && lengths[1] < lengths[2] - 8)) return false
  return true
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
