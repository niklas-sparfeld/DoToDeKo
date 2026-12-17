import { campHeight } from './camp.js'
import { structure } from './config.js'
import {
  W, H, END, x, y, cell, areaOf, treeAt, laneAt, sectorEnd,
} from './world.js'

// Every tower blocks raiders. Players can cross runes.
export function routeFor(g, towers, goal, player = false) {
  const width = g.width
  const next = Array(width * H).fill(-1)
  if (goal < 0 || goal >= width * H) return next
  next[goal] = goal
  const queue = [goal]
  const blocked = new Set(towers.map(t => t.i))
  if (player) {
    for (const u of [...(g.units ?? []), ...(g.allies ?? [])])
      if (u.structure && u.i != null) blocked.add(u.i)
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], col = x(i, width), row = y(i, width)
    const neighbors = []
    if (col > 0) neighbors.push(i - 1)
    if (col < width - 1) neighbors.push(i + 1)
    if (row > 0) neighbors.push(i - width)
    if (row < H - 1) neighbors.push(i + width)
    for (const n of neighbors) {
      if (next[n] !== -1 || blocked.has(n)) continue
      const area = areaOf(g, n)
      if (area === 'camp' && campHeight(x(n, width) % W, y(n, width))) continue
      if (!player && area === 'ravine' && !laneAt(g, n)) continue
      if (treeAt(g, n)) continue
      next[n] = i
      queue.push(n)
    }
  }
  return next
}

// Single-board compat helper for older callers.
export function route(towers, goal = END, area, player = false) {
  return routeFor({ mode: 'practice', area: area ?? 'forest', width: W, depth: 1, seed: 0 }, towers, goal, player)
}

export function walkRoute(g, goal = sectorEnd(g), towers = g.towers) {
  return routeFor(g, towers.filter(t => structure(t) !== 'rune'), goal, true)
}

export function playerRoute(g, towers = g.towers, goal = sectorEnd(g)) {
  return walkRoute(g, goal, towers)
}

// Project onto reachable tile interiors. Leave a small margin so rounding
// never puts the destination inside a wall. Prefer the nearer side on ties.
export function closestGround(paths, h, a, b, g) {
  const width = g.width
  let best = Infinity, approach = Infinity, goal = [h.a, h.b]
  for (let i = 0; i < paths.length; i++) {
    if (paths[i] < 0) continue
    const cx = x(i, width), cy = y(i, width)
    const u = Math.max(cx - 0.49, Math.min(a, cx + 0.49))
    const v = Math.max(cy - 0.49, Math.min(b, cy + 0.49))
    const d = Math.hypot(u - a, v - b)
    const walk = Math.hypot(u - h.a, v - h.b)
    if (d < best - 1e-9 || (Math.abs(d - best) <= 1e-9 && walk < approach)) {
      goal = [u, v]
      best = d
      approach = walk
    }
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
  const end = cell(a, b, width)
  while (i !== end) {
    const cx = x(i, width), cy = y(i, width)
    const tx = cx === x(end, width) ? Infinity : (cx + sx * 0.5 - u.a) / dx
    const ty = cy === y(end, width) ? Infinity : (cy + sy * 0.5 - u.b) / dy
    if (tx <= ty) {
      if (paths[i + sx] < 0) return false
      i += sx
    }
    if (ty <= tx) {
      if (paths[i + sy * width] < 0) return false
      i += sy * width
    }
    if (paths[i] < 0) return false
  }
  return true
}
