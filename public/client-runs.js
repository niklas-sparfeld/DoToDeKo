// Restart confirmation transition: tracks the run identity the player
// confirmed, redraws the restart controls and sends the mode restart payload.
// Client keeps menu stack, session and run state orchestration.
import { isForestBoard } from './world.js'
import { isSprengplatz, isTrenchworks } from './world-policy.js'

const $ = (id) => document.getElementById(id)

export function createRestartController({ app, net, ended, closeMenuStack, focusSoon }) {
  let restartPending = null

  function restartRunIdentity(g) {
    if (!g) return ''
    return [
      g.run?.id ?? '', g.seed ?? '', g.mode ?? '', g.area ?? '', g.world ?? '',
      g.frontier ?? '', g.depth ?? '', g.branch ?? '',
      g.phase ?? '', g.wave ?? '', g.discovered ?? '', g.cleared ? 1 : 0,
      g.range?.generation ?? '', g.trench?.generation ?? '',
      g.trench?.terrain?.revision ?? '',
    ].join('|')
  }
  function restartPayload(g) {
    return {
      mode: g.mode,
      ...(g.mode === 'endless' || isForestBoard(g)
        ? { world: isForestBoard(g) ? g.branch : g.world ?? g.area } : {}),
    }
  }
  function resetRestartConfirm({ focus = true } = {}) {
    restartPending = null
    const confirm = $('restartConfirm')
    const restart = $('restart')
    if (confirm) confirm.hidden = true
    if (restart) restart.hidden = false
    if (focus && $('menu').open) focusSoon(restart)
  }
  function showRestartConfirm() {
    if (!app.g || !app.online || ended() || restartPending) return
    restartPending = { key: restartRunIdentity(app.g) }
    $('restart').hidden = true
    $('restartConfirm').hidden = false
    focusSoon($('restartCancel'))
  }
  function cancelRestartIfChanged(snapshot) {
    if (!restartPending) return
    if (!snapshot || snapshot.phase === 'lost' ||
        restartRunIdentity(snapshot) !== restartPending.key) {
      resetRestartConfirm()
    }
  }
  function confirmRestart() {
    if (!app.g || !app.online || !restartPending || ended() ||
        restartRunIdentity(app.g) !== restartPending.key) {
      resetRestartConfirm()
      return
    }
    const payload = restartPayload(app.g)
    restartPending = null
    $('restartConfirm').hidden = true
    $('restart').hidden = false
    closeMenuStack()
    if (isSprengplatz(app.g) || isTrenchworks(app.g)) net.send('reset', null, payload)
    else net.send('mode', null, payload)
  }

  return {
    restartRunIdentity, restartPayload, resetRestartConfirm, showRestartConfirm,
    cancelRestartIfChanged, confirmRestart, isPending: () => !!restartPending,
  }
}
