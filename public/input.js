import { ruinFootprint } from './expedition.js'
import { globalTile, worldCell, sectorStart, sectorEnd, H } from './world.js'
import { skill } from './config.js'
import { pickEnemy, localMinimapTransform, minimapFocus, resetMinimapView } from './camera.js'
import { actionKeys } from './hud.js'
import {
  angleDelta, isDoubleTap, isTap, pinchGeometry, pinchZoom, rememberTap, slopFor,
} from './gestures.js'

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
    if (!app.pointer) return toast('Point at the map to cast')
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
    app.pointer = app.drag = null
  }
  window.onblur = () => {
    app.keys.clear()
    app.arrows.clear()
    clearPointers()
  }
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
      map.setPointerCapture(e.pointerId)
      app.drag = { angle: e.button === 1 ? view.angle : null, id: e.pointerId, x: e.clientX, y: e.clientY, point: view.ground(...view.world(e.clientX, e.clientY)), moved: false }
      return
    }
    // Touch and pen: track up to two pointers for tap, drag and pinch.
    if (!g || e.button !== 0 || mapPointers.size >= 2) return
    app.pointer = null
    map.setPointerCapture(e.pointerId)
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
      app.pointer = e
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
  map.onpointerleave = () => {
    app.pointer = null
  }
  // Keep iOS Safari from interpreting a two-finger pinch on the maps as page zoom.
  for (const el of [map, mini, $('woods')]) {
    el?.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false })
  }
  let miniRotate = null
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
        mini.setPointerCapture(e.pointerId)
        miniRotate = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          angle: app.miniView.angle,
          tilt: app.miniView.tilt,
        }
        return
      }
      if (e.button !== 0) return
      if (app.tool === 'ping') return miniPing(e)
      mini.setPointerCapture(e.pointerId)
      navigate(e)
      return
    }
    if (e.button !== 0 || miniPointers.size >= 2) return
    if (app.tool === 'ping') return miniPing(e)
    mini.setPointerCapture(e.pointerId)
    miniPointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY })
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
      if (mini.hasPointerCapture(e.pointerId)) navigate(e)
      return
    }
    moveMiniTouch(e)
  }
  mini.onpointerup = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      return
    }
    if (!miniPointers.has(e.pointerId)) return
    const drag = miniDrag?.id === e.pointerId ? { ...miniDrag } : null
    const gesture = !!miniGesture
    const now = performance.now()
    releaseMiniPointer(e.pointerId)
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
      return
    }
    releaseMiniPointer(e.pointerId)
  }
  mini.onlostpointercapture = (e) => {
    if (e.pointerType === 'mouse') {
      if (miniRotate?.id === e.pointerId) miniRotate = null
      return
    }
    if (miniPointers.has(e.pointerId)) releaseMiniPointer(e.pointerId)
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
    strip.setPointerCapture(e.pointerId)
    panJourney(e)
  }
  strip.onpointermove = e => {
    if (strip.hasPointerCapture(e.pointerId)) panJourney(e)
  }
}
