import { evaluateBlueprint, planPreview, plannedBuilds, preview, relocatePreview } from './actions.js'
import { ruinFootprint, towerLimit } from './expedition.js'
import { isAct1, act1TowerActive } from './act1.js'
import { globalTile, worldCell, sectorStart, sectorEnd, position, x, y, H, boardTiles, boardHeight } from './world.js'
import { isHidden } from './explore.js'
import { skill, rules } from './config.js'
import { pickEnemy, localMinimapTransform, minimapFocus, resetMinimapView } from './camera.js'
import { actionKeys } from './hud.js'
import {
  angleDelta, isDoubleTap, isTap, pinchGeometry, pinchZoom, rememberTap, slopFor,
} from './gestures.js'
import {
  DEFAULT_SENSITIVITY, clampCursor, clampSensitivity, edgeIntent, inBounds, moveLogicalCursor,
  panCamera, resolveCamera,
} from './cursor.js'
import {
  SELECTION, boxFromPoints, boxSelection, doubleClickTowerSelection, inspectSelection,
  noneSelection, queueAllowed, screenPoint, towerInspectSelection, towerSelection, towersInBox, workerInBox,
  workerSelection,
} from './selection.js'
import {
  BINDING_GROUPS, assignBinding, bindingLabel, defaultBindings, eventKeyCode, matchesBinding,
  normalizeBindingCode, readBindings, writeBindings,
} from './bindings.js'
import {
  castModeLabel, castPressAction, cycleCastMode, readCastModes, writeCastModes,
} from './castmodes.js'
import {
  createGroups, cycleSubgroup, resolveGroup, storeGroup, towerTypes,
} from './groups.js'
import { baseStops, createAlertHistory, resolveFocusTarget, scopeAlerts, trackPingAlerts } from './camera-focus.js'
import { basicStatPages, nextBasicStatPage, normalizeBasicStatPage } from './hero-stats.js'
import { hasKeyboardFocus, isEditableTarget } from './keyboard.js'
import { WORKER, isBlueprintType, isBuilderType } from './builders.js'
import {
  MAX_BLUEPRINT_CELLS, addPatternHistory, createBlueprintLocalState, cyclePatternHistory,
  mirrorPattern, patternCellsAt, patternFromCells, resetBlueprintLocal, rotatePattern,
} from './blueprint.js'
import { blueprintCellsFor, blueprintCopyBox, extendStroke, engineerPlannerPreview } from './blueprint-ui.js'
import { quoteSale } from './planners.js'

// Keyboard, pointer and minimap controls. Every action goes through the same
// server-validated `send` path as the HUD buttons.
export function createInput(app, api) {
  const { view, send, update, deselect, selectItem, useItem, toast, focus, fit, togglePing, openMenu } = api
  app.blueprint = app.blueprint ?? createBlueprintLocalState()
  app.rushArmed = app.rushArmed ?? false
  app.relocateTowerId = app.relocateTowerId ?? null
  app.relocatePreview = app.relocatePreview ?? null
  app.relocatePending = app.relocatePending ?? null
  const $ = (id) => document.getElementById(id)
  const map = $('map'),
    mini = $('mini'),
    strip = $('route'),
    help = document.querySelector('dialog'),
    draft = $('deploy')
  const ended = () => app.g.phase === 'lost'
  const confineButton = $('confineCursor')
  const softwareCursor = $('softwareCursor')
  const RELEASE_KEY_STORAGE = 'bramblewatch.cursor.releaseKey.v1'
  const SENSITIVITY_STORAGE = 'bramblewatch.cursor.sensitivity.v1'
  const PREFERRED_STORAGE = 'bramblewatch.cursor.confine.v1'
  const FOLLOW_STORAGE = 'bramblewatch.camera.follow.v1'
  const viewLock = $('viewLock')
  const LOCK_POINTER_ID = 911
  const syntheticEvents = new WeakSet()
  const overheadActive = () => !!app.g && app.g.hero?.type !== 'ranger'
  function readSetting(key, fallback) {
    try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
  }
  function writeSetting(key, value) {
    try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch {}
  }
  function measureRect() {
    const r = map.getBoundingClientRect?.()
    if (r && r.width > 0 && r.height > 0) {
      return {
        left: r.left, top: r.top,
        right: r.left + Math.max(0, r.width - 1),
        bottom: r.top + Math.max(0, r.height - 1),
      }
    }
    const w = Math.max(1, view.w || innerWidth || 1), h = Math.max(1, view.h || innerHeight || 1)
    return { left: 0, top: 0, right: w - 1, bottom: h - 1 }
  }
  const c = {
    locked: false,
    pending: false,
    preferred: readSetting(PREFERRED_STORAGE, '') === '1',
    failure: '',
    sensitivity: clampSensitivity(readSetting(SENSITIVITY_STORAGE, String(DEFAULT_SENSITIVITY))),
    releaseKey: readSetting(RELEASE_KEY_STORAGE, 'Backquote'),
    rect: measureRect(),
    x: null,
    y: null,
    lastValid: null,
    inside: false,
    fresh: false,
    edgeIntent: { x: 0, y: 0 },
    hover: null,
    hoverChain: [],
    press: null,
    lastClick: null,
    bindRelease: false,
    bindBinding: null,
  }
  function elementAt(x, y) {
    const el = document.elementFromPoint(x, y)
    return el instanceof Element ? el : null
  }
  function overWorld() {
    if (!c.inside || !app.pointer) return false
    const el = elementAt(c.x, c.y)
    return !!el && el.id === 'map'
  }
  const PRIORITY_STORAGE = 'bramblewatch.attackMovePriority.v1'
  let bindings = readBindings(localStorage)
  let castModes = readCastModes(localStorage)
  let attackMovePriority = readSetting(PRIORITY_STORAGE, '') === 'cursor'
  const priorityPayload = () => attackMovePriority ? { priority: 'cursor' } : {}
  let groups = createGroups()
  let groupsKey = ''
  let lastGroupTap = { digit: null, at: 0 }
  let castHold = null
  let rotateHold = null
  let peekSlots = []
  let followLocked = readSetting(FOLLOW_STORAGE, '') === '1'
  let alertIndex = -1
  let baseIndex = -1
  let alertHistory = createAlertHistory()
  function setFollowButton() {
    if (!viewLock) return
    const key = bindings.common.follow ? bindingLabel(bindings.common.follow) : 'Unbound'
    viewLock.textContent = followLocked ? '◉' : '◎'
    viewLock.setAttribute('aria-pressed', String(followLocked))
    viewLock.setAttribute('aria-label', followLocked ? 'Stop camera follow' : 'Follow your character')
    viewLock.title = (followLocked ? 'Stop following your character' : 'Follow your character') + ' (' + key + ')'
  }
  function toggleFollowLock() {
    if (!overheadActive()) return
    followLocked = !followLocked
    writeSetting(FOLLOW_STORAGE, followLocked ? '1' : '')
    setFollowButton()
    if (followLocked) {
      const point = app.g?.hero
      if (point && Number.isFinite(point.a) && Number.isFinite(point.b)) view.focus(point.a, point.b)
      toast('Camera follow on · ' + bindingLabel(bindings.common.follow))
    } else toast('Camera free')
  }
  function groupsScopeKey() {
    const g = app.g
    return g ? [g.seed ?? '', g.mode, g.area, g.world ?? '', g.frontier ?? ''].join('|') : ''
  }
  function ensureGroups() {
    const key = groupsScopeKey()
    if (key === groupsKey) return
    groupsKey = key
    groups = createGroups()
    lastGroupTap = { digit: null, at: 0 }
  }
  function digitFromEvent(e) {
    const match = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '') || /^([0-9])$/.exec(e.key || '')
    return match ? match[1] : null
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
    toast('Subgroup · ' + (rules.towers[next]?.name ?? 'Tower'))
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
    toast('Focus fire · Choose a visible enemy')
  }
  function clearFocusSelection(scope = false) {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return
    if (!sendFocus(null, scope)) return
    toast('Focus cleared')
  }
  function resetRelocateState() {
    app.relocateTowerId = null
    app.relocatePreview = null
    app.relocatePending = null
  }
  function toggleRelocate() {
    const g = app.g
    if (!g || !app.online || ended() || g.hero?.type !== WORKER) return
    const towers = app.selection?.kind === SELECTION.TOWERS ? app.selection.towers : []
    if (towers.length !== 1) return toast('Select one completed tower')
    const tower = g.towers.find(t => t.id === towers[0].id)
    if (!tower) return toast('Choose a tower')
    if (tower.fixed) return toast('Fixed device')
    if (tower.building > 0) return toast('Tower is still building')
    if (isAct1(g) && !act1TowerActive(g, tower)) return toast('Towers in earlier lands stay on guard')
    if (g.towerMove) return toast('A tower move is already in progress')
    if (g.phase === 'play' && g.combatMoveUsed) return toast('No combat moves left this wave')
    if (app.tool === 'relocate') {
      app.tool = null
      resetRelocateState()
      update()
      return
    }
    app.tool = 'relocate'
    app.relocateTowerId = tower.id
    app.relocatePending = null
    app.relocatePreview = null
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    update()
    toast('Relocate · Choose a legal destination')
  }
  function sendRelocate(g, towerId, tile) {
    send('relocate', null, { id: towerId, i: tile })
    app.tool = null
    resetRelocateState()
    app.marquee = null
    update()
    toast('Moving tower · The builder will walk to it first')
  }
  function executeRelocateAt(g, tile) {
    if (!g || !app.online || ended()) return
    if (!Number.isInteger(app.relocateTowerId) || !Number.isInteger(tile)) {
      return toast('Choose a legal destination')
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
    if (!result.changed) return toast('Select your builder or towers first')
    groups = result.groups
    toast('Group ' + digit + (add ? ' updated' : ' stored'))
  }
  function recallGroupSelection(digit) {
    ensureGroups()
    const members = resolveGroup(groups[digit], app.g, app.seat)
    if (!members) return toast('Group ' + digit + ' has no available members')
    if (members.worker != null) chooseWorker(app.seat)
    else applySelection(towerSelection(members.towers))
    const now = performance.now()
    const double = lastGroupTap.digit === digit && now - lastGroupTap.at <= 350
    lastGroupTap = { digit, at: now }
    if (!double) return
    if (members.worker != null) focusOwnWorker()
    else if (members.towers.length) focus(members.towers[0].i)
  }
  function runTowerAction(slot, scope = false) {
    if (slot === 1) return armFocusTargeting()
    if (slot === 2) return clearFocusSelection(scope)
    const kind = slot === 0 ? 'upgrade' : slot === 3 ? 'sell' : null
    if (!kind) return
    const type = scope ? activeTowerType() : null
    if (scope && type == null) return
    api.manageTowers(kind, type)
  }
  function centerSelection() {
    const g = app.g
    if (!g) return
    const selection = app.selection
    if (selection.kind === SELECTION.WORKER) return focusOwnWorker()
    if (selection.kind === SELECTION.TOWERS && selection.towers.length) {
      const type = activeTowerType()
      const scoped = selection.towers.filter(tower => type == null || tower.type === type)
      const list = scoped.length ? scoped : selection.towers
      const u = list.reduce((sum, tower) => sum + x(tower.i, g.width), 0) / list.length
      const v = list.reduce((sum, tower) => sum + y(tower.i, g.width), 0) / list.length
      view.focus(u, v)
      return
    }
    if (selection.kind === SELECTION.INSPECT) {
      const unit = g.units?.find(u => u.id === selection.inspectId)
      if (unit) {
        const [a, b] = position(unit, g.width)
        view.focus(a, b)
      }
    }
  }
  function trackRecentAlerts() {
    if (!app.g) return
    trackPingAlerts(alertHistory, app.g.pings, groupsScopeKey(), 8)
  }
  function cycleRecentAlerts() {
    if (!app.g) return
    trackRecentAlerts()
    const alerts = scopeAlerts(alertHistory, groupsScopeKey())
    if (!alerts.length) return toast('No recent located alerts')
    alertIndex = (alertIndex + 1) % alerts.length
    const alert = alerts[alertIndex]
    view.focus(alert.a, alert.b)
  }
  function cycleBaseStops() {
    if (!app.g) return
    const stops = baseStops(app.g)
    if (!stops.length) return
    baseIndex = (baseIndex + 1) % stops.length
    focus(stops[baseIndex].tile)
  }
  function updatePointerSnapshot(e) {
    if (!c.inside) {
      app.pointer = null
      app.pointerOverWorld = false
      return
    }
    if (castHold) castHold.tappedPoint = null
    app.pointer = {
      clientX: c.x, clientY: c.y, pointerType: 'mouse',
      button: e?.button ?? 0, buttons: e?.buttons ?? 0,
      shiftKey: !!e?.shiftKey, ctrlKey: !!e?.ctrlKey, altKey: !!e?.altKey, metaKey: !!e?.metaKey,
    }
    app.pointerOverWorld = overWorld()
  }

  const builderActive = () => !!app.g && isBuilderType(app.g.hero?.type) && app.g.hero.active && !ended()
  const blueprintActive = () => builderActive() && isBlueprintType(app.g.hero?.type)
  const heroActive = () => !!app.g && app.hero && app.g.hero?.active && !ended()
  const workerFocus = () => builderActive() && app.g.hero?.type === WORKER && app.selection?.kind === SELECTION.WORKER
  const defaultTool = () => app.hero ? 'move' : null
  function hasPending() {
    if (!app.g) return false
    if (app.menu) return true
    return app.hero ? app.tool != null && app.tool !== 'move' : app.tool != null
  }
  function applySelection(next) {
    app.selection = next
    app.enemyId = next.kind === SELECTION.INSPECT ? next.inspectId : null
    app.subgroupType = next.kind === SELECTION.TOWERS ? next.towers[0]?.type ?? null : null
    castHold = null
    app.rushArmed = false
    resetRelocateState()
    app.tool = defaultTool()
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    update()
  }
  function chooseWorker(seat = app.seat) {
    applySelection(workerSelection(seat))
  }
  function chooseTowers(towers) {
    applySelection(towers?.length ? towerSelection(towers) : noneSelection())
  }
  function chooseInspect(id) {
    app.selection = inspectSelection(id)
    app.enemyId = id
    if (!app.hero) { app.tool = null; app.menu = null; app.shiftPlaced = false }
    update()
  }
  function chooseTowerInspect(id) {
    if (!Number.isInteger(id)) return
    app.selection = towerInspectSelection(id)
    app.enemyId = null
    if (!app.hero) { app.tool = null; app.menu = null; app.shiftPlaced = false }
    update()
  }
  function chooseNone() {
    applySelection(noneSelection())
  }
  function cancelPending() {
    castHold = null
    app.rushArmed = false
    if (app.menu) {
      app.menu = null
      app.tool = defaultTool()
      app.shiftPlaced = false
      update()
      return true
    }
    if (app.tool != null && (app.hero ? app.tool !== 'move' : true)) {
      if (app.tool === 'relocate') resetRelocateState()
      app.tool = defaultTool()
      app.shiftPlaced = false
      update()
      return true
    }
    return false
  }
  function focusOwnWorker() {
    const h = app.g?.hero
    if (!h || !isBuilderType(h.type) || !h.active || h.respawn) return
    if (h.i != null) focus(h.i)
  }
  function focusOwnHero() {
    const h = app.g?.hero
    if (!h || !Number.isFinite(h.a) || !Number.isFinite(h.b)) return
    view.focus(h.a, h.b)
  }
  function cycleHeroBasicStats() {
    const g = app.g, h = g?.hero
    if (!g || !h || ended()) return
    const pages = basicStatPages(g, h)
    if (!pages.length) return
    app.basicStatsPage = nextBasicStatPage(app.basicStatsPage, pages.length)
    const page = pages[normalizeBasicStatPage(app.basicStatsPage, pages.length)]
    const compact = $('combatStats').getClientRects?.().length === 0
    toast(compact ? page.stats.map(s => s.label + ' ' + s.value + (s.unit ?? '')).join(' · ')
      : 'Basic stats · ' + page.label)
    update()
  }
  function activeLand(g = app.g) {
    if (!g) return null
    return g.mode === 'journey' ? g.frontier : (g.depth ?? 1)
  }

  function blueprintTileAt(clientX, clientY) {
    const g = app.g
    if (!g) return null
    const world = view.world(clientX, clientY)
    const point = view.surfacePoint(...world, g)
    return { i: worldCell(g, ...point), point, world }
  }

  function blueprintHoverTile() {
    const g = app.g
    if (!g || !blueprintActive() || !app.pointer || !overWorld()) return null
    const world = view.world(app.pointer.clientX, app.pointer.clientY)
    const point = view.surfacePoint(...world, g)
    return worldCell(g, ...point)
  }

  function cancelBlueprintDrag() {
    const state = app.blueprint
    if (state?.drag) {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    if (state) state.preview = state.copyStart = null
    app.marquee = null
  }

  function clearPlannerTool() {
    const state = app.blueprint
    if (!state) return
    if (state.drag?.kind === 'blueprint-planner') {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    state.planner = null
    state.plannerStart = null
    state.plannerConfirm = null
    state.preview = null
    app.marquee = null
  }

  function resetPlannerSelection() {
    const state = app.blueprint
    if (!state) return
    if (state.drag?.kind === 'blueprint-planner') {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    state.plannerStart = null
    state.plannerConfirm = null
    state.preview = null
    app.marquee = null
  }

  function toggleBlueprintPlanner(kind) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return
    const state = app.blueprint
    cancelBlueprintDrag()
    if (state.planner === kind) {
      clearPlannerTool()
      update()
      toast('Tool cleared')
      return
    }
    clearPlannerTool()
    state.planner = kind
    state.hand = null
    state.walk = false
    state.copyBox = false
    state.copyStart = null
    state.previousHand = null
    state.plannerStart = null
    state.plannerConfirm = null
    update()
    toast(kind === 'removeGhosts' ? 'Remove ghosts · Click a ghost or drag a box'
      : kind === 'upgrade' ? 'Upgrade tool · Click a tower or drag a box'
      : 'Deconstruction · Click a tower or drag a box')
  }

  function configPlannerSale(preview, liveTowers) {
    const cells = liveTowers.map(t => ({ i: t.i, type: t.type, towerId: t.id }))
    return { ...preview, towers: liveTowers, cells, phase: app.g.phase }
  }

  function confirmPlannerSale(preview, confirmed = false) {
    const g = app.g
    const state = app.blueprint
    if (!g || !blueprintActive() || ended() || !app.online || !preview?.entries?.length) return
    if (confirmed && preview.entries) {
      const live = []
      for (const entry of preview.entries) {
        const tower = g.towers.find(t => t.id === entry.id)
        if (!tower || tower.i !== entry.i || tower.type !== entry.type || (tower.level ?? 0) !== entry.level) {
          resetPlannerSelection()
          if (state?.planner) state.preview = engineerPlannerPreview(g, state, preview.start, preview.end)
          update()
          toast('Selection changed · Sale refreshed')
          return
        }
        live.push(tower)
      }
      const fresh = quoteSale(g, live)
      if (g.phase !== preview.phase || fresh.sale !== preview.sale || fresh.loss !== preview.loss ||
          fresh.count !== preview.count || fresh.needsConfirm !== preview.needsConfirm) {
        const refreshed = configPlannerSale({
          ...preview, ...fresh, kind: 'planner', planner: 'sell', error: '',
        }, live)
        resetPlannerSelection()
        if (fresh.needsConfirm) {
          state.plannerConfirm = refreshed
          state.preview = refreshed
          update()
          toast('Sale changed · Review and confirm the updated amounts')
        } else {
          if (state?.planner) state.preview = engineerPlannerPreview(g, state, preview.start, preview.end)
          update()
          toast('Sale changed · Release again to sell')
        }
        return
      }
      preview = { ...preview, ...fresh, phase: g.phase }
    }
    send('sell', null, {
      towers: preview.entries, amount: preview.sale, loss: preview.loss,
      phase: preview.phase ?? g.phase, confirm: confirmed, planner: true,
    })
    toast('Selling ' + preview.count + ' tower' + (preview.count === 1 ? '' : 's') +
      ' · +' + preview.sale + 'g')
    clearPlannerTool()
    update()
  }

  function executePlannerSelection(g, kind, startI, endI) {
    const state = app.blueprint
    if (!g || !blueprintActive() || !state?.planner || ended()) return
    if (!app.online) return
    // A snapshot can arrive between the last preview and pointer release.
    // Keep the displayed IDs and quote so replacements never inherit a gesture.
    const shown = state.preview
    const preview = shown?.planner === kind && shown.start === startI && shown.end === endI
      ? shown : engineerPlannerPreview(g, state, startI, endI)
    if (!preview) return
    if (preview.error) {
      toast(preview.error)
      resetPlannerSelection()
      update()
      return
    }
    if (!preview.count) {
      toast(kind === 'removeGhosts' ? 'No ghosts selected'
        : kind === 'upgrade' ? 'No upgradable towers selected' : 'No towers selected')
      resetPlannerSelection()
      update()
      return
    }
    if (kind === 'removeGhosts') {
      send('blueprint', null, { action: 'cancel', ids: preview.ids })
      toast('Removing ' + preview.count + ' ghost' + (preview.count === 1 ? '' : 's'))
      resetPlannerSelection()
      update()
      return
    }
    if (preview.phase !== g.phase) {
      resetPlannerSelection()
      update()
      return toast('Wave changed · Select towers again')
    }
    if (kind === 'upgrade') {
      if (!preview.affordable) {
        toast('Need ' + preview.shortfall + ' more gold')
        resetPlannerSelection()
        update()
        return
      }
      send('upgrade', null, {
        towers: preview.entries, amount: preview.cost, phase: g.phase, planner: true,
      })
      toast('Upgrading ' + preview.count + ' tower' + (preview.count === 1 ? '' : 's') +
        ' · ' + preview.cost + 'g')
      resetPlannerSelection()
      update()
      return
    }
    if (kind === 'sell') {
      if (preview.needsConfirm) {
        state.plannerConfirm = configPlannerSale({ ...preview, confirm: true }, preview.towers)
        state.plannerStart = null
        state.preview = state.plannerConfirm
        update()
        toast('Confirm sale · +' + preview.sale + 'g refund, ' + preview.loss + 'g lost')
        return
      }
      confirmPlannerSale({ ...preview, phase: g.phase }, false)
    }
  }

  // Send changes immediately and refresh held directions. The server expires
  // stale input if a tab disconnects before it can send a release.
  const walkKeys = new Map()
  let walkRefresh = 0
  function sendBlueprintWalk() {
    if (!blueprintActive() || !app.online || app.g.hero.respawn) return
    const held = new Set(walkKeys.values())
    const dx = Number(held.has('right')) - Number(held.has('left'))
    const dy = Number(held.has('down')) - Number(held.has('up'))
    const [u, v] = view.ground(view.a, view.b)
    const [x, y] = view.ground(view.a + dx, view.b + dy)
    send('blueprintMove', null, { a: x - u, b: y - v })
    walkRefresh = performance.now() + 120
  }
  function releaseBlueprintWalk() {
    if (!walkKeys.size) return
    walkKeys.clear()
    sendBlueprintWalk()
  }

  function toggleBlueprintMenu() {
    if (!blueprintActive() || ended()) return
    if (app.menu === 'buildings') return closeBlueprintMenu()
    cancelBlueprintDrag()
    releaseBlueprintWalk()
    app.blueprint.previousHand = app.blueprint.hand
    app.blueprint.copyBox = false
    app.blueprint.walk = false
    app.blueprint.preview = null
    app.marquee = null
    app.menu = 'buildings'
    update()
  }

  function closeBlueprintMenu() {
    if (!blueprintActive() || app.menu !== 'buildings') return
    app.menu = null
    app.blueprint.hand = app.blueprint.previousHand
    app.blueprint.previousHand = null
    app.blueprint.preview = null
    update()
  }

  function equipBlueprintType(index) {
    if (!blueprintActive() || ended()) return
    const g = app.g
    if (!Number.isInteger(index) || index < 0 || index >= towerLimit(g) || !rules.towers[index]) return
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.hand = { kind: 'type', type: index }
    state.walk = false
    state.copyBox = false
    state.previousHand = null
    app.menu = null
    app.marquee = null
    state.preview = null
    update()
  }

  function toggleBlueprintWalk() {
    if (!blueprintActive() || ended()) return
    if (app.menu === 'buildings') closeBlueprintMenu()
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.walk = !state.walk
    state.copyBox = false
    state.copyStart = null
    state.preview = null
    app.marquee = null
    update()
    if (state.walk) toast('Walk tool · Click the ground to move the blueprint builder')
  }

  function pickOrClearBlueprint() {
    if (!blueprintActive() || ended() || app.menu === 'buildings') return
    const state = app.blueprint
    if (state.hand || state.walk || state.copyBox || state.drag || state.planner || state.plannerStart || state.plannerConfirm) {
      cancelBlueprintDrag()
      clearPlannerTool()
      state.hand = null
      state.walk = false
      state.copyBox = false
      state.copyStart = null
      state.previousHand = null
      state.preview = null
      app.marquee = null
      update()
      toast('Hand cleared')
      return
    }
    const g = app.g
    const tile = blueprintHoverTile()
    if (tile == null || isHidden(g, tile)) return
    const tower = g.towers.find(t => t.i === tile && !t.fixed)
    const plan = plannedBuilds(g).find(p => p.i === tile)
    const type = tower?.type ?? plan?.type
    if (!Number.isInteger(type) || type < 0 || type >= towerLimit(g) || !rules.towers[type]) return
    state.hand = { kind: 'type', type }
    state.walk = false
    state.copyBox = false
    state.preview = null
    update()
  }

  function startBlueprintCopy() {
    if (!blueprintActive() || ended() || app.menu === 'buildings') return
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.copyBox = true
    state.copyStart = null
    state.walk = false
    state.preview = null
    app.marquee = null
    update()
    toast('Copy layout · Select opposite tile corners')
  }

  function pasteBlueprintLatest() {
    if (!blueprintActive() || ended()) return
    const state = app.blueprint
    if (!state.history.length) return toast('No copied layout yet')
    if (app.menu === 'buildings') { app.menu = null; state.previousHand = null }
    cancelBlueprintDrag()
    clearPlannerTool()
    state.hand = { kind: 'layout', pattern: state.history[0].pattern }
    state.historyIndex = 0
    state.walk = false
    state.copyBox = false
    state.preview = null
    update()
    toast('Recalled layout · ' + state.hand.pattern.cells.length + ' cells')
  }

  function browseBlueprintHistory(delta) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return false
    const state = app.blueprint
    if (!state.history.length) return false
    if (state.history.length === 1) {
      if ('historyIndex' in state) state.historyIndex = 0
      cancelBlueprintDrag()
      clearPlannerTool()
      state.hand = { kind: 'layout', pattern: state.history[0].pattern }
      state.walk = false
      state.copyBox = false
      state.preview = null
      update()
      return true
    }
    cancelBlueprintDrag()
    clearPlannerTool()
    const next = cyclePatternHistory(state.history, state.historyIndex, delta)
    state.historyIndex = next.index
    state.hand = { kind: 'layout', pattern: next.pattern }
    state.walk = false
    state.copyBox = false
    state.preview = null
    update()
    toast('Layout ' + (next.index + 1) + '/' + state.history.length)
    return true
  }

  function transformBlueprintHand(fn) {
    if (!blueprintActive() || ended()) return
    const state = app.blueprint
    if (state.planner) clearPlannerTool()
    if (state.hand?.kind !== 'layout') {
      if (state.hand || state.walk || state.copyBox) toast('Copy or recall a layout first')
      return
    }
    state.hand = { kind: 'layout', pattern: fn(state.hand.pattern) }
    state.preview = null
    update()
  }

  function rotateBlueprintHand(turns) {
    transformBlueprintHand(pattern => rotatePattern(pattern, turns))
  }

  function mirrorBlueprintHand(axis) {
    transformBlueprintHand(pattern => mirrorPattern(pattern, axis))
  }

  function nextBlueprintRequestId() {
    const state = app.blueprint
    state.requestSerial = (Number.isInteger(state.requestSerial) ? state.requestSerial : 0) + 1
    return [
      app.seat ?? 0, app.g?.seed ?? 0, app.g?.epoch ?? 0, state.requestSerial,
      Math.floor(performance.now()),
    ].join('-')
  }

  function commitBlueprintCells(cells) {
    const g = app.g
    if (!g || !blueprintActive() || ended()) return null
    if (!app.online) return null
    if (!Array.isArray(cells) || !cells.length) return null
    if (cells.length > MAX_BLUEPRINT_CELLS) {
      toast('Layout too large (max ' + MAX_BLUEPRINT_CELLS + ' cells)')
      return null
    }
    const result = evaluateBlueprint(g, g.hero, cells)
    if (result.error) {
      toast(result.error)
      return null
    }
    if (!result.newCells.length) {
      toast('Nothing new to build')
      return null
    }
    const state = app.blueprint
    const requestId = nextBlueprintRequestId()
    const payload = {
      action: 'place', requestId, epoch: g.epoch, land: activeLand(g),
      cells: cells.map(({ i, type }) => ({ i, type })),
    }
    const previous = state.undo, redo = state.redo
    const record = { requestId }
    state.undo = record
    state.redo = null
    // Requests can resolve out of order. Restore only a confirmed predecessor.
    const sent = send('blueprint', null, { ...payload, receipt: true })
    record.ready = Promise.all([previous?.ready, sent]).then(([prior, reply]) => {
      if (reply?.cells.length) {
        record.cells = reply.cells
        return record
      }
      if (state.undo === record) {
        state.undo = prior ?? null
        state.redo = redo
        update()
      }
      return prior
    })
    state.preview = result
    update()
    return result
  }

  async function undoBlueprint() {
    if (!blueprintActive() || ended() || !app.online) return
    const state = app.blueprint, record = state.undo
    if (!record) return toast('Nothing to undo')
    if (record.canceling) return
    record.canceling = true
    await record.ready
    if (state.undo !== record) { record.canceling = false; return }
    const reply = await send('blueprint', null, {
      action: 'cancel', requestId: record.requestId, receipt: true,
    })
    record.canceling = false
    if (!reply || state.undo !== record) return
    // A tick, manual removal or teammate action can intervene before cancellation.
    const canceled = reply.cells
    const started = record.cells.filter(cell => app.g.towers.some(t =>
      t.i === cell.i && t.type === cell.type && t.owner === app.seat)).length
    state.redo = canceled.length ? { cells: canceled } : null
    state.undo = null
    state.preview = null
    update()
    toast('Canceled ' + canceled.length + ' unstarted · ' + started + ' started left intact')
  }

  function redoBlueprint() {
    if (!blueprintActive() || ended()) return
    const cells = app.blueprint.redo?.cells
    if (!cells?.length) return toast('Nothing to redo')
    commitBlueprintCells(cells)
  }

  function copyBlueprintBox(g, start, end) {
    const state = app.blueprint
    const box = blueprintCopyBox(g, start, end)
    if (!box) return
    const cells = [...box.cells.values()]
    state.copyBox = false
    state.copyStart = null
    app.marquee = null
    if (!cells.length) {
      state.preview = null
      update()
      toast('Nothing copied')
      return
    }
    if (cells.length > MAX_BLUEPRINT_CELLS) {
      state.preview = null
      update()
      toast('Layout too large to copy (max ' + MAX_BLUEPRINT_CELLS + ' cells)')
      return
    }
    const pattern = patternFromCells(cells, g.width)
    if (!pattern) {
      state.preview = null
      update()
      toast('Nothing copied')
      return
    }
    state.history = addPatternHistory(state.history, pattern)
    state.historyIndex = 0
    state.hand = { kind: 'layout', pattern }
    state.walk = false
    state.preview = null
    update()
    toast('Copied layout · ' + pattern.cells.length + ' cells')
  }

  function executeBlueprintWalk(e) {
    const g = app.g
    if (!g || !blueprintActive() || ended() || !app.online) return
    const tile = blueprintTileAt(e.clientX, e.clientY)
    send('move', tile.i, { a: tile.point[0], b: tile.point[1], nearest: true, queue: false })
    markLocalOrder('move', tile.point)
    app.blueprint.walk = false
    app.blueprint.preview = null
    update()
  }

  function startBlueprintPointer(e, g) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return false
    const state = app.blueprint
    if (state.planner) {
      const tile = blueprintTileAt(e.clientX, e.clientY).i
      capturePointer(map, e.pointerId)
      const drag = {
        id: e.pointerId, startI: tile, endI: tile,
        x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: 0,
        shift: !!e.shiftKey, kind: 'blueprint-planner',
      }
      state.plannerStart = null
      state.plannerConfirm = null
      if (Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g))
        state.preview = engineerPlannerPreview(g, state, tile, tile)
      app.drag = drag
      state.drag = drag
      app.marquee = null
      update()
      return true
    }
    if (state.copyBox) {
      const startI = blueprintTileAt(e.clientX, e.clientY).i
      if (startI == null || startI >= boardTiles(g)) return true
      capturePointer(map, e.pointerId)
      const drag = { id: e.pointerId, startI, kind: 'blueprint-copy' }
      app.drag = drag
      state.drag = drag
      state.preview = null
      app.marquee = null
      return true
    }
    if (state.walk) {
      capturePointer(map, e.pointerId)
      const drag = {
        id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: 0,
        shift: !!e.shiftKey, kind: 'blueprint-walk',
      }
      app.drag = drag
      state.drag = drag
      return true
    }
    if (!state.hand) return false
    const tile = blueprintTileAt(e.clientX, e.clientY)
    capturePointer(map, e.pointerId)
    const drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
      point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: 0,
      shift: !!e.shiftKey, kind: state.hand.kind === 'type' ? 'blueprint-paint' : 'blueprint-layout',
    }
    extendStroke(drag, tile.i, g.width, boardHeight(g))
    app.drag = drag
    state.drag = drag
    state.preview = null
    update()
    return true
  }

  function finishBlueprintPointer(e, drag) {
    const { g, blueprint: state } = app
    if (state.drag !== drag) return
    const validRelease = g && blueprintActive() && !ended() && elementAt(e.clientX, e.clientY) === map
    state.drag = null
    if (drag.kind === 'blueprint-planner') {
      app.marquee = null
      if (!validRelease) return update()
      const tile = blueprintTileAt(e.clientX, e.clientY).i
      const endI = Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g) ? tile : drag.endI
      if (!Number.isInteger(drag.startI) || !Number.isInteger(endI)) return update()
      return executePlannerSelection(g, state.planner, drag.startI, endI)
    }
    state.preview = null
    if (!validRelease) return
    if (drag.kind === 'blueprint-walk') return executeBlueprintWalk(e)
    const tile = blueprintTileAt(e.clientX, e.clientY).i
    if (tile == null || tile >= boardTiles(g)) return
    if (drag.kind === 'blueprint-copy') return copyBlueprintBox(g, drag.startI, tile)
    extendStroke(drag, tile, g.width, boardHeight(g))
    const result = blueprintCellsFor(g, { hand: state.hand, drag }, tile)
    if (result?.error) return toast(result.error)
    if (result) commitBlueprintCells(result.cells)
  }

  function blueprintWheel(e) {
    if (!blueprintActive() || !e.shiftKey) return false
    if (app.menu === 'buildings') return false
    if (!app.blueprint.history.length) return false
    const delta = e.deltaY < 0 ? -1 : 1
    return browseBlueprintHistory(delta)
  }

  function selectIdleWorker() {
    const h = app.g?.hero
    if (!h || h.type !== WORKER || !h.active || h.respawn) return
    if (h.orders?.length || h.destination || h.target != null || h.moving) return toast('No idle builder')
    chooseWorker(app.seat)
    focusOwnWorker()
  }
  function setPending(tool) {
    castHold = null
    app.tool = tool
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  let suspendHeld = false, suspendTimer = 0
  function startSuspend() {
    if (!heroActive() || suspendHeld) return
    if (!Number.isInteger(app.g.hero.type) || app.g.hero.type < 0) return
    stopSteer()
    suspendHeld = true
    app.suspend = true
    app.keys.add('j')
    send('suspend', null, { suspended: true, ticks: 20 })
    clearInterval(suspendTimer)
    suspendTimer = setInterval(() => {
      if (suspendHeld && app.g && app.online) send('suspend', null, { suspended: true, ticks: 20 })
      else stopSuspend()
    }, 500)
  }
  function stopSuspend() {
    const was = suspendHeld || app.suspend
    suspendHeld = false
    app.suspend = false
    app.keys.delete('j')
    clearInterval(suspendTimer)
    suspendTimer = 0
    if (was && app.hero && app.g && app.online) send('suspend', null, { suspended: false })
  }
  function heroStop() {
    stopSteer()
    castHold = null
    app.localOrder = null
    send('stop')
    app.tool = 'move'
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  function heroOneStepAttackMove() {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    if (!app.pointer || !overWorld()) return toast('Point at the map to attack-move')
    const world = view.world(app.pointer.clientX, app.pointer.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (i == null) return toast('Choose open ground')
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit) {
      send('attack', null, { id: unit.id, queue: false })
      markLocalOrder('attack', position(unit, g.width))
    } else {
      send('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() })
      markLocalOrder('move', point)
    }
    app.tool = 'move'
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  function heroPoint() {
    const i = worldCell(app.g, app.g.hero.a, app.g.hero.b)
    return { i, a: app.g.hero.a, b: app.g.hero.b }
  }
  function commitCast(i, data) {
    stopSteer()
    cancelPending()
    send('cast', i, data)
  }
  function smartCast(slot, tappedPoint) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const error = heroCastError(slot)
    if (error) return toast(error)
    const spell = skill(g.hero, slot)
    if (spell.shape === 'self') {
      const point = heroPoint()
      if (point.i != null) commitCast(point.i, { a: point.a, b: point.b, slot })
      return
    }
    const point = app.pointer && overWorld()
      ? view.surfacePoint(...view.world(app.pointer.clientX, app.pointer.clientY), g)
      : tappedPoint
    if (!point) return toast('Point at the map to cast')
    const i = worldCell(g, ...point)
    if (i == null) return toast('Point at the map to cast')
    const far = spell.shape !== 'line' &&
      Math.hypot(point[0] - g.hero.a, point[1] - g.hero.b) > spell.range
    commitCast(i, { a: point[0], b: point[1], slot, queue: false, approach: far })
  }
  function heroCastError(slot) {
    const button = $('cast' + slot)
    if (!button || !button.disabled) return ''
    if (button.classList.contains('cooling')) return 'Skill on cooldown'
    if (button.classList.contains('unlearned')) {
      const spell = app.g?.hero ? skill(app.g.hero, slot) : null
      return 'Learn ' + (spell?.name ?? 'that skill') + ' first'
    }
    if (button.classList.contains('locked')) {
      const spell = app.g?.hero ? skill(app.g.hero, slot) : null
      return spell?.name ? spell.name + ' is locked' : 'Skill locked'
    }
    return 'Skill unavailable'
  }
  function beginHeroCast(slot, bcode, e) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const spell = skill(g.hero, slot)
    const mode = castModes[slot] ?? 'normal'
    const action = castPressAction(mode, {
      shape: spell.shape, shift: !!e.shiftKey, alt: !!e.altKey, ctrl: !!e.ctrlKey,
    })
    if (action === 'learn') return send('learn', null, { slot })
    if (action === 'self') return selfCast(slot)
    if (action === 'quick') return smartCast(slot)
    const error = heroCastError(slot)
    if (error) return toast(error)
    castHold = action === 'hold' ? { slot, code: bcode } : null
    app.tool = slot
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  function selfCast(slot) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const error = heroCastError(slot)
    if (error) return toast(error)
    const point = heroPoint()
    if (point.i == null) return
    commitCast(point.i, { a: point.a, b: point.b, slot, self: true })
  }

  const mapPointers = new Map()
  let mapDrag = null, mapPinch = null, mapTap = null
  const miniPointers = new Map()
  let miniDrag = null, miniGesture = null, miniTap = null
  document.onkeydown = (e) => {
    if (isEditableTarget(e.target)) return
    if (hasKeyboardFocus(e.target) &&
        (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab' || e.key.startsWith('Arrow'))) return
    const bcode = eventKeyCode(e)
    if (e.key === 'Shift') app.keys.add('shift')
    const hKey = (e.key.toLowerCase() === 'h' || e.code === 'KeyH') && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey
    if (hKey && draft.open) {
      e.preventDefault()
      e.stopImmediatePropagation()
      draft.close()
      return
    }
    const g = app.g, hero = app.hero
    if (!g || $('journal').open || $('roads').open || help.open || draft.open || $('lobby').open || $('menu').open || $('profile').open || $('defeat').open || $('storyIntro').open) return
    if (g.hero.type === 'ranger') {
      if (hKey && !e.repeat) {
        e.preventDefault()
        $('role').click()
      }
      return
    }
    if (blueprintActive() && !e.ctrlKey && !e.altKey && !e.metaKey && app.menu !== 'buildings') {
      const direction = ['up', 'left', 'down', 'right'].find(id => matchesBinding(bcode, bindings.blueprint[id]))
      if (direction) {
        e.preventDefault()
        if (!e.repeat && !g.hero.respawn && !g.paused) {
          walkKeys.set(bcode, direction)
          app.blueprint.walk = false
          sendBlueprintWalk()
        }
        return
      }
    }
    if (!hero && !blueprintActive() && matchesBinding(bcode, bindings.builder.queue)) app.keys.add('queue')
    const raw = e.key.toLowerCase()
    const code = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase()
    if (e.altKey && !e.ctrlKey && !e.metaKey && (code === 'f' || raw === 'f' || raw === 'ƒ')) {
      e.preventDefault()
      if (!e.repeat) togglePing?.()
      return
    }
    const cameraMods = !e.altKey && !e.ctrlKey && !e.metaKey
    if (cameraMods && (matchesBinding(bcode, bindings.common.zoomIn) ||
        matchesBinding(bcode, bindings.common.zoomOut))) {
      e.preventDefault()
      view.zoom(view.z * (matchesBinding(bcode, bindings.common.zoomIn) ? 1.25 : 0.8))
      return
    }
    const rotateLeft = cameraMods && matchesBinding(bcode, bindings.common.rotateLeft)
    const rotateRight = cameraMods && matchesBinding(bcode, bindings.common.rotateRight)
    if (rotateLeft || rotateRight) {
      e.preventDefault()
      if (!e.repeat && !rotateHold) {
        rotateHold = { code: bcode, base: view.angle }
        view.rotate(view.angle + (rotateLeft ? Math.PI / 4 : -Math.PI / 4))
      }
      return
    }
    if (cameraMods && matchesBinding(bcode, bindings.common.follow)) {
      e.preventDefault()
      if (!e.repeat) toggleFollowLock()
      return
    }
    if (hero && matchesBinding(bcode, bindings.hero.center)) {
      e.preventDefault()
      app.keys.add('center')
      if (!e.repeat) focusOwnHero()
      return
    }
    if (!hero && matchesBinding(bcode, bindings.builder.worker)) {
      e.preventDefault()
      if (!e.repeat && builderActive()) {
        if (blueprintActive()) focusOwnWorker()
        else if (app.selection.kind === SELECTION.WORKER) focusOwnWorker()
        else chooseWorker(app.seat)
      }
      return
    }
    if (!hero && !blueprintActive() && matchesBinding(bcode, bindings.builder.idleWorker)) {
      e.preventDefault()
      if (!e.repeat && builderActive() && !blueprintActive()) selectIdleWorker()
      return
    }
    const k = actionKeys.includes(raw) ? raw : actionKeys.includes(code) ? code : raw
    const slot = actionKeys.indexOf(k)
    const heroSlot = hero
      ? [0, 1, 2, 3].findIndex(index => matchesBinding(bcode, bindings.hero['cast' + index]))
      : -1
    if (hero && heroSlot >= 0 && e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) beginHeroCast(heroSlot, bcode, e)
      return
    }
    if (hero && heroSlot >= 0 && e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) beginHeroCast(heroSlot, bcode, e)
      return
    }
    if (hero && heroSlot >= 0 && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) beginHeroCast(heroSlot, bcode, e)
      return
    }
    if (hero && e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey &&
        matchesBinding(bcode, bindings.hero.stats)) {
      e.preventDefault()
      if (!e.repeat) cycleHeroBasicStats()
      return
    }
    if (!hero && blueprintActive()) {
      const state = app.blueprint
      if (app.menu === 'buildings') {
        const digit = digitFromEvent(e)
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && digit && digit !== '0') {
          e.preventDefault()
          if (!e.repeat) equipBlueprintType(Number(digit) - 1)
          return
        }
        if (!e.repeat && matchesBinding(bcode, bindings.blueprint.menu)) {
          e.preventDefault()
          closeBlueprintMenu()
          return
        }
        if (!e.repeat && e.key === 'Escape') {
          e.preventDefault()
          closeBlueprintMenu()
          return
        }
        return
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.upgradePlanner)) {
          e.preventDefault()
          if (!e.repeat) toggleBlueprintPlanner('upgrade')
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.sellPlanner)) {
          e.preventDefault()
          if (!e.repeat) toggleBlueprintPlanner('sell')
          return
        }
      }
      if (!e.altKey && !e.metaKey && e.ctrlKey) {
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.removeGhosts)) {
          e.preventDefault()
          if (!e.repeat) toggleBlueprintPlanner('removeGhosts')
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.copy)) {
          e.preventDefault()
          if (!e.repeat) startBlueprintCopy()
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.paste)) {
          e.preventDefault()
          if (!e.repeat) pasteBlueprintLatest()
          return
        }
        if (matchesBinding(bcode, bindings.blueprint.undo)) {
          e.preventDefault()
          if (!e.repeat) {
            if (e.shiftKey) redoBlueprint()
            else undoBlueprint()
          }
          return
        }
      }
      if (!e.altKey && !e.metaKey && !e.ctrlKey) {
        if (matchesBinding(bcode, bindings.blueprint.rotate)) {
          e.preventDefault()
          if (!e.repeat) rotateBlueprintHand(e.shiftKey ? -1 : 1)
          return
        }
        if (!e.shiftKey) {
          if (matchesBinding(bcode, bindings.blueprint.menu)) {
            e.preventDefault()
            if (!e.repeat) toggleBlueprintMenu()
            return
          }
          const digit = digitFromEvent(e)
          if (digit != null && digit !== '0') {
            e.preventDefault()
            if (!e.repeat) equipBlueprintType(Number(digit) - 1)
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.pick)) {
            e.preventDefault()
            if (!e.repeat) pickOrClearBlueprint()
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.flipH)) {
            e.preventDefault()
            if (!e.repeat) mirrorBlueprintHand('x')
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.flipV)) {
            e.preventDefault()
            if (!e.repeat) mirrorBlueprintHand('y')
            return
          }
          if (e.key === 'Escape' && (state.hand || state.walk || state.copyBox || state.drag ||
              state.planner || state.plannerStart != null || state.plannerConfirm)) {
            e.preventDefault()
            if (!e.repeat) {
              cancelBlueprintDrag()
              clearPlannerTool()
              state.hand = null
              state.walk = false
              state.copyBox = false
              state.previousHand = null
              state.preview = null
              app.marquee = null
              update()
            }
            return
          }
        }
      }
    }
    if (!hero && (e.ctrlKey || e.altKey) && !e.metaKey &&
        matchesBinding(bcode, bindings.builder.centerSelection)) {
      e.preventDefault()
      if (!e.repeat) centerSelection()
      return
    }
    if (!hero && !e.altKey && !e.metaKey) {
      if (!e.ctrlKey && matchesBinding(bcode, bindings.builder.alerts)) {
        e.preventDefault()
        if (!e.repeat) cycleRecentAlerts()
        return
      }
      if (!e.ctrlKey && matchesBinding(bcode, bindings.builder.bases)) {
        e.preventDefault()
        if (!e.repeat) cycleBaseStops()
        return
      }
      const digit = digitFromEvent(e)
      if (!blueprintActive() && digit != null && (e.ctrlKey || e.shiftKey)) {
        e.preventDefault()
        if (!e.repeat) assignGroupSelection(digit, e.shiftKey)
        return
      }
      if (!blueprintActive() && !e.ctrlKey && !e.shiftKey && digit != null) {
        e.preventDefault()
        if (!e.repeat) recallGroupSelection(digit)
        return
      }
      if (e.ctrlKey && !e.shiftKey && app.selection.kind === SELECTION.TOWERS && (slot === 0 || slot === 2 || slot === 3)) {
        e.preventDefault()
        if (!e.repeat) runTowerAction(slot, true)
        return
      }
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (hero) {
      const allySlot = [0, 1, 2, 3].findIndex(index =>
        matchesBinding(bcode, bindings.hero['ally' + (index + 1)]))
      if (allySlot >= 0) {
        e.preventDefault()
        if (!peekSlots.includes(allySlot)) peekSlots.push(allySlot)
        return
      }
    }
    if (!e.repeat && matchesBinding(bcode, bindings.common.ping)) {
      e.preventDefault()
      togglePing?.()
      return
    }
    if (!e.repeat && matchesBinding(bcode, bindings.common.deployment)) {
      e.preventDefault()
      $('role').click()
      return
    }
    if (!e.repeat && matchesBinding(bcode, bindings.common.journal)) {
      e.preventDefault()
      if (!$('openBook').hidden) $('openBook').click()
      return
    }
    if (hero) {
      const itemSlot = [0, 1, 2, 3].findIndex(index =>
        matchesBinding(bcode, bindings.hero['item' + index]))
      if (itemSlot >= 0) {
        if (!e.repeat) useItem(itemSlot)
        return
      }
      if (matchesBinding(bcode, bindings.hero.useItem)) {
        if (!e.repeat) useItem()
        return
      }
      if (matchesBinding(bcode, bindings.hero.attackMove)) {
        e.preventDefault()
        if (!e.repeat) setPending('attackMove')
        return
      }
      if (matchesBinding(bcode, bindings.hero.attackMoveStep)) {
        e.preventDefault()
        if (!e.repeat) heroOneStepAttackMove()
        return
      }
      if (matchesBinding(bcode, bindings.hero.attackOnly)) {
        e.preventDefault()
        if (!e.repeat) setPending('attackOnly')
        return
      }
      if (matchesBinding(bcode, bindings.hero.stats)) {
        e.preventDefault()
        if (!e.repeat && !app.statsHeld) {
          app.statsHeld = true
          update()
        }
        return
      }
      if (matchesBinding(bcode, bindings.hero.stop)) {
        e.preventDefault()
        if (!e.repeat) heroStop()
        return
      }
      if (matchesBinding(bcode, bindings.hero.suspend)) {
        if (!e.repeat) startSuspend()
        return
      }
      if (e.key === ' ') {
        e.preventDefault()
        app.keys.add(' ')
        if (!e.repeat) focusOwnHero()
        return
      }
      if (e.key.startsWith('Arrow')) {
        app.arrows.add(e.key)
        e.preventDefault()
      }
      if (e.repeat) return
      if (k === 'escape') {
        if (cancelPending()) return
        if (app.selection.kind !== SELECTION.NONE || app.enemyId != null) return deselect()
        return openMenu?.()
      }
      if (heroSlot >= 0) {
        beginHeroCast(heroSlot, bcode, e)
        return
      }
      return
    }
    // Builder keyboard commands.
    if (e.key === 'Tab') {
      e.preventDefault()
      if (!e.repeat) cycleTowerSubgroup()
      return
    }
    if (e.key.startsWith('Arrow')) {
      app.arrows.add(e.key)
      e.preventDefault()
    }
    if (e.repeat) return
    if (k === 'escape') {
      if (cancelPending()) return
      if (app.selection.kind !== SELECTION.NONE || app.enemyId != null) return chooseNone()
      return openMenu?.()
    }
    if (!blueprintActive() && app.selection.kind === SELECTION.TOWERS && slot >= 0) {
      runTowerAction(slot)
      return
    }
    if (!blueprintActive() && app.g?.hero?.type === WORKER && app.selection.kind === SELECTION.TOWERS &&
        matchesBinding(bcode, bindings.builder.relocate)) {
      e.preventDefault()
      toggleRelocate()
      return
    }
    if (workerFocus()) {
      const tower = Array.from(actionKeys).findIndex((_, index) =>
        matchesBinding(bcode, bindings.builder['tower' + index]))
      if (tower >= 0) {
        e.preventDefault()
        if (tower < towerLimit(g)) $('towers').children[tower]?.click()
      } else if (matchesBinding(bcode, bindings.builder.repair)) {
        e.preventDefault()
        armRepair()
      } else if (matchesBinding(bcode, bindings.builder.rush)) {
        e.preventDefault()
        toggleRushCommand()
      } else if (matchesBinding(bcode, bindings.builder.queueToggle)) {
        e.preventDefault()
        toggleQueue()
      } else if (matchesBinding(bcode, bindings.builder.idleGrid)) {
        e.preventDefault()
        selectIdleWorker()
      } else if (matchesBinding(bcode, bindings.builder.stop)) {
        e.preventDefault()
        stopBuilder()
      }
    }
  }
  document.onkeyup = (e) => {
    const bcode = eventKeyCode(e)
    if (walkKeys.delete(bcode)) sendBlueprintWalk()
    if (app.hero) {
      if (matchesBinding(bcode, bindings.hero.center)) app.keys.delete('center')
      const allySlot = [0, 1, 2, 3].findIndex(index =>
        matchesBinding(bcode, bindings.hero['ally' + (index + 1)]))
      if (allySlot >= 0) peekSlots = peekSlots.filter(slot => slot !== allySlot)
      if (matchesBinding(bcode, bindings.hero.stats) && app.statsHeld) {
        app.statsHeld = false
        update()
      }
    }
    if (rotateHold && (matchesBinding(bcode, bindings.common.rotateLeft) ||
        matchesBinding(bcode, bindings.common.rotateRight))) {
      view.rotate(rotateHold.base)
      rotateHold = null
      return
    }
    if (castHold && matchesBinding(bcode, bindings.hero['cast' + castHold.slot])) {
      const hold = castHold
      castHold = null
      if (app.tool === hold.slot) {
        app.tool = 'move'
        app.menu = null
        app.shiftPlaced = false
        update()
        smartCast(hold.slot, hold.tappedPoint)
      }
    }
    if (app.hero && matchesBinding(bcode, bindings.hero.suspend)) stopSuspend()
    if (matchesBinding(bcode, bindings.builder.queue)) app.keys.delete('queue')
    if (app.shiftPlaced && workerFocus() && app.tool === 'build' &&
        (matchesBinding(bcode, bindings.builder.queue) ||
          (e.key === 'Shift' && normalizeBindingCode(bindings.builder.queue) === 'Shift'))) {
      app.shiftPlaced = false
      app.tool = null
      app.menu = null
      update()
    }
    app.arrows.delete(e.key)
    app.keys.delete(e.key.toLowerCase())
  }
  function clearPointers() {
    mapPointers.clear()
    miniPointers.clear()
    mapDrag = mapPinch = mapTap = null
    miniDrag = miniGesture = miniTap = null
    miniPan = null
    if (miniRotate) miniRotate = null
    stripPointer = null
    app.pointer = app.drag = null
    app.pointerOverWorld = false
    app.minimapDrag = false
    app.stripDrag = false
    app.marquee = null
    stopSteer()
  }
  window.onblur = () => {
    if (typeof clearTransient === 'function') clearTransient('blur')
    else { app.keys.clear(); app.arrows.clear(); clearPointers() }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && typeof clearTransient === 'function') clearTransient('hidden')
  })
  map.onwheel = (e) => {
    e.preventDefault()
    if (blueprintActive() && app.menu === 'buildings') return
    if (blueprintWheel(e)) return
    view.zoom(view.z * Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0018), e.clientX, e.clientY)
  }
  // Builder Shift queues; the visible Queue modifier helps browsers that
  // reserve Shift-right-click. Hero commands never append.
  function queueOrder(e) {
    const shiftQueues = normalizeBindingCode(bindings.builder.queue) === 'Shift' && !!e.shiftKey
    return queueAllowed('builder', shiftQueues, app.queueModifier || app.keys.has('queue'))
  }
  function promoteMapPointer() {
    const rem = [...mapPointers.values()][0]
    if (!rem) {
      mapDrag = null
      app.drag = null
      return
    }
    mapDrag = {
      angle: null,
      id: rem.id,
      x: rem.x,
      y: rem.y,
      startX: rem.x,
      startY: rem.y,
      startTime: performance.now(),
      point: view.ground(...view.world(rem.x, rem.y)),
      moved: true,
      pointerType: rem.pointerType,
    }
    app.drag = mapDrag
  }
  function removeMapPointer(id) {
    if (!mapPointers.has(id)) return
    mapPointers.delete(id)
    if (mapPinch && (mapPinch.a === id || mapPinch.b === id)) {
      mapPinch = null
      promoteMapPointer()
    } else if (mapDrag?.id === id) promoteMapPointer()
  }
  let steer = null, steerTimer = 0
  function markLocalOrder(kind, point) {
    if (!point) return
    app.localOrder = { kind, a: point[0], b: point[1], until: performance.now() + 900 }
  }
  function stopSteer() {
    steer = null
    clearTimeout(steerTimer)
    steerTimer = 0
  }
  function startSteer(point, i) {
    if (!app.hero) return
    stopSteer()
    steer = { a: point[0], b: point[1], i, at: performance.now() }
  }
  function flushSteer() {
    clearTimeout(steerTimer)
    steerTimer = 0
    if (!steer || !app.hero || ended() || !app.online || !overWorld()) {
      stopSteer()
      return
    }
    const now = performance.now()
    const wait = 75 - (now - steer.at)
    if (wait > 0) {
      steerTimer = setTimeout(flushSteer, wait)
      return
    }
    steer.at = now
    markLocalOrder('move', [steer.a, steer.b])
    send('move', steer.i, { a: steer.a, b: steer.b, nearest: true, queue: false })
  }
  function sendFollow(target, queue = false) {
    if (!target) return
    const follow = target.kind === 'party' ? { player: target.player } : { id: target.id }
    send('follow', null, { follow, queue })
  }
  function friendlyAtScreen(g, clientX, clientY) {
    let best = null, bestDistance = Math.max(25, 17 * view.z)
    for (const p of g.party ?? []) {
      if (p.player === app.seat || !p.active || p.respawn || !(p.hp > 0) || !Number.isFinite(p.a)) continue
      const point = screenPoint(view, p.a, p.b, 0.45)
      const d = Math.hypot(clientX - point[0], clientY - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'party', player: p.player } }
    }
    for (const u of g.allies ?? []) {
      if (!(u.hp > 0)) continue
      const [a, b] = position(u, g.width)
      const point = screenPoint(view, a, b, u.structure ? 0.8 : 0.45)
      const d = Math.hypot(clientX - point[0], clientY - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'ally', id: u.id } }
    }
    return best
  }
  function friendlyAtWorld(g, point) {
    let best = null, bestDistance = 1.05
    for (const p of g.party ?? []) {
      if (p.player === app.seat || !p.active || p.respawn || !(p.hp > 0)) continue
      const d = Math.hypot(p.a - point[0], p.b - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'party', player: p.player } }
    }
    for (const u of g.allies ?? []) {
      if (!(u.hp > 0)) continue
      const [a, b] = position(u, g.width)
      const d = Math.hypot(a - point[0], b - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'ally', id: u.id } }
    }
    return best
  }
  function updateSteerFromPointer(x, y) {
    if (!steer) return
    if (!app.hero || ended() || !app.online || !overWorld()) {
      stopSteer()
      return
    }
    const g = app.g
    if (!g) return stopSteer()
    const world = view.world(x, y)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (i == null) return
    if (Math.hypot(point[0] - steer.a, point[1] - steer.b) < 0.55) return
    steer.a = point[0]
    steer.b = point[1]
    steer.i = i
    flushSteer()
  }
  function nearestUnitAtWorld(g, point) {
    let best = null, bestDistance = 0.85
    for (const u of g.units) {
      if (!(u.hp > 0)) continue
      const [a, b] = position(u, g.width)
      const d = Math.hypot(a - point[0], b - point[1])
      if (d < bestDistance) {
        bestDistance = d
        best = u
      }
    }
    return best
  }
  function clickHitsWorker(e, g) {
    const h = g?.hero
    if (!h || !isBuilderType(h.type) || !h.active || h.respawn || !Number.isFinite(h.a)) return false
    const point = screenPoint(view, h.a, h.b, 0.45)
    return Math.hypot(e.clientX - point[0], e.clientY - point[1]) <= Math.max(18, 12 * view.z)
  }
  function placeBuildAt(e, g, i) {
    const queue = queueOrder(e)
    const armed = !!app.rushArmed
    const next = queue ? planPreview(g, i, app.type, g.hero) : preview(g, i, app.type, g.hero)
    if (typeof next === 'string') {
      toast(next)
      return false
    }
    send('build', i, { type: app.type, queue, ...(armed ? { rush: true } : {}) })
    if (armed) {
      app.rushArmed = false
      toast(queue ? 'Rush armed · The queued tower will be rushed on placement'
        : 'Rush armed · Builder will rush this tower')
    }
    if (queue) {
      if (e.shiftKey || app.keys.has('queue')) app.shiftPlaced = true
    } else {
      app.tool = null
      app.menu = null
      app.shiftPlaced = false
    }
    update()
    return true
  }
  function executeRepair(g, i) {
    const ally = g.allies.find(u => u.structure && u.i === i)
    if (!ally || !ally.structure) return toast('Choose a damaged allied structure')
    if (ally.hp >= ally.max) return toast('That structure is not damaged')
    send('repair', null, { id: ally.id })
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return true
  }
  function executeRushAt(e, g, i) {
    const tower = g.towers?.find(t => t.i === i)
    if (!tower || !(tower.building > 0) || tower.fixed ||
        (isAct1(g) && !act1TowerActive(g, tower))) {
      toast('Choose an unfinished tower')
      return false
    }
    send('rush', null, { id: tower.id, queue: queueOrder(e) })
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return true
  }
  function executeBuilderPending(e, g, i) {
    if (app.tool === 'build') return placeBuildAt(e, g, i)
    if (app.tool === 'repair') return executeRepair(g, i)
    if (app.tool === 'rush') return executeRushAt(e, g, i)
  }
  function executeHeroPending(e, g, point, i, world, unit, { mini = false } = {}) {
    if (app.tool === 'attackOnly') {
      const target = unit ?? (mini ? nearestUnitAtWorld(g, point)
        : pickEnemy(g.units, world, view.z, g.party, g, view))
      if (target) send('attack', null, { id: target.id, queue: false })
      app.tool = 'move'
      app.menu = null
      update()
      return true
    }
    if (app.tool === 'attackMove') {
      const target = unit ?? (mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view))
      if (target) send('attack', null, { id: target.id, queue: false })
      else if (i != null) send('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() })
      app.tool = 'move'
      app.menu = null
      update()
      return true
    }
    if (Number.isInteger(app.tool)) {
      // Only keyup may commit an indicator cast. A map click is consumed.
      if (castHold?.slot === app.tool) {
        if (e.pointerType !== 'mouse') castHold.tappedPoint = point
        return true
      }
      if (i == null) return false
      commitCast(i, { a: point[0], b: point[1], slot: app.tool, queue: false })
      return true
    }
    return false
  }
  function rightClickWorld(point, i, e, { mini = false, world = null } = {}) {
    const g = app.g, hero = app.hero
    if (!g || ended() || !app.online) return false
    if (hero) {
      const unit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
      const friendly = !unit && !e.shiftKey
        ? (mini ? friendlyAtWorld(g, point) : friendlyAtScreen(g, e.clientX, e.clientY))
        : null
      if (e.shiftKey) {
        if (unit) { send('attack', null, { id: unit.id, queue: false }); markLocalOrder('attack', position(unit, g.width)) }
        else if (i != null) { send('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() }); markLocalOrder('move', point) }
      } else if (unit) { send('attack', null, { id: unit.id, queue: false }); markLocalOrder('attack', position(unit, g.width)) }
      else if (friendly) { sendFollow(friendly, false); markLocalOrder('follow', point) }
      else if (i != null) { send('move', i, { a: point[0], b: point[1], nearest: true, queue: false }); markLocalOrder('move', point) }
      app.tool = 'move'
      app.menu = null
      app.shiftPlaced = false
      update()
      return unit ? 'attack' : friendly ? 'follow' : i != null ? 'move' : false
    }
    if (app.g.hero?.type === WORKER && app.selection?.kind === SELECTION.TOWERS) {
      const towerUnit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
      if (!towerUnit) return false
      sendFocus(towerUnit.id, e.ctrlKey)
      return 'focus'
    }
    if (!workerFocus()) return false
    const queue = queueOrder(e)
    const unit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
    const friendly = !unit
      ? (mini ? friendlyAtWorld(g, point) : friendlyAtScreen(g, e.clientX, e.clientY))
      : null
    const ally = g.allies?.find(u => u.structure && (mini ? (() => {
      const [a, b] = position(u, g.width)
      return Math.hypot(a - point[0], b - point[1]) < 0.9
    })() : u.i === i))
    if (unit) { send('attack', null, { id: unit.id, queue }); markLocalOrder('attack', position(unit, g.width)) }
    else if (ally && ally.hp < ally.max) { send('repair', null, { id: ally.id }); markLocalOrder('repair', point) }
    else if (friendly) { sendFollow(friendly, queue); markLocalOrder('follow', point) }
    else if (i != null || !mini) { send('move', i, { a: point[0], b: point[1], nearest: true, queue }); markLocalOrder('move', point) }
    app.tool = null
    app.menu = null
    app.shiftPlaced = false
    update()
    return unit ? 'attack' : (ally && ally.hp < ally.max) ? 'repair' : friendly ? 'follow' : (i != null || !mini) ? 'move' : false
  }
  function sendPingPoint(point, g = app.g, { requireCell = true, kind = 'alert' } = {}) {
    if (!g || ended() || !app.online) return false
    if (!Number.isFinite(point?.[0]) || !Number.isFinite(point?.[1])) return false
    const i = worldCell(g, ...point)
    if (requireCell && i == null) {
      toast('Ping inside the map')
      return false
    }
    send('ping', null, {
      a: Math.max(0, Math.min(g.width - 1, point[0])),
      b: Math.max(-view.margin, Math.min(boardHeight(g) - 1 + view.margin, point[1])),
      ...(kind === 'caution' ? { pingKind: 'caution' } : {}),
    })
    return true
  }
  function handleRightClick(e) {
    const g = app.g
    if (!g || ended()) return
    if (blueprintActive()) {
      if (app.menu === 'buildings') return
      const state = app.blueprint
      if (state.planner || state.plannerStart != null || state.plannerConfirm ||
          state.drag?.kind === 'blueprint-planner') {
        cancelBlueprintDrag()
        clearPlannerTool()
        stopSteer()
        update()
        return
      }
      if (state.copyBox || state.drag) {
        cancelBlueprintDrag()
        state.copyBox = false
        state.copyStart = null
        update()
        return
      }
      const tile = blueprintTileAt(e.clientX, e.clientY)
      if (tile.i != null && app.online) {
        const own = (g.blueprintJobs ?? []).find(job => job && job.i === tile.i && job.player === app.seat)
        if (own) {
          send('blueprint', null, { action: 'remove', i: tile.i, jobId: own.id })
          return
        }
        if (!state.hand && !state.walk && g.allies.some(u => u.structure && u.i === tile.i && u.hp < u.max))
          return executeRepair(g, tile.i)
      }
      stopSteer()
      return
    }
    if (hasPending()) {
      cancelPending()
      stopSteer()
      return
    }
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    const result = rightClickWorld(point, i, e, { world })
    if (app.hero && result === 'move' && !e.shiftKey) startSteer(point, i)
    else stopSteer()
  }
  map.onpointerdown = (e) => {
    view.cancelGuide()
    const g = app.g, hero = app.hero
    if (blueprintActive() && app.menu === 'buildings') return
    if (e.pointerType === 'mouse') {
      if (e.button === 2) {
        e.preventDefault()
        if (app.drag) {
          if (app.drag.kind === 'blueprint-planner') {
            cancelBlueprintDrag()
            clearPlannerTool()
            update()
          }
          return
        }
        handleRightClick(e)
        return
      }
      if (e.button === 1) e.preventDefault()
      if (e.button !== 0 && e.button !== 1) return
      if (app.drag) return
      if (e.button === 0 && app.tool !== 'ping' && blueprintActive() && app.blueprint.copyBox) {
        e.preventDefault()
        startBlueprintPointer(e, g)
        return
      }
      if (e.button === 0 && (e.altKey || e.ctrlKey) && !e.metaKey &&
          g && app.online && !ended()) {
        e.preventDefault()
        const point = view.surfacePoint(...view.world(e.clientX, e.clientY), g)
        if (!hero && !blueprintActive() && e.ctrlKey && !e.altKey && !e.shiftKey && !hasPending()) {
          const i = worldCell(g, ...point)
          const tower = g.towers.find(t => t.i === i)
          if (tower) {
            mapTap = null
            applySelection(doubleClickTowerSelection(g, tower, view, noneSelection()))
            return
          }
        }
        sendPingPoint(point, g, {
          kind: e.ctrlKey ? 'caution' : 'alert',
        })
        return
      }
      if (e.button === 0 && !e.altKey && !e.ctrlKey && !e.metaKey && blueprintActive() &&
          startBlueprintPointer(e, g))
        return
      capturePointer(map, e.pointerId)
      const base = {
        id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: e.button,
        shift: e.shiftKey,
      }
      if (e.button === 1) {
        app.drag = {
          ...base,
          kind: e.altKey ? 'rotate' : 'pan',
          angle: e.altKey ? view.angle : null,
          tilt: e.altKey ? view.tilt : null,
        }
      } else {
        const pending = hero || app.tool != null || !!app.menu
        app.drag = { ...base, kind: pending ? 'click' : 'marquee', angle: null }
      }
      return
    }
    // Touch and pen: track up to two pointers for tap, drag and pinch.
    if (!g || e.button !== 0 || mapPointers.size >= 2) return
    app.pointer = null
    if (castHold) castHold.tappedPoint = null
    capturePointer(map, e.pointerId)
    mapPointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, pointerType: e.pointerType })
    if (mapPointers.size === 1) {
      mapDrag = {
        angle: null,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        point: view.ground(...view.world(e.clientX, e.clientY)),
        moved: false,
        pointerType: e.pointerType,
      }
      app.drag = mapDrag
      return
    }
    const [a, b] = [...mapPointers.values()]
    const geo = pinchGeometry(a, b)
    if (mapDrag) mapDrag.moved = true
    mapPinch = {
      a: a.id,
      b: b.id,
      startDistance: geo.distance,
      startZoom: view.z,
      point: view.ground(...view.world(geo.x, geo.y)),
    }
  }
  map.onpointermove = (e) => {
    if (e.pointerType === 'mouse') {
      const drag = app.drag
      if (drag?.id !== e.pointerId) return
      if (String(drag.kind ?? '').startsWith('blueprint-')) {
        if (drag.kind === 'blueprint-paint' && elementAt(e.clientX, e.clientY) === map)
          extendStroke(drag, blueprintTileAt(e.clientX, e.clientY).i, app.g.width, boardHeight(app.g))
        else if (drag.kind === 'blueprint-planner') {
          const tile = blueprintTileAt(e.clientX, e.clientY).i
          const g = app.g
          if (g && Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g)) {
            drag.endI = tile
            app.blueprint.preview = engineerPlannerPreview(g, app.blueprint, drag.startI, tile)
          }
        }
        return
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (drag.kind === 'rotate') {
        view.rotate(drag.angle - dx * Math.PI / 600, (drag.tilt ?? view.tilt) + dy * Math.PI / 900)
        drag.moved = true
        return
      }
      if (drag.kind === 'pan') {
        if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > slopFor('mouse'))
          drag.moved = true
        if (drag.moved) view.anchor(drag.point, e.clientX, e.clientY)
        return
      }
      if (drag.kind === 'marquee') {
        if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > slopFor('mouse'))
          drag.moved = true
        if (drag.moved)
          app.marquee = marqueeBox(drag, e.clientX, e.clientY)
        return
      }
      if (drag.kind === 'click') {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > slopFor('mouse')) drag.moved = true
      }
      return
    }
    const tracked = mapPointers.get(e.pointerId)
    if (!tracked) return
    tracked.x = e.clientX
    tracked.y = e.clientY
    if (mapPinch && (mapPinch.a === e.pointerId || mapPinch.b === e.pointerId)) {
      const a = mapPointers.get(mapPinch.a), b = mapPointers.get(mapPinch.b)
      if (!a || !b) return
      const geo = pinchGeometry(a, b)
      view.zoom(pinchZoom(mapPinch.startZoom, mapPinch.startDistance, geo.distance), geo.x, geo.y)
      view.anchor(mapPinch.point, geo.x, geo.y)
      return
    }
    if (mapDrag?.id !== e.pointerId) return
    const dx = e.clientX - mapDrag.x,
      dy = e.clientY - mapDrag.y
    if (!mapDrag.moved && Math.hypot(dx, dy) > slopFor(e.pointerType)) mapDrag.moved = true
    if (mapDrag.moved) view.anchor(mapDrag.point, e.clientX, e.clientY)
  }
  function handleTap(e, drag) {
    const g = app.g, hero = app.hero
    if (!g || ended()) return
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (app.tool === 'ping') {
      if (!sendPingPoint(point, g, { kind: e.ctrlKey ? 'caution' : 'alert' })) return
      app.tool = hero ? 'move' : null
      update()
      return
    }
    if (app.site != null) {
      const onSite = ruinFootprint(g, g.frontier).some(t => globalTile(g, t, g.frontier) === i)
      if (onSite || api.hitRuin(g.frontier, view, e.clientX, e.clientY)) return $('ruin').click()
    }
    if (hero) {
      if (app.tool === 'attackMove' || app.tool === 'attackOnly' || Number.isInteger(app.tool))
        return void executeHeroPending(e, g, point, i, world, null)
      if (app.tool === 'move' || app.tool == null) {
        const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
        app.tool = 'move'
        if (unit) {
          send('attack', null, { id: unit.id, queue: false })
          app.selection = inspectSelection(unit.id)
          app.enemyId = unit.id
        } else if (i != null) send('move', i, { a: point[0], b: point[1], nearest: true, queue: false })
        update()
      }
      return
    }
    if (!hero && app.tool === 'relocate') {
      if (!Number.isInteger(i)) return toast('Choose a legal destination')
      const towerId = app.relocateTowerId
      if (!Number.isInteger(towerId)) return
      const preview = relocatePreview(g, g.hero, towerId, i)
      if (preview.error) {
        app.relocatePreview = preview
        app.relocatePending = null
        update()
        toast(preview.error)
        return
      }
      if (app.relocatePending === i) return sendRelocate(g, towerId, i)
      app.relocatePending = i
      app.relocatePreview = preview
      update()
      toast('Tap again to confirm move')
      return
    }
    if (!hero && app.tool === 'focus') {
      const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
      if (!unit) return toast('Choose a visible enemy')
      sendFocus(unit.id)
      app.tool = null
      update()
      return
    }
    if (blueprintActive()) {
      if (app.menu === 'buildings') return
      const state = app.blueprint
      if (state.planner) {
        if (state.plannerConfirm) return
        if (i == null || i >= boardTiles(g)) return
        if (state.plannerStart == null) {
          state.plannerStart = i
          state.preview = engineerPlannerPreview(g, state, i, i)
          update()
          return
        }
        const start = state.plannerStart
        state.plannerStart = null
        return executePlannerSelection(g, state.planner, start, i)
      }
      if (state.copyBox) {
        if (i == null || i >= boardTiles(g)) return
        if (state.copyStart == null) {
          state.copyStart = i
          update()
          toast('Copy layout · Tap the opposite corner')
          return
        }
        copyBlueprintBox(g, state.copyStart, i)
        return
      }
      if (state.walk) return executeBlueprintWalk(e)
      if (i == null) return
      if (!state.hand) {
        const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
        if (unit) return chooseInspect(unit.id)
        const tower = g.towers.find(t => t.i === i)
        if (tower) return chooseTowerInspect(tower.id)
        if (g.allies.some(u => u.structure && u.i === i && u.hp < u.max)) return executeRepair(g, i)
        return
      }
      if (state.hand.kind === 'type') {
        commitBlueprintCells([{ i, type: state.hand.type }])
        return
      }
      const result = patternCellsAt(state.hand.pattern, i, g.width, boardHeight(g))
      if (result.outOfBounds) return toast('Blueprint crosses the map edge')
      commitBlueprintCells(result.cells)
      return
    }
    if (hasPending())
      return void executeBuilderPending(e, g, i)
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit) return chooseInspect(unit.id)
    const tower = g.towers.find((t) => t.i === i)
    const now = performance.now()
    if (tower) {
      if (isDoubleTap(mapTap, e.clientX, e.clientY, now)) {
        mapTap = null
        app.selection = doubleClickTowerSelection(g, tower, view, app.selection, false)
        app.subgroupType = app.selection.towers[0]?.type ?? null
        app.enemyId = null
        app.tool = null
        app.menu = null
        update()
      } else {
        mapTap = rememberTap(e.clientX, e.clientY, now)
        chooseTowers([tower])
      }
      return
    }
    if (clickHitsWorker(e, g)) return blueprintActive() ? focusOwnWorker() : chooseWorker(app.seat)
    if (workerFocus() && i != null) return rightClickWorld(point, i, e, { world })
    if (app.selection.kind !== SELECTION.NONE || app.enemyId != null) chooseNone()
  }
  function finishMouseTap(e, g, hero) {
    if (e.button !== 0) return
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (app.tool === 'ping') {
      if (!sendPingPoint(point, g, { kind: e.ctrlKey ? 'caution' : 'alert' })) return
      app.tool = hero ? 'move' : null
      update()
      return
    }
    if (app.site != null) {
      const onSite = ruinFootprint(g, g.frontier).some(t => globalTile(g, t, g.frontier) === i)
      if (onSite || api.hitRuin(g.frontier, view, e.clientX, e.clientY)) return $('ruin').click()
    }
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (hero) {
      if (executeHeroPending(e, g, point, i, world, unit)) return
      if (unit) return chooseInspect(unit.id)
      if (app.enemyId != null && app.selection.kind === SELECTION.INSPECT) return chooseNone()
      return
    }
    if (app.tool === 'relocate') {
      executeRelocateAt(g, i)
      return
    }
    if (app.tool === 'focus') {
      if (!unit) return toast('Choose a visible enemy')
      sendFocus(unit.id)
      app.tool = null
      update()
      return
    }
    if (app.tool === 'build' || app.tool === 'repair' || app.tool === 'rush') {
      executeBuilderPending(e, g, i)
      return
    }
    if (clickHitsWorker(e, g)) return blueprintActive() ? focusOwnWorker() : chooseWorker(app.seat)
    if (unit) return chooseInspect(unit.id)
    const tower = g.towers.find((t) => t.i === i)
    if (tower) {
      if (blueprintActive()) {
        mapTap = null
        return chooseTowerInspect(tower.id)
      }
      if (e.shiftKey) applySelection(boxSelection(app.selection, { towers: [tower], shift: true }))
      else {
        mapTap = rememberTap(e.clientX, e.clientY, performance.now())
        chooseTowers([tower])
      }
      return
    }
    mapTap = null
    // Bare terrain keeps the current RTS selection. Escape clears it.
  }
  function marqueeBox(drag, x, y) {
    const origin = screenPoint(view, ...drag.point)
    return { ...boxFromPoints([origin, [x, y]]), shift: !!drag.shift }
  }
  function finishMarquee(e, drag) {
    const g = app.g
    if (!g || app.hero || ended() || blueprintActive()) return
    const box = marqueeBox(drag, e.clientX, e.clientY)
    const ownWorker = app.g.hero?.type === WORKER && builderActive() && workerInBox(g.hero, box, view)
    const towers = towersInBox(g, box, view)
    const next = boxSelection(app.selection, {
      worker: ownWorker ? app.seat : false,
      towers,
      shift: !!e.shiftKey || !!drag.shift,
    })
    applySelection(next)
  }
  map.onpointerup = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id !== e.pointerId) return
      const drag = app.drag
      app.drag = null
      app.marquee = null
      const g = app.g, hero = app.hero
      if (String(drag.kind ?? '').startsWith('blueprint-')) {
        finishBlueprintPointer(e, drag)
        return
      }
      if (drag.kind === 'rotate' || drag.kind === 'pan') return
      if (!g || ended()) return
      if (drag.moved) {
        if (drag.kind === 'marquee') finishMarquee(e, drag)
        return
      }
      finishMouseTap(e, g, hero)
      return
    }
    if (!mapPointers.has(e.pointerId)) return
    const dragForTap = mapDrag?.id === e.pointerId ? mapDrag : null
    const tap = !mapPinch && dragForTap && isTap(dragForTap, performance.now())
    removeMapPointer(e.pointerId)
    if (tap) handleTap(e, dragForTap)
  }
  map.onpointercancel = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id === e.pointerId) {
        if (String(app.drag.kind ?? '').startsWith('blueprint-')) cancelBlueprintDrag()
        else app.drag = null
      }
      app.marquee = null
      return
    }
    removeMapPointer(e.pointerId)
  }
  map.ondblclick = (e) => {
    const g = app.g
    if (!g || app.hero || ended() || hasPending()) return
    if (blueprintActive()) {
      const point = view.surfacePoint(...view.world(e.clientX, e.clientY), g)
      const tower = g.towers.find((t) => t.i === worldCell(g, ...point))
      if (tower) chooseTowerInspect(tower.id)
      return
    }
    const point = view.surfacePoint(...view.world(e.clientX, e.clientY), g)
    const i = worldCell(g, ...point)
    const tower = g.towers.find((t) => t.i === i)
    if (!tower) return
    app.selection = doubleClickTowerSelection(g, tower, view, app.selection, e.shiftKey)
    app.subgroupType = app.selection.towers[0]?.type ?? null
    app.enemyId = null
    app.tool = null
    app.menu = null
    mapTap = null
    update()
  }
  map.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id === e.pointerId) {
        if (String(app.drag.kind ?? '').startsWith('blueprint-')) cancelBlueprintDrag()
        else app.drag = null
      }
      app.marquee = null
      return
    }
    if (mapPointers.has(e.pointerId)) removeMapPointer(e.pointerId)
  }
  // Keep iOS Safari from interpreting a two-finger pinch on the maps as page zoom.
  for (const el of [map, mini, $('woods')]) {
    el?.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false })
  }
  let miniRotate = null, miniPan = null, stripPointer = null
  function miniPoint(e) {
    const r = mini.getBoundingClientRect()
    return [
      ((e.clientX - r.left) * mini.width) / r.width,
      ((e.clientY - r.top) * mini.height) / r.height,
    ]
  }
  function miniPing(e) {
    const [mx, my] = miniPoint(e)
    const t = localMinimapTransform(app.g, mini.width, mini.height, minimapFocus(app.g, view), 8, app.miniView)
    const [u, v] = t.toWorld(mx, my)
    sendPingPoint([u, v], app.g, {
      requireCell: false,
      kind: e.ctrlKey ? 'caution' : 'alert',
    })
    app.tool = app.hero ? 'move' : null
    update()
  }
  function startMiniGesture() {
    const [a, b] = [...miniPointers.values()]
    if (!a || !b) return
    const g = app.g
    if (!g) return
    const geo = pinchGeometry(a, b)
    const rect = mini.getBoundingClientRect()
    const mx = ((geo.x - rect.left) * mini.width) / rect.width
    const my = ((geo.y - rect.top) * mini.height) / rect.height
    const state = app.miniView
    const before = localMinimapTransform(g, mini.width, mini.height, minimapFocus(g, view), 8, state)
    const [u, v] = before.toWorld(mx, my)
    miniGesture = {
      ids: [a.id, b.id],
      startDistance: geo.distance,
      startAngle: geo.angle,
      startMidY: geo.y,
      zoom: state.zoom ?? 1,
      angle: state.angle,
      tilt: state.tilt,
      panX: state.panX ?? 0,
      panY: state.panY ?? 0,
      world: [u, v],
    }
    if (miniDrag) miniDrag.moved = true
  }
  function releaseMiniPointer(id) {
    if (!miniPointers.has(id)) return
    miniPointers.delete(id)
    if (miniGesture && miniGesture.ids.includes(id)) {
      miniGesture = null
      const rem = [...miniPointers.values()][0]
      miniDrag = rem ? {
        id: rem.id, startX: rem.x, startY: rem.y, startTime: performance.now(), moved: true,
      } : null
      return
    }
    if (miniDrag?.id === id) {
      const rem = [...miniPointers.values()][0]
      miniDrag = rem ? {
        id: rem.id, startX: rem.x, startY: rem.y, startTime: performance.now(), moved: true,
      } : null
    }
  }
  mini.onpointerdown = (e) => {
    if (!app.g) return
    if (e.pointerType === 'mouse') {
      if (e.button === 2) {
        e.preventDefault()
        if (hasPending()) {
          cancelPending()
          return
        }
        if (!workerFocus() && !app.hero) return
        const [mx, my] = miniPoint(e)
        const t = localMinimapTransform(app.g, mini.width, mini.height, minimapFocus(app.g, view), 8, app.miniView)
        const [u, v] = t.toWorld(mx, my)
        const point = [u, v]
        const i = worldCell(app.g, ...point)
        rightClickWorld(point, i, e, { mini: true })
        return
      }
      if (e.button === 1) {
        e.preventDefault()
        capturePointer(mini, e.pointerId)
        miniRotate = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          angle: app.miniView.angle,
          tilt: app.miniView.tilt,
        }
        app.minimapDrag = true
        return
      }
      if (e.button !== 0) return
      if ((e.altKey || e.ctrlKey) && !e.metaKey && app.online && !ended()) {
        e.preventDefault()
        const [mx, my] = miniPoint(e)
        const t = localMinimapTransform(app.g, mini.width, mini.height, minimapFocus(app.g, view), 8, app.miniView)
        const [u, v] = t.toWorld(mx, my)
        sendPingPoint([u, v], app.g, {
          requireCell: false,
          kind: e.ctrlKey ? 'caution' : 'alert',
        })
        return
      }
      if (app.tool === 'ping') return miniPing(e)
      capturePointer(mini, e.pointerId)
      miniPan = e.pointerId
      app.minimapDrag = true
      navigate(e)
      return
    }
    if (e.button !== 0 || miniPointers.size >= 2) return
    if (app.tool === 'ping') return miniPing(e)
    capturePointer(mini, e.pointerId)
    miniPointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY })
    app.minimapDrag = true
    if (miniPointers.size === 1) {
      miniDrag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, startTime: performance.now(), moved: false }
      navigate(e)
    } else startMiniGesture()
  }
  function moveMiniTouch(e) {
    const tracked = miniPointers.get(e.pointerId)
    if (!tracked) return
    tracked.x = e.clientX
    tracked.y = e.clientY
    if (miniGesture) {
      const a = miniPointers.get(miniGesture.ids[0]), b = miniPointers.get(miniGesture.ids[1])
      if (!a || !b || !app.g) return
      const geo = pinchGeometry(a, b)
      const state = app.miniView
      state.zoom = Math.max(1, Math.min(4, pinchZoom(miniGesture.zoom, miniGesture.startDistance, geo.distance)))
      state.angle = miniGesture.angle + angleDelta(miniGesture.startAngle, geo.angle)
      state.tilt = Math.max(
        Math.PI / 9,
        Math.min((4 * Math.PI) / 9, miniGesture.tilt + ((geo.y - miniGesture.startMidY) * Math.PI) / 900),
      )
      state.panX = miniGesture.panX
      state.panY = miniGesture.panY
      if (state.zoom <= 1.0001) {
        state.zoom = 1
        state.panX = 0
        state.panY = 0
        return
      }
      const rect = mini.getBoundingClientRect()
      const mx = ((geo.x - rect.left) * mini.width) / rect.width
      const my = ((geo.y - rect.top) * mini.height) / rect.height
      const after = localMinimapTransform(app.g, mini.width, mini.height, minimapFocus(app.g, view), 8, state)
      const [ax, ay] = after.point(...miniGesture.world)
      state.panX = miniGesture.panX + (mx - ax)
      state.panY = miniGesture.panY + (my - ay)
      return
    }
    if (miniDrag?.id !== e.pointerId) return
    if (!miniDrag.moved && Math.hypot(e.clientX - miniDrag.startX, e.clientY - miniDrag.startY) > slopFor(e.pointerType)) {
      miniDrag.moved = true
    }
    if (miniDrag.moved) navigate(e)
  }
  mini.onpointermove = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) {
        app.miniView.angle = miniRotate.angle - ((e.clientX - miniRotate.x) * Math.PI) / 600
        app.miniView.tilt = Math.max(
          Math.PI / 9,
          Math.min((4 * Math.PI) / 9, miniRotate.tilt + ((e.clientY - miniRotate.y) * Math.PI) / 900),
        )
        return
      }
      if (miniPan === e.pointerId || mini.hasPointerCapture(e.pointerId)) navigate(e)
      return
    }
    moveMiniTouch(e)
  }
  mini.onpointerup = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      if (!miniRotate && !miniPan) app.minimapDrag = false
      return
    }
    if (!miniPointers.has(e.pointerId)) return
    const drag = miniDrag?.id === e.pointerId ? { ...miniDrag } : null
    const gesture = !!miniGesture
    const now = performance.now()
    releaseMiniPointer(e.pointerId)
    if (!miniPointers.size) app.minimapDrag = false
    if (gesture) {
      miniTap = null
      return
    }
    if (drag && !drag.moved) {
      if (isDoubleTap(miniTap, e.clientX, e.clientY, now)) {
        miniTap = null
        resetMinimapView(app.miniView)
      } else miniTap = rememberTap(e.clientX, e.clientY, now)
    } else miniTap = null
  }
  mini.onpointercancel = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      app.minimapDrag = false
      return
    }
    releaseMiniPointer(e.pointerId)
    if (!miniPointers.size) app.minimapDrag = false
  }
  mini.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      if (!miniRotate && !miniPan) app.minimapDrag = false
      return
    }
    if (miniPointers.has(e.pointerId)) releaseMiniPointer(e.pointerId)
    if (!miniPointers.size && !miniPan && !miniRotate) app.minimapDrag = false
  }
  mini.ondblclick = () => resetMinimapView(app.miniView)
  mini.onwheel = (e) => {
    if (!app.g) return
    e.preventDefault()
    if (blueprintWheel(e)) return
    const state = app.miniView
    const focus = minimapFocus(app.g, view)
    const [mx, my] = miniPoint(e)
    const before = localMinimapTransform(app.g, mini.width, mini.height, focus, 8, state)
    const [u, v] = before.toWorld(mx, my)
    const zoom = Math.max(
      1,
      Math.min(4, (state.zoom ?? 1) * Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0018)),
    )
    state.zoom = zoom
    if (zoom <= 1.0001) {
      state.zoom = 1
      state.panX = 0
      state.panY = 0
      return
    }
    state.panX = 0
    state.panY = 0
    const after = localMinimapTransform(app.g, mini.width, mini.height, focus, 8, state)
    const [a, b] = after.point(u, v)
    state.panX = mx - a
    state.panY = my - b
  }
  function navigate(e) {
    if (!app.g) return
    const [mx, my] = miniPoint(e)
    const t = localMinimapTransform(app.g, mini.width, mini.height, minimapFocus(app.g, view), 8, app.miniView)
    const [u, v] = t.toWorld(mx, my)
    view.focus(u, v)
  }
  function panJourney(e) {
    if (!app.g) return
    const rect = strip.getBoundingClientRect()
    const fraction = (e.clientX - rect.left) / rect.width
    view.focus(fraction * (app.g.width - 1), 10)
  }
  strip.onpointerdown = e => {
    capturePointer(strip, e.pointerId)
    stripPointer = e.pointerId
    app.stripDrag = true
    panJourney(e)
  }
  strip.onpointermove = e => {
    if (stripPointer === e.pointerId || strip.hasPointerCapture(e.pointerId)) panJourney(e)
  }
  const endStrip = e => {
    if (stripPointer !== e.pointerId) return
    stripPointer = null
    app.stripDrag = false
  }
  strip.onpointerup = endStrip
  strip.onpointercancel = endStrip
  strip.onlostpointercapture = endStrip

  function capturePointer(el, id) {
    try { el.setPointerCapture?.(id) } catch {}
  }
  function eventInit(e, extra = {}) {
    return {
      clientX: c.x, clientY: c.y, screenX: c.x, screenY: c.y,
      button: e?.button ?? 0, buttons: e?.buttons ?? 0,
      shiftKey: !!e?.shiftKey, ctrlKey: !!e?.ctrlKey, altKey: !!e?.altKey, metaKey: !!e?.metaKey,
      ...extra,
    }
  }
  function pointerEvent(type, init, extra = {}) {
    const options = {
      bubbles: true, cancelable: true, composed: true, view: window,
      pointerId: LOCK_POINTER_ID, pointerType: 'mouse', isPrimary: true,
      ...init, ...extra,
    }
    let event
    if (typeof PointerEvent === 'function') event = new PointerEvent(type, options)
    else {
      event = new MouseEvent(type, options)
      for (const [key, value] of Object.entries({ pointerId: LOCK_POINTER_ID, pointerType: 'mouse', isPrimary: true }))
        if (!(key in event)) try { Object.defineProperty(event, key, { value }) } catch {}
    }
    syntheticEvents.add(event)
    return event
  }
  function commonAncestor(a, b) {
    if (!a || !b) return null
    const seen = new Set()
    for (let el = a; el; el = el.parentElement) seen.add(el)
    for (let el = b; el; el = el.parentElement) if (seen.has(el)) return el
    return null
  }
  function isActivatable(el) {
    if (!(el instanceof Element)) return false
    return !!el.closest?.('button, a, input, select, textarea, label, [role="button"], .item-slot, #map, #mini, #route')
  }
  function isDisabled(el) {
    const control = el?.closest?.('button, input, select, textarea')
    return !!control?.disabled
  }
  function setHover(target) {
    if (target === c.hover) return
    const old = c.hover
    for (const el of c.hoverChain) el.classList.remove('cursor-hover')
    const chain = []
    for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement)
      chain.push(el)
    for (const el of chain) el.classList.add('cursor-hover')
    c.hoverChain = chain
    c.hover = target
    const common = commonAncestor(old, target)
    const init = eventInit(null)
    if (old?.isConnected) {
      const leaving = []
      for (let el = old; el && el !== common; el = el.parentElement) leaving.push(el)
      for (const el of leaving)
        el.dispatchEvent(pointerEvent('pointerleave', init, { bubbles: false, relatedTarget: target }))
      old.dispatchEvent(pointerEvent('pointerout', init, { relatedTarget: target }))
    }
    if (target?.isConnected) {
      target.dispatchEvent(pointerEvent('pointerover', init, { relatedTarget: old }))
      const entering = []
      for (let el = target; el && el !== common; el = el.parentElement) entering.push(el)
      for (const el of entering.reverse())
        el.dispatchEvent(pointerEvent('pointerenter', init, { bubbles: false, relatedTarget: old }))
    }
  }
  function clearHover() {
    if (c.hover) setHover(null)
  }
  function updateSoftwareCursor(intent = c.edgeIntent) {
    if (!softwareCursor) return
    if (!c.locked) {
      softwareCursor.hidden = true
      softwareCursor.classList.remove('pan-left', 'pan-right', 'pan-up', 'pan-down')
      return
    }
    softwareCursor.hidden = false
    if (c.x != null) softwareCursor.style.transform = `translate3d(${c.x}px, ${c.y}px, 0)`
    softwareCursor.classList.toggle('pan-left', intent.x < 0)
    softwareCursor.classList.toggle('pan-right', intent.x > 0)
    softwareCursor.classList.toggle('pan-up', intent.y < 0)
    softwareCursor.classList.toggle('pan-down', intent.y > 0)
  }
  function seedCursor() {
    c.rect = measureRect()
    const seed = c.lastValid && inBounds(c.lastValid.x, c.lastValid.y, c.rect)
      ? c.lastValid
      : { x: (c.rect.left + c.rect.right) / 2, y: (c.rect.top + c.rect.bottom) / 2 }
    const point = clampCursor(seed.x, seed.y, c.rect)
    c.x = point.x
    c.y = point.y
    c.inside = true
    c.lastValid = { ...point }
  }
  function reconfigure() {
    c.rect = measureRect()
    if (c.x != null) {
      const point = clampCursor(c.x, c.y, c.rect)
      c.x = point.x
      c.y = point.y
      if (c.inside) c.lastValid = { ...point }
    }
    c.fresh = false
    if (c.locked) {
      updatePointerSnapshot(null)
      updateSoftwareCursor(c.edgeIntent)
      const hit = elementAt(c.x, c.y)
      if (hit !== c.hover) setHover(hit)
    }
  }
  function leaveViewport() {
    c.inside = false
    c.fresh = false
    stopSteer()
    cancelLockedPress()
    if (app.drag && String(app.drag.kind ?? '').startsWith('blueprint-')) cancelBlueprintDrag()
    if (c.hover) clearHover()
    app.pointer = null
    app.pointerOverWorld = false
    app.drag = app.marquee = null
    if (c.locked) updateSoftwareCursor(c.edgeIntent)
  }
  function updateNativePointer(e) {
    if (e.pointerType !== undefined && e.pointerType !== 'mouse') return
    const x = e.clientX, y = e.clientY
    if (!inBounds(x, y, c.rect)) {
      leaveViewport()
      return
    }
    c.inside = true
    c.x = x
    c.y = y
    c.fresh = true
    c.lastValid = { x, y }
    updatePointerSnapshot(e)
  }
  function cancelLockedPress() {
    const press = c.press
    c.press = null
    if (!press?.target?.isConnected) return
    press.target.dispatchEvent(pointerEvent('pointercancel', eventInit(null, { button: press.button })))
  }
  function handleLockedMove(e) {
    if (!overheadActive()) {
      releaseConfine('role')
      return
    }
    if (c.x == null) seedCursor()
    const point = moveLogicalCursor({ x: c.x, y: c.y }, e.movementX || 0, e.movementY || 0, c.rect, c.sensitivity)
    c.x = point.x
    c.y = point.y
    c.inside = true
    c.fresh = true
    c.lastValid = { ...point }
    updatePointerSnapshot(e)
    updateSteerFromPointer(c.x, c.y)
    const hit = elementAt(c.x, c.y)
    if (!c.press) setHover(hit)
    const target = c.press?.target?.isConnected ? c.press.target : hit
    if (target) {
      const event = pointerEvent('pointermove', eventInit(e))
      target.dispatchEvent(event)
    }
    if (c.locked) updateSoftwareCursor(c.edgeIntent)
  }
  function handleLockedDown(e) {
    if (!overheadActive()) {
      releaseConfine('role')
      return
    }
    if (c.press) cancelLockedPress()
    updatePointerSnapshot(e)
    const hit = elementAt(c.x, c.y) || map
    c.press = { button: e.button, target: hit, buttons: e.buttons }
    setHover(elementAt(c.x, c.y))
    hit.dispatchEvent(pointerEvent('pointerdown', eventInit(e, { button: e.button })))
  }
  function dispatchLockedClick(target, source) {
    const now = performance.now()
    const last = c.lastClick
    const double = !!last && last.target === target && now - last.time <= 350 &&
      Math.hypot(c.x - last.x, c.y - last.y) <= 8
    const detail = double ? 2 : 1
    const init = { ...eventInit(source, { button: 0 }), detail, bubbles: true, cancelable: true, composed: true, view: window }
    const click = new MouseEvent('click', init)
    syntheticEvents.add(click)
    target.dispatchEvent(click)
    if (double) {
      const dblclick = new MouseEvent('dblclick', { ...init, detail: 2 })
      syntheticEvents.add(dblclick)
      target.dispatchEvent(dblclick)
      c.lastClick = null
    } else c.lastClick = { target, time: now, x: c.x, y: c.y }
  }
  function handleLockedUp(e) {
    if (!overheadActive()) {
      releaseConfine('role')
      return
    }
    const press = c.press
    c.press = null
    updatePointerSnapshot(e)
    const upHit = elementAt(c.x, c.y)
    const target = press?.target?.isConnected ? press.target : upHit
    if (press && e.button === press.button && target) {
      const up = pointerEvent('pointerup', eventInit(e, { button: e.button }))
      target.dispatchEvent(up)
      if (e.button === 0 && !up.defaultPrevented && press.target?.isConnected && upHit) {
        let clickTarget = null
        if (press.target === upHit) clickTarget = upHit
        else if (press.target.contains?.(upHit)) clickTarget = press.target
        else if (upHit.contains?.(press.target)) clickTarget = upHit
        else {
          const common = commonAncestor(press.target, upHit)
          if (common && isActivatable(common)) clickTarget = common
        }
        if (clickTarget && !isDisabled(clickTarget)) dispatchLockedClick(clickTarget, e)
      }
    }
    if (c.locked) setHover(elementAt(c.x, c.y))
  }
  function scrollAt(target, deltaY) {
    for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (!(el instanceof HTMLElement)) continue
      const style = getComputedStyle(el)
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight) {
        el.scrollTop += deltaY
        return
      }
    }
  }
  function routeLockedWheel(e) {
    const hit = elementAt(c.x, c.y)
    if (!hit) return
    const init = {
      deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode,
      clientX: c.x, clientY: c.y, screenX: c.x, screenY: c.y,
      shiftKey: !!e.shiftKey, ctrlKey: !!e.ctrlKey, altKey: !!e.altKey, metaKey: !!e.metaKey,
      bubbles: true, cancelable: true, composed: true, view: window,
    }
    const event = typeof WheelEvent === 'function' ? new WheelEvent('wheel', init) : new MouseEvent('wheel', init)
    syntheticEvents.add(event)
    hit.dispatchEvent(event)
    if (!event.defaultPrevented) scrollAt(hit, e.deltaY)
  }
  function keyLabel(code) {
    if (code === 'Backquote') return '`'
    if (code.startsWith('Key')) return code.slice(3)
    if (code.startsWith('Digit')) return code.slice(5)
    return code.replace(/^Numpad/, 'Num ')
  }
  function setConfineButton() {
    if (!confineButton) return
    confineButton.textContent = c.locked ? 'Release cursor'
      : c.failure ? 'Retry confine'
      : c.preferred ? 'Resume cursor' : 'Confine cursor'
    confineButton.setAttribute('aria-pressed', String(c.locked))
    confineButton.title = c.locked
      ? `Release the cursor (${keyLabel(c.releaseKey)}) · Esc also releases`
      : c.failure ? `${c.failure} · Using native cursor`
      : 'Keep the cursor inside the battlefield for continuous edge scrolling · Recommended'
  }
  function failConfine(message) {
    if (c.locked) return
    c.pending = false
    const text = message || 'Cursor confinement was not allowed'
    if (c.failure === text) return
    c.failure = text
    setConfineButton()
    toast('Using native cursor · ' + text)
  }
  function requestConfine(event) {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    if (!overheadActive()) return
    if (!map.requestPointerLock) return failConfine('Cursor confinement is not supported')
    c.failure = ''
    c.pending = true
    if (confineButton && document.activeElement === confineButton) confineButton.blur()
    let result
    try { result = map.requestPointerLock() } catch (error) { failConfine(error?.message); return }
    if (result && typeof result.then === 'function') result.catch?.(error => failConfine(error?.message))
  }
  function clearTargeting() {
    castHold = null
    stopSuspend()
    stopSteer()
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    app.localOrder = null
    if (app.tool != null && (app.hero ? app.tool !== 'move' : true)) {
      if (app.tool === 'relocate') resetRelocateState()
      app.tool = app.hero ? 'move' : null
      update?.()
    }
  }
  function clearTransient(reason = 'blur') {
    releaseBlueprintWalk()
    const hadStats = app.statsHeld
    const hadBlueprint = !!(app.blueprint && (app.blueprint.preview || app.blueprint.copyBox ||
      app.blueprint.walk || app.menu === 'buildings'))
    app.statsHeld = false
    if (rotateHold) {
      view.rotate(rotateHold.base)
      rotateHold = null
    }
    castHold = null
    peekSlots = []
    if (reason === 'reset') {
      groups = createGroups()
      groupsKey = ''
      lastGroupTap = { digit: null, at: 0 }
      alertIndex = -1
      baseIndex = -1
      alertHistory = createAlertHistory()
    }
    if (reason === 'role' || reason === 'reset') app.basicStatsPage = 0
    if (app.blueprint) {
      if (reason === 'reset') resetBlueprintLocal(app.blueprint)
      else {
        cancelBlueprintDrag()
        app.blueprint.copyBox = false
        app.blueprint.copyStart = null
        app.blueprint.walk = false
        app.blueprint.plannerStart = null
        app.blueprint.plannerConfirm = null
        if (['role', 'disconnect', 'session'].includes(reason)) {
          app.blueprint.hand = null
          app.blueprint.planner = null
          app.blueprint.undo = null
          app.blueprint.redo = null
        }
        app.blueprint.previousHand = null
        if (app.menu === 'buildings') app.menu = null
      }
      app.blueprint.preview = null
    }
    app.subgroupType = null
    resetRelocateState()
    app.rushArmed = false
    app.keys.clear()
    app.arrows.clear()
    clearPointers()
    c.press = null
    c.lastClick = null
    c.fresh = false
    c.inside = false
    c.edgeIntent = { x: 0, y: 0 }
    if (c.hover) clearHover()
    clearTargeting()
    updateSoftwareCursor({ x: 0, y: 0 })
    if (hadStats || hadBlueprint) update()
  }
  function lockAcquired() {
    if (!overheadActive() || document.querySelector('dialog[open]')) {
      c.pending = false
      setConfineButton()
      try { document.exitPointerLock?.() } catch {}
      return
    }
    if (c.locked) return
    c.locked = true
    c.pending = false
    c.failure = ''
    c.preferred = true
    writeSetting(PREFERRED_STORAGE, '1')
    c.press = null
    c.lastClick = null
    c.edgeIntent = { x: 0, y: 0 }
    c.fresh = false
    if (c.hover) clearHover()
    seedCursor()
    updatePointerSnapshot(null)
    document.body.classList.add('cursor-confined')
    updateSoftwareCursor(c.edgeIntent)
    setConfineButton()
  }
  function lockLost(reason = 'lock') {
    const wasLocked = c.locked
    c.locked = false
    c.mode = 'native'
    c.pending = false
    c.fresh = false
    c.inside = false
    c.edgeIntent = { x: 0, y: 0 }
    c.press = null
    c.lastClick = null
    if (c.hover) clearHover()
    document.body.classList.remove('cursor-confined')
    updateSoftwareCursor({ x: 0, y: 0 })
    if (wasLocked) {
      clearTransient(reason)
      app.pointer = null
      app.pointerOverWorld = false
    }
    setConfineButton()
  }
  function releaseConfine(reason = 'release', event) {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    c.pending = false
    const lockedNow = document.pointerLockElement === map
    if (lockedNow) {
      try { document.exitPointerLock() } catch {}
    }
    if (c.locked || lockedNow) lockLost(reason)
  }
  if (confineButton) {
    confineButton.addEventListener('click', event => {
      if (c.locked) releaseConfine('button', event)
      else requestConfine(event)
    })
  }
  const GAME_SURFACE_SELECTOR = '#map, #mini, #route, #overview, #world, #woods, #camp'
  document.addEventListener('contextmenu', event => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest(GAME_SURFACE_SELECTOR)) event.preventDefault()
  }, true)

  function isLocked() {
    return document.pointerLockElement === map
  }
  window.addEventListener('pointermove', event => {
    if (syntheticEvents.has(event)) return
    if (isLocked()) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      return
    }
    if (app.g?.hero.type === 'ranger') return
    if (event.pointerType === 'mouse') {
      updateNativePointer(event)
      updateSteerFromPointer(c.x, c.y)
    }
  }, true)
  window.addEventListener('mousemove', event => {
    if (syntheticEvents.has(event)) return
    if (!isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    handleLockedMove(event)
  }, true)
  window.addEventListener('pointerdown', event => {
    if (syntheticEvents.has(event)) return
    if (isLocked()) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      handleLockedDown(event)
      return
    }
    if (app.g?.hero.type === 'ranger') return
    if (event.pointerType === 'mouse') {
      updateNativePointer(event)
      updateSteerFromPointer(c.x, c.y)
    }
  }, true)
  window.addEventListener('pointerup', event => {
    if (syntheticEvents.has(event)) return
    if (!isLocked()) {
      if (event.pointerType === 'mouse' && event.button === 2) stopSteer()
      return
    }
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    handleLockedUp(event)
    if (event.button === 2) stopSteer()
  }, true)
  window.addEventListener('pointercancel', event => {
    if (syntheticEvents.has(event)) return
    if (!isLocked()) {
      stopSteer()
      return
    }
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    stopSteer()
    cancelLockedPress()
    if (c.locked) setHover(elementAt(c.x, c.y))
  }, true)
  window.addEventListener('click', event => {
    if (syntheticEvents.has(event) || !isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }, true)
  window.addEventListener('dblclick', event => {
    if (syntheticEvents.has(event) || !isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }, true)
  window.addEventListener('wheel', event => {
    if (syntheticEvents.has(event) || !isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    routeLockedWheel(event)
  }, { capture: true, passive: false })
  window.addEventListener('pointerout', event => {
    if (syntheticEvents.has(event) || isLocked() || event.pointerType !== 'mouse') return
    if (!event.relatedTarget) leaveViewport()
  }, true)
  window.addEventListener('keydown', event => {
    if (syntheticEvents.has(event)) return
    if (c.bindBinding) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      if (event.repeat) return
      if (event.code !== 'Escape' && event.key !== 'Escape') {
        const code = eventKeyCode(event)
        bindings = assignBinding(bindings, c.bindBinding.role, c.bindBinding.id, code)
        writeBindings(localStorage, bindings)
        toast('Key binding · ' + bindingLabel(normalizeBindingCode(code)))
        setFollowButton()
        app.onBindingsChanged?.()
      }
      c.bindBinding = null
      return
    }
    if (c.bindRelease) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      if (event.repeat) return
      if (event.code !== 'Escape') {
        c.releaseKey = event.code
        writeSetting(RELEASE_KEY_STORAGE, event.code)
        toast('Cursor release key · ' + keyLabel(event.code))
      }
      c.bindRelease = false
      setConfineButton()
      return
    }
    if (!isLocked() || event.repeat) return
    if (event.code === c.releaseKey || (c.releaseKey === 'Backquote' && event.key === '`')) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      releaseConfine('key')
    }
  }, true)
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === map) lockAcquired()
    else if (c.locked) lockLost('lock')
  })
  document.addEventListener('pointerlockerror', () => failConfine('Cursor confinement was not allowed'))
  document.addEventListener('focusin', event => {
    if (!isEditableTarget(event.target)) return
    if (c.locked) releaseConfine('text')
    else clearTransient('text')
  })
  window.addEventListener('resize', reconfigure)
  window.addEventListener('orientationchange', reconfigure)
  window.visualViewport?.addEventListener('resize', reconfigure)
  document.addEventListener('fullscreenchange', reconfigure)
  let dprQuery = null
  const watchDpr = () => {
    try {
      dprQuery?.removeEventListener?.('change', onDpr)
      dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      dprQuery.addEventListener?.('change', onDpr, { once: true })
    } catch {}
  }
  const onDpr = () => { reconfigure(); watchDpr() }
  watchDpr()
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        if (!(change.target instanceof HTMLDialogElement) || !change.target.open) continue
        if (c.locked) releaseConfine('dialog')
        else clearTransient('modal')
      }
    })
    for (const dialog of document.querySelectorAll('dialog'))
      observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
  }
  const workerButton = $('workerButton')
  if (workerButton) {
    workerButton.addEventListener('click', () => {
      if (!builderActive()) return
      if (blueprintActive()) return focusOwnWorker()
      if (app.selection.kind !== SELECTION.WORKER) chooseWorker(app.seat)
      focusOwnWorker()
    })
  }
  $('idleWorker')?.addEventListener('click', () => selectIdleWorker())
  function armRepair() {
    if (workerFocus() && !$('cmdRepair').disabled) setPending('repair')
  }
  function toggleRushCommand() {
    if (!workerFocus()) return
    if (app.tool === 'build' || app.rushArmed) {
      app.rushArmed = !app.rushArmed
      update()
      toast(app.rushArmed ? 'Rush armed · The next placed tower will be rushed' : 'Rush disarmed')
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
    toast('Rush · Choose an unfinished tower')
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
  function stopBuilder() {
    if (!workerFocus()) return
    setPending(null)
    send('stop')
  }
  $('cmdRepair')?.addEventListener('click', armRepair)
  $('cmdRush')?.addEventListener('click', toggleRushCommand)
  $('rushTower')?.addEventListener('click', rushSelectedTower)
  $('relocateTower')?.addEventListener('click', toggleRelocate)
  $('cmdStop')?.addEventListener('click', stopBuilder)
  function toggleQueue() {
    if (!workerFocus()) return
    app.queueModifier = !app.queueModifier
    update()
  }
  $('queueModifier')?.addEventListener('click', toggleQueue)
  viewLock?.addEventListener('click', () => toggleFollowLock())
  $('viewCenter')?.addEventListener('click', () => {
    if (app.hero) focusOwnHero()
    else if (blueprintActive()) focusOwnWorker()
    else if (builderActive()) {
      if (app.selection.kind !== SELECTION.WORKER) chooseWorker(app.seat)
      focusOwnWorker()
    }
  })
  $('viewStart')?.addEventListener('click', () => focus(sectorStart(app.g) + 15))
  $('viewEnd')?.addEventListener('click', () => focus(sectorEnd(app.g)))
  $('viewFit')?.addEventListener('click', () => fit())
  $('viewZoomOut')?.addEventListener('click', () => view.zoom(view.z / 1.25))
  $('viewZoomIn')?.addEventListener('click', () => view.zoom(view.z * 1.25))
  $('viewGrid')?.addEventListener('click', () => { app.grid = !app.grid })
  $('viewClear')?.addEventListener('click', () => {
    if (cancelPending()) return
    deselect()
  })
  const SENSITIVITIES = [0.5, 0.75, 1, 1.25, 1.5, 2]
  function setSensitivity(value) {
    c.sensitivity = clampSensitivity(value)
    writeSetting(SENSITIVITY_STORAGE, String(c.sensitivity))
    return c.sensitivity
  }
  function cycleSensitivity() {
    const index = SENSITIVITIES.findIndex(value => Math.abs(value - c.sensitivity) < 1e-6)
    return setSensitivity(SENSITIVITIES[(index + 1) % SENSITIVITIES.length])
  }
  function sensitivityLabel() {
    return String(Number(c.sensitivity.toFixed(2))) + '×'
  }
  function frameCamera(dtMs, options = {}) {
    trackRecentAlerts()
    if (walkKeys.size) {
      if (options.blocked || !blueprintActive() || !app.online || app.g.hero.respawn || app.g.paused)
        releaseBlueprintWalk()
      else if (performance.now() >= walkRefresh) sendBlueprintWalk()
    }
    const edge = c.inside && c.fresh && !options.blocked ? edgeIntent(c.x, c.y, c.rect) : { x: 0, y: 0 }
    const intent = resolveCamera({
      blocked: !!options.blocked,
      minimap: !!(app.minimapDrag || app.stripDrag),
      mmb: !!app.drag && app.drag.kind !== 'marquee' && !String(app.drag.kind ?? '').startsWith('blueprint-'),
      focus: !!options.focus,
      lock: !!options.lock,
      arrows: options.arrows ?? { x: 0, y: 0 },
      edge,
    })
    if (c.locked) {
      const visual = intent.owner === 'edge' || intent.owner === 'arrows'
        ? { x: intent.x, y: intent.y } : { x: 0, y: 0 }
      if (visual.x !== c.edgeIntent.x || visual.y !== c.edgeIntent.y) {
        c.edgeIntent = visual
        updateSoftwareCursor(visual)
      }
    }
    const moved = panCamera(view, intent, dtMs)
    if (moved && app.drag?.kind === 'marquee' && app.drag.moved)
      app.marquee = marqueeBox(app.drag, c.x, c.y)
    return { ...intent, moved }
  }
  app.focusActions = {
    target: armFocusTargeting,
    clear: clearFocusSelection,
  }
  app.blueprintActions = {
    toggleMenu: toggleBlueprintMenu,
    closeMenu: closeBlueprintMenu,
    equip: equipBlueprintType,
    clear: pickOrClearBlueprint,
    walk: toggleBlueprintWalk,
    copy: startBlueprintCopy,
    paste: pasteBlueprintLatest,
    rotate: () => rotateBlueprintHand(1),
    flipH: () => mirrorBlueprintHand('x'),
    flipV: () => mirrorBlueprintHand('y'),
    undo: undoBlueprint,
    redo: redoBlueprint,
    planner: toggleBlueprintPlanner,
    removeGhosts: () => toggleBlueprintPlanner('removeGhosts'),
    upgradePlanner: () => toggleBlueprintPlanner('upgrade'),
    sellPlanner: () => toggleBlueprintPlanner('sell'),
    confirmPlanner: () => {
      const confirm = app.blueprint?.plannerConfirm
      if (confirm) confirmPlannerSale(confirm, true)
    },
    cancelPlanner: () => {
      cancelBlueprintDrag()
      clearPlannerTool()
      update()
    },
  }
  setConfineButton()
  setFollowButton()
  return {
    frame: frameCamera,
    focusTarget(seat) {
      if (!app.g || !overheadActive()) return null
      return resolveFocusTarget(app.g, seat ?? app.seat, {
        peeks: peekSlots,
        center: app.keys.has(' ') || app.keys.has('center'),
        follow: followLocked,
      })
    },
    followLocked: () => followLocked,
    refreshCameraButtons: () => setFollowButton(),
    overWorld,
    isLocked: () => c.locked,
    requestConfine,
    release: releaseConfine,
    clearTransient,
    cycleSensitivity,
    sensitivityLabel,
    bindNextReleaseKey() {
      c.bindBinding = null
      c.bindRelease = true
      toast('Press the new cursor release key · Esc cancels')
    },
    bindingGroups() {
      return BINDING_GROUPS.map(group => ({
        role: group.role,
        title: group.title,
        items: group.items.map(item => {
          const key = bindings[group.role]?.[item.id] ?? item.key
          return { ...item, key, keyLabel: bindingLabel(key) }
        }),
      }))
    },
    beginBindingCapture(role, id) {
      c.bindRelease = false
      c.bindBinding = { role, id }
      toast('Press a new key · Esc cancels')
    },
    resetBindings(role) {
      const defaults = defaultBindings()
      bindings[role] = defaults[role]
      bindings.common = defaults.common
      writeBindings(localStorage, bindings)
      setFollowButton()
      app.onBindingsChanged?.()
      toast('Key bindings reset to defaults')
    },
    queueKeyIsShift: () => normalizeBindingCode(bindings.builder.queue) === 'Shift',
    bindingLabel(role, id) {
      const value = bindings[role]?.[id]
      return value ? bindingLabel(value) : 'Unbound'
    },
    castModeRows() {
      return [0, 1, 2, 3].map(slot => ({
        slot,
        keyLabel: bindingLabel(bindings.hero['cast' + slot] ?? ''),
        mode: castModes[slot] ?? 'normal',
        modeLabel: castModeLabel(castModes[slot]),
      }))
    },
    cycleCastMode(slot) {
      castModes = cycleCastMode(castModes, slot)
      writeCastModes(localStorage, castModes)
      const label = castModeLabel(castModes[slot])
      toast('Skill ' + (slot + 1) + ' cast mode · ' + label)
      app.onBindingsChanged?.()
      return label
    },
    attackMovePriority: () => attackMovePriority,
    cycleAttackMovePriority() {
      attackMovePriority = !attackMovePriority
      writeSetting(PRIORITY_STORAGE, attackMovePriority ? 'cursor' : '')
      return attackMovePriority
    },
    releaseKeyLabel: () => keyLabel(c.releaseKey),
  }
}
