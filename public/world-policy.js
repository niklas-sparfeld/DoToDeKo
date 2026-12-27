// Server-authoritative world definitions and their independent permissions.
// Existing campaign worlds carry no versioned permission block and therefore
// keep every edit capability off. Unknown or malformed definitions default off.
export const SPRENGLPATZ_ID = 'sprengplatz'
export const SPRENGLPATZ_VERSION = 1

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

export const NO_PERMISSIONS = Object.freeze(Object.fromEntries(
  WORLD_PERMISSION_KEYS.map(key => [key, false]),
))

const definitions = new Map([[SPRENGLPATZ_DEF.id, SPRENGLPATZ_DEF]])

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

export function worldPolicy(g) {
  if (!isSprengplatz(g) || g.area !== 'range') return NO_PERMISSIONS
  const version = g.range?.version ?? g.layoutVersion
  if (version !== SPRENGLPATZ_VERSION) return NO_PERMISSIONS
  return resolveWorldPolicy(SPRENGLPATZ_DEF)
}

export const launcherAllowed = g => worldPolicy(g).launcher
export const structuralEditsAllowed = g => worldPolicy(g).structural
export const movementProfilesAllowed = g => worldPolicy(g).movementProfiles
export const excavationEditsAllowed = g => worldPolicy(g).excavation
