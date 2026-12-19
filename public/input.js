import { ruinFootprint } from './expedition.js'
import { globalTile, worldCell, sectorStart, sectorEnd, H } from './world.js'
import { skill } from './config.js'
import { pickEnemy, localMinimapTransform, minimapFocus, resetMinimapView } from './camera.js'
import { actionKeys } from './hud.js'
import {
  angleDelta, isDoubleTap, isTap, pinchGeometry, pinchZoom, rememberTap, slopFor,
} from './gestures.js'
import {
  DEFAULT_SENSITIVITY, clampCursor, clampSensitivity, edgeIntent, inBounds, moveLogicalCursor,
  panCamera, resolveCamera,
} from './cursor.js'

// Keyboard, pointer and minimap controls. Every action goes through the same
// server-validated `send` path as the HUD buttons.
export function createInput(app, api) {
  const { view, send, update, deselect, selectItem, useItem, toast, focus, fit, togglePing } = api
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
  function updatePointerSnapshot(e) {
    if (!c.inside) {
      app.pointer = null
      app.pointerOverWorld = false
      return
    }
    app.pointer = {
      clientX: c.x, clientY: c.y, pointerType: 'mouse',
      button: e?.button ?? 0, buttons: e?.buttons ?? 0,
      shiftKey: !!e?.shiftKey, ctrlKey: !!e?.ctrlKey, altKey: !!e?.altKey, metaKey: !!e?.metaKey,
    }
    app.pointerOverWorld = overWorld()
  }

  const heroShortcuts = {
    s: () => focus(sectorStart(app.g) + 15),
    d: () => focus(sectorEnd(app.g)),
    f: fit,
    y: () => view.zoom(view.z / 1.25),
    x: () => view.zoom(view.z * 1.25),
    c: () => (app.grid = !app.grid),
    v: deselect,
  }

  function heroPoint() {
    const i = worldCell(app.g, app.g.hero.a, app.g.hero.b)
    return { i, a: app.g.hero.a, b: app.g.hero.b }
  }
  function smartCast(slot) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const spell = skill(g.hero, slot)
    if (spell.shape === 'self') {
      const point = heroPoint()
      if (point.i != null) send('cast', point.i, { a: point.a, b: point.b, slot })
      return
    }
    if (!app.pointer || !overWorld()) return toast('Point at the map to cast')
    const point = view.surfacePoint(...view.world(app.pointer.clientX, app.pointer.clientY), g)
    const i = worldCell(g, ...point)
    if (i == null) return toast('Point at the map to cast')
    const far = spell.shape !== 'line' &&
      Math.hypot(point[0] - g.hero.a, point[1] - g.hero.b) > spell.range
    send('cast', i, { a: point[0], b: point[1], slot, queue: far })
  }
  function selfCast(slot) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const point = heroPoint()
    if (point.i == null) return
    send('cast', point.i, { a: point.a, b: point.b, slot, self: true })
  }

  let focusOnRelease = false
  const mapPointers = new Map()
  let mapDrag = null, mapPinch = null, mapTap = null
  const miniPointers = new Map()
  let miniDrag = null, miniGesture = null, miniTap = null
  document.onkeydown = (e) => {
    if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return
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
    const raw = e.key.toLowerCase()
    const code = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase()
    if (e.altKey && !e.ctrlKey && !e.metaKey && (code === 'f' || raw === 'f' || raw === 'ƒ')) {
      e.preventDefault()
      if (!e.repeat) togglePing?.()
      return
    }
    if (raw === 'j' && !e.repeat && !e.metaKey && !e.ctrlKey && !$('openBook').hidden) return $('openBook').click()
    const k = actionKeys.includes(raw) ? raw : actionKeys.includes(code) ? code : raw
    const slot = actionKeys.indexOf(k)
    if (hero && slot >= 0 && e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) send('learn', null, { slot })
      return
    }
    if (hero && slot >= 0 && e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) selfCast(slot)
      return
    }
    if (hero && slot >= 0 && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      if (!e.repeat) smartCast(slot)
      return
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const itemDigit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1] ?? /^([1-4])$/.exec(raw)?.[1]
    if (hero && itemDigit) {
      if (!e.repeat) selectItem(Number(itemDigit) - 1)
      return
    }
    if (hero && k === 'u') {
      if (!e.repeat) useItem()
      return
    }
    if (k === 'h') {
      if (!e.repeat) $('role').click()
      return
    }
    if ((hero || g.hero.player) && k === 'a') {
      if (!e.repeat) focusOnRelease = hero
      app.keys.add(k)
      return
    }
    if ((hero || g?.hero.player) && k === ' ') {
      e.preventDefault()
      app.keys.add(k)
      return
    }
    if (e.key.startsWith('Arrow')) {
      app.arrows.add(e.key)
      e.preventDefault()
    }
    if (e.repeat) return
    if (k === 'escape') return deselect()
    if (slot >= 0) {
      if (hero) $('cast' + slot).click()
      else {
        const row = app.selected.length ? 'actions' : 'towers'
        $(row).children[slot]?.click()
      }
    } else if (hero && Object.hasOwn(heroShortcuts, k)) heroShortcuts[k]()
  }
  document.onkeyup = (e) => {
    if (e.key.toLowerCase() === 'a' && focusOnRelease) {
      if (app.hero && app.keys.has('a')) focus(sectorStart(app.g))
      focusOnRelease = false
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
    view.zoom(view.z * Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0018), e.clientX, e.clientY)
  }
  // Firefox can bypass contextmenu handlers on Shift-right-click.
  function queueOrder(e) {
    if (app.keys.has('a')) focusOnRelease = false
    return !!e.shiftKey || app.keys.has('a')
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
  map.onpointerdown = (e) => {
    view.cancelGuide()
    const g = app.g, hero = app.hero
    if (e.pointerType === 'mouse') {
      if (e.button === 2) e.preventDefault()
      if (app.drag) return
      if (g && e.button === 2 && app.tool === 'ping') {
        app.tool = hero ? 'move' : null
        update()
        return
      }
      if ((hero || g?.hero.player) && g && !ended() && e.button === 2) {
        const world = view.world(e.clientX, e.clientY)
        const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
        const point = view.surfacePoint(...world, g)
        const i = worldCell(g, ...point)
        const queue = queueOrder(e)
        if (hero || !queue) app.tool = hero ? 'move' : null
        app.selected = []
        app.enemyId = unit ? unit.id : null
        if (unit) send('attack', null, { id: unit.id, queue })
        else send('move', i, { a: point[0], b: point[1], nearest: true, queue })
        update()
        return
      }
      if (e.button === 1) e.preventDefault()
      capturePointer(map, e.pointerId)
      app.drag = { angle: e.button === 1 ? view.angle : null, id: e.pointerId, x: e.clientX, y: e.clientY, point: view.ground(...view.world(e.clientX, e.clientY)), moved: false }
      return
    }
    // Touch and pen: track up to two pointers for tap, drag and pinch.
    if (!g || e.button !== 0 || mapPointers.size >= 2) return
    app.pointer = null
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
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (drag.angle != null) {
        view.rotate(drag.angle - dx * Math.PI / 600, view.tilt + dy * Math.PI / 900)
        drag.y = e.clientY
        return
      }
      if (Math.hypot(dx, dy) > slopFor('mouse')) drag.moved = true
      if (drag.moved) view.anchor(drag.point, e.clientX, e.clientY)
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
      if (i == null) return toast('Ping inside the map')
      send('ping', null, {
        a: Math.max(0, Math.min(g.width - 1, point[0])),
        b: Math.max(-view.margin, Math.min(H - 1 + view.margin, point[1])),
      })
      app.tool = hero ? 'move' : null
      update()
      return
    }
    if (app.site != null) {
      const onSite = ruinFootprint(g, g.frontier).some(t => globalTile(g, t, g.frontier) === i)
      if (onSite || api.hitRuin(g.frontier, view, e.clientX, e.clientY)) return $('ruin').click()
    }
    if (hero) {
      if (app.tool === 'move' || app.tool == null) {
        const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
        app.selected = []
        app.tool = 'move'
        app.enemyId = unit ? unit.id : null
        if (unit) send('attack', null, { id: unit.id, queue: false })
        else if (i != null) send('move', i, { a: point[0], b: point[1], nearest: true, queue: false })
        update()
      } else if (Number.isInteger(app.tool)) {
        if (i == null) return
        send('cast', i, { a: point[0], b: point[1], slot: app.tool, queue: false })
        app.tool = 'move'
        update()
      }
      return
    }
    const ally = g.allies.find(u => u.structure && u.i === i)
    if (ally && g.hero.type === -1) return send('repair', null, { id: ally.id })
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit) {
      mapTap = null
      app.selected = []
      app.tool = null
      app.enemyId = unit.id
      update()
      return
    }
    const tower = g.towers.find((t) => t.i === i)
    const now = performance.now()
    if (tower) {
      app.enemyId = null
      if (app.tool !== 'build' && isDoubleTap(mapTap, e.clientX, e.clientY, now)) {
        mapTap = null
        app.selected = g.towers.filter((t) => t.type === tower.type)
        app.tool = null
      } else {
        mapTap = app.tool === 'build' ? null : rememberTap(e.clientX, e.clientY, now)
        app.selected = [tower]
        app.tool = null
      }
      update()
    } else if (app.selected.length) {
      mapTap = null
      deselect()
    } else {
      mapTap = null
      if (i != null && app.tool === 'build') send('build', i, { type: app.type, queue: queueOrder(e) })
      if (app.enemyId != null) {
        app.enemyId = null
        update()
      }
    }
  }
  function finishMouseTap(e, g, hero) {
    const world = view.world(e.clientX, e.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (e.button === 0 && app.tool === 'ping') {
      if (i == null) return toast('Ping inside the map')
      send('ping', null, {
        a: Math.max(0, Math.min(g.width - 1, point[0])),
        b: Math.max(-view.margin, Math.min(H - 1 + view.margin, point[1])),
      })
      app.tool = hero ? 'move' : null
      update()
      return
    }
    if (e.button === 0 && app.site != null) {
      const onSite = ruinFootprint(g, g.frontier).some(t => globalTile(g, t, g.frontier) === i)
      if (onSite || api.hitRuin(g.frontier, view, e.clientX, e.clientY)) return $('ruin').click()
    }
    if (hero) {
      if (e.button !== 0) return
      if (Number.isInteger(app.tool)) {
        if (i == null) return
        send('cast', i, { a: point[0], b: point[1], slot: app.tool, queue: queueOrder(e) })
        app.tool = 'move'
        update()
        return
      }
      const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
      if (unit) {
        app.enemyId = unit.id
        app.selected = []
        update()
      } else if (app.enemyId != null) {
        app.enemyId = null
        update()
      }
    } else if (e.button === 0) {
      const ally = g.allies.find(u => u.structure && u.i === i)
      if (ally && g.hero.type === -1) return send('repair', null, { id: ally.id })
      const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
      if (unit) {
        app.enemyId = unit.id
        app.selected = []
        app.tool = null
        update()
        return
      }
      const hadEnemy = app.enemyId != null
      app.enemyId = null
      const tower = g.towers.find((t) => t.i === i)
      if (tower) {
        if (!e.shiftKey) app.selected = [tower]
        else if (app.selected.includes(tower)) app.selected = app.selected.filter((t) => t !== tower)
        else app.selected = [...app.selected, tower]
        app.tool = null
        update()
      } else if (app.selected.length) {
        if (!e.shiftKey) deselect()
        else if (hadEnemy) update()
      } else if (i != null && app.tool === 'build') {
        send('build', i, { type: app.type, queue: queueOrder(e) })
        if (hadEnemy) update()
      } else if (hadEnemy) update()
    }
  }
  map.onpointerup = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id !== e.pointerId) return
      const { moved, angle } = app.drag
      app.drag = null
      const g = app.g, hero = app.hero
      if (angle != null || moved || !g || ended()) return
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
      if (app.drag?.id === e.pointerId) app.drag = null
      return
    }
    removeMapPointer(e.pointerId)
  }
  map.ondblclick = (e) => {
    const g = app.g
    if (!g || app.hero || ended() || app.tool === 'build') return
    const point = view.surfacePoint(...view.world(e.clientX, e.clientY), g)
    const i = worldCell(g, ...point)
    const tower = g.towers.find((t) => t.i === i)
    if (!tower) return
    const others = e.shiftKey ? app.selected.filter((t) => t.type !== tower.type) : []
    app.selected = others.concat(g.towers.filter((t) => t.type === tower.type))
    update()
  }
  map.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (app.drag?.id === e.pointerId) app.drag = null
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
    send('ping', null, {
      a: Math.max(0, Math.min(app.g.width - 1, u)),
      b: Math.max(-view.margin, Math.min(H - 1 + view.margin, v)),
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
    cancelLockedPress()
    if (c.hover) clearHover()
    app.pointer = null
    app.pointerOverWorld = false
    if (app.drag) app.drag = null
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
    if (app.tool != null && app.tool !== 'move') {
      app.tool = app.hero ? 'move' : null
      update?.()
    }
  }
  function clearTransient(reason = 'blur') {
    app.keys.clear()
    app.arrows.clear()
    clearPointers()
    focusOnRelease = false
    c.press = null
    c.lastClick = null
    c.fresh = false
    c.inside = false
    c.edgeIntent = { x: 0, y: 0 }
    if (c.hover) clearHover()
    clearTargeting()
    updateSoftwareCursor({ x: 0, y: 0 })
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
    if (event.pointerType === 'mouse') updateNativePointer(event)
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
    if (event.pointerType === 'mouse') updateNativePointer(event)
  }, true)
  window.addEventListener('pointerup', event => {
    if (syntheticEvents.has(event)) return
    if (!isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
    handleLockedUp(event)
  }, true)
  window.addEventListener('pointercancel', event => {
    if (syntheticEvents.has(event)) return
    if (!isLocked()) return
    event.preventDefault?.()
    event.stopImmediatePropagation?.()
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
    const target = event.target
    if (!(target instanceof Element) || !target.matches('input, textarea, select, [contenteditable]')) return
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
    const edge = c.inside && c.fresh && !options.blocked ? edgeIntent(c.x, c.y, c.rect) : { x: 0, y: 0 }
    const intent = resolveCamera({
      blocked: !!options.blocked,
      minimap: !!(app.minimapDrag || app.stripDrag),
      mmb: !!app.drag,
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
    return { ...intent, moved }
  }
  setConfineButton()
  return {
    frame: frameCamera,
    overWorld,
    isLocked: () => c.locked,
    requestConfine,
    release: releaseConfine,
    clearTransient,
    cycleSensitivity,
    sensitivityLabel,
    bindNextReleaseKey() {
      c.bindRelease = true
      toast('Press the new cursor release key · Esc cancels')
    },
    releaseKeyLabel: () => keyLabel(c.releaseKey),
  }
}
