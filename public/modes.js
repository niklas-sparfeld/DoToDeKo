import { rules } from './config.js'
import { isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, GREATWOOD_ID, THREE_WATCHES_ID, FORKED_PATH_ID, IRONWOOD_ID, GATHERING_STORM_ID } from './world.js'
import { SPRENGLPATZ_ID, SPRENGLPATZ_DEF, TRENCHWORKS_ID, TRENCHWORKS_DEF, isTrenchworks } from './world-policy.js'

// Only Journey and Endless are advertised as run-creation modes. Legacy camp
// saves and commands still resolve through resolveMode.
export const modes = ['journey', 'endless']
export const endlessAreas = ['ravine', 'forest', 'ruins']
const legacyEndless = new Set(endlessAreas)
const practiceEntry = { ravine: 0, forest: 1, ruins: 3, camp: 4 }
const worldDefs = () => Array.isArray(rules.worlds) ? rules.worlds : []
function worldTitle(def) {
  if (def.id === SPRENGLPATZ_ID || def.id === TRENCHWORKS_ID) return def.name
  return rules.progression?.[def.progressionIndex ?? def.depth - 1]?.title ?? def.name
}
function slug(value) {
  return typeof value === 'string'
    ? value.trim().toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    : ''
}
export function findWorld(value) {
  const defs = worldDefs()
  if (value == null) return null
  if (typeof value === 'number' || /^\d+$/.test(String(value).trim())) {
    const numeric = Number(value)
    const byNumber = defs.find(def => def.world === numeric)
    if (byNumber) return byNumber
    const byDepth = defs.find(def => def.depth === numeric)
    if (byDepth) return byDepth
    if (numeric === 0) return defs.find(def => def.id === 'ravine') ?? defs[0] ?? null
  }
  const key = slug(value)
  if (!key) return null
  const catalog = defs.find(def => {
    const title = worldTitle(def)
    return def.id === key || slug(def.name) === key || (title && slug(title) === key) ||
      def.aliases?.includes(key)
  })
  if (catalog) return catalog
  if (key === SPRENGLPATZ_ID || slug(SPRENGLPATZ_DEF.name) === key) return SPRENGLPATZ_DEF
  if (key === TRENCHWORKS_ID || slug(TRENCHWORKS_DEF.name) === key) return TRENCHWORKS_DEF
  return null
}
export function legacyWorldForArea(area) {
  const id = area === 'forest' ? 'mosswood-pass'
    : area === 'ruins' ? 'sunken-road'
      : area === 'camp' ? 'timberwatch'
        : area === 'ravine' ? 'ravine' : null
  return id ? findWorld(id) : null
}
export function worldAllowsBlueprint(value) {
  const def = typeof value === 'object' && value !== null
    ? value : findWorld(value) ?? legacyWorldForArea(value)
  return def?.blueprint === true
}
export function endlessWorlds() {
  const worlds = worldDefs().map(def => {
    const entry = rules.progression?.[def.progressionIndex ?? def.depth - 1]
    return {
      id: def.id,
      name: worldTitle(def),
      area: def.area,
      depth: def.depth,
      act: def.act,
      world: def.world,
      description: def.description,
      blueprint: def.blueprint,
      characters: Array.isArray(entry?.characters) ? entry.characters.slice() : [],
    }
  })
  // Dedicated technical playground: deliberately not a numbered campaign entry.
  worlds.push({
    id: TRENCHWORKS_DEF.id,
    name: TRENCHWORKS_DEF.name,
    area: TRENCHWORKS_DEF.area,
    depth: TRENCHWORKS_DEF.depth,
    act: TRENCHWORKS_DEF.act,
    world: null,
    description: TRENCHWORKS_DEF.description,
    blueprint: false,
    characters: TRENCHWORKS_DEF.characters.slice(),
    version: TRENCHWORKS_DEF.version,
  })
  worlds.push({
    id: SPRENGLPATZ_DEF.id,
    name: SPRENGLPATZ_DEF.name,
    area: SPRENGLPATZ_DEF.area,
    depth: SPRENGLPATZ_DEF.depth,
    act: SPRENGLPATZ_DEF.act,
    world: null,
    description: SPRENGLPATZ_DEF.description,
    blueprint: false,
    characters: SPRENGLPATZ_DEF.characters.slice(),
    version: SPRENGLPATZ_DEF.version,
  })
  return worlds
}
export function endlessWorldName(value) {
  const def = findWorld(value)
  return def ? worldTitle(def) : null
}
export function worldDefFor(g) {
  if (!g) return null
  if (g.mode === 'endless' && g.world === SPRENGLPATZ_ID) return SPRENGLPATZ_DEF
  if (isTrenchworks(g)) return TRENCHWORKS_DEF
  if (isThreeWatches(g)) return findWorld(THREE_WATCHES_ID)
  if (isForkedPath(g)) return findWorld(FORKED_PATH_ID)
  if (isIronwood(g)) return findWorld(IRONWOOD_ID)
  if (isGatheringStorm(g)) return findWorld(GATHERING_STORM_ID)
  if (isGreatwood(g)) return findWorld(GREATWOOD_ID)
  if (g.mode === 'endless') {
    if (g.world) return findWorld(g.world)
    if (!g.routeVersion) return g.depth === 1 && g.area === 'ravine' ? findWorld('ravine') : null
    return worldDefs().find(def => def.depth === g.depth && def.area === g.area &&
      def.id !== GREATWOOD_ID && def.id !== THREE_WATCHES_ID && def.id !== FORKED_PATH_ID && def.id !== IRONWOOD_ID && def.id !== GATHERING_STORM_ID) ?? null
  }
  if (g.mode === 'journey' && Number.isInteger(g.frontier)) {
    return worldDefs().find(def => def.depth === g.frontier &&
      def.id !== GREATWOOD_ID && def.id !== THREE_WATCHES_ID && def.id !== FORKED_PATH_ID && def.id !== IRONWOOD_ID && def.id !== GATHERING_STORM_ID) ?? null
  }
  if (g.mode === 'camp') return findWorld('timberwatch')
  return null
}

// Progression row for the game's current world. Branch worlds use their
// catalog progressionIndex; legacy and practice modes keep their own rows.
export function worldProgressionIndex(g) {
  if (!g) return null
  if (g.mode === 'endless' && (g.world === SPRENGLPATZ_ID || g.world === TRENCHWORKS_ID)) return null
  if (isThreeWatches(g))
    return findWorld(THREE_WATCHES_ID)?.progressionIndex ?? rules.progression.length - 2
  if (isForkedPath(g))
    return findWorld(FORKED_PATH_ID)?.progressionIndex ?? Math.max(0, rules.progression.length - 2)
  if (isIronwood(g))
    return findWorld(IRONWOOD_ID)?.progressionIndex ?? Math.max(0, rules.progression.length - 2)
  if (isGatheringStorm(g))
    return findWorld(GATHERING_STORM_ID)?.progressionIndex ?? Math.max(0, rules.progression.length - 1)
  if (isGreatwood(g))
    return findWorld(GREATWOOD_ID)?.progressionIndex ?? Math.max(0, rules.progression.length - 2)
  if (g.mode === 'journey') {
    if (g.gates) return Math.min(10, rules.progression.length) - 1
    const frontier = Number.isInteger(g.frontier) ? g.frontier : 1
    return Math.min(Math.max(1, frontier), rules.progression.length) - 1
  }
  if (g.mode === 'endless' && g.routeVersion && Number.isInteger(g.depth))
    return Math.min(Math.max(1, g.depth), rules.progression.length) - 1
  return practiceEntry[g.area] ?? practiceEntry[g.mode] ?? null
}
// Resolve the general Endless mode and its chosen world. Older saves and
// clients named area families or the world directly; keep accepting aliases.
export function resolveMode(mode, area, world) {
  if (mode === 'maul') return { mode: 'maul', area: 'maul', world: null }
  if (legacyEndless.has(mode)) return { mode: 'endless', area: mode, world: null }
  if (mode === 'endless') {
    if (world === SPRENGLPATZ_ID || (world == null && area === SPRENGLPATZ_ID))
      return {
        mode: 'endless', area: SPRENGLPATZ_DEF.area, depth: SPRENGLPATZ_DEF.depth,
        routeVersion: 1, world: SPRENGLPATZ_ID,
      }
    if (world === TRENCHWORKS_ID || (world == null && area === TRENCHWORKS_ID))
      return {
        mode: 'endless', area: TRENCHWORKS_DEF.area, depth: TRENCHWORKS_DEF.depth,
        routeVersion: 1, world: TRENCHWORKS_ID,
      }
    if (world != null) {
      if (world === SPRENGLPATZ_ID || world === TRENCHWORKS_ID) return null
      const def = findWorld(world)
      if (def && def.id !== SPRENGLPATZ_ID && def.id !== TRENCHWORKS_ID)
        return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
      if (endlessAreas.includes(world)) return { mode, area: world, world: null }
      return null
    }
    if (area != null) {
      if (area === SPRENGLPATZ_ID || area === TRENCHWORKS_ID) return null
      if (endlessAreas.includes(area)) return { mode, area, world: null }
      const def = findWorld(area)
      if (def && def.id !== SPRENGLPATZ_ID && def.id !== TRENCHWORKS_ID)
        return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
    }
    return null
  }
  if (mode === 'journey') {
    if (world === SPRENGLPATZ_ID || area === SPRENGLPATZ_ID || world === TRENCHWORKS_ID || area === TRENCHWORKS_ID) return null
    if (world != null) {
      const def = findWorld(world)
      if (!def || def.id === SPRENGLPATZ_ID || def.id === TRENCHWORKS_ID) return null
      return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id, startWorld: def.id }
    }
    if (area === 'range') return null
    return { mode, area, world: null }
  }
  if (mode === 'camp') {
    if (world === SPRENGLPATZ_ID || area === SPRENGLPATZ_ID || world === TRENCHWORKS_ID || area === TRENCHWORKS_ID) return null
    return { mode, area: 'camp', world: null }
  }
  return null
}
