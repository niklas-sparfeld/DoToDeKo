import { controllerName } from './roster.js'

const $ = id => document.getElementById(id)
const NOTICE_MS = 5000
const LEAVE_MS = 350
const MAX_VISIBLE = 5
const TEAM_COLOR = ['#3ff2d4', '#ff6f60']
const COLORS = {
  hero: '#ffda83',
  rifle: '#22e7ce',
  mine: '#ffb463',
  grenade: '#ff9d45',
  tower: '#b7d8e5',
  elite: '#ffe49b',
  down: '#ff8475',
}

function possessive(name) {
  return name === 'You' ? 'Your' : name + "'s"
}

function actorName(notice, roster, seat) {
  if (!notice.player) return notice.actor ?? ''
  const who = notice.player === seat ? 'You' : controllerName(roster, notice.player)
  const role = notice.source === 'tower' ? 'tower' : notice.actor ?? 'Hero'
  return possessive(who) + ' ' + role
}

export function noticeView(notice, { roster, seat } = {}) {
  if (notice.kind === 'flag') {
    const team = notice.team === 0 ? 'Teal' : notice.team === 1 ? 'Red' : 'A team'
    return {
      kind: 'flag',
      glyph: '⚑',
      text: team + ' captured ' + notice.flag,
      color: TEAM_COLOR[notice.team] ?? COLORS.hero,
    }
  }
  if (notice.kind === 'structure') {
    const owner = notice.team === 0 ? 'Teal' : 'Red'
    const lost = notice.team === 0
    return {
      kind: 'structure',
      glyph: '▣',
      text: owner + ' ' + String(notice.structure ?? 'structure').toLowerCase() + ' destroyed',
      color: lost ? COLORS.down : COLORS.hero,
    }
  }
  if (notice.kind === 'banner') {
    return {
      kind: 'banner',
      glyph: '⚑',
      text: notice.text ?? (notice.ring ? 'Red banner toward ' + notice.ring : 'Red banner'),
      color: COLORS.down,
    }
  }
  if (notice.kind === 'breach') {
    return {
      kind: 'breach',
      glyph: '⚠',
      text: notice.text ?? 'The road is sealed',
      color: COLORS.down,
    }
  }
  if (notice.kind === 'handover') {
    return {
      kind: 'handover',
      glyph: '✦',
      text: notice.text ?? '',
      color: COLORS.hero,
    }
  }
  if (notice.kind === 'bonus') {
    return {
      kind: 'bonus',
      glyph: '+',
      text: notice.text ?? '',
      color: COLORS.elite,
    }
  }
  if (notice.kind === 'kill') {
    const source = notice.source ?? 'hero'
    const glyph = source === 'rifle' ? '◎' : source === 'mine' || source === 'grenade' ? '◉' : source === 'tower' ? '▣' : '✦'
    let color = source === 'rifle' ? COLORS.rifle : source === 'mine' ? COLORS.mine : source === 'grenade' ? COLORS.grenade
      : source === 'tower' ? COLORS.tower : COLORS.hero
    if (notice.elite) color = COLORS.elite
    if (!notice.player) color = COLORS.down
    const actor = actorName(notice, roster, seat)
    let text
    if (notice.victimPlayer) {
      const victim = notice.victimPlayer === seat
        ? 'you'
        : possessive(controllerName(roster, notice.victimPlayer)) + ' Rifleman'
      text = actor + ' killed ' + victim
    } else {
      text = actor + ' ' + (notice.elite ? 'felled' : 'killed') + ' ' + notice.victim
    }
    if (notice.zone === 'head') text += ' · headshot'
    if ((notice.count ?? 1) > 1) text += ' ×' + notice.count
    return { kind: 'kill', glyph, text, color }
  }
  return { kind: notice.kind ?? 'info', glyph: '•', text: notice.text ?? '', color: COLORS.hero }
}

export function createNoticeFeed(app) {
  const root = $('notices')
  const entries = new Map()
  let lastId = null

  function retire(id) {
    const entry = entries.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    entries.delete(id)
    entry.node.remove()
  }

  function clear() {
    for (const entry of entries.values()) clearTimeout(entry.timer)
    entries.clear()
    root.replaceChildren()
    lastId = null
  }

  function armTimer(entry, id) {
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => {
      if (entries.get(id) !== entry) return
      entry.node.classList.add('leaving')
      entry.timer = setTimeout(() => retire(id), LEAVE_MS)
    }, NOTICE_MS)
  }

  function paint(entry, notice, roster) {
    const view = noticeView(notice, { roster, seat: app.seat })
    const signature = view.kind + '\0' + view.glyph + '\0' + view.text + '\0' + view.color
    if (entry.signature === signature) return false
    entry.signature = signature
    entry.glyph.textContent = view.glyph
    entry.text.textContent = view.text
    entry.node.style.setProperty('--notice-color', view.color)
    entry.node.dataset.kind = view.kind
    return true
  }

  function show(notice, roster) {
    const entry = {
      node: document.createElement('div'),
      glyph: document.createElement('span'),
      text: document.createElement('span'),
      signature: '',
      timer: null,
    }
    entry.node.className = 'notice'
    entry.node.dataset.id = String(notice.id)
    entry.glyph.className = 'notice-glyph'
    entry.glyph.setAttribute('aria-hidden', 'true')
    entry.text.className = 'notice-text'
    entry.node.append(entry.glyph, entry.text)
    entries.set(notice.id, entry)
    paint(entry, notice, roster)
    root.prepend(entry.node)
    while (root.childElementCount > MAX_VISIBLE) {
      const id = Number(root.lastElementChild?.dataset.id)
      if (Number.isInteger(id) && entries.has(id)) retire(id)
      else root.lastElementChild?.remove()
    }
    armTimer(entry, notice.id)
  }

  function update() {
    const g = app.g
    if (!g) return clear()
    const list = Array.isArray(g.notices) ? g.notices : []
    const serial = Number.isInteger(g.noticeSerial) ? g.noticeSerial : 0
    let max = 0
    for (const notice of list) if (Number.isInteger(notice?.id) && notice.id > max) max = notice.id
    if (lastId === null) {
      lastId = max
      return
    }
    if (serial < lastId) {
      clear()
      lastId = max
      return
    }
    const roster = g.run?.roster
    for (const notice of list) {
      if (!notice || !Number.isInteger(notice.id)) continue
      const known = entries.get(notice.id)
      if (known) {
        if (paint(known, notice, roster)) {
          root.prepend(known.node)
          armTimer(known, notice.id)
        }
      } else if (notice.id > lastId) show(notice, roster)
      if (notice.id > lastId) lastId = notice.id
    }
  }

  return { update, reset: clear }
}
