// World 15 · The Gathering Storm round-readiness commands. Construction edits
// clear readiness in the shared action dispatcher; this family only arms and
// disarms seats and closes the round atomically when everyone is ready.
import { isGatheringStorm } from './gathering-storm-map.js'
import { isBuilderType } from './builders.js'
import { UNHANDLED } from './command-utils.js'
import { setGatheringStormReady } from './gathering-storm.js'

const READY_KINDS = new Set(['ready', 'roundReady', 'armyReady', 'commitReady', 'confirmReady', 'startGatheringStorm'])
const UNREADY_KINDS = new Set(['unready', 'roundUnready', 'armyUnready', 'cancelReady'])

const ALWAYS_ALLOWED = new Set(['pause', 'camera', 'skin', 'ping', 'reset'])

export const allowedDuringStormCombat = kind => ALWAYS_ALLOWED.has(kind)
export const editsStormPlan = kind => !ALWAYS_ALLOWED.has(kind) && kind !== 'start' &&
  !READY_KINDS.has(kind) && !UNREADY_KINDS.has(kind)

export function markGatheringStormReady(g, player, ready = true) {
  if (!isGatheringStorm(g)) return 'Action unavailable'
  const h = g.party?.find(p => p.player === player)
  if (!h) return 'Builder required'
  if (!isBuilderType(h.type) || !h.active || h.respawn) return 'Builder required'
  return setGatheringStormReady(g, player, ready)
}

export function runGatheringStormCommand(g, command, h, player) {
  const kind = command?.kind
  const ready = READY_KINDS.has(kind)
  const unready = UNREADY_KINDS.has(kind)
  if (!ready && !unready) return UNHANDLED
  if (!isGatheringStorm(g)) return UNHANDLED
  if (!h) return 'Deploy first'
  if (!isBuilderType(h.type)) return 'Builder required'
  const seat = Number.isInteger(player) ? player : h.player
  const wanted = ready && command?.ready !== false && !unready
  return markGatheringStormReady(g, seat, wanted)
}
