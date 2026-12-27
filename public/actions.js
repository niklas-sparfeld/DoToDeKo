import { isGreatwood } from './world.js'
import { rifleInput } from './camp.js'
import { rangerControl, RANGER_CONTROL_KINDS } from './rifle-skills.js'
import { setGreatwoodSpawn } from './greatwood.js'
import { UNHANDLED, commandDetails } from './command-utils.js'
import { runWorldCommand } from './command-world.js'
import { runBlueprintCommand } from './command-blueprint.js'
import { runWorkerCommand } from './command-construction.js'
import { runIronwoodRecipeCommand } from './command-ironwood.js'
import { runHeroSetupCommand, runHeroControlCommand, runHeroActionCommand } from './command-hero.js'

export { plannedBuilds, ravineHint, crossingError, ghostBlocked, waitingError, inBuildRange } from './construction.js'
export { busyEngineerRobots, engineerRobotUsage, clearBlueprintJobs } from './blueprint-jobs.js'
export { preview, planPreview, towerTotals, relocatePreview, placeTower } from './command-construction.js'
export { ironwoodRecipePreview } from './command-ironwood.js'
export { blueprintOrder, evaluateBlueprint } from './command-blueprint.js'
export { attackError, dropItemAt, heroDown, castOutOfRange, castSkill, aim } from './command-hero.js'

// Public command dispatcher. Families own their payload fields and return
// UNHANDLED when a command belongs to a later family; each successful command
// keeps returning undefined and failures keep returning their exact error text.
export function act(g, command, _role, player, receipt) {
  const { kind, type = 0, input, slot = 0, yaw, pitch, action, id, site, spawn } = command
  const worldResult = runWorldCommand(g, command, player, receipt)
  if (worldResult !== UNHANDLED) return worldResult
  const h = g.party.find(p => p.player === player)
  if (!h) return 'Deploy first'
  if (isGreatwood(g) && ['spawn', 'respawn', 'chooseSpawn', 'respawnAt', 'spawnAt'].includes(kind))
    return setGreatwoodSpawn(g, player, site ?? spawn ?? type ?? id)
  if (h.type === 'ranger' && kind !== 'redeploy') {
    if (RANGER_CONTROL_KINDS.has(String(kind ?? '').toLowerCase()) ||
        RANGER_CONTROL_KINDS.has(String(action ?? '').toLowerCase()))
      return rangerControl(g, h, { ...commandDetails(command), kind, type, slot, yaw, pitch })
    if (kind !== 'campInput') return 'Rifleman controls only'
    if (h.respawn) return 'Deploy first'
    return rifleInput(h, input, g.light?.time ?? g.greatwood?.rifle?.time ?? 0, g)
  }
  const setupResult = runHeroSetupCommand(g, command, h)
  if (setupResult !== UNHANDLED) return setupResult
  if (h.respawn) return 'Deploy first'
  let result = runBlueprintCommand(g, command, h, receipt)
  if (result !== UNHANDLED) return result
  result = runHeroControlCommand(g, command, h)
  if (result !== UNHANDLED) return result
  result = runIronwoodRecipeCommand(g, command, h, player)
  if (result !== UNHANDLED) return result
  result = runWorkerCommand(g, command, h)
  if (result !== UNHANDLED) return result
  return runHeroActionCommand(g, command, h, player)
}
