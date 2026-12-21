// Run lobby: list running and saved runs, create, rename, delete and join them.
import { renderPlayerList } from './roster.js'
import { skinName } from './skins.js'
import { configure } from './config.js'
import { svgWrap, objectiveIcons } from './icons.js'
import { renderWorldPreviewFor } from './world-previews.js'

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
  greatwood: 'The Greatwood',
}
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const actLabel = act => 'Act ' + (ROMAN[act] ?? act)
const worldLocation = world => actLabel(world.act ?? 1) + ' · World ' + (world.world ?? world.depth ?? '?')
const characterOrder = ['builder', 'ranger', 'heroes']
const characterLabels = { builder: 'Builder', ranger: 'Rifleman', heroes: 'Heroes' }
function worldCharacters(world) {
  const listed = Array.isArray(world?.characters) ? world.characters : []
  return characterOrder.filter(token => listed.includes(token))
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
  const createDialog = $('createRun')
  const createForm = $('createRunForm')
  const createStatus = $('createRunStatus')
  const openCreateButton = $('openCreateRun')
  const closeCreateButton = $('closeCreateRun')
  const cancelCreateButton = $('createRunCancel')
  const worldHost = $('newRunWorlds')
  const worldSummary = $('newRunWorldSummary')
  const difficultySelect = $('newRunDifficulty')
  let difficulties = { normal: { health: 1 } }
  const createHint = $('newRunHint')
  const nameInput = $('newRunName')
  const createButton = $('createRunButton')
  const profileButton = $('profileButton')
  const logoutButton = $('logoutButton')
  let runs = []
  let authEnabled = false
  let poll = null
  let joining = null
  let creating = false
  let worlds = []
  let worldsKey = ''
  let catalogReady = false
  let catalogLoading = null
  const worldCards = new Map()
  let previewQueue = []
  let previewTimer = null

  for (const [value, icon] of [['journey', objectiveIcons.path], ['endless', objectiveIcons.compass]]) {
    const input = createForm.querySelector('input[name="newRunMode"][value="' + value + '"]')
    const host = input?.closest('.mode-choice')?.querySelector('.mode-icon')
    if (host) host.innerHTML = svgWrap(icon)
  }
  function selectedMode() {
    return createForm.querySelector('input[name="newRunMode"]:checked')?.value ?? 'journey'
  }
  function selectedWorldId() {
    return createForm.querySelector('input[name="newRunWorld"]:checked')?.value ?? null
  }
  function selectedWorld() {
    const id = selectedWorldId()
    return worlds.find(world => world.id === id) ?? null
  }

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
  function setCreateStatus(message = '') {
    createStatus.textContent = message
    createStatus.hidden = !message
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
  async function ensureCatalog() {
    if (catalogReady) return
    if (!catalogLoading) {
      catalogLoading = api('/catalog').then(async response => {
        if (!response.ok) throw new Error('Could not load world rules')
        configure(await response.json())
        catalogReady = true
      }).catch(error => {
        catalogLoading = null
        throw error
      })
    }
    await catalogLoading
  }

  function cancelPreviews() {
    previewQueue = []
    if (previewTimer) {
      clearTimeout(previewTimer)
      previewTimer = null
    }
    for (const card of worldCards.values()) card.queued = false
  }
  function queuePreviews() {
    if (!catalogReady || !createDialog.open) return
    for (const card of worldCards.values()) {
      if (card.done || card.queued) continue
      card.queued = true
      previewQueue.push(card)
    }
    if (previewQueue.length && !previewTimer) previewTimer = setTimeout(runPreview, 0)
  }
  function runPreview() {
    previewTimer = null
    const card = previewQueue.shift()
    if (card && !card.done) {
      card.queued = false
      try {
        renderWorldPreviewFor(card.canvas, card.world)
        card.done = true
        card.shot?.classList.add('ready')
      } catch (error) {
        console.warn('Could not render world preview', error)
        card.done = true
        card.loading.textContent = 'Map preview unavailable'
      }
    }
    if (previewQueue.length) previewTimer = setTimeout(runPreview, 0)
  }

  function renderWorlds(list) {
    const clean = list.filter(world => world?.id)
    const key = JSON.stringify(clean)
    if (key === worldsKey) return
    const previous = selectedWorldId()
    worlds = clean
    worldsKey = key
    cancelPreviews()
    worldCards.clear()
    worldHost.replaceChildren()
    if (!clean.length) {
      const loading = document.createElement('p')
      loading.className = 'run-empty'
      loading.textContent = 'Loading worlds…'
      worldHost.append(loading)
      syncCreate()
      return
    }
    const selected = clean.some(world => world.id === previous) ? previous
      : clean.some(world => world.id === 'ravine') ? 'ravine' : clean[0].id
    let currentAct = null
    for (const world of clean) {
      if (world.act !== currentAct) {
        currentAct = world.act ?? 1
        const heading = document.createElement('div')
        heading.className = 'world-act-heading'
        heading.textContent = actLabel(currentAct) + ' · The Forgotten Watch'
        worldHost.append(heading)
      }
      const card = document.createElement('label')
      card.className = 'world-choice'
      const input = document.createElement('input')
      input.type = 'radio'
      input.name = 'newRunWorld'
      input.value = world.id
      input.checked = world.id === selected
      input.addEventListener('change', syncCreate)
      const shot = document.createElement('span')
      shot.className = 'world-shot'
      const canvas = document.createElement('canvas')
      canvas.className = 'world-preview'
      canvas.width = 640
      canvas.height = 360
      canvas.setAttribute('aria-hidden', 'true')
      const loading = document.createElement('span')
      loading.className = 'world-shot-loading'
      loading.textContent = 'Preparing map…'
      const badge = document.createElement('span')
      badge.className = 'world-shot-badge'
      badge.textContent = worldLocation(world)
      shot.append(canvas, loading, badge)
      const body = document.createElement('span')
      body.className = 'world-body'
      const title = document.createElement('strong')
      title.className = 'world-name'
      title.textContent = world.name ?? worldLabels[world.id] ?? world.id
      const description = document.createElement('small')
      description.className = 'world-desc'
      description.textContent = world.description ?? ''
      const tags = document.createElement('span')
      tags.className = 'world-tags'
      for (const token of worldCharacters(world)) {
        const tag = document.createElement('em')
        tag.className = 'world-tag ' + token
        tag.textContent = characterLabels[token]
        tags.append(tag)
      }
      body.append(title, description, tags)
      card.append(input, shot, body)
      worldHost.append(card)
      worldCards.set(world.id, { canvas, world, shot, loading, done: false, queued: false })
    }
    syncCreate()
    queuePreviews()
  }

  function syncCreate() {
    const disabled = !!joining || !!creating
    for (const element of createForm.elements) element.disabled = disabled
    const world = selectedWorld()
    const mode = selectedMode()
    if (world) {
      worldSummary.textContent = worldLocation(world)
      const available = worldCharacters(world).map(token => characterLabels[token])
      const note = available.length
        ? 'Available characters: ' + available.join(', ') + '.'
        : 'No playable characters are configured for this world.'
      createHint.textContent = (mode === 'endless'
        ? 'Stay in ' + world.name + ' while its waves and cycles escalate. Towers, hearts and gold carry across waves.'
        : 'Start a Journey at ' + world.name + ' (' + worldLocation(world) + ') and continue the campaign from there.') +
        ' ' + note
    } else {
      worldSummary.textContent = ''
      createHint.textContent = worlds.length ? 'Choose a world.' : 'Loading worlds…'
    }
    createButton.disabled = disabled || !world
    for (const input of createForm.querySelectorAll('input[name="newRunWorld"]')) {
      input.disabled = disabled
    }
    for (const input of createForm.querySelectorAll('input[name="newRunMode"]')) {
      input.disabled = disabled
    }
  }
  createForm.addEventListener('change', event => {
    if (event.target?.name === 'newRunMode' || event.target?.name === 'newRunWorld') syncCreate()
  })

  async function openCreate() {
    setCreateStatus('')
    if (!createDialog.open) createDialog.showModal()
    syncCreate()
    try {
      await ensureCatalog()
      queuePreviews()
    } catch (error) {
      setCreateStatus(error.message || 'Could not load world map previews')
    }
  }
  function closeCreate() {
    if (!createDialog.open) return
    createDialog.close()
  }
  function onDialogClose() {
    cancelPreviews()
    if (joining) setStatus('')
  }
  openCreateButton.onclick = () => { openCreate().catch(() => {}) }
  closeCreateButton.onclick = closeCreate
  cancelCreateButton.onclick = closeCreate
  createDialog.addEventListener('cancel', event => {
    if (creating) {
      event.preventDefault()
      return
    }
    cancelPreviews()
  })
  createDialog.addEventListener('close', onDialogClose)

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
    const world = run.mode !== 'camp'
      ? (run.worldName
          ? ' · ' + run.worldName
          : run.worldId || run.area
            ? ' · ' + (worldLabels[run.worldId] ?? worldLabels[run.area] ?? run.area) : '')
      : ''
    mode.textContent = (modeLabels[run.mode] ?? run.mode) + world + difficulty +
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
    if (createDialog.open) createDialog.close()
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
    const world = selectedWorld()
    const mode = selectedMode()
    if (!world) {
      setCreateStatus('Choose a world')
      return
    }
    creating = true
    setCreateStatus('')
    setStatus('Creating run…')
    render()
    try {
      const body = {
        mode, world: world.id, difficulty: difficultySelect.value,
        name: nameInput.value.trim(), player: profile.nickname(),
      }
      const response = await api('/runs', {
        method: 'POST',
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(await response.text() || 'Could not create run')
      const run = await response.json()
      nameInput.value = ''
      creating = false
      setStatus('')
      setCreateStatus('')
      joinRun(run.id)
    } catch (error) {
      creating = false
      setStatus('')
      setCreateStatus(error.message || 'Could not create run')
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
    setCreateStatus('')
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
    cancelPreviews()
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
