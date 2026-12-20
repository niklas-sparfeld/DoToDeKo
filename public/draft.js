import { availableCharacters, areaName } from './expedition.js'
import { rules, heroStats, ranger, itemTint, INVENTORY_SIZE } from './config.js'
import { statGrid } from './statView.js'
import { playerName, renderPlayerList } from './roster.js'
import { pingColor } from './ping.js'
import { itemIcons, itemIconKey, objectiveIcons, svgWrap, uiIcons } from './icons.js'
import { objectiveFor } from './objectives.js'
import { BLUEPRINT, WORKER, builderColor } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import { deathProgressTotal, greatwoodSpawnOptions } from './greatwood.js'

const $ = (id) => document.getElementById(id)

export const modeNames = { journey: 'Journey', endless: 'Endless', camp: 'Flag practice' }
export const areas = { camp: 'Timberwatch', forest: 'Mosswood Pass', ruins: 'The Sunken Road', ravine: 'The Ravine' }
export { objectives } from './objectives.js'

let objectiveKey = ''
function renderMeter({ label, value, max, remaining }, tone = '') {
  const clamped = Math.max(0, Math.min(max, value))
  const box = document.createElement('div')
  box.className = 'objective-meter' + (tone ? ' ' + tone : '')
  const head = document.createElement('div')
  head.className = 'objective-meter-head'
  const name = document.createElement('span')
  name.textContent = label
  const count = document.createElement('b')
  count.textContent = remaining ? clamped + ' left' : clamped + ' / ' + max
  head.append(name, count)
  const track = document.createElement('div')
  track.className = 'objective-track'
  track.setAttribute('role', 'progressbar')
  track.setAttribute('aria-label', label)
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', String(max))
  track.setAttribute('aria-valuenow', String(clamped))
  const fill = document.createElement('i')
  fill.style.width = (max > 0 ? (clamped / max) * 100 : 0) + '%'
  track.append(fill)
  box.append(head, track)
  return box
}
function renderObjective(g) {
  const card = $('objective')
  if (!card) return
  const view = objectiveFor(g)
  if (!view) {
    card.hidden = true
    objectiveKey = ''
    return
  }
  const key = JSON.stringify(view)
  if (key === objectiveKey && !card.hidden) return
  objectiveKey = key
  card.hidden = false
  card.dataset.tone = view.tone ?? 'gold'
  const icon = document.createElement('span')
  icon.className = 'objective-icon'
  icon.setAttribute('aria-hidden', 'true')
  icon.innerHTML = svgWrap(objectiveIcons[view.icon] ?? objectiveIcons.flag)
  const body = document.createElement('div')
  body.className = 'objective-body'
  const top = document.createElement('div')
  top.className = 'objective-top'
  const label = document.createElement('span')
  label.className = 'objective-label'
  label.textContent = 'Current objective'
  top.append(label)
  if (view.status) {
    const status = document.createElement('span')
    status.className = 'objective-status'
    status.textContent = view.status
    top.append(status)
  }
  const title = document.createElement('strong')
  title.className = 'objective-title'
  title.id = 'objectiveTitle'
  title.textContent = view.title
  const detail = document.createElement('p')
  detail.className = 'objective-detail'
  detail.textContent = view.detail
  body.append(top, title, detail)
  if (view.meter) body.append(renderMeter(view.meter))
  if (view.scores?.length) {
    const scores = document.createElement('div')
    scores.className = 'objective-scores'
    for (const score of view.scores) scores.append(renderMeter(score, score.tone))
    body.append(scores)
  }
  if (view.marks?.length) {
    const marks = document.createElement('div')
    marks.className = 'objective-marks'
    for (const mark of view.marks) {
      const chip = document.createElement('span')
      chip.className = 'objective-mark'
      chip.dataset.state = mark.state
      chip.title = mark.title ?? mark.label
      const name = document.createElement('b')
      name.textContent = mark.label
      const note = document.createElement('small')
      note.textContent = mark.note
      chip.append(name, note)
      marks.append(chip)
    }
    body.append(marks)
  }
  if (view.steps?.length) {
    const list = document.createElement('ol')
    list.className = 'objective-steps'
    for (const step of view.steps) {
      const item = document.createElement('li')
      item.className = 'objective-step'
      item.dataset.state = step.state
      const dot = document.createElement('span')
      dot.className = 'step-dot'
      dot.setAttribute('aria-hidden', 'true')
      if (step.state === 'done') dot.innerHTML = svgWrap(uiIcons.check)
      const text = document.createElement('span')
      text.className = 'step-label'
      text.textContent = step.label
      item.append(dot, text)
      if (step.note) {
        const note = document.createElement('small')
        note.className = 'step-note'
        note.textContent = step.note
        item.append(note)
      }
      list.append(item)
    }
    body.append(list)
  }
  card.replaceChildren(icon, body)
}
// Deployment and role dialog. Controls stay usable while paused.
// Both views use the server's ranked sites. Keep buttons stable across
// snapshots so a pointer-down and pointer-up reach the same element.
export function renderSpawnSites(parent, id, app, send) {
  const g = app.g, h = g.hero
  let box = $(id)
  if (!isGreatwood(g) || !(h.respawn > 0) || h.player !== app.seat) {
    if (box) box.hidden = true
    return
  }
  if (!box) {
    box = document.createElement('div')
    box.id = id
    box.className = 'respawn-sites'
    parent.append(box)
  }
  const options = greatwoodSpawnOptions(g, h)
  box.hidden = false
  const key = [app.online, ...options.map(o => o.id)].join('|')
  if (box.dataset.key !== key) {
    box.dataset.key = key
    box.replaceChildren()
    for (const option of options) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'respawn-site'
      button.textContent = option.label
      button.setAttribute('aria-pressed', String(option === options[0]))
      button.disabled = !app.online
      button.onclick = () => send('spawn', null, { site: option.id })
      box.append(button)
    }
  }
}

export function createDraft(app, { send, onDeploy }) {
  const draft = $('deploy')
  let draftKey, draftRules
  const deployAs = type => {
    onDeploy?.(type)
    send('deploy', null, { type })
  }
  function drafting() {
    if (!draft.open) return
    if (draftRules !== rules) {
      draftRules = rules
      draftKey = undefined
    }
    const g = app.g, h = g.hero
    const down = h.respawn < 0
    const wait = down ? 0 : Math.ceil(h.respawn / 20)
    const stats = heroStats(h)
    const choices = availableCharacters(g)
    $('deploy').classList.toggle('single-role', choices.length === 1)
    $('chapter').textContent = modeNames[g.mode] + (g.mode === 'journey' ? '  /  Frontier ' + g.frontier : '') + '  /  ' +
      (down ? 'Choose character' : wait ? 'Respawning' : 'Deployment')
    const respawn = $('respawn')
    respawn.hidden = !wait && !down
    respawn.dataset.state = down ? 'pending' : wait ? 'waiting' : ''
    if (wait || down) {
      const total = isGreatwood(g) ? deathProgressTotal(g, h) : rules.wave.respawn
      const left = down ? 0 : Math.min(1, h.respawn / Math.max(1, total))
      respawn.style.setProperty('--respawn-accent', stats.color)
      $('respawnLabel').textContent = down ? 'Downed as' : 'Respawning as'
      $('respawnName').textContent = stats.name
      $('respawnCount').textContent = down ? 'Choose' : wait + 's'
      const track = $('respawnTrack')
      track.hidden = down
      track.setAttribute('aria-valuenow', Math.round(left * 100))
      track.setAttribute('aria-valuetext', down ? 'Respawn countdown paused' : wait + 's until respawn as ' + stats.name)
      $('respawnFill').style.width = left * 100 + '%'
    }
    renderSpawnSites(respawn, 'draftRespawnSites', app, send)
    $('zone').textContent = areaName(g) ?? areas[g.area]
    renderObjective(g)
    $('deployPoolCount').textContent = choices.length + ' characters'
    $('deployPoolHint').textContent = g.camp
      ? 'Empty spots are filled by bots.'
      : 'Each Warden can be played by one person at a time.'
    $('deployHint').textContent = g.camp
      ? '5 vs 5 · Two-second respawn · ' + (g.phase === 'plan' ? 'The battle starts when you deploy' : 'Run the enemy out of tickets')
      : down
      ? 'Down · Pick a character to start the respawn countdown.'
      : wait
      ? 'Pick another character to switch roles, or wait to respawn as ' + stats.name + '.'
      : ''
    $('watch').textContent = h.active ? 'Close' : 'Watch'
    const members = g.run?.roster ?? []
    const heroProgress = rules.loadouts.heroes.map((_, type) => {
      const active = g.party.find(p => p.type === type)
      const saved = g.heroProgress?.[type]
      return [active?.level, active?.inventory, saved?.level, saved?.inventory]
    })
    const key = JSON.stringify([
      app.seat, app.online, g.discovered, g.frontier, g.area, g.camp, h.active, h.type, down, !!wait,
      g.party.map(p => [p.player, p.type]),
      members.map(p => [
        p.seat, p.name, p.online, p.bot, p.waiting, p.role, p.level, p.team, p.kind,
        p.dead, p.respawn, p.swapFrom,
      ]),
      rules.loadouts.heroes, choices, heroProgress,
    ])
    if (draftKey === key) return
    draftKey = key
    const list = $('roster')
    list.replaceChildren()
    const me = members.find(p => p.seat === app.seat)
    const incoming = me?.swapFrom ? members.find(p => p.seat === me.swapFrom) : null

    function smallButton(label, action, className = '') {
      const el = document.createElement('button')
      el.type = 'button'
      el.textContent = label
      if (className) el.className = className
      el.disabled = !app.online
      el.onclick = action
      return el
    }
    function renderSwap() {
      const box = $('deploySwap')
      box.replaceChildren()
      box.hidden = !incoming
      if (!incoming) return
      const text = document.createElement('span')
      text.textContent = playerName(incoming) + ' offers ' + incoming.role + ' for your ' + (me.role || 'role')
      box.append(text)
      for (const accept of [true, false])
        box.append(smallButton(accept ? 'Accept' : 'Decline',
          () => send('answerSwap', null, { target: incoming.seat, accept })))
    }
    function renderPartySlots() {
      const partyList = $('deployRosterList')
      renderPlayerList(partyList, members, { seat: app.seat })
      const rows = [...partyList.children]
      for (const [index, member] of members.entries()) {
        const actions = document.createElement('div')
        actions.className = 'room-actions'
        if (member.bot) {
          actions.append(smallButton('Remove AI', () => send('removeBot', null, { target: member.seat })))
        } else if (member.waiting) {
          actions.append(smallButton('AI fills in', () => send('addBot', null, { target: member.seat })))
        }
        if (actions.childElementCount) rows[index].append(actions)
      }
      // Match the waiting room: keep enough visible chairs that adding AI is one click away.
      for (let n = members.length; n < Math.max(4, members.length + 1); n++) {
        const row = document.createElement('li')
        row.className = 'party-vacancy room-vacancy'
        const label = document.createElement('span')
        label.textContent = 'Open slot'
        row.append(label, smallButton('+ Add AI', () => send('addBot'), 'room-add-ai'))
        partyList.append(row)
      }
      const online = members.filter(p => p.online && !p.bot).length
      const bots = members.filter(p => p.bot).length
      const away = members.filter(p => p.waiting).length
      const bits = [online + ' online']
      if (bots) bits.push(bots + ' AI')
      if (away) bits.push(away + ' away')
      $('deployRosterCount').textContent = bits.join(' · ')
    }
    renderSwap()
    renderPartySlots()

    function combatStats(stats) {
      const magic = (stats.magic ?? 0) > (stats.attack ?? 0)
      const damage = (stats.attack ?? 0) + (stats.magic ?? 0)
      return [
        { icon: 'hp', label: 'Health', value: stats.hp },
        { icon: 'armor', label: 'Armor', value: stats.armor ?? 0, unit: '%' },
        { icon: magic ? 'magic' : 'attack', label: magic ? 'Magic damage' : 'Physical damage', value: damage },
        { icon: 'delay', label: 'Attack speed', value: (20 / stats.delay).toFixed(2), unit: '/s' },
        { icon: 'range', label: 'Range', value: stats.range },
      ]
    }
    function glyph(name, className = '') {
      const mark = document.createElement('span')
      mark.className = className
      mark.innerHTML = svgWrap(uiIcons[name])
      return mark
    }
    function ownerBadge(seat) {
      const member = members.find(p => p.seat === seat)
      const chip = document.createElement('span')
      chip.className = 'card-owner' + (seat === app.seat ? ' you' : '') +
        (member?.bot ? ' bot' : '') + (member?.online === false ? ' away' : '')
      chip.style.setProperty('--player-color', pingColor(seat))
      const dot = document.createElement('i')
      dot.setAttribute('aria-hidden', 'true')
      const name = seat === app.seat ? 'You' : member ? playerName(member) : 'Player ' + seat
      chip.append(dot, document.createTextNode(name + (member?.online === false && !member.bot ? ' · away' : '')))
      return chip
    }
    function actionMark(name, cls, label, caption = '') {
      const mark = glyph(name, 'card-go ' + cls)
      mark.setAttribute('role', 'img')
      mark.setAttribute('aria-label', label)
      mark.title = label
      if (caption) {
        const text = document.createElement('span')
        text.textContent = caption
        mark.append(text)
      }
      return mark
    }
    function manyMark(description) {
      const mark = document.createElement('span')
      mark.className = 'group-mark many'
      mark.setAttribute('role', 'img')
      mark.setAttribute('aria-label', description)
      mark.title = description
      for (const color of ['#ffda83', '#63ecbf', '#b7a6ff']) {
        const dot = document.createElement('i')
        dot.style.setProperty('--dot', color)
        dot.setAttribute('aria-hidden', 'true')
        mark.append(dot)
      }
      return mark
    }
    function oneMark(description) {
      const mark = document.createElement('span')
      mark.className = 'group-mark one'
      mark.setAttribute('role', 'img')
      mark.setAttribute('aria-label', description)
      mark.title = description
      const dot = document.createElement('i')
      dot.setAttribute('aria-hidden', 'true')
      const count = document.createElement('b')
      count.textContent = '1'
      count.setAttribute('aria-hidden', 'true')
      mark.append(dot, count)
      return mark
    }
    function section(kind, title, glyphName, mark, description) {
      const box = document.createElement('section')
      box.className = 'deploy-group ' + kind
      box.setAttribute('aria-label', description)
      const head = document.createElement('div')
      head.className = 'group-head'
      if (glyphName) {
        const icon = glyph(glyphName, 'group-glyph ' + kind)
        icon.setAttribute('aria-hidden', 'true')
        head.append(icon)
      }
      const label = document.createElement('strong')
      label.textContent = title
      head.append(label, mark)
      const cards = document.createElement('div')
      cards.className = 'group-cards'
      box.append(head, cards)
      list.append(box)
      return cards
    }
    function card({ kind, name, detail, color, action, statList = [], state = '', headRight, owners = [], progress = null, hint = '' }) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'deploy-card ' + kind + (state ? ' ' + state : '')
      button.disabled = !action
      button.style.setProperty('--accent', color)
      if (hint) button.title = hint
      const head = document.createElement('div')
      head.className = 'card-head'
      const title = document.createElement('span')
      title.className = 'card-title'
      const strong = document.createElement('strong')
      strong.textContent = name
      title.append(strong)
      head.append(title)
      if (headRight) head.append(headRight)
      button.append(head)
      if (progress) button.append(progress)
      if (owners.length) {
        const people = document.createElement('div')
        people.className = 'card-owners'
        for (const seat of new Set(owners)) people.append(ownerBadge(seat))
        button.append(people)
      }
      if (statList.length) button.append(statGrid(statList, { compact: true, focusable: false, className: 'card-stats' }))
      const small = document.createElement('small')
      small.textContent = detail
      button.append(small)
      button.onclick = action
      return button
    }
    function wardenProgress(name, level, inventory) {
      const row = document.createElement('div')
      row.className = 'warden-progress'
      const slots = Array.from({ length: INVENTORY_SIZE }, (_, slot) => {
        const id = inventory[slot]
        return Number.isInteger(id) && id > 0 ? rules.loadouts.items[id] ?? null : null
      })
      const filled = slots.filter(Boolean)
      row.setAttribute('role', 'group')
      row.setAttribute('aria-label', name + ' · level ' + level + ' · ' + filled.length +
        ' carried item' + (filled.length === 1 ? '' : 's') + ' · stays with the Warden')
      row.title = name + '’s level and items stay with the Warden'
      const badge = document.createElement('span')
      badge.className = 'warden-level'
      badge.textContent = 'Lv ' + level
      const items = document.createElement('span')
      items.className = 'warden-items'
      items.setAttribute('aria-hidden', 'true')
      for (const item of slots) {
        const pip = document.createElement('span')
        pip.className = 'warden-item' + (item ? '' : ' empty')
        pip.title = item ? item.name : 'Empty'
        if (item) {
          pip.style.setProperty('--item-color', itemTint(item))
          pip.innerHTML = svgWrap(itemIcons[itemIconKey(item)])
        }
        items.append(pip)
      }
      row.append(badge, items)
      return row
    }

    const crewTypes = []
    if (choices.includes(WORKER)) crewTypes.push(WORKER)
    if (choices.includes(BLUEPRINT)) crewTypes.push(BLUEPRINT)
    if (choices.includes('ranger')) crewTypes.push('ranger')
    if (crewTypes.length) {
      const cards = section('crew', 'Your crew', 'crew',
        manyMark('Each player has their own. Tools and weapons stay with you.'),
        'Your crew — each player has their own. Tools and weapons stay with you.')
      const rangerRoom = !g.camp || g.camp.bots.some(f => g.mode !== 'journey' || !f.team)
      for (const type of crewTypes) {
        const isRanger = type === 'ranger'
        const isBlueprint = type === BLUEPRINT
        const bothBuilders = choices.includes(WORKER) && choices.includes(BLUEPRINT)
        const crewStats = isRanger ? ranger : isBlueprint
          ? { ...rules.loadouts.builder, name: 'Blueprint', color: builderColor(BLUEPRINT),
              description: bothBuilders
                ? 'Excels at building large defenses. Drag to place rows of towers, copy and paste layouts, and let robots build several towers at once.'
                : 'Paint plans for your builder’s personal robots.' }
          : bothBuilders
            ? { ...rules.loadouts.builder,
                description: 'Excels at directing the front line. Focus tower fire on one enemy, rush construction and move towers where they’re needed.' }
            : rules.loadouts.builder
        const mine = h.active && type === h.type
        const downSelf = mine && down
        const reservedSelf = mine && wait > 0
        const owners = g.party.filter(p => p.type === type).map(p => p.player)
        let action, state = '', mark, hint
        if (downSelf) {
          action = () => deployAs(type)
          state = 'reserved'
          mark = actionMark('respawn', 'word respawn', 'Respawn as ' + crewStats.name, 'Respawn')
          hint = 'Respawn as ' + crewStats.name
        } else if (reservedSelf) {
          action = () => draft.close()
          state = 'reserved'
          mark = actionMark('respawn', 'word', 'Respawning as ' + crewStats.name, 'Reserved')
          hint = 'Wait to respawn as ' + crewStats.name
        } else if (mine) {
          action = () => draft.close()
          state = 'mine'
          mark = actionMark('check', 'word you', 'You are playing ' + crewStats.name, 'Playing')
          hint = 'Close'
        } else if (!isRanger || rangerRoom) {
          action = () => deployAs(type)
          mark = actionMark('enter', 'word enter', 'Deploy as ' + crewStats.name, 'Deploy')
          hint = 'Deploy as ' + crewStats.name
        } else {
          action = null
          state = 'taken'
          mark = actionMark('lock', 'word lock', crewStats.name + ' is full', 'Full')
          hint = crewStats.name + ' is full'
        }
        const detail = isRanger
          ? matchMedia('(pointer: coarse)').matches
            ? 'Use the pad to move, drag to aim, hold Fire and tap ammo to reload.'
            : 'WASD move · Click fire · R reload · Space jump · C crouch · Shift walk · Q mine · E grenade'
          : bothBuilders
            ? crewStats.description
            : isBlueprint
              ? 'Factorio style · Drag to paint or stamp a layout. Your builder walks over and robots build nearby.'
              : choices.length === 1 ? 'Build, upgrade and repair towers.' : crewStats.description
        cards.append(card({
          kind: 'crew', name: crewStats.name, detail, color: crewStats.color, action, state,
          headRight: mark, owners, hint,
        }))
      }
    }
    if (g.camp) return
    const heroChoices = rules.loadouts.heroes.map((stats, index) => [index, stats]).filter(([type]) => choices.includes(type))
    if (!heroChoices.length) return
    const heroCards = section('warden', 'Shared Wardens', null,
      oneMark('One of each for the party. Level, skills and items stay with the Warden.'),
      'Shared Wardens — one of each for the party. Level, skills and items stay with the Warden.')
    for (const [type, hero] of heroChoices) {
      const mine = h.active && type === h.type
      const downSelf = mine && down
      const reservedSelf = mine && wait > 0
      const active = g.party.find(p => p.type === type)
      const taken = g.party.find(p => p.type === type && p.player !== app.seat)
      const owner = taken && members.find(p => p.seat === taken.player)
      const ownerName = owner ? playerName(owner) : taken ? 'Player ' + taken.player : ''
      const swap = owner?.online && (owner.bot || h.player)
      const saved = g.heroProgress?.[type]
      const level = Number.isInteger(active?.level) ? active.level : Number.isInteger(saved?.level) ? saved.level : 1
      const inventory = Array.isArray(active?.inventory) ? active.inventory : Array.isArray(saved?.inventory) ? saved.inventory : []
      const controller = document.createElement('span')
      controller.className = 'warden-controller'
      let action, state = '', hint
      if (taken) {
        controller.append(ownerBadge(taken.player))
        state = 'taken'
        if (swap) {
          const label = owner.bot ? 'Take over ' + hero.name + ' from ' + ownerName : 'Request swap with ' + ownerName + ' to play ' + hero.name
          action = () => {
            send('swapRole', null, { target: taken.player, type })
            draft.close()
          }
          controller.append(actionMark('swap', 'word swap', label, owner.bot ? 'Take over' : 'Swap'))
          hint = label
        } else {
          action = null
          const reserved = owner?.online === false || !owner
          const label = reserved
            ? ownerName + ' is away — ' + hero.name + ' is reserved'
            : ownerName + ' controls ' + hero.name
          controller.append(actionMark('lock', 'word lock', label, reserved ? 'Reserved' : 'Taken'))
          hint = label
        }
      } else if (mine) {
        controller.append(ownerBadge(app.seat))
        if (downSelf) {
          action = () => deployAs(type)
          state = 'reserved'
          controller.append(actionMark('respawn', 'word respawn', 'Respawn as ' + hero.name, 'Respawn'))
          hint = 'Respawn as ' + hero.name
        } else if (reservedSelf) {
          action = () => draft.close()
          state = 'reserved'
          controller.append(actionMark('respawn', 'word', 'Respawning as ' + hero.name, 'Reserved'))
          hint = 'Wait to respawn as ' + hero.name
        } else {
          action = () => draft.close()
          state = 'mine'
          controller.append(actionMark('check', 'word you', 'You are playing ' + hero.name, 'Playing'))
          hint = 'Close'
        }
      } else {
        controller.append(actionMark('enter', 'word enter', 'Deploy as ' + hero.name, 'Deploy'))
        action = () => deployAs(type)
        hint = 'Deploy as ' + hero.name
      }
      const detail = hero.description || hero.skills.slice(0, 2).map(id => rules.loadouts.skills[id].name).join(' / ')
      heroCards.append(card({
        kind: 'warden', name: hero.name, detail, color: hero.color, action, state,
        statList: combatStats(hero), headRight: controller,
        progress: wardenProgress(hero.name, level, inventory), hint,
      }))
    }
  }
  function openDraft() {
    try {
      if (document.pointerLockElement) document.exitPointerLock()
    } catch {}
    if (!draft.open) draft.showModal()
    drafting()
  }
  $('watch').onclick = () => {
    if (app.g?.hero?.active) draft.close()
  }
  $('role').onclick = () => {
    if (app.g?.hero?.type === 'ranger' && app.g.camp && app.g.camp.winner == null) {
      send('redeploy')
      return
    }
    openDraft()
  }
  return { draft, drafting, openDraft }
}
