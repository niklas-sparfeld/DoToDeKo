import { renderPlayerList, rosterKey, playerName } from './roster.js'

const $ = (id) => document.getElementById(id)

// In-game player overview fed by run.roster from the latest snapshot. Hold Tab
// to show everyone's role, presence and per-world kill stats.
export function createOverview(app, send, toast) {
  const panel = $('rosterPanel')
  const list = $('rosterList')
  const count = $('rosterCount')
  let lastKey
  let visible = false, pressed, incoming

  function button(row, label, action) {
    const el = document.createElement('button')
    el.textContent = label
    el.disabled = !app.online
    el.onclick = action
    row.append(el)
  }

  const modalOpen = () => !!document.querySelector('dialog[open]')
  const typing = (el) =>
    !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

  function update() {
    const g = app.g
    const roster = g?.run?.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const request = roster.find(p => p.seat === me?.swapFrom)
    if (request && incoming !== request.seat)
      toast(playerName(request) + ' wants to swap roles · Tab to respond')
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
    renderPlayerList(list, roster, { seat: app.seat, stats: true })
    const rows = [...list.children]
    for (const [index, member] of roster.entries()) {
      const row = rows[index]
      const target = member.seat
      const type = g.party.find(p => p.player === target)?.type
      const actions = document.createElement('div')
      actions.className = 'party-actions'
      if (target === app.seat && !g.camp) {
        button(actions, 'Change role', () => { hide(); $('role').click() })
      } else if (target !== app.seat && member.deployed && member.online && !g.camp &&
          (member.bot || me?.deployed) && request !== member) {
        const pending = member.swapFrom === app.seat
        button(actions, member.bot ? 'Take over' : pending ? 'Requested' : 'Request swap',
          () => send('swapRole', null, { target, type }))
        if (pending) actions.lastChild.disabled = true
      }
      if (member.bot) button(actions, 'Remove', () => send('removeBot', null, { target }))
      if (actions.childElementCount) row.insertBefore(actions, row.querySelector('.player-stats'))
    }
    for (let n = roster.length; n < Math.max(4, roster.length + 1); n++) {
      const row = document.createElement('li')
      row.className = 'party-vacancy'
      row.textContent = 'Open slot'
      button(row, '+ Add AI', () => send('addBot'))
      list.append(row)
    }
    panel.querySelector('.party-request')?.remove()
    if (request) {
      const row = document.createElement('div')
      row.className = 'party-request'
      row.textContent = playerName(request) + ' offers ' + request.role + ' for ' + me.role
      for (const accept of [true, false])
        button(row, accept ? 'Accept' : 'Decline',
          () => send('answerSwap', null, { target: request.seat, accept }))
      list.before(row)
      panel.scrollTop = 0
    }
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
    // Tab is not reserved by the browser when the page handles keydown; OS and
    // browser shortcuts with Ctrl/Alt/Meta (e.g. Alt+Tab, Ctrl+Tab) stay native.
    if ((e.code !== 'Tab' && e.key !== 'Tab') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
    if (!app.g || modalOpen() || typing(document.activeElement)) return
    e.preventDefault()
    if (e.repeat) return
    pressed = performance.now()
    visible = !visible
    if (visible && document.pointerLockElement) document.exitPointerLock()
    update()
  }, true)
  document.addEventListener('keyup', (e) => {
    if (e.code !== 'Tab' && e.key !== 'Tab') return
    if (!visible) return
    e.preventDefault()
    // A tap pins the controls open. Holding Tab still gives a quick glance.
    if (performance.now() - pressed > 300) hide()
  }, true)
  window.addEventListener('blur', hide)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide()
  })
  return { update, hide }
}
