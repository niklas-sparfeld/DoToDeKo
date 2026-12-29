import * as T from './vendor/three.module.min.js'
import { ruinGeometry } from './ruins.js'
import { Batch, gate, unit, prepareClayEdges } from './voxels.js'
import { W, H, WOODS, START, x, y, sectorMap } from './world.js'
import {
  landscape, mediumLandscape, turf, trailTerrain, mediumTrailTerrain,
  lightTrails, gridLines, ravineClay, sunkenEarth,
} from './land.js'

// Distance is measured from the nearest sector edge in tiles. Levels are
// 0 (coarse), 1 (mid-distance) and 2 (full detail). Keeping thresholds and
// distances slightly looser for the current level prevents LOD flicker while
// panning or zooming across a boundary.
export function terrainLod(distance, pixelsPerTile, previous = 0, pov = false) {
  const fullPixels = previous >= 2 ? 15 : 20
  const fullDistance = previous >= 2 ? 14 : 9
  if ((pov || pixelsPerTile >= fullPixels) && distance <= fullDistance) return 2
  const midPixels = previous >= 1 ? 5 : 7
  const midDistance = previous >= 1 ? 44 : 32
  if ((pov || pixelsPerTile >= midPixels) && distance <= midDistance) return 1
  return 0
}

export function nearTerrain(distance, pixelsPerTile, previous, pov) {
  return terrainLod(distance, pixelsPerTile, previous ? 2 : 0, pov) === 2
}

export function trimDetails(cache, active, budget, dispose) {
  let bytes = 0
  for (const group of cache.values()) bytes += group.bytes
  for (const [depth, group] of cache) {
    if (bytes <= budget) break
    if (active.has(depth)) continue
    cache.delete(depth)
    bytes -= group.bytes
    dispose(group)
  }
  return bytes
}

// Count each shared geometry once, including a GPU copy of its attributes.
export function terrainBytes(group) {
  let bytes = group.heights?.byteLength ?? 0
  // Keeps use the separate, shared model cache.
  for (const geo of new Set(group.children.filter(m => !m.userData?.keep).map(m => m.geometry).filter(Boolean))) {
    for (const attr of [...Object.values(geo.attributes), geo.index])
      if (attr) bytes += attr.array.buffer.byteLength + attr.array.byteLength
    bytes += geo.userData.clayEdges?.starts.byteLength ?? 0
    bytes += geo.userData.daylight?.byteLength ?? 0
  }
  return bytes
}

// One block per tile, with simple crowns. Keep paths, banks and trail fog
// aligned with the same seeded map while detailed terrain is in flight.
export function coarseTerrain({ area, depth, seed, lane, version, footprint }) {
  const map = sectorMap(seed, area, depth, lane, version)
  const board = new Batch(), trails = new Batch()
  const ruins = area === 'ruins'
  const grass = ruins ? '#6d8b45' : '#779e46'
  const ground = (a, b) => {
    const row = Math.round(b), col = Math.round(a)
    return row >= 0 && row < H && col >= 0 && col < W ? map.elevation[row * W + col] / 4 : 0
  }
  function crown(batch, i, base) {
    batch.box(x(i) * unit, base, y(i) * unit, 27, 28 + i % 17, 27, ['#385932','#4a7038','#325336'][i % 3])
  }
  for (let i = 0; i < W * H; i++) {
    const base = map.elevation[i] * 8
    const road = ruins && y(i) >= 8 && y(i) <= 12
    const color = map.lane?.[i] ? ravineClay : road ? sunkenEarth : map.terrain[i]?.color ?? grass
    const bottom = !base && x(i) && y(i) && x(i) < W - 1 && y(i) < H - 1 ? 0 : -5
    board.box(x(i) * unit, bottom, y(i) * unit, unit, base - bottom, unit, color, 0.9 + (i * 13 % 11) / 80)
    if (map.tree[i] && !footprint.includes(i)) crown(board, i, base)
  }
  for (let k = 0; k < W * WOODS * 2; k++) {
    const i = W * H + k
    const tree = map.explore ? map.explore.tree[k] : true
    trails.box(x(i) * unit, 0, y(i) * unit, unit, 0, unit, tree ? '#425d32' : grass)
    if (tree && (map.explore || k % 3 === 0)) crown(trails, i, 0)
  }
  const portal = new Batch()
  if (!ruins && area !== 'camp') gate(portal.at(-0.23, y(START)), false)
  const lines = ruins || area === 'camp' ? [] : gridLines(ground, map.lane, 1)
  return { board, trails, portal, ground, lines, keep: !ruins && area !== 'camp' }
}

export function unpackMesh({ position, normal, color, index, daylight, sphere, uv, canopy, slope }) {
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(position, 3))
  geo.setAttribute('normal', new T.BufferAttribute(normal, 3, true))
  geo.setAttribute('color', new T.BufferAttribute(color, 3, true))
  if (canopy) geo.setAttribute('clayCorner', new T.BufferAttribute(canopy, 1))
  if (slope) geo.setAttribute('claySlope', new T.BufferAttribute(slope, 3, true))
  if (uv) geo.setAttribute('uv', new T.BufferAttribute(uv, 2))
  geo.setIndex(new T.BufferAttribute(index, 1))
  prepareClayEdges(geo)
  geo.boundingSphere = new T.Sphere(new T.Vector3(...sphere.center), sphere.radius)
  if (daylight) geo.userData.daylight = daylight
  return geo
}

// Keep the merged turf quads watertight. Give both sides of shallow
// steps the same slope from the underlying height field. Zero marks trim
// and tall banks, which retain their authored normals.
function turfSlopes(mesh, heights, count, transfer) {
  if (!mesh || !count) return
  const p = mesh.position, slope = new Int8Array(p.length)
  const columns = W * unit
  for (let i = 0; i < count * 3; i += 3) {
    const x = Math.round((p[i] + 0.5) * unit), z = Math.round((p[i + 2] + 0.5) * unit)
    if (x < 2 || z < 2 || x > columns - 2 || z > H * unit - 2) continue
    const k = x + z * columns
    const a = heights[k - 2 * columns - 2], b = heights[k - 2 * columns + 1]
    const c = heights[k + columns - 2], d = heights[k + columns + 1]
    if (Math.max(a, b, c, d) - Math.min(a, b, c, d) > 3) continue
    slope[i] = (a + c - b - d) * 16
    slope[i + 1] = 127
    slope[i + 2] = (a + b - c - d) * 16
  }
  mesh.slope = slope
  transfer.push(slope.buffer)
}

export function buildDetail({ area, depth, seed, lane, version, footprint, towers, explored, turfOnly }) {
  const transfer = []
  function pack(batch) {
    if (!batch?.vertexCount) return null
    const mesh = batch.packed()
    transfer.push(mesh.position.buffer, mesh.normal.buffer, mesh.color.buffer, mesh.index.buffer)
    if (mesh.canopy) transfer.push(mesh.canopy.buffer)
    return mesh
  }
  const { mesh, heights, lines, surfaceVertices } = turf(towers, area, seed, depth, lane, version)
  const grid = new Float32Array(lines)
  transfer.push(grid.buffer, heights.buffer)
  const surface = { turf: pack(mesh), heights, grid }
  turfSlopes(surface.turf, heights, surfaceVertices, transfer)
  if (turfOnly) return { data: surface, transfer }
  const land = landscape(area, depth, seed, lane, footprint, version)
  const batches = land.batches.map(pack).filter(Boolean)
  const g = { area, depth, seed, savedLanes: { [depth]: lane }, routeVersion: version,
    exploration: { explored: { [depth]: explored } } }
  const trails = pack(trailTerrain(g, depth))
  if (trails) {
    const geo = unpackMesh(trails)
    lightTrails(geo, g, depth)
    trails.daylight = geo.userData.daylight
    transfer.push(trails.daylight.buffer)
  }
  let ruin
  if (footprint.length) {
    const geo = ruinGeometry(depth)
    geo.computeBoundingSphere()
    const { center, radius } = geo.boundingSphere
    const { position, normal, color, uv } = geo.attributes
    ruin = { position: position.array, normal: normal.array, color: color.array, uv: uv.array,
      index: geo.index.array, sphere: { center: center.toArray(), radius } }
    transfer.push(position.array.buffer, normal.array.buffer, color.array.buffer, uv.array.buffer, geo.index.array.buffer)
  }
  const data = { ruin, batches, portal: pack(land.portal), sides: pack(land.sides), ends: land.ends.map(pack),
    foundation: land.foundation, keep: land.keep, ...surface, trails, explored }
  return { data, transfer }
}

// Intermediate LOD for sectors still prominent on screen after zooming out.
export function buildMedium({ area, depth, seed, lane, version, footprint, towers, explored, turfOnly }) {
  const transfer = []
  function pack(batch) {
    if (!batch?.vertexCount) return null
    const mesh = batch.packed()
    transfer.push(mesh.position.buffer, mesh.normal.buffer, mesh.color.buffer, mesh.index.buffer)
    if (mesh.canopy) transfer.push(mesh.canopy.buffer)
    return mesh
  }
  const { mesh, heights, lines, surfaceVertices } = turf(towers, area, seed, depth, lane, version, true)
  const grid = new Float32Array(lines)
  transfer.push(grid.buffer, heights.buffer)
  const surface = { turf: pack(mesh), heights, grid }
  turfSlopes(surface.turf, heights, surfaceVertices, transfer)
  if (turfOnly) return { data: surface, transfer }
  const land = mediumLandscape(area, depth, seed, lane, footprint, version)
  const batches = land.batches.map(pack).filter(Boolean)
  const g = { area, depth, seed, savedLanes: { [depth]: lane }, routeVersion: version,
    exploration: { explored: { [depth]: explored } } }
  const trails = pack(mediumTrailTerrain(g, depth))
  if (trails) {
    const geo = unpackMesh(trails)
    lightTrails(geo, g, depth)
    trails.daylight = geo.userData.daylight
    transfer.push(trails.daylight.buffer)
  }
  let ruin
  if (footprint.length) {
    const geo = ruinGeometry(depth, true)
    geo.computeBoundingSphere()
    const { center, radius } = geo.boundingSphere
    const { position, normal, color, uv } = geo.attributes
    ruin = { position: position.array, normal: normal.array, color: color.array, uv: uv.array,
      index: geo.index.array, sphere: { center: center.toArray(), radius } }
    transfer.push(position.array.buffer, normal.array.buffer, color.array.buffer, uv.array.buffer, geo.index.array.buffer)
  }
  const data = { ruin, batches, portal: pack(land.portal), sides: pack(land.sides), ends: land.ends.map(pack),
    foundation: land.foundation, keep: land.keep, ...surface, trails, explored }
  return { data, transfer }
}
