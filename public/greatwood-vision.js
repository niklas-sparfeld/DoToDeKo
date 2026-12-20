import { rules, buffTotal } from './config.js'
import { x, worldCell, mapAt, greatwoodKeepTile, GREATWOOD_WIDTH, GREATWOOD_HEIGHT } from './world.js'
import { isGreatwood, greatwoodMaskBit, setGreatwoodMaskBits, greatwoodMaskFromBytes, GREATWOOD_TILES } from './greatwood-map.js'


export function greatwoodExplored(g, i) {
  return greatwoodMaskBit(g?.greatwood?.explored, i)
}
export function greatwoodVisible(g, i) {
  return greatwoodMaskBit(g?.greatwood?.sight, i)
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
  const extra = new Set()
  for (const u of g.allies ?? []) if (u.structure && Number.isInteger(u.i)) extra.add(u.i)
  return (col, row, sourceTile) => {
    if (col < 0 || col >= GREATWOOD_WIDTH || row < 0 || row >= GREATWOOD_HEIGHT) return true
    const i = row * GREATWOOD_WIDTH + col
    if (i === sourceTile) return false
    if (map.tree[i]) return true
    if (towers.has(i)) return true
    if (extra.has(i)) return true
    return false
  }
}

// Derived sight cache lives outside saved state; restore creates a fresh
// greatwood object, and source/explored signatures invalidate it immediately.
const visionCache = new WeakMap()

// Recompute current sight from living friendly bodies, the keep and completed
// towers. Discovery is the persistent union; sight is derived every tick.
export function updateGreatwoodVision(g) {
  if (!isGreatwood(g) || !g.greatwood) return
  const map = mapAt(g, 0)
  const towers = towerTileSet(g)
  const sight = new Uint8Array(GREATWOOD_TILES)
  const base = rules.exploration?.sight ?? 3.2
  const bodySight = base + buffTotal(g, 'vision')
  const views = []
  for (const h of g.party ?? []) {
    if (h.active === false || h.respawn || !(h.hp > 0)) continue
    const tile = Number.isFinite(h.a) && Number.isFinite(h.b)
      ? worldCell(g, h.a, h.b) : (Number.isInteger(h.i) ? h.i : null)
    if (tile == null) continue
    views.push({ tile, radius: bodySight })
  }
  const keep = greatwoodKeepTile(g)
  views.push({ tile: keep, radius: base })
  for (const t of g.towers ?? []) {
    if (t.building > 0) continue
    if (t.hp != null && !(t.hp > 0)) continue
    views.push({ tile: t.i, radius: base })
  }
  const viewKey = bodySight + '|' + views.map(view => view.tile + ':' + view.radius).join(',')
  const signature = (g.greatwood.explored ?? '') + '|' + (g.greatwood.sight ?? '') + '|' + viewKey
  const cached = visionCache.get(g)
  if (cached && cached.gw === g.greatwood && cached.signature === signature) return
  for (const view of views) {
    if (view.tile == null || view.tile < 0 || view.tile >= GREATWOOD_TILES) continue
    const cx = x(view.tile, GREATWOOD_WIDTH), cy = Math.floor(view.tile / GREATWOOD_WIDTH)
    const r = Math.ceil(view.radius)
    const blocked = structureBlocks(g, map, towers)
    const key = (col, row) => {
      if (col < 0 || col >= GREATWOOD_WIDTH || row < 0 || row >= GREATWOOD_HEIGHT) return true
      const i = row * GREATWOOD_WIDTH + col
      return blocked(col, row, view.tile) || (i !== view.tile && map.tree[i])
    }
    for (let b = Math.max(0, cy - r); b <= Math.min(GREATWOOD_HEIGHT - 1, cy + r); b++) {
      for (let a = Math.max(0, cx - r); a <= Math.min(GREATWOOD_WIDTH - 1, cx + r); a++) {
        if ((a - cx) ** 2 + (b - cy) ** 2 > view.radius ** 2) continue
        const i = b * GREATWOOD_WIDTH + a
        if (sight[i]) continue
        if (traceVisible(cx, cy, a, b, key)) sight[i] = 1
      }
    }
    sight[view.tile] = 1
  }
  const sightMask = greatwoodMaskFromBytes(sight)
  g.greatwood.sight = sightMask
  const fresh = []
  for (let i = 0; i < GREATWOOD_TILES; i++)
    if (sight[i] && !greatwoodMaskBit(g.greatwood.explored, i)) fresh.push(i)
  if (fresh.length) g.greatwood.explored = setGreatwoodMaskBits(g.greatwood.explored, fresh)
  visionCache.set(g, {
    gw: g.greatwood,
    signature: (g.greatwood.explored ?? '') + '|' + (g.greatwood.sight ?? '') + '|' + viewKey,
  })
}

