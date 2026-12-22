import { rules } from './config.js'
import { areaAt, globalTile, sectorMap, W, H, y } from './world.js'
import { BLUEPRINT, WORKER, isBuilderType } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { tradeFor, tradeLocked, watchTrades } from './watch-trades.js'
import { content } from './i18n.js'

export const RANGER = 'ranger'
export const BUILDER = WORKER
export { BLUEPRINT }
export const isHeroChoice = (type) => Number.isInteger(type) && type >= 0

// Old journeys have no discovery counter and retain their original cycle and roster.
export const chapter = g => g.discovered == null ? 0
  : isThreeWatches(g) || isGreatwood(g) || g.greatwood?.completed ? rules.journal.length
  : g.gates ? 11
  : Math.min(g.frontier, g.routeVersion ? 10 : 5)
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

// Endless worlds and camp practise the matching journal world.
const practiceEntry = { ravine: 0, forest: 1, ruins: 3, camp: 4 }
function worldEntry(g) {
  if (isThreeWatches(g))
    return rules.worlds?.find?.(world => world.id === 'three-watches')?.journal ?? rules.journal.length - 1
  if (isGreatwood(g))
    return rules.worlds?.find?.(world => world.id === 'greatwood')?.journal ?? Math.max(0, rules.journal.length - 2)
  if (g.mode === 'journey') {
    if (g.gates) return Math.min(10, rules.journal.length) - 1
    const frontier = Number.isInteger(g.frontier) ? g.frontier : 1
    return Math.min(Math.max(1, frontier), rules.journal.length) - 1
  }
  if (g.mode === 'endless' && g.routeVersion && Number.isInteger(g.depth))
    return Math.min(Math.max(1, g.depth), rules.journal.length) - 1
  return practiceEntry[g.area] ?? practiceEntry[g.mode] ?? null
}

// Character choices are resolved per world from the journal's `characters`
// list. "builder" is type -1, "ranger" is the first-person Rifleman, and
// "heroes" expands to every hero in loadouts.json.
function withBlueprint(g, choices) {
  if (!g?.blueprint || !choices.includes(BUILDER) || choices.includes(BLUEPRINT)) return choices
  const next = [...choices]
  next.splice(next.indexOf(BUILDER) + 1, 0, BLUEPRINT)
  return next
}
export function availableCharacters(g) {
  if (isThreeWatches(g)) return withBlueprint(g, [BUILDER])
  if (g.mode === 'journey' && g.discovered == null) {
    if (g.camp) return expandCharacters(rules.journal[4]?.characters)
    return withBlueprint(g, [BUILDER, ...heroTypes()])
  }
  if (g.camp) return expandCharacters(rules.journal[4]?.characters)
  const entry = worldEntry(g)
  const choices = entry == null ? [BUILDER, ...heroTypes()]
    : expandCharacters(rules.journal[entry]?.characters)
  // Heroes join during the Sunken Road discovery in new Journeys.
  if (g.mode === 'journey' && g.discovered != null && g.discovered < 4)
    return withBlueprint(g, choices.filter(type => !isHeroChoice(type)))
  return withBlueprint(g, choices)
}
export const characterAvailable = (g, type) => availableCharacters(g).includes(type)
export const heroesAvailable = g => availableCharacters(g).some(isHeroChoice)

const learning = g => g.discovered != null && g.discovered < 4
export function towerLimit(g) {
  if (learning(g)) return rules.journal[g.discovered - 1]?.towers ?? 0
  if (isThreeWatches(g)) return rules.towers.length
  const ordinary = (rules.towers ?? []).filter(tower => !tower.trade).length
  return isGreatwood(g) || g.light || g.mode !== 'journey' ? ordinary : Math.min(3, ordinary)
}
export function towerAllowed(g, type, player) {
  if (!Number.isInteger(type) || !rules.towers?.[type]) return false
  if (!isThreeWatches(g)) return type < towerLimit(g)
  const def = rules.towers[type]
  if (!def.trade) return true
  const value = g.threeWatches?.trades?.[String(player)] ?? null
  const locked = !!g.threeWatches?.lockedTrades?.[String(player)]
  if (value === null || value === undefined) return !locked
  return value === def.trade
}
export function simpleTowerIndices() {
  return (rules.towers ?? []).flatMap((tower, index) => tower.trade ? [] : [index])
}
export function tradeTowerIndices(g, player) {
  if (!isThreeWatches(g)) return []
  const value = g.threeWatches?.trades?.[String(player)] ?? null
  if (!value) return []
  return (rules.towers ?? []).flatMap((tower, index) => tower.trade === value ? [index] : [])
}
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
  if (!isThreeWatches(g)) return slots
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
  if (!isThreeWatches(g)) return Array.from({ length: towerLimit(g) }, (_, i) => i)
  const list = []
  for (let type = 0; type < rules.towers.length; type++) {
    if (!rules.towers[type].trade) { list.push(type); continue }
    const value = g.threeWatches?.trades?.[String(player)] ?? null
    if (value && rules.towers[type].trade === value) list.push(type)
  }
  return list
}
export const levelLimit = g => learning(g) ? rules.journal[g.discovered - 1]?.levels ?? 0 : Infinity
export const areaName = g => {
  if (!g) return null
  if (isThreeWatches(g)) return content('world', 'three-watches', 'name', 'The Three Watches')
  if (isGreatwood(g)) return content('world', 'greatwood', 'name', 'The Greatwood')
  const entryAt = index => {
    const entry = rules.journal[index]
    return entry ? content('journal', entry.id, 'title', entry.title) : null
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
