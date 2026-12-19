import { renderPlayerDashboard, rosterKey, playerName } from './roster.js'

const $ = (id) => document.getElementById(id)

// Read-only in-battle stats dashboard fed by run.roster from the latest
// snapshot. Hold Tab for a quick glance; tap Tab or click the player count to pin it.
export function createOverview(app, toast) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey
  let visible = false, pressed, incoming, subgroupTab = false

  const modalOpen = () => !!document.querySelector('dialog[open]')
  const typing = (el) =>
    !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

  function update() {
    const g = app.g
    const roster = g?.run?.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const request = roster.find(p => p.seat === me?.swapFrom)
    if (request && incoming !== request.seat)
      toast(playerName(request) + ' wants to swap roles · Open deployment to respond')
    incoming = request?.seat
    if (!g || !visible || modalOpen()) {
      panel.hidden = true
      lastKey = undefined
      return
    }
    const world = g.run?.world ?? 1
    const key = rosterKey(roster, app.seat, app.online, world)
    panel.hidden = false
    panel.classList.toggle('offline', !app.online)
    if (key === lastKey) return
    lastKey = key
    const players = roster.length + (roster.length === 1 ? ' player' : ' players')
    count.textContent = (app.online ? players : 'Reconnecting…') + ' · World ' + world
    renderPlayerDashboard(list, roster, { seat: app.seat })
    panel.scrollTop = 0
  }
  function hide() {
    if (!visible) return
    visible = false
    update()
  }
  $('closeParty').onclick = hide
  $('players').onclick = () => { visible = !visible; update() }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && visible) return hide()
    if (!app.g || modalOpen() || typing(document.activeElement)) return
    const mods = e.ctrlKey || e.altKey || e.metaKey || e.shiftKey
    // Builder Tab cycles tower subgroups when a mixed tower selection is active.
    const towers = app.selection?.kind === 'towers' ? app.selection.towers : []
    if ((e.code === 'Tab' || e.key === 'Tab') && !mods && !app.hero &&
        new Set(towers.map(t => t.type)).size > 1) {
      subgroupTab = true
      return
    }
    subgroupTab = false
    if ((e.code === 'KeyO' || e.key.toLowerCase() === 'o') && !mods) {
      e.preventDefault()
      if (e.repeat) return
      visible = !visible
      if (visible && document.pointerLockElement) document.exitPointerLock()
      update()
      return
    }
    // Tab is not reserved by the browser when the page handles keydown; OS and
    // browser shortcuts with Ctrl/Alt/Meta (e.g. Alt+Tab, Ctrl+Tab) stay native.
    if ((e.code !== 'Tab' && e.key !== 'Tab') || mods) return
    e.preventDefault()
    if (e.repeat) return
    pressed = performance.now()
    visible = !visible
    if (visible && document.pointerLockElement) document.exitPointerLock()
    update()
  }, true)
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab' && e.key !== 'Tab') return
    if (subgroupTab) {
      subgroupTab = false
      return
    }
    if (!visible) return
    e.preventDefault()
    // A tap pins the dashboard open. Holding Tab still gives a quick glance.
    if (performance.now() - pressed > 300) hide()
  }, true)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide()
  })
  return { update, hide }
}
