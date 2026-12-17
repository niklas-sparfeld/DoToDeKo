import {
  cell, modelScale, treeAt, pads, elevationAt, areaOf, localTile, areaAt,
  regionX, globalTile, sectorStart, sectorEnd,
  W, H, x, y, START, END, position,
} from './world.js'
import { rules, enemy, skill, range } from './config.js'
import { playerRoute } from './pathing.js'
import { aim } from './actions.js'
import { buildTime } from './state.js'
import { half, pixels, width, height, center, project, pickEnemy, heroPlates, minimapTransform } from './camera.js'
import { battlefield } from './scene.js'
export const render = battlefield(document.querySelector('#world'))
let c
function box(a, b, w, h, color) {
  c.fillStyle = color
  c.fillRect(Math.round(a), Math.round(b), w, h)
}
function sprite(a, b, rows, p) {
  rows.forEach((row, j) =>
    [...row].forEach((v, i) => {
      if (p[v]) box(a + i, b + j, 1, 1, p[v])
    }),
  )
}
const ink = '#1c2934',
  gold = '#ffd46b',
  cream = '#fff0bb'
export function tower(a, b, red = false, level = 0) {
  sprite(
    a - 10,
    b - 19,
    [
      '..........d..........',
      '..........drrrrrrr...',
      '..........dhrrrrr....',
      '..........drrrrrrr...',
      '.........dgd.........',
      '........dhrrd........',
      '.......dhhrrsd.......',
      '......dhhrrrssd......',
      '.....dhhrrrrsssd.....',
      '....dhhrrrrrssssd....',
      '...dgggggggggggggd...',
      '...ddddddddddddddd...',
      '....dlmmdddddmsmd....',
      '....dlmmddgddmssd....',
      '....dlmmdddddmsmd....',
      '...dlllllllllmmsmd...',
      '...dmmsmmmsmmmsssd...',
      '....ddmmmmmmsssdd....',
      '.....dlmmmmmsssd.....',
      '.....dmmlmmmsssd.....',
      '.....dllmmmmmssd.....',
      '....dllmmdddmsssd....',
      '....dlmmddgddmssd....',
      '...dllmmddgddmsssd...',
      '...ddddddddddddddd...',
    ],
    {
      d: ink,
      l: '#fff0c1',
      m: '#cbb798',
      s: '#847477',
      r: red || '#3185a7',
      h: red ? '#fff1cb' : '#79e5dc',
      g: gold,
    },
  )
  if (red)
    for (let j = 0; j <= level; j++) {
      box(a - level * 2 + j * 4 - 2, b - 5, 5, 5, ink)
      box(a - level * 2 + j * 4 - 1, b - 4, 3, 3, gold)
    }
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
export function icon(canvas, color = '#ac4932') {
  c = canvas.getContext('2d')
  tower(13, 20, color)
}
const mint = '#69ffe0'
function ray(project, from, target, color, size) {
  c.beginPath()
  c.moveTo(...project(...from))
  c.lineTo(...project(...target))
  c.strokeStyle = color
  c.lineWidth = size
  c.stroke()
}
function path(next, g) {
  const line = new Path2D()
  const start = sectorStart(g), end = sectorEnd(g)
  const tx = i => x(i, g.width), ty = i => y(i, g.width)
  line.moveTo(...center(start, g.width))
  let at = start
  for (let n = 0; n < g.width * H && at !== end; n++) {
    const step = next[at]
    if (step == null || step < 0 || step === at) break
    at = step
    line.lineTo(...center(at, g.width))
  }
  return line
}

const land = document.createElement('canvas')
let landKey
function clear(canvas) {
  c = canvas.getContext('2d')
  c.resetTransform()
  c.clearRect(0, 0, canvas.width, canvas.height)
}
export function draw(canvas, g, hover, tool, next, view, showGrid, type, selected, cursor) {
  render(
    g,
    next,
    view,
    performance.now() / 1000,
    next !== g.next ? { i: hover, type, valid: true } : null,
    showGrid,
  )
  clear(canvas)
  const { w, h, z } = view
  c.imageSmoothingEnabled = false
  c.setTransform(z, 0, 0, z, w / 2 - view.a * z, h / 2 - view.b * z)
  overlay(g, view, z, g.hero, hover, tool, next, type, selected, cursor)
}

function overlay(g, view, z, hro, hover, tool, next, type, selected, cursor) {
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
      const foe = order.kind === 'attack' && g.units.find(u => u.id === order.id)
      if (order.kind === 'attack' && !foe) return
      const point = foe ? pointOf(foe) : [order.a, order.b]
      const [px, py] = build ? surfaceCenter(order.i, g)
        : project(...point, elev(foe ? foe.i : order.i))
      if (build) highlight(order.i, '#ffd46b66')
      c.beginPath()
      c.arc(px, py, 7, 0, Math.PI * 2)
      c.fillStyle = build ? gold : foe ? '#ff857d' : order.kind === 'cast' ? '#d9acff' : mint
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
  for (const t of g.towers) if (t.building) bar([tx(t.i), ty(t.i)], elev(t.i), 0.82, 1 - t.building / buildTime(g), gold)
  for (const t of g.towers) if (t.hp < 100) bar([tx(t.i), ty(t.i)], elev(t.i), 1.3, t.hp / 100, gold)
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
      ring([tx(tile), ty(tile)], range(towerHere || { type, level: 0, i: tile, localI: localTile(g, tile) }, g), '#ffec982e', elev(tile))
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
    const stats = enemy(u)
    if (u.structure === 'Tower') {
      ring(pointOf(u), rules.wave.lane.towerRange, '#ed435014')
      c.strokeStyle = '#ff756b99'
      c.lineWidth = 1
      c.stroke()
    }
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
}
export function minimap(canvas, g) {
  const t = minimapTransform(g, canvas.width, canvas.height)
  const key = [g.width, g.mode, g.area, g.frontier, g.seed].join('|')
  if (land.width !== canvas.width || land.height !== canvas.height || landKey !== key) {
    land.width = canvas.width
    land.height = canvas.height
    landKey = key
    const lc = land.getContext('2d')
    lc.clearRect(0, 0, land.width, land.height)
    const r = Math.max(1, half * t.scale)
    for (let i = 0; i < g.width * H; i++) {
      const [a, b] = t.point(x(i, g.width), y(i, g.width))
      const area = areaOf(g, i)
      const wooded = treeAt(g, i)
      lc.beginPath()
      lc.moveTo(a - r, b)
      lc.lineTo(a, b - r / 2)
      lc.lineTo(a + r, b)
      lc.lineTo(a, b + r / 2)
      lc.closePath()
      lc.fillStyle = wooded ? '#31533c' : area === 'ruins' ? '#697674' : area === 'ravine' && !elevationAt(g, i) ? '#82694f' : '#889451'
      lc.fill()
    }
  }
  c = canvas.getContext('2d')
  box(0, 0, canvas.width, canvas.height, '#143542')
  c.drawImage(land, 0, 0)
  const mapPoint = ([u, v]) => t.point(u, v)
  c.strokeStyle = cream
  c.lineWidth = Math.max(2, 7 * t.scale)
  c.beginPath()
  const start = sectorStart(g), end = sectorEnd(g)
  let at = start
  c.moveTo(...mapPoint([x(at, g.width), y(at, g.width)]))
  for (let n = 0; n < g.width * H && at !== end; n++) {
    const step = g.next[at]
    if (step == null || step < 0 || step === at) break
    at = step
    c.lineTo(...mapPoint([x(at, g.width), y(at, g.width)]))
  }
  c.stroke()
  const boxSize = Math.max(4, 20 * t.scale)
  for (const tower of g.towers) {
    const [a, b] = mapPoint([x(tower.i, g.width), y(tower.i, g.width)])
    box(a - boxSize / 2, b - boxSize / 2, boxSize, boxSize, rules.towers[tower.type].color)
  }
  for (const u of g.allies) {
    const [a, b] = mapPoint(pointOf(u))
    box(a - boxSize * 0.75, b - boxSize * 0.75, boxSize * 1.5, boxSize * 1.5, '#57ffdf')
  }
  for (const u of g.units) {
    if (u.structure) continue
    const [a, b] = mapPoint(pointOf(u))
    box(a - boxSize * 0.75, b - boxSize * 0.75, boxSize * 1.5, boxSize * 1.5, enemy(u).color)
  }
  for (const i of [sectorStart(g), sectorEnd(g)]) {
    const [a, b] = mapPoint([x(i, g.width), y(i, g.width)])
    c.beginPath()
    c.arc(a, b, Math.max(3, 25 * t.scale), 0, Math.PI * 2)
    c.fillStyle = i === sectorStart(g) ? '#bd53ff' : '#46bbff'
    c.fill()
    c.strokeStyle = 'white'
    c.stroke()
  }
  for (let depth = 1; depth <= (g.mode === 'journey' ? g.frontier : 1); depth++) {
    if ((g.mode === 'journey' ? areaAt(depth, g) : g.area) !== 'ruins') continue
    for (const local of pads) {
      const i = g.mode === 'journey' ? globalTile(g, local, depth) : local
      const [a, b] = mapPoint([x(i, g.width), y(i, g.width)])
      diamond(a, b, gold, Math.max(2, half * t.scale))
    }
  }
  if (g.camp) {
    for (const f of g.camp.bots) if (f.hp) {
      const [u, v] = mapPoint(pointOf(f))
      diamond(u, v, f.team ? '#ff5142' : mint, boxSize)
    }
    diamond(...mapPoint([15, 10]), cream, boxSize * 1.5)
  }
  for (const actor of g.party) if (actor.active && !actor.respawn) {
    const [u, v] = mapPoint(pointOf(actor))
    box(u - boxSize * 1.05, v - boxSize * 1.05, boxSize * 2.1, boxSize * 2.1, ink)
    box(u - boxSize * 0.8, v - boxSize * 0.8, boxSize * 1.6, boxSize * 1.6, actor === g.hero ? mint : gold)
  }
  for (const u of g.units) if (enemy(u).heroFinish) {
    const [a, b] = mapPoint(pointOf(u))
    diamond(a, b, ink, Math.max(4, 43 * t.scale))
    diamond(a, b, enemy(u).color, Math.max(3, 34 * t.scale))
  }
  function pointOf(u) {
    return position(u, g.width)
  }
}
