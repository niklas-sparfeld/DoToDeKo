import { rules } from './config.js'
import { areaAt, globalTile, sectorMap, W } from './world.js'

export const RANGER = 'ranger'
export const BUILDER = -1
export const isHeroChoice = (type) => Number.isInteger(type) && type >= 0

// Old journeys have no discovery counter and retain their original cycle and roster.
export const chapter = g => g.discovered == null ? 0 : g.gates ? 11 : Math.min(g.frontier, g.routeVersion ? 10 : 5)
export const pending = g => g.discovered != null && g.discovered < Math.min(g.frontier, 4)

const heroTypes = () => rules.loadouts.heroes.map((_, index) => index)
function expandCharacters(tokens) {
  const choices = []
  for (const token of tokens ?? []) {
    if (token === 'builder') choices.push(BUILDER)
    else if (token === 'ranger') choices.push(RANGER)
    else if (token === 'heroes') choices.push(...heroTypes())
  }
  return choices
}

// Standalone modes practise the matching journal world.
const practiceEntry = { ravine: 0, forest: 1, ruins: 3, camp: 4 }
function worldEntry(g) {
  if (g.mode === 'journey') {
    if (g.gates) return rules.journal.length - 1
    const frontier = Number.isInteger(g.frontier) ? g.frontier : 1
    return Math.min(Math.max(1, frontier), rules.journal.length) - 1
  }
  return practiceEntry[g.mode] ?? null
}

// Character choices are resolved per world from the journal's `characters`
// list. "builder" is type -1, "ranger" is the first-person Rifleman, and
// "heroes" expands to every hero in loadouts.json.
export function availableCharacters(g) {
  if (g.mode === 'journey' && g.discovered == null) {
    if (g.camp) return expandCharacters(rules.journal[4]?.characters)
    return [BUILDER, ...heroTypes()]
  }
  if (g.camp) return expandCharacters(rules.journal[4]?.characters)
  const entry = worldEntry(g)
  const choices = entry == null ? [BUILDER, ...heroTypes()]
    : expandCharacters(rules.journal[entry]?.characters)
  // Heroes join during the Sunken Road discovery in new Journeys.
  if (g.mode === 'journey' && g.discovered != null && g.discovered < 4)
    return choices.filter(type => !isHeroChoice(type))
  return choices
}
export const characterAvailable = (g, type) => availableCharacters(g).includes(type)
export const heroesAvailable = g => availableCharacters(g).some(isHeroChoice)

const learning = g => g.discovered != null && g.discovered < 4
export function towerLimit(g) {
  if (learning(g)) return rules.journal[g.discovered - 1]?.towers ?? 0
  return g.light || g.mode !== 'journey' ? rules.towers.length : Math.min(3, rules.towers.length)
}
export const levelLimit = g => learning(g) ? rules.journal[g.discovered - 1]?.levels ?? 0 : Infinity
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
