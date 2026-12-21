// Pre-run waiting room: reserve or fill seats with players and AI, then start.
import { renderPlayerList, rosterKey, playerName } from './roster.js'
import { modeNames, areas } from './draft.js'

const $ = (id) => document.getElementById(id)

export function createRoom(app, { send, onLeave, beforeStart = null }) {
  const dialog = $('room')
  const list = $('roomSlots')
  const title = $('roomTitle')
  const meta = $('roomMeta')
  const badge = $('roomBadge')
  const hint = $('roomHint')
  const readyButton = $('roomReady')
  const startButton = $('roomStart')
  const leaveButton = $('roomLeave')
  let latest = null
  let lastKey

  function button(row, label, action, className) {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = label
    if (className) el.className = className
    el.disabled = !app.online
    el.onclick = action
    row.append(el)
    return el
  }

  function render(snapshot) {
    const run = snapshot.run
    const roster = run.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const connected = roster.filter(p => p.online && !p.bot)
    const allReady = connected.length > 0 && connected.every(p => p.ready)
    const notReady = connected.filter(p => !p.ready)

    title.textContent = run.name
    const difficulty = run.difficulty && run.difficulty !== 'normal'
      ? ' · ' + run.difficulty[0].toUpperCase() + run.difficulty.slice(1) : ''
    const frontier = run.mode === 'journey' && run.frontier ? ' · Frontier ' + run.frontier : ''
    const worldLabel = run.worldName ?? (run.mode === 'endless' ? areas[run.area] ?? run.area : '')
    const world = run.mode !== 'camp' && worldLabel ? ' · ' + worldLabel : ''
    meta.textContent = (modeNames[run.mode] ?? run.mode) + world + difficulty + frontier
    badge.textContent = app.online
      ? 'Waiting room · ' + connected.length + (connected.length === 1 ? ' player' : ' players')
      : 'Reconnecting…'
    badge.className = 'run-badge ' + (app.online ? 'idle' : 'waiting')

    renderPlayerList(list, roster, { seat: app.seat })
    const rows = [...list.children]
    for (const [index, member] of roster.entries()) {
      const row = rows[index]
      const actions = document.createElement('div')
      actions.className = 'room-actions'
      if (member.bot) {
        button(actions, 'Remove AI', () => send('removeBot', null, { target: member.seat }))
      } else if (member.waiting) {
        button(actions, 'AI fills in', () => send('addBot', null, { target: member.seat }))
      }
      if (actions.childElementCount) row.append(actions)
    }
    // Keep enough visible chairs that adding AI is always one obvious click away.
    for (let n = roster.length; n < Math.max(4, roster.length + 1); n++) {
      const row = document.createElement('li')
      row.className = 'party-vacancy room-vacancy'
      const label = document.createElement('span')
      label.textContent = 'Open slot'
      row.append(label)
      button(row, '+ Add AI', () => send('addBot'), 'room-add-ai')
      list.append(row)
    }

    readyButton.hidden = !me || me.bot || !me.online
    readyButton.textContent = me?.ready ? 'Not ready' : 'I am ready'
    readyButton.disabled = !app.online
    readyButton.onclick = () => send('ready', null, { ready: !me?.ready })
    startButton.textContent = run.started ? 'Continue run' : 'Start run'
    startButton.disabled = !app.online || !allReady
    startButton.onclick = () => {
      if (beforeStart) beforeStart(() => send('startRun'), latest)
      else send('startRun')
    }
    startButton.title = allReady ? '' : 'Everyone present must be ready first'
    hint.textContent = !app.online
      ? 'Reconnecting to the room…'
      : !connected.length
        ? 'Waiting for the first player to connect.'
        : allReady
          ? 'Everyone present is ready. AI companions do not need to ready up.'
          : 'Waiting for ' + notReady.map(playerName).join(', ') + ' to ready up.'
    hint.className = 'room-hint' + (allReady && app.online ? ' ready' : '')
  }

  function update(snapshot) {
    latest = snapshot
    const run = snapshot.run
    if (!run || run.active !== false) {
      close()
      return
    }
    if (!dialog.open) dialog.showModal()
    const key = rosterKey(run.roster ?? [], app.seat, app.online, snapshot.world) +
      JSON.stringify([run.id, run.name, run.mode, run.area, run.worldId, run.worldName, run.difficulty, run.frontier, run.started, snapshot.world])
    if (key === lastKey) return
    lastKey = key
    render(snapshot)
  }
  function offline() {
    if (!latest || !dialog.open) return
    lastKey = undefined
    render(latest)
  }
  function close() {
    lastKey = undefined
    if (dialog.open) dialog.close()
  }
  dialog.addEventListener('cancel', (event) => event.preventDefault())
  leaveButton.onclick = () => onLeave()
  return { update, offline, close, isOpen: () => dialog.open }
}
