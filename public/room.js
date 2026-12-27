// Pre-run waiting room: reserve or fill seats with players and AI, then start.
import { isSprengplatz } from './world-policy.js'
import { renderPlayerList, rosterKey, playerName, displayRole } from './roster.js'
import { modeNames, areas } from './draft.js'
import { t, tn, content } from './i18n.js'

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
    const range = isSprengplatz(snapshot)
    dialog.querySelector('.dialog-note').hidden = range
    const roster = run.roster ?? []
    const me = roster.find(p => p.seat === app.seat)
    const connected = roster.filter(p => p.online && !p.bot)
    const allReady = connected.length > 0 && connected.every(p => p.ready)
    const notReady = connected.filter(p => !p.ready)

    title.textContent = run.name
    const difficulty = run.difficulty && run.difficulty !== 'normal'
      ? ' · ' + t('difficulty.name.' + run.difficulty, undefined, run.difficulty[0].toUpperCase() + run.difficulty.slice(1)) : ''
    const frontier = run.mode === 'journey' && run.frontier ? t('room.frontier', { frontier: run.frontier }) : ''
    const worldLabel = run.worldId && run.worldName
      ? content('world', run.worldId, 'name', run.worldName)
      : run.mode === 'endless' ? areas[run.area] ?? run.area : ''
    const world = run.mode !== 'camp' && worldLabel ? ' · ' + worldLabel : ''
    meta.textContent = (modeNames[run.mode] ?? run.mode) + world + difficulty + frontier
    badge.textContent = app.online
      ? t('room.badgeWaiting', { players: tn('common.players', connected.length) })
      : t('room.reconnecting')
    badge.className = 'run-badge ' + (app.online ? 'idle' : 'waiting')

    renderPlayerList(list, roster, { seat: app.seat })
    const rows = [...list.children]
    for (const [index, member] of roster.entries()) {
      const row = rows[index]
      const actions = document.createElement('div')
      actions.className = 'room-actions'
      if (member.bot) {
        button(actions, t('room.removeAi'), () => send('removeBot', null, { target: member.seat }))
      } else if (!range && member.waiting) {
        button(actions, t('room.aiFillsIn'), () => send('addBot', null, { target: member.seat }))
      }
      if (actions.childElementCount) row.append(actions)
    }
    // Keep enough visible chairs that adding AI is always one obvious click away.
    for (let n = roster.length; !range && n < Math.max(4, roster.length + 1); n++) {
      const row = document.createElement('li')
      row.className = 'party-vacancy room-vacancy'
      const label = document.createElement('span')
      label.textContent = t('room.openSlot')
      row.append(label)
      button(row, t('room.addAi'), () => send('addBot'), 'room-add-ai')
      list.append(row)
    }

    readyButton.hidden = !me || me.bot || !me.online
    readyButton.textContent = t(me?.ready ? 'room.notReady' : 'room.ready')
    readyButton.disabled = !app.online
    readyButton.onclick = () => send('ready', null, { ready: !me?.ready })
    startButton.textContent = t(run.started ? 'room.continueRun' : 'room.startRun')
    startButton.disabled = !app.online || !allReady
    startButton.onclick = () => {
      if (beforeStart) beforeStart(() => send('startRun'), latest)
      else send('startRun')
    }
    startButton.title = allReady ? '' : t('room.mustReady')
    hint.textContent = !app.online
      ? t('room.reconnectingRoom')
      : !connected.length
        ? t('room.waitingFirst')
        : allReady
          ? t(range ? 'room.rangeReady' : 'room.allReady')
          : t('room.waitingPlayers', { names: notReady.map(playerName).join(', ') })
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
