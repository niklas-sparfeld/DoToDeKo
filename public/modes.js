import { rules } from './config.js'
import { isGreatwood, isThreeWatches } from './world.js'

// Only Journey and Endless are advertised as run-creation modes. Legacy camp
// saves and commands still resolve through resolveMode.
export const modes = ['journey', 'endless']
export const endlessAreas = ['ravine', 'forest', 'ruins']
const legacyEndless = new Set(endlessAreas)
const worldDefs = () => Array.isArray(rules.worlds) ? rules.worlds : []
function worldTitle(def) {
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
  return defs.find(def => {
    const title = worldTitle(def)
    return def.id === key || slug(def.name) === key || (title && slug(title) === key) ||
      def.aliases?.includes(key)
  }) ?? null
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
  return worldDefs().map(def => {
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
}
export function endlessWorldName(value) {
  const def = findWorld(value)
  return def ? worldTitle(def) : null
}
export function worldDefFor(g) {
  if (!g) return null
  if (isThreeWatches(g)) return findWorld('three-watches')
  if (isGreatwood(g)) return findWorld('greatwood')
  if (g.mode === 'endless') {
    if (g.world) return findWorld(g.world)
    if (!g.routeVersion) return g.depth === 1 && g.area === 'ravine' ? findWorld('ravine') : null
    return worldDefs().find(def => def.depth === g.depth && def.area === g.area &&
      def.id !== 'greatwood' && def.id !== 'three-watches') ?? null
  }
  if (g.mode === 'journey' && Number.isInteger(g.frontier)) {
    return worldDefs().find(def => def.depth === g.frontier &&
      def.id !== 'greatwood' && def.id !== 'three-watches') ?? null
  }
  if (g.mode === 'camp') return findWorld('timberwatch')
  return null
}
// Resolve the general Endless mode and its chosen world. Older saves and
// clients named area families or the world directly; keep accepting aliases.
export function resolveMode(mode, area, world) {
  if (legacyEndless.has(mode)) return { mode: 'endless', area: mode, world: null }
  if (mode === 'endless') {
    if (world != null) {
      const def = findWorld(world)
      if (def) return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
      if (endlessAreas.includes(world)) return { mode, area: world, world: null }
      return null
    }
    if (area != null) {
      if (endlessAreas.includes(area)) return { mode, area, world: null }
      const def = findWorld(area)
      if (def) return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id }
    }
    return null
  }
  if (mode === 'journey') {
    if (world != null) {
      const def = findWorld(world)
      if (!def) return null
      return { mode, area: def.area, depth: def.depth, routeVersion: 1, world: def.id, startWorld: def.id }
    }
    return { mode, area, world: null }
  }
  if (mode === 'camp') return { mode, area: 'camp', world: null }
  return null
}
