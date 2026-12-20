// Run lobby: list running and saved runs, create, rename, delete and join them.
import { renderPlayerList } from './roster.js'
import { skinName } from './skins.js'

const $ = (id) => document.getElementById(id)
const modeLabels = {
  journey: 'Journey',
  endless: 'Endless',
  camp: 'Timberwatch',
}
const worldLabels = {
  ravine: 'The Ravine',
  'mosswood-pass': 'Mosswood Pass',
  'old-foundry': 'The Old Foundry',
  'sunken-road': 'The Sunken Road',
  timberwatch: 'Timberwatch',
  'rime-cut': 'Rime Cut',
  halyards: 'The Halyards',
  'ferry-bell': 'The Ferry Bell',
  'lamp-house': 'The Lamp House',
  'blind-end': 'The Blind End',
}
const modeHints = {
  journey: 'Choose Builder or Blueprint (Factorio style) in deployment. Recover plans and meet the Wardens.',
  endless: 'Choose a world and keep playing through escalating waves.',
  camp: 'Riflemen · 5 vs 5 · Fight over three flags.',
}
const worldHints = {
  ravine: 'Defend the ravine floor from the ridges on both sides.',
  'mosswood-pass': 'Build together against increasingly tough waves.',
  'old-foundry': 'Hold the wooded ridge and defend the Old Foundry.',
  'sunken-road': 'Escort your creeps and break the enemy nexus.',
  timberwatch: 'Riflemen · 5 vs 5 · Fight over three flags.',
  'rime-cut': 'Pair Frost with Ember and stop the shielded officer at the winch.',
  halyards: 'Raise barricades, hold the flags and keep a road open.',
  'ferry-bell': 'Raise the ferry flag and destroy the red nexus.',
  'lamp-house': 'Stop runners at the three shutters and keep the fire lit.',
  'blind-end': 'Hold the hearth at the bell and break the Snuffer’s three pins.',
}

function formatDate(ms) {
  try {
    return new Date(ms).toLocaleString([], {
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
  if (hours) return hours + 'h ' + minutes + 'm'
  if (minutes) return minutes + 'm ' + seconds + 's'
  return seconds + 's'
}

export function createLobby({ profile, onJoin, onIntro = null }) {
  const dialog = $('lobby')
  const runningList = $('runningRuns')
  const savedList = $('savedRuns')
  const status = $('lobbyStatus')
  const modeSelect = $('newRunMode')
  const worldField = $('newRunWorldField')
  const worldSelect = $('newRunWorld')
  const difficultySelect = $('newRunDifficulty')
  let difficulties = { normal: { health: 1 } }
  const modeHint = $('newRunHint')
  const nameInput = $('newRunName')
  const blueprintHint = $('newRunBlueprintHint')
  const blueprintCheck = $('newRunBlueprint')
  const createForm = $('createRunForm')
  const createButton = $('createRunButton')
  const profileButton = $('profileButton')
  const logoutButton = $('logoutButton')
  let runs = []
  let authEnabled = false
  let poll = null
  let joining = null
  let creating = false

  for (const mode of Object.keys(modeLabels)) {
    const option = document.createElement('option')
    option.value = mode
    option.textContent = modeLabels[mode]
    modeSelect.append(option)
  }
  function renderWorlds(worlds) {
    const selected = worldSelect.value
    worldSelect.replaceChildren()
    for (const world of worlds) {
      if (!world?.id) continue
      const option = document.createElement('option')
      option.value = world.id
      option.textContent = world.name ?? worldLabels[world.id] ?? world.id
      worldSelect.append(option)
    }
    if ([...worldSelect.options].some(option => option.value === selected)) worldSelect.value = selected
  }
  renderWorlds(Object.entries(worldLabels).map(([id, name]) => ({ id, name })))
  const allowsBlueprint = () => modeSelect.value === 'endless' && worldSelect.value !== 'timberwatch'
  function syncMode() {
    const endless = modeSelect.value === 'endless'
    worldField.hidden = !endless
    const available = allowsBlueprint()
    $('newRunBlueprintField').hidden = !endless
    blueprintCheck.disabled = !available || !!joining || creating
    if (!available) blueprintCheck.checked = false
    blueprintHint.textContent = !available ? 'Timberwatch is Rifleman only'
      : blueprintCheck.checked ? 'Choose Blueprint in deployment' : 'Paint towers and copy layouts'
    worldSelect.disabled = !endless || !!joining || creating
    modeHint.textContent = endless
      ? worldHints[worldSelect.value] ?? modeHints.endless
      : modeHints[modeSelect.value] ?? ''
  }
  modeSelect.onchange = syncMode
  worldSelect.onchange = syncMode
  blueprintCheck?.addEventListener('change', syncMode)
  syncMode()
  function renderDifficulties() {
    const selected = difficultySelect.value || 'normal'
    difficultySelect.replaceChildren()
    for (const [key, value] of Object.entries(difficulties)) {
      const option = document.createElement('option')
      option.value = key
      option.textContent = key[0].toUpperCase() + key.slice(1) + ' · ' +
        Math.round((value.health ?? 1) * 100) + '% enemy HP · ' +
        Math.round((value.attack ?? 1) * 100) + '% damage'
      difficultySelect.append(option)
    }
    difficultySelect.value = Object.hasOwn(difficulties, selected) ? selected : 'normal'
  }
  renderDifficulties()

  function setStatus(message = '') {
    status.textContent = message
    status.hidden = !message
  }
  function updateProfile() {
    const skin = profile.skin?.() ? skinName(profile.skin()) : ''
    profileButton.textContent = 'Player: ' + (profile.nickname() || 'Unnamed') +
      (skin ? ' · ' + skin : '') + ' · Change'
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
  async function refresh(quiet = false) {
    if (!quiet) setStatus('Loading runs…')
    try {
      const response = await api('/runs')
      if (!response.ok) throw new Error('Could not load runs')
      const data = await response.json()
      runs = Array.isArray(data.runs) ? data.runs : []
      authEnabled = !!data.auth
      if (data.difficulties && typeof data.difficulties === 'object') {
        difficulties = data.difficulties
        renderDifficulties()
      }
      if (Array.isArray(data.worlds) && data.worlds.length) {
        renderWorlds(data.worlds)
        syncMode()
      }
      if (!quiet && !joining) setStatus('')
      render()
    } catch (error) {
      if (!quiet) setStatus(error.message || 'Could not load runs')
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
      ? (waiting ? 'Waiting room · ' : 'Running · ') + run.players + (run.players === 1 ? ' player' : ' players')
      : 'Stopped'
    top.append(name, badge)

    const mode = document.createElement('div')
    mode.className = 'run-mode'
    const difficulty = run.difficulty && run.difficulty !== 'normal'
      ? ' · ' + run.difficulty[0].toUpperCase() + run.difficulty.slice(1) : ''
    const world = run.mode === 'endless'
      ? ' · ' + (run.worldName ?? worldLabels[run.worldId] ?? worldLabels[run.area] ?? run.area) : ''
    mode.textContent = (modeLabels[run.mode] ?? run.mode) + world + difficulty +
      (run.blueprint ? ' · Blueprint Builder' : '') +
      (run.mode === 'journey' && run.frontier ? ' · Frontier ' + run.frontier : '')

    const meta = document.createElement('div')
    meta.className = 'run-meta'
    const fields = [
      ['Started', formatDate(run.createdAt)],
      ...(running ? [] : [['Created by', run.createdBy || 'Unknown']]),
      ['Last played', formatDate(run.lastPlayedAt)],
      ...(running ? [] : [['Last played by', run.lastPlayedBy || 'Unknown']]),
      ['Run time', formatDuration(run.playedMs)],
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
      roster.setAttribute('aria-label', 'Players in this run')
      renderPlayerList(roster, run.roster)
      main.append(roster)
    }

    const actions = document.createElement('div')
    actions.className = 'run-actions'
    const join = document.createElement('button')
    join.className = 'primary'
    join.textContent = running ? 'Join' : 'Continue'
    join.disabled = !!joining
    join.onclick = () => joinRun(run.id)
    const rename = document.createElement('button')
    rename.textContent = 'Rename'
    rename.disabled = !!joining
    rename.onclick = () => renameRun(run)
    const remove = document.createElement('button')
    remove.className = 'danger'
    remove.textContent = 'Delete'
    remove.disabled = !!joining
    remove.onclick = () => deleteRun(run)
    actions.append(join, rename, remove)
    card.append(main, actions)
    return card
  }
  function render() {
    updateProfile()
    logoutButton.hidden = !authEnabled
    createButton.disabled = !!joining || creating
    modeSelect.disabled = !!joining || creating
    syncMode()
    nameInput.disabled = !!joining || creating
    const running = runs.filter(run => run.players > 0)
    const saved = runs.filter(run => run.players === 0)
    runningList.replaceChildren()
    savedList.replaceChildren()
    if (running.length) {
      for (const run of running) runningList.append(runCard(run, true))
    } else {
      const empty = document.createElement('p')
      empty.className = 'run-empty'
      empty.textContent = 'Nobody is playing right now.'
      runningList.append(empty)
    }
    if (saved.length) {
      for (const run of saved) savedList.append(runCard(run, false))
    } else {
      const empty = document.createElement('p')
      empty.className = 'run-empty'
      empty.textContent = 'No stopped runs yet. Create one above.'
      savedList.append(empty)
    }
  }
  function joinRun(runId) {
    if (joining || creating) return
    joining = runId
    setStatus('Joining run…')
    render()
    onJoin(runId)
  }
  async function renameRun(run) {
    const input = window.prompt('Rename run', run.name)
    if (input == null) return
    const name = input.trim()
    if (!name) return setStatus('Run name cannot be empty')
    try {
      const response = await api('/runs/' + encodeURIComponent(run.id), {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      })
      if (!response.ok) throw new Error(await response.text() || 'Could not rename run')
      setStatus('')
      await refresh(true)
    } catch (error) {
      setStatus(error.message || 'Could not rename run')
    }
  }
  async function deleteRun(run) {
    if (!window.confirm('Delete "' + run.name + '"? This cannot be undone.')) return
    try {
      const response = await api('/runs/' + encodeURIComponent(run.id), { method: 'DELETE' })
      if (!response.ok) throw new Error(await response.text() || 'Could not delete run')
      setStatus('')
      await refresh(true)
    } catch (error) {
      setStatus(error.message || 'Could not delete run')
    }
  }
  createForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (creating || joining) return
    creating = true
    setStatus('Creating run…')
    render()
    try {
      const body = {
        mode: modeSelect.value, difficulty: difficultySelect.value,
        name: nameInput.value.trim(), player: profile.nickname(),
      }
      if (modeSelect.value === 'endless') {
        body.world = worldSelect.value
        if (allowsBlueprint() && blueprintCheck.checked) body.blueprint = true
      }
      const response = await api('/runs', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(await response.text() || 'Could not create run')
      const run = await response.json()
      nameInput.value = ''
      creating = false
      joinRun(run.id)
    } catch (error) {
      creating = false
      setStatus(error.message || 'Could not create run')
      render()
    }
  })
  profileButton.onclick = () => profile.open({ optional: true, onDone: updateProfile })
  $('watchIntro').hidden = !onIntro
  $('watchIntro').onclick = () => onIntro?.()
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
    updateProfile()
    render()
    if (!dialog.open) dialog.showModal()
    startPolling()
    refresh(true).catch(() => {
      if (!joining) setStatus('Could not load runs. Check the server connection.')
    })
  }
  function close() {
    stopPolling()
    joining = null
    creating = false
    setStatus('')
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
