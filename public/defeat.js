import { areaName } from './expedition.js'
import { modeNames, areas } from './draft.js'
import { waves } from './config.js'
import { isGreatwood } from './greatwood-map.js'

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
    const place = greatwood ? 'The Greatwood' : areaName(g) ?? areas[g.area] ?? 'Mosswood Pass'
    $('defeatWhere').textContent = greatwood ? modeNames[g.mode] + ' · The Greatwood' : modeNames[g.mode] +
      (journey ? ' · Frontier ' + g.frontier : g.mode === 'endless' ? ' · ' + place : '')
    $('defeatReason').textContent = greatwood && g.greatwood?.rings?.every(ring => ring.progress === -60)
      ? 'Red bearers hold every ring of the Greatwood.'
      : g.light?.flagsLost ? 'Red Riflemen captured every flag.'
      : g.light?.location === 'rook' ? 'The arena claims the party. Rook still holds the road.'
      : lane
      ? 'The allied nexus has fallen on ' + place + '.'
      : 'The keep has fallen. The watch goes dark.'
    $('defeatPlace').textContent = place
    $('defeatReached').textContent = lane
      ? place + ' siege'
      : g.light?.location === 'rook'
        ? 'Rook arena'
        : 'Wave ' + (g.wave + 1) + (journey ? ' of ' + waves(g).length : '')
    hint = greatwood
      ? 'Retry restores the start of this wave with its discovery.'
      : journey
      ? 'Respawn at the keep of ' + place + ' as your current character. Progress returns to its reveal.'
      : 'Start a fresh run in ' + modeNames[g.mode] + (g.mode === 'endless' ? ' · ' + place : '') + '.'
    syncOnline()
  }

  function syncOnline() {
    const online = !!app.online
    retry.disabled = !online
    $('retryHint').textContent = online ? hint : 'Reconnecting to the run…'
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
      if (!dialog.open) dialog.showModal()
      return
    }
    if (dialog.open) syncOnline()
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
