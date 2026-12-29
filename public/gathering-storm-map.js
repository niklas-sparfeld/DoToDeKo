import { forestColumn } from './forest-layout.js'
// World 15 · The Gathering Storm. A broad forest edge with three long
// approaches and a reserved deployment strip behind the entry tiles. The
// enemy grows visibly in ranks there while the builder shapes the maze.
import {
  GREATWOOD_KEEP, GREATWOOD_WIDTH, GREATWOOD_HEIGHT,
  GREATWOOD_MASK_CHARS, GREATWOOD_TILES,
} from './greatwood-map.js'
import { ironwoodMap, gladeSquareSites } from './ironwood-map.js'

export const GATHERING_STORM_ID = 'gathering-storm'
export const GATHERING_STORM_VERSION = 1

export const GATHERING_STORM_KEEP = GREATWOOD_KEEP
export const GATHERING_STORM_WIDTH = GREATWOOD_WIDTH
export const GATHERING_STORM_HEIGHT = GREATWOOD_HEIGHT
export const GATHERING_STORM_TILES = GREATWOOD_TILES
export const GATHERING_STORM_MASK_CHARS = GREATWOOD_MASK_CHARS
export const GATHERING_STORM_CONNECTIONS = Object.freeze({
  east: Object.freeze({ a: 62, b: 88 }),
  west: Object.freeze({ a: 0, b: 88 }),
})
export const GATHERING_STORM_ROADS = Object.freeze([
  Object.freeze({
    id: 'left', name: 'Left road', short: 'Left', shortcut: 'F6', length: 'long',
    entry: Object.freeze({ id: 'left', band: 'left', name: 'Left', a: 10, b: 5 }),
  }),
  Object.freeze({
    id: 'center', name: 'Center road', short: 'Center', shortcut: 'F7', length: 'short',
    entry: Object.freeze({ id: 'center', band: 'center', name: 'Center', a: 31, b: 5 }),
  }),
  Object.freeze({
    id: 'right', name: 'Right road', short: 'Right', shortcut: 'F9', length: 'long',
    entry: Object.freeze({ id: 'right', band: 'right', name: 'Right', a: 52, b: 5 }),
  }),
])
export const GATHERING_STORM_ENTRIES = Object.freeze(GATHERING_STORM_ROADS.map(road => road.entry))
export const GATHERING_STORM_STRIP = Object.freeze({
  firstRow: 1,
  lastRow: 4,
  columns: 4,
  ranks: 4,
  slotsPerRoad: 16,
  spacing: 2.4,
  lateral: Object.freeze([-3.6, -1.2, 1.2, 3.6]),
})
export const GATHERING_STORM_GLADE_DEFS = Object.freeze(
  ['right', 'center', 'left'].flatMap((band, index) => {
    const cx = [52, 31, 10][index]
    const previous = ['north', 'middle', 'south'][index]
    return ['hairpin', 'straight', 'return'].map(kind => {
      const cy = kind === 'hairpin' ? 27 : kind === 'straight' ? 60 : 99
      const rx = kind === 'hairpin' ? 6.6 : 6.8
      const ry = kind === 'hairpin' ? 11.5 : kind === 'straight' ? 13 : 13
      return Object.freeze({
        id: `${band}-${kind}`, band, road: band, kind,
        name: `${band} ${kind} court`, cx, cy, rx, ry,
      })
    })
  }),
)
export const GATHERING_STORM_DEPLOYMENT = Object.freeze({
  firstRow: GATHERING_STORM_STRIP.firstRow,
  lastRow: GATHERING_STORM_STRIP.lastRow,
  slotsPerRoad: GATHERING_STORM_STRIP.slotsPerRoad,
  roads: GATHERING_STORM_ROADS.map(road => Object.freeze({
    id: road.id, entry: road.entry,
    columns: GATHERING_STORM_STRIP.columns, ranks: GATHERING_STORM_STRIP.ranks,
  })),
})

export const isGatheringStorm = g => g?.branch === GATHERING_STORM_ID &&
  Number(g.branchVersion) === GATHERING_STORM_VERSION

// A recorded win in The Ironwood opens the final trail from Camp.
export function ironwoodVictoryRecorded(g) {
  const iron = g?.ironwood
  const parked = iron?.parked
  return iron?.completed === true || iron?.secured === true ||
    parked?.secured === true ||
    parked?.game?.ironwood?.completed === true || parked?.game?.ironwood?.secured === true ||
    g?.savedCamp?.ironwood?.completed === true || g?.savedCamp?.ironwood?.secured === true
}

export function gatheringStormUnlocked(g) {
  if (!g) return false
  if (isGatheringStorm(g)) return true
  return ironwoodVictoryRecorded(g)
}

const id = (a, b, width = GREATWOOD_WIDTH) => b * width + a

export function deploymentSlot(roadId, slotIndex) {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= GATHERING_STORM_STRIP.slotsPerRoad) return null
  const road = GATHERING_STORM_ROADS.find(item => item.id === roadId)
  if (!road) return null
  const col = slotIndex % GATHERING_STORM_STRIP.columns
  const rank = Math.floor(slotIndex / GATHERING_STORM_STRIP.columns)
  const offset = GATHERING_STORM_STRIP.lateral[col] ?? (col - 1.5) * GATHERING_STORM_STRIP.spacing
  return {
    road: road.id, rank, offset,
    a: road.entry.a + offset,
    b: road.entry.b - 1 - rank,
    row: road.entry.b - 1 - rank,
  }
}

export function formationPosition(g, group, unitIndex = 0) {
  const road = GATHERING_STORM_ROADS.find(item => item.id === (group.road ?? group.entry)) ?? GATHERING_STORM_ROADS[1]
  const centerA = forestColumn(g, road.entry.a) + (group.offset ?? 0)
  const centerB = road.entry.b - 1 - (group.rank ?? 0)
  const count = Math.max(1, Math.round(group.count ?? 1))
  const columns = Math.min(3, count)
  const index = Math.max(0, Math.min(count - 1, Math.trunc(unitIndex)))
  const col = index % columns
  const row = Math.floor(index / columns)
  return [
    centerA + (col - (columns - 1) / 2) * 0.36,
    centerB - row * 0.3,
  ]
}

export function gatheringStormMap(seed = 0) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const base = ironwoodMap(cleanSeed)
  const total = GATHERING_STORM_WIDTH * GATHERING_STORM_HEIGHT
  const tree = base.tree.slice()
  const trail = base.trail.slice()
  const trailMask = base.trailMask.slice()
  const pathMask = base.pathMask.slice()
  const unbuildable = base.unbuildable.slice()
  const gladeMask = base.gladeMask.slice()
  const terrain = base.terrain ? base.terrain.slice() : new Array(total).fill(null)
  const elevation = base.elevation.slice()
  const flora = base.flora ? base.flora.slice() : null
  const deploymentMask = new Uint8Array(total)
  const strip = GATHERING_STORM_STRIP

  // The deployment strip is reserved across the northern forest edge. It is
  // never a road, construction cell or raider approach.
  for (let b = strip.firstRow; b <= strip.lastRow; b++) {
    for (let a = 1; a <= GATHERING_STORM_WIDTH - 2; a++) {
      const i = id(a, b)
      tree[i] = 0
      trail[i] = 1
      trailMask[i] = 0
      pathMask[i] = 0
      unbuildable[i] = 1
      gladeMask[i] = 0
      deploymentMask[i] = 1
      terrain[i] = null
      if (flora) flora[i] = null
    }
  }
  // The entry mouths stay reserved and connect only southward into the roads.
  unbuildable[id(GATHERING_STORM_KEEP.col, GATHERING_STORM_KEEP.row)] = 1
  for (const entry of GATHERING_STORM_ENTRIES) unbuildable[id(entry.a, entry.b)] = 1

  const glades = GATHERING_STORM_GLADE_DEFS.map(glade => ({ ...glade }))
  const roads = GATHERING_STORM_ROADS.map(road => ({ ...road, entry: { ...road.entry } }))
  const renamePaths = source => ({
    ...source,
    left: source.left ?? source.south ?? [],
    center: source.center ?? source.centre ?? source.middle ?? [],
    right: source.right ?? source.north ?? [],
    shared: source.shared ?? [],
  })
  const map = {
    ...base,
    branch: GATHERING_STORM_ID,
    version: GATHERING_STORM_VERSION,
    area: 'forest',
    depth: 1,
    seed: cleanSeed,
    width: GATHERING_STORM_WIDTH,
    height: GATHERING_STORM_HEIGHT,
    tree, trail, trailMask, pathMask, unbuildable, gladeMask, deploymentMask,
    terrain, elevation, flora,
    keep: { ...GATHERING_STORM_KEEP },
    entries: GATHERING_STORM_ENTRIES.map(entry => ({ ...entry })),
    roads,
    deployment: { ...GATHERING_STORM_DEPLOYMENT },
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
    connections: GATHERING_STORM_CONNECTIONS,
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

export function validateGatheringStormMap(map) {
  if (!map || map.branch !== GATHERING_STORM_ID || map.width !== GATHERING_STORM_WIDTH || map.height !== GATHERING_STORM_HEIGHT)
    return false
  if (!map.tree || map.tree.length !== GATHERING_STORM_WIDTH * GATHERING_STORM_HEIGHT) return false
  if (!map.deploymentMask || map.deploymentMask.length !== map.tree.length) return false
  const keep = id(GATHERING_STORM_KEEP.col, GATHERING_STORM_KEEP.row)
  if (!raiderOpen(map)(keep) || map.tree[keep]) return false
  const raider = connected(map, keep, raiderOpen(map))
  // Every possible entry tile and formation slot is reserved from generation.
  const strip = GATHERING_STORM_STRIP
  for (let b = strip.firstRow; b <= strip.lastRow; b++) {
    for (let a = 1; a <= GATHERING_STORM_WIDTH - 2; a++) {
      const i = id(a, b)
      if (!map.deploymentMask[i] || map.tree[i] || !map.unbuildable[i] || map.pathMask[i] || !map.trail[i])
        return false
      if (raider[i]) return false
    }
  }
  for (const road of GATHERING_STORM_ROADS) {
    const entry = id(road.entry.a, road.entry.b)
    if (!raiderOpen(map)(entry) || !raider[entry] || map.deploymentMask[entry]) return false
    for (let slot = 0; slot < strip.slotsPerRoad; slot++) {
      const pos = deploymentSlot(road.id, slot)
      const tile = id(Math.round(pos.a), pos.row)
      if (map.tree[tile] || !map.deploymentMask[tile] || !map.unbuildable[tile] || map.pathMask[tile]) return false
    }
  }
  const glades = map.glades ?? []
  if (glades.length !== 9) return false
  const byRoad = new Map()
  const buildableBands = new Map()
  for (const glade of glades) {
    if (!['left', 'center', 'right'].includes(glade.band)) return false
    if (map.tree[id(Math.round(glade.cx), Math.round(glade.cy))]) return false
    const squares = gladeSquareSites(map, glade)
    const tiles = []
    for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry)); b++)
      for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx)); a++) {
        const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
        if (u * u + v * v <= 1 && !map.tree[id(a, b)] && !map.unbuildable[id(a, b)]) tiles.push([a, b])
      }
    if (tiles.length < 40 || squares.length < 3) return false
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
    if (!roadReach) return false
    let auraSites = 0
    for (const [a, b] of tiles) {
      let nearby = 0
      for (const [c, d] of tiles) {
        if (a === c && b === d) continue
        if (Math.hypot(a - c, b - d) <= 3) nearby++
      }
      if (nearby >= 2) auraSites++
    }
    if (auraSites < 6) return false
    const list = byRoad.get(glade.band) ?? []
    list.push(glade)
    byRoad.set(glade.band, list)
    if (!buildableBands.has(glade.band)) buildableBands.set(glade.band, [])
    buildableBands.get(glade.band).push(...tiles)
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
  for (const road of GATHERING_STORM_ROADS) {
    const list = byRoad.get(road.id) ?? []
    if (list.length !== 3 || !list.some(g => g.kind === 'hairpin') ||
        !list.some(g => g.kind === 'straight') || !list.some(g => g.kind === 'return')) return false
    for (const glade of list) {
      let touches = false
      for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry)) && !touches; b++)
        for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx)); a++) {
          const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
          if (u * u + v * v > 1) continue
          const i = id(a, b)
          if (map.pathMask[i] && raider[i]) { touches = true; break }
        }
      if (!touches) return false
    }
  }
  const lengths = GATHERING_STORM_ROADS.map(road => routeLength(map, id(road.entry.a, road.entry.b), keep))
  if (!lengths.every(Number.isFinite)) return false
  if (!(lengths[1] < lengths[0] - 8 && lengths[1] < lengths[2] - 8)) return false
  return true
}

const cache = new Map()
const MAX_CACHE = 64
export function cachedGatheringStormMap(seed) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const hit = cache.get(cleanSeed)
  if (hit) return hit
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  const map = gatheringStormMap(cleanSeed)
  cache.set(cleanSeed, map)
  return map
}

export { gladeSquareSites }
