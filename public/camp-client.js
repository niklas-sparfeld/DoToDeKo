import { capture, radius, flags, flagOwner, contested, controlledFlags, eyeOf, ticketStart } from './camp-map.js'
import { drawCampMinimap } from './camp-minimap.js'
import { pingColor } from './ping.js'
import { boardHeight, fieldMargin, worldCell } from './world.js'
import { isHidden, isVisible } from './explore.js'
import { isGreatwood } from './greatwood-map.js'
import { raycast } from './voxel-world.js'
import { RIFLE, WEAPONS, ITEMS, SHOP_ITEMS, GRENADE_ITEMS, rifleSpread, isGrenade, ownedItems } from './rifle.js'
import { shopState, teamPurse } from './rifle-skills.js'
import { isNearFriendlySpawn } from './rifle-fillers.js'
import { t as tr, content, localeVersion } from './i18n.js'
import { reasonText } from './messages.js'

const $ = id => document.getElementById(id)
const names = ['Teal', 'Red']
const teamName = team => team === 0 ? tr('common.teal') : team === 1 ? tr('common.red') : String(team)
const itemName = id => id ? content('rifleItem', id, 'name', ITEMS[id]?.name ?? id) : ''
const weaponName = id => id ? itemName(id) : tr('character.ranger')
const clamp = n => Math.max(-1, Math.min(1, n))

// Game keys captured by the Keyboard Lock API while in optional fullscreen (Chromium).
// Escape is deliberately left unlocked so users can always leave pointer lock/fullscreen.
const lockedKeys = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyF', 'KeyH', 'KeyQ', 'KeyE', 'KeyR', 'KeyB', 'Space', 'Tab',
  'Digit1', 'Digit2', 'Digit3', 'Digit4',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]

export function createCamp(app, send, { toast = () => {}, reject = () => {} } = {}) {
  const panel = $('camp'), canvas = $('woods'), keys = new Set()
  const minimap = $('mini'), hitmark = $('hitmark')
  const fullButton = $('fullscreen'), pingButton = $('ping'), reticle = $('reticle')
  const pointerHint = $('pointerHint')
  const weaponHud = $('weaponHud')
  const weaponSlots = $('weaponSlots')
  const buyMenu = $('buyMenu'), buyGold = $('buyGold'), buyList = $('buyList'), buyClose = $('buyClose'), buyHint = $('buyHint')
  const scopeVeil = $('scopeVeil'), flashVeil = $('flashVeil')
  const objectivePanel = $('objectives')
  const ticketBoard = $('ticketBoard')
  const markers = flags.map(flag => {
    const marker = document.createElement('div')
    const label = document.createElement('strong')
    const status = document.createElement('span')
    const bar = document.createElement('i')
    marker.append(label, status, bar)
    objectivePanel.append(marker)
    return { label, status, bar }
  })
  let lastInput, from, received, inputSeq = 0
  let jump = false, me, yaw = 0, pitch = 0, last = 0, sent = 0, fire = false, tap = false, reload = false
  let hurtUntil = 0, pingArmed = false
  let lastHit = null, lastClock = 0, pendingCapture = 0
  let triggerHeld = false, pressToken = 0, buyOpen = false, swapConfirm = null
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
  function castSkill(slot) {
    if (!playing() || app.g.phase !== 'play' || !me) return
    if (slot !== 0) return
    if (!((me.mineCharges ?? 0) > 0)) return reject(tr('camp.noMineCharges'))
    send('rangerSkill', null, { slot: 0, yaw, pitch })
  }
  function sendControl(kind, data) {
    if (!me || !app.online) return
    send(kind, null, { ...data, yaw, pitch })
  }
  function pressTrigger() {
    if (!me || triggerHeld) return
    triggerHeld = true
    fire = tap = true
    pressToken++
    sendControl('rangerTrigger', { down: true, press: pressToken })
  }
  function releaseTrigger() {
    if (!triggerHeld) return
    triggerHeld = false
    if (!me) { fire = tap = false; return }
    sendControl('rangerTrigger', { down: false, press: pressToken })
    fire = tap = false
  }
  function switchSlot(slot) {
    if (!me || !playing()) return
    triggerHeld = false
    fire = tap = false
    pressToken++
    sendControl('select', { slot })
  }
  function cycleSlot(direction) {
    if (!me || !playing()) return
    triggerHeld = false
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
    if (buyOpen) { closeBuy(); return }
    if (!isNearFriendlySpawn(app.g, me)) {
      toast(tr('error.returnToSpawnBuy'))
      return
    }
    cancelHold()
    buyOpen = true
    swapConfirm = null
    if (buyMenu) buyMenu.hidden = false
    if (document.pointerLockElement === canvas) document.exitPointerLock?.()
    renderBuy()
  }
  function buildBuyRows() {
    if (!buyList) return
    buyList.replaceChildren()
    for (const item of SHOP_ITEMS) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'buy-row'
      button.dataset.item = item.id
      const icon = document.createElement('span')
      icon.className = 'buy-icon'
      icon.textContent = itemName(item.id).slice(0, 2).toUpperCase()
      const name = document.createElement('span')
      name.className = 'buy-name'
      const title = document.createElement('strong')
      title.textContent = itemName(item.id)
      const note = document.createElement('small')
      name.append(title, note)
      const price = document.createElement('span')
      price.className = 'buy-price'
      button.append(icon, name, price)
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
  buildBuyRows()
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
      : tr('camp.buyHint')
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
    if (app.g?.hero.type !== 'ranger') return
    if (!document.fullscreenElement || !navigator.keyboard?.lock) return
    try {
      Promise.resolve(navigator.keyboard.lock(lockedKeys)).catch(() => {})
    } catch {}
  }
  function updateFullscreenButton() {
    if (fullButton) fullButton.textContent = tr(document.fullscreenElement ? 'hud.exitFullscreen' : 'hud.fullscreen')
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
    if (!document.fullscreenElement) unlockKeyboard()
    updateFullscreenButton()
  })
  document.addEventListener('pointerlockchange', () => {
    // Acquiring the lock must keep the click/stance keys; losing it should stop input.
    if (document.pointerLockElement !== canvas) {
      clear()
      unlockKeyboard()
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
      if (e.code === 'KeyB' || e.code === 'Escape') {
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
    if (!e.altKey && !e.repeat && e.code === 'KeyB') {
      e.preventDefault()
      toggleBuy()
      return
    }
    if (!e.altKey && !e.repeat && e.code === 'KeyQ') {
      e.preventDefault()
      castSkill(0)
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
    const da = Math.sin(yaw), db = -Math.cos(yaw)
    const slope = Math.tan(pitch)
    const z = (me.z ?? 0) + eyeOf({ crouch: crouching() || me.crouch })
    const hit = raycast(g, { a: me.a, b: me.b, z },
      { a: me.a + da * 48, b: me.b + db * 48, z: z + slope * 48 })
    // Back off 0.01 tile at the edge of a trail so the
    // rounded ping stays on the playable side of the boundary.
    const d = Math.max(0, Math.min(1, hit) * 48 - 0.01)
    const a = Math.max(0, Math.min(g.width - 1, me.a + da * d))
    const margin = fieldMargin(g)
    const b = Math.max(-margin, Math.min(boardHeight(g) - 1 + margin, me.b + db * d))
    return worldCell(g, a, b) == null ? [me.a, me.b] : [a, b]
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
    if (!playing()) return
    if (e.button === 2 && !ctrlClick) {
      if (me?.weapon === 'awp') {
        e.preventDefault()
        toggleScopeAction()
      }
      return
    }
    if (buyOpen || (e.button !== 0 && !ctrlClick)) return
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
  if (weaponHud) weaponHud.onclick = e => {
    e.preventDefault()
    if (playing() && !buyOpen && me && !isGrenade(me.weapon) && me.weapon !== 'knife') reload = true
  }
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

  const sites = () => app.g.camp?.flags ?? app.g.light?.sites ?? app.g.greatwood?.rings ?? []
  function updateSlots() {
    if (!weaponSlots) return
    const items = me ? ownedItems(me) : []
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
        } else if (slot === 2) {
          selected = me.weapon === 'pistol'
          label = itemName('pistol')
          detail = (me.ammoByGun?.pistol ?? 0) + '/' + WEAPONS.pistol.magazine
        } else if (slot === 3) {
          selected = me.weapon === 'knife'
          label = itemName('knife')
          detail = tr('camp.melee')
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
    if (weaponHud && me) {
      const def = WEAPONS[me.weapon] ?? null
      const nameEl = $('weaponName'), maxEl = $('ammoMax'), countEl = $('ammoCount'), stateEl = $('weaponState')
      if (nameEl) nameEl.textContent = weaponName(me.weapon)
      if (countEl) countEl.textContent = isGrenade(me.weapon)
        ? (me.grenades?.[me.weapon] ?? 0)
        : def ? (me.ammoByGun?.[me.weapon] ?? 0) : 0
      if (maxEl) maxEl.textContent = def ? '/' + def.magazine : ''
    }
  }
  function update() {
    const { camp, paused, mode, phase } = app.g
    const c = camp ?? app.g.light ?? app.g.greatwood?.rifle ?? { time: 0, shots: [] }
    const actor = app.g.hero.type === 'ranger' ? app.g.hero : null
    panel.hidden = !actor && camp?.winner == null
    if (panel.hidden) {
      release()
      if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {})
      if (objectivePanel) objectivePanel.hidden = true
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
    if (me && me !== previous) {
      from = previous?.hp && me.hp && !paused ? previous : me
      received = performance.now()
    }
    if (me && previous?.hp > me.hp) hurtUntil = performance.now() + 230
    const over = camp?.winner != null, journey = mode === 'journey'
    // Keep the mouse captured through Timberwatch's short respawn; modal-based
    // respawns still release it so the deployment dialog stays usable.
    if (paused || over || !app.online || phase === 'lost' || (me?.respawn && !camp) || modalOpen()) release()
    if (!me?.hp) { clear(); closeBuy() }
    if (!playing() || !me || !isNearFriendlySpawn(app.g, me)) closeBuy()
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
          : tr(lead === 'teal' ? 'objectives.tealLead' : 'objectives.redLead', { amount: Math.abs(values[0] - values[1]) })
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
    const targets = sites()
    markers.forEach(({ label }, i) => { label.parentElement.hidden = i >= targets.length })
    for (const [i, flag] of targets.entries()) {
      const { status, bar, label } = markers[i]
      const owner = flagOwner(flag)
      const hidden = isGreatwood(app.g) && !isVisible(app.g, worldCell(app.g, flag.a, flag.b))
      const drain = camp && !over && owner !== null && !contested(flag)
      status.textContent = hidden ? (owner === null ? tr('camp.flag.neutral') : teamName(owner))
        : flag.inside && contested(flag) ? tr('camp.flag.contested')
        : owner !== null ? teamName(owner) + (drain ? ' −1/s' : '')
        : (flag.progress ? tr('camp.flag.capturing') : tr('camp.flag.neutral'))
      if (!playing()) label.textContent = flag.id ?? flag.name
      label.style.color = ['#51f8d6', '#ff8475'][owner] ?? '#ffedb5'
      bar.style.background = flag.progress > 0 ? '#51f8d6' : '#ff8475'
      bar.style.width = (hidden && owner === null ? 0 : Math.abs(flag.progress)) / capture * 100 + '%'
    }
    $('campCard').hidden = !over
    $('reticle').hidden = !playing()
    const reloading = (me?.reload ?? 0) > 0
    const def = me ? WEAPONS[me.weapon] : null
    const ammo = me ? (isGrenade(me.weapon) ? (me.grenades?.[me.weapon] ?? 0)
      : def ? (me.ammoByGun?.[me.weapon] ?? 0) : 0) : RIFLE.magazine
    if (weaponHud) {
      const count = $('ammoCount'), state = $('weaponState')
      if (count) count.textContent = ammo
      if (state) state.textContent = isGrenade(me?.weapon)
        ? tr(me?.weapon === 'flash' ? 'camp.blindingHoldFire' : 'camp.explosiveHoldFire')
        : reloading ? tr('camp.weaponState.reloading', { seconds: (me.reload / 20).toFixed(1) })
          : me?.weapon === 'knife' ? tr('camp.melee')
            : ammo === 0 ? tr('camp.weaponState.empty')
            : def && ammo <= Math.max(2, Math.ceil(def.magazine * 0.2)) ? tr('camp.weaponState.low') : ''
      weaponHud.disabled = !playing()
      weaponHud.classList.toggle('reloading', reloading)
      weaponHud.classList.toggle('low', !reloading && !!def && ammo <= Math.max(2, Math.ceil(def.magazine * 0.2)))
      const label = me ? (itemName(me.weapon) || tr('camp.weaponFallback')) : tr('camp.weaponFallback')
      weaponHud.title = reloading ? tr('camp.weaponState.reloadingTitle', { weapon: label })
        : isGrenade(me?.weapon) ? tr('camp.grenadeThrowTitle', { weapon: label })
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
  function controls(now) {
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
      const axis = (a, b) => Number(keys.has(a)) - Number(keys.has(b))
      look(axis('ArrowRight', 'ArrowLeft') * dt * 0.75, axis('ArrowDown', 'ArrowUp') * dt * 0.5)
      for (const [i, flag] of sites().entries()) {
        if (isGreatwood(app.g) && isHidden(app.g, worldCell(app.g, flag.a, flag.b))) {
          markers[i].label.textContent = flag.name
          continue
        }
        const dist = Math.hypot(me.a - flag.a, me.b - flag.b)
        const angle = Math.atan2(flag.a - me.a, me.b - flag.b) - yaw
        const arrow = '↑↗→↘↓↙←↖'[(Math.round(angle * 4 / Math.PI) + 32) % 8]
        const flagLabel = flag.id ?? flag.name
        markers[i].label.textContent = flagLabel + (dist <= radius ? tr('camp.here') : ' ' + arrow + ' ' + Math.ceil(dist))
      }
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
    // Interpolate server positions between 20 Hz snapshots. Mouse look stays immediate.
    const blend = Math.max(0, Math.min(1, (now - received) / 50))
    const pos = axis => from[axis] + (me[axis] - from[axis]) * blend
    return { actor: me, yaw, pitch, a: pos('a'), b: pos('b'), z: pos('z'), crouch: crouch || me.crouch, slow }
  }
  function refreshLanguage() {
    buildBuyRows()
    if (me) {
      updateSlots()
      if (buyOpen) renderBuy()
      update()
    }
  }
  return { update, controls, togglePing, requestCapture, castSkill, refreshLanguage }
}
