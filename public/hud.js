import {
  rules, waves, currentWave, waveSize, waveSummary, heroStats, heroAttackDamage, heroArmor,
  skill, skillDef, skillRank, skillRankLevel, levelOf, xpForLevel, xpScale, expectedLevel, laneGoldScale,
  heroSpeed, attackTiming,
  itemKind, itemTint, INVENTORY_SIZE,
} from './config.js'
import { lightHud } from './light-ui.js'
import { areaName, pending, towerLimit } from './expedition.js'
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
import { createObjectiveHud } from './objective-hud.js'
import { RIFLE_SKILLS } from './rifle-skills.js'
import { SELECTION, noneSelection } from './selection.js'
import { BLUEPRINT, WORKER, builderName, isBlueprintType, isBuilderType } from './builders.js'

const $ = (id) => document.getElementById(id)
const modalOpen = () => !!document.querySelector('dialog[open]')

export const actionKeys = 'qwer'

// Builds and updates all in-game HUD controls from the latest snapshot.
export function createHud(app, { send, toast, help, draft, drafting, openDraft, togglePing, itemDrag, rangerSkill }) {
  const ended = () => app.g.phase === 'lost'
  const touchUi = () => matchMedia('(hover: none), (pointer: coarse)').matches
  const objectiveHud = createObjectiveHud(app)
  $('ping').onclick = () => togglePing?.()
  $('blueprintClear').onclick = () => app.blueprintActions?.clear()
  $('blueprintBuildings').onclick = () => app.blueprintActions?.toggleMenu()
  $('blueprintWalk').onclick = () => app.blueprintActions?.walk()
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
  let tip = null, tipPinned = false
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
      if (touchUi()) return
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
    buildsBox.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return
      event.preventDefault()
      if (buildsFocused) buildsBox.blur()
      else buildsBox.focus({ preventScroll: true })
    })
    buildsBox.addEventListener('keydown', event => {
      if (event.key === 'Escape') buildsBox.blur()
    })
  }
  function hideTip() {
    tip = null
    tipPinned = false
    $('tooltip').hidden = true
  }
  function pinTip(next) {
    if (!next) return hideTip()
    tip = next
    tipPinned = true
    paintTip(true)
  }
  // Tapping a control pins its card on touch; tapping the battlefield or another HUD area dismisses it.
  document.addEventListener('pointerdown', (event) => {
    if (!tipPinned) return
    const target = event.target
    if (target instanceof Element && target.closest('#tools, #towers, #itemSlots, #itemActions, #tooltip')) return
    hideTip()
  }, true)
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
    if (!tipPinned) paintTip(true)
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
            if (cool > 0) toast('Skill on cooldown')
            else if ((h.level ?? 1) < unlock) toast(base.name + ' unlocks at level ' + unlock)
            else if (rank < 1) toast('Learn ' + base.name + ' first')
            else if (h.respawn) toast('Respawning')
            else if (app.g?.phase !== 'play') toast('Wait for the wave to start')
            else toast('Skill unavailable')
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
          rangerSkill?.(slot === 2 ? 1 : 0)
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
        if (touchUi() && app.tool === slot) {
          app.tool = 'move'
          hideTip()
          update()
          return
        }
        app.tool = slot
        update()
        if (touchUi()) pinTip({ kind: 'skill', slot })
      }
      wrap.onpointerenter = () => {
        if (!touchUi() && app.g?.hero && app.g.hero.type !== 'ranger') showTip({ kind: 'skill', slot })
      }
      wrap.onpointerleave = () => {
        if (!touchUi() && !tipPinned) hideTip()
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
      if (wrap) wrap.hidden = slot === 1 || slot === 3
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
      mine.title = RIFLE_SKILLS.mine.name + ' (Q) · ' + charges + '/' + max + ' charges' +
        (cooling ? ' · next in ' + Math.ceil(cool / 20) + 's' : '')
      mine.setAttribute('aria-label', RIFLE_SKILLS.mine.name + ' (Q)')
    }
    if (grenade) {
      setIcon(grenade, 'grenade')
      const cool = h.grenadeCool ?? 0, cooling = cool > 0
      const sweep = cooling ? (1 - Math.min(1, cool / RIFLE_SKILLS.grenade.cooldown)) * 360 : 360
      grenade.disabled = !active || cooling
      grenade.classList.toggle('cooling', cooling)
      grenade.classList.remove('locked', 'unlearned')
      grenade.style.setProperty('--cool-sweep', sweep.toFixed(1) + 'deg')
      grenade.querySelector('.rank').textContent = ''
      grenade.querySelector('.charge').textContent = cooling ? Math.ceil(cool / 20) : ''
      grenade.setAttribute('aria-pressed', 'false')
      grenade.title = RIFLE_SKILLS.grenade.name + ' (E)' + (cooling ? ' · ' + Math.ceil(cool / 20) + 's' : '')
      grenade.setAttribute('aria-label', RIFLE_SKILLS.grenade.name + ' (E)')
    }
  }

  function towerButtons() {
    $('towers').replaceChildren()
    Array.from(actionKeys).forEach((letter, index) => {
      const tower = rules.towers[index]
      const button = document.createElement('button')
      const key = app.bindingLabel?.('builder', 'tower' + index) ?? letter.toUpperCase()
      if (!tower) {
        button.disabled = true
        button.className = 'empty'
        button.innerHTML = '<kbd>' + key + '</kbd>'
        $('towers').append(button)
        return
      }
      button.dataset.description = towerDescription(index) + ' (' + key + ')'
      button.setAttribute('aria-label', button.dataset.description)
      button.innerHTML =
        '<svg viewBox="0 0 24 24">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') +
        '</svg><kbd>' +
        key +
        '</kbd><small>' +
        tower.levels[0].cost +
        'g</small>'
      button.style.color = tower.color
      button.onclick = () => {
        if (touchUi() && app.tool === 'build' && app.type === index) {
          app.tool = null
          hideTip()
          update()
          return
        }
        select(index)
        if (touchUi() && app.tool === 'build') pinTip({ kind: 'tower', index })
      }
      button.onpointerenter = () => {
        if (!button.disabled && !touchUi()) showTip({ kind: 'tower', index })
      }
      button.onpointerleave = () => {
        if (!touchUi() && !tipPinned) hideTip()
      }
      $('towers').append(button)
    })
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
      guideRow(entry.name, itemStats(entry), entry.description ?? '')
    }
    for (const u of Object.values(rules.wave.enemies)) {
      const shown = u === rules.wave.enemies.champion
        ? { ...u, hp: rules.wave.lane.championHP, attack: rules.wave.lane.championAttack }
        : u
      guideRow(shown.name, [
        { icon: 'hp', label: 'Base health', value: shown.hp },
        { icon: 'attack', label: 'Attack', value: shown.attack },
        { icon: 'armor', label: 'Armor', value: u.armor ?? 0, unit: '%' },
        { icon: 'resist', label: 'Resistance', value: u.resist ?? 0, unit: '%' },
        { icon: 'gold', label: 'Reward', value: u.reward },
        { icon: 'xp', label: 'Experience', value: u.xp },
      ])
    }
    for (const style of rules.wave.styles ?? []) {
      guideRow(style.name + ' waves', [], style.hint ?? '')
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
    if (index < towerLimit(app.g) && rules.towers[index]) {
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
    if (kind === 'passive') return toast('This item is passive')
    if (kind === 'active' && (h.itemCool?.[slot] ?? 0) > 0) return toast('Item on cooldown')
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
      rules.loadouts.items, inv, selectedItem, online, alive, h.type,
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
          button.setAttribute('aria-label', `Slot ${slot + 1} (${keyLabel}): ${entry.name}. ${itemKind(entry)}. Select, or drag to the ground or a nearby hero.`)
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
            if (touchUi()) pinTip({ kind: 'item', slot })
          }
          button.onpointerenter = () => {
            if (!touchUi()) showTip({ kind: 'item', slot })
          }
          button.onpointerleave = () => {
            if (!touchUi() && !tipPinned) hideTip()
          }
        } else {
          button.disabled = true
          button.setAttribute('aria-label', `Slot ${slot + 1} (${keyLabel}): empty.`)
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
        use.append(document.createTextNode('Use ' + entry.name + ' '))
        const useKey = document.createElement('kbd')
        useKey.textContent = useKeyLabel
        use.append(useKey)
        use.disabled = !online || !alive || (kind === 'active' && (h.itemCool?.[selectedItem] ?? 0) > 0)
        use.onclick = useSelectedItem
        use.onpointerenter = () => {
          if (!touchUi()) showTip({ kind: 'item', slot: selectedItem })
        }
        use.onpointerleave = () => {
          if (!touchUi() && !tipPinned) hideTip()
        }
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
      view.cool.textContent = cool > 0 ? Math.ceil(cool / 20) + 's' : ''
      view.button.classList.toggle('cooling', cool > 0)
    }
  }

  function updateBattle(g) {
    const playing = g.phase === 'play'
    const lane = g.area === 'ruins'
    $('hearts').textContent = '/' + (lane ? rules.wave.lane.nexusHP : rules.wave.hearts)
    $('hp').parentElement.title = lane ? 'Allied nexus' : 'Keep health'
    const bounty = g.area === 'ruins' ? laneGoldScale(g) : 1
    $('gold').parentElement.title = isAct1(g)
      ? 'Gold for this land · Towers stay where they stand'
      : bounty < 1
        ? 'Shared gold · Ruins kill bounty is at ' + Math.round(bounty * 100) + '%'
        : 'Shared gold'
    const bots = g.run?.roster.filter(p => p.bot).length ?? 0
    $('players').textContent = app.online
      ? g.players + ' player' + (g.players === 1 ? '' : 's') + (bots ? ' + ' + bots + ' AI' : '')
      : 'Reconnecting…'
    const sector = g.mode === 'journey' ? g.frontier : 1
    const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
    $('hp').textContent = lane ? nexus?.hp ?? 0 : g.hp
    const wave = currentWave(g)
    const incoming = waveSummary(wave)
    $('phase').textContent = ended() ? 'Defeat'
      : isGreatwood(g) ? 'The Greatwood'
      : lane ? (g.light ? areaName(g) ?? 'Sunken Road' : 'Sunken Road')
        : g.area === 'ravine' && g.wave === 0 ? areaName(g) ?? 'The Ravine' : wave.name
    if (g.camp) $('phase').textContent = 'Timberwatch'
    const threats = []
    const rook = g.units.find(u => u.type === 'champion' && u.hp > 0)
    if (g.paused) threats.push('Paused · Open Menu to resume')
    else if (lane && !ended()) {
      if (!g.party.length && !g.hero.active) threats.push('Waiting · Open deployment')
      else if (!playing) threats.push('Escort teal creeps · Right-click red towers, then the nexus')
      else if (rook?.state === 'recall') threats.push('Rook is recalling · Push the lane')
      else if (rook?.state === 'retreat') threats.push('Rook is retreating · Siege the tower')
      else if (g.units.some(u => u.type === 'guard')) threats.push('Armored vanguard · Stop the push')
      else if (g.reviveAt > g.tick) threats.push('Rook returns in ' + Math.ceil((g.reviveAt - g.tick) / 20) + 's')
    } else if (g.area === 'ravine' && !playing && !ended()) {
      threats.push('Defend the ravine · Build on the ridges')
    } else if (isGreatwood(g) && !ended()) {
      if (g.greatwood?.secured) threats.push('All ' + waves(g).length + ' waves held · Revisit the secured field')
      else if (g.phase === 'plan') {
        const bands = [...new Set((wave.groups ?? []).map(group => group.band))]
        const names = { north: 'North', centre: 'Centre', south: 'South' }
        threats.push('Plan freely · Next attack: ' + bands.map(b => names[b] ?? b).join(' + '))
      } else {
        const held = g.greatwood?.rings?.filter(ring => ring.progress === 60 && !(ring.inside?.[1] > 0)).length ?? 0
        threats.push('Hold rings with Riflemen · Stop red bearers · ' + held + '/3 held')
      }
    } else if (g.area === 'forest' && !playing && !ended()) {
      threats.push(g.mode === 'journey' ? 'Defend the keep · The portal opens after wave ' + waves(g).length : 'Endless · Keep a path open')
    }
    if (g.camp) {
      if (g.camp.winner != null) $('threats').textContent = ''
      else if (g.hero.type === 'ranger') {
        $('threats').textContent = g.hero.respawn
          ? 'Respawning in ' + Math.ceil(g.hero.respawn / 20) + 's'
          : 'Hold flags to drain enemy tickets · Each death costs 1 ticket'
      } else $('threats').textContent = 'H · Deploy as Rifleman to fight for the flags'
    } else $('threats').textContent = [...new Set(threats)].join('    /    ')
    const left = waveSize(g) - g.spawned + g.units.length
    const towersLeft = g.units.filter(u => u.structure === 'Tower').length
    const planning = g.phase === 'plan' && !g.cleared && !ended()
    const timer = Math.max(0, Math.ceil((g.countdown ?? 0) / 20))
    const endlessWaves = g.mode === 'endless' && (g.area === 'forest' || g.area === 'ravine')
    const label = 'Wave ' + (g.wave + 1) + (endlessWaves ? '' : '/' + waves(g).length)
    const cue = pending(g) ? (g.hero.active ? 'Open journal' : 'Open deployment') : ''
    if (g.camp) {
      const tickets = Array.isArray(g.camp.tickets) ? g.camp.tickets : [ticketStart, ticketStart]
      $('count').textContent = 'Teal ' + Math.ceil(tickets[0] ?? 0) + ' · Red ' + Math.ceil(tickets[1] ?? 0)
      $('count').title = 'Tickets left · hold flags to drain enemy tickets · each death costs 1'
    } else {
      $('count').removeAttribute('title')
      if (lane) {
        const structures = towersLeft ? towersLeft + (towersLeft === 1 ? ' tower left' : ' towers left') : 'Nexus exposed'
        $('count').textContent =
          (planning ? 'Siege starts in ' + timer + 's' + (cue ? ' · ' + cue : '') + ' · ' : '') + structures
      } else if (planning && isGreatwood(g)) {
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · Next: ' + incoming + (g.greatwood?.secured ? ' · Secured' : ' · Ready when prepared')
      } else if (planning) {
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · Next wave: ' + incoming + ' · starts in ' + timer + 's'
      } else $('count').textContent = label + ' · ' + left + ' left · ' + incoming
    }
    const start = $('startWave')
    const greatwood = isGreatwood(g)
    start.hidden = lane || !!g.camp
    const canStart = app.online && g.phase === 'plan' && !(greatwood && g.greatwood?.secured)
    start.disabled = !app.online || (!ended() && !canStart)
    start.title = ended()
      ? g.mode === 'journey' ? 'Retry from the start of this wave' : 'Start a fresh run'
      : greatwood && g.greatwood?.secured ? 'The patrol is secured'
      : g.phase === 'play' ? 'A wave is already in progress'
      : greatwood ? 'Start this wave when the party is ready'
      : 'Skip the countdown and start the next wave now'
    const startLabel = start.querySelector('.btn-label')
    const startText = ended() ? 'Play again' : greatwood ? (g.greatwood?.secured ? 'Secured' : 'Start wave') : 'Start next wave now'
    if (startLabel) startLabel.textContent = startText
    else start.textContent = startText
    if ((g.light || greatwood) && !ended()) lightHud(g, start, $('phase'), $('count'), $('threats'))
  }

  function personalSlotsUsed(g, h) {
    const queued = isBlueprintType(h.type) ? plannedBuilds(g).filter(p => p.player === h.player).length : 0
    return builtBuilds(g, h.player) + queued
  }

  function seatLabel(g, seat, local) {
    const member = Array.isArray(g.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
    const raw = member ? playerName(member) : 'Player ' + seat
    if (seat === local) return raw && raw !== 'Player ' + seat ? 'You (' + raw + ')' : 'You'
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
    // Snapshots arrive at simulation frequency. Rebuild only when visible
    // slot data, ownership or player presentation changes.
    const key = JSON.stringify([local, usage.team, usage.rows,
      g.run?.roster?.map(p => [p.seat, playerName(p), playerColor(p)])])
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
    if (youFull) alerts.push('Your building slots are full')
    if (teamFull) alerts.push('World building limit reached')
    const alert = $('buildsAlert')
    alert.hidden = !alerts.length
    alert.textContent = alerts.join(' · ')

    const dots = $('buildDots'), segments = $('buildSegments'), breakdown = $('buildsBreakdown')
    dots.replaceChildren()
    segments.replaceChildren()
    breakdown.replaceChildren()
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
      const dotCount = Math.max(row.cap, row.used)
      for (let n = 0; n < dotCount; n++) {
        const dot = document.createElement('i')
        dot.className = 'builds-dot ' + (n < row.built ? 'built'
          : n < row.used ? 'reserved' : 'free') + (n >= row.cap ? ' excess' : '')
        group.append(dot)
      }
      dots.append(group)

      const segment = document.createElement('span')
      segment.className = 'builds-segment' + (localSeat ? ' local' : '') + (row.excess ? ' excess' : '')
      segment.style.setProperty('--seat-color', color)
      segment.style.flexGrow = String(Math.max(1, row.cap))
      segment.dataset.seat = String(row.seat)
      const track = document.createElement('span')
      track.className = 'builds-segment-track'
      const built = document.createElement('i')
      built.className = 'builds-segment-built'
      built.style.width = (row.cap > 0 ? Math.min(100, row.built / row.cap * 100) : row.built > 0 ? 100 : 0) + '%'
      const reserved = document.createElement('i')
      reserved.className = 'builds-segment-reserved'
      reserved.style.width = (row.cap > 0 ? Math.min(100 - Math.min(100, row.built / row.cap * 100), row.reserved / row.cap * 100) : 0) + '%'
      track.append(built, reserved)
      segment.append(track)
      segments.append(segment)

      const line = document.createElement('div')
      line.className = 'builds-breakdown-row' + (localSeat ? ' local' : '') + (row.excess ? ' excess' : '')
      line.style.setProperty('--seat-color', color)
      const title = document.createElement('b')
      title.textContent = name
      const count = document.createElement('em')
      count.textContent = counts(row)
      const detail = document.createElement('small')
      detail.textContent = row.built + ' built · ' + row.reserved + ' reserved · ' +
        row.free + ' remaining' + (row.excess ? ' · ' + row.excess + ' over limit' : '')
      line.append(title, count, detail)
      breakdown.append(line)
      summary.push(name + ' ' + counts(row) + ' (' + detail.textContent + ')')
    }
    const teamLine = document.createElement('div')
    teamLine.className = 'builds-breakdown-row team' + (teamFull ? ' full' : '')
    const teamTitle = document.createElement('b')
    teamTitle.textContent = 'Team total'
    const teamCount = document.createElement('em')
    teamCount.textContent = counts(team)
    const teamDetail = document.createElement('small')
    teamDetail.textContent = team.built + ' built · ' + team.reserved + ' reserved · ' +
      team.free + ' remaining' + (team.excess ? ' · ' + team.excess + ' over limit' : '')
    teamLine.append(teamTitle, teamCount, teamDetail)
    breakdown.append(teamLine)
    const text = 'You ' + counts(localRow) + ' (' + localRow.built + ' built, ' +
      localRow.reserved + ' reserved, ' + localRow.free + ' remaining' +
      (localRow.excess ? ', ' + localRow.excess + ' over limit' : '') + '). Team ' +
      counts(team) + ' (' + team.built + ' built, ' + team.reserved + ' reserved, ' +
      team.free + ' remaining' + (team.excess ? ', ' + team.excess + ' over limit' : '') + '). ' +
      summary.join('; ') + '. World total ' + counts(team) + ' (' + teamDetail.textContent + ').'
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
      const count = used + '/' + cap + (queued ? ' · ' + queued + ' queued' : '')
      $('charges').textContent = count
      box.title = 'Team towers ' + count + ' · ' + Math.max(0, cap - used - queued) + ' available'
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
      const count = usage.used + '/' + usage.cap + (usage.queued ? ' · ' + usage.queued + ' queued' : '')
      $('charges').textContent = count
      box.title = 'Team towers ' + count + ' · ' + usage.free + ' available' +
        ' · one shared team pool for this land · selling or losing a tower frees a slot'
      box.setAttribute('aria-label', box.title)
      $('buildsA11y').textContent = box.title
      return
    }
    const h = g.hero
    const maxBuildings = buildingCap(g, h.player)
    const built = personalSlotsUsed(g, h)
    const count = built + '/' + maxBuildings
    const title = 'Personal share of the party building budget · ' + count +
      ' used · party slots are split evenly as worlds are revealed · selling returns the slot to its owner'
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
    $('menuButton').title = foundTreasures(g).map(t => t.name).join(' · ')
    $('runInfo').textContent = (g.run?.name ? g.run.name + ' · ' : '') +
      modeNames[g.mode] + (g.mode === 'journey' ? ' · Frontier ' + g.frontier : '') + ' · ' +
      (areaName(g) ?? areas[g.area] ?? 'Mosswood Pass')
    $('restart').disabled = !online
    const retry = ended() && g.mode === 'journey'
    $('restart').firstChild.textContent = retry ? 'Retry from last reveal' : 'Restart run'
    $('restart').querySelector('small').textContent = retry
      ? 'Return to ' + (areaName(g) ?? areas[g.area] ?? 'Mosswood Pass') + ' with its saved progress.'
      : 'Start this run over for everyone.'
    $('newRun').disabled = !online
    const pause = $('pauseGame')
    pause.disabled = !online || ended()
    pause.firstChild.textContent = g.paused ? 'Resume' : 'Pause'
    pause.querySelector('small').textContent = g.paused
      ? 'Unfreeze the countdown and combat for everyone.'
      : 'Freeze the countdown and combat for everyone.'
  }

  function renderBlueprintQuickbar(g) {
    const host = $('blueprintQuickbar')
    if (!host) return
    const hand = app.blueprint?.hand
    const key = JSON.stringify([g.hero?.type, towerLimit(g), rules.towers, hand?.kind, hand?.type])
    if (blueprintKey === key) return
    blueprintKey = key
    host.replaceChildren()
    const limit = Math.min(towerLimit(g), rules.towers.length, 9)
    for (let index = 0; index < limit; index++) {
      const tower = rules.towers[index]
      if (!tower) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.index = String(index)
      button.style.color = tower.color
      button.setAttribute('aria-pressed', String(hand?.kind === 'type' && hand.type === index))
      button.setAttribute('aria-label', towerDescription(index) + ' (' + (index + 1) + ')')
      button.title = towerDescription(index) + ' · key ' + (index + 1)
      button.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') +
        '</svg><kbd>' + (index + 1) + '</kbd><small>' + tower.levels[0].cost + 'g</small>'
      button.onclick = () => {
        hideTip()
        app.blueprintActions?.equip(index)
      }
      button.onpointerenter = () => {
        if (!button.disabled && !touchUi()) showTip({ kind: 'tower', index })
      }
      button.onpointerleave = () => {
        if (!touchUi() && !tipPinned) hideTip()
      }
      button.onfocus = () => showTip({ kind: 'tower', index })
      button.onblur = () => { if (!tipPinned) hideTip() }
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
    const usage = isAct1(g) ? act1TeamUsage(g) : null
    const shares = usesBuildingShares(g) ? buildingSlotUsage(g) : null
    const row = shares?.bySeat.get(h.player) ?? null
    const cap = buildingCap(g, h.player)
    const free = shares
      ? Math.min(row?.free ?? 0, shares.team.free)
      : usage ? usage.free : Math.max(0, cap - personalSlotsUsed(g, h))
    const economy = shares
      ? 'Gold ' + g.gold + ' · You ' + (row?.used ?? 0) + '/' + (row?.cap ?? 0) +
        ' · Team ' + shares.team.used + '/' + shares.team.cap
      : 'Gold ' + g.gold + ' · ' + free + '/' + (usage ? usage.cap : cap) + ' slots free'
    $('buildingsEconomy').textContent = economy
    const objective = $('buildingsObjective')
    objective.hidden = limit > 0 && free > 0
    if (!limit) objective.textContent = 'Investigate the outpost to recover building plans.'
    else if (shares && row && row.used >= row.cap) objective.textContent =
      'Your building slots are full. Remove ghosts or use the Deconstruction tool to sell one of your towers and free a slot.'
    else if (shares && shares.team.used >= shares.team.cap) objective.textContent =
      'World building limit reached. Remove ghosts or use the Deconstruction tool to sell a tower and free a slot.'
    else if (free <= 0) objective.textContent = 'Every building slot is in use. Remove ghosts or use the Deconstruction tool to sell a tower and free a slot.'
    const hand = app.blueprint?.hand
    const key = JSON.stringify([limit, rules.towers, hand?.kind, hand?.type])
    if (blueprintMenuKey === key) return
    blueprintMenuKey = key
    const grid = $('buildingsGrid')
    grid.replaceChildren()
    if (!limit) {
      const empty = document.createElement('p')
      empty.className = 'empty'
      empty.textContent = 'No building plans unlocked yet.'
      grid.append(empty)
      return
    }
    for (let index = 0; index < limit; index++) {
      const tower = rules.towers[index]
      if (!tower) continue
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.index = String(index)
      button.style.setProperty('--tower-color', tower.color)
      button.setAttribute('aria-pressed', String(hand?.kind === 'type' && hand.type === index))
      button.setAttribute('aria-label', towerDescription(index) + (index < 9 ? ' (' + (index + 1) + ')' : ''))
      button.title = towerDescription(index)
      const icon = document.createElement('span')
      icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" style="color:' + tower.color + '">' +
        (towerIcons[tower.levels[0].slow ? 'frost' : tower.structure] ?? '') + '</svg>'
      const name = document.createElement('span')
      name.textContent = tower.name
      const meta = document.createElement('small')
      meta.textContent = tower.levels[0].cost + 'g'
      button.append(icon, name, meta)
      if (index < 9) {
        const badge = document.createElement('kbd')
        badge.textContent = String(index + 1)
        button.append(badge)
      }
      button.onclick = () => {
        hideTip()
        app.blueprintActions?.equip(index)
      }
      button.onpointerenter = () => { if (!touchUi()) showTip({ kind: 'tower', index }) }
      button.onpointerleave = () => { if (!touchUi() && !tipPinned) hideTip() }
      button.onfocus = () => showTip({ kind: 'tower', index })
      button.onblur = () => { if (!tipPinned) hideTip() }
      grid.append(button)
    }
  }

  function blueprintHandText() {
    if (app.blueprint?.walk) return 'Walk · choose a destination'
    if (app.blueprint?.copyBox) return app.blueprint.copyStart != null
      ? 'Copy · tap the opposite corner' : 'Copy · drag a box or tap two corners'
    if (app.blueprint?.planner === 'removeGhosts') return 'Remove ghosts · click a ghost or drag a box'
    if (app.blueprint?.planner === 'upgrade') return 'Upgrade tool · click a tower or drag a box'
    if (app.blueprint?.planner === 'sell') return 'Deconstruction · click a tower or drag a box'
    const hand = app.blueprint?.hand
    if (!hand) return touchUi() ? 'Tap a quickbar tower or open Buildings' :
      ['up', 'left', 'down', 'right'].map(id => app.bindingLabel('blueprint', id)).join('') +
      ' walk · ' + app.bindingLabel('blueprint', 'pick') + ' pick · Ctrl+' + app.bindingLabel('blueprint', 'copy') + ' copy'
    if (hand.kind === 'type') return (rules.towers[hand.type]?.name ?? 'Tower') + ' · click or drag to paint'
    return 'Layout · ' + (hand.pattern?.cells?.length ?? 0) + ' cells · click to stamp'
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
    const key = JSON.stringify([preview?.error ?? '', preview?.towerId, preview?.from, preview?.to,
      preview?.routeChanged, preview?.routeLengthBefore, preview?.routeLengthAfter,
      preview?.lostBonus, preview?.gainedBonus, preview?.oldBonus, preview?.newBonus,
      preview?.oldTerrain, preview?.newTerrain, preview?.phase, preview?.combatMoveUsed,
      preview?.combatMoveAvailable, app.relocatePending])
    if (key === workerPreviewKey) return
    workerPreviewKey = key
    host.classList.toggle('error', !!preview?.error)
    if (!preview) {
      host.textContent = 'Relocate · Choose a legal destination · ' +
        (g.phase === 'play' ? (g.combatMoveUsed ? 'No combat moves left this wave' : '1 combat move left')
          : 'Planning moves unlimited · 1 combat move available')
      return
    }
    if (preview.error) {
      host.textContent = preview.error
      return
    }
    const tower = g.towers.find(t => t.id === preview.towerId)
    const parts = [
      (rules.towers[tower?.type]?.name ?? 'Tower') + ' · from ' + preview.from + ' → ' + preview.to,
      'Route ' + preview.routeLengthBefore + '→' + preview.routeLengthAfter +
        (preview.routeChanged ? ' changed' : ' same'),
    ]
    if (preview.lostBonus > 0) {
      parts.push('Terrain ' + (preview.oldTerrain ?? 'bonus') + ' +' + preview.oldBonus +
        ' → ' + (preview.newTerrain ?? 'none') + ' (lose ' + preview.lostBonus + ' range)')
    } else if (preview.gainedBonus > 0) {
      parts.push('Terrain gain +' + preview.gainedBonus + ' range')
    } else if (preview.newBonus || preview.oldBonus) {
      parts.push('Terrain +' + preview.newBonus + ' range')
    } else parts.push('No terrain bonus')
    parts.push(preview.phase === 'play'
      ? (preview.combatMoveUsed ? 'Combat move used' : 'Combat move 1/1')
      : 'Planning · 1 combat move available')
    if (app.relocatePending != null) parts.push('Tap again to confirm')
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
    const key = JSON.stringify([preview?.error ?? '', preview?.kind ?? '',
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
        $('plannerConfirmText').textContent = 'Sell ' + confirm.count + ' tower' +
          (confirm.count === 1 ? '' : 's') + ' for +' + confirm.sale + 'g · ' +
          confirm.loss + 'g lost' + (g.phase === 'play' ? ' · combat confirmation' : '') + '?'
      }
    }
    if (preview?.kind === 'planner') {
      host.classList.toggle('error', !!preview.error ||
        (preview.planner === 'upgrade' && preview.count > 0 && !preview.affordable))
      if (preview.error) {
        host.textContent = preview.error
        return
      }
      if (!preview.count) {
        host.textContent = blueprintHandText()
        return
      }
      if (preview.planner === 'removeGhosts') {
        host.textContent = 'Remove ' + preview.count + ' ghost' + (preview.count === 1 ? '' : 's')
        return
      }
      if (preview.planner === 'upgrade') {
        const parts = ['Upgrade ' + preview.count + ' tower' + (preview.count === 1 ? '' : 's'),
          'Cost ' + preview.cost + 'g (' + g.gold + ' now)']
        if (!preview.affordable) parts.push('Need ' + preview.shortfall + ' more gold')
        host.textContent = parts.join(' · ')
        return
      }
      const parts = ['Sell ' + preview.count + ' tower' + (preview.count === 1 ? '' : 's'),
        'Refund +' + preview.sale + 'g', 'Lost ' + preview.loss + 'g']
      if (preview.needsConfirm) parts.push('Confirm required')
      host.textContent = parts.join(' · ')
      return
    }
    if (confirmBox) confirmBox.hidden = true
    host.classList.toggle('error', !!preview?.error)
    if (preview?.error) {
      host.textContent = preview.error
      return
    }
    if (!preview?.cells?.length) {
      host.textContent = blueprintHandText()
      return
    }
    const count = state => preview.cells.filter(cell => cell.state === state).length
    const parts = ['New ' + count('new')]
    if (count('same')) parts.push('Same ' + count('same'))
    if (count('waiting')) parts.push('Waiting gold ' + count('waiting'))
    if (count('robot')) parts.push('Waiting robot ' + count('robot'))
    if (count('blocked')) parts.push('Blocked ' + count('blocked'))
    if (preview.distant) parts.push('Walk to ' + preview.distant)
    parts.push('Gold ' + preview.cost + ' (' + g.gold + ' now)')
    parts.push('Slots ' + preview.slots)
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
    const key = JSON.stringify([index, page.stats])
    if (host.dataset.basicKey !== key) {
      host.dataset.basicKey = key
      host.replaceChildren(...page.stats.map(stat => statChip(stat, { focusable: false })))
    }
    const keyLabel = app.bindingLabel?.('hero', 'stats') ?? 'C'
    host.setAttribute('aria-label', 'Hero combat stats · ' + page.label + ' · Ctrl+' + keyLabel + ' cycles basic stats')
    host.title = 'Basic stats · ' + page.label + ' · Hold ' + keyLabel + ' for detailed stats · Ctrl+' + keyLabel + ' cycles basics'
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
      const labelText = app.g?.hero?.type === BLUEPRINT ? 'Focus blueprint builder' : 'Select builder'
      workerButton.setAttribute('aria-label', labelText + ' (' + worker + ')')
      workerButton.title = labelText + ' (' + worker + ') · click to center'
    }
    setKey('idleWorker', 'builder', 'idleGrid', 'F', 'Find idle builder')
    setKey('cmdStop', 'builder', 'stop', 'S', 'Stop')
    setKey('cmdRepair', 'builder', 'repair', 'A', 'Repair')
    setKey('cmdRush', 'builder', 'rush', 'T', 'Rush construction')
    setKey('queueModifier', 'builder', 'queueToggle', 'D', 'Toggle queue')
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
      const text = 'Center on hero (' + key + ' or Space)'
      center.title = text
      center.setAttribute('aria-label', text)
      center.setAttribute('aria-keyshortcuts', key + ' Space')
    }
    const players = $('players')
    if (players) players.title = 'O toggles stats · hold Tab as a hero'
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
    setBlueprintKey('blueprintBuildings', 'menu', 'E', 'Open the building menu')
    setBlueprintKey('blueprintClear', 'pick', 'Q', 'Clear hand')
    setBlueprintKey('blueprintCopy', 'copy', 'C', 'Copy a boxed layout', 'Ctrl+')
    setBlueprintKey('blueprintPaste', 'paste', 'V', 'Recall the latest copied layout', 'Ctrl+')
    setBlueprintKey('blueprintRotate', 'rotate', 'R', 'Rotate layout (Shift reverses)')
    setBlueprintKey('blueprintFlipH', 'flipH', 'H', 'Mirror layout horizontally')
    setBlueprintKey('blueprintFlipV', 'flipV', 'V', 'Mirror layout vertically')
    setBlueprintKey('blueprintUndo', 'undo', 'Z', 'Cancel unstarted ghosts from the last placement', 'Ctrl+')
    setBlueprintKey('blueprintRemoveGhosts', 'removeGhosts', 'D', 'Remove ghosts', 'Ctrl+')
    setBlueprintKey('blueprintUpgradePlanner', 'upgradePlanner', 'U', 'Upgrade eligible towers', 'Alt+')
    setBlueprintKey('blueprintDeconstruct', 'sellPlanner', 'D', 'Sell towers', 'Alt+')
    const redo = $('blueprintRedo')
    if (redo) redo.title = 'Redo canceled ghosts (Ctrl+Shift+' + blueprintLabel('undo', 'Z') + ')'
  }

  function update() {
    if (!app.g) return
    refreshShortcutLabels()
    const g = app.g, hero = app.hero, online = app.online
    objectiveHud.update()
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
    $('area').textContent = areaName(g) ?? areas[g.area] ?? 'Mosswood Pass'
    $('route').hidden = g.mode !== 'journey' || ranger
    $('gold').textContent = g.gold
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
    $('workerLabel').textContent = builder ? builderName(g.hero?.type) : 'Worker'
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
        robots.textContent = 'Robots ' + usage.busy + '/' + usage.total
        robots.title = 'Construction robots busy · ' + usage.free + ' free of ' + usage.total +
          ' · scales with the frontier'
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
    $('confineCursor').hidden = ranger
    const ping = $('ping')
    if (!ranger) {
      ping.disabled = !online || ended()
      ping.setAttribute('aria-pressed', app.tool === 'ping')
      const pingKey = app.bindingLabel?.('common', 'ping') ?? 'G'
      ping.title = 'Ping a location for your team · ' + pingKey + ' then click · Alt+click alert · Ctrl+click ground for caution · Alt+F'
    }
    ping.style.setProperty('--ping-color', pingColor(app.seat))
    if (placed.length) {
      const fixed = placed.some(t => t.fixed)
      const locked = old || noBuild
      const { cost, sale } = locked && !mixedOld ? { cost: 0, sale: 0 } : towerTotals(g, placed)
      $('upgrade').disabled = locked || fixed || !cost || !online || g.gold < cost
      const capped = placed.every(t => !rules.towers[t.type].levels[t.level + 1])
      const price = locked ? '' : cost ? cost + 'g' : capped ? 'Max' : 'Locked'
      $('price').textContent = price
      $('upgrade').setAttribute('aria-label', (blueprint ? 'Upgrade' : 'Upgrade (Q)') + ' · ' + price)
      $('sell').setAttribute('aria-label', blueprint ? 'Sell' : 'Sell (R)')
      $('sell').disabled = locked || fixed || !online
      $('refund').textContent = locked ? '' : '+' + sale + 'g'
      renderTowerInfo($('towerInfo'), towerInfo(g, displayed.length ? displayed : placed), towerIcons)
      const cycleHint = placedTypes.length > 1 && activeType != null
        ? 'Subgroup · ' + (rules.towers[activeType]?.name ?? 'Tower') +
          ' · Tab cycles tower types · Ctrl+Q/E/R or Ctrl+right-click scopes to it'
        : ''
      $('upgradeHint').textContent = mixedOld
        ? 'Includes a tower guarding an earlier land · management unavailable'
        : old ? ''
        : noBuild ? 'No construction or spending in this land'
        : fixed ? 'Fixed device'
        : g.gold < cost ? 'Need ' + (cost - g.gold) + ' more gold'
        : cycleHint
      $('sell').title = fixed ? 'Fixed device'
        : old ? 'Towers in earlier lands stay on guard'
        : 'Sell ' + placed.length + ' for ' + sale + ' gold'
    } else if (inspectedTower) {
      renderTowerInfo($('towerInfo'), towerInfo(g, [inspectedTower]), towerIcons)
      $('upgradeHint').textContent = inspectedTower.fixed ? 'Read-only inspection · Fixed device'
        : 'Read-only inspection · Use Upgrade or Deconstruction tools to manage towers'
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
        const availability = moving ? 'Moving'
          : pendingOther ? 'Move in progress'
          : g.phase === 'play'
            ? (g.combatMoveUsed ? 'No combat moves left' : 'Combat move 1/1')
            : 'Planning · 1 combat move'
        relocateButton.textContent = (app.tool === 'relocate' && app.relocateTowerId === single.id
          ? 'Cancel relocate' : 'Relocate') + ' · ' + availability
        relocateButton.title = moving ? 'Tower is currently moving'
          : pendingOther ? 'Another tower move is already in progress'
          : unavailable ? 'No combat moves left this wave'
          : 'Move this tower to a legal destination'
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
        rushButton.textContent = helper
          ? 'Rushing · ' + (single.building / 20).toFixed(1) + 's left'
          : 'Rush construction · ' + (single.building / 20).toFixed(1) + 's left'
        rushButton.title = helper
          ? 'A builder is already rushing this site'
          : 'Send the builder to help finish this tower'
      }
    }
    const focusTowers = placed
    const focusButton = $('focusTarget')
    if (focusButton) {
      focusButton.disabled = !worker || !online || ended() || !focusTowers.length
      focusButton.setAttribute('aria-pressed', String(app.tool === 'focus'))
      focusButton.title = 'Focus fire · Choose a visible enemy (W)'
    }
    const clearFocusButton = $('clearFocus')
    const focusedSelection = focusTowers.filter(t => t.focusId != null)
    if (clearFocusButton) {
      clearFocusButton.disabled = !worker || !online || ended() || !focusedSelection.length
      clearFocusButton.title = 'Clear focus orders (E)'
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
        const name = unit ? (unit.structure ?? rules.wave.enemies[unit.type]?.name ?? 'Enemy') : 'Target'
        focusStatus.textContent = 'Focus · ' + name + ' · ' + count + ' of ' + focusTowers.length +
          ' selected tower' + (focusTowers.length === 1 ? '' : 's') +
          (counts.size > 1 ? ' · ' + (counts.size - 1) + ' other target' + (counts.size === 2 ? '' : 's') : '')
        focusStatus.hidden = false
      } else {
        focusStatus.textContent = ''
        focusStatus.hidden = true
      }
    }
    for (const [index, button] of Array.from($('towers').children).entries()) {
      const unavailable = noBuild || index >= towerLimit(g) || !rules.towers[index]
      button.classList.toggle('unavailable', unavailable)
      button.disabled = unavailable || ended()
      button.setAttribute('aria-label', unavailable ? 'Building plan unavailable' : button.dataset.description)
      button.setAttribute('aria-pressed', app.tool === 'build' && app.type === index)
    }
    for (const [id, active] of [
      ['cmdStop', false],
      ['cmdRepair', app.tool === 'repair'], ['cmdRush', app.tool === 'rush' || !!app.rushArmed],
      ['queueModifier', !!app.queueModifier],
      ['blueprintWalk', !!app.blueprint?.walk], ['blueprintBuildings', app.menu === 'buildings'],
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
      $('blueprintWalk').hidden = !touchUi() || copyBox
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
    const name = heroStats(h).name
    const maxHp = heroStats(h).hp
    const hp = h.active ? Math.max(0, Math.min(maxHp, h.hp ?? 0)) : 0
    const hpPercent = maxHp ? Math.round((hp / maxHp) * 100) : 0
    $('vitals').hidden = !h.active
    $('hpText').textContent = hp + ' / ' + maxHp + ' HP'
    $('hpFill').style.width = hpPercent + '%'
    $('hpFill').classList.toggle('low', hpPercent <= 30)
    $('healthBar').setAttribute('aria-valuenow', hpPercent)
    $('healthBar').setAttribute('aria-valuetext', hp + ' of ' + maxHp + ' HP')
    const respawnHud = $('respawnHud')
    const down = h.active && h.respawn
    respawnHud.hidden = !down
    if (down) {
      const pending = h.respawn < 0
      const hero = heroStats(h)
      respawnHud.style.setProperty('--respawn-accent', hero.color)
      $('respawnHudLabel').textContent = pending ? 'Dead · choose character' : 'Respawning as ' + hero.name
      $('respawnHudCount').textContent = pending ? 'H' : Math.ceil(h.respawn / 20) + 's'
      const track = $('respawnHudTrack')
      track.hidden = pending
      if (!pending) {
        const total = isGreatwood(g) ? deathProgressTotal(g, h) : ranger ? respawnTicks : rules.wave.respawn
        const percent = Math.round(Math.min(1, h.respawn / Math.max(1, total)) * 100)
        track.setAttribute('aria-valuenow', percent)
        track.setAttribute('aria-valuetext', Math.ceil(h.respawn / 20) + 's until ' + hero.name + ' respawns')
        $('respawnHudFill').style.width = percent + '%'
      }
      renderSpawnSites(respawnHud, 'respawnSites', app, send)
    }
    const isHero = Number.isInteger(h.type) && h.type >= 0
    const level = levelOf(h)
    const team = ranger ? (h.team ? 'Red' : 'Teal') : ''
    const stance = ranger && h.hp > 0 && !h.respawn
      ? [h.crouch && 'Crouched', h.slow && 'Slow'].filter(Boolean).join(' · ') : ''
    $('level').textContent = ranger ? team + ' Rifleman' : isHero ? 'Lv ' + level : 'Builder'
    $('points').textContent = ranger ? stance
      : isHero && (h.points ?? 0) > 0
        ? h.points + ' skill point' + (h.points === 1 ? '' : 's') : ''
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
      const tip = kind === 'crew' ? roleName + ' · your own · stays with you' : ''
      roleGlyph.title = tip
      roleGlyph.setAttribute('aria-label', tip)
    }
    $('level').title = kind === 'warden' ? characterTitle(h.type) + ' · shared Warden' : ''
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
            { icon: 'hp', label: 'Health', value: Math.max(0, Math.ceil(h.hp ?? 0)), unit: '/' + stats.hp },
            { icon: 'attack', label: 'Damage', value: damage },
            { icon: 'delay', label: 'Attack interval', value: (attackTiming(h, g).delay / 20).toFixed(2), unit: 's' },
            { icon: 'haste', label: 'Move speed', value: (heroSpeed(h) * 20).toFixed(1), unit: ' t/s' },
            { icon: 'armor', label: 'Armor', value: armor, unit: '%' },
            { icon: 'range', label: 'Range', value: stats.range, unit: 't' },
          ]
          if (stats.magic > 0) detail.push({ icon: 'magic', label: 'Magic damage', value: stats.magic })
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
      const scaleText = scale < 1 ? ' · ' + Math.round(scale * 100) + '% gain' : ''
      $('xpFill').style.width = percent + '%'
      $('xpText').textContent = Math.floor(xp) + ' / ' + need + ' XP' + scaleText
      $('xpTrack').setAttribute('aria-valuenow', percent)
      $('xpTrack').setAttribute('aria-valuetext', Math.floor(xp) + ' of ' + need + ' XP')
      $('xpTrack').title = scale < 1
        ? 'Ahead of this area (level ' + expectedLevel(g) + '): XP gain is ' + Math.round(scale * 100) + '%'
        : 'XP from nearby enemy deaths'
    }
    const effects = []
    if (isHero && h.active && !h.respawn) {
      const secs = ticks => Math.ceil(ticks / 20) + 's'
      if ((h.shield ?? 0) > 0) effects.push({
        icon: 'shield', label: 'Shield', value: Math.round(h.shield), note: h.shieldTicks ? secs(h.shieldTicks) : '',
      })
      if ((h.boost ?? 0) > 0 && (h.boostTicks ?? 0) > 0) effects.push({
        icon: 'boost', label: 'Attack boost', value: '+' + h.boost, note: secs(h.boostTicks),
      })
      if ((h.haste ?? 0) > 0 && (h.hasteTicks ?? 0) > 0) effects.push({
        icon: 'haste', label: 'Move speed', value: '+' + h.haste, unit: '%', note: secs(h.hasteTicks),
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
      button.querySelector('.rank').textContent = locked ? 'Lv' + unlock : rank + '/' + maxRank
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
      learn.title = (rank ? 'Upgrade ' : 'Learn ') + base.name + ' · Ctrl+' + key
      learn.setAttribute('aria-label', (rank ? 'Upgrade ' : 'Learn ') + base.name + ' (' + key + ')')
    }
    $('tools').setAttribute('aria-label', ranger ? 'Rifleman skills' : name + ' commands')
    const roleButton = $('role')
    roleButton.disabled = !online || ended() || (!!g.camp && g.camp.winner != null)
    const roleText = !h.active ? 'Deploy'
      : h.respawn < 0 ? 'Choose character'
      : h.respawn ? 'Returning ' + Math.ceil(h.respawn / 20) + 's'
      : 'Change role'
    const roleLabel = $('roleLabel')
    if (roleLabel) roleLabel.textContent = roleText
    else roleButton.textContent = roleText
    roleButton.setAttribute('aria-label', roleText)
    roleButton.title = 'Open deployment'
    if (tip && !$('tooltip').hidden) paintTip()
  }

  function refreshKeyLabels() {
    towerButtons()
    if (app.g) update()
  }

  return { setupSkillSlots, refreshCatalog, refreshKeyLabels, refreshMenu, manageTowers, select, deselect, selectItem, useItem: useSelectedItem, update, updateBlueprintPreview, updateWorkerPreview }
}
