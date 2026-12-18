// Shared rendering for player rosters in the lobby and the in-game overview.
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
export function rosterKey(roster, seat, online, world) {
  return JSON.stringify([roster, seat, online, world])
}
function killLabel(count, unit) {
  return (Number.isInteger(count) && count > 0 ? count : 0) + ' ' + unit + (count === 1 ? '' : 's')
}
function statsLine(member) {
  const stats = member.stats
  if (!stats) return null
  const line = document.createElement('span')
  line.className = 'player-stats'
  for (const [label, minions, heroes] of [
    ['Kills', stats.minionKills, stats.heroKills],
    ['Towers', stats.towerMinionKills, stats.towerHeroKills],
  ]) {
    const group = document.createElement('span')
    const name = document.createElement('b')
    name.textContent = label
    group.append(name, document.createTextNode(
      ' ' + killLabel(minions, 'minion') + ' · ' + killLabel(heroes, 'hero'),
    ))
    line.append(group)
  }
  return line
}
export function renderPlayerList(list, roster, { seat, stats = false } = {}) {
  list.replaceChildren()
  for (const member of roster) {
    const item = document.createElement('li')
    item.style.setProperty('--accent', playerColor(member))
    if (member.online === false) item.classList.add('offline')
    const dot = document.createElement('i')
    dot.className = 'player-dot'
    dot.setAttribute('aria-hidden', 'true')
    const name = document.createElement('b')
    name.className = 'player-name'
    name.textContent = playerName(member)
    item.append(dot, name)
    if (seat === member.seat) {
      const you = document.createElement('span')
      you.className = 'player-you'
      you.textContent = 'You'
      item.append(you)
    }
    const role = document.createElement('span')
    role.className = 'player-role'
    role.textContent = playerDetail(member)
    item.append(role)
    const status = playerState(member)
    if (status) {
      if (status[1] === 'down') item.classList.add('down')
      const state = document.createElement('span')
      state.className = 'player-state ' + status[1]
      state.textContent = status[0]
      item.append(state)
    }
    if (stats) {
      const line = statsLine(member)
      if (line) item.append(line)
    }
    list.append(item)
  }
}
