import { canResetInPlay } from './world-policy.js'

const $ = (id) => document.getElementById(id)

export function createRestartController({ app, net, ended, closeMenuStack, focusSoon }) {
  let restartPending = null

  function restartRunIdentity(g) {
    if (!g) return ''
    return [
      g.run?.id, g.encounter?.id, g.seed, g.world, g.phase, g.wave,
      g.range?.generation ?? '', g.trench?.generation ?? '',
      g.trench?.terrain?.revision ?? '',
    ].join('|')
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
    if (!canResetInPlay(app.g) || !app.online || ended() || restartPending) return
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
    if (!canResetInPlay(app.g) || !app.online || !restartPending || ended() ||
        restartRunIdentity(app.g) !== restartPending.key) {
      resetRestartConfirm()
      return
    }
    restartPending = null
    $('restartConfirm').hidden = true
    $('restart').hidden = false
    closeMenuStack()
    net.send('reset')
  }

  return {
    resetRestartConfirm, showRestartConfirm,
    cancelRestartIfChanged, confirmRestart, isPending: () => !!restartPending,
  }
}
