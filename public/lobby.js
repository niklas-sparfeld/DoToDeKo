// Run lobby: list running and saved runs, create, rename, delete and join them.
import { deepWood } from './deep-wood.js'
import { renderPlayerList } from './roster.js'
import { configure } from './config.js'
import { svgWrap, modeIcons } from './icons.js'
import { renderWorldPreviewFor } from './world-previews.js'
import { t, tn, content, LANGUAGE } from './i18n.js'
import { reasonText } from './messages.js'
import { areas } from './draft.js'

const $ = (id) => document.getElementById(id)
const modeLabels = { journey: 'Journey', endless: 'Endless', camp: 'Timberwatch', maul: 'Maul War', campaign: 'Kampagne' }
const modeKey = mode => ({ journey: 'lobby.journey', endless: 'lobby.endless', camp: 'lobby.timberwatch', maul: 'lobby.maul', campaign: 'lobby.campaign' }[mode])
const modeLabel = mode => t(modeKey(mode), undefined, modeLabels[mode] ?? mode)
const worldLabels = {
  ravine: 'The Ravine', 'mosswood-pass': 'Mosswood Pass', 'old-foundry': 'The Old Foundry',
  'sunken-road': 'The Sunken Road', timberwatch: 'Timberwatch', 'rime-cut': 'Rime Cut',
  halyards: 'The Halyards', 'ferry-bell': 'The Ferry Bell', 'lamp-house': 'The Lamp House',
  'blind-end': 'Rook', greatwood: 'The Greatwood',
}
function worldName(id, fallback = '', list = []) {
  if (!id) return fallback
  const fromWorlds = list.find?.(world => world.id === id)?.name
  return content('world', id, 'name', fallback || fromWorlds || worldLabels[id] || id)
}
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
const actLabel = act => t('lobby.act', { act: ROMAN[act] ?? act })
const worldLocation = world => world.id === 'sprengplatz'
  ? t('lobby.testRange')
  : t('lobby.location', {
    act: ROMAN[world.act ?? 1] ?? world.act ?? 1,
    world: world.world ?? world.depth ?? '?',
  })
const characterOrder = ['builder', 'ranger', 'heroes']
const characterLabels = { builder: 'Builder', ranger: 'Rifleman', heroes: 'Heroes' }
function characterLabel(token) {
  return t('lobby.character.' + token, undefined, characterLabels[token] ?? token)
}
function worldCharacters(world) {
  const listed = Array.isArray(world?.characters) ? world.characters : []
  return characterOrder.filter(token => listed.includes(token))
}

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
  const worldHost = $('newRunWorlds')
  const worldPicker = worldHost?.closest('.world-picker')
  const worldSummary = $('newRunWorldSummary')
  const difficultySelect = $('newRunDifficulty')
  let difficulties = { normal: { health: 1 } }
  const createHint = $('newRunHint')
  const nameInput = $('newRunName')
  const createButton = $('createRunButton')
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

  for (const [value, icon] of [['journey', modeIcons.path], ['endless', modeIcons.compass], ['maul', modeIcons.axes ?? modeIcons.compass]]) {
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
  async function ensureCatalog() {
    if (catalogReady) return
    if (!catalogLoading) {
      catalogLoading = api('/catalog').then(async response => {
        if (!response.ok) throw new Error(t('lobby.couldNotLoadWorldRules'))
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
        card.loading.textContent = t('lobby.mapUnavailable')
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
      loading.textContent = t('lobby.loadingWorlds')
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
        heading.textContent = t('lobby.forgottenWatch', { act: actLabel(currentAct) })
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
      loading.textContent = t('lobby.preparingMap')
      const badge = document.createElement('span')
      badge.className = 'world-shot-badge'
      badge.textContent = worldLocation(world)
      shot.append(canvas, loading, badge)
      const body = document.createElement('span')
      body.className = 'world-body'
      const title = document.createElement('strong')
      title.className = 'world-name'
      title.textContent = worldName(world.id, world.name, clean)
      const description = document.createElement('small')
      description.className = 'world-desc'
      description.textContent = content('world', world.id, 'description', world.description ?? '')
      const tags = document.createElement('span')
      tags.className = 'world-tags'
      for (const token of worldCharacters(world)) {
        const tag = document.createElement('em')
        tag.className = 'world-tag ' + token
        tag.textContent = characterLabel(token)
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
    if (worldPicker) worldPicker.hidden = mode === 'maul'
    if (mode === 'maul') {
      worldSummary.textContent = ''
      createHint.textContent = t('lobby.maulHint')
      createButton.disabled = disabled
      for (const input of createForm.querySelectorAll('input[name="newRunWorld"]')) input.disabled = true
      for (const input of createForm.querySelectorAll('input[name="newRunMode"]')) input.disabled = disabled
      return
    }
    if (world) {
      const worldLabel = worldName(world.id, world.name, worlds)
      worldSummary.textContent = worldLocation(world)
      const available = worldCharacters(world).map(characterLabel)
      const note = available.length
        ? t('lobby.availableCharacters', { list: available.join(', ') })
        : t('lobby.noCharacters')
      createHint.textContent = (mode === 'endless'
        ? t('lobby.endlessHint', { world: worldLabel })
        : t('lobby.journeyHint', { world: worldLabel, location: worldLocation(world) })) +
        ' ' + note
    } else {
      worldSummary.textContent = ''
      createHint.textContent = t(worlds.length ? 'lobby.chooseWorld' : 'lobby.loadingWorlds')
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
      setCreateStatus(error.message || t('lobby.couldNotLoadPreviews'))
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
      if (Array.isArray(data.worlds) && data.worlds.length) {
        renderWorlds(data.worlds)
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
    const difficulty = run.difficulty && run.difficulty !== 'normal'
      ? ' · ' + t('difficulty.name.' + run.difficulty, undefined, run.difficulty[0].toUpperCase() + run.difficulty.slice(1)) : ''
    const worldLabel = run.worldId
      ? worldName(run.worldId, run.worldName, worlds)
      : run.worldName ? content('world', run.worldId ?? run.area, 'name', run.worldName)
        : run.area ? areas[run.area] ?? worldName(run.area, '', worlds) : ''
    const world = run.mode !== 'camp' && run.mode !== 'maul' && worldLabel ? ' · ' + worldLabel : ''
    const forest = deepWood.some(({ id }) => id === run.worldId)
    const number = forest ? worlds.find(w => w.id === run.worldId)?.world : run.frontier
    mode.textContent = modeLabel(run.mode) + world + difficulty +
      (run.mode === 'journey' && number ? t('lobby.frontier', { frontier: number }) : '')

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
    const world = selectedWorld()
    const mode = selectedMode()
    if (mode !== 'maul' && !world) {
      setCreateStatus(t('lobby.chooseWorldError'))
      return
    }
    creating = true
    setCreateStatus('')
    setStatus(t('lobby.creating'))
    render()
    try {
      const body = {
        mode, ...(mode === 'maul' ? {} : { world: world.id }), difficulty: difficultySelect.value,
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
