// Shared canvas drawing for labels and bars layered over the 3D world.
// Callers draw in screen-pixel space so the shapes stay crisp at every zoom.

export const SERIF = 'Georgia, serif'
export const SANS = 'system-ui, sans-serif'
export const SELF_GREEN = '#66e680'

const INK = '#0a1115'
const BRASS = '#b58d50'
const TRACK_EDGE = '#6d5c40'
const CHIP_FONT = `bold 12px ${SANS}`
const CHIP_HEIGHT = 22
const CHIP_LEFT = 6
const CHIP_STRIPE = 3
const CHIP_GAP = 5
const CHIP_RIGHT = 9

function parse(color) {
  if (Array.isArray(color)) return color
  const value = String(color).trim()
  if (value[0] === '#') {
    let hex = value.slice(1)
    if (hex.length === 3) hex = hex.split('').map(ch => ch + ch).join('')
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ]
    }
  }
  const match = value.match(/rgba?\(([^)]+)\)/)
  if (match) {
    const [r = 0, g = 0, b = 0] = match[1].split(',').map(Number)
    return [r, g, b]
  }
  return [255, 255, 255]
}

export function mix(a, b, amount) {
  const [ar, ag, ab] = parse(a)
  const [br, bg, bb] = parse(b)
  const t = Math.max(0, Math.min(1, amount))
  const r = Math.round(ar + (br - ar) * t)
  const g = Math.round(ag + (bg - ag) * t)
  const bl = Math.round(ab + (bb - ab) * t)
  return `rgb(${r}, ${g}, ${bl})`
}

export function fade(color, alpha) {
  const [r, g, b] = parse(color)
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`
}

export function rounded(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  c.beginPath()
  c.moveTo(x + rr, y)
  c.arcTo(x + w, y, x + w, y + h, rr)
  c.arcTo(x + w, y + h, x, y + h, rr)
  c.arcTo(x, y + h, x, y, rr)
  c.arcTo(x, y, x + w, y, rr)
  c.closePath()
}

// Slate panel with a dark outer edge, brass (or tinted) frame and soft shadow.
export function panel(c, x, y, w, h, r = 6, { accent = BRASS, glow = null, glowBlur = 8, weight = 1 } = {}) {
  const rr = Math.min(r, w / 2, h / 2)
  c.save()
  c.shadowColor = glow ? fade(glow, 0.5) : 'rgba(3, 8, 11, 0.55)'
  c.shadowBlur = glow ? glowBlur : 4
  c.shadowOffsetY = glow ? 0 : 2
  rounded(c, x, y, w, h, rr)
  const gradient = c.createLinearGradient(0, y, 0, y + h)
  gradient.addColorStop(0, '#3a4849')
  gradient.addColorStop(0.42, '#1b292f')
  gradient.addColorStop(1, '#0f181f')
  c.fillStyle = gradient
  c.fill()
  c.restore()

  c.save()
  rounded(c, x, y, w, h, rr)
  c.strokeStyle = INK
  c.lineWidth = 2
  c.stroke()
  rounded(c, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0.5, rr - 0.5))
  c.strokeStyle = accent
  c.lineWidth = weight
  c.stroke()
  if (w > 14 && h > 10) {
    c.beginPath()
    c.moveTo(x + rr + 1, y + 2)
    c.lineTo(x + w - rr - 1, y + 2)
    c.strokeStyle = 'rgba(255, 244, 214, 0.14)'
    c.lineWidth = 1
    c.stroke()
  }
  c.restore()
}

// Recessed health/progress track with a glossy gradient fill.
export function healthBar(c, x, y, w, h, ratio, color, { segments = 0, low = true } = {}) {
  const r = Math.min(3, h / 2)
  const value = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0))
  c.save()
  rounded(c, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0.5, r - 0.5))
  c.fillStyle = '#091217'
  c.fill()
  c.strokeStyle = TRACK_EDGE
  c.lineWidth = 1
  c.stroke()

  const ix = x + 1, iy = y + 1, iw = w - 2, ih = h - 2
  if (iw > 0 && ih > 0) {
    c.save()
    rounded(c, ix, iy, iw, ih, Math.max(0.5, r - 1))
    c.clip()
    if (value > 0) {
      const fw = Math.max(1, iw * value)
      const danger = low && value <= 0.28
      const gradient = c.createLinearGradient(0, iy, 0, iy + ih)
      gradient.addColorStop(0, danger ? '#ffb38a' : mix(color, '#ffffff', 0.42))
      gradient.addColorStop(0.5, danger ? '#e25d4c' : color)
      gradient.addColorStop(1, danger ? '#9c2f34' : mix(color, '#000000', 0.3))
      c.fillStyle = gradient
      c.fillRect(ix, iy, fw, ih)
      if (ih >= 4) {
        c.fillStyle = 'rgba(255, 255, 255, 0.25)'
        c.fillRect(ix, iy, fw, 1)
      }
    }
    if (segments > 1) {
      c.fillStyle = 'rgba(7, 13, 17, 0.55)'
      for (let n = 1; n < segments; n++)
        c.fillRect(Math.round(ix + iw * n / segments), iy, 1, ih)
    }
    c.restore()
  }
  c.restore()
}

const chipDefaults = { font: CHIP_FONT, height: CHIP_HEIGHT }

export function chipSize(c, text, options = {}) {
  const { font } = { ...chipDefaults, ...options }
  c.save()
  c.font = font
  const width = c.measureText(text).width
  c.restore()
  return {
    w: Math.max(30, Math.ceil(width) + CHIP_LEFT + CHIP_STRIPE + CHIP_GAP + CHIP_RIGHT),
    h: options.height ?? CHIP_HEIGHT,
  }
}

// Compact label chip with a semantic accent stripe, tinted text and soft shadow.
export function chip(c, cx, cy, text, color = '#ffd46b', options = {}) {
  const { font } = { ...chipDefaults, ...options }
  const { w, h } = chipSize(c, text, options)
  const x = Math.round(cx - w / 2)
  const y = Math.round(cy - h / 2)
  panel(c, x, y, w, h, 5, {
    accent: mix(BRASS, color, 0.35),
    glow: options.glow ?? null,
    glowBlur: options.glowBlur,
    weight: options.weight,
  })

  const stripeH = Math.max(4, h - 10)
  c.save()
  rounded(c, x + CHIP_LEFT, y + (h - stripeH) / 2, CHIP_STRIPE, stripeH, 1.5)
  c.fillStyle = color
  c.fill()
  c.restore()

  c.save()
  c.font = font
  c.textAlign = 'left'
  c.textBaseline = 'middle'
  c.shadowColor = 'rgba(0, 0, 0, 0.75)'
  c.shadowBlur = 2
  c.shadowOffsetY = 1
  c.fillStyle = mix(color, '#fff8e8', 0.42)
  c.fillText(text, x + CHIP_LEFT + CHIP_STRIPE + CHIP_GAP, y + h / 2 + 0.5)
  c.restore()
  return { x, y, w, h }
}

// Boxless label text with a dark rounded outline so it stays legible over the map.
export function outlineText(c, text, x, y, font, fill, { stroke = 3, align = 'center' } = {}) {
  c.save()
  c.font = font
  c.textAlign = align
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = stroke
  c.strokeStyle = 'rgba(6, 12, 16, 0.92)'
  c.strokeText(text, x, y)
  c.fillStyle = fill
  c.fillText(text, x, y)
  c.restore()
}
