// Party strip, campaign map and encounter controls for the isolated campaign
// flow. The server owns party, leader, destinations, attempts, revision and
// authoritative allowed actions; this module only renders and sends commands.
import { createLandscape, sites } from './campaign-landscape.js'
import { miniature } from './campaign-miniatures.js'
import { endlessWorlds } from './modes.js'
import { tower } from './voxel-models.js'
import { modeIcons, svgWrap, uiIcons, statIcons, towerIcons } from './icons.js'
import { rules } from './config.js'
import { t, tn } from './i18n.js'
import { heroDisplayName, playerColor, playerName, rolePreferenceText, renderPartyRoster } from './roster.js'
import { rolePreferenceForType } from './party.js'
import { hasKeyboardFocus, isEditableTarget } from './keyboard.js'

export function renderPartyStrip(strip, members, seat) {
  strip.replaceChildren()
  for (const member of members) {
    const item = document.createElement('li')
    item.style.setProperty('--accent', playerColor(member))
    const name = member.bot ? 'KI ' + member.seat : playerName(member)
    const offline = !member.bot && !member.online
    item.className = [member.leader && 'leader', offline && 'offline', member.seat === seat && 'mine'].filter(Boolean).join(' ')
    const label = document.createElement('b')
    label.textContent = name
    const detail = document.createElement('small')
    detail.textContent = offline ? t('party.state.offline') : rolePreferenceText(member.rolePreference)
    item.title = [name, member.seat === seat && t('common.you'), member.leader && t('party.leader'),
      detail.textContent].filter(Boolean).join(' · ')
    item.setAttribute('aria-label', item.title)
    item.append(label, detail)
    strip.append(item)
  }
}

const $ = id => document.getElementById(id)

function difficultyLabel(key) {
  return t('difficulty.name.' + key, undefined, key)
}

function preferenceOptions() {
  const options = [{ value: '', label: t('party.preference.none') }]
  const builder = rolePreferenceForType(-1)
  const blueprint = rolePreferenceForType(-2)
  const ranger = rolePreferenceForType('ranger')
  if (builder) options.push({ value: builder, label: heroDisplayName(-1) })
  if (blueprint) options.push({ value: blueprint, label: heroDisplayName(-2) })
  if (ranger) options.push({ value: ranger, label: heroDisplayName('ranger') })
  for (let type = 0; type < (rules?.loadouts?.heroes?.length ?? 0); type++) {
    const key = rolePreferenceForType(type)
    if (key) options.push({ value: key, label: heroDisplayName(type) })
  }
  return options
}

function localizedReason(snapshot, key, online) {
  if (!online) return t('party.reconnect')
  const reason = snapshot.reasons?.[key]
  return reason ? t('party.reason.' + reason, undefined, reason) : ''
}

function destinationTitle(entry) {
  return t(entry?.titleKey ?? 'party.destination.' + entry.id, undefined, entry?.id ?? t('party.stage'))
}

function destinationObjective(entry) {
  return t(entry?.objectiveKey ?? 'party.objective.' + entry.id, undefined, '')
}

function destinationMechanic(entry) {
  return t(entry?.mechanicKey ?? 'party.mechanic.' + entry.id, undefined, '')
}

function destinationMode(entry) {
  if (entry?.id === 'sprengplatz') return t('party.objective.practice')
  return t('party.mode.' + (entry?.mode ?? ''), undefined, entry?.mode ?? '')
}

function destinationLockText(entry) {
  if (!entry || entry.state === 'hidden' || entry.hidden) return ''
  if (entry.available !== false && entry.state !== 'locked') return ''
  const reason = entry.lockedReason ?? entry.unlockReason ?? 'locked'
  return t('party.lock.' + reason, undefined,
    reason === 'locked' ? t('party.destination.locked') : t('party.reason.locked'))
}

function destinationStateText(entry) {
  if (!entry) return ''
  if (entry.state === 'hidden') return t('party.state.hidden')
  if (entry.state === 'completed')
    return t('party.state.completed', { wins: entry.record?.wins ?? 1 })
  if (entry.state === 'locked') return destinationLockText(entry) || t('party.state.locked')
  return t('party.state.available')
}

function controlLabel(token) {
  return t('party.control.' + token, undefined, String(token).toUpperCase())
}

function modelLabel(model) {
  return t('party.briefing.model.' + model, undefined, model)
}

// Isometric portraits from the same box emitters as the battlefield.
export function portrait(id, level) {
  const canvas = document.createElement('canvas')
  canvas.width = 180
  canvas.height = 220
  const ctx = canvas.getContext('2d')
  const boxes = []
  function box(x, y, z, w, h, d, color) {
    boxes.push({ x, y, z, w, h, d, color, depth: x + z + y })
  }
  if (level != null) {
    tower(box, rules.towers.find(t => t.id === 'watchtower'), level)
    ctx.translate(90, 155)
    ctx.scale(3.55, 3.55)
  } else {
    miniature(box, id, false)
    const top = Math.max(...boxes.map(b => b.y + b.h - (b.x + b.z - (b.w + b.d) / 2) * .32))
    const radius = Math.max(...boxes.map(b => (Math.abs(b.x - b.z) + (b.w + b.d) / 2) * .8))
    const scale = Math.min(87 / radius, 204 / (top + radius * .4))
    ctx.translate(90, 110 + (top - radius * .4) * scale / 2)
    ctx.scale(scale, scale)
  }
  for (const { x, y, z, w, h, d, color } of boxes.sort((a, b) => a.depth - b.depth)) {
    const point = (i, j, k) => {
      const u = x + i * w / 2, v = z + j * d / 2
      return [(u - v) * .8, (u + v) * .32 - y - k * h]
    }
    function face(shade, ...points) {
      ctx.beginPath()
      for (const p of points) ctx.lineTo(...p)
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
      ctx.fillStyle = shade
      ctx.fill()
    }
    const front = point(1, 1, 1), left = point(-1, 1, 1), right = point(1, -1, 1)
    face('#0001', left, front, point(1, 1, 0), point(-1, 1, 0))
    face('#0005', right, front, point(1, 1, 0), point(1, -1, 0))
    face('#fff2', left, front, right, point(-1, -1, 1))
  }
  return canvas
}

function previewId(entry) {
  return entry.id === 'endless' ? entry.variant : entry.id
}

function roleSummary(entry) {
  if (entry.mode === 'maul') return t('party.roles.maul')
  const id = previewId(entry)
  const world = endlessWorlds().find(item => item.id === (entry.worldId ?? id))
  const roles = new Set(world?.characters)
  if (world?.blueprint) roles.add('blueprint')
  if (id === 'sunken-road' && entry.mode === 'journey') roles.delete('heroes')
  return [...roles].map(role => t('party.role.' + role)).join(' · ')
}

function encounterTitle(encounter) {
  const title = destinationTitle({ id: encounter.destination })
  return encounter.destination === 'endless' ? title + ' · ' + destinationTitle({ id: encounter.variant }) : title
}

function duration(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function fillBriefing(briefing, { goal, novelty, steps }) {
  if (goal) goal.textContent = briefing ? t(briefing.goalKey, undefined, '') : ''
  if (novelty) novelty.textContent = briefing ? t(briefing.noveltyKey, undefined, '') : ''
  if (!steps) return
  steps.replaceChildren()
  for (const [index, step] of (briefing?.steps ?? []).entries()) {
    const item = document.createElement('li')
    item.dataset.step = String(index + 1)
    if (step.model) item.dataset.model = step.model
    if (step.icon) item.dataset.icon = step.icon
    const text = document.createElement('span')
    text.textContent = t(step.textKey, undefined, '')
    item.append(text)
    const icon = document.createElement('i')
    icon.innerHTML = svgWrap(towerIcons[step.icon] ?? uiIcons[step.icon] ?? statIcons[step.icon] ?? modeIcons[step.icon])
    icon.title = modelLabel(step.model)
    item.prepend(icon)
    const keys = document.createElement('div')
    for (const token of step.controls) {
      const key = document.createElement('kbd')
      key.textContent = controlLabel(token)
      keys.append(key)
    }
    item.append(keys)
    steps.append(item)
  }
}

function bestsText(bests) {
  if (!bests || typeof bests !== 'object') return ''
  const lines = []
  for (const [key, value] of Object.entries(bests)) {
    if (!Number.isFinite(value)) continue
    const shown = key === 'activeTicks' || key === 'survivalTicks'
      ? (value / 20).toLocaleString('de-DE') : value
    const keyName = 'party.result.best.' + key
    const text = t(keyName, { value: shown }, '')
    if (text) lines.push(text)
  }
  return lines.join(' · ')
}

function outcomeLabel(result) {
  return t('party.result.' + (result ?? 'defeat'), undefined, result ?? '')
}

function attemptStatusText(attempt) {
  if (!attempt) return ''
  const status = attempt.outcome ? outcomeLabel(attempt.outcome.result)
    : t('party.stage.' + attempt.status)
  return [status, objectiveText(attempt.objectives?.[0]), difficultyLabel(attempt.difficulty)]
    .filter(Boolean).join(' · ')
}

function objectiveText(entry) {
  if (!entry) return ''
  if (entry.kind === 'waves')
    return t('party.objective.waves', {
      progress: entry.progress ?? 0, target: entry.target ?? 0,
    })
  if (entry.kind === 'tickets')
    return t('party.objective.tickets', {
      progress: entry.progress ?? 0, target: entry.target ?? 0,
    })
  if (entry.kind === 'lives')
    return t('party.objective.lives', {
      progress: entry.progress ?? 0, target: entry.target ?? 0,
    })
  if (entry.kind === 'nexus' || entry.kind === 'boss' || entry.kind === 'rounds')
    return t('party.objective.' + entry.kind, {
      progress: entry.progress ?? 0, target: entry.target ?? 0,
    })
  if (entry.kind === 'survival')
    return t('party.objective.survival', {
      progress: entry.progress ?? 0, seconds: entry.seconds ?? 0,
    })
  if (entry.kind === 'practice') return t('party.objective.practice')
  return t('party.objective.' + (entry.id ?? 'none'), undefined, '')
}

// Roster patches during a road animation must leave its caption intact.
export function updateRevealCaption(panel, arriving, unlocked) {
  if (!arriving) return
  panel.querySelector('strong').textContent = unlocked?.includes('maul') ? t('party.reveal.title') : ''
}

export function confirmationValid(target, snapshot) {
  if (!target || target.revision !== snapshot.revision || !snapshot.allowed?.[target.kind]) return false
  const attempt = snapshot.encounter ?? snapshot.attempts?.find(item => item.id === target.attemptId)
  return attempt?.id === target.attemptId && attempt.destination === target.destination &&
    attempt.variant === target.variant
}

export function createPartyMap(app, { drawLandscape, send, onLeave, releaseGameplayInput }) {
  const panel = $('partyMap')
  const stage = $('campaignStage')
  const controls = $('campaignControls')
  const list = $('partyMapRoster')
  const destinationsList = $('partyMapDestinations')
  const revealPanel = $('partyMapReveal')
  let landscape
  let arriving = false
  let revealAward = null
  const roadsList = $('partyMapRoads')
  const title = $('partyMapTitle')
  const meta = $('partyMapMeta')
  const status = $('partyMapStatus')
  const difficulty = $('partyMapDifficulty')
  const preference = $('partyMapPreference')
  const swap = $('partyMapSwap')
  const launch = $('partyMapLaunch')
  const launchReason = $('partyMapLaunchReason')
  const hint = $('partyMapHint')
  const stageTitle = $('campaignStageTitle')
  const stageKind = $('campaignStageKind')
  const stageMeta = $('campaignStageMeta')
  const stageStatus = $('campaignStageStatus')
  const stageObjectives = $('campaignStageObjectives')
  const stageBriefing = $('campaignBriefing')
  const stageBriefingGoal = $('campaignBriefingGoal')
  const stageBriefingNovelty = $('campaignBriefingNovelty')
  const stageBriefingDetails = $('campaignBriefingDetails')
  const stageBriefingSteps = $('campaignBriefingSteps')
  const stageReadyCount = $('campaignStageReadyCount')
  const stageReason = $('campaignStageReason')
  const readyButton = $('campaignReady')
  const suspendStageButton = $('campaignSuspend')
  const retryButton = $('campaignRetry')
  const restartButton = $('campaignRestart')
  const mapReturnButton = $('campaignMapReturn')
  const abandonStageButton = $('campaignAbandon')
  const resultPanel = $('campaignResult')
  const resultTeam = $('campaignResultTeam')
  const resultHead = $('campaignResultHead')
  const resultPlayers = $('campaignResultPlayers')
  const resultRewards = $('campaignResultRewards')
  const controlsTitle = $('campaignControlsTitle')
  const controlsMeta = $('campaignControlsMeta')
  const controlsSuspend = $('campaignControlsSuspend')
  const controlsEndSession = $('campaignControlsEndSession')
  const controlsAbandon = $('campaignControlsAbandon')
  const controlsReason = $('campaignControlsReason')
  const variantField = $('partyDestinationVariantField')
  const variantSelect = $('partyDestinationVariant')
  const variantLabel = $('partyDestinationVariantLabel')
  const helpToggle = $('campaignHelpToggle')
  const helpPanel = $('campaignHelpPanel')
  const helpGoal = $('campaignHelpGoal')
  const helpNovelty = $('campaignHelpNovelty')
  const helpSteps = $('campaignHelpSteps')
  const detailsPanel = $('partyDestinationDetails')
  const detailsTitle = $('partyDestinationDetailsTitle')
  const detailsObjective = $('partyDestinationDetailsObjective')
  const detailsMode = $('partyDestinationDetailsMode')
  const detailsMechanic = $('partyDestinationDetailsMechanic')
  const detailsStatus = $('partyDestinationDetailsStatus')
  const detailsRecord = $('partyDestinationDetailsRecord')
  const detailsAttempt = $('partyDestinationDetailsAttempt')
  const detailsSuggestions = $('partyDestinationDetailsSuggestions')
  const detailsSelection = $('partyDestinationDetailsSelection')
  const detailsSuggest = $('partyDestinationDetailsSuggest')
  const detailsSelect = $('partyDestinationDetailsSelect')
  const detailsLaunch = $('partyDestinationDetailsLaunch')
  const confirmDialog = $('campaignConfirm')
  const confirmText = $('campaignConfirmText')
  const confirmCancel = $('campaignConfirmCancel')
  const confirmButton = $('campaignConfirmButton')

  let latest = null
  let latestStage = null
  let latestActive = null
  let lastKey = null
  const celebration = $('campaignCelebrate')
  let celebrationTimer
  function hideCelebration() {
    clearTimeout(celebrationTimer)
    celebration.hidden = true
  }
  celebration.onclick = () => {
    hideCelebration()
    if (!stage.hidden && !mapReturnButton.disabled) mapReturnButton.focus({ preventScroll: true })
  }
  let lastStageKey = null
  let lastActiveKey = null
  let difficultiesKey = ''
  let preferencesKey = ''
  let pendingConfirmation = null
  let inspectedDestination = null
  const chosenVariants = new Map()
  let helpOpen = false
  const briefedAttempts = new Set()
  const recappedAttempts = new Set()

  function showHelp(open) {
    helpOpen = open
    if (helpPanel) helpPanel.hidden = !open
    helpToggle?.setAttribute('aria-expanded', String(open))
    if (helpToggle) helpToggle.textContent = t(open ? 'party.briefing.closeHelp' : 'party.briefing.help')
  }
  helpToggle.onclick = () => showHelp(!helpOpen)

  function button(label, onclick, { disabled = false, className = '', title = '', id = '' } = {}) {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = label
    if (id) el.id = id
    if (className) el.className = className
    el.disabled = disabled
    if (title) el.title = title
    el.onclick = onclick
    return el
  }

  function askDiscard(attempt, kind = 'abandon') {
    if (!attempt || !app.online) return
    pendingConfirmation = {
      kind, revision: app.revision, destination: attempt.destination,
      variant: attempt.variant, attemptId: attempt.id,
    }
    $('campaignConfirmTitle').textContent = t('party.confirm.' + kind)
    confirmButton.textContent = t(kind === 'restart' ? 'party.restart' : 'party.attempt.abandon')
    confirmText.textContent = t('party.confirm.loss', {
      name: destinationTitle({ id: attempt.destination }),
      variant: attempt.variant === 'standard' ? t('party.standard') : destinationTitle({ id: attempt.variant }),
      progress: attemptStatusText(attempt),
    })
    releaseGameplayInput()
    confirmDialog.showModal()
    confirmCancel.focus()
  }

  function cancelConfirmation() {
    pendingConfirmation = null
    if (confirmDialog.open) confirmDialog.close()
  }
  function checkConfirmation(snapshot) {
    if (pendingConfirmation && !confirmationValid(pendingConfirmation, snapshot)) cancelConfirmation()
  }
  confirmCancel.onclick = cancelConfirmation
  confirmDialog.addEventListener('cancel', cancelConfirmation)
  confirmButton.onclick = () => {
    const target = pendingConfirmation
    cancelConfirmation()
    if (!target || !app.online || target.revision !== app.revision) return
    const { kind, ...data } = target
    send(kind, null, { ...data, confirm: true })
  }

  const details = $('partyDetails')
  const toggle = $('partyToggle')
  function showDetails(open) {
    details.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
  }
  toggle.onclick = () => showDetails(details.hidden)
  $('partyClose').onclick = () => {
    showDetails(false)
    toggle.focus()
  }
  document.addEventListener('keydown', event => {
    if (panel.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        document.querySelector('dialog[open]') || isEditableTarget(event.target)) return
    const escape = event.key === 'Escape' && !details.hidden
    if (!escape && (event.key !== 'Tab' || hasKeyboardFocus(event.target))) return
    event.preventDefault()
    if (!event.repeat) {
      showDetails(!escape && details.hidden)
      if (details.hidden) toggle.focus()
      else $('partyClose').focus()
    }
  }, true)

  $('partyMapLeave').onclick = () => onLeave?.()
  difficulty.onchange = () => {
    if (!latest || !app.online) return
    send('difficulty', null, { difficulty: difficulty.value })
  }
  preference.onchange = () => {
    if (!latest || !app.online) return
    const value = preference.value || null
    send('setPreference', null, { preference: value })
  }
  readyButton.onclick = event => {
    if (event.detail > 1) return
    if (!latestStage || !app.online) return
    const ready = Array.isArray(latestStage.ready) ? latestStage.ready : []
    const own = ready.includes(app.seat)
    send('ready', null, { ready: !own })
  }
  suspendStageButton.onclick = () => {
    if (!latestStage || !app.online || !latestStage.allowed?.suspend) return
    const encounter = latestStage.encounter
    send('suspend', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  }
  retryButton.onclick = () => {
    if (!latestStage || !app.online || !latestStage.allowed?.retry) return
    const encounter = latestStage.encounter
    send('retry', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  }
  restartButton.onclick = () => {
    if (!latestStage || !app.online || !latestStage.allowed?.restart) return
    const encounter = latestStage.encounter
    if (encounter?.outcome?.result !== 'victory') return askDiscard(encounter, 'restart')
    send('restart', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  }
  mapReturnButton.onclick = () => {
    if (!latestStage || !app.online || !latestStage.allowed?.mapReturn) return
    const encounter = latestStage.encounter
    send('mapReturn', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  }
  abandonStageButton.onclick = () => {
    if (!latestStage || !app.online) return
    const encounter = latestStage.encounter
    if (!encounter) return
    askDiscard(encounter)
  }
  controlsSuspend.onclick = () => {
    if (!latestActive || !app.online || !latestActive.allowed?.suspend) return
    const encounter = latestActive.encounter
    send('suspend', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  }
  controlsEndSession?.addEventListener('click', () => {
    if (!latestActive || !app.online || !latestActive.allowed?.endSession) return
    const encounter = latestActive.encounter
    send('endSession', null, {
      ...(encounter ? { destination: encounter.destination, variant: encounter.variant, attemptId: encounter.id } : {}),
    })
  })
  controlsAbandon.onclick = () => {
    if (!latestActive || !app.online) return
    const encounter = latestActive.encounter
    if (!encounter || !latestActive.allowed?.abandon) return
    askDiscard(encounter)
  }

  function inspectedEntry(snapshot) {
    for (const item of snapshot?.destinations ?? []) {
      const merged = Array.isArray(item.variants)
        ? item.variants
        : [item]
      const found = merged.find(entry => destinationKey(entry) === inspectedDestination)
      if (found) return found
    }
    return null
  }
  detailsSuggest.onclick = () => {
    const snapshot = latest
    const entry = inspectedEntry(snapshot)
    if (!snapshot || !entry || !app.online || !snapshot.allowed?.suggest || !entry.available) return
    send('suggest', null, { destination: entry.id, variant: entry.variant })
  }
  detailsSelect.onclick = () => {
    const snapshot = latest
    const entry = inspectedEntry(snapshot)
    if (!snapshot || !entry || !app.online || !snapshot.allowed?.select || !entry.available) return
    send('select', null, { destination: entry.id, variant: entry.variant })
  }
  detailsLaunch.onclick = () => {
    const snapshot = latest
    const entry = inspectedEntry(snapshot)
    if (!snapshot || !entry || !app.online || !snapshot.allowed?.launch || !entry.available || entry.attempt) return
    send('launch', null, { destination: entry.id, variant: entry.variant })
  }
  variantSelect?.addEventListener('change', () => {
    if (!latest) return
    const base = latest.destinations?.find(item => Array.isArray(item.variants) &&
      item.variants.some(variant => variant.variant === variantSelect.value))
    if (!base) return
    chosenVariants.set(base.id, variantSelect.value)
    inspectedDestination = base.id + ':' + variantSelect.value
    renderDestinations(latest, app.online !== false)
  })

  function syncOptions() {
    const entries = Object.entries(rules?.wave?.difficulties ?? { normal: {} })
    const diffKey = entries.map(([key]) => key).join('|')
    if (diffKey !== difficultiesKey) {
      difficultiesKey = diffKey
      difficulty.replaceChildren()
      for (const [key] of entries) {
        const option = document.createElement('option')
        option.value = key
        option.textContent = difficultyLabel(key)
        difficulty.append(option)
      }
    }
    const options = preferenceOptions()
    const prefKey = JSON.stringify(options)
    if (prefKey !== preferencesKey) {
      preferencesKey = prefKey
      preference.replaceChildren()
      for (const entry of options) {
        const option = document.createElement('option')
        option.value = entry.value
        option.textContent = entry.label
        preference.append(option)
      }
    }
  }

  function destinationKey(entry) {
    return (entry?.id ?? '') + ':' + (entry?.variant ?? 'standard')
  }

  function memberLabel(member, seat) {
    return member?.bot ? 'KI ' + seat : member?.name || t('roster.playerSeat', { seat })
  }

  function suggestionText(entry, members) {
    const seats = Array.isArray(entry.suggestedBy) ? entry.suggestedBy : []
    if (!seats.length) return t('party.noSuggestion')
    const bySeat = new Map(members.map(member => [member.seat, member]))
    return t('party.suggested', {
      players: seats.map(seat => memberLabel(bySeat.get(seat), seat)).join(', '),
    })
  }

  function renderDestinationDetails(entry, snapshot, online, members) {
    if (!detailsPanel) return
    if (!entry) {
      detailsPanel.hidden = true
      return
    }
    detailsPanel.hidden = false
    detailsPanel.dataset.destination = entry.id
    detailsPanel.dataset.variant = entry.variant
    detailsPanel.dataset.mode = entry.mode
    detailsPanel.dataset.available = String(entry.available)
    detailsPanel.dataset.state = entry.state ?? (entry.available ? 'available' : 'locked')
    detailsPanel.dataset.recommended = String(!!entry.recommended)
    detailsPanel.dataset.resumable = String(!!entry.resumable)
    $('partyDestinationDetailsRoles').textContent = roleSummary(entry)
    const art = $('partyDestinationArt')
    const id = previewId(entry)
    if (art.dataset.world !== id) {
      art.dataset.world = id
      art.replaceChildren(portrait(id))
      detailsPanel.scrollTop = 0
    }
    if (variantField && variantSelect) {
      const choices = Array.isArray(entry.variants) ? entry.variants : []
      variantField.hidden = !choices.length
      if (choices.length) {
        variantLabel.textContent = t('party.variant.label')
        variantSelect.replaceChildren()
        for (const choice of choices) {
          const option = document.createElement('option')
          option.value = choice.variant
          option.textContent = [
            choice.selected ? '♛' : '', choice.attempt ? '⏸' : '', choice.suggestedBy?.length ? '⚑' : '',
            destinationTitle({ id: choice.variant }),
          ].filter(Boolean).join(' ')
          option.selected = choice.variant === entry.variant
          variantSelect.append(option)
        }
        variantSelect.value = entry.variant
      }
    }
    detailsTitle.textContent = destinationTitle(entry)
    detailsObjective.textContent = destinationObjective(entry)
    detailsMode.textContent = destinationMode(entry)
    detailsMechanic.textContent = destinationMechanic(entry)
    detailsStatus.textContent = [
      destinationStateText(entry),
      entry.recommended ? t('party.state.recommended') : '',
      entry.resumable ? t('party.state.resumable') : '',
    ].filter(Boolean).join(' · ')
    const recordLines = []
    if (entry.record) {
      if (entry.record.wins) {
        if (!entry.available) recordLines.push(destinationLockText(entry))
        if (Array.isArray(entry.completedDifficulties) && entry.completedDifficulties.length)
          recordLines.push(t('party.destination.difficulties', {
            difficulties: entry.completedDifficulties.map(difficultyLabel).join(', '),
          }))
        const best = entry.record.bests?.activeTicks
        if (Number.isFinite(best))
          recordLines.push(t('party.destination.best', { seconds: (best / 20).toLocaleString('de-DE') }))
      }
      const practiceBest = bestsText(entry.record.bests)
      if (practiceBest && !entry.record.wins) recordLines.push(practiceBest)
    }
    detailsRecord.textContent = recordLines.join(' · ')
    detailsAttempt.textContent = attemptStatusText(entry.attempt)
    detailsSuggestions.textContent = entry.suggestedBy?.length ? suggestionText(entry, members) : ''
    const selected = snapshot.selection
    detailsSelection.textContent = entry.selected && selected
      ? t('party.chosenBy', {
          player: memberLabel(members.find(member => member.seat === selected.seat), selected.seat),
        })
      : ''
    detailsSuggest.hidden = !entry.available || snapshot.allowed?.select
    const suggestReason = !online ? t('party.reconnect')
      : entry.available === false ? destinationLockText(entry)
        : localizedReason(snapshot, 'suggest', online)
    detailsSuggest.disabled = !online || !entry.available || !snapshot.allowed?.suggest
    detailsSuggest.title = suggestReason
    detailsSelect.hidden = !entry.available || !snapshot.allowed?.select || !!entry.selected
    detailsSelect.disabled = !online || !entry.available || !snapshot.allowed?.select
    detailsSelect.title = !online ? t('party.reconnect')
      : entry.available === false ? destinationLockText(entry)
        : localizedReason(snapshot, 'select', online)
    const launchReason = !online ? t('party.reconnect')
      : entry.available === false ? destinationLockText(entry)
        : localizedReason(snapshot, 'launch', online)
    detailsLaunch.hidden = !entry.available || !!entry.attempt || !snapshot.allowed?.launch
    detailsLaunch.disabled = !online || !entry.available || !!entry.attempt || !snapshot.allowed?.launch
    detailsLaunch.title = launchReason
  }

  function roadTitle(id, entries, milestones) {
    const entry = entries.find(item => item.id === id)
    if (entry) return destinationTitle(entry)
    const milestone = milestones.find(item => item.id === id)
    return milestone ? t(milestone.titleKey, undefined, milestone.id) : id
  }

  function renderRoads(snapshot, entries, milestones) {
    if (!roadsList) return
    roadsList.replaceChildren()
    const roads = (Array.isArray(snapshot.roads) ? snapshot.roads : [])
      .filter(edge => edge.visible !== false && edge.state !== 'hidden' && edge.state !== 'locked')
    for (const edge of roads) {
      const item = document.createElement('li')
      item.className = 'campaign-road'
      item.dataset.roadId = edge.id
      item.dataset.from = edge.from
      item.dataset.to = edge.to
      item.dataset.kind = edge.kind ?? (edge.optional ? 'optional' : 'main')
      item.dataset.state = edge.state ?? 'locked'
      const names = roadTitle(edge.from, entries, milestones) + ' → ' +
        roadTitle(edge.to, entries, milestones)
      const kind = t('party.road.' + (edge.kind ?? 'main'))
      const state = edge.state === 'completed' ? t('party.state.completed', { wins: 1 })
        : edge.state === 'available' ? t('party.state.available')
          : t('party.state.locked')
      item.textContent = [names, kind, state].filter(Boolean).join(' · ')
      roadsList.append(item)
    }
    const reveal = snapshot.reveal ?? null
    revealPanel.dataset.source = reveal?.source ?? ''
    revealPanel.dataset.derived = String(!!reveal?.derived)
    updateRevealCaption(revealPanel, arriving, revealAward)
  }

  function renderDestinations(snapshot, online) {
    const activeElement = document.activeElement
    const focus = destinationsList.contains(activeElement) || detailsPanel?.contains?.(activeElement)
      ? activeElement.id : null
    const members = Array.isArray(snapshot.party?.members) ? snapshot.party.members : []
    const allEntries = Array.isArray(snapshot.destinations) ? snapshot.destinations : []
    const entries = allEntries.filter(entry => !entry.hidden && entry.visible !== false &&
      entry.state !== 'hidden' && entry.state !== 'locked').map(entry => {
        if (!Array.isArray(entry.variants) || !entry.variants.length) return entry
        const preferred = chosenVariants.get(entry.id) ??
          entry.variants.find(item => item.selected)?.variant ??
          entry.variants.find(item => item.attempt)?.variant ??
          entry.variants.find(item => item.suggestedBy?.length)?.variant ??
          entry.variant
        const variant = entry.variants.find(item => item.variant === preferred) ?? entry.variants[0]
        return { ...variant, variants: entry.variants }
      })
    const milestones = Array.isArray(snapshot.milestones) ? snapshot.milestones : []
    let inspected = entries.find(entry => inspectedDestination === destinationKey(entry)) ?? null
    if (!inspected) {
      inspected = entries.find(entry => entry.recommended) ??
        entries.find(entry => entry.id === snapshot.partyPosition?.destination) ??
        entries.find(entry => entry.selected) ??
        entries.find(entry => entry.available) ?? entries[0] ?? null
      inspectedDestination = inspected ? destinationKey(inspected) : null
    }
    destinationsList.replaceChildren()
    // A standalone save can predate the road to its destination. Recover
    // only that attempt without revealing the locked landmark or variants.
    const saved = $('partySavedAttempt')
    saved.replaceChildren()
    for (const attempt of snapshot.attempts ?? []) {
      if (attempt.compatibility !== 'legacy' || entries.some(e => e.id === attempt.destination)) continue
      const kind = attempt.resumable ? 'resume' : attempt.retryable ? 'retry' : null
      if (!kind) continue
      const label = destinationTitle({ id: attempt.destination }) + ' · ' +
        t(kind === 'resume' ? 'party.resumeDestination' : 'party.retry')
      saved.append(button(label, () => send(kind, null, { attemptId: attempt.id }), {
        id: 'partySaved-' + attempt.destination,
        disabled: !online || !snapshot.allowed?.[kind],
        title: localizedReason(snapshot, kind, online),
      }))
    }
    saved.hidden = !saved.childElementCount
    renderRoads(snapshot, allEntries, milestones)
    landscape ??= createLandscape($('campaignLandscape'), destinationsList, revealPanel, drawLandscape)
    landscape.render(snapshot, entries, arriving, revealAward)
    arriving = false
    revealAward = null
    const recovery = $('partyDestinationRecovery')
    recovery.replaceChildren()
    if (!entries.length) {
      const empty = document.createElement('li')
      empty.className = 'party-map-empty'
      empty.textContent = t('party.destinations.empty')
      destinationsList.append(empty)
      renderDestinationDetails(null, snapshot, online, members)
      return
    }
    let renderedGroup = null
    for (const entry of entries) {
      const group = entry.optional ? 'optional' : 'main'
      if (group !== renderedGroup) {
        renderedGroup = group
        const heading = document.createElement('li')
        heading.className = 'campaign-route-group'
        heading.dataset.group = group
        heading.setAttribute('role', 'presentation')
        heading.textContent = t('party.group.' + group)
        destinationsList.append(heading)
      }
      const item = document.createElement('li')
      item.className = 'campaign-destination'
      item.hidden = !!landscape.pending(entry.id)
      const [x, y] = sites[entry.id]
      item.style.left = x + 'px'
      item.style.top = y + 'px'
      if (snapshot.partyPosition?.destination === entry.id) item.dataset.party = 'true'
      item.dataset.destination = entry.id
      item.dataset.variant = entry.variant
      item.dataset.available = String(entry.available !== false)
      item.dataset.state = entry.state ?? (entry.available ? 'available' : 'locked')
      item.dataset.mode = entry.mode ?? ''
      item.dataset.group = group
      if (entry.optional) item.dataset.optional = 'true'
      if (entry.completed) item.dataset.completed = 'true'
      if (entry.recommended) item.dataset.recommended = 'true'
      if (entry.resumable) item.dataset.resumable = 'true'
      if (entry.attempt) item.dataset.attemptStatus = entry.attempt.status
      if (entry.selected) item.dataset.selected = 'true'
      if (Array.isArray(entry.suggestedBy) && entry.suggestedBy.length)
        item.dataset.suggestedBy = entry.suggestedBy.join(',')
      const incomingRoad = (Array.isArray(snapshot.roads) ? snapshot.roads : [])
        .find(edge => edge.to === entry.id && edge.visible !== false && edge.state !== 'hidden' && edge.state !== 'locked')
      if (incomingRoad) item.dataset.roadFrom = incomingRoad.from
      const active = destinationKey(entry) === destinationKey(inspected)
      const inspect = button('', () => {
        landscape.ensure(entry.id)
        inspectedDestination = destinationKey(entry)
        renderDestinations(snapshot, online)
      }, { id: 'partyDestinationInspect-' + entry.id, className: 'destination-inspect' })
      inspect.setAttribute('aria-pressed', String(active))
      inspect.setAttribute('aria-controls', 'partyDestinationDetails')
      const name = document.createElement('strong')
      name.textContent = destinationTitle(entry)
      const note = document.createElement('small')
      const lines = [active ? t('party.inspecting') : t('party.inspect')]
      if (entry.state === 'completed')
        lines.push(t('party.state.completed', { wins: entry.record?.wins ?? 1 }))
      else if (entry.state === 'locked' || !entry.available)
        lines.push(destinationLockText(entry) || t('party.state.locked'))
      else lines.push(t('party.state.available'))
      if (entry.recommended) lines.push('★ ' + t('party.state.recommended'))
      if (entry.suggestedBy?.length) lines.push('⚑ ' + t('party.proposals') + ' (' + entry.suggestedBy.length + ')')
      if (entry.selected) lines.push('♛ ' + t('party.leaderSelection'))
      note.textContent = lines.join(' · ')
      inspect.title = note.textContent
      inspect.append(name, note)
      const pins = document.createElement('span')
      pins.className = 'destination-pins'
      for (const seat of entry.suggestedBy ?? []) {
        const member = members.find(m => m.seat === seat)
        const pin = document.createElement('b')
        pin.style.color = member ? playerColor(member) : 'white'
        pin.textContent = '⚑' + seat
        pin.title = memberLabel(member, seat)
        pins.append(pin)
      }
      if (pins.childElementCount) inspect.append(pins)
      item.append(inspect)
      if (entry.resumable) {
        const badge = document.createElement('span')
        badge.className = 'destination-badge'
        badge.id = 'partyDestinationResumableBadge-' + entry.id
        badge.dataset.badge = 'resumable'
        badge.textContent = '⏸ ' + t('party.state.resumable')
        item.append(badge)
      }
      if (entry.recommended) {
        const badge = document.createElement('span')
        badge.className = 'destination-badge'
        badge.id = 'partyDestinationRecommendedBadge-' + entry.id
        badge.dataset.badge = 'recommended'
        badge.textContent = '★ ' + t('party.state.recommended')
        item.append(badge)
      }
      const actions = document.createElement('div')
      actions.className = 'party-map-list-actions'
      const suggestReason = !online ? t('party.reconnect')
        : entry.available === false ? destinationLockText(entry)
          : localizedReason(snapshot, 'suggest', online)
      if (entry.available && !snapshot.allowed?.select) actions.append(button(t('party.suggest'), () => {
        if (!app.online) return
        send('suggest', null, { destination: entry.id, variant: entry.variant })
      }, {
        id: 'partyDestinationSuggest-' + entry.id,
        disabled: !online || !entry.available || !snapshot.allowed?.suggest,
        title: suggestReason,
      }))
      const attempt = entry.attempt
      if (active && attempt?.status === 'suspended') {
        recovery.append(button(t('party.resumeDestination'), () => {
          if (!app.online) return
          send('resume', null, {
            destination: attempt.destination, variant: attempt.variant, attemptId: attempt.id,
          })
        }, {
          id: 'partyDestinationResume-' + entry.id,
          disabled: !online || !snapshot.allowed?.resume,
          title: localizedReason(snapshot, 'resume', online),
          className: 'primary',
        }))
      }
      if (active && attempt?.status === 'defeated' && attempt.retryable) {
        recovery.append(button(t('party.retry'), () => {
          if (!app.online) return
          send('retry', null, {
            destination: attempt.destination, variant: attempt.variant, attemptId: attempt.id,
          })
        }, {
          id: 'partyDestinationRetry-' + entry.id,
          disabled: !online || !snapshot.allowed?.retry,
          title: localizedReason(snapshot, 'retry', online),
          className: 'primary',
        }))
      }
      if (!attempt && entry.available && snapshot.allowed?.launch) {
        const reason = !online ? t('party.reconnect')
          : localizedReason(snapshot, 'launch', online)
        actions.append(button(t('party.launchDestination'), () => {
          if (!app.online) return
          send('launch', null, { destination: entry.id, variant: entry.variant })
        }, {
          id: 'partyDestinationLaunch-' + entry.id,
          disabled: !online || !snapshot.allowed?.launch,
          title: reason,
          className: 'primary',
        }))
      }
      if (active && attempt) {
        recovery.append(button(t('party.attempt.abandon'), () => {
          if (!online) return
          askDiscard(attempt)
        }, {
          className: 'danger',
          id: 'partyDestinationAbandon-' + entry.id,
          disabled: !online || !snapshot.allowed?.abandon,
          title: localizedReason(snapshot, 'abandon', online),
        }))
      }
      for (const shortcut of actions.children) {
        shortcut.title = shortcut.title || shortcut.textContent + ' · ' + name.textContent
        shortcut.setAttribute('aria-label', shortcut.title)
        shortcut.textContent = snapshot.allowed?.launch ? '▶' : '⚑'
      }
      item.append(actions)
      destinationsList.append(item)
    }
    renderDestinationDetails(inspected, snapshot, online, members)
    if (focus) ($(focus) ?? destinationsList.querySelector('button:enabled'))?.focus({ preventScroll: true })
  }

  function render(snapshot, { online = app.online !== false } = {}) {
    latest = snapshot
    const party = snapshot.party ?? { members: [], leader: null, difficulty: 'normal' }
    const members = Array.isArray(party.members) ? party.members : []
    const own = members.find(member => member.seat === app.seat) ?? null
    const key = JSON.stringify([party.members, party.difficulty, snapshot.run?.name, snapshot.allowed,
      snapshot.transfers, snapshot.reasons, snapshot.attempts, snapshot.destinations, snapshot.suggestions,
      snapshot.selection, snapshot.records, snapshot.roads, snapshot.milestones,
      snapshot.reveal, snapshot.partyPosition, snapshot.recommended, app.seat, online])
    if (key === lastKey) return
    lastKey = key
    syncOptions()
    title.textContent = snapshot.run?.name ?? t('party.stage')
    const connected = members.filter(member => member.bot || member.online).length
    meta.textContent = t('party.meta', {
      difficulty: difficultyLabel(party.difficulty),
      players: tn('common.players', connected),
    })
    status.textContent = online ? '' : t('party.reconnect')
    status.hidden = online
    difficulty.value = party.difficulty
    difficulty.disabled = !online || !snapshot.allowed?.difficulty
    difficulty.title = !online ? t('party.reconnect')
      : !snapshot.allowed?.difficulty ? t('party.reason.leaderOnly') : ''
    preference.value = own?.rolePreference ?? ''
    preference.disabled = !online || !own || own.bot || !snapshot.allowed?.preference
    preference.title = !online ? t('party.reconnect')
      : own?.bot ? t('party.state.companion')
        : !snapshot.allowed?.preference ? t('party.reason.leaderOnly') : ''
    renderPartyStrip($('partyStrip'), members, app.seat)
    renderPartyRoster(list, party, {
      seat: app.seat,
      onAction: member => {
        const actions = []
        const busy = !online
        if (!member.bot && member.online === false && member.seat !== app.seat) {
          actions.push({
            label: t('party.botTakeover'),
            disabled: busy || !snapshot.allowed?.companions,
            onclick: () => send('addBot', null, { target: member.seat }),
          })
        }
        if (member.bot) {
          actions.push({
            label: t('party.removeBot'),
            disabled: busy || !snapshot.allowed?.companions,
            onclick: () => send('removeBot', null, { target: member.seat }),
          })
        }
        if (member.seat !== app.seat && member.online) {
          actions.push({
            label: t('party.swap'),
            disabled: busy || !snapshot.allowed?.swap,
            onclick: () => send('swapRole', null, { target: member.seat }),
          })
        }
        if (Array.isArray(snapshot.transfers) && snapshot.transfers.includes(member.seat)) {
          actions.push({
            label: t('party.transfer'),
            disabled: busy,
            onclick: () => send('transferLeader', null, { target: member.seat }),
          })
        }
        return actions
      },
    })
    const vacancy = document.createElement('li')
    vacancy.className = 'party-vacancy'
    const vacancyLabel = document.createElement('span')
    vacancyLabel.textContent = t('party.openSlot')
    vacancy.append(vacancyLabel, button(t('party.addBot'),
      () => send('addBot'), {
        disabled: !online || !snapshot.allowed?.companions,
        className: 'room-add-ai',
      }))
    list.append(vacancy)
    renderDestinations(snapshot, online)

    const incoming = own?.swapFrom ? members.find(member => member.seat === own.swapFrom) : null
    swap.replaceChildren()
    swap.hidden = !incoming
    if (incoming) {
      const text = document.createElement('span')
      text.textContent = t('party.swapOffer', { name: playerName(incoming) })
      swap.append(
        text,
        button(t('party.accept'), () => send('answerSwap', null, { target: incoming.seat, accept: true }),
          { disabled: !online }),
        button(t('party.decline'), () => send('answerSwap', null, { target: incoming.seat, accept: false }),
          { disabled: !online }),
      )
    }
    const destinations = Array.isArray(snapshot.destinations) ? snapshot.destinations : []
    const visibleDestinations = destinations.filter(entry => !entry.hidden && entry.state !== 'hidden')
    const available = visibleDestinations.filter(entry => entry.available)
    const reason = localizedReason(snapshot, 'launch', online) ||
      (available.length ? '' : t('party.reason.noDestination'))
    launch.hidden = visibleDestinations.length > 0
    launch.textContent = t('party.launch')
    launch.disabled = true
    launch.title = reason
    launchReason.textContent = reason
    launchReason.hidden = !reason
    hint.textContent = t('party.hint')
    panel.hidden = false
  }

  function renderResultSummary(encounter, roster) {
    const team = encounter?.counters?.team ?? {}
    const isMaul = encounter?.mode === 'maul'
    const isCamp = encounter?.mode === 'camp'
    const isPractice = encounter?.counters?.practice === true
    resultTeam.replaceChildren()
    resultHead.replaceChildren()
    resultPlayers.replaceChildren()
    resultRewards.replaceChildren()
    if (!encounter) return
    resultPanel.dataset.mode = encounter.mode ?? ''
    resultPanel.dataset.outcome = encounter.outcome?.result ?? ''
    const addTeam = (key, value) => {
      const dt = document.createElement('dt')
      dt.dataset.stat = key
      const icon = document.createElement('i')
      icon.innerHTML = svgWrap(({ kills: statIcons.attack, lives: statIcons.hp, waves: statIcons.walk,
        highestWave: statIcons.walk, survivalTime: statIcons.delay, active: statIcons.delay,
        remaining: statIcons.hp, rounds: statIcons.delay, boss: statIcons.attack, nexus: statIcons.shield,
        tickets: statIcons.hp, captures: statIcons.shield, eliminations: statIcons.attack,
        towers: towerIcons.deck, sends: uiIcons.crew, income: statIcons.gold,
        livesTaken: statIcons.hp, defended: statIcons.shield, damage: statIcons.boost })[key])
      dt.append(icon, t('party.result.stat.' + key))
      const dd = document.createElement('dd')
      dd.textContent = value == null ? '0' : String(value)
      const pair = document.createElement('div')
      pair.append(dt, dd)
      resultTeam.append(pair)
    }
    if (isMaul) {
      addTeam('sends', team.sends ?? 0)
      addTeam('income', team.income ?? 0)
      addTeam('livesTaken', team.livesTaken ?? 0)
      addTeam('defended', team.defended ?? 0)
    } else if (isCamp) {
      const objective = (encounter.objectives ?? []).find(item => item?.kind === 'tickets')
      addTeam('tickets', objective ? `${objective.progress ?? 0}/${objective.target ?? 0}`
        : encounter.counters?.tickets?.[1] ?? 0)
      addTeam('captures', encounter.counters?.captures?.[0] ?? 0)
      addTeam('eliminations', encounter.counters?.eliminations?.[0] ?? 0)
      addTeam('remaining', encounter.counters?.tickets?.[0] ?? 0)
    } else if (isPractice) {
      const seconds = Math.floor((encounter.counters?.survivalTicks ?? encounter.counters?.activeTicks ?? 0) / 20)
      if (encounter.counters?.practice && encounter.objectives?.[0]?.kind === 'survival') {
        addTeam('highestWave', encounter.counters?.highestWave ?? encounter.counters?.wave ?? 0)
        addTeam('survivalTime', duration(seconds))
      } else {
        addTeam('active', duration(seconds))
      }
      addTeam('kills', team.kills ?? 0)
      addTeam('damage', team.damage ?? 0)
    } else {
      const objective = encounter.objectives?.[0]
      addTeam('kills', team.kills ?? 0)
      addTeam(objective?.kind ?? 'waves', objective
        ? `${objective.progress ?? 0}/${objective.target ?? 0}` : encounter.counters?.wave ?? 0)
      addTeam('lives', encounter.counters?.hearts ?? 0)
      addTeam('towers', encounter.counters?.towers ?? 0)
      addTeam('damage', team.damage ?? 0)
    }
    const rows = encounter.counters?.players?.slice() ?? []
    const columns = (isMaul
      ? ['sends', 'income', 'livesTaken', 'defended']
      : ['kills', 'damage', 'towers']).filter(key => rows.some(row => row[key] > 0))
    resultPlayers.closest('table').hidden = !columns.length
    const headRow = document.createElement('tr')
    const playerHead = document.createElement('th')
    playerHead.scope = 'col'
    playerHead.textContent = t('party.result.player')
    headRow.append(playerHead)
    for (const column of columns) {
      const th = document.createElement('th')
      th.scope = 'col'
      th.dataset.column = column
      th.textContent = t('party.result.stat.' + column)
      headRow.append(th)
    }
    resultHead.append(headRow)
    const bySeat = new Map((roster ?? []).map(member => [member.seat, member]))
    rows.sort((a, b) => a.seat - b.seat)
    for (const row of rows) {
      const tr = document.createElement('tr')
      tr.dataset.seat = String(row.seat)
      const name = document.createElement('th')
      name.scope = 'row'
      name.textContent = memberLabel(bySeat.get(row.seat), row.seat)
      tr.append(name)
      for (const column of columns) {
        const td = document.createElement('td')
        td.dataset.column = column
        td.textContent = String(row[column] ?? 0)
        tr.append(td)
      }
      resultPlayers.append(tr)
    }
    const rewards = encounter.rewards ?? null
    const lines = []
    const unlocked = rewards?.unlocked?.filter(id => !rewards.reveal?.roads?.includes(id))
    if (unlocked?.length) {
      lines.push(t('party.result.unlocked', {
        destinations: unlocked.map(id => destinationTitle({ id })).join(', '),
      }))
    }
    if (rewards?.record) {
      if ((rewards.record.wins ?? 0) > 0) {
        lines.push(t('party.result.record', {
          wins: rewards.record.wins,
          difficulty: difficultyLabel(rewards.record.difficulty ?? encounter.difficulty),
        }))
      }
      const records = rewards.record.bests
      const bests = bestsText(isCamp && records ? {
        activeTicks: records.activeTicks, captures: records.captures, eliminations: records.eliminations,
      } : records)
      if (bests) lines.push(bests)
    }
    if (rewards?.reveal?.roads?.length) {
      lines.push(t('party.reveal.result', {
        roads: rewards.reveal.roads.map(id => destinationTitle({ id })).join(', '),
      }))
    }
    resultRewards.hidden = !lines.length
    if (!lines.length) return
    const heading = document.createElement('strong')
    heading.textContent = t(isPractice ? 'party.result.records' : 'party.result.rewards')
    resultRewards.append(heading)
    for (const line of lines) {
      const p = document.createElement('p')
      p.textContent = line
      resultRewards.append(p)
    }
  }

  function renderStage(snapshot, { online = app.online !== false } = {}) {
    latestStage = snapshot
    const members = Array.isArray(snapshot.run?.roster) ? snapshot.run.roster : []
    const encounter = snapshot.encounter ?? null
    const key = JSON.stringify([snapshot.stage, snapshot.revision, encounter, snapshot.allowed,
      snapshot.reasons, snapshot.outcome, snapshot.ready, snapshot.run?.roster, snapshot.briefing,
      snapshot.briefingReplay, app.seat, online])
    if (key === lastStageKey) return
    lastStageKey = key
    const entering = stage.hidden || stage.dataset.stage !== snapshot.stage
    stage.dataset.stage = snapshot.stage
    stage.dataset.outcome = snapshot.outcome?.result ?? ''
    stageKind.textContent = snapshot.outcome ? outcomeLabel(snapshot.outcome.result) : t('party.stage.' + snapshot.stage)
    stageTitle.textContent = encounter ? encounterTitle(encounter) : t('party.stage')
    stageMeta.textContent = encounter
      ? [destinationMode({ id: encounter.destination, mode: encounter.mode }),
          difficultyLabel(encounter.difficulty)].filter(Boolean).join(' · ')
      : ''
    const result = snapshot.stage === 'result'
    const ticks = encounter?.counters?.activeTicks
    if (result && Number.isFinite(ticks)) {
      const seconds = Math.round(ticks / 20)
      stageMeta.textContent += ' · ' + duration(seconds)
    }
    const distance = result && encounter?.outcome?.result === 'defeat' && !encounter.counters?.practice && encounter?.objectives?.[0]
    stageObjectives.hidden = !distance
    stageObjectives.textContent = distance ? objectiveText(distance) : ''
    stageStatus.textContent = online ? '' : t('party.reconnect')
    stageStatus.hidden = online

    const briefing = snapshot.briefing ?? null
    stageBriefing.hidden = snapshot.stage !== 'briefing' || !briefing
    stageBriefing.dataset.replay = String(!!snapshot.briefingReplay)
    if (!stageBriefing.hidden) {
      fillBriefing(briefing, {
        goal: stageBriefingGoal, novelty: stageBriefingNovelty, steps: stageBriefingSteps,
      })
      if (stage.hidden || stage.dataset.attempt !== encounter.id) {
        stage.dataset.attempt = encounter.id
        stageBriefingDetails.open = !snapshot.briefingReplay
        const models = $('campaignModels')
        models.replaceChildren()
        const id = encounter.destination === 'endless' ? encounter.variant : encounter.destination
        const level = ['ravine', 'mosswood-pass', 'old-foundry'].indexOf(id)
        if (level >= 0 && encounter.mode === 'journey') {
          if (level) models.append(portrait(id, level - 1), level === 1 ? 'I →' : 'II →')
          models.append(portrait(id, level), modelLabel('watchtower') + ' ' + ['I', 'II', 'III'][level])
        } else {
          models.append(portrait(id), destinationTitle({ id }))
        }
      }
      const summary = stageBriefingDetails?.querySelector('summary')
      if (summary) summary.textContent = snapshot.briefingReplay
        ? t('party.briefing.replay') : t('party.briefing.showSteps')
      if (encounter?.id) briefedAttempts.add(encounter.id)
    }
    resultPanel.hidden = snapshot.stage !== 'result' || !encounter
    if (!resultPanel.hidden) renderResultSummary(encounter, members)
    const ready = Array.isArray(snapshot.ready) ? snapshot.ready : []
    const participants = (snapshot.run?.roster ?? []).filter(member => member.bot || member.online)
    stageReadyCount.hidden = snapshot.stage !== 'briefing'
    if (snapshot.stage === 'briefing') {
      stageReadyCount.textContent = t('party.readyCount', {
        ready: ready.length, total: Math.max(ready.length, participants.length),
      })
    }
    readyButton.hidden = snapshot.stage !== 'briefing'
    readyButton.disabled = !online || !snapshot.allowed?.ready
    readyButton.textContent = ready.includes(app.seat) ? t('party.readyCancel') : t('party.ready')
    readyButton.title = localizedReason(snapshot, 'ready', online)
    suspendStageButton.hidden = snapshot.stage !== 'briefing'
    suspendStageButton.disabled = !online || !snapshot.allowed?.suspend
    suspendStageButton.title = localizedReason(snapshot, 'suspend', online)
    retryButton.hidden = snapshot.stage !== 'result' || !encounter?.retryable
    retryButton.disabled = !online || !snapshot.allowed?.retry
    retryButton.title = localizedReason(snapshot, 'retry', online)
    restartButton.hidden = snapshot.stage !== 'result'
    restartButton.disabled = !online || !snapshot.allowed?.restart
    restartButton.title = localizedReason(snapshot, 'restart', online)
    mapReturnButton.hidden = snapshot.stage !== 'result'
    mapReturnButton.disabled = !online || !snapshot.allowed?.mapReturn
    mapReturnButton.title = localizedReason(snapshot, 'mapReturn', online)
    abandonStageButton.hidden = snapshot.stage === 'result'
    abandonStageButton.disabled = !online || !snapshot.allowed?.abandon
    abandonStageButton.title = localizedReason(snapshot, 'abandon', online)
    const primaryReason = !online ? t('party.reconnect')
      : snapshot.stage === 'result'
        ? localizedReason(snapshot, 'mapReturn', online)
        : localizedReason(snapshot, 'suspend', online)
    stageReason.textContent = primaryReason
    stageReason.hidden = !primaryReason
    renderPartyStrip($('campaignStageStrip'), members, app.seat)
    if (snapshot.stage === 'briefing') {
      for (const [i, item] of [...$('campaignStageStrip').children].entries()) {
        if (ready.includes(members[i].seat)) item.querySelector('small').textContent = '✓ ' + t('party.ready')
      }
    }
    stage.dataset.revision = snapshot.revision
    stage.hidden = false
    if (entering && !document.querySelector('dialog[open]')) {
      const first = ['victory', 'ended'].includes(stage.dataset.outcome) ? mapReturnButton
        : stage.querySelector('.party-map-actions button:not([hidden]):not(:disabled)')
      first?.focus({ preventScroll: true })
    }
  }

  function renderActive(snapshot, { online = app.online !== false } = {}) {
    if (controls.hidden) $('campaignMenu').open = false
    latestActive = snapshot
    const encounter = snapshot.encounter ?? null
    const key = JSON.stringify([snapshot.revision, encounter?.id, encounter?.objectives,
      snapshot.allowed, snapshot.reasons, snapshot.briefing, online])
    if (key === lastActiveKey) return
    lastActiveKey = key
    controlsTitle.textContent = encounter ? encounterTitle(encounter) : t('party.stage')
    controlsMeta.textContent = [
      t('party.stage.active'),
      encounter ? destinationMode({ id: encounter.destination, mode: encounter.mode }) : '',
      encounter ? difficultyLabel(encounter.difficulty) : '',
      encounter ? objectiveText(encounter.objectives?.[0]) : '',
    ].filter(Boolean).join(' · ')
    controlsSuspend.disabled = !online || !snapshot.allowed?.suspend
    controlsSuspend.title = localizedReason(snapshot, 'suspend', online)
    if (controlsEndSession) {
      const practice = encounter?.counters?.practice === true || encounter?.mode === 'endless'
      controlsEndSession.hidden = !practice
      controlsEndSession.disabled = !online || !snapshot.allowed?.endSession
      controlsEndSession.title = localizedReason(snapshot, 'endSession', online)
    }
    controlsAbandon.disabled = !online || !snapshot.allowed?.abandon
    controlsAbandon.title = localizedReason(snapshot, 'abandon', online)
    const reason = !online ? t('party.reconnect')
      : localizedReason(snapshot, 'suspend', online)
    controlsReason.textContent = reason
    controlsReason.hidden = !reason
    const briefing = snapshot.briefing ?? null
    helpToggle.hidden = !briefing
    $('campaignHelpTitle').textContent = t('party.briefing.recap')
    helpToggle.textContent = helpOpen ? t('party.briefing.closeHelp') : t('party.briefing.help')
    fillBriefing(briefing, { goal: helpGoal, novelty: helpNovelty, steps: helpSteps })
    const attemptId = encounter?.id ?? null
    if (!briefing) {
      showHelp(false)
    } else if (attemptId && !briefedAttempts.has(attemptId) && !recappedAttempts.has(attemptId)) {
      recappedAttempts.add(attemptId)
      showHelp(true)
    } else if (!attemptId || briefedAttempts.has(attemptId)) {
      showHelp(helpOpen && !!briefing)
    } else {
      showHelp(helpOpen)
    }
    controls.hidden = false
  }

  function update(snapshot) {
    checkConfirmation(snapshot)
    lastStageKey = null
    hideCelebration()
    stage.hidden = true
    controls.hidden = true
    const entering = panel.hidden
    if (entering) {
      showDetails(false)
      arriving = true
      inspectedDestination = null
      revealAward = latestStage?.encounter?.rewards?.unlocked
      latestStage = null
    }
    panel.hidden = false
    render(snapshot)
    if (entering && !isEditableTarget(document.activeElement))
      panel.focus({ preventScroll: true })
  }
  function updateStage(snapshot, celebrate) {
    checkConfirmation(snapshot)
    if (!panel.hidden) landscape?.release()
    panel.hidden = true
    controls.hidden = true
    lastKey = null
    renderStage(snapshot)
    if (celebrate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      celebration.hidden = false
      celebration.focus({ preventScroll: true })
      celebrationTimer = setTimeout(() => celebration.click(), 1600)
    }
  }
  function updateActive(snapshot) {
    checkConfirmation(snapshot)
    if (!stage.hidden) closeStage()
    if (!panel.hidden) landscape?.release()
    panel.hidden = true
    renderActive(snapshot)
  }
  function offline() {
    cancelConfirmation()
    lastKey = null
    lastStageKey = null
    lastActiveKey = null
    if (!panel.hidden && latest) render(latest, { online: false })
    if (!stage.hidden && latestStage) renderStage(latestStage, { online: false })
    if (!controls.hidden && latestActive) renderActive(latestActive, { online: false })
  }
  function close() {
    inspectedDestination = null
    showDetails(false)
    showHelp(false)
    if (!panel.hidden) landscape?.release()
    panel.hidden = true
    hideCelebration()
    stage.hidden = true
    controls.hidden = true
    latest = null
    latestStage = null
    latestActive = null
    lastKey = null
    lastStageKey = null
    lastActiveKey = null
    cancelConfirmation()
  }
  function closeStage() {
    hideCelebration()
    stage.hidden = true
    latestStage = null
    lastStageKey = null
  }
  function closeControls() {
    controls.hidden = true
    showHelp(false)
    helpToggle.hidden = true
    latestActive = null
    lastActiveKey = null
  }
  return {
    update, updateStage, updateActive, offline, close, closeStage, closeControls,
    isOpen: () => !panel.hidden, isStageOpen: () => !stage.hidden,
  }
}
