// Shared Blueprint job and Engineer robot accounting used by commands, HUD,
// simulation and tests. Kept independent from actions.js so command families
// and simulation can share it without importing the command dispatcher.
import { engineerRobotLimit } from './builders.js'

export function busyEngineerRobots(g, player) {
  return (g.towers ?? []).filter(t => t && t.robot === true && t.owner === player && t.building > 0).length
}

export function engineerRobotUsage(g, player) {
  const total = engineerRobotLimit(g)
  const busy = busyEngineerRobots(g, player)
  return { busy, total, free: Math.max(0, total - busy) }
}

export function clearBlueprintJobs(g, player = null) {
  if (!Array.isArray(g.blueprintJobs)) return
  if (player == null) g.blueprintJobs = []
  else g.blueprintJobs = g.blueprintJobs.filter(job => !job || job.player !== player)
}
