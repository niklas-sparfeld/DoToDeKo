import { isSprengplatz, isTrenchworks } from './world-policy.js'
import { availableGold, personalGold, sharedGold } from './gold.js'
import {
  rules, waves, currentWave, waveSize, waveComposition, heroStats, heroAttackDamage, heroArmor,
  skill, skillDef, skillRank, skillRankLevel, levelOf, xpForLevel, xpScale, expectedLevel, laneGoldScale,
  heroSpeed, attackTiming,
  itemKind, itemTint, INVENTORY_SIZE,
} from './config.js'
import { lightHud } from './light-ui.js'
import { isForestBoard } from './world.js'
import { areaName, pending, towerAllowed, simpleTowerIndices, tradeTowerIndices } from './expedition.js'
import { towerDescription, skillLabel, skillInfo, towerCard, itemStats, itemCard } from './choices.js'
import { towerInfo, renderTowerInfo } from './towerInfo.js'
import { enemyInfo, renderEnemyInfo } from './enemyInfo.js'
import { skillIcons, towerIcons, itemIcons, skillIconKey, itemIconKey, svgWrap } from './icons.js'
import { renderStats, renderTip, statGrid, statChip } from './statView.js'
import { basicStatPages, normalizeBasicStatPage } from './hero-stats.js'
import { plannedBuilds, towerTotals } from './actions.js'
import { buildingCap, builtBuilds, partyBuildingCap } from './state.js'
import { isAct1, act1Battlefield, act1TeamUsage, act1OldTower } from './act1.js'
import { usesBuildingShares, buildingSlotUsage, slotUsageForScope } from './building-slots.js'
import { areas, renderSpawnSites } from './draft.js'
import { foundTreasures } from './explore.js'
import { itemAt } from './inventory.js'
import { playerColor, playerName } from './roster.js'
import { pingColor } from './ping.js'
import { respawnTicks } from './camp-map.js'
import { isGreatwood } from './greatwood-map.js'
import { deathProgressTotal } from './greatwood.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { inspectGatheringStormGroup } from './gathering-storm.js'
import { gatheringStormGroupInfo, renderArmyInfo } from './army-ui.js'
import { TOWER_PRIORITIES, towerAimed, towerPriority } from './tower-targeting.js'
import { tradeFor, tradeLocked, watchTrades } from './watch-trades.js'
import { threeWatchesNextGrant, threeWatchesRemaining } from './three-watches.js'
import { rookHudState } from './rook-ui.js'
import { teamPurse } from './rifle-skills.js'
import { createBlueprintHud } from './blueprint-ui.js'
import { SELECTION, noneSelection } from './selection.js'
import { BLUEPRINT, WORKER, builderName, isBlueprintType, isBuilderType } from './builders.js'
import { t as tr, content } from './i18n.js'
import { heroDisplayName, itemDisplayName, itemDisplayDescription, displayRole } from './roster.js'
import { createBuildsHud, resourceSlots } from './hud-builds.js'
import { createInventoryHud } from './hud-inventory.js'
import { createRecipeHud } from './recipe-ui.js'
import { createStatusHud } from './hud-status.js'
import { createConstructionHud } from './hud-construction.js'

export { resourceSlots }

const $ = (id) => document.getElementById(id)

export const actionKeys = 'qwer'

// Builds and updates all in-game HUD controls from the latest snapshot.
export function createHud(app, { send, toast, help, draft, drafting, openDraft, togglePing, itemDrag, reject }) {
  function refused(message, detail) {
    toast(message)
    reject?.(message, detail)
  }
  const ended = () => app.g.phase === 'lost'
  let rookPhaseSeen = null
  $('ping').onclick = () => togglePing?.()
  $('focusTarget')?.addEventListener('click', () => app.focusActions?.target())
  $('clearFocus')?.addEventListener('click', () => app.focusActions?.clear())
  $('enemyClose').onclick = () => {
    app.enemyId = null
    if (app.selection.kind === SELECTION.INSPECT) app.selection = noneSelection()
    update()
  }
  $('armyClose').onclick = () => {
    app.armyGroupId = null
    update()
  }
  let tip = null
  let lastLearn = { key: '', at: 0 }
  let lastSelfCast = { key: '', at: 0 }
  let buildsHovered = false
  let buildsFocused = false
  const constructionHud = createConstructionHud(app, {
    showTip, hideTip, openDraft, select, renderBlueprintQuickbar,
  })
  const blueprintHud = createBlueprintHud(app, {
    emptyButton: constructionHud.emptyCommandButton, showTip, hideTip, openDraft,
  })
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
  const buildsHud = createBuildsHud(app, { syncBuildsBreakdown })
  const inventoryHud = createInventoryHud(app, { send, refused, update, itemDrag, showTip, hideTip })
  const statusHud = createStatusHud(app)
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
        : towerCard(tip.index, app.g)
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
        if (!e.altKey && button.disabled) {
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
        if (!e.altKey) return
        e.preventDefault()
        $('tooltip').hidden = true
        send('skillInfo', null, { slot })
      }
      button.onclick = e => {
        if (e.altKey || button.disabled) return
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
      if (!cost || cost > availableGold(g, app.seat)) return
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
  function refreshMenu() {
    if (!app.g) return
    const g = app.g, online = app.online
    buildsHud.refreshBuilds(g)
    $('paused').hidden = !g.paused
    $('menuButton').disabled = !online
    $('menuButton').title = foundTreasures(g).map(entry => {
      const id = Object.keys(rules.exploration?.treasures ?? {}).find(key => rules.exploration.treasures[key] === entry)
      return id ? content('exploration', id, 'name', entry.name) : entry.name
    }).join(' · ')
    // Campaign restarts belong to results. Only the two practice grounds
    // support a local reset during play.
    $('restartGroup').hidden = !!g.encounter && !isSprengplatz(g) && !isTrenchworks(g)
    $('restart').disabled = !online
    const isEnded = ended()
    const retry = isEnded && (g.mode === 'journey' || isForestBoard(g))
    $('restartLabel').textContent = tr(retry ? 'menu.retryReveal' : 'menu.restart')
    const place = areaName(g) ?? areas[g.area] ?? 'Mosswood Pass'
    const restartHint = $('restartHint')
    const hint = retry
      ? isForestBoard(g)
        ? tr('hud.restoreWaveHint')
        : tr('hud.respawnKeepHint', { place })
      : tr('menu.restartHint')
    restartHint.textContent = isEnded ? hint : ''
    restartHint.hidden = !isEnded
    $('newRun').disabled = !online
    const pause = $('pauseGame')
    pause.disabled = !online || isEnded
    pause.dataset.paused = String(!!g.paused)
    $('pauseLabel').textContent = tr(g.paused ? 'menu.resume' : 'menu.pause')
  }

  function renderBlueprintQuickbar(g) {
    blueprintHud.render(g)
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
    host.setAttribute('aria-label', tr('hud.combatStatsAria', { page: page.label, key: keyLabel }))
    host.title = tr('hud.combatStatsTitle', { page: page.label, key: keyLabel })
  }

  function refreshShortcutLabels() {
    const label = (role, id, fallback) => app.bindingLabel?.(role, id) ?? fallback
    const setKey = (id, role, bindingId, fallback, keyText) => {
      const button = $(id)
      if (!button) return
      const key = label(role, bindingId, fallback)
      const badge = button.querySelector('kbd')
      if (badge) badge.textContent = key
      if (keyText) {
        const display = keyText(key)
        button.setAttribute('aria-label', display)
        button.title = display
      }
    }
    setKey('cmdRepair', 'builder', 'repair', 'R', key => tr('commands.repairAria', { key }))
    setKey('cmdRush', 'builder', 'rush', 'E', key => tr('commands.rushAria', { key }))
    const ping = $('ping')
    if (ping) {
      const key = label('common', 'ping', 'G')
      const badge = ping.querySelector('kbd')
      if (badge) badge.textContent = key
      ping.setAttribute('aria-keyshortcuts', key + ' Alt+F')
    }
    blueprintHud.refreshShortcutLabels(label)
  }

  const renderRecipes = createRecipeHud(app, send, update)
  let branchKey = ''
  let priorityKey = ''
  function renderBranchChoices(g, towers, online, locked) {
    const host = $('branchChoices')
    if (!host) return
    const eligible = (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && towers.length
      ? towers.filter(t => !t.fixed && !t.branch && rules.towers[t.type]?.branches?.length &&
          (t.level ?? 0) + 1 === rules.towers[t.type].levels.length)
      : []
    if (!eligible.length) {
      host.hidden = true
      branchKey = ''
      return
    }
    const type = eligible[0].type
    const same = eligible.every(t => t.type === type)
    const def = rules.towers[type]
    const key = JSON.stringify([eligible.length, same ? type : 'mixed',
      eligible.map(t => [t.id ?? t.i, t.level]), online, locked])
    host.hidden = false
    if (key === branchKey) return
    branchKey = key
    host.replaceChildren()
    if (!same) return
    for (const branch of def.branches ?? []) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'branch-choice'
      button.dataset.branch = branch.id
      button.disabled = !online || locked
      const name = content('branch', branch.id, 'name', branch.name)
      const desc = content('branch', branch.id, 'description', branch.description ?? '')
      const cost = branch.cost * eligible.length
      button.title = desc
      button.textContent = name + ' · ' + tr('common.goldShort', { amount: cost }) + ' — ' + desc
      button.setAttribute('aria-label', tr('tower.branchChoiceAria', {
        name, cost, description: desc,
      }))
      button.onclick = () => {
        if (!app.online || ended()) return
        const payload = {
          selection: eligible.map(t => [t.i, t.type, t.level]),
          branch: branch.id,
        }
        if (isBlueprintType(app.g.hero?.type)) {
          Object.assign(payload, {
            planner: true,
            phase: app.g.phase,
            amount: cost,
            towers: eligible.map(t => ({ id: t.id, i: t.i, type: t.type, level: t.level })),
          })
        }
        send('upgrade', null, payload)
      }
      host.append(button)
    }
  }

  function renderTargetPriorities(g, towers, online, locked) {
    const host = $('towerPriorities')
    if (!host) return
    const aimed = (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) ? towers.filter(t => towerAimed(g, t)) : []
    if (!aimed.length) {
      host.hidden = true
      priorityKey = ''
      return
    }
    const current = aimed.every(t => towerPriority(t) === towerPriority(aimed[0]))
      ? towerPriority(aimed[0]) : null
    const key = JSON.stringify([current, aimed.length, online, locked,
      aimed.map(t => [t.id ?? t.i, t.i, t.branch ?? ''])])
    host.hidden = false
    if (key === priorityKey) return
    priorityKey = key
    host.replaceChildren()
    for (const priority of TOWER_PRIORITIES) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'priority-choice' + (current === priority ? ' active' : '')
      button.dataset.priority = priority
      button.disabled = !online || locked
      button.setAttribute('aria-pressed', String(current === priority))
      const label = tr('tower.priority.' + priority)
      const title = tr('tower.priorityTitle.' + priority)
      button.textContent = label
      button.title = title
      button.setAttribute('aria-label', title)
      button.onclick = () => {
        if (!app.online || ended()) return
        send('priority', null, {
          towers: aimed.map(t => ({
            id: t.id, i: t.i, type: t.type, level: t.level, branch: t.branch ?? null,
          })),
          priority,
        })
      }
      host.append(button)
    }
  }

  function update() {
    if (!app.g) return
    refreshShortcutLabels()
    const g = app.g, hero = app.hero, online = app.online
    statusHud.updateRookBar(g)
    const ranger = g.hero.type === 'ranger'
    if (ranger || ended()) app.enemyId = null
    if (app.enemyId != null && !g.units.some((u) => u.id === app.enemyId && u.hp > 0)) {
      app.enemyId = null
      if (app.selection.kind === SELECTION.INSPECT) app.selection = noneSelection()
    }
    const inspectedGroup = app.armyGroupId != null && isGatheringStorm(g)
      ? inspectGatheringStormGroup(g, app.armyGroupId) : null
    if (app.armyGroupId != null && !inspectedGroup) app.armyGroupId = null
    const army = inspectedGroup ? gatheringStormGroupInfo(g, inspectedGroup) : null
    const armyPanel = $('armyInfo')
    if (armyPanel) {
      armyPanel.hidden = !army
      if (army) renderArmyInfo(armyPanel, army)
      else delete armyPanel.dataset.armyKey
    }
    const enemyUnit = app.enemyId != null ? g.units.find((u) => u.id === app.enemyId) : null
    const enemy = enemyUnit ? enemyInfo(g, enemyUnit) : null
    $('enemyInfo').hidden = !enemy || !!army
    if (enemy) renderEnemyInfo($('enemyInfo'), enemy)
    else delete $('enemyInfo').dataset.enemyKey
    if (ranger) hideTip()
    inventoryHud.refreshInventory(g, online)
    const playing = g.phase === 'play'
    drafting()
    refreshMenu()
    const wallet = availableGold(g, app.seat)
    $('gold').textContent = ranger ? teamPurse(g, g.hero.team ?? 0, app.seat) : wallet
    $('goldSplit').hidden = !!g.camp || g.mode === 'maul'
    $('ownGold').textContent = personalGold(g, app.seat)
    $('teamGold').textContent = sharedGold(g)
    if (constructionHud.towerButtonKey(g) !== constructionHud.key()) constructionHud.towerButtons()
    statusHud.updateBattle(g)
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
    $('workerCommands').hidden = !workerSelected
    $('tradeTowers').hidden = !workerSelected
    $('blueprintBar').hidden = !blueprint
    $('blueprintQuickbar').hidden = !blueprint
    if (blueprint) renderBlueprintQuickbar(g)
    $('cmdRepair').disabled = noBuild || !g.allies?.some(u => u.structure)
    $('tools').hidden = !hero
    $('towers').hidden = !workerSelected
    $('selection').hidden = ranger || !(placed.length || inspectedTower)
    $('selection').classList.toggle('readonly', !!inspectedTower && blueprint)
    $('actions').hidden = ranger || !placed.length || noBuild || (old && !mixedOld) || blueprint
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
      $('upgrade').disabled = locked || fixed || !cost || !online || wallet < cost
      const capped = placed.every(t => !rules.towers[t.type].levels[t.level + 1])
      const branchChoice = (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && placed.some(t => !t.branch &&
        (t.level ?? 0) + 1 === rules.towers[t.type].levels.length &&
        rules.towers[t.type]?.branches?.length)
      const price = locked ? ''
        : cost ? tr('common.goldShort', { amount: cost })
          : branchChoice ? tr('tower.specialize')
            : capped ? tr('tower.max') : tr('tower.locked')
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
        : branchChoice ? tr('hud.chooseSpecializationHint')
        : wallet < cost ? tr('error.needMoreGold', { amount: cost - wallet })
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
    const lockedOrders = ended() || (isGatheringStorm(g) && g.gatheringStorm.phase !== 'plan')
    renderBranchChoices(g, placed, online, lockedOrders)
    renderTargetPriorities(g, placed, online, lockedOrders)
    renderRecipes(g, builder)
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
    for (const host of [$('towers'), $('tradeTowers')]) {
      for (const [buttonIndex, button] of Array.from(host?.children ?? []).entries()) {
        if (button.dataset?.chooseTrade) {
          button.disabled = !online || ended()
          continue
        }
        if (button.dataset?.index == null) continue
        const index = Number(button.dataset.index)
        const unavailable = noBuild || !towerAllowed(g, index, g.hero?.player) || !rules.towers[index]
        button.classList.toggle('unavailable', unavailable)
        button.disabled = unavailable || ended()
        button.setAttribute('aria-label', unavailable ? tr('hud.planUnavailable') : button.dataset.description)
        button.setAttribute('aria-pressed', app.tool === 'build' && app.type === index)
      }
    }
    blueprintHud.sync(g, { noBuild, online, blueprint })
    for (const [id, active] of [
      ['cmdRepair', app.tool === 'repair'], ['cmdRush', app.tool === 'rush' || !!app.rushArmed],
    ]) {
      const button = $(id)
      if (!button) continue
      button.classList.toggle('active', active)
      button.setAttribute('aria-pressed', String(active))
    }
    const h = g.hero
    const name = heroDisplayName(h.type, heroStats(h).name)
    const maxHp = heroStats(h).hp
    const hp = h.active ? Math.max(0, Math.min(maxHp, h.hp ?? 0)) : 0
    const hpPercent = maxHp ? Math.round((hp / maxHp) * 100) : 0
    const builderHero = isBuilderType(h.type)
    const showBuilderHealth = builderHero && h.active && !h.respawn && hp > 0 && hp < maxHp
    $('vitals').hidden = !h.active
    $('builderHealth').hidden = !showBuilderHealth
    $('healthBar').hidden = !showBuilderHealth
    if (builderHero) {
      $('hpText').textContent = tr('common.hp', { hp, max: maxHp })
      $('hpFill').style.width = hpPercent + '%'
      $('hpFill').classList.toggle('low', hpPercent <= 30)
      $('healthBar').setAttribute('aria-valuenow', hpPercent)
      $('healthBar').setAttribute('aria-valuetext', tr('enemy.hpOf', { hp, max: maxHp }))
    }
    const heroHpTrack = $('heroHpTrack')
    if (heroHpTrack) {
      heroHpTrack.hidden = builderHero || !h.active
      $('heroHpText').textContent = tr('common.hp', { hp, max: maxHp })
      $('heroHpFill').style.width = hpPercent + '%'
      $('heroHpFill').classList.toggle('low', hpPercent <= 30)
      heroHpTrack.setAttribute('aria-valuenow', hpPercent)
      heroHpTrack.setAttribute('aria-valuetext', tr('enemy.hpOf', { hp, max: maxHp }))
    }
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
    const stance = ranger && h.hp > 0 && !h.respawn
      ? [h.crouch && tr('hud.crouched'), h.slow && tr('stats.slow')].filter(Boolean).join(' · ') : ''
    $('vitalsRole').hidden = !stance
    $('points').textContent = stance
    $('xpTrack').hidden = !isHero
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
    if (hero) for (const [slot, fallbackKey] of [...'QWER'].entries()) {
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
      if (canLearn) learn.textContent = '+' + h.points
      const baseName = content('skill', heroStats(h).skills?.[slot], 'name', base.name)
      learn.title = tr(rank ? 'hud.upgradeSkill' : 'hud.learnSkill', { name: baseName, key })
      learn.setAttribute('aria-label', tr(rank ? 'hud.upgradeSkillAria' : 'hud.learnSkillAria', { name: baseName, key }))
    }
    $('tools').setAttribute('aria-label', tr('hud.characterCommands', { name }))
    const roleButton = $('role')
    roleButton.disabled = !online || ended() || (!!g.camp && g.camp.winner != null)
    const roleText = !h.active ? tr('draft.deploy')
      : h.respawn < 0 ? tr('deploy.status.chooseCharacter')
      : h.respawn ? tr('hud.returningSeconds', { seconds: Math.ceil(h.respawn / 20) })
      : tr('hud.changeRole')
    roleButton.setAttribute('aria-label', roleText)
    roleButton.title = tr('hud.openDeployment')
    if (tip && !$('tooltip').hidden) paintTip()
  }

  function refreshKeyLabels() {
    constructionHud.towerButtons()
    if (app.g) update()
  }

  return {
    setupSkillSlots, refreshCatalog: constructionHud.refreshCatalog, refreshKeyLabels, refreshMenu,
    manageTowers, select, deselect, selectItem: inventoryHud.selectItem,
    useItem: inventoryHud.useSelectedItem, update,
  }
}
