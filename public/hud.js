import {
  rules, waves, currentWave, waveSize, waveSummary, waveComposition, heroStats, heroAttackDamage, heroArmor,
  skill, skillDef, skillRank, skillRankLevel, levelOf, xpForLevel, xpScale, expectedLevel, laneGoldScale,
  heroSpeed, attackTiming,
  itemKind, itemTint, INVENTORY_SIZE,
} from './config.js'
import { lightHud } from './light-ui.js'
import { areaName, pending, towerLimit, towerAllowed, availableTowerIndices } from './expedition.js'
import { towerDescription, skillLabel, skillInfo, towerCard, itemStats, itemCard } from './choices.js'
import { towerInfo, renderTowerInfo } from './towerInfo.js'
import { enemyInfo, renderEnemyInfo } from './enemyInfo.js'
import { skillIcons, towerIcons, itemIcons, skillIconKey, itemIconKey, svgWrap } from './icons.js'
import { renderStats, renderTip, statGrid, statChip } from './statView.js'
import { basicStatPages, normalizeBasicStatPage } from './hero-stats.js'
import { plannedBuilds, towerTotals, engineerRobotUsage } from './actions.js'
import { buildingCap, builtBuilds } from './state.js'
import { isAct1, act1Battlefield, act1TeamUsage, act1OldTower } from './act1.js'
import { usesBuildingShares, buildingSlotUsage } from './building-slots.js'
import { modeNames, areas, renderSpawnSites } from './draft.js'
import { foundTreasures } from './explore.js'
import { itemAt } from './inventory.js'
import { characterKind, characterTitle, roleGlyphMarkup, playerColor, playerName } from './roster.js'
import { pingColor } from './ping.js'
import { respawnTicks, ticketStart } from './camp-map.js'
import { isGreatwood } from './greatwood-map.js'
import { deathProgressTotal } from './greatwood.js'
import { isThreeWatches } from './three-watches-map.js'
import { threeWatchesNextGrant } from './three-watches.js'
import { createObjectiveHud } from './objective-hud.js'
import { rookHudState } from './rook-ui.js'
import { RIFLE_SKILLS, teamPurse } from './rifle-skills.js'
import { SELECTION, noneSelection } from './selection.js'
import { BLUEPRINT, WORKER, builderName, isBlueprintType, isBuilderType } from './builders.js'
import { t as tr, content, tn, localeVersion } from './i18n.js'
import { reasonText } from './messages.js'
import { heroDisplayName, itemDisplayName, itemDisplayDescription, displayRole } from './roster.js'

const $ = (id) => document.getElementById(id)
const modalOpen = () => !!document.querySelector('dialog[open]')

export const actionKeys = 'qwer'

// Builds and updates all in-game HUD controls from the latest snapshot.
export function createHud(app, { send, toast, help, draft, drafting, openDraft, togglePing, itemDrag, rangerSkill, reject }) {
  function refused(message, detail) {
    toast(message)
    reject?.(message, detail)
  }
  const ended = () => app.g.phase === 'lost'
  const objectiveHud = createObjectiveHud(app)
  let rookPhaseSeen = null
  $('ping').onclick = () => togglePing?.()
  $('blueprintClear').onclick = () => app.blueprintActions?.clear()
  $('blueprintBuildings').onclick = () => app.blueprintActions?.toggleMenu()
  $('blueprintCopy').onclick = () => app.blueprintActions?.copy()
  $('blueprintPaste').onclick = () => app.blueprintActions?.paste()
  $('blueprintRotate').onclick = () => app.blueprintActions?.rotate()
  $('blueprintFlipH').onclick = () => app.blueprintActions?.flipH()
  $('blueprintFlipV').onclick = () => app.blueprintActions?.flipV()
  $('blueprintUndo').onclick = () => app.blueprintActions?.undo()
  $('blueprintRedo').onclick = () => app.blueprintActions?.redo()
  $('blueprintRemoveGhosts').onclick = () => app.blueprintActions?.removeGhosts()
  $('blueprintUpgradePlanner').onclick = () => app.blueprintActions?.upgradePlanner()
  $('blueprintDeconstruct').onclick = () => app.blueprintActions?.sellPlanner()
  $('plannerConfirmYes')?.addEventListener('click', () => app.blueprintActions?.confirmPlanner())
  $('plannerConfirmNo')?.addEventListener('click', () => app.blueprintActions?.cancelPlanner())
  $('focusTarget')?.addEventListener('click', () => app.focusActions?.target())
  $('clearFocus')?.addEventListener('click', () => app.focusActions?.clear())
  $('buildingsClose').onclick = () => app.blueprintActions?.closeMenu()
  $('enemyClose').onclick = () => {
    app.enemyId = null
    if (app.selection.kind === SELECTION.INSPECT) app.selection = noneSelection()
    update()
  }
  let tip = null
  let selectedItem = null
  let lastLearn = { key: '', at: 0 }
  let lastUse = { key: '', at: 0 }
  let lastSelfCast = { key: '', at: 0 }
  let inventoryKey = ''
  let inventoryViews = []
  let inventoryHeroKey = ''
  let blueprintKey = ''
  let blueprintMenuKey = ''
  let blueprintPreviewKey = ''
  let workerPreviewKey = ''
  let buildsHovered = false
  let buildsFocused = false
  let slotHudKey = ''
  const syncBuildsBreakdown = () => {
    const box = $('builds'), panel = $('buildsBreakdown')
    if (!box || !panel) return
    if (box.classList.contains('legacy')) {
      panel.hidden = true
      box.classList.remove('expanded')
      return
    }
    const open = buildsHovered || buildsFocused
    panel.hidden = !open
    box.classList.toggle('expanded', open)
  }
  const buildsBox = $('builds')
  if (buildsBox) {
    buildsBox.addEventListener('pointerenter', () => {
      buildsHovered = true
      syncBuildsBreakdown()
    })
    buildsBox.addEventListener('pointerleave', () => {
      buildsHovered = false
      syncBuildsBreakdown()
    })
    buildsBox.addEventListener('focus', () => {
      buildsFocused = true
      syncBuildsBreakdown()
    })
    buildsBox.addEventListener('blur', () => {
      buildsFocused = false
      syncBuildsBreakdown()
    })
    buildsBox.addEventListener('keydown', event => {
      if (event.key === 'Escape') buildsBox.blur()
    })
  }
  function hideTip() {
    tip = null
    $('tooltip').hidden = true
  }
  function paintTip(show = false) {
    if (!tip || !app.g) return
    const hero = app.g.hero
    const model = tip.kind === 'skill'
      ? (hero ? skillInfo(hero, tip.slot,
        app.bindingLabel?.('hero', 'cast' + tip.slot) ?? 'QWER'[tip.slot]) : null)
      : tip.kind === 'item'
        ? (() => {
            const entry = itemAt(hero, tip.slot)
            return entry ? itemCard(entry, {
              cooldown: hero.itemCool?.[tip.slot] ?? 0,
              key: app.bindingLabel?.('hero', 'useItem') ?? 'U',
            }) : null
          })()
        : towerCard(tip.index)
    if (!model) return hideTip()
    const key = JSON.stringify(model)
    const changed = $('tooltip').dataset.tipKey !== key
    if (changed) {
      $('tooltip').dataset.tipKey = key
      renderTip($('tooltip'), model)
    }
    if (show || changed) $('tooltip').hidden = false
  }
  function showTip(next) {
    tip = next
    paintTip(true)
  }

  function setupSkillSlots() {
    for (const [slot, key] of [...actionKeys].entries()) {
      const wrap = document.createElement('div')
      wrap.className = 'skill-slot'
      const button = document.createElement('button')
      button.id = 'cast' + slot
      button.className = 'cast'
      const keyLabel = app.bindingLabel?.('hero', 'cast' + slot) ?? key.toUpperCase()
      button.innerHTML =
        '<svg viewBox="0 0 24 24">' +
        skillIcons.bolt +
        '</svg><kbd>' +
        keyLabel +
        '</kbd><span class="rank"></span><span class="charge"></span>'
      // Disabled cooldown buttons still support pointer events on the slot.
      wrap.onpointerdown = e => {
        if (e.button !== 0 || e.target.closest('.learn')) return
        if (!e.altKey && button.disabled && app.g?.hero?.type !== 'ranger') {
          const h = app.g?.hero
          if (h) {
            const base = skillDef(h, slot)
            const unlock = base.unlockLevel ?? 1
            const rank = skillRank(h, slot)
            const cool = h.cool?.[slot] ?? 0
            const skillName = content('skill', heroStats(h).skills?.[slot], 'name', base.name)
            if (cool > 0) refused(tr('error.skillOnCooldown'), { kind: 'cast' })
            else if ((h.level ?? 1) < unlock) refused(tr('error.unlockLevel', { name: skillName, level: unlock }), { kind: 'cast' })
            else if (rank < 1) refused(tr('error.learnFirst', { name: skillName }), { kind: 'cast' })
            else if (h.respawn) refused(tr('deploy.respawningAs'), { kind: 'cast' })
            else if (app.g?.phase !== 'play') refused(tr('hud.waitForWave'), { kind: 'cast' })
            else refused(tr('error.skillUnavailable'), { kind: 'cast' })
          }
          e.preventDefault()
          return
        }
        if (!e.altKey || app.g?.hero?.type === 'ranger') return
        e.preventDefault()
        $('tooltip').hidden = true
        send('skillInfo', null, { slot })
      }
      button.onclick = e => {
        if (e.altKey || button.disabled) return
        if (app.g?.hero?.type === 'ranger') {
          rangerSkill?.(0)
          return
        }
        const h = app.g?.hero
        const base = h ? skillDef(h, slot) : null
        if (base?.shape === 'self' && h.i != null) {
          const now = performance.now()
          const key = String(h.player ?? 0) + ':' + slot
          if (lastSelfCast.key === key && now - lastSelfCast.at < 300) return
          lastSelfCast = { key, at: now }
          send('cast', h.i, { a: h.a, b: h.b, slot })
          app.tool = 'move'
          hideTip()
          update()
          return
        }
        app.tool = slot
        update()
      }
      wrap.onpointerenter = () => {
        if (app.g?.hero && app.g.hero.type !== 'ranger') showTip({ kind: 'skill', slot })
      }
      wrap.onpointerleave = () => {
        hideTip()
      }
      const learn = document.createElement('button')
      learn.id = 'learn' + slot
      learn.className = 'learn'
      learn.hidden = true
      learn.textContent = '+'
      learn.onclick = () => {
        const now = performance.now()
        const key = String(app.g?.hero?.player ?? 0) + ':' + slot
        if (lastLearn.key === key && now - lastLearn.at < 350) return
        lastLearn = { key, at: now }
        send('learn', null, { slot })
      }
      wrap.append(button, learn)
      $('tools').append(wrap)
    }
  }

  function updateRangerSkills(g, h) {
    const active = app.online && g.phase === 'play' && !g.paused && g.camp?.winner == null &&
      h.hp > 0 && !h.respawn && !modalOpen()
    for (let slot = 0; slot < actionKeys.length; slot++) {
      const wrap = $('cast' + slot)?.parentElement
      if (wrap) wrap.hidden = slot !== 0
      const learn = $('learn' + slot)
      if (learn) learn.hidden = true
    }
    const setIcon = (button, icon) => {
      if (button.dataset.icon !== icon) {
        button.querySelector('svg').innerHTML = skillIcons[icon] ?? skillIcons.burst
        button.dataset.icon = icon
      }
    }
    const mine = $('cast0'), grenade = $('cast2')
    if (mine) {
      setIcon(mine, 'mine')
      const charges = h.mineCharges ?? 0, cool = h.mineCool ?? 0
      const max = RIFLE_SKILLS.mine.charges
      const cooling = charges < max && cool > 0
      const sweep = cooling ? (1 - Math.min(1, cool / RIFLE_SKILLS.mine.recharge)) * 360 : 360
      mine.disabled = !active || charges <= 0
      mine.classList.toggle('cooling', cooling)
      mine.classList.remove('locked', 'unlearned')
      mine.style.setProperty('--cool-sweep', sweep.toFixed(1) + 'deg')
      mine.querySelector('.rank').textContent = charges + '/' + max
      mine.querySelector('.charge').textContent = cooling ? Math.ceil(cool / 20) : ''
      mine.setAttribute('aria-pressed', 'false')
      const mineName = content('rifle', 'trip-mine', 'name', RIFLE_SKILLS.mine.name)
      mine.title = mineName + tr('hud.skillTitle', { key: 'Q', charges, max }) +
        (cooling ? tr('hud.nextIn', { seconds: Math.ceil(cool / 20) }) : '')
      mine.setAttribute('aria-label', tr('hud.skillAria', { name: mineName, key: 'Q' }))
    }
    if (grenade) {
      grenade.disabled = true
      grenade.setAttribute('aria-pressed', 'false')
    }
  }

  let towerBarKey = ''
  function towerButtons(indices = null) {
    const g = app.g
    const list = indices ?? (g && isThreeWatches(g)
      ? availableTowerIndices(g, app.seat)
      : Array.from({ length: 4 }, (_, index) => index).slice(0, g ? towerLimit(g) : 4))
    // Keep the four original QWER slots for every ordinary world.
    const slots = g && isThreeWatches(g) ? list : Array.from(actionKeys).map((_, index) => index)
    $('towers').replaceChildren()
    slots.forEach((index, slot) => {
      const tower = rules.towers[index]
      const letter = actionKeys[slot]
      const key = !isThreeWatches(g) && letter
        ? (app.bindingLabel?.('builder', 'tower' + slot) ?? letter.toUpperCase())
        : (slot < 4 ? (app.bindingLabel?.('builder', 'tower' + slot) ?? actionKeys[slot]?.toUpperCase() ?? '') : '•')
      const button = document.createElement('button')
      button.dataset.index = String(index)
      if (!tower) {
        button.disabled = true
        button.className = 'empty'
        button.innerHTML = '<kbd>' + key + '</kbd>'
        $('towers').append(button)
        return
      }
      button.dataset.description = towerDescription(index) + (key && key !== '•' ? ' (' + key + ')' : '')
      button.setAttribute('aria-label', button.dataset.description)
      button.setAttribute('data-tower-index', String(index))
      button.innerHTML =
        '<svg viewBox="0 0 24 24">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') +
        '</svg><kbd>' +
        key +
        '</kbd><small>' +
        tower.levels[0].cost +
        'g</small>'
      button.style.color = tower.color
      button.onclick = () => select(index)
      button.onpointerenter = () => {
        if (!button.disabled) showTip({ kind: 'tower', index })
      }
      button.onpointerleave = () => hideTip()
      $('towers').append(button)
    })
    towerBarKey = JSON.stringify([localeVersion(), g && isThreeWatches(g)
      ? [g.threeWatches?.trades?.[String(app.seat)], g.threeWatches?.lockedTrades?.[String(app.seat)]]
      : g ? towerLimit(g) : 4, rules.towers, app.seat])
  }

  function refreshCatalog() {
    towerButtons()
    $('hearts').textContent = '/' + rules.wave.hearts
    $('guide').replaceChildren()
    function guideRow(name, stats, note) {
      const row = document.createElement('div')
      row.className = 'guide-row'
      if (name) {
        const title = document.createElement('strong')
        title.textContent = name
        row.append(title)
      }
      if (stats?.length) row.append(statGrid(stats, { inline: true, compact: true, focusable: false }))
      if (note) {
        const small = document.createElement('small')
        small.textContent = note
        row.append(small)
      }
      $('guide').append(row)
    }
    for (const [index, entry] of rules.loadouts.items.entries()) {
      if (index === 0 || entry.secret) continue
      guideRow(itemDisplayName(entry), itemStats(entry), itemDisplayDescription(entry))
    }
    for (const [enemyId, u] of Object.entries(rules.wave.enemies)) {
      const shown = u === rules.wave.enemies.champion
        ? { ...u, hp: rules.wave.lane.championHP, attack: rules.wave.lane.championAttack }
        : u
      guideRow(content('enemy', enemyId, 'name', shown.name), [
        { icon: 'hp', label: tr('stats.baseHealth'), value: shown.hp },
        { icon: 'attack', label: tr('stats.attack'), value: shown.attack },
        { icon: 'armor', label: tr('stats.armor'), value: u.armor ?? 0, unit: '%' },
        { icon: 'resist', label: tr('stats.resistance'), value: u.resist ?? 0, unit: '%' },
        { icon: 'gold', label: tr('stats.reward'), value: u.reward },
        { icon: 'xp', label: tr('stats.xp'), value: u.xp },
      ])
    }
    for (const style of rules.wave.styles ?? []) {
      guideRow(tr('hud.styleWaves', { name: content('style', style.id, 'name', style.name) }), [],
        content('style', style.id, 'hint', style.hint ?? ''))
    }
  }

  function deselect() {
    app.selection = noneSelection()
    app.enemyId = null
    app.tool = app.hero ? 'move' : null
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    update()
  }
  let lastManage = { key: '', at: 0 }
  function manageTowers(kind, type = null) {
    const g = app.g
    if (!g || !app.online || app.selection.kind !== SELECTION.TOWERS) return
    // The full group can be unaffordable even when the active subgroup is eligible.
    const all = app.selection.towers
    const towers = type == null ? all : all.filter(t => t.type === type)
    if (!towers.length || towers.some(t => t.fixed)) return
    if (isAct1(g) && (!act1Battlefield(g) || towers.some(t => act1OldTower(g, t)))) return
    if (kind === 'upgrade') {
      const { cost } = towerTotals(g, towers)
      if (!cost || cost > g.gold) return
    }
    const key = kind + ':' + towers.map(t => [t.id ?? t.i, t.i, t.type, t.level].join(',')).join('|')
    const now = performance.now()
    if (lastManage.key === key && now - lastManage.at < 350) return
    lastManage = { key, at: now }
    send(kind, null, { selection: towers.map(t => [t.i, t.type, t.level]) })
  }
  for (const kind of ['upgrade', 'sell']) $(kind).onclick = () => manageTowers(kind)
  function select(index) {
    if (!app.g || ended() || app.hero) return
    if (app.selection.kind !== SELECTION.WORKER || app.g.hero?.type !== -1 || !app.g.hero.active) return
    if (isAct1(app.g) && !act1Battlefield(app.g)) return
    if (towerAllowed(app.g, index, app.g.hero?.player) && rules.towers[index]) {
      app.type = index
      app.tool = 'build'
      app.menu = null
      app.enemyId = null
      app.shiftPlaced = false
    }
    update()
  }
  function inventoryVisible(g) {
    const h = g.hero
    return !!h && h.active && Number.isInteger(h.type) && h.type >= 0 && !!rules.loadouts.heroes[h.type]
  }

  function selectItem(slot) {
    if (!app.g) return
    const h = app.g.hero
    if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return
    if (!inventoryVisible(app.g) || !itemAt(h, slot)) return
    selectedItem = slot
    update()
  }

  function useSelectedItem(slotArg) {
    if (!app.g || !app.online) return
    const slot = Number.isInteger(slotArg) ? slotArg : selectedItem
    if (slot == null || !Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return
    const h = app.g.hero
    if (!inventoryVisible(app.g) || h.respawn) return
    const entry = itemAt(h, slot)
    if (!entry) return
    const kind = itemKind(entry)
    if (kind === 'passive') return refused(tr('error.itemPassive'), { kind: 'use' })
    if (kind === 'active' && (h.itemCool?.[slot] ?? 0) > 0) return refused(tr('error.itemCooldown'), { kind: 'use' })
    const now = performance.now()
    const key = String(h.player ?? 0) + ':' + slot + ':' + h.inventory?.[slot]
    if (lastUse.key === key && now - lastUse.at < 300) return
    lastUse = { key, at: now }
    selectedItem = slot
    send('useItem', null, { slot })
  }

  function refreshInventory(g, online) {
    const panel = $('inventory')
    const show = inventoryVisible(g)
    panel.hidden = !show
    if (!show) {
      selectedItem = null
      inventoryKey = ''
      inventoryViews = []
      return
    }
    const h = g.hero
    const heroKey = (h.player ?? 0) + ':' + h.type
    if (heroKey !== inventoryHeroKey) {
      inventoryHeroKey = heroKey
      selectedItem = null
    }
    const inv = Array.isArray(h.inventory) ? h.inventory : []
    if (selectedItem != null && !(Number.isInteger(inv[selectedItem]) && inv[selectedItem] > 0)) selectedItem = null
    const alive = h.active && !h.respawn && !ended()
    const itemKeys = [0, 1, 2, 3].map(slot =>
      app.bindingLabel?.('hero', 'item' + slot) ?? ['1', '2', '3', '5'][slot]).join(',')
    const useKeyLabel = app.bindingLabel?.('hero', 'useItem') ?? 'U'
    const key = JSON.stringify([
      localeVersion(), rules.loadouts.items, inv, selectedItem, online, alive, h.type,
      h.itemCool?.map((n) => n > 0 ? 1 : 0) ?? [], itemKeys, useKeyLabel,
    ])
    if (key !== inventoryKey) {
      inventoryKey = key
      const slots = $('itemSlots')
      slots.replaceChildren()
      const views = []
      for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
        const entry = itemAt(h, slot)
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'item-slot' + (entry ? '' : ' empty')
        button.dataset.slot = String(slot)
        button.dataset.key = String(slot + 1)
        const keyLabel = app.bindingLabel?.('hero', 'item' + slot) ?? ['1', '2', '3', '5'][slot]
        button.setAttribute('aria-pressed', String(selectedItem === slot))
        if (entry) {
          button.style.setProperty('--item-color', itemTint(entry))
          button.setAttribute('aria-label', tr('hud.itemSlotAria', {
            slot: slot + 1, key: keyLabel, name: itemDisplayName(entry),
            kind: tr('choices.' + (itemKind(entry) === 'active' ? 'active' : itemKind(entry) === 'consumable' ? 'singleUse' : 'passive')),
          }))
          const icon = document.createElement('span')
          icon.className = 'item-icon'
          icon.innerHTML = svgWrap(itemIcons[itemIconKey(entry)])
          const cool = document.createElement('span')
          cool.className = 'item-cool'
          button.append(icon, cool)
          button.onpointerdown = (event) => {
            itemDrag?.start(slot, event, button)
          }
          button.onclick = () => {
            if (itemDrag?.consumeClick?.()) return
            selectItem(slot)
          }
          button.onpointerenter = () => showTip({ kind: 'item', slot })
          button.onpointerleave = () => hideTip()
        } else {
          button.disabled = true
          button.setAttribute('aria-label', tr('hud.itemSlotEmptyAria', { slot: slot + 1, key: keyLabel }))
        }
        const keyBadge = document.createElement('kbd')
        keyBadge.className = 'item-key'
        keyBadge.textContent = keyLabel
        button.append(keyBadge)
        slots.append(button)
        views.push({ button, cool: button.querySelector('.item-cool'), entry })
      }
      inventoryViews = views
      const actions = $('itemActions')
      actions.replaceChildren()
      const entry = selectedItem != null ? itemAt(h, selectedItem) : null
      const kind = entry ? itemKind(entry) : null
      const usable = !!entry && kind !== 'passive'
      actions.hidden = !usable
      if (usable) {
        const use = document.createElement('button')
        use.type = 'button'
        use.className = 'item-use'
        use.append(document.createTextNode(tr('hud.useItem', { name: itemDisplayName(entry) }) + ' '))
        const useKey = document.createElement('kbd')
        useKey.textContent = useKeyLabel
        use.append(useKey)
        use.disabled = !online || !alive || (kind === 'active' && (h.itemCool?.[selectedItem] ?? 0) > 0)
        use.onclick = useSelectedItem
        use.onpointerenter = () => showTip({ kind: 'item', slot: selectedItem })
        use.onpointerleave = () => hideTip()
        actions.append(use)
      }
    }
    for (const view of inventoryViews) {
      if (!view.cool) continue
      const slot = Number(view.button.dataset.slot)
      const cool = view.entry && itemKind(view.entry) === 'active' ? Math.max(0, h.itemCool?.[slot] ?? 0) : 0
      const total = view.entry && itemKind(view.entry) === 'active' ? view.entry.delay : 0
      const sweep = total > 0 ? (1 - Math.min(1, cool / total)) * 360 : 360
      view.button.style.setProperty('--cool-sweep', sweep.toFixed(1) + 'deg')
      view.cool.textContent = cool > 0 ? tr('common.seconds', { count: Math.ceil(cool / 20) }) : ''
      view.button.classList.toggle('cooling', cool > 0)
    }
  }

  function updateRookBar(g) {
    const bar = $('rookBar')
    if (!bar) return
    const state = rookHudState(g)
    if (!state) {
      bar.hidden = true
      rookPhaseSeen = null
      return
    }
    bar.hidden = false
    bar.dataset.phase = String(state.phase)
    $('rookPhase').textContent = tr('rook.phase.' + Math.min(2, state.phase))
    const fill = $('rookFill'), track = $('rookTrack')
    fill.style.width = (state.ratio * 100).toFixed(1) + '%'
    track.setAttribute('aria-valuenow', String(Math.round(state.ratio * 100)))
    track.setAttribute('aria-valuetext', tr('hud.rookAria', { hp: Math.round(state.hp), max: state.max, phase: tr('rook.phase.' + Math.min(2, state.phase)) }))
    if (rookPhaseSeen != null && state.phase > rookPhaseSeen) {
      for (let phase = rookPhaseSeen; phase < state.phase; phase++) {
        // The bar drains from full at the right: Phase I -> II breaks the ⅔
        // divider, Phase II -> III breaks the ⅓ divider.
        const divider = $(phase === 0 ? 'rookDivider2' : 'rookDivider1')
        if (!divider) continue
        divider.classList.remove('flash')
        void divider.offsetWidth
        divider.classList.add('flash')
      }
    }
    rookPhaseSeen = state.phase
  }

  function updateBattle(g) {
    const playing = g.phase === 'play'
    const lane = g.area === 'ruins'
    $('hearts').textContent = '/' + (lane ? rules.wave.lane.nexusHP : rules.wave.hearts)
    $('hp').parentElement.title = tr(lane ? 'hud.alliedNexus' : 'hud.keepHealth')
    const bounty = g.area === 'ruins' ? laneGoldScale(g) : 1
    $('gold').parentElement.title = isAct1(g)
      ? tr('hud.goldLand')
      : bounty < 1
        ? tr('hud.goldBounty', { percent: Math.round(bounty * 100) })
        : tr('hud.sharedGold')
    const bots = g.run?.roster.filter(p => p.bot).length ?? 0
    $('players').textContent = app.online
      ? tn('hud.playerCount', g.players) + (bots ? tr('hud.aiSuffix', { count: bots }) : '')
      : tr('hud.reconnecting')
    const sector = g.mode === 'journey' ? g.frontier : 1
    const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
    $('hp').textContent = lane ? nexus?.hp ?? 0 : g.hp
    const wave = currentWave(g)
    const incoming = (() => {
      const parts = waveComposition(wave).map(entry => entry.count + ' ' + content('enemy', entry.type, 'name', entry.name))
      const variant = wave?.variantName ? content('style', wave.variant, 'name', wave.variantName) + ' · ' : ''
      return variant + parts.join(' & ')
    })()
    $('phase').textContent = ended() ? tr('defeat.title')
      : isThreeWatches(g) ? content('world', 'three-watches', 'name', 'The Three Watches')
      : isGreatwood(g) ? content('world', 'greatwood', 'name', 'The Greatwood')
      : lane ? (g.light ? areaName(g) ?? tr('hud.sunkenRoad') : tr('hud.sunkenRoad'))
        : g.area === 'ravine' && g.wave === 0 ? areaName(g) ?? tr('hud.theRavine')
        : (wave.id ? tr('content.wave.' + wave.id + '.name', undefined, wave.name) : wave.name)
    if (g.camp) $('phase').textContent = content('world', 'timberwatch', 'name', 'Timberwatch')
    const threats = []
    const rook = g.units.find(u => u.type === 'champion' && u.hp > 0)
    if (g.paused) threats.push(tr('light.paused'))
    else if (lane && !ended()) {
      if (!g.party.length && !g.hero.active) threats.push(tr('hud.waitingDeploy'))
      else if (!playing) threats.push(tr('hud.escortHint'))
      else if (rook?.state === 'recall') threats.push(tr('hud.rookRecalling'))
      else if (rook?.state === 'retreat') threats.push(tr('hud.rookRetreating'))
      else if (g.units.some(u => u.type === 'guard')) threats.push(tr('hud.armoredVanguard'))
      else if (g.reviveAt > g.tick) threats.push(tr('hud.rookReturns', { seconds: Math.ceil((g.reviveAt - g.tick) / 20) }))
    } else if (g.area === 'ravine' && !playing && !ended()) {
      threats.push(tr('hud.defendRavine'))
    } else if (isThreeWatches(g) && !ended()) {
      if (g.threeWatches?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') threats.push(tr('light.threeWatchesPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) }))
      else {
        const grant = threeWatchesNextGrant(g)
        if (grant) threats.push(tr('hud.nextGrant', {
          seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
        }))
      }
    } else if (isGreatwood(g) && !ended()) {
      if (g.greatwood?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') {
        const bands = [...new Set((wave.groups ?? []).map(group => group.band))]
        const names = { north: tr('objectives.direction.north'), centre: tr('objectives.direction.centre'), south: tr('objectives.direction.south') }
        threats.push(tr('hud.planFreeNext', { directions: bands.map(b => names[b] ?? b).join(' + ') }))
      } else {
        const held = g.greatwood?.rings?.filter(ring => ring.progress === 60 && !(ring.inside?.[1] > 0)).length ?? 0
        threats.push(tr('hud.holdRingsRiflemen', { count: held }))
      }
    } else if (g.area === 'forest' && !playing && !ended()) {
      threats.push(g.mode === 'journey' ? tr('hud.defendKeepPortal', { count: waves(g).length }) : tr('hud.endlessPath'))
    }
    if (g.camp) {
      if (g.camp.winner != null) $('threats').textContent = ''
      else if (g.hero.type === 'ranger') {
        $('threats').textContent = g.hero.respawn
          ? tr('hud.respawningIn', { seconds: Math.ceil(g.hero.respawn / 20) })
          : tr('hud.holdFlagsHint')
      } else $('threats').textContent = tr('hud.deployRiflemanFlags')
    } else $('threats').textContent = [...new Set(threats)].join('    /    ')
    const left = waveSize(g) - g.spawned + g.units.length
    const towersLeft = g.units.filter(u => u.structure === 'Tower').length
    const planning = g.phase === 'plan' && !g.cleared && !ended()
    const timer = Math.max(0, Math.ceil((g.countdown ?? 0) / 20))
    const endlessWaves = g.mode === 'endless' && (g.area === 'forest' || g.area === 'ravine')
    const label = tr('objectives.wave') + ' ' + (g.wave + 1) + (endlessWaves ? '' : '/' + waves(g).length)
    const cue = pending(g) ? tr(g.hero.active ? 'hud.openJournal' : 'hud.openDeployment') : ''
    if (g.camp) {
      const tickets = Array.isArray(g.camp.tickets) ? g.camp.tickets : [ticketStart, ticketStart]
      $('count').textContent = tr('hud.ticketCounts', { teal: Math.ceil(tickets[0] ?? 0), red: Math.ceil(tickets[1] ?? 0) })
      $('count').title = tr('camp.ticketTitle')
    } else {
      $('count').removeAttribute('title')
      if (lane) {
        const structures = towersLeft ? tr('objectives.towersLeft', { count: towersLeft }) : tr('objectives.nexusExposed')
        $('count').textContent =
          (planning ? tr('hud.siegeStartsIn', { seconds: timer, cue: cue ? ' · ' + cue : '' }) + ' · ' : '') + structures
      } else if (planning && isThreeWatches(g)) {
        const grant = threeWatchesNextGrant(g)
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · ' + tr('light.threeWatchesPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) }) +
          (g.threeWatches?.secured ? ' · ' + tr('light.secured') : grant ? ' · ' + tr('hud.nextGrant', { seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots }) : '')
      } else if (planning && isGreatwood(g)) {
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · ' + tr('hud.next', { incoming }) +
          (g.greatwood?.secured ? ' · ' + tr('light.secured') : ' · ' + tr('hud.readyPrepared'))
      } else if (planning) {
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · ' + tr('hud.nextWaveStarts', { incoming, seconds: timer })
      } else $('count').textContent = label + ' · ' + tr('objectives.leftCount', { count: left }) + ' · ' + incoming
    }
    const start = $('startWave')
    const greatwood = isGreatwood(g)
    const threeWatches = isThreeWatches(g)
    start.hidden = lane || !!g.camp
    const canStart = app.online && g.phase === 'plan' && !((greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured))
    start.disabled = !app.online || (!ended() && !canStart)
    start.title = ended()
      ? g.mode === 'journey' || isGreatwood(g) || isThreeWatches(g) ? tr('hud.retryWave') : tr('hud.startFreshRun')
      : (greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured) ? tr('light.patrolSecuredTitle')
      : g.phase === 'play' ? tr('hud.waveInProgress')
      : greatwood || threeWatches ? tr('light.readyTitle')
      : tr('hud.skipCountdown')
    const startLabel = start.querySelector('.btn-label')
    const secured = (greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured)
    const startText = ended() ? tr('camp.playAgain') : greatwood || threeWatches ? tr(secured ? 'light.secured' : 'light.startWave') : tr('hud.startNextWave')
    if (startLabel) startLabel.textContent = startText
    else start.textContent = startText
    if ((g.light || greatwood || threeWatches) && !ended()) lightHud(g, start, $('phase'), $('count'), $('threats'))
  }

  function personalSlotsUsed(g, h) {
    const queued = isBlueprintType(h.type) ? plannedBuilds(g).filter(p => p.player === h.player).length : 0
    return builtBuilds(g, h.player) + queued
  }

  function seatLabel(g, seat, local) {
    const member = Array.isArray(g.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
    const raw = member ? playerName(member) : tr('roster.playerSeat', { seat })
    if (seat === local) {
      const baseSeat = tr('roster.playerSeat', { seat })
      return raw && raw !== baseSeat ? tr('hud.youName', { name: raw }) : tr('common.you')
    }
    return raw
  }
  function seatColor(g, seat, index) {
    const member = Array.isArray(g.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
    if (member) return playerColor(member)
    const colors = ['#51f8d6', '#ff8475', '#ffda83', '#9ff1ff', '#a7e8ba', '#d9acff']
    return colors[index % colors.length]
  }

  function renderSlotHud(g, usage, local) {
    const box = $('builds')
    const watchGrant = isThreeWatches(g) ? threeWatchesNextGrant(g) : null
    const watchSummary = isThreeWatches(g)
      ? [watchGrant
        ? tr('hud.nextGrant', {
          seconds: Math.ceil(watchGrant.inTicks / 20), gold: watchGrant.gold, slots: watchGrant.slots,
        })
        : '', tr('hud.sharedPurse', { gold: g.gold ?? 0 })]
      : []
    // Snapshots arrive at simulation frequency. Rebuild only when visible
    // slot data, ownership or player presentation changes.
    const key = JSON.stringify([localeVersion(), local, usage.team, usage.rows,
      g.run?.roster?.map(p => [p.seat, playerName(p), playerColor(p)]),
      isThreeWatches(g) ? [g.gold, watchGrant?.inTicks, watchGrant?.at, g.threeWatches?.tuning?.slots] : null])
    if (key === slotHudKey) return
    slotHudKey = key
    const localRow = usage.bySeat.get(local) ??
      { seat: local, cap: 0, built: 0, reserved: 0, used: 0, free: 0, excess: 0 }
    const team = usage.team
    const youFull = usage.bySeat.has(local) && localRow.used >= localRow.cap
    const teamFull = team.used >= team.cap
    const counts = (row) => row.used + '/' + row.cap
    $('youCharges').textContent = counts(localRow)
    $('charges').textContent = counts(team)
    $('buildsYou').classList.toggle('full', youFull)
    $('buildsTeam').classList.toggle('full', teamFull)
    $('buildsYou').hidden = false
    $('buildsTeam').hidden = false
    $('buildStrips').hidden = false
    box.classList.remove('legacy')
    box.classList.toggle('you-full', youFull)
    box.classList.toggle('team-full', teamFull)
    const alerts = []
    if (youFull) alerts.push(tr('hud.yourSlotsFull'))
    if (teamFull) alerts.push(tr('hud.worldLimit'))
    for (const text of watchSummary) if (text) alerts.push(text)
    const alert = $('buildsAlert')
    alert.hidden = !alerts.length
    alert.textContent = alerts.join(' · ')

    const dots = $('buildDots'), breakdown = $('buildsBreakdown')
    dots.replaceChildren()
    breakdown.replaceChildren(alert)
    const summary = []
    const rows = usage.rows.map((row, index) => ({ row, index }))
    if (!rows.some(({ row }) => row.seat === local) && usage.bySeat.size) rows.push({ row: localRow, index: -1 })
    for (const { row, index } of rows) {
      const localSeat = row.seat === local
      const color = seatColor(g, row.seat, Math.max(0, index))
      const name = seatLabel(g, row.seat, local)
      const group = document.createElement('span')
      group.className = 'builds-seat-group' + (localSeat ? ' local' : '')
      group.style.setProperty('--seat-color', color)
      group.dataset.seat = String(row.seat)
      group.dataset.remaining = String(row.free)
      group.title = tr('hud.slotsRemaining', { name, count: row.free })
      const freeLabel = document.createElement('em')
      freeLabel.className = 'builds-seat-free'
      freeLabel.textContent = tr('common.free', { count: row.free })
      group.append(freeLabel)
      const dotCount = Math.max(row.cap, row.used)
      for (let n = 0; n < dotCount; n++) {
        const dot = document.createElement('i')
        dot.className = 'builds-dot ' + (n < row.built ? 'built'
          : n < row.used ? 'reserved' : 'free') + (n >= row.cap ? ' excess' : '')
        group.append(dot)
      }
      dots.append(group)

      const line = document.createElement('div')
      line.className = 'builds-breakdown-row' + (localSeat ? ' local' : '') + (row.excess ? ' excess' : '')
      line.style.setProperty('--seat-color', color)
      const title = document.createElement('b')
      title.textContent = name
      const count = document.createElement('em')
      count.textContent = counts(row)
      const detail = document.createElement('small')
      detail.textContent = tr('hud.slotBreakdown', {
        built: row.built, reserved: row.reserved, free: row.free,
        excess: row.excess ? ' · ' + tr('hud.overLimit', { count: row.excess }) : '',
      })
      line.append(title, count, detail)
      breakdown.append(line)
      summary.push(name + ' ' + counts(row) + ' (' + detail.textContent + ')')
    }
    const teamLine = document.createElement('div')
    teamLine.className = 'builds-breakdown-row team' + (teamFull ? ' full' : '')
    const teamTitle = document.createElement('b')
    teamTitle.textContent = tr('hud.teamTotal')
    const teamCount = document.createElement('em')
    teamCount.textContent = counts(team)
    const teamDetail = document.createElement('small')
    teamDetail.textContent = tr('hud.slotBreakdown', {
      built: team.built, reserved: team.reserved, free: team.free,
      excess: team.excess ? ' · ' + tr('hud.overLimit', { count: team.excess }) : '',
    })
    teamLine.append(teamTitle, teamCount, teamDetail)
    breakdown.append(teamLine)
    const text = tr('hud.slotsA11y', {
      you: counts(localRow), built: localRow.built, reserved: localRow.reserved,
      free: localRow.free, excess: localRow.excess ? ', ' + tr('hud.overLimitPlain', { count: localRow.excess }) : '',
      team: counts(team), teamBuilt: team.built, teamReserved: team.reserved,
      teamFree: team.free, teamExcess: team.excess ? ', ' + tr('hud.overLimitPlain', { count: team.excess }) : '',
      summary: summary.join('; '), teamDetail: teamDetail.textContent,
    })
    box.setAttribute('aria-label', text)
    box.removeAttribute('title')
    $('buildsA11y').textContent = text
    syncBuildsBreakdown()
  }

  function refreshBuilds(g) {
    const box = $('builds')
    if (!box) return
    if (usesBuildingShares(g)) {
      const usage = buildingSlotUsage(g)
      if (!usage?.scope.active || !usage.total || !usage.seats.length) {
        box.hidden = true
        return
      }
      box.hidden = false
      const local = Number.isInteger(app.seat) ? app.seat : g.hero?.player ?? 1
      renderSlotHud(g, usage, local)
      return
    }
    slotHudKey = ''
    if (isGreatwood(g)) {
      const cap = buildingCap(g, 0)
      const used = builtBuilds(g, 0)
      const queued = plannedBuilds(g).length
      box.hidden = !!g.camp
      if (box.hidden) return
      box.classList.add('legacy')
      box.classList.remove('you-full', 'team-full')
      $('buildsYou').hidden = true
      $('buildsTeam').hidden = false
      $('buildStrips').hidden = true
      $('buildsBreakdown').hidden = true
      $('buildsAlert').hidden = true
      const count = used + '/' + cap + (queued ? ' · ' + tr('roster.queuedCount', { count: queued }) : '')
      $('charges').textContent = count
      box.title = tr('hud.teamTowersAvailable', { count, free: Math.max(0, cap - used - queued) })
      box.setAttribute('aria-label', box.title)
      $('buildsA11y').textContent = box.title
      return
    }
    if (isAct1(g)) {
      const active = act1Battlefield(g)
      box.hidden = !active
      if (!active) return
      box.classList.add('legacy')
      box.classList.remove('you-full', 'team-full')
      $('buildsYou').hidden = true
      $('buildsTeam').hidden = false
      $('buildStrips').hidden = true
      $('buildsBreakdown').hidden = true
      $('buildsAlert').hidden = true
      const usage = act1TeamUsage(g)
      const count = usage.used + '/' + usage.cap + (usage.queued ? ' · ' + tr('roster.queuedCount', { count: usage.queued }) : '')
      $('charges').textContent = count
      box.title = tr('hud.teamTowersAvailable', { count, free: usage.free }) + tr('hud.sharedPoolHint')
      box.setAttribute('aria-label', box.title)
      $('buildsA11y').textContent = box.title
      return
    }
    const h = g.hero
    const maxBuildings = buildingCap(g, h.player)
    const built = personalSlotsUsed(g, h)
    const count = built + '/' + maxBuildings
    const title = tr('hud.personalShareBudget', { count })
    box.hidden = !!g.camp
    if (box.hidden) return
    box.classList.add('legacy')
    box.classList.remove('you-full', 'team-full')
    $('buildsYou').hidden = false
    $('buildsTeam').hidden = true
    $('buildStrips').hidden = true
    $('buildsBreakdown').hidden = true
    $('buildsAlert').hidden = true
    $('youCharges').textContent = count
    box.title = title
    box.setAttribute('aria-label', title)
    $('buildsA11y').textContent = title
  }

  function refreshMenu() {
    if (!app.g) return
    const g = app.g, online = app.online
    refreshBuilds(g)
    $('paused').hidden = !g.paused
    $('menuButton').disabled = !online
    $('menuButton').title = foundTreasures(g).map(entry => {
      const id = Object.keys(rules.exploration?.treasures ?? {}).find(key => rules.exploration.treasures[key] === entry)
      return id ? content('exploration', id, 'name', entry.name) : entry.name
    }).join(' · ')
    $('runInfo').textContent = (g.run?.name ? g.run.name + ' · ' : '') +
      modeNames[g.mode] + (g.mode === 'journey' ? ' · ' + tr('common.frontier') + ' ' + g.frontier : '') + ' · ' +
      (areaName(g) ?? areas[g.area] ?? 'Mosswood Pass')
    $('restart').disabled = !online
    const retry = ended() && (g.mode === 'journey' || isGreatwood(g) || isThreeWatches(g))
    $('restart').firstChild.textContent = tr(retry ? 'menu.retryReveal' : 'menu.restart')
    const place = areaName(g) ?? areas[g.area] ?? 'Mosswood Pass'
    $('restart').querySelector('small').textContent = retry
      ? isGreatwood(g) || isThreeWatches(g)
        ? tr('hud.restoreWaveHint')
        : tr('hud.respawnKeepHint', { place })
      : tr('menu.restartHint')
    $('newRun').disabled = !online
    const pause = $('pauseGame')
    pause.disabled = !online || ended()
    pause.firstChild.textContent = tr(g.paused ? 'menu.resume' : 'menu.pause')
    pause.querySelector('small').textContent = tr(g.paused ? 'hud.resumeHint' : 'menu.pauseHint')
  }

  function renderBlueprintQuickbar(g) {
    const host = $('blueprintQuickbar')
    if (!host) return
    const hand = app.blueprint?.hand
    const indices = isThreeWatches(g)
      ? availableTowerIndices(g, g.hero?.player)
      : Array.from({ length: Math.min(towerLimit(g), rules.towers.length, 9) }, (_, i) => i)
    const key = JSON.stringify([localeVersion(), g.hero?.type, towerLimit(g), rules.towers, indices, hand?.kind, hand?.type])
    if (blueprintKey === key) return
    blueprintKey = key
    host.replaceChildren()
    for (let slot = 0; slot < Math.min(indices.length, 9); slot++) {
      const index = indices[slot]
      const tower = rules.towers[index]
      if (!tower) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.index = String(index)
      button.style.color = tower.color
      button.setAttribute('aria-pressed', String(hand?.kind === 'type' && hand.type === index))
      button.setAttribute('aria-label', towerDescription(index) + ' (' + (slot + 1) + ')')
      button.title = towerDescription(index) + tr('hud.keySuffix', { key: slot + 1 })
      button.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') +
        '</svg><kbd>' + (slot + 1) + '</kbd><small>' + tower.levels[0].cost + 'g</small>'
      button.onclick = () => {
        hideTip()
        app.blueprintActions?.equip(index)
      }
      button.onpointerenter = () => {
        if (!button.disabled) showTip({ kind: 'tower', index })
      }
      button.onpointerleave = () => hideTip()
      button.onfocus = () => showTip({ kind: 'tower', index })
      button.onblur = () => hideTip()
      host.append(button)
    }
  }

  function renderBlueprintMenu(g) {
    const menu = $('buildingsMenu')
    if (!menu) return
    const open = app.menu === 'buildings' && isBlueprintType(g.hero?.type) && g.hero.active
    menu.hidden = !open
    if (!open) { blueprintMenuKey = ''; return }
    const h = g.hero
    const limit = Math.min(towerLimit(g), rules.towers.length)
    const towerIndices = isThreeWatches(g)
      ? availableTowerIndices(g, h.player)
      : Array.from({ length: limit }, (_, i) => i)
    const usage = isAct1(g) ? act1TeamUsage(g) : null
    const shares = usesBuildingShares(g) ? buildingSlotUsage(g) : null
    const row = shares?.bySeat.get(h.player) ?? null
    const cap = buildingCap(g, h.player)
    const free = shares
      ? Math.min(row?.free ?? 0, shares.team.free)
      : usage ? usage.free : Math.max(0, cap - personalSlotsUsed(g, h))
    const economy = shares
      ? tr('hud.economyShares', {
        gold: g.gold, you: row?.used ?? 0, youCap: row?.cap ?? 0,
        team: shares.team.used, teamCap: shares.team.cap,
      })
      : tr('hud.economySlots', { gold: g.gold, free, cap: usage ? usage.cap : cap })
    $('buildingsEconomy').textContent = economy
    const objective = $('buildingsObjective')
    objective.hidden = limit > 0 && free > 0
    if (!limit) objective.textContent = tr('hud.investigateOutpost')
    else if (shares && row && row.used >= row.cap) objective.textContent = tr('hud.yourSlotsFullHint')
    else if (shares && shares.team.used >= shares.team.cap) objective.textContent = tr('hud.worldLimitHint')
    else if (free <= 0) objective.textContent = tr('hud.allSlotsUsedHint')
    const hand = app.blueprint?.hand
    const key = JSON.stringify([localeVersion(), limit, towerIndices, rules.towers, hand?.kind, hand?.type])
    if (blueprintMenuKey === key) return
    blueprintMenuKey = key
    const grid = $('buildingsGrid')
    grid.replaceChildren()
    if (!limit) {
      const empty = document.createElement('p')
      empty.className = 'empty'
      empty.textContent = tr('hud.noPlansUnlocked')
      grid.append(empty)
      return
    }
    for (let slot = 0; slot < towerIndices.length; slot++) {
      const index = towerIndices[slot]
      const tower = rules.towers[index]
      if (!tower) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.index = String(index)
      button.style.setProperty('--tower-color', tower.color)
      button.setAttribute('aria-pressed', String(hand?.kind === 'type' && hand.type === index))
      button.setAttribute('aria-label', towerDescription(index) + (slot < 9 ? ' (' + (slot + 1) + ')' : ''))
      button.title = towerDescription(index)
      const icon = document.createElement('span')
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="color:' + tower.color + '">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') + '</svg>'
      const name = document.createElement('span')
      name.textContent = content('tower', tower.id, 'name', tower.name)
      const meta = document.createElement('small')
      meta.textContent = tr('common.goldShort', { amount: tower.levels[0].cost })
      button.append(icon, name, meta)
      if (slot < 9) {
        const badge = document.createElement('kbd')
        badge.textContent = String(slot + 1)
        button.append(badge)
      }
      button.onclick = () => {
        hideTip()
        app.blueprintActions?.equip(index)
      }
      button.onpointerenter = () => showTip({ kind: 'tower', index })
      button.onpointerleave = () => hideTip()
      button.onfocus = () => showTip({ kind: 'tower', index })
      button.onblur = () => hideTip()
      grid.append(button)
    }
  }

  function blueprintHandText() {
    if (app.blueprint?.copyBox) return tr('hud.copyDragBox')
    if (app.blueprint?.planner === 'removeGhosts') return tr('input.removeGhostsTool')
    if (app.blueprint?.planner === 'upgrade') return tr('input.upgradeToolHint')
    if (app.blueprint?.planner === 'sell') return tr('input.deconstructToolHint')
    const hand = app.blueprint?.hand
    if (!hand) return tr('hud.blueprintWalkHint', {
      walk: ['up', 'left', 'down', 'right'].map(id => app.bindingLabel('blueprint', id)).join(''),
      pick: app.bindingLabel('blueprint', 'pick'), copy: app.bindingLabel('blueprint', 'copy'),
    })
    if (hand.kind === 'type') return tr('hud.blueprintPaintHint', {
      name: content('tower', rules.towers[hand.type]?.id, 'name', rules.towers[hand.type]?.name ?? tr('content.structure.tower.name')),
    })
    return tr('hud.blueprintLayoutHint', { count: hand.pattern?.cells?.length ?? 0 })
  }

  function updateWorkerPreview(preview = app.relocatePreview) {
    const host = $('workerStatus')
    if (!host) return
    const g = app.g
    if (!g || app.hero || g.hero?.type !== WORKER || !g.hero.active || ended() || app.tool !== 'relocate') {
      host.hidden = true
      workerPreviewKey = ''
      return
    }
    host.hidden = false
    const key = JSON.stringify([localeVersion(), preview?.error ?? '', preview?.towerId, preview?.from, preview?.to,
      preview?.routeChanged, preview?.routeLengthBefore, preview?.routeLengthAfter,
      preview?.lostBonus, preview?.gainedBonus, preview?.oldBonus, preview?.newBonus,
      preview?.oldTerrain, preview?.newTerrain, preview?.phase, preview?.combatMoveUsed,
      preview?.combatMoveAvailable])
    if (key === workerPreviewKey) return
    workerPreviewKey = key
    host.classList.toggle('error', !!preview?.error)
    if (!preview) {
      host.textContent = tr('hud.relocateStatus', {
        moves: g.phase === 'play'
          ? tr(g.combatMoveUsed ? 'hud.noCombatMoves' : 'hud.oneCombatMove')
          : tr('hud.planningMoves'),
      })
      return
    }
    if (preview.error) {
      host.textContent = reasonText(preview.error, preview.error)
      return
    }
    const tower = g.towers.find(t => t.id === preview.towerId)
    const parts = [
      tr('hud.relocateTowerStatus', {
        name: content('tower', rules.towers[tower?.type]?.id, 'name', rules.towers[tower?.type]?.name ?? tr('content.structure.tower.name')),
        from: preview.from, to: preview.to,
      }),
      tr(preview.routeChanged ? 'hud.routeChanged' : 'hud.routeSame', {
        before: preview.routeLengthBefore, after: preview.routeLengthAfter,
      }),
    ]
    if (preview.lostBonus > 0) {
      parts.push(tr('hud.terrainLost', {
        old: preview.oldTerrain ?? tr('hud.terrainBonus'),
        oldBonus: preview.oldBonus,
        next: preview.newTerrain ?? tr('common.none'),
        lost: preview.lostBonus,
      }))
    } else if (preview.gainedBonus > 0) {
      parts.push(tr('hud.terrainGained', { bonus: preview.gainedBonus }))
    } else if (preview.newBonus || preview.oldBonus) {
      parts.push(tr('hud.terrainRange', { bonus: preview.newBonus }))
    } else parts.push(tr('hud.noTerrainBonus'))
    parts.push(preview.phase === 'play'
      ? tr(preview.combatMoveUsed ? 'hud.combatMoveUsed' : 'hud.combatMoveOne')
      : tr('hud.planningMoveAvailable'))
    host.textContent = parts.join(' · ')
  }

  function updateBlueprintPreview(preview = app.blueprint?.preview) {
    const host = $('blueprintStatus')
    if (!host) return
    const g = app.g
    if (!g || !isBlueprintType(g.hero?.type) || !g.hero.active || ended()) {
      host.hidden = true
      blueprintPreviewKey = ''
      return
    }
    const key = JSON.stringify([localeVersion(), preview?.error ?? '', preview?.warning ?? '', preview?.kind ?? '',
      preview?.cells?.map(c => [c.i, c.type, c.state, c.towerId]) ?? [],
      preview?.cost ?? 0, preview?.slots ?? 0, preview?.distant, preview?.robots ?? null,
      preview?.count ?? 0, preview?.sale ?? 0, preview?.loss ?? 0, preview?.shortfall ?? 0,
      preview?.needsConfirm ?? false, preview?.affordable ?? true, g.gold,
      app.blueprint?.hand, app.blueprint?.planner, app.blueprint?.plannerConfirm != null,
      blueprintHandText()])
    if (key === blueprintPreviewKey) return
    blueprintPreviewKey = key
    host.hidden = false
    const confirm = app.blueprint?.plannerConfirm
    const confirmBox = $('plannerConfirm')
    if (confirmBox) {
      confirmBox.hidden = !confirm
      if (confirm) {
        $('plannerConfirmText').textContent = tr(confirm.count === 1 ? 'hud.confirmSellOne' : 'hud.confirmSellMany', {
          count: confirm.count, sale: confirm.sale, loss: confirm.loss,
          combat: g.phase === 'play' ? tr('hud.combatConfirmation') : '',
        })
      }
    }
    if (preview?.kind === 'planner') {
      host.classList.toggle('error', !!preview.error ||
        (preview.planner === 'upgrade' && preview.count > 0 && !preview.affordable))
      if (preview.error) {
        host.textContent = reasonText(preview.error, preview.error)
        return
      }
      if (!preview.count) {
        host.textContent = blueprintHandText()
        return
      }
      if (preview.planner === 'removeGhosts') {
        host.textContent = tr(preview.count === 1 ? 'hud.removeGhostOne' : 'hud.removeGhostMany', { count: preview.count })
        return
      }
      if (preview.planner === 'upgrade') {
        const parts = [tr(preview.count === 1 ? 'hud.upgradeOne' : 'hud.upgradeMany', { count: preview.count }),
          tr('hud.costNow', { cost: preview.cost, gold: g.gold })]
        if (!preview.affordable) parts.push(tr('error.needMoreGold', { amount: preview.shortfall }))
        host.textContent = parts.join(' · ')
        return
      }
      const parts = [tr(preview.count === 1 ? 'hud.sellOne' : 'hud.sellMany', { count: preview.count }),
        tr('hud.refund', { amount: preview.sale }), tr('hud.lost', { amount: preview.loss })]
      if (preview.needsConfirm) parts.push(tr('hud.confirmRequired'))
      host.textContent = parts.join(' · ')
      return
    }
    if (confirmBox) confirmBox.hidden = true
    host.classList.toggle('error', !!preview?.error)
    if (preview?.error) {
      host.textContent = reasonText(preview.error, preview.error)
      return
    }
    if (!preview?.cells?.length) {
      host.textContent = blueprintHandText()
      return
    }
    const count = state => preview.cells.filter(cell => cell.state === state).length
    const parts = [tr('hud.cellNew', { count: count('new') })]
    if (count('same')) parts.push(tr('hud.cellSame', { count: count('same') }))
    if (count('waiting')) parts.push(tr('hud.cellWaitingGold', { count: count('waiting') }))
    if (count('robot')) parts.push(tr('hud.cellWaitingRobot', { count: count('robot') }))
    if (count('blocked')) parts.push(tr('hud.cellBlocked', { count: count('blocked') }))
    if (preview.distant) parts.push(tr('hud.walkTo', { distance: preview.distant }))
    if (preview.warning) parts.push(reasonText(preview.warning, preview.warning))
    parts.push(tr('hud.goldNow', { cost: preview.cost, gold: g.gold }))
    parts.push(tr('hud.slots', { count: preview.slots }))
    host.textContent = parts.join(' · ')
  }

  function renderBasicStats(h, g) {
    const host = $('combatStats')
    if (!host) return
    const pages = basicStatPages(g, h)
    if (!pages.length) return
    const index = normalizeBasicStatPage(app.basicStatsPage, pages.length)
    app.basicStatsPage = index
    const page = pages[index]
    const key = JSON.stringify([localeVersion(), index, page.stats])
    if (host.dataset.basicKey !== key) {
      host.dataset.basicKey = key
      host.replaceChildren(...page.stats.map(stat => statChip(stat, { focusable: false })))
    }
    const keyLabel = app.bindingLabel?.('hero', 'stats') ?? 'C'
    host.setAttribute('aria-label', tr('hud.combatStatsAria', { page: page.label, key: keyLabel }))
    host.title = tr('hud.combatStatsTitle', { page: page.label, key: keyLabel })
  }

  function refreshShortcutLabels() {
    const label = (role, id, fallback) => app.bindingLabel?.(role, id) ?? fallback
    const setKey = (id, role, bindingId, fallback, text) => {
      const button = $(id)
      if (!button) return
      const key = label(role, bindingId, fallback)
      const badge = button.querySelector('kbd')
      if (badge) badge.textContent = key
      if (text) {
        const display = text + ' (' + key + ')'
        button.setAttribute('aria-label', display)
        button.title = display
      }
    }
    const worker = label('builder', 'worker', 'F1')
    const workerButton = $('workerButton')
    if (workerButton) {
      const badge = workerButton.querySelector('kbd')
      if (badge) badge.textContent = worker
      const labelText = tr(app.g?.hero?.type === BLUEPRINT ? 'commands.focusBlueprint' : 'commands.selectBuilder')
      workerButton.setAttribute('aria-label', labelText + ' (' + worker + ')')
      workerButton.title = labelText + ' (' + worker + ') · ' + tr('hud.clickCenter')
    }
    setKey('idleWorker', 'builder', 'idleGrid', 'F', tr('commands.idleAria', { key: 'F' }))
    setKey('cmdStop', 'builder', 'stop', 'S', tr('commands.stopAria', { key: 'S' }))
    setKey('cmdRepair', 'builder', 'repair', 'A', tr('commands.repairAria', { key: 'A' }))
    setKey('cmdRush', 'builder', 'rush', 'T', tr('commands.rushAria', { key: 'T' }))
    setKey('queueModifier', 'builder', 'queueToggle', 'D', tr('commands.queueAria', { key: 'D' }))
    const ping = $('ping')
    if (ping) {
      const key = label('common', 'ping', 'G')
      const badge = ping.querySelector('kbd')
      if (badge) badge.textContent = key
      ping.setAttribute('aria-keyshortcuts', key + ' Alt+F')
    }
    const center = $('viewCenter')
    if (center) {
      const key = label('hero', 'center', 'F1')
      const text = tr('hud.viewCenter', { key })
      center.title = text
      center.setAttribute('aria-label', text)
      center.setAttribute('aria-keyshortcuts', key + ' Space')
    }
    const players = $('players')
    if (players) players.title = tr('hud.playersTitle')
    const blueprintLabel = (id, fallback) => label('blueprint', id, fallback)
    const setBlueprintKey = (id, bindingId, fallback, text, prefix = '') => {
      const button = $(id)
      if (!button) return
      const key = blueprintLabel(bindingId, fallback)
      const badge = button.querySelector('kbd')
      if (badge) badge.textContent = prefix + key
      const title = text + ' (' + prefix + key + ')'
      button.title = title
      button.setAttribute('aria-label', title)
    }
    setBlueprintKey('blueprintBuildings', 'menu', 'E', tr('commands.buildingsTitle', { key: 'E' }))
    setBlueprintKey('blueprintClear', 'pick', 'Q', tr('commands.clearTitle', { key: 'Q' }))
    setBlueprintKey('blueprintCopy', 'copy', 'C', tr('commands.copyTitle', { key: 'C' }), 'Ctrl+')
    setBlueprintKey('blueprintPaste', 'paste', 'V', tr('commands.pasteTitle', { key: 'V' }), 'Ctrl+')
    setBlueprintKey('blueprintRotate', 'rotate', 'R', tr('commands.rotateTitle', { key: 'R' }))
    setBlueprintKey('blueprintFlipH', 'flipH', 'H', tr('commands.flipHTitle', { key: 'H' }))
    setBlueprintKey('blueprintFlipV', 'flipV', 'V', tr('commands.flipVTitle', { key: 'V' }))
    setBlueprintKey('blueprintUndo', 'undo', 'Z', tr('commands.undoTitle', { key: 'Z' }), 'Ctrl+')
    setBlueprintKey('blueprintRemoveGhosts', 'removeGhosts', 'D', tr('commands.removeGhostsTitle', { key: 'D' }), 'Ctrl+')
    setBlueprintKey('blueprintUpgradePlanner', 'upgradePlanner', 'U', tr('commands.upgradeToolTitle', { key: 'U' }), 'Alt+')
    setBlueprintKey('blueprintDeconstruct', 'sellPlanner', 'D', tr('commands.deconstructTitle', { key: 'D' }), 'Alt+')
    const redo = $('blueprintRedo')
    if (redo) redo.title = tr('commands.redoTitle', { key: 'Ctrl+Shift+' + blueprintLabel('undo', 'Z') })
  }

  function update() {
    if (!app.g) return
    refreshShortcutLabels()
    const g = app.g, hero = app.hero, online = app.online
    objectiveHud.update()
    updateRookBar(g)
    const ranger = g.hero.type === 'ranger'
    if (ranger || ended()) app.enemyId = null
    if (app.enemyId != null && !g.units.some((u) => u.id === app.enemyId && u.hp > 0)) {
      app.enemyId = null
      if (app.selection.kind === SELECTION.INSPECT) app.selection = noneSelection()
    }
    const enemyUnit = app.enemyId != null ? g.units.find((u) => u.id === app.enemyId) : null
    const enemy = enemyUnit ? enemyInfo(g, enemyUnit) : null
    $('enemyInfo').hidden = !enemy
    if (enemy) renderEnemyInfo($('enemyInfo'), enemy)
    else delete $('enemyInfo').dataset.enemyKey
    if (ranger) hideTip()
    refreshInventory(g, online)
    const playing = g.phase === 'play'
    drafting()
    refreshMenu()
    $('area').textContent = areaName(g) ?? areas[g.area] ?? tr('deploy.area.forest')
    $('route').hidden = g.mode !== 'journey' || ranger
    $('gold').textContent = ranger ? teamPurse(g, hero.team ?? 0) : g.gold
    if (isThreeWatches(g)) {
      const key = JSON.stringify([localeVersion(), app.seat, g.threeWatches?.trades?.[String(app.seat)], g.threeWatches?.lockedTrades?.[String(app.seat)], rules.towers])
      if (key !== towerBarKey) towerButtons()
    }
    updateBattle(g)
    if (ended()) app.tool = null
    if (ended() && app.selection.kind === SELECTION.TOWERS) app.selection = noneSelection()
    if (!ranger && hero && app.selection.kind === SELECTION.WORKER) app.selection = noneSelection()
    const selection = app.selection
    const placed = !ranger && selection.kind === SELECTION.TOWERS ? selection.towers : []
    const inspectedTower = !ranger && selection.kind === SELECTION.TOWER_INSPECT
      ? g.towers?.find(t => t.id === selection.inspectId) ?? null : null
    const placedTypes = [...new Set(placed.map(t => t.type))]
    const activeType = placedTypes.includes(app.subgroupType) ? app.subgroupType : placedTypes[0] ?? null
    const displayed = placedTypes.length > 1 && activeType != null
      ? placed.filter(t => t.type === activeType)
      : placed
    const firstPlaced = placed[0]
    const builder = !ranger && !hero && isBuilderType(g.hero?.type) && g.hero.active
    const blueprint = builder && isBlueprintType(g.hero?.type)
    const worker = builder && g.hero?.type === WORKER
    const workerSelected = worker && selection.kind === SELECTION.WORKER
    const act1 = isAct1(g)
    const noBuild = act1 && !act1Battlefield(g)
    const oldSelected = act1 && placed.length ? placed.filter(t => act1OldTower(g, t)) : []
    const old = oldSelected.length > 0
    const mixedOld = old && oldSelected.length < placed.length
    $('workerBar').hidden = !builder
    $('workerLabel').textContent = builder ? characterTitle(g.hero?.type) : tr('commands.builder')
    const workerButton = $('workerButton')
    if (workerButton) workerButton.hidden = false
    const idleButton = $('idleWorker')
    if (idleButton) idleButton.hidden = blueprint
    const idle = worker && !(g.hero.orders?.length || g.hero.destination || g.hero.target != null || g.hero.moving)
    if (idleButton) idleButton.disabled = !idle
    $('workerCommands').hidden = !workerSelected
    $('blueprintCommands').hidden = !blueprint
    $('blueprintQuickbar').hidden = !blueprint
    if (!blueprint && ($('blueprintStatus'))) $('blueprintStatus').hidden = true
    if (!blueprint && ($('plannerConfirm'))) $('plannerConfirm').hidden = true
    if (blueprint) {
      renderBlueprintQuickbar(g)
      const robots = $('blueprintRobots')
      if (robots) {
        const usage = engineerRobotUsage(g, g.hero?.player ?? app.seat)
        robots.textContent = tr('commands.robots', { busy: usage.busy, total: usage.total })
        robots.title = tr('hud.robotsTitle', { free: usage.free, total: usage.total })
      }
    }
    renderBlueprintMenu(g)
    updateBlueprintPreview()
    updateWorkerPreview()
    $('cmdRepair').disabled = noBuild || !g.allies?.some(u => u.structure)
    $('tools').hidden = !hero && !ranger
    $('tools').classList.toggle('ranger', ranger)
    $('towers').hidden = !workerSelected
    $('selection').hidden = ranger || !(placed.length || inspectedTower)
    $('selection').classList.toggle('readonly', !!inspectedTower && blueprint)
    $('actions').hidden = ranger || !placed.length || noBuild || (old && !mixedOld) || blueprint
    $('viewControls').hidden = ranger
    const viewCenter = $('viewCenter')
    if (viewCenter) viewCenter.hidden = !hero
    $('objectives').hidden = !ranger
    $('fullscreen').hidden = false
    const ping = $('ping')
    if (!ranger) {
      ping.disabled = !online || ended()
      ping.setAttribute('aria-pressed', app.tool === 'ping')
      const pingKey = app.bindingLabel?.('common', 'ping') ?? 'G'
      ping.title = tr('hud.pingTitle', { key: pingKey })
    }
    ping.style.setProperty('--ping-color', pingColor(app.seat))
    if (placed.length) {
      const fixed = placed.some(t => t.fixed)
      const locked = old || noBuild
      const { cost, sale } = locked && !mixedOld ? { cost: 0, sale: 0 } : towerTotals(g, placed)
      $('upgrade').disabled = locked || fixed || !cost || !online || g.gold < cost
      const capped = placed.every(t => !rules.towers[t.type].levels[t.level + 1])
      const price = locked ? '' : cost ? tr('common.goldShort', { amount: cost }) : capped ? tr('tower.max') : tr('tower.locked')
      $('price').textContent = price
      $('upgrade').setAttribute('aria-label', tr(blueprint ? 'commands.upgradeTool' : 'commands.upgradeAria', { key: 'Q' }) + ' · ' + price)
      $('sell').setAttribute('aria-label', blueprint ? tr('commands.sellLabel') : tr('commands.sellAria', { key: 'R' }))
      $('sell').disabled = locked || fixed || !online
      $('refund').textContent = locked ? '' : '+' + tr('common.goldShort', { amount: sale })
      renderTowerInfo($('towerInfo'), towerInfo(g, displayed.length ? displayed : placed), towerIcons)
      const cycleHint = placedTypes.length > 1 && activeType != null
        ? tr('hud.cycleHint', {
          name: content('tower', rules.towers[activeType]?.id, 'name', rules.towers[activeType]?.name ?? tr('content.structure.tower.name')),
        })
        : ''
      $('upgradeHint').textContent = mixedOld
        ? tr('hud.mixedOldHint')
        : old ? ''
        : noBuild ? tr('hud.noBuildLand')
        : fixed ? tr('choices.fixedDevice')
        : g.gold < cost ? tr('error.needMoreGold', { amount: cost - g.gold })
        : cycleHint
      $('sell').title = fixed ? tr('choices.fixedDevice')
        : old ? tr('error.earlierGuard')
        : tr('hud.sellTowersTitle', { count: placed.length, amount: sale })
    } else if (inspectedTower) {
      renderTowerInfo($('towerInfo'), towerInfo(g, [inspectedTower]), towerIcons)
      $('upgradeHint').textContent = inspectedTower.fixed
        ? tr('hud.readonlyFixed')
        : tr('hud.readonlyManage')
    }
    const relocateButton = $('relocateTower')
    if (relocateButton) {
      const single = worker && placed.length === 1 ? placed[0] : null
      const oldTower = single && act1 && act1OldTower(g, single)
      const eligible = single && !single.fixed && !(single.building > 0) &&
        !oldTower && Number.isInteger(single.owner)
      relocateButton.hidden = !eligible
      if (eligible) {
        const moving = g.towerMove?.id === single.id
        const pendingOther = !!g.towerMove && !moving
        const unavailable = moving || pendingOther || (g.phase === 'play' && g.combatMoveUsed)
        relocateButton.disabled = !online || ended() || unavailable
        const availability = moving ? tr('hud.moving')
          : pendingOther ? tr('hud.moveInProgress')
          : g.phase === 'play'
            ? tr(g.combatMoveUsed ? 'hud.noCombatMoves' : 'hud.combatMoveOne')
            : tr('hud.planningOneMove')
        relocateButton.textContent = tr(app.tool === 'relocate' && app.relocateTowerId === single.id
          ? 'hud.cancelRelocate' : 'commands.relocate') + ' · ' + availability
        relocateButton.title = moving ? tr('hud.towerMoving')
          : pendingOther ? tr('hud.anotherMove')
          : unavailable ? tr('error.noCombatMoves')
          : tr('hud.moveTowerLegal')
      }
    }
    const rushButton = $('rushTower')
    if (rushButton) {
      const single = worker && placed.length === 1 ? placed[0] : null
      const rushable = single && !single.fixed && (single.building > 0) &&
        !(isAct1(g) && act1OldTower(g, single)) && !g.towerMove
      rushButton.hidden = !rushable
      if (rushable) {
        const helper = g.party?.some(p => p.active && !p.respawn && p.rush === single.id)
        rushButton.disabled = !online || ended() || !!helper
        rushButton.textContent = tr(helper ? 'hud.rushingLeft' : 'hud.rushConstructionLeft', { seconds: (single.building / 20).toFixed(1) })
        rushButton.title = tr(helper ? 'hud.builderAlreadyRushing' : 'hud.sendBuilderHelp')
      }
    }
    const focusTowers = placed
    const focusButton = $('focusTarget')
    if (focusButton) {
      focusButton.disabled = !worker || !online || ended() || !focusTowers.length
      focusButton.setAttribute('aria-pressed', String(app.tool === 'focus'))
      focusButton.title = tr('commands.focusFireTitle', { key: 'W' })
    }
    const clearFocusButton = $('clearFocus')
    const focusedSelection = focusTowers.filter(t => t.focusId != null)
    if (clearFocusButton) {
      clearFocusButton.disabled = !worker || !online || ended() || !focusedSelection.length
      clearFocusButton.title = tr('commands.clearFocusTitle', { key: 'E' })
    }
    const focusStatus = $('focusStatus')
    if (focusStatus) {
      const counts = new Map()
      for (const tower of focusTowers) {
        if (tower.focusId == null) continue
        counts.set(tower.focusId, (counts.get(tower.focusId) ?? 0) + 1)
      }
      if (counts.size) {
        const [targetId, count] = counts.entries().next().value
        const unit = g.units.find(u => u.id === targetId && u.hp > 0)
        const name = unit
          ? (unit.structure ? tr(unit.structure === 'Tower' ? 'content.structure.tower.name' : 'content.structure.nexus.name')
            : content('enemy', unit.type, 'name', tr('enemy.enemyFallback')))
          : tr('hud.target')
        focusStatus.textContent = tr('hud.focusStatus', {
          name, count, total: focusTowers.length,
          others: counts.size > 1 ? tr('hud.otherTargets', { count: counts.size - 1 }) : '',
        })
        focusStatus.hidden = false
      } else {
        focusStatus.textContent = ''
        focusStatus.hidden = true
      }
    }
    for (const [buttonIndex, button] of Array.from($('towers').children).entries()) {
      const index = Number(button.dataset?.index ?? buttonIndex)
      const unavailable = noBuild || !towerAllowed(g, index, g.hero?.player) || !rules.towers[index]
      button.classList.toggle('unavailable', unavailable)
      button.disabled = unavailable || ended()
      button.setAttribute('aria-label', unavailable ? tr('hud.planUnavailable') : button.dataset.description)
      button.setAttribute('aria-pressed', app.tool === 'build' && app.type === index)
    }
    for (const [id, active] of [
      ['cmdStop', false],
      ['cmdRepair', app.tool === 'repair'], ['cmdRush', app.tool === 'rush' || !!app.rushArmed],
      ['queueModifier', !!app.queueModifier],
      ['blueprintBuildings', app.menu === 'buildings'],
    ]) {
      const button = $(id)
      if (!button) continue
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    }
    if (blueprint) {
      const { hand, walk, copyBox, history, undo, redo, planner } = app.blueprint
      const layout = hand?.kind === 'layout' && !walk && !copyBox
      $('blueprintClear').hidden = !(hand || walk || copyBox)
      $('blueprintCopy').hidden = copyBox || walk
      $('blueprintPaste').hidden = !history.length || copyBox || walk
      $('blueprintRotate').hidden = !layout
      $('blueprintFlipH').hidden = !layout
      $('blueprintFlipV').hidden = !layout
      $('blueprintUndo').hidden = !undo
      $('blueprintRedo').hidden = !redo
      const removeGhosts = $('blueprintRemoveGhosts')
      if (removeGhosts) removeGhosts.setAttribute('aria-pressed', String(planner === 'removeGhosts'))
      const upgradeTool = $('blueprintUpgradePlanner')
      if (upgradeTool) upgradeTool.setAttribute('aria-pressed', String(planner === 'upgrade'))
      const deconstruct = $('blueprintDeconstruct')
      if (deconstruct) deconstruct.setAttribute('aria-pressed', String(planner === 'sell'))
    }
    const h = g.hero
    const name = heroDisplayName(h.type, heroStats(h).name)
    const maxHp = heroStats(h).hp
    const hp = h.active ? Math.max(0, Math.min(maxHp, h.hp ?? 0)) : 0
    const hpPercent = maxHp ? Math.round((hp / maxHp) * 100) : 0
    $('vitals').hidden = !h.active
    $('hpText').textContent = tr('common.hp', { hp, max: maxHp })
    $('hpFill').style.width = hpPercent + '%'
    $('hpFill').classList.toggle('low', hpPercent <= 30)
    $('healthBar').setAttribute('aria-valuenow', hpPercent)
    $('healthBar').setAttribute('aria-valuetext', tr('enemy.hpOf', { hp, max: maxHp }))
    const respawnHud = $('respawnHud')
    const down = h.active && h.respawn
    respawnHud.hidden = !down
    if (down) {
      const pending = h.respawn < 0
      const hero = heroStats(h)
      respawnHud.style.setProperty('--respawn-accent', hero.color)
      $('respawnHudLabel').textContent = pending ? tr('hud.deadChooseCharacter') : tr('deploy.respawningAs') + ' ' + name
      $('respawnHudCount').textContent = pending ? 'H' : tr('common.seconds', { count: Math.ceil(h.respawn / 20) })
      const track = $('respawnHudTrack')
      track.hidden = pending
      if (!pending) {
        const total = isGreatwood(g) ? deathProgressTotal(g, h) : ranger ? respawnTicks : rules.wave.respawn
        const percent = Math.round(Math.min(1, h.respawn / Math.max(1, total)) * 100)
        track.setAttribute('aria-valuenow', percent)
        track.setAttribute('aria-valuetext', tr('hud.respawnAria', { seconds: Math.ceil(h.respawn / 20), name }))
        $('respawnHudFill').style.width = percent + '%'
      }
      renderSpawnSites(respawnHud, 'respawnSites', app, send)
    }
    const isHero = Number.isInteger(h.type) && h.type >= 0
    const level = levelOf(h)
    const team = ranger ? (h.team ? tr('common.red') : tr('common.teal')) : ''
    const stance = ranger && h.hp > 0 && !h.respawn
      ? [h.crouch && tr('hud.crouched'), h.slow && tr('stats.slow')].filter(Boolean).join(' · ') : ''
    $('level').textContent = ranger ? tr('hud.teamRifleman', { team })
      : isHero ? tr('common.lvCompact', { level })
      : tr('character.builder')
    $('points').textContent = ranger ? stance
      : isHero && (h.points ?? 0) > 0
        ? tr(h.points === 1 ? 'hud.skillPointOne' : 'hud.skillPointMany', { count: h.points }) : ''
    const kind = h.active ? characterKind(h.type) : null
    const roleGlyph = $('roleGlyph')
    if (roleGlyph) {
      const glyphKind = kind === 'crew' ? 'crew' : ''
      if (roleGlyph.dataset.kind !== glyphKind) {
        roleGlyph.dataset.kind = glyphKind
        roleGlyph.className = 'role-glyph' + (kind === 'crew' ? ' crew' : '')
        roleGlyph.innerHTML = roleGlyphMarkup(kind)
      }
      roleGlyph.hidden = !glyphKind
      const roleName = characterTitle(h.type) || name
      const tip = kind === 'crew' ? tr('hud.crewTip', { name: roleName }) : ''
      roleGlyph.title = tip
      roleGlyph.setAttribute('aria-label', tip)
    }
    $('level').title = kind === 'warden' ? tr('hud.sharedWarden', { name: characterTitle(h.type) }) : ''
    $('xpTrack').hidden = !isHero
    $('xpLabel').hidden = !isHero
    const showCombat = isHero && !!rules.loadouts.heroes[h.type]
    $('combatStats').hidden = !showCombat
    if (showCombat) {
      const stats = heroStats(h)
      const damage = heroAttackDamage(h)
      const armor = heroArmor(h)
      renderBasicStats(h, g)
      const advanced = $('heroAdvancedStats')
      if (advanced) {
        advanced.hidden = !app.statsHeld
        if (!advanced.hidden) {
          const detail = [
            { icon: 'hp', label: tr('stats.health'), value: Math.max(0, Math.ceil(h.hp ?? 0)), unit: '/' + stats.hp },
            { icon: 'attack', label: tr('stats.damage'), value: damage },
            { icon: 'delay', label: tr('stats.attackInterval'), value: (attackTiming(h, g).delay / 20).toFixed(2), unit: 's' },
            { icon: 'haste', label: tr('stats.moveSpeed'), value: (heroSpeed(h) * 20).toFixed(1), unit: ' t/s' },
            { icon: 'armor', label: tr('stats.armor'), value: armor, unit: '%' },
            { icon: 'range', label: tr('stats.range'), value: stats.range, unit: 't' },
          ]
          if (stats.magic > 0) detail.push({ icon: 'magic', label: tr('stats.magicDamage'), value: stats.magic })
          renderStats(advanced, detail, { inline: true, compact: true, focusable: false })
        }
      }
    }
    if (!showCombat) {
      const advanced = $('heroAdvancedStats')
      if (advanced) advanced.hidden = true
    }
    if (isHero) {
      const need = xpForLevel(level)
      const xp = h.xp ?? 0
      const percent = Math.min(100, Math.round((xp / need) * 100))
      const scale = xpScale(g, h)
      const scaleText = scale < 1 ? tr('hud.xpGainSuffix', { percent: Math.round(scale * 100) }) : ''
      $('xpFill').style.width = percent + '%'
      $('xpText').textContent = tr('common.xp', { xp: Math.floor(xp), need }) + scaleText
      $('xpTrack').setAttribute('aria-valuenow', percent)
      $('xpTrack').setAttribute('aria-valuetext', tr('hud.xpOf', { xp: Math.floor(xp), need }))
      $('xpTrack').title = scale < 1
        ? tr('hud.xpScaleTitle', { level: expectedLevel(g), percent: Math.round(scale * 100) })
        : tr('hud.xpSourceTitle')
    }
    const effects = []
    if (isHero && h.active && !h.respawn) {
      const secs = ticks => Math.ceil(ticks / 20) + 's'
      if ((h.shield ?? 0) > 0) effects.push({
        icon: 'shield', label: tr('stats.shield'), value: Math.round(h.shield), note: h.shieldTicks ? secs(h.shieldTicks) : '',
      })
      if ((h.boost ?? 0) > 0 && (h.boostTicks ?? 0) > 0) effects.push({
        icon: 'boost', label: tr('stats.attackBoost'), value: '+' + h.boost, note: secs(h.boostTicks),
      })
      if ((h.haste ?? 0) > 0 && (h.hasteTicks ?? 0) > 0) effects.push({
        icon: 'haste', label: tr('stats.moveSpeed'), value: '+' + h.haste, unit: '%', note: secs(h.hasteTicks),
      })
    }
    $('buffs').hidden = !effects.length
    if (effects.length) renderStats($('buffs'), effects, { inline: true, compact: true, focusable: false })
    if (ranger) updateRangerSkills(g, h)
    else if (hero) for (const [slot, fallbackKey] of [...'QWER'].entries()) {
      const key = app.bindingLabel?.('hero', 'cast' + slot) ?? fallbackKey
      const button = $('cast' + slot)
      button.parentElement.hidden = false
      button.removeAttribute('title')
      const keyBadge = button.querySelector('kbd')
      if (keyBadge && keyBadge.textContent !== key) keyBadge.textContent = key
      const base = skillDef(h, slot)
      const rank = skillRank(h, slot)
      const maxRank = base.maxRank ?? 4
      const unlock = base.unlockLevel ?? 1
      const locked = level < unlock
      const learned = rank > 0
      const icon = skillIconKey(base, slot)
      if (button.dataset.icon !== icon) {
        button.querySelector('svg').innerHTML = skillIcons[icon] ?? skillIcons.burst
        button.dataset.icon = icon
      }
      const cool = Math.max(0, h.cool[slot] ?? 0)
      const cooling = cool > 0
      const sweep = cooling ? (1 - Math.min(1, cool / Math.max(1, skill(h, slot).delay))) * 360 : 360
      button.setAttribute('aria-label', skillLabel(h, slot, key) + ' (' + key + ')')
      button.disabled = !playing || cooling || !!h.respawn || locked || !learned
      button.style.setProperty('--cool-sweep', sweep.toFixed(1) + 'deg')
      button.classList.toggle('cooling', cooling)
      button.querySelector('.rank').textContent = locked ? tr('common.lvCompact', { level: unlock }) : rank + '/' + maxRank
      button.querySelector('.charge').textContent = cooling ? Math.ceil(cool / 20) : ''
      button.classList.toggle('locked', locked)
      button.classList.toggle('unlearned', !locked && !learned)
      if (app.tool === slot && button.disabled) app.tool = 'move'
      button.setAttribute('aria-pressed', app.tool === slot)
      const learn = $('learn' + slot)
      const canLearn = online && !ended() &&
        (h.points ?? 0) > 0 && !locked && rank < maxRank &&
        level >= skillRankLevel(base, rank + 1)
      learn.hidden = !canLearn
      learn.disabled = !canLearn
      const baseName = content('skill', heroStats(h).skills?.[slot], 'name', base.name)
      learn.title = tr(rank ? 'hud.upgradeSkill' : 'hud.learnSkill', { name: baseName, key })
      learn.setAttribute('aria-label', tr(rank ? 'hud.upgradeSkillAria' : 'hud.learnSkillAria', { name: baseName, key }))
    }
    $('tools').setAttribute('aria-label', ranger ? tr('hud.riflemanSkills') : tr('hud.characterCommands', { name }))
    const roleButton = $('role')
    roleButton.disabled = !online || ended() || (!!g.camp && g.camp.winner != null)
    const roleText = !h.active ? tr('draft.deploy')
      : h.respawn < 0 ? tr('deploy.status.chooseCharacter')
      : h.respawn ? tr('hud.returningSeconds', { seconds: Math.ceil(h.respawn / 20) })
      : tr('hud.changeRole')
    const roleLabel = $('roleLabel')
    if (roleLabel) roleLabel.textContent = roleText
    else roleButton.textContent = roleText
    roleButton.setAttribute('aria-label', roleText)
    roleButton.title = tr('hud.openDeployment')
    if (tip && !$('tooltip').hidden) paintTip()
  }

  function refreshKeyLabels() {
    towerButtons()
    if (app.g) update()
  }

  function refreshLanguage() {
    inventoryKey = ''
    inventoryHeroKey = ''
    slotHudKey = ''
    blueprintKey = ''
    blueprintMenuKey = ''
    blueprintPreviewKey = ''
    workerPreviewKey = ''
    refreshCatalog()
    if (app.g) update()
  }

  return {
    setupSkillSlots, refreshCatalog, refreshKeyLabels, refreshMenu, refreshLanguage,
    manageTowers, select, deselect, selectItem, useItem: useSelectedItem, update,
    updateBlueprintPreview, updateWorkerPreview,
  }
}
