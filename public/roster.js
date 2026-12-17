// Shared rendering for player rosters in the lobby and the in-game overview.
export function playerName(member) {
  return member.name || 'Player ' + member.seat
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
function playerState(member) {
  if (member.online === false) return ['Away', 'away']
  if (member.respawn > 0) return ['Respawning ' + member.respawn + 's', 'down']
  return null
}
export function rosterKey(roster, seat, online) {
  return JSON.stringify([roster, seat, online])
}
export function renderPlayerList(list, roster, { seat } = {}) {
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
      const state = document.createElement('span')
      state.className = 'player-state ' + status[1]
      state.textContent = status[0]
      item.append(state)
    }
    list.append(item)
  }
}
