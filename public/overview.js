import { renderPlayerDashboard, rosterKey, playerName } from './roster.js'
import { hasKeyboardFocus, isEditableTarget } from './keyboard.js'
import { t, tn, localeVersion } from './i18n.js'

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
// snapshot. Hold Tab for a quick glance as a hero; O or the player count pins it.
export function createOverview(app, toast) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey
  let state = createOverviewState()
  let incoming, subgroupTab = false

  const modalOpen = () => !!document.querySelector('dialog[open]')

  function update() {
    const g = app.g
    const roster = g?.run?.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const request = roster.find(p => p.seat === me?.swapFrom)
    if (request && incoming !== request.seat)
      toast(t('overview.swapRequest', { name: playerName(request) }))
    incoming = request?.seat
    if (!g || !overviewVisible(state) || modalOpen()) {
      panel.hidden = true
      lastKey = undefined
      return
    }
    const world = g.run?.world ?? 1
    const key = rosterKey(roster, app.seat, app.online, world) + '|' + localeVersion()
    panel.hidden = false
    panel.classList.toggle('offline', !app.online)
    if (key === lastKey) return
    lastKey = key
    const players = tn('overview.players', roster.length)
    count.textContent = (app.online ? players : t('overview.reconnecting')) + t('overview.world', { world })
    renderPlayerDashboard(list, roster, { seat: app.seat })
    panel.scrollTop = 0
  }
  function hide() {
    if (!overviewVisible(state)) return
    state = clearOverviewState(state)
    update()
  }
  $('closeParty').onclick = hide
  $('players').onclick = () => {
    state = toggleOverviewPinned(state)
    update()
  }
  document.addEventListener('keydown', (e) => {
    const active = document.activeElement
    if (!app.g || modalOpen() || isEditableTarget(active)) return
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
    // Builder Tab belongs to tower subgroups; O pins the stats dashboard.
    if ((e.code === 'Tab' || e.key === 'Tab') && !mods && !app.hero) {
      subgroupTab = true
      return
    }
    subgroupTab = false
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
    if (!app.hero) return
    state = setOverviewHeld(state, true)
    if (document.pointerLockElement) document.exitPointerLock()
    update()
  }, true)
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab' && e.key !== 'Tab') return
    if (subgroupTab) {
      subgroupTab = false
      return
    }
    if (!app.hero || !state.holding) return
    e.preventDefault()
    // Releasing a held Tab hides the glance unless O or the player count pinned it.
    state = setOverviewHeld(state, false)
    update()
  }, true)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide()
  })
  return { update, hide }
}
