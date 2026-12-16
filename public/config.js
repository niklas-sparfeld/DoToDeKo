// The server sends a complete, validated catalog before the first snapshot of each round.
import { W } from './world.js'
export let rules, terrain
export function configure(config) {
  rules = config
  terrain = []
  for (const tile of config.terrain) for (const [x, y] of tile.tiles) terrain[x + y * W] = tile
}
export const waves = () => rules.wave.forest
export const currentWave = (g) => waves(g)[g.wave % waves(g).length]
export function waveSize(g) {
  const { pattern, repeats } = currentWave(g)
  return pattern.length * repeats
}
export const heroStats = (h) => h.type === -1 ? rules.loadouts.builder : rules.loadouts.heroes[h.type]
export const skill = (h, slot = 0) => rules.loadouts.skills[heroStats(h).skills[slot]]
export const item = (actor) => rules.loadouts.items[actor.item]
export const enemy = (u) => u.structure
  ? { name: u.structure, color: '#ff596c', size: 2.8, armor: 0, resist: 0, reward: 0 }
  : rules.wave.enemies[u.type ?? rules.wave.forest[0].pattern[0]]
export const structure = (t) => rules.towers[t.type].structure
export const deckHeight = 15 / 32
export const towerStats = (t) => rules.towers[t.type].levels[t.level]
export const range = (t) => towerStats(t).range + (terrain[t.localI ?? t.i]?.range ?? 0)
export const refund = (g, t) => Math.floor(t.spent * (g.phase === 'plan' ? 1 : rules.wave.refund))

if (typeof window === 'undefined') {
  const { readCatalog } = await import('../catalog.mjs')
  configure(readCatalog())
}
