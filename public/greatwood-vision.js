import { forestRow, forestColumn, rebalancedForest } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { rules, buffTotal } from './config.js'
import { x, worldCell, mapAt, greatwoodKeepTile, greatwoodLocal, greatwoodGlobal, activeForestTile } from './world.js'
import { isGreatwood, greatwoodMaskBit, setGreatwoodMaskBits, GREATWOOD_CLEARING } from './greatwood-map.js'


export function greatwoodExplored(g, i) {
  const local = greatwoodLocal(g, i)
  return local >= 0 && greatwoodMaskBit(g?.greatwood?.explored, local)
}
// Explored ground stays revealed permanently, including live targets. The
// sight mask mirrors discovery for save and renderer compatibility.
export function greatwoodVisible(g, i) {
  return greatwoodExplored(g, i)
}

function traceVisible(cx, cy, a, b, blocked) {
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

function towerTileSet(g) {
  const set = new Map()
  for (const t of g.towers ?? []) set.set(t.i, t)
  return set
}

function structureBlocks(g, map, towers) {
  const width = forestWidth(g), depth = forestDepth(g)
  const extra = new Set()
  for (const u of g.allies ?? []) if (u.structure && Number.isInteger(u.i)) extra.add(u.i)
  return (col, row, sourceTile) => {
    if (col < 0 || col >= width || row < 0 || row >= depth) return true
    const local = row * width + col
    if (local === sourceTile) return false
    const i = greatwoodGlobal(g, local)
    if (i < 0) return true
    if (map.tree[i]) return true
    if (towers.has(i)) return true
    if (extra.has(i)) return true
    return false
  }
}

// Derived discovery cache lives outside saved state; restore creates a fresh
// greatwood object, and source/explored signatures invalidate it immediately.
const visionCache = new WeakMap()

// Discover ground from living friendly bodies, the keep, completed towers and
// the opening/reveal previews. Discovery persists and stays revealed; sight
// mirrors it every tick.
export function updateGreatwoodVision(g) {
  if (!isGreatwood(g) || !g.greatwood) return
  const map = mapAt(g, 0)
  const towers = towerTileSet(g)
  const width = forestWidth(g), depth = forestDepth(g)
  const seen = new Uint8Array(width * depth)
  const base = rules.exploration?.sight ?? 3.2
  const bodySight = base + buffTotal(g, 'vision')
  const views = []
  for (const h of g.party ?? []) {
    if (h.active === false || h.respawn || !(h.hp > 0)) continue
    const tile = Number.isFinite(h.a) && Number.isFinite(h.b)
      ? worldCell(g, h.a, h.b) : (Number.isInteger(h.i) ? h.i : null)
    if (tile == null || !activeForestTile(g, tile)) continue
    const local = greatwoodLocal(g, tile)
    if (local >= 0) views.push({ tile: local, radius: bodySight })
  }
  const keep = greatwoodKeepTile(g)
  views.push({ tile: greatwoodLocal(g, keep), radius: base })
  for (const t of g.towers ?? []) {
    if (t.building > 0) continue
    if (t.hp != null && !(t.hp > 0)) continue
    if (!activeForestTile(g, t.i)) continue
    const local = greatwoodLocal(g, t.i)
    if (local >= 0) views.push({ tile: local, radius: base })
  }
  const gw = g.greatwood
  const phase = gw.phase ?? 'field'
  const viewKey = bodySight + '|' + phase + '|' + (gw.revealTicks ?? 0) + '|' + views.map(view => view.tile + ':' + view.radius).join(',')
  const signature = (g.greatwood.explored ?? '') + '|' + (g.greatwood.sight ?? '') + '|' + viewKey
  const cached = visionCache.get(g)
  if (cached && cached.gw === g.greatwood && cached.signature === signature) return
  for (const view of views) {
    if (view.tile == null || view.tile < 0 || view.tile >= seen.length) continue
    const cx = view.tile % width, cy = Math.floor(view.tile / width)
    const r = Math.ceil(view.radius)
    const blocked = structureBlocks(g, map, towers)
    const key = (col, row) => {
      if (col < 0 || col >= width || row < 0 || row >= depth) return true
      return blocked(col, row, view.tile)
    }
    for (let b = Math.max(0, cy - r); b <= Math.min(depth - 1, cy + r); b++) {
      for (let a = Math.max(0, cx - r); a <= Math.min(width - 1, cx + r); a++) {
        if ((a - cx) ** 2 + (b - cy) ** 2 > view.radius ** 2) continue
        const i = b * width + a
        if (seen[i]) continue
        if (traceVisible(cx, cy, a, b, key)) seen[i] = 1
      }
    }
    seen[view.tile] = 1
  }
  // The opening reveals the whole central clearing, including the midpoint
  // spawn and the first creeps leaving it.
  if (phase === 'opening') {
    if (g.continuation?.version === 2) {
      // Reveal the winding middle road all the way from Camp to the rings.
      for (let b = forestRow(g, 77); b < depth; b++)
        for (let a = forestColumn(g, 24); a <= forestColumn(g, 38); a++)
          seen[b * width + a] = 1
    } else if (g.continuation) {
      for (let b = 75; b <= 79; b++)
        for (let a = 38; a < width; a++) seen[b * width + a] = 1
    }
    const cx = forestColumn(g, GREATWOOD_CLEARING.a), cy = forestRow(g, GREATWOOD_CLEARING.b)
    const rx = GREATWOOD_CLEARING.rx + 0.8, ry = GREATWOOD_CLEARING.ry + 0.8
    for (let b = Math.max(0, Math.floor(cy - ry)); b <= Math.min(depth - 1, Math.ceil(cy + ry)); b++) {
      for (let a = Math.max(0, Math.floor(cx - rx)); a <= Math.min(width - 1, Math.ceil(cx + rx)); a++) {
        const u = (a - cx) / rx
        const v = (b - cy) / ry
        if (u * u + v * v <= 1) seen[b * width + a] = 1
      }
    }
    // Follow the road around the clearing so the first creeps are revealed.
    for (const tile of map.pathTiles?.centre ?? []) {
      const local = greatwoodLocal(g, tile)
      if (local < 0) continue
      const row = Math.floor(local / width)
      if (row >= forestRow(g, 64) && row <= forestRow(g, 94)) seen[local] = 1
    }
  }
  // The one-time reveal adds the northern muster yard, columns and foundation
  // sites to persistent discovery.
  if (phase === 'reveal' && (gw.revealTicks ?? 0) > 0) {
    for (let b = 1; b <= forestRow(g, 40); b++)
      for (let a = 1; a < width - 1; a++) seen[b * width + a] = 1
  }
  const fresh = []
  for (let i = 0; i < seen.length; i++)
    if (seen[i] && !greatwoodMaskBit(g.greatwood.explored, i)) fresh.push(i)
  if (fresh.length) g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, fresh)
  g.greatwood.sight = g.greatwood.explored
  visionCache.set(g, {
    gw: g.greatwood,
    signature: (g.greatwood.explored ?? '') + '|' + (g.greatwood.sight ?? '') + '|' + viewKey,
  })
}

