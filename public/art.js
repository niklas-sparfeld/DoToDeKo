import { drawLanterns } from './fog.js'
import {
  fieldCell, modelScale, elevationAt, sectorEnd, x, y, position,
} from './world.js'
import { rules, enemy, skill, range, itemTint, heroStats } from './config.js'
import { isHidden } from './explore.js'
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
const worldCanvas = document.querySelector('#world')
export const render = battlefield(worldCanvas)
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
export function draw(canvas, g, hover, tool, next, view, showGrid, type, selected, inspectedId, cursor, selection = null, marquee = null, localOrder = null, blueprint = null) {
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
  if (mix > 0) worldMapDetails(canvas, g, view, mix)
  drawLanterns(c, g, view)
  const markerAlpha = view.mapMarkerAlpha()
  if (markerAlpha > 0) worldOverlay(canvas, g, view, { alpha: markerAlpha })
  const { w, h, z } = view
  c.imageSmoothingEnabled = false
  c.setTransform(z, 0, 0, z, w / 2 - view.a * z, h / 2 - view.b * z)
  overlay(g, view, z, g.hero, hover, tool, next, type, selected, inspectedId, cursor, view.tacticalLabelAlpha(), selection, localOrder, blueprint)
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
function drawCopyBox(g, view, box) {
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
  c.strokeStyle = mint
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
  c.strokeStyle = mint
  c.lineWidth = 1
  c.stroke()
  c.fillStyle = '#ebfff9'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(label, x + width / 2, y + 12)
  c.restore()
}

function overlay(g, view, z, hro, hover, tool, next, type, selected, inspectedId, cursor, labelAlpha = 1, selection = null, localOrder = null, blueprint = null) {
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
      const blocked = build && order.planned && ghostBlocked(g, order)
      const foe = order.kind === 'attack' && g.units.find(u => u.id === order.id)
      if (order.kind === 'attack' && !foe) return
      const point = foe ? pointOf(foe) : [order.a, order.b]
      const [px, py] = build ? surfaceCenter(order.i, g)
        : project(...point, elev(foe ? foe.i : order.i))
      if (build) highlight(order.i, blocked ? '#ff554855' : '#ffd46b66')
      else if (order.kind === 'drop') highlight(order.i, '#ffda8344')
      c.beginPath()
      c.arc(px, py, 7.5, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fillStyle = build ? (blocked ? '#ff6b5c' : gold)
        : foe ? '#ff857d' : order.kind === 'cast' ? '#d9acff' : order.kind === 'drop' ? gold : mint
      c.fill()
      c.strokeStyle = 'rgba(255, 255, 255, 0.28)'
      c.lineWidth = 1
      c.stroke()
      c.fillStyle = ink
      c.fillText(index + 1, px, py + 0.5)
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
          !(g.next[hover] >= 0) && playerRoute(g, g.towers, sectorEnd(g))[hover] < 0 ? '#ff604c77' : '#a3ffdd77',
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
  if (blueprint?.cells?.length) {
    const colors = {
      same: ['#69ffe033', '#69ffe0', '='],
      new: ['#ffd46b44', '#ffd46b', '+'],
      waiting: ['#7fe9ff33', '#7fe9ff', '~'],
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
    const hovered = playingHero && tool === 'move' && cursor &&
      pickEnemy(g.units, cursor, z, g.party, g, view)
    for (const u of g.units) {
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
  const tile = selected.length === 1 ? selected[0].i : hover
  const towerHere = !playingHero && tile != null && g.towers.find((t) => t.i === tile)
  const oldTower = !!towerHere && isAct1(g) && act1OldTower(g, towerHere)
  if (towerHere || (hover != null && tool === 'build')) {
    const valid = towerHere || next !== g.next
    if (valid && !oldTower) {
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
    for (const pile of g.groundItems ?? []) {
      const entry = rules.loadouts.items[pile.item]
      const i = fieldCell(pile.a, pile.b, tw)
      if (!entry || i == null || isHidden(g, i)) continue
      const color = itemTint(entry)
      const [px, py] = project(pile.a, pile.b, elev(i) + 1.05)
      c.save()
      c.translate(px, py)
      c.scale(1 / z, 1 / z)
      c.font = 'bold 11px system-ui'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.lineWidth = 3.5
      c.strokeStyle = 'rgba(10, 17, 21, 0.9)'
      c.strokeText(entry.name, 0, -8)
      c.fillStyle = color
      c.fillText(entry.name, 0, -8)
      c.restore()
    }
    for (const t of g.towers) {
      if (t.building) bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, 1 - t.building / buildTime(g), gold, { low: false })
      else if (Number.isFinite(t.hp) && Number.isFinite(t.max) && t.hp < t.max)
        bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, t.hp / t.max, '#ffb36b')
    }
    for (const u of g.units) {
      const stats = enemy(u)
      if (!stats.heroFinish && !u.structure)
        bar(pointOf(u), u.z ?? elev(u.i), 1.16 * modelScale(stats), u.hp / u.max, stats.color)
    }
    for (const u of g.allies)
      bar(pointOf(u), u.z ?? elev(u.i), u.structure ? 1.9 : 0.68, u.hp / u.max, '#57ffdf')
    const roster = g.run?.roster
    for (const plate of heroPlates(g.units, g.party, z, g, view)) {
      const { a, b, u, stats, max, color } = plate
      const self = u === hro
      const controlled = Number.isInteger(u.player)
      const healthColor = controlled ? (self ? SELF_GREEN : '#69ffe0') : color
      const accent = controlled ? (self ? '#ffda83' : pingColor(u.player)) : mix('#b58d50', color, 0.35)
      const fill = controlled ? mix(accent, '#fff8e8', 0.55) : '#fff5dc'
      if (u.type === 'ranger' && controlled) {
        const name = self ? 'You' : controllerName(roster, u.player)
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
        title = stats.name
        if (u.locked) meta = 'Locked'
      } else if (controlled) {
        title = self ? 'You' : controllerName(roster, u.player)
        const detail = []
        if (!isBuilderType(u.type) && Number.isInteger(u.level)) detail.push('Lv ' + u.level)
        if (u.type === 'champion' && u.state === 'recall') detail.push('Recalling')
        else if (u.type === 'champion' && u.state === 'retreat') detail.push('Low HP')
        meta = detail.join(' · ')
      } else if (u.type === 'champion') {
        title = u.state === 'recall' ? 'Recalling' : u.state === 'retreat' ? 'Low HP' : ''
      }
      c.save()
      c.translate(a, b)
      c.scale(1 / z, 1 / z)
      const barH = self ? 6 : 5
      if (!title) {
        const width = 56
        healthBar(c, -width / 2, -barH, width, barH, u.hp / max, healthColor, { segments: 5 })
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
      healthBar(c, -width / 2, -barH, width, barH, u.hp / max, healthColor, { segments: 5 })
      c.restore()
    }
  })
}
