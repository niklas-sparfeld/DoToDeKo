import { x, boardRow, y, fieldCell, localTile, mapAt, sectorWidth, isRouteBoard } from './world.js'
import { maskAt } from './voxel-grid.js'
import { resolve, coverVolume, towerVolume, roadsideAt, traceMovement } from './voxel-world.js'
import { profileSignature } from './movement.js'
import { fixtureAt } from './light-models.js'

// Ground-snapped walkers share a narrow torso. Eight voxel steps clear the
// bank, low planks and sills. The surface grid itself is always walkable.
export const walker = { radius: 4/32, height: 20/32, step: 8/32 }
const projections = new WeakMap()
export const geometryRevision = g =>
  g?.geometryRevision ?? Math.max(
    g?.structureState?.revision ?? 0,
    g?.edits?.revision ?? 0,
    g?.range?.terrain?.revision ?? 0,
    g?.trench?.terrain?.revision ?? 0,
    g?.rangeGroundState?.revision ?? 0,
    g?.trenchGroundState?.revision ?? 0,
  )

// Merge identical horizontal runs on successive rows. This preserves holes
// between rune posts and makes an exact swept square test cheap.
function obstacles(tile, base, profile = null, revision = 0) {
  let levels = projections.get(tile)
  if (!levels) projections.set(tile, levels = new Map())
  const step = profile ? profile.maxUp : walker.step * 32
  const key = base + '|' + step + '|' + revision
  if (levels.has(key)) return levels.get(key)
  const bottom = base * 32 + step, top = (base + walker.height)*32
  const low = (-1 << bottom) & (-1 >>> Math.max(0, 32-top))
  const high = top > 32 ? -1 >>> (64-top) : 0
  const solid = (i,j) => (maskAt(tile.layers[0], i, j) & low) ||
    (high && (maskAt(tile.layers[1], i, j) & high))
  const boxes = []
  let previous = []
  for (let j = 0; j < 32; j++) {
    const row = []
    for (let i = 0; i < 32;) {
      if (!solid(i,j)) { i++; continue }
      const left = i++
      while (i < 32 && solid(i,j)) i++
      let box = previous.find(b => b.left === left && b.right === i)
      if (!box) {
        box = { left, right: i, near: j, far: j+1 }
        boxes.push(box)
      } else box.far++
      row.push(box)
    }
    previous = row
  }
  levels.set(key, boxes)
  return boxes
}

function centerFree(part, edges, i, base = 0, profile = null, revision = 0) {
  if (!part) return true
  const r = walker.radius * 32
  const boxes = obstacles(part, base, profile, revision)
  if (boxes.some(o => o.left < 16+r && o.right > 16-r && o.near < 16+r && o.far > 16-r)) return false
  if (boxes.length) {
    if (!edges.has(i)) edges.set(i, [])
    edges.get(i).push(...boxes)
  }
  return true
}

export function towerFree(tower, edges, i, profile = null, revision = 0) {
  return !tower || centerFree(towerVolume(tower), edges, i, 0, profile, revision)
}

// Static clearance used by the pathing cache. Returns null when the tile centre
// is blocked, otherwise the edge obstacles that affect swept movement.
export function staticTileObstacles(g, i, area, sector, localA, row, map, local, profile = null) {
  const boxes = []
  const revision = geometryRevision(g)
  const add = (part, base = 0) => {
    if (!part) return true
    const r = walker.radius * 32
    const list = obstacles(part, base, profile, revision)
    if (list.some(o => o.left < 16+r && o.right > 16-r && o.near < 16+r && o.far > 16-r)) return false
    for (const box of list) boxes.push(box)
    return true
  }
  const depth = g.mode === 'journey' ? sector : g.depth ?? sector
  const yard = isRouteBoard(g) && depth === 7 && area === 'forest'
  if ((area === 'camp' || yard) && !add(coverVolume(map?.camp?.width ?? sectorWidth(g, sector), yard, localA, row, map?.camp?.north ? 'north' : !!map?.camp))) return null
  if (area === 'ruins' || g.light && depth >= 6) {
    const id = local ?? localTile(g, i)
    map ??= mapAt(g, i)
    if (!add(fixtureAt(g, depth, id, map), (map.elevation[id] ?? 0) / 4)) return null
    const props = roadsideAt(map, id)
    if (props) for (const part of props) if (!add(part)) return null
  }
  return boxes
}

// The broad phase excludes trees, reservations and solid tower types in
// pathing. Ordinary crowns, lanterns and ruin lips do not reach the centre
// of the next tile. Verge trees leave the same clearance by construction.
export function tileOpen(g, i, area, sector, localA, row, tower, edges, map, local, profile = null) {
  const revision = geometryRevision(g)
  if (tower && !centerFree(towerVolume(tower), edges, i, 0, profile, revision)) return false
  const depth = g.mode === 'journey' ? sector : g.depth ?? sector
  const yard = isRouteBoard(g) && depth === 7 && area === 'forest'
  if ((area === 'camp' || yard) && !centerFree(coverVolume(sectorWidth(g, sector), yard, localA, row), edges, i, 0, profile, revision))
    return false
  if (area === 'ruins' || g.light && depth >= 6) {
    const id = local ?? localTile(g, i)
    map ??= mapAt(g, i)
    if (!centerFree(fixtureAt(g, depth, id, map), edges, i, (map.elevation[id] ?? 0)/4, profile, revision)) return false
    const props = roadsideAt(map, id)
    if (props?.some(p => !centerFree(p, edges, i, 0, profile, revision))) return false
  }
  return true
}

const layouts = new WeakMap()
export function registerLayout(paths, towers, profile = null) {
  layouts.set(paths, { towers, profile, tiles: new Map() })
}

// Coordinates are local to the source tile. A path owns the overlay that
// was used to compute it, including proposed towers absent from live state.
function volumes(g, paths, col, row, i, profile = null) {
  const view = layouts.get(paths)
  if (!view) return []
  const revision = geometryRevision(g)
  const key = i + '|' + profileSignature(profile) + '|' + revision
  if (view.tiles.has(key)) return view.tiles.get(key)
  const parts = []
  const base = resolve(g, col, row, parts, view.towers)
  const boxes = []
  for (const part of parts) boxes.push(...obstacles(part, base, profile, revision))
  if (parts.tower) boxes.push(...obstacles(parts.tower, 0, profile, revision))
  view.tiles.set(key, boxes)
  return boxes
}

// Slab clipping against the obstacle expanded by the torso. A tangent
// along an outside face is clear. Return the first contact in [0,1].
function contact(x, z, dx, dz, left, right, near, far) {
  if (!dx && (x <= left || x >= right) || !dz && (z <= near || z >= far)) return 1
  const a = dx ? ((dx > 0 ? left : right)-x)/dx : -Infinity
  const b = dz ? ((dz > 0 ? near : far)-z)/dz : -Infinity
  const c = dx ? ((dx > 0 ? right : left)-x)/dx : Infinity
  const d = dz ? ((dz > 0 ? far : near)-z)/dz : Infinity
  const entry = Math.max(0, a, b)
  return entry < Math.min(c,d,1) ? entry : 1
}

// Tiles with partially occupied centres or edges (rails, rune posts,
// roadside fences) also need clearance along the actual graph segment.
export function edgeOpen(edges, i, n, width, height) {
  if (!edges.has(i) && !edges.has(n)) return true
  const dx = x(n,width) - x(i,width), dz = y(n,width, height) - y(i,width, height)
  const r = walker.radius
  for (const tile of [i,n]) {
    const boxes = edges.get(tile)
    if (!boxes) continue
    const a = tile === i ? 0.5 : 0.5-dx, b = tile === i ? 0.5 : 0.5-dz
    for (const o of boxes)
      if (contact(a,b,dx,dz,o.left/32-r,o.right/32+r,o.near/32-r,o.far/32+r) < 1) return false
  }
  return true
}

export function sweep(g, paths, a, b, u, v, profileArg) {
  const view = layouts.get(paths)
  if (!view) return 1
  const profile = profileArg === undefined ? view.profile : profileArg
  const r = walker.radius, dx = u-a, dz = v-b
  let hit = 1
  for (let row = Math.floor(Math.min(b,v)+0.5-r); row <= Math.floor(Math.max(b,v)+0.5+r); row++) {
    for (let col = Math.floor(Math.min(a,u)+0.5-r); col <= Math.floor(Math.max(a,u)+0.5+r); col++) {
      const px = a-col+0.5, pz = b-row+0.5
      const t = contact(px,pz,dx,dz,-r,1+r,-r,1+r)
      if (t >= hit) continue
      const i = fieldCell(col,row,g.width, g.height)
      if (i == null || !(paths[i] >= 0)) hit = t
      else for (const o of volumes(g, paths, col, row, i, profile)) {
        hit = Math.min(hit, contact(px,pz,dx,dz,o.left/32-r,o.right/32+r,o.near/32-r,o.far/32+r))
      }
      if (!hit) return 0
    }
  }
  return hit
}

export const pointOpen = (g, paths, a, b, profile) => sweep(g, paths, a,b,a,b, profile) === 1

// A clear endpoint can still sit behind a post within its own tile.
export const reachablePoint = (g, paths, a, b, profile) =>
  pointOpen(g, paths, a, b, profile) && sweep(g, paths, Math.round(a), Math.round(b), a, b, profile) === 1

export const overlapsSite = (u, i, width, height) =>
  Math.abs(u.a - x(i, width)) < 0.5 + walker.radius && Math.abs(u.b - y(i, width, height)) < 0.5 + walker.radius

export function slide(g, paths, u, a, b, profile) {
  const t = sweep(g, paths, u.a,u.b,a,b, profile)
  if (t === 1) { u.a = a; u.b = b; return }
  const f = Math.max(0, t-1e-7)
  u.a += (a-u.a)*f
  u.b += (b-u.b)*f
  if (sweep(g,paths,u.a,u.b,a,u.b, profile) === 1) u.a = a
  if (sweep(g,paths,u.a,u.b,u.a,b, profile) === 1) u.b = b
}

// Directed terrain crossing from one tile to an adjacent one. Returns null
// when the body cannot cross or cannot fit at the far support, otherwise the
// nonnegative extra distance in thousandths of a tile. Optional open/edges
// checks add the caller's live clearance and diagonal corner rules without
// charging either alternative side route.
export function directedEdge(g, from, to, profile, options = {}) {
  if (!profile || !Number.isInteger(from) || !Number.isInteger(to) || from === to) return null
  const width = g.width ?? 31
  const fromA = x(from, width), fromB = boardRow(g, from)
  const toA = x(to, width), toB = boardRow(g, to)
  const dx = toA - fromA, dy = toB - fromB
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || !dx && !dy) return null
  if (dx && dy) {
    const sideA = from + dx, sideB = from + dy * width
    if (options.open && (!options.open(sideA) || !options.open(sideB))) return null
    if (options.edges) {
      if (!edgeOpen(options.edges, from, sideA, width, g.height) || !edgeOpen(options.edges, from, sideB, width, g.height))
        return null
    }
  }
  if (options.edges && !edgeOpen(options.edges, from, to, width, g.height)) return null
  if (options.open && !options.open(to)) return null
  const body = options.body ?? walker
  const trace = traceMovement(g, fromA, fromB, toA, toB, body.radius, body.height, profile)
  return trace.blocked ? null : trace.cost
}
