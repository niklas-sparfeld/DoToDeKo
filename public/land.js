import { STRUCTURE_META } from './structure-material.js'
import { trailLight, woodlandLight } from './fog.js'
import { Batch, gate, unit, paint } from './voxels.js'
import { W, H, WOODS, x, y, pads, START, END, sectorMap, seededRandom, hashSeed, areaAt, fieldCell, routeRevision } from './world.js'
import { groundTheme, landForMap, terrainBase, flatGround, terrainGrid } from './terrain.js'
import { pine, grove, sunkenVerge, roadside, trailMarker, trailBed, foundationModel, treeModel, mediumTree, mediumTreeModel, sunkenBoardwalk, sunkenPad } from './land-models.js'

export const ravineClay = '#bb7551'
export const sunkenEarth = '#8f6e4a'
const sunkenFloor = '#6d8b45'
function getLand(seed, area, depth, savedLane, routeVersion) {
  const map = sectorMap(seed, area, depth, savedLane, routeVersion)
  return { map, land: landForMap(map) }
}

function sunkenTrack(b, r, zStart, zDepth, count) {
  for (let k = 0; k < count; k++) {
    const w = 2 + r(7), depth = 1 + r(3)
    const a = -15 + w / 2 + r(31 - w)
    const d = zStart + depth / 2 + 0.5 + r(Math.max(1, zDepth - depth - 1))
    const color = ['#9b7850', '#836341', '#a47f57', '#7a5c3e', '#7f6d3f'][r(5)]
    b(a, 0.16 + k * 0.001, d, w, 0.055, depth, color, 0.94 + r(3) * 0.03)
  }
}

// Build the real woodland once. Exploring changes only the vertex colours.
export function trailTerrain(g, depth) {
  const d = g.mode === 'journey' ? depth : (g.depth ?? depth)
  const area = g.mode === 'journey' ? areaAt(d, g) : g.area
  const map = sectorMap(g.seed, area, d, g.savedLanes?.[d], routeRevision(g))
  const batch = new Batch({ foliage: true })
  if (!map.explore) return batch
  const land = landForMap(map)
  const theme = groundTheme(area)
  const samples = land.samples
  const grass = area === 'ruins' ? sunkenFloor : '#779e46'
  const palette = [null], surfaceIds = new Map()
  const surfaceId = hex => {
    let id = surfaceIds.get(hex)
    if (id === undefined) {
      id = palette.length
      palette.push(paint(hex))
      surfaceIds.set(hex, id)
    }
    return id
  }
  const grassId = surfaceId(grass)
  const shadeAt = (sid, u, v, h) => land.tint(theme, u, v) * (1 + land.levelBoost(theme, h))
  for (const originZ of [H, -WOODS]) {
    const columns = W * samples, rows = WOODS * samples
    const heights = new Uint8Array(columns * rows)
    const surfaces = new Uint8Array(columns * rows)
    for (let r = 0; r < WOODS; r++) {
      const row = originZ + r
      for (let col = 0; col < W; col++) {
        const field = fieldCell(col, row)
        if (map.explore.tree[field - W * H]) continue
        const grid = terrainGrid(map, field)
        for (let j = 0; j < samples; j++) {
          const target = col * samples + (r * samples + j) * columns
          heights.set(grid.subarray(j * samples, (j + 1) * samples), target)
          surfaces.fill(grassId, target, target + samples)
        }
      }
    }
    emitSurface(batch, {
      tileCols: W, tileRows: WOODS, originX: 0, originZ, samples,
      heights, surfaces, palette, shadeAt,
      drawTop: () => true,
      drawWalls: (sid, h) => h > 0,
    })
  }
  for (const [k, tree] of map.explore.tree.entries()) {
    const i = W * H + k
    const col = x(i), row = y(i)
    const b = batch.at(col, row)
    const r = seededRandom(hashSeed(map.seed, 47, i * 251))
    if (tree) {
      trailBed(map, i, b, r)
      treeModel(map, i, [], b, r)
    } else {
      for (let n = 0; n < 16; n++) {
        const fa = r(30) - 15, fd = r(30) - 15
        const w = 2 + r(4), depth = 1 + r(2)
        const u = col + fa / unit, v = row + fd / unit
        const h = land.heightPoint(theme, u, v)
        const color = area === 'ruins' ? (r(2) ? '#5d8244' : '#7d9a4d') : r(3) ? '#738d41' : '#b4b960'
        b(fa, h + 0.05 + n * 0.001, fd, w, 0, depth, color, land.tint(theme, u, v) * (r(2) ? 1.3 : 0.75))
      }
    }
  }
  return batch
}

// Mid-distance woodland ring: per-tile relief and simplified trees. The
// renderer still relights the vertex colours as exploration advances.
export function mediumTrailTerrain(g, depth) {
  const d = g.mode === 'journey' ? depth : (g.depth ?? depth)
  const area = g.mode === 'journey' ? areaAt(d, g) : g.area
  const map = sectorMap(g.seed, area, d, g.savedLanes?.[d], routeRevision(g))
  const batch = new Batch({ foliage: true })
  if (!map.explore) return batch
  const land = landForMap(map)
  const theme = groundTheme(area)
  const grass = area === 'ruins' ? sunkenFloor : '#779e46'
  const tint = (u, v) => land.tint(theme, u, v)
  for (const originZ of [H, -WOODS]) {
    for (let row = originZ; row < originZ + WOODS; row++) {
      for (let col = 0; col < W; col++) {
        const field = fieldCell(col, row)
        const tree = map.explore.tree[field - W * H]
        const b = batch.at(col, row)
        if (tree) {
          const r = seededRandom(hashSeed(map.seed, 47, field * 251))
          trailBed(map, field, b, r)
          mediumTreeModel(map, field, [], b, r, true)
        } else {
          b(0, 0, 0, unit, land.heightPoint(theme, col, row), unit, grass, tint)
        }
      }
    }
  }
  return batch
}

// Bit order matches the x and z corner signs in the packed clay mesh.
function bankSides(map, id) {
  const h = map.elevation[id]
  if (!h) return
  const col = id % W
  const bank = (col && map.elevation[id - 1] < h ? 1 : 0) |
    (col < W - 1 && map.elevation[id + 1] < h ? 2 : 0) |
    (map.elevation[id - W] < h ? 4 : 0) | (map.elevation[id + W] < h ? 8 : 0)
  return bank ? { bank } : undefined
}

export function landscape(area, depth = 1, seed = 0, savedLane, footprint = [], routeVersion) {
  const { map, land } = getLand(seed, area, depth, savedLane, routeVersion)
  const theme = groundTheme(area)
  const batches = []
  const groveTiles = map.tree
  let foundation = 0, keep = false
  // Cull ground in small groups when looking down the lane.
  for (let a = 0; a < W; a += 6)
    for (let z = 0; z < H; z += 6) {
      const chunk = new Batch({ foliage: true })
      for (let i = a; i < Math.min(W, a + 6); i++)
        for (let j = z; j < Math.min(H, z + 6); j++) {
          const id = j * W + i,
            b = chunk.at(i, j)
          const ruins = area === 'ruins'
          const tile = !ruins && map.terrain[id]
          const soil = map.lane?.[id] ? ravineClay : tile?.color ?? (ruins ? sunkenFloor : '#779e46')
          const r = foundationModel(map, id, b)
          const wooded = !!groveTiles[id]
          const bank = map.elevation[id] * 8
          const base = terrainBase(map, id)
          // Interior tiles at zero elevation have no exposed sides.
          const buried = !base && i && j && i < W - 1 && j < H - 1
          const bottom = buried ? base : bank ? bank - 2 : -5
          b(0, bottom, 0, 32, base - bottom, 32, soil,
            tile && !map.lane?.[id] ? 1 : (u, v) => land.tint(theme, u, v), bankSides(map, id))
          if (wooded) {
            if (footprint.includes(id)) {
              foundation = Math.max(foundation, base / unit)
              continue
            }
            b(0, base + 0.1, 0, 26, 0, 26, '#546139')
            treeModel(map, id, footprint, b, r)
            continue
          }
          if (ruins) {
            const onRoad = j >= 8 && j <= 12
            const groundAt = (a, d) => onRoad ? 0 : land.heightPoint(theme, i + a / unit, j + d / unit)
            if (onRoad) {
              let start = -16, depth = 32, edge = 0
              if (j === 8) {
                edge = 5 + r(4)
                start = -16 + edge
                depth = 32 - edge
              } else if (j === 12) {
                edge = 5 + r(4)
                depth = 32 - edge
              }
              b(0, 0, start + depth / 2, 32, 0.16, depth, sunkenEarth, 1)
              sunkenTrack(b, r, start, depth, j === 8 || j === 12 ? 12 : 5)
              if (j === 10) sunkenBoardwalk(b, hashSeed(map.seed, 0x706c616e, i))
              if (j === 8) sunkenVerge(b, r, 3, -14, start - 2, groundAt)
              else if (j === 12) sunkenVerge(b, r, 3, 18 - edge, 14, groundAt)
              if (pads.includes(id)) sunkenPad(b)
            } else {
              roadside(map, id, b, r)
            }
            if (id === END) keep = true
            continue
          }
          if (!tile || map.lane?.[id])
            for (let k = 0; k < 36; k++) {
              const a = r(30) - 15,
                d = r(30) - 15
              const light = land.tint(theme, i + a / unit, j + d / unit)
              b(a, bank + 0.055 + k * 0.001, d, 1 + r(3), 0, 1 + r(2), soil, light * (r(2) ? 1.35 : 0.72))
            }
          if (id === END && area !== 'camp' && area !== 'range') keep = true
        }
      batches.push(chunk)
    }
  const portal = area === 'ruins' || area === 'camp' || area === 'range' ? null : new Batch()
  if (portal) gate(portal.at(-0.23, y(START)), false)
  // Only the two exposed ends need corners. Journey hides these caps as
  // neighbours appear, while the long banks continue across every block.
  // Amber lanterns mark the two trailheads on the surveyed board.
  if (map.explore) {
    const markers = new Batch()
    for (const { entrance } of map.explore.sites) {
      const b = markers.at(x(entrance), y(entrance))
      trailMarker(b)
    }
    batches.push(markers)
  }
  const sides = map.explore ? null : woodland(map, 0)
  const ends = [-1, 1].map(sign => woodland(map, sign))
  return { batches, portal, sides, ends, foundation, keep }
}

// Mid-distance land: keep the tile foundations, terrain colours and ruined
// road structure while reducing tree and ground detail.
export function mediumLandscape(area, depth = 1, seed = 0, savedLane, footprint = [], routeVersion) {
  const { map, land } = getLand(seed, area, depth, savedLane, routeVersion)
  const theme = groundTheme(area)
  const batches = []
  const ruins = area === 'ruins'
  let foundation = 0, keep = false
  for (let a = 0; a < W; a += 6)
    for (let z = 0; z < H; z += 6) {
      const chunk = new Batch({ foliage: true })
      for (let i = a; i < Math.min(W, a + 6); i++)
        for (let j = z; j < Math.min(H, z + 6); j++) {
          const id = j * W + i
          const b = chunk.at(i, j)
          const tile = !ruins && map.terrain[id]
          const soil = map.lane?.[id] ? ravineClay : tile?.color ?? (ruins ? sunkenFloor : '#779e46')
          const r = seededRandom(hashSeed(map.seed, 47, id * 251))
          const wooded = !!map.tree[id]
          const bank = map.elevation[id] * 8
          const base = terrainBase(map, id)
          const buried = !base && i && j && i < W - 1 && j < H - 1
          const bottom = buried ? base : bank ? bank - 2 : -5
          b(0, bottom, 0, 32, base - bottom, 32, soil,
            tile && !map.lane?.[id] ? 1 : (u, v) => land.tint(theme, u, v), bankSides(map, id))
          if (wooded) {
            if (footprint.includes(id)) {
              foundation = Math.max(foundation, base / unit)
              continue
            }
            b(0, base + 0.1, 0, 26, 0, 26, '#546139')
            mediumTreeModel(map, id, footprint, b, r)
            continue
          }
          if (ruins) {
            const onRoad = j >= 8 && j <= 12
            if (onRoad) {
              let start = -16, depth = 32, edge = 0
              if (j === 8) {
                edge = 5 + r(4)
                start = -16 + edge
                depth = 32 - edge
              } else if (j === 12) {
                edge = 5 + r(4)
                depth = 32 - edge
              }
              b(0, 0, start + depth / 2, 32, 0.16, depth, sunkenEarth, 1)
              sunkenTrack(b, r, start, depth, j === 8 || j === 12 ? 5 : 3)
              if (j === 10) sunkenBoardwalk(b, hashSeed(map.seed, 0x706c616e, i))
              if (j === 8) sunkenVerge(b, r, 1, -14, start - 2, () => 0)
              else if (j === 12) sunkenVerge(b, r, 1, 18 - edge, 14, () => 0)
              if (pads.includes(id)) sunkenPad(b)
              if (id === END) keep = true
            }
            continue
          }
          if (id === END && area !== 'camp' && area !== 'range') keep = true
        }
      batches.push(chunk)
    }
  const portal = area === 'ruins' || area === 'camp' || area === 'range' ? null : new Batch()
  if (portal) gate(portal.at(-0.23, y(START)), false)
  if (map.explore) {
    const markers = new Batch()
    for (const { entrance } of map.explore.sites) {
      const b = markers.at(x(entrance), y(entrance))
      trailMarker(b)
    }
    batches.push(markers)
  }
  const sides = map.explore ? null : mediumWoodland(map, 0)
  const ends = [-1, 1].map(sign => mediumWoodland(map, sign))
  return { batches, portal, sides, ends, foundation, keep }
}

export const nightMist = '#0b151d'

function mediumWoodland(map, sign) {
  const woods = new Batch({ foliage: true })
  const r = seededRandom(hashSeed(map.seed, 341, sign))
  const depth = 8
  function plant(col, row, distance) {
    const tile = Math.max(0, Math.min(H - 1, row)) * W + Math.max(0, Math.min(W - 1, col))
    const ground = woods.at(col, row)
    const bank = Math.max(0, map.elevation[tile] * 8 - distance * 5)
    const b = (x, y, z, ...args) => ground(x, y + bank, z, ...args)
    const road = sign && row === y(START)
    const clearing = !map.tree[tile] && distance < 1 + hashSeed(map.seed, tile) % 3 && !road
    const grass = map.area === 'ruins' ? sunkenFloor : '#779e46'
    ground(0, -1, 0, unit, bank + 1, unit, road ? '#526143' : clearing ? grass : '#506139', distance ? 0.7 : 1)
    if (road) {
      b(0, 0.1, 0, unit, 0, 13, '#857452')
      return
    }
    const a = r(21) - 10, d = r(21) - 10
    const nearGate = sign && Math.abs(row - y(START)) === 1
    if (clearing && r(distance ? 2 : 5)) return
    if ((map.area === 'ruins' || map.area === 'camp') && !nearGate && (sign ? r(3) === 0 : r(3))) {
      const tree = (x, y, z, ...args) => b(a + x, y, d + z, ...args)
      mediumTree(tree, r, { pine: true, scale: 0.78 + r(4) / 10, simple: true })
      return
    }
    if (!distance) {
      const scale = 0.7 + r(9) / 10
      const height = nearGate ? 0.55 : scale
      const tree = (x, y, z, w, h, dd, ...args) =>
        b(a + x * scale, y * height, d + z * scale, w * scale, h * height, dd * scale, ...args)
      mediumTree(tree, r, { pine: !r(3), scale: 1, simple: true })
      return
    }
    const h = 8 + r(13) + Math.min(3, distance) * r(9)
    const conifer = !r(3)
    const tree = (x, y, z, ...args) => b(a + x, y, d + z, ...args)
    mediumTree(tree, r, { pine: conifer, scale: 0.74 + (h % 4) * 0.07, simple: true })
  }
  for (let i = 0; i < depth; i++) {
    if (sign) {
      for (let j = -depth; j < H + depth; j++)
        plant(sign < 0 ? -1 - i : W + i, j, i)
    } else {
      for (let j = 0; j < W; j++) {
        plant(j, -1 - i, i)
        plant(j, H + i, i)
      }
    }
  }
  shadeWoods(woods.vertices, woods.normals, woods.colors, woods.colors, (u, v) => {
    const dx = sign ? Math.max(0, -0.5 - u, u - W + 0.5) : 0
    const dz = Math.max(0, -0.5 - v, v - H + 0.5)
    return woodlandLight(u, v, Math.hypot(dx, dz))
  })
  return woods
}

function woodland(map, sign) {
  const woods = new Batch({ foliage: true })
  const r = seededRandom(hashSeed(map.seed, 341, sign))
  const depth = 8
  function plant(col, row, distance) {
    const tile = Math.max(0, Math.min(H - 1, row)) * W + Math.max(0, Math.min(W - 1, col))
    const ground = woods.at(col, row)
    const bank = Math.max(0, map.elevation[tile] * 8 - distance * 5)
    const b = (x, y, z, ...args) => ground(x, y + bank, z, ...args)
    const road = sign && row === y(START)
    const clearing = !map.tree[tile] && distance < 1 + hashSeed(map.seed, tile) % 3 && !road
    const grass = map.area === 'ruins' ? sunkenFloor : '#779e46'
    ground(0, -1, 0, unit, bank + 1, unit, road ? '#526143' : clearing ? grass : '#506139', distance ? 0.7 : 1)
    if (road) {
      b(0, 0.1, 0, unit, 0, 13, '#857452')
      return
    }
    const a = r(21) - 10, d = r(21) - 10
    const nearGate = sign && Math.abs(row - y(START)) === 1
    if (clearing && r(distance ? 2 : 5)) {
      for (let k = 0; k < 9; k++)
        b(r(28) - 14, 0, r(28) - 14, 3 + r(4), 1 + r(4), 4, grass, 0.65 + r(10) / 10)
      return
    }
    if ((map.area === 'ruins' || map.area === 'camp') && !nearGate && (sign ? r(3) === 0 : r(3))) {
      pine(woods.at(col + a / unit, row + d / unit), r)
      return
    }
    if (!distance) {
      // Scatter the same trees as the playable woods along the verge.
      const scale = 0.7 + r(9) / 10
      const height = nearGate ? 0.55 : scale
      grove((x, y, z, w, h, depth, ...args) =>
        b(a + x * scale, y * height, d + z * scale, w * scale, h * height, depth * scale, ...args), r)
      return
    }
    const h = 8 + r(13) + Math.min(3, distance) * r(9)
    const span = 28 + r(19)
    const conifer = !r(3)
    // Retain the cheap silhouette deep in the mist.
    const foliage = distance <= 3 ? STRUCTURE_META.foliage : undefined
    const leaf = conifer ? '#35634c' : ['#526f42', '#617b40', '#406641'][r(3)]
    b(a, 0, d, 6, h, 6, '#51402d')
    for (let k = 0; k < 4; k++) {
      const w = span * (1 - k * (conifer ? 0.23 : 0.16))
      const step = conifer ? 8 : 5
      b(a + r(5) - 2, h + k * step, d + r(5) - 2, w, step + 1, w * 0.78, leaf, 0.5 + k * 0.22, foliage)
      b(a, h + k * step + 2, d, w * 0.7, step, w, leaf, 0.55 + k * 0.24, foliage)
    }
  }
  for (let i = 0; i < depth; i++) {
    if (sign) {
      for (let j = -depth; j < H + depth; j++)
        plant(sign < 0 ? -1 - i : W + i, j, i)
    } else {
      for (let j = 0; j < W; j++) {
        plant(j, -1 - i, i)
        plant(j, H + i, i)
      }
    }
  }

  // Bake the falloff into unlit vertex colours so even the last sunlit
  // treetops disappear into exactly the scene background. The waves are
  // periodic across blocks and continuous where the banks meet the caps.
  shadeWoods(woods.vertices, woods.normals, woods.colors, woods.colors, (u, v) => {
    const dx = sign ? Math.max(0, -0.5 - u, u - W + 0.5) : 0
    const dz = Math.max(0, -0.5 - v, v - H + 0.5)
    return woodlandLight(u, v, Math.hypot(dx, dz))
  })
  return woods
}

function shadeWoods(vertices, normals, source, colors, visibility) {
  const mist = paint(nightMist)
  const packed = colors instanceof Uint8Array
  for (let i = 0; i < vertices.length; i += 3) {
    const alpha = visibility(vertices[i], vertices[i + 2])
    if (packed) {
      const light = 0.72 + (normals[i + 1] * 0.38 + normals[i + 2] * 0.16) / 127
      const fog = 255 * (1 - alpha)
      colors[i] = Math.min(255, Math.round(mist.r * fog + source[i] * light * alpha))
      colors[i + 1] = Math.min(255, Math.round(mist.g * fog + source[i + 1] * light * alpha))
      colors[i + 2] = Math.min(255, Math.round(mist.b * fog + source[i + 2] * light * alpha))
      continue
    }
    const light = 0.72 + normals[i + 1] * 0.38 + normals[i + 2] * 0.16
    colors[i] = mist.r + (source[i] * light - mist.r) * alpha
    colors[i + 1] = mist.g + (source[i + 1] * light - mist.g) * alpha
    colors[i + 2] = mist.b + (source[i + 2] * light - mist.b) * alpha
  }
}

export function lightTrails(geometry, g, depth) {
  const { position, normal, color } = geometry.attributes
  const source = geometry.userData.daylight ??= color.array.slice()
  shadeWoods(position.array, normal.array, source, color.array, trailLight(g, depth))
  color.needsUpdate = true
}

function emitSurface(batch, {
  tileCols, tileRows, originX = 0, originZ = 0, samples,
  heights, surfaces, palette, shadeAt, drawTop, drawWalls, wallClamp,
}) {
  const columns = tileCols * samples, rows = tileRows * samples
  const H = heights, S = surfaces
  const heightAt = (i, j) => (i < 0 || j < 0 || i >= columns || j >= rows ? 0 : H[i + j * columns])
  const surfaceAt = (i, j) => (i < 0 || j < 0 || i >= columns || j >= rows ? 0 : S[i + j * columns])
  const emitQuad = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz,
    nx, ny, nz, l0, l1, l2, l3, color) => {
    const offset = batch.vertexCount
    batch.addVertex(ax, ay, az, nx, ny, nz, color.r * l0, color.g * l0, color.b * l0)
    batch.addVertex(bx, by, bz, nx, ny, nz, color.r * l1, color.g * l1, color.b * l1)
    batch.addVertex(cx, cy, cz, nx, ny, nz, color.r * l2, color.g * l2, color.b * l2)
    batch.addVertex(dx, dy, dz, nx, ny, nz, color.r * l3, color.g * l3, color.b * l3)
    batch.addTriangle(offset, offset + 1, offset + 2)
    batch.addTriangle(offset, offset + 2, offset + 3)
  }
  // Greedy top rectangles capped at eight voxels keep surface lighting smooth
  // while culling the hidden faces an individual voxel box would waste.
  const cap = 8
  const used = new Uint8Array(columns * rows)
  for (let j = 0; j < rows; j++) {
    const rowBase = j * columns
    for (let i = 0; i < columns; i++) {
      const p = rowBase + i, sid = S[p]
      if (!sid || used[p]) continue
      const h = H[p]
      if (!drawTop(sid, h)) continue
      let w = 1
      while (w < cap && i + w < columns) {
        const q = p + w
        if (S[q] !== sid || H[q] !== h || used[q]) break
        w++
      }
      let d = 1
      outer: while (d < cap && j + d < rows) {
        const qrow = p + d * columns
        for (let k = 0; k < w; k++) {
          const q = qrow + k
          if (S[q] !== sid || H[q] !== h || used[q]) break outer
        }
        d++
      }
      for (let v = 0; v < d; v++) {
        const start = rowBase + v * columns + i
        used.fill(1, start, start + w)
      }
      const u0 = originX + i / samples - 0.5, u1 = originX + (i + w) / samples - 0.5
      const v0 = originZ + j / samples - 0.5, v1 = originZ + (j + d) / samples - 0.5
      const hh = h / unit
      emitQuad(
        u0, hh, v0, u0, hh, v1, u1, hh, v1, u1, hh, v0,
        0, 1, 0,
        shadeAt(sid, u0, v0, h), shadeAt(sid, u0, v1, h),
        shadeAt(sid, u1, v1, h), shadeAt(sid, u1, v0, h),
        palette[sid],
      )
    }
  }
  // Only emit sides where the neighbouring height drops away.
  const wall = (ua, va, ub, vb, low, high, nx, ny, nz, sid) => {
    if (wallClamp) low = wallClamp(low, high)
    const bottom = high ? low / high : 0
    const l0 = shadeAt(sid, ua, va, high), l1 = shadeAt(sid, ub, vb, high)
    emitQuad(
      ua, low / unit, va, ua, high / unit, va, ub, high / unit, vb, ub, low / unit, vb,
      nx, ny, nz,
      l0 * (0.69 + 0.31 * bottom), l0, l1, l1 * (0.69 + 0.31 * bottom),
      palette[sid],
    )
  }
  // Merge exposed wall runs like the top faces so sampled terrain does not
  // emit one quad per height step along a straight cliff.
  const wallCap = 8
  const westEdge = i => originX + i / samples - 0.5
  const southEdge = j => originZ + j / samples - 0.5
  for (let j = 0; j < rows; j++) {
    const rowBase = j * columns
    const v0 = originZ + j / samples - 0.5, v1 = originZ + (j + 1) / samples - 0.5
    const southRow = j + 1 < rows ? rowBase + columns : -1
    const northRow = j > 0 ? rowBase - columns : -1
    let sActive = false, sStart = 0, sSid = 0, sH = 0, sLow = 0
    let nActive = false, nStart = 0, nSid = 0, nH = 0, nLow = 0
    for (let i = 0; i < columns; i++) {
      const p = rowBase + i, sid = S[p], h = H[p]
      const ok = sid && drawWalls(sid, h)
      const southLow = southRow >= 0 ? H[southRow + i] : 0
      if (ok && southLow < h) {
        const low = southLow
        if (!(sActive && sid === sSid && h === sH && low === sLow && i - sStart < wallCap)) {
          if (sActive) wall(westEdge(i), v1, westEdge(sStart), v1, sLow, sH, 0, 0, 1, sSid)
          sActive = true
          sStart = i
          sSid = sid
          sH = h
          sLow = low
        }
      } else if (sActive) {
        wall(westEdge(i), v1, westEdge(sStart), v1, sLow, sH, 0, 0, 1, sSid)
        sActive = false
      }
      const northLow = northRow >= 0 ? H[northRow + i] : 0
      if (ok && northLow < h) {
        const low = northLow
        if (!(nActive && sid === nSid && h === nH && low === nLow && i - nStart < wallCap)) {
          if (nActive) wall(westEdge(nStart), v0, westEdge(i), v0, nLow, nH, 0, 0, -1, nSid)
          nActive = true
          nStart = i
          nSid = sid
          nH = h
          nLow = low
        }
      } else if (nActive) {
        wall(westEdge(nStart), v0, westEdge(i), v0, nLow, nH, 0, 0, -1, nSid)
        nActive = false
      }
    }
    if (sActive) wall(westEdge(columns), v1, westEdge(sStart), v1, sLow, sH, 0, 0, 1, sSid)
    if (nActive) wall(westEdge(nStart), v0, westEdge(columns), v0, nLow, nH, 0, 0, -1, nSid)
  }
  for (let i = 0; i < columns; i++) {
    const u0 = westEdge(i), u1 = westEdge(i + 1)
    let eActive = false, eStart = 0, eSid = 0, eH = 0, eLow = 0
    let wActive = false, wStart = 0, wSid = 0, wH = 0, wLow = 0
    for (let j = 0, p = i; j < rows; j++, p += columns) {
      const sid = S[p], h = H[p]
      const ok = sid && drawWalls(sid, h)
      const eastLow = i + 1 < columns ? H[p + columns] : 0
      if (ok && eastLow < h) {
        const low = eastLow
        if (!(eActive && sid === eSid && h === eH && low === eLow && j - eStart < wallCap)) {
          if (eActive) wall(u1, southEdge(eStart), u1, southEdge(j), eLow, eH, 1, 0, 0, eSid)
          eActive = true
          eStart = j
          eSid = sid
          eH = h
          eLow = low
        }
      } else if (eActive) {
        wall(u1, southEdge(eStart), u1, southEdge(j), eLow, eH, 1, 0, 0, eSid)
        eActive = false
      }
      const westLow = i > 0 ? H[p - columns] : 0
      if (ok && westLow < h) {
        const low = westLow
        if (!(wActive && sid === wSid && h === wH && low === wLow && j - wStart < wallCap)) {
          if (wActive) wall(u0, southEdge(j), u0, southEdge(wStart), wLow, wH, -1, 0, 0, wSid)
          wActive = true
          wStart = j
          wSid = sid
          wH = h
          wLow = low
        }
      } else if (wActive) {
        wall(u0, southEdge(j), u0, southEdge(wStart), wLow, wH, -1, 0, 0, wSid)
        wActive = false
      }
    }
    if (eActive) wall(u1, southEdge(eStart), u1, southEdge(rows), eLow, eH, 1, 0, 0, eSid)
    if (wActive) wall(u0, southEdge(rows), u0, southEdge(wStart), wLow, wH, -1, 0, 0, wSid)
  }
  function ground(a, b) {
    const i = Math.floor((a - originX + 0.5) * samples)
    const j = Math.floor((b - originZ + 0.5) * samples)
    return heightAt(i, j) / unit
  }
  return { ground, surfaceAt }
}

function grassland(batch, towers, map, land, routeVersion, medium = false) {
  const area = map.area
  const theme = groundTheme(area)
  const samples = land.samples
  const meshSamples = medium ? samples / 4 : samples
  const meshColumns = W * meshSamples, meshRows = H * meshSamples
  const columns = W * samples, rows = H * samples
  const heights = new Uint8Array(columns * rows)
  const surfaces = medium ? null : new Uint8Array(columns * rows)
  const meshHeights = medium ? new Uint8Array(meshColumns * meshRows) : heights
  const meshSurfaces = medium ? new Uint8Array(meshColumns * meshRows) : surfaces
  const index = (i, j) => i + j * columns
  const palette = [null], surfaceIds = new Map()
  const surfaceId = hex => {
    let id = surfaceIds.get(hex)
    if (id === undefined) {
      id = palette.length
      palette.push(paint(hex))
      surfaceIds.set(hex, id)
    }
    return id
  }
  const grassHex = area === 'ruins' ? sunkenFloor : '#779e46'
  const grassId = surfaceId(grassHex), clayId = surfaceId(ravineClay)
  const treeSet = map.tree, towerSet = new Set(towers.map(t => t.i))
  const relief = h => h % 8
  const clearedTile = (col, row) => flatGround(map, col, row)
  const shadeAt = (sid, u, v, h) =>
    sid === grassId || sid === clayId
      ? land.tint(theme, u, v) * (1 + land.levelBoost(theme, h))
      : 1
  for (let id = 0; id < W * H; id++) {
    const col = x(id), row = y(id)
    const bank = map.elevation[id] * 8
    if (bank && (treeSet[id] || towerSet.has(id))) {
      for (let j = 0; j < samples; j++) {
        const start = index(col * samples, row * samples + j)
        heights.fill(bank, start, start + samples)
      }
    }
    if (treeSet[id] || towerSet.has(id) || id === START || id === END) continue
    const special = map.terrain[id]
    const sid = map.lane?.[id] ? clayId : special ? surfaceId(special.color) : grassId
    const grid = terrainGrid(map, id)
    for (let j = 0; j < samples; j++) {
      const start = index(col * samples, row * samples + j)
      if (!grid) heights.fill(0, start, start + samples)
      else heights.set(grid.subarray(j * samples, (j + 1) * samples), start)
      if (bank) for (let k = start; k < start + samples; k++) heights[k] += bank
      if (surfaces) surfaces.fill(sid, start, start + samples)
    }
    if (medium) {
      const step = samples / meshSamples, center = Math.floor(step / 2)
      for (let mj = 0; mj < meshSamples; mj++) {
        const source = (mj * step + center) * samples + center
        const target = (row * meshSamples + mj) * meshColumns + col * meshSamples
        for (let mi = 0; mi < meshSamples; mi++) {
          meshHeights[target + mi] = (grid ? grid[source + mi * step] : 0) + bank
          meshSurfaces[target + mi] = sid
        }
      }
    }
  }
  const { ground: boardGround, surfaceAt } = emitSurface(batch, {
    tileCols: W, tileRows: H, samples: meshSamples, heights: meshHeights, surfaces: meshSurfaces,
    palette, shadeAt,
    drawTop: (sid, h) => h > 0 && !(map.lane && !relief(h)),
    drawWalls: (sid, h) => h > 0 && !(map.lane && !relief(h)),
    wallClamp: map.lane ? (low, high) => Math.max(low, high - relief(high)) : null,
  })
  // Decorations appended below have their own shapes and normals.
  const surfaceVertices = batch.vertexCount
  if (medium) return { ground: terrainGround(map, heights), heights, surfaceVertices }
  // Highest surface under a small flat decoration, clamped to its own tile.
  function place(tx, ty, u, v, w, d) {
    let h = 0
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 0, 1]) {
      const uu = Math.max(tx - 0.5 + 1e-3, Math.min(tx + 0.5 - 1e-3, u + (sx * w) / (2 * unit)))
      const vv = Math.max(ty - 0.5 + 1e-3, Math.min(ty + 0.5 - 1e-3, v + (sz * d) / (2 * unit)))
      h = Math.max(h, boardGround(uu, vv))
    }
    return h * unit
  }
  for (let id = 0; id < W * H; id++) {
    if (treeSet[id]) continue
    const b = batch.at(x(id), y(id))
    const tx = x(id), ty = y(id)
    const special = map.terrain[id]
    if (routeVersion && map.depth === 9 && ty === 5 && tx >= 4 && tx <= 28) continue
    const cleared = clearedTile(tx, ty)
    if (cleared) continue
    if (map.lane?.[id]) {
      // Gravel covers the entire cut, independent of the current raider route.
      if (towerSet.has(id)) continue
      const r = seededRandom(hashSeed(map.seed, 813, id))
      for (let k = 0; k < 9; k++) {
        const a = r(27) - 13, d = r(27) - 13
        const w = 2 + r(4), depth = 1 + r(3)
        const h = place(tx, ty, tx + a / unit, ty + d / unit, w, depth)
        b(a, h - 1, d, w, 1.25 + r(2) * 0.5, depth, r(3) ? '#996149' : '#dfa97d')
      }
      // Bog slows still apply here. Tower range bonuses require a build site.
      if (!(special?.speed < 1)) continue
    }
    if (special) {
      const r = seededRandom(hashSeed(map.seed, 503, id * 263))
      for (let k = 0; k < 36; k++) {
        const a = r(30) - 15, d = r(30) - 15
        const w = 1 + r(3), dep = 1 + r(2)
        const light = r(2) ? 1.35 : 0.72
        const u = tx + a / unit, v = ty + d / unit
        b(a, place(tx, ty, u, v, w, dep) + 0.055 + k * 0.001, d, w, 0, dep, special.color, light)
      }
      for (const s of [-1, 1])
        for (let k = 0; k < 5; k++) {
          const a = s * (k * 3 + 1)
          const d = special.range ? 3 * k - 6 : Math.round(2 * Math.sin(k * 2))
          const u = tx + a / unit, v = ty + d / unit
          b(a, place(tx, ty, u, v, 4, 3) + 0.3, d, 4, 0, 3, special.range ? '#996339' : '#366665')
        }
      continue
    }
    if (!towerSet.has(id)) {
      // Keep grass flecks at the old per-tile density instead of one per voxel.
      const fleck = seededRandom(hashSeed(map.seed, 437, id * 731))
      const decor = 4, coarse = unit / decor
      const flecksOnFlat = area === 'ruins'
      for (let j = 0; j < decor; j++) {
        const d = (j + 0.5) * coarse - unit / 2
        for (let i = 0; i < decor; i++) {
          const a = (i + 0.5) * coarse - unit / 2
          if (!land.height(theme, tx + a / unit, ty + d / unit) && !flecksOnFlat) continue
          for (let k = 0; k < 2; k++) {
            const fa = a + fleck(5) - 2, fd = d + fleck(5) - 2
            const fw = 1 + fleck(3), fd2 = 1 + fleck(2)
            const u = tx + fa / unit, v = ty + fd / unit
            const ci = Math.floor((u + 0.5) * samples), cj = Math.floor((v + 0.5) * samples)
            if (surfaceAt(ci, cj) !== grassId) continue
            const h = boardGround(u, v) * unit
            if (!h && !flecksOnFlat) continue
            b(fa, h + 0.06 + k * 0.02, fd, fw, 0, fd2, grassHex,
              land.tint(theme, u, v) * (1 + land.levelBoost(theme, h)) * (k ? 1.3 : 0.72))
          }
        }
      }
    }
    if (map.terrain[id] || towerSet.has(id)) continue
    if (area === 'camp' || area === 'range') continue
    const flower = map.flora[id]
    if (!flower) continue
    const { a, d, bloom, petal, heights: stems } = flower
    for (let k = -1; k <= 1; k++) {
      const height = stems[k + 1]
      const base = boardGround(tx + (a + k * 3) / unit, ty + (d + k) / unit) * unit
      b(a + k * 3, base - 1, d + k, 1, height + 1, 1, '#586b32')
      b(a + k * 3 + 1, base + 1, d + k, 2, 1, 1, '#a4ab52')
      if (bloom) {
        b(a + k * 3, base + height, d + k, 3, 1, 1, petal)
        b(a + k * 3, base + height, d + k, 1, 1, 3, petal)
        b(a + k * 3, base + height + 1, d + k, 1, 0.5, 1, '#ffce67')
      } else if (id % 5 === 0) {
        b(a + k * 3, base + height, d + k, 3, 2, 3, '#b64328')
        b(a + k * 3, base + height + 2, d + k, 1, 0.3, 1, '#f2dfaf')
      }
    }
  }
  return { ground: terrainGround(map, heights), heights, surfaceVertices }
}

// The worker transfers the grid, leaving the renderer the same floor sampler.
export function terrainGround(map, heights) {
  const land = landForMap(map), theme = groundTheme(map.area), area = map.area
  const samples = land.samples
  const boardGround = (a, b) => heights[Math.floor((a + 0.5) * samples) +
    Math.floor((b + 0.5) * samples) * W * samples] / unit
  function ground(a, b) {
    const col = Math.floor(a + 0.5), row = Math.floor(b + 0.5)
    if (row >= 0 && row < H && col >= 0 && col < W) return boardGround(a, b)
    if (map.explore && col >= 0 && col < W && row >= -WOODS && row < H + WOODS)
      return land.heightPoint(theme, a, b) / unit
    if (area === 'camp' && row >= 0 && row < H && col >= W && col < 2 * W)
      return boardGround(a - W, b)
    return 0
  }
  return ground
}

export function gridLines(ground, lane, resolution = unit) {
  const lines = []
  // Low meadows at the ends are buildable too. Hide only the road interior.
  const bank = (i, j) => i >= 0 && i < W && j >= 0 && j < H && !lane[j * W + i]
  const step = 1 / resolution
  for (let i = 0; i <= W; i++) {
    const a = i - 0.5
    let start = -0.5, last = 0
    for (let j = 0; j < H * resolution; j++) {
      const b = j * step - 0.5
      const row = Math.floor(j / resolution)
      const h = lane && !bank(i - 1, row) && !bank(i, row)
        ? 0 : Math.max(ground(a - step, b), ground(a, b)) + 0.02
      if (j && h !== last) {
        if (last) lines.push(a, last, start, a, last, b)
        start = b
      }
      last = h
    }
    if (last) lines.push(a, last, start, a, last, H - 0.5)
  }
  for (let j = 0; j <= H; j++) {
    const b = j - 0.5
    let start = -0.5, last = 0
    for (let i = 0; i < W * resolution; i++) {
      const a = i * step - 0.5
      const col = Math.floor(i / resolution)
      const h = lane && !bank(col, j - 1) && !bank(col, j)
        ? 0 : Math.max(ground(a, b - step), ground(a, b)) + 0.02
      if (i && h !== last) {
        if (last) lines.push(start, last, b, a, last, b)
        start = a
      }
      last = h
    }
    if (last) lines.push(start, last, b, W - 0.5, last, b)
  }
  return lines
}

export function turf(towers, area, seed = 0, depth = 1, savedLane, routeVersion, medium = false) {
  const { map, land } = getLand(seed, area, depth, savedLane, routeVersion)
  const mesh = new Batch()
  const { ground, heights, surfaceVertices } = grassland(mesh, towers, map, land, routeVersion, medium)
  const lines = area === 'ruins' || area === 'camp' || area === 'range' ? [] : gridLines(ground, map.lane)
  return { mesh, ground, heights, lines, surfaceVertices }
}
