import { convertSavedRun } from '../../campaign-migrate.mjs'

// Preserve the measured terrain, units and checkpoints of connected workloads.
// Convert before timing so the server always loads a current campaign file.
export function retainedCampaign(run) {
  return convertSavedRun(run, { now: 1 })
}
