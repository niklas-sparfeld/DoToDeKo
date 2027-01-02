import { H, W, FIELD_H, WOODS, globalTile, forestMargin, sectorMap, regionX, x, y, areaAt, routeRevision } from './world.js'
import { isExplored, isVisible } from './explore.js'
import { half } from './camera.js'

// The same undulating edge for the decorative woods and the playable forest.
export function woodlandLight(u, v, distance) {
  const phase = (u + 0.5) * 2 * Math.PI / W
  const reach = 5 + Math.sin(phase * 2 + v * 0.67) + 0.65 * Math.cos(phase * 5 - v * 1.3)
  const t = Math.min(1, distance / reach)
  return (1 - t * t * (3 - 2 * t)) ** 2
}

// Store light at tile centres. Extend the lit area around surveyed ground
// with a short penumbra, leaving the rest exactly the background colour.
export function trailLight(g, depth) {
  const light = new Float32Array(FIELD_H * W)
  for (let v = -WOODS; v < H + WOODS; v++) {
    for (let u = 0; u < W; u++) {
      const distance = Math.max(0, -0.5 - v, v - H + 0.5)
      light[(v + WOODS) * W + u] = woodlandLight(u, v, distance * 1.55)
    }
  }
  for (let i = W * H; i < W * FIELD_H; i++) {
    const known = g.observedTerrain
      ? isVisible(g, g.mode === 'journey' ? globalTile(g, i, depth) : i)
      : isExplored(g, depth, i)
    if (!known) continue
    const a = x(i), b = y(i)
    for (let v = Math.max(-WOODS, b - 2); v <= Math.min(H + WOODS - 1, b + 2); v++)
      for (let u = Math.max(0, a - 2); u <= Math.min(W - 1, a + 2); u++) {
        const k = (v + WOODS) * W + u
        const t = Math.min(1, Math.hypot(u - a, v - b) / 1.7)
        light[k] = Math.max(light[k], (1 - t * t * (3 - 2 * t)) ** 2)
      }
  }
  // Sample continuously across trunks, ground and canopies.
  return (u, v) => {
    u = Math.max(0, Math.min(W - 1, u))
    v = Math.max(0, Math.min(FIELD_H - 1, v + WOODS))
    const col = Math.min(W - 2, Math.floor(u)), row = Math.min(FIELD_H - 2, Math.floor(v))
    const i = row * W + col, du = u - col, dv = v - row
    return (light[i] * (1 - du) + light[i + 1] * du) * (1 - dv) +
      (light[i + W] * (1 - du) + light[i + W + 1] * du) * dv
  }
}

export function drawLanterns(ctx, g, view) {
  const journey = g.mode === 'journey'
  for (let depth = journey ? 1 : g.depth; depth <= (journey ? g.frontier : g.depth); depth++) {
    if (!forestMargin(g, depth)) continue
    const offset = journey ? regionX(depth, g.frontier, g) : 0
    const area = journey ? areaAt(depth, g) : g.area
    const map = sectorMap(g.seed, area, depth, g.savedLanes?.[depth], routeRevision(g))
    if (!map.explore) continue
    for (const { entrance } of map.explore.sites) {
      if (g.observer && !isVisible(g, offset + x(entrance) + y(entrance) * g.width)) continue
      const [px, py] = view.project(offset + x(entrance) - 11 / 32, y(entrance), 35 / 32)
      const a = (px - view.a) * view.z + view.w / 2
      const b = (py - view.b) * view.z + view.h / 2
      const radius = Math.max(6, half * view.z * 0.9)
      const glow = ctx.createRadialGradient(a, b, 0, a, b, radius)
      glow.addColorStop(0, '#fffacb')
      glow.addColorStop(0.18, '#ffd44ca0')
      glow.addColorStop(1, '#ff962400')
      ctx.fillStyle = glow
      ctx.fillRect(a - radius, b - radius, 2 * radius, 2 * radius)
    }
  }
}
