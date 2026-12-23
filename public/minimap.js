import {
  H, W, x, y, cell, fieldCell, forestMargin, WOODS, position, treeAt, laneAt,
  pads, areaOf, areaAt, globalTile, sectorStart, sectorEnd, sectorMap, yardBarricades,
  fieldTile, forestX, isContinuation,
} from './world.js'
import { t } from './i18n.js'
import { rules, enemy, itemTint } from './config.js'
import { plannedBuilds, ghostBlocked } from './actions.js'
import { localMinimapTransform, worldRegion } from './camera.js'
import { flagOwner } from './camp-map.js'
import { pingColor } from './ping.js'
import { isHidden, isVisible } from './explore.js'
import {
  isGreatwood, GREATWOOD_ENTRIES, GREATWOOD_MIDPOINT,
  GREATWOOD_SUPPLIES, GREATWOOD_SIEGE,
} from './greatwood-map.js'
import { boardHeight, mapAt, isThreeWatches, isForestBoard } from './world.js'
import { ink, gold, cream, mint, diamond, pingFlag } from './map-markers.js'

const wooded = '#31533c',
  meadow = '#889451'
const ruinsEarth = '#8f6e4a',
  ravineClay = '#bb7551'

function box(c, a, b, w, h, color) {
  c.fillStyle = color
  c.fillRect(Math.round(a), Math.round(b), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)))
}

function terrainColor(g, i, boardMap = null) {
  if (boardMap ? boardMap.tree[i] : treeAt(g, i)) return wooded
  const area = areaOf(g, i)
  const col = x(i, g.width)
  const row = y(i, g.width) - (isContinuation(g) && (g.continuation.version === 2 || col >= g.continuation.left) ? g.continuation.yOffset : 0)
  if (area === 'ruins') {
    return row < 0 || row >= H ? meadow : ruinsEarth
  }
  if (area === 'ravine' && laneAt(g, i)) return ravineClay
  return meadow
}

function markerBox(c, a, b, size, color) {
  const s = Math.max(2, Math.round(size))
  box(c, a - s / 2 - 1, b - s / 2 - 1, s + 2, s + 2, ink)
  box(c, a - s / 2, b - s / 2, s, s, color)
}

function markerDiamond(c, a, b, color, r) {
  diamond(c, a, b, ink, r + 1.5)
  diamond(c, a, b, color, r)
}

function inRegion(region, u, v, g = null) {
  if (!region) return true
  const rows = g ? boardHeight(g) : H
  const extra = g && isForestBoard(g) ? 0 : WOODS
  return u >= region.x - 0.5 && u <= region.x + region.width - 0.5 && v >= -0.5 - extra && v <= rows - 0.5 + extra
}

function drawMinimapMarkers(c, g, t) {
  const region = t.region
  const unit = Math.max(4, Math.min(14, 20 * t.scale))
  const pointOf = u => t.point(...position(u, g.width))
  const tileCenter = i => t.point(x(i, g.width), y(i, g.width))
  const tileIn = i => inRegion(region, x(i, g.width), y(i, g.width), g)
  const posIn = u => {
    const [a, b] = position(u, g.width)
    return inRegion(region, a, b, g)
  }

  for (let depth = 1; depth <= (g.mode === 'journey' ? g.frontier : 1); depth++) {
    if (g.mode === 'journey' && region && depth !== region.depth) continue
    if ((g.mode === 'journey' ? areaAt(depth, g) : g.area) !== 'ruins') continue
    const r = Math.max(2.5, unit * 0.7)
    for (const local of pads) {
      const i = g.mode === 'journey' ? globalTile(g, local, depth) : local
      if (!tileIn(i)) continue
      const [a, b] = tileCenter(i)
      markerDiamond(c, a, b, gold, r)
    }
  }

  const stageDepth = g.mode === 'journey' ? region?.depth ?? g.frontier : g.depth ?? 1
  const ringDepth = g.mode === 'journey' ? stageDepth : g.frontier
  const ringStart = g.mode === 'journey' ? sectorStart(g, ringDepth) : sectorStart(g)
  const ringEnd = g.mode === 'journey' ? sectorEnd(g, ringDepth) : sectorEnd(g)
  const ringRadius = Math.max(3.5, unit * 0.8)
  const endpoints = isGreatwood(g) || isThreeWatches(g)
    ? [...GREATWOOD_ENTRIES.map(e => e.b * g.width + e.a + forestX(g)), ringEnd]
    : [ringStart, ringEnd]
  for (const i of endpoints) {
    if (!tileIn(i) || isHidden(g, i)) continue
    const [a, b] = tileCenter(i)
    c.beginPath()
    c.arc(a, b, ringRadius + 1.5, 0, Math.PI * 2)
    c.fillStyle = ink
    c.fill()
    c.beginPath()
    c.arc(a, b, ringRadius, 0, Math.PI * 2)
    c.fillStyle = i === ringEnd ? '#46bbff' : '#bd53ff'
    c.fill()
    c.strokeStyle = '#ffffff'
    c.lineWidth = Math.max(1, ringRadius * 0.16)
    c.stroke()
  }

  if (isGreatwood(g)) {
    for (const site of g.greatwood?.rings ?? []) {
      const tile = site.b * g.width + site.a
      if (!tileIn(tile) || isHidden(g, tile)) continue
      const [a, b] = tileCenter(tile)
      const color = site.progress === 60 ? mint : site.progress === -60 ? '#ff5142' : site.progress < 0 ? '#ff806d' : gold
      markerDiamond(c, a, b, color, Math.max(3, unit * 0.8))
    }
    {
      const gw = g.greatwood ?? {}
      const phase = gw.phase ?? 'opening'
      const arrow = (col, row, color, size = 0.9) => {
        const [a, b] = tileCenter(row * g.width + col)
        const length = Math.max(7, unit * size * 2.4)
        c.save()
        c.strokeStyle = color
        c.fillStyle = color
        c.lineWidth = Math.max(1.5, unit * 0.22)
        c.beginPath()
        c.moveTo(a - length * 0.5, b)
        c.lineTo(a + length * 0.5, b)
        c.stroke()
        c.beginPath()
        c.moveTo(a + length * 0.62, b)
        c.lineTo(a + length * 0.2, b - length * 0.28)
        c.lineTo(a + length * 0.2, b + length * 0.28)
        c.closePath()
        c.fill()
        c.restore()
      }
      if (phase === 'opening') {
        arrow((forestX(g) + GREATWOOD_MIDPOINT.a), GREATWOOD_MIDPOINT.b, '#ff806d', 1.05)
        markerDiamond(c, ...tileCenter(GREATWOOD_MIDPOINT.b * g.width + (forestX(g) + GREATWOOD_MIDPOINT.a)), '#ff5142', Math.max(3, unit * 0.7))
      } else if (phase === 'reveal' || phase === 'field') {
        for (const entry of GREATWOOD_ENTRIES) arrow(forestX(g) + entry.a + 2, entry.b, '#bd53ff', 0.8)
      }
      for (const [index, site] of (mapAt(g, 0).supplies ?? GREATWOOD_SUPPLIES).entries()) {
        const tile = site.b * g.width + site.a
        if (!tileIn(tile) || isHidden(g, tile)) continue
        const claimed = g.greatwood?.supplies?.[site.id] === true
        const progress = g.greatwood?.supplyProgress?.[site.id] ?? 0
        const color = claimed ? mint : progress > 0 ? '#9ff1ff' : gold
        const [a, b] = tileCenter(tile)
        const size = Math.max(3, unit * 0.85)
        box(c, a - size / 2 - 1, b - size / 2 - 1, size + 2, size + 2, ink)
        box(c, a - size / 2, b - size / 2, size, size, color)
        c.strokeStyle = ink
        c.lineWidth = Math.max(1, size * 0.16)
        c.beginPath()
        c.moveTo(a - size * 0.25, b)
        c.lineTo(a + size * 0.25, b)
        c.moveTo(a, b - size * 0.25)
        c.lineTo(a, b + size * 0.25)
        c.stroke()
      }
      const siege = gw.siege
      if (siege?.started || siege?.active) {
        for (const u of g.units ?? []) {
          if (!u.siege || !u.structure || !(u.hp > 0)) continue
          const tile = u.i
          if (!tileIn(tile) || (!isVisible(g, tile) && !(phase === 'reveal'))) continue
          const [a, b] = tileCenter(tile)
          if (u.structure === 'Tower') {
            c.save()
            c.strokeStyle = '#ff806d66'
            c.lineWidth = 1
            c.beginPath()
            c.arc(a, b, Math.max(4, (u.range ?? 5.5) * t.scale * 0.5), 0, Math.PI * 2)
            c.stroke()
            c.restore()
            markerBox(c, a, b, unit * 1.3, '#ff596c')
          } else {
            const shielded = (g.units ?? []).filter(v => v.siege && v.structure === 'Tower' && v.hp > 0).length > 1
            markerDiamond(c, a, b, shielded ? '#bd53ff' : '#ff5142', Math.max(4, unit * 1.1))
            if (!shielded) {
              c.strokeStyle = '#ffe08a'
              c.lineWidth = Math.max(1.5, unit * 0.2)
              c.beginPath()
              c.arc(a, b, Math.max(7, unit * 1.8), 0, Math.PI * 2)
              c.stroke()
            }
          }
        }
      }
    }
  }
  for (const tower of g.towers) {
    if (!tileIn(tower.i) || isHidden(g, tower.i)) continue
    const [a, b] = tileCenter(tower.i)
    markerBox(c, a, b, unit, rules.towers[tower.type].color)
  }
  if (g.light?.location === 'rook') {
    for (const site of g.light.sites ?? []) {
      const i = g.mode === 'journey' ? globalTile(g, site.b * W + site.a, stageDepth) : site.b * g.width + site.a
      if (!tileIn(i) || isHidden(g, i)) continue
      const color = site.progress >= 60 ? mint : site.progress <= -60 ? '#ff5142' : site.progress < 0 ? '#ff806d' : gold
      markerDiamond(c, ...tileCenter(i), color, Math.max(3.5, unit * 0.9))
    }
  }
  if (g.light?.location === 'rime' && g.wave && stageDepth === 6) {
    const s = g.light.sites[0]
    markerDiamond(c, ...t.point(s.a, s.b), gold, Math.max(4, unit))
  }
  if (g.routeVersion && g.light?.location === 'yard' &&
      (!region || region.depth === 7)) {
    for (const bar of yardBarricades) {
      const raised = g.light.sites.some(s => s.name === bar.flag && s.powered)
      for (const [a, b] of bar.tiles) {
        const i = g.mode === 'journey' ? globalTile(g, b * W + a, 7) : b * W + a
        if (!tileIn(i) || isHidden(g, i)) continue
        const [u, v] = tileCenter(i)
        markerBox(c, u, v, Math.max(2, unit * 0.55), raised ? '#e2b273' : '#8b6845')
      }
    }
  }
  for (const o of plannedBuilds(g)) {
    if (!tileIn(o.i) || isHidden(g, o.i)) continue
    const [a, b] = tileCenter(o.i)
    const size = Math.max(3, unit * 0.8)
    box(c, a - size / 2 - 2, b - size / 2 - 2, size + 4, size + 4, ink)
    box(c, a - size / 2, b - size / 2, size, size, ghostBlocked(g, o.order) ? '#ff6b5c' : rules.towers[o.type].color)
  }
  for (const u of g.allies) {
    if (!posIn(u)) continue
    const i = cell(...position(u, g.width), g.width)
    if (isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    markerBox(c, a, b, unit * 1.5, '#57ffdf')
  }
  for (const u of g.units) {
    if (u.structure || !posIn(u)) continue
    const i = cell(...position(u, g.width), g.width)
    if (isGreatwood(g) ? !isVisible(g, i) : isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    markerBox(c, a, b, unit * 1.5, enemy(u).color)
  }
  for (const pile of g.groundItems ?? []) {
    if (!inRegion(region, pile.a, pile.b, g)) continue
    const entry = rules.loadouts.items[pile.item]
    const i = fieldCell(pile.a, pile.b, g.width)
    if (!entry || i == null || (isGreatwood(g) ? !isVisible(g, i) : isHidden(g, i))) continue
    const [a, b] = t.point(pile.a, pile.b)
    markerDiamond(c, a, b, itemTint(entry), Math.max(2.5, unit * 0.55))
  }
  if (g.camp && (!region || region.area === 'camp')) {
    const offset = region?.x ?? 0
    for (const f of g.camp.bots) if (f.hp) {
      const [fa, fb] = position(f, g.width)
      if (!inRegion(region, fa, fb)) continue
      const [a, b] = t.point(fa, fb)
      markerDiamond(c, a, b, f.team ? '#ff5142' : mint, Math.max(2.5, unit * 0.55))
    }
    for (const flag of g.camp.flags) {
      const [a, b] = t.point(flag.a + offset, flag.b)
      markerDiamond(c, a, b, [mint, '#ff5142'][flagOwner(flag)] ?? cream, Math.max(3, unit * 1.05))
    }
  }
  for (const actor of g.party) if (actor.active && !actor.respawn) {
    if (!posIn(actor)) continue
    const [a, b] = pointOf(actor)
    const outer = unit * 2.1,
      inner = unit * 1.6
    box(c, a - outer / 2, b - outer / 2, outer, outer, ink)
    box(c, a - inner / 2, b - inner / 2, inner, inner, actor === g.hero ? mint : gold)
    if (actor === g.hero) {
      c.strokeStyle = '#ffffffdd'
      c.lineWidth = Math.max(1.5, unit * 0.14)
      c.strokeRect(Math.round(a - outer / 2) - 2, Math.round(b - outer / 2) - 2, Math.round(outer) + 4, Math.round(outer) + 4)
    }
  }
  for (const u of g.units) if (enemy(u).heroFinish && posIn(u)) {
    const i = cell(...position(u, g.width), g.width)
    if (isGreatwood(g) ? !isVisible(g, i) : isHidden(g, i)) continue
    const [a, b] = pointOf(u)
    diamond(c, a, b, ink, Math.max(4, unit * 1.9))
    diamond(c, a, b, enemy(u).color, Math.max(3, unit * 1.45))
  }
  const now = performance.now() / 1000
  for (const p of g.pings ?? []) {
    if (!inRegion(region, p.a, p.b, g)) continue
    if (isGreatwood(g)) {
      const i = fieldCell(p.a, p.b, g.width)
      if (i == null || !isVisible(g, i)) continue
    }
    const [a, b] = t.point(p.a, p.b)
    pingFlag(c, a, b, pingColor(p.player), p, unit, now)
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
  const c = canvas.getContext('2d')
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
  const forest = isForestBoard(g)
  const extra = forest ? 0 : forestMargin(g, region.depth)
  const rows = boardHeight(g)
  const boardMap = forest ? mapAt(g, 0) : null
  for (let v = -extra; v < rows + extra; v++) for (let u = region.x; u < region.x + region.width; u++) {
    const i = fieldCell(u, v, g.width, rows)
    if (i == null || !fieldTile(g, i)) continue
    const hidden = isHidden(g, i)
    if (hidden && !boardMap?.camp?.north) continue
    const [a, b] = t.point(u, v)
    c.beginPath()
    c.moveTo(a - hux - hvx, b - huy - hvy)
    c.lineTo(a + hux - hvx, b + huy - hvy)
    c.lineTo(a + hux + hvx, b + huy + hvy)
    c.lineTo(a - hux + hvx, b - huy + hvy)
    c.closePath()
    const dim = forest && !isVisible(g, i)
    c.fillStyle = hidden ? '#203e35' : dim
      ? (boardMap.tree[i] ? '#223328' : '#4b5938')
      : terrainColor(g, i, boardMap)
    c.fill()
  }
  if (extra) {
    const map = sectorMap(g.seed, region.area, region.depth, g.savedLanes?.[region.depth], g.routeVersion)
    if (map.explore)
      for (const { entrance } of map.explore.sites)
        markerDiamond(c, ...t.point(region.x + x(entrance), y(entrance)), gold, 3)
  }
  drawMinimapMarkers(c, g, t)
  if (isGreatwood(g) && g.greatwood?.phase === 'reveal' &&
      (g.greatwood?.revealTicks ?? 0) > 0) {
    const w = Math.max(120, Math.round(canvas.width * 0.32))
    const h = Math.max(52, Math.round(canvas.height * 0.28))
    const left = canvas.width - w - 10, top = canvas.height - h - 10
    const progress = 1 - (g.greatwood.revealTicks ?? 0) / Math.max(1, g.greatwood.tuning?.revealTicks ?? 120)
    c.save()
    c.fillStyle = 'rgba(10,24,30,0.88)'
    c.strokeStyle = '#ffda8377'
    c.lineWidth = 1.5
    c.fillRect(left, top, w, h)
    c.strokeRect(left, top, w, h)
    c.fillStyle = '#ffda83'
    c.font = Math.max(9, Math.round(h * 0.13)) + 'px sans-serif'
    c.fillText(t('minimap.westernMuster'), left + 7, top + 14)
    for (const [index, entry] of GREATWOOD_ENTRIES.entries()) {
      const y = top + h * (0.38 + index * 0.2)
      c.strokeStyle = '#8b6845'
      c.lineWidth = Math.max(2, h * 0.035)
      c.beginPath()
      c.moveTo(left + 8, y)
      c.lineTo(left + w - 8, y)
      c.stroke()
      const col = left + 14 + (w - 28) * (0.12 + progress * 0.78)
      const color = ['#ff5142', '#ff8475', '#ffb06b'][index]
      c.fillStyle = color
      for (let n = 0; n < 3; n++) c.fillRect(col - n * 7, y - 4, 5, 8)
    }
    c.fillStyle = '#69ffe0'
    c.fillText(t('minimap.clearingHeld'), left + w - Math.min(112, w * 0.34), top + 14)
    c.restore()
  }
}
