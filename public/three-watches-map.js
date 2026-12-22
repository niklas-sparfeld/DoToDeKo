// The Three Watches reuses the Greatwood woodland: one shared keep, three
// winding roads, two highlighted glades on each road, and open ground between
// them. New construction is confined to the six glades.
import {
  greatwoodMap, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_KEEP,
  GREATWOOD_MASK_CHARS, GREATWOOD_TILES, greatwoodSlotTotal,
} from './greatwood-map.js'

export const THREE_WATCHES_ID = 'three-watches'
export const THREE_WATCHES_VERSION = 1

export const THREE_WATCHES_KEEP = GREATWOOD_KEEP
export const THREE_WATCHES_CONNECTIONS = Object.freeze({
  east: Object.freeze({ a: 62, b: 88 }),
  west: Object.freeze({ a: 0, b: 88 }),
})
export const THREE_WATCHES_ROADS = Object.freeze([
  Object.freeze({
    id: 'north', name: 'North road', short: 'North', shortcut: 'F6',
    entry: Object.freeze({ id: 'north', band: 'north', name: 'North', a: 52, b: 5 }),
  }),
  Object.freeze({
    id: 'middle', name: 'Middle road', short: 'Middle', shortcut: 'F7',
    entry: Object.freeze({ id: 'middle', band: 'middle', name: 'Middle', a: 31, b: 5 }),
  }),
  Object.freeze({
    id: 'south', name: 'South road', short: 'South', shortcut: 'F9',
    entry: Object.freeze({ id: 'south', band: 'south', name: 'South', a: 10, b: 5 }),
  }),
])
export const THREE_WATCHES_ENTRIES = Object.freeze(THREE_WATCHES_ROADS.map(road => road.entry))
export const THREE_WATCHES_GLADE_DEFS = Object.freeze([
  Object.freeze({ id: 'north-outer', band: 'north', kind: 'outer', name: 'North outer glade' }),
  Object.freeze({ id: 'north-inner', band: 'north', kind: 'inner', name: 'North inner glade' }),
  Object.freeze({ id: 'middle-outer', band: 'middle', kind: 'outer', name: 'Middle outer glade' }),
  Object.freeze({ id: 'middle-inner', band: 'middle', kind: 'inner', name: 'Middle inner glade' }),
  Object.freeze({ id: 'south-outer', band: 'south', kind: 'outer', name: 'South outer glade' }),
  Object.freeze({ id: 'south-inner', band: 'south', kind: 'inner', name: 'South inner glade' }),
])

export const isThreeWatches = g => g?.branch === THREE_WATCHES_ID &&
  Number(g.branchVersion) === THREE_WATCHES_VERSION

const id = (a, b, width = GREATWOOD_WIDTH) => b * width + a

// The Camp trail records victory separately from visits. Never infer a win
// simply because the Greatwood map was visited.
export function greatwoodVictoryRecorded(g) {
  const parked = g?.greatwood?.parked
  return g?.greatwood?.completed === true || g?.greatwood?.secured === true ||
    parked?.secured === true ||
    parked?.game?.greatwood?.completed === true || parked?.game?.greatwood?.secured === true
}

export function threeWatchesUnlocked(g) {
  if (!g) return false
  if (isThreeWatches(g)) return true
  return greatwoodVictoryRecorded(g)
}

// Reuse the seeded Greatwood forest, its six clearings and its trail network,
// then confine construction to those six glades and drop the flag/siege props.
export function threeWatchesMap(seed = 0) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const base = greatwoodMap(cleanSeed)
  const total = GREATWOOD_WIDTH * GREATWOOD_HEIGHT
  const tree = base.tree.slice()
  const trail = base.trail.slice()
  const trailMask = base.trailMask.slice()
  const pathMask = base.pathMask.slice()
  const unbuildable = new Uint8Array(total)
  const gladeMask = new Uint8Array(total)
  // The watch ground has no Greatwood terrain specials.
  const terrain = new Array(total).fill(null)
  const elevation = base.elevation.slice()
  const flora = base.flora ? base.flora.slice() : null

  const glades = base.glades.map((glade, index) => {
    const def = THREE_WATCHES_GLADE_DEFS[index] ?? {
      id: `${glade.band}-${glade.kind}`, band: glade.band === 'centre' ? 'middle' : glade.band,
      kind: glade.kind, name: `${glade.band} ${glade.kind} glade`,
    }
    const band = glade.band === 'centre' ? 'middle' : glade.band
    return {
      id: def.id, band, road: band, kind: glade.kind, name: def.name,
      cx: glade.cx, cy: glade.cy, rx: glade.rx, ry: glade.ry,
    }
  })
  const inGlade = (a, b) => {
    for (const glade of glades) {
      const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
      if (u * u + v * v <= 1) return glade
    }
    return null
  }
  for (let b = 0; b < GREATWOOD_HEIGHT; b++) {
    for (let a = 0; a < GREATWOOD_WIDTH; a++) {
      const i = id(a, b)
      const glade = inGlade(a, b)
      if (glade) {
        gladeMask[i] = 1
        unbuildable[i] = trail[i] ? 1 : 0
      } else {
        unbuildable[i] = 1
      }
    }
  }
  // Keep the shared keep and the three entry mouths clear of construction.
  unbuildable[id(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)] = 1
  for (const entry of THREE_WATCHES_ENTRIES) unbuildable[id(entry.a, entry.b)] = 1

  const renamePaths = source => ({
    ...source,
    north: source.north ?? [],
    middle: source.centre ?? source.middle ?? [],
    south: source.south ?? [],
    shared: source.shared ?? [],
  })
  const map = {
    ...base,
    branch: THREE_WATCHES_ID,
    version: THREE_WATCHES_VERSION,
    area: 'forest',
    depth: 1,
    width: GREATWOOD_WIDTH,
    height: GREATWOOD_HEIGHT,
    tree, trail, trailMask, pathMask, unbuildable, gladeMask,
    terrain, elevation, flora,
    keep: { ...GREATWOOD_KEEP },
    entries: THREE_WATCHES_ENTRIES.map(entry => ({ ...entry })),
    roads: THREE_WATCHES_ROADS.map(road => ({ ...road, entry: { ...road.entry } })),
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
    connections: THREE_WATCHES_CONNECTIONS,
  }
  // The Greatwood west gate enters this board at row 88. Carry that straight
  // walk across the right half so the two forests share one doorway.
  for (let a = 30; a < GREATWOOD_WIDTH; a++) {
    const i = id(a, 88)
    tree[i] = 0
    if (!pathMask[i]) {
      trail[i] = 1
      trailMask[i] = 1
    }
    unbuildable[i] = 1
  }
  // Greatwood's one-time reveal masks are not used; the whole watch ground is
  // known for deployment and stored in the branch state separately.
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

function gladeUsable(map, glade) {
  const road = map.pathMask
  const tiles = []
  let roadReach = false
  const minA = Math.max(1, Math.floor(glade.cx - glade.rx))
  const maxA = Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx))
  const minB = Math.max(1, Math.floor(glade.cy - glade.ry))
  const maxB = Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry))
  for (let b = minB; b <= maxB; b++) {
    for (let a = minA; a <= maxA; a++) {
      const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
      if (u * u + v * v > 1) continue
      const i = id(a, b)
      if (map.tree[i] || map.unbuildable[i]) continue
      tiles.push([a, b])
      if (!roadReach) {
        for (let db = -4; db <= 4 && !roadReach; db++) for (let da = -4; da <= 4; da++) {
          if (da * da + db * db > 16) continue
          const na = a + da, nb = b + db
          if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
          if (road[id(na, nb)]) { roadReach = true; break }
        }
      }
    }
  }
  // An aura post needs at least two allied attack sites inside three tiles.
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

export function validateThreeWatchesMap(map) {
  if (!map || map.branch !== THREE_WATCHES_ID || map.width !== GREATWOOD_WIDTH || map.height !== GREATWOOD_HEIGHT)
    return false
  if (!map.tree || map.tree.length !== GREATWOOD_WIDTH * GREATWOOD_HEIGHT) return false
  const keep = id(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)
  if (!raiderOpen(map)(keep) || map.tree[keep]) return false
  const raider = connected(map, keep, raiderOpen(map))
  for (const entry of THREE_WATCHES_ENTRIES) {
    const i = id(entry.a, entry.b)
    if (!raiderOpen(map)(i) || !raider[i]) return false
  }
  if (!Array.isArray(map.gladeDefs ? map.gladeDefs : THREE_WATCHES_GLADE_DEFS)) return false
  const glades = map.glades ?? []
  if (glades.length !== 6) return false
  const byBand = new Map()
  for (const glade of glades) {
    if (!['north', 'middle', 'south'].includes(glade.band)) return false
    const center = map.tree[id(Math.round(glade.cx), Math.round(glade.cy))]
    if (center) return false
    const usable = gladeUsable(map, glade)
    if (usable.count < 6 || !usable.roadReach || usable.auraSites < 1) return false
    const list = byBand.get(glade.band) ?? []
    list.push(glade)
    byBand.set(glade.band, list)
  }
  for (const band of ['north', 'middle', 'south']) {
    const list = byBand.get(band) ?? []
    if (list.length !== 2 || !list.some(g => g.kind === 'outer') || !list.some(g => g.kind === 'inner'))
      return false
  }
  // No cluster in one glade can cover a different road's glade or road: keep
  // buildable bands separated by more than aura plus tower range.
  const buildableBands = new Map()
  for (let i = 0; i < map.tree.length; i++) {
    if (map.tree[i] || map.unbuildable[i]) continue
    const a = i % map.width, b = Math.floor(i / map.width)
    const glade = glades.find(gd => {
      const u = (a - gd.cx) / gd.rx, v = (b - gd.cy) / gd.ry
      return u * u + v * v <= 1
    })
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
  // The three raider arms only meet near the keep; the outer lanes cannot
  // shortcut into each other's road graph through a trail.
  const north = id(THREE_WATCHES_ENTRIES[0].a, THREE_WATCHES_ENTRIES[0].b)
  const south = id(THREE_WATCHES_ENTRIES[2].a, THREE_WATCHES_ENTRIES[2].b)
  const sealedNorth = connected(map, north, i => raiderOpen(map)(i) &&
    Math.floor(i / map.width) < 124)
  if (sealedNorth[south]) return false
  // Every road entry must route to both of its glades' road tiles.
  for (const road of THREE_WATCHES_ROADS) {
    const entry = id(road.entry.a, road.entry.b)
    if (!raider[entry]) return false
    for (const glade of glades.filter(gd => gd.band === road.id)) {
      let touches = false
      const usable = gladeUsable(map, glade)
      for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry)) && !touches; b++)
        for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx)); a++) {
          const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
          if (u * u + v * v > 1) continue
          const i = id(a, b)
          if (map.pathMask[i] && raider[i]) { touches = true; break }
        }
      if (!touches || usable.count < 6) return false
    }
  }
  return true
}

const cache = new Map()
const MAX_CACHE = 64
export function cachedThreeWatchesMap(seed) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const hit = cache.get(cleanSeed)
  if (hit) return hit
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  const map = threeWatchesMap(cleanSeed)
  cache.set(cleanSeed, map)
  return map
}

export const THREE_WATCHES_WIDTH = GREATWOOD_WIDTH
export const THREE_WATCHES_HEIGHT = GREATWOOD_HEIGHT
export const THREE_WATCHES_TILES = GREATWOOD_TILES
export const THREE_WATCHES_MASK_CHARS = GREATWOOD_MASK_CHARS
