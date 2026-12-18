import { drawLanterns } from './fog.js'
import {
  fieldCell, modelScale, elevationAt, sectorEnd, x, y, position,
} from './world.js'
import { rules, enemy, skill, range } from './config.js'
import { playerRoute } from './pathing.js'
import { aim, ghostBlocked } from './actions.js'
import { buildTime } from './state.js'
import { half, pixels, project, pickEnemy, heroPlates } from './camera.js'
import { drawLight } from './light-ui.js'
import { battlefield } from './scene.js'
import { worldMap, worldOverlay } from './mapart.js'
import { SERIF, SANS, SELF_GREEN, panel, healthBar, chip, chipSize, mix } from './labels.js'
import { controllerName } from './roster.js'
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
      if (u.type === 'ranger' && controlled) {
        const name = self ? 'You' : controllerName(roster, u.player)
        const options = self
          ? { font: `bold 12px ${SANS}`, height: 20, glow: accent, glowBlur: 14, weight: 2 }
          : { font: `bold 11px ${SANS}`, height: 18 }
        const { w, h } = chipSize(c, name, options)
        const width = Math.max(self ? 44 : 38, w)
        c.save()
        c.translate(a, b)
        c.scale(1 / z, 1 / z)
        chip(c, 0, -h / 2 - 9, name, accent, options)
        healthBar(c, -width / 2, self ? -7 : -6, width, self ? 6 : 5, u.hp / max, healthColor, { segments: 5 })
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
        if (u.type !== -1 && Number.isInteger(u.level)) detail.push('Lv ' + u.level)
        if (u.type === 'champion' && u.state === 'recall') detail.push('Recalling')
        else if (u.type === 'champion' && u.state === 'retreat') detail.push('Low HP')
        meta = detail.join(' · ')
      } else if (u.type === 'champion') {
        title = u.state === 'recall' ? 'Recalling' : u.state === 'retreat' ? 'Low HP' : ''
      }
      c.save()
      c.translate(a, b)
      c.scale(1 / z, 1 / z)
      if (!title) {
        const width = 90, height = 14
        panel(c, -width / 2, -height, width, height, 5, { accent })
        healthBar(c, -width / 2 + 4, -height + 4, width - 8, 6, u.hp / max, healthColor, { segments: 5 })
        c.restore()
        continue
      }
      const suffix = meta ? ' · ' + meta : ''
      const titleFont = `bold ${self ? 17 : 14}px ${SERIF}`
      const metaFont = `bold ${self ? 11 : 10}px ${SANS}`
      c.font = titleFont
      const titleW = c.measureText(title).width
      c.font = metaFont
      const metaW = suffix ? c.measureText(suffix).width : 0
      const width = Math.max(self ? 98 : 84, Math.ceil(titleW + metaW) + (self ? 28 : 22))
      const height = self ? 36 : 30
      panel(c, -width / 2, -height, width, height, 6, self
        ? { accent, glow: accent, glowBlur: 15, weight: 2 }
        : { accent })
      c.save()
      c.textAlign = 'left'
      c.textBaseline = 'middle'
      c.shadowColor = 'rgba(0, 0, 0, 0.75)'
      c.shadowBlur = 2
      c.shadowOffsetY = 1
      const textX = -Math.ceil(titleW + metaW) / 2
      c.font = titleFont
      c.fillStyle = self ? '#fff7d6' : '#fff0cd'
      c.fillText(title, textX, self ? -23 : -19)
      if (suffix) {
        c.font = metaFont
        c.fillStyle = self ? '#ffe49b' : '#e2c17e'
        c.fillText(suffix, textX + titleW, self ? -22 : -18)
      }
      c.restore()
      healthBar(c, -width / 2 + 6, self ? -11 : -10, width - 12, self ? 8 : 7, u.hp / max, healthColor, { segments: 5 })
      c.restore()
    }
  })
}
