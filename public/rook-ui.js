// Overlay drawing and HUD descriptions for the Rook arena.
import { isRookArena, rookBoss, rookPhaseLabel, rookBriefing } from './rook.js'

const clamp01 = n => Math.max(0, Math.min(1, n))

export function rookHudState(g) {
  if (!isRookArena(g) || !g.rook || g.gates || g.rook.defeated) return null
  const boss = rookBoss(g)
  if (!boss) return null
  const max = Math.max(1, boss.max || 1)
  const hp = Math.max(0, Math.min(max, boss.hp ?? 0))
  const phase = Math.max(0, Math.min(2, g.rook.phase ?? 0))
  return {
    hp, max, ratio: hp / max, phase,
    phaseLabel: rookPhaseLabel(phase),
    briefing: rookBriefing(g),
    active: g.phase === 'play',
  }
}

// Draw telegraphs in the overhead overlay. They live on the 2D canvas above
// the 3D crowd so every floor warning stays readable through units.
export function drawRookFloor(c, g, view, z, point, label) {
  if (!isRookArena(g) || !g.rook) return
  const rook = g.rook
  const tick = g.tick
  const fillCircle = (center, radius, color, height = 0.055) => {
    c.beginPath()
    for (let i = 0; i < 64; i++) {
      const angle = i * Math.PI / 32
      const pt = view.project(center.a + radius * Math.cos(angle), center.b + radius * Math.sin(angle), height)
      if (i === 0) c.moveTo(pt[0], pt[1])
      else c.lineTo(pt[0], pt[1])
    }
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  const strokeCircle = (center, radius, color, width = 1.6) => {
    c.beginPath()
    for (let i = 0; i <= 64; i++) {
      const angle = i * Math.PI / 32
      const pt = view.project(center.a + radius * Math.cos(angle), center.b + radius * Math.sin(angle), 0.065)
      if (i === 0) c.moveTo(pt[0], pt[1])
      else c.lineTo(pt[0], pt[1])
    }
    c.closePath()
    c.strokeStyle = color
    c.lineWidth = width / z
    c.stroke()
  }
  const floorLine = (from, da, db, length, width, color, outline = '#1a0b0dcc') => {
    const to = { a: from.a + da * length, b: from.b + db * length }
    const p0 = point(from.a, from.b, 0.055), p1 = point(to.a, to.b, 0.055)
    c.save()
    c.lineCap = 'round'
    c.beginPath()
    c.moveTo(p0[0], p0[1])
    c.lineTo(p1[0], p1[1])
    c.lineWidth = Math.max(0.18, width * 2 + 0.2)
    c.strokeStyle = outline
    c.stroke()
    c.lineWidth = Math.max(0.12, width * 2)
    c.strokeStyle = color
    c.stroke()
    c.restore()
    // Arrowhead broadens the warning into a readable direction.
    const side = { a: -db, b: da }
    const head = 0.85
    const base = { a: to.a - da * head, b: to.b - db * head }
    const pts = [
      view.project(to.a, to.b, 0.065),
      view.project(base.a + side.a * (width * 1.7 + 0.25), base.b + side.b * (width * 1.7 + 0.25), 0.065),
      view.project(base.a - side.a * (width * 1.7 + 0.25), base.b - side.b * (width * 1.7 + 0.25), 0.065),
    ]
    c.beginPath()
    c.moveTo(...pts[0])
    c.lineTo(...pts[1])
    c.lineTo(...pts[2])
    c.closePath()
    c.fillStyle = color
    c.fill()
  }
  const pulseCircle = (center, radius, arrival, startedAt, total, color, number = null) => {
    const span = Math.max(1, total)
    const progress = clamp01((tick - startedAt) / span)
    fillCircle(center, radius, color + '18')
    const r = Math.max(0.08, radius * progress)
    fillCircle(center, r, color + '44')
    strokeCircle(center, radius, color + 'dd', 1.7)
    strokeCircle(center, r, color, 1.4)
    if (number != null) {
      const [px, py] = view.project(center.a, center.b, 0.08)
      c.save()
      c.translate(px, py)
      c.scale(1 / z, 1 / z)
      c.font = 'bold 12px system-ui'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.lineWidth = 3
      c.strokeStyle = '#180b0d'
      c.strokeText(String(number), 0, 0)
      c.fillStyle = '#fff3d6'
      c.fillText(String(number), 0, 0)
      c.restore()
    }
  }
  const act = rook.act
  if (act && g.phase === 'play') {
    if (act.kind === 'cleave' || act.kind === 'fan') {
      const span = Math.max(1, act.releaseAt - act.startedAt)
      const progress = clamp01((tick - act.startedAt) / span)
      const color = act.released ? '#fff2cf' : progress > 0.75 ? '#ffcb77' : '#ff7c63'
      for (const line of act.lines ?? [])
        floorLine(line.from, line.da, line.db, line.range, line.width, color)
    } else if (act.kind === 'slam') {
      pulseCircle(act.point, act.radius, act.pulses[0], act.startedAt,
        act.pulses[0] - act.startedAt, '#ff5548')
    } else if (act.kind === 'doubleSlam') {
      const gap = Math.max(1, act.pulses[1] - act.pulses[0])
      const start = act.pulses[0] - (act.lockTicks ?? gap)
      // Both pulses are drawn from the start. The inner ring shows pulse two.
      pulseCircle(act.point, act.radius, act.pulses[0], start, act.pulses[0] - start, '#ff5548', 1)
      pulseCircle(act.point, act.radius * 0.78, act.pulses[1], start, act.pulses[1] - start, '#ff9c4a', 2)
    } else if (act.kind === 'charge') {
      const pathColor = tick < act.releaseAt ? '#ffbf66' : '#fff0c4'
      floorLine(act.from, act.da, act.db, act.distance, act.pathWidth / 2 + 0.12, pathColor)
      if (act.landingSlam) {
        const start = act.startedAt
        pulseCircle({ a: act.to.a, b: act.to.b }, act.landingSlam.radius,
          act.landingSlam.at, start, act.landingSlam.at - start, '#ff5548')
      }
    }
  }
  for (const bolt of rook.bolts ?? []) {
    const a = bolt.a + bolt.da * bolt.travelled
    const b = bolt.b + bolt.db * bolt.travelled
    const [px, py] = view.project(a, b, 0.06)
    c.beginPath()
    c.arc(px, py, Math.max(3, 0.28 * z), 0, Math.PI * 2)
    c.fillStyle = '#ffefc2'
    c.fill()
    c.beginPath()
    c.arc(px, py, Math.max(6, 0.5 * z), 0, Math.PI * 2)
    c.strokeStyle = '#ff6b5a'
    c.lineWidth = 2 / z
    c.stroke()
  }
}
