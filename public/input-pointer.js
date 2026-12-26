// Desktop pointer confinement and synthetic mouse/pointer dispatch for the
// battlefield map. Event registration stays in input.js; this owner tracks the
// logical cursor, pointer lock transitions, hover and software cursor state.
import {
  clampCursor, inBounds, moveLogicalCursor, supportsPointerLockRightClick,
} from './cursor.js'
import { t } from './i18n.js'

export function createPointerConfinement(app, {
  map, view, softwareCursor, state: c, measureRect,
  overheadActive, anyDialogOpen, clearTransient, stopSteer, updateSteerFromPointer,
  isEditableTarget, toast, cancelBlueprintDrag,
}) {
  const LOCK_POINTER_ID = 911
  const syntheticEvents = new WeakSet()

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
    return !!el.closest?.('button, a, input, select, textarea, label, [role="button"], .item-slot, #map, #mini')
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
  function failConfine(message) {
    if (c.locked) return
    c.pending = false
    const text = message || t('input.confineNotAllowed')
    if (c.failure === text) return
    c.failure = text
    toast(t('input.usingNativeCursor', { text }))
  }
  function requestConfine() {
    if (!overheadActive() || c.locked || c.pending || !supportsPointerLockRightClick(navigator.userAgent)) return
    if (anyDialogOpen() || isEditableTarget(document.activeElement)) return
    if (!map.requestPointerLock) return failConfine(t('input.confineUnsupported'))
    c.pending = true
    let result
    try { result = map.requestPointerLock() } catch (error) { failConfine(error?.message); return }
    if (result && typeof result.then === 'function') result.catch?.(error => failConfine(error?.message))
  }
  function lockAcquired() {
    if (!overheadActive() || !supportsPointerLockRightClick(navigator.userAgent) || anyDialogOpen()) {
      c.pending = false
      try { document.exitPointerLock?.() } catch {}
      return
    }
    if (c.locked) return
    c.locked = true
    c.pending = false
    c.failure = ''
    c.press = null
    c.lastClick = null
    c.edgeIntent = { x: 0, y: 0 }
    c.fresh = false
    if (c.hover) clearHover()
    seedCursor()
    updatePointerSnapshot(null)
    document.body.classList.add('cursor-confined')
    updateSoftwareCursor(c.edgeIntent)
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
  function isLocked() {
    return document.pointerLockElement === map
  }
  function resetTransientPointer() {
    c.press = null
    c.lastClick = null
    c.fresh = false
    c.inside = false
    c.edgeIntent = { x: 0, y: 0 }
    if (c.hover) clearHover()
  }
  function watchDpr() {
    let dprQuery = null
    const onDpr = () => { reconfigure(); watchDpr() }
    const hook = () => {
      try {
        dprQuery?.removeEventListener?.('change', onDpr)
        dprQuery = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
        dprQuery.addEventListener?.('change', onDpr, { once: true })
      } catch {}
    }
    hook()
  }

  return {
    isSynthetic: event => syntheticEvents.has(event),
    elementAt, overWorld, updatePointerSnapshot, reconfigure, updateNativePointer,
    leaveViewport, handleLockedMove, handleLockedDown, handleLockedUp, cancelLockedPress,
    routeLockedWheel, keyLabel, failConfine, requestConfine, lockAcquired, lockLost,
    releaseConfine, isLocked, resetTransientPointer, clearHover, setHover, updateSoftwareCursor,
    watchDpr, seedCursor,
  }
}
