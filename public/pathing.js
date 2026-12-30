import { isHidden } from './explore.js'
import {
  registerLayout, edgeOpen, sweep, reachablePoint, walker, towerFree, staticTileObstacles,
  directedEdge, geometryRevision,
} from './navigation.js'
import { resolveMovementProfile, resolveRaiderProfile, profileSignature } from './movement.js'
import { traceMovement } from './voxel-world.js'
import { soilStateSignature } from './soil-ground.js'
import { rules, structure } from './config.js'
import {
  position, sectorStart, sectorOf, W, H, WOODS, END, x, y, fieldCell, fieldMargin, fieldTile, areaAt,
  mapAt, localTile, treeAt, localTree, sectorEnd, yardBarricadeAt, worldRevision,
  boardHeight, boardTiles, boardRow, isGreatwood, isThreeWatches, isForestBoard,
} from './world.js'

let routeCost = new Float64Array(0)
let routeAccessible = new Int8Array(0)
const staticRouteCache = new WeakMap()

function routeGeometry(g, profile = null) {
  let cache = staticRouteCache.get(g)
  const sig = profileSignature(profile)
  const geometryRev = geometryRevision(g)
  const soilSig = soilStateSignature(g)
  if (!cache || cache.revision !== worldRevision() || cache.seed !== g.seed ||
      cache.mode !== g.mode || cache.area !== g.area || cache.depth !== g.depth ||
      cache.discovered !== g.discovered || cache.firstCamp !== g.firstCamp ||
      cache.routeVersion !== g.routeVersion || cache.frontier !== g.frontier ||
      cache.width !== g.width || cache.blocks !== g.blocks ||
      cache.blocksLength !== g.blocks?.length || cache.savedLanes !== g.savedLanes ||
      cache.branch !== g.branch || cache.branchVersion !== g.branchVersion ||
      cache.light !== g.light || cache.profileSig !== sig ||
      cache.soilSig !== soilSig ||
      cache.geometryRevision !== geometryRev) {
    const width = g.width ?? W
    const size = isForestBoard(g) ? boardTiles(g) : width * (H + 2 * WOODS)
    cache = {
      revision: worldRevision(), seed: g.seed, mode: g.mode, area: g.area, depth: g.depth,
      discovered: g.discovered, firstCamp: g.firstCamp, routeVersion: g.routeVersion,
      frontier: g.frontier, width, blocks: g.blocks, blocksLength: g.blocks?.length,
      savedLanes: g.savedLanes, branch: g.branch, branchVersion: g.branchVersion,
      light: g.light, profile, profileSig: sig, geometryRevision: geometryRev, soilSig,
      playerOpen: new Uint8Array(size),
      raiderOpen: new Uint8Array(size),
      boxes: new Array(size),
      barricades: null,
      moveCosts: new Map(),
    }
    staticRouteCache.set(g, cache)
  }
  return cache
}

function buildTileGeometry(g, cache, i) {
  const width = cache.width
  const map = mapAt(g, i)
  const local = localTile(g, i)
  if (isForestBoard(g)) {
    const tree = localTree(map, local)
    const camp = map.camp
    const a = i % width - camp?.a, b = Math.floor(i / width) - camp?.b
    const boxes = tree ? null : camp && a >= 0 && a < camp.width && b >= 0 && b < H
      ? staticTileObstacles(g, i, 'camp', 5, a, b, map, local, cache.profile) : []
    const blocked = boxes === null
    cache.boxes[i] = boxes
    cache.playerOpen[i] = blocked ? 2 : 1
    cache.raiderOpen[i] = blocked || !!map.trail?.[local] ? 2 : 1
    return
  }
  const sector = sectorOf(g, i)
  const area = g.mode === 'journey' ? areaAt(sector, g) : g.area
  const depth = g.mode === 'journey' ? sector : g.depth ?? sector
  const localA = x(i, width) - x(sectorStart(g, sector), width)
  const row = y(i, width)
  const tree = g.maulBoard ? treeAt(g, i) : localTree(map, local)
  const obstacles = tree ? null : staticTileObstacles(g, i, area, sector, localA, row, map, local, cache.profile)
  const blocked = obstacles === null
  cache.boxes[i] = blocked ? null : obstacles
  cache.playerOpen[i] = blocked ? 2 : 1
  const raiderBlocked = blocked ||
    (g.routeVersion && depth === 9 && row < 7) ||
    (area === 'ravine' && !map.lane?.[local])
  cache.raiderOpen[i] = raiderBlocked ? 2 : 1
  if (g.routeVersion && area === 'forest' && depth === 7) {
    const barricade = yardBarricadeAt(localA, row)
    if (barricade) {
      cache.barricades ??= new Map()
      cache.barricades.set(i, barricade)
    }
  }
}

// Every tower blocks raiders. Players can cross runes. A raised Halyards
// barricade blocks lane raiders only, never the defenders' walk route.
export function routeFor(g, towers, goal, player = false, options = {}) {
  const { ignoreFog = false } = options ?? {}
  const explicit = options?.profile !== undefined
  const profile = explicit
    ? resolveMovementProfile(g, null, options.profile)
    : player ? resolveMovementProfile(g, null, undefined) : resolveRaiderProfile(g)
  return buildRoute(g, towers, goal, player, !player, false, ignoreFog, profile)
}

function buildRoute(g, towers, goal, player, barricades, ignoreTowers = false, ignoreFog = false, profile = null) {
  const width = g.width
  const height = boardHeight(g)
  const margin = player ? fieldMargin(g) : 0
  const next = Array(width * (height + 2 * margin)).fill(-1)
  if (goal < 0 || goal >= next.length || (player && (!fieldTile(g, goal) || (!ignoreFog && isHidden(g, goal))))) return next
  next[goal] = goal
  const queue = [goal]
  // Reserve finished posts during construction so a walker cannot be trapped
  // when the model grows to full height. Snapshot ranks for cached previews.
  const overlay = new Map(towers.map(({ i, type, level }) => [i, { i, type, level }]))
  registerLayout(next, overlay, profile)
  const blocked = new Set(ignoreTowers ? [] : towers.filter(t => !player || structure(t) !== 'rune').map(t => t.i))
  const edges = new Map()
  for (const u of [...(g.units ?? []), ...(g.allies ?? [])])
    if (u.structure && u.i != null) blocked.add(u.i)
  const raisedFlags = barricades
    ? new Set((g.light?.sites ?? []).filter(s => s.powered).map(s => s.name))
    : null
  // Relax distances backwards from the keep. Revisit a tile if a shorter
  // approach turns up. Integer costs keep equal-length ties deterministic.
  const len = next.length
  if (routeCost.length < len) {
    routeCost = new Float64Array(len)
    routeAccessible = new Int8Array(len)
  }
  const cost = routeCost
  const accessible = routeAccessible
  cost.fill(Infinity, 0, len)
  accessible.fill(0, 0, len)
  cost[goal] = 0
  const geometry = routeGeometry(g, profile)
  const openStatus = player ? geometry.playerOpen : geometry.raiderOpen
  const outerStart = width * (isForestBoard(g) ? height : H)
  function open(i) {
    if (i >= outerStart && (!fieldTile(g, i) || (player && !ignoreFog && isHidden(g, i)))) return false
    if (i < outerStart && player && !ignoreFog && isHidden(g, i)) return false
    if (!accessible[i]) {
      let status = openStatus[i]
      if (!status) {
        buildTileGeometry(g, geometry, i)
        status = openStatus[i]
      }
      let clear = status === 1 && !blocked.has(i)
      if (clear && raisedFlags?.size && geometry.barricades) {
        const barricade = geometry.barricades.get(i)
        if (barricade && raisedFlags.has(barricade.flag)) clear = false
      }
      if (clear && !ignoreTowers) {
        const tower = overlay.get(i)
        if (tower && !towerFree(tower, edges, i, profile, geometryRevision(g))) clear = false
      }
      if (clear) {
        const boxes = geometry.boxes[i]
        if (boxes?.length) {
          let list = edges.get(i)
          if (!list) edges.set(i, list = [])
          for (const box of boxes) list.push(box)
        }
      }
      accessible[i] = clear ? 1 : -1
    }
    return accessible[i] > 0
  }
  function visit(i, n, length) {
    let extra = 0
    if (profile) {
      const key = n + '>' + i
      let cached = geometry.moveCosts.get(key)
      if (cached === undefined) {
        const value = directedEdge(g, n, i, profile, { body: walker })
        cached = value === null ? -1 : value
        geometry.moveCosts.set(key, cached)
      }
      if (cached < 0) return
      extra = cached
    }
    const d = cost[i] + length + extra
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
    const i = queue[q], col = x(i, width), row = boardRow(g, i)
    const left = col > 0 && open(i - 1)
    const right = col < width - 1 && open(i + 1)
    const above = row === 0 && margin ? next.length - width + col : i - width
    const below = row === -1 ? col : i + width
    const up = row > -margin && open(above)
    const down = row < height + margin - 1 && open(below)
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
export function raiderRouteFor(g, towers = g.towers, goal = sectorEnd(g), profileMode) {
  const profile = (profileMode === undefined ? resolveRaiderProfile(g) : null) ??
    resolveMovementProfile(g, null, profileMode)
  const next = routeFor(g, towers, goal, false, { profile })
  const depth = g.mode === 'journey' ? g.frontier : g.depth ?? 1
  const yard = g.routeVersion && depth === 7 && goal === sectorEnd(g)
  if (!yard || next[sectorStart(g)] >= 0) return { next, breach: false }
  const breach = buildRoute(g, towers, goal, false, true, true, false, profile)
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
  } else if (isForestBoard(g)) syncRouteUnits(g, route.next)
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
function routeSignature(g, goal, towers, ignoreFog = false, profile = null) {
  const blocked = []
  for (const t of towers) blocked.push(t.i + '/' + t.type + '/' + (t.level ?? 0))
  const units = g.units ?? []
  for (let i = 0; i < units.length; i++) {
    const u = units[i]
    if (u.structure && u.i != null)
      blocked.push(u.i + '/' + u.structure + '/' + (u.a ?? '') + '/' + (u.b ?? ''))
  }
  const allies = g.allies ?? []
  for (let i = 0; i < allies.length; i++) {
    const u = allies[i]
    if (u.structure && u.i != null)
      blocked.push(u.i + '/' + u.structure + '/' + (u.a ?? '') + '/' + (u.b ?? ''))
  }
  blocked.sort()
  return [
    goal, g.width ?? W, g.mode ?? '', g.seed ?? 0, g.frontier ?? 1, g.depth ?? 1,
    g.area ?? '', g.discovered ?? '', g.firstCamp ?? '', g.routeVersion, g.light?.location,
    g.branch ?? '', g.branchVersion ?? '', ignoreFog ? 1 : 0,
    geometryRevision(g), soilStateSignature(g), profileSignature(profile),
    g.blocks ? g.blocks.join(',') : '',
    g.savedLanes ? JSON.stringify(g.savedLanes) : '',
    JSON.stringify(g.exploration?.explored), blocked.join(','),
  ].join('|')
}

export function walkRoute(g, goal = sectorEnd(g), towers = g.towers, ignoreFog = isForestBoard(g), options) {
  const requested = options && typeof options === 'object' && !Array.isArray(options) &&
    Object.hasOwn(options, 'profile') ? options.profile : options
  const profile = resolveMovementProfile(g, null, requested)
  let cache = routeCache.get(g)
  if (!cache || cache.rules !== rules) {
    routeCache.set(g, cache = new Map())
    cache.rules = rules
  }
  const key = routeSignature(g, goal, towers, ignoreFog, profile)
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const next = routeFor(g, towers, goal, true, { ignoreFog, profile })
  if (cache.size >= 64) cache.delete(cache.keys().next().value)
  cache.set(key, next)
  return next
}

export function playerRoute(g, towers = g.towers, goal = sectorEnd(g), options) {
  return walkRoute(g, goal, towers, undefined, options)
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
export function clearPath(u, [a, b], paths, g, profileMode) {
  const width = g.width
  const profile = resolveMovementProfile(g, null, profileMode)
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
  if (profile) {
    const trace = traceMovement(g, u.a, u.b, a, b, walker.radius, walker.height, profile)
    if (trace.blocked) return false
  }
  return sweep(g, paths, u.a, u.b, a, b, profileMode) === 1
}

export function roadRoute(g) {
  const route = [sectorStart(g)]
  for (let n = 0; n < boardTiles(g); n++) {
    const at = route[route.length - 1]
    if (at === sectorEnd(g)) break
    const next = g.next[at]
    if (!Number.isInteger(next) || next < 0 || next === at || route.includes(next)) break
    route.push(next)
  }
  return route
}

// Hero pulls follow the route toward a point. Grenades push toward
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
