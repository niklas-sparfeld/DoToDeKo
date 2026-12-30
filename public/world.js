import { compactForest, rebalancedForest, FOREST_WIDTH, FOREST_HEIGHT, forestColumn, forestRow } from './forest-layout.js'
import { yardHeight } from './cover-shapes.js'
export { yardCover, yardHeight } from './cover-shapes.js'
import { fixtureAt } from './light-models.js'
import { isTrenchworks } from './world-policy.js'
import { createTrenchworksMap } from './trenchworks-map.js'
import {
  ROOK_CENTER, ROOK_FLAGS, ROOK_TREES, ROOK_CENTER_RESERVE, ROOK_FLAG_RESERVE, isRookRoad,
} from './rook-map.js'
import {
  GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ID,
  GREATWOOD_KEEP, GREATWOOD_ENTRIES, GREATWOOD_RINGS, GREATWOOD_CONNECTIONS,
  isGreatwood, greatwoodMap as generateGreatwoodMap, validateGreatwoodMap,
} from './greatwood-map.js'
import {
  THREE_WATCHES_ID, THREE_WATCHES_VERSION, THREE_WATCHES_ENTRIES, THREE_WATCHES_CONNECTIONS,
  isThreeWatches, THREE_WATCHES_KEEP, THREE_WATCHES_ROADS, THREE_WATCHES_WIDTH, THREE_WATCHES_HEIGHT,
  cachedThreeWatchesMap as generateThreeWatchesMap,
} from './three-watches-map.js'
import {
  FORKED_PATH_ID, FORKED_PATH_VERSION, FORKED_PATH_ENTRIES, FORKED_PATH_CONNECTIONS,
  FORKED_PATH_KEEP, FORKED_PATH_ROADS, FORKED_PATH_WIDTH, FORKED_PATH_HEIGHT,
  isForkedPath, cachedForkedPathMap as generateForkedPathMap,
} from './forked-path-map.js'
import {
  IRONWOOD_ID, IRONWOOD_VERSION, IRONWOOD_ENTRIES, IRONWOOD_CONNECTIONS,
  IRONWOOD_KEEP, IRONWOOD_ROADS, IRONWOOD_WIDTH, IRONWOOD_HEIGHT,
  isIronwood, cachedIronwoodMap as generateIronwoodMap,
} from './ironwood-map.js'
import {
  GATHERING_STORM_ID, GATHERING_STORM_VERSION, GATHERING_STORM_ENTRIES, GATHERING_STORM_CONNECTIONS,
  GATHERING_STORM_KEEP, GATHERING_STORM_ROADS, GATHERING_STORM_WIDTH, GATHERING_STORM_HEIGHT,
  GATHERING_STORM_STRIP, deploymentSlot, formationPosition,
  isGatheringStorm, cachedGatheringStormMap as generateGatheringStormMap,
} from './gathering-storm-map.js'

export const W = 31,
  H = 21,
  WOODS = 10,
  FIELD_H = H + 2 * WOODS,
  START = 10 * W,
  END = START + W - 1
export {
  GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_VERSION, GREATWOOD_ID,
  GREATWOOD_KEEP, GREATWOOD_ENTRIES, GREATWOOD_RINGS, GREATWOOD_CONNECTIONS, isGreatwood, validateGreatwoodMap,
  THREE_WATCHES_ID, THREE_WATCHES_VERSION, THREE_WATCHES_ENTRIES, THREE_WATCHES_KEEP,
  THREE_WATCHES_ROADS, THREE_WATCHES_CONNECTIONS, isThreeWatches, THREE_WATCHES_WIDTH, THREE_WATCHES_HEIGHT,
  FORKED_PATH_ID, FORKED_PATH_VERSION, FORKED_PATH_ENTRIES, FORKED_PATH_KEEP,
  FORKED_PATH_ROADS, FORKED_PATH_CONNECTIONS, isForkedPath, FORKED_PATH_WIDTH, FORKED_PATH_HEIGHT,
  IRONWOOD_ID, IRONWOOD_VERSION, IRONWOOD_ENTRIES, IRONWOOD_KEEP,
  IRONWOOD_ROADS, IRONWOOD_CONNECTIONS, isIronwood, IRONWOOD_WIDTH, IRONWOOD_HEIGHT,
  GATHERING_STORM_ID, GATHERING_STORM_VERSION, GATHERING_STORM_ENTRIES, GATHERING_STORM_KEEP,
  GATHERING_STORM_ROADS, GATHERING_STORM_CONNECTIONS, isGatheringStorm,
  GATHERING_STORM_WIDTH, GATHERING_STORM_HEIGHT, GATHERING_STORM_STRIP,
  deploymentSlot, formationPosition,
}
export const isWatchBranch = g => isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
export const watchBranchState = g => isThreeWatches(g) ? g?.threeWatches
  : isForkedPath(g) ? g?.forkedPath : isIronwood(g) ? g?.ironwood
    : isGatheringStorm(g) ? g?.gatheringStorm : null
export const isForestBoard = g => isGreatwood(g) || isWatchBranch(g)
export const isForestMap = map => map?.branch === GREATWOOD_ID ||
  map?.branch === THREE_WATCHES_ID || map?.branch === FORKED_PATH_ID ||
  map?.branch === IRONWOOD_ID || map?.branch === GATHERING_STORM_ID
export const boardHeight = g => isForestBoard(g) ? forestHeight(g.width) : H
export const MAUL_WIDTH = W * 2 + 1
export const maulOffset = side => side * (W + 1)
export const maulBarracks = (g, side = g.maulBoard.side) => 7 * g.width + maulOffset(side) + W - 1
export const boardTiles = g => (g?.width ?? W) * boardHeight(g)
export const greatwoodMap = seed => generateGreatwoodMap(seed)
export const threeWatchesMap = seed => generateThreeWatchesMap(seed)
export const forkedPathMap = seed => generateForkedPathMap(seed)
export const ironwoodMap = seed => generateIronwoodMap(seed)
export const gatheringStormMap = seed => generateGatheringStormMap(seed)

// Width-only movement helpers must distinguish wrapped Journey rows, legacy
// side-by-side forests (stride remainder 1/2), and northbound boards (3/4).
export const northWidth = (old, count, compact = false, legacyPrevious = false) =>
  old.width + (compact ? (legacyPrevious ? 7 : 4 + count) : 2 + count)
export const forestWidth = g => rebalancedForest(g) ? FOREST_WIDTH : GREATWOOD_WIDTH
export const forestDepth = g => rebalancedForest(g) ? FOREST_HEIGHT : GREATWOOD_HEIGHT
function forestHeight(width) {
  if (width === FOREST_WIDTH) return FOREST_HEIGHT
  const stride = width % W
  if (stride === 5 || stride === 6) return (stride - 4) * FOREST_HEIGHT + FIELD_H
  if (stride === 7) return FOREST_HEIGHT + GREATWOOD_HEIGHT + FIELD_H
  const count = stride - 2
  return count === 1 || count === 2 ? count * GREATWOOD_HEIGHT + FIELD_H : GREATWOOD_HEIGHT
}
export const forestX = g => g?.continuation?.version === 2 ? g.continuation.left : 0
export const isForestWidth = width =>
  width === GREATWOOD_WIDTH || (Number.isInteger(width) && width > 0 && width % W !== 0)
export const isContinuation = g => !!g?.continuation
export const activeForestTile = (g, i) => {
  if (!isForestBoard(g)) return false
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) return false
  const continuation = g.continuation
  if (!continuation) return true
  return greatwoodLocal(g, i) >= 0
}
export const greatwoodLocal = (g, i) => {
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) return -1
  if (!g?.continuation) return i
  const col = i % g.width - forestX(g), row = Math.floor(i / g.width)
  if (col < 0 || col >= forestWidth(g) || row >= forestDepth(g)) return -1
  return row * forestWidth(g) + col
}
export const greatwoodGlobal = (g, local) => {
  if (!Number.isInteger(local) || local < 0 || local >= forestWidth(g) * forestDepth(g)) return -1
  if (!g?.continuation) return local
  const col = local % forestWidth(g), row = Math.floor(local / forestWidth(g))
  return row * g.width + col + forestX(g)
}
const continuationCache = new WeakMap()
function copyForest(map, source, offset, top = 0) {
  const width = map.width
  const total = width * map.height
  for (let b = 0; b < source.height; b++) {
    for (let a = 0; a < source.width; a++) {
      const src = b * source.width + a
      const dst = (b + top) * width + offset + a
      if (dst < 0 || dst >= total) continue
      map.tree[dst] = source.tree?.[src] ? 1 : 0
      map.trail[dst] = source.trail?.[src] ? 1 : 0
      map.trailMask[dst] = source.trailMask?.[src] ? 1 : 0
      map.unbuildable[dst] = source.unbuildable?.[src] ? 1 : 0
      map.pathMask[dst] = source.pathMask?.[src] ? 1 : 0
      map.gladeMask[dst] = source.gladeMask?.[src] ? 1 : 0
      map.terrain[dst] = source.terrain?.[src] ?? null
      map.elevation[dst] = source.elevation?.[src] ?? 0
      map.flora[dst] = source.flora?.[src] ?? null
    }
  }
}
// Version 1 saves retain the original folded road.
export const roadRise = FIELD_H + 2
export const roadWidth = old => old.width - (old.fold ?? 0)
export function roadPoint(old, a, b) {
  if (!old.fold) return [a, b]
  return a < old.fold - .5 ? [old.fold - 1 - a, b - roadRise] : [a - old.fold, b]
}
function buildContinuationMap(g) {
  const continuation = g.continuation
  const north = continuation.version === 2
  const offset = forestX(g)
  const left = north ? 0 : continuation.left
  const totalWidth = g.width
  const total = boardTiles(g)
  const translate = site => ({ ...site, a: site.a + offset })
  const map = {
    branch: g.branch,
    version: g.branchVersion,
    width: totalWidth,
    height: boardHeight(g),
    area: 'forest',
    depth: 1,
    seed: g.seed,
    tree: new Uint8Array(total).fill(1),
    trail: new Uint8Array(total),
    trailMask: new Uint8Array(total),
    unbuildable: new Uint8Array(total).fill(1),
    pathMask: new Uint8Array(total),
    gladeMask: new Uint8Array(total),
    terrain: new Array(total).fill(null),
    elevation: new Uint8Array(total),
    flora: new Array(total).fill(null),
    lane: null,
    lanePath: null,
    cover: [],
    glades: [],
    rings: [],
    ringList: {},
    supplies: [],
    siege: null,
    signs: [],
    paths: {},
    pathTiles: {},
    oldMask: new Uint8Array(total),
  }
  const active = forestMapFor(g)
  copyForest(map, active, offset)
  if (rebalancedForest(g)) map.activeForest = { left: offset, width: active.width, height: active.height }
  Object.assign(map, {
    branch: active.branch,
    version: active.version,
    seed: active.seed,
    keep: active.keep ? { ...active.keep, col: active.keep.col + offset } : null,
    entries: (active.entries ?? []).map(translate),
    rings: (active.rings ?? []).map(translate),
    ringList: Object.fromEntries((active.rings ?? []).map(ring => [ring.id, translate(ring)])),
    midpoint: active.midpoint ? translate(active.midpoint) : null,
    clearing: active.clearing ? translate(active.clearing) : null,
    supplies: (active.supplies ?? []).map(translate),
    siege: active.siege ? {
      nexus: translate(active.siege.nexus),
      towers: active.siege.towers.map(translate),
    } : null,
    signs: (active.signs ?? []).map(translate),
    cover: (active.cover ?? []).map(translate),
    glades: (active.glades ?? []).map(glade => ({ ...glade, cx: glade.cx + offset })),
    connections: north ? {
      south: { a: offset + active.keep.col, b: active.height - 1 }, north: { a: offset + active.keep.col, b: 0 },
    } : active.connections ? {
      east: { ...active.connections.east }, west: { ...active.connections.west },
    } : null,
  })
  const rotatePaths = source => Object.fromEntries(Object.entries(source ?? {}).map(([key, tiles]) =>
    [key, (tiles ?? []).map(tile => greatwoodGlobal(g, tile))]))
  map.paths = rotatePaths(active.paths)
  map.pathTiles = rotatePaths(active.pathTiles)
  // Completed earlier forests remain visible and walkable beside the active one.
  for (const forest of continuation.forests ?? []) {
    const offset = forest.left
    if (!Number.isInteger(offset) || offset < 0) continue
    const source = forest.branch === THREE_WATCHES_ID
      ? generateThreeWatchesMap(forest.seed)
      : forest.branch === FORKED_PATH_ID ? generateForkedPathMap(forest.seed)
        : forest.branch === IRONWOOD_ID ? generateIronwoodMap(forest.seed)
          : forest.branch === GATHERING_STORM_ID ? generateGatheringStormMap(forest.seed)
            : generateGreatwoodMap(forest.seed)
    const layout = compactLayout(source, forest)
    copyForest(map, layout, offset, forest.top)
    for (let b = 0; b < layout.height; b++)
      for (let a = 0; a < layout.width; a++)
        map.oldMask[((forest.top ?? 0) + b) * totalWidth + offset + a] = 1
  }

  const old = continuation.old
  const yOffset = continuation.yOffset
  const oldWidth = old.width
  const blocks = Array.isArray(old.blocks) ? old.blocks : null
  const oldView = { ...old, mode: 'journey', area: 'forest', width: oldWidth }
  for (let colOld = 0; colOld < oldWidth; colOld++) {
    const block = Math.floor(colOld / W)
    const depth = blocks?.length ? blocks[block] ?? old.frontier - block : old.frontier - block
    const area = areaAt(depth, oldView)
    const sector = sectorMap(old.seed ?? 0, area, depth, old.savedLanes?.[depth], old.routeVersion)
    const localCol = colOld % W
    const [a, rise] = roadPoint(old, colOld, 0)
    for (let b = -WOODS; b < H + WOODS; b++) {
      const gy = b + yOffset + rise
      if (gy < 0 || gy >= map.height) continue
      const gx = left + a
      if (gx < 0 || gx >= totalWidth) continue
      const dst = gy * totalWidth + gx
      let tree = 1, valid = false
      if (b >= 0 && b < H) {
        tree = sector.tree[b * W + localCol] ? 1 : 0
        valid = true
      } else if (sector.explore) {
        const idx = (b < 0 ? b + FIELD_H - H : b - H) * W + localCol
        tree = sector.explore.tree[idx] ? 1 : 0
        valid = true
      }
      map.tree[dst] = tree
      map.oldMask[dst] = valid ? 1 : 0
      map.unbuildable[dst] = 1
    }
  }
  if (north) {
    // Join the existing middle lane at its ends. Only defenders can use
    // these short links, so the raider graph stays inside its own forest.
    const gate = map.keep.col
    map.camp = { a: gate - 5, b: yOffset, width: 2 * W, north: true }
    // Fill the ten rows between the forest and Camp with wooded banks.
    for (let b = yOffset - WOODS; b < yOffset; b++) {
      const radius = 30 - Math.floor((b - yOffset + WOODS) * 1.4)
      map.oldMask.fill(1, b * totalWidth + gate - radius, b * totalWidth + gate + radius + 1)
    }
    function link(from, to) {
      for (let b = from; b <= to; b++) for (let a = gate - 1; a <= gate + 1; a++) {
        const i = b * totalWidth + a
        if (map.tree[i] || b >= active.height) map.trail[i] = 1
        map.tree[i] = 0
        map.pathMask[i] = map.unbuildable[i] = 1
        if (b >= active.height) map.oldMask[i] = 1
      }
    }
    if (continuation.forests.length) link(active.height - 5, active.height + 3)
    link(yOffset - WOODS - 5, yOffset + 11)
  } else if (old.fold) {
    map.camp = { a: left, b: yOffset, width: 2 * W }
    const mid = yOffset + 10
    // Keep the north trail inside the Camp boundary. Leave a broad,
    // straight approach from the muster point to the western gate.
    function road(a, b) {
      const i = b * totalWidth + left + a
      map.oldMask[i] = map.pathMask[i] = 1
      map.tree[i] = 0
    }
    for (let b = mid - roadRise; b <= mid; b++)
      for (let a = 0; a <= 2; a++) road(a, b)
    for (let a = 0; a <= 6; a++)
      for (let b = mid - 1; b <= mid + 1; b++) road(a, b)
  }
  return map
}
function continuationLayout(g) {
  if (!g?.continuation) return null
  const continuation = g.continuation
  // Layout metadata is replaced as a unit on expansion. Avoid serializing
  // every saved lane for each tile visited by pathfinding and rendering.
  let cache = continuationCache.get(g)
  if (!cache || cache.continuation !== continuation || cache.generation !== worldGeneration ||
      cache.seed !== g.seed || cache.branch !== g.branch) {
    const map = buildContinuationMap(g)
    if (isGreatwood(g)) prepareGreatwoodTerrain(map)
    const mask = new Uint8Array(map.width * map.height)
    for (let i = 0; i < mask.length; i++) {
      const col = i % map.width, row = Math.floor(i / map.width)
      if ((row < forestDepth(g) && col >= forestX(g) && col < forestX(g) + forestWidth(g)) || map.oldMask[i]) mask[i] = 1
    }
    cache = { continuation, generation: worldGeneration, seed: g.seed, branch: g.branch, map, mask }
    continuationCache.set(g, cache)
  }
  return cache
}
export const continuationFor = g => continuationLayout(g)

// Special tile definitions are registered from the catalog before any map is queried.
let terrainDefs = []
const sectorMaps = new Map()
const gameMaps = new WeakMap()
let worldGeneration = 0
const MAX_CACHED_SECTORS = 512
const areaCodes = { forest: 1, ruins: 2, ravine: 3, camp: 4, range: 5 }

export function configureWorld(defs = []) {
  terrainDefs = Array.isArray(defs) ? defs : []
  sectorMaps.clear()
  worldGeneration++
}
export const worldRevision = () => worldGeneration

// Small deterministic 32-bit mix used for seeds and independent visual choices.
export function hashSeed(...values) {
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

// Return an integer generator r(n) in [0, n) plus the underlying float generator.
export function seededRandom(seed) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const r = (n) => Math.floor(next() * n)
  r.next = next
  return r
}

export function randomSeed() {
  const crypto = globalThis.crypto
  if (crypto?.getRandomValues) {
    const value = new Uint32Array(1)
    crypto.getRandomValues(value)
    return value[0]
  }
  return (Math.random() * 0x100000000) >>> 0
}

export function sectorSeed(seed, area, depth = 1) {
  return hashSeed(seed >>> 0, areaCodes[area] ?? 0, Math.max(1, depth | 0))
}

function growGroves(tree, r, minY, maxY, count, minRadius, maxRadius) {
  const span = W - 4
  for (let g = 0; g < count; g++) {
    const slot = (g + 0.1 + r(80) / 100) / count
    const cx = 2 + Math.min(span - 1, Math.floor(slot * span))
    const cy = minY + r(maxY - minY + 1)
    const radius = minRadius + r(maxRadius - minRadius + 1)
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.abs(dx) + Math.abs(dy) > radius) continue
        if ((dx || dy) && r(8) === 0) continue
        const xx = cx + dx,
          yy = cy + dy
        if (xx < 0 || xx >= W || yy < minY || yy > maxY) continue
        tree[yy * W + xx] = 1
      }
  }
}

const lattice = (seed, x, y) => hashSeed(seed, x, y) / 4294967296
function valueNoise(seed, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const xf = x - xi, yf = y - yi
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf)
  const a = lattice(seed, xi, yi), b = lattice(seed, xi + 1, yi)
  const c = lattice(seed, xi, yi + 1), d = lattice(seed, xi + 1, yi + 1)
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v
}
function forestNoise(seed, x, y) {
  let sum = 0, amp = 0.55, norm = 0, frequency = 1
  for (let octave = 0; octave < 3; octave++) {
    sum += valueNoise(seed + octave * 97, x * frequency, y * frequency) * amp
    norm += amp
    amp *= 0.5
    frequency *= 2.1
  }
  return sum / norm
}
function openConnected(tree, openCount) {
  const seen = new Uint8Array(W * H)
  const queue = [START]
  seen[START] = 1
  let count = 0
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], col = i % W, row = Math.floor(i / W)
    count++
    if (col > 0 && !seen[i - 1] && !tree[i - 1]) {
      seen[i - 1] = 1
      queue.push(i - 1)
    }
    if (col < W - 1 && !seen[i + 1] && !tree[i + 1]) {
      seen[i + 1] = 1
      queue.push(i + 1)
    }
    if (row > 0 && !seen[i - W] && !tree[i - W]) {
      seen[i - W] = 1
      queue.push(i - W)
    }
    if (row < H - 1 && !seen[i + W] && !tree[i + W]) {
      seen[i + W] = 1
      queue.push(i + W)
    }
  }
  return count === openCount
}

function carveForestBypass(forced, seed, top, bottom, edge, side) {
  const span = bottom - top
  let previous = edge
  for (let col = 1; col < W - 1; col++) {
    let row = edge
    if (col > 1 && col < W - 2) {
      const envelope = Math.sin((Math.PI * (col - 1)) / (W - 3))
      const wave = forestNoise(seed + side * 211 + 777, col / 4.5, 0.5)
      const depth = Math.max(0, Math.min(1, (wave - 0.22) * 1.7)) * envelope
      row = edge + side * Math.floor(span * depth)
      row = Math.max(top, Math.min(bottom, row))
    }
    for (let r = Math.min(previous, row); r <= Math.max(previous, row); r++)
      forced[r * W + col] = 1
    previous = row
  }
}

function forceTreeEdges(tree) {
  for (let col = 0; col < W; col++) {
    tree[col] = 1
    tree[(H - 1) * W + col] = 1
  }
  for (let row = 1; row < H - 1; row++) {
    tree[row * W] = 1
    tree[row * W + W - 1] = 1
  }
  tree[START] = 0
  tree[END] = 0
}

// Keep the original seeded clearings and special tiles stable for old saves.
function openTrailCell(tree, trailMask, row, col) {
  if (row < 1 || row >= H - 1 || col < 1 || col >= W - 1) return
  const i = row * W + col
  tree[i] = 0
  trailMask[i] = 1
}

function carveForestClearing(tree, r, side, trailMask) {
  const south = side === 'S'
  const edgeRow = south ? 16 : 4
  const farRow = south ? 18 : 2
  // Start from an existing clearing on the forest bypass so the trailhead is
  // reachable without cutting the main lane.
  let startCol = 20, startRow = edgeRow, found = false
  const rows = south ? [16, 15, 14, 13, 12, 11] : [4, 5, 6, 7, 8, 9]
  for (const row of rows) {
    for (let col = 24; col >= 8; col--) {
      if (tree[row * W + col]) continue
      startCol = col
      startRow = row
      found = true
      break
    }
    if (found) break
  }
  if (!found) {
    // Fall back to the lane-adjacent clearing guaranteed by the bypass carve.
    for (let col = 24; col >= 8; col--)
      if (!tree[(south ? 16 : 4) * W + col]) { startCol = col; startRow = edgeRow; found = true; break }
  }
  const span = Math.max(2, Math.min(6, startCol - 4))
  const targetCol = 2 + r(span)
  // The glade stays one row clear of the map edge so the rim remains wooded.
  for (let row = startRow; !south ? row >= edgeRow : row <= edgeRow; row += south ? 1 : -1)
    openTrailCell(tree, trailMask, row, startCol)
  let prevRow = edgeRow
  const phase = south ? 2.1 : 0.7
  const minRow = south ? 16 : 1
  const maxRow = south ? 19 : 4
  const total = Math.max(1, startCol - targetCol)
  for (let col = startCol - 1; col >= targetCol; col--) {
    const t = (startCol - col) / total
    const raw = edgeRow + (farRow - edgeRow) * t + Math.sin(t * Math.PI * 2.5 + phase) * 0.85
    const row = Math.max(minRow, Math.min(maxRow, Math.round(raw)))
    openTrailCell(tree, trailMask, prevRow, col)
    const step = row >= prevRow ? 1 : -1
    for (let at = prevRow; ; at += step) {
      openTrailCell(tree, trailMask, at, col)
      if (at === row) break
    }
    prevRow = row
  }
  const step = farRow >= prevRow ? 1 : -1
  for (let row = prevRow; ; row += step) {
    openTrailCell(tree, trailMask, row, targetCol)
    if (row === farRow) break
  }
  // A small hidden glade at the end of each trail.
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (dr && dc) continue
      openTrailCell(tree, trailMask, farRow + dr, targetCol + dc)
    }
}

const FOREST_TREE_TARGET = 340
function growForest(map, r, seed, explore) {
  const tree = map.tree
  // Reserve the rim during maze generation. Open clearings after placing specials.
  forceTreeEdges(tree)
  // Keep a straight lane plus two winding bypasses open through the woods so
  // players can always reroute raiders around a tower placed on the lane.
  const forced = new Uint8Array(W * H)
  forced[START] = forced[END] = 1
  const laneRow = Math.floor(START / W)
  for (let col = 1; col < W - 1; col++) forced[laneRow * W + col] = 1
  carveForestBypass(forced, seed, 4, 9, 9, -1)
  carveForestBypass(forced, seed, 11, 16, 11, 1)
  let count = 0
  for (let i = 0; i < W * H; i++) count += tree[i]
  let open = W * H - count
  const cells = []
  for (let row = 1; row < H - 1; row++) {
    if (row === laneRow) continue
    for (let col = 1; col < W - 1; col++) {
      const i = row * W + col
      if (forced[i]) continue
      const score = forestNoise(seed, col / 5, row / 5) + r.next() * 0.12
      cells.push({ i, score })
    }
  }
  cells.sort((a, b) => b.score - a.score)
  for (const { i } of cells) {
    if (count >= FOREST_TREE_TARGET) break
    tree[i] = 1
    if (openConnected(tree, open - 1)) {
      count++
      open--
    } else tree[i] = 0
  }
  if (!explore) return
  const trailMask = new Uint8Array(W * H)
  for (const side of ['N', 'S']) carveForestClearing(tree, r, side, trailMask)
  count = 0
  for (let i = 0; i < W * H; i++) count += tree[i]
  open = W * H - count
  // Restore forest density after cutting the narrow paths, keeping every
  // clearing connected to the keep.
  const refill = []
  for (let row = 1; row < H - 1; row++) {
    if (row === laneRow) continue
    for (let col = 1; col < W - 1; col++) {
      const i = row * W + col
      if (tree[i] || forced[i] || trailMask[i]) continue
      const score = forestNoise(seed, col / 5, row / 5) + r.next() * 0.12
      refill.push({ i, score })
    }
  }
  refill.sort((a, b) => b.score - a.score)
  for (const { i } of refill) {
    if (count >= FOREST_TREE_TARGET) break
    tree[i] = 1
    if (openConnected(tree, open - 1)) {
      count++
      open--
    } else tree[i] = 0
  }
  map.explore = { tree: new Uint8Array(2 * WOODS * W).fill(1), sites: [] }
}

// Central ground connected to the keep. Used to keep ruin and ravine
// trailheads off clearings that only open into a sealed grove.
function connectedToKeep(map) {
  const seen = new Uint8Array(W * H)
  const queue = [END]
  seen[END] = 1
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], col = x(i), row = Math.floor(i / W)
    for (const [next, ok] of [
      [i - 1, col > 0], [i + 1, col < W - 1],
      [i - W, row > 0], [i + W, row < H - 1],
    ])
      if (ok && !map.tree[next] && !seen[next]) {
        seen[next] = 1
        queue.push(next)
      }
  }
  return seen
}

// A single entrance per side keeps the expedition paths from bypassing the
// defenses. Start at an existing reachable break in the original treeline.
function growTrails(map) {
  const reachable = map.area === 'forest' ? null : connectedToKeep(map)
  for (const side of ['N', 'S']) {
    const north = side === 'N'
    const r = seededRandom(hashSeed(map.seed, 0x77696c64, north ? 1 : 2))
    const row = d => north ? -d : H - 1 + d
    const entrances = []
    for (let a = 1; a < W - 1; a++) {
      const i = cell(a, row(0))
      if (!map.tree[i] && (!reachable || reachable[i])) entrances.push(a)
    }
    if (!entrances.length) {
      // A solid rim can occur when even the second row is closed.
      for (let d = 1; d <= 10 && !entrances.length; d++)
        for (let a = 1; a < W - 1; a++) {
          const i = cell(a, row(-d))
          if (!map.tree[i] && (!reachable || reachable[i])) {
            for (let k = 0; k < d; k++) map.tree[cell(a, row(-k))] = 0
            entrances.push(a)
            break
          }
        }
    }
    const preferred = 17 + r(7)
    const start = entrances.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))[0]
    const open = (a, d) => {
      if (d === 1 && a !== start) return
      if (a > 0 && a < W - 1 && d > 0 && d < WOODS)
        map.explore.tree[fieldCell(a, row(d)) - W * H] = 0
    }
    const target = start > 13 ? 3 + r(6) : W - 4 - r(6)
    const step = Math.sign(target - start)
    let d = 1
    for (let a = start; ; a += step) {
      open(a, d)
      const t = (a - start) / (target - start)
      const bend = Math.round(3 + 5 * t + Math.sin(t * Math.PI * 4) * 1.3)
      while (d !== bend) {
        d += Math.sign(bend - d)
        open(a, d)
      }
      if (a === target) break
      if (r(3) === 0) {
        const sign = r(2) ? 1 : -1
        for (let k = 1; k <= 3; k++) open(a, d + k * sign)
        open(a + step, d + 3 * sign)
      }
      if (r(2)) open(a, d + 1)
    }
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) open(target + dx, d + dy)
    map.explore.sites.push({ id: side, side, a: target, b: row(d),
      local: fieldCell(target, row(d)), entrance: cell(start, row(0)) })
  }
}

// Wooded sectors keep two hidden side trails. The opening Ravine and
// Timberwatch are deliberately excluded, as are the scripted Last Light sites.
export function hasExploration(area, depth, routeVersion) {
  if (routeVersion && depth >= 6) return false
  if (area === 'forest' || area === 'ruins') return true
  return area === 'ravine' && depth > 1
}

function generateTrees(map, r, routeVersion) {
  if (map.area === 'camp') {
    for (let i = 0; i < W * H; i++) {
      const row = Math.floor(i / W)
      if (row === 10) continue
      if (row < 2 || row >= H - 2 || Math.abs(row - 10) >= 8 && r(3)) map.tree[i] = 1
    }
  } else if (map.area === 'forest') {
    growForest(map, r, map.seed, hasExploration('forest', map.depth, routeVersion))
  } else if (map.area === 'ruins') {
    for (let col = 0; col < W; col++) {
      map.tree[col] = 1
      map.tree[(H - 1) * W + col] = 1
    }
    growGroves(map.tree, r, 0, 7, 7 + r(3), 2, 4)
    growGroves(map.tree, r, 13, 20, 7 + r(3), 2, 4)
  } else if (map.area === 'ravine') {
    for (let col = 0; col < W; col++) {
      map.tree[col] = 1
      map.tree[(H - 1) * W + col] = 1
    }
    growGroves(map.tree, r, 0, 5, 4 + r(2), 1, 3)
    growGroves(map.tree, r, 15, 20, 4 + r(2), 1, 3)
  }
}

// Extend existing clearings into the rim without moving seeded terrain or
// closing paths in saved runs. Each opening touches open ground inland.
function openVerge(map) {
  const r = seededRandom(hashSeed(map.seed, 0x72696d))
  const { tree } = map
  const forest = map.area === 'forest'
  function clear(first, step, inward, length, size) {
    const candidates = []
    for (let j = 0; j < length; j++) {
      const id = first + j * step
      if (tree[id] && !tree[id + inward]) candidates.push(j)
    }
    if (!candidates.length) return
    const center = candidates[r(candidates.length)]
    const left = Math.max(0, Math.min(length - size, center - r(size)))
    for (let j = left; j < left + size; j++) tree[first + j * step] = 0
  }
  for (const top of [true, false]) {
    const edge = top ? 0 : (H - 1) * W
    const inward = top ? W : -W
    const span = forest ? 10 : 7
    for (let col = 1; col < W - 1; col += span) {
      const length = Math.min(span, W - 1 - col)
      if (length < 2) break
      // Camp has a second row of dense cover.
      if (map.area === 'camp') clear(edge + inward + col, 1, inward, length, 5)
      clear(edge + col, 1, inward, length, forest ? 2 : 3 + r(4))
    }
  }
  // Keep the approach to each forest gate narrow.
  if (forest) for (const col of [0, W - 1])
    for (const row of [1, 5, 12, 16])
      clear(row * W + col, W, col ? -1 : 1, 4, 1)
}

function generateTerrain(map, r, savedLane) {
  if (map.area === 'ruins' || map.area === 'camp') return
  const free = []
  for (let i = 0; i < W * H; i++)
    if (!map.tree[i] && (savedLane || !map.lane?.[i]) && i !== START && i !== END) free.push(i)
  let cursor = 0
  for (const def of terrainDefs) {
    const count = Number.isInteger(def?.count) ? def.count : 0
    for (let n = 0; n < count && cursor < free.length; n++) {
      const pick = cursor + r(free.length - cursor)
      ;[free[cursor], free[pick]] = [free[pick], free[cursor]]
      map.terrain[free[cursor]] = def
      cursor++
    }
  }
}

function generateLane(map) {
  if (map.area !== 'ravine') return
  const r = seededRandom(hashSeed(map.seed, 0x6c616e65))
  // Alternate broad bends, leaving room at each crest for a bank between
  // the two legs. Flat approaches keep the portal and keep clear.
  const side = r(2) ? 1 : -1
  const bends = [
    [2, 10],
    [6 + r(2), 10 + side * (3 + r(2))],
    [13 + r(3), 10 - side * (3 + r(2))],
    [21 + r(2), 10 + side * (3 + r(2))],
    [26, 10],
  ]
  const rows = new Uint8Array(W).fill(10)
  for (let k = 1; k < bends.length; k++) {
    const [left, from] = bends[k - 1], [right, to] = bends[k]
    for (let col = left; col <= right; col++) {
      const t = (col - left) / (right - left)
      rows[col] = Math.round(from + (to - from) * (1 - Math.cos(Math.PI * t)) / 2)
    }
  }
  const lane = new Uint8Array(W * H)
  const path = []
  const add = (col, row) => {
    const id = row * W + col
    if (!lane[id]) {
      lane[id] = 1
      path.push(id)
    }
  }
  let row = rows[0]
  add(0, row)
  for (let col = 0; col < W; col++) {
    const target = col < W - 1 ? rows[col + 1] : row
    while (row !== target) {
      row += Math.sign(target - row)
      add(col, row)
    }
    if (col < W - 1) add(col + 1, rows[col + 1])
  }
  map.lane = lane
  map.lanePath = path
}

function generateElevation(map) {
  if (map.area !== 'ravine') return
  if (map.arena) {
    map.elevation.fill(0)
    return
  }
  // Widen each cross-section of the seeded cut, including its bends.
  for (const id of map.lanePath) {
    for (const i of [id - W, id + W]) {
      if (i < W || i >= (H - 1) * W) continue
      map.tree[i] = 0
      map.lane[i] = 1
    }
  }
  const outer = ((map.seedSource + Math.floor(map.depth / 3)) & 1) ? 1 : 2
  map.elevation.fill(outer)
  // Step down to neighbouring meadows along a winding contour at each end.
  for (let row = 0; row < H; row++) {
    for (const side of [0, 1]) {
      const foot = 1 + Math.floor(3 * valueNoise(map.seed, side, row / 1.8))
      const shelf = foot + Math.floor(3 * valueNoise(map.seed + 1, side, row / 2.5))
      for (let j = 0; j < shelf; j++)
        map.elevation[row * W + (side ? W - 1 - j : j)] = j < foot ? 0 : 1
    }
  }
  for (let id = 0; id < map.lane.length; id++) if (map.lane[id]) map.elevation[id] = 0
  // Keep a low grassy lip around every low tile, including diagonal corners,
  // so a double-height step cannot hide the next tile from the camera.
  for (let id = 0; id < map.elevation.length; id++) if (!map.elevation[id])
    for (let row = Math.max(0, y(id) - 1); row <= Math.min(H - 1, y(id) + 1); row++)
      for (let col = Math.max(0, x(id) - 1); col <= Math.min(W - 1, x(id) + 1); col++) {
        const i = row * W + col
        if (map.elevation[i]) map.elevation[i] = 1
      }
}

function generateFlora(map) {
  const flora = new Array(W * H).fill(null)
  for (let id = 0; id < W * H; id++) {
    const r = seededRandom(hashSeed(map.seed, 0x666c6f72, id))
    if (r(2)) continue
    const a = r(21) - 10,
      d = r(21) - 10
    const bloom = r(3) === 0
    const petal = ['#f3d9aa', '#e3ad42', '#ae573d'][r(3)]
    const heights = [2 + r(3), 2 + r(3), 2 + r(3)]
    flora[id] = { a, d, bloom, petal, heights }
  }
  map.flora = flora
}

// Maul War clearings are broad, fully visible fields with a single entrance,
// one keep and fixed rock outcrops that anchor player-built walls. The same terrain
// pattern repeats across the divider. Each keep has its own global route.
const maulRocks = [
  [8, 4], [9, 4], [8, 5], [13, 6], [14, 6], [15, 6], [20, 15], [21, 15], [21, 16], [23, 5], [24, 5],
]
function generateMaulMap(map) {
  map.tree.fill(0)
  for (let col = 0; col < W; col++) {
    map.tree[col] = 1
    map.tree[(H - 1) * W + col] = 1
  }
  for (let row = 0; row < H; row++) {
    map.tree[row * W] = 1
    map.tree[row * W + W - 1] = 1
  }
  for (const [col, row] of maulRocks) map.tree[row * W + col] = 1
  map.tree[START] = 0
  map.tree[END] = 0
  map.tree[7 * W + W - 1] = 0
}

// Build (or reuse) every generated property for one revealed sector.
export function sectorMap(seed, area, depth = 1, savedLane, routeVersion) {
  const cleanSeed = Number.isFinite(seed) ? Math.trunc(seed) >>> 0 : 0
  const cleanDepth = Number.isFinite(depth) ? Math.max(1, Math.trunc(depth)) : 1
  const key = cleanSeed + '|' + area + '|' + cleanDepth + '|' + (savedLane ?? '') + '|' + (routeVersion ?? '')
  let map = sectorMaps.get(key)
  if (map) return map
  if (sectorMaps.size >= MAX_CACHED_SECTORS) sectorMaps.delete(sectorMaps.keys().next().value)
  const mapSeed = sectorSeed(cleanSeed, area, cleanDepth)
  map = {
    seed: mapSeed,
    seedSource: cleanSeed,
    area,
    depth: cleanDepth,
    width: W,
    height: H,
    tree: new Uint8Array(W * H),
    terrain: new Array(W * H).fill(null),
    elevation: new Uint8Array(W * H),
    lane: null,
    lanePath: null,
    flora: null,
    explore: null,
    routeVersion: routeVersion ?? 0,
    arena: !!(routeVersion && cleanDepth === 10 && isRookRoad(savedLane, W)),
  }
  if (map.area === 'range') {
    map.tree.fill(0)
    map.terrain.fill(null)
    map.flora = null
    sectorMaps.set(key, map)
    return map
  }
  if (map.area === 'maul') {
    generateMaulMap(map)
    map.terrain.fill(null)
    generateFlora(map)
    sectorMaps.set(key, map)
    return map
  }
  generateTrees(map, seededRandom(hashSeed(mapSeed, 0x74726565)), routeVersion)
  if (savedLane) {
    map.lanePath = savedLane.slice()
    map.lane = new Uint8Array(W * H)
    for (const id of savedLane) map.lane[id] = 1
  } else generateLane(map)
  generateTerrain(map, seededRandom(hashSeed(mapSeed, 0x74657272)), savedLane)
  openVerge(map)
  if (hasExploration(map.area, cleanDepth, routeVersion) && !map.explore)
    map.explore = { tree: new Uint8Array(2 * WOODS * W).fill(1), sites: [] }
  if (map.explore) growTrails(map)
  if (routeVersion && depth >= 6) {
    if (map.arena) {
      // Rook holds the open, flat central arena; wooded flanks frame the flags.
      map.tree.fill(0)
      for (const id of ROOK_TREES) map.tree[id] = 1
      map.terrain.fill(null)
    }
    // The surveyors cut permanent walks through these seeded groves.
    if (!map.arena) for (let i = 0; i < W * H; i++) {
      const col = i % W, row = Math.floor(i / W)
      if (row < 3 || row > 17) continue
      const edge = (col === 0 || col === W - 1) && Math.abs(row - 10) > (depth === 8 ? 1 : 0)
      const stack = depth === 7 && col >= 13 && col <= 17 && row >= 9 && row <= 11
      const grove = depth === 7 && yardGrove(col, row)
      const hedge = depth === 9 && ((col === 10 && row < 13) || (col === 19 && row > 9)) && row >= 7
      map.tree[i] = Number(edge || stack || grove || hedge)
      if (map.tree[i]) map.terrain[i] = null
    }
    if (depth === 7 && !map.arena) {
      // Keep the camp clearings open through the seeded border trees too.
      for (let row = 0; row < H; row++)
        for (let col = 0; col < W; col++) {
          const i = row * W + col
          if (yardClearing(col, row)) {
            map.tree[i] = 0
            map.terrain[i] = null
            if (map.flora) map.flora[i] = null
          } else if (row >= 2 && row <= 18 && yardGrove(col, row)) {
            map.tree[i] = 1
            map.terrain[i] = null
            if (map.flora) map.flora[i] = null
          }
        }
    }
  }
  generateElevation(map)
  generateFlora(map)
  if (map.arena) {
    map.terrain.fill(null)
    if (map.flora) map.flora.fill(null)
  }
  sectorMaps.set(key, map)
  return map
}

export const rocks = (() => {
  const map = sectorMap(0, 'forest', 1)
  const result = []
  for (let i = 0; i < W * H; i++) if (map.tree[i]) result.push(i)
  return result
})()

export const x = (i, width = W) => i % width,
  y = (i, width = W, height) => {
    const row = Math.floor(i / width)
    if (height === GREATWOOD_HEIGHT || (height == null && isForestWidth(width))) return row
    if (height != null && height !== H) return row
    return row >= H + WOODS ? row - FIELD_H : row
  }
// Plain row-major rows for forest boards; wrapped Journey rows use y().
export const boardRow = (g, i) =>
  isForestBoard(g) ? Math.floor(i / (g.width ?? W)) : y(i, g.width ?? W)

// Forest boards use plain row-major IDs on a tall 63 x 155 grid. Every older
// board keeps rows 21..30 south and rows 31..40 for north (-10..-1).
export function fieldCell(a, b, width = W, height) {
  const col = Math.floor(a + 0.5), row = Math.floor(b + 0.5)
  const forest = height == null && isForestWidth(width)
  if (forest) {
    if (col < 0 || col >= width || row < 0 || row >= forestHeight(width)) return null
    return row * width + col
  }
  if (height != null && height !== H) {
    if (col < 0 || col >= width || row < 0 || row >= height) return null
    return row * width + col
  }
  if (col < 0 || col >= width || row < -WOODS || row >= H + WOODS) return null
  return (row < 0 ? FIELD_H + row : row) * width + col
}

export function forestMargin(g, depth) {
  if (isForestBoard(g)) return 0
  const journey = g.mode === 'journey'
  const d = journey ? depth : (g.depth ?? depth)
  const area = journey ? areaAt(d, g) : g.area
  return hasExploration(area, d, g.routeVersion) ? WOODS : 0
}
export const explorationMargin = forestMargin

export function fieldMargin(g) {
  if (isForestBoard(g)) return 0
  if (g.mode !== 'journey') return forestMargin(g, g.depth)
  for (let d = 1; d <= g.frontier; d++) if (forestMargin(g, d)) return WOODS
  return 0
}

export function fieldTile(g, i) {
  if (isForestBoard(g)) {
    if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) return false
    if (!g.continuation) return true
    return !!continuationLayout(g)?.mask[i]
  }
  return Number.isInteger(i) && i >= 0 && i < g.width * FIELD_H &&
    (i < g.width * H || forestMargin(g, depthAt(g, i)) > 0)
}

export function worldCell(g, a, b) {
  const i = fieldCell(a, b, g.width, boardHeight(g))
  return fieldTile(g, i) ? i : null
}

export function cell(a, b, width = W, height) {
  const col = Math.floor(a + 0.5), row = Math.floor(b + 0.5)
  const h = height ?? (isForestWidth(width) ? forestHeight(width) : H)
  return col < 0 || col >= width || row < 0 || row >= h ? null : row * width + col
}
export function position(u, width = W) {
  if (u.a != null) return [u.a, u.b]
  return [x(u.i, width) + (x(u.to, width) - x(u.i, width)) * u.p, y(u.i, width) + (y(u.to, width) - y(u.i, width)) * u.p]
}

// Unit dimensions in tiles. The model's shoulders span 19 of its 32 design voxels.
export const unitWidth = 1 / 3
export const unitHeight = unitWidth * 1.5
export const eyeHeight = unitHeight * 0.64
export const modelScale = (stats) => ((unitWidth * 32) / 19) * (stats.size ?? 1)

// Journey is one continuous map growing leftward from the first keep.
// Each new frontier opens on the enemy side (the left), shifting earlier sectors right.
// Blocks are ordered left to right. A wide camp occupies two blocks at one depth.
export const regionX = (depth, frontier = 1, g) =>
  g?.maulBoard ? maulOffset(1 - depth) : isForestBoard(g) ? 0 : (g?.blocks ? g.blocks.indexOf(depth) : frontier - depth) * W
export const sectorWidth = (g, depth = g.frontier) =>
  isForestBoard(g) ? g.width : g.blocks && g.blocks.indexOf(depth) !== g.blocks.lastIndexOf(depth) ? 2 * W : W
export const areas = ['ravine', 'forest', 'ruins', 'camp']
export function areaAt(depth, g) {
  if (g?.routeVersion && depth >= 6) return ['ravine', 'forest', 'ruins', 'forest', 'ravine'][depth - 6]
  if (g?.discovered != null && depth <= 3) return depth === 2 ? 'forest' : 'ravine'
  const first = g?.firstCamp ?? 4
  // Older saves can have several three-sector cycles before their first camp.
  return depth < first ? areas[((depth - first) % 3 + 3) % 3] : areas[(depth - first + 3) % 4]
}
export function sectorOf(g, i) {
  if (g.maulBoard) return i % g.width > W ? 0 : 1
  if (isContinuation(g)) {
    const col = i % g.width
    if (g.continuation.version === 2) {
      if (Math.floor(i / g.width) < g.continuation.yOffset - WOODS) return 1
      const { blocks, frontier } = g.continuation.old
      return blocks?.[Math.floor(col / W)] ?? frontier - Math.floor(col / W)
    }
    if (col < g.continuation.left) return 1
    const { old, left, yOffset } = g.continuation
    const oldCol = old.fold && Math.floor(i / g.width) < yOffset - WOODS
      ? old.fold - 1 - (col - left) : col - left + (old.fold ?? 0)
    const block = Math.floor(oldCol / W)
    const blocks = g.continuation.old.blocks
    const frontier = g.continuation.old.frontier ?? 1
    return blocks?.length ? (blocks[block] ?? frontier - block) : frontier - block
  }
  if (isForestBoard(g)) return 1
  const width = g.width ?? W
  const block = Math.floor((i % width) / W)
  const blocks = g.blocks
  const frontier = Number.isInteger(g.frontier) ? g.frontier : 1
  return blocks ? (blocks[block] ?? frontier - block) : frontier - block
}
export function localTile(g, i) {
  if (g.maulBoard) return Math.floor(i / g.width) * W + (i % g.width) % (W + 1)
  if (isForestBoard(g)) return i
  const width = g.width ?? W
  return Math.floor(i / width) * W + (i % width) % W
}
export function areaOf(g, i) {
  if (isContinuation(g)) {
    const col = i % g.width
    if (g.continuation.version === 2 ? Math.floor(i / g.width) < g.continuation.yOffset - WOODS
      : col < g.continuation.left) return 'forest'
    return areaAt(sectorOf(g, i), g.continuation.old)
  }
  if (isForestBoard(g)) return 'forest'
  return g.mode === 'journey' ? areaAt(sectorOf(g, i), g) : g.area
}
export function depthAt(g, i) {
  if (isContinuation(g)) {
    return sectorOf(g, i)
  }
  if (isForestBoard(g)) return 1
  return g.mode === 'journey' ? sectorOf(g, i) : g.depth ?? 1
}
export function globalTile(g, local, depth = 1) {
  if (isForestBoard(g)) return local
  const width = g.width ?? W
  const frontier = Number.isInteger(g.frontier) ? g.frontier : 1
  return Math.floor(local / W) * width + (local % W) + regionX(depth, frontier, g)
}
export const greatwoodKeepTile = g =>
  forestRow(g, GREATWOOD_KEEP.row) * (g.width ?? GREATWOOD_WIDTH) + forestColumn(g, GREATWOOD_KEEP.col) + forestX(g)
export const greatwoodEntryTile = (g, entry) =>
  forestRow(g, entry.b) * (g.width ?? GREATWOOD_WIDTH) + forestColumn(g, entry.a) + forestX(g)
export const sectorStart = (g, depth = g.frontier) =>
  g.maulBoard ? 10 * g.width + maulOffset(g.maulBoard.side) :
  isThreeWatches(g)
    ? greatwoodEntryTile(g, THREE_WATCHES_ENTRIES[1])
    : isForkedPath(g)
      ? greatwoodEntryTile(g, FORKED_PATH_ENTRIES[1])
      : isIronwood(g)
        ? greatwoodEntryTile(g, IRONWOOD_ENTRIES[1])
        : isGatheringStorm(g)
          ? greatwoodEntryTile(g, GATHERING_STORM_ENTRIES[1])
          : isGreatwood(g)
            ? greatwoodEntryTile(g, GREATWOOD_ENTRIES[1])
            : 10 * (g.width ?? W) + regionX(depth, Number.isInteger(g.frontier) ? g.frontier : 1, g)
export const sectorEnd = (g, depth = g.frontier) =>
  isForestBoard(g)
    ? greatwoodKeepTile(g)
    : sectorStart(g, depth) + sectorWidth(g, depth) - 1

export function trees(area, seed = 0, depth = 1) {
  const map = sectorMap(seed, area, depth)
  const result = []
  for (let i = 0; i < W * H; i++) if (map.tree[i]) result.push(i)
  return result
}
export function isTree(area, local, seed = 0, depth = 1) {
  return localTree(sectorMap(seed, area, depth), local)
}
function prepareGreatwoodTerrain(map) {
  if (map.terrainRevision === worldGeneration) return
  map.terrainRevision = worldGeneration
  map.terrain.fill(null)
  if (!terrainDefs.length) return
  const r = seededRandom(hashSeed(map.seed, 0x74657272))
  const free = []
  const clearing = map.clearing
  for (let i = 0; i < map.width * map.height; i++) {
    if (map.tree[i] || map.unbuildable[i] || map.pathMask[i]) continue
    const col = i % map.width, row = Math.floor(i / map.width)
    if ((map.rings ?? []).some(ring => Math.hypot(col - ring.a, row - ring.b) < 4)) continue
    if (clearing) {
      const u = (col - clearing.a) / clearing.rx, v = (row - clearing.b) / clearing.ry
      if (u * u + v * v <= 1.05) continue
    }
    free.push(i)
  }
  let cursor = 0
  for (const def of terrainDefs) {
    const count = Number.isInteger(def?.count) ? def.count * 3 : 0
    for (let n = 0; n < count && cursor < free.length; n++) {
      const pick = cursor + r(free.length - cursor)
      ;[free[cursor], free[pick]] = [free[pick], free[cursor]]
      map.terrain[free[cursor]] = def
      cursor++
    }
  }
}

let lastMapGame = null, lastMapCache = null
const compactLayouts = new WeakMap()
function compactLayout(source, g) {
  if (!rebalancedForest(g)) return source
  let layout = compactLayouts.get(source)
  if (!layout) {
    layout = compactForest(source)
    compactLayouts.set(source, layout)
  }
  return layout
}

function forestMapFor(g) {
  const seed = g.seed ?? 0
  const source = isThreeWatches(g) ? generateThreeWatchesMap(seed)
    : isForkedPath(g) ? generateForkedPathMap(seed)
      : isIronwood(g) ? generateIronwoodMap(seed)
        : isGatheringStorm(g) ? generateGatheringStormMap(seed) : generateGreatwoodMap(seed)
  return compactLayout(source, g)
}

const trenchMaps = new WeakMap()
export function mapAt(g, i) {
  if (isTrenchworks(g)) {
    let map = trenchMaps.get(g)
    if (!map) {
      map = { ...createTrenchworksMap(g.seed) }
      map.soilDepthAt = id => {
        if (typeof g.trenchDepthAt === 'function') return g.trenchDepthAt(id)
        const rows = g.trench?.terrain?.depths
        if (Array.isArray(rows)) for (const pair of rows) {
          if (Array.isArray(pair) && pair[0] === id) return pair[1]
        }
        return 0
      }
      map.soilGrid = id => g.trenchGroundState?.relief.get(id)?.grid ?? null
      trenchMaps.set(g, map)
    }
    return map
  }
  if (isForestBoard(g)) {
    if (g.continuation) return continuationLayout(g).map
    const map = forestMapFor(g)
    if (isGreatwood(g)) prepareGreatwoodTerrain(map)
    return map
  }
  const width = g.width ?? W
  const size = width * FIELD_H
  let cache = g === lastMapGame ? lastMapCache : gameMaps.get(g)
  if (!cache || cache.generation !== worldGeneration || cache.seed !== g.seed ||
      cache.mode !== g.mode || cache.area !== g.area || cache.depth !== g.depth ||
      cache.discovered !== g.discovered || cache.firstCamp !== g.firstCamp ||
      cache.routeVersion !== g.routeVersion || cache.frontier !== g.frontier ||
      cache.width !== width || cache.blocks !== g.blocks ||
      cache.blocksLength !== g.blocks?.length || cache.savedLanes !== g.savedLanes ||
      cache.branch !== g.branch || cache.branchVersion !== g.branchVersion) {
    cache = {
      generation: worldGeneration, seed: g.seed, mode: g.mode, area: g.area, depth: g.depth,
      discovered: g.discovered, firstCamp: g.firstCamp, routeVersion: g.routeVersion,
      frontier: g.frontier, width, blocks: g.blocks,
      blocksLength: g.blocks?.length, savedLanes: g.savedLanes,
      branch: g.branch, branchVersion: g.branchVersion,
      byTile: new Array(size),
    }
    gameMaps.set(g, cache)
    lastMapGame = g
    lastMapCache = cache
  } else if (g !== lastMapGame) {
    lastMapGame = g
    lastMapCache = cache
  }
  if (cache.rangeMap) return cache.rangeMap
  let map = i >= 0 && i < size ? cache.byTile[i] : undefined
  if (map !== undefined) return map
  const depth = g.mode === 'journey' ? sectorOf(g, i) : g.depth ?? 1
  const area = g.mode === 'journey' ? areaAt(depth, g) : g.area
  map = sectorMap(g.seed ?? 0, area, depth, g.savedLanes?.[depth], g.routeVersion)
  if (map.area === 'range') {
    // Per-run editable soil view; the immutable sector map stays seed-shared.
    const rangeDepthAt = id => {
      if (typeof g.rangeDepthAt === 'function') return g.rangeDepthAt(id)
      const rows = g.range?.terrain?.depths
      if (Array.isArray(rows)) for (const pair of rows) {
        if (Array.isArray(pair) && pair[0] === id) return pair[1]
      }
      return 0
    }
    cache.rangeMap = map = { ...map, rangeDepthAt, rangeGrid: id => g.rangeGroundState?.relief.get(id)?.grid ?? null }
  }
  if (i >= 0 && i < size) cache.byTile[i] = map
  return map
}
export function treeAt(g, i) {
  if (g.maulBoard && (i % g.width === W || i === maulBarracks(g, 0) || i === maulBarracks(g, 1))) return true
  if (!fieldTile(g, i)) return false
  return localTree(mapAt(g, i), localTile(g, i))
}
export function localTree(map, local) {
  if (isForestMap(map)) {
    return Number.isInteger(local) && local >= 0 && local < map.tree.length && !!map.tree[local]
  }
  return !!(local < W * H ? map.tree[local] : map.explore?.tree[local - W * H])
}
export function specialAt(g, i) {
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) return null
  return mapAt(g, i).terrain[localTile(g, i)] ?? null
}
export function lanePath(seed, area, depth = 1) {
  const map = sectorMap(seed, area, depth)
  return map.lanePath ? [...map.lanePath] : []
}
export function laneAt(g, i) {
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) return false
  return !!mapAt(g, i).lane?.[localTile(g, i)]
}

export const pads = [START + 13 - 2 * W, START + 22 + 2 * W]

// The Halyards is one fixed timber-yard sector with small wooded camps around
// its three flags. The middle stays open for the tower defense battle.
export const yardFlags = [
  { name: 'A', a: 7, b: 5 },
  { name: 'B', a: 15, b: 15 },
  { name: 'C', a: 25, b: 7 },
]
// Each flag raises one low timber barricade across an open-field shortcut. The
// strips are reserved ground (towers cannot be built there) and only stop
// raiders; heroes and builders step over the fence and Riflemen jump it.
export const yardBarricades = [
  { flag: 'A', name: 'North barricade', tiles: [[16, 3], [16, 4], [16, 5], [16, 6], [16, 7], [16, 8]] },
  { flag: 'B', name: 'Camp barricade', tiles: [[15, 12], [15, 13], [15, 14]] },
  { flag: 'C', name: 'East barricade', tiles: [[27, 8], [27, 9], [27, 10], [27, 11], [27, 12]] },
]
export const yardBarricadeHeight = 0.8
const yardBarricadeStep = 0.55
const yardBarricadeMap = new Map()
for (const bar of yardBarricades) for (const [a, b] of bar.tiles) yardBarricadeMap.set(a * 64 + b, bar)
export function yardBarricadeAt(a, b) {
  return yardBarricadeMap.get(a * 64 + b) ?? null
}
// Overhead defenders visibly step over the narrow fence instead of clipping through it.
export function yardBarricadeCrossing(a, b) {
  const row = Math.round(b)
  let hit = null
  for (const bar of yardBarricades) for (const [col, r] of bar.tiles) {
    if (r !== row) continue
    const dx = a - col
    if (Math.abs(dx) > yardBarricadeStep) continue
    if (!hit || Math.abs(dx) < Math.abs(hit.dx)) hit = { bar, dx }
  }
  if (!hit) return null
  const t = 1 - Math.abs(hit.dx) / yardBarricadeStep
  return { bar: hit.bar, dx: hit.dx, ease: t * t * (3 - 2 * t) }
}
export function yardBarricadeRaised(g, bar) {
  return !!bar && g?.light?.location === 'yard' &&
    !!g.light.sites?.some(s => s.name === bar.flag && s.powered)
}
export const yardFires = [[7, 3], [15, 17], [23, 8]]
const yardGroves = [
  { cx: 5.5, cy: 4.5, rx: 5.3, ry: 3.6, minRow: 2, maxRow: 7 },
  { cx: 25.5, cy: 5.5, rx: 5.0, ry: 3.4, minRow: 2, maxRow: 8 },
  { cx: 15.5, cy: 15.5, rx: 8.5, ry: 3.5, minRow: 13, maxRow: 18 },
]
function yardGrove(col, row) {
  if (col < 1 || col >= W - 1) return false
  for (const g of yardGroves) {
    if (row < g.minRow || row > g.maxRow) continue
    const dx = (col - g.cx) / g.rx, dy = (row - g.cy) / g.ry
    if (dx * dx + dy * dy >= 1) continue
    if (hashSeed(0x79617264, col, row) % 9 === 0) continue
    return true
  }
  return false
}
export function yardClearing(col, row) {
  if (yardHeight(col, row) > 0) return true
  return yardFlags.some(f => Math.hypot(col - f.a, row - f.b) < 3.4)
}
export function buildable(area, i, seed = 0, depth = 1) {
  if (i < 0 || i >= W * H || i === START || i === END || isTree(area, i, seed, depth)) return false
  if (area === 'camp') return false
  if (area === 'ruins') return pads.includes(i)
  if (area === 'ravine') return sectorMap(seed, area, depth).lane[i] === 0
  return true
}
export function buildableAt(g, i) {
  if (g.maulBoard && (sectorOf(g, i) !== 1 - g.maulBoard.side || i === sectorStart(g) || i === sectorEnd(g))) return false
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g) || treeAt(g, i)) return false
  if (isForestBoard(g)) {
    if (!activeForestTile(g, i)) return false
    const map = mapAt(g, i)
    if (map.unbuildable?.[i]) return false
    if (isWatchBranch(g) && !map.gladeMask?.[i]) return false
    if (i === greatwoodKeepTile(g)) return false
    return true
  }
  const local = localTile(g, i)
  if (g.routeVersion) {
    const d = depthAt(g, i), a = x(local), b = y(local)
    const front = g.mode === 'journey' ? g.frontier : g.depth ?? 1
    const ruinPad = areaOf(g, i) === 'ruins' && pads.includes(local)
    if (d === front && !ruinPad && fixtureAt(g, d, local, mapAt(g, i))) return false
    if (d === 6 && (b === 8 && a >= 1 && a <= 19 || a === 1 && b >= 5 && b <= 15)) return false
    if (d === 7 && (a === 7 && b === 5 || a === 15 && b === 15 || a === 25 && b === 7)) return false
    if (d === 7 && yardHeight(a, b) > 0) return false
    if (d === 7 && yardBarricadeAt(a, b)) return false
    if (d === 9 && b <= 6) return false
    if (d === 10 && g.light?.location === 'rook' &&
        (Math.hypot(a - ROOK_CENTER.a, b - ROOK_CENTER.b) < ROOK_CENTER_RESERVE ||
         ROOK_FLAGS.some(f => Math.hypot(a - f.a, b - f.b) < ROOK_FLAG_RESERVE))) return false
    if (d === front && g.light?.sites.some(s => s.a === a && s.b === b)) return false
  }
  if (local === START || local === END) return false
  const area = areaOf(g, i)
  if (area === 'camp' || area === 'range') return false
  if (area === 'ruins') return pads.includes(local)
  if (area === 'ravine') return !laneAt(g, i)
  return true
}
export function elevation(area, i, width = W, seed = 0, depth = 1) {
  if (area !== 'ravine' || !Number.isFinite(i) || i < 0) return 0
  const row = y(i, width)
  if (row < 0 || row >= H) return 0
  const local = row * W + (x(i, width) % W)
  return sectorMap(seed, 'ravine', depth).elevation[local] * 0.25
}
export function elevationAt(g, i) {
  if (i == null || i < 0) return 0
  if (isForestBoard(g)) return 0
  const area = areaOf(g, i)
  if (area !== 'ravine') return 0
  const local = localTile(g, i)
  if (local >= W * H) return 0
  return mapAt(g, i).elevation[local] * 0.25
}
