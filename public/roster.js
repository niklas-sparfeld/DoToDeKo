// Shared rendering for player rosters in the lobby, waiting room and in-game stats dashboard.
import { rules, ranger, itemTint, INVENTORY_SIZE } from './config.js'
import { svgWrap, uiIcons, itemIcons, itemIconKey } from './icons.js'
import { BLUEPRINT, WORKER, isBuilderType } from './builders.js'
import { t, content, tn } from './i18n.js'
import { roleTypeForPreference } from './party.js'

export function playerName(member) {
  return member.name || t('roster.playerSeat', { seat: member.seat })
}
// Name of the player or AI seat controlling a character.
export function controllerName(roster, seat) {
  if (!Number.isInteger(seat)) return ''
  const member = Array.isArray(roster) ? roster.find(p => p.seat === seat) : null
  return member ? playerName(member) : t('roster.playerSeat', { seat })
}

export function displayRole(role) {
  if (!role) return t('roster.watching')
  if (role === 'Watching') return t('roster.watching')
  if (role === 'Builder') return t('character.builder')
  if (role === 'Blueprint') return t('character.blueprint')
  if (role === 'Rifleman') return t('character.ranger')
  const hero = rules?.loadouts?.heroes?.find?.(entry => entry.name === role)
  if (hero) return content('hero', hero.id, 'name', hero.name)
  return role
}
export function heroDisplayName(type, fallback = '') {
  if (type === 'ranger') return t('character.ranger', undefined, fallback || ranger.name)
  if (type === BLUEPRINT) return t('character.blueprint', undefined, fallback || 'Blueprint')
  if (type === WORKER) return content('builder', 'builder', 'name', fallback || 'Builder')
  if (Number.isInteger(type) && type >= 0 && rules.loadouts.heroes[type]) {
    const hero = rules.loadouts.heroes[type]
    return content('hero', hero.id, 'name', fallback || hero.name)
  }
  return fallback
}
export function itemDisplayName(item) {
  if (!item) return ''
  if (item.id) return content('item', item.id, 'name', item.name)
  const indexed = rules?.loadouts?.items?.find?.(entry => entry.name === item.name)
  return indexed?.id ? content('item', indexed.id, 'name', indexed.name) : item.name
}
export function itemDisplayDescription(item) {
  if (!item) return ''
  if (item.id) return content('item', item.id, 'description', item.description ?? '')
  const indexed = rules?.loadouts?.items?.find?.(entry => entry.name === item.name)
  return indexed?.id ? content('item', indexed.id, 'description', indexed.description ?? '') : (item.description ?? '')
}
export function playerColor(member) {
  if (member.team === 0) return '#51f8d6'
  if (member.team === 1) return '#ff8475'
  return member.color || '#a9c1bb'
}
// Builder and Rifleman are personal crew copies; named heroes are shared Wardens.
export function characterKind(type) {
  if (type === 'ranger' || isBuilderType(type)) return 'crew'
  return Number.isInteger(type) && type >= 0 && !!rules?.loadouts?.heroes?.[type] ? 'warden' : null
}
export function characterTitle(type) {
  if (type === 'ranger') return t('character.ranger', undefined, ranger.name)
  if (type === BLUEPRINT) return t('character.blueprint')
  if (type === WORKER) return content('builder', 'builder', 'name', rules?.loadouts?.builder?.name ?? 'Builder')
  if (Number.isInteger(type) && type >= 0 && rules?.loadouts?.heroes?.[type]) {
    const hero = rules.loadouts.heroes[type]
    return content('hero', hero.id, 'name', hero.name)
  }
  if (Number.isInteger(type) && type >= 0) return t('character.warden')
  return ''
}
export function roleGlyphMarkup(kind) {
  return kind === 'crew' ? svgWrap(uiIcons.crew) : ''
}
export function memberKind(member) {
  if (!member) return null
  if (member.kind === 'crew' || member.kind === 'warden') return member.kind
  if (member.role === 'Builder' || member.role === 'Blueprint' || member.role === ranger.name ||
      member.role === characterTitle(WORKER) || member.role === characterTitle(BLUEPRINT)) return 'crew'
  if (member.role && member.role !== 'Watching') return 'warden'
  return null
}
function playerDetail(member) {
  let detail = displayRole(member.role || 'Watching')
  if (Number.isInteger(member.level)) detail += ' · ' + t('common.lvCompact', { level: member.level })
  if (member.team === 0) detail += ' · ' + t('common.teal')
  else if (member.team === 1) detail += ' · ' + t('common.red')
  return detail
}
export function playerState(member) {
  if (member.waiting) return [t('roster.state.waiting'), 'away']
  if (member.dead || member.respawn > 0)
    return [member.respawn > 0
      ? t('roster.state.deadSeconds', { seconds: member.respawn })
      : t('roster.state.deadChoosing'), 'down']
  if (member.online === false) return [t('roster.state.away'), 'away']
  if (member.ready === true) return [t('roster.state.ready'), 'ready']
  if (member.ready === false) return [t('roster.state.notReady'), 'away']
  return null
}
// In-battle status: everyone gets an explicit label, including healthy players.
export function battleState(member) {
  if (member.dead || member.respawn > 0)
    return [member.respawn > 0
      ? t('roster.state.respawningSeconds', { seconds: member.respawn })
      : t('roster.state.deadChoosing'), 'down']
  if (member.waiting) return [t('roster.state.waiting'), 'away']
  if (member.online === false) return [t('roster.state.away'), 'away']
  if (member.deployed === false || !member.role || member.role === 'Watching') return [t('roster.state.notDeployed'), 'away']
  return [t('roster.state.alive'), 'alive']
}
export function rosterKey(roster, seat, online, world) {
  return JSON.stringify([roster, seat, online, world])
}
export function slotSummary(slots) {
  if (!slots || !Number.isInteger(slots.used) || !Number.isInteger(slots.cap)) return null
  if (slots.team && Number.isInteger(slots.team.used) && Number.isInteger(slots.team.cap))
    return slots.used + '/' + slots.cap + ' · ' + t('roster.slotSummaryTeam', {
      used: slots.team.used, cap: slots.team.cap,
    })
  if (Number.isInteger(slots.queued))
    return slots.used + '/' + slots.cap + (slots.queued > 0 ? ' · ' + t('roster.queuedCount', { count: slots.queued }) : '')
  return slots.used + ' / ' + slots.cap
}
function slotTitle(slots, deployed, team) {
  if (!slots) return t(deployed ? 'roster.noTowerSlotsArea' : 'roster.noTowerSlotsWatching')
  const excess = (value, share) => value > share ? ' · ' + t('roster.overCount', { count: value - share }) : ''
  if (slots.team && Number.isInteger(slots.team.used)) {
    const row = slots
    const teamSlots = slots.team
    return t('roster.personalShareTitle', {
      used: row.used, cap: row.cap, built: row.built, reserved: row.reserved, free: row.free,
      excess: excess(row.used, row.cap),
      teamUsed: teamSlots.used, teamCap: teamSlots.cap, teamBuilt: teamSlots.built,
      teamReserved: teamSlots.reserved, teamFree: teamSlots.free,
      teamExcess: excess(teamSlots.used, teamSlots.cap),
    })
  }
  if (team) {
    const queued = Number.isInteger(slots.queued) ? slots.queued : 0
    const free = Math.max(0, slots.cap - slots.used - queued)
    return t('roster.sharedTeamTitle', {
      used: slots.used, cap: slots.cap, queued, free,
      queuedText: queued ? ' · ' + t('roster.queuedCount', { count: queued }) : '',
    })
  }
  return t('roster.personalTitle', { used: slots.used, cap: slots.cap })
}
export function inventoryEntries(inventory) {
  if (!Array.isArray(inventory)) return null
  return Array.from({ length: INVENTORY_SIZE }, (_, slot) => {
    const id = inventory[slot]
    return Number.isInteger(id) && id > 0 ? rules.loadouts.items[id] ?? null : null
  })
}
function appendIdentity(parent, member, seat) {
  const dot = document.createElement('i')
  dot.className = 'player-dot'
  dot.setAttribute('aria-hidden', 'true')
  const name = document.createElement('b')
  name.className = 'player-name'
  name.textContent = playerName(member)
  parent.append(dot, name)
  if (seat === member.seat) {
    const you = document.createElement('span')
    you.className = 'player-you'
    you.textContent = t('common.you')
    parent.append(you)
  }
  if (member.bot) {
    const ai = document.createElement('span')
    ai.className = 'player-tag ai'
    ai.textContent = t('common.ai')
    parent.append(ai)
  }
  if (memberKind(member) === 'crew') {
    const mark = document.createElement('span')
    mark.className = 'player-kind crew'
    mark.setAttribute('role', 'img')
    mark.title = t('roster.crewOwnTitle')
    mark.setAttribute('aria-label', mark.title)
    mark.innerHTML = roleGlyphMarkup('crew')
    parent.append(mark)
  }
  const role = document.createElement('span')
  role.className = 'player-role'
  role.textContent = playerDetail(member)
  parent.append(role)
}
function statusBadge(status) {
  if (!status) return null
  const state = document.createElement('span')
  state.className = 'player-state ' + status[1]
  state.textContent = status[0]
  return state
}
function killLabel(count, unit) {
  const n = Number.isInteger(count) && count > 0 ? count : 0
  return tn('roster.kill.' + unit, n)
}
function killPair(minions, heroes) {
  return killLabel(minions, 'minion') + ' · ' + killLabel(heroes, 'hero')
}
export function renderPlayerList(list, roster, { seat } = {}) {
  list.replaceChildren()
  for (const member of roster) {
    const item = document.createElement('li')
    item.style.setProperty('--accent', playerColor(member))
    if (member.online === false) item.classList.add('offline')
    appendIdentity(item, member, seat)
    const status = playerState(member)
    if (status?.[1] === 'down') item.classList.add('down')
    const badge = statusBadge(status)
    if (badge) item.append(badge)
    list.append(item)
  }
}
function dashCell(label, value, title) {
  const cell = document.createElement('div')
  cell.className = 'dash-cell'
  if (title) cell.title = title
  const key = document.createElement('span')
  key.className = 'dash-label'
  key.textContent = label
  const val = document.createElement('span')
  val.className = 'dash-value'
  val.textContent = value
  cell.append(key, val)
  return cell
}
function dashItems(member) {
  const cell = document.createElement('div')
  cell.className = 'dash-cell'
  const key = document.createElement('span')
  key.className = 'dash-label'
  key.textContent = t('roster.items')
  cell.append(key)
  const entries = inventoryEntries(member.inventory)
  if (!entries) {
    const none = document.createElement('span')
    none.className = 'dash-value dash-empty'
    none.textContent = '—'
    none.title = t(memberKind(member) === 'crew' ? 'roster.crewNoItemPack' : 'roster.noItemPack')
    cell.title = none.title
    cell.append(none)
    return cell
  }
  const pips = document.createElement('span')
  pips.className = 'dash-items'
  const names = []
  pips.setAttribute('role', 'img')
  for (const entry of entries) {
    const name = entry ? itemDisplayName(entry) : ''
    if (entry) names.push(name)
    const pip = document.createElement('span')
    pip.className = 'dash-item' + (entry ? '' : ' empty')
    pip.title = entry ? name : t('common.empty')
    if (entry) {
      pip.style.setProperty('--item-color', itemTint(entry))
      pip.innerHTML = svgWrap(itemIcons[itemIconKey(entry)])
    }
    pips.append(pip)
  }
  const summary = t('roster.heroItemsSummary', {
    role: displayRole(member.role || 'Hero'),
    items: names.length ? names.join(', ') : t('common.none'),
  })
  pips.setAttribute('aria-label', summary)
  pips.title = names.length ? names.join(', ') : t('roster.emptyItemPack')
  cell.append(pips)
  return cell
}
// Read-only in-battle dashboard: identity, live/respawn status, tower slots,
// carried Warden items and per-world character/tower kill tallies.
export function renderPlayerDashboard(list, roster, { seat } = {}) {
  list.replaceChildren()
  for (const member of roster) {
    const item = document.createElement('li')
    item.className = 'player-card'
    item.style.setProperty('--accent', playerColor(member))
    if (member.online === false) item.classList.add('offline')
    const head = document.createElement('div')
    head.className = 'player-head'
    appendIdentity(head, member, seat)
    const status = battleState(member)
    if (status?.[1] === 'down') item.classList.add('down')
    const badge = statusBadge(status)
    if (badge) head.append(badge)
    item.append(head)
    const grid = document.createElement('div')
    grid.className = 'player-dashboard'
    const slots = slotSummary(member.slots)
    const team = Number.isInteger(member.slots?.queued)
    const personal = !!member.slots?.team
    grid.append(dashCell(t(personal ? 'roster.playerTeamTowers' : team ? 'roster.teamTowers' : 'roster.towerSlots'), slots ?? '—',
      slotTitle(member.slots, member.deployed, team)))
    grid.append(dashItems(member))
    const stats = member.stats
    grid.append(
      dashCell(t('roster.characterKills'), stats ? killPair(stats.minionKills, stats.heroKills) : '—'),
      dashCell(t('roster.towerKills'), stats ? killPair(stats.towerMinionKills, stats.towerHeroKills) : '—'),
    )
    item.append(grid)
    list.append(item)
  }
}
export function rolePreferenceText(preference) {
  if (!preference) return t('party.preference.none')
  const type = roleTypeForPreference(preference)
  if (type == null) return t('party.preference.unknown')
  return heroDisplayName(type, preference)
}

export function partyMemberState(member) {
  if (!member) return null
  if (member.bot) return [t('party.state.companion'), 'ready']
  if (member.online === false || member.waiting) return [t('party.state.offline'), 'away']
  return [t('party.state.connected'), 'ready']
}

export function replacementText(replacement) {
  if (!replacement) return ''
  const preferred = rolePreferenceText(replacement.preference)
  const actual = rolePreferenceText(replacement.actual)
  return t('party.replacement', { preferred, actual })
}

// Plain map roster used by the map screen and the TAB glance. Actions are
// supplied by the view so the same rows stay testable without client wiring.
export function renderPartyRoster(list, party, { seat, onAction } = {}) {
  list.replaceChildren()
  const members = Array.isArray(party?.members) ? party.members : []
  for (const member of members) {
    const item = document.createElement('li')
    item.className = 'party-member'
    item.style.setProperty('--accent', playerColor(member))
    if (!member.bot && member.online === false) item.classList.add('offline')
    const dot = document.createElement('i')
    dot.className = 'player-dot'
    dot.setAttribute('aria-hidden', 'true')
    const name = document.createElement('b')
    name.className = 'player-name'
    name.textContent = member.bot ? 'AI ' + member.seat : playerName(member)
    item.append(dot, name)
    if (member.seat === seat) {
      const you = document.createElement('span')
      you.className = 'player-you'
      you.textContent = t('common.you')
      item.append(you)
    }
    if (member.bot) {
      const ai = document.createElement('span')
      ai.className = 'player-tag ai'
      ai.textContent = t('common.ai')
      item.append(ai)
    }
    if (member.leader) {
      const leader = document.createElement('span')
      leader.className = 'player-tag leader'
      leader.textContent = t('party.leader')
      item.append(leader)
    }
    const role = document.createElement('span')
    role.className = 'player-role'
    role.textContent = rolePreferenceText(member.rolePreference)
    item.append(role)
    const badge = statusBadge(partyMemberState(member))
    if (badge) item.append(badge)
    if (member.replacement) {
      const note = document.createElement('small')
      note.className = 'party-replacement'
      note.textContent = replacementText(member.replacement)
      item.append(note)
    }
    if (member.swapFrom) {
      const swap = document.createElement('span')
      swap.className = 'player-state ready'
      swap.textContent = t('party.swapIncoming', { seat: member.swapFrom })
      item.append(swap)
    }
    const actions = typeof onAction === 'function' ? onAction(member, party) : null
    if (Array.isArray(actions) && actions.some(Boolean)) {
      const row = document.createElement('div')
      row.className = 'room-actions'
      for (const action of actions) {
        if (!action) continue
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = action.label
        if (action.className) button.className = action.className
        button.disabled = !!action.disabled
        if (action.title) button.title = action.title
        button.onclick = action.onclick
        row.append(button)
      }
      if (row.children.length) item.append(row)
    }
    list.append(item)
  }
}
