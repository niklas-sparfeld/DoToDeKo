import {
  cell, worldCell, fieldMargin, forestMargin, position, modelScale, elevation, elevationAt, areaOf, areaAt,
  regionX, sectorOf, sectorWidth, W, H, x, y, isGreatwood, isThreeWatches, isForestBoard, boardHeight,
} from './world.js'
import { enemy, heroStats } from './config.js'
import { targetableUnit } from './invisible.js'

// World pixels, independent of screen zoom. Both views use this projection.
export const half = 24,
  width = (W + H) * half,
  height = width / 2
export const pixels = half * Math.SQRT2
// Fade thresholds are multiples of the viewport-dependent tactical fit.
// Keep the starting zoom (2) fully tactical even when the fit reaches 1.
export const overviewZoomMin = 0.66
export const CAMERA_VIEW_STORAGE = 'bramblewatch.camera.view.v1'
export const MINIMAP_VIEW_STORAGE = 'bramblewatch.camera.minimap.v1'
const CAMERA_TILT_MIN = Math.PI / 9
const CAMERA_TILT_MAX = 4 * Math.PI / 9
const CAMERA_ZOOM_MAX = 5
const MINIMAP_ZOOM_MIN = 1
const MINIMAP_ZOOM_MAX = 4
const overviewFade = [1, 0.75]
const markerFade = [1, 0.82]
const labelFade = [0.82, 1]
const smooth = (t) => {
  const v = Math.max(0, Math.min(1, t))
  return v * v * (3 - 2 * v)
}
// Keep the entire board in front of the camera and the horizon above the viewport.
function distance(h, z) {
  return Math.max(40, 1.8 * h / (pixels * z))
}

// The minimap uses the same axes without perspective. The main view scales
// offsets from its focus by the ratio of focus distance to camera-space depth.
function projection(angle, tilt, view, cols = W, rows = H) {
  const depth = Math.sin(tilt), horizontal = Math.cos(tilt)
  const dx = Math.cos(angle) + Math.sin(angle), dz = Math.cos(angle) - Math.sin(angle)
  function flat(u, v) {
    u -= (cols - 1) / 2
    v -= (rows - 1) / 2
    return [width / 2 + half * (dz * u - dx * v), height / 2 + half * (dx * u + dz * v) * depth]
  }
  function project(u, v, h = 0) {
    const [a, b] = flat(u, v)
    if (!view) return [a, b - pixels * horizontal * h]
    const d = view.distance
    const toward = (b - view.b) * horizontal / (pixels * depth) + h * depth
    const scale = d / (d - toward)
    return [view.a + (a - view.a) * scale, view.b + (b - view.b - h * pixels * horizontal) * scale]
  }
  function ground(a, b, h = 0) {
    if (view) {
      // Intersect the cursor ray with the horizontal plane at height h.
      const d = view.distance
      const scale = (d * depth - h) / (d * depth + (b - view.b) * horizontal / pixels)
      a = view.a + (a - view.a) * scale
      b = view.b + (b - view.b) * scale
    }
    a = (a - width / 2) / (2 * half)
    b = (b + h * pixels * horizontal - height / 2) / (2 * half * depth)
    return [(cols - 1) / 2 + dz * a + dx * b, (rows - 1) / 2 - dx * a + dz * b]
  }
  const center = (i, stride = W) => project(x(i, stride), y(i, stride))
  function surfacePoint(a, b, area, offset = 0, stride = W) {
    if (area && typeof area === 'object') {
      stride = area.width ?? W
      for (const h of [0.5, 0.25]) {
        const point = ground(a, b, h)
        const i = cell(point[0] - offset, point[1], stride)
        if (i != null && areaOf(area, i) === 'ravine' &&
            elevationAt(area, i) === h) return point
      }
      return ground(a, b)
    }
    if (area === 'ravine') {
      for (const h of [0.5, 0.25]) {
        const point = ground(a, b, h)
        const i = cell(point[0] - offset, point[1], stride)
        if (i != null && elevation(area, i, stride) === h) return point
      }
    }
    return ground(a, b)
  }
  const tile = (a, b, area, offset = 0, stride = W) => {
    const point = surfacePoint(a, b, area, offset, stride)
    if (area?.width) return worldCell(area, ...point)
    return cell(point[0], point[1], stride)
  }
  function surfaceCenter(i, area, stride = W) {
    const width = area && typeof area === 'object' ? area.width ?? W : stride
    const h = area && typeof area === 'object' ? elevationAt(area, i) : elevation(area, i, width)
    return project(x(i, width), y(i, width), h)
  }
  return { angle, tilt, depth, dx, dz, flat, project, ground, center, surfacePoint, surfaceCenter, tile }
}
const initial = projection(0, Math.asin(0.5))
export const { project, ground, center, surfacePoint, surfaceCenter, tile, flat } = initial

// Adapt local tile IDs for input and tactical overlays without moving the camera.
export function localView(view, offset) {
  if (!offset) return view
  const local = ([u, v]) => [u - offset, v]
  const project = (u, v, h) => view.project(u + offset, v, h)
  const surfacePoint = (a, b, area) => local(view.surfacePoint(a, b, area, offset))
  return {
    project, surfacePoint,
    ground: (a, b, h) => local(view.ground(a, b, h)),
    tile: (a, b, area) => {
      const point = surfacePoint(a, b, area)
      return cell(point[0], point[1])
    },
    surfaceCenter: (i, area) =>
      project(x(i), y(i), area && typeof area === 'object' ? elevationAt(area, i) : elevation(area, i)),
  }
}

function elevationOf(context, u, width) {
  if (u.z != null) return u.z
  if (u.i == null) return 0
  if (context && typeof context === 'object') return elevationAt(context, u.i)
  return elevation(context, u.i, width)
}
function strideOf(context, width) {
  return context && typeof context === 'object' ? context.width ?? W : width
}

// Lay out the same fixed-pixel nameplates for drawing and picking, stacking melee opponents.
export function heroPlates(units, hero, zoom, area, view = initial) {
  const plates = []
  const width = strideOf(area, W)
  function add(u, stats, max, color, lift, gap = 0) {
    const scale = modelScale(stats)
    const h = elevationOf(area, u, width)
    const [a, b] = view.project(...position(u, width), h + (lift ?? 1.22 * scale))
    const base = view.project(...position(u, width), h)
    plates.push({ a, b: Math.min(b, base[1] - 14 * scale) - gap, u, stats, max, color })
  }
  for (const u of units) {
    const stats = enemy(u)
    if (u.structure) add(u, stats, u.max, stats.color)
    else if (stats.heroFinish) add(u, stats, u.max, stats.color, 1.22 * modelScale(stats), 12 / zoom)
  }
  for (const h of Array.isArray(hero) ? hero : [hero]) {
    if (!h?.active || h.respawn) continue
    const stats = heroStats(h)
    if (h.type === 'ranger') add(h, stats, stats.hp, '#69ffe0', 1.08, 12 / zoom)
    else add(h, stats, stats.hp, '#69ffe0', 1.22 * modelScale(stats), 12 / zoom)
  }
  plates.sort((l, r) => r.b - l.b)
  for (const [i, plate] of plates.entries()) {
    for (let j = 0; j < i; j++) {
      const other = plates[j]
      if (Math.abs(plate.a - other.a) * zoom < 92 && Math.abs(plate.b - other.b) * zoom < 28)
        plate.b = other.b - 28 / zoom
    }
  }
  return plates
}

// Pick against projected bodies, including airborne enemies and their health bars.
export function pickEnemy(units, [a, b], zoom, hero, area, view = initial) {
  const width = strideOf(area, W)
  const visible = units.filter(u => targetableUnit(area, u))
  for (const plate of heroPlates(visible, hero, zoom, area, view))
    if (units.includes(plate.u) && Math.abs(a - plate.a) * zoom <= 45 && b <= plate.b && (plate.b - b) * zoom <= 27)
      return plate.u
  let best = Infinity, hit
  for (const u of visible) {
    const scale = modelScale(enemy(u))
    const h = elevationOf(area, u, width)
    const [x0, y0] = view.project(...position(u, width), h)
    const height = 1.16 * scale
    const [x1, y1] = view.project(...position(u, width), h + height)
    const radius = Math.max(8 / zoom, 12 * scale)
    const rx = radius + Math.abs(x1 - x0) / 2
    const ry = Math.max(radius, Math.abs(y1 - y0) / 2 + 6 * scale + 3 / zoom)
    const d = Math.hypot(((x0 + x1) / 2 - a) / rx, ((y0 + y1) / 2 - b) / ry)
    if (d <= 1 && d < best) {
      best = d
      hit = u
    }
  }
  return hit
}
export function camera(w, h) {
  const view = {
    w, h, a: width / 2, b: height / 2, z: 2,
    get distance() { return distance(this.h, this.z) },
  }
  Object.assign(view, projection(0, initial.tilt, view))
  let glide = null
  view.isGuiding = () => glide !== null
  view.cancelGuide = () => { glide = null }
  view.rotate = (angle, tilt = view.tilt) => {
    view.cancelGuide()
    const focus = view.ground(view.a, view.b)
    const fit = view.tacticalFit()
    const ratio = view.z <= fit ? view.z / fit : null
    Object.assign(view, projection(angle, Math.max(Math.PI / 9, Math.min(4 * Math.PI / 9, tilt)), view))
    ;[view.a, view.b] = view.flat(...focus)
    if (ratio != null) view.z = Math.max(view.tacticalFit() * overviewZoomMin, view.tacticalFit() * ratio)
  }
  view.move = (a, b) => view.focus(...view.ground(a, b))
  view.frontier = 1
  view.margin = 0
  view.rows = H
  view.setFrontier = (frontier, margin = 0, rows = H) => {
    if (view.frontier === frontier && view.margin === margin && view.rows === rows) return
    const fit = view.tacticalFit()
    const ratio = view.z <= fit ? view.z / fit : null
    view.frontier = frontier
    view.margin = margin
    view.rows = rows
    view.focus(...view.ground(view.a, view.b))
    if (ratio != null)
      view.z = Math.max(view.tacticalFit() * overviewZoomMin, Math.min(5, view.tacticalFit() * ratio))
  }
  view.region = u => {
    const block = Math.max(0, Math.min(view.frontier - 1, Math.floor((u + 0.5) / W)))
    return view.frontier - block
  }
  view.window = () => {
    const [u] = view.ground(view.a, view.b)
    const center = view.region(u)
    let radius = 1
    for (const px of [0, view.w]) for (const py of [0, view.h]) {
      const [edge] = view.ground(...view.world(px, py))
      radius = Math.max(radius, Math.abs(view.region(edge) - center) + 1)
    }
    return { center, radius: Math.min(8, radius) }
  }
  const destination = (u, v) => {
    const right = view.frontier * W - 1
    return view.flat(Math.max(0, Math.min(right, u)), Math.max(-view.margin, Math.min(view.rows - 1 + view.margin, v)))
  }
  view.focus = (u, v) => {
    view.cancelGuide()
    ;[view.a, view.b] = destination(u, v)
  }
  // Start at the current pose, even when a new landmark supersedes a
  // deployment in the same snapshot. Manual focus, zoom and rotation win.
  view.guideTo = (u, v, z, lift = 0) => {
    const [a, b] = destination(u, v)
    const travel = Math.hypot(a - view.a, b - lift - view.b) * view.z
    glide = {
      a: view.a, b: view.b, z: view.z, endA: a, endB: b - lift, endZ: z,
      duration: Math.min(1400, 650 + travel * 0.45), start: null,
    }
  }
  view.advanceGuide = (now, reducedMotion = false) => {
    if (!glide) return false
    glide.start ??= now
    const t = reducedMotion ? 1 : smooth((now - glide.start) / glide.duration)
    view.a = glide.a + (glide.endA - glide.a) * t
    view.b = glide.b + (glide.endB - glide.b) * t
    view.z = glide.z + (glide.endZ - glide.z) * t
    if (t === 1) glide = null
    return !!glide
  }
  view.world = (px, py) => [view.a + (px - view.w / 2) / view.z, view.b + (py - view.h / 2) / view.z]
  view.fitScale = () => {
    // Find the largest zoom that fits the revealed world and its surrounding
    // forest fringe into the viewport.
    const cols = view.frontier * W
    const surround = 4.5
    const projected = []
    for (const u of [-0.5 - surround, cols - 0.5 + surround])
      for (const v of [-0.5 - surround - view.margin, view.rows - 0.5 + surround + view.margin])
        projected.push(view.flat(u, v))
    const minX = Math.min(...projected.map(p => p[0])), maxX = Math.max(...projected.map(p => p[0]))
    const minY = Math.min(...projected.map(p => p[1])), maxY = Math.max(...projected.map(p => p[1]))
    const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2
    const corners = projected.map(([a, b]) => [a - centerX, b - centerY])
    const available = Math.max(100, view.h - 165)
    const slope = 1 / (pixels * Math.tan(view.tilt))
    let low = 0, high = 5
    for (let i = 0; i < 20; i++) {
      const z = (low + high) / 2
      const d = distance(view.h, z)
      const fits = corners.every(([a, b]) => {
        const toward = b * slope
        if (!(d > toward)) return false
        const scale = d / (d - toward)
        return (2 * Math.abs(a) * scale + 40) * z <= view.w &&
          (2 * Math.abs(b) * scale + 85) * z <= available
      })
      if (fits) low = z
      else high = z
    }
    return low
  }
  view.tacticalFit = () => Math.min(1, view.fitScale())
  view.zoomRatio = () => {
    const fit = view.tacticalFit()
    return fit > 0 ? view.z / fit : Infinity
  }
  view.overviewMix = () =>
    smooth((overviewFade[0] - view.zoomRatio()) / (overviewFade[0] - overviewFade[1]))
  view.mapMarkerAlpha = () =>
    smooth((markerFade[0] - view.zoomRatio()) / (markerFade[0] - markerFade[1]))
  view.tacticalLabelAlpha = () =>
    smooth((view.zoomRatio() - labelFade[0]) / (labelFade[1] - labelFade[0]))
  view.anchor = (point, px, py) => {
    const [u, v] = view.ground(...view.world(px, py))
    const [a, b] = view.ground(view.a, view.b)
    view.focus(a + point[0] - u, b + point[1] - v)
  }
  view.zoom = (z, px = view.w / 2, py = view.h / 2) => {
    const point = view.ground(...view.world(px, py))
    const fit = view.tacticalFit()
    view.z = Math.max(fit * overviewZoomMin, Math.min(5, z))
    view.anchor(point, px, py)
  }
  return view
}

function insetMargin(margin) {
  if (typeof margin === 'number') return { top: margin, right: margin, bottom: margin, left: margin }
  return {
    top: margin?.top ?? 0,
    right: margin?.right ?? 0,
    bottom: margin?.bottom ?? 0,
    left: margin?.left ?? 0,
  }
}

function flatMinimap(scale, ox, oy, projectionView = initial) {
  return {
    scale, ox, oy,
    point: (u, v) => {
      const [a, b] = projectionView.project(u, v)
      return [ox + a * scale, oy + b * scale]
    },
    toWorld: (mx, my) => projectionView.ground((mx - ox) / scale, (my - oy) / scale),
  }
}

function fitWorldColumns(x, width, canvasWidth, canvasHeight, margin, projectionView = initial, view = null, extra = 0, rows = H) {
  const points = [
    [x - 0.5, -0.5 - extra], [x + width - 0.5, -0.5 - extra],
    [x - 0.5, rows - 0.5 + extra], [x + width - 0.5, rows - 0.5 + extra],
  ].map(([u, v]) => projectionView.project(u, v))
  const minX = Math.min(...points.map(p => p[0])), maxX = Math.max(...points.map(p => p[0]))
  const minY = Math.min(...points.map(p => p[1])), maxY = Math.max(...points.map(p => p[1]))
  const m = insetMargin(margin)
  const availableWidth = Math.max(1, canvasWidth - m.left - m.right)
  const availableHeight = Math.max(1, canvasHeight - m.top - m.bottom)
  const fitScale = Math.min(availableWidth / (maxX - minX), availableHeight / (maxY - minY))
  const zoom = Math.max(1, Math.min(4, view?.zoom ?? 1))
  const scale = fitScale * zoom
  const centerX = (minX + maxX) / 2,
    centerY = (minY + maxY) / 2
  const panX = Number.isFinite(view?.panX) ? view.panX : 0,
    panY = Number.isFinite(view?.panY) ? view.panY : 0
  const ox = m.left + availableWidth / 2 - centerX * scale + panX
  const oy = m.top + availableHeight / 2 - centerY * scale + panY
  const transform = flatMinimap(scale, ox, oy, projectionView)
  transform.fitScale = fitScale
  return transform
}

export function minimapTransform(g, canvasWidth, canvasHeight, margin = 6) {
  return fitWorldColumns(0, g.width ?? W, canvasWidth, canvasHeight, margin, initial, null, fieldMargin(g))
}

// Screen-space transform for the voxel overview rendered through the main
// camera. Centers follow the perspective projection exactly; the local tile
// basis is the analytic tangent at each tile so the cached map geometry lines
// up with the tactical overlay and input picking.
export function overviewTransform(view) {
  const z = view.z,
    w = view.w,
    h = view.h,
    d = view.distance,
    horizontal = Math.cos(view.tilt),
    k = horizontal / (pixels * view.depth)
  const basis = { duX: 0, duY: 0, dvX: 0, dvY: 0, dhX: 0, dhY: 0 }
  function state(u, v) {
    const [a, b] = view.flat(u, v)
    const alpha = a - view.a, beta = b - view.b
    const denom = Math.max(1e-6, d - beta * k)
    const scale = d / denom
    const screenX = w / 2 + alpha * scale * z
    const screenY = h / 2 + beta * scale * z
    return { alpha, beta, scale, screenX, screenY }
  }
  function point(u, v) {
    const s = state(u, v)
    return [s.screenX, s.screenY]
  }
  function at(u, v) {
    const { alpha, beta, scale, screenX, screenY } = state(u, v)
    const sc = z * scale, sc2 = sc * scale
    const shear = sc * alpha * k * scale / d
    const groundX = half * view.dz, groundVX = -half * view.dx
    const groundY = half * view.depth * view.dx, groundVY = half * view.depth * view.dz
    basis.duX = sc * groundX + shear * groundY
    basis.duY = sc2 * groundY
    basis.dvX = sc * groundVX + shear * groundVY
    basis.dvY = sc2 * groundVY
    const dscale = view.depth * scale * scale / d
    basis.dhX = z * alpha * dscale
    basis.dhY = z * (-pixels * horizontal * scale + beta * dscale)
    return [screenX, screenY]
  }
  return {
    point, at, basis: () => basis,
    dx: view.dx, dz: view.dz,
    depth: (u, v) => view.dx * u + view.dz * v,
    tile: half * z,
    orderKey: view.angle.toFixed(4),
    key: [view.w, view.h, view.z, view.a, view.b, view.angle, view.tilt].join('|'),
  }
}

export const overviewMargin = 28
export const minimapTilt = Math.asin(0.5)

export function resetMinimapView(view = {}) {
  view.angle = 0
  view.tilt = minimapTilt
  view.zoom = 1
  view.panX = 0
  view.panY = 0
  return view
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// Local identity for a board so a saved pan is only restored where those tile
// and pixel coordinates still refer to the same place.
export function cameraScope(g) {
  if (!g || typeof g !== 'object') return ''
  return [
    g.run?.id ?? '', g.seed ?? '', g.mode ?? '', g.area ?? '', g.world ?? '',
    g.width ?? '', g.frontier ?? '', g.depth ?? '', g.branch ?? '', g.outing ?? '',
  ].join('|')
}

export function normalizeCameraView(data) {
  if (!data || typeof data !== 'object') return null
  const u = finiteNumber(data.u), v = finiteNumber(data.v), z = finiteNumber(data.z)
  const angle = finiteNumber(data.angle), tilt = finiteNumber(data.tilt)
  if (u == null || v == null || z == null || angle == null || tilt == null || z <= 0) return null
  return {
    scope: typeof data.scope === 'string' ? data.scope : '',
    u, v, z, angle,
    tilt: Math.max(CAMERA_TILT_MIN, Math.min(CAMERA_TILT_MAX, tilt)),
  }
}

export function captureCameraView(view, scope = '') {
  if (!view) return null
  const [u, v] = view.ground(view.a, view.b)
  return normalizeCameraView({ scope, u, v, z: view.z, angle: view.angle, tilt: view.tilt })
}

export function applyCameraView(view, data) {
  const pose = normalizeCameraView(data)
  if (!view || !pose) return false
  view.rotate(pose.angle, pose.tilt)
  view.focus(pose.u, pose.v)
  const fit = view.tacticalFit()
  view.z = Math.max(fit * overviewZoomMin, Math.min(CAMERA_ZOOM_MAX, pose.z))
  return true
}

export function readCameraView(storage) {
  if (!storage) return null
  try {
    const raw = storage.getItem(CAMERA_VIEW_STORAGE)
    return raw ? normalizeCameraView(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function writeCameraView(storage, data) {
  if (!storage) return false
  const pose = normalizeCameraView(data)
  if (!pose) return false
  try {
    const raw = JSON.stringify(pose)
    if (storage.getItem(CAMERA_VIEW_STORAGE) === raw) return true
    storage.setItem(CAMERA_VIEW_STORAGE, raw)
    return true
  } catch {
    return false
  }
}

export function normalizeMinimapView(data) {
  const out = resetMinimapView()
  if (!data || typeof data !== 'object') return out
  const angle = finiteNumber(data.angle), tilt = finiteNumber(data.tilt), zoom = finiteNumber(data.zoom)
  if (angle != null) out.angle = angle
  if (tilt != null) out.tilt = Math.max(CAMERA_TILT_MIN, Math.min(CAMERA_TILT_MAX, tilt))
  if (zoom != null) out.zoom = Math.max(MINIMAP_ZOOM_MIN, Math.min(MINIMAP_ZOOM_MAX, zoom))
  if (out.zoom > MINIMAP_ZOOM_MIN) {
    const panX = finiteNumber(data.panX), panY = finiteNumber(data.panY)
    if (panX != null) out.panX = panX
    if (panY != null) out.panY = panY
  }
  if (typeof data.regionKey === 'string' && data.regionKey) out.regionKey = data.regionKey
  return out
}

export function captureMinimapView(view) {
  return normalizeMinimapView(view)
}

export function readMinimapView(storage) {
  if (!storage) return normalizeMinimapView()
  try {
    const raw = storage.getItem(MINIMAP_VIEW_STORAGE)
    return raw ? normalizeMinimapView(JSON.parse(raw)) : normalizeMinimapView()
  } catch {
    return normalizeMinimapView()
  }
}

export function writeMinimapView(storage, view) {
  if (!storage) return false
  const state = normalizeMinimapView(view)
  try {
    const raw = JSON.stringify(state)
    if (storage.getItem(MINIMAP_VIEW_STORAGE) === raw) return true
    storage.setItem(MINIMAP_VIEW_STORAGE, raw)
    return true
  } catch {
    return false
  }
}

// The revealed world block that contains the player; Journey worlds are the
// current frontier or any earlier sector the player walked back into.
export function worldRegion(g, focus = null) {
  const cols = g.width ?? W
  if (isForestBoard(g)) {
    return { x: 0, width: cols, depth: 1, area: 'forest', current: true }
  }
  if (g.mode !== 'journey') {
    return { x: 0, width: cols, depth: g.depth ?? 1, area: g.area, current: true }
  }
  const u = Number.isFinite(focus?.[0]) ? focus[0] : (cols - 1) / 2
  const block = Math.max(0, Math.min(cols / W - 1, Math.floor((u + 0.5) / W)))
  const depth = sectorOf(g, block * W)
  return {
    x: regionX(depth, g.frontier, g),
    width: sectorWidth(g, depth),
    depth,
    area: areaAt(depth, g),
    current: depth === (g.gates ? g.depth : g.frontier),
  }
}

// Minimap fitted to the whole revealed world the player is in, with optional
// zoom, pan and the same rotation/tilt controls as the main camera.
export function localMinimapTransform(g, canvasWidth, canvasHeight, focus = null, margin = 8, view = null) {
  const region = worldRegion(g, focus)
  const angle = Number.isFinite(view?.angle) ? view.angle : 0
  const tilt = Number.isFinite(view?.tilt)
    ? Math.max(Math.PI / 9, Math.min(4 * Math.PI / 9, view.tilt))
    : minimapTilt
  const greatwood = isForestBoard(g)
  const rows = boardHeight(g)
  const projectionView = greatwood
    ? projection(angle, tilt, null, g.width ?? W, rows)
    : angle === 0 && Math.abs(tilt - minimapTilt) < 1e-9
      ? initial
      : projection(angle, tilt)
  const t = fitWorldColumns(region.x, region.width, canvasWidth, canvasHeight, margin, projectionView, view, forestMargin(g, region.depth), rows)
  t.region = region
  return t
}

// Follow the deployed player; watchers follow the camera focus instead.
export function minimapFocus(g, view) {
  const hero = g?.hero
  if (Number.isFinite(hero?.a) && Number.isFinite(hero?.b)) return [hero.a, hero.b]
  if (view) return view.ground(view.a, view.b)
  return [((g?.width ?? W) - 1) / 2, (H - 1) / 2]
}
