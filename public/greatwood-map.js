// The Greatwood is one continuous 155 x 63 forest battlefield. This module is
// deliberately free of other game imports so world.js can generate its map and
// simulation modules can share the branch predicates without import cycles.

export const GREATWOOD_ID = 'greatwood'
export const GREATWOOD_VERSION = 2
// The patrol is authored on a 155 x 63 landscape grid and rotated a quarter
// turn clockwise so it joins the Journey map as a tall westward slab.
export const GREATWOOD_WIDTH = 63
export const GREATWOOD_HEIGHT = 155
const SOURCE_WIDTH = 155
const SOURCE_HEIGHT = 63

export const GREATWOOD_KEEP = Object.freeze({ col: 31, row: 146 })
export const GREATWOOD_ENTRIES = Object.freeze([
  Object.freeze({ id: 'north', band: 'north', name: 'North', a: 52, b: 5 }),
  Object.freeze({ id: 'centre', band: 'centre', name: 'Centre', a: 31, b: 5 }),
  Object.freeze({ id: 'south', band: 'south', name: 'South', a: 10, b: 5 }),
])
export const GREATWOOD_MIDPOINT = Object.freeze({ a: 31, b: 77 })
export const GREATWOOD_CLEARING = Object.freeze({ a: 31, b: 77, rx: 8.5, ry: 12 })
// The eastern path meets the Journey map at the old north gate. The western
// path leaves toward the next forest from the old south gate.
export const GREATWOOD_CONNECTIONS = Object.freeze({
  east: Object.freeze({ a: 62, b: 77 }),
  west: Object.freeze({ a: 0, b: 88 }),
})
export const GREATWOOD_RINGS = Object.freeze([
  Object.freeze({ id: 'a', band: 'centre', name: 'A', a: 35, b: 71, entry: 'centre' }),
  Object.freeze({ id: 'b', band: 'centre', name: 'B', a: 35, b: 83, entry: 'centre' }),
  Object.freeze({ id: 'c', band: 'centre', name: 'C', a: 26, b: 77, entry: 'centre' }),
])
export const GREATWOOD_RING_IDS = Object.freeze(['a', 'b', 'c'])
// Supply crates sit on the two cross-trails linking Mid to the outer lanes.
export const GREATWOOD_SUPPLIES = Object.freeze([
  Object.freeze({ id: 'north', name: 'North trail', a: 39, b: 50 }),
  Object.freeze({ id: 'south', name: 'South trail', a: 19, b: 50 }),
])
// Enemy siege foundations are reserved in the northern lane mouths from
// generation onward. The Nexus stands behind the three guarding towers.
export const GREATWOOD_SIEGE = Object.freeze({
  nexus: Object.freeze({ a: 31, b: 2 }),
  towers: Object.freeze([
    Object.freeze({ id: 'north', band: 'north', a: 55, b: 8 }),
    Object.freeze({ id: 'centre', band: 'centre', a: 28, b: 8 }),
    Object.freeze({ id: 'south', band: 'south', a: 7, b: 8 }),
  ]),
})
export const GREATWOOD_TRAIL_SIGNS = Object.freeze([
  Object.freeze({ a: 36, b: 68, label: 'North trail supplies', target: 'north' }),
  Object.freeze({ a: 26, b: 68, label: 'South trail supplies', target: 'south' }),
])

// Source layout used while carving before the quarter-turn rotation.
const SRC_KEEP = Object.freeze({ col: 146, row: 31 })
const SRC_ENTRIES = Object.freeze([
  Object.freeze({ id: 'north', band: 'north', name: 'North', a: 5, b: 10 }),
  Object.freeze({ id: 'centre', band: 'centre', name: 'Centre', a: 5, b: 31 }),
  Object.freeze({ id: 'south', band: 'south', name: 'South', a: 5, b: 52 }),
])
const SRC_MIDPOINT = Object.freeze({ a: 77, b: 31 })
const SRC_CLEARING = Object.freeze({ a: 77, b: 31, rx: 12, ry: 8.5 })
const SRC_RINGS = Object.freeze([
  Object.freeze({ id: 'a', band: 'centre', name: 'A', a: 71, b: 27, entry: 'centre' }),
  Object.freeze({ id: 'b', band: 'centre', name: 'B', a: 83, b: 27, entry: 'centre' }),
  Object.freeze({ id: 'c', band: 'centre', name: 'C', a: 77, b: 36, entry: 'centre' }),
])
const SRC_SUPPLIES = Object.freeze([
  Object.freeze({ id: 'north', name: 'North trail', a: 50, b: 23 }),
  Object.freeze({ id: 'south', name: 'South trail', a: 50, b: 43 }),
])
const SRC_SIEGE = Object.freeze({
  nexus: Object.freeze({ a: 2, b: 31 }),
  towers: Object.freeze([
    Object.freeze({ id: 'north', band: 'north', a: 8, b: 7 }),
    Object.freeze({ id: 'centre', band: 'centre', a: 8, b: 34 }),
    Object.freeze({ id: 'south', band: 'south', a: 8, b: 55 }),
  ]),
})
const SRC_SIGNS = Object.freeze([
  Object.freeze({ a: 68, b: 26, label: 'North trail supplies', target: 'north' }),
  Object.freeze({ a: 68, b: 36, label: 'South trail supplies', target: 'south' }),
])

// Team slot budget for this outing. Each secured trail crate adds its
// persistent bonus once; both per-seat and team counters read this total.
export function greatwoodSlotTotal(g) {
  const tuning = g?.greatwood?.tuning ?? {}
  const base = Number.isFinite(tuning.slots) ? tuning.slots : 100
  const bonus = Number.isFinite(tuning.supplyBonus) ? tuning.supplyBonus : 4
  const supplies = g?.greatwood?.supplies
  let claimed = 0
  if (supplies && typeof supplies === 'object')
    for (const value of Object.values(supplies)) if (value === true) claimed++
  return base + bonus * claimed
}

export const isGreatwood = g => g?.branch === GREATWOOD_ID &&
  Number(g.branchVersion) === GREATWOOD_VERSION

const BANDS = {
  north: [2, 20],
  centre: [23, 41],
  south: [44, 61],
}

// Small deterministic mixer and generator. Kept local so the map has no import
// edge back into world.js.
function mix(...values) {
  let h = 0x811c9dc5
  for (const value of values) {
    h ^= value >>> 0
    h = Math.imul(h, 0x01000193)
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995)
    h ^= h >>> 15
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x7feb352d)
  h ^= h >>> 15
  h = Math.imul(h, 0x846ca68b)
  h ^= h >>> 16
  return h >>> 0
}

function generator(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = n => Math.floor(next() * n)
  r.next = next
  return r
}

const id = (a, b, width = SOURCE_WIDTH) => b * width + a
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

function segmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay
  const len = dx * dx + dy * dy
  const t = len ? clamp(((px - ax) * dx + (py - ay) * dy) / len, 0, 1) : 0
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t))
}

function carvePolyline(map, points, radius, kind) {
  const { tree, pathMask, trail, unbuildable: protectedMask } = map
  const tiles = []
  for (let n = 1; n < points.length; n++) {
    const [ax, ay] = points[n - 1], [bx, by] = points[n]
    const minA = Math.max(1, Math.floor(Math.min(ax, bx) - radius - 1))
    const maxA = Math.min(SOURCE_WIDTH - 2, Math.ceil(Math.max(ax, bx) + radius + 1))
    const minB = Math.max(1, Math.floor(Math.min(ay, by) - radius - 1))
    const maxB = Math.min(SOURCE_HEIGHT - 2, Math.ceil(Math.max(ay, by) + radius + 1))
    for (let b = minB; b <= maxB; b++) {
      for (let a = minA; a <= maxA; a++) {
        if (segmentDistance(a, b, ax, ay, bx, by) > radius) continue
        const i = id(a, b)
        if (kind === 'trail') {
          if (pathMask[i]) continue
          tree[i] = 0
          trail[i] = 1
          protectedMask[i] = 1
        } else {
          tree[i] = 0
          pathMask[i] = 1
          if (trail[i]) { trail[i] = 0; protectedMask[i] = 0 }
        }
      }
    }
  }
  // Centers traced in order for measurements and route length tests.
  for (let n = 1; n < points.length; n++) {
    const [ax, ay] = points[n - 1], [bx, by] = points[n]
    const steps = Math.max(1, Math.round(Math.max(Math.abs(bx - ax), Math.abs(by - ay))))
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      const a = Math.round(ax + (bx - ax) * t)
      const b = Math.round(ay + (by - ay) * t)
      const i = id(clamp(a, 0, SOURCE_WIDTH - 1), clamp(b, 0, SOURCE_HEIGHT - 1))
      if (tiles.at(-1) !== i) tiles.push(i)
    }
  }
  const last = points.at(-1)
  const endId = id(last[0], last[1])
  if (tiles.at(-1) !== endId) tiles.push(endId)
  return tiles
}

function clearEllipse(map, cx, cy, rx, ry, { minRow = 1, maxRow = SOURCE_HEIGHT - 2 } = {}) {
  const { tree, trail, unbuildable: protectedMask, pathMask } = map
  for (let b = Math.max(minRow, Math.floor(cy - ry)); b <= Math.min(maxRow, Math.ceil(cy + ry)); b++) {
    for (let a = Math.max(1, Math.floor(cx - rx)); a <= Math.min(SOURCE_WIDTH - 2, Math.ceil(cx + rx)); a++) {
      const u = (a - cx) / rx, v = (b - cy) / ry
      if (u * u + v * v > 1) continue
      const i = id(a, b)
      tree[i] = 0
      if (!pathMask[i] && trail[i]) { trail[i] = 0; protectedMask[i] = 0 }
    }
  }
}

function plantStand(map, cx, cy, rx, ry) {
  const { tree, pathMask, trail, unbuildable } = map
  const roots = new Set(Object.values(map.ringList).map(r => id(r.a, r.b)))
  for (let b = Math.max(2, Math.floor(cy - ry)); b <= Math.min(SOURCE_HEIGHT - 3, Math.ceil(cy + ry)); b++) {
    for (let a = Math.max(2, Math.floor(cx - rx)); a <= Math.min(SOURCE_WIDTH - 3, Math.ceil(cx + rx)); a++) {
      const u = (a - cx) / rx, v = (b - cy) / ry
      if (u * u + v * v > 1) continue
      const i = id(a, b)
      if (pathMask[i] || trail[i] || tree[i]) continue
      if (Object.values(map.ringList).some(r => Math.hypot(a - r.a, b - r.b) < 5)) continue
      if (Math.hypot(a - SRC_KEEP.col, b - SRC_KEEP.row) < 8) continue
      if (SRC_ENTRIES.some(e => Math.hypot(a - e.a, b - e.b) < 3)) continue
      // Never narrow a path corridor or cut a trail mouth.
      let touchesPath = false
      for (let db = -1; db <= 1 && !touchesPath; db++)
        for (let da = -1; da <= 1; da++)
          if (pathMask[id(a + da, b + db)]) { touchesPath = true; break }
      if (touchesPath) continue
      // Leave a live gap beside the ring centre so the clearing keeps its entrances.
      tree[i] = 1
      unbuildable[i] = 0
    }
  }
}

function raiderOpen(map, i) {
  return map.tree[i] === 0 && !map.trail[i]
}

function connected(map, start, open) {
  const seen = new Uint8Array(map.width * map.height)
  if (!open(start)) return seen
  const queue = [start]
  seen[start] = 1
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]
    const a = i % map.width, b = Math.floor(i / map.width)
    for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const na = a + da, nb = b + db
      if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
      const n = nb * map.width + na
      if (!seen[n] && open(n)) { seen[n] = 1; queue.push(n) }
    }
  }
  return seen
}

function pruneDisconnected(map) {
  const width = map.width, height = map.height
  const keep = id(SRC_KEEP.col, SRC_KEEP.row)
  const seen = connected(map, keep, i => map.tree[i] === 0)
  for (let i = 0; i < map.tree.length; i++) {
    if (map.tree[i] || seen[i]) continue
    // Keep reserved trails/rings open; validation will reject a broken one.
    if (map.trail[i] || map.unbuildable[i] || map.pathMask[i]) continue
    map.tree[i] = 1
  }
}

function validateMap(map) {
  if (!map || map.tree.length !== SOURCE_WIDTH * SOURCE_HEIGHT) return false
  const keep = id(SRC_KEEP.col, SRC_KEEP.row)
  if (!raiderOpen(map, keep) || !map.pathMask[keep]) return false
  const raider = connected(map, keep, i => raiderOpen(map, i))
  for (const entry of SRC_ENTRIES) {
    const i = id(entry.a, entry.b)
    if (!raiderOpen(map, i) || !raider[i]) return false
  }
  const walker = connected(map, keep, i => map.tree[i] === 0)
  const mid = id(SRC_MIDPOINT.a, SRC_MIDPOINT.b)
  if (!raiderOpen(map, mid) || !raider[mid] || !walker[mid]) return false
  for (const ring of map.rings) {
    const c = id(ring.a, ring.b)
    if (map.tree[c] || map.trail[c] || !raider[c]) return false
    // The capture disc stays clear of trees and construction.
    for (let b = Math.max(1, ring.b - 3); b <= Math.min(SOURCE_HEIGHT - 2, ring.b + 3); b++)
      for (let a = Math.max(1, ring.a - 3); a <= Math.min(SOURCE_WIDTH - 2, ring.a + 3); a++)
        if (Math.hypot(a - ring.a, b - ring.b) <= 2.4 &&
            (map.tree[id(a, b)] || !map.unbuildable[id(a, b)])) return false
    if (!walker[c]) return false
  }
  if (!Array.isArray(map.supplies) || map.supplies.length !== 2) return false
  for (const supply of map.supplies) {
    const i = id(supply.a, supply.b)
    if (map.tree[i] || !map.trail[i] || !map.unbuildable[i] || !walker[i] || raider[i]) return false
  }
  if (!map.siege || !map.siege.nexus || !Array.isArray(map.siege.towers) || map.siege.towers.length !== 3)
    return false
  for (const site of [map.siege.nexus, ...map.siege.towers]) {
    const i = id(site.a, site.b)
    if (map.tree[i] || map.pathMask[i] || !map.unbuildable[i] || !walker[i]) return false
  }
  // The diagonal and western trails are walkable but never part of the raider graph.
  let trailCount = 0
  for (let i = 0; i < map.trail.length; i++) {
    if (!map.trail[i]) continue
    trailCount++
    if (map.tree[i] || map.pathMask[i] || !map.unbuildable[i] || !walker[i]) return false
    if (raider[i]) {
      // A trail tile that touches a path tile is only open because it is not in
      // the raider graph. Confirm it is marked as a trail.
      if (!map.trail[i]) return false
    }
  }
  if (trailCount < 80) return false
  for (let i = 0; i < map.tree.length; i++) if (!map.tree[i] && !walker[i]) return false
  // The three arms must remain separated by woods until the shared approach.
  const north = id(SRC_ENTRIES[0].a, SRC_ENTRIES[0].b)
  const south = id(SRC_ENTRIES[2].a, SRC_ENTRIES[2].b)
  const onlyNorth = (() => {
    const seen = new Uint8Array(map.width * map.height)
    const queue = [north]
    seen[north] = 1
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]
      const a = i % map.width, b = Math.floor(i / map.width)
      for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const na = a + da, nb = b + db
        if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
        const n = id(na, nb)
        if (seen[n] || !raiderOpen(map, n)) continue
        // Block crossing the shared region to test arm isolation.
        if (na >= 124) continue
        seen[n] = 1
        queue.push(n)
      }
    }
    return seen
  })()
  if (onlyNorth[south]) return false
  for (let a = 0; a <= 120; a++) {
    for (const b of [21, 22, 42, 43]) {
      const i = id(a, b)
      if (raiderOpen(map, i) && !map.pathMask[i]) return false
    }
  }
  return true
}

const BASE_PATHS = {
  north: [
    [5, 10], [14, 10], [22, 6], [30, 14], [38, 8], [46, 14], [54, 8], [62, 13],
    [70, 10], [78, 15], [86, 10], [94, 15], [102, 8], [110, 14], [118, 10],
    [124, 18], [130, 26], [136, 31],
  ],
  centre: [
    [5, 31], [14, 31], [22, 27], [30, 34], [38, 28], [46, 33], [54, 29], [62, 31],
    [68, 31], [77, 31], [86, 31], [92, 27], [98, 34], [104, 28], [110, 33],
    [116, 29], [122, 32], [130, 31], [136, 31],
  ],
  south: [
    [5, 52], [14, 52], [22, 56], [30, 50], [38, 56], [46, 50], [54, 55], [62, 50],
    [70, 54], [78, 50], [86, 55], [94, 50], [102, 56], [110, 50], [118, 55],
    [124, 44], [130, 38], [136, 31],
  ],
}
const SHARED_PATH = [[136, 31], [140, 32], [146, 31]]
// Inner glades are the broad 14 x 10 mazes; outer glades are the 10 x 9
// staging grounds reached through the wooded neck.
const GLADES = [
  { band: 'north', kind: 'outer', cx: 34, cy: 10, rx: 5.0, ry: 4.5 },
  { band: 'north', kind: 'inner', cx: 102, cy: 11, rx: 7.0, ry: 5.0 },
  { band: 'centre', kind: 'outer', cx: 38, cy: 31, rx: 5.0, ry: 4.5 },
  { band: 'centre', kind: 'inner', cx: 103, cy: 31, rx: 7.0, ry: 5.0 },
  { band: 'south', kind: 'outer', cx: 34, cy: 53, rx: 5.0, ry: 4.5 },
  { band: 'south', kind: 'inner', cx: 102, cy: 53, rx: 7.0, ry: 5.0 },
]
const JITTER_SAFE = new Set([
  'north:2', 'north:4', 'north:6', 'north:8', 'north:10', 'north:12', 'north:14',
  'centre:2', 'centre:4', 'centre:6', 'centre:11', 'centre:13', 'centre:15',
  'south:2', 'south:4', 'south:6', 'south:8', 'south:10', 'south:12', 'south:14',
])

function jitterPaths(rng) {
  const paths = {}
  for (const [band, points] of Object.entries(BASE_PATHS)) {
    paths[band] = points.map(([a, b], i) => {
      if (!JITTER_SAFE.has(band + ':' + i)) return [a, b]
      const [lo, hi] = BANDS[band]
      return [a, clamp(b + rng(3) - 1, lo + 2, hi - 2)]
    })
  }
  return paths
}

function carveDisc(map, cx, cy, radius, mark, clearTree = true) {
  for (let b = Math.max(1, Math.floor(cy - radius)); b <= Math.min(SOURCE_HEIGHT - 2, Math.ceil(cy + radius)); b++)
    for (let a = Math.max(1, Math.floor(cx - radius)); a <= Math.min(SOURCE_WIDTH - 2, Math.ceil(cx + radius)); a++)
      if (Math.hypot(a - cx, b - cy) <= radius) {
        const i = id(a, b)
        if (clearTree) map.tree[i] = 0
        mark[i] = 1
      }
}

function protectSegment(map, ax, ay, bx, by, radius) {
  for (let b = Math.max(1, Math.floor(Math.min(ay, by) - radius)); b <= Math.min(SOURCE_HEIGHT - 2, Math.ceil(Math.max(ay, by) + radius)); b++)
    for (let a = Math.max(1, Math.floor(Math.min(ax, bx) - radius)); a <= Math.min(SOURCE_WIDTH - 2, Math.ceil(Math.max(ax, bx) + radius)); a++)
      if (segmentDistance(a, b, ax, ay, bx, by) <= radius) {
        const i = id(a, b)
        map.tree[i] = 0
        map.unbuildable[i] = 1
      }
}

function buildMap(seed, version, dress = true) {
  const total = SOURCE_WIDTH * SOURCE_HEIGHT
  const map = {
    branch: GREATWOOD_ID,
    version,
    width: SOURCE_WIDTH,
    height: SOURCE_HEIGHT,
    area: 'forest',
    depth: 1,
    seed: mix(seed >>> 0, 0x67727764, version),
    seedSource: seed >>> 0,
    tree: new Uint8Array(total).fill(1),
    trail: new Uint8Array(total).fill(0),
    trailMask: new Uint8Array(total).fill(0),
    unbuildable: new Uint8Array(total).fill(0),
    pathMask: new Uint8Array(total).fill(0),
    terrain: new Array(total).fill(null),
    elevation: new Uint8Array(total),
    lane: null,
    lanePath: null,
    flora: null,
    explore: null,
    keep: { ...SRC_KEEP },
    entries: SRC_ENTRIES.map(entry => ({ ...entry })),
    rings: SRC_RINGS.map(ring => ({ ...ring })),
    ringList: {},
    paths: {},
    pathTiles: {},
    midpoint: { ...SRC_MIDPOINT },
    clearing: { ...SRC_CLEARING },
    supplies: SRC_SUPPLIES.map(item => ({ ...item })),
    siege: {
      nexus: { ...SRC_SIEGE.nexus },
      towers: SRC_SIEGE.towers.map(site => ({ ...site })),
    },
    signs: SRC_SIGNS.map(sign => ({ ...sign })),
    cover: [],
    glades: [],
  }
  for (const ring of map.rings) map.ringList[ring.id] = ring
  const rng = generator(mix(map.seed, 0x73696567))
  const paths = dress ? jitterPaths(rng) : BASE_PATHS
  for (const band of ['north', 'centre', 'south']) {
    const tiles = carvePolyline(map, paths[band], 1.15, 'path')
    map.paths[band] = tiles
    map.pathTiles[band] = tiles
  }
  const shared = carvePolyline(map, SHARED_PATH, 1.15, 'path')
  map.paths.shared = shared
  map.pathTiles.shared = shared

  // Keep and entry work areas.
  clearEllipse(map, SRC_KEEP.col, SRC_KEEP.row, 8.5, 9.5, { minRow: 22, maxRow: 40 })
  for (const entry of SRC_ENTRIES) {
    const [lo, hi] = BANDS[entry.band]
    clearEllipse(map, entry.a, entry.b, 3.6, 3.6, { minRow: lo, maxRow: hi })
  }
  // The central clearing is a roughly 24 x 18 fighting ground.
  clearEllipse(map, SRC_CLEARING.a, SRC_CLEARING.b,
    SRC_CLEARING.rx, SRC_CLEARING.ry, { minRow: 23, maxRow: 40 })
  // Two broad glades per lane with seeded irregular offsets.
  for (const glade of GLADES) {
    const ja = dress ? rng(3) - 1 : 0
    const jb = dress ? rng(3) - 1 : 0
    const cx = glade.cx + ja, cy = glade.cy + jb
    const [lo, hi] = BANDS[glade.band]
    clearEllipse(map, cx, cy, glade.rx, glade.ry, { minRow: lo, maxRow: hi })
    map.glades.push({ ...glade, cx, cy })
  }
  // Divider walls stay wooded except where a path or trail crosses them.
  for (let a = 0; a <= 120; a++) {
    for (const b of [21, 22, 42, 43]) {
      const i = id(a, b)
      if (map.pathMask[i]) continue
      map.tree[i] = 1
      map.trail[i] = 0
      map.unbuildable[i] = 0
    }
  }
  for (let a = 0; a < SOURCE_WIDTH; a++) {
    for (const b of [0, SOURCE_HEIGHT - 1]) {
      const i = id(a, b)
      map.tree[i] = 1; map.trail[i] = 0; map.unbuildable[i] = 0
    }
  }
  for (let b = 0; b < SOURCE_HEIGHT; b++) {
    for (const a of [0, SOURCE_WIDTH - 1]) {
      const i = id(a, b)
      map.tree[i] = 1; map.trail[i] = 0; map.unbuildable[i] = 0
    }
  }

  // Walkable flanking trails and the two cross-trails with supply crates.
  const west = [
    [22, 10], [17, 14], [13, 22], [14, 31], [15, 39], [13, 47], [17, 52], [24, 55],
  ]
  carvePolyline(map, west, 1.05, 'trail')
  const crossTrails = [
    [[46, 12], [48, 18], [50, 23], [51, 28], [49, 31]],
    [[46, 54], [48, 48], [50, 43], [51, 38], [49, 35]],
  ]
  for (const points of crossTrails) carvePolyline(map, points, 1.05, 'trail')
  const connectors = [
    [[62, 13], [64, 19], [65, 24], [66, 27]],
    [[62, 50], [64, 44], [65, 39], [66, 35]],
    [[22, 27], [18, 27], [14, 31]],
    [[30, 34], [24, 37], [18, 39], [15, 39]],
    [[32, 50], [26, 49], [20, 48], [13, 47]],
  ]
  for (const points of connectors) carvePolyline(map, points, 1.0, 'trail')
  // Quarter-turn connectors: the eastern path meets the Journey map at the
  // centre line; the western path leaves one lane south for the next forest.
  carvePolyline(map, [[77, 31], [77, 0]], 1.35, 'trail')
  carvePolyline(map, [[77, 31], [88, 31], [88, SOURCE_HEIGHT - 1]], 1.35, 'trail')
  for (const [a, b] of [[77, 0], [88, SOURCE_HEIGHT - 1]]) {
    const i = id(a, b)
    map.tree[i] = 0; map.trail[i] = 1; map.unbuildable[i] = 1
  }

  // Two staggered tree clumps between the ring sightlines, outside the circles.
  for (const [ca, cb] of [[74, 28], [80, 34]]) {
    for (const [da, db] of [[0, 0], [1, 0], [0, 1]]) {
      const i = id(ca + da, cb + db)
      if (!map.pathMask[i] && !map.trail[i]) map.tree[i] = 1
    }
  }
  // Low cover on the outer rim and eastern fighter lip.
  map.cover = [
    { a: 89, b: 28, kind: 'low' }, { a: 89, b: 34, kind: 'low' },
    { a: 68, b: 24, kind: 'low' }, { a: 87, b: 25, kind: 'low' },
    { a: 67, b: 38, kind: 'low' }, { a: 86, b: 38, kind: 'low' },
  ]

  // Preserve wooded islands inside every glade without narrowing the road.
  for (const glade of map.glades) {
    const count = glade.kind === 'inner' ? 2 : 1
    let placed = 0
    for (let attempt = 0; attempt < 80 && placed < count; attempt++) {
      const ang = rng(628) / 100
      const rr = 0.3 + rng(35) / 100
      const cx = Math.round(glade.cx + Math.cos(ang) * glade.rx * rr)
      const cy = Math.round(glade.cy + Math.sin(ang) * glade.ry * rr)
      const cells = [[cx, cy]]
      if (placed % 2 === 0 && attempt > 4) cells.push([cx + 1, cy], [cx, cy + 1])
      let ok = true
      for (const [a, b] of cells) {
        const i = id(a, b)
        if (a <= 11 || a >= SOURCE_WIDTH - 2 || b <= 1 || b >= SOURCE_HEIGHT - 2 ||
            map.tree[i] || map.pathMask[i] || map.trail[i] || map.unbuildable[i] ||
            map.pathMask[i - 1] || map.pathMask[i + 1] ||
            map.pathMask[i - SOURCE_WIDTH] || map.pathMask[i + SOURCE_WIDTH]) { ok = false; break }
        const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
        if (u * u + v * v > 0.82) { ok = false; break }
      }
      if (!ok) continue
      for (const [a, b] of cells) {
        const i = id(a, b)
        map.tree[i] = 1
        map.unbuildable[i] = 0
      }
      placed++
    }
  }

  // Clear and reserve the western siege yard and its three tower mouths.
  for (const site of [map.siege.nexus, ...map.siege.towers]) {
    clearEllipse(map, site.a, site.b, 2.4, 2.4, { minRow: 1, maxRow: SOURCE_HEIGHT - 2 })
  }
  for (let i = 0; i < total; i++) if (map.trail[i]) map.trailMask[i] = 1

  // Ring capture discs and short connecting paths stay clear of trees,
  // trails and construction.
  for (const ring of map.rings) {
    clearEllipse(map, ring.a, ring.b, 2.8, 2.8, { minRow: 23, maxRow: 40 })
    carveDisc(map, ring.a, ring.b, 2.4, map.unbuildable)
    for (let b = Math.max(1, ring.b - 3); b <= Math.min(SOURCE_HEIGHT - 2, ring.b + 3); b++)
      for (let a = Math.max(1, ring.a - 3); a <= Math.min(SOURCE_WIDTH - 2, ring.a + 3); a++) {
        const i = id(a, b)
        if (Math.hypot(a - ring.a, b - ring.b) <= 2.4 && map.trail[i]) map.trail[i] = 0
      }
  }
  for (const ring of map.rings) protectSegment(map, ring.a, ring.b, SRC_MIDPOINT.a, SRC_MIDPOINT.b, 1.0)
  for (const [a, b] of [[SRC_RINGS[0].a, 31], [SRC_RINGS[1].a, 31]]) {
    protectSegment(map, a, SRC_RINGS[0].b, a, b, 0.8)
  }
  carveDisc(map, SRC_MIDPOINT.a, SRC_MIDPOINT.b, 3.0, map.unbuildable)

  // Reserve trails, structures, keep, entries, supply crates and the western yard.
  for (let i = 0; i < total; i++) if (map.trail[i]) map.unbuildable[i] = 1
  for (const supply of map.supplies) carveDisc(map, supply.a, supply.b, 1.8, map.unbuildable, false)
  map.unbuildable[id(SRC_KEEP.col, SRC_KEEP.row)] = 1
  for (const entry of SRC_ENTRIES) map.unbuildable[id(entry.a, entry.b)] = 1
  for (let b = 0; b < SOURCE_HEIGHT; b++)
    for (let a = 0; a <= 10; a++) map.unbuildable[id(a, b)] = 1
  for (const site of [map.siege.nexus, ...map.siege.towers]) carveDisc(map, site.a, site.b, 2.0, map.unbuildable, false)
  for (const sign of map.signs) {
    const i = id(sign.a, sign.b)
    map.tree[i] = 0
    map.unbuildable[i] = 1
  }

  if (dress) {
    // Seeded stands break sightlines outside the protected glades, clearing,
    // rings, trails and siege yard while keeping the lanes open.
    const open = []
    for (let b = 2; b < SOURCE_HEIGHT - 2; b++) {
      for (let a = 11; a < SOURCE_WIDTH - 2; a++) {
        const i = id(a, b)
        if (map.tree[i] || map.pathMask[i] || map.trail[i] || map.unbuildable[i]) continue
        if (a >= 63 && a <= 91 && b >= 21 && b <= 42) continue
        let glade = false
        for (const gd of map.glades) {
          const u = (a - gd.cx) / (gd.rx + 1), v = (b - gd.cy) / (gd.ry + 1)
          if (u * u + v * v <= 1) { glade = true; break }
        }
        if (!glade) open.push([a, b])
      }
    }
    for (let n = 0; n < 20 && open.length; n++) {
      const [a, b] = open[rng(open.length)]
      const rx = 1.2 + rng(4) * 0.7, ry = 1.0 + rng(3) * 0.6
      plantStand(map, a, b, rx, ry)
    }
    for (let i = 0; i < total; i++) if (map.trail[i]) map.unbuildable[i] = 1
    for (const ring of map.rings) carveDisc(map, ring.a, ring.b, 2.4, map.unbuildable)
    for (const supply of map.supplies) carveDisc(map, supply.a, supply.b, 1.8, map.unbuildable, false)
  }

  const flora = new Array(total).fill(null)
  for (let i = 0; i < total; i++) {
    if (map.tree[i]) continue
    const r = generator(mix(map.seed, 0x666c6f72, i))
    if (r(2)) continue
    flora[i] = {
      a: r(21) - 10, d: r(21) - 10, bloom: r(3) === 0,
      petal: ['#f3d9aa', '#e3ad42', '#ae573d'][r(3)],
      heights: [2 + r(3), 2 + r(3), 2 + r(3)],
    }
  }
  map.flora = flora
  map.trailMask.set(map.trail)
  pruneDisconnected(map)
  return map
}

// Rotate the authored landscape board a quarter turn clockwise so its long
// axis runs north-south beside the Journey map. Every field of the board is
// transformed, including path traces, glade shapes, terrain and flora.
function rotateTile(oldId) {
  const col = oldId % SOURCE_WIDTH, row = Math.floor(oldId / SOURCE_WIDTH)
  return col * GREATWOOD_WIDTH + (SOURCE_HEIGHT - 1 - row)
}
function rotatePoint(a, b) {
  return { a: SOURCE_HEIGHT - 1 - b, b: a }
}
function rotateArray(source) {
  const out = new Array(source.length)
  for (let i = 0; i < source.length; i++) out[rotateTile(i)] = source[i]
  return out
}
function rotateMap(map) {
  const rotate = source => {
    const out = new Map()
    for (const [key, tiles] of Object.entries(source)) out.set(key, tiles.map(rotateTile))
    return Object.fromEntries(out)
  }
  const rings = map.rings.map(ring => ({ ...ring, ...rotatePoint(ring.a, ring.b) }))
  const out = {
    ...map,
    width: GREATWOOD_WIDTH,
    height: GREATWOOD_HEIGHT,
    tree: rotateArray(map.tree),
    trail: rotateArray(map.trail),
    trailMask: rotateArray(map.trailMask),
    unbuildable: rotateArray(map.unbuildable),
    pathMask: rotateArray(map.pathMask),
    terrain: rotateArray(map.terrain),
    elevation: rotateArray(map.elevation),
    flora: rotateArray(map.flora),
    keep: { col: SOURCE_HEIGHT - 1 - map.keep.row, row: map.keep.col },
    entries: map.entries.map(entry => ({ ...entry, ...rotatePoint(entry.a, entry.b) })),
    rings,
    ringList: Object.fromEntries(rings.map(ring => [ring.id, ring])),
    midpoint: rotatePoint(map.midpoint.a, map.midpoint.b),
    clearing: { ...rotatePoint(map.clearing.a, map.clearing.b),
      rx: map.clearing.ry, ry: map.clearing.rx },
    supplies: map.supplies.map(site => ({ ...site, ...rotatePoint(site.a, site.b) })),
    siege: {
      nexus: { ...map.siege.nexus, ...rotatePoint(map.siege.nexus.a, map.siege.nexus.b) },
      towers: map.siege.towers.map(site => ({ ...site, ...rotatePoint(site.a, site.b) })),
    },
    signs: map.signs.map(site => ({ ...site, ...rotatePoint(site.a, site.b) })),
    cover: map.cover.map(site => ({ ...site, ...rotatePoint(site.a, site.b) })),
    glades: map.gladeList ?? map.glades.map(glade => {
      const p = rotatePoint(glade.cx, glade.cy)
      return { ...glade, cx: p.a, cy: p.b, rx: glade.ry, ry: glade.rx }
    }),
    paths: rotate(map.paths),
    pathTiles: rotate(map.pathTiles),
    connections: {
      east: rotatePoint(77, 0),
      west: rotatePoint(88, SOURCE_HEIGHT - 1),
    },
  }
  delete out.gladeList
  // Keep the opened connectors clear of construction and trees.
  for (const key of Object.keys(out.pathTiles)) {
    for (const tile of out.pathTiles[key]) {
      if (out.trail[tile]) out.unbuildable[tile] = 1
    }
  }
  return out
}

// Derived discovery and preview masks are cached once per generated board.
function finalizeSinew(map) {
  const total = map.tree.length
  const width = map.width
  const bytes = new Uint8Array(total)
  const add = i => { if (i >= 0 && i < total) bytes[i] = 1 }
  const ellipse = (cx, cy, rx, ry) => {
    for (let b = Math.max(1, Math.floor(cy - ry)); b <= Math.min(GREATWOOD_HEIGHT - 2, Math.ceil(cy + ry)); b++) {
      for (let a = Math.max(1, Math.floor(cx - rx)); a <= Math.min(width - 2, Math.ceil(cx + rx)); a++) {
        const u = (a - cx) / rx, v = (b - cy) / ry
        if (u * u + v * v <= 1) add(id(a, b, width))
      }
    }
  }
  ellipse(GREATWOOD_CLEARING.a, GREATWOOD_CLEARING.b, GREATWOOD_CLEARING.rx, GREATWOOD_CLEARING.ry)
  ellipse(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row, 9.5, 8.5)
  // Full central road from the midpoint to the keep with buildable shoulders.
  const tail = [...(map.pathTiles.centre ?? []), ...(map.pathTiles.shared ?? [])]
  for (const tile of tail) {
    const a = tile % width, b = Math.floor(tile / width)
    for (let db = -2; db <= 2; db++) for (let da = -2; da <= 2; da++) {
      if (da * da + db * db > 5) continue
      const na = a + da, nb = b + db
      if (na < 1 || na >= width - 1 || nb < 1 || nb >= GREATWOOD_HEIGHT - 1) continue
      add(id(na, nb, width))
    }
  }
  map.openingExplored = greatwoodMaskFromBytes(bytes)
  map.openingExploredBytes = bytes
  // The reveal sweeps the northern muster yards, their first glades and the
  // foundation yard without uncovering the supply crates.
  const reveal = new Uint8Array(total)
  for (let b = 1; b <= 40; b++)
    for (let a = 1; a < width - 1; a++) reveal[id(a, b, width)] = 1
  map.revealExplored = greatwoodMaskFromBytes(reveal)
  map.revealExploredBytes = reveal
}

function greatwoodOpeningMask(seed) {
  const map = greatwoodMap(seed)
  return map.openingExplored ?? blankGreatwoodMask()
}

function greatwoodRevealMask(seed) {
  const map = greatwoodMap(seed)
  return map.revealExplored ?? blankGreatwoodMask()
}

const cache = new Map()
const MAX_CACHE = 64

// Generate (or reuse) the one continuous Greatwood board for a seed and
// generator version. Dressed layouts fall back deterministically to the
// validated skeleton if a seeded variation ever breaks a required clearance.
export function greatwoodMap(seed) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const key = cleanSeed + '|' + GREATWOOD_VERSION
  const hit = cache.get(key)
  if (hit) return hit
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value)
  let source = buildMap(cleanSeed, GREATWOOD_VERSION, true)
  if (!validateMap(source)) source = buildMap(cleanSeed, GREATWOOD_VERSION, false)
  if (!validateMap(source)) source = buildMap(0, GREATWOOD_VERSION, false)
  const map = rotateMap(source)
  finalizeSinew(map)
  cache.set(key, map)
  return map
}

function validateRotatedMap(map) {
  if (!map || map.width !== GREATWOOD_WIDTH || map.height !== GREATWOOD_HEIGHT ||
      !map.tree || map.tree.length !== GREATWOOD_WIDTH * GREATWOOD_HEIGHT) return false
  const width = GREATWOOD_WIDTH, height = GREATWOOD_HEIGHT
  const localId = (a, b) => b * width + a
  const keep = localId(GREATWOOD_KEEP.col, GREATWOOD_KEEP.row)
  if (!raiderOpen(map, keep) || !map.pathMask[keep]) return false
  const raider = connected(map, keep, i => raiderOpen(map, i))
  for (const entry of GREATWOOD_ENTRIES) {
    const i = localId(entry.a, entry.b)
    if (!raiderOpen(map, i) || !raider[i]) return false
  }
  const walker = connected(map, keep, i => map.tree[i] === 0)
  const mid = localId(GREATWOOD_MIDPOINT.a, GREATWOOD_MIDPOINT.b)
  if (!raiderOpen(map, mid) || !raider[mid] || !walker[mid]) return false
  for (const ring of map.rings) {
    const c = localId(ring.a, ring.b)
    if (map.tree[c] || map.trail[c] || !raider[c] || !walker[c]) return false
    for (let b = Math.max(1, ring.b - 3); b <= Math.min(height - 2, ring.b + 3); b++)
      for (let a = Math.max(1, ring.a - 3); a <= Math.min(width - 2, ring.a + 3); a++)
        if (Math.hypot(a - ring.a, b - ring.b) <= 2.4 &&
            (map.tree[localId(a, b)] || !map.unbuildable[localId(a, b)])) return false
  }
  if (!Array.isArray(map.supplies) || map.supplies.length !== 2) return false
  for (const supply of map.supplies) {
    const i = localId(supply.a, supply.b)
    if (map.tree[i] || !map.trail[i] || !map.unbuildable[i] || !walker[i] || raider[i]) return false
  }
  if (!map.siege || !map.siege.nexus || !Array.isArray(map.siege.towers) || map.siege.towers.length !== 3)
    return false
  for (const site of [map.siege.nexus, ...map.siege.towers]) {
    const i = localId(site.a, site.b)
    if (map.tree[i] || map.pathMask[i] || !map.unbuildable[i] || !walker[i]) return false
  }
  let trailCount = 0
  for (let i = 0; i < map.trail.length; i++) {
    if (!map.trail[i]) continue
    trailCount++
    if (map.tree[i] || map.pathMask[i] || !map.unbuildable[i] || !walker[i]) return false
  }
  if (trailCount < 80) return false
  for (let i = 0; i < map.tree.length; i++) if (!map.tree[i] && !walker[i]) return false
  const north = localId(GREATWOOD_ENTRIES[0].a, GREATWOOD_ENTRIES[0].b)
  const south = localId(GREATWOOD_ENTRIES[2].a, GREATWOOD_ENTRIES[2].b)
  const onlyNorth = (() => {
    const seen = new Uint8Array(width * height)
    const queue = [north]
    seen[north] = 1
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head], a = i % width, b = Math.floor(i / width)
      for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const na = a + da, nb = b + db
        if (na < 0 || na >= width || nb < 0 || nb >= height) continue
        const n = localId(na, nb)
        if (seen[n] || !raiderOpen(map, n)) continue
        if (nb >= 124) continue
        seen[n] = 1
        queue.push(n)
      }
    }
    return seen
  })()
  if (onlyNorth[south]) return false
  for (let b = 0; b <= 120; b++) {
    for (const a of [19, 20, 40, 41]) {
      const i = localId(a, b)
      if (raiderOpen(map, i) && !map.pathMask[i]) return false
    }
  }
  return true
}

export function validateGreatwoodMap(map) {
  return validateRotatedMap(map)
}

export const GREATWOOD_TILES = GREATWOOD_WIDTH * GREATWOOD_HEIGHT
export const GREATWOOD_MASK_CHARS = Math.ceil(GREATWOOD_TILES / 4)
export const blankGreatwoodMask = () => '0'.repeat(GREATWOOD_MASK_CHARS)
export function greatwoodMaskBit(mask, tile) {
  if (typeof mask !== 'string' || mask.length !== GREATWOOD_MASK_CHARS) return false
  if (!Number.isInteger(tile) || tile < 0 || tile >= GREATWOOD_TILES) return false
  return (parseInt(mask[tile >> 2], 16) >> (tile & 3) & 1) === 1
}
export function setGreatwoodMaskBits(mask, tiles) {
  const bits = typeof mask === 'string' && mask.length === GREATWOOD_MASK_CHARS
    ? mask : blankGreatwoodMask()
  const chars = bits.split('')
  let changed = false
  for (const tile of tiles) {
    if (!Number.isInteger(tile) || tile < 0 || tile >= GREATWOOD_TILES) continue
    const index = tile >> 2
    const bit = 1 << (tile & 3)
    const digit = parseInt(chars[index], 16)
    if (digit & bit) continue
    chars[index] = (digit | bit).toString(16)
    changed = true
  }
  return changed ? chars.join('') : bits
}
export function greatwoodMaskFromBytes(bytes) {
  const chars = new Array(GREATWOOD_MASK_CHARS).fill('0')
  for (let tile = 0; tile < GREATWOOD_TILES; tile++) {
    if (!bytes[tile]) continue
    const index = tile >> 2
    const digit = parseInt(chars[index], 16) | 1 << (tile & 3)
    chars[index] = digit.toString(16)
  }
  return chars.join('')
}

export { greatwoodOpeningMask, greatwoodRevealMask }
