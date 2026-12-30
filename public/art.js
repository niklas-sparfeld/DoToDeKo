import { graphicsSettings } from './graphics-settings.js'
import { drawLanterns } from './fog.js'
import { t, content } from './i18n.js'
import {
  maulBarracks, boardTiles, fieldCell, worldCell, modelScale, elevationAt, sectorEnd, x, y, position, isForestBoard,
} from './world.js'
import { rules, enemy, skill, range, itemTint, heroStats } from './config.js'
import { isHidden, isVisible } from './explore.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood, IRONWOOD_ROADS } from './ironwood-map.js'
import { isGatheringStorm, GATHERING_STORM_ROADS } from './gathering-storm-map.js'
import { gatheringStormGroupRoute, gatheringStormGroupById } from './gathering-storm.js'
import { forkedPathRoutes } from './forked-path.js'
import { ironwoodRoutes, ironwoodWeaponRange, ironwoodSquareTiles } from './ironwood.js'
import { towerAura, watchAuraCoverage, isWatchWorld } from './watch-trades.js'
import { playerRoute } from './pathing.js'
import { pointOpen } from './navigation.js'
import { aimPoint, blastOrigin, circleRay, lineRay } from './attack-ray.js'
import { aim, ghostBlocked } from './actions.js'
import { buildTime } from './state.js'
import { half, pixels, project, pickEnemy, heroPlates } from './camera.js'
import { drawLight } from './light-ui.js'
import { battlefield } from './scene.js'
import { worldMap, worldMapDetails, worldOverlay } from './mapart.js'
import { SERIF, SANS, SELF_GREEN, healthBar, mix } from './labels.js'
import { controllerName } from './roster.js'
import { pingColor } from './ping.js'
import { isAct1, act1OldTower } from './act1.js'
import { isBuilderType } from './builders.js'
import { targetableUnit } from './invisible.js'
const worldCanvas = document.querySelector('#world')
export const render = battlefield(worldCanvas, { clayEnabled: graphicsSettings.clay })
const overviewCanvas = document.querySelector('#overview')
let c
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
export function draw(canvas, g, hover, tool, next, view, showGrid, type, selected, inspectedId, cursor, selection = null, marquee = null, localOrder = null, blueprint = null, armyGroupId = null) {
  const mix = isForestBoard(g) ? 0 : view.overviewMix()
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
  if (mix > 0) worldMapDetails(canvas, g, view, mix)
  drawLanterns(c, g, view)
  const markerAlpha = view.mapMarkerAlpha()
  if (markerAlpha > 0) worldOverlay(canvas, g, view, { alpha: markerAlpha })
  const { w, h, z } = view
  c.imageSmoothingEnabled = false
  c.setTransform(z, 0, 0, z, w / 2 - view.a * z, h / 2 - view.b * z)
  overlay(g, view, z, g.hero, hover, tool, next, type, selected, inspectedId, cursor, view.tacticalLabelAlpha(), selection, localOrder, blueprint, armyGroupId)
  if (g.maul && mix < 1) {
    const i = maulBarracks(g)
    const [a, b] = view.project(x(i, g.width), y(i, g.width), 1.6)
    c.save()
    c.font = 'bold ' + 13 / z + 'px system-ui'
    c.textAlign = 'center'
    c.fillStyle = '#122827ef'
    c.fillRect(a - 53 / z, b - 16 / z, 106 / z, 22 / z)
    c.fillStyle = selection?.kind === 'barracks' ? '#ffd67e' : '#9bffdf'
    c.fillText('Kaserne · F2', a, b)
    c.restore()
  }
  if (marquee) {
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    const left = Math.min(marquee.left, marquee.right), top = Math.min(marquee.top, marquee.bottom)
    const width = Math.abs(marquee.right - marquee.left), height = Math.abs(marquee.bottom - marquee.top)
    c.fillStyle = '#ffe6a31f'
    c.strokeStyle = '#ffe6a3'
    c.lineWidth = 1.5
    c.fillRect(left, top, width, height)
    c.strokeRect(left + 0.5, top + 0.5, Math.max(0, width - 1), Math.max(0, height - 1))
    c.restore()
  }
}

// Trace each edge at the height of its tile, including the steps between terraces.
function drawCopyBox(g, view, box, accent = mint) {
  const { left, right, top, bottom, end } = box
  const { project, z } = view
  const edge = (col, row, dx, dy) => {
    // Walk clockwise. The outward normal is (dy, -dx).
    const height = elevationAt(g, row * g.width + col)
    c.lineTo(...project(col + (dy - dx) / 2, row - (dx + dy) / 2, height))
    c.lineTo(...project(col + (dy + dx) / 2, row + (dy - dx) / 2, height))
  }
  c.save()
  c.beginPath()
  for (let col = left; col <= right; col++) edge(col, top, 1, 0)
  for (let row = top; row <= bottom; row++) edge(right, row, 0, 1)
  for (let col = right; col >= left; col--) edge(col, bottom, -1, 0)
  for (let row = bottom; row >= top; row--) edge(left, row, 0, -1)
  c.closePath()
  c.lineJoin = 'round'
  c.lineWidth = 3.5 / z
  c.strokeStyle = '#091d29bc'
  c.stroke()
  c.lineWidth = 1.8 / z
  c.strokeStyle = accent
  c.stroke()

  const [a, b] = view.surfaceCenter(end, g)
  const label = (right - left + 1) + ' × ' + (bottom - top + 1)
  c.resetTransform()
  c.font = 'bold 13px ' + SANS
  const width = Math.ceil(c.measureText(label).width) + 18
  const sx = view.w / 2 + (a - view.a) * z, sy = view.h / 2 + (b - view.b) * z
  const x = Math.max(4, Math.min(view.w - width - 4, sx + 20))
  const y = Math.max(4, Math.min(view.h - 28, sy - 42))
  c.beginPath()
  c.roundRect(x, y, width, 24, 5)
  c.fillStyle = '#091d29ef'
  c.fill()
  c.strokeStyle = accent
  c.lineWidth = 1
  c.stroke()
  c.fillStyle = '#ebfff9'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(label, x + width / 2, y + 12)
  c.restore()
}

function overlay(g, view, z, hro, hover, tool, next, type, selected, inspectedId, cursor, labelAlpha = 1, selection = null, localOrder = null, blueprint = null, armyGroupId = null) {
  const { surfaceCenter, project, ground, surfacePoint } = view
  const tw = g.width
  const tx = i => x(i, tw), ty = i => y(i, tw)
  const elev = i => elevationAt(g, i)
  const pointOf = u => position(u, tw)
  function bar(point, base, size, ratio, color, options) {
    const [a, top] = project(...point, base + size)
    const b = Math.min(top, project(...point, base)[1] - 10)
    c.save()
    c.translate(a, b)
    c.scale(1 / z, 1 / z)
    healthBar(c, -14, -8, 28, 6, ratio, color, options)
    c.restore()
  }
  function tilePath(i) {
    c.beginPath()
    for (const [du, dv] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]])
      c.lineTo(...project(tx(i) + du, ty(i) + dv, elev(i)))
    c.closePath()
  }
  function highlight(i, color) {
    tilePath(i)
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
  const fields = isForkedPath(g) ? g.forkedPath?.burnFields : isIronwood(g) ? g.ironwood?.burnFields : isGatheringStorm(g) ? g.gatheringStorm?.burnFields : null
  if (fields?.length) {
    for (const field of fields) {
      ring([field.a, field.b], field.radius, '#ff9a3d22', elev(worldCell(g, field.a, field.b) ?? 0))
      c.strokeStyle = '#ffb36b88'
      c.lineWidth = 1 / z
      c.stroke()
    }
  }
  if ((isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && next && next !== g.next) {
    const preview = next.routePreview
    const routes = preview?.routes ?? (isIronwood(g) ? ironwoodRoutes(g, next) : forkedPathRoutes(g, next))
    const covered = new Set(preview?.covered ?? next.covered ?? [])
    for (const route of routes) {
      for (const i of route.path) {
        if (covered.has(i)) highlight(i, '#8fffe055')
        else highlight(i, '#7fe9ff1c')
      }
    }
  }
  if (isGatheringStorm(g) && armyGroupId != null) {
    const group = gatheringStormGroupById(g, armyGroupId)
    if (group) for (const tile of gatheringStormGroupRoute(g, group)) highlight(tile, '#ffd46b44')
  }
  if (isIronwood(g) || isGatheringStorm(g)) {
    const recipe = isIronwood(g) ? g.ironwood : g.gatheringStorm
    for (const weapon of recipe?.weapons ?? []) {
      const [ca, cb] = weapon.center ?? [0, 0]
      const tile = worldCell(g, ca, cb)
      ring([ca, cb], ironwoodWeaponRange(g, weapon), '#ffdb8318', elev(tile ?? 0))
      c.strokeStyle = '#ffdb8377'
      c.lineWidth = 1 / z
      c.stroke()
    }
    if (tool === 'recipe' && hover != null)
      for (const tile of ironwoodSquareTiles(g, hover) ?? []) highlight(tile, '#ffdb8388')
    for (const mark of recipe?.marks ?? [])
      for (const tile of mark.tiles ?? []) highlight(tile, '#ffdb8333')
  }
  const playingHero = Number.isInteger(tool) || tool === 'move' || tool === 'attackMove' || tool === 'attackOnly'
  if (hro.active && !hro.respawn && (isBuilderType(hro.type) || (playingHero && hro.orders.length))) {
    const orders = [...hro.orders]
    if (hro.destination) {
      const [a, b] = hro.destination
      orders.unshift({ kind: 'move', i: fieldCell(a, b, tw), a, b })
    } else if (hro.target != null) orders.unshift({ kind: 'attack', id: hro.target })
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 9px system-ui'
    orders.forEach((order, index) => {
      const build = order.kind === 'build'
      const rushOrder = order.kind === 'rush'
      const rushTower = rushOrder ? g.towers.find(t => t.id === order.id) : null
      if (rushOrder && !rushTower) return
      const blocked = build && order.planned && ghostBlocked(g, order)
      const foe = order.kind === 'attack' && g.units.find(u => u.id === order.id)
      if (order.kind === 'attack' && !foe) return
      const point = foe ? pointOf(foe) : rushTower
        ? [tx(rushTower.i), ty(rushTower.i)] : [order.a, order.b]
      const [px, py] = build ? surfaceCenter(order.i, g)
        : project(...point, elev(foe ? foe.i : rushTower ? rushTower.i : order.i))
      if (build) highlight(order.i, blocked ? '#ff554855' : '#ffd46b66')
      else if (rushOrder) highlight(rushTower.i, '#ffda8344')
      else if (order.kind === 'drop') highlight(order.i, '#ffda8344')
      c.beginPath()
      c.arc(px, py, 7.5, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fillStyle = build ? (blocked ? '#ff6b5c' : gold)
        : rushOrder ? '#ffb347'
        : foe ? '#ff857d' : order.kind === 'cast' ? '#d9acff' : order.kind === 'drop' ? gold : mint
      c.fill()
      c.strokeStyle = 'rgba(255, 255, 255, 0.28)'
      c.lineWidth = 1
      c.stroke()
      if (rushOrder) {
        c.strokeStyle = ink
        c.lineWidth = 1.6
        c.beginPath()
        c.moveTo(px - 2.6, py + 2.6)
        c.lineTo(px + 1.8, py - 1.8)
        c.moveTo(px - 1.6, py - 2.5)
        c.lineTo(px + 2.7, py + 0.6)
        c.stroke()
      } else {
        c.fillStyle = ink
        c.fillText(index + 1, px, py + 0.5)
      }
    })
    c.restore()
  }
  if (hro.active && !hro.respawn) {
    const point = pointOf(hro)
    if (playingHero) {
      const spell = Number.isInteger(tool) ? skill(hro, tool) : null
      if (tool === 'attackMove' || tool === 'attackOnly') {
        ring(point, heroStats(hro).range, '#ffec9814', elev(hro.i))
        c.strokeStyle = '#ffe6a399'
        c.lineWidth = 1
        c.stroke()
      } else if (spell?.range > 0) {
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
          let center = target
          let centerHeight = elev(spell.shape === 'self' ? hro.i : hover)
          if (valid && spell.shape === 'dash') {
            const paths = playerRoute(g, g.towers, sectorEnd(g))
            const landing = fieldCell(location[0], location[1], tw)
            valid = landing != null && paths[landing] >= 0 &&
              pointOpen(g, paths, location[0], location[1])
          } else if (valid && spell.shape !== 'self') {
            const rayHit = circleRay(g, aimPoint(g, hro), location)
            const origin = blastOrigin(rayHit)
            center = [origin.a, origin.b]
            centerHeight = origin.z
          }
          ring(center, spell.radius, valid ? '#80ffdb66' : '#ff553366', centerHeight)
        }
        if (beam) {
          const trace = lineRay(g, aimPoint(g, hro), beam.dx, beam.dy, spell.range)
          const from = [trace.from.a, trace.from.b]
          const to = [trace.end.a, trace.end.b]
          ray(project, from, to, '#5affeb66', spell.radius * half * Math.SQRT2)
          ray(project, from, to, cream, 1)
        }
      } else if (hover != null)
        ring(
          ground(...cursor),
          5 / pixels,
          !isHidden(g, hover) && !(g.next[hover] >= 0) && playerRoute(g, g.towers, sectorEnd(g))[hover] < 0 ? '#ff604c77' : '#a3ffdd77',
        )
    }
  }
  if (selection?.kind === 'worker' && hro.active && !hro.respawn && hro.type === -1) {
    ring(pointOf(hro), 0.62, '#ffda8333', elev(hro.i))
    c.strokeStyle = '#ffe6a3'
    c.lineWidth = 1.5
    c.stroke()
  }
  if (blueprint?.copy) {
    const box = blueprint.copy
    c.save()
    c.lineWidth = 1 / z
    for (let row = box.top; row <= box.bottom; row++) {
      for (let col = box.left; col <= box.right; col++) {
        const i = row * tw + col, occupied = box.cells.has(i)
        highlight(i, occupied ? '#51ffcd77' : '#58e6ff24')
        c.strokeStyle = occupied ? '#c1ffec' : '#89f5ff55'
        c.stroke()
      }
    }
    c.restore()
    drawCopyBox(g, view, box)
  }
  if (blueprint?.kind === 'relocate' && blueprint.relocate) {
    const p = blueprint.relocate
    c.save()
    c.lineWidth = 1.5 / z
    if (Number.isInteger(p.from) && p.from >= 0) {
      highlight(p.from, '#ffda8355')
      tilePath(p.from)
      c.strokeStyle = '#ffe6a3'
      c.stroke()
    }
    if (Number.isInteger(p.to) && p.to >= 0 && p.to < boardTiles(g)) {
      highlight(p.to, p.error ? '#ff554855' : '#69e86d55')
      tilePath(p.to)
      c.strokeStyle = p.error ? '#ff8b7e' : '#a8ff9d'
      c.stroke()
    }
    const covered = new Set(p.coveredAfter ?? [])
    if (Array.isArray(p.routesAfter)) {
      for (const route of p.routesAfter) for (const i of route.path) {
        if (i === p.to || i === p.from) continue
        highlight(i, covered.has(i) ? '#8fffe04a' : '#7fe9ff1f')
      }
    } else for (const i of p.routeAfter ?? []) {
      if (i === p.to || i === p.from) continue
      highlight(i, '#7fe9ff1f')
    }
    c.restore()
  }
  if (g.towerMove) {
    const from = g.towerMove.from, to = g.towerMove.to
    c.save()
    c.lineWidth = 1 / z
    for (const [i, color, stroke] of [[from, '#ffda8333', '#ffe6a3'], [to, '#7fe9ff2a', '#9ff1ff']]) {
      if (!Number.isInteger(i) || i < 0 || i >= boardTiles(g)) continue
      highlight(i, color)
      tilePath(i)
      c.strokeStyle = stroke
      c.stroke()
    }
    c.restore()
  }
  if (blueprint?.kind === 'planner') {
    const kind = blueprint.planner
    const cells = blueprint.cells ?? []
    const palette = kind === 'upgrade'
      ? { empty: '#62e36d1f', cell: '#62e36d77', line: '#a8ff9d55', edge: '#d6ffd0', frame: '#8bff7f' }
      : kind === 'sell'
        ? { empty: '#ff55481f', cell: '#ff554877', line: '#ff8b7e55', edge: '#ffd0c8', frame: '#ff8b7e' }
        : { empty: '#ff6b5c1a', cell: '#ff6b5c66', line: '#ff9b8a55', edge: '#ffd0c8', frame: '#ff8b7e' }
    const start = blueprint.start, end = blueprint.end
    let box = null
    if ([start, end].every(i => Number.isInteger(i) && i >= 0 && i < boardTiles(g))) {
      const colA = start % tw, rowA = Math.floor(start / tw)
      const colB = end % tw, rowB = Math.floor(end / tw)
      box = {
        left: Math.min(colA, colB), right: Math.max(colA, colB),
        top: Math.min(rowA, rowB), bottom: Math.max(rowA, rowB),
        end,
      }
    }
    const occupied = new Map(cells.map(cell => [cell.i, cell]))
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 11px system-ui'
    c.lineWidth = 1 / z
    if (box) {
      for (let row = box.top; row <= box.bottom; row++) {
        for (let col = box.left; col <= box.right; col++) {
          const i = row * tw + col, hasTower = occupied.has(i)
          highlight(i, hasTower ? palette.cell : palette.empty)
          c.strokeStyle = hasTower ? palette.edge : palette.line
          c.stroke()
        }
      }
      drawCopyBox(g, view, box, palette.frame)
    }
    for (const cell of cells) {
      const stripe = kind === 'sell'
      if (!box) {
        highlight(cell.i, palette.cell)
        tilePath(cell.i)
        c.strokeStyle = palette.edge
        c.stroke()
      }
      if (stripe) {
        const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]
          .map(([du, dv]) => project(tx(cell.i) + du, ty(cell.i) + dv, elev(cell.i)))
        c.strokeStyle = '#ff9b8acc'
        c.beginPath()
        for (const t of [0.25, 0.5, 0.75]) {
          const [ax, ay] = corners[0], [bx, by] = corners[1]
          const [cx, cy] = corners[3], [dx, dy] = corners[2]
          c.moveTo(ax + (bx - ax) * t + (cx - ax) * (1 - t), ay + (by - ay) * t + (cy - ay) * (1 - t))
          c.lineTo(cx + (dx - cx) * t + (ax - cx) * (1 - t), cy + (dy - cy) * t + (ay - cy) * (1 - t))
        }
        c.stroke()
      }
      const [px, py] = project(tx(cell.i), ty(cell.i), elev(cell.i) + 0.42)
      c.beginPath()
      c.arc(px, py, 7.5, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fillStyle = kind === 'upgrade' ? '#8bff7f' : kind === 'sell' ? '#ff857d' : '#ff6b5c'
      c.fill()
      c.fillStyle = ink
      c.fillText(kind === 'upgrade' ? '↑' : kind === 'sell' ? '$' : '×', px, py + 0.5)
    }
    c.restore()
  }
  if (blueprint?.cells?.length) {
    const colors = {
      same: ['#69ffe033', '#69ffe0', '='],
      new: ['#ffd46b44', '#ffd46b', '+'],
      waiting: ['#ffd46b22', '#ffd46b', '~'],
      robot: ['#7fe9ff33', '#7fe9ff', 'R'],
      blocked: ['#ff554855', '#ff6b5c', '×'],
    }
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 11px system-ui'
    for (const cell of blueprint.cells) {
      const state = blueprint.error && cell.state === 'new' ? 'blocked' : cell.state
      const [fill, stroke, symbol] = colors[state] ?? colors.new
      highlight(cell.i, fill)
      const [px, py] = project(tx(cell.i), ty(cell.i), elev(cell.i) + 0.42)
      c.beginPath()
      c.arc(px, py, 7.5, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fillStyle = stroke
      c.fill()
      c.fillStyle = ink
      c.fillText(symbol, px, py + 0.5)
    }
    if (blueprint.routes) {
      const covered = new Set(blueprint.covered ?? [])
      for (const route of blueprint.routes) for (const i of route.path) {
        highlight(i, covered.has(i) ? '#8fffe04a' : '#7fe9ff1f')
      }
    }
    if (!blueprint.error) {
      const anchor = blueprint.cells.find(cell => cell.state !== 'same') ?? blueprint.cells[0]
      ring(pointOf({ i: anchor.i, a: tx(anchor.i), b: ty(anchor.i) }), range({ type: anchor.type, level: 0, i: anchor.i }, g), '#ffec9828', elev(anchor.i))
      c.strokeStyle = cream
      c.lineWidth = 1
      c.stroke()
    }
    c.restore()
  }
  if (localOrder && localOrder.until > performance.now()) {
    const color = localOrder.kind === 'attack' ? '#ff6b5c'
      : localOrder.kind === 'follow' ? '#57ffdf'
      : localOrder.kind === 'repair' ? '#ffda83' : mint
    ring([localOrder.a, localOrder.b], 7 / pixels, color)
    ring([localOrder.a, localOrder.b], 9 / pixels, '#0a111588')
  }
  const inspected = inspectedId != null ? g.units.find((u) => u.id === inspectedId && u.hp > 0) : null
  if (playingHero || inspected) {
    // Hidden targets stay unselectable until an Eye Tower reveals them.
    const visibleUnits = g.units.filter(u => targetableUnit(g, u))
    const hovered = playingHero && tool === 'move' && cursor &&
      pickEnemy(visibleUnits, cursor, z, g.party, g, view)
    for (const u of g.units) {
      if (isForestBoard(g) && !isVisible(g, u.i)) continue
      if (!targetableUnit(g, u)) continue
      const selected = inspected && u.id === inspected.id
      if (u !== hovered && !selected && u.id !== hro.target) continue
      ring(pointOf(u), 13 * modelScale(enemy(u)) / pixels, '#ff493b88', elev(u.i))
      c.strokeStyle = u.id === hro.target ? '#ff5037' : selected ? '#ffda83' : cream
      c.lineWidth = selected ? 2 : 1.5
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
  const focusCounts = new Map()
  for (const t of selected ?? []) {
    if (t?.focusId == null) continue
    focusCounts.set(t.focusId, (focusCounts.get(t.focusId) ?? 0) + 1)
  }
  if (focusCounts.size) {
    c.save()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold 11px system-ui'
    for (const [id, count] of focusCounts) {
      const u = g.units.find(unit => unit.id === id && unit.hp > 0)
      if (!u || !targetableUnit(g, u) || (isForestBoard(g) && !isVisible(g, u.i))) continue
      const point = pointOf(u)
      ring(point, 9 * modelScale(enemy(u)) / pixels + 0.15, '#ffda8333', elev(u.i))
      c.strokeStyle = '#ffe6a3'
      c.lineWidth = 1.5
      c.beginPath()
      c.arc(...project(...point, elev(u.i) + 0.9), 9, 0, Math.PI * 2)
      c.stroke()
      const [px, py] = project(...point, elev(u.i) + 1.35)
      c.beginPath()
      c.arc(px, py, 7, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 5.5, 0, Math.PI * 2)
      c.fillStyle = '#ffda83'
      c.fill()
      c.fillStyle = ink
      c.fillText(String(count), px, py + 0.5)
    }
    c.restore()
  }
  const tile = selected.length === 1 ? selected[0].i : hover
  const towerHere = !playingHero && tile != null && g.towers.find((t) => t.i === tile)
  const oldTower = !!towerHere && isAct1(g) && act1OldTower(g, towerHere)
  if (towerHere || (hover != null && tool === 'build')) {
    const valid = towerHere || next !== g.next
    const shownType = towerHere ? towerHere.type : type
    const aura = isWatchWorld(g) && towerAura(shownType)
    if (valid && !oldTower && !aura) {
      ring([tx(tile), ty(tile)], range(towerHere || { type, level: 0, i: tile }, g), '#ffec982e', elev(tile))
      c.strokeStyle = cream
      c.lineWidth = 1
      c.stroke()
    }
    if (aura && tile != null) {
      ring([tx(tile), ty(tile)], aura.radius ?? 3, '#8fe6ff22', elev(tile))
      c.strokeStyle = '#9fe8ffaa'
      c.lineWidth = 1
      c.stroke()
      const covered = watchAuraCoverage(g, tile, shownType)
      for (const { tower, active } of covered?.affected ?? []) {
        const duplicate = covered.redundant.includes(tower)
        highlight(tower.i, !active ? '#ffda8344' : duplicate ? '#bcbcc644' : '#69ffe044')
      }
    }
    if ((isForkedPath(g) || isIronwood(g)) && towerHere?.branch === 'ballista') {
      const reach = range(towerHere, g)
      const marked = towerHere.focusId != null
        ? g.units.find(u => u.id === towerHere.focusId && u.hp > 0) : null
      const target = marked ?? g.units
        .filter(u => u.hp > 0 && !u.structure && isVisible(g, u.i))
        .find(u => Math.hypot(tx(u.i) - tx(towerHere.i), ty(u.i) - ty(towerHere.i)) <= reach)
      if (target) {
        const dx = tx(target.i) - tx(towerHere.i), dy = ty(target.i) - ty(towerHere.i)
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len, uy = dy / len
        c.beginPath()
        c.moveTo(...project(tx(towerHere.i), ty(towerHere.i), elev(towerHere.i) + 0.25))
        c.lineTo(...project(tx(towerHere.i) + ux * reach, ty(towerHere.i) + uy * reach, elev(towerHere.i) + 0.25))
        c.strokeStyle = '#9ff1ffaa'
        c.lineWidth = 1.4 / z
        c.setLineDash([5 / z, 4 / z])
        c.stroke()
        c.setLineDash([])
      }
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
    for (const pile of g.groundItems ?? []) {
      const entry = rules.loadouts.items[pile.item]
      const i = fieldCell(pile.a, pile.b, tw)
      if (!entry || i == null || !isVisible(g, i)) continue
      const color = itemTint(entry)
      const name = entry.id ? content('item', entry.id, 'name', entry.name) : entry.name
      const [px, py] = project(pile.a, pile.b, elev(i) + 1.05)
      c.save()
      c.translate(px, py)
      c.scale(1 / z, 1 / z)
      c.font = 'bold 11px system-ui'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.lineWidth = 3.5
      c.strokeStyle = 'rgba(10, 17, 21, 0.9)'
      c.strokeText(name, 0, -8)
      c.fillStyle = color
      c.fillText(name, 0, -8)
      c.restore()
    }
    for (const t of g.towers) {
      if (t.building) {
        bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, 1 - t.building / buildTime(g), gold, { low: false })
        if ((g.party ?? []).some(p => p.rush === t.id)) {
          const [px, py] = project(tx(t.i), ty(t.i), elev(t.i) + 1.35)
          c.save()
          c.translate(px, py)
          c.strokeStyle = '#ffe6a3'
          c.lineWidth = 2
          c.beginPath()
          c.moveTo(-6, 6)
          c.lineTo(4, -4)
          c.moveTo(-3, -5)
          c.lineTo(6, 2)
          c.stroke()
          c.font = 'bold 11px system-ui'
          c.textAlign = 'left'
          c.textBaseline = 'middle'
          c.fillStyle = '#ffe6a3'
          c.strokeStyle = 'rgba(8, 14, 18, 0.92)'
          c.lineWidth = 3
          const label = (t.building / 20).toFixed(1) + 's'
          c.strokeText(label, 10, 0)
          c.fillText(label, 10, 0)
          c.restore()
        }
      } else if (Number.isFinite(t.hp) && Number.isFinite(t.max) && t.hp < t.max)
        bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, t.hp / t.max, '#ffb36b')
    }
    for (const u of g.units) {
      const stats = enemy(u)
      if (isForestBoard(g) && !isVisible(g, u.i)) continue
      if (!targetableUnit(g, u)) continue
      if (!stats.heroFinish && !u.structure)
        bar(pointOf(u), u.z ?? elev(u.i), 1.16 * modelScale(stats), u.hp / u.max,
          g.maul ? (u.side === g.maulBoard.side ? mint : '#ff785f') : stats.color)
    }
    for (const u of g.allies)
      bar(pointOf(u), u.z ?? elev(u.i), u.structure ? 1.9 : 0.68, u.hp / u.max, '#57ffdf')
    const roster = g.run?.roster
    for (const plate of heroPlates(g.units.filter(u => targetableUnit(g, u)), g.party, z, g, view)) {
      const { a, b, u, stats, max, color } = plate
      const self = u === hro
      const controlled = Number.isInteger(u.player)
      const healthColor = controlled ? (self ? SELF_GREEN : '#69ffe0') : color
      const accent = controlled ? (self ? '#ffda83' : pingColor(u.player)) : mix('#b58d50', color, 0.35)
      const fill = controlled ? mix(accent, '#fff8e8', 0.55) : '#fff5dc'
      if (u.type === 'ranger' && controlled) {
        const name = self ? t('common.you') : controllerName(roster, u.player)
        const font = `bold ${self ? 11 : 10}px ${SANS}`
        const barH = self ? 5 : 4
        const textY = -(barH + 2 + (self ? 6 : 5.5))
        c.save()
        c.translate(a, b)
        c.scale(1 / z, 1 / z)
        c.font = font
        const width = Math.max(22, Math.ceil(c.measureText(name).width) + 2)
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.lineJoin = 'round'
        c.lineWidth = self ? 3.5 : 3
        c.strokeStyle = 'rgba(6, 12, 16, 0.92)'
        c.strokeText(name, 0, textY)
        c.fillStyle = fill
        c.fillText(name, 0, textY)
        healthBar(c, -width / 2, -barH, width, barH, u.hp / max, healthColor, { segments: 5 })
        c.restore()
        continue
      }
      let title = ''
      let meta = ''
      if (u.structure) {
        title = u.structure === 'Tower' ? t('content.structure.tower.name') : t('content.structure.nexus.name')
        if (u.locked) meta = t('art.locked')
      } else if (controlled) {
        title = u.maulOpponent ? '▲ Gegner' : self ? t('common.you') : controllerName(roster, u.player)
        const detail = []
        if (!isBuilderType(u.type) && Number.isInteger(u.level)) detail.push(t('common.lvCompact', { level: u.level }))
        if (u.type === 'champion' && u.state === 'recall') detail.push(t('art.recalling'))
        else if (u.type === 'champion' && u.state === 'retreat') detail.push(t('art.lowHp'))
        meta = detail.join(' · ')
      } else if (u.type === 'champion') {
        title = u.state === 'recall' ? t('art.recalling') : u.state === 'retreat' ? t('art.lowHp') : ''
      }
      c.save()
      c.translate(a, b)
      c.scale(1 / z, 1 / z)
      const showHealthBar = !isBuilderType(u.type) || (u.hp > 0 && u.hp < max)
      const barH = showHealthBar ? (self ? 6 : 5) : 0
      if (!title) {
        if (!u.arenaBoss && showHealthBar) {
          const width = 56
          healthBar(c, -width / 2, -barH, width, barH, u.hp / max, healthColor, { segments: 5 })
        }
        c.restore()
        continue
      }
      const suffix = meta ? ' · ' + meta : ''
      const titleFont = `bold ${self ? 15 : 12}px ${SERIF}`
      const metaFont = `bold ${self ? 10 : 9}px ${SANS}`
      c.font = titleFont
      const titleW = c.measureText(title).width
      c.font = metaFont
      const metaW = suffix ? c.measureText(suffix).width : 0
      const width = Math.max(self ? 48 : 38, Math.ceil(titleW + metaW) + 2)
      const textX = -Math.ceil(titleW + metaW) / 2
      const textY = -(barH + 2 + (self ? 7.5 : 6))
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      c.lineJoin = 'round'
      c.strokeStyle = 'rgba(6, 12, 16, 0.92)'
      c.lineWidth = self ? 3.5 : 3
      c.font = titleFont
      c.strokeText(title, textX, textY)
      c.fillStyle = fill
      c.fillText(title, textX, textY)
      if (suffix) {
        c.font = metaFont
        c.lineWidth = self ? 3 : 2.5
        c.strokeText(suffix, textX + titleW, textY + 0.5)
        c.fillStyle = self ? '#ffe49b' : '#efdcae'
        c.fillText(suffix, textX + titleW, textY + 0.5)
      }
      if (showHealthBar) healthBar(c, -width / 2, -barH, width, barH, u.hp / max, healthColor, { segments: 5 })
      c.restore()
    }
  })
}
