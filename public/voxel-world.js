import { areaOf, elevationAt, H, regionX, sectorOf, sectorWidth, treeAt,
  yardBarricadeAt, yardBarricadeRaised, yardBarricadeHeight, yardBarricadeThickness } from './world.js'
import { rules } from './config.js'
import { tower, towerScale } from './voxel-models.js'
import { campModels, yardModels } from './cover-models.js'
import { compile, columnTop, grid, enter, crossing, traceTile } from './voxel-grid.js'

const towers = new WeakMap(), clearings = new Map()
function towerVolume(t) {
  const model = rules.towers[t.type]
  if (!towers.has(model)) towers.set(model, new Map())
  const cache = towers.get(model), key = t.level * 2 + Number(!!t.building)
  if (!cache.has(key)) {
    const scale = towerScale(t)
    cache.set(key, compile(box => tower((x, y, z, w, h, d, color) =>
      box(x, y * scale, z, w, h * scale, d, color), model, t.level)).get(0))
  }
  return cache.get(key)
}

function coverVolume(width, yard, col, row) {
  const key = yard ? 'yard' : width
  if (!clearings.has(key)) {
    clearings.set(key, compile(box => {
      const add = (x, y, z, w, h, d, color) => box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color)
      if (yard) yardModels(add)
      else campModels(width, add)
    }, width))
  }
  return clearings.get(key).get(row * width + col)
}

// Resolve live attachments per visited tile. Never retain run coordinates
// across a frontier shift, build, sale, upgrade or checkpoint restore.
function resolve(g, col, row, out) {
  out.cover = out.tower = null
  out.fence = false
  const i = row * g.width + col
  if (col < 0 || col >= g.width || row < 0 || row >= H || treeAt(g, i)) return Infinity
  const area = areaOf(g, i), depth = sectorOf(g, i)
  const yard = g.routeVersion && g.mode === 'journey' && area === 'forest' && depth === 7
  if (area === 'camp' || yard) {
    const local = col - regionX(depth, g.frontier ?? 1, g)
    out.cover = coverVolume(sectorWidth(g, depth), yard, local, row)
    if (yard) out.fence = yardBarricadeRaised(g, yardBarricadeAt(local, row))
    if (area === 'camp') return 0
  }
  const t = g.towers.find(t => t.i === i)
  if (t) out.tower = towerVolume(t)
  else {
    const building = g.allies.find(u => u.structure && u.i === i)
    if (building) return building.structure === 'Nexus' ? 1.35 : 1.63
  }
  return elevationAt(g, i)
}

export function topAt(g, a, b, radius = 0, head = Infinity) {
  const left = Math.floor(grid(a - radius)), right = Math.floor(grid(a + radius))
  const near = Math.floor(grid(b - radius)), far = Math.floor(grid(b + radius))
  const out = {}
  let top = -Infinity
  for (let row = near >> 5; row <= (far >> 5); row++) {
    for (let col = left >> 5; col <= (right >> 5); col++) {
      const da = Math.max(0, Math.abs(a - col) - 0.5)
      const db = Math.max(0, Math.abs(b - row) - 0.5)
      if (da * da + db * db > radius * radius) continue
      const base = resolve(g, col, row, out)
      top = Math.max(top, base)
      if (out.fence && Math.abs(a - col) <= yardBarricadeThickness + radius)
        top = Math.max(top, yardBarricadeHeight)
      if (!out.cover && !out.tower) continue
      const x = grid(a) - col * 32, z = grid(b) - row * 32
      for (let j = Math.max(0, near - row * 32); j <= Math.min(31, far - row * 32); j++) {
        const dz = Math.max(0, j - z, z - j - 1)
        for (let i = Math.max(0, left - col * 32); i <= Math.min(31, right - col * 32); i++) {
          const dx = Math.max(0, i - x, x - i - 1)
          if (dx * dx + dz * dz > (radius * 32) ** 2) continue
          if (out.cover) top = Math.max(top, columnTop(out.cover, i, j, head))
          if (out.tower) top = Math.max(top, base + columnTop(out.tower, i, j, head - base))
        }
      }
    }
  }
  return top
}

// Traverse whole tiles first. Only attached geometry needs voxel traversal.
// Return the first fraction along [from,to), or Infinity for clear sight.
export function raycast(g, from, to) {
  const x = from.a + 0.5, z = from.b + 0.5, y = from.z
  const dx = to.a - from.a, dz = to.b - from.b, dy = to.z - y
  let col = enter(x, dx), row = enter(z, dz), t = 0
  const out = {}
  while (t < 1) {
    const a = crossing(col, x, dx), b = crossing(row, z, dz), end = Math.min(a, b, 1)
    const base = resolve(g, col, row, out)
    if (y + dy * t <= base) return t
    let hit = dy < 0 ? (base - y) / dy : Infinity
    if (out.fence) {
      const lo = col - from.a - yardBarricadeThickness, hi = col - from.a + yardBarricadeThickness
      const first = dx ? Math.min(lo / dx, hi / dx) : lo <= 0 && hi >= 0 ? t : Infinity
      const last = dx ? Math.max(lo / dx, hi / dx) : end
      const entry = Math.max(t, first, dy < 0 ? (yardBarricadeHeight - y) / dy : t)
      if (entry <= last && (dy < 0 || y + dy * entry <= yardBarricadeHeight)) hit = Math.min(hit, entry)
    }
    if (out.cover) hit = Math.min(hit, traceTile(out.cover,
      (x - col) * 32, y * 32, (z - row) * 32, dx * 32, dy * 32, dz * 32, t, end))
    if (out.tower) hit = Math.min(hit, traceTile(out.tower,
      (x - col) * 32, (y - base) * 32, (z - row) * 32, dx * 32, dy * 32, dz * 32, t, end))
    if (hit < end) return hit
    t = end
    if (a === t) col += Math.sign(dx)
    if (b === t) row += Math.sign(dz)
  }
  return Infinity
}

// Resolve one Rifleman tick. The maximum stride (0.15) is less than the
// radius, so successive footprints overlap even across a one-voxel post.
export function moveBody(g, f, da, db, z, radius, height) {
  const high = Math.max(z, f.z), reach = high + (f.grounded ? 0.16 : 0)
  const floor = (a, b) => topAt(g, a, b, radius, high + height)
  // Older saves used a narrower footprint. Retreat into the current cell
  // if the new footprint clips an impassable tree or the edge of the map.
  if (!Number.isFinite(floor(f.a, f.b))) {
    f.a = Math.round(f.a)
    f.b = Math.round(f.b)
  }
  if (da && floor(f.a + da, f.b) <= reach) f.a += da
  if (db && floor(f.a, f.b + db) <= reach) f.b += db
  const ground = floor(f.a, f.b)
  // A build or upgrade can add geometry around an existing player.
  return ground > reach ? topAt(g, f.a, f.b, radius) : ground
}
