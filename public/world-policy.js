// Server-authoritative world definitions and their independent permissions.
// Existing campaign worlds carry no versioned permission block and therefore
// keep every edit capability off. Unknown or malformed definitions default off.
export const SPRENGLPATZ_ID = 'sprengplatz'
export const SPRENGLPATZ_VERSION = 1
export const TRENCHWORKS_ID = 'trenchworks'
export const FELDSTELLUNG_ID = TRENCHWORKS_ID
export const TRENCHWORKS_VERSION = 1

export const WORLD_PERMISSION_KEYS = Object.freeze([
  'launcher', 'structural', 'movementProfiles', 'excavation',
])

export const SPRENGLPATZ_DEF = Object.freeze({
  id: SPRENGLPATZ_ID,
  name: 'Sprengplatz',
  description: 'Test the Rifleman rocket launcher and explosive grenades on intact cover and scenery.',
  area: 'range',
  act: 1,
  world: null,
  depth: 1,
  blueprint: false,
  version: SPRENGLPATZ_VERSION,
  characters: Object.freeze(['ranger']),
  permissions: Object.freeze({
    launcher: true,
    structural: true,
    movementProfiles: true,
    excavation: true,
  }),
})

export const TRENCHWORKS_DEF = Object.freeze({
  id: TRENCHWORKS_ID,
  name: 'Feldstellung',
  description: 'An opt-in test trench field with soil digging, rifles and ordinary tower defense waves.',
  area: 'trenchworks',
  act: 1,
  world: null,
  depth: 1,
  blueprint: false,
  version: TRENCHWORKS_VERSION,
  characters: Object.freeze(['builder', 'ranger']),
  permissions: Object.freeze({
    launcher: true,
    structural: false,
    movementProfiles: true,
    excavation: true,
  }),
})

export const NO_PERMISSIONS = Object.freeze(Object.fromEntries(
  WORLD_PERMISSION_KEYS.map(key => [key, false]),
))

const definitions = new Map([
  [SPRENGLPATZ_DEF.id, SPRENGLPATZ_DEF],
  [TRENCHWORKS_DEF.id, TRENCHWORKS_DEF],
])

export function versionedWorldDefinition(value) {
  if (typeof value === 'string') return definitions.get(value) ?? null
  if (!value || typeof value !== 'object') return null
  return definitions.get(value.id) ?? null
}

// Resolve a versioned definition into explicit booleans. Missing version,
// missing permission objects or absent entries are all denied.
export function resolveWorldPolicy(def) {
  const valid = def && typeof def === 'object' && Number.isInteger(def.version) &&
    def.version > 0 && def.permissions && typeof def.permissions === 'object' &&
    !Array.isArray(def.permissions)
  if (!valid) return NO_PERMISSIONS
  const policy = {}
  for (const key of WORLD_PERMISSION_KEYS) policy[key] = def.permissions[key] === true
  return Object.freeze(policy)
}

export function isSprengplatz(value) {
  if (typeof value === 'string') return value === SPRENGLPATZ_ID
  return !!value && value.world === SPRENGLPATZ_ID && value.mode === 'endless'
}

export function isTrenchworks(value) {
  if (typeof value === 'string') return value === TRENCHWORKS_ID
  return !!value && value.world === TRENCHWORKS_ID && value.mode === 'endless'
}

// Other destinations restart through campaign results.
export const canResetInPlay = g => isSprengplatz(g) || isTrenchworks(g)

export function soilStoreOf(g) {
  if (isSprengplatz(g)) return g?.range ?? null
  if (isTrenchworks(g)) return g?.trench ?? null
  return null
}

export function worldPolicy(g) {
  if (isSprengplatz(g) && g.area === 'range') {
    const version = g.range?.version ?? g.layoutVersion
    const terrainVersion = g.range?.terrain?.version
    if (version === SPRENGLPATZ_VERSION &&
        (terrainVersion === undefined || terrainVersion === SPRENGLPATZ_VERSION))
      return resolveWorldPolicy(SPRENGLPATZ_DEF)
  }
  if (isTrenchworks(g) && g.area === TRENCHWORKS_DEF.area) {
    const version = g.trench?.version ?? g.layoutVersion
    const terrainVersion = g.trench?.terrain?.version
    if (version === TRENCHWORKS_VERSION &&
        (terrainVersion === undefined || terrainVersion === TRENCHWORKS_VERSION))
      return resolveWorldPolicy(TRENCHWORKS_DEF)
  }
  return NO_PERMISSIONS
}

export const launcherAllowed = g => worldPolicy(g).launcher
export const structuralEditsAllowed = g => worldPolicy(g).structural
export const movementProfilesAllowed = g => worldPolicy(g).movementProfiles
export const excavationEditsAllowed = g => worldPolicy(g).excavation
export const shovelAllowed = g => {
  const policy = worldPolicy(g)
  return policy.excavation && policy.movementProfiles
}
export function soilWorldDefinition(g) {
  if (isSprengplatz(g) && g.area === 'range') return SPRENGLPATZ_DEF
  if (isTrenchworks(g) && g.area === TRENCHWORKS_DEF.area) return TRENCHWORKS_DEF
  return null
}
