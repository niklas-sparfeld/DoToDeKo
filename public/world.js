export const W = 31,
  H = 21,
  START = 10 * W,
  END = START + W - 1
// Each grove is a group of permanently blocked tiles. Keep the main lane clear.
const groves = [
  [2, 5, 2],
  [8, 3, 2],
  [5, 7, 1],
  [12, 6, 1],
  [17, 3, 3],
  [24, 5, 2],
  [28, 7, 1],
  [2, 15, 2],
  [8, 17, 3],
  [12, 14, 1],
  [17, 17, 2],
  [22, 14, 2],
  [28, 16, 2],
  [29, 2, 1],
]
export const rocks = Array.from({ length: W * H }, (_, i) => i).filter((i) =>
  groves.some(([a, b, r]) => Math.abs((i % W) - a) + Math.abs(Math.floor(i / W) - b) <= r),
)
export const x = (i, width = W) => i % width,
  y = (i, width = W) => Math.floor(i / width)
export function cell(a, b, width = W) {
  const col = Math.floor(a + 0.5), row = Math.floor(b + 0.5)
  return col < 0 || col >= width || row < 0 || row >= H ? null : row * width + col
}
export function position(u, width = W) {
  if (u.a != null) return [u.a, u.b]
  return [x(u.i, width) + (x(u.to, width) - x(u.i, width)) * u.p, y(u.i, width) + (y(u.to, width) - y(u.i, width)) * u.p]
}

// Unit dimensions in tiles. The model's shoulders span 19 of its 32 design voxels.
export const unitWidth = 1 / 3
export const unitHeight = unitWidth * 1.5
export const eyeHeight = unitHeight * 0.64
export const modelScale = (stats) => ((unitWidth * 32) / 19) * (stats.size ?? 1)

// Journey is one continuous map growing leftward from the first keep.
// Each new frontier opens on the enemy side (the left), shifting earlier sectors right.
export const regionX = (depth, frontier = 1) => (frontier - depth) * W
export const origin = () => 0
export const areas = ['forest', 'ruins', 'ravine']
export const areaAt = depth => areas[(depth - 1) % areas.length]
export function sectorOf(g, i) {
  const width = g.width ?? W
  const frontier = g.mode === 'journey' ? g.frontier : 1
  return frontier - Math.floor((i % width) / W)
}
export function localTile(g, i) {
  const width = g.width ?? W
  return Math.floor(i / width) * W + (i % width) % W
}
export function areaOf(g, i) {
  return g.mode === 'journey' ? areaAt(sectorOf(g, i)) : g.area
}
export function globalTile(g, local, depth = 1) {
  const width = g.width ?? W
  const frontier = g.mode === 'journey' ? g.frontier : 1
  return Math.floor(local / W) * width + (local % W) + regionX(depth, frontier)
}
export const sectorStart = (g, depth = g.frontier) =>
  10 * (g.width ?? W) + regionX(depth, g.mode === 'journey' ? g.frontier : 1)
export const sectorEnd = (g, depth = g.frontier) => sectorStart(g, depth) + W - 1

const tiles = Array.from({ length: W * H }, (_, i) => i)
const forest = tiles.filter(i => rocks.includes(i) || Math.abs(y(i) - 10) > 5 + Math.round(Math.sin(x(i))))
const ruins = tiles.filter(i => Math.abs(y(i) - 10) > 2)
const ravine = tiles.filter(i => Math.abs(y(i) - 10) > 4)
const treeSets = {
  forest: new Set(forest),
  ruins: new Set(ruins),
  ravine: new Set(ravine),
}
export const trees = area => area === 'ravine' ? ravine : area === 'ruins' ? ruins : area === 'forest' ? forest : rocks
export const isTree = (area, local) => (treeSets[area] ?? new Set(rocks)).has(local)

export const pads = [START + 13 - 2 * W, START + 22 + 2 * W]
export function buildable(area, i) {
  if (i === START || i === END || isTree(area, i)) return false
  if (area === 'ruins') return pads.includes(i)
  if (area === 'ravine') return Math.abs(y(i) - 10) >= 2
  return true
}
export function elevation(area, i, width = W) {
  if (area !== 'ravine') return 0
  return Math.min(2, Math.abs(y(i, width) - 10)) * 0.25
}
export function elevationAt(g, i) {
  return g.mode === 'journey'
    ? elevation(areaOf(g, i), localTile(g, i))
    : elevation(g.area, localTile(g, i))
}
