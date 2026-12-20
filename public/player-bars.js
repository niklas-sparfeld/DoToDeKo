import { healthBar, outlineText, SANS } from './labels.js'

// Draw projected Rifleman health bars in viewport CSS pixels. The scene
// returns bars sorted far to near, so nearer players stay legible on top.
export function drawPlayerBars(canvas, bars, width, height) {
  if (!canvas) return
  const w = Math.max(1, Math.round(width || 1)), h = Math.max(1, Math.round(height || 1))
  if (canvas.width !== w) canvas.width = w
  if (canvas.height !== h) canvas.height = h
  const c = canvas.getContext('2d')
  if (!c) return
  c.clearRect(0, 0, w, h)
  if (!Array.isArray(bars) || !bars.length) return
  const barW = 54, barH = 7
  c.save()
  for (const bar of bars) {
    const x = Math.round(bar.x), y = Math.round(bar.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < -barW || x > w + barW || y < -24 || y > h + 24) continue
    c.save()
    c.translate(x, y)
    const hp = Math.max(0, Math.ceil(bar.hp ?? 0))
    outlineText(c, String(hp), 0, -(barH + 8), `bold 10px ${SANS}`, '#fff4d6', { stroke: 3 })
    healthBar(c, -barW / 2, -barH, barW, barH, bar.max > 0 ? hp / bar.max : 0, bar.color, { segments: 5 })
    c.restore()
  }
  c.restore()
}

export function playerBarColor(team, viewerTeam) {
  return (team ?? 0) === (viewerTeam ?? 0) ? '#51f8d6' : '#ff8475'
}
