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

// Keep sibling games in the parent only. Otherwise revisiting an earlier
// outing copies every later battlefield into its live state and checkpoints.
export function suspendCamp(g, camp) {
  g.savedCamp = camp
  for (const { key } of deepWood) delete g[key]
}

// Normalize the parked battlefield in place, then refresh the live checkpoint
// map because the restored world is a fresh deep clone.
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

export function parkForestBranch(g, branchKey, version, park = true) {
  const camp = structuredClone(g.savedCamp)
  const active = structuredClone(g)
  delete active.savedCamp
  delete active.run
  delete active.connections
  const checkpoint = checkpoints.has(g) ? structuredClone(checkpoints.get(g)) : null
  const meta = g[branchKey]
  const completed = !!(meta?.completed || meta?.secured)
  const secured = !!meta?.secured
  install(g, camp)
  g[branchKey] = {
    version,
    completed,
    ...(park || secured ? { parked: { game: active, checkpoint, secured } } : {}),
  }
  checkpoints.delete(g)
  return true
}
