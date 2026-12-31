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
export function suspendCamp(g, camp, { standalone = false } = {}) {
  if (!standalone) g.savedCamp = camp
  else delete g.savedCamp
  for (const { key } of deepWood) delete g[key]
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
