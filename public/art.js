import { drawLanterns } from './fog.js'
import {
  fieldCell, modelScale, elevationAt, sectorEnd, x, y, position,
} from './world.js'
import { rules, enemy, skill, range, itemTint } from './config.js'
import { isHidden } from './explore.js'
import { playerRoute } from './pathing.js'
import { aim, ghostBlocked } from './actions.js'
import { buildTime } from './state.js'
import { half, pixels, project, pickEnemy, heroPlates } from './camera.js'
import { drawLight } from './light-ui.js'
import { battlefield } from './scene.js'
import { worldMap, worldOverlay } from './mapart.js'
import { SERIF, SANS, SELF_GREEN, healthBar, mix } from './labels.js'
import { characterLabel, controllerName } from './roster.js'
import { pingColor } from './ping.js'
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
  drawLanterns(c, g, view)
  const markerAlpha = view.mapMarkerAlpha()
  if (markerAlpha > 0) worldOverlay(canvas, g, view, { alpha: markerAlpha })
  const { w, h, z } = view
  c.imageSmoothingEnabled = false
  c.setTransform(z, 0, 0, z, w / 2 - view.a * z, h / 2 - view.b * z)
  overlay(g, view, z, g.hero, hover, tool, next, type, selected, cursor, view.tacticalLabelAlpha())
}

function overlay(g, view, z, hro, hover, tool, next, type, selected, cursor, labelAlpha = 1) {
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
  const playingHero = Number.isInteger(tool) || tool === 'move'
  if (hro.active && !hro.respawn && (hro.type === -1 || (playingHero && hro.orders.length))) {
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
      c.beginPath()
      c.arc(px, py, 7.5, 0, Math.PI * 2)
      c.fillStyle = '#0a1115'
      c.fill()
      c.beginPath()
      c.arc(px, py, 6, 0, Math.PI * 2)
      c.fillStyle = build ? (blocked ? '#ff6b5c' : gold) : foe ? '#ff857d' : order.kind === 'cast' ? '#d9acff' : mint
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
            const landing = fieldCell(location[0], location[1], tw)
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
          !(g.next[hover] >= 0) && playerRoute(g, g.towers, sectorEnd(g))[hover] < 0 ? '#ff604c77' : '#a3ffdd77',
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
    for (const pile of g.groundItems ?? []) {
      const entry = rules.loadouts.items[pile.item]
      const i = fieldCell(pile.a, pile.b, tw)
      if (!entry || i == null || isHidden(g, i)) continue
      const color = itemTint(entry)
      const [px, py] = project(pile.a, pile.b, elev(i))
      c.save()
      c.translate(px, py)
      c.scale(1 / z, 1 / z)
      c.beginPath()
      c.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2)
      c.fillStyle = color + '36'
      c.fill()
      c.strokeStyle = color + 'cc'
      c.lineWidth = 1.2
      c.stroke()
      c.beginPath()
      c.moveTo(0, -8)
      c.lineTo(7, 0)
      c.lineTo(0, 8)
      c.lineTo(-7, 0)
      c.closePath()
      c.fillStyle = color
      c.fill()
      c.strokeStyle = '#1c2934'
      c.lineWidth = 1.5
      c.stroke()
      c.beginPath()
      c.moveTo(0, -4)
      c.lineTo(3, 0)
      c.lineTo(0, 4)
      c.lineTo(-3, 0)
      c.closePath()
      c.fillStyle = '#fff8df'
      c.fill()
      c.font = 'bold 10px system-ui'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.lineWidth = 3
      c.strokeStyle = 'rgba(10, 17, 21, 0.85)'
      c.strokeText(entry.name, 0, -15)
      c.fillStyle = '#fff0cd'
      c.fillText(entry.name, 0, -15)
      c.restore()
    }
    for (const t of g.towers)
      if (t.building) bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, 1 - t.building / buildTime(g), gold, { low: false })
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
        const label = characterLabel(u, roster, self)
        const name = label.title + (label.controller ? ' · ' + label.controller : '')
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
        const detail = []
        if (u.type === -1 || rules.loadouts.heroes[u.type]) {
          const label = characterLabel(u, roster, self)
          title = label.title
          if (label.controller) detail.push(label.controller)
          if (label.level != null) detail.push('Lv ' + label.level)
        } else {
          title = self ? 'You' : controllerName(roster, u.player)
          if (Number.isInteger(u.level)) detail.push('Lv ' + u.level)
        }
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
