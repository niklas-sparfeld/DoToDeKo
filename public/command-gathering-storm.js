// World 15 · The Gathering Storm round-readiness commands. Construction edits
// clear readiness in the shared action dispatcher; this family only arms and
// disarms seats and closes the round atomically when everyone is ready.
import { isGatheringStorm } from './gathering-storm-map.js'
import { isBuilderType } from './builders.js'
import { UNHANDLED } from './command-utils.js'
import { setGatheringStormReady, tryCommitGatheringStorm } from './gathering-storm.js'
import { saveCheckpoint } from './checkpoints.js'

const READY_KINDS = new Set(['ready', 'roundReady', 'armyReady', 'commitReady', 'confirmReady', 'startGatheringStorm'])
const UNREADY_KINDS = new Set(['unready', 'roundUnready', 'armyUnready', 'cancelReady'])

export function markGatheringStormReady(g, player, ready = true) {
  if (!isGatheringStorm(g)) return 'Action unavailable'
  const h = g.party?.find(p => p.player === player)
  if (!h) return 'Builder required'
  if (!isBuilderType(h.type) || !h.active || h.respawn) return 'Builder required'
  const state = g.gatheringStorm
  if (!state) return 'Action unavailable'
  if (state.secured) return 'Patrol secured'
  if (state.phase !== 'plan') return 'Round locked'
  const hadReady = state.ready?.[String(player)] === true
  const error = setGatheringStormReady(g, player, ready)
  if (error) return error
  const result = tryCommitGatheringStorm(g)
  if (typeof result === 'string') {
    if (ready && !hadReady) delete state.ready[String(player)]
    return result
  }
  if (result === undefined && state.phase === 'reveal') saveCheckpoint(g)
  return undefined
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
