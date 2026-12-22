import { availableCharacters, areaName } from './expedition.js'
import { rules, heroStats, ranger, itemTint, INVENTORY_SIZE } from './config.js'
import { statGrid } from './statView.js'
import { playerName, renderPlayerList, displayRole, heroDisplayName, itemDisplayName } from './roster.js'
import { pingColor } from './ping.js'
import { itemIcons, itemIconKey, objectiveIcons, svgWrap, uiIcons } from './icons.js'
import { objectiveFor } from './objectives.js'
import { BLUEPRINT, WORKER, builderColor } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { watchTrades, tradeFor, tradeLocked } from './watch-trades.js'
import { deathProgressTotal, greatwoodSpawnOptions } from './greatwood.js'
import { t, content, tn, localeVersion } from './i18n.js'

const $ = (id) => document.getElementById(id)

const modeFallback = { journey: 'Journey', endless: 'Endless', camp: 'Flag practice' }
const areaFallback = { camp: 'Timberwatch', forest: 'Mosswood Pass', ruins: 'The Sunken Road', ravine: 'The Ravine' }
function localizedMap(keys, prefix) {
  const map = {}
  for (const key of keys) {
    Object.defineProperty(map, key, {
      enumerable: true,
      get: () => t(prefix + key, undefined, (prefix === 'deploy.mode.' ? modeFallback : areaFallback)[key]),
    })
  }
  return map
}
export const modeNames = localizedMap(Object.keys(modeFallback), 'deploy.mode.')
export const areas = localizedMap(Object.keys(areaFallback), 'deploy.area.')
export { objectives } from './objectives.js'
export { heroDisplayName, displayRole } from './roster.js'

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
  count.textContent = remaining ? t('objectives.left', { count: clamped }) : clamped + ' / ' + max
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
  label.textContent = t('deploy.currentObjective')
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
      button.textContent = option.labelKey ? t(option.labelKey, option.labelParams) : option.label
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
    const statsName = heroDisplayName(h.type, stats.name)
    const choices = availableCharacters(g)
    const rangerRoom = !g.camp || g.camp.bots.some(f => g.mode !== 'journey' || !f.team)
    $('deploy').classList.toggle('single-role', choices.length === 1)
    const status = down ? 'chooseCharacter' : wait ? 'respawning' : 'deployment'
    $('chapter').textContent = t(g.mode === 'journey' ? 'deploy.chapter' : 'deploy.chapterNoFrontier', {
      mode: modeNames[g.mode], frontier: g.frontier,
      status: t('deploy.status.' + status),
    })
    const respawn = $('respawn')
    respawn.hidden = !wait && !down
    respawn.dataset.state = down ? 'pending' : wait ? 'waiting' : ''
    if (wait || down) {
      const total = isGreatwood(g) ? deathProgressTotal(g, h) : rules.wave.respawn
      const left = down ? 0 : Math.min(1, h.respawn / Math.max(1, total))
      respawn.style.setProperty('--respawn-accent', stats.color)
      $('respawnLabel').textContent = t(down ? 'deploy.downedAs' : 'deploy.respawningAs')
      $('respawnName').textContent = statsName
      $('respawnCount').textContent = down ? t('deploy.choose') : t('common.seconds', { count: wait })
      const track = $('respawnTrack')
      track.hidden = down
      track.setAttribute('aria-valuenow', Math.round(left * 100))
      track.setAttribute('aria-valuetext', down
        ? t('deploy.respawnPaused')
        : t('deploy.respawnText', { seconds: wait, name: statsName }))
      $('respawnFill').style.width = left * 100 + '%'
    }
    renderSpawnSites(respawn, 'draftRespawnSites', app, send)
    $('zone').textContent = areaName(g) ?? areas[g.area]
    renderObjective(g)
    $('deployPoolCount').textContent = tn('deploy.characters', choices.length)
    $('deployPoolHint').textContent = t(g.camp ? 'deploy.emptySpotsBots' : 'deploy.oneWardenEach')
    $('deployHint').textContent = g.camp
      ? t(g.phase === 'plan' ? 'deploy.campPlanHint' : 'deploy.campPlayHint')
      : down
      ? t('deploy.downHint')
      : wait
      ? t('deploy.waitHint', { name: statsName })
      : ''
    $('watch').textContent = h.active ? t('deploy.close') : t('deploy.watch')
    const members = g.run?.roster ?? []
    const heroProgress = rules.loadouts.heroes.map((_, type) => {
      const active = g.party.find(p => p.type === type)
      const saved = g.heroProgress?.[type]
      return [active?.level, active?.inventory, saved?.level, saved?.inventory]
    })
    const key = JSON.stringify([
      localeVersion(),
      app.seat, app.online, g.mode, g.discovered, g.frontier, g.area, !!g.camp,
      rangerRoom, g.camp?.winner ?? null, h.active, h.type, down, !!wait,
      g.party.map(p => [p.player, p.type]),
      members.map(p => [
        p.seat, p.name, p.online, p.bot, p.waiting, p.role, p.level, p.team, p.kind,
        p.dead, p.respawn, p.swapFrom,
      ]),
      isThreeWatches(g) ? [g.threeWatches?.trades, g.threeWatches?.lockedTrades, watchTrades(g)] : null,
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
      text.textContent = t('draft.swapOffer', {
        name: playerName(incoming), role: displayRole(incoming.role),
        yourRole: displayRole(me.role || 'role'),
      })
      box.append(text)
      for (const accept of [true, false])
        box.append(smallButton(t(accept ? 'draft.accept' : 'draft.decline'),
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
          actions.append(smallButton(t('room.removeAi'), () => send('removeBot', null, { target: member.seat })))
        } else if (member.waiting) {
          actions.append(smallButton(t('room.aiFillsIn'), () => send('addBot', null, { target: member.seat })))
        }
        if (actions.childElementCount) rows[index].append(actions)
      }
      // Match the waiting room: keep enough visible chairs that adding AI is one click away.
      for (let n = members.length; n < Math.max(4, members.length + 1); n++) {
        const row = document.createElement('li')
        row.className = 'party-vacancy room-vacancy'
        const label = document.createElement('span')
        label.textContent = t('room.openSlot')
        row.append(label, smallButton(t('room.addAi'), () => send('addBot'), 'room-add-ai'))
        partyList.append(row)
      }
      const online = members.filter(p => p.online && !p.bot).length
      const bots = members.filter(p => p.bot).length
      const away = members.filter(p => p.waiting).length
      const bits = [t('draft.countOnline', { count: online })]
      if (bots) bits.push(t('draft.countAi', { count: bots }))
      if (away) bits.push(t('draft.countAway', { count: away }))
      $('deployRosterCount').textContent = bits.join(' · ')
    }
    renderSwap()
    renderPartySlots()

    function combatStats(stats) {
      const magic = (stats.magic ?? 0) > (stats.attack ?? 0)
      const damage = (stats.attack ?? 0) + (stats.magic ?? 0)
      return [
        { icon: 'hp', label: t('stats.health'), value: stats.hp },
        { icon: 'armor', label: t('stats.armor'), value: stats.armor ?? 0, unit: '%' },
        { icon: magic ? 'magic' : 'attack', label: t(magic ? 'stats.magicDamage' : 'stats.physicalDamage'), value: damage },
        { icon: 'delay', label: t('stats.attackSpeed'), value: (20 / stats.delay).toFixed(2), unit: '/s' },
        { icon: 'range', label: t('stats.range'), value: stats.range },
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
      const name = seat === app.seat ? t('common.you') : member ? playerName(member) : t('roster.playerSeat', { seat })
      chip.append(dot, document.createTextNode(name + (member?.online === false && !member.bot ? ' · ' + t('common.away') : '')))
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
      row.setAttribute('aria-label', t('draft.wardenProgressAria', {
        name, level, count: filled.length,
        items: t(filled.length === 1 ? 'draft.carriedItem' : 'draft.carriedItems'),
      }))
      row.title = t('draft.wardenProgressTitle', { name })
      const badge = document.createElement('span')
      badge.className = 'warden-level'
      badge.textContent = t('common.lvCompact', { level })
      const items = document.createElement('span')
      items.className = 'warden-items'
      items.setAttribute('aria-hidden', 'true')
      for (const item of slots) {
        const pip = document.createElement('span')
        pip.className = 'warden-item' + (item ? '' : ' empty')
        pip.title = item ? itemDisplayName(item) : t('common.empty')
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
      const cards = section('crew', t('draft.yourCrew'), 'crew',
        manyMark(t('draft.yourCrewMany')),
        t('draft.yourCrewGroup'))
      for (const type of crewTypes) {
        const isRanger = type === 'ranger'
        const isBlueprint = type === BLUEPRINT
        const bothBuilders = choices.includes(WORKER) && choices.includes(BLUEPRINT)
        const crewStats = isRanger ? ranger : isBlueprint
          ? { ...rules.loadouts.builder, id: 'blueprint', name: t('character.blueprint'), color: builderColor(BLUEPRINT),
              description: t(bothBuilders
                ? 'draft.blueprintDescBoth'
                : 'draft.blueprintDescSolo') }
          : bothBuilders
            ? { ...rules.loadouts.builder,
                description: t('draft.builderDescBoth') }
            : { ...rules.loadouts.builder, name: content('builder', 'builder', 'name', rules.loadouts.builder.name),
                description: content('builder', 'builder', 'description', rules.loadouts.builder.description) }
        if (isRanger) crewStats.name = t('character.ranger')
        if (crewStats.id) crewStats.name = heroDisplayName(type, crewStats.name)
        const name = crewStats.name
        const mine = h.active && type === h.type
        const downSelf = mine && down
        const reservedSelf = mine && wait > 0
        const owners = g.party.filter(p => p.type === type).map(p => p.player)
        let action, state = '', mark, hint
        if (downSelf) {
          action = () => deployAs(type)
          state = 'reserved'
          mark = actionMark('respawn', 'word respawn', t('draft.respawnAs', { name }), t('draft.respawn'))
          hint = t('draft.respawnAs', { name })
        } else if (reservedSelf) {
          action = () => draft.close()
          state = 'reserved'
          mark = actionMark('respawn', 'word', t('draft.respawningAs', { name }), t('draft.reserved'))
          hint = t('draft.waitRespawn', { name })
        } else if (mine) {
          action = () => draft.close()
          state = 'mine'
          mark = actionMark('check', 'word you', t('draft.youPlaying', { name }), t('draft.playing'))
          hint = t('deploy.close')
        } else if (!isRanger || rangerRoom) {
          action = () => deployAs(type)
          mark = actionMark('enter', 'word enter', t('draft.deployAs', { name }), t('draft.deploy'))
          hint = t('draft.deployAs', { name })
        } else {
          action = null
          state = 'taken'
          mark = actionMark('lock', 'word lock', t('draft.roleFull', { name }), t('draft.full'))
          hint = t('draft.roleFull', { name })
        }
        const detail = isRanger
          ? t('draft.rangerControls')
          : bothBuilders
            ? crewStats.description
            : isBlueprint
              ? t('draft.blueprintControls')
              : choices.length === 1 ? t('draft.builderControls') : crewStats.description
        cards.append(card({
          kind: 'crew', name: crewStats.name, detail, color: crewStats.color, action, state,
          headRight: mark, owners, hint,
        }))
      }
    }
    if (isThreeWatches(g)) {
      const trades = watchTrades(g)
      if (trades.length) {
        const tradeCards = section('crew', t('draft.yourTrade'), 'tower',
          manyMark(t('draft.yourTradeMany')),
          t('draft.yourTradeGroup'))
        const myTrade = tradeFor(g, app.seat)
        const locked = tradeLocked(g, app.seat)
        for (const trade of trades) {
          const specialist = rules.towers.find(tower => tower.id === trade.specialist)
          const aura = rules.towers.find(tower => tower.id === trade.aura)
          const current = myTrade === trade.id
          const owners = g.party.filter(p => tradeFor(g, p.player) === trade.id).map(p => p.player)
          const specialistName = specialist
            ? content('tower', specialist.id, 'name', specialist.name) : trade.specialist
          const auraName = aura ? content('tower', aura.id, 'name', aura.name) : trade.aura
          const name = content('trade', trade.id, 'name', trade.name)
          const specialistDesc = specialist
            ? content('tower', specialist.id, 'description', specialist.description ?? '') : ''
          const auraDesc = aura
            ? content('tower', aura.id, 'description', aura.description ?? '') : ''
          const detail = specialistDesc || auraDesc
            ? content('trade', trade.id, 'short', trade.shortLabel) + ' · ' +
              specialistName + ': ' + specialistDesc + ' · ' +
              auraName + ': ' + auraDesc
            : t('draft.tradeDetail', {
              label: content('trade', trade.id, 'short', trade.shortLabel),
              specialist: specialistName, aura: auraName,
            })
          let action = null, state = '', mark, hint
          if (current && locked) {
            state = 'mine'
            mark = actionMark('check', 'word you', t('draft.tradePicked', { name }), t('draft.picked'))
            hint = t('draft.tradeLocked', { name })
          } else if (locked) {
            action = null
            state = 'taken'
            mark = actionMark('lock', 'word lock', t('draft.tradeLockedOther', { name }), t('draft.locked'))
            hint = t('draft.tradeLockedOther', { name })
          } else if (current) {
            action = () => draft.close()
            state = 'mine'
            mark = actionMark('check', 'word you', t('draft.tradePicked', { name }), t('draft.picked'))
            hint = t('draft.tradePicked', { name })
          } else {
            action = () => send('trade', null, { type: trade.id })
            mark = actionMark('enter', 'word enter', t('draft.tradePick', { name }), t('draft.pick'))
            hint = t('draft.tradePick', { name })
          }
          tradeCards.append(card({
            kind: 'crew', name, detail, color: specialist?.color ?? '#ffda83', action, state,
            headRight: mark, owners, hint,
          }))
        }
      }
    }
    if (g.camp) return
    const heroChoices = rules.loadouts.heroes.map((stats, index) => [index, stats]).filter(([type]) => choices.includes(type))
    if (!heroChoices.length) return
    const heroCards = section('warden', t('draft.sharedWardens'), null,
      oneMark(t('draft.sharedWardensOne')),
      t('draft.sharedWardensGroup'))
    for (const [type, hero] of heroChoices) {
      const heroName = content('hero', hero.id, 'name', hero.name)
      const mine = h.active && type === h.type
      const downSelf = mine && down
      const reservedSelf = mine && wait > 0
      const active = g.party.find(p => p.type === type)
      const taken = g.party.find(p => p.type === type && p.player !== app.seat)
      const owner = taken && members.find(p => p.seat === taken.player)
      const ownerName = owner ? playerName(owner) : taken ? t('roster.playerSeat', { seat: taken.player }) : ''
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
          const label = owner.bot
            ? t('draft.takeOverFrom', { name: heroName, owner: ownerName })
            : t('draft.requestSwap', { owner: ownerName, name: heroName })
          action = () => {
            send('swapRole', null, { target: taken.player, type })
            draft.close()
          }
          controller.append(actionMark('swap', 'word swap', label, t(owner.bot ? 'draft.takeOver' : 'draft.swap')))
          hint = label
        } else {
          action = null
          const reserved = owner?.online === false || !owner
          const label = reserved
            ? t('draft.reservedAway', { owner: ownerName, name: heroName })
            : t('draft.controlsRole', { owner: ownerName, name: heroName })
          controller.append(actionMark('lock', 'word lock', label, t(reserved ? 'draft.reserved' : 'draft.taken')))
          hint = label
        }
      } else if (mine) {
        controller.append(ownerBadge(app.seat))
        if (downSelf) {
          action = () => deployAs(type)
          state = 'reserved'
          controller.append(actionMark('respawn', 'word respawn', t('draft.respawnAs', { name: heroName }), t('draft.respawn')))
          hint = t('draft.respawnAs', { name: heroName })
        } else if (reservedSelf) {
          action = () => draft.close()
          state = 'reserved'
          controller.append(actionMark('respawn', 'word', t('draft.respawningAs', { name: heroName }), t('draft.reserved')))
          hint = t('draft.waitRespawn', { name: heroName })
        } else {
          action = () => draft.close()
          state = 'mine'
          controller.append(actionMark('check', 'word you', t('draft.youPlaying', { name: heroName }), t('draft.playing')))
          hint = t('deploy.close')
        }
      } else {
        controller.append(actionMark('enter', 'word enter', t('draft.deployAs', { name: heroName }), t('draft.deploy')))
        action = () => deployAs(type)
        hint = t('draft.deployAs', { name: heroName })
      }
      const detail = content('hero', hero.id, 'description', hero.description ?? '') ||
        hero.skills.slice(0, 2).map(id => content('skill', id, 'name', rules.loadouts.skills[id].name)).join(' / ')
      heroCards.append(card({
        kind: 'warden', name: heroName, detail, color: hero.color, action, state,
        statList: combatStats(hero), headRight: controller,
        progress: wardenProgress(heroName, level, inventory), hint,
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
