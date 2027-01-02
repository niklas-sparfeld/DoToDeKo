// Builder role controls: Foreman selection/orders, tower commands, groups,
// relocate, repair/rush/build targeting and worker card shortcuts. Engineer
// area tools live in blueprint-ui.js; input owns event precedence.
import { planPreview, preview, relocatePreview } from './actions.js'
import { simpleTowerIndices, towerAllowed } from './expedition.js'
import { isAct1, act1Battlefield } from './act1.js'
import { position, maulBarracks } from './world.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { tradeFor, tradeLocked, isWatchWorld } from './watch-trades.js'
import { rules } from './config.js'
import { hostileMarcher } from './combat.js'
import { pickEnemy } from './camera.js'
import { SELECTION, createSelection, towerSelection } from './selection.js'
import { createGroups, cycleSubgroup, resolveGroup, storeGroup, towerTypes } from './groups.js'
import { WORKER, isBuilderType } from './builders.js'
import { matchesBinding, normalizeBindingCode } from './bindings.js'
import { t, content } from './i18n.js'

export function createBuilderControls(app, {
  view, send, update, toast, refused, ended, overWorld, priorityPayload,
  scopeKey, bindings, channel, focus, focusWorker, chooseWorker, applySelection,
  manageTowers,
}) {
  const { queueOrder, sendOrder, markLocalOrder, sendFollow, nearestUnitAtWorld,
    friendlyAtScreen, friendlyAtWorld } = channel
  const $ = (id) => document.getElementById(id)

  const builderActive = () => !!app.g && isBuilderType(app.g.hero?.type) && app.g.hero.active && !app.g.hero.remembered && !ended()
  const workerFocus = () => builderActive() && app.g.hero?.type === WORKER && app.selection?.kind === SELECTION.WORKER

  let groups = createGroups()
  let groupsKey = ''
  let lastGroupTap = { digit: null, at: 0 }
  function ensureGroups() {
    const key = scopeKey()
    if (key === groupsKey) return
    groupsKey = key
    groups = createGroups()
    lastGroupTap = { digit: null, at: 0 }
  }
  function resetGroups() {
    groups = createGroups()
    groupsKey = ''
    lastGroupTap = { digit: null, at: 0 }
  }

  function activeTowerType() {
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    const types = towerTypes(towers)
    if (!types.length) return null
    if (!types.includes(app.subgroupType)) app.subgroupType = types[0]
    return app.subgroupType
  }
  function cycleTowerSubgroup() {
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    if (towerTypes(towers).length < 2) return
    const current = activeTowerType()
    const next = cycleSubgroup(towers, current)
    app.subgroupType = next
    toast(t('input.subgroup', { name: content('tower', rules.towers[next]?.id, 'name', rules.towers[next]?.name ?? t('content.structure.tower.name')) }))
    update()
  }
  function selectedFocusTowers(scope = false) {
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    const type = scope ? activeTowerType() : null
    return type == null ? towers : towers.filter(t => t.type === type)
  }
  function focusTowerEntries(towers) {
    return towers.map(t => ({ id: t.id, i: t.i, type: t.type, level: t.level ?? 0 }))
  }
  function sendFocus(targetId = null, scope = false) {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return false
    if (targetId != null) {
      const unit = g.units.find(u => u.id === targetId)
      if (!unit || unit.remembered || (g.hero.side != null && !hostileMarcher(g.hero.side, unit))) return toast(t('input.chooseVisibleEnemy'))
    }
    const towers = selectedFocusTowers(scope)
    if (!towers.length) return false
    const payload = { towers: focusTowerEntries(towers) }
    if (targetId == null) payload.clear = true
    else payload.target = targetId
    send('focus', null, payload)
    update()
    return true
  }
  function armFocusTargeting() {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER ||
        app.selection?.kind !== SELECTION.TOWERS || !selectedFocusTowers().length) return
    if (app.tool === 'focus') {
      app.tool = null
      update()
      return
    }
    app.tool = 'focus'
    app.menu = null
    app.shiftPlaced = false
    update()
    toast(t('input.focusFire'))
  }
  function clearFocusSelection(scope = false) {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return
    if (!sendFocus(null, scope)) return
    toast(t('input.focusCleared'))
  }
  function resetRelocateState() {
    app.relocateTowerId = null
    app.relocatePreview = null
  }
  function toggleRelocate() {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    if (towers.length !== 1) return toast(t('input.selectOneCompleted'))
    const tower = g.towers.find(t => t.id === towers[0].id)
    if (!tower) return toast(t('error.chooseTower'))
    if (tower.fixed) return toast(t('error.fixedDevice'))
    if ((isIronwood(g) || isGatheringStorm(g)) && tower.weapon != null) return toast(t('error.combinedWeapon'))
    if (tower.building > 0) return toast(t('error.towerStillBuilding'))
    if (g.towerMove) return toast(t('error.towerMoveInProgress'))
    if (g.phase === 'play' && g.combatMoveUsed) return toast(t('error.noCombatMoves'))
    if (app.tool === 'relocate') {
      app.tool = null
      resetRelocateState()
      update()
      return
    }
    app.tool = 'relocate'
    app.relocateTowerId = tower.id
    app.relocatePreview = null
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    update()
    toast(t('input.relocateChoose'))
  }
  function sendRelocate(g, towerId, tile) {
    send('relocate', null, { id: towerId, i: tile })
    app.tool = null
    resetRelocateState()
    app.marquee = null
    update()
    toast(t('input.movingTower'))
  }
  function executeRelocateAt(g, tile) {
    if (!g || !app.online || ended()) return
    if (!Number.isInteger(app.relocateTowerId) || !Number.isInteger(tile)) {
      return toast(t('input.chooseLegalDestination'))
    }
    const preview = relocatePreview(g, g.hero, app.relocateTowerId, tile)
    if (preview.error) {
      app.relocatePreview = preview
      update()
      toast(preview.error)
      return
    }
    sendRelocate(g, app.relocateTowerId, tile)
  }
  function assignGroupSelection(digit, add) {
    ensureGroups()
    const result = storeGroup(groups, digit, app.selection, { seat: app.seat, add })
    if (!result.changed) return toast(t('input.selectBuilderOrTowers'))
    groups = result.groups
    toast(t(add ? 'input.groupUpdated' : 'input.groupStored', { digit }))
  }
  function recallGroupSelection(digit) {
    ensureGroups()
    const members = resolveGroup(groups[digit], app.g, app.seat)
    if (!members) return toast(t('input.groupEmpty', { digit }))
    if (members.barracks) applySelection(createSelection(SELECTION.BARRACKS))
    else if (members.worker != null) chooseWorker(app.seat)
    else applySelection(towerSelection(members.towers))
    const now = performance.now()
    const double = lastGroupTap.digit === digit && now - lastGroupTap.at <= 350
    lastGroupTap = { digit, at: now }
    if (!double) return
    if (members.barracks) focus(maulBarracks(app.g))
    else if (members.worker != null) focusWorker()
    else if (members.towers.length) focus(members.towers[0].i)
  }
  function runTowerAction(slot, scope = false) {
    if (slot === 1) return armFocusTargeting()
    if (slot === 2) return clearFocusSelection(scope)
    const kind = slot === 0 ? 'upgrade' : slot === 3 ? 'sell' : null
    if (!kind) return
    const type = scope ? activeTowerType() : null
    if (scope && type == null) return
    manageTowers(kind, type)
  }
  function centerSelection() {
    const g = app.g
    if (!g) return
    const selection = app.selection
    if (selection.kind === SELECTION.WORKER) return focusWorker()
    if (selection.kind === SELECTION.TOWERS && selection.towers.length) {
      const type = activeTowerType()
      const scoped = selection.towers.filter(tower => type == null || tower.type === type)
      const list = scoped.length ? scoped : selection.towers
      const u = list.reduce((sum, tower) => sum + (tower.i % g.width), 0) / list.length
      const v = list.reduce((sum, tower) => sum + Math.floor(tower.i / g.width), 0) / list.length
      view.focus(u, v)
      return
    }
    if (selection.kind === SELECTION.INSPECT) {
      const unit = g.units?.find(u => u.id === selection.inspectId)
      if (unit) {
        const [a, b] = position(unit, g)
        view.focus(a, b)
      }
    }
  }

  function placeBuildAt(e, g, i) {
    const queue = queueOrder(e)
    const armed = !!app.rushArmed
    const next = queue ? planPreview(g, i, app.type, g.hero) : preview(g, i, app.type, g.hero)
    if (typeof next === 'string') {
      refused(next, { kind: 'build', queue })
      return false
    }
    send('build', i, { type: app.type, queue, ...(armed ? { rush: true } : {}) })
    if (armed) {
      app.rushArmed = false
      toast(t(queue ? 'input.rushArmedQueued' : 'input.rushArmedBuilder'))
    }
    if (queue) {
      app.shiftPlaced = true
    } else {
      app.tool = null
      app.menu = null
      app.shiftPlaced = false
    }
    update()
    return true
  }
  function executeRepair(g, i) {
    const ally = g.allies.find(u => !u.remembered && u.structure && u.i === i)
    if (!ally || !ally.structure) return refused(t('error.chooseDamagedAlly'), { kind: 'repair' })
    if (ally.hp >= ally.max) return refused(t('input.structureNotDamaged'), { kind: 'repair' })
    sendOrder('repair', null, { id: ally.id })
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return true
  }
  function executeRushAt(e, g, i) {
    const tower = g.towers?.find(t => t.i === i)
    if (!tower || !(tower.building > 0) || tower.fixed ||
        (isAct1(g) && !act1Battlefield(g))) {
      refused(t('error.chooseUnfinishedTower'), { kind: 'rush' })
      return false
    }
    send('rush', null, { id: tower.id, queue: queueOrder(e) })
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return true
  }
  function executePending(e, g, i) {
    if (app.tool === 'build') return placeBuildAt(e, g, i)
    if (app.tool === 'repair') return executeRepair(g, i)
    if (app.tool === 'rush') return executeRushAt(e, g, i)
  }

  function rightClickWorld(point, i, e, { mini = false, world = null } = {}) {
    const g = app.g
    if (!g || ended() || !app.online) return false
    if (g.hero?.type === WORKER && app.selection?.kind === SELECTION.TOWERS) {
      const towerUnit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
      if (!towerUnit || towerUnit.remembered) return false
      sendFocus(towerUnit.id, e.ctrlKey)
      return 'focus'
    }
    if (!workerFocus()) return false
    const queue = queueOrder(e)
    const unit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit?.remembered) return false
    if (unit && g.hero?.side != null && !hostileMarcher(g.hero.side, unit)) return false
    const friendly = !unit
      ? (mini ? friendlyAtWorld(g, point) : friendlyAtScreen(g, e.clientX, e.clientY))
      : null
    const ally = g.allies?.find(u => !u.remembered && u.structure && (mini ? (() => {
      const [a, b] = position(u, g)
      return Math.hypot(a - point[0], b - point[1]) < 0.9
    })() : u.i === i))
    if (unit) { sendOrder('attack', null, { id: unit.id, queue }); markLocalOrder('attack', position(unit, g)) }
    else if (ally && ally.hp < ally.max) { sendOrder('repair', null, { id: ally.id }); markLocalOrder('repair', point) }
    else if (friendly) { sendFollow(friendly, queue); markLocalOrder('follow', point) }
    else if (i != null || !mini) { sendOrder('move', i, { a: point[0], b: point[1], nearest: true, queue }); markLocalOrder('move', point) }
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return unit ? 'attack' : (ally && ally.hp < ally.max) ? 'repair' : friendly ? 'follow' : (i != null || !mini) ? 'move' : false
  }

  function armRepair() {
    if (workerFocus() && !$('cmdRepair').disabled) setPending('repair')
  }
  function toggleRushCommand() {
    if (!workerFocus()) return
    if (app.tool === 'build' || app.rushArmed) {
      app.rushArmed = !app.rushArmed
      update()
      toast(t(app.rushArmed ? 'input.rushArmedNext' : 'input.rushDisarmed'))
      return
    }
    if (app.tool === 'rush') {
      app.tool = null
      update()
      return
    }
    app.tool = 'rush'
    app.menu = null
    app.shiftPlaced = false
    update()
    toast(t('input.rushChoose'))
  }
  function rushSelectedTower(e) {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    if (towers.length !== 1) return
    const tower = g.towers.find(t => t.id === towers[0].id)
    if (!tower) return
    send('rush', null, { id: tower.id, queue: queueOrder(e) })
    update()
  }
  let setPending = () => {}
  function setPendingHandler(fn) { setPending = fn }

  // Follow printed letters for builder letter commands (e.g. YXCV on QWERTZ),
  // while still accepting rebinding to any physical key code.
  function matchesCommandEvent(e, bcode, binding) {
    if (!binding) return false
    const normalized = normalizeBindingCode(binding)
    const letter = typeof e?.key === 'string' && e.key.length === 1 ? e.key.toUpperCase() : ''
    if (/^[A-Z]$/.test(letter) && /^Key[A-Z]$/.test(normalized))
      return normalized === 'Key' + letter
    return matchesBinding(bcode, binding)
  }
  function workerCommandKey(e, bcode) {
    const keys = bindings()
    if (!workerFocus() || e.altKey || e.ctrlKey || e.metaKey) return false
    for (let slot = 0; slot < 4; slot++) {
      if (matchesCommandEvent(e, bcode, keys.builder['tower' + slot])) return true
    }
    for (let slot = 0; slot < 2; slot++) {
      if (matchesCommandEvent(e, bcode, keys.builder['trade' + slot])) return true
    }
    return matchesCommandEvent(e, bcode, keys.builder.repair) ||
      matchesCommandEvent(e, bcode, keys.builder.rush)
  }
  function handleWorkerKey(e, bcode, g) {
    const keys = bindings()
    const tower = Array.from({ length: 4 }, (_, index) => index).find(index =>
      matchesCommandEvent(e, bcode, keys.builder['tower' + index]))
    if (tower >= 0) {
      e.preventDefault()
      const index = simpleTowerIndices()[tower]
      if (towerAllowed(g, index, g.hero?.player)) {
        const buttons = $('towers')?.children ?? []
        buttons[tower]?.click()
      }
      return
    }
    const trade = Array.from({ length: 2 }, (_, index) => index).find(index =>
      matchesCommandEvent(e, bcode, keys.builder['trade' + index]))
    if (trade >= 0) {
      e.preventDefault()
      const chosen = tradeFor(g, g.hero?.player)
      const buttons = $('tradeTowers')?.children ?? []
      if (chosen) buttons[trade]?.click()
      else if (isWatchWorld(g) && !tradeLocked(g, g.hero?.player))
        buttons[0]?.click()
    } else if (matchesCommandEvent(e, bcode, keys.builder.repair)) {
      e.preventDefault()
      armRepair()
    } else if (matchesCommandEvent(e, bcode, keys.builder.rush)) {
      e.preventDefault()
      toggleRushCommand()
    }
  }

  function bindButtons() {
    $('cmdRepair')?.addEventListener('click', armRepair)
    $('cmdRush')?.addEventListener('click', toggleRushCommand)
    $('rushTower')?.addEventListener('click', rushSelectedTower)
    $('relocateTower')?.addEventListener('click', toggleRelocate)
  }

  return {
    builderActive, workerFocus, activeTowerType, cycleTowerSubgroup, sendFocus,
    armFocusTargeting, clearFocusSelection, resetRelocateState, toggleRelocate,
    executeRelocateAt, assignGroupSelection, recallGroupSelection, runTowerAction,
    centerSelection, resetGroups, executeRepair, executePending, rightClickWorld,
    armRepair, toggleRushCommand, rushSelectedTower, setPendingHandler,
    workerCommandKey, handleWorkerKey, bindButtons,
  }
}
