import { saveHeroProgress } from './config.js'
import { isForestBoard } from './world.js'

// Journey checkpoints live outside the serialized state. Each area reveal saves
// one; a loss restores its world, then respawns present seats at that world's
// keep as the characters they had when defeated.
export const checkpoints = new WeakMap()

export function install(g, state) {
  const runtime = ['structureState', 'rangeGroundState', 'rangeDepthAt', 'trenchGroundState', 'trenchDepthAt']
  for (const key of Object.keys(g)) delete g[key]
  for (const key of runtime) delete g[key]
  Object.assign(g, state)
  for (const key of runtime) {
    const descriptor = Object.getOwnPropertyDescriptor(state, key)
    if (descriptor && !descriptor.enumerable) Object.defineProperty(g, key, descriptor)
  }
}

export function saveCheckpoint(g) {
  for (const h of g.party) saveHeroProgress(g, h)
  const saved = structuredClone(g)
  // Branch checkpoints hold only the battlefield wave start, never the
  // suspended Camp snapshot or recursive run containers.
  if (isForestBoard(g)) {
    delete saved.savedCamp
    delete saved.run
    delete saved.connections
  }
  checkpoints.set(g, saved)
}

export function snapshotState(g, { clone = true } = {}) {
  for (const h of g.party) saveHeroProgress(g, h)
  const checkpoint = checkpoints.has(g) ? checkpoints.get(g) : null
  return {
    game: clone ? structuredClone(g) : g,
    checkpoint: checkpoint == null ? null : clone ? structuredClone(checkpoint) : checkpoint,
  }
}
