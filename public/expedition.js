import { rules } from './config.js'
import { areaAt, globalTile, sectorMap, W } from './world.js'

// Old journeys have no discovery counter and retain their original cycle and roster.
export const chapter = g => g.discovered == null ? 0 : g.gates ? 11 : Math.min(g.frontier, g.routeVersion ? 10 : 5)
export const pending = g => g.discovered != null && g.discovered < Math.min(g.frontier, 4)
export const heroesAvailable = g => g.discovered == null || g.discovered >= 4
export function towerLimit(g) {
  if (!heroesAvailable(g)) return rules.journal[g.discovered - 1]?.towers ?? 0
  return g.light || g.mode !== 'journey' ? rules.towers.length : Math.min(3, rules.towers.length)
}
export const levelLimit = g => heroesAvailable(g) ? Infinity : rules.journal[g.discovered - 1]?.levels ?? 0
export const areaName = g => g.light ? rules.journal[g.depth - 1].title : g.discovered != null && g.frontier <= 4 ? rules.journal[g.frontier - 1].title : null

// Reuse a wooded tile next to a clearing so ruins never obstruct a path or a building site.
export function ruinSite(g, depth) {
  if (g.discovered == null || depth > 3) return
  const { tree } = sectorMap(g.seed, areaAt(depth, g), depth, g.savedLanes?.[depth])
  let best, distance = Infinity
  for (let i = 0; i < tree.length; i++) {
    if (!tree[i] || (tree[i - 1] && tree[i + 1] && tree[i - W] && tree[i + W])) continue
    const d = Math.abs(i % W - 21) + Math.abs(Math.floor(i / W) - 8)
    if (d < distance) { best = i; distance = d }
  }
  return best
}
export const ruinTile = (g, depth) => globalTile(g, ruinSite(g, depth), depth)
