import { renderPlayerList, rosterKey } from './roster.js'

const $ = (id) => document.getElementById(id)

// In-game player overview fed by run.roster from the latest snapshot. Hold Tab
// to show everyone's role, presence and per-world kill stats.
export function createOverview(app) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey
  let held = false

  const modalOpen = () => !!document.querySelector('dialog[open]') || document.body.classList.contains('map-open')
  const typing = (el) =>
    !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

  function update() {
    const g = app.g
    if (!g || !held || modalOpen()) {
      panel.hidden = true
      lastKey = undefined
      return
    }
    const roster = g.run?.roster ?? []
    const world = g.run?.world ?? 1
    const key = rosterKey(roster, app.seat, app.online, world)
    panel.hidden = false
    panel.classList.toggle('offline', !app.online)
    if (key === lastKey) return
    lastKey = key
    const players = roster.length + (roster.length === 1 ? ' player' : ' players')
    count.textContent = (app.online ? players : 'Reconnecting…') + ' · World ' + world
    renderPlayerList(list, roster, { seat: app.seat, stats: true })
  }
  function hide() {
    if (!held) return
    held = false
    update()
  }
  document.addEventListener('keydown', (e) => {
    // Tab is not reserved by the browser when the page handles keydown; OS and
    // browser shortcuts with Ctrl/Alt/Meta (e.g. Alt+Tab, Ctrl+Tab) stay native.
    if ((e.code !== 'Tab' && e.key !== 'Tab') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    if (!app.g || modalOpen() || typing(document.activeElement)) return
    e.preventDefault()
    if (!held) {
      held = true
      update()
    }
  }, true)
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab' && e.key !== 'Tab') return
    if (!held) return
    e.preventDefault()
    hide()
  }, true)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide()
  })
  return { update, hide }
}
