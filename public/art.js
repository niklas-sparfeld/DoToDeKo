import {
  cell, modelScale, elevationAt, sectorEnd, x, y, position, H, hashSeed,
} from './world.js'
import { rules, enemy, skill, range } from './config.js'
import { isHidden } from './explore.js'
import { playerRoute } from './pathing.js'
import { aim, ghostBlocked } from './actions.js'
import { buildTime } from './state.js'
import { half, pixels, project, pickEnemy, heroPlates } from './camera.js'
import { drawLight } from './light-ui.js'
import { battlefield } from './scene.js'
import { worldMap, worldOverlay } from './mapart.js'
const worldCanvas = document.querySelector('#world')
export const render = battlefield(worldCanvas)
const overviewCanvas = document.querySelector('#overview')
let c
function box(a, b, w, h, color) {
  c.fillStyle = color
  c.fillRect(Math.round(a), Math.round(b), w, h)
}
const ink = '#1c2934',
  gold = '#ffd46b',
  cream = '#fff0bb'
const mint = '#69ffe0'
function ray(project, from, target, color, size) {
  c.beginPath()
  c.moveTo(...project(...from))
  c.lineTo(...project(...target))
  c.strokeStyle = color
  c.lineWidth = size
  c.stroke()
}
function clear(canvas) {
  c = canvas.getContext('2d')
  c.resetTransform()
  c.clearRect(0, 0, canvas.width, canvas.height)
}
export function draw(canvas, g, hover, tool, next, view, showGrid, type, selected, cursor) {
  const mix = view.overviewMix()
  const worldOpacity = 1 - mix
  if (worldOpacity > 0) {
    render(
      g,
      view,
      performance.now() / 1000,
      next !== g.next ? { i: hover, type, valid: true } : null,
      showGrid,
    )
  }
  worldCanvas.style.opacity = worldOpacity >= 1 ? '' : String(worldOpacity)
  if (mix > 0) {
    overviewCanvas.hidden = false
    worldMap(overviewCanvas, g, view)
  } else if (!overviewCanvas.hidden) {
    overviewCanvas.hidden = true
  }
  clear(canvas)
  const markerAlpha = view.mapMarkerAlpha()
  if (markerAlpha > 0) worldOverlay(canvas, g, view, { alpha: markerAlpha })
  const { w, h, z } = view
  c.imageSmoothingEnabled = false
  c.setTransform(z, 0, 0, z, w / 2 - view.a * z, h / 2 - view.b * z)
  overlay(g, view, z, g.hero, hover, tool, next, type, selected, cursor, view.tacticalLabelAlpha(), worldOpacity)
}

let fogKey, fogTiles
function hiddenTiles(g) {
  const key = [
    g.mode, g.seed, g.width, g.frontier, g.depth ?? 1, g.routeVersion ?? '',
    g.firstCamp ?? '', JSON.stringify(g.blocks ?? null),
    JSON.stringify(g.exploration?.explored ?? {}),
  ].join('|')
  if (key === fogKey) return fogTiles
  const tiles = []
  for (let i = 0; i < g.width * H; i++) if (isHidden(g, i)) tiles.push(i)
  fogTiles = tiles
  fogKey = key
  return tiles
}

const fogCanopy = [
  { top: '#1d3b3a', v: '#152e30', u: '#102529', crown: '#264949', crownV: '#1b393b', crownU: '#142c30' },
  { top: '#203f39', v: '#17322f', u: '#12282a', crown: '#2a4d43', crownV: '#1e3c37', crownU: '#172f2f' },
  { top: '#193637', v: '#122b2e', u: '#0e2328', crown: '#214143', crownV: '#183337', crownU: '#12282d' },
  { top: '#23413a', v: '#193431', u: '#132a2b', crown: '#2d5041', crownV: '#204039', crownU: '#183231' },
]

function drawCanopyBox(tile, hu, hv, ou, ov, z0, z1, top, sideV, sideU, project) {
  const corners = [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]]
  const ground = corners.map(([du, dv]) => project(tile.tx + ou + du, tile.ty + ov + dv, z0))
  const roof = corners.map(([du, dv]) => project(tile.tx + ou + du, tile.ty + ov + dv, z1))
  for (let k = 0; k < 4; k++) {
    const next = (k + 1) % 4
    c.fillStyle = k === 0 || k === 2 ? sideV : sideU
    c.beginPath()
    c.moveTo(...ground[k])
    c.lineTo(...ground[next])
    c.lineTo(...roof[next])
    c.lineTo(...roof[k])
    c.closePath()
    c.fill()
  }
  c.fillStyle = top
  c.beginPath()
  c.moveTo(...roof[0])
  for (let k = 1; k < 4; k++) c.lineTo(...roof[k])
  c.closePath()
  c.fill()
}

// Hidden wild tiles read as an uneven, low treetop canopy. Tall single-height
// columns merge into giant black slabs over the forest bands.
function drawFog(g, view, z, project, elev) {
  const hidden = hiddenTiles(g)
  if (!hidden.length) return
  const margin = 120 * Math.max(1, z)
  const ordered = []
  for (const i of hidden) {
    const tx = x(i, g.width), ty = y(i, g.width), h = elev(i)
    const [a, b] = project(tx, ty, h)
    const sx = (a - view.a) * z + view.w / 2, sy = (b - view.b) * z + view.h / 2
    if (sx < -margin || sx > view.w + margin || sy < -margin || sy > view.h + margin) continue
    ordered.push({ i, tx, ty, h, base: b })
  }
  ordered.sort((a, b) => a.base - b.base)
  for (const tile of ordered) {
    const hash = hashSeed(g.seed ?? 0, 0x666f67, tile.i)
    const palette = fogCanopy[hash % fogCanopy.length]
    const baseH = 0.74 + ((hash >>> 3) & 7) * 0.075
    const crownH = 0.34 + ((hash >>> 14) & 7) * 0.055
    const ou = ((((hash >>> 6) & 15) / 15) - 0.5) * 0.16
    const ov = ((((hash >>> 10) & 15) / 15) - 0.5) * 0.16
    const hu = 0.34 + ((hash >>> 17) & 7) * 0.012
    const hv = 0.34 + ((hash >>> 20) & 7) * 0.012
    drawCanopyBox(tile, 0.56, 0.56, 0, 0, tile.h, tile.h + baseH,
      palette.top, palette.v, palette.u, project)
    drawCanopyBox(tile, hu, hv, ou, ov, tile.h + baseH - 0.04, tile.h + baseH + crownH,
      palette.crown, palette.crownV, palette.crownU, project)
  }
}

function overlay(g, view, z, hro, hover, tool, next, type, selected, cursor, labelAlpha = 1, fogAlpha = 1) {
  const { surfaceCenter, project, ground, surfacePoint } = view
  const tw = g.width
  const tx = i => x(i, tw), ty = i => y(i, tw)
  const elev = i => elevationAt(g, i)
  const pointOf = u => position(u, tw)
  function bar(point, base, size, ratio, color) {
    const [a, top] = project(...point, base + size)
    const b = Math.min(top, project(...point, base)[1] - 10)
    box(a - 7, b - 4, 14, 3, ink)
    box(a - 6, b - 3, Math.ceil(12 * ratio), 1, color)
  }
  function highlight(i, color) {
    c.beginPath()
    for (const [du, dv] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]])
      c.lineTo(...project(tx(i) + du, ty(i) + dv, elev(i)))
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  function ring([u, v], radius, color, height = 0) {
    c.beginPath()
    for (let i = 0; i < 80; i++) {
      const t = i * Math.PI / 40
      c.lineTo(...project(u + radius * Math.cos(t), v + radius * Math.sin(t), height))
    }
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  function withAlpha(alpha, draw) {
    if (alpha <= 0.001) return
    const previous = c.globalAlpha
    c.globalAlpha = previous * Math.min(1, alpha)
    draw()
    c.globalAlpha = previous
  }
  drawLight(c, g, view, ring, z)
  // The voxel overview already renders hidden tiles as low dark canopies, so
  // fade the tall tactical fog blocks out with the 3D world instead of stacking
  // them on top of the map.
  if (fogAlpha > 0.001) withAlpha(fogAlpha, () => drawFog(g, view, z, project, elev))
  const playingHero = Number.isInteger(tool) || tool === 'move'
  if (hro.active && !hro.respawn && (hro.type === -1 || (playingHero && hro.orders.length))) {
    const orders = [...hro.orders]
    if (hro.destination) {
      const [a, b] = hro.destination
      orders.unshift({ kind: 'move', i: cell(a, b, tw), a, b })
    } else if (hro.target != null) orders.unshift({ kind: 'attack', id: hro.target })
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 9px system-ui'
    orders.forEach((order, index) => {
      const build = order.kind === 'build'
      const blocked = build && order.planned && ghostBlocked(g, order)
      const foe = order.kind === 'attack' && g.units.find(u => u.id === order.id)
      if (order.kind === 'attack' && !foe) return
      const point = foe ? pointOf(foe) : [order.a, order.b]
      const [px, py] = build ? surfaceCenter(order.i, g)
        : project(...point, elev(foe ? foe.i : order.i))
      if (build) highlight(order.i, blocked ? '#ff554855' : '#ffd46b66')
      c.beginPath()
      c.arc(px, py, 7, 0, Math.PI * 2)
      c.fillStyle = build ? (blocked ? '#ff6b5c' : gold) : foe ? '#ff857d' : order.kind === 'cast' ? '#d9acff' : mint
      c.fill()
      c.fillStyle = ink
      c.fillText(index + 1, px, py)
    })
    c.restore()
  }
  if (hro.active && !hro.respawn) {
    const point = pointOf(hro)
    if (playingHero) {
      const spell = Number.isInteger(tool) ? skill(hro, tool) : null
      if (spell?.range > 0) {
        ring(point, spell.range, '#44ffd510', elev(hro.i))
        c.strokeStyle = '#abffea99'
        c.lineWidth = 1
        c.stroke()
      }
      if (hro.destination && !hro.orders.length) ring(hro.destination, 6 / pixels, '#4fffe5ab')
      if (hover != null && spell) {
        const location = surfacePoint(...cursor, g)
        const beam = spell.shape === 'line' && aim(hro, location, tool)
        if (spell.shape !== 'line') {
          const target = spell.shape === 'self' ? point : location
          const [a, b] = pointOf(hro)
          let valid =
            spell.shape === 'self' || Math.hypot(location[0] - a, location[1] - b) <= spell.range
          if (valid && spell.shape === 'dash') {
            const landing = cell(location[0], location[1], tw)
            valid = landing != null && playerRoute(g, g.towers, sectorEnd(g))[landing] >= 0
          }
          ring(target, spell.radius, valid ? '#80ffdb66' : '#ff553366', elev(spell.shape === 'self' ? hro.i : hover))
        }
        if (beam) {
          ray(project, beam.from, beam.target, '#5affeb66', spell.radius * half * Math.SQRT2)
          ray(project, beam.from, beam.target, cream, 1)
        }
      } else if (hover != null)
        ring(
          ground(...cursor),
          5 / pixels,
          g.next[hover] < 0 && playerRoute(g, g.towers, sectorEnd(g))[hover] < 0 ? '#ff604c77' : '#a3ffdd77',
        )
    }
  }
  if (playingHero) {
    const hovered = tool === 'move' && cursor && pickEnemy(g.units, cursor, z, g.party, g, view)
    for (const u of g.units) {
      if (u !== hovered && u.id !== hro.target) continue
      ring(pointOf(u), 13 * modelScale(enemy(u)) / pixels, '#ff493b88', elev(u.i))
      c.strokeStyle = u.id === hro.target ? '#ff5037' : cream
      c.lineWidth = 1.5
      c.stroke()
    }
  }
  if (selected.length > 1) {
    for (const t of selected) {
      highlight(t.i, '#ffffcc55')
      c.strokeStyle = cream
      c.lineWidth = 1.5
      c.stroke()
    }
  }
  const tile = selected.length === 1 ? selected[0].i : hover
  const towerHere = !playingHero && tile != null && g.towers.find((t) => t.i === tile)
  if (towerHere || (hover != null && tool === 'build')) {
    const valid = towerHere || next !== g.next
    if (valid) {
      ring([tx(tile), ty(tile)], range(towerHere || { type, level: 0, i: tile }, g), '#ffec982e', elev(tile))
      c.strokeStyle = cream
      c.lineWidth = 1
      c.stroke()
    }
    highlight(tile, valid ? '#ffffcc66' : '#e4424255')
    c.strokeStyle = valid ? cream : '#ff6644'
    c.lineWidth = 1.5
    c.stroke()
  }
  for (const u of g.units) {
    if (u.structure !== 'Tower') continue
    ring(pointOf(u), rules.wave.lane.towerRange, '#ed435014')
    c.strokeStyle = '#ff756b99'
    c.lineWidth = 1
    c.stroke()
  }
  withAlpha(labelAlpha, () => {
    for (const t of g.towers)
      if (t.building) bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, 1 - t.building / buildTime(g), gold)
    for (const u of g.units) {
      const stats = enemy(u)
      if (!stats.heroFinish && !u.structure)
        bar(pointOf(u), u.z ?? elev(u.i), 1.16 * modelScale(stats), u.hp / u.max, stats.color)
    }
    for (const u of g.allies)
      bar(pointOf(u), u.z ?? elev(u.i), u.structure ? 1.9 : 0.68, u.hp / u.max, '#57ffdf')
    for (const plate of heroPlates(g.units, g.party, z, g, view)) {
      const { a, b, u, stats, max, color } = plate
      const status = u.type === 'champion'
        ? u.state === 'recall' ? ' · Recalling' : u.state === 'retreat' ? ' · Low HP' : ''
        : ''
      const label = u.locked ? stats.name + ' · Locked'
        : u.type === 'ranger' ? stats.name + ' · ' + (u.team ? 'Red' : 'Teal') + ' ' + u.player
        : u.player ? stats.name + ' · Lv ' + (u.level ?? 1) + (u === hro ? ' · You' : ' · ' + u.player)
          : stats.name + (u.level ? ' · Lv ' + u.level : '') + status
      c.save()
      c.translate(a, b)
      c.scale(1 / z, 1 / z)
      c.font = 'bold 12px system-ui'
      c.textAlign = 'center'
      const width = Math.max(90, Math.ceil(c.measureText(label).width) + 18)
      box(-width / 2, -27, width, 27, '#101925ed')
      const fill = width - 4
      box(-width / 2 + 2, -9, fill, 7, '#4b303a')
      box(-width / 2 + 2, -9, Math.ceil(fill * u.hp / max), 7, color)
      for (let n = 1; n < 5; n++) box(-width / 2 + 2 + n * fill / 5, -9, 1, 7, '#12182299')
      c.fillStyle = '#ffffff'
      c.fillText(label, 0, -13, width - 8)
      c.restore()
    }
  })
}
