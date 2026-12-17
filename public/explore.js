import { rules, buffTotal } from './config.js'
import {
  W, H, x, y, localTile, depthAt, areaOf, areaAt, sectorMap, mapAt, hashSeed, seededRandom,
} from './world.js'

const TILES = W * H
const CHARS = Math.ceil(TILES / 4)
const BLANK = '0'.repeat(CHARS)

export function emptyExploration() {
  return { explored: {}, found: [] }
}

export function ensureExploration(g) {
  if (!g.exploration || typeof g.exploration !== 'object' || Array.isArray(g.exploration))
    g.exploration = emptyExploration()
  if (!g.exploration.explored || typeof g.exploration.explored !== 'object' || Array.isArray(g.exploration.explored))
    g.exploration.explored = {}
  if (!Array.isArray(g.exploration.found)) g.exploration.found = []
  return g.exploration
}

function validExploredString(value) {
  return typeof value === 'string' && value.length === CHARS && /^[0-9a-f]+$/.test(value)
}

export function isExplored(g, depth, local) {
  if (!Number.isInteger(local) || local < 0 || local >= TILES) return false
  const bits = g?.exploration?.explored?.[depth]
  if (!bits) return false
  return (parseInt(bits[local >> 2], 16) >> (local & 3) & 1) === 1
}

function revealTile(g, depth, local) {
  const exp = ensureExploration(g)
  let bits = exp.explored[depth]
  if (!bits) bits = exp.explored[depth] = BLANK
  const index = local >> 2, bit = 1 << (local & 3)
  const digit = parseInt(bits[index], 16)
  if (digit & bit) return false
  exp.explored[depth] = bits.slice(0, index) + (digit | bit).toString(16) + bits.slice(index + 1)
  return true
}

function mapAtDepth(g, depth) {
  if (g.mode === 'journey') {
    const area = areaAt(depth, g)
    return sectorMap(g.seed ?? 0, area, depth, g.savedLanes?.[depth], g.routeVersion)
  }
  const d = g.depth ?? 1
  return sectorMap(g.seed ?? 0, g.area, d, g.savedLanes?.[d], g.routeVersion)
}

export function revealAround(g, depth, local, radius) {
  const map = mapAtDepth(g, depth)
  if (!map.explore) return
  const cx = x(local), cy = y(local), r2 = radius * radius
  const minCol = Math.max(0, Math.floor(cx - radius)), maxCol = Math.min(W - 1, Math.ceil(cx + radius))
  const minRow = Math.max(0, Math.floor(cy - radius)), maxRow = Math.min(H - 1, Math.ceil(cy + radius))
  for (let row = minRow; row <= maxRow; row++)
    for (let col = minCol; col <= maxCol; col++)
      if ((col - cx) ** 2 + (row - cy) ** 2 <= r2) revealTile(g, depth, row * W + col)
}

// Wild forest bands are always fogged until a unit reveals their tiles.
export function isHidden(g, i) {
  if (!Number.isInteger(i) || i < 0 || i >= g.width * H) return false
  const map = mapAt(g, i)
  if (!map.explore) return false
  const local = localTile(g, i)
  if (!map.explore.wild[local]) return false
  return !isExplored(g, depthAt(g, i), local)
}

export function revealedTiles(g) {
  const exp = ensureExploration(g)
  return Object.keys(exp.explored).length
}

export { buffTotal }

export function hasTreasureItem(g, itemIndex) {
  const found = g?.exploration?.found
  if (!Array.isArray(found)) return false
  return found.some(entry => rules.exploration?.treasures?.[entry?.treasure]?.item === itemIndex)
}

export function availableItems(g) {
  const list = rules.loadouts.items ?? []
  const result = []
  for (let i = 0; i < list.length; i++) {
    if (!list[i].secret || hasTreasureItem(g, i)) result.push(i)
  }
  return result.length ? result : [0]
}

export function nextAvailableItem(g, current) {
  const list = availableItems(g)
  const at = list.indexOf(current)
  return list[(at + 1) % list.length] ?? 0
}

export function foundTreasures(g) {
  const found = g?.exploration?.found
  if (!Array.isArray(found)) return []
  return found.map(entry => rules.exploration?.treasures?.[entry?.treasure]).filter(Boolean)
}

export function sightRadius(g) {
  const base = rules.exploration?.sight ?? 3.2
  return base + buffTotal(g, 'vision')
}

function siteKey(depth, site) {
  return depth + ':' + site.id
}

export function foundAt(g, depth, site) {
  const key = siteKey(depth, site)
  return g?.exploration?.found?.some(entry => entry.site === key) ?? false
}

function chooseTreasure(g, depth, side) {
  const pool = Object.entries(rules.exploration?.treasures ?? {})
    .filter(([, treasure]) => !(treasure.kind === 'item' && hasTreasureItem(g, treasure.item)))
  if (!pool.length) return null
  const rng = seededRandom(hashSeed(g.seed >>> 0, depth, 0x6578706c, side === 'S' ? 2 : 1))
  const weights = pool.map(([, treasure]) =>
    Number.isFinite(treasure.weight) && treasure.weight > 0 ? treasure.weight : 1)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let roll = rng.next() * total
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i]
    if (roll < 0) return pool[i]
  }
  return pool[pool.length - 1]
}

function collect(g, depth, site) {
  const key = siteKey(depth, site)
  if (g.exploration.found.some(entry => entry.site === key)) return null
  const picked = chooseTreasure(g, depth, site.side)
  if (!picked) return null
  const [id, treasure] = picked
  g.exploration.found.push({ site: key, treasure: id })
  const gold = treasure.kind === 'gold' ? treasure.gold : (treasure.buffs?.coin ?? 0) * 20
  if (gold > 0 && Number.isFinite(g.gold)) g.gold += gold
  return { id, ...treasure }
}

function checkDiscoveries(g, h) {
  if (h.a == null || h.b == null) return
  const i = h.i
  if (!Number.isInteger(i)) return
  const area = areaOf(g, i)
  if (area !== 'forest') return
  const depth = depthAt(g, i)
  const map = mapAt(g, i)
  if (!map.explore) return
  for (const site of map.explore.sites) {
    if (foundAt(g, depth, site)) continue
    const sx = x(site.local), sy = y(site.local)
    if (Math.hypot(h.a - sx, h.b - sy) <= 1.45) collect(g, depth, site)
  }
}

// Called once per simulation tick. Party movement and nearby towers push back
// the fog, and walking into a hidden glade uncovers its cache.
export function updateExploration(g) {
  if (g.camp || g.mode === 'camp') return
  ensureExploration(g)
  if (!rules.exploration) return
  const sight = sightRadius(g)
  for (const h of g.party) {
    if (!h.active || h.respawn || h.i == null || h.hp <= 0) continue
    if (!Number.isInteger(h.i) || h.i < 0 || h.i >= g.width * H) continue
    const area = areaOf(g, h.i)
    if (area !== 'forest') continue
    const depth = depthAt(g, h.i)
    const map = mapAt(g, h.i)
    if (!map.explore) continue
    revealAround(g, depth, localTile(g, h.i), sight)
    checkDiscoveries(g, h)
  }
  for (const t of g.towers) {
    if (!Number.isInteger(t.i) || t.i < 0 || t.i >= g.width * H) continue
    if (areaOf(g, t.i) !== 'forest') continue
    revealAround(g, depthAt(g, t.i), localTile(g, t.i), 1.8)
  }
  if (g.frontier && g.width) {
    const end = g.mode === 'journey' ? sectorStartEnd(g) : sectorEndLocal(g)
    if (end != null) {
      const i = end
      if (Number.isInteger(i) && i >= 0 && i < g.width * H) {
        const area = areaOf(g, i)
        if (area === 'forest') revealAround(g, depthAt(g, i), localTile(g, i), 2.4)
      }
    }
  }
}

function sectorStartEnd(g) {
  const depth = g.frontier
  const block = g.blocks ? g.blocks.indexOf(depth) : g.frontier - depth
  return 10 * g.width + block * W + W - 1
}

function sectorEndLocal(g) {
  return 10 * g.width + W - 1
}

export function revealFrontier(g, depth = g.frontier) {
  ensureExploration(g)
  const mode = g.mode
  const i = mode === 'journey'
    ? 10 * g.width + (g.blocks ? g.blocks.indexOf(depth) : g.frontier - depth) * W + W - 1
    : 10 * g.width + W - 1
  if (!Number.isInteger(i) || i < 0 || i >= g.width * H) return
  if (areaOf(g, i) !== 'forest') return
  revealAround(g, depthAt(g, i), localTile(g, i), 2.4)
}

export function validExploration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (!value.explored || typeof value.explored !== 'object' || Array.isArray(value.explored)) return false
  for (const [key, bits] of Object.entries(value.explored)) {
    if (!/^[1-9][0-9]*$/.test(key) || !validExploredString(bits)) return false
  }
  if (!Array.isArray(value.found)) return false
  return value.found.every(entry =>
    entry && typeof entry === 'object' && !Array.isArray(entry) &&
    typeof entry.site === 'string' && entry.site.length > 0 && entry.site.length <= 40 &&
    typeof entry.treasure === 'string' && entry.treasure.length > 0 && entry.treasure.length <= 40)
}

export function normalizeExploration(g) {
  ensureExploration(g)
  const exp = g.exploration
  for (const [key, bits] of Object.entries(exp.explored))
    if (!/^[1-9][0-9]*$/.test(key) || !validExploredString(bits)) delete exp.explored[key]
  exp.found = exp.found.filter(entry =>
    entry && typeof entry === 'object' && !Array.isArray(entry) &&
    typeof entry.site === 'string' && entry.site.length > 0 && entry.site.length <= 40 &&
    typeof entry.treasure === 'string' && !!rules.exploration?.treasures?.[entry.treasure])
}
