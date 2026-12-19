import { PING_TICKS } from './ping.js'

export const ink = '#1c2934',
  gold = '#ffd46b',
  cream = '#fff0bb',
  mint = '#69ffe0'

export function diamond(c, a, b, color, r) {
  c.beginPath()
  c.moveTo(a - r, b)
  c.lineTo(a, b - r / 2)
  c.lineTo(a + r, b)
  c.lineTo(a, b + r / 2)
  c.closePath()
  c.fillStyle = color
  c.fill()
}

export function pingFlag(c, a, b, color, ping, unit, now) {
  const life = Math.min(1, ping.ttl / 12)
  const pop = Math.min(1, (PING_TICKS - ping.ttl + 2) / 3)
  const scale = life * pop * (1 + 0.07 * Math.sin(now * 6.5 + ping.player * 1.3))
  if (scale <= 0) return
  const h = Math.max(13, unit * 1.55) * scale
  const w = h * 0.58
  const pulse = (now * 0.9 + ping.player * 0.17) % 1
  const baseAlpha = c.globalAlpha
  c.save()
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.globalAlpha = baseAlpha * 0.65 * (1 - pulse) * life
  c.strokeStyle = color
  c.lineWidth = 1.5
  c.beginPath()
  c.ellipse(a, b, Math.max(2, h * 0.24) + pulse * h * 0.45, (Math.max(2, h * 0.24) + pulse * h * 0.45) / 2, 0, 0, Math.PI * 2)
  c.stroke()
  c.globalAlpha = baseAlpha * life
  c.strokeStyle = ink
  c.lineWidth = Math.max(2.5, h * 0.18)
  c.beginPath()
  c.moveTo(a, b)
  c.lineTo(a, b - h)
  c.stroke()
  c.strokeStyle = color
  c.lineWidth = Math.max(1, h * 0.09)
  c.beginPath()
  c.moveTo(a, b)
  c.lineTo(a, b - h)
  c.stroke()
  if (ping.kind === 'caution') {
    const cy = b - h - w * 0.02
    diamond(c, a, cy, ink, w * 0.72)
    diamond(c, a, cy, color, w * 0.5)
    c.fillStyle = ink
    c.fillRect(a - Math.max(0.7, w * 0.055), cy - w * 0.34, Math.max(1.3, w * 0.11), w * 0.38)
    c.beginPath()
    c.arc(a, cy + w * 0.18, Math.max(0.7, w * 0.07), 0, Math.PI * 2)
    c.fill()
  } else {
    c.beginPath()
    c.moveTo(a, b - h)
    c.lineTo(a + w, b - h + w * 0.34)
    c.lineTo(a, b - h + w * 0.68)
    c.closePath()
    c.fillStyle = color
    c.fill()
    c.strokeStyle = ink
    c.lineWidth = Math.max(1, h * 0.07)
    c.stroke()
  }
  c.restore()
}
