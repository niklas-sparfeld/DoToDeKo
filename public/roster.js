// Shared rendering for player rosters in the lobby, waiting room and in-game stats dashboard.
import { rules, ranger, itemTint, INVENTORY_SIZE } from './config.js'
import { svgWrap, uiIcons, itemIcons, itemIconKey } from './icons.js'
import { BLUEPRINT, WORKER, isBuilderType } from './builders.js'

export function playerName(member) {
  return member.name || 'Player ' + member.seat
}
// Name of the player or AI seat controlling a character.
export function controllerName(roster, seat) {
  if (!Number.isInteger(seat)) return ''
  const member = Array.isArray(roster) ? roster.find(p => p.seat === seat) : null
  return member ? playerName(member) : 'Player ' + seat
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
  if (type === 'ranger') return ranger.name
  if (type === BLUEPRINT) return 'Blueprint'
  if (type === WORKER) return rules?.loadouts?.builder?.name ?? 'Builder'
  if (Number.isInteger(type) && type >= 0) return rules?.loadouts?.heroes?.[type]?.name ?? 'Warden'
  return ''
}
export function roleGlyphMarkup(kind) {
  return kind === 'crew' ? svgWrap(uiIcons.crew) : ''
}
export function memberKind(member) {
  if (!member) return null
  if (member.kind === 'crew' || member.kind === 'warden') return member.kind
  if (member.role === characterTitle(WORKER) || member.role === characterTitle(BLUEPRINT) || member.role === ranger.name) return 'crew'
  if (member.role && member.role !== 'Watching') return 'warden'
  return null
}
function playerDetail(member) {
  let detail = member.role || 'Watching'
  if (Number.isInteger(member.level)) detail += ' · Lv ' + member.level
  if (member.team === 0) detail += ' · Teal'
  else if (member.team === 1) detail += ' · Red'
  return detail
}
export function playerState(member) {
  if (member.waiting) return ['Waiting', 'away']
  if (member.dead || member.respawn > 0)
    return [member.respawn > 0 ? 'Dead · ' + member.respawn + 's' : 'Dead · choosing', 'down']
  if (member.online === false) return ['Away', 'away']
  if (member.ready === true) return ['Ready', 'ready']
  if (member.ready === false) return ['Not ready', 'away']
  return null
}
// In-battle status: everyone gets an explicit label, including healthy players.
export function battleState(member) {
  if (member.dead || member.respawn > 0)
    return [member.respawn > 0 ? 'Respawning · ' + member.respawn + 's' : 'Dead · choosing', 'down']
  if (member.waiting) return ['Waiting', 'away']
  if (member.online === false) return ['Away', 'away']
  if (member.deployed === false || !member.role || member.role === 'Watching') return ['Not deployed', 'away']
  return ['Alive', 'alive']
}
export function rosterKey(roster, seat, online, world) {
  return JSON.stringify([roster, seat, online, world])
}
export function slotSummary(slots) {
  if (!slots || !Number.isInteger(slots.used) || !Number.isInteger(slots.cap)) return null
  if (slots.team && Number.isInteger(slots.team.used) && Number.isInteger(slots.team.cap))
    return slots.used + '/' + slots.cap + ' · Team ' + slots.team.used + '/' + slots.team.cap
  if (Number.isInteger(slots.queued))
    return slots.used + '/' + slots.cap + (slots.queued > 0 ? ' · ' + slots.queued + ' queued' : '')
  return slots.used + ' / ' + slots.cap
}
function slotTitle(slots, deployed, team) {
  if (!slots) return deployed ? 'No tower slots in this area' : 'No tower slots while watching'
  const excess = (value, share) => value > share ? ' · ' + (value - share) + ' over' : ''
  if (slots.team && Number.isInteger(slots.team.used)) {
    const row = slots
    const t = slots.team
    return 'Personal share ' + row.used + '/' + row.cap +
      ' (' + row.built + ' built, ' + row.reserved + ' reserved, ' + row.free + ' remaining' +
      excess(row.used, row.cap) + ')' +
      ' · World total ' + t.used + '/' + t.cap +
      ' (' + t.built + ' built, ' + t.reserved + ' reserved, ' + t.free + ' remaining' +
      excess(t.used, t.cap) + ')'
  }
  if (team) {
    const queued = Number.isInteger(slots.queued) ? slots.queued : 0
    const free = Math.max(0, slots.cap - slots.used - queued)
    return slots.used + ' built of ' + slots.cap + ' shared team tower slots' +
      (queued ? ' · ' + queued + ' queued' : '') + ' · ' + free + ' available'
  }
  return slots.used + ' built of ' + slots.cap + ' personal tower slots'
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
    you.textContent = 'You'
    parent.append(you)
  }
  if (member.bot) {
    const ai = document.createElement('span')
    ai.className = 'player-tag ai'
    ai.textContent = 'AI'
    parent.append(ai)
  }
  if (memberKind(member) === 'crew') {
    const mark = document.createElement('span')
    mark.className = 'player-kind crew'
    mark.setAttribute('role', 'img')
    mark.title = 'Your own crew · tools and weapons stay with the player'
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
  const plural = unit === 'hero' ? 'heroes' : unit + 's'
  return n + ' ' + (n === 1 ? unit : plural)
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
  key.textContent = 'Items'
  cell.append(key)
  const entries = inventoryEntries(member.inventory)
  if (!entries) {
    const none = document.createElement('span')
    none.className = 'dash-value dash-empty'
    none.textContent = '—'
    none.title = memberKind(member) === 'crew' ? 'Crew do not carry an item pack' : 'No item pack'
    cell.title = none.title
    cell.append(none)
    return cell
  }
  const pips = document.createElement('span')
  pips.className = 'dash-items'
  const names = []
  pips.setAttribute('role', 'img')
  for (const entry of entries) {
    if (entry) names.push(entry.name)
    const pip = document.createElement('span')
    pip.className = 'dash-item' + (entry ? '' : ' empty')
    pip.title = entry ? entry.name : 'Empty'
    if (entry) {
      pip.style.setProperty('--item-color', itemTint(entry))
      pip.innerHTML = svgWrap(itemIcons[itemIconKey(entry)])
    }
    pips.append(pip)
  }
  const summary = (member.role || 'Hero') + ' items: ' + (names.length ? names.join(', ') : 'none')
  pips.setAttribute('aria-label', summary)
  pips.title = names.length ? names.join(', ') : 'Empty item pack'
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
    grid.append(dashCell(personal ? 'Player / team towers' : team ? 'Team towers' : 'Tower slots', slots ?? '—',
      slotTitle(member.slots, member.deployed, team)))
    grid.append(dashItems(member))
    const stats = member.stats
    grid.append(
      dashCell('Character kills', stats ? killPair(stats.minionKills, stats.heroKills) : '—'),
      dashCell('Tower kills', stats ? killPair(stats.towerMinionKills, stats.towerHeroKills) : '—'),
    )
    item.append(grid)
    list.append(item)
  }
}
