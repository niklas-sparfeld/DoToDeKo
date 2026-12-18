import { H, W, FIELD_H, WOODS, fieldMargin, forestMargin, sectorMap, regionX, hashSeed, x, y } from './world.js'
import { isExplored } from './explore.js'
import { overviewTransform } from './camera.js'

// Both zoom levels omit unseen terrain entirely. Layer soft, overlapping
// wisps over the empty space, anchored to the map as the camera turns.
let layer, lastKey
const wisps = []
function wisp(index) {
  if (wisps[index]) return wisps[index]
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')
  const color = ['#466679', '#507888', '#88a6af', '#71899e'][index]
  const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, color + '93')
  gradient.addColorStop(0.45, color + '60')
  gradient.addColorStop(1, color + '00')
  c.fillStyle = gradient
  c.fillRect(0, 0, 128, 128)
  wisps[index] = canvas
  return canvas
}

export function drawFog(ctx, g, view) {
  if (!fieldMargin(g)) return
  const t = overviewTransform(view)
  const key = [t.key, g.mode, g.area, g.seed, g.width, g.depth, g.firstCamp, g.discovered,
    g.routeVersion, g.blocks, JSON.stringify(g.exploration?.explored)].join('|')
  if (lastKey !== key) {
    layer ??= document.createElement('canvas')
    if (layer.width !== view.w || layer.height !== view.h) {
      layer.width = view.w
      layer.height = view.h
    }
    const c = layer.getContext('2d')
    c.clearRect(0, 0, view.w, view.h)
    const journey = g.mode === 'journey'
    for (let depth = journey ? 1 : g.depth; depth <= (journey ? g.frontier : g.depth); depth++) {
      if (!forestMargin(g, depth)) continue
      const offset = journey ? regionX(depth, g.frontier, g) : 0
      for (let i = W * H; i < W * FIELD_H; i++) {
        if (isExplored(g, depth, i)) continue
        const h = hashSeed(g.seed, depth, i)
        const u = x(i), v = y(i)
        const [a, b] = t.at(offset + u + (h % 101 - 50) / 140, v + ((h >>> 8) % 101 - 50) / 140)
        const basis = t.basis()
        const size = Math.hypot(basis.duX, basis.dvX)
        const rx = size * (1.45 + ((h >>> 16) % 100) / 95)
        const ry = rx * Math.max(0.42, Math.sin(view.tilt))
        if (a + rx < 0 || a - rx > view.w || b + ry < 0 || b - ry > view.h) continue
        const distance = v < 0 ? -v : v - H + 1
        const drift = Math.sin(u * 0.56 + v * 0.22) + Math.cos(u * 0.28 - v * 0.4)
        const fade = Math.max(0.06, (WOODS + drift - distance) / 7)
        c.globalAlpha = Math.min(0.85, (u + 1) / 4, (W - u) / 4, fade)
        c.drawImage(wisp(h >>> 30), a - rx, b - ry, rx * 2, ry * 2)
      }
      // Make the lanterns legible even when the camera faces into the mist.
      c.globalAlpha = 1
      const map = sectorMap(g.seed, 'forest', depth, undefined, g.routeVersion)
      for (const { entrance } of map.explore.sites) {
        const [px, py] = view.project(offset + x(entrance) - 11 / 32, y(entrance), 35 / 32)
        const a = (px - view.a) * view.z + view.w / 2
        const b = (py - view.b) * view.z + view.h / 2
        const radius = Math.max(6, t.tile * 0.9)
        const glow = c.createRadialGradient(a, b, 0, a, b, radius)
        glow.addColorStop(0, '#fffacb')
        glow.addColorStop(0.18, '#ffd44ca0')
        glow.addColorStop(1, '#ff962400')
        c.fillStyle = glow
        c.fillRect(a - radius, b - radius, 2 * radius, 2 * radius)
      }
    }
    lastKey = key
  }
  ctx.drawImage(layer, 0, 0)
}
