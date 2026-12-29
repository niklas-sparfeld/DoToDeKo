import { controlledFlags, eyeOf, ticketStart } from './camp-map.js'
import { drawCampMinimap } from './camp-minimap.js'
import { pingColor } from './ping.js'
import { boardHeight, fieldMargin, worldCell } from './world.js'
import { raycast } from './voxel-world.js'
import { RIFLE, WEAPONS, ITEMS, rifleSpread, isGrenade, ownedItems, meleeItem } from './rifle.js'
import { shopState } from './rifle-skills.js'
import { t as tr, content } from './i18n.js'
import { reasonText } from './messages.js'
import { worldPolicy } from './world-policy.js'

const $ = id => document.getElementById(id)
const names = ['Teal', 'Red']
const teamName = team => team === 0 ? tr('common.teal') : team === 1 ? tr('common.red') : String(team)
const itemName = id => id ? content('rifleItem', id, 'name', ITEMS[id]?.name ?? WEAPONS[id]?.name ?? id) : ''
const weaponName = id => id ? itemName(id) : tr('character.ranger')
const RIFLE_ICON = '<path fill="currentColor" fill-rule="evenodd" d="M1 11h7l4-3h16v2h10v2H26l-2 3h-5l2 5-4 1-2-6h-2l-2 6H8l1-7-8 3z"/>'
const ROCKET_ICON = '<path fill="currentColor" fill-rule="evenodd" d="M4 8h21l6 4v3H4zm2 4h11v2H6zM3 12h4v7H3zm17 1h7v5h-7zM18 8l4-4h5l-2 4z"/>'
const KNIFE_ICON = '<path fill="currentColor" d="M3 17l11-11 3 3-9 9-5 2z"/>'
const SHOVEL_ICON = '<path fill="currentColor" d="M13 3l4 4-8 8-4-4zm1 10l3-3 4 4c1 1 1 3 0 4l-2 2c-1 1-3 1-4 0l-4-4 3-3z"/>'
const clamp = n => Math.max(-1, Math.min(1, n))

// Game keys captured by the Keyboard Lock API while in optional fullscreen (Chromium).
// Escape is deliberately left unlocked so users can always leave pointer lock/fullscreen.
const lockedKeys = [
  'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyF', 'KeyG', 'KeyH',
  'KeyJ', 'KeyP', 'KeyY', 'KeyX', 'KeyV', 'KeyB', 'KeyT', 'KeyU', 'KeyO', 'KeyZ',
  'Space', 'Tab', 'Backspace',
  'Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9',
  'PageUp', 'PageDown', 'Insert', 'Delete',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]

export function createCamp(app, send, { toast = () => {} } = {}) {
  const panel = $('camp'), canvas = $('woods'), keys = new Set()
  const minimap = $('mini'), hitmark = $('hitmark')
  const fullButton = $('fullscreen'), pingButton = $('ping'), reticle = $('reticle')
  const pointerHint = $('pointerHint')
  const weaponHud = $('weaponHud')
  const weaponSlots = $('weaponSlots')
  const buyMenu = $('buyMenu'), buyGold = $('buyGold'), buyList = $('buyList'), buyClose = $('buyClose'), buyHint = $('buyHint')
  const scopeVeil = $('scopeVeil'), flashVeil = $('flashVeil')
  const ticketBoard = $('ticketBoard')
  let lastInput, inputSeq = 0
  let jump = false, me, yaw = 0, pitch = 0, last = 0, sent = 0, fire = false, tap = false, reload = false
  let hurtUntil = 0, pingArmed = false
  let lastHit = null, lastClock = 0, pendingCapture = 0
  let triggerHeld = false, triggerFill = false, triggerKeep = 0, pressToken = 0, buyOpen = false, swapConfirm = null
  let viewPos = null
  const modalOpen = () => !!document.querySelector('dialog[open]')
  const playing = () => !!(me?.hp && app.g && app.online && !app.g.paused &&
    app.g.camp?.winner == null && app.g.phase !== 'lost' && !modalOpen())
  const crouching = () => keys.has('KeyC')
  const walking = () => keys.has('ShiftLeft') || keys.has('ShiftRight')
  // Crouching steadies aim slightly and lowers the eye line; slow walking gives fine aim.
  const aimScale = () => (walking() ? 0.45 : 1) * (crouching() ? 0.82 : 1) *
    (me?.weapon === 'awp' && me?.scope ? 0.35 : 1)
  function flashHit(head = false) {
    if (!hitmark) return
    hitmark.classList.toggle('head', head)
    hitmark.classList.remove('pop')
    void hitmark.offsetWidth
    hitmark.classList.add('pop')
  }
  function syncPingUi() {
    if (pingButton) pingButton.setAttribute('aria-pressed', String(pingArmed))
    reticle.classList.toggle('ping', pingArmed)
  }
  function setPingArmed(value) {
    pingArmed = !!value && playing()
    syncPingUi()
  }
  function togglePing() {
    if (!me || !playing()) return
    setPingArmed(!pingArmed)
    if (pingArmed) toast(tr('camp.pingArmed'))
  }
  function cancelHold() {
    if (!triggerHeld) return
    triggerHeld = false
    triggerFill = false
    fire = tap = false
    if (app.online && me) send('rangerTrigger', null, { down: false, cancel: true, press: pressToken })
  }
  function clear() {
    cancelHold()
    keys.clear()
    jump = fire = tap = reload = false
    if (pingArmed) {
      pingArmed = false
      syncPingUi()
    }
  }
  function syncPointerHint() {
    if (!pointerHint) return
    pointerHint.hidden = !playing() || pendingCapture || buyOpen ||
      document.pointerLockElement === canvas
  }
  function sendControl(kind, data) {
    if (!me || !app.online) return
    send(kind, null, { ...data, yaw, pitch })
  }
  function pressTrigger(fill = false) {
    if (!me || triggerHeld) return
    triggerHeld = true
    triggerFill = !!fill
    fire = tap = true
    pressToken++
    triggerKeep = performance.now()
    sendControl('rangerTrigger', { down: true, press: pressToken, ...(fill ? { fill: true } : {}) })
  }
  function releaseTrigger() {
    if (!triggerHeld) return
    triggerHeld = false
    triggerFill = false
    if (!me) { fire = tap = false; return }
    sendControl('rangerTrigger', { down: false, press: pressToken })
    fire = tap = false
  }
  function switchSlot(slot) {
    if (!me || !playing()) return
    triggerHeld = false
    triggerFill = false
    fire = tap = false
    pressToken++
    sendControl('select', { slot })
  }
  function cycleSlot(direction) {
    if (!me || !playing()) return
    triggerHeld = false
    triggerFill = false
    fire = tap = false
    pressToken++
    sendControl('cycle', { delta: direction < 0 ? -1 : 1 })
  }
  function toggleScopeAction() {
    if (!me || !playing()) return
    if (me.weapon !== 'awp') return
    sendControl('toggleScope', {})
  }
  function closeBuy() {
    if (!buyOpen) return
    buyOpen = false
    swapConfirm = null
    if (buyMenu) buyMenu.hidden = true
    syncPointerHint()
  }
  function toggleBuy() {
    if (!me || !playing()) return
    if (app.g?.range) { toast(tr('camp.noSupply')); return }
    if (buyOpen) { closeBuy(); return }
    cancelHold()
    buildBuyRows(shopState(app.g, me).items)
    buyOpen = true
    swapConfirm = null
    if (buyMenu) buyMenu.hidden = false
    if (document.pointerLockElement === canvas) document.exitPointerLock?.()
    renderBuy()
  }
  function buildBuyRows(items) {
    if (!buyList) return
    buyList.replaceChildren()
    for (const item of items) {
      if (!item.price) continue // Pistol and knife are always carried.
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'buy-row'
      button.dataset.item = item.id
      const icon = document.createElement('span')
      icon.className = 'buy-icon'
      if (item.id === 'shovel') {
        icon.style.background = 'none'
        icon.innerHTML = '<svg height="40" viewBox="0 0 24 24">' + SHOVEL_ICON + '</svg>'
      }
      icon.setAttribute('aria-hidden', 'true')
      const key = document.createElement('kbd')
      key.textContent = String(buyList.children.length + 1)
      button.setAttribute('aria-keyshortcuts', key.textContent)
      const name = document.createElement('span')
      name.className = 'buy-name'
      const title = document.createElement('strong')
      title.textContent = itemName(item.id)
      const note = document.createElement('small')
      name.append(title, note)
      const price = document.createElement('span')
      price.className = 'buy-price'
      button.append(key, icon, name, price)
      button.onclick = e => {
        e.preventDefault()
        e.stopPropagation()
        if (!buyOpen || !me) return
        const state = shopState(app.g, me)
        const row = state.items.find(entry => entry.id === item.id)
        if (!row || row.disabled) return
        if (row.swap && swapConfirm !== item.id + row.swapFrom) {
          swapConfirm = item.id + row.swapFrom
          renderBuy()
          return
        }
        const payload = { item: item.id, price: row.price, orderId: crypto.getRandomValues(new Uint32Array(4)).join("-") }
        if (row.swap) {
          payload.swap = true
          payload.from = row.swapFrom
        }
        swapConfirm = null
        send('buy', null, payload)
      }
      buyList.append(button)
    }
  }
  function renderBuy() {
    if (!buyMenu) return
    if (!buyOpen) { buyMenu.hidden = true; return }
    if (!me || !playing()) { closeBuy(); return }
    const state = shopState(app.g, me)
    if (!state.open) {
      if (state.reason) toast(state.reason)
      closeBuy()
      return
    }
    if (buyGold) buyGold.textContent = tr('common.goldShort', { amount: state.balance })
    if (buyHint) buyHint.textContent = swapConfirm
      ? tr('camp.buySwapHint')
      : tr('camp.buyHint', { count: buyList?.children.length })
    for (const button of buyList?.children ?? []) {
      const row = state.items.find(entry => entry.id === button.dataset.item)
      if (!row) continue
      const title = button.querySelector('.buy-name strong')
      const note = button.querySelector('.buy-name small')
      const price = button.querySelector('.buy-price')
      if (title) title.textContent = itemName(row.id)
      const confirm = swapConfirm === row.id + row.swapFrom && row.swap
      let detail = row.owned ? tr('camp.owned') : row.disabled
        ? reasonText(row.disabled, row.disabled)
        : (row.slot === 1 ? tr('camp.slotPrimary') : row.slot === 4 ? tr('camp.slotGrenade') : '')
      const fromName = itemName(row.swapFrom) || row.swapFrom
      if (confirm) detail = tr('camp.swapConfirmHint', { name: fromName })
      else if (row.swap && !row.disabled) detail = tr('camp.swapReplaces', { name: fromName })
      if (note) note.textContent = detail
      if (price) price.textContent = row.price ? tr('common.goldShort', { amount: row.price }) : tr('camp.free')
      button.disabled = !!row.disabled
      button.classList.toggle('owned', row.owned && !confirm)
      button.classList.toggle('confirm', confirm)
      button.classList.toggle('selected', row.selected)
    }
  }
  function unlockKeyboard() {
    try {
      navigator.keyboard?.unlock?.()
    } catch {}
  }
  function lockKeyboard() {
    if (!document.fullscreenElement || !navigator.keyboard?.lock) return
    try {
      Promise.resolve(navigator.keyboard.lock(lockedKeys)).catch(() => {})
    } catch {}
  }
  function updateFullscreenButton() {
    if (fullButton) fullButton.setAttribute('aria-label', fullButton.title = tr(document.fullscreenElement ? 'hud.exitFullscreen' : 'hud.fullscreen'))
  }
  async function enterFullscreen() {
    if (!document.fullscreenElement) {
      if (!document.documentElement.requestFullscreen) {
        toast(tr('camp.fullscreenUnsupported'))
        updateFullscreenButton()
        return
      }
      try {
        await document.documentElement.requestFullscreen()
      } catch {
        toast(tr('camp.fullscreenBlocked'))
        updateFullscreenButton()
        return
      }
    }
    lockKeyboard()
    updateFullscreenButton()
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {})
    else enterFullscreen()
  }
  function release() {
    clear()
    closeBuy()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function lock() {
    if (document.pointerLockElement === canvas) return true
    if (!canvas.requestPointerLock) return false
    // Pointer lock captures the mouse without switching the browser to fullscreen.
    // Fullscreen stays optional; when already fullscreen it also enables keyboard lock.
    if (document.fullscreenElement) lockKeyboard()
    try {
      const result = canvas.requestPointerLock()
      result?.catch?.(() => syncPointerHint())
      return true
    } catch {
      return false
    }
  }
  // Called from the deployment click so the snapshot that closes the dialog can
  // capture the mouse while the browser still considers it user activation.
  function requestCapture() {
    pendingCapture = performance.now()
  }
  function tryCapture(now) {
    if (!pendingCapture) return
    if (now - pendingCapture > 3000) {
      pendingCapture = 0
      syncPointerHint()
      return
    }
    if (!me?.hp || me?.respawn || !playing()) return
    pendingCapture = 0
    if (!lock()) syncPointerHint()
  }
  function look(dx, dy) {
    const scale = aimScale() * 0.003
    yaw = (yaw + dx * scale) % (2 * Math.PI)
    pitch = clamp(pitch - dy * scale)
  }
  $('enlist').onclick = () => send('finishCamp')
  if (fullButton) fullButton.onclick = toggleFullscreen
  if (buyClose) buyClose.onclick = e => { e.preventDefault(); closeBuy() }
  window.addEventListener('blur', clear)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clear()
  })
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) lockKeyboard()
    else unlockKeyboard()
    updateFullscreenButton()
  })
  document.addEventListener('pointerlockchange', () => {
    // Acquiring the lock must keep the click/stance keys; losing it should stop input.
    if (document.pointerLockElement !== canvas) {
      clear()
      if (app.g?.hero?.type === 'ranger') unlockKeyboard()
      else if (document.fullscreenElement) lockKeyboard()
    } else {
      // The click that captures the mouse must not turn into held fire.
      fire = tap = false
    }
    syncPointerHint()
  })
  document.addEventListener('pointerlockerror', () => {
    fire = tap = false
    triggerHeld = false
    syncPointerHint()
  })
  document.addEventListener('keydown', e => {
    // Ctrl is not a game modifier here: browsers reserve Ctrl+W to close the
    // tab, so crouch uses C only and modified shortcuts stay with the browser.
    const target = e.target instanceof Element ? e.target : null
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
    if (!me || e.metaKey || e.ctrlKey) return
    if (modalOpen()) return
    if (e.code === 'KeyH') return
    if (!playing()) return
    if (buyOpen) {
      if (!e.altKey && !e.shiftKey && /^(Digit|Numpad)[1-6]$/.test(e.code)) {
        e.preventDefault()
        if (!e.repeat) buyList?.children[Number(e.code.slice(-1)) - 1]?.click()
        return
      }
      if (e.code === 'KeyB' || (e.key ?? '').toLowerCase() === 'b' || e.code === 'Escape') {
        e.preventDefault()
        if (!e.repeat) closeBuy()
      }
      return
    }
    if (e.altKey && e.code === 'KeyF') {
      e.preventDefault()
      if (!e.repeat) togglePing()
      return
    }
    if (!e.altKey && !e.repeat && (e.code === 'KeyB' || (e.key ?? '').toLowerCase() === 'b')) {
      e.preventDefault()
      toggleBuy()
      return
    }
    if (!e.altKey && !e.repeat && e.code === 'KeyE') {
      e.preventDefault()
      switchSlot(4)
      return
    }
    if (!e.altKey && !e.repeat && /^(Digit|Numpad)[1-4]$/.test(e.code)) {
      e.preventDefault()
      switchSlot(Number(e.code.slice(-1)))
      return
    }
    if (e.code === 'Escape') {
      if (buyOpen) { e.preventDefault(); closeBuy() }
      return
    }
    if (e.code === 'KeyR' && !e.repeat) {
      e.preventDefault()
      reload = true
      return
    }
    if (e.code === 'Space' && !e.repeat) jump = true
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    keys.add(e.code)
  })
  document.addEventListener('keyup', e => keys.delete(e.code))
  function pingPoint() {
    const g = app.g
    const from = viewPos ?? me
    const da = Math.sin(yaw), db = -Math.cos(yaw)
    const slope = Math.tan(pitch)
    const z = (from.z ?? 0) + eyeOf({ crouch: crouching() || me.crouch })
    const hit = raycast(g, { a: from.a, b: from.b, z },
      { a: from.a + da * 48, b: from.b + db * 48, z: z + slope * 48 })
    // Back off 0.01 tile at the edge of a trail so the
    // rounded ping stays on the playable side of the boundary.
    const d = Math.max(0, Math.min(1, hit) * 48 - 0.01)
    const a = Math.max(0, Math.min(g.width - 1, from.a + da * d))
    const margin = fieldMargin(g)
    const b = Math.max(-margin, Math.min(boardHeight(g) - 1 + margin, from.b + db * d))
    return worldCell(g, a, b) == null ? [from.a, from.b] : [a, b]
  }
  function placePing() {
    const [a, b] = pingPoint()
    send('ping', null, { a: Math.round(a * 100) / 100, b: Math.round(b * 100) / 100 })
    setPingArmed(false)
  }
  canvas.onpointerdown = e => {
    // Ctrl+click must stay an ordinary fire input, even where the OS reports it
    // as a secondary-button click (macOS).
    const ctrlClick = e.ctrlKey && e.button === 2
    if (!playing() || buyOpen) return
    if (e.button === 2 && !ctrlClick) {
      if (me?.weapon === 'awp') {
        e.preventDefault()
        toggleScopeAction()
      } else if (me?.weapon === 'shovel') {
        e.preventDefault()
        if (document.pointerLockElement !== canvas && lock()) return
        pressTrigger(true)
      }
      return
    }
    if (e.button !== 0 && !ctrlClick) return
    if (ctrlClick) e.preventDefault()
    if (pingArmed) {
      e.preventDefault()
      placePing()
      return
    }
    if (document.pointerLockElement !== canvas && lock()) return
    pressTrigger()
  }
  document.addEventListener('mousemove', e => {
    if (fire && e.buttons === 0) cancelHold()
    if (playing() && (document.pointerLockElement === canvas || fire)) look(e.movementX, e.movementY)
  })
  if (weaponSlots) {
    weaponSlots.addEventListener('click', e => {
      const button = e.target instanceof Element ? e.target.closest('button[data-slot]') : null
      if (!button) return
      e.preventDefault()
      e.stopPropagation()
      switchSlot(Number(button.dataset.slot))
    })
  }
  window.addEventListener('wheel', e => {
    if (!playing() || buyOpen || document.pointerLockElement !== canvas) return
    e.preventDefault()
    e.stopPropagation()
    cycleSlot(e.deltaY < 0 ? -1 : 1)
  }, { capture: true, passive: false })
  function up(e) {
    if (e.pointerType === 'mouse' && triggerHeld) releaseTrigger()
  }
  document.addEventListener('pointerup', up)
  document.addEventListener('pointercancel', e => {
    if (e.pointerType === 'mouse' && triggerHeld) cancelHold()
  })
  document.addEventListener('mouseup', e => {
    if (e.button === 0 && triggerHeld) releaseTrigger()
  })

  function updateSlots() {
    if (!weaponSlots) return
    const items = me ? ownedItems(me, { launcher: worldPolicy(app.g).launcher }) : []
    for (const button of weaponSlots.children) {
      const slot = Number(button.dataset.slot)
      const name = button.querySelector('.slot-name')
      const ammo = button.querySelector('.slot-ammo')
      let selected = false, label = tr('common.empty'), detail = ''
      if (me) {
        if (slot === 1) {
          selected = !!me.primary && me.weapon === me.primary
          label = me.primary ? itemName(me.primary) : tr('common.empty')
          detail = me.primary ? (me.ammoByGun?.[me.primary] ?? 0) + '/' + WEAPONS[me.primary].magazine : ''
          const icon = button.querySelector('svg')
          if (icon) icon.innerHTML = me.primary === 'rocket' ? ROCKET_ICON : RIFLE_ICON
        } else if (slot === 2) {
          selected = me.weapon === 'pistol'
          label = itemName('pistol')
          detail = (me.ammoByGun?.pistol ?? 0) + '/' + WEAPONS.pistol.magazine
        } else if (slot === 3) {
          const melee = meleeItem(me)
          selected = me.weapon === melee
          label = itemName(melee)
          detail = tr(melee === 'shovel' ? 'camp.shovel' : 'camp.melee')
          const icon = button.querySelector('svg')
          if (icon) icon.innerHTML = melee === 'shovel' ? SHOVEL_ICON : KNIFE_ICON
        } else {
          selected = isGrenade(me.weapon)
          const flash = me.grenades?.flash ?? 0, explosive = me.grenades?.explosive ?? 0
          label = isGrenade(me.weapon) ? itemName(me.weapon) : tr('camp.grenades')
          detail = 'F' + flash + ' E' + explosive
          if (!flash && !explosive) button.classList.add('empty')
          else button.classList.remove('empty')
        }
      }
      button.classList.toggle('selected', selected)
      if (slot !== 4) button.classList.toggle('empty', !me || (slot === 1 && !me.primary))
      if (name) name.textContent = label
      if (ammo) ammo.textContent = detail
      button.title = (slot === 4 ? '4 / E' : String(slot)) + ' · ' + label + (detail ? ' · ' + detail : '')
    }

  }
  function update() {
    const { camp, range, paused, mode, phase } = app.g
    const c = camp ?? range ?? app.g.trench ?? app.g.light ?? app.g.greatwood?.rifle ?? { time: 0, shots: [] }
    const actor = app.g.hero.type === 'ranger' ? app.g.hero : null
    panel.hidden = !actor && camp?.winner == null
    if (panel.hidden) {
      release()
      if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {})
      if (ticketBoard) ticketBoard.hidden = true
      $('campCard').hidden = true
      me = null
      syncPointerHint()
      return
    }
    const previous = me
    me = actor
    if (me && (!previous || (!previous.hp && me.hp))) {
      lastInput = null
      yaw = me.yaw
      pitch = me.pitch
      triggerHeld = false
      fire = tap = false
    }
    if (me && previous?.hp > me.hp) hurtUntil = performance.now() + 230
    const over = camp?.winner != null, journey = mode === 'journey'
    // Keep the mouse captured through Timberwatch's short respawn; modal-based
    // respawns still release it so the deployment dialog stays usable.
    if (paused || over || !app.online || phase === 'lost' || (me?.respawn && !camp) || modalOpen()) release()
    if (!me?.hp) { clear(); closeBuy() }
    if (!playing() || !me) closeBuy()
    if (!playing() && pingArmed) {
      pingArmed = false
      syncPingUi()
    }
    if (pingButton) {
      pingButton.disabled = !playing()
      pingButton.style.setProperty('--ping-color', pingColor(app.seat))
      pingButton.title = tr('camp.pingSpot')
    }
    panel.classList.toggle('playing', !!playing())
    if (ticketBoard) {
      ticketBoard.hidden = !camp
      if (camp) {
        const raw = Array.isArray(camp.tickets) ? camp.tickets : [ticketStart, ticketStart]
        const values = raw.map(v => Math.max(0, Math.min(ticketStart, Math.ceil(Number.isFinite(v) ? v : ticketStart))))
        const held = controlledFlags(camp)
        const tealLost = over ? 0 : held[1]
        const redLost = over ? 0 : held[0]
        const lead = values[0] === values[1] ? 'even' : values[0] > values[1] ? 'teal' : 'red'
        ticketBoard.dataset.leading = over ? names[camp.winner].toLowerCase() : lead
        $('tealTickets').textContent = values[0]
        $('redTickets').textContent = values[1]
        $('tealDrain').textContent = tealLost ? '−' + tealLost + '/s' : '—'
        $('redDrain').textContent = redLost ? '−' + redLost + '/s' : '—'
        const tealDrainEl = $('tealDrain'), redDrainEl = $('redDrain')
        if (tealDrainEl) tealDrainEl.title = tealLost
          ? tr(held[1] === 1 ? 'camp.drainRed' : 'camp.drainRedMany', { count: held[1] })
          : tr('camp.noDrainRed')
        if (redDrainEl) redDrainEl.title = redLost
          ? tr(held[0] === 1 ? 'camp.drainTeal' : 'camp.drainTealMany', { count: held[0] })
          : tr('camp.noDrainTeal')
        $('ticketLead').textContent = over ? tr('camp.wins', { team: teamName(camp.winner) })
          : lead === 'even' ? tr('camp.tied')
          : tr(lead === 'teal' ? 'progress.tealLead' : 'progress.redLead', { amount: Math.abs(values[0] - values[1]) })
        $('ticketFlags').textContent = tr('camp.flagsScore', { left: held[0], right: held[1] })
        const tealTrack = $('tealTicketTrack'), redTrack = $('redTicketTrack')
        const tealFill = $('tealTicketFill'), redFill = $('redTicketFill')
        if (tealFill) tealFill.style.width = values[0] / ticketStart * 100 + '%'
        if (redFill) redFill.style.width = values[1] / ticketStart * 100 + '%'
        for (const [track, value, label] of [[tealTrack, values[0], tr('common.teal')], [redTrack, values[1], tr('common.red')]]) {
          if (!track) continue
          track.setAttribute('aria-valuemax', String(ticketStart))
          track.setAttribute('aria-valuenow', String(value))
          track.setAttribute('aria-valuetext', tr('camp.ticketsLeftAria', { team: label, value }))
        }
        ticketBoard.title = tr('camp.ticketTitle')
      }
    }
    $('campCard').hidden = !over
    $('reticle').hidden = !playing()
    const reloading = (me?.reload ?? 0) > 0
    const def = me ? WEAPONS[me.weapon] : null
    const ammo = me ? (isGrenade(me.weapon) ? (me.grenades?.[me.weapon] ?? 0)
      : def ? (me.ammoByGun?.[me.weapon] ?? 0) : 0) : RIFLE.magazine
    if (weaponHud) {
      const count = $('ammoCount'), state = $('weaponState')
      const name = $('weaponName'), max = $('ammoMax')
      if (name && me) name.textContent = weaponName(me.weapon)
      if (max) max.textContent = def && !def.melee ? '/' + def.magazine : ''
      const shovel = me?.weapon === 'shovel'
      const event = shovel && c.soilEvents?.findLast(e => e.player === me.player && c.time - e.tick < 15)
      if (count) count.textContent = def?.melee ? '' : ammo
      if (state) state.textContent = isGrenade(me?.weapon)
        ? tr(me?.weapon === 'flash' ? 'camp.blindingHoldFire' : 'camp.explosiveHoldFire')
        : reloading ? tr('camp.weaponState.reloading', { seconds: (me.reload / 20).toFixed(1) })
          : shovel ? event?.blocked ? tr('notice.shovelBlocked')
            : triggerHeld || event ? tr((triggerHeld ? triggerFill : event.mode === 'fill') ? 'camp.fill' : 'camp.dig')
              : tr('camp.shovelHint')
          : def?.melee ? tr('camp.melee')
            : ammo === 0 ? tr('camp.weaponState.empty')
            : def && ammo <= Math.max(2, Math.ceil(def.magazine * 0.2)) ? tr('camp.weaponState.low') : ''
      weaponHud.classList.toggle('reloading', reloading)
      weaponHud.classList.toggle('low', !reloading && !!def && !def.melee && ammo <= Math.max(2, Math.ceil(def.magazine * 0.2)))
      const label = me ? (itemName(me.weapon) || tr('camp.weaponFallback')) : tr('camp.weaponFallback')
      weaponHud.title = reloading ? tr('camp.weaponState.reloadingTitle', { weapon: label })
        : isGrenade(me?.weapon) ? tr('camp.grenadeThrowTitle', { weapon: label })
          : me?.weapon === 'shovel' ? tr('camp.shovelTitle')
            : me?.weapon === 'knife' ? tr('camp.knifeTitle')
              : ammo === 0 ? tr('camp.weaponState.emptyTitle', { key: 'R' })
              : tr('camp.weaponTitle', { key: 'R', weapon: label, ammo, max: def?.magazine ?? '' })
    }
    updateSlots()
    if (buyOpen) renderBuy()
    if (scopeVeil) scopeVeil.hidden = !(me?.weapon === 'awp' && me?.scope && playing())
    if (reticle) reticle.classList.toggle('scoped', !!(me?.weapon === 'awp' && me?.scope))
    if (flashVeil) {
      const blind = Math.max(me?.blindTicks ?? 0, me?.blind ?? 0)
      flashVeil.hidden = !(blind > 0)
      if (blind > 0) flashVeil.style.opacity = Math.min(0.9, 0.25 + blind / 120).toFixed(2)
    }
    if (me && me.respawn) { triggerHeld = false; fire = tap = false }
    const team = me?.team ?? 0
    if (camp) {
      if (minimap.width !== 496 || minimap.height !== 168) {
        minimap.width = 496
        minimap.height = 168
      }
      drawCampMinimap(minimap, app.g, c, team, me)
    } else if (minimap.width !== 480 || minimap.height !== 240) {
      minimap.width = 480
      minimap.height = 240
    }
    syncPointerHint()
    // Flash a dedicated hit marker whenever a new shot from this seat connects.
    let newestHit = null
    for (const s of c.shots ?? []) if (s.player === app.seat && s.hit && (!newestHit || s.time > newestHit.time)) newestHit = s
    if (lastHit === null || c.time < lastClock) lastHit = newestHit?.time ?? -1
    else if (newestHit && newestHit.time > lastHit) {
      lastHit = newestHit.time
      flashHit(newestHit.zone === 'head')
    }
    lastClock = c.time
    if (over) {
      const tickets = Array.isArray(c.tickets) ? c.tickets : [ticketStart, ticketStart]
      $('campTitle').textContent = tr('camp.winner', { team: teamName(c.winner) })
      $('orders').textContent = tr('camp.ticketsLeft', {
        teal: Math.ceil(tickets[0] ?? 0), red: Math.ceil(tickets[1] ?? 0),
      })
      $('enlist').disabled = !app.online
      $('enlist').textContent = tr(journey ? (c.winner ? 'camp.retryBattle' : 'camp.continueRavine') : 'camp.playAgain')
    }
  }
  function controls(now, actor = null) {
    const dt = Math.min(50, now - last)
    last = now
    tryCapture(now)
    panel.classList.toggle('hurt', now < hurtUntil)
    const active = playing()
    const crouch = active && crouching(), slow = active && walking()
    $('reticle').classList.toggle('crouched', crouch)
    $('reticle').classList.toggle('slow', slow)
    $('reticle').classList.toggle('reloading', (me?.reload ?? 0) > 0)
    if (me) {
      const spread = rifleSpread({
        weapon: me.weapon,
        moving: me.moving, crouch: me.crouch || crouch, slow: me.slow || slow,
        grounded: me.grounded !== false, recoil: me.recoil ?? 0,
        scope: me.scope === true,
      })
      const gap = 4 + Math.min(22, spread * 360)
      $('reticle').style.setProperty('--gap', gap.toFixed(1) + 'px')
    }
    if (active) {
      if (triggerHeld && now - triggerKeep >= 250 && me) {
        triggerKeep = now
        sendControl('rangerTrigger', { keepalive: true, press: pressToken, ...(triggerFill ? { fill: true } : {}) })
      }
      const axis = (a, b) => Number(keys.has(a)) - Number(keys.has(b))
      look(axis('ArrowRight', 'ArrowLeft') * dt * 0.75, axis('ArrowDown', 'ArrowUp') * dt * 0.5)
      if (now - sent >= 47) {
        sent = now
        const input = {
          yaw, pitch, jump, reload, fire: keys.has('KeyF'),
          forward: axis('KeyW', 'KeyS'), right: axis('KeyD', 'KeyA'),
          crouch, slow,
        }
        if (!lastInput || jump || reload || input.fire || input.forward || input.right || input.crouch || input.slow ||
            lastInput.fire || lastInput.reload || lastInput.forward || lastInput.right || lastInput.crouch || lastInput.slow ||
            lastInput.yaw !== yaw || lastInput.pitch !== pitch)
          send('campInput', null, { input, seq: ++inputSeq })
        lastInput = input
        jump = tap = reload = false
      }
    }
    // Positions arrive on the shared delayed snapshot timeline; mouse look stays immediate.
    const tracked = actor && Number.isFinite(actor.a) && Number.isFinite(actor.b) ? actor : me
    const a = Number.isFinite(tracked?.a) ? tracked.a : me?.a
    const b = Number.isFinite(tracked?.b) ? tracked.b : me?.b
    const z = Number.isFinite(tracked?.z) ? tracked.z : me?.z
    if (Number.isFinite(a) && Number.isFinite(b)) viewPos = { a, b, z }
    return {
      actor: me ?? tracked, yaw, pitch, a, b, z,
      crouch: crouch || me?.crouch, slow,
    }
  }
  return { update, controls, togglePing, requestCapture }
}
