import { browserStorage } from './browser-storage.js'
import { ruinFootprint } from './expedition.js'
import { maulBarracks, globalTile, worldCell, position, x, y, boardHeight, mapAt, forestX } from './world.js'
import { isThreeWatches, THREE_WATCHES_ROADS } from './three-watches-map.js'
import { isForkedPath, FORKED_PATH_ROADS } from './forked-path-map.js'
import { isIronwood, IRONWOOD_ROADS } from './ironwood-map.js'
import { isGatheringStorm, GATHERING_STORM_ROADS } from './gathering-storm-map.js'
import { pickGatheringStormGroup } from './gathering-storm.js'
import { pickEnemy, localMinimapTransform, minimapFocus, resetMinimapView } from './camera.js'
import { actionKeys } from './hud.js'
import {
  DEFAULT_EDGE_SENSITIVITY, DEFAULT_SENSITIVITY, clampEdgeSensitivity, clampSensitivity,
  edgeIntent, resolveCamera, panCamera, wheelCameraAction,
} from './cursor.js'
import {
  SELECTION, createSelection, boxFromPoints, boxSelection, doubleClickTowerSelection, inspectSelection,
  noneSelection, screenPoint, towerInspectSelection, towerSelection, towersInBox, workerInBox,
  workerSelection,
} from './selection.js'
import {
  BINDING_GROUPS, assignBinding, bindingLabel, defaultBindings, eventKeyCode, matchesBinding,
  normalizeBindingCode, readBindings, writeBindings,
} from './bindings.js'
import {
  castModeLabel, cycleCastMode, readCastModes, writeCastModes,
} from './castmodes.js'
import { baseStops, createAlertHistory, resolveFocusTarget, scopeAlerts, trackPingAlerts } from './camera-focus.js'
import { basicStatPages, nextBasicStatPage, normalizeBasicStatPage } from './hero-stats.js'
import { hasKeyboardFocus, isEditableTarget } from './keyboard.js'
import { WORKER, isBuilderType } from './builders.js'
import { createBlueprintLocalState, resetBlueprintLocal } from './blueprint.js'
import { createBlueprintControls } from './blueprint-ui.js'
import { createPointerConfinement } from './input-pointer.js'
import { createOrderChannel } from './input-orders.js'
import { createHeroControls } from './input-hero.js'
import { createBuilderControls } from './input-builder.js'
import { t, formatNumberFor } from './i18n.js'

// Keyboard, pointer and minimap controls. Every action goes through the same
// server-validated `send` path as the HUD buttons.
export function createInput(app, api) {
  const { view, send, update, deselect, selectItem, useItem, toast, focus, fit, togglePing, openMenu, openDraft, reject } = api
  function refused(message, detail) {
    toast(message)
    reject?.(message, detail)
  }
  app.blueprint = app.blueprint ?? createBlueprintLocalState()
  app.rushArmed = app.rushArmed ?? false
  app.relocateTowerId = app.relocateTowerId ?? null
  app.relocatePreview = app.relocatePreview ?? null
  const $ = (id) => document.getElementById(id)
  const map = $('map'),
    mini = $('mini'),
    draft = $('deploy')
  const DIALOG_IDS = [
    'howToPlay', 'discovery', 'deploy', 'menu',
    'settings', 'defeat', 'room', 'lobby', 'createRun', 'profile', 'campaignConfirm',
  ]
  const anyDialogOpen = () => DIALOG_IDS.some(id => !!($(id)?.open))
  const ended = () => app.g.phase === 'lost'
  const softwareCursor = $('softwareCursor')
  const RELEASE_KEY_STORAGE = 'bramblewatch.cursor.releaseKey.v1'
  const SENSITIVITY_STORAGE = 'bramblewatch.cursor.sensitivity.v1'
  const EDGE_SENSITIVITY_STORAGE = 'bramblewatch.camera.edgeSensitivity.v1'
  const FOLLOW_STORAGE = 'bramblewatch.camera.follow.v1'
  const DRAG_SLOP = 5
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
    failure: '',
    sensitivity: clampSensitivity(readSetting(SENSITIVITY_STORAGE, String(DEFAULT_SENSITIVITY))),
    edgeSensitivity: clampEdgeSensitivity(readSetting(EDGE_SENSITIVITY_STORAGE, String(DEFAULT_EDGE_SENSITIVITY))),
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
  }
  let bindRelease = false
  let bindBinding = null
  const PRIORITY_STORAGE = 'bramblewatch.attackMovePriority.v1'
  let bindings = readBindings(browserStorage())
  let castModes = readCastModes(browserStorage())
  let attackMovePriority = readSetting(PRIORITY_STORAGE, '') === 'cursor'
  const priorityPayload = () => attackMovePriority ? { priority: 'cursor' } : {}
  let rotateHold = null
  let followLocked = readSetting(FOLLOW_STORAGE, '') === '1'
  let alertIndex = -1
  let baseIndex = -1
  let alertHistory = createAlertHistory()
  function toggleFollowLock() {
    if (!overheadActive()) return
    if (blueprintActive()) {
      const point = app.g?.hero
      if (point && Number.isFinite(point.a) && Number.isFinite(point.b)) view.focus(point.a, point.b)
      toast(t('input.lockedBlueprint'))
      return
    }
    followLocked = !followLocked
    writeSetting(FOLLOW_STORAGE, followLocked ? '1' : '')
    if (followLocked) {
      const point = app.g?.hero
      if (point && Number.isFinite(point.a) && Number.isFinite(point.b)) view.focus(point.a, point.b)
      toast(t('input.followOn', { key: bindingLabel(bindings.common.follow) }))
    } else toast(t('input.cameraFree'))
  }
  function groupsScopeKey() {
    const g = app.g
    return g ? [g.seed ?? '', g.mode, g.area, g.world ?? '', g.frontier ?? ''].join('|') : ''
  }
  function digitFromEvent(e) {
    const match = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '') || /^([0-9])$/.exec(e.key || '')
    return match ? match[1] : null
  }
  function trackRecentAlerts() {
    if (!app.g) return
    trackPingAlerts(alertHistory, app.g.pings, groupsScopeKey(), 8)
  }
  function cycleRecentAlerts() {
    if (!app.g) return
    trackRecentAlerts()
    const alerts = scopeAlerts(alertHistory, groupsScopeKey())
    if (!alerts.length) return toast(t('input.noRecentAlerts'))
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
  let channel, builderControls, heroControls, blueprint
  const overWorld = () => pointer.overWorld()
  const pointer = createPointerConfinement(app, {
    map, view, softwareCursor, state: c, measureRect, overheadActive, anyDialogOpen, clearTransient,
    stopSteer: () => channel.stopSteer(),
    updateSteerFromPointer: (px, py) => channel.updateSteerFromPointer(px, py),
    isEditableTarget, toast, cancelBlueprintDrag: () => blueprint.cancelBlueprintDrag(),
  })
  channel = createOrderChannel(app, { view, send, toast, overWorld })
  builderControls = createBuilderControls(app, {
    view, send, update, toast, refused, ended, overWorld, priorityPayload,
    scopeKey: groupsScopeKey, bindings: () => bindings, channel,
    focus, focusWorker: () => focusOwnWorker(), chooseWorker, applySelection,
    manageTowers: api.manageTowers,
  })
  builderControls.setPendingHandler(setPending)
  heroControls = createHeroControls(app, {
    view, send, update, toast, refused, overWorld, ended, priorityPayload,
    castMode: slot => castModes[slot] ?? 'normal', bindings: () => bindings, channel,
  })
  heroControls.setCancelPending(cancelPending)
  blueprint = createBlueprintControls(app, {
    view, send, update, toast, refused, openDraft, overWorld, elementAt: pointer.elementAt, map,
    capturePointer, repair: builderControls.executeRepair, stopSteer: channel.stopSteer,
  })
  const blueprintActive = blueprint.active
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
    heroControls.clearCast()
    app.rushArmed = false
    builderControls.resetRelocateState()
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
    app.armyGroupId = null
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
    heroControls.clearCast()
    app.rushArmed = false
    if (app.menu) {
      app.menu = null
      app.tool = defaultTool()
      app.shiftPlaced = false
      update()
      return true
    }
    if (app.tool != null && (app.hero ? app.tool !== 'move' : true)) {
      if (app.tool === 'relocate') builderControls.resetRelocateState()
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
      : t('input.basicStats', { label: page.label }))
    update()
  }
  function setPending(tool) {
    heroControls.clearCast()
    app.tool = tool
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  document.onkeydown = (e) => {
    if (isEditableTarget(e.target)) return
    if ($('campaignConfirm')?.open) return
    if (hasKeyboardFocus(e.target) &&
        (e.key === ' ' || e.key === 'Enter' || e.key === 'Tab' || e.key.startsWith('Arrow'))) return
    const bcode = eventKeyCode(e)
    if (e.key === 'Shift') app.keys.add('shift')
    const hKey = (e.key.toLowerCase() === 'h' || e.code === 'KeyH') && !e.repeat && !e.altKey && !e.metaKey
    if (hKey && draft.open) {
      e.preventDefault()
      e.stopImmediatePropagation()
      draft.close()
      return
    }
    const g = app.g, hero = app.hero
    if (!g) return
    if (!e.altKey && !e.ctrlKey && !e.metaKey && matchesBinding(bcode, bindings.common.pause)) {
      e.preventDefault()
      if (!e.repeat && app.online && !ended()) send('pause', null, { paused: !g.paused })
      return
    }
    if (anyDialogOpen()) return
    if (g.maul && g.hero.active && !ended() && !e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === 'F2') {
        e.preventDefault()
        if (!e.repeat) applySelection(createSelection(SELECTION.BARRACKS))
        return
      }
      if (app.selection.kind === SELECTION.BARRACKS) {
        const index = [...'qwerasdfyxcv'].indexOf(e.key.toLowerCase())
        if (index >= 0) {
          e.preventDefault()
          if (!e.repeat) $('maulOrders').children[index]?.click()
          return
        }
      }
    }
    if (g.hero.type === 'ranger') {
      if (hKey && !e.repeat) {
        e.preventDefault()
        $('role').click()
      }
      return
    }
    if ((isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const roads = isForkedPath(g) ? FORKED_PATH_ROADS : isIronwood(g) ? IRONWOOD_ROADS
        : isGatheringStorm(g) ? GATHERING_STORM_ROADS : THREE_WATCHES_ROADS
      const road = roads.find(item => bcode === item.shortcut || e.key === item.shortcut)
      if (road) {
        e.preventDefault()
        const glade = mapAt(g, 0).glades?.find(site =>
          site.id === road.id + (isThreeWatches(g) ? '-outer' : '-straight'))
        if (glade && !isGatheringStorm(g)) view.focus(glade.cx, glade.cy)
        else view.focus(forestX(g) + road.entry.a, road.entry.b)
        const label = isGatheringStorm(g) ? 'light.gatheringRoad.' : 'light.forkedRoad.'
        toast(t('input.roadCamera', { road: t(label + road.id) }))
        return
      }
    }
    if (blueprintActive() && !e.ctrlKey && !e.altKey && !e.metaKey && app.menu !== 'buildings') {
      const direction = ['up', 'left', 'down', 'right'].find(id => matchesBinding(bcode, bindings.blueprint[id]))
      if (direction) {
        e.preventDefault()
        if (!e.repeat && !g.hero.respawn && !g.paused) {
          blueprint.startWalk(bcode, direction)
        }
        return
      }
    }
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
    if (cameraMods && matchesBinding(bcode, bindings.common.follow) && !builderControls.workerCommandKey(e, bcode)) {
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
      if (!e.repeat && builderControls.builderActive()) {
        if (blueprintActive()) focusOwnWorker()
        else if (app.selection.kind === SELECTION.WORKER) focusOwnWorker()
        else chooseWorker(app.seat)
      }
      return
    }
    const k = actionKeys.includes(raw) ? raw : actionKeys.includes(code) ? code : raw
    const slot = actionKeys.indexOf(k)
    const heroSlot = hero
      ? [0, 1, 2, 3].findIndex(index => matchesBinding(bcode, bindings.hero['cast' + index]))
      : -1
    if (hero && heroSlot >= 0 && e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) heroControls.beginCast(heroSlot, bcode, e)
      return
    }
    if (hero && heroSlot >= 0 && e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) heroControls.beginCast(heroSlot, bcode, e)
      return
    }
    if (hero && heroSlot >= 0 && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) heroControls.beginCast(heroSlot, bcode, e)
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
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.upgradePlanner)) {
          e.preventDefault()
          if (!e.repeat) blueprint.toggleBlueprintPlanner('upgrade')
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.sellPlanner)) {
          e.preventDefault()
          if (!e.repeat) blueprint.toggleBlueprintPlanner('sell')
          return
        }
      }
      if (!e.altKey && !e.metaKey && e.ctrlKey) {
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.removeGhosts)) {
          e.preventDefault()
          if (!e.repeat) blueprint.toggleBlueprintPlanner('removeGhosts')
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.copy)) {
          e.preventDefault()
          if (!e.repeat) blueprint.startBlueprintCopy()
          return
        }
        if (!e.shiftKey && matchesBinding(bcode, bindings.blueprint.paste)) {
          e.preventDefault()
          if (!e.repeat) blueprint.pasteBlueprintLatest()
          return
        }
        if (matchesBinding(bcode, bindings.blueprint.undo)) {
          e.preventDefault()
          if (!e.repeat) {
            if (e.shiftKey) blueprint.redoBlueprint()
            else blueprint.undoBlueprint()
          }
          return
        }
      }
      if (!e.altKey && !e.metaKey && !e.ctrlKey) {
        if (matchesBinding(bcode, bindings.blueprint.rotate)) {
          e.preventDefault()
          if (!e.repeat) blueprint.rotateBlueprintHand(e.shiftKey ? -1 : 1)
          return
        }
        if (!e.shiftKey) {
          const digit = digitFromEvent(e)
          if (digit != null && digit >= '1' && digit <= '6') {
            e.preventDefault()
            if (!e.repeat) blueprint.equipBlueprintQuickbarSlot(g, Number(digit))
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.pick)) {
            e.preventDefault()
            if (!e.repeat) blueprint.pickOrClearBlueprint()
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.flipH)) {
            e.preventDefault()
            if (!e.repeat) blueprint.mirrorBlueprintHand('x')
            return
          }
          if (matchesBinding(bcode, bindings.blueprint.flipV)) {
            e.preventDefault()
            if (!e.repeat) blueprint.mirrorBlueprintHand('y')
            return
          }
          if (e.key === 'Escape' && (state.hand || state.copyBox || state.drag || state.planner)) {
            e.preventDefault()
            if (!e.repeat) blueprint.clearBlueprintHand()
            return
          }
        }
      }
    }
    if (!hero && (e.ctrlKey || e.altKey) && !e.metaKey &&
        matchesBinding(bcode, bindings.builder.centerSelection)) {
      e.preventDefault()
      if (!e.repeat) builderControls.centerSelection()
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
        if (!e.repeat) builderControls.assignGroupSelection(digit, e.shiftKey)
        return
      }
      if (!blueprintActive() && !e.ctrlKey && !e.shiftKey && digit != null) {
        e.preventDefault()
        if (!e.repeat) builderControls.recallGroupSelection(digit)
        return
      }
      if (e.ctrlKey && !e.shiftKey && app.selection.kind === SELECTION.TOWERS && (slot === 0 || slot === 2 || slot === 3)) {
        e.preventDefault()
        if (!e.repeat) builderControls.runTowerAction(slot, true)
        return
      }
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (hero) {
      const allySlot = [0, 1, 2, 3].findIndex(index =>
        matchesBinding(bcode, bindings.hero['ally' + (index + 1)]))
      if (allySlot >= 0) {
        e.preventDefault()
        heroControls.pressAlly(allySlot)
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
        if (!e.repeat) heroControls.oneStepAttackMove()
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
        if (!e.repeat) heroControls.stop()
        return
      }
      if (matchesBinding(bcode, bindings.hero.suspend)) {
        if (!e.repeat) heroControls.startSuspend()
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
        heroControls.beginCast(heroSlot, bcode, e)
        return
      }
      return
    }
    // Builder keyboard commands.
    if (e.key === 'Tab' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) builderControls.cycleTowerSubgroup()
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
      builderControls.runTowerAction(slot)
      return
    }
    if (!blueprintActive() && app.g?.hero?.type === WORKER && app.selection.kind === SELECTION.TOWERS &&
        matchesBinding(bcode, bindings.builder.relocate)) {
      e.preventDefault()
      builderControls.toggleRelocate()
      return
    }
    if (builderControls.workerFocus()) {
      builderControls.handleWorkerKey(e, bcode, g)
    }
  }
  document.onkeyup = (e) => {
    const bcode = eventKeyCode(e)
    blueprint.releaseWalkKey(bcode)
    heroControls.releaseHeroKeys(bcode)
    if (rotateHold && (matchesBinding(bcode, bindings.common.rotateLeft) ||
        matchesBinding(bcode, bindings.common.rotateRight))) {
      view.rotate(rotateHold.base)
      rotateHold = null
      return
    }
    heroControls.releaseCastAndSuspend(bcode)
    if (app.shiftPlaced && builderControls.workerFocus() && app.tool === 'build' && e.key === 'Shift') {
      app.shiftPlaced = false
      app.tool = null
      app.menu = null
      update()
    }
    app.arrows.delete(e.key)
    app.keys.delete(e.key.toLowerCase())
  }
  function clearPointers() {
    miniPan = null
    if (miniRotate) miniRotate = null
    app.pointer = app.drag = null
    app.pointerOverWorld = false
    app.minimapDrag = false
    app.marquee = null
    channel.stopSteer()
  }
  window.onblur = () => {
    if (typeof clearTransient === 'function') clearTransient('blur')
    else { app.keys.clear(); app.arrows.clear(); clearPointers() }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && typeof clearTransient === 'function') clearTransient('hidden')
  })
  function applyCameraWheel(e) {
    const action = wheelCameraAction(e)
    if (action.kind === 'orbit') {
      view.rotate(view.angle - action.dx * Math.PI / 600, view.tilt + action.dy * Math.PI / 900)
      return true
    }
    if (action.kind === 'pan') {
      if (action.dx || action.dy)
        view.move(view.a + action.dx / view.z, view.b + action.dy / view.z)
      return true
    }
    return false
  }
  map.onwheel = (e) => {
    e.preventDefault()
    if (blueprintActive() && app.menu === 'buildings') return
    if (blueprint.blueprintWheel(e)) return
    if (applyCameraWheel(e)) return
    view.zoom(view.z * Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0018), e.clientX, e.clientY)
  }
  function rightClickWorld(point, i, e, { mini = false, world = null } = {}) {
    const g = app.g
    if (!g || ended() || !app.online) return false
    if (app.hero) return heroControls.rightClickWorld(point, i, e, { mini, world })
    return builderControls.rightClickWorld(point, i, e, { mini, world })
  }
  function handleRightClick(e) {
    const g = app.g
    if (!g || ended()) return
    if (app.tool === 'recipe') return cancelPending()
    if (blueprintActive()) {
      blueprint.handleRightClick(e)
      return
    }
    if (hasPending()) {
      cancelPending()
      channel.stopSteer()
      return
    }
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    const result = rightClickWorld(point, i, e, { world })
    if (app.hero && result === 'move' && !e.shiftKey) channel.startSteer(point, i)
    else channel.stopSteer()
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
            blueprint.cancelBlueprintDrag()
            blueprint.clearPlannerTool()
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
      if (e.button === 0 && app.tool === 'recipe' && !e.altKey) {
        e.preventDefault()
        const i = view.tile(...view.world(e.clientX, e.clientY), g)
        if (i != null) {
          send('markSquare', i, { recipe: $('recipeChoice').value })
          app.tool = null
          update()
        }
        return
      }
      if (e.button === 0 && app.tool !== 'ping' && blueprintActive() && app.blueprint.copyBox) {
        e.preventDefault()
        blueprint.startBlueprintPointer(e, g)
        return
      }
      if (e.button === 0 && e.altKey && !e.ctrlKey && !e.metaKey &&
          g && app.online && !ended()) {
        e.preventDefault()
        capturePointer(map, e.pointerId)
        const rotate = e.shiftKey
        app.drag = {
          id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
          point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: e.button,
          shift: e.shiftKey, kind: rotate ? 'rotate' : 'pan',
          angle: rotate ? view.angle : null, tilt: rotate ? view.tilt : null,
          ping: view.surfacePoint(...view.world(e.clientX, e.clientY), g),
        }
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
            applySelection(doubleClickTowerSelection(g, tower, view, noneSelection()))
            return
          }
        }
        channel.sendPingPoint(point, g, {
          kind: e.ctrlKey ? 'caution' : 'alert',
        })
        return
      }
      if (e.button === 0 && !e.altKey && !e.ctrlKey && !e.metaKey && blueprintActive() &&
          blueprint.startBlueprintPointer(e, g))
        return
      capturePointer(map, e.pointerId)
      const base = {
        id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: e.button,
        shift: e.shiftKey,
      }
      if (e.button === 1) {
        const pan = e.shiftKey && !e.altKey
        app.drag = {
          ...base,
          kind: pan ? 'pan' : 'rotate',
          angle: pan ? null : view.angle,
          tilt: pan ? null : view.tilt,
        }
      } else {
        const pending = hero || app.tool != null || !!app.menu
        app.drag = { ...base, kind: pending ? 'click' : 'marquee', angle: null }
      }
      return
    }
  }
  map.onpointermove = (e) => {
    if (e.pointerType === 'mouse') {
      const drag = app.drag
      if (drag?.id !== e.pointerId) return
      if (String(drag.kind ?? '').startsWith('blueprint-')) {
        blueprint.handlePointerMove(e, drag)
        return
      }
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (drag.kind === 'rotate') {
        if (drag.ping && !drag.moved &&
            Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) <= DRAG_SLOP)
          return
        view.rotate(drag.angle - dx * Math.PI / 600, (drag.tilt ?? view.tilt) + dy * Math.PI / 900)
        drag.moved = true
        return
      }
      if (drag.kind === 'pan') {
        if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_SLOP)
          drag.moved = true
        if (drag.moved) view.anchor(drag.point, e.clientX, e.clientY)
        return
      }
      if (drag.kind === 'marquee') {
        if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_SLOP)
          drag.moved = true
        if (drag.moved)
          app.marquee = marqueeBox(drag, e.clientX, e.clientY)
        return
      }
      if (drag.kind === 'click') {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_SLOP) drag.moved = true
      }
      return
    }
  }
  function finishMouseTap(e, g, hero) {
    if (e.button !== 0) return
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (app.tool === 'ping') {
      if (!channel.sendPingPoint(point, g, { kind: e.ctrlKey ? 'caution' : 'alert' })) return
      app.tool = hero ? 'move' : null
      update()
      return
    }
    if (g.maul && !app.tool && g.hero.active) {
      const tile = maulBarracks(g)
      const [cx, cy] = screenPoint(view, x(tile, g.width), y(tile, g.width), 1.6)
      const [, base] = screenPoint(view, x(tile, g.width), y(tile, g.width))
      if (i === tile || (Math.abs(e.clientX - cx) <= 53 && e.clientY >= cy - 16 && e.clientY <= base))
        return applySelection(createSelection(SELECTION.BARRACKS))
    }
    if (app.site != null) {
      const onSite = ruinFootprint(g, g.frontier).some(t => globalTile(g, t, g.frontier) === i)
      if (onSite || api.hitRuin(g.frontier, view, e.clientX, e.clientY)) return $('ruin').click()
    }
    if (isGatheringStorm(g)) {
      const group = pickGatheringStormGroup(g, point)
      if (group) {
        app.armyGroupId = group.id
        app.enemyId = null
        app.selection = noneSelection()
        app.tool = hero ? 'move' : null
        app.menu = null
        update()
        return
      }
      if (app.armyGroupId != null) app.armyGroupId = null
    }
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (hero) {
      if (heroControls.executePending(e, g, point, i, world, unit)) return
      if (unit) return chooseInspect(unit.id)
      if (app.enemyId != null && app.selection.kind === SELECTION.INSPECT) return chooseNone()
      return
    }
    if (app.tool === 'relocate') {
      builderControls.executeRelocateAt(g, i)
      return
    }
    if (app.tool === 'focus') {
      if (!unit) return toast(t('input.chooseVisibleEnemy'))
      builderControls.sendFocus(unit.id)
      app.tool = null
      update()
      return
    }
    if (app.tool === 'build' || app.tool === 'repair' || app.tool === 'rush') {
      builderControls.executePending(e, g, i)
      return
    }
    if (channel.clickHitsWorker(e, g)) return blueprintActive() ? focusOwnWorker() : chooseWorker(app.seat)
    if (unit) return chooseInspect(unit.id)
    const tower = g.towers.find((t) => t.i === i)
    if (tower) {
      if (blueprintActive()) return chooseTowerInspect(tower.id)
      if (e.shiftKey) applySelection(boxSelection(app.selection, { towers: [tower], shift: true }))
      else chooseTowers([tower])
      return
    }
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
    const ownWorker = app.g.hero?.type === WORKER && builderControls.builderActive() && workerInBox(g.hero, box, view)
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
        blueprint.finishBlueprintPointer(e, drag)
        return
      }
      if (drag.kind === 'rotate' || drag.kind === 'pan') {
        if (!drag.moved && drag.ping && g && !ended())
          channel.sendPingPoint(drag.ping, g, { kind: 'alert' })
        return
      }
      if (!g || ended()) return
      if (drag.moved) {
        if (drag.kind === 'marquee') finishMarquee(e, drag)
        return
      }
      finishMouseTap(e, g, hero)
      return
    }
  }
  map.onpointercancel = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id === e.pointerId) {
        if (String(app.drag.kind ?? '').startsWith('blueprint-')) blueprint.cancelBlueprintDrag()
        else app.drag = null
      }
      app.marquee = null
      return
    }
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
    update()
  }
  map.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id === e.pointerId) {
        if (String(app.drag.kind ?? '').startsWith('blueprint-')) blueprint.cancelBlueprintDrag()
        else app.drag = null
      }
      app.marquee = null
      return
    }
  }
  let miniRotate = null, miniPan = null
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
    channel.sendPingPoint([u, v], app.g, {
      requireCell: false,
      kind: e.ctrlKey ? 'caution' : 'alert',
    })
    app.tool = app.hero ? 'move' : null
    update()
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
        if (!builderControls.workerFocus() && !app.hero) return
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
        channel.sendPingPoint([u, v], app.g, {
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
  }
  mini.onpointerup = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      if (!miniRotate && !miniPan) app.minimapDrag = false
      return
    }
  }
  mini.onpointercancel = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      app.minimapDrag = false
      return
    }
  }
  mini.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      if (miniPan === e.pointerId) miniPan = null
      if (!miniRotate && !miniPan) app.minimapDrag = false
      return
    }
  }
  mini.ondblclick = () => resetMinimapView(app.miniView)
  mini.onwheel = (e) => {
    if (!app.g) return
    e.preventDefault()
    if (blueprint.blueprintWheel(e)) return
    const state = app.miniView
    if (e.altKey && !e.ctrlKey) {
      const action = wheelCameraAction(e)
      state.angle = (Number.isFinite(state.angle) ? state.angle : 0) - action.dx * Math.PI / 600
      state.tilt = Math.max(Math.PI / 9, Math.min(4 * Math.PI / 9,
        (Number.isFinite(state.tilt) ? state.tilt : Math.asin(0.5)) + action.dy * Math.PI / 900))
      return
    }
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
  function capturePointer(el, id) {
    try { el.setPointerCapture?.(id) } catch {}
  }
  function clearTargeting() {
    heroControls.clearCast()
    heroControls.stopSuspend()
    channel.stopSteer()
    app.menu = null
    app.shiftPlaced = false
    app.marquee = null
    app.localOrder = null
    if (app.tool != null && (app.hero ? app.tool !== 'move' : true)) {
      if (app.tool === 'relocate') builderControls.resetRelocateState()
      app.tool = app.hero ? 'move' : null
      update?.()
    }
  }
  function clearTransient(reason = 'blur') {
    blueprint.releaseBlueprintWalk()
    const hadStats = app.statsHeld
    const hadBlueprint = !!(app.blueprint && (app.blueprint.preview || app.blueprint.copyBox ||
      app.menu === 'buildings'))
    app.statsHeld = false
    if (rotateHold) {
      view.rotate(rotateHold.base)
      rotateHold = null
    }
    heroControls.clearCast()
    heroControls.clearPeeks()
    if (reason === 'reset') {
      builderControls.resetGroups()
      alertIndex = -1
      baseIndex = -1
      alertHistory = createAlertHistory()
    }
    if (reason === 'role' || reason === 'reset') app.basicStatsPage = 0
    if (app.blueprint) {
      if (reason === 'reset') resetBlueprintLocal(app.blueprint)
      else {
        blueprint.cancelBlueprintDrag()
        app.blueprint.copyBox = false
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
    builderControls.resetRelocateState()
    app.rushArmed = false
    app.keys.clear()
    app.arrows.clear()
    clearPointers()
    pointer.resetTransientPointer()
    clearTargeting()
    pointer.updateSoftwareCursor({ x: 0, y: 0 })
    if (hadStats || hadBlueprint) update()
  }
  const GAME_SURFACE_SELECTOR = '#map, #mini, #overview, #world, #woods, #camp'
  document.addEventListener('contextmenu', event => {
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest(GAME_SURFACE_SELECTOR)) event.preventDefault()
  }, true)

  window.addEventListener('pointermove', event => {
    if (pointer.isSynthetic(event)) return
    if (pointer.isLocked()) {
      // Firefox stops emitting compatibility mousemove while a button is held
      // if pointerdown/pointermove is canceled, so keep native defaults intact.
      event.stopImmediatePropagation?.()
      return
    }
    if (app.g?.hero.type === 'ranger') return
    if (event.pointerType === 'mouse') {
      pointer.updateNativePointer(event)
      channel.updateSteerFromPointer(c.x, c.y)
    }
  }, true)
  window.addEventListener('mousemove', event => {
    if (pointer.isSynthetic(event)) return
    if (!pointer.isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    pointer.handleLockedMove(event)
  }, true)
  window.addEventListener('pointerdown', event => {
    if (pointer.isSynthetic(event)) return
    if (pointer.isLocked()) {
      event.stopImmediatePropagation?.()
      pointer.handleLockedDown(event)
      return
    }
    if (app.g?.hero.type === 'ranger') return
    if (event.pointerType === 'mouse') {
      pointer.updateNativePointer(event)
      channel.updateSteerFromPointer(c.x, c.y)
    }
  }, true)
  window.addEventListener('pointerup', event => {
    if (pointer.isSynthetic(event)) return
    if (!pointer.isLocked()) {
      if (event.pointerType === 'mouse' && event.button === 2) channel.stopSteer()
      return
    }
    event.stopImmediatePropagation?.()
    pointer.handleLockedUp(event)
    if (event.button === 2) channel.stopSteer()
  }, true)
  window.addEventListener('pointercancel', event => {
    if (pointer.isSynthetic(event)) return
    if (!pointer.isLocked()) {
      channel.stopSteer()
      return
    }
    event.stopImmediatePropagation?.()
    channel.stopSteer()
    pointer.cancelLockedPress()
    if (c.locked) pointer.setHover(pointer.elementAt(c.x, c.y))
  }, true)
  window.addEventListener('pointerup', event => {
    if (pointer.isSynthetic(event) || pointer.isLocked()) return
    if (event.pointerType !== 'mouse' || event.button !== 0) return
    const target = event.target instanceof Element ? event.target : null
    if (!target?.closest(GAME_SURFACE_SELECTOR)) return
    pointer.requestConfine()
  })
  window.addEventListener('click', event => {
    // Keep suppressing native clicks delivered to the locked map element, but
    // allow programmatic button clicks that drive gameplay shortcuts.
    if (pointer.isSynthetic(event) || !pointer.isLocked() || !event.isTrusted) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }, true)
  window.addEventListener('dblclick', event => {
    if (pointer.isSynthetic(event) || !pointer.isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
  }, true)
  window.addEventListener('wheel', event => {
    if (pointer.isSynthetic(event) || !pointer.isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    pointer.routeLockedWheel(event)
  }, { capture: true, passive: false })
  window.addEventListener('pointerout', event => {
    if (pointer.isSynthetic(event) || pointer.isLocked() || event.pointerType !== 'mouse') return
    if (!event.relatedTarget) pointer.leaveViewport()
  }, true)
  window.addEventListener('keydown', event => {
    if (pointer.isSynthetic(event)) return
    if (bindBinding) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      if (event.repeat) return
      if (event.code !== 'Escape' && event.key !== 'Escape') {
        const code = eventKeyCode(event)
        bindings = assignBinding(bindings, bindBinding.role, bindBinding.id, code)
        writeBindings(browserStorage(), bindings)
        toast(t('input.keyBinding', { key: bindingLabel(normalizeBindingCode(code)) }))
        app.onBindingsChanged?.()
      }
      bindBinding = null
      return
    }
    if (bindRelease) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      if (event.repeat) return
      if (event.code !== 'Escape') {
        c.releaseKey = event.code
        writeSetting(RELEASE_KEY_STORAGE, event.code)
        toast(t('input.cursorReleaseKey', { key: pointer.keyLabel(event.code) }))
      }
      bindRelease = false
      return
    }
    if (!pointer.isLocked() || event.repeat) return
    if (event.code === 'Escape' || event.key === 'Escape') {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      pointer.releaseConfine('escape')
      return
    }
    if (event.code === c.releaseKey || (c.releaseKey === 'Backquote' && event.key === '`')) {
      event.preventDefault?.()
      event.stopImmediatePropagation?.()
      pointer.releaseConfine('key')
    }
  }, true)
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement === map) pointer.lockAcquired()
    else if (c.locked) pointer.lockLost('lock')
  })
  document.addEventListener('pointerlockerror', () => pointer.failConfine('Cursor confinement was not allowed'))
  document.addEventListener('focusin', event => {
    if (!isEditableTarget(event.target)) return
    if (c.locked) pointer.releaseConfine('text')
    else clearTransient('text')
  })
  window.addEventListener('resize', pointer.reconfigure)
  document.addEventListener('fullscreenchange', pointer.reconfigure)
  pointer.watchDpr()
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        if (!(change.target instanceof HTMLDialogElement) || !change.target.open) continue
        if (c.locked) pointer.releaseConfine('dialog')
        else clearTransient('modal')
      }
    })
    for (const dialog of document.querySelectorAll('dialog'))
      observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
  }
  builderControls.bindButtons()
  function sensitivityText(value) {
    return formatNumberFor(Number(value.toFixed(2))) + '×'
  }
  function setSensitivity(value) {
    c.sensitivity = clampSensitivity(value)
    writeSetting(SENSITIVITY_STORAGE, String(c.sensitivity))
    return c.sensitivity
  }
  function setEdgeSensitivity(value) {
    c.edgeSensitivity = clampEdgeSensitivity(value)
    writeSetting(EDGE_SENSITIVITY_STORAGE, String(c.edgeSensitivity))
    return c.edgeSensitivity
  }
  function sensitivityLabel() {
    return sensitivityText(c.sensitivity)
  }
  function edgeSensitivityLabel() {
    return sensitivityText(c.edgeSensitivity)
  }
  function frameCamera(dtMs, options = {}) {
    trackRecentAlerts()
    blueprint.frameWalk(options.blocked)
    const edge = c.inside && c.fresh && !options.blocked ? edgeIntent(c.x, c.y, c.rect) : { x: 0, y: 0 }
    const intent = resolveCamera({
      blocked: !!options.blocked,
      minimap: !!app.minimapDrag,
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
        pointer.updateSoftwareCursor(visual)
      }
    }
    const moved = panCamera(view, intent, dtMs, { sensitivity: c.edgeSensitivity })
    if (moved && app.drag?.kind === 'marquee' && app.drag.moved)
      app.marquee = marqueeBox(app.drag, c.x, c.y)
    return { ...intent, moved }
  }
  app.focusActions = {
    target: builderControls.armFocusTargeting,
    clear: builderControls.clearFocusSelection,
  }
  app.blueprintActions = blueprint.actions
  return {
    frame: frameCamera,
    focusTarget(seat, g = app.g) {
      if (!g || !overheadActive()) return null
      return resolveFocusTarget(g, seat ?? app.seat, {
        peeks: heroControls.peeks(),
        center: app.keys.has('center'),
        follow: blueprintActive() || followLocked,
      })
    },
    followLocked: () => followLocked,
    overWorld,
    isLocked: () => c.locked,
    requestConfine: pointer.requestConfine,
    release: pointer.releaseConfine,
    clearTransient,
    sensitivity: () => c.sensitivity,
    setSensitivity,
    sensitivityLabel,
    edgeSensitivity: () => c.edgeSensitivity,
    setEdgeSensitivity,
    edgeSensitivityLabel,
    bindNextReleaseKey() {
      bindBinding = null
      bindRelease = true
      toast(t('input.pressReleaseKey'))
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
      bindRelease = false
      bindBinding = { role, id }
      toast(t('input.pressKey'))
    },
    cancelBindingCapture() {
      bindBinding = null
    },
    resetBindings(role) {
      const defaults = defaultBindings()
      bindings[role] = defaults[role]
      bindings.common = defaults.common
      writeBindings(browserStorage(), bindings)
      app.onBindingsChanged?.()
      toast(t('input.bindingsReset'))
    },
    bindingLabel(role, id) {
      const value = bindings[role]?.[id]
      return value ? bindingLabel(value) : t('bindings.unbound')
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
      writeCastModes(browserStorage(), castModes)
      const label = castModeLabel(castModes[slot])
      toast(t('input.castMode', { slot: slot + 1, mode: t('settings.castMode.' + castModes[slot], undefined, label) }))
      app.onBindingsChanged?.()
      return label
    },
    attackMovePriority: () => attackMovePriority,
    cycleAttackMovePriority() {
      attackMovePriority = !attackMovePriority
      writeSetting(PRIORITY_STORAGE, attackMovePriority ? 'cursor' : '')
      return attackMovePriority
    },
    releaseKeyLabel: () => pointer.keyLabel(c.releaseKey),
  }
}
