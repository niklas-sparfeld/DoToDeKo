// World 13 · The Forked Path. One shared keep, three open forest bands and a
// short straight approach beside longer hairpin roads. Construction is allowed
// in the broad adjoining clearings along each road.
import {
  greatwoodMap, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_KEEP,
  GREATWOOD_ENTRIES, GREATWOOD_MASK_CHARS, GREATWOOD_TILES,
} from './greatwood-map.js'

export const FORKED_PATH_ID = 'forked-path'
export const FORKED_PATH_VERSION = 1

export const FORKED_PATH_KEEP = GREATWOOD_KEEP
export const FORKED_PATH_CONNECTIONS = Object.freeze({
  east: Object.freeze({ a: 62, b: 88 }),
  west: Object.freeze({ a: 0, b: 88 }),
})
export const FORKED_PATH_ROADS = Object.freeze([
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
export const FORKED_PATH_ENTRIES = Object.freeze(FORKED_PATH_ROADS.map(road => road.entry))
export const FORKED_PATH_GLADE_DEFS = Object.freeze([
  ...['north', 'middle', 'south'].flatMap((band, index) => {
    const cx = [52, 31, 10][index]
    return [
      Object.freeze({ id: `${band}-hairpin`, band, road: band, kind: 'hairpin', name: `${band} hairpin`, cx, cy: 27, rx: 5.2, ry: 9 }),
      Object.freeze({ id: `${band}-straight`, band, road: band, kind: 'straight', name: `${band} straight`, cx, cy: 60, rx: 5.4, ry: 12 }),
      Object.freeze({ id: `${band}-return`, band, road: band, kind: 'return', name: `${band} return`, cx: cx - (index === 1 ? 0 : 1), cy: 99, rx: 5.4, ry: 12 }),
    ]
  }),
])

export const isForkedPath = g => g?.branch === FORKED_PATH_ID &&
  Number(g.branchVersion) === FORKED_PATH_VERSION

// A recorded win in the Three Watches opens this trail from Camp. Visiting or
// scouting does not. Earlier wins in existing saves count.
export function threeWatchesVictoryRecorded(g) {
  const watched = g?.threeWatches
  const parked = watched?.parked
  return watched?.completed === true || watched?.secured === true ||
    parked?.secured === true ||
    parked?.game?.threeWatches?.completed === true || parked?.game?.threeWatches?.secured === true ||
    g?.savedCamp?.threeWatches?.completed === true || g?.savedCamp?.threeWatches?.secured === true
}

export function forkedPathUnlocked(g) {
  if (!g) return false
  if (isForkedPath(g)) return true
  return threeWatchesVictoryRecorded(g)
}

const id = (a, b, width = GREATWOOD_WIDTH) => b * width + a
const inEllipse = (glade, a, b) => {
  const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
  return u * u + v * v <= 1
}

export function forkedPathMap(seed = 0) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const base = greatwoodMap(cleanSeed)
  const total = GREATWOOD_WIDTH * GREATWOOD_HEIGHT
  const tree = base.tree.slice()
  const trail = base.trail.slice()
  const trailMask = base.trailMask.slice()
  const pathMask = base.pathMask.slice()
  const unbuildable = new Uint8Array(total)
  const gladeMask = new Uint8Array(total)
  const terrain = new Array(total).fill(null)
  const elevation = base.elevation.slice()
  const flora = base.flora ? base.flora.slice() : null
  const glades = FORKED_PATH_GLADE_DEFS.map(glade => ({ ...glade }))

  // One short straight approach on the middle road. The long north and south
  // roads keep their seeded hairpins for second passes beside a single tower;
  // narrow their wooded necks so the detour cannot be cut diagonally.
  for (let b = 4; b <= 138; b++) {
    for (let a = 30; a <= 32; a++) {
      const i = id(a, b)
      tree[i] = 0
      trail[i] = 0
      trailMask[i] = 0
      pathMask[i] = 1
    }
  }
  // A wooded switchback between the straight and return clearings forces the
  // two long roads to bend around a hairpin before the keep approach.
  const carveOpen = (a, b) => {
    const i = id(a, b)
    tree[i] = 0
    trail[i] = 0
    trailMask[i] = 0
    pathMask[i] = 1
  }
  for (const [lo, hi, corridorA, corridorB, joinA, joinB] of [
    [42, 58, 59, 60, 51, 61],
    [3, 18, 1, 2, 1, 19],
  ]) {
    for (let b = 74; b <= 84; b++) {
      for (let a = lo; a <= hi; a++) {
        const i = id(a, b)
        tree[i] = 1
        trail[i] = 0
        trailMask[i] = 0
        pathMask[i] = 0
      }
      for (let a = corridorA; a <= corridorB; a++) carveOpen(a, b)
    }
    for (const b of [73, 85, 86]) {
      for (let a = joinA; a <= joinB; a++) {
        if (id(a, b) === id(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)) continue
        carveOpen(a, b)
      }
    }
  }

  // Carve the broad adjoining clearings along each road and mark them as the
  // only buildable ground. Open ground outside the clearings stays wooded or
  // reserved for roads, trails and the keep.
  for (const glade of glades) {
    for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(GREATWOOD_HEIGHT - 2, Math.ceil(glade.cy + glade.ry)); b++) {
      for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(GREATWOOD_WIDTH - 2, Math.ceil(glade.cx + glade.rx)); a++) {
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
  for (let i = 0; i < total; i++) {
    if (!gladeMask[i]) unbuildable[i] = 1
  }
  // Keep and entry mouths remain reserved. Clear a small apron around them.
  unbuildable[id(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)] = 1
  for (const entry of FORKED_PATH_ENTRIES) unbuildable[id(entry.a, entry.b)] = 1

  const renamePaths = source => ({
    ...source,
    north: source.north ?? [],
    middle: source.centre ?? source.middle ?? [],
    south: source.south ?? [],
    shared: source.shared ?? [],
  })
  const map = {
    ...base,
    branch: FORKED_PATH_ID,
    version: FORKED_PATH_VERSION,
    area: 'forest',
    depth: 1,
    width: GREATWOOD_WIDTH,
    height: GREATWOOD_HEIGHT,
    tree, trail, trailMask, pathMask, unbuildable, gladeMask,
    terrain, elevation, flora,
    keep: { ...GREATWOOD_KEEP },
    entries: FORKED_PATH_ENTRIES.map(entry => ({ ...entry })),
    roads: FORKED_PATH_ROADS.map(road => ({ ...road, entry: { ...road.entry } })),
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
    connections: FORKED_PATH_CONNECTIONS,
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
      const i = id(a, b)
      if (!map.tree[i] && !map.unbuildable[i]) tiles.push([a, b])
    }
  }
  return tiles
}

function gladeUsable(map, glade) {
  const tiles = gladeTiles(map, glade)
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
  return { count: tiles.length, roadReach, auraSites, tiles }
}

function routeLength(map, entry, keep) {
  const open = raiderOpen(map)
  const dist = new Map([[entry, 0]])
  const queue = [entry]
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], a = i % map.width, b = Math.floor(i / map.width)
    if (i === keep) return dist.get(i)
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

export function validateForkedPathMap(map) {
  if (!map || map.branch !== FORKED_PATH_ID || map.width !== GREATWOOD_WIDTH || map.height !== GREATWOOD_HEIGHT)
    return false
  if (!map.tree || map.tree.length !== GREATWOOD_WIDTH * GREATWOOD_HEIGHT) return false
  const keep = id(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)
  if (!raiderOpen(map)(keep) || map.tree[keep]) return false
  const raider = connected(map, keep, raiderOpen(map))
  for (const entry of FORKED_PATH_ENTRIES) {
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
    if (usable.count < 24 || !usable.roadReach || usable.auraSites < 4) return false
    const list = byBand.get(glade.band) ?? []
    list.push(glade)
    byBand.set(glade.band, list)
  }
  for (const band of ['north', 'middle', 'south']) {
    const list = byBand.get(band) ?? []
    if (list.length !== 3 || !list.some(g => g.kind === 'hairpin') ||
        !list.some(g => g.kind === 'straight') || !list.some(g => g.kind === 'return')) return false
  }
  // Buildable bands stay separated like the Watch glades.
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
          if (Math.hypot(a - c, b - d) <= 8) { close = true; break }
        }
        if (close) break
      }
      if (close) return false
    }
  }
  for (const road of FORKED_PATH_ROADS) {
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
  const lengths = FORKED_PATH_ROADS.map(road => routeLength(map, road.entry.b * map.width + road.entry.a, keep))
  if (!lengths.every(Number.isFinite)) return false
  if (!(lengths[1] < lengths[0] - 8 && lengths[1] < lengths[2] - 8)) return false
  return true
}

const cache = new Map()
const MAX_CACHE = 64
export function cachedForkedPathMap(seed) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const hit = cache.get(cleanSeed)
  if (hit) return hit
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  const map = forkedPathMap(cleanSeed)
  cache.set(cleanSeed, map)
  return map
}

export const FORKED_PATH_WIDTH = GREATWOOD_WIDTH
export const FORKED_PATH_HEIGHT = GREATWOOD_HEIGHT
export const FORKED_PATH_TILES = GREATWOOD_TILES
export const FORKED_PATH_MASK_CHARS = GREATWOOD_MASK_CHARS
