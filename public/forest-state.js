import { deepWood } from './deep-wood.js'
import { checkpoints, install } from './checkpoints.js'

export function campSnapshotWithoutBranch(g, branch = 'greatwood') {
  const snap = structuredClone(g)
  delete snap[branch]
  delete snap.savedCamp
  delete snap.run
  delete snap.connections
  return snap
}

// Keep branch completion markers in the Camp parent without copying a finished
// battlefield or its checkpoint forward.
export function suspendCamp(g, camp) {
  g.savedCamp = camp
  for (const { key } of deepWood) delete g[key]
}

// Normalize a legacy parked battlefield in place, then refresh the live
// checkpoint map because the restored world is a fresh deep clone.
export function installParkedForest(g, parked, { branch, branchVersion, savedCamp, restoreWorld }) {
  const restored = structuredClone(parked.game)
  install(g, restored)
  g.branch = branch
  g.branchVersion = branchVersion
  g.savedCamp = savedCamp
  for (const { id, key } of deepWood) if (id !== branch) delete g[key]
  if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
  else checkpoints.delete(g)
  const world = restoreWorld(structuredClone(g))
  install(g, world)
  if (parked.checkpoint) checkpoints.set(g, structuredClone(parked.checkpoint))
  return g
}

export function completeForestBranch(g, branchKey, version) {
  const camp = structuredClone(g.savedCamp)
  const meta = g[branchKey]
  const completed = !!(meta?.completed || meta?.secured)
  install(g, camp)
  g[branchKey] = { version, completed }
  checkpoints.delete(g)
  return true
}
