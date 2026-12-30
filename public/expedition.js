import { rules } from './config.js'
import { areaAt, globalTile, sectorMap, W, H, y, isForestBoard } from './world.js'
import { BLUEPRINT, WORKER, isBuilderType } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import {
  ordinaryTowerCount, tradeFor, tradeLocked, tradeTowerAllowed, tradeTowerIndices, watchTrades, supportTowerIndices,
} from './watch-trades.js'
import { worldDefFor, worldProgressionIndex } from './modes.js'
import { content } from './i18n.js'
import { SPRENGLPATZ_ID, TRENCHWORKS_ID, isSprengplatz, isTrenchworks } from './world-policy.js'

export const RANGER = 'ranger'
export const BUILDER = WORKER
export { BLUEPRINT }
export const isHeroChoice = (type) => Number.isInteger(type) && type >= 0

// Old journeys have no discovery counter and retain their original cycle and roster.
export const pending = g => g.discovered != null && g.discovered < Math.min(g.frontier, 4)

const heroTypes = () => rules.loadouts.heroes.map((_, index) => index)
function expandCharacters(tokens) {
  const choices = []
  for (const token of tokens ?? []) {
    if (token === 'builder') choices.push(BUILDER)
    else if (token === 'blueprint') choices.push(BLUEPRINT)
    else if (token === 'ranger') choices.push(RANGER)
    else if (token === 'heroes') choices.push(...heroTypes())
  }
  return choices
}

// Character choices are resolved per world from the progression `characters`
// list. "builder" is type -1, "ranger" is the first-person Rifleman, and
// "heroes" expands to every hero in loadouts.json.
function withBlueprint(g, choices) {
  if (!g?.blueprint || !choices.includes(BUILDER) || choices.includes(BLUEPRINT)) return choices
  const next = [...choices]
  next.splice(next.indexOf(BUILDER) + 1, 0, BLUEPRINT)
  return next
}
export function availableCharacters(g) {
  if (g?.mode === 'maul') return [BUILDER]
  if (isSprengplatz(g)) return [RANGER]
  if (isTrenchworks(g)) return [BUILDER, RANGER]
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return withBlueprint(g, [BUILDER])
  if (g.mode === 'journey' && g.discovered == null) {
    if (g.camp) return expandCharacters(rules.progression[4]?.characters)
    return withBlueprint(g, [BUILDER, ...heroTypes()])
  }
  if (g.camp) return expandCharacters(rules.progression[4]?.characters)
  const entry = worldProgressionIndex(g)
  const choices = entry == null ? [BUILDER, ...heroTypes()]
    : expandCharacters(rules.progression[entry]?.characters)
  // Heroes join during the Sunken Road discovery in new Journeys.
  if (g.mode === 'journey' && g.discovered != null && g.discovered < 4)
    return withBlueprint(g, choices.filter(type => !isHeroChoice(type)))
  return withBlueprint(g, choices)
}
export const characterAvailable = (g, type) => availableCharacters(g).includes(type)
export const heroesAvailable = g => availableCharacters(g).some(isHeroChoice)

const learning = g => g.discovered != null && g.discovered < 4
export function towerLimit(g) {
  if (g?.mode === 'maul') return 4
  if (isSprengplatz(g)) return 0
  if (learning(g)) return rules.progression[g.discovered - 1]?.towers ?? 0
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return rules.towers.length
  const ordinary = ordinaryTowerCount()
  const legacyEndless = g?.mode !== 'journey' && !(g?.mode === 'endless' && g?.act1Economy === 1)
  return isForestBoard(g) || g.light || legacyEndless ? ordinary : Math.min(3, ordinary)
}
export function towerAllowed(g, type, player) {
  if (g?.mode === 'maul') return availableTowerIndices(g, player).includes(type)
  if (isSprengplatz(g)) return false
  if (!Number.isInteger(type) || !rules.towers?.[type]) return false
  if (!isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) {
    if (rules.towers[type]?.detect) return towerLimit(g) > 0
    return simpleTowerIndices().slice(0, towerLimit(g)).includes(type)
  }
  return tradeTowerAllowed(g, player, type)
}
export function simpleTowerIndices() {
  return (rules.towers ?? []).flatMap((tower, index) => tower.trade ? [] : [index])
}
export { tradeTowerIndices }
// Six fixed Blueprint quickbar slots: 1-4 ordinary towers, 5-6 the chosen
// trade's attack and aura towers. Slot 5 offers the trade picker while the
// choice is still open; unavailable slots stay empty.
export function blueprintQuickbarSlots(g, player) {
  const simple = simpleTowerIndices()
  const slots = Array.from({ length: 6 }, (_, slot) => {
    const index = simple[slot]
    return slot < 4 && index != null && rules.towers?.[index]
      ? { kind: 'tower', index } : null
  })
  if (!isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) {
    if (simple[4] != null && rules.towers?.[simple[4]]) slots[4] = { kind: 'tower', index: simple[4] }
    return slots
  }
  if (watchTrades(g).length && !tradeFor(g, player) && !tradeLocked(g, player)) {
    slots[4] = { kind: 'chooseTrade' }
    return slots
  }
  const indices = tradeTowerIndices(g, player)
  for (let slot = 0; slot < 2; slot++) {
    const index = indices[slot]
    if (index != null && rules.towers?.[index]) slots[4 + slot] = { kind: 'tower', index }
  }
  return slots
}
export function availableTowerIndices(g, player) {
  if (g?.mode === 'maul') return simpleTowerIndices().slice(0, 4)
  if (!isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) {
    const list = simpleTowerIndices().slice(0, towerLimit(g))
    const eye = rules.towers.findIndex(tower => tower.detect)
    if (eye >= 0 && towerLimit(g) > 0 && !list.includes(eye)) list.push(eye)
    return list
  }
  const chosen = new Set(tradeTowerIndices(g, player))
  return (rules.towers ?? []).flatMap((tower, index) =>
    (!tower.trade && towerAllowed(g, index, player)) || chosen.has(index) || supportTowerIndices(g).includes(index) ? [index] : [])
}
export const levelLimit = g => isSprengplatz(g) ? 0 : learning(g) ? rules.progression[g.discovered - 1]?.levels ?? 0 : Infinity
export const areaName = g => {
  if (!g) return null
  if (g.mode === 'maul') return content('area', 'maul', 'name', 'Maul War')
  if (isSprengplatz(g)) return content('world', SPRENGLPATZ_ID, 'name', 'Sprengplatz')
  if (isTrenchworks(g)) return content('world', TRENCHWORKS_ID, 'name', 'Feldstellung')
  const forestDef = isForestBoard(g) ? worldDefFor(g) : null
  if (forestDef) return content('world', forestDef.id, 'name', forestDef.name)
  if (isThreeWatches(g)) return content('world', 'three-watches', 'name', 'The Three Watches')
  if (isForkedPath(g)) return content('world', 'forked-path', 'name', 'The Forked Path')
  if (isIronwood(g)) return content('world', 'ironwood', 'name', 'The Ironwood')
  if (isGatheringStorm(g)) return content('world', 'gathering-storm', 'name', 'The Gathering Storm')
  if (isGreatwood(g)) return content('world', 'greatwood', 'name', 'The Greatwood')
  const entryAt = index => {
    const entry = rules.progression[index]
    return entry ? content('progression', entry.id, 'title', entry.title) : null
  }
  if (g.mode === 'endless' && g.world) return entryAt(g.depth - 1)
  if (g.light) return entryAt(g.depth - 1)
  return g.mode === 'journey' && g.discovered != null && g.frontier <= 4
    ? entryAt(g.frontier - 1) : null
}

// The front corner is the discovery address. Prefer a full courtyard behind
// it, entirely on blocked ground and outside the hidden exploration bands.
const sites = new WeakMap()
export function ruinFootprint(g, depth) {
  if (g.discovered == null || depth > 3) return []
  const map = sectorMap(g.seed, areaAt(depth, g), depth, g.savedLanes?.[depth], g.routeVersion)
  if (sites.has(map)) return sites.get(map)
  const tree = map.tree
  // Forest trailheads cut into the inner edge groves. Ravine trails only
  // carve their own outer bands, so their seeded groves stay usable.
  const reserved = i => map.explore && map.area === 'forest' && (y(i) < 5 || y(i) >= H - 5)
  let best = [], score = Infinity
  for (let row = 1; row < H - 1; row++) for (let col = 1; col < W - 1; col++) {
    const i = row * W + col
    if (!tree[i] || reserved(i) || (tree[i + 1] && tree[i + W])) continue
    const square = [i, i - 1, i - W, i - W - 1]
    const full = square.every(t => tree[t] && !reserved(t))
    const distance = Math.abs(col - 21) + Math.abs(row - 8)
    const cost = distance + (full ? 0 : 100) + 3 * (tree[i + 1] + tree[i + W] + tree[i + W + 1])
    if (cost < score) {
      best = full ? square : [i]
      score = cost
    }
  }
  sites.set(map, best)
  return best
}
export const ruinSite = (g, depth) => ruinFootprint(g, depth)[0]
export const ruinTile = (g, depth) => globalTile(g, ruinSite(g, depth), depth)
