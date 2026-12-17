import {
  H, x, y, treeAt, pads, elevationAt, areaOf, areaAt,
  regionX, sectorWidth, globalTile, sectorStart, sectorEnd, position,
} from './world.js'
import { rules, enemy } from './config.js'
import { plannedBuilds, ghostBlocked } from './actions.js'
import { half, minimapTransform, localMinimapTransform, overviewMargin } from './camera.js'
import { flagOwner } from './camp-map.js'
import { areas as areaLabels } from './draft.js'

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

function roundedBox(a, b, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2)
  c.beginPath()
  c.moveTo(a + rr, b)
  c.arcTo(a + w, b, a + w, b + h, rr)
  c.arcTo(a + w, b + h, a, b + h, rr)
  c.arcTo(a, b + h, a, b, rr)
  c.arcTo(a, b, a + w, b, rr)
  c.closePath()
}

function terrainColor(g, i) {
  if (treeAt(g, i)) return wooded
  const area = areaOf(g, i)
  if (area === 'ruins') return ruinsEarth
  if (area === 'ravine' && !elevationAt(g, i)) return ravineClay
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

// Shared low-fidelity isometric markers for the local minimap and world overview.
function drawMarkers(g, t, canvas, showLabels) {
  const unit = Math.max(4, Math.min(14, 20 * t.scale))
  const pointOf = u => t.point(...position(u, g.width))
  const tileCenter = i => t.point(x(i, g.width), y(i, g.width))

  for (let depth = 1; depth <= (g.mode === 'journey' ? g.frontier : 1); depth++) {
    if ((g.mode === 'journey' ? areaAt(depth, g) : g.area) !== 'ruins') continue
    const r = Math.max(2.5, unit * 0.7)
    for (const local of pads) {
      const i = g.mode === 'journey' ? globalTile(g, local, depth) : local
      const [a, b] = tileCenter(i)
      markerDiamond(a, b, gold, r)
    }
  }

  const ringRadius = Math.max(3.5, unit * 0.8)
  for (const i of [sectorStart(g), sectorEnd(g)]) {
    const [a, b] = tileCenter(i)
    c.beginPath()
    c.arc(a, b, ringRadius + 1.5, 0, Math.PI * 2)
    c.fillStyle = ink
    c.fill()
    c.beginPath()
    c.arc(a, b, ringRadius, 0, Math.PI * 2)
    c.fillStyle = i === sectorStart(g) ? '#bd53ff' : '#46bbff'
    c.fill()
    c.strokeStyle = '#ffffff'
    c.lineWidth = Math.max(1, ringRadius * 0.16)
    c.stroke()
  }

  for (const tower of g.towers) {
    const [a, b] = tileCenter(tower.i)
    markerBox(a, b, unit, rules.towers[tower.type].color)
  }
  for (const o of plannedBuilds(g)) {
    const [a, b] = tileCenter(o.i)
    const size = Math.max(3, unit * 0.8)
    box(a - size / 2 - 2, b - size / 2 - 2, size + 4, size + 4, ink)
    box(a - size / 2, b - size / 2, size, size, ghostBlocked(g, o.order) ? '#ff6b5c' : rules.towers[o.type].color)
  }
  for (const u of g.allies) {
    const [a, b] = pointOf(u)
    markerBox(a, b, unit * 1.5, '#57ffdf')
  }
  for (const u of g.units) {
    if (u.structure) continue
    const [a, b] = pointOf(u)
    markerBox(a, b, unit * 1.5, enemy(u).color)
  }
  if (g.camp) {
    for (const f of g.camp.bots) if (f.hp) {
      const [a, b] = pointOf(f)
      markerDiamond(a, b, f.team ? '#ff5142' : mint, Math.max(2.5, unit * 0.55))
    }
    for (const flag of g.camp.flags) {
      const [a, b] = t.point(flag.a, flag.b)
      markerDiamond(a, b, [mint, '#ff5142'][flagOwner(flag)] ?? cream, Math.max(3, unit * 1.05))
    }
  }
  for (const actor of g.party) if (actor.active && !actor.respawn) {
    const [a, b] = pointOf(actor)
    const outer = unit * 2.1,
      inner = unit * 1.6
    box(a - outer / 2, b - outer / 2, outer, outer, ink)
    box(a - inner / 2, b - inner / 2, inner, inner, actor === g.hero ? mint : gold)
    if (actor === g.hero) {
      c.strokeStyle = '#ffffffdd'
      c.lineWidth = Math.max(1.5, unit * 0.14)
      c.strokeRect(Math.round(a - outer / 2) - 2, Math.round(b - outer / 2) - 2, Math.round(outer) + 4, Math.round(outer) + 4)
      if (showLabels) {
        const text = 'You'
        c.save()
        c.font = 'bold 11px system-ui'
        const w = Math.ceil(c.measureText(text).width) + 12,
          h = 17
        const lx = clamp(a, w / 2 + 3, canvas.width - w / 2 - 3)
        let ly = b - outer / 2 - h / 2 - 4
        if (ly - h / 2 < 2) ly = b + outer / 2 + h / 2 + 4
        roundedBox(lx - w / 2, ly - h / 2, w, h, 5)
        c.fillStyle = '#102129eb'
        c.fill()
        c.strokeStyle = '#69ffe0aa'
        c.lineWidth = 1.2
        c.stroke()
        c.fillStyle = '#eafff9'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText(text, lx, ly + 0.5)
        c.restore()
      }
    }
  }
  for (const u of g.units) if (enemy(u).heroFinish) {
    const [a, b] = pointOf(u)
    diamond(a, b, ink, Math.max(4, unit * 1.9))
    diamond(a, b, enemy(u).color, Math.max(3, unit * 1.45))
  }
}

// Zoomed local minimap that follows the player's position.
export function minimap(canvas, g, focus = null) {
  const t = localMinimapTransform(g, canvas.width, canvas.height, focus)
  c = canvas.getContext('2d')
  const bg = c.createLinearGradient(0, 0, 0, canvas.height)
  bg.addColorStop(0, '#173b48')
  bg.addColorStop(1, '#102b36')
  c.fillStyle = bg
  c.fillRect(0, 0, canvas.width, canvas.height)

  const corners = [
    [0, 0], [canvas.width, 0], [0, canvas.height], [canvas.width, canvas.height],
  ].map(([mx, my]) => t.toWorld(mx, my))
  const u0 = Math.max(0, Math.floor(Math.min(...corners.map(p => p[0])) - 1))
  const u1 = Math.min(g.width - 1, Math.ceil(Math.max(...corners.map(p => p[0])) + 1))
  const v0 = Math.max(0, Math.floor(Math.min(...corners.map(p => p[1])) - 1))
  const v1 = Math.min(H - 1, Math.ceil(Math.max(...corners.map(p => p[1])) + 1))
  const r = half * t.scale + 0.6
  for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
    const i = v * g.width + u
    const [a, b] = t.point(u, v)
    diamond(a, b, terrainColor(g, i), r)
  }
  drawMarkers(g, t, canvas, false)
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
    })
  }
  return [{ depth: g.depth ?? 1, x: 0, width: g.width, area: g.area, current: true }]
}

function drawRegions(g, t, canvas) {
  const regions = mapRegions(g)
  c.lineJoin = 'round'
  for (const region of regions) {
    const corners = [
      [region.x - 0.5, -0.5], [region.x + region.width - 0.5, -0.5],
      [region.x + region.width - 0.5, H - 0.5], [region.x - 0.5, H - 0.5],
    ].map(([u, v]) => t.point(u, v))
    c.beginPath()
    corners.forEach(([a, b], index) => (index ? c.lineTo(a, b) : c.moveTo(a, b)))
    c.closePath()
    if (region.current && g.mode === 'journey') {
      c.fillStyle = '#ffd46b12'
      c.fill()
    }
    c.strokeStyle = '#0c1a22b8'
    c.lineWidth = 2.5
    c.stroke()
    if (region.current) {
      c.strokeStyle = '#ffda8399'
      c.lineWidth = 1.4
      c.stroke()
    }
  }
  if (g.mode !== 'journey' || g.frontier <= 1) return
  for (const region of regions) {
    const blockWidth = (region.width + H) * half * t.scale
    if (blockWidth < 74) continue
    const [a, b] = t.point(region.x + (region.width - 1) / 2, (H - 1) / 2)
    const name = areaLabels[region.area] ?? region.area
    let size = 13
    c.font = `bold ${size}px Georgia, serif`
    let text = `Frontier ${region.depth} · ${name}`
    const maxWidth = blockWidth * 0.86
    if (c.measureText(text).width + 16 > maxWidth) {
      size = 11
      c.font = `bold ${size}px Georgia, serif`
      text = `${region.depth} · ${name}`
      if (c.measureText(text).width + 14 > maxWidth) continue
    }
    const w = Math.min(canvas.width - 8, Math.ceil(c.measureText(text).width) + 16),
      h = size + 9
    const lx = clamp(a, w / 2 + 4, canvas.width - w / 2 - 4)
    const ly = clamp(b, h / 2 + 4, canvas.height - h / 2 - 4)
    roundedBox(lx - w / 2, ly - h / 2, w, h, 6)
    c.fillStyle = region.current ? '#162e34eb' : '#0f2029d9'
    c.fill()
    c.strokeStyle = region.current ? '#ffda83aa' : '#c9a56655'
    c.lineWidth = 1.2
    c.stroke()
    c.fillStyle = region.current ? '#ffe6a6' : '#ddd4ba'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(text, lx, ly + 0.5)
  }
}

let overviewLand, overviewLandKey, overviewLandRules

// Full revealed world overview in the minimap's isometric tile style.
export function worldMap(canvas, g) {
  const t = minimapTransform(g, canvas.width, canvas.height, overviewMargin)
  if (overviewLandRules !== rules) {
    overviewLandRules = rules
    overviewLandKey = null
  }
  const key = [
    g.width, g.mode, g.area, g.frontier, g.seed, g.depth ?? 1,
    g.discovered ?? '', g.firstCamp ?? '', JSON.stringify(g.blocks ?? null),
    JSON.stringify(g.savedLanes ?? null),
  ].join('|')
  if (!overviewLand) overviewLand = document.createElement('canvas')
  if (overviewLand.width !== canvas.width || overviewLand.height !== canvas.height || overviewLandKey !== key) {
    overviewLand.width = canvas.width
    overviewLand.height = canvas.height
    overviewLandKey = key
    const lc = overviewLand.getContext('2d')
    lc.clearRect(0, 0, canvas.width, canvas.height)
    c = lc
    const base = half * t.scale
    const r = base < 3 ? Math.max(1, base + 0.25) : base + 0.6
    for (let v = 0; v < H; v++) for (let u = 0; u < g.width; u++) {
      const i = v * g.width + u
      const [a, b] = t.point(u, v)
      diamond(a, b, terrainColor(g, i), r)
    }
    drawRegions(g, t, canvas)
  }
  c = canvas.getContext('2d')
  const bg = c.createLinearGradient(0, 0, 0, canvas.height)
  bg.addColorStop(0, '#173b48')
  bg.addColorStop(1, '#0e2630')
  c.fillStyle = bg
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(overviewLand, 0, 0)
  drawMarkers(g, t, canvas, true)
}
