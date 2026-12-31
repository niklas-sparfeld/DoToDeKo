// Run lobby: list running and saved runs, create, rename, delete and join them.
import { portrait } from './party-map.js'
import { renderPlayerList } from './roster.js'
import { t, tn, LANGUAGE } from './i18n.js'
import { reasonText } from './messages.js'

const $ = (id) => document.getElementById(id)
function formatDate(ms) {
  try {
    return new Date(ms).toLocaleString(LANGUAGE, {
      year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours) return t('lobby.duration.hm', { h: hours, m: minutes })
  if (minutes) return t('lobby.duration.ms', { m: minutes, s: seconds })
  return t('lobby.duration.s', { s: seconds })
}

export function createLobby({ profile, onJoin }) {
  const dialog = $('lobby')
  const runningList = $('runningRuns')
  const savedList = $('savedRuns')
  const status = $('lobbyStatus')
  const createDialog = $('createRun')
  const createForm = $('createRunForm')
  const createStatus = $('createRunStatus')
  const openCreateButton = $('openCreateRun')
  const closeCreateButton = $('closeCreateRun')
  const cancelCreateButton = $('createRunCancel')
  const difficultySelect = $('newRunDifficulty')
  let difficulties = { normal: { health: 1 } }
  const nameInput = $('newRunName')
  const createButton = $('createRunButton')
  const logoutButton = $('logoutButton')
  let runs = []
  let authEnabled = false
  let poll = null
  let joining = null
  let creating = false
  $('campaignStartTitle').textContent = t('party.destination.ravine')

  function renderDifficulties() {
    const selected = difficultySelect.value || 'normal'
    difficultySelect.replaceChildren()
    for (const [key, value] of Object.entries(difficulties)) {
      const option = document.createElement('option')
      option.value = key
      option.textContent = t('lobby.difficultyOption', {
        name: t('difficulty.name.' + key, undefined, key[0].toUpperCase() + key.slice(1)),
        health: Math.round((value.health ?? 1) * 100),
        damage: Math.round((value.attack ?? 1) * 100),
      })
      difficultySelect.append(option)
    }
    difficultySelect.value = Object.hasOwn(difficulties, selected) ? selected : 'normal'
  }
  renderDifficulties()

  function setStatus(message = '') {
    const text = message ? reasonText(message, message) : ''
    status.textContent = text
    status.hidden = !text
  }
  function setCreateStatus(message = '') {
    const text = message ? reasonText(message, message) : ''
    createStatus.textContent = text
    createStatus.hidden = !text
  }
  function startPolling() {
    if (poll) return
    poll = setInterval(() => {
      if (!dialog.open || joining || creating) return
      refresh(true).catch(() => {})
    }, 3000)
  }
  function stopPolling() {
    if (!poll) return
    clearInterval(poll)
    poll = null
  }
  function stopJoin() {
    joining = null
    setStatus('')
    render()
  }
  async function api(path, options = {}) {
    const headers = { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers ?? {}) }
    const response = await fetch(path, { ...options, headers })
    if (response.status === 401) {
      location.reload()
      throw new Error('Login required')
    }
    return response
  }
  function syncCreate() {
    const disabled = !!joining || !!creating
    for (const element of createForm.elements) element.disabled = disabled
  }

  function openCreate() {
    const art = $('campaignStartArt')
    if (!art.firstChild) art.append(portrait('ravine'))
    setCreateStatus('')
    syncCreate()
    if (!createDialog.open) createDialog.showModal()
  }
  function closeCreate() {
    if (!createDialog.open) return
    createDialog.close()
  }
  function onDialogClose() {
    if (joining) setStatus('')
  }
  openCreateButton.onclick = openCreate
  closeCreateButton.onclick = closeCreate
  cancelCreateButton.onclick = closeCreate
  createDialog.addEventListener('cancel', event => {
    if (creating) {
      event.preventDefault()
      return
    }
  })
  createDialog.addEventListener('close', onDialogClose)

  async function refresh(quiet = false) {
    if (!quiet) setStatus(t('lobby.loadingRuns'))
    try {
      const response = await api('/runs')
      if (!response.ok) throw new Error(t('lobby.couldNotLoadRuns'))
      const data = await response.json()
      runs = Array.isArray(data.runs) ? data.runs : []
      authEnabled = !!data.auth
      if (data.difficulties && typeof data.difficulties === 'object') {
        difficulties = data.difficulties
        renderDifficulties()
      }
      if (!quiet && !joining) setStatus('')
      render()
    } catch (error) {
      if (!quiet) setStatus(error.message || t('lobby.couldNotLoadRuns'))
      throw error
    }
  }
  function runCard(run, running) {
    const card = document.createElement('article')
    card.className = 'run-card' + (running ? ' running' : '')

    const main = document.createElement('div')
    main.className = 'run-main'
    const top = document.createElement('div')
    top.className = 'run-top'
    const name = document.createElement('strong')
    name.textContent = run.name
    const badge = document.createElement('span')
    const waiting = running && run.active === false
    badge.className = 'run-badge ' + (running && !waiting ? 'live' : waiting ? 'waiting' : 'idle')
    badge.textContent = running
      ? t(waiting ? 'lobby.badgeWaiting' : 'lobby.badgeRunning', { players: tn('common.players', run.players) })
      : t('lobby.stopped')
    top.append(name, badge)

    const mode = document.createElement('div')
    mode.className = 'run-mode'
    const location = run.destination ? t('party.destination.' + run.destination) : t('party.stage')
    const variant = run.destination === 'endless' && run.variant
      ? t('party.destination.' + run.variant, undefined, '') : ''
    mode.textContent = [location, variant, run.stage !== 'map' && t('party.stage.' + run.stage),
      t('difficulty.name.' + run.difficulty)].filter(Boolean).join(' · ')

    const meta = document.createElement('div')
    meta.className = 'run-meta'
    const fields = [
      [t('lobby.started'), formatDate(run.createdAt)],
      ...(running ? [] : [[t('lobby.createdBy'), run.createdBy || t('lobby.unknown')]]),
      [t('lobby.lastPlayed'), formatDate(run.lastPlayedAt)],
      ...(running ? [] : [[t('lobby.lastPlayedBy'), run.lastPlayedBy || t('lobby.unknown')]]),
      [t('lobby.runTime'), formatDuration(run.playedMs)],
    ]
    for (const [label, value] of fields) {
      const item = document.createElement('span')
      const key = document.createElement('b')
      key.textContent = label
      item.append(key, document.createTextNode(value))
      meta.append(item)
    }
    main.append(top, mode, meta)
    if (running && run.roster?.length) {
      const roster = document.createElement('ul')
      roster.className = 'player-list run-roster'
      roster.setAttribute('aria-label', t('lobby.playersInRun'))
      renderPlayerList(roster, run.roster)
      main.append(roster)
    }

    const actions = document.createElement('div')
    actions.className = 'run-actions'
    const join = document.createElement('button')
    join.className = 'primary'
    join.textContent = t(running ? 'lobby.join' : 'lobby.continue')
    join.disabled = !!joining
    join.onclick = () => joinRun(run)
    const rename = document.createElement('button')
    rename.textContent = t('lobby.rename')
    rename.disabled = !!joining
    rename.onclick = () => renameRun(run)
    const remove = document.createElement('button')
    remove.className = 'danger'
    remove.textContent = t('lobby.delete')
    remove.disabled = !!joining
    remove.onclick = () => deleteRun(run)
    actions.append(join, rename, remove)
    card.append(main, actions)
    return card
  }
  function render() {
    logoutButton.hidden = !authEnabled
    syncCreate()
    const running = runs.filter(run => run.players > 0)
    const saved = runs.filter(run => run.players === 0)
    runningList.replaceChildren()
    savedList.replaceChildren()
    if (running.length) {
      for (const run of running) runningList.append(runCard(run, true))
    } else {
      const empty = document.createElement('p')
      empty.className = 'run-empty'
      empty.textContent = t('lobby.nobodyPlaying')
      runningList.append(empty)
    }
    if (saved.length) {
      for (const run of saved) savedList.append(runCard(run, false))
    } else {
      const empty = document.createElement('p')
      empty.className = 'run-empty'
      empty.textContent = t('lobby.noSavedRuns')
      savedList.append(empty)
    }
  }
  function joinRun(run) {
    if (joining || creating) return
    const runId = typeof run === 'string' ? run : run.id
    joining = runId
    if (createDialog.open) createDialog.close()
    setStatus(t('lobby.joining'))
    render()
    onJoin(runId, typeof run === 'string' ? null : run)
  }
  async function renameRun(run) {
    const input = window.prompt(t('lobby.renamePrompt'), run.name)
    if (input == null) return
    const name = input.trim()
    if (!name) return setStatus(t('lobby.nameEmpty'))
    try {
      const response = await api('/runs/' + encodeURIComponent(run.id), {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      })
      if (!response.ok) throw new Error(await response.text() || t('lobby.couldNotRename'))
      setStatus('')
      await refresh(true)
    } catch (error) {
      setStatus(error.message || t('lobby.couldNotRename'))
    }
  }
  async function deleteRun(run) {
    if (!window.confirm(t('lobby.deleteConfirm', { name: run.name }))) return
    try {
      const response = await api('/runs/' + encodeURIComponent(run.id), { method: 'DELETE' })
      if (!response.ok) throw new Error(await response.text() || t('lobby.couldNotDelete'))
      setStatus('')
      await refresh(true)
    } catch (error) {
      setStatus(error.message || t('lobby.couldNotDelete'))
    }
  }
  createForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (creating || joining) return
    creating = true
    setCreateStatus('')
    setStatus(t('lobby.creating'))
    render()
    try {
      const body = {
        mode: 'campaign', difficulty: difficultySelect.value,
        name: nameInput.value.trim(), player: profile.nickname(),
      }
      const response = await api('/runs', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(await response.text() || t('lobby.couldNotCreate'))
      const run = await response.json()
      nameInput.value = ''
      creating = false
      setStatus('')
      setCreateStatus('')
      joinRun(run)
    } catch (error) {
      creating = false
      setStatus('')
      setCreateStatus(error.message || t('lobby.couldNotCreate'))
      render()
    }
  })
  logoutButton.onclick = async () => {
    try {
      await fetch('/logout', { method: 'POST' })
    } finally {
      location.href = '/'
    }
  }
  dialog.addEventListener('cancel', (event) => event.preventDefault())

  function open({ message = '' } = {}) {
    joining = null
    creating = false
    setStatus(message)
    setCreateStatus('')
    render()
    if (!dialog.open) dialog.showModal()
    startPolling()
    refresh(true).catch(() => {
      if (!joining) setStatus(t('lobby.couldNotLoadRunsConnection'))
    })
  }
  function close() {
    stopPolling()
    if (createDialog.open) createDialog.close()
    joining = null
    creating = false
    setStatus('')
    setCreateStatus('')
    if (dialog.open) dialog.close()
  }
  return {
    open,
    close,
    fail(message) {
      if (!dialog.open) return
      stopJoin()
      setStatus(message)
      refresh(true).catch(() => {})
    },
    isJoining: () => !!joining,
    isOpen: () => dialog.open,
  }
}
