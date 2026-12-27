import { trailLight, woodlandLight } from './fog.js'
import { t } from './i18n.js'
import {
  H, W, x, y, cell, fieldCell, fieldMargin, forestMargin, fieldTile, position, hashSeed,
  treeAt, laneAt, specialAt, pads, elevationAt, areaOf, areaAt, regionX, sectorWidth, sectorMap, sectorEnd, START,
  boardHeight, forestX, mapAt, isThreeWatches, isForkedPath, isForestBoard, boardRow,
} from './world.js'
import { rules, enemy, itemTint } from './config.js'
import { plannedBuilds, ghostBlocked } from './actions.js'
import { overviewTransform, pixels, half } from './camera.js'
import { flagOwner, cover as campCover, fires as campFires } from './camp-map.js'
import { ruinFootprint } from './expedition.js'
import { pingColor } from './ping.js'
import { isAct1 } from './act1.js'
import { isHidden, isVisible } from './explore.js'
import {
  isGreatwood, GREATWOOD_KEEP, GREATWOOD_ENTRIES, GREATWOOD_RINGS,
} from './greatwood-map.js'
import { THREE_WATCHES_ROADS, THREE_WATCHES_KEEP } from './three-watches-map.js'
import { FORKED_PATH_ROADS, FORKED_PATH_KEEP } from './forked-path-map.js'
import { isIronwood, IRONWOOD_ROADS, IRONWOOD_KEEP } from './ironwood-map.js'
import { isGatheringStorm, GATHERING_STORM_ROADS, GATHERING_STORM_KEEP } from './gathering-storm-map.js'
import { gatheringStormPendingUnits } from './gathering-storm.js'
import { SANS, fade, outlineText, SELF_GREEN } from './labels.js'
import { controllerName } from './roster.js'
import { ink, gold, cream, mint, diamond, pingFlag } from './map-markers.js'

let c
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

/* --------------------------------------------------------------------------
   Voxel world overview. Full voxel models (32 voxel units per tile) are
   reduced to a handful of coarse blocks per tile, with extra map-only
   detailing for roads, banks, tents, portals, keeps, trees and landmarks.
   -------------------------------------------------------------------------- */

const shadeCache = new Map()
function shade(hex, factor) {
  const f = Math.round(factor * 100)
  let byFactor = shadeCache.get(hex)
  if (!byFactor) shadeCache.set(hex, byFactor = new Map())
  let value = byFactor.get(f)
  if (value) return value
  let raw = hex[0] === '#' ? hex.slice(1) : hex
  if (raw.length === 3) raw = raw.split('').map(ch => ch + ch).join('')
  const value24 = Number.parseInt(raw, 16)
  const r = Math.min(255, Math.max(0, Math.round(((value24 >> 16) & 255) * factor)))
  const g = Math.min(255, Math.max(0, Math.round(((value24 >> 8) & 255) * factor)))
  const b = Math.min(255, Math.max(0, Math.round((value24 & 255) * factor)))
  value = `rgb(${r},${g},${b})`
  byFactor.set(f, value)
  return value
}

let duX = 0, duY = 0, dvX = 0, dvY = 0, dhX = 0, dhY = 0
let faceU = true, faceV = true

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
  const ox = cx + dhX * z, oy = cy + dhY * z
  const u0 = ou - hu, u1 = ou + hu, v0 = ov - hv, v1 = ov + hv
  c.fillStyle = color
  c.beginPath()
  c.moveTo(ox + duX * u0 + dvX * v0, oy + duY * u0 + dvY * v0)
  c.lineTo(ox + duX * u1 + dvX * v0, oy + duY * u1 + dvY * v0)
  c.lineTo(ox + duX * u1 + dvX * v1, oy + duY * u1 + dvY * v1)
  c.lineTo(ox + duX * u0 + dvX * v1, oy + duY * u0 + dvY * v1)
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
  const tx = cx + dhX * zTop, ty = cy + dhY * zTop
  const bx = cx + dhX * zBot, by = cy + dhY * zBot
  const x1 = tx + duX * u1 + dvX * v1, y1 = ty + duY * u1 + dvY * v1
  const x2 = tx + duX * u2 + dvX * v2, y2 = ty + duY * u2 + dvY * v2
  const x3 = bx + duX * u2 + dvX * v2, y3 = by + duY * u2 + dvY * v2
  const x4 = bx + duX * u1 + dvX * v1, y4 = by + duY * u1 + dvY * v1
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
  if (stats.detect || stats.id === 'eye') {
    b(0.36, 0.36, z, z + 0.10 * scale, '#3d4752')
    b(0.30, 0.30, zAt(0.10), zAt(0.18), '#7b8792')
    b(0.12, 0.08, zAt(0.18), zAt(0.40), color)
    b(0.26, 0.14, zAt(0.40), zAt(0.62), '#26313a')
    b(0.21, 0.10, zAt(0.42), zAt(0.60), '#e9f5f7')
    b(0.10, 0.10, zAt(0.46), zAt(0.66), color, 0, 0, 1.1)
    b(0.045, 0.045, zAt(0.52), zAt(0.70), '#10202a', 0, 0, 1.15)
    if (level > 0) b(0.03, 0.03, zAt(0.66), zAt(0.82), '#e9f5f7', 0, 0, 1.2)
    return
  }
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
  c.globalAlpha *= 0.62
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

function drawWatchfire(cx, cy, z) {
  drawShadow(cx, cy, 0.34, 0.34, z, 0.22, 0.06, 0.06)
  drawBox(cx, cy, 0.24, 0.24, z, z + 0.18, '#5d4a3c')
  drawBox(cx, cy, 0.17, 0.17, z + 0.18, z + 0.62, '#8a7861')
  drawBox(cx, cy, 0.30, 0.30, z + 0.62, z + 0.74, '#b26732')
  drawBox(cx, cy, 0.18, 0.18, z + 0.74, z + 1.02, '#ffb347')
  drawBox(cx, cy, 0.10, 0.10, z + 1.02, z + 1.28, '#ffe08a', 0, 0, 1.2)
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
  if (isForestBoard(g)) {
    return [{ depth: 1, x: 0, width: g.width, area: 'forest', current: true }]
  }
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
  const cols = g.width, rows = boardHeight(g), count = cols * (rows + 2 * fieldMargin(g))
  const key = cols + '|' + rows + '|' + t.orderKey
  if (tileOrderKey === key && tileOrderValue?.length === count) return tileOrderValue
  const order = Array.from({ length: count }, (_, i) => i)
  const depths = new Float64Array(count)
  const rowOf = i => boardRow(g, i)
  for (const i of order) depths[i] = t.depth(i % cols, rowOf(i))
  order.sort((a, b) => depths[a] - depths[b] || a - b)
  tileOrderKey = key
  tileOrderValue = order
  return order
}

let woodsKey = '', woodsCells = null
// Organic outer forest matching the 3D woodland: seeded clearings, gate roads,
// pines around the Sunken Road and camp, and a wavy treeline fading into fog.
export function surroundingWoods(g) {
  if (isForestBoard(g)) return []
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

// --------------------------------------------------------------------------
// Static overview base. The terrain, trees and fixtures are painted once per
// world revision into an orthographic canvas. CSS maps that canvas through the
// exact camera homography, so pan/zoom only updates a transform while towers,
// plans and explored lanterns are drawn as a lightweight overlay.
// --------------------------------------------------------------------------

function sectorOfTile(g, i) {
  const frontier = g.mode === 'journey' ? g.frontier : 1
  const block = Math.floor((i % g.width) / W)
  return g.blocks?.[block] ?? frontier - block
}

function flatBasis(angle, tilt) {
  const dx = Math.cos(angle) + Math.sin(angle)
  const dz = Math.cos(angle) - Math.sin(angle)
  const depth = Math.sin(tilt)
  const mapWidth = (W + H) * half
  const mapHeight = mapWidth / 2
  const fxU = half * dz, fxV = -half * dx
  const fyU = half * depth * dx, fyV = half * depth * dz
  const centerU = (W - 1) / 2, centerV = (H - 1) / 2
  return {
    angle, tilt, dx, dz, depth,
    fxU, fxV, fyU, fyV,
    fx0: mapWidth / 2 - fxU * centerU - fxV * centerV,
    fy0: mapHeight / 2 - fyU * centerU - fyV * centerV,
  }
}

function mapFitScale(g, view, flat, tilt) {
  const cols = g.width
  const margin = fieldMargin(g)
  const surround = 4.5
  const projected = []
  const limitU = cols - 0.5 + surround + margin, limitV = boardHeight(g) - 0.5 + surround + margin
  for (const u of [-0.5 - surround - margin, limitU])
    for (const v of [-0.5 - surround - margin, limitV])
      projected.push([
        flat.fx0 + flat.fxU * u + flat.fxV * v,
        flat.fy0 + flat.fyU * u + flat.fyV * v,
      ])
  const minX = Math.min(...projected.map(p => p[0])), maxX = Math.max(...projected.map(p => p[0]))
  const minY = Math.min(...projected.map(p => p[1])), maxY = Math.max(...projected.map(p => p[1]))
  const centerX = (minX + maxX) / 2, centerY = (minY + maxY) / 2
  const corners = projected.map(([a, b]) => [a - centerX, b - centerY])
  const available = Math.max(100, view.h - 165)
  const slope = 1 / (pixels * Math.tan(tilt))
  let low = 0, high = 5
  for (let i = 0; i < 20; i++) {
    const z = (low + high) / 2
    const d = Math.max(40, 1.8 * view.h / (pixels * z))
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

export function overviewBaseLayout(g, view, angle = view.angle, tilt = view.tilt) {
  const flat = flatBasis(angle, tilt)
  const fit = mapFitScale(g, view, flat, tilt)
  let scale = fit * 1.25
  const pad = Math.max(fieldMargin(g), 8) + 2
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const u of [-pad, g.width + pad]) for (const v of [-pad, boardHeight(g) + pad]) {
    const x = flat.fx0 + flat.fxU * u + flat.fxV * v
    const y = flat.fy0 + flat.fyU * u + flat.fyV * v
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const heightPad = pixels * Math.max(0.4, Math.cos(tilt))
  minY -= heightPad * 3
  maxY += heightPad * 0.5
  let width = Math.max(1, Math.ceil((maxX - minX) * scale))
  let height = Math.max(1, Math.ceil((maxY - minY) * scale))
  const limit = 2560
  if (Math.max(width, height) > limit) {
    scale *= limit / Math.max(width, height)
    width = Math.max(1, Math.ceil((maxX - minX) * scale))
    height = Math.max(1, Math.ceil((maxY - minY) * scale))
  }
  return {
    angle, tilt, flat,
    dx: flat.dx, dz: flat.dz, depth: flat.depth,
    scale, minX, minY, width, height,
  }
}

export function overviewBaseMatrix(base, view) {
  const old = base.flat
  const now = flatBasis(view.angle, view.tilt)
  const det = old.fxU * old.fyV - old.fxV * old.fyU
  const i00 = old.fyV / det, i01 = -old.fxV / det
  const i10 = -old.fyU / det, i11 = old.fxU / det
  const m00 = now.fxU * i00 + now.fxV * i10
  const m01 = now.fxU * i01 + now.fxV * i11
  const m10 = now.fyU * i00 + now.fyV * i10
  const m11 = now.fyU * i01 + now.fyV * i11
  const originX = now.fx0 - (m00 * old.fx0 + m01 * old.fy0)
  const originY = now.fy0 - (m10 * old.fx0 + m11 * old.fy0)
  const fxSx = m00 / base.scale, fxSy = m01 / base.scale
  const fySx = m10 / base.scale, fySy = m11 / base.scale
  const fxC = m00 * base.minX + m01 * base.minY + originX
  const fyC = m10 * base.minX + m11 * base.minY + originY
  const z = view.z, w = view.w, h = view.h, d = view.distance
  const k = Math.cos(view.tilt) / (pixels * now.depth)
  const a = view.a, b = view.b
  const Dc = d + b * k - k * fyC
  const Dx = -k * fySx, Dy = -k * fySy
  const Xx = z * d * fxSx + (w / 2) * Dx
  const Xy = z * d * fxSy + (w / 2) * Dy
  const Xc = (w / 2) * Dc + z * d * (fxC - a)
  const Yx = (h / 2) * Dx + z * d * fySx
  const Yy = (h / 2) * Dy + z * d * fySy
  const Yc = (h / 2) * Dc + z * d * (fyC - b)
  return [
    Xx, Yx, 0, Dx,
    Xy, Yy, 0, Dy,
    0, 0, 1, 0,
    Xc, Yc, 0, Dc,
  ]
}

function orthoTransform(layout) {
  const { flat, scale, minX, minY, angle, tilt, dx, dz, depth } = layout
  const b = {
    duX: half * dz * scale,
    duY: half * depth * dx * scale,
    dvX: -half * dx * scale,
    dvY: half * depth * dz * scale,
    dhX: 0,
    dhY: -pixels * Math.cos(tilt) * scale,
  }
  const point = [0, 0]
  function at(u, v) {
    const fx = flat.fx0 + flat.fxU * u + flat.fxV * v
    const fy = flat.fy0 + flat.fyU * u + flat.fyV * v
    point[0] = (fx - minX) * scale
    point[1] = (fy - minY) * scale
    return point
  }
  return {
    dx, dz, tile: half * scale,
    orderKey: angle.toFixed(4),
    at, point: at,
    basis: () => b,
    depth: (u, v) => dx * u + dz * v,
    key: 'ortho',
  }
}

function mapWorldKey(g) {
  return [
    g.width, g.mode, g.area, g.frontier, g.seed, g.depth ?? 1, g.branch ?? '', g.branchVersion ?? '',
    g.discovered ?? '', g.firstCamp ?? '', g.routeVersion ?? '',
    JSON.stringify(g.blocks ?? null), JSON.stringify(g.savedLanes ?? null),
  ].join('|')
}

function buildMapScene(g, t) {
  const cols = g.width
  const regions = mapRegions(g)
  const padTiles = [], landmarks = [], ruinSites = new Set()
  for (const region of regions) {
    if (region.area !== 'ruins') continue
    for (const local of pads) {
      const i = Math.floor(local / W) * cols + region.x + (local % W)
      padTiles.push(i)
    }
  }
  if (!isForestBoard(g)) {
    for (const region of regions) {
      const tiles = ruinFootprint(g, region.depth)
      if (!tiles.length) continue
      const indices = tiles.map(tile => y(tile) * cols + region.x + x(tile))
      for (const i of indices) ruinSites.add(i)
      const offset = tiles.length === 4 ? 0.5 : 0
      const i = indices[0]
      landmarks.push({ u: x(i, cols) - offset, v: y(i, cols) - offset, e: elevationAt(g, i), depth: region.depth })
    }
  }
  const objects = [], lanterns = []
  const add = (u, v, e, kind, data) => objects.push({ u, v, e, kind, ...data })
  if (isThreeWatches(g)) {
    add(forestX(g) + THREE_WATCHES_KEEP.col, THREE_WATCHES_KEEP.row, 0, 'keep', {})
    for (const road of THREE_WATCHES_ROADS) add(forestX(g) + road.entry.a, road.entry.b, 0, 'portal', {})
  } else if (isForkedPath(g)) {
    add(forestX(g) + FORKED_PATH_KEEP.col, FORKED_PATH_KEEP.row, 0, 'keep', {})
    for (const road of FORKED_PATH_ROADS) add(forestX(g) + road.entry.a, road.entry.b, 0, 'portal', {})
  } else if (isIronwood(g)) {
    add(forestX(g) + IRONWOOD_KEEP.col, IRONWOOD_KEEP.row, 0, 'keep', {})
    for (const road of IRONWOOD_ROADS) add(forestX(g) + road.entry.a, road.entry.b, 0, 'portal', {})
  } else if (isGatheringStorm(g)) {
    add(forestX(g) + GATHERING_STORM_KEEP.col, GATHERING_STORM_KEEP.row, 0, 'keep', {})
    for (const road of GATHERING_STORM_ROADS) add(forestX(g) + road.entry.a, road.entry.b, 0, 'portal', {})
  } else if (isGreatwood(g)) {
    add(forestX(g) + GREATWOOD_KEEP.col, GREATWOOD_KEEP.row, 0, 'keep', {})
    for (const entry of GREATWOOD_ENTRIES) add(forestX(g) + entry.a, entry.b, 0, 'portal', {})
    for (const ring of g.greatwood?.rings ?? GREATWOOD_RINGS) add(ring.a, ring.b, 0, 'flag', {})
    {
      const map = mapAt(g, 0)
      for (const site of map.supplies ?? [])
        add(site.a, site.b, 0, 'crate', { item: { w: 0.55, d: 0.55 } })
      for (const sign of map.signs ?? [])
        add(sign.a, sign.b, 0, 'sign', { sign })
      if (map.siege) {
        add(map.siege.nexus.a, map.siege.nexus.b, 0, 'foundation', {})
        for (const site of map.siege.towers ?? []) add(site.a, site.b, 0, 'foundation', {})
      }
    }
  } else {
    for (const region of regions) {
      if (forestMargin(g, region.depth)) {
        const map = sectorMap(g.seed, region.area, region.depth, g.savedLanes?.[region.depth], g.routeVersion)
        if (map.explore)
          for (const { entrance } of map.explore.sites)
            lanterns.push({ u: region.x + x(entrance), v: y(entrance), e: 0 })
      }
      if (region.area !== 'camp') {
        const keepTile = 10 * cols + region.x + region.width - 1
        add(region.x + region.width - 1, 10, elevationAt(g, keepTile), 'keep', {})
      }
      if (region.current && region.area !== 'ruins' && region.area !== 'camp') {
        const portalTile = 10 * cols + region.x
        add(region.x, 10, elevationAt(g, portalTile), 'portal', {})
      }
      if (region.area === 'camp') {
        for (const item of campCover) {
          const kind = item.kind === 'tent' ? 'tent' : item.kind === 'wall' ? 'wall' : 'crate'
          add(region.x + item.a, item.b, 0, kind, { item })
        }
        for (const [a, b] of campFires) add(region.x + a, b, 0, 'fire', {})
      }
    }
    if (g.light?.sites?.length) {
      for (const site of g.light.sites) add(site.a, site.b, 0, 'flag', {})
    }
  }
  for (const i of padTiles) add(x(i, cols), y(i, cols), elevationAt(g, i), 'pad', {})
  for (const site of landmarks) add(site.u, site.v, site.e, 'ruin', { depth: site.depth })
  objects.sort((a, b) => t.depth(a.u, a.v) - t.depth(b.u, b.v) || a.kind.localeCompare(b.kind))
  const tiles = [], outerTiles = []
  const rows = boardHeight(g)
  for (const i of orderedTiles(g, t)) {
    if (!fieldTile(g, i)) continue
    tiles.push(i)
    const v = boardRow(g, i)
    if (v < 0 || v >= rows) outerTiles.push(i)
  }
  const woodOrder = surroundingWoods(g).slice().sort((a, b) =>
    t.depth(a.u, a.v) - t.depth(b.u, b.v) || a.u - b.u || a.v - b.v)
  return { regions, tiles, outerTiles, woodOrder, staticObjects: objects, lanterns, ruinSites }
}

function createMapPainter(g, t, ctx, width, height, scene) {
  c = ctx
  faceU = t.dx >= 0
  faceV = t.dz >= 0
  const cols = g.width
  const S = t.tile
  const gap = Math.min(0.06, 0.7 / Math.max(1, S))
  const detail = S >= 4.5 ? 2 : S >= 2.1 ? 1 : 0
  const cull = S * 8 + 60
  const offscreen = (a, b) => a < -cull || a > width + cull || b < -cull || b > height + cull
  const { ruinSites } = scene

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
    } else if (isForestBoard(g)) {
      const map = mapAt(g, i)
      if (map.pathMask?.[i]) {
        color = shade('#b08a5a', tone)
        style = 'road'
      } else if (map.trail?.[i]) {
        color = shade('#899b5b', tone)
        style = 'road'
      } else if ((isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && map.deploymentMask?.[i]) {
        color = shade('#8b7a54', tone)
        style = 'deployment'
      } else if ((isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && map.gladeMask?.[i]) {
        color = shade('#9ab85a', tone)
      } else if ((isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && map.unbuildable?.[i]) {
        color = shade('#5e7c40', tone)
      } else {
        color = shade('#779e46', tone)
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

  return { cols, detail, offscreen, drawOuter, drawGroundTile }
}

function paintMapObject(object, cx, cy, g) {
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
  else if (object.kind === 'foundation') {
    drawTop(cx, cy, 0.34, 0.34, z + 0.012, '#6d6659', 0.05, 0.05)
    drawBox(cx, cy, 0.26, 0.26, z, z + 0.07, '#8a8170')
  } else if (object.kind === 'sign') {
    drawShadow(cx, cy, 0.14, 0.14, z, 0.16, 0.04, 0.04)
    drawBox(cx, cy, 0.06, 0.06, z, z + 0.52, '#6f5238')
    drawBox(cx, cy, 0.28, 0.05, z + 0.38, z + 0.58, '#d6be8b')
  }
  else if (object.kind === 'watchfire') drawWatchfire(cx, cy, z)
  else if (object.kind === 'flag') drawFlag(cx, cy, z, null)
}

function renderBaseMap(g, t, ctx, width, height, scene) {
  const painter = createMapPainter(g, t, ctx, width, height, scene)
  const cols = g.width, rows = boardHeight(g)
  let woodIndex = 0
  for (const i of scene.tiles) {
    const u = i % cols, v = y(i, cols)
    const depth = t.depth(u, v)
    while (woodIndex < scene.woodOrder.length &&
           t.depth(scene.woodOrder[woodIndex].u, scene.woodOrder[woodIndex].v) <= depth)
      painter.drawOuter(scene.woodOrder[woodIndex++])
    if (v < 0 || v >= rows) continue
    painter.drawGroundTile(i, u, v)
  }
  while (woodIndex < scene.woodOrder.length) painter.drawOuter(scene.woodOrder[woodIndex++])
  for (const object of scene.staticObjects) {
    const [cx, cy] = setBasis(t, object.u, object.v)
    if (painter.offscreen(cx, cy)) continue
    paintMapObject(object, cx, cy, g)
  }
}

function renderTrailMap(g, base, ctx) {
  const { t, scene, width, height } = base
  const painter = createMapPainter(g, t, ctx, width, height, scene)
  const cols = g.width
  const trails = new Map()
  for (const region of scene.regions)
    if (forestMargin(g, region.depth)) trails.set(region.x, trailLight(g, region.depth))
  for (const i of scene.outerTiles) {
    const u = i % cols, v = y(i, cols)
    const light = trails.get(u - u % W)
    const alpha = light ? light(u % W, v) : 0
    if (!alpha) continue
    ctx.globalAlpha = alpha
    painter.drawGroundTile(i, u, v)
    ctx.globalAlpha = 1
  }
}

let baseRules, base = null, baseForG = null
let baseCanvas, baseCanvasDocument
let baseElement, baseElementDocument
let backgroundGradient, backgroundContext, backgroundWidth = 0, backgroundHeight = 0
let seenAngle = NaN, seenTilt = NaN, orientationChangedAt = 0
const dynamicPool = [], dynamicList = []
let dynamicCount = 0

function overviewBaseElement() {
  if (typeof document === 'undefined') return null
  if (baseElementDocument !== document) {
    baseElementDocument = document
    baseElement = document.getElementById('overviewBase')
  }
  return baseElement
}

function syncExploredMap(bits, g) {
  const explored = g.exploration?.explored
  if (!explored) {
    if (!bits.size) return false
    bits.clear()
    return true
  }
  let changed = false, count = 0
  for (const key in explored) {
    count++
    const value = explored[key]
    if (bits.get(key) !== value) {
      bits.set(key, value)
      changed = true
    }
  }
  if (count !== bits.size) {
    for (const key of bits.keys())
      if (!(key in explored)) {
        bits.delete(key)
        changed = true
      }
  }
  return changed
}

function refreshBaseLayer(g, base) {
  const el = overviewBaseElement()
  let layer = el
  if (!layer) {
    if (!base.fallback) base.fallback = document.createElement('canvas')
    layer = base.fallback
  }
  if (layer.width !== base.width || layer.height !== base.height) {
    layer.width = base.width
    layer.height = base.height
  }
  const ctx = layer.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, base.width, base.height)
  ctx.globalAlpha = 1
  renderTrailMap(g, base, ctx)
  ctx.globalAlpha = 1
  ctx.drawImage(base.canvas, 0, 0)
  base.layer = layer
  base.trailDirty = false
}

function renderBase(g, view, worldKey) {
  if (!baseCanvas || baseCanvasDocument !== document) {
    baseCanvas = document.createElement('canvas')
    baseCanvasDocument = document
  }
  const layout = overviewBaseLayout(g, view)
  baseCanvas.width = layout.width
  baseCanvas.height = layout.height
  const ctx = baseCanvas.getContext('2d')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, layout.width, layout.height)
  ctx.globalAlpha = 1
  const t = orthoTransform(layout)
  const scene = buildMapScene(g, t)
  renderBaseMap(g, t, ctx, layout.width, layout.height, scene)
  const trailBits = new Map()
  syncExploredMap(trailBits, g)
  base = {
    ...layout, t, scene, canvas: baseCanvas,
    rules, worldKey, viewW: view.w, viewH: view.h,
    trailBits, trailDirty: true, layer: null, fallback: null,
  }
  baseRules = rules
}

function ensureBase(g, view) {
  const now = performance.now()
  if (view.angle !== seenAngle || view.tilt !== seenTilt) {
    seenAngle = view.angle
    seenTilt = view.tilt
    orientationChangedAt = now
  }
  const worldKey = mapWorldKey(g)
  const current = base && baseRules === rules && base.worldKey === worldKey &&
    base.viewW === view.w && base.viewH === view.h && baseCanvasDocument === document
  if (!current) {
    renderBase(g, view, worldKey)
    seenAngle = view.angle
    seenTilt = view.tilt
    orientationChangedAt = now
    return base
  }
  if ((Math.abs(base.angle - view.angle) > 1e-6 || Math.abs(base.tilt - view.tilt) > 1e-6) &&
      now - orientationChangedAt > 120) {
    renderBase(g, view, worldKey)
  }
  return base
}

function fillOverviewBackground(ctx, canvas) {
  if (backgroundContext !== ctx || backgroundWidth !== canvas.width || backgroundHeight !== canvas.height) {
    backgroundContext = ctx
    backgroundWidth = canvas.width
    backgroundHeight = canvas.height
    backgroundGradient = ctx.createRadialGradient(
      canvas.width / 2, canvas.height / 2, 0,
      canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.72,
    )
    backgroundGradient.addColorStop(0, '#17353f')
    backgroundGradient.addColorStop(1, '#09131a')
  }
  ctx.fillStyle = backgroundGradient
  ctx.fillRect(0, 0, canvas.width, canvas.height)
}

function drawBaseStrips(ctx, base, view) {
  const layer = base.layer
  if (!layer) return
  const sw = layer.width, sh = layer.height
  const w = view.w, h = view.h, z = view.z, d = view.distance
  const k = Math.cos(view.tilt) / (pixels * base.depth)
  const step = h > 1200 ? 4 : 2
  for (let y = 0; y < h; y += step) {
    const y0 = y, y1 = Math.min(h, y + step)
    const denom0 = z * d + (y0 - h / 2) * k
    const denom1 = z * d + (y1 - h / 2) * k
    if (denom0 <= 1e-6 || denom1 <= 1e-6) continue
    const mapY = py => {
      const Y = py - h / 2
      return (view.b + Y * d / (z * d + Y * k) - base.minY) * base.scale
    }
    let top = mapY(y0), bottom = mapY(y1)
    if (bottom <= 0 || top >= sh) continue
    const rawTop = top, rawBottom = bottom
    let destY0 = y0, destY1 = y1
    if (top < 0) {
      destY0 = y0 + (-rawTop / (rawBottom - rawTop)) * (y1 - y0)
      top = 0
    }
    if (bottom > sh) {
      destY1 = y0 + ((sh - rawTop) / (rawBottom - rawTop)) * (y1 - y0)
      bottom = sh
    }
    if (!(destY1 > destY0)) continue
    const Y = (y0 + y1) / 2 - h / 2
    const beta = Y * d / (z * d + Y * k)
    const scaleX = z * d / (d - beta * k)
    const fxL = view.a + (-w / 2) / scaleX
    const fxR = view.a + (w / 2) / scaleX
    const sxL = (fxL - base.minX) * base.scale
    const sxR = (fxR - base.minX) * base.scale
    const left = Math.max(0, sxL), right = Math.min(sw, sxR)
    if (!(right > left)) continue
    const span = sxR - sxL
    const destX0 = (left - sxL) / span * w
    const destX1 = (right - sxL) / span * w
    ctx.drawImage(layer, left, top, right - left, bottom - top,
      destX0, destY0, destX1 - destX0, destY1 - destY0)
  }
}

// Static lo-fi map overview snapshot for the run-creation world chooser.
export function renderWorldPreview(canvas, g, options = {}) {
  if (!canvas || !g) return
  const width = Math.max(1, Math.round(options.width ?? canvas.width ?? 640))
  const height = Math.max(1, Math.round(options.height ?? canvas.height ?? 360))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform?.(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.clearRect(0, 0, width, height)
  const gradient = ctx.createRadialGradient?.(
    width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.72,
  )
  if (gradient) {
    gradient.addColorStop(0, '#17353f')
    gradient.addColorStop(1, '#09131a')
    ctx.fillStyle = gradient
  } else ctx.fillStyle = '#0d2028'
  ctx.fillRect(0, 0, width, height)
  const angle = options.angle ?? -Math.PI / 6
  const tilt = options.tilt ?? 50 * Math.PI / 180
  const flat = flatBasis(angle, tilt)
  const rows = boardHeight(g)
  const pad = isForestBoard(g) ? 2 : Math.max(fieldMargin(g), 8) + 2
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const u of [-pad, g.width + pad]) for (const v of [-pad, rows + pad]) {
    const x = flat.fx0 + flat.fxU * u + flat.fxV * v
    const y = flat.fy0 + flat.fyU * u + flat.fyV * v
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const heightPad = pixels * Math.max(0.4, Math.cos(tilt))
  minY -= heightPad * 2.6
  maxY += heightPad * 0.3
  const margin = Math.max(8, Math.round(Math.min(width, height) * 0.035))
  const scale = Math.min(
    (width - margin * 2) / Math.max(1, maxX - minX),
    (height - margin * 2) / Math.max(1, maxY - minY),
  )
  const mapWidth = (maxX - minX) * scale, mapHeight = (maxY - minY) * scale
  minX -= (width - mapWidth) / (2 * scale)
  minY -= (height - mapHeight) / (2 * scale)
  const layout = {
    angle, tilt, flat,
    dx: flat.dx, dz: flat.dz, depth: flat.depth,
    scale, minX, minY, width, height,
  }
  const t = orthoTransform(layout)
  const scene = buildMapScene(g, t)
  renderBaseMap(g, t, ctx, width, height, scene)
}

export function worldMap(canvas, g, view) {
  const base = ensureBase(g, view)
  baseForG = g
  if (syncExploredMap(base.trailBits, g)) base.trailDirty = true
  if (base.trailDirty || !base.layer || base.layer.width !== base.width || base.layer.height !== base.height)
    refreshBaseLayer(g, base)
  const t = overviewTransform(view)
  faceU = t.dx >= 0
  faceV = t.dz >= 0
  c = canvas.getContext('2d')
  c.resetTransform()
  c.clearRect(0, 0, canvas.width, canvas.height)
  c.globalAlpha = 1
  fillOverviewBackground(c, canvas)

  // Soft drop shadow under the whole map slab.
  const corners = [
    [-0.5, -0.5], [g.width - 0.5, -0.5], [g.width - 0.5, boardHeight(g) - 0.5], [-0.5, boardHeight(g) - 0.5],
  ].map(([u, v]) => t.point(u, v))
  for (const [dy, shadow] of [[12, 0.16], [6, 0.22]]) {
    c.beginPath()
    corners.forEach(([a, b], index) => (index ? c.lineTo(a + 2, b + dy) : c.moveTo(a + 2, b + dy)))
    c.closePath()
    c.fillStyle = `rgba(2,10,13,${shadow})`
    c.fill()
  }

  const el = overviewBaseElement()
  const matrix = overviewBaseMatrix(base, view)
  const minW = Math.min(
    matrix[15],
    matrix[3] * base.width + matrix[15],
    matrix[7] * base.height + matrix[15],
    matrix[3] * base.width + matrix[7] * base.height + matrix[15],
  )
  const sameOrientation = Math.abs(view.angle - base.angle) <= 1e-6 &&
    Math.abs(view.tilt - base.tilt) <= 1e-6
  if (minW <= 1 && sameOrientation && base.layer) {
    // Very shallow, zoomed-in views put far corners of the base behind the
    // camera plane. Warp horizontal bands instead of handing CSS a singular
    // projection there.
    if (el) el.hidden = true
    drawBaseStrips(c, base, view)
  } else if (el) {
    if (el.width !== base.width || el.height !== base.height) {
      el.width = base.width
      el.height = base.height
      refreshBaseLayer(g, base)
    }
    el.hidden = false
    el.style.transform = 'matrix3d(' + matrix.join(',') + ')'
  } else if (base.layer) {
    c.drawImage(base.layer, 0, 0)
  }
}

export function worldMapDetails(canvas, g, view, alpha = 1) {
  if (!(alpha > 0)) return
  const t = overviewTransform(view)
  faceU = t.dx >= 0
  faceV = t.dz >= 0
  c = canvas.getContext('2d')
  c.save()
  c.resetTransform()
  c.globalAlpha = Math.min(1, alpha)
  const cols = g.width
  const S = t.tile, cull = S * 8 + 60
  const offscreen = (a, b) => a < -cull || a > canvas.width + cull || b < -cull || b > canvas.height + cull
  dynamicCount = 0
  const next = (kind, u, v, e) => {
    let o = dynamicPool[dynamicCount]
    if (!o) o = dynamicPool[dynamicCount] = {}
    dynamicCount++
    o.kind = kind
    o.u = u
    o.v = v
    o.e = e
    o.tower = null
    o.o = null
    return o
  }
  for (const tower of g.towers) {
    const o = next('tower', x(tower.i, cols), y(tower.i, cols), elevationAt(g, tower.i))
    o.tower = tower
  }
  if (isAct1(g)) {
    const last = g.gates ? g.frontier : g.frontier - 1
    for (let depth = 1; depth <= last; depth++) {
      const end = sectorEnd(g, depth)
      next('watchfire', x(end, cols), y(end, cols), elevationAt(g, end))
    }
  }
  for (const plan of plannedBuilds(g)) {
    const o = next('ghost', x(plan.i, cols), y(plan.i, cols), elevationAt(g, plan.i))
    o.o = plan
  }
  const lanterns = base && g === baseForG ? base.scene.lanterns : null
  if (lanterns) {
    for (const lantern of lanterns) next('lantern', lantern.u, lantern.v, lantern.e)
  } else {
    for (const region of mapRegions(g)) {
      if (!forestMargin(g, region.depth)) continue
      const map = sectorMap(g.seed, region.area, region.depth, g.savedLanes?.[region.depth], g.routeVersion)
      if (!map.explore) continue
      for (const { entrance } of map.explore.sites)
        next('lantern', region.x + x(entrance), y(entrance), 0)
    }
  }
  dynamicList.length = 0
  for (let i = 0; i < dynamicCount; i++) dynamicList.push(dynamicPool[i])
  dynamicList.sort((a, b) =>
    t.depth(a.u, a.v) - t.depth(b.u, b.v) || a.kind.localeCompare(b.kind))
  for (const object of dynamicList) {
    if (isHidden(g, cell(object.u, object.v, cols))) continue
    const [cx, cy] = setBasis(t, object.u, object.v)
    if (offscreen(cx, cy)) continue
    paintMapObject(object, cx, cy, g)
  }
  c.restore()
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
  if (isGatheringStorm(g)) {
    for (const unit of gatheringStormPendingUnits(g)) {
      const stats = enemy({ type: unit.type })
      items.push({
        a: unit.a, b: unit.b, z: tileElevation(unit.a, unit.b), kind: 'unit',
        color: stats.color ?? '#ba3941',
        size: stats.boss ? 0.34 : stats.size > 1.5 ? 0.24 : 0.18,
        height: stats.boss ? 0.52 : 0.28, crown: !!stats.boss,
        newcomer: unit.newcomer, groupId: unit.groupId,
      })
    }
  }
  for (const u of g.allies ?? []) {
    if (u.structure) pushPosition(u, 'structure', { structure: u.structure, color: '#3efae5' })
    else pushPosition(u, 'unit', { color: '#57ffdf', size: 0.18, height: 0.28 })
  }
  for (const u of g.units ?? []) {
    if (isForestBoard(g)) {
      const [ua, ub] = position(u, cols)
      const tile = cell(ua, ub, cols)
      if (tile == null || !isVisible(g, tile)) continue
    }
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
    if (!entry || i == null || !isVisible(g, i)) continue
    items.push({ a: pile.a, b: pile.b, z: tileElevation(pile.a, pile.b), kind: 'item', entry })
  }
  if (isGreatwood(g)) {
    for (const site of g.greatwood?.rings ?? []) {
      const tile = site.b * cols + site.a
      if (isHidden(g, tile)) continue
      items.push({ a: site.a, b: site.b, z: tileElevation(site.a, site.b), kind: 'ring', ring: site })
    }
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
    if (item.kind === 'unit') {
      drawUnit(cx, cy, item.z, item.color, item.size, item.height, item.crown)
      if (item.newcomer) {
        drawShadow(cx, cy, item.size * 1.7, item.size * 1.7, item.z, 0.32, 0, 0)
        diamond(c, cx, cy + dhY * (item.z + 0.06) - 4, '#ffd46b', 3)
      }
    }
    else if (item.kind === 'structure') drawStructure(cx, cy, item.z, item.structure, item.color)
    else if (item.kind === 'hero') drawHero(cx, cy, item.z, item.self, item)
    else if (item.kind === 'flag') drawFlag(cx, cy, item.z, flagOwner(item.flag))
    else if (item.kind === 'ring') {
      const site = item.ring
      const color = site.progress === 60 ? '#51f8d6' : site.progress === -60 ? '#ff5142' : site.progress < 0 ? '#ff8475' : '#ffd46b'
      drawShadow(cx, cy, 0.34, 0.34, item.z, 0.16, 0, 0)
      diamond(c, cx + dhX * (item.z + 0.12), cy + dhY * (item.z + 0.12), ink, 7)
      diamond(c, cx + dhX * (item.z + 0.12), cy + dhY * (item.z + 0.12), color, 5)
    }
    else if (item.kind === 'item') {
      const h = item.z + 0.18
      const px = cx + dhX * h, py = cy + dhY * h
      drawShadow(cx, cy, 0.2, 0.2, item.z, 0.2, 0, 0)
      diamond(c, px, py, ink, 6)
      diamond(c, px, py, itemTint(item.entry), 4.2)
    }
  }
}

function drawOverviewPings(g, t) {
  const now = performance.now() / 1000
  for (const p of g.pings ?? []) {
    const [a, b] = setBasis(t, p.a, p.b)
    pingFlag(c, a, b, pingColor(p.player), p, 14, now)
  }
}

function drawControllerLabels(g, transform, canvas) {
  const roster = g.run?.roster ?? []
  for (const actor of g.party ?? []) {
    if (!actor.active || actor.respawn || !Number.isInteger(actor.player)) continue
    const member = roster.find(p => p.seat === actor.player)
    // Riflemen are labeled for human players; bot riflemen stay unlabelled.
    if (actor.type === 'ranger' && member?.bot) continue
    const self = actor === g.hero
    const text = self ? t('common.you') : controllerName(roster, actor.player)
    const ranger = actor.type === 'ranger'
    const font = `bold ${self ? (ranger ? 11 : 12) : (ranger ? 10 : 11)}px ${SANS}`
    const [a, b] = position(actor, g.width)
    const i = cell(a, b, g.width)
    const z = (i == null ? 0 : elevationAt(g, i)) + (ranger ? 0.34 : 0.40)
    const [cx, cy] = setBasis(transform, a, b)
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
