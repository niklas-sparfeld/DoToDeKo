import { renderPlayerList, rosterKey } from './roster.js'

const $ = (id) => document.getElementById(id)

// In-game player overview fed by run.roster from the latest snapshot.
export function createOverview(app) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey

  function update() {
    const g = app.g
    if (!g) {
      panel.hidden = true
      lastKey = undefined
      return
    }
    const roster = g.run?.roster ?? []
    const key = rosterKey(roster, app.seat, app.online)
    panel.hidden = false
    panel.classList.toggle('offline', !app.online)
    if (key === lastKey) return
    lastKey = key
    count.textContent = app.online
      ? roster.length + (roster.length === 1 ? ' player' : ' players')
      : 'Reconnecting…'
    renderPlayerList(list, roster, { seat: app.seat })
  }
  return { update }
}
