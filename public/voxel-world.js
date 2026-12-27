import { W, H, x, y, worldCell, fieldCell, localTree, localTile, mapAt, pads, hashSeed,
  regionX, yardBarricadeAt, yardBarricadeRaised, yardBarricadeHeight, isGreatwood, isThreeWatches, isForkedPath, isIronwood, isForestBoard, isForestMap } from './world.js'
import { terrainBase, terrainGrid } from './terrain.js'
import { treeModel, roadside, trailMarker, sunkenBoardwalk, sunkenPad } from './land-models.js'
import { ruinVolume } from './ruin-volume.js'
import { fixtureAt } from './light-models.js'
import { ruinFootprint } from './expedition.js'
import { rules } from './config.js'
import { tower, towerScale, landmarkModel, barricadeModel } from './voxel-models.js'
import { campModels, yardModels } from './cover-models.js'
import { rangeModels, rangeStaticModels } from './range-models.js'
import { SPRENGLPATZ_VERSION, isSprengplatz } from './world-policy.js'
import { compile, columnTop, columnCeiling, tiltedBox, traceGround, grid, enter, crossing, traceTile } from './voxel-grid.js'
import { crossing as stepCrossing, resolveMovementProfile, validMovementDebt } from './movement.js'

const towers = new WeakMap(), clearings = new Map()
const rangeVolumes = new Map()
const rangeStaticVolumes = new Map()
const rangeGroundGrid = new Uint8Array(1024)
const rangeGroundTile = Object.freeze({ parts: [], base: 0, grid: rangeGroundGrid })
export function rangeVolume(version = SPRENGLPATZ_VERSION) {
  if (!rangeVolumes.has(version)) {
    rangeVolumes.set(version, compile(box => {
      const add = (x, y, z, w, h, d, color) => box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color)
      rangeModels(add)
    }, W))
  }
  return rangeVolumes.get(version)
}
export function rangeStaticVolume(version = SPRENGLPATZ_VERSION) {
  if (!rangeStaticVolumes.has(version)) {
    rangeStaticVolumes.set(version, compile(box => {
      const add = (x, y, z, w, h, d, color) => box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color)
      rangeStaticModels(add)
    }, W))
  }
  return rangeStaticVolumes.get(version)
}
export function towerVolume(t) {
  const model = rules.towers[t.type]
  if (!towers.has(model)) towers.set(model, new Map())
  const cache = towers.get(model), key = (t.level ?? 0) * 2 + Number(!!t.building) + '/' + (t.branch ?? '')
  if (!cache.has(key)) {
    const scale = towerScale(t)
    cache.set(key, compile(box => tower((x, y, z, w, h, d, color) =>
      box(x, y * scale, z, w, h * scale, d, color), model, t.level ?? 0, t.branch ?? null)).get(0))
  }
  return cache.get(key)
}

export function coverVolume(width, yard, col, row, gateSide = false) {
  const key = gateSide ? gateSide : yard ? 'yard' : width
  if (!clearings.has(key)) {
    clearings.set(key, compile(box => {
      const add = (x, y, z, w, h, d, color) => box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color)
      if (yard) yardModels(add)
      else campModels(width, add, undefined, gateSide)
    }, width))
  }
  return clearings.get(key).get(row * width + col)
}

const landmarks = new Map()
function landmarkVolume(u, col, row) {
  if (!landmarks.has(u.structure))
    landmarks.set(u.structure, compile(box => landmarkModel(box, u.structure === 'Nexus', '#3efae5'), 3))
  return landmarks.get(u.structure).get((row - u.b) * 3 + col - u.a)
}

const fence = compile(box => barricadeModel((color, y, z, w, h, d, angle) =>
  tiltedBox(box, color, y * 32, z * 32, w * 32, h * 32, d * 32, angle), yardBarricadeHeight)).get(0)

// The largest crown and landmark extend into the next tile. Cache source
// models separately from their attachment lists so seams can change live.
const sectors = new Map()
function sector(g, map) {
  const ruins = !isForestBoard(g) && g.discovered != null && map.depth <= 3
  let cache = sectors.get(map)
  if (!cache || cache.ruins !== ruins) {
    if (sectors.size >= 8) sectors.delete(sectors.keys().next().value)
    sectors.set(map, cache = { ruins, footprint: ruins ? ruinFootprint(g, map.depth) : [], trees: [], tiles: [] })
  }
  return cache
}

function treesAt(map, cache, col, row, list) {
  const width = map.width ?? W, height = map.height ?? H
  for (let b = row - 1; b <= row + 1; b++) {
    for (let a = col - 1; a <= col + 1; a++) {
      const id = fieldCell(a, b, width, height)
      if (id == null || !localTree(map, id)) continue
      const model = cache.trees[id] ??= compile(box => treeModel(map, id, cache.footprint, box), 3, true)
      const part = model.get((row - b) * 3 + col - a)
      if (part) list.push(part)
    }
  }
}

const roads = new WeakMap()
const towerLookup = new WeakMap()
const marker = compile(trailMarker, 3)
export function roadsideAt(map, id) {
  if (map.area !== 'ruins' || id >= W * H) return
  const row = y(id)
  if (row >= 8 && row <= 12) return
  if (!roads.has(map)) roads.set(map, { tiles: [], models: [] })
  const { tiles, models } = roads.get(map)
  if (tiles[id] === undefined) {
    const parts = []
    for (let a = Math.max(0, x(id)-1); a <= Math.min(W-1, x(id)+1); a++) {
      const source = row*W + a
      if (map.tree[source]) continue
      const volumes = models[source] ??= compile(box => roadside(map, source, box, undefined, () => {}), 3)
      const part = volumes.get(x(id)-a)
      if (part) parts.push(part)
    }
    tiles[id] = parts
  }
  return tiles[id]
}

function staticTile(map, cache, id) {
  if (cache.tiles[id]) return cache.tiles[id]
  const width = map.width ?? W
  const col = x(id, width), row = isForestMap(map) ? Math.floor(id / width) : y(id, width), parts = []
  treesAt(map, cache, col, row, parts)
  const site = cache.footprint
  if (site.length && Math.abs(x(site[0])-col) <= 2 && Math.abs(y(site[0])-row) <= 2) {
    cache.ruin ??= ruinVolume(map.depth, site.length === 4, Math.max(...site.map(i => terrainBase(map, i))))
    const ruin = cache.ruin.get(id-site[0])
    if (ruin) parts.push(ruin)
  }
  if (map.explore) for (const { entrance } of map.explore.sites) {
    if (y(entrance) !== row) continue
    const part = marker.get(col - x(entrance))
    if (part) parts.push(part)
  }
  const props = roadsideAt(map, id)
  if (props) parts.push(...props)
  if (map.area === 'ruins' && !isForestMap(map)) {
    if (row >= 9 && row <= 11) {
      const walk = compile(box => sunkenBoardwalk(box, hashSeed(map.seed, 0x706c616e, col)), 3)
      const plank = walk.get((row - 10) * 3)
      if (plank) parts.push(plank)
    }
    if (pads.includes(id)) parts.push(compile(sunkenPad).get(0))
  }
  const tile = { parts, base: terrainBase(map, id) / 32 }
  if (map.area === 'camp') {
    const col = x(id), row = y(id)
    tile.camp = [coverVolume(2 * W, false, col, row), coverVolume(2 * W, false, col + W, row)]
  }
  return cache.tiles[id] = tile
}

export function resolve(g, col, row, out, overlay) {
  out.length = 0
  out.tower = null
  out.landmarks = null
  const i = worldCell(g, col, row)
  if (i == null) return Infinity
  const map = mapAt(g, i), id = localTile(g, i), depth = map.depth
  const mapDepth = depth
  if (isSprengplatz(g)) {
    const col = x(id, W), row = Math.floor(id / W)
    const part = rangeStaticVolume(g.range?.version ?? SPRENGLPATZ_VERSION).get(row * W + col)
    if (part) out.push(part)
    const structure = g.structureState ?? null
    if (structure?.partsAt) for (const live of structure.partsAt(col, row)) out.push(live)
    out.tower = null
    out.landmarks = null
    out.building = null
    out.sectorMap = map
    out.id = id
    out.tile = rangeGroundTile
    return 0
  }
  const tile = staticTile(map, sector(g, map), id)
  for (const part of tile.parts) out.push(part)
  const width = g.width ?? W
  const local = isForestBoard(g) ? col : col % W
  if (isForestBoard(g)) {
    const camp = map.camp
    if (camp && col >= camp.a && col < camp.a + camp.width) {
      const cover = coverVolume(camp.width, false, col - camp.a, row - camp.b, camp.north ? 'north' : true)
      if (cover) out.push(cover)
    }
  } else if (map.area === 'camp') {
    if (local === 0 || local === W - 1) {
      const shift = local ? 1 : -1
      const neighbor = worldCell(g, col + shift, row)
      if (neighbor != null) {
        const other = mapAt(g, neighbor)
        treesAt(other, sector(g, other), local - shift * W, row, out)
      }
    }
    const a = col - regionX(depth, g.frontier ?? 1, g)
    const coverIndex = a >= W ? 1 : 0
    const cover = tile.camp?.[coverIndex]
    if (cover) out.push(cover)
  } else {
    const fixture = fixtureAt(g, mapDepth, id, map)
    if (fixture) out.push(fixture)
    if (local === 0 || local === W - 1) {
      const shift = local ? 1 : -1
      const neighbor = worldCell(g, col + shift, row)
      if (neighbor != null) {
        const other = mapAt(g, neighbor)
        treesAt(other, sector(g, other), local - shift * W, row, out)
      }
    }
    const yard = g.routeVersion && map.area === 'forest' && mapDepth === 7
    if (yard) {
      const a = col - regionX(depth, g.frontier ?? 1, g)
      const cover = coverVolume(W, yard, a, row)
      if (cover) out.push(cover)
      if (!overlay && yardBarricadeRaised(g, yardBarricadeAt(a, row))) out.push(fence)
    }
    if (map.area === 'ruins') {
      for (const team of [g.allies, g.units]) for (const u of team ?? []) {
        if (!u.structure || Math.abs(col - u.a) > 1 || Math.abs(row - u.b) > 1) continue
        const part = landmarkVolume(u, col, row)
        if (part) {
          out.landmarks ??= []
          out.landmarks[out.length] = u
          out.push(part)
        }
      }
    }
  }
  if (g.structureState?.partsAt) for (const part of g.structureState.partsAt(col, row)) out.push(part)
  let t
  if (overlay) t = overlay.get(i)
  else if (g.towers.length) {
    let lookup = towerLookup.get(g)
    if (!lookup || lookup.towers !== g.towers || lookup.length !== g.towers.length ||
        lookup.frontier !== g.frontier || lookup.width !== g.width || lookup.depth !== g.depth) {
      const tiles = new Map()
      for (const tower of g.towers) tiles.set(tower.i, tower)
      lookup = { towers: g.towers, length: g.towers.length, frontier: g.frontier, width: g.width, depth: g.depth, tiles }
      towerLookup.set(g, lookup)
    }
    t = lookup.tiles.get(i)
  }
  out.building = t
  if (t) out.tower = towerVolume(t)
  else {
    out.sectorMap = map
    out.id = id
    out.tile = tile
  }
  return tile.base
}

function relief(out) {
  if (out.tower) return null
  if (out.tile.grid === undefined) out.tile.grid = terrainGrid(out.sectorMap, out.id)
  return out.tile.grid
}

export function topAt(g, a, b, radius = 0, head = Infinity) {
  return footprint(g, a, b, radius, head)
}

// Camp relief never exceeds two voxels, well within a grounded stride.
// Avoid sampling the entire meadow while building the bot graph.
export function campOpen(g, a, b, radius, height) {
  return footprint(g, a, b, radius, height + 2 / 32, false, true) <= 0.16
}

const footprintOut = []
const uniformGrids = new WeakMap()
function uniformGrid(grid) {
  let result = uniformGrids.get(grid)
  if (result !== undefined) return result
  const value = grid[0]
  let same = true
  for (let i = 1; i < grid.length; i++) {
    if (grid[i] !== value) { same = false; break }
  }
  result = same ? { value } : null
  uniformGrids.set(grid, result)
  return result
}

function footprint(g, a, b, radius, head, ceiling = false, skipRelief = false, groundOnly = false) {
  const left = Math.floor(grid(a - radius)), right = Math.floor(grid(a + radius))
  const near = Math.floor(grid(b - radius)), far = Math.floor(grid(b + radius))
  const out = footprintOut
  let top = ceiling ? Infinity : -Infinity
  for (let row = near >> 5; row <= (far >> 5); row++) {
    for (let col = left >> 5; col <= (right >> 5); col++) {
      const da = Math.max(0, Math.abs(a - col) - 0.5)
      const db = Math.max(0, Math.abs(b - row) - 0.5)
      if (da * da + db * db > radius * radius) continue
      const base = resolve(g, col, row, out)
      if (!ceiling) top = Math.max(top, base)
      if (base === Infinity) continue
      const heights = ceiling || skipRelief ? null : relief(out)
      const uniform = heights && uniformGrid(heights)
      if (uniform) top = Math.max(top, base + uniform.value / 32)
      if (!out.length && !out.tower && (!heights || uniform)) continue
      if (groundOnly) {
        if (heights && !uniform) {
          const x = grid(a) - col * 32, z = grid(b) - row * 32
          for (let j = Math.max(0, near - row * 32); j <= Math.min(31, far - row * 32); j++) {
            const dz = Math.max(0, j - z, z - j - 1)
            for (let i = Math.max(0, left - col * 32); i <= Math.min(31, right - col * 32); i++) {
              const dx = Math.max(0, i - x, x - i - 1)
              if (dx * dx + dz * dz > (radius * 32) ** 2) continue
              top = Math.max(top, base + heights[j * 32 + i] / 32)
            }
          }
        }
        continue
      }
      const x = grid(a) - col * 32, z = grid(b) - row * 32
      for (let j = Math.max(0, near - row * 32); j <= Math.min(31, far - row * 32); j++) {
        const dz = Math.max(0, j - z, z - j - 1)
        for (let i = Math.max(0, left - col * 32); i <= Math.min(31, right - col * 32); i++) {
          const dx = Math.max(0, i - x, x - i - 1)
          if (dx * dx + dz * dz > (radius * 32) ** 2) continue
          if (ceiling) {
            for (const part of out) top = Math.min(top, columnCeiling(part, i, j, head))
            if (out.tower) top = Math.min(top, base + columnCeiling(out.tower, i, j, head - base))
          } else {
            if (heights && !uniform) top = Math.max(top, base + heights[j * 32 + i] / 32)
            for (const part of out) top = Math.max(top, columnTop(part, i, j, head))
            if (out.tower) top = Math.max(top, base + columnTop(out.tower, i, j, head - base))
          }
        }
      }
    }
  }
  return top
}

// Traverse whole tiles first. Only attached geometry needs voxel traversal.
// Return the first fraction along [from,to), or Infinity for clear sight.
// Optional query carries live object identities only during this trace.
// Terrain and unowned scenery win ties with an owned volume.
const raycastOut = []
export function raycast(g, from, to, query) {
  if (query) {
    query.owner = null
    query.ownerId = null
    query.face = null
    query.localCell = null
    query.cell = null
    query.revision = undefined
  }
  const x = from.a + 0.5, z = from.b + 0.5, y = from.z
  const dx = to.a - from.a, dz = to.b - from.b, dy = to.z - y
  let col = enter(x, dx), row = enter(z, dz), t = 0
  const out = raycastOut
  while (t < 1) {
    const a = crossing(col, x, dx), b = crossing(row, z, dz), end = Math.min(a, b, 1)
    const base = resolve(g, col, row, out)
    if (y + dy * t < base) return t
    let hit = dy < 0 ? (base - y) / dy : Infinity
    // No relief rises more than four voxels above a foundation.
    if (y + dy * (dy < 0 ? end : t) < base + 4 / 32) {
      const heights = relief(out)
      if (heights) hit = traceGround(heights,
        (x - col) * 32, (y - base) * 32, (z - row) * 32, dx * 32, dy * 32, dz * 32, t, end)
    }
    for (let i = 0; i < out.length; i++) {
      const part = out[i]
      const owner = out.landmarks?.[i]
      if (owner && owner === query?.ignore) continue
      const partQuery = query ? {} : null
      const tPart = traceTile(part, (x-col)*32, y*32, (z-row)*32, dx*32, dy*32, dz*32, t, end, partQuery)
      if (tPart < hit) {
        hit = tPart
        if (query) {
          query.owner = owner ?? part.ownerId ?? null
          query.ownerId = part.ownerId ?? (owner && typeof owner === 'object' ? owner.id ?? null : null)
          query.face = partQuery.face
          query.cell = partQuery.localCell
          query.localCell = part.toLocalCell ? part.toLocalCell(partQuery.localCell) : partQuery.localCell
          query.revision = part.revision
        }
      }
    }
    if (out.tower && out.building !== query?.ignore) {
      const partQuery = query ? {} : null
      const tTower = traceTile(out.tower, (x-col)*32, (y-base)*32, (z-row)*32, dx*32, dy*32, dz*32, t, end, partQuery)
      if (tTower < hit) {
        hit = tTower
        if (query) {
          query.owner = out.building
          query.face = partQuery.face
          query.cell = partQuery.localCell
          query.localCell = partQuery.localCell
        }
      }
    }
    if (hit < end) return hit
    t = end
    if (a === t) col += Math.sign(dx)
    if (b === t) row += Math.sign(dz)
  }
  return Infinity
}

// Terrain height only (no rigid geometry), in tile units.
export function groundFloor(g, a, b, radius = 0) {
  return footprint(g, a, b, radius, 0, false, false, true)
}

export const quantizeVoxels = height => Math.round(height * 32)

// Supported floor for a body footprint including low rigid surfaces up to a
// walkable rise above the terrain. Large heights remain rigid obstructions.
export function surfaceFloor(g, a, b, radius, height, profile) {
  const ground = groundFloor(g, a, b, radius)
  if (!Number.isFinite(ground)) return ground
  const head = ground + height + (profile ? profile.maxUp / 32 : 0)
  return topAt(g, a, b, radius, head)
}

export function headroomClear(g, a, b, radius, floor, height) {
  if (!Number.isFinite(floor)) return false
  const ceiling = footprint(g, a, b, radius, floor + height, true)
  return !Number.isFinite(ceiling) || ceiling + 1e-9 >= floor + height
}

// Trace supported-floor transitions along one horizontal segment in order.
// Returns ordered transitions with their extra step distance in thousandths.
export function traceMovement(g, fromA, fromB, toA, toB, radius, height, profile, startFloor = null) {
  const events = []
  const dx = toA - fromA, dy = toB - fromB
  const dist = Math.hypot(dx, dy)
  let startHeight = startFloor
  if (startHeight == null) startHeight = surfaceFloor(g, fromA, fromB, radius, height, profile)
  if (!Number.isFinite(startHeight)) return { blocked: true, cost: 0, events, floor: startHeight, floorVoxel: null }
  const startVoxel = quantizeVoxels(startHeight)
  if (dist <= 1e-12)
    return { blocked: false, cost: 0, events, floor: startHeight, floorVoxel: startVoxel }
  const floorAt = t => {
    const a = fromA + dx * t, b = fromB + dy * t
    const z = surfaceFloor(g, a, b, radius, height, profile)
    if (!Number.isFinite(z)) return null
    return { voxel: quantizeVoxels(z), height: z, a, b }
  }
  const samples = Math.max(1, Math.ceil(dist * 64))
  let prevVoxel = startVoxel, prevFloor = startHeight, cursor = 0, cost = 0
  for (let s = 1; s <= samples; s++) {
    const t = s / samples
    let sample = floorAt(t)
    if (!sample) return { blocked: true, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
    let attempts = 0
    while (sample.voxel !== prevVoxel && attempts++ < 8) {
      let lo = cursor, hi = t
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2
        const hit = floorAt(mid)
        if (!hit) return { blocked: true, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
        if (hit.voxel === prevVoxel) lo = mid
        else hi = mid
      }
      const hit = floorAt(hi)
      if (!hit) return { blocked: true, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
      const delta = hit.voxel - prevVoxel
      const extra = stepCrossing(profile, delta)
      const clear = extra !== null && headroomClear(g, hit.a, hit.b, radius, hit.voxel / 32, height)
      const event = {
        t: hi, distance: hi * dist, from: prevVoxel, to: hit.voxel,
        delta, cost: extra ?? 0, blocked: !clear,
      }
      events.push(event)
      if (!clear) return { blocked: true, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
      cost += extra
      prevVoxel = hit.voxel
      prevFloor = hit.voxel / 32
      cursor = hi
      sample = floorAt(t)
      if (!sample) return { blocked: true, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
    }
    cursor = t
  }
  return { blocked: false, cost, events, floor: prevFloor, floorVoxel: prevVoxel }
}

// Resolve one Rifleman tick. The maximum stride (0.15) is less than the
// radius, so successive footprints overlap even across a one-voxel post.
export function moveBody(g, f, da, db, z, radius, height, profileArg, options) {
  const profile = profileArg === undefined ? resolveMovementProfile(g, f) : profileArg
  if (z > f.z) {
    const ceiling = footprint(g, f.a, f.b, radius, f.z + height, true)
    if (z + height > ceiling) {
      z = Math.max(f.z, ceiling - height)
      f.vz = 0
    }
  }
  if (!profile) {
    const high = Math.max(z, f.z), reach = high + (f.grounded ? 0.16 : 0)
    let lastA = NaN, lastB = NaN, lastGround = 0
    function floor(a, b) {
      if (a === lastA && b === lastB) return lastGround
      let ground = topAt(g, a, b, radius, high + height)
      // Stepping up must leave room for the head at the new height.
      if (ground > high && ground <= reach)
        ground = topAt(g, a, b, radius, ground + height)
      lastA = a
      lastB = b
      lastGround = ground
      return ground
    }
    if (!Number.isFinite(floor(f.a, f.b))) {
      f.a = Math.round(f.a)
      f.b = Math.round(f.b)
    }
    if (da && floor(f.a + da, f.b) <= reach) f.a += da
    if (db && floor(f.a, f.b + db) <= reach) f.b += db
    const ground = floor(f.a, f.b)
    // Live construction or a legacy save may already overlap the body.
    return { z, ground: ground > reach ? topAt(g, f.a, f.b, radius) : ground }
  }

  let debt = validMovementDebt(f.moveDebt, profile) ? f.moveDebt : 0
  const requested = Math.hypot(da, db)
  const budget = Math.max(0, Math.round((options?.budget ?? requested) * 1000))
  const paid = Math.min(debt, budget)
  debt -= paid
  let remainingBudget = budget - paid

  let startFloor = surfaceFloor(g, f.a, f.b, radius, height, profile)
  if (!Number.isFinite(startFloor)) {
    f.a = Math.round(f.a)
    f.b = Math.round(f.b)
    startFloor = surfaceFloor(g, f.a, f.b, radius, height, profile)
  }
  if (!f.grounded || z > f.z) {
    const factor = requested > 0 ? Math.min(1, remainingBudget / (requested * 1000)) : 0
    const ma = da * factor, mb = db * factor
    const high = Math.max(z, f.z), reach = high
    let lastA = NaN, lastB = NaN, lastGround = 0
    const floor = (a, b) => {
      if (a === lastA && b === lastB) return lastGround
      let ground = topAt(g, a, b, radius, high + height)
      if (ground > high && ground <= reach)
        ground = topAt(g, a, b, radius, ground + height)
      lastA = a
      lastB = b
      lastGround = ground
      return ground
    }
    if (!Number.isFinite(floor(f.a, f.b))) {
      f.a = Math.round(f.a)
      f.b = Math.round(f.b)
    }
    if (ma && floor(f.a + ma, f.b) <= reach) f.a += ma
    if (mb && floor(f.a, f.b + mb) <= reach) f.b += mb
    const ground = floor(f.a, f.b)
    f.moveDebt = debt
    return { z, ground: ground > reach ? topAt(g, f.a, f.b, radius) : ground, debt }
  }

  f.moveDebt = debt
  if (!Number.isFinite(startFloor))
    return { z, ground: startFloor, debt }
  if (!requested || remainingBudget <= 0)
    return { z, ground: startFloor, debt }

  const startA = f.a, startB = f.b
  let currentVoxel = quantizeVoxels(startFloor)
  let currentFloor = startFloor
  let spentExtras = 0
  const allow = Math.min(1, remainingBudget / (requested * 1000))
  let reqA = da * allow, reqB = db * allow

  function netUnits(pa, pb) {
    return Math.round(Math.hypot(pa - startA, pb - startB) * 1000)
  }
  function partial(axis, sign) {
    const allowed = (remainingBudget - spentExtras) / 1000
    if (!(allowed > 0)) return 0
    const curAxis = axis === 'a' ? f.a : f.b
    const perp = axis === 'a' ? Math.abs(f.b - startB) : Math.abs(f.a - startA)
    if (perp > allowed) return 0
    const along = Math.sqrt(Math.max(0, allowed * allowed - perp * perp))
    const fromStart = (curAxis - (axis === 'a' ? startA : startB)) * sign
    return Math.max(0, along - fromStart)
  }
  function tryAxis(axis, delta) {
    if (!delta) return { ok: true, more: true }
    const sign = Math.sign(delta)
    const curA = f.a, curB = f.b
    const toA = axis === 'a' ? curA + delta : curA
    const toB = axis === 'b' ? curB + delta : curB
    const trace = traceMovement(g, curA, curB, toA, toB, radius, height, profile, currentFloor)
    if (trace.blocked) return { ok: false, more: true }
    const moveTo = (distance) => {
      if (axis === 'a') f.a = curA + sign * distance
      else f.b = curB + sign * distance
    }
    if (!trace.events.length) {
      const needUnits = netUnits(toA, toB)
      if (needUnits + spentExtras <= remainingBudget) {
        f.a = toA
        f.b = toB
        currentVoxel = trace.floorVoxel
        currentFloor = trace.floor
        return { ok: true, more: netUnits + spentExtras < remainingBudget }
      }
      moveTo(Math.min(Math.abs(delta), partial(axis, sign)))
      return { ok: true, more: false }
    }
    const segment = Math.abs(delta)
    for (const event of trace.events) {
      const distance = Math.min(segment, event.distance)
      const eventA = axis === 'a' ? curA + sign * distance : curA
      const eventB = axis === 'b' ? curB + sign * distance : curB
      const needUnits = netUnits(eventA, eventB)
      if (needUnits + spentExtras > remainingBudget) {
        moveTo(Math.min(segment, partial(axis, sign)))
        return { ok: true, more: false }
      }
      const left = remainingBudget - needUnits - spentExtras
      f.a = eventA
      f.b = eventB
      currentVoxel = event.to
      currentFloor = event.to / 32
      if (event.cost > left) {
        debt = event.cost - left
        f.moveDebt = debt
        return { ok: true, more: false }
      }
      spentExtras += event.cost
    }
    const endUnits = netUnits(toA, toB)
    if (endUnits + spentExtras <= remainingBudget) {
      f.a = toA
      f.b = toB
      currentVoxel = trace.floorVoxel
      currentFloor = trace.floor
      return { ok: true, more: endUnits + spentExtras < remainingBudget }
    }
    moveTo(Math.min(segment, partial(axis, sign)))
    return { ok: true, more: false }
  }

  const first = tryAxis('a', reqA)
  let more = first.more
  if (more) {
    const second = tryAxis('b', reqB)
    more = second.more
  }
  if (debt > 0) f.moveDebt = debt
  return { z, ground: currentFloor, debt }
}
