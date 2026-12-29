// Pure terrain-movement rules shared by navigation, pathing and body movement.
// Profiles are optional. An absent profile keeps the legacy movement path.

export const MAX_MOVEMENT_DEBT = 1_000_000

const FIELDS = ['maxUp', 'maxDown', 'upCost', 'downCost']

// Optional maxTrench rejects footing on deep excavated ground as a shared
// planning and walking predicate, even when noisy relief would allow a
// gradual sequence of smaller voxel steps.
export const SOIL_MOVEMENT_PROFILE = Object.freeze({
  maxUp: 8, maxDown: 16, upCost: 50, downCost: 25, maxTrench: 8,
})
export const DEEP_MOVEMENT_PROFILE = Object.freeze({
  maxUp: 16, maxDown: 20, upCost: 25, downCost: 15, maxTrench: 16,
})
export const RAIDER_MOVEMENT_PROFILE = Object.freeze({
  maxUp: 7, maxDown: 8, upCost: 120, downCost: 60, maxTrench: 7,
})

export function validMovementProfile(profile) {
  if (!profile || typeof profile !== 'object') return false
  if (!FIELDS.every(key => Number.isInteger(profile[key]) && profile[key] >= 0)) return false
  if (profile.maxTrench !== undefined &&
      !(Number.isInteger(profile.maxTrench) && profile.maxTrench >= 0)) return false
  return true
}

export function movementProfile(profile) {
  return validMovementProfile(profile) ? profile : null
}

// Resolve an explicit profile, a per-unit profile by ID, or the world's default.
// Missing, malformed or unselected definitions mean legacy movement.
export function resolveMovementProfile(g, actor, explicit) {
  if (explicit !== undefined) return movementProfile(explicit)
  const own = actor?.movementProfile
  if (own && typeof own === 'object') {
    const profile = movementProfile(own)
    if (profile) return profile
  }
  const ownId = typeof own === 'string' ? own
    : actor?.movementProfileId ?? actor?.profileId
  const worldOwn = g?.movementProfile
  const worldOwnId = typeof worldOwn === 'string' ? worldOwn
    : g?.movementProfileId
  const id = ownId ?? worldOwnId
  if (id != null) {
    const table = g?.movementProfiles ?? g?.movement?.profiles
    const profile = table && typeof table === 'object' ? movementProfile(table[id]) : null
    if (profile) return profile
  }
  if (worldOwn && typeof worldOwn === 'object') {
    const profile = movementProfile(worldOwn)
    if (profile) return profile
  }
  return null
}

export function profileSignature(profile) {
  return profile ? FIELDS.map(key => profile[key]).join('/') + '/' + (profile.maxTrench ?? '') : ''
}

export function resolveRaiderProfile(g) {
  const own = g?.raiderMovementProfile
  if (own && typeof own === 'object') {
    const profile = movementProfile(own)
    if (profile) return profile
  }
  return null
}

// Positive voxel differences are rises, negative differences are drops.
// Return the extra distance in thousandths of a tile, or null when blocked.
export function crossing(profile, deltaVoxels) {
  if (!Number.isInteger(deltaVoxels)) return null
  if (!validMovementProfile(profile)) return null
  if (deltaVoxels > 0) {
    if (deltaVoxels > profile.maxUp) return null
    return deltaVoxels * profile.upCost
  }
  if (deltaVoxels < 0) {
    const drop = -deltaVoxels
    if (drop > profile.maxDown) return null
    return drop * profile.downCost
  }
  return 0
}

export function movementDebtLimit(profile) {
  if (!validMovementProfile(profile)) return 0
  const one = Math.max(profile.maxUp * profile.upCost, profile.maxDown * profile.downCost)
  return Math.min(MAX_MOVEMENT_DEBT, one * 4)
}

export function validMovementDebt(value, profile = null) {
  if (!Number.isInteger(value) || value < 0 || value > MAX_MOVEMENT_DEBT) return false
  return !profile || value <= movementDebtLimit(profile)
}

export function normalizeMovementDebt(value, profile = null) {
  return validMovementDebt(value, profile) ? value : 0
}
