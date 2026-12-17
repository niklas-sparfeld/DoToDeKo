import { capture, radius, target, flagA, flagB } from './camp.js'

const $ = id => document.getElementById(id)
const names = ['Teal', 'Red']
const clamp = n => Math.max(-1, Math.min(1, n))

export function createCamp(app, send, openRuns) {
  const panel = $('camp'), canvas = $('woods'), keys = new Set()
  let lastInput, from, received
  let jump = false, me, yaw = 0, pitch = 0, last = 0, sent = 0, fire = false, tap = false
  let forward = 0, right = 0, aiming = null, hurtUntil = 0
  const playing = () => me?.hp && app.online && !app.g.paused && app.g.camp.winner === null && !$('modes').open
  function clear() {
    keys.clear()
    jump = fire = tap = false
    forward = right = 0
    aiming = null
  }
  function release() {
    clear()
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }
  function lock() {
    if (matchMedia('(pointer: fine)').matches) canvas.requestPointerLock?.()?.catch(() => {})
  }
  function look(dx, dy) {
    yaw = (yaw + dx * 0.003) % (2 * Math.PI)
    pitch = clamp(pitch - dy * 0.003)
  }
  $('leave').onclick = () => {
    release()
    openRuns()
  }
  $('freeze').onclick = () => send('pause', null, { paused: !app.g.paused })
  $('enlist').onclick = () => send('finishCamp')
  $('jump').onpointerdown = () => { jump = true }
  $('redeployRanger').onclick = () => {
    release()
    send('redeploy')
  }
  window.addEventListener('blur', clear)
  document.addEventListener('pointerlockchange', clear)
  document.addEventListener('keydown', e => {
    if (!me || $('journal').open || $('modes').open || e.ctrlKey || e.metaKey) return
    if (e.code === 'KeyP' && !e.repeat) return $('freeze').click()
    if (e.code === 'KeyH' && !e.repeat) return $('redeployRanger').click()
    if (!playing()) return
    if (e.code === 'Space' && !e.repeat) jump = true
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
    keys.add(e.code)
  })
  document.addEventListener('keyup', e => keys.delete(e.code))
  canvas.onpointerdown = e => {
    if (!playing() || e.button !== 0) return
    if (e.pointerType === 'mouse') {
      if (!document.pointerLockElement) lock()
      fire = tap = true
    } else {
      aiming = e.pointerId
      canvas.setPointerCapture(e.pointerId)
    }
  }
  document.addEventListener('mousemove', e => {
    if (playing() && (document.pointerLockElement === canvas || fire)) look(e.movementX, e.movementY)
  })
  canvas.onpointermove = e => {
    if (e.pointerId === aiming) look(e.movementX * 2, e.movementY * 2)
  }
  $('trigger').onpointerdown = () => { fire = tap = true }
  const pad = $('touchPad')
  pad.onpointerdown = e => {
    pad.setPointerCapture(e.pointerId)
    pad.onpointermove(e)
  }
  pad.onpointermove = e => {
    if (!pad.hasPointerCapture(e.pointerId)) return
    const rect = pad.getBoundingClientRect()
    right = clamp((e.clientX - rect.left - 50) / 35)
    forward = clamp((rect.top + 50 - e.clientY) / 35)
  }
  pad.onlostpointercapture = () => { right = forward = 0 }
  function up(e) {
    if (e.pointerId === aiming) aiming = null
    if (e.pointerType === 'mouse' || e.target === $('trigger')) fire = false
  }
  document.addEventListener('pointerup', up)
  document.addEventListener('pointercancel', up)

  function update() {
    const { camp: c, paused, mode } = app.g
    const actor = app.g.hero.type === 'ranger' ? app.g.hero : null
    panel.hidden = !actor && (!c || c.winner === null)
    if (panel.hidden) {
      release()
      me = null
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
    const over = c.winner !== null, journey = mode === 'journey'
    if (paused || over || !app.online) release()
    if (!me?.hp) clear()
    $('redeployRanger').disabled = paused || over
    panel.classList.toggle('playing', !!playing())
    $('teal').textContent = 'Teal ' + Math.floor(c.score[0] / 20)
    $('red').textContent = Math.floor(c.score[1] / 20) + ' Red'
    const bar = $('flagFill').style
    bar.width = Math.abs(c.flag) / capture * 50 + '%'
    bar.marginLeft = (c.flag > 0 ? 50 - c.flag / capture * 50 : 50) + '%'
    bar.background = c.flag > 0 ? '#51f8d6' : '#ff8475'
    const contested = c.inside[0] && c.inside[0] === c.inside[1]
    $('control').textContent = (contested ? 'Contested' : Math.abs(c.flag) === capture ?
      names[Number(c.flag < 0)] + ' controls camp' : c.flag ? 'Capturing' : 'Neutral') +
      ' · ' + c.inside.join(' vs ') + ' · First to ' + target / 20 + 's'
    $('soldier').textContent = !app.online ? 'Reconnecting…' : paused ? 'Paused' : !me ? 'Forest camp' :
      me.respawn ? 'Respawn in ' + Math.ceil(me.respawn / 20) + 's' :
      names[me.team] + ' · ' + me.hp + ' HP'
    $('freeze').textContent = paused ? 'Resume' : 'Pause'
    $('freeze').disabled = over
    $('leave').disabled = paused
    $('campCard').hidden = !over
    $('reticle').hidden = !playing()
    $('reticle').textContent = c.shots.some(s => s.player === app.seat && s.hit) ? '×' : '+'
    if (over) {
      $('campTitle').textContent = names[c.winner] + ' captured camp'
      $('orders').textContent = c.score.map(n => (n / 20).toFixed(1) + 's').join('   /   ')
      $('enlist').disabled = paused || !app.online
      $('enlist').textContent = journey ? c.winner ? 'Retry battle' : 'Continue to the Ravine' : 'Play again'
    }
  }
  function controls(now) {
    const dt = Math.min(50, now - last)
    last = now
    panel.classList.toggle('hurt', now < hurtUntil)
    if (playing()) {
      const axis = (a, b) => Number(keys.has(a)) - Number(keys.has(b))
      look(axis('ArrowRight', 'ArrowLeft') * dt * 0.75, axis('ArrowDown', 'ArrowUp') * dt * 0.5)
      const dist = Math.hypot(me.a - flagA, me.b - flagB)
      const angle = Math.atan2(flagA - me.a, me.b - flagB) - yaw
      const direction = Math.abs(Math.sin(angle)) < 0.12 ? Math.cos(angle) > 0 ? '↑' : '↓' : Math.sin(angle) > 0 ? '→' : '←'
      $('soldier').textContent = names[me.team] + ' · ' + me.hp + ' HP · ' +
        (dist <= radius ? 'On flag' : direction + ' ⚑ ' + Math.ceil(dist))
      if (now - sent >= 47) {
        sent = now
        const input = {
          yaw, pitch, jump, fire: fire || tap || keys.has('KeyF'),
          forward: clamp(forward + axis('KeyW', 'KeyS')), right: clamp(right + axis('KeyD', 'KeyA')),
        }
        if (jump || input.fire || input.forward || input.right || !lastInput || lastInput.fire ||
            lastInput.forward || lastInput.right || lastInput.yaw !== yaw || lastInput.pitch !== pitch)
          send('campInput', null, { input })
        lastInput = input
        jump = tap = false
      }
    }
    // Interpolate server positions between 20 Hz snapshots. Mouse look stays immediate.
    const blend = Math.max(0, Math.min(1, (now - received) / 50))
    const pos = axis => from[axis] + (me[axis] - from[axis]) * blend
    return { actor: me, yaw, pitch, a: pos('a'), b: pos('b'), z: pos('z') }
  }
  return { update, controls }
}
