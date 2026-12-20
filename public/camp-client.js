import { capture, radius, flags, flagOwner, contested, controlledFlags, eyeOf, ticketStart } from './camp-map.js'
import { drawCampMinimap } from './camp-minimap.js'
import { pingColor } from './ping.js'
import { boardHeight, fieldMargin, worldCell } from './world.js'
import { isHidden, isVisible } from './explore.js'
import { isGreatwood } from './greatwood-map.js'
import { raycast } from './voxel-world.js'
import { RIFLE, rifleSpread } from './rifle.js'

const $ = id => document.getElementById(id)
const names = ['Teal', 'Red']
const clamp = n => Math.max(-1, Math.min(1, n))
const finePointer = matchMedia('(pointer: fine)')

// Game keys captured by the Keyboard Lock API while in optional fullscreen (Chromium).
// Escape is deliberately left unlocked so users can always leave pointer lock/fullscreen.
const lockedKeys = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'KeyF', 'KeyH', 'KeyQ', 'KeyE', 'KeyR', 'Space', 'Tab',
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]

export function createCamp(app, send, { toast = () => {} } = {}) {
  const panel = $('camp'), canvas = $('woods'), keys = new Set()
  const minimap = $('mini'), hitmark = $('hitmark')
  const fullButton = $('fullscreen'), pingButton = $('ping'), reticle = $('reticle')
  const pointerHint = $('pointerHint')
  const weaponHud = $('weaponHud')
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
  let lastInput, from, received
  let jump = false, me, yaw = 0, pitch = 0, last = 0, sent = 0, fire = false, tap = false, reload = false
  let forward = 0, right = 0, aiming = null, hurtUntil = 0, pingArmed = false
  let lastHit = null, lastClock = 0, pendingCapture = 0, triggerPointer = null
  const modalOpen = () => !!document.querySelector('dialog[open]')
  const playing = () => !!(me?.hp && app.g && app.online && !app.g.paused &&
    app.g.camp?.winner == null && app.g.phase !== 'lost' && !modalOpen())
  const crouching = () => keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight')
  const walking = () => keys.has('ShiftLeft') || keys.has('ShiftRight')
  // Crouching steadies aim slightly and lowers the eye line; slow walking gives fine aim.
  const aimScale = () => (walking() ? 0.45 : 1) * (crouching() ? 0.82 : 1)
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
    if (pingArmed) toast('Ping armed · Click to mark a spot')
  }
  function clear() {
    keys.clear()
    jump = fire = tap = reload = false
    forward = right = 0
    aiming = triggerPointer = null
    if (pingArmed) {
      pingArmed = false
      syncPingUi()
    }
  }
  function syncPointerHint() {
    if (!pointerHint) return
    pointerHint.hidden = !playing() || !finePointer.matches || pendingCapture ||
      document.pointerLockElement === canvas
  }
  function castSkill(slot) {
    if (!playing() || app.g.phase !== 'play' || !me) return
    if (slot === 0 && !((me.mineCharges ?? 0) > 0)) return
    if (slot === 1 && (me.grenadeCool ?? 0) > 0) return
    send('rangerSkill', null, { slot, yaw, pitch })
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
    if (fullButton) fullButton.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen'
  }
  async function enterFullscreen() {
    if (!document.fullscreenElement) {
      if (!document.documentElement.requestFullscreen) {
        toast('Fullscreen is not supported in this browser')
        updateFullscreenButton()
        return
      }
      try {
        await document.documentElement.requestFullscreen()
      } catch {
        toast('Fullscreen was blocked · Playing in the window')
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
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function lock() {
    if (!finePointer.matches) return false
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
    if (!finePointer.matches) return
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
  $('jump').onpointerdown = () => { jump = true }
  if (fullButton) fullButton.onclick = toggleFullscreen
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
    syncPointerHint()
  })
  document.addEventListener('keydown', e => {
    if (!me || e.metaKey) return
    if (modalOpen()) return
    if (e.code === 'KeyH') return
    if (!playing()) return
    if (e.altKey && !e.ctrlKey && e.code === 'KeyF') {
      e.preventDefault()
      if (!e.repeat) togglePing()
      return
    }
    if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && (e.code === 'KeyQ' || e.code === 'KeyE')) {
      e.preventDefault()
      castSkill(e.code === 'KeyQ' ? 0 : 1)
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
    if (!playing() || e.button !== 0) return
    if (pingArmed) {
      e.preventDefault()
      placePing()
      return
    }
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement !== canvas && lock()) return
      fire = tap = true
    } else {
      aiming = e.pointerId
      canvas.setPointerCapture(e.pointerId)
    }
  }
  document.addEventListener('mousemove', e => {
    if (fire && !triggerPointer && e.buttons === 0) fire = false
    if (playing() && (document.pointerLockElement === canvas || fire)) look(e.movementX, e.movementY)
  })
  canvas.onpointermove = e => {
    if (e.pointerId === aiming) look(e.movementX * 2, e.movementY * 2)
  }
  $('trigger').onpointerdown = e => {
    triggerPointer = e.pointerId
    fire = tap = true
  }
  if (weaponHud) weaponHud.onclick = e => {
    e.preventDefault()
    if (playing()) reload = true
  }
  const pad = $('touchPad')
  function movePad(e) {
    const rect = pad.getBoundingClientRect()
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    const radius = Math.max(18, rect.width * 0.38)
    right = clamp((e.clientX - centerX) / radius)
    forward = clamp((centerY - e.clientY) / radius)
  }
  pad.onpointerdown = e => {
    e.preventDefault()
    pad.setPointerCapture(e.pointerId)
    movePad(e)
  }
  pad.onpointermove = e => {
    if (!pad.hasPointerCapture(e.pointerId)) return
    movePad(e)
  }
  pad.onlostpointercapture = () => { right = forward = 0 }
  function up(e) {
    if (e.pointerId === aiming) aiming = null
    if (e.pointerType === 'mouse') fire = false
    if (triggerPointer != null && e.pointerId === triggerPointer) {
      triggerPointer = null
      fire = false
    }
  }
  document.addEventListener('pointerup', up)
  document.addEventListener('pointercancel', up)
  document.addEventListener('mouseup', e => {
    if (e.button === 0) fire = false
  })

  const sites = () => app.g.camp?.flags ?? app.g.light?.sites ?? app.g.greatwood?.rings ?? []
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
    if (!me?.hp) clear()
    if (!playing() && pingArmed) {
      pingArmed = false
      syncPingUi()
    }
    if (pingButton) {
      pingButton.disabled = !playing()
      pingButton.style.setProperty('--ping-color', pingColor(app.seat))
      pingButton.title = 'Ping a spot · Alt+F then click'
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
          ? held[1] + ' red-held flag' + (held[1] === 1 ? '' : 's') + ' draining Teal · 1 ticket/s each'
          : 'No red-held flags draining Teal'
        if (redDrainEl) redDrainEl.title = redLost
          ? held[0] + ' teal-held flag' + (held[0] === 1 ? '' : 's') + ' draining Red · 1 ticket/s each'
          : 'No teal-held flags draining Red'
        $('ticketLead').textContent = over ? names[camp.winner] + ' wins'
          : lead === 'even' ? 'Level' : (lead === 'teal' ? 'Teal' : 'Red') + ' +' + Math.abs(values[0] - values[1])
        $('ticketFlags').textContent = held[0] + '–' + held[1] + ' flags'
        const tealTrack = $('tealTicketTrack'), redTrack = $('redTicketTrack')
        const tealFill = $('tealTicketFill'), redFill = $('redTicketFill')
        if (tealFill) tealFill.style.width = values[0] / ticketStart * 100 + '%'
        if (redFill) redFill.style.width = values[1] / ticketStart * 100 + '%'
        for (const [track, value, label] of [[tealTrack, values[0], 'Teal'], [redTrack, values[1], 'Red']]) {
          if (!track) continue
          track.setAttribute('aria-valuemax', String(ticketStart))
          track.setAttribute('aria-valuenow', String(value))
          track.setAttribute('aria-valuetext', label + ' ' + value + ' tickets left')
        }
        ticketBoard.title = 'Tickets count down to 0 · each uncontested held flag drains 1 enemy ticket/s · each death costs 1'
      }
    }
    const targets = sites()
    markers.forEach(({ label }, i) => { label.parentElement.hidden = i >= targets.length })
    for (const [i, flag] of targets.entries()) {
      const { status, bar, label } = markers[i]
      const owner = flagOwner(flag)
      const hidden = isGreatwood(app.g) && !isVisible(app.g, worldCell(app.g, flag.a, flag.b))
      const drain = camp && !over && owner !== null && !contested(flag)
      status.textContent = hidden ? (owner === null ? 'Neutral' : names[owner]) : flag.inside && contested(flag) ? 'Contested'
        : owner !== null ? names[owner] + (drain ? ' −1/s' : '')
          : (flag.progress ? 'Capturing' : 'Neutral')
      if (!playing()) label.textContent = flag.id ?? flag.name
      label.style.color = ['#51f8d6', '#ff8475'][owner] ?? '#ffedb5'
      bar.style.background = flag.progress > 0 ? '#51f8d6' : '#ff8475'
      bar.style.width = (hidden && owner === null ? 0 : Math.abs(flag.progress)) / capture * 100 + '%'
    }
    $('campCard').hidden = !over
    $('reticle').hidden = !playing()
    const reloading = (me?.reload ?? 0) > 0
    const ammo = me?.ammo ?? RIFLE.magazine
    if (weaponHud) {
      const count = $('ammoCount'), state = $('weaponState')
      if (count) count.textContent = ammo
      if (state) state.textContent = reloading ? 'Reloading ' + (me.reload / 20).toFixed(1) + 's'
        : ammo === 0 ? 'Empty' : ammo <= 6 ? 'Low ammo' : ''
      weaponHud.disabled = !playing()
      weaponHud.classList.toggle('reloading', reloading)
      weaponHud.classList.toggle('low', !reloading && ammo <= 6)
      weaponHud.title = reloading ? 'Reloading AK-47'
        : ammo === 0 ? 'Empty · press R or click to reload' : 'R · Reload AK-47 (' + ammo + '/' + RIFLE.magazine + ')'
    }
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
      $('campTitle').textContent = names[c.winner] + ' wins Timberwatch'
      $('orders').textContent = 'Tickets left · Teal ' + Math.ceil(tickets[0] ?? 0) +
        ' · Red ' + Math.ceil(tickets[1] ?? 0)
      $('enlist').disabled = !app.online
      $('enlist').textContent = journey ? c.winner ? 'Retry battle' : 'Continue to the Ravine' : 'Play again'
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
        moving: me.moving, crouch: me.crouch || crouch, slow: me.slow || slow,
        grounded: me.grounded !== false, recoil: me.recoil ?? 0,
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
        markers[i].label.textContent = (flag.id ?? flag.name) + (dist <= radius ? ' · Here' : ' ' + arrow + ' ' + Math.ceil(dist))
      }
      if (now - sent >= 47) {
        sent = now
        const input = {
          yaw, pitch, jump, reload, fire: fire || tap || keys.has('KeyF'),
          forward: clamp(forward + axis('KeyW', 'KeyS')), right: clamp(right + axis('KeyD', 'KeyA')),
          crouch, slow,
        }
        if (!lastInput || jump || reload || input.fire || input.forward || input.right || input.crouch || input.slow ||
            lastInput.fire || lastInput.reload || lastInput.forward || lastInput.right || lastInput.crouch || lastInput.slow ||
            lastInput.yaw !== yaw || lastInput.pitch !== pitch)
          send('campInput', null, { input })
        lastInput = input
        jump = tap = reload = false
      }
    }
    // Interpolate server positions between 20 Hz snapshots. Mouse look stays immediate.
    const blend = Math.max(0, Math.min(1, (now - received) / 50))
    const pos = axis => from[axis] + (me[axis] - from[axis]) * blend
    return { actor: me, yaw, pitch, a: pos('a'), b: pos('b'), z: pos('z'), crouch: crouch || me.crouch, slow }
  }
  return { update, controls, togglePing, requestCapture, castSkill }
}
