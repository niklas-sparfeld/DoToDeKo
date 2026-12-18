import { isHidden } from './explore.js'
import { registerLayout, tileOpen, edgeOpen, sweep, reachablePoint, walker } from './navigation.js'
import { rules, structure } from './config.js'
import {
  position, sectorStart, sectorOf, W, H, END, x, y, fieldCell, fieldMargin, fieldTile, areaOf, treeAt, laneAt, sectorEnd, yardBarricadeAt,
} from './world.js'

// Every tower blocks raiders. Players can cross runes. A raised Halyards
// barricade blocks lane raiders only, never the defenders' walk route.
export function routeFor(g, towers, goal, player = false) {
  return buildRoute(g, towers, goal, player, !player)
}

function buildRoute(g, towers, goal, player, barricades, ignoreTowers = false) {
  const width = g.width
  const margin = player ? fieldMargin(g) : 0
  const next = Array(width * (H + 2 * margin)).fill(-1)
  if (goal < 0 || goal >= next.length || (player && (!fieldTile(g, goal) || isHidden(g, goal)))) return next
  next[goal] = goal
  const queue = [goal]
  // Reserve finished posts during construction so a walker cannot be trapped
  // when the model grows to full height. Snapshot ranks for cached previews.
  const overlay = new Map(towers.map(({ i, type, level }) => [i, { i, type, level }]))
  registerLayout(next, overlay)
  const blocked = new Set(ignoreTowers ? [] : towers.filter(t => !player || structure(t) !== 'rune').map(t => t.i))
  const edges = new Map()
  for (const u of [...(g.units ?? []), ...(g.allies ?? [])])
    if (u.structure && u.i != null) blocked.add(u.i)
  const raisedFlags = barricades
    ? new Set((g.light?.sites ?? []).filter(s => s.powered).map(s => s.name))
    : null
  // Relax distances backwards from the keep. Revisit a tile if a shorter
  // approach turns up. Integer costs keep equal-length ties deterministic.
  const cost = new Float64Array(next.length).fill(Infinity)
  cost[goal] = 0
  const accessible = new Int8Array(next.length)
  function open(i) {
    if (i >= width * H && (!fieldTile(g, i) || isHidden(g, i))) return false
    if (!accessible[i]) {
      const area = areaOf(g, i), sector = sectorOf(g, i)
      const depth = g.mode === 'journey' ? sector : g.depth ?? sector
      const localA = x(i, width) - x(sectorStart(g, sector), width)
      const row = y(i, width)
      const yard = g.routeVersion && area === 'forest' && depth === 7
      const barricade = yard && raisedFlags?.size ? yardBarricadeAt(localA, row) : null
      const closed = !!barricade && raisedFlags.has(barricade.flag)
      const clear = (player || !g.routeVersion || depth !== 9 || row >= 7) && !blocked.has(i) && !treeAt(g, i) &&
        !closed && (player || area !== 'ravine' || laneAt(g, i)) &&
        tileOpen(g, i, area, sector, localA, row, ignoreTowers ? null : overlay.get(i), edges)
      accessible[i] = clear ? 1 : -1
    }
    return accessible[i] > 0
  }
  function visit(i, n, length) {
    const d = cost[i] + length
    if (d >= cost[n] || edges.size && !edgeOpen(edges, i, n, width)) return
    cost[n] = d
    next[n] = i
    queue.push(n)
  }
  if (!open(goal)) {
    next[goal] = -1
    return next
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], col = x(i, width), row = y(i, width)
    const left = col > 0 && open(i - 1)
    const right = col < width - 1 && open(i + 1)
    const above = row === 0 && margin ? next.length - width + col : i - width
    const below = row === -1 ? col : i + width
    const up = row > -margin && open(above)
    const down = row < H + margin - 1 && open(below)
    if (left) visit(i, i - 1, 1000)
    if (right) visit(i, i + 1, 1000)
    if (up) visit(i, above, 1000)
    if (down) visit(i, below, 1000)
    // Both sides of the corner must be clear for a raider to fit.
    if (player) continue
    if (up && left && open(i - width - 1)) visit(i, i - width - 1, 1414)
    if (up && right && open(i - width + 1)) visit(i, i - width + 1, 1414)
    if (down && left && open(i + width - 1)) visit(i, i + width - 1, 1414)
    if (down && right && open(i + width + 1)) visit(i, i + width + 1, 1414)
  }
  return next
}

export const towerAt = (g, i) => Number.isInteger(i) ? g?.towers?.find(t => t.i === i) : null

// Halyards normally keeps a barricade-aware road open. If raised barricades
// and new towers do close every road, keep the real route empty for placement
// checks and give raiders a breach route through the blocking towers instead.
export function raiderRouteFor(g, towers = g.towers, goal = sectorEnd(g)) {
  const next = routeFor(g, towers, goal, false)
  const depth = g.mode === 'journey' ? g.frontier : g.depth ?? 1
  const yard = g.routeVersion && depth === 7 && goal === sectorEnd(g)
  if (!yard || next[sectorStart(g)] >= 0) return { next, breach: false }
  const breach = buildRoute(g, towers, goal, false, true, true)
  return breach[sectorStart(g)] >= 0 ? { next: breach, breach: true } : { next, breach: false }
}

function syncRouteUnits(g, next) {
  for (const u of g.units) {
    if (u.task || u.structure || !Number.isInteger(u.i)) continue
    if (next[u.i] >= 0 && !towerAt(g, u.i) && u.to != null && u.to !== u.i &&
        next[u.to] >= 0 && !towerAt(g, u.to)) continue
    if (next[u.i] >= 0 && !towerAt(g, u.i)) {
      const step = next[u.i]
      u.to = towerAt(g, step) ? u.i : step
      u.p = 0
      continue
    }
    const a = x(u.i, g.width), b = y(u.i, g.width)
    const [na, nb] = closestGround(next, { a, b }, a, b, g)
    u.i = fieldCell(na, nb, g.width)
    const step = next[u.i]
    u.to = step >= 0 && !towerAt(g, step) ? step : u.i
    u.p = 0
  }
}

export function refreshRaiderRoute(g, towers = g.towers, goal = sectorEnd(g)) {
  const route = raiderRouteFor(g, towers, goal)
  g.next = route.next
  if (g.light?.location === 'yard') {
    g.light.breach = route.breach
    syncRouteUnits(g, route.next)
  }
  return route
}

export function stepLength(from, to, width) {
  const delta = Math.abs(to - from)
  return delta === width + 1 || delta === width - 1 ? Math.SQRT2 : 1
}

// Single-board compat helper for older callers.
export function route(towers, goal = END, area, player = false) {
  return routeFor({ mode: 'practice', area: area ?? 'forest', width: W, depth: 1, seed: 0 }, towers, goal, player)
}

const routeCache = new WeakMap()
function routeSignature(g, goal, towers) {
  const blocked = []
  for (const t of towers) blocked.push([t.i,t.type,t.level ?? 0].join('/'))
  for (const u of [...(g.units ?? []), ...(g.allies ?? [])])
    if (u.structure && u.i != null) blocked.push([u.i,u.structure,u.a,u.b].join('/'))
  blocked.sort()
  return [
    goal, g.width ?? W, g.mode ?? '', g.seed ?? 0, g.frontier ?? 1, g.depth ?? 1,
    g.area ?? '', g.discovered ?? '', g.firstCamp ?? '', g.routeVersion, g.light?.location,
    g.blocks ? g.blocks.join(',') : '',
    g.savedLanes ? JSON.stringify(g.savedLanes) : '',
    JSON.stringify(g.exploration?.explored), blocked.join(','),
  ].join('|')
}

export function walkRoute(g, goal = sectorEnd(g), towers = g.towers) {
  let cache = routeCache.get(g)
  if (!cache || cache.rules !== rules) {
    routeCache.set(g, cache = new Map())
    cache.rules = rules
  }
  const key = routeSignature(g, goal, towers)
  if (cache.has(key)) return cache.get(key)
  const next = routeFor(g, towers, goal, true)
  if (cache.size >= 64) cache.delete(cache.keys().next().value)
  cache.set(key, next)
  return next
}

export function playerRoute(g, towers = g.towers, goal = sectorEnd(g)) {
  return walkRoute(g, goal, towers)
}

// Project onto reachable tile interiors. Leave a small margin so rounding
// never puts the destination inside a wall. Prefer the nearer side on ties.
export function closestGround(paths, h, a, b, g) {
  const width = g.width
  let best = Infinity, approach = Infinity, goal = [h.a, h.b]
  const candidates = []
  for (let i = 0; i < paths.length; i++) {
    if (paths[i] < 0) continue
    const cx = x(i, width), cy = y(i, width)
    const u = Math.max(cx - 0.49, Math.min(a, cx + 0.49))
    const v = Math.max(cy - 0.49, Math.min(b, cy + 0.49))
    candidates.push({ cx, cy, u, v, d: Math.hypot(u-a,v-b) })
  }
  candidates.sort((p,q) => p.d-q.d)
  function consider(u,v) {
    const d = Math.hypot(u-a,v-b), walk = Math.hypot(u-h.a,v-h.b)
    if (d > best + 1e-9 || (d >= best - 1e-9 && walk >= approach)) return
    if (!reachablePoint(g, paths, u, v)) return
    goal = [u,v]
    best = d
    approach = walk
  }
  for (const {cx,cy,u,v,d} of candidates) {
    if (d > best + 1e-9) break
    consider(u,v)
    if (best <= d) continue
    const edge = 0.5-walker.radius
    const px = Math.max(cx-edge, Math.min(u,cx+edge)), py = Math.max(cy-edge, Math.min(v,cy+edge))
    consider(px,py)
    if (best <= Math.hypot(px-a,py-b)) continue
    // A solid corner inside an open tile may leave either axis clear.
    for (let k = -12; k <= 12; k++) {
      consider(cx+k/32,py)
      consider(px,cy+k/32)
    }
    consider(cx,cy)
  }
  return goal
}

// Test every grid boundary crossed by a straight segment, including both sides of corners.
export function clearPath(u, [a, b], paths, g) {
  const width = g.width
  const dx = a - u.a,
    dy = b - u.b
  const sx = Math.sign(dx),
    sy = Math.sign(dy)
  let i = u.i
  const end = fieldCell(a, b, width)
  if (end == null) return false
  while (i !== end) {
    const cx = x(i, width), cy = y(i, width)
    const tx = cx === x(end, width) ? Infinity : (cx + sx * 0.5 - u.a) / dx
    const ty = cy === y(end, width) ? Infinity : (cy + sy * 0.5 - u.b) / dy
    if (tx <= ty && paths[i + sx] < 0) return false
    if (ty <= tx && !(paths[fieldCell(cx, cy + sy, width)] >= 0)) return false
    i = fieldCell(cx + (tx <= ty ? sx : 0), cy + (ty <= tx ? sy : 0), width)
    if (!(paths[i] >= 0)) return false
  }
  return sweep(g, paths, u.a, u.b, a, b) === 1
}

export function roadRoute(g) {
  const route = [sectorStart(g)]
  for (let n = 0; n < g.width * H; n++) {
    const at = route[route.length - 1]
    if (at === sectorEnd(g)) break
    const next = g.next[at]
    if (!Number.isInteger(next) || next < 0 || next === at || route.includes(next)) break
    route.push(next)
  }
  return route
}

// Hero pulls follow the route toward a point. Trip Mines push toward
// the entrance. Neither can displace a marcher onto the keep tile.
export function displaceMarcher(g, u, tiles, point) {
  const route = roadRoute(g)
  if (route.length < 3) return
  const idx = route.indexOf(u.i)
  if (idx < 0 || idx >= route.length - 1) return
  const last = route.length - 2
  let target = 0, best = Infinity
  for (let k = 0; point && k <= last; k++) {
    const d = Math.hypot(x(route[k], g.width) - point[0], y(route[k], g.width) - point[1])
    if (d < best) {
      best = d
      target = k
    }
  }
  const p = Number.isFinite(u.p) ? Math.max(0, Math.min(0.9999, u.p)) : 0
  const distance = [0]
  for (let k = 1; k < route.length; k++)
    distance.push(distance[k - 1] + stepLength(route[k - 1], route[k], g.width))
  const current = distance[idx] + p * (distance[idx + 1] - distance[idx])
  let q = Math.max(0, Math.min(distance[last], current + Math.max(-tiles, Math.min(tiles, distance[target] - current))))
  // Check each traversed segment in order, including the fractional first
  // and last ones. A chord between endpoints would cut across maze corners.
  const direction = Math.sign(q - current)
  let [a,b] = position(u, g.width)
  let at = current
  for (let k = idx; direction && k >= 0 && k < route.length-1; k += direction) {
    const next = direction > 0 ? Math.min(q, distance[k+1]) : Math.max(q, distance[k])
    const f = (next-distance[k]) / (distance[k+1]-distance[k])
    const col = x(route[k], g.width), row = y(route[k], g.width)
    const endA = col + (x(route[k+1], g.width)-col)*f
    const endB = row + (y(route[k+1], g.width)-row)*f
    const hit = sweep(g, g.next, a, b, endA, endB)
    if (hit < 1) {
      q = at + (next-at)*Math.max(0, hit-1e-7)
      break
    }
    if (next === q) break
    at = next
    a = endA
    b = endB
  }
  const base = distance.findLastIndex(d => d <= q + 1e-9)
  u.i = route[base]
  const next = g.next[u.i] ?? route[base + 1]
  if (towerAt(g, next)) {
    u.to = u.i
    u.p = 0
  } else {
    u.to = next
    u.p = base >= last ? 0 : Math.max(0, Math.min(0.9999, (q - distance[base]) / (distance[base + 1] - distance[base])))
  }
  u.moving = false
}
