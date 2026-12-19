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
import { plannedBuilds, towerTotals } from './actions.js'
import { buildingCap, builtBuilds } from './state.js'
import { isAct1, act1Battlefield, act1TeamUsage, act1OldTower } from './act1.js'
import { modeNames, areas } from './draft.js'
import { foundTreasures } from './explore.js'
import { itemAt } from './inventory.js'
import { characterKind, characterTitle, roleGlyphMarkup } from './roster.js'
import { pingColor } from './ping.js'
import { respawnTicks, ticketStart } from './camp-map.js'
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
      const key = letter.toUpperCase()
      if (!tower) {
        button.disabled = true
        button.className = 'empty'
        button.innerHTML = '<kbd>' + key + '</kbd>'
        $('towers').append(button)
        return
      }
      button.setAttribute('aria-label', towerDescription(index) + ' (' + key + ')')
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
        if (!touchUi()) showTip({ kind: 'tower', index })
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
      : lane ? (g.light ? areaName(g) ?? 'The Sunken Road' : 'Sunken Road')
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
      } else if (planning) {
        $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · Next wave: ' + incoming + ' · starts in ' + timer + 's'
      } else $('count').textContent = label + ' · ' + left + ' left · ' + incoming
    }
    const start = $('startWave')
    start.hidden = lane || !!g.camp
    const canStart = app.online && g.phase === 'plan'
    start.disabled = !app.online || (!ended() && !canStart)
    start.title = ended()
      ? g.mode === 'journey' ? 'Retry from the last revealed area' : 'Start a fresh run'
      : g.phase === 'play' ? 'A wave is already in progress'
      : 'Skip the countdown and start the next wave now'
    const startLabel = start.querySelector('.btn-label')
    if (startLabel) startLabel.textContent = ended() ? 'Play again' : 'Start next wave now'
    else start.textContent = ended() ? 'Play again' : 'Start next wave now'
    if (g.light && !ended()) lightHud(g, start, $('phase'), $('count'), $('threats'))
  }

  function personalSlotsUsed(g, h) {
    const queued = isBlueprintType(h.type) ? plannedBuilds(g).filter(p => p.player === h.player).length : 0
    return builtBuilds(g, h.player) + queued
  }

  function refreshBuilds(g) {
    const box = $('builds')
    if (!box) return
    const small = box.querySelector('small')
    if (isAct1(g)) {
      const active = act1Battlefield(g)
      box.hidden = !active
      if (!active) return
      const usage = act1TeamUsage(g)
      const count = usage.used + '/' + usage.cap + (usage.queued ? ' · ' + usage.queued + ' queued' : '')
      $('charges').textContent = count
      if (small) small.textContent = 'team towers'
      box.title = 'Team towers ' + count + ' · ' + usage.free + ' available' +
        ' · one shared team pool for this land · selling or losing a tower frees a slot'
      return
    }
    const h = g.hero
    const maxBuildings = buildingCap(g, h.player)
    const built = personalSlotsUsed(g, h)
    const count = built + '/' + maxBuildings
    const title = 'Personal share of the party building budget · ' + count +
      ' used · party slots are split evenly as worlds are revealed · selling returns the slot to its owner'
    box.hidden = false
    if (small) small.textContent = 'buildings'
    $('charges').textContent = count
    box.title = title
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
        if (!touchUi()) showTip({ kind: 'tower', index })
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
    const cap = buildingCap(g, h.player)
    const free = usage ? usage.free : Math.max(0, cap - personalSlotsUsed(g, h))
    const economy = 'Gold ' + g.gold + ' · ' + free + '/' + (usage ? usage.cap : cap) + ' slots free'
    $('buildingsEconomy').textContent = economy
    const objective = $('buildingsObjective')
    objective.hidden = limit > 0 && free > 0
    if (!limit) objective.textContent = 'Investigate the outpost to recover building plans.'
    else if (free <= 0) objective.textContent = 'Every building slot is in use. Cancel a ghost or sell a tower to free a slot.'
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
    const hand = app.blueprint?.hand
    if (!hand) return 'Empty hand · Q picks a tower type under the cursor'
    if (hand.kind === 'type') return (rules.towers[hand.type]?.name ?? 'Tower') + ' · click or drag to paint'
    return 'Layout · ' + (hand.pattern?.cells?.length ?? 0) + ' cells · R rotate, H/V flip, click to stamp'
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
    const key = JSON.stringify([preview?.error ?? '', preview?.cells?.map(c => [c.i, c.type, c.state]) ?? [],
      preview?.cost ?? 0, preview?.slots ?? 0, g.gold, app.blueprint?.hand, blueprintHandText()])
    if (key === blueprintPreviewKey) return
    blueprintPreviewKey = key
    host.hidden = false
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
    if (count('waiting')) parts.push('Waiting ' + count('waiting'))
    if (count('blocked')) parts.push('Blocked ' + count('blocked'))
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
    const setKey = (id, role, bindingId, fallback, text, queue = false) => {
      const button = $(id)
      if (!button) return
      const key = label(role, bindingId, fallback)
      const badge = button.querySelector('kbd')
      if (badge) badge.textContent = queue && key === 'Shift' ? '⇧' : key
      if (text) {
        const display = text + ' (' + key + ')'
        button.setAttribute('aria-label', display)
        if (id !== 'cmdMove' && id !== 'cmdStop' && id !== 'cmdHold' && id !== 'cmdPatrol' &&
            id !== 'cmdAttack' && id !== 'cmdBuild' && id !== 'cmdRepair' && id !== 'queueModifier')
          button.title = display
      }
    }
    const worker = label('builder', 'worker', 'F1')
    const idle = label('builder', 'idleWorker', 'F8')
    const workerButton = $('workerButton')
    if (workerButton) {
      const badge = workerButton.querySelector('kbd')
      if (badge) badge.textContent = worker
      const labelText = app.g?.hero?.type === BLUEPRINT ? 'Focus blueprint builder' : 'Select builder'
      workerButton.setAttribute('aria-label', labelText + ' (' + worker + ')')
      workerButton.title = labelText + ' (' + worker + ') · click to center'
    }
    const idleButton = $('idleWorker')
    if (idleButton) {
      const badge = idleButton.querySelector('kbd')
      if (badge) badge.textContent = idle
      idleButton.setAttribute('aria-label', 'Find idle builder (' + idle + ')')
      idleButton.title = 'Find idle builder (' + idle + ')'
    }
    setKey('cmdMove', 'builder', 'move', 'M', 'Move')
    setKey('cmdStop', 'builder', 'stop', 'S', 'Stop')
    setKey('cmdHold', 'builder', 'hold', 'H', 'Hold ground')
    setKey('cmdPatrol', 'builder', 'patrol', 'P', 'Patrol')
    setKey('cmdAttack', 'builder', 'attack', 'A', 'Attack')
    setKey('cmdBuild', 'builder', 'build', 'B', 'Build')
    setKey('cmdRepair', 'builder', 'repair', 'R', 'Repair')
    setKey('queueModifier', 'builder', 'queue', 'Shift', 'Queue orders', true)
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
    setBlueprintKey('blueprintWalk', 'walk', 'W', 'Walk tool: click the ground to move your blueprint builder')
    setBlueprintKey('blueprintCopy', 'copy', 'C', 'Copy a boxed layout', 'Ctrl+')
    setBlueprintKey('blueprintPaste', 'paste', 'V', 'Recall the latest copied layout', 'Ctrl+')
    setBlueprintKey('blueprintRotate', 'rotate', 'R', 'Rotate layout (Shift reverses)')
    setBlueprintKey('blueprintFlipH', 'flipH', 'H', 'Mirror layout horizontally')
    setBlueprintKey('blueprintFlipV', 'flipV', 'V', 'Mirror layout vertically')
    setBlueprintKey('blueprintUndo', 'undo', 'Z', 'Cancel unstarted ghosts from the last placement', 'Ctrl+')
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
    $('workerCommands').hidden = !workerSelected || app.menu === 'build'
    $('blueprintCommands').hidden = !blueprint
    $('blueprintQuickbar').hidden = !blueprint
    if (!blueprint && ($('blueprintStatus'))) $('blueprintStatus').hidden = true
    if (blueprint) renderBlueprintQuickbar(g)
    renderBlueprintMenu(g)
    updateBlueprintPreview()
    $('cmdBuild').disabled = noBuild || towerLimit(g) < 1
    $('cmdRepair').disabled = noBuild
    $('tools').hidden = !hero && !ranger
    $('tools').classList.toggle('ranger', ranger)
    $('towers').hidden = ranger || (!g.hero.active) || hero || !workerSelected || app.menu !== 'build' || noBuild
    $('selection').hidden = ranger || !placed.length
    $('actions').hidden = ranger || !placed.length || noBuild || (old && !mixedOld)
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
          ' · Tab cycles tower types · Ctrl+Q/R scopes to it'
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
    }
    for (const [index, button] of Array.from($('towers').children).entries()) {
      button.hidden = index >= towerLimit(g)
      button.disabled = button.hidden || ended() || !rules.towers[index]
      button.setAttribute('aria-pressed', app.tool === 'build' && app.type === index)
    }
    for (const [id, active] of [
      ['cmdMove', app.tool === 'move'], ['cmdStop', false], ['cmdHold', false], ['cmdPatrol', app.tool === 'patrol'],
      ['cmdAttack', app.tool === 'attack'], ['cmdBuild', app.tool === 'build' || app.menu === 'build'],
      ['cmdRepair', app.tool === 'repair'], ['queueModifier', !!app.queueModifier],
      ['blueprintWalk', !!app.blueprint?.walk], ['blueprintBuildings', app.menu === 'buildings'],
    ]) {
      const button = $(id)
      if (!button) continue
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    }
    $('blueprintClear').disabled = app.menu === 'buildings' ||
      !(app.blueprint?.hand || app.blueprint?.walk || app.blueprint?.copyBox)
    const undoButton = $('blueprintUndo')
    if (undoButton) undoButton.disabled = !app.blueprint?.undo
    const redoButton = $('blueprintRedo')
    if (redoButton) redoButton.disabled = !app.blueprint?.redo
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
        const total = ranger ? respawnTicks : rules.wave.respawn
        const percent = Math.round(Math.min(1, h.respawn / Math.max(1, total)) * 100)
        track.setAttribute('aria-valuenow', percent)
        track.setAttribute('aria-valuetext', Math.ceil(h.respawn / 20) + 's until ' + hero.name + ' respawns')
        $('respawnHudFill').style.width = percent + '%'
      }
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
    if (app.g) update()
  }

  return { setupSkillSlots, refreshCatalog, refreshKeyLabels, refreshMenu, manageTowers, select, deselect, selectItem, useItem: useSelectedItem, update, updateBlueprintPreview }
}
