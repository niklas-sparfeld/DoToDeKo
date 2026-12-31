import { controllerName, displayRole } from './roster.js'
import { rules } from './config.js'
import { t, content } from './i18n.js'

const $ = id => document.getElementById(id)
const NOTICE_MS = 5000
const LEAVE_MS = 350
const MAX_VISIBLE = 5
const TEAM_COLOR = ['#3ff2d4', '#ff6f60']
const COLORS = {
  hero: '#ffda83',
  rifle: '#22e7ce',
  grenade: '#ff9d45',
  tower: '#b7d8e5',
  elite: '#ffe49b',
  down: '#ff8475',
}

function possessive(name) {
  if (name === t('common.you')) return t('notices.your')
  return t('notices.possessive', { name })
}
function teamName(team) {
  return team === 0 ? t('common.teal') : team === 1 ? t('common.red') : t('notices.aTeam')
}
function localizedName(name) {
  if (!name) return ''
  if (name === 'Rifleman') return t('character.ranger', undefined, name)
  if (name === 'Teal Rifleman') return t('common.teal') + ' ' + t('character.ranger')
  if (name === 'Red Rifleman') return t('common.red') + ' ' + t('character.ranger')
  if (name === 'Builder') return t('character.builder')
  if (name === 'Blueprint') return t('character.blueprint')
  if (name === 'Warden') return t('character.warden')
  if (name === 'Tower') return t('content.structure.tower.name', undefined, name)
  if (name === 'Nexus') return t('content.structure.nexus.name', undefined, name)
  if (name === 'Hero') return t('character.hero', undefined, name)
  if (name === 'Watch Grenade') return content('rifle', 'watch-grenade', 'name', name)
  const lower = String(name).toLowerCase()
  const enemies = rules?.wave?.enemies ?? {}
  const enemy = Object.keys(enemies).find(id => id === lower || enemies[id].name === name)
  if (enemy) return content('enemy', enemy, 'name', name)
  const structureKey = { 'siege tower': 'siege-tower', winch: 'winch', ferry: 'ferry' }[lower]
  if (structureKey) return t('content.structure.' + structureKey + '.name', undefined, name)
  return displayRole(name)
}
function actorName(notice, roster, seat) {
  if (!notice.player) return localizedName(notice.actor ?? '')
  const who = notice.player === seat ? t('common.you') : controllerName(roster, notice.player)
  const role = notice.source === 'tower' ? t('notices.tower') : localizedName(notice.actor ?? t('character.hero'))
  return possessive(who) + ' ' + role
}

export function noticeView(notice, { roster, seat } = {}) {
  if (notice.code && typeof notice.code === 'string') {
    return {
      kind: notice.kind ?? 'info',
      glyph: { flag: '⚑', structure: '▣', banner: '⚑', breach: '⚠', handover: '✦', bonus: '+', kill: '✦' }[notice.kind] ?? '•',
      text: codedNotice(notice),
      color: noticeColor(notice),
    }
  }
  if (notice.kind === 'buy') {
    const who = notice.player
      ? (notice.player === seat ? 'You' : controllerName(roster, notice.player))
      : (notice.team === 0 ? 'Teal' : 'Red')
    const tail = String(notice.text ?? '').replace(/^Rifleman /, '')
    return {
      kind: 'buy',
      glyph: '◈',
      text: who + ' ' + (tail || 'bought equipment'),
      color: COLORS.rifle,
    }
  }
  if (notice.kind === 'flag') {
    return {
      kind: 'flag',
      glyph: '⚑',
      text: t('notices.flagCaptured', { team: teamName(notice.team), flag: localizedName(notice.flag ?? '') }),
      color: TEAM_COLOR[notice.team] ?? COLORS.hero,
    }
  }
  if (notice.kind === 'structure') {
    const owner = teamName(notice.team)
    const lost = notice.team === 0
    const structure = localizedName(notice.structure ?? '')
    return {
      kind: 'structure',
      glyph: '▣',
      text: t('notices.structureDestroyed', { team: owner, structure: structure.toLowerCase() }),
      color: lost ? COLORS.down : COLORS.hero,
    }
  }
  if (notice.kind === 'banner') {
    return {
      kind: 'banner',
      glyph: '⚑',
      text: notice.text ?? (notice.ring
        ? t('notices.redBannerToward', { ring: localizedName(notice.ring) })
        : t('notices.redBanner')),
      color: COLORS.down,
    }
  }
  if (notice.kind === 'breach') {
    return {
      kind: 'breach',
      glyph: '⚠',
      text: notice.text ?? t('notices.roadSealed'),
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
    const glyph = source === 'rifle' ? '◎' : source === 'grenade' ? '◉' : source === 'tower' ? '▣' : '✦'
    let color = source === 'rifle' ? COLORS.rifle : source === 'grenade' ? COLORS.grenade
      : source === 'tower' ? COLORS.tower : COLORS.hero
    if (notice.elite) color = COLORS.elite
    if (!notice.player) color = COLORS.down
    const actor = actorName(notice, roster, seat)
    let text
    if (notice.victimPlayer != null) {
      const victim = notice.victimPlayer === seat
        ? t('notices.you')
        : possessive(controllerName(roster, notice.victimPlayer)) + ' ' + t('character.ranger')
      text = t('notices.killed', { actor, victim })
    } else {
      const victim = localizedName(notice.victim ?? '')
      text = t(notice.elite ? 'notices.felled' : 'notices.killedVictim', { actor, victim })
    }
    if (notice.zone === 'head') text += t('notices.headshot')
    if ((notice.count ?? 1) > 1) text += t('notices.countSuffix', { count: notice.count })
    return { kind: 'kill', glyph, text, color }
  }
  return { kind: notice.kind ?? 'info', glyph: '•', text: notice.text ?? '', color: COLORS.hero }
}

function localizedParam(key, value) {
  if (value == null) return ''
  if (key === 'name') {
    const recipe = rules?.wave?.ironwood?.recipes?.find(entry => entry.name === value)
    if (recipe) return content('recipe', recipe.id, 'name', value)
  }
  if (key === 'ring') {
    if (value === 'A' || value === 'B' || value === 'C') return value
    const enemy = content('site', String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'name', '')
    return enemy || String(value)
  }
  if (key === 'site') {
    const found = content('site', String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'name', '')
    return found || String(value)
  }
  return value
}

function codedNotice(notice) {
  const p = notice.params ?? {}
  if (notice.code === 'structureDestroyed') {
    const team = p.team === 0 ? t('common.teal') : p.team === 1 ? t('common.red') : t('notices.aTeam')
    const structure = p.structureId
      ? t('content.structure.' + (p.structureId === 'siege-tower' ? 'siege-tower' : p.structureId) + '.name')
      : localizedName(notice.structure ?? '')
    return t('notice.structureDestroyed', { team, structure: structure.toLowerCase() })
  }
  if (notice.code === 'buy') {
    return t('notice.buy', {
      item: content('rifleItem', p.itemId, 'name', p.itemId ?? ''),
      amount: p.amount,
    })
  }
  if (notice.code === 'handover') {
    const count = Number(p.towers) || 0
    const previous = p.previousId
      ? content('progression', p.previousId, 'title', p.previousTitle ?? '')
      : (p.previousTitle ?? '')
    const title = p.currentId
      ? content('progression', p.currentId, 'title', p.title ?? '')
      : (p.title ?? '')
    const next = p.nextId
      ? content('progression', p.nextId, 'title', p.next ?? '')
      : (p.next ?? '')
    const guards = t(count === 1 ? 'notice.handover.towerOne' : 'notice.handover.towerMany', { count })
    const previousName = /^The /.test(previous)
      ? previous[0].toLowerCase() + previous.slice(1) : previous
    let tail
    if (p.gold > 0) tail = t('notice.handover.suppliesGold', { title, gold: p.gold })
    else if (p.ticketBattle) tail = t('notice.handover.ticketBattle', { title, next, gold: p.nextGold })
    else tail = t('notice.handover.suppliesNone', { title })
    return (count ? t('notice.handover.towers', { count, land: previousName }) : t('notice.handover.noTowers', { land: previousName })) + ' ' + tail
  }
  const params = {}
  for (const [key, value] of Object.entries(p)) params[key] = localizedParam(key, value)
  return t('notice.' + notice.code, params, notice.kind === 'breach' ? t('notices.roadSealed') : notice.text ?? '')
}

function noticeColor(notice) {
  if (notice.kind === 'flag') return TEAM_COLOR[notice.team] ?? COLORS.hero
  if (notice.kind === 'structure') return notice.team === 0 ? COLORS.down : COLORS.hero
  if (notice.kind === 'banner' || notice.kind === 'breach') return COLORS.down
  if (notice.kind === 'bonus') return COLORS.elite
  if (notice.kind === 'kill') {
    if (notice.elite) return COLORS.elite
    if (!notice.player) return COLORS.down
    return { rifle: COLORS.rifle, grenade: COLORS.grenade, tower: COLORS.tower }[notice.source] ?? COLORS.hero
  }
  return COLORS.hero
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
