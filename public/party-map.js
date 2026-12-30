// Party strip and management controls for the isolated campaign map stage. The server owns
// party, leader, difficulty and allowed actions; this module only renders them.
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

function reasonText(snapshot, online) {
  if (!online) return t('party.reconnect')
  const reason = snapshot.reasons?.launch
  if (!reason) {
    if (!Array.isArray(snapshot.destinations) || !snapshot.destinations.length)
      return t('party.reason.noDestination')
    return ''
  }
  return t('party.reason.' + reason)
}

export function createPartyMap(app, { send, onLeave }) {
  const panel = $('partyMap')
  const list = $('partyMapRoster')
  const title = $('partyMapTitle')
  const meta = $('partyMapMeta')
  const status = $('partyMapStatus')
  const difficulty = $('partyMapDifficulty')
  const preference = $('partyMapPreference')
  const swap = $('partyMapSwap')
  const launch = $('partyMapLaunch')
  const launchReason = $('partyMapLaunchReason')
  const hint = $('partyMapHint')
  let latest = null
  let lastKey = null
  let difficultiesKey = ''
  let preferencesKey = ''

  function button(label, onclick, { disabled = false, className = '', title = '' } = {}) {
    const el = document.createElement('button')
    el.type = 'button'
    el.textContent = label
    if (className) el.className = className
    el.disabled = disabled
    if (title) el.title = title
    el.onclick = onclick
    return el
  }

  const details = $('partyDetails')
  const toggle = $('partyToggle')
  function showDetails(open) {
    details.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
  }
  toggle.onclick = () => showDetails(details.hidden)
  $('partyClose').onclick = () => showDetails(false)
  document.addEventListener('keydown', event => {
    if (panel.hidden || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        document.querySelector('dialog[open]') || isEditableTarget(event.target)) return
    const escape = event.key === 'Escape' && !details.hidden
    if (!escape && (event.key !== 'Tab' || hasKeyboardFocus(event.target))) return
    event.preventDefault()
    if (!event.repeat) showDetails(!escape && details.hidden)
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
  launch.onclick = () => {
    if (!app.online) return
    send('launch')
  }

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

  function render(snapshot, { online = app.online !== false } = {}) {
    latest = snapshot
    const party = snapshot.party ?? { members: [], leader: null, difficulty: 'normal' }
    const members = Array.isArray(party.members) ? party.members : []
    const own = members.find(member => member.seat === app.seat) ?? null
    const key = JSON.stringify([party.members, party.difficulty, snapshot.run?.name, snapshot.allowed, snapshot.transfers, snapshot.reasons, snapshot.destinations, app.seat, online])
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
    const reason = reasonText(snapshot, online)
    launch.textContent = t('party.launch')
    launch.disabled = !online || !snapshot.allowed?.launch || !destinations.length
    launch.title = reason
    launchReason.textContent = reason
    launchReason.hidden = !reason
    hint.textContent = destinations.length ? '' : t('party.hint')
    hint.hidden = !!destinations.length
    panel.hidden = false
  }

  function update(snapshot) {
    panel.hidden = false
    render(snapshot)
  }
  function offline() {
    lastKey = null
    if (latest) render(latest, { online: false })
  }
  function close() {
    showDetails(false)
    panel.hidden = true
    latest = null
    lastKey = null
  }
  return { update, offline, close, isOpen: () => !panel.hidden }
}
