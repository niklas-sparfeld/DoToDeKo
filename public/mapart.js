import { trailLight, woodlandLight } from './fog.js'
import {
  H, W, x, y, cell, fieldCell, fieldMargin, forestMargin, fieldTile, WOODS, position, hashSeed, treeAt, laneAt, specialAt, pads, elevationAt, areaOf, areaAt,
  regionX, sectorWidth, globalTile, sectorStart, sectorEnd, sectorMap, START, yardBarricades,
} from './world.js'
import { rules, enemy, itemTint } from './config.js'
import { plannedBuilds, ghostBlocked } from './actions.js'
import { half, localMinimapTransform, worldRegion, overviewTransform } from './camera.js'
import { flagOwner, cover as campCover, fires as campFires } from './camp-map.js'
import { ruinFootprint } from './expedition.js'
import { pingColor, PING_TICKS } from './ping.js'
import { isHidden } from './explore.js'
import { SANS, fade, outlineText, SELF_GREEN } from './labels.js'
import { controllerName } from './roster.js'

const ink = '#1c2934',
  gold = '#ffd46b',
  cream = '#fff0bb',
  mint = '#69ffe0'
const wooded = '#31533c',
  meadow = '#889451'
const ruinsEarth = '#8f6e4a',
  ravineClay = '#bb7551'

let c
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

function box(a, b, w, h, color) {
  c.fillStyle = color
  c.fillRect(Math.round(a), Math.round(b), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)))
}

function diamond(a, b, color, r = half) {
  c.beginPath()
  c.moveTo(a - r, b)
  c.lineTo(a, b - r / 2)
  c.lineTo(a + r, b)
  c.lineTo(a, b + r / 2)
  c.closePath()
  c.fillStyle = color
  c.fill()
}

function terrainColor(g, i) {
  if (treeAt(g, i)) return wooded
  const area = areaOf(g, i)
  if (area === 'ruins') {
    const row = y(i, g.width)
    return row < 0 || row >= H ? meadow : ruinsEarth
  }
  if (area === 'ravine' && laneAt(g, i)) return ravineClay
  return meadow
}

function markerBox(a, b, size, color) {
  const s = Math.max(2, Math.round(size))
  box(a - s / 2 - 1, b - s / 2 - 1, s + 2, s + 2, ink)
  box(a - s / 2, b - s / 2, s, s, color)
}

function markerDiamond(a, b, color, r) {
  diamond(a, b, ink, r + 1.5)
  diamond(a, b, color, r)
}

function inRegion(region, u, v) {
  if (!region) return true
  return u >= region.x - 0.5 && u <= region.x + region.width - 0.5 && v >= -0.5 - WOODS && v <= H - 0.5 + WOODS
}

function pingFlag(a, b, color, ping, unit, now) {
  const life = Math.min(1, ping.ttl / 12)
  const pop = Math.min(1, (PING_TICKS - ping.ttl + 2) / 3)
  const scale = life * pop * (1 + 0.07 * Math.sin(now * 6.5 + ping.player * 1.3))
  if (scale <= 0) return
  const h = Math.max(13, unit * 1.55) * scale
  const w = h * 0.58
  const pulse = (now * 0.9 + ping.player * 0.17) % 1
  const baseAlpha = c.globalAlpha
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.globalAlpha = baseAlpha * 0.65 * (1 - pulse) * life
  c.strokeStyle = color
  c.lineWidth = 1.5
  c.beginPath()
  c.ellipse(a, b, Math.max(2, h * 0.24) + pulse * h * 0.45, (Math.max(2, h * 0.24) + pulse * h * 0.45) / 2, 0, 0, Math.PI * 2)
  c.stroke()
  c.globalAlpha = baseAlpha * life
  c.strokeStyle = ink
  c.lineWidth = Math.max(2.5, h * 0.18)
  c.beginPath()
  c.moveTo(a, b)
  c.lineTo(a, b - h)
  c.stroke()
  c.strokeStyle = color
  c.lineWidth = Math.max(1, h * 0.09)
  c.beginPath()
  c.moveTo(a, b)
  c.lineTo(a, b - h)
  c.stroke()
  c.beginPath()
  c.moveTo(a, b - h)
  c.lineTo(a + w, b - h + w * 0.34)
  c.lineTo(a, b - h + w * 0.68)
  c.closePath()
  c.fillStyle = color
  c.fill()
  c.strokeStyle = ink
  c.lineWidth = Math.max(1, h * 0.07)
  c.stroke()
  c.restore()
}

function drawMinimapMarkers(g, t) {
  const region = t.region
  const unit = Math.max(4, Math.min(14, 20 * t.scale))
  const pointOf = u => t.point(...position(u, g.width))
  const tileCenter = i => t.point(x(i, g.width), y(i, g.width))
  const tileIn = i => inRegion(region, x(i, g.width), y(i, g.width))
  const posIn = u => {
    const [a, b] = position(u, g.width)
    return inRegion(region, a, b)
  }

  for (let depth = 1; depth <= (g.mode === 'journey' ? g.frontier : 1); depth++) {
    if (g.mode === 'journey' && region && depth !== region.depth) continue
    if ((g.mode === 'journey' ? areaAt(depth, g) : g.area) !== 'ruins') continue
    const r = Math.max(2.5, unit * 0.7)
    for (const local of pads) {
      const i = g.mode === 'journey' ? globalTile(g, local, depth) : local
      if (!tileIn(i)) continue
      const [a, b] = tileCenter(i)
      markerDiamond(a, b, gold, r)
    }
  }

  const ringDepth = g.mode === 'journey' ? region?.depth ?? g.frontier : g.frontier
  const ringStart = g.mode === 'journey' ? sectorStart(g, ringDepth) : sectorStart(g)
  const ringEnd = g.mode === 'journey' ? sectorEnd(g, ringDepth) : sectorEnd(g)
  const ringRadius = Math.max(3.5, unit * 0.8)
  for (const i of [ringStart, ringEnd]) {
    if (!tileIn(i)) continue
    const [a, b] = tileCenter(i)
    c.beginPath()
    c.arc(a, b, ringRadius + 1.5, 0, Math.PI * 2)
    c.fillStyle = ink
    c.fill()
    c.beginPath()
    c.arc(a, b, ringRadius, 0, Math.PI * 2)
    c.fillStyle = i === ringStart ? '#bd53ff' : '#46bbff'
    c.fill()
    c.strokeStyle = '#ffffff'
    c.lineWidth = Math.max(1, ringRadius * 0.16)
    c.stroke()
  }

  for (const tower of g.towers) {
    if (!tileIn(tower.i) || isHidden(g, tower.i)) continue
    const [a, b] = tileCenter(tower.i)
    markerBox(a, b, unit, rules.towers[tower.type].color)
  }
  if (g.routeVersion && g.mode === 'journey' && g.light?.location === 'yard' &&
      (!region || region.depth === 7)) {
    for (const bar of yardBarricades) {
      const raised = g.light.sites.some(s => s.name === bar.flag && s.powered)
      for (const [a, b] of bar.tiles) {
        const i = globalTile(g, b * W + a, 7)
        if (!tileIn(i) || isHidden(g, i)) continue
        const [u, v] = tileCenter(i)
        markerBox(u, v, Math.max(2, unit * 0.55), raised ? '#e2b273' : '#8b6845')
      }
    }
  }
  for (const o of plannedBuilds(g)) {
    if (!tileIn(o.i) || isHidden(g, o.i)) continue
    const [a, b] = tileCenter(o.i)
    const size = Math.max(3, unit * 0.8)
    box(a - size / 2 - 2, b - size / 2 - 2, size + 4, size + 4, ink)
    box(a - size / 2, b - size / 2, size, size, ghostBlocked(g, o.order) ? '#ff6b5c' : rules.towers[o.type].color)
  }
  for (const u of g.allies) {
    if (!posIn(u)) continue
    const i = cell(u.a, u.b, g.width)
    if (isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    markerBox(a, b, unit * 1.5, '#57ffdf')
  }
  for (const u of g.units) {
    if (u.structure || !posIn(u)) continue
    const i = cell(u.a, u.b, g.width)
    if (isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    markerBox(a, b, unit * 1.5, enemy(u).color)
  }
  for (const pile of g.groundItems ?? []) {
    if (!inRegion(region, pile.a, pile.b)) continue
    const entry = rules.loadouts.items[pile.item]
    const i = fieldCell(pile.a, pile.b, g.width)
    if (!entry || i == null || isHidden(g, i)) continue
    const [a, b] = t.point(pile.a, pile.b)
    markerDiamond(a, b, itemTint(entry), Math.max(2.5, unit * 0.55))
  }
  if (g.camp && (!region || region.area === 'camp')) {
    const offset = region?.x ?? 0
    for (const f of g.camp.bots) if (f.hp) {
      const [fa, fb] = position(f, g.width)
      if (!inRegion(region, fa, fb)) continue
      const [a, b] = t.point(fa, fb)
      markerDiamond(a, b, f.team ? '#ff5142' : mint, Math.max(2.5, unit * 0.55))
    }
    for (const flag of g.camp.flags) {
      const [a, b] = t.point(flag.a + offset, flag.b)
      markerDiamond(a, b, [mint, '#ff5142'][flagOwner(flag)] ?? cream, Math.max(3, unit * 1.05))
    }
  }
  for (const actor of g.party) if (actor.active && !actor.respawn) {
    if (!posIn(actor)) continue
    const [a, b] = pointOf(actor)
    const outer = unit * 2.1,
      inner = unit * 1.6
    box(a - outer / 2, b - outer / 2, outer, outer, ink)
    box(a - inner / 2, b - inner / 2, inner, inner, actor === g.hero ? mint : gold)
    if (actor === g.hero) {
      c.strokeStyle = '#ffffffdd'
      c.lineWidth = Math.max(1.5, unit * 0.14)
      c.strokeRect(Math.round(a - outer / 2) - 2, Math.round(b - outer / 2) - 2, Math.round(outer) + 4, Math.round(outer) + 4)
    }
  }
  for (const u of g.units) if (enemy(u).heroFinish && posIn(u)) {
    const i = cell(u.a, u.b, g.width)
    if (isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    diamond(a, b, ink, Math.max(4, unit * 1.9))
    diamond(a, b, enemy(u).color, Math.max(3, unit * 1.45))
  }
  const now = performance.now() / 1000
  for (const p of g.pings ?? []) {
    if (!inRegion(region, p.a, p.b)) continue
    const [a, b] = t.point(p.a, p.b)
    pingFlag(a, b, pingColor(p.player), p, unit, now)
  }
}

// Local minimap fitted to the whole revealed world the player is in. It keeps
// the game's projection controls: wheel zoom, pan and middle-drag rotate/tilt.
export function minimap(canvas, g, focus = null, view = null) {
  if (view) {
    const focusRegion = worldRegion(g, focus)
    const regionKey = [
      g.mode, g.width, g.seed, g.frontier, g.depth ?? 1,
      focusRegion.depth, focusRegion.x, focusRegion.width,
    ].join('|')
    if (view.regionKey !== regionKey) {
      view.regionKey = regionKey
      view.panX = 0
      view.panY = 0
    }
  }
  const t = localMinimapTransform(g, canvas.width, canvas.height, focus, 8, view)
  const region = t.region
  c = canvas.getContext('2d')
  const bg = c.createLinearGradient(0, 0, 0, canvas.height)
  bg.addColorStop(0, '#173b48')
  bg.addColorStop(1, '#102b36')
  c.fillStyle = bg
  c.fillRect(0, 0, canvas.width, canvas.height)

  // Project tile diamonds through the current minimap orientation and zoom.
  const [ax, ay] = t.point(0, 0)
  const [uxPoint, uyPoint] = t.point(1, 0)
  const [vxPoint, vyPoint] = t.point(0, 1)
  const expand = 1.025
  const hux = (uxPoint - ax) * 0.5 * expand,
    huy = (uyPoint - ay) * 0.5 * expand
  const hvx = (vxPoint - ax) * 0.5 * expand,
    hvy = (vyPoint - ay) * 0.5 * expand
  const extra = forestMargin(g, region.depth)
  for (let v = -extra; v < H + extra; v++) for (let u = region.x; u < region.x + region.width; u++) {
    const i = fieldCell(u, v, g.width)
    if (isHidden(g, i)) continue
    const [a, b] = t.point(u, v)
    c.beginPath()
    c.moveTo(a - hux - hvx, b - huy - hvy)
    c.lineTo(a + hux - hvx, b + huy - hvy)
    c.lineTo(a + hux + hvx, b + huy + hvy)
    c.lineTo(a - hux + hvx, b - huy + hvy)
    c.closePath()
    c.fillStyle = terrainColor(g, i)
    c.fill()
  }
  if (extra) {
    const map = sectorMap(g.seed, region.area, region.depth, g.savedLanes?.[region.depth], g.routeVersion)
    if (map.explore)
      for (const { entrance } of map.explore.sites)
        markerDiamond(...t.point(region.x + x(entrance), y(entrance)), gold, 3)
  }
  drawMinimapMarkers(g, t)
}

/* --------------------------------------------------------------------------
   Voxel world overview. Full voxel models (32 voxel units per tile) are
   reduced to a handful of coarse blocks per tile, with extra map-only
   detailing for roads, banks, tents, portals, keeps, trees and landmarks.
   -------------------------------------------------------------------------- */

const shadeCache = new Map()
function shade(hex, factor) {
  const key = hex + '|' + Math.round(factor * 100)
  let value = shadeCache.get(key)
  if (value) return value
  let raw = hex[0] === '#' ? hex.slice(1) : hex
  if (raw.length === 3) raw = raw.split('').map(ch => ch + ch).join('')
  const value24 = Number.parseInt(raw, 16)
  const r = Math.min(255, Math.max(0, Math.round(((value24 >> 16) & 255) * factor)))
  const g = Math.min(255, Math.max(0, Math.round(((value24 >> 8) & 255) * factor)))
  const b = Math.min(255, Math.max(0, Math.round((value24 & 255) * factor)))
  value = `rgb(${r},${g},${b})`
  shadeCache.set(key, value)
  return value
}

let duX = 0, duY = 0, dvX = 0, dvY = 0, dhX = 0, dhY = 0
let faceU = true, faceV = true

function localPoint(cx, cy, u, v, z) {
  return [
    cx + duX * u + dvX * v + dhX * z,
    cy + duY * u + dvY * v + dhY * z,
  ]
}

function setBasis(t, u, v) {
  const point = t.at(u, v)
  const b = t.basis()
  duX = b.duX
  duY = b.duY
  dvX = b.dvX
  dvY = b.dvY
  dhX = b.dhX
  dhY = b.dhY
  return point
}

function drawTop(cx, cy, hu, hv, z, color, ou = 0, ov = 0) {
  c.fillStyle = color
  c.beginPath()
  for (const [su, sv, index] of [[-hu, -hv, 0], [hu, -hv, 1], [hu, hv, 2], [-hu, hv, 3]]) {
    const [a, b] = localPoint(cx, cy, ou + su, ov + sv, z)
    if (index) c.lineTo(a, b)
    else c.moveTo(a, b)
  }
  c.closePath()
  c.fill()
}

function drawFace(cx, cy, hu, hv, zTop, zBot, color, axis, factor, ou = 0, ov = 0) {
  let u1, v1, u2, v2
  if (axis === 'u') {
    u1 = ou + hu; v1 = ov - hv; u2 = ou + hu; v2 = ov + hv
  } else if (axis === '-u') {
    u1 = ou - hu; v1 = ov + hv; u2 = ou - hu; v2 = ov - hv
  } else if (axis === 'v') {
    u1 = ou - hu; v1 = ov + hv; u2 = ou + hu; v2 = ov + hv
  } else {
    u1 = ou + hu; v1 = ov - hv; u2 = ou - hu; v2 = ov - hv
  }
  const [x1, y1] = localPoint(cx, cy, u1, v1, zTop)
  const [x2, y2] = localPoint(cx, cy, u2, v2, zTop)
  const [x3, y3] = localPoint(cx, cy, u2, v2, zBot)
  const [x4, y4] = localPoint(cx, cy, u1, v1, zBot)
  c.fillStyle = shade(color, factor)
  c.beginPath()
  c.moveTo(x1, y1)
  c.lineTo(x2, y2)
  c.lineTo(x3, y3)
  c.lineTo(x4, y4)
  c.closePath()
  c.fill()
}

function drawBox(cx, cy, hu, hv, z0, z1, color, ou = 0, ov = 0, topFactor = 1.08) {
  if (z1 > z0) {
    if (faceV) drawFace(cx, cy, hu, hv, z1, z0, color, 'v', 0.72, ou, ov)
    if (faceU) drawFace(cx, cy, hu, hv, z1, z0, color, 'u', 0.55, ou, ov)
    if (!faceV) drawFace(cx, cy, hu, hv, z1, z0, color, '-v', 0.72, ou, ov)
    if (!faceU) drawFace(cx, cy, hu, hv, z1, z0, color, '-u', 0.55, ou, ov)
  }
  drawTop(cx, cy, hu, hv, z1, shade(color, topFactor), ou, ov)
}

function drawShadow(cx, cy, hu, hv, z, alpha = 0.22, ou = 0.10, ov = 0.10) {
  drawTop(cx, cy, hu, hv, z + 0.008, `rgba(7,18,17,${alpha})`, ou, ov)
}

const TREE = {
  pine: ['#204337', '#235442', '#326243', '#43764a', '#55854a'],
  grove: ['#395f49', '#486748', '#657c3c', '#516b3b', '#78863e'],
  trunk: '#65452e',
  flowers: ['#f3d9aa', '#e3ad42', '#ae573d'],
}

function drawTree(cx, cy, z, h, area, detail, sizeMul = 1, jitterU = 0, jitterV = 0) {
  if (jitterU || jitterV) {
    cx += duX * jitterU + dvX * jitterV
    cy += duY * jitterU + dvY * jitterV
  }
  const pine = (h >>> 5) % (area === 'camp' || area === 'ruins' ? 3 : 4) === 0
  const scale = (0.84 + ((h >>> 8) & 31) / 100) * sizeMul
  if (detail === 0) {
    drawBox(cx, cy, 0.31 * scale, 0.31 * scale, z, z + 0.34 * scale, pine ? '#235442' : '#486748', 0, 0, 1.1)
    return
  }
  drawShadow(cx, cy, 0.33 * scale, 0.33 * scale, z, 0.20, 0.12, 0.10)
  drawBox(cx, cy, 0.075 * scale, 0.075 * scale, z, z + 0.21 * scale, TREE.trunk, 0, 0, 1.02)
  const base = z + 0.16 * scale
  if (pine) {
    const tone = (h >>> 12) & 1
    drawBox(cx, cy, 0.34 * scale, 0.34 * scale, base, base + 0.22 * scale, tone ? TREE.pine[1] : TREE.pine[2], 0, 0)
    drawBox(cx, cy, 0.25 * scale, 0.25 * scale, base + 0.18 * scale, base + 0.42 * scale, TREE.pine[2], 0, 0)
    if (detail > 1) {
      drawBox(cx, cy, 0.16 * scale, 0.16 * scale, base + 0.38 * scale, base + 0.63 * scale, TREE.pine[4], 0, 0)
      if (((h >>> 15) & 15) === 0)
        drawBox(cx, cy, 0.06 * scale, 0.06 * scale, base + 0.63 * scale, base + 0.72 * scale, '#d98949', 0, 0)
    }
  } else {
    const lower = (h >>> 13) & 1 ? TREE.grove[1] : TREE.grove[0]
    const middle = (h >>> 14) & 1 ? TREE.grove[2] : TREE.grove[3]
    drawBox(cx, cy, 0.37 * scale, 0.36 * scale, base, base + 0.25 * scale, lower, 0.04 * scale, -0.03 * scale)
    drawBox(cx, cy, 0.27 * scale, 0.26 * scale, base + 0.20 * scale, base + 0.43 * scale, middle, -0.07 * scale, 0.05 * scale)
    if (detail > 1) {
      drawBox(cx, cy, 0.16 * scale, 0.15 * scale, base + 0.39 * scale, base + 0.54 * scale, TREE.grove[4], 0.02 * scale, -0.04 * scale)
      if (((h >>> 16) & 31) === 0)
        drawBox(cx, cy, 0.07 * scale, 0.07 * scale, base + 0.40 * scale, base + 0.48 * scale, TREE.flowers[(h >>> 18) % 3], 0.14 * scale, -0.10 * scale)
    }
  }
}

function drawGrassDetail(cx, cy, z, h, style) {
  const ou = (((h >>> 16) & 15) / 15 - 0.5) * 0.62
  const ov = (((h >>> 20) & 15) / 15 - 0.5) * 0.62
  const kind = (h >>> 24) % (style === 'ruins' ? 4 : 6)
  if (kind === 0 && style !== 'ruins' && style !== 'ravine') {
    drawBox(cx, cy, 0.05, 0.05, z, z + 0.045, '#4d7a3a', ou, ov, 1.05)
    drawBox(cx, cy, 0.065, 0.065, z + 0.045, z + 0.085, TREE.flowers[(h >>> 26) % 3], ou, ov, 1.18)
  } else if (kind === 1 && style === 'ruins') {
    drawBox(cx, cy, 0.07, 0.06, z, z + 0.07, '#9f8f74', ou, ov, 1.08)
  } else {
    drawBox(cx, cy, 0.06, 0.04, z, z + 0.035 + 0.03 * (kind % 2), kind % 2 ? '#8caf54' : '#5d823c', ou, ov, 1.06)
  }
}

function drawPad(cx, cy, z) {
  drawShadow(cx, cy, 0.40, 0.40, z, 0.18, 0.06, 0.06)
  drawBox(cx, cy, 0.40, 0.40, z, z + 0.10, '#e3b45e')
  drawBox(cx, cy, 0.31, 0.31, z + 0.10, z + 0.145, '#5d3c26')
  drawBox(cx, cy, 0.18, 0.18, z + 0.145, z + 0.175, '#ffdc7f', 0, 0, 1.15)
}

function drawRuin(cx, cy, z, depth) {
  drawShadow(cx, cy, 0.92, 0.92, z, 0.26, 0.08, 0.08)
  drawBox(cx, cy, 0.82, 0.82, z, z + 0.16, '#736556')
  if (depth === 1) {
    drawBox(cx, cy, 0.54, 0.54, z + 0.16, z + 1.1, '#c9bd97')
    drawBox(cx, cy, 0.66, 0.66, z + 1.1, z + 1.23, '#955634')
    drawBox(cx, cy, 0.05, 0.05, z + 1.23, z + 2.2, '#452e21', -0.3, -0.3)
    drawBox(cx, cy, 0.3, 0.05, z + 1.79, z + 2.16, '#be3522', 0, -0.3)
  } else if (depth === 2) {
    drawBox(cx, cy, 0.63, 0.63, z + 0.16, z + 0.36, '#35847a')
    drawBox(cx, cy, 0.39, 0.39, z + 0.36, z + 1.06, '#eab252')
    drawBox(cx, cy, 0.34, 0.34, z + 0.5, z + 1.18, '#65d4ef', 0.12, 0.12)
  } else {
    drawBox(cx, cy, 0.62, 0.56, z + 0.16, z + 0.92, '#c9bd97')
    drawBox(cx, cy, 0.7, 0.65, z + 0.92, z + 1.24, '#bc4e2c')
    drawBox(cx, cy, 0.19, 0.19, z + 1.24, z + 2.04, '#893d29', -0.3, -0.3)
  }
}

function drawPortal(cx, cy, z) {
  drawShadow(cx, cy, 0.30, 0.30, z, 0.22, 0.08, 0.08)
  const colors = ['#413546', '#694761', '#966786', '#c693a6', '#ffdcbf']
  drawBox(cx, cy, 0.34, 0.34, z, z + 0.12, colors[0])
  drawBox(cx, cy, 0.25, 0.25, z + 0.12, z + 0.50, colors[1])
  drawBox(cx, cy, 0.18, 0.18, z + 0.50, z + 0.68, colors[2])
  drawBox(cx, cy, 0.11, 0.11, z + 0.68, z + 0.82, colors[3])
  drawBox(cx, cy, 0.07, 0.07, z + 0.90, z + 1.00, colors[4], 0, 0, 1.2)
  // A pair of side shards.
  drawBox(cx, cy, 0.09, 0.09, z + 0.12, z + 0.32, colors[2], 0, 0.31)
  drawBox(cx, cy, 0.09, 0.09, z + 0.12, z + 0.32, colors[2], 0, -0.31)
}

function drawKeep(cx, cy, z) {
  drawShadow(cx, cy, 0.46, 0.46, z, 0.24, 0.10, 0.10)
  drawBox(cx, cy, 0.46, 0.44, z, z + 0.16, '#b7a88c')
  for (const ov of [-0.31, 0.31]) {
    drawBox(cx, cy, 0.15, 0.14, z + 0.16, z + 0.56, '#ead3b1', 0, ov)
    drawBox(cx, cy, 0.18, 0.17, z + 0.56, z + 0.67, '#be693e', 0, ov)
    drawBox(cx, cy, 0.10, 0.10, z + 0.67, z + 0.77, '#a44b32', 0, ov)
  }
  drawBox(cx, cy, 0.31, 0.29, z + 0.16, z + 0.68, '#e1cda8')
  drawBox(cx, cy, 0.10, 0.04, z + 0.28, z + 0.48, '#ffd46b', 0, 0.30, 1.12)
  drawBox(cx, cy, 0.38, 0.34, z + 0.68, z + 0.81, '#be693e')
  drawBox(cx, cy, 0.22, 0.20, z + 0.81, z + 0.96, '#a44b32')
  drawBox(cx, cy, 0.025, 0.025, z + 0.96, z + 1.16, '#e6d4af')
  drawBox(cx, cy, 0.13, 0.03, z + 1.04, z + 1.13, '#377b9a', 0.11, 0, 1.12)
}

function drawTower(cx, cy, z, type, level, building) {
  const stats = rules.towers[type]
  const color = stats.color
  const scale = building ? 0.45 : 1
  const k = building ? 1 : 1.08
  const zAt = fraction => z + fraction * scale
  const b = (hu, hv, z0, z1, color, ou = 0, ov = 0, topFactor = 1.08) =>
    drawBox(cx, cy, hu * k, hv * k, z + (z0 - z) * k, z + (z1 - z) * k, color, ou * k, ov * k, topFactor)
  const s = (hu, hv, a, ou, ov) => drawShadow(cx, cy, hu * k, hv * k, z, a, ou * k, ov * k)
  s(0.36, 0.36, building ? 0.14 : 0.22, 0.08, 0.08)
  if (stats.structure === 'rune') {
    b(0.40, 0.40, z, z + 0.11 * scale, '#b69778')
    b(0.31, 0.31, zAt(0.11), zAt(0.16), '#66616a')
    b(0.17, 0.17, zAt(0.16), zAt(0.34), color)
    b(0.09, 0.09, zAt(0.34), zAt(0.48), '#ffe8a2', 0, 0, 1.2)
    if (level > 0) b(0.125, 0.125, zAt(0.34), zAt(0.43), color, 0, 0, 1.15)
    if (level > 1) b(0.05, 0.05, zAt(0.48), zAt(0.58), color, 0, 0, 1.15)
    return
  }
  if (stats.structure === 'solid') {
    b(0.38, 0.38, z, z + 0.12 * scale, '#66616a')
    b(0.29, 0.29, zAt(0.12), zAt(0.52), '#dfceb0')
    b(0.31, 0.31, zAt(0.12), zAt(0.20), color)
    b(0.35, 0.35, zAt(0.52), zAt(0.63), '#a44b32')
    b(0.21, 0.21, zAt(0.63), zAt(0.76), '#b8583a')
    b(0.10, 0.10, zAt(0.76), zAt(0.99), color, 0, 0, 1.14)
    if (level > 0) b(0.05, 0.05, zAt(0.99), zAt(1.10), '#ffda83', 0, 0, 1.18)
    return
  }
  b(0.35, 0.35, z, z + 0.20 * scale, '#d6c6a8')
  b(0.27, 0.27, zAt(0.20), zAt(0.48), '#dfceb0')
  b(0.29, 0.29, zAt(0.23), zAt(0.32), color)
  b(0.34, 0.34, zAt(0.48), zAt(0.58), '#55362a')
  b(0.27, 0.27, zAt(0.58), zAt(0.70), color)
  b(0.12, 0.12, zAt(0.70), zAt(0.80), level > 0 ? '#ffda83' : '#e6d4af', 0, 0, 1.14)
  if (level > 1) b(0.06, 0.06, zAt(0.80), zAt(0.88), color, 0, 0, 1.16)
}

function drawGhost(cx, cy, z, type, blocked) {
  c.save()
  c.globalAlpha = 0.62
  drawBox(cx, cy, 0.31, 0.31, z, z + 0.16, '#23323a')
  drawBox(cx, cy, 0.25, 0.25, z + 0.16, z + 0.42, blocked ? '#ff6b5c' : rules.towers[type].color)
  drawBox(cx, cy, 0.12, 0.12, z + 0.42, z + 0.52, '#fff0cd', 0, 0, 1.12)
  c.restore()
}

function drawStructure(cx, cy, z, structure, color) {
  const nexus = structure === 'Nexus'
  const k = 1.16
  const b = (hu, hv, z0, z1, color, ou = 0, ov = 0, topFactor = 1.08) =>
    drawBox(cx, cy, hu * k, hv * k, z + (z0 - z) * k, z + (z1 - z) * k, color, ou * k, ov * k, topFactor)
  drawShadow(cx, cy, (nexus ? 0.42 : 0.35) * k, (nexus ? 0.42 : 0.35) * k, z, 0.22, 0.08 * k, 0.08 * k)
  b(0.40, 0.40, z, z + 0.12, '#45475a')
  b(0.32, 0.32, z + 0.12, z + 0.25, '#b7b49c')
  if (nexus) {
    b(0.22, 0.22, z + 0.25, z + 0.49, color)
    b(0.13, 0.13, z + 0.49, z + 0.68, '#ffda83', 0, 0, 1.18)
    for (const [ou, ov] of [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]])
      b(0.08, 0.08, z + 0.25, z + 0.50, color, ou, ov)
  } else {
    b(0.21, 0.21, z + 0.25, z + 0.59, '#737485')
    b(0.24, 0.24, z + 0.59, z + 0.70, color)
    b(0.30, 0.30, z + 0.70, z + 0.80, '#c7bfa5')
    b(0.08, 0.08, z + 0.80, z + 0.90, color, 0, 0, 1.15)
  }
}

function drawTent(cx, cy, z, w, d) {
  const s = Math.min(w, d) / 2
  drawShadow(cx, cy, s * 0.9, s * 0.9, z, 0.22, 0.12, 0.12)
  drawBox(cx, cy, w * 0.43, d * 0.43, z, z + 0.18, '#a6784c')
  drawBox(cx, cy, w * 0.35, d * 0.35, z + 0.18, z + 0.32, '#c49764')
  drawBox(cx, cy, w * 0.24, d * 0.24, z + 0.32, z + 0.45, '#d6ab77')
  drawBox(cx, cy, w * 0.10, d * 0.10, z + 0.45, z + 0.53, '#e6c08d', 0, 0, 1.12)
  drawBox(cx, cy, Math.min(0.16, w * 0.06), 0.03, z + 0.02, z + 0.17, '#5b3b26', 0, d * 0.40, 1.02)
}

function drawCampWall(cx, cy, z, w, d) {
  drawShadow(cx, cy, Math.max(0.15, w * 0.5), Math.max(0.15, d * 0.5), z, 0.20, 0.08, 0.08)
  drawBox(cx, cy, Math.max(0.12, w * 0.5), Math.max(0.12, d * 0.5), z, z + 0.42, '#7f5135')
  drawBox(cx, cy, Math.max(0.12, w * 0.5), Math.max(0.12, d * 0.5), z + 0.42, z + 0.49, '#9a6a3f')
}

function drawCrate(cx, cy, z, w, d) {
  drawShadow(cx, cy, w * 0.42, d * 0.42, z, 0.18, 0.06, 0.06)
  drawBox(cx, cy, w * 0.42, d * 0.42, z, z + 0.26, '#7a5a3e')
  drawBox(cx, cy, w * 0.42, d * 0.42, z + 0.26, z + 0.32, '#9a744d')
}

function drawCampfire(cx, cy, z) {
  drawShadow(cx, cy, 0.17, 0.17, z, 0.18, 0.05, 0.05)
  drawBox(cx, cy, 0.14, 0.14, z, z + 0.055, '#413546')
  drawBox(cx, cy, 0.07, 0.07, z + 0.055, z + 0.16, '#ffb347')
  drawBox(cx, cy, 0.045, 0.045, z + 0.16, z + 0.24, '#ffe08a', 0, 0, 1.15)
}

function drawFlag(cx, cy, z, owner) {
  const cloth = owner === null ? cream : owner === 0 ? '#3ff2d4' : '#ff6f60'
  drawTop(cx, cy, 0.42, 0.42, z + 0.006, 'rgba(7,18,17,0.28)', 0.06, 0.06)
  drawTop(cx, cy, 0.34, 0.34, z + 0.014, shade(cloth, 0.9))
  drawBox(cx, cy, 0.14, 0.14, z, z + 0.08, '#3e4b47')
  drawBox(cx, cy, 0.032, 0.032, z + 0.08, z + 0.90, '#e6d4af')
  drawBox(cx, cy, 0.24, 0.035, z + 0.64, z + 0.82, cloth, 0.18, 0, 1.12)
}

function drawUnit(cx, cy, z, color, size, height, crown = false) {
  drawShadow(cx, cy, size * 1.35, size * 1.35, z, 0.22, 0.06, 0.06)
  drawBox(cx, cy, size, size, z, z + height, color)
  if (size > 0.19) drawBox(cx, cy, size * 0.68, size * 0.62, z + height, z + height + 0.085, shade(color, 1.22))
  if (crown) drawBox(cx, cy, size * 0.45, size * 0.45, z + height + 0.085, z + height + 0.16, '#ffda83', 0, 0, 1.18)
}

function drawHero(cx, cy, z, self, { color: tint = null, ranger = false, scale = 1 } = {}) {
  const color = tint ?? (self ? mint : gold)
  const k = 1.24 * scale
  const b = (hu, hv, z0, z1, color, ou = 0, ov = 0, topFactor = 1.08) =>
    drawBox(cx, cy, hu * k, hv * k, z + z0 * k, z + z1 * k, color, ou * k, ov * k, topFactor)
  drawTop(cx, cy, 0.44 * k, 0.44 * k, z + 0.012 * k,
    self ? 'rgba(105,255,224,0.34)' : fade(color, 0.22))
  drawShadow(cx, cy, 0.24 * k, 0.24 * k, z, 0.22, 0.05 * k, 0.05 * k)
  b(0.23, 0.22, 0, 0.22, color)
  b(0.16, 0.15, 0.22, 0.40, shade(color, 1.14))
  if (ranger) {
    // Long rifle slung across the shoulders and a broad hat mark riflemen.
    b(0.34, 0.035, 0.24, 0.31, shade(color, 1.3), 0, 0.14)
    b(0.16, 0.15, 0.40, 0.48, '#fff0cd', 0, 0, 1.08)
    b(0.23, 0.22, 0.48, 0.53, shade(color, 1.22), 0, 0, 1.08)
  } else if (self) b(0.085, 0.08, 0.40, 0.49, '#ffffff', 0, 0, 1.0)
  else b(0.065, 0.06, 0.40, 0.48, '#fff0cd', 0, 0, 1.08)
}

function mapRegions(g) {
  if (g.mode === 'journey') {
    return Array.from({ length: g.frontier }, (_, index) => {
      const depth = index + 1
      return {
        depth,
        x: regionX(depth, g.frontier, g),
        width: sectorWidth(g, depth),
        area: areaAt(depth, g),
        current: depth === g.frontier,
      }
    }).sort((a, b) => a.x - b.x)
  }
  return [{ depth: g.depth ?? 1, x: 0, width: g.width, area: g.area, current: true }]
}

function campRoadRow(localCol) {
  return 10 + 3 * Math.sin((localCol - 30.5) / 9)
}

const PLANK_COLORS = ['#a87744', '#9b6b3c', '#b5834d', '#8e6137']
const TRACK_COLORS = ['#9f7c54', '#916f49', '#a98556']

let tileOrderKey = '', tileOrderValue = null
function orderedTiles(g, t) {
  const cols = g.width, count = cols * (H + 2 * fieldMargin(g))
  const key = cols + '|' + t.orderKey
  if (tileOrderKey === key && tileOrderValue?.length === count) return tileOrderValue
  const order = Array.from({ length: count }, (_, i) => i)
  const depths = new Float64Array(count)
  for (const i of order) depths[i] = t.depth(i % cols, y(i, cols))
  order.sort((a, b) => depths[a] - depths[b] || a - b)
  tileOrderKey = key
  tileOrderValue = order
  return order
}

let woodsKey = '', woodsCells = null
// Organic outer forest matching the 3D woodland: seeded clearings, gate roads,
// pines around the Sunken Road and camp, and a wavy treeline fading into fog.
export function surroundingWoods(g) {
  const key = [
    g.width, g.mode, g.area, g.frontier, g.seed, g.depth ?? 1,
    g.discovered ?? '', g.firstCamp ?? '', JSON.stringify(g.blocks ?? null),
    JSON.stringify(g.savedLanes ?? null),
  ].join('|')
  if (woodsKey === key && woodsCells) return woodsCells
  const regions = mapRegions(g)
  const cells = []
  const addCell = (u, v, d, localU, localRow, sign, region, map) => {
    const sideX = sign === 0 ? 0 : Math.max(0, -0.5 - localU, localU - W + 0.5)
    const sideZ = Math.max(0, -0.5 - localRow, localRow - H + 0.5)
    const visibility = woodlandLight(localU, localRow, Math.hypot(sideX, sideZ))
    if (visibility < 0.018) return
    const colLocal = Math.max(0, Math.min(W - 1, localU))
    const rowLocal = Math.max(0, Math.min(H - 1, localRow))
    const tile = rowLocal * W + colLocal
    const road = sign !== 0 && localRow === Math.floor(START / W)
    const clearing = !road && !map.tree[tile] && d < 1 + hashSeed(map.seed, tile) % 3
    const choice = hashSeed(map.seed, 0x636c656172, localU, localRow, sign)
    const grassClump = clearing && choice % 5 < (d ? 2 : 4)
    const treeChance = d === 0 ? 80 : d === 1 ? 68 : 52
    const hasTree = !road && !grassClump && (choice >>> 8) % 100 < treeChance
    const grass = region.area === 'ruins' ? '#6d8b45' : '#779e46'
    const floor = road ? '#526143' : clearing ? grass : '#506139'
    cells.push({
      u, v, vis: visibility, area: region.area, road, grassClump,
      ground: shade(floor, d ? 0.72 : 1),
      tree: hasTree,
      treeHash: hashSeed(map.seed, 0x74726565, localU, localRow, sign),
      choice,
      size: 1.05 + (((choice >>> 13) & 15) / 15) * 0.32,
      ju: ((((choice >>> 17) & 15) / 15) - 0.5) * 0.5,
      jv: ((((choice >>> 21) & 15) / 15) - 0.5) * 0.5,
    })
  }
  for (const region of regions) {
    const depth = region.depth
    const map = sectorMap(g.seed ?? 0, region.area, depth, g.savedLanes?.[depth], g.routeVersion)
    const blocks = Math.max(1, Math.round(region.width / W))
    for (let block = 0; !map.explore && block < blocks; block++) {
      const baseU = region.x + block * W
      for (let d = 0; d < 8; d++) for (let col = 0; col < W; col++) {
        addCell(baseU + col, -1 - d, d, col, -1 - d, 0, region, map)
        addCell(baseU + col, H + d, d, col, H + d, 0, region, map)
      }
    }
    if (region.x === 0) {
      for (let d = 0; d < 8; d++) for (let row = -8; row < H + 8; row++)
        addCell(region.x - 1 - d, row, d, -1 - d, row, -1, region, map)
    }
    if (region.x + region.width === g.width) {
      for (let d = 0; d < 8; d++) for (let row = -8; row < H + 8; row++)
        addCell(region.x + region.width + d, row, d, W + d, row, 1, region, map)
    }
  }
  woodsKey = key
  woodsCells = cells
  return cells
}

function renderVoxelMap(g, t, plans, cacheCtx, width, height) {
  const S = t.tile
  const cols = g.width
  const regions = mapRegions(g)
  const gap = Math.min(0.06, 0.7 / Math.max(1, S))
  const detail = S >= 4.5 ? 2 : S >= 2.1 ? 1 : 0
  const cull = S * 8 + 60
  const offscreen = (a, b) => a < -cull || a > width + cull || b < -cull || b > height + cull

  const towersAt = new Map()
  for (const tower of g.towers) {
    if (!towersAt.has(tower.i)) towersAt.set(tower.i, [])
    towersAt.get(tower.i).push(tower)
  }
  const plansAt = new Map()
  for (const o of plans) {
    if (!plansAt.has(o.i)) plansAt.set(o.i, [])
    plansAt.get(o.i).push(o)
  }
  const ruinsTiles = new Map()
  for (const region of regions) {
    if (region.area !== 'ruins') continue
    for (const local of pads) {
      const i = (Math.floor(local / W)) * cols + region.x + (local % W)
      ruinsTiles.set(i, { kind: 'pad', region })
    }
  }
  const ruinSites = new Set(), landmarks = []
  for (const region of regions) {
    const tiles = ruinFootprint(g, region.depth)
    if (!tiles.length) continue
    const indices = tiles.map(t => y(t) * cols + region.x + x(t))
    for (const i of indices) ruinSites.add(i)
    const offset = tiles.length === 4 ? 0.5 : 0
    const i = indices[0]
    landmarks.push({ u: x(i, cols) - offset, v: y(i, cols) - offset, e: elevationAt(g, i), depth: region.depth })
  }

  c = cacheCtx

  function drawOuter(cell) {
    const [cx, cy] = setBasis(t, cell.u, cell.v)
    if (offscreen(cx, cy)) return
    c.globalAlpha = cell.vis
    drawTop(cx, cy, 0.5, 0.5, 0, cell.ground)
    if (cell.road) drawTop(cx, cy, 0.52, 0.18, 0.012, '#857452')
    if (cell.grassClump) {
      for (let k = 0; k < 2; k++) {
        const ou = (((cell.choice >>> (2 + k * 4)) & 15) / 15 - 0.5) * 0.5
        const ov = (((cell.choice >>> (10 + k * 4)) & 15) / 15 - 0.5) * 0.5
        drawBox(cx, cy, 0.11, 0.09, 0, 0.05 + 0.035 * k, k ? '#4d7a3a' : '#5d823c', ou, ov, 1.08)
      }
    } else if (cell.tree) {
      drawTree(cx, cy, 0, cell.treeHash, cell.area, detail, cell.size, cell.ju, cell.jv)
    }
    c.globalAlpha = 1
  }

  function drawGroundTile(i, u, v) {
    const area = areaOf(g, i)
    const e = elevationAt(g, i)
    const tree = treeAt(g, i)
    const special = tree ? null : specialAt(g, i)
    const h = hashSeed(g.seed, 0x766f786c, i)
    const tone = 0.93 + ((h >>> 9) & 15) / 100
    let color, style = 'meadow'
    const ruinSiteHere = ruinSites.has(i)
    if (tree || ruinSiteHere) {
      color = shade(area === 'ruins' ? '#5c6042' : '#50653b', tone)
      style = 'wooded'
    } else if (area === 'ruins') {
      if (v < 0 || v >= H) {
        color = shade('#6d8b45', tone)
        style = 'meadow'
      } else if (v === 10) {
        color = shade(PLANK_COLORS[(u + (h & 1)) % PLANK_COLORS.length], tone)
      } else if (v >= 8 && v <= 12) {
        color = shade(TRACK_COLORS[(h >>> 4) % TRACK_COLORS.length], tone)
      } else {
        color = shade('#8f6e4a', tone)
      }
      style = style === 'meadow' ? style : 'ruins'
    } else if (area === 'camp') {
      const rx = regionX(sectorOfTile(g, i), g.frontier, g)
      const localCol = u - rx
      const roadRow = campRoadRow(localCol)
      if (Math.abs(v - roadRow) < 1.12 && !tree) {
        color = shade('#a8794f', tone)
        style = 'road'
      } else {
        color = shade('#7aa148', tone)
      }
    } else if (special) {
      color = shade(special.color, tone)
      style = 'special'
    } else if (area === 'ravine' && laneAt(g, i)) {
      color = shade('#bb7551', tone)
      style = 'ravine'
    } else {
      color = shade('#779e46', tone)
    }
    const [cx, cy] = setBasis(t, u, v)
    if (offscreen(cx, cy)) return
    drawTop(cx, cy, 0.5 + gap, 0.5 + gap, e, color)
    // Ground sides (cliffs, banks and the diorama edge), only on camera-facing sides.
    const sideColor = area === 'ravine' ? '#7b6652' : '#705843'
    if (t.dx >= 0) {
      if (u + 1 >= cols) {
        drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, e - 0.26, '#56463a', 'u', 1)
      } else {
        const eU = elevationAt(g, i + 1)
        if (eU < e) drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, eU, sideColor, 'u', 1)
      }
    } else {
      if (u === 0) {
        drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, e - 0.26, '#56463a', '-u', 1)
      } else {
        const eMinusU = elevationAt(g, i - 1)
        if (eMinusU < e) drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, eMinusU, sideColor, '-u', 1)
      }
    }
    if (t.dz >= 0) {
      if (v + 1 === H && !forestMargin(g, sectorOfTile(g, i))) {
        drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, e - 0.26, '#493b32', 'v', 1)
      } else {
        const eV = area === 'ravine' ? elevationAt(g, i + cols) : 0
        if (eV < e) drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, eV, sideColor, 'v', 1)
      }
    } else {
      if (v === 0 && !forestMargin(g, sectorOfTile(g, i))) {
        drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, e - 0.26, '#493b32', '-v', 1)
      } else {
        const eMinusV = area === 'ravine' ? elevationAt(g, i - cols) : 0
        if (eMinusV < e) drawFace(cx, cy, 0.5 + gap, 0.5 + gap, e, eMinusV, sideColor, '-v', 1)
      }
    }

    if (detail > 1 && !tree && !ruinSiteHere && style !== 'road') {
      if (style === 'ruins') {
        if (v < 7 || v > 13) {
          if (((h >>> 3) & 3) === 0) drawGrassDetail(cx, cy, e, h, 'ruins')
        } else if ((v === 7 || v === 13) && (u + (v > 10 ? 3 : 0)) % 7 === 2 && ((h >>> 5) % 11) < 8) {
          drawBox(cx, cy, 0.07, 0.07, e, e + 0.24, '#785030')
          drawBox(cx, cy, 0.09, 0.09, e + 0.24, e + 0.28, '#9a6a3f', 0, 0, 1.1)
        }
      } else if (style === 'ravine') {
        if (((h >>> 3) & 7) === 0) drawGrassDetail(cx, cy, e, h, 'ravine')
      } else if (style === 'meadow' || style === 'special' || (area === 'camp' && style === 'meadow')) {
        if (((h >>> 3) & 7) < 3) drawGrassDetail(cx, cy, e, h, style === 'special' ? 'special' : 'meadow')
      }
    }
    if (tree && !ruinSiteHere) drawTree(cx, cy, e, h, area, detail)
  }

  // Ground top faces, cliffs/slab edges and the surrounding forest, back-to-front.
  const woodOrder = surroundingWoods(g).slice().sort((a, b) =>
    t.depth(a.u, a.v) - t.depth(b.u, b.v) || a.u - b.u || a.v - b.v)
  const trails = new Map()
  for (const region of regions)
    if (forestMargin(g, region.depth)) trails.set(region.x, trailLight(g, region.depth))
  let woodIndex = 0
  for (const i of orderedTiles(g, t)) {
    if (!fieldTile(g, i)) continue
    const u = i % cols, v = y(i, cols)
    const depth = t.depth(u, v)
    while (woodIndex < woodOrder.length &&
           t.depth(woodOrder[woodIndex].u, woodOrder[woodIndex].v) <= depth)
      drawOuter(woodOrder[woodIndex++])
    if (v < 0 || v >= H) {
      const alpha = trails.get(u - u % W)(u % W, v)
      if (!alpha) continue
      c.globalAlpha = alpha
      drawGroundTile(i, u, v)
      c.globalAlpha = 1
    } else drawGroundTile(i, u, v)
  }
  while (woodIndex < woodOrder.length) drawOuter(woodOrder[woodIndex++])

  // Static landmarks, towers, plans and camp structures.
  const objects = []
  const add = (u, v, e, kind, data) => objects.push({ u, v, e, kind, ...data })
  for (const region of regions) {
    if (forestMargin(g, region.depth)) {
      const map = sectorMap(g.seed, region.area, region.depth, g.savedLanes?.[region.depth], g.routeVersion)
      if (map.explore)
        for (const { entrance } of map.explore.sites)
          add(region.x + x(entrance), y(entrance), 0, 'lantern')
    }
    if (region.area !== 'camp') {
      const keepTile = 10 * cols + region.x + region.width - 1
      add(region.x + region.width - 1, 10, elevationAt(g, keepTile), 'keep')
    }
    if (region.current && region.area !== 'ruins' && region.area !== 'camp') {
      const portalTile = 10 * cols + region.x
      add(region.x, 10, elevationAt(g, portalTile), 'portal')
    }
    if (region.area === 'camp') {
      for (const item of campCover) {
        const kind = item.kind === 'tent' ? 'tent' : item.kind === 'wall' ? 'wall' : 'crate'
        add(region.x + item.a, item.b, 0, kind, { item })
      }
      for (const [a, b] of campFires) add(region.x + a, b, 0, 'fire')
    }
  }
  for (const [i, entry] of ruinsTiles) {
    if (entry.kind === 'pad') add(x(i, cols), y(i, cols), elevationAt(g, i), 'pad')
  }
  for (const site of landmarks) add(site.u, site.v, site.e, 'ruin', { depth: site.depth })
  for (const tower of g.towers) add(x(tower.i, cols), y(tower.i, cols), elevationAt(g, tower.i), 'tower', { tower })
  for (const o of plans) add(x(o.i, cols), y(o.i, cols), elevationAt(g, o.i), 'ghost', { o })
  objects.sort((a, b) => t.depth(a.u, a.v) - t.depth(b.u, b.v) || a.kind.localeCompare(b.kind))
  for (const object of objects) {
    if (isHidden(g, cell(object.u, object.v, cols))) continue
    const [cx, cy] = setBasis(t, object.u, object.v)
    if (offscreen(cx, cy)) continue
    const z = object.e
    if (object.kind === 'lantern') {
      drawBox(cx, cy, 0.1, 0.1, 0, 0.85, '#633e29')
      drawBox(cx, cy, 0.2, 0.2, 0.85, 1.25, '#ffd569')
    } else if (object.kind === 'keep') drawKeep(cx, cy, z)
    else if (object.kind === 'portal') drawPortal(cx, cy, z)
    else if (object.kind === 'pad') drawPad(cx, cy, z)
    else if (object.kind === 'ruin') drawRuin(cx, cy, z, object.depth)
    else if (object.kind === 'tower') {
      const { tower } = object
      drawTower(cx, cy, z, tower.type, tower.level ?? 0, tower.building)
    } else if (object.kind === 'ghost') {
      drawGhost(cx, cy, z, object.o.type, ghostBlocked(g, object.o.order))
    } else if (object.kind === 'tent') drawTent(cx, cy, z, object.item.w, object.item.d)
    else if (object.kind === 'wall') drawCampWall(cx, cy, z, object.item.w, object.item.d)
    else if (object.kind === 'crate') drawCrate(cx, cy, z, object.item.w, object.item.d)
    else if (object.kind === 'fire') drawCampfire(cx, cy, z)
  }
}

// The main world overview renderer.
let overviewCache, overviewCacheKey, overviewCacheRules

function sectorOfTile(g, i) {
  const frontier = g.mode === 'journey' ? g.frontier : 1
  const block = Math.floor((i % g.width) / W)
  return g.blocks?.[block] ?? frontier - block
}

export function worldMap(canvas, g, view) {
  const t = overviewTransform(view)
  faceU = t.dx >= 0
  faceV = t.dz >= 0
  if (overviewCacheRules !== rules) {
    overviewCacheRules = rules
    overviewCacheKey = null
  }
  const plans = plannedBuilds(g)
  const towerKey = g.towers.map(tower => `${tower.i}/${tower.type}/${tower.level ?? 0}/${tower.building ? 1 : 0}`).join(';')
  const planKey = plans.map(o => `${o.i}/${o.type}/${ghostBlocked(g, o.order) ? 1 : 0}`).join(';')
  const key = [
    canvas.width, canvas.height, t.key,
    g.width, g.mode, g.area, g.frontier, g.seed, g.depth ?? 1,
    g.discovered ?? '', g.firstCamp ?? '', JSON.stringify(g.blocks ?? null),
    JSON.stringify(g.savedLanes ?? null), JSON.stringify(g.exploration?.explored ?? {}), towerKey, planKey,
  ].join('|')
  if (!overviewCache) overviewCache = document.createElement('canvas')
  if (overviewCache.width !== canvas.width || overviewCache.height !== canvas.height || overviewCacheKey !== key) {
    overviewCache.width = canvas.width
    overviewCache.height = canvas.height
    overviewCacheKey = key
    const cacheCtx = overviewCache.getContext('2d')
    cacheCtx.clearRect(0, 0, canvas.width, canvas.height)
    renderVoxelMap(g, t, plans, cacheCtx, canvas.width, canvas.height)
  }

  c = canvas.getContext('2d')
  c.resetTransform()
  c.clearRect(0, 0, canvas.width, canvas.height)
  c.globalAlpha = 1

  const background = c.createRadialGradient(
    canvas.width / 2, canvas.height / 2, 0,
    canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.72,
  )
  background.addColorStop(0, '#17353f')
  background.addColorStop(1, '#09131a')
  c.fillStyle = background
  c.fillRect(0, 0, canvas.width, canvas.height)

  // Soft drop shadow under the whole map slab.
  const corners = [
    [-0.5, -0.5], [g.width - 0.5, -0.5], [g.width - 0.5, H - 0.5], [-0.5, H - 0.5],
  ].map(([u, v]) => t.point(u, v))
  for (const [dy, shadow] of [[12, 0.16], [6, 0.22]]) {
    c.beginPath()
    corners.forEach(([a, b], index) => (index ? c.lineTo(a + 2, b + dy) : c.moveTo(a + 2, b + dy)))
    c.closePath()
    c.fillStyle = `rgba(2,10,13,${shadow})`
    c.fill()
  }
  c.drawImage(overviewCache, 0, 0)
}

// Low-resolution unit, hero, camp and ping markers. They render on the
// tactical overlay canvas above both the 3D scene and the map base so their
// visibility can fade in independently as the camera zooms out.
export function worldOverlay(canvas, g, view, { alpha = 1 } = {}) {
  const opacity = Math.max(0, Math.min(1, alpha))
  if (opacity <= 0) return
  const t = overviewTransform(view)
  faceU = t.dx >= 0
  faceV = t.dz >= 0
  c = canvas.getContext('2d')
  c.save()
  c.resetTransform()
  c.globalAlpha = opacity
  drawDynamic(g, t)
  drawOverviewPings(g, t)
  drawControllerLabels(g, t, canvas)
  c.restore()
}

function drawDynamic(g, t) {
  const cols = g.width
  const items = []
  const tileElevation = (a, b) => {
    const i = cell(a, b, cols)
    return i == null ? 0 : elevationAt(g, i)
  }
  const pushPosition = (u, kind, data) => {
    const [a, b] = position(u, cols)
    const tile = cell(a, b, cols)
    if (tile != null && isHidden(g, tile) && u !== g.hero && !g.party?.includes(u)) return
    items.push({ a, b, z: tileElevation(a, b), kind, ...data, u })
  }
  for (const u of g.allies ?? []) {
    if (u.structure) pushPosition(u, 'structure', { structure: u.structure, color: '#3efae5' })
    else pushPosition(u, 'unit', { color: '#57ffdf', size: 0.18, height: 0.28 })
  }
  for (const u of g.units ?? []) {
    if (u.structure) pushPosition(u, 'structure', { structure: u.structure, color: '#ff485f' })
    else if (u.type === 'ranger' || u.task === 'bearer' && u.team != null)
      pushPosition(u, 'hero', {
        self: false, ranger: true, scale: 0.9, color: u.team ? '#ff6f60' : '#3ff2d4',
      })
    else {
      const finish = !!enemy(u).heroFinish
      pushPosition(u, 'unit', {
        color: enemy(u).color,
        size: finish ? 0.34 : 0.18,
        height: finish ? 0.52 : 0.28,
        crown: finish,
      })
    }
  }
  for (const actor of g.party ?? []) {
    if (!actor.active || actor.respawn) continue
    if (actor.type === 'ranger')
      pushPosition(actor, 'hero', {
        self: actor === g.hero, ranger: true, color: actor.team ? '#ff6f60' : '#3ff2d4',
      })
    else pushPosition(actor, 'hero', { self: actor === g.hero })
  }
  for (const pile of g.groundItems ?? []) {
    const entry = rules.loadouts.items[pile.item]
    const i = fieldCell(pile.a, pile.b, cols)
    if (!entry || i == null || isHidden(g, i)) continue
    items.push({ a: pile.a, b: pile.b, z: tileElevation(pile.a, pile.b), kind: 'item', entry })
  }
  if (g.camp) {
    const regions = mapRegions(g)
    const campRegion = regions.find(r => r.area === 'camp' && r.current) ?? regions.find(r => r.area === 'camp')
    const offset = campRegion?.x ?? 0
    for (const f of g.camp.bots) if (f.hp) {
      const [a, b] = position(f, cols)
      items.push({
        a, b, z: tileElevation(a, b), kind: 'hero', self: false, ranger: true,
        scale: 0.78, color: f.team ? '#ff6f60' : '#3ff2d4',
      })
    }
    for (const flag of g.camp.flags) {
      const a = offset + flag.a,
        b = flag.b
      items.push({ a, b, z: tileElevation(a, b), kind: 'flag', flag })
    }
  }
  items.sort((p, q) => t.depth(p.a, p.b) - t.depth(q.a, q.b) || (p.kind < q.kind ? -1 : p.kind > q.kind ? 1 : 0))
  for (const item of items) {
    const [cx, cy] = setBasis(t, item.a, item.b)
    if (item.kind === 'unit') drawUnit(cx, cy, item.z, item.color, item.size, item.height, item.crown)
    else if (item.kind === 'structure') drawStructure(cx, cy, item.z, item.structure, item.color)
    else if (item.kind === 'hero') drawHero(cx, cy, item.z, item.self, item)
    else if (item.kind === 'flag') drawFlag(cx, cy, item.z, flagOwner(item.flag))
    else if (item.kind === 'item') {
      const [px, py] = localPoint(cx, cy, 0, 0, item.z + 0.18)
      drawShadow(cx, cy, 0.2, 0.2, item.z, 0.2, 0, 0)
      diamond(px, py, ink, 6)
      diamond(px, py, itemTint(item.entry), 4.2)
    }
  }
}

function drawOverviewPings(g, t) {
  const now = performance.now() / 1000
  for (const p of g.pings ?? []) {
    const [a, b] = setBasis(t, p.a, p.b)
    pingFlag(a, b, pingColor(p.player), p, 14, now)
  }
}

function drawControllerLabels(g, t, canvas) {
  const roster = g.run?.roster ?? []
  for (const actor of g.party ?? []) {
    if (!actor.active || actor.respawn || !Number.isInteger(actor.player)) continue
    const member = roster.find(p => p.seat === actor.player)
    // Riflemen are labeled for human players; bot riflemen stay unlabelled.
    if (actor.type === 'ranger' && member?.bot) continue
    const self = actor === g.hero
    const text = self ? 'You' : controllerName(roster, actor.player)
    const ranger = actor.type === 'ranger'
    const font = `bold ${self ? (ranger ? 11 : 12) : (ranger ? 10 : 11)}px ${SANS}`
    const [a, b] = position(actor, g.width)
    const i = cell(a, b, g.width)
    const z = (i == null ? 0 : elevationAt(g, i)) + (ranger ? 0.34 : 0.40)
    const [cx, cy] = setBasis(t, a, b)
    c.save()
    c.font = font
    const w = c.measureText(text).width
    c.restore()
    const lx = clamp(cx, w / 2 + 4, canvas.width - w / 2 - 4)
    let ly = cy + dhY * z - (ranger ? 12 : 13)
    if (ly < 10) ly = cy + 14
    const color = self ? SELF_GREEN : pingColor(actor.player)
    outlineText(c, text, lx, ly, font, color, { stroke: self ? 4 : 3 })
  }
}
