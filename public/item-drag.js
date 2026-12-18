import { rules, itemTint } from './config.js'
import { itemAt, DROP_RANGE, GIVE_RANGE } from './inventory.js'
import { heroPlates } from './camera.js'
import { elevationAt, position, worldCell } from './world.js'
import { walkRoute } from './pathing.js'
import { itemIcons, itemIconKey, svgWrap } from './icons.js'

// Drag an item out of the 2x2 pack and onto the battlefield. Dropping over a
// nearby friendly Warden hands it straight over; dropping on open ground puts
// it at the cursor point (the hero walks into range first when needed).
export function createItemDrag({ app, view, send, toast }) {
  let drag = null
  let ghost = null
  let ring = null
  let ignoreClickUntil = 0

  function ensureUi() {
    if (!ghost) {
      ghost = document.createElement('div')
      ghost.id = 'itemDragGhost'
      ghost.className = 'item-drag-ghost'
      ghost.hidden = true
      ghost.innerHTML = '<span class="item-drag-icon"></span><span class="item-drag-label"></span>'
      document.body.append(ghost)
    }
    if (!ring) {
      ring = document.createElement('div')
      ring.id = 'itemDropRing'
      ring.className = 'item-drop-ring'
      ring.hidden = true
      document.body.append(ring)
    }
  }

  function toScreen(px, py) {
    return [view.w / 2 + (px - view.a) * view.z, view.h / 2 + (py - view.b) * view.z]
  }

  function heroScreen(g, hero, lift = 0.45) {
    const ground = hero.i == null ? 0 : elevationAt(g, hero.i)
    return toScreen(...view.project(...position(hero, g.width), ground + lift))
  }

  function dropPointAt(px, py) {
    const g = app.g
    const owner = g?.hero
    if (!g || !owner) return null
    const [u, v] = view.world(px, py)
    const point = view.surfacePoint(u, v, g)
    const a = point[0], b = point[1]
    const i = worldCell(g, a, b)
    if (i == null || !(walkRoute(g)[i] >= 0)) return null
    const [sx, sy] = toScreen(...view.project(a, b, elevationAt(g, i)))
    const inRange = Number.isFinite(owner.a) && Number.isFinite(owner.b) &&
      Math.hypot(a - owner.a, b - owner.b) <= DROP_RANGE
    return { i, a, b, x: sx, y: sy, inRange }
  }

  function targetAt(px, py) {
    const g = app.g
    const owner = g?.hero
    if (!g || !owner || !owner.active || owner.respawn) return null
    let best = null
    let bestDistance = Infinity
    for (const plate of heroPlates([], g.party, view.z, g, view)) {
      const hero = plate.u
      if (!hero || hero === owner ||
          (Number.isInteger(owner.player) && hero.player === owner.player)) continue
      if (!Number.isInteger(hero.type) || hero.type < 0 || !rules.loadouts.heroes[hero.type]) continue
      if (!hero.active || hero.respawn || !(hero.hp > 0)) continue
      const plateX = view.w / 2 + (plate.a - view.a) * view.z
      const plateY = view.h / 2 + (plate.b - view.b) * view.z
      const base = heroScreen(g, hero, 0)
      const top = Math.min(plateY, base[1]) - 18
      const bottom = Math.max(plateY, base[1]) + 24
      if (Math.abs(px - plateX) > 44 || py < top || py > bottom) continue
      const cx = (plateX + base[0]) / 2
      const cy = (plateY + base[1]) / 2
      const distance = Math.hypot(px - cx, py - cy)
      if (distance >= bestDistance) continue
      const inRange = Number.isFinite(owner.a) && Number.isFinite(owner.b) &&
        Math.hypot(hero.a - owner.a, hero.b - owner.b) <= GIVE_RANGE
      const free = Array.isArray(hero.inventory) ? hero.inventory.some((id) => !id) : false
      bestDistance = distance
      best = { hero, x: cx, y: cy, inRange, free }
    }
    return best
  }

  function groundAt(px, py) {
    const element = document.elementFromPoint(px, py)
    return !!element && element.id === 'map'
  }

  function placeGhost(px, py) {
    ghost.style.left = px + 'px'
    ghost.style.top = py + 'px'
  }

  function paint(entry, mode, text) {
    ghost.className = 'item-drag-ghost ' + mode + (drag?.touch ? ' touch' : '')
    ghost.hidden = false
    ghost.style.setProperty('--item-color', itemTint(entry))
    ghost.querySelector('.item-drag-icon').innerHTML = svgWrap(itemIcons[itemIconKey(entry)])
    ghost.querySelector('.item-drag-label').textContent = text
  }

  function previewPoint(e) {
    return drag?.touch ? [e.clientX, e.clientY - 52] : [e.clientX, e.clientY]
  }

  function update(e) {
    const g = app.g
    const owner = g?.hero
    if (!g || !owner || !owner.active || owner.respawn || owner.inventory?.[drag.slot] !== drag.itemId)
      return cancel()
    const entry = rules.loadouts.items[drag.itemId]
    if (!entry) return cancel()
    ensureUi()
    placeGhost(e.clientX, e.clientY)
    const onMap = groundAt(e.clientX, e.clientY)
    const [px, py] = previewPoint(e)
    const target = onMap ? targetAt(px, py) : null
    if (target) {
      const name = rules.loadouts.heroes[target.hero.type].name
      const valid = target.inRange && target.free
      ring.hidden = false
      ring.className = 'item-drop-ring' + (valid ? '' : ' invalid')
      ring.style.left = target.x + 'px'
      ring.style.top = target.y + 'px'
      if (!target.inRange) paint(entry, 'deny', name + ' · move closer')
      else if (!target.free) paint(entry, 'deny', name + ' · pack full')
      else paint(entry, 'give', 'Give to ' + name)
      return
    }
    const drop = onMap ? dropPointAt(px, py) : null
    if (drop) {
      ring.hidden = false
      ring.className = 'item-drop-ring drop' + (drop.inRange ? '' : ' walk')
      ring.style.left = drop.x + 'px'
      ring.style.top = drop.y + 'px'
      paint(entry, 'drop', drop.inRange ? 'Drop ' + entry.name + ' here' : 'Walk to drop ' + entry.name)
      return
    }
    ring.hidden = true
    if (onMap) paint(entry, 'deny', 'Choose open ground')
    else paint(entry, 'idle', entry.name + ' · drag to ground or ally')
  }

  function cleanup() {
    drag?.button?.classList.remove('dragging')
    if (ghost) {
      ghost.hidden = true
      ghost.classList.remove('touch')
    }
    if (ring) ring.hidden = true
    drag = null
  }

  function cancel() {
    cleanup()
  }

  function finish(e) {
    if (!drag || e.pointerId !== drag.pointerId) return
    if (!drag.active) {
      drag = null
      return
    }
    const { slot, itemId } = drag
    ignoreClickUntil = performance.now() + 140
    const g = app.g
    const owner = g?.hero
    let action = null
    if (g && owner && owner.active && !owner.respawn && owner.inventory?.[slot] === itemId &&
        groundAt(e.clientX, e.clientY)) {
      const [px, py] = drag.touch ? [e.clientX, e.clientY - 52] : [e.clientX, e.clientY]
      const target = targetAt(px, py)
      if (target) action = () => send('give', null, { slot, to: target.hero.type })
      else {
        const drop = dropPointAt(px, py)
        if (drop) action = () => send('drop', null, { slot, i: drop.i, a: drop.a, b: drop.b })
        else action = () => toast?.('Choose open ground')
      }
    }
    cleanup()
    action?.()
  }

  function move(e) {
    if (!drag || e.pointerId !== drag.pointerId) return
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return
      drag.active = true
      drag.button.classList.add('dragging')
      const tooltip = document.getElementById('tooltip')
      if (tooltip) tooltip.hidden = true
    }
    e.preventDefault?.()
    update(e)
  }

  function start(slot, event, button) {
    if (!app.g || !app.online) return false
    const hero = app.g.hero
    if (!hero || !hero.active || hero.respawn) return false
    if (!Number.isInteger(hero.type) || hero.type < 0 || !rules.loadouts.heroes[hero.type]) return false
    if (!itemAt(hero, slot)) return false
    if (event.pointerType === 'mouse' && event.button !== 0) return false
    cancel()
    drag = {
      slot,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      touch: event.pointerType !== 'mouse',
      button,
      itemId: hero.inventory[slot],
    }
    try {
      button.setPointerCapture?.(event.pointerId)
    } catch {}
    return true
  }

  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', finish, true)
  window.addEventListener('pointercancel', cancel, true)

  return {
    start,
    consumeClick() {
      if (performance.now() < ignoreClickUntil) {
        ignoreClickUntil = 0
        return true
      }
      return false
    },
  }
}
