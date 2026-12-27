import { areaName } from './expedition.js'
import { modeNames, areas } from './draft.js'
import { waves } from './config.js'
import { isForestBoard } from './world.js'
import { isGreatwood } from './greatwood-map.js'
import { t } from './i18n.js'

const $ = (id) => document.getElementById(id)

// End-of-run Defeat dialog. Shown once when the keep or nexus falls; Retry
// sends the same reset command as the top-bar Play again button.
export function createDefeat(app, { send, openMenu }) {
  const dialog = $('defeat')
  const retry = $('retry')
  const menu = $('defeatMenu')
  let active = false
  let hint = ''

  function render(g) {
    const journey = g.mode === 'journey'
    const lane = g.area === 'ruins'
    const greatwood = isGreatwood(g)
    const place = areaName(g) ?? areas[g.area] ?? areas.forest
    $('defeatWhere').textContent = isForestBoard(g)
      ? t('defeat.where.place', { mode: modeNames[g.mode], place })
      : journey
        ? t('defeat.where.frontier', { mode: modeNames[g.mode], frontier: g.frontier })
        : g.mode === 'endless' ? t('defeat.where.place', { mode: modeNames[g.mode], place }) : modeNames[g.mode]
    $('defeatReason').textContent = greatwood && g.greatwood?.rings?.every(ring => ring.progress === -60)
      ? t('defeat.reason.greatwoodRings')
      : g.light?.flagsLost ? t('defeat.reason.flagsLost')
      : g.light?.location === 'rook' ? t('defeat.reason.rook')
      : lane
      ? t('defeat.reason.nexus', { place })
      : t('defeat.reason.keep')
    $('defeatPlace').textContent = place
    $('defeatReached').textContent = lane
      ? t('defeat.reached.siege', { place })
      : g.light?.location === 'rook'
        ? t('defeat.reached.rook')
        : journey
          ? t('defeat.reached.waveOf', { wave: g.wave + 1, total: waves(g).length })
          : t('defeat.reached.wave', { wave: g.wave + 1 })
    hint = isForestBoard(g)
      ? t('defeat.retryHint')
      : journey
      ? t('defeat.retryHintJourney', { place })
      : t('defeat.retryHintFresh', { mode: modeNames[g.mode], world: g.mode === 'endless' ? ' · ' + place : '' })
    syncOnline()
  }

  function syncOnline() {
    const online = !!app.online
    retry.disabled = !online
    $('retryHint').textContent = online ? hint : t('defeat.reconnecting')
  }

  function update() {
    const g = app.g
    const lost = !!g && g.phase === 'lost'
    if (!lost) {
      active = false
      if (dialog.open) dialog.close()
      return
    }
    if (!active) {
      active = true
      render(g)
    } else syncOnline()
    if (dialog.open) return
    if (document.querySelector('dialog[open]')) return
    dialog.showModal()
  }

  function reset() {
    active = false
    if (dialog.open) dialog.close()
  }

  retry.onclick = () => {
    if (!app.g || !app.online) return
    send('reset')
  }
  menu.onclick = () => openMenu()

  return { update, reset }
}
