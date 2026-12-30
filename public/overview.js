import { renderPartyRoster, renderPlayerDashboard, rosterKey, playerName } from './roster.js'
import { hasKeyboardFocus, isEditableTarget } from './keyboard.js'
import { t, tn } from './i18n.js'

const $ = (id) => document.getElementById(id)

export function createOverviewState(initial = {}) {
  return { pinned: !!initial.pinned, holding: !!initial.holding }
}
export function overviewVisible(state) {
  return !!state?.pinned || !!state?.holding
}
export function setOverviewHeld(state, held) {
  return { pinned: !!state?.pinned, holding: !!held }
}
export function toggleOverviewPinned(state) {
  return { pinned: !state?.pinned, holding: !!state?.holding }
}
export function clearOverviewState(state) {
  return { pinned: false, holding: false }
}

// Read-only in-battle stats dashboard fed by run.roster from the latest
// snapshot. Hold Tab for a quick glance; O pins it.
export function createOverview(app, toast) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey
  let state = createOverviewState()
  let incoming

  const modalOpen = () => !!document.querySelector('dialog[open]')

  function update() {
    const g = app.g
    const map = app.mapSnapshot
    const roster = (g ?? map)?.run?.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const request = roster.find(p => p.seat === me?.swapFrom)
    if (request && incoming !== request.seat)
      toast(t('overview.swapRequest', { name: playerName(request) }))
    incoming = request?.seat
    if ((!g && !map) || !overviewVisible(state) || modalOpen()) {
      panel.hidden = true
      lastKey = undefined
      return
    }
    const world = g?.run?.world ?? 1
    const key = map
      ? JSON.stringify([map.party, app.seat, app.online])
      : rosterKey(roster, app.seat, app.online, world)
    panel.hidden = false
    panel.classList.toggle('offline', !app.online)
    if (key === lastKey) return
    lastKey = key
    const players = tn('overview.players', roster.length)
    if (map) {
      count.textContent = (app.online ? players : t('overview.reconnecting')) + ' · ' + t('party.stage')
      renderPartyRoster(list, map.party ?? { members: [] }, { seat: app.seat })
    } else {
      count.textContent = (app.online ? players : t('overview.reconnecting')) + t('overview.world', { world })
      renderPlayerDashboard(list, roster, { seat: app.seat })
    }
    panel.scrollTop = 0
  }
  function hide() {
    if (!overviewVisible(state)) return
    state = clearOverviewState(state)
    update()
  }
  $('closeParty').onclick = hide
  document.addEventListener('keydown', (e) => {
    const active = document.activeElement
    if ((!app.g && !app.mapSnapshot) || modalOpen() || isEditableTarget(active)) return
    if (e.key === 'Escape' && overviewVisible(state)) {
      e.preventDefault()
      e.stopImmediatePropagation()
      state = clearOverviewState(state)
      update()
      return
    }
    const mods = e.ctrlKey || e.altKey || e.metaKey || e.shiftKey
    // Keyboard navigation stays native while a focused HUD button has focus.
    if ((e.code === 'Tab' || e.key === 'Tab') && !mods && hasKeyboardFocus(active)) return
    if ((e.code === 'KeyO' || e.key.toLowerCase() === 'o') && !mods) {
      e.preventDefault()
      if (e.repeat) return
      state = toggleOverviewPinned(state)
      if (overviewVisible(state) && document.pointerLockElement) document.exitPointerLock()
      update()
      return
    }
    // Tab is not reserved by the browser when the page handles keydown; OS and
    // browser shortcuts with Ctrl/Alt/Meta (e.g. Alt+Tab, Ctrl+Tab) stay native.
    if ((e.code !== 'Tab' && e.key !== 'Tab') || mods) return
    e.preventDefault()
    if (e.repeat) return
    e.stopImmediatePropagation()
    state = setOverviewHeld(state, true)
    update()
  }, true)
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab' && e.key !== 'Tab') return
    if (!state.holding) return
    e.preventDefault()
    // Releasing a held Tab hides the glance unless O pinned it.
    state = setOverviewHeld(state, false)
    update()
  }, true)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide()
  })
  return { update, hide }
}
