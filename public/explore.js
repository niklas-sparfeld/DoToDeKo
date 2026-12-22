import { rules, buffTotal } from './config.js'
import { isAct1, act1Funded } from './act1.js'
import { heroesAvailable } from './expedition.js'
import { spawnGroundItem } from './inventory.js'
import {
  W, H, FIELD_H, WOODS, fieldCell, fieldTile, localTree, regionX, x, y, localTile, depthAt, areaAt, sectorMap, mapAt, hashSeed, seededRandom,
  greatwoodLocal, activeForestTile, isContinuation, isForestBoard,
} from './world.js'
import { isGreatwood, greatwoodMaskBit, GREATWOOD_TILES } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { updateGreatwoodVision } from './greatwood-vision.js'

const TILES = W * FIELD_H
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

function validExploredString(value, length = CHARS) {
  return typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value)
}

export function isExplored(g, depth, local) {
  if (isThreeWatches(g) || isGreatwood(g)) {
    if (isContinuation(g) && !activeForestTile(g, local)) return true
    const maskTile = greatwoodLocal(g, local)
    if (maskTile < 0) return false
    return isThreeWatches(g)
      ? greatwoodMaskBit(g.threeWatches?.explored, maskTile)
      : greatwoodMaskBit(g.greatwood?.explored, maskTile)
  }
  if (!Number.isInteger(local) || local < 0 || local >= TILES) return false
  if (local < W * H) return true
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

// Trace between tile centres. A blocking tile is visible itself. At an
// exact corner either adjacent trunk blocks the ray, just as for movement.
function visible(cx, cy, a, b, blocked) {
  const dx = Math.abs(a - cx), dy = Math.abs(b - cy)
  const sx = Math.sign(a - cx), sy = Math.sign(b - cy)
  let ix = 0, iy = 0
  while (ix < dx || iy < dy) {
    const cross = (2 * ix + 1) * dy - (2 * iy + 1) * dx
    if (!cross && (blocked(cx + sx, cy) || blocked(cx, cy + sy))) return false
    if (cross <= 0) { ix++; cx += sx }
    if (cross >= 0) { iy++; cy += sy }
    if ((ix < dx || iy < dy) && blocked(cx, cy)) return false
  }
  return true
}

export function revealAround(g, depth, local, radius) {
  if (isThreeWatches(g)) return
  if (isGreatwood(g)) { updateGreatwoodVision(g); return }
  const cx = x(local), cy = y(local)
  if (cy - radius > -1 && cy + radius < H) return
  const map = mapAtDepth(g, depth)
  if (!map.explore) return
  const offset = g.mode === 'journey' ? regionX(depth, g.frontier, g) : 0
  const blocked = (a, b) => {
    if (localTree(map, fieldCell(a, b))) return true
    if (b < 0 || b >= H) return false
    const i = b * g.width + offset + a
    return g.towers.some(t => t.i === i) || g.allies.some(u => u.structure && u.i === i)
  }
  const r = Math.floor(radius)
  for (let b = Math.max(-WOODS, cy - r); b <= Math.min(H + WOODS - 1, cy + r); b++) {
    if (b >= 0 && b < H) continue
    for (let a = Math.max(0, cx - r); a <= Math.min(W - 1, cx + r); a++) {
      const tile = fieldCell(a, b)
      if ((a - cx) ** 2 + (b - cy) ** 2 > radius ** 2 || isExplored(g, depth, tile)) continue
      if (visible(cx, cy, a, b, blocked)) revealTile(g, depth, tile)
    }
  }
}

export function isHidden(g, i) {
  if (isContinuation(g) && isForestBoard(g) && !activeForestTile(g, i)) return false
  if (isThreeWatches(g)) return !isExplored(g, 1, i)
  if (isGreatwood(g)) return !isExplored(g, 1, i)
  return i >= g.width * H && fieldTile(g, i) && !isExplored(g, depthAt(g, i), localTile(g, i))
}
// Current sight is separate from persistent discovery. Greatwood hides live
// targets beyond the derived sight mask; older boards retain their behavior.
export function isVisible(g, i) {
  if (isContinuation(g) && isForestBoard(g) && !activeForestTile(g, i)) return true
  if (isThreeWatches(g)) {
    const local = greatwoodLocal(g, i)
    return local >= 0 && greatwoodMaskBit(g.threeWatches?.sight, local)
  }
  if (isGreatwood(g)) {
    const local = greatwoodLocal(g, i)
    return local >= 0 && greatwoodMaskBit(g.greatwood?.sight, local)
  }
  return !isHidden(g, i)
}

export function revealedTiles(g) {
  if (isThreeWatches(g)) {
    let count = 0
    for (let i = 0; i < GREATWOOD_TILES; i++) if (greatwoodMaskBit(g.threeWatches?.explored, i)) count++
    return count
  }
  const exp = ensureExploration(g)
  if (isGreatwood(g)) {
    let count = 0
    for (let i = 0; i < GREATWOOD_TILES; i++) if (greatwoodMaskBit(g.greatwood?.explored, i)) count++
    return count
  }
  return Object.keys(exp.explored).length
}

export { buffTotal }

export function hasTreasureItem(g, itemIndex) {
  const found = g?.exploration?.found
  if (!Array.isArray(found)) return false
  return found.some(entry => rules.exploration?.treasures?.[entry?.treasure]?.item === itemIndex)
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
  const heroes = heroesAvailable(g)
  // Builder-only worlds have nobody to pick up physical items, so roll buffs or gold instead.
  const pool = Object.entries(rules.exploration?.treasures ?? {})
    .filter(([, treasure]) =>
      !(treasure.kind === 'item' && (!heroes || hasTreasureItem(g, treasure.item))))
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
  if (gold > 0) {
    if (isAct1(g)) {
      if (act1Funded(g) && Number.isFinite(g.gold)) g.gold += gold
      else g.pendingFindGold = (Number.isInteger(g.pendingFindGold) && g.pendingFindGold > 0
        ? g.pendingFindGold : 0) + gold
    } else if (Number.isFinite(g.gold)) g.gold += gold
  }
  if (treasure.kind === 'item') {
    const offset = g.mode === 'journey' ? regionX(depth, g.frontier, g) : 0
    spawnGroundItem(g, treasure.item, offset + x(site.local), y(site.local))
  }
  return { id, ...treasure }
}

function checkDiscoveries(g, h, depth, map) {
  if (h.a == null || h.b == null) return
  const offset = g.mode === 'journey' ? regionX(depth, g.frontier, g) : 0
  for (const site of map.explore.sites) {
    if (foundAt(g, depth, site)) continue
    const sx = offset + x(site.local), sy = y(site.local)
    if (isExplored(g, depth, site.local) && Math.hypot(h.a - sx, h.b - sy) <= 1.45) collect(g, depth, site)
  }
}

// Called once per simulation tick. Living members of the party push back
// the fog, and walking into a hidden glade uncovers its cache.
export function updateExploration(g) {
  if (isThreeWatches(g)) return
  if (isGreatwood(g)) { updateGreatwoodVision(g); return }
  if (g.mode === 'camp') return
  ensureExploration(g)
  if (!rules.exploration) return
  const sight = sightRadius(g)
  for (const h of g.party) {
    if (!h.active || h.respawn || h.i == null || h.hp <= 0) continue
    if (!fieldTile(g, h.i)) continue
    const depth = depthAt(g, h.i)
    const map = mapAt(g, h.i)
    if (!map.explore) continue
    revealAround(g, depth, localTile(g, h.i), sight)
    checkDiscoveries(g, h, depth, map)
  }
}

export function validExploration(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (!value.explored || typeof value.explored !== 'object' || Array.isArray(value.explored)) return false
  for (const [key, bits] of Object.entries(value.explored)) {
    if (!/^[1-9][0-9]*$/.test(key) ||
        !(validExploredString(bits) || validExploredString(bits, Math.ceil(W * H / 4)))) return false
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
  // Old masks only described the now-visible central board. Keep all finds.
  for (const [key, bits] of Object.entries(exp.explored))
    if (!/^[1-9][0-9]*$/.test(key) || !validExploredString(bits)) delete exp.explored[key]
  exp.found = exp.found.filter(entry =>
    entry && typeof entry === 'object' && !Array.isArray(entry) &&
    typeof entry.site === 'string' && entry.site.length > 0 && entry.site.length <= 40 &&
    typeof entry.treasure === 'string' && !!rules.exploration?.treasures?.[entry.treasure])
}
