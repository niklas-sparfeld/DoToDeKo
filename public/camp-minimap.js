import { W, H } from './world.js'
import { cover, flags, flagOwner, contactMemory, deathMemory } from './camp-map.js'
import { pingColor, PING_TICKS } from './ping.js'

export const teamColors = ['#3ff2d4', '#ff6f60']

// Shared tactical minimap. It only reveals what the player's team knows:
// teammates, enemies spotted by any living teammate, last-known positions
// after losing sight and fresh death markers.
export function drawCampMinimap(canvas, g, c, team = 0, me = null) {
  if (!canvas || !c) return
  const ctx = canvas.getContext('2d')
  const span = 2 * W
  const s = canvas.width / span
  const X = a => (a + 0.5) * s
  const Y = b => (b + 0.5) * s
  const w = canvas.width, h = canvas.height
  const clampX = a => Math.max(0, Math.min(span, a))

  ctx.save()
  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = '#12251e'
  ctx.fillRect(0, 0, w, h)
  // Playable camp clearing.
  ctx.fillStyle = '#223629'
  ctx.fillRect(0, Y(2.2), w, Y(17.8) - Y(2.2))
  const edge = ctx.createLinearGradient(0, 0, 0, h)
  edge.addColorStop(0, '#0d1b17')
  edge.addColorStop(0.25, 'transparent')
  edge.addColorStop(0.8, 'transparent')
  edge.addColorStop(1, '#0d1b17')
  ctx.fillStyle = edge
  ctx.fillRect(0, 0, w, h)

  // Winding road through the camp.
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (let a = -1; a <= span; a += 0.5) {
    const b = 10 + 3 * Math.sin((a - 30.5) / 9)
    a === -1 ? ctx.moveTo(X(a), Y(b)) : ctx.lineTo(X(a), Y(b))
  }
  ctx.strokeStyle = '#6f583d'
  ctx.lineWidth = 1.75 * s
  ctx.stroke()
  ctx.strokeStyle = '#8a6d4a'
  ctx.lineWidth = 0.9 * s
  ctx.stroke()

  // Tents, palisades and crates.
  for (const o of cover) {
    if (o.a + o.w / 2 < -0.5 || o.a - o.w / 2 > span - 0.5) continue
    const bw = Math.max(1.5, o.w * s), bh = Math.max(1.5, o.d * s)
    ctx.fillStyle = o.kind === 'tent' ? '#b98c5c' : o.kind === 'wall' ? '#7f5135' : '#4e596b'
    ctx.fillRect(X(o.a) - bw / 2, Y(o.b) - bh / 2, bw, bh)
    if (o.kind === 'tent') {
      ctx.fillStyle = '#d6ab77'
      ctx.fillRect(X(o.a) - bw * 0.28, Y(o.b) - bh * 0.34, bw * 0.56, bh * 0.68)
    }
  }

  // Flags A, B and C with their current owners.
  for (const [i, flag] of flags.entries()) {
    const x = X(flag.a), y = Y(flag.b)
    const owner = flagOwner(c.flags?.[i] ?? { progress: 0 })
    const r = 0.95 * s
    ctx.beginPath()
    ctx.arc(x, y, r, 0, 2 * Math.PI)
    ctx.fillStyle = '#0d1a17'
    ctx.fill()
    if (owner !== null) {
      ctx.globalAlpha = 0.42
      ctx.fillStyle = teamColors[owner]
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.lineWidth = 1.8
    ctx.strokeStyle = owner === null ? '#d8c79e' : teamColors[owner]
    ctx.stroke()
    ctx.fillStyle = '#fff2cc'
    ctx.font = `bold ${s}px Georgia, serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(flag.id, x, y + 0.5)
  }

  // Crosses mark recently killed fighters, fading until the server forgets them.
  for (const d of c.deaths ?? []) {
    const age = Math.max(0, c.time - d.time)
    const alpha = Math.max(0, 1 - age / deathMemory)
    if (alpha <= 0) continue
    const x = X(clampX(d.a)), y = Y(Math.max(0, Math.min(H - 1, d.b)))
    const r = 0.58 * s
    ctx.save()
    ctx.globalAlpha = 0.25 + 0.75 * alpha
    ctx.lineCap = 'butt'
    for (const [color, space] of [['#0a1412', 1.6], [teamColors[d.team] ?? '#ffffff', 0]]) {
      ctx.strokeStyle = color
      ctx.lineWidth = 2.8 + space
      ctx.beginPath()
      ctx.moveTo(x - r, y - r)
      ctx.lineTo(x + r, y + r)
      ctx.moveTo(x + r, y - r)
      ctx.lineTo(x - r, y + r)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Enemy intel for this team: live dots when currently seen, ? at last-known spots.
  const enemyColor = teamColors[1 - team]
  for (const e of c.intel ?? []) {
    if (e.team !== team) continue
    const x = X(clampX(e.a)), y = Y(Math.max(0, Math.min(H - 1, e.b)))
    if (e.time === c.time) {
      ctx.save()
      ctx.shadowColor = enemyColor
      ctx.shadowBlur = 7
      ctx.beginPath()
      ctx.arc(x, y, 0.68 * s, 0, 2 * Math.PI)
      ctx.fillStyle = enemyColor
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.lineWidth = 1.4
      ctx.strokeStyle = '#ffe0d8'
      ctx.stroke()
      if (e.marked) {
        ctx.beginPath()
        ctx.arc(x, y, 1.02 * s, 0, 2 * Math.PI)
        ctx.lineWidth = 1.8
        ctx.strokeStyle = '#ffd166'
        ctx.stroke()
      }
      ctx.restore()
    } else {
      const age = Math.max(0, c.time - e.time)
      const fade = Math.max(0.35, 1 - (age / contactMemory) * 0.65)
      ctx.save()
      ctx.globalAlpha = fade
      ctx.font = `bold ${1.8 * s}px system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 3.2
      ctx.strokeStyle = '#1b1206'
      ctx.strokeText('?', x, y)
      ctx.fillStyle = '#ffc56b'
      ctx.fillText('?', x, y)
      ctx.restore()
    }
  }

  // Teammates are always visible.
  const fighters = [...(g.party ?? []), ...(c.bots ?? [])]
  for (const f of fighters) {
    if (!f.hp || f.team !== team || (me && f.player === me.player)) continue
    const x = X(clampX(f.a)), y = Y(Math.max(0, Math.min(H - 1, f.b)))
    ctx.beginPath()
    ctx.arc(x, y, 0.62 * s, 0, 2 * Math.PI)
    ctx.fillStyle = teamColors[team]
    ctx.fill()
    ctx.lineWidth = 1.4
    ctx.strokeStyle = '#081714'
    ctx.stroke()
  }
  if (me?.hp) {
    const x = X(clampX(me.a)), y = Y(Math.max(0, Math.min(H - 1, me.b)))
    const dx = Math.sin(me.yaw ?? 0), dy = -Math.cos(me.yaw ?? 0)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + dx * 1.25 * s, y + dy * 1.25 * s)
    ctx.strokeStyle = '#fff8e0'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x, y, 0.72 * s, 0, 2 * Math.PI)
    ctx.fillStyle = teamColors[team]
    ctx.fill()
    ctx.lineWidth = 1.8
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }
  const now = performance.now() / 1000
  for (const p of g.pings ?? []) {
    if (p.a < -0.5 || p.a > span - 0.5) continue
    const x = X(clampX(p.a)), y = Y(Math.max(0, Math.min(H - 1, p.b)))
    const color = pingColor(p.player)
    const life = Math.min(1, p.ttl / 12)
    const pop = Math.min(1, (PING_TICKS - p.ttl + 2) / 3)
    const pulse = 1 + 0.07 * Math.sin(now * 6.5 + p.player * 1.3)
    const scale = life * pop * pulse
    if (scale <= 0) continue
    const h = Math.max(13, 1.8 * s) * scale
    const w = h * 0.58
    const phase = (now * 0.9 + p.player * 0.17) % 1
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.globalAlpha = 0.65 * (1 - phase) * life
    ctx.strokeStyle = color
    ctx.lineWidth = 1.5
    const r = Math.max(2, h * 0.23) + phase * h * 0.45
    ctx.beginPath()
    ctx.ellipse(x, y, r, r / 2, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = life
    ctx.strokeStyle = '#102028'
    ctx.lineWidth = Math.max(2.6, h * 0.18)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x, y - h)
    ctx.stroke()
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(1, h * 0.09)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x, y - h)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x, y - h)
    ctx.lineTo(x + w, y - h + w * 0.34)
    ctx.lineTo(x, y - h + w * 0.68)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = '#102028'
    ctx.lineWidth = Math.max(1, h * 0.07)
    ctx.stroke()
    ctx.restore()
  }
  ctx.restore()
}
