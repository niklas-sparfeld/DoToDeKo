// Hero controls: skill targeting and casts, movement/attack-move orders,
// suspend, ally peeks and right-click combat orders. Input owns event
// precedence and calls these role methods once the hero has control.
import { skill, skillId, rules } from './config.js'
import { worldCell, position } from './world.js'
import { pickEnemy } from './camera.js'
import { matchesBinding } from './bindings.js'
import { castPressAction } from './castmodes.js'
import { t, content } from './i18n.js'

export function createHeroControls(app, {
  view, send, update, toast, refused, overWorld, ended, priorityPayload,
  castMode, bindings, channel,
}) {
  const { sendOrder, markLocalOrder, stopSteer, sendFollow, nearestUnitAtWorld,
    friendlyAtScreen, friendlyAtWorld } = channel
  const $ = (id) => document.getElementById(id)
  const heroActive = () => !!app.g && app.hero && app.g.hero?.active && !app.g.hero.remembered && !ended()
  let castHold = null
  let peekSlots = []
  let suspendHeld = false, suspendTimer = 0

  function heroPoint() {
    const i = worldCell(app.g, app.g.hero.a, app.g.hero.b)
    return { i, a: app.g.hero.a, b: app.g.hero.b }
  }
  function commitCast(i, data) {
    stopSteer()
    cancelPending()
    send('cast', i, data)
  }
  function smartCast(slot) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const error = heroCastError(slot)
    if (error) return refused(error, { kind: 'cast' })
    const spell = skill(g.hero, slot)
    if (spell.shape === 'self') {
      const point = heroPoint()
      if (point.i != null) commitCast(point.i, { a: point.a, b: point.b, slot })
      return
    }
    if (!app.pointer || !overWorld()) return refused(t('input.pointCast'), { kind: 'cast' })
    const point = view.surfacePoint(...view.world(app.pointer.clientX, app.pointer.clientY), g)
    const i = worldCell(g, ...point)
    if (i == null) return refused(t('input.pointCast'), { kind: 'cast' })
    const far = spell.shape !== 'line' &&
      Math.hypot(point[0] - g.hero.a, point[1] - g.hero.b) > spell.range
    commitCast(i, { a: point[0], b: point[1], slot, queue: false, approach: far })
  }
  function heroCastError(slot) {
    const button = $('cast' + slot)
    if (!button || !button.disabled) return ''
    if (button.classList.contains('cooling')) return t('error.skillOnCooldown')
    if (button.classList.contains('unlearned')) {
      const spell = app.g?.hero ? skill(app.g.hero, slot) : null
      return t('error.learnFirst', { name: spell?.name ? content('skill', skillId(app.g.hero, slot), 'name', spell.name) : t('input.thatSkill') })
    }
    if (button.classList.contains('locked')) {
      const spell = app.g?.hero ? skill(app.g.hero, slot) : null
      return spell?.name ? t('input.skillLockedName', { name: content('skill', skillId(app.g.hero, slot), 'name', spell.name) }) : t('input.skillLocked')
    }
    return t('error.skillUnavailable')
  }
  function selfCast(slot) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const error = heroCastError(slot)
    if (error) return refused(error, { kind: 'cast' })
    const point = heroPoint()
    if (point.i == null) return
    commitCast(point.i, { a: point.a, b: point.b, slot, self: true })
  }
  function beginCast(slot, bcode, e) {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    const spell = skill(g.hero, slot)
    const mode = castMode(slot)
    const action = castPressAction(mode, {
      shape: spell.shape, shift: !!e.shiftKey, alt: !!e.altKey, ctrl: !!e.ctrlKey,
    })
    if (action === 'learn') return send('learn', null, { slot })
    if (action === 'self') return selfCast(slot)
    if (action === 'quick') return smartCast(slot)
    const error = heroCastError(slot)
    if (error) return refused(error, { kind: 'cast' })
    castHold = action === 'hold' ? { slot, code: bcode } : null
    app.tool = slot
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  let cancelPending = () => {}
  function setCancelPending(fn) {
    cancelPending = fn
  }

  function stop() {
    stopSteer()
    castHold = null
    app.localOrder = null
    sendOrder('stop')
    app.tool = 'move'
    app.menu = null
    app.shiftPlaced = false
    update()
  }
  function oneStepAttackMove() {
    const g = app.g
    if (!g || !app.hero || ended() || !app.online) return
    if (!app.pointer || !overWorld()) return toast(t('input.pointAttackMove'))
    const world = view.world(app.pointer.clientX, app.pointer.clientY)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (i == null) return toast(t('error.chooseOpenGround'))
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit?.remembered) return
    if (unit) {
      sendOrder('attack', null, { id: unit.id, queue: false })
      markLocalOrder('attack', position(unit, g))
    } else {
      sendOrder('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() })
      markLocalOrder('move', point)
    }
    app.tool = 'move'
    app.menu = null
    app.shiftPlaced = false
    update()
  }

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

  function clearCast() { castHold = null }
  function pressAlly(slot) {
    if (!peekSlots.includes(slot)) peekSlots.push(slot)
  }
  function releaseAlly(slot) {
    peekSlots = peekSlots.filter(item => item !== slot)
  }
  function clearPeeks() { peekSlots = [] }
  function peeks() { return peekSlots }
  function releaseHeroKeys(bcode) {
    const keys = bindings()
    if (!app.hero) return
    if (matchesBinding(bcode, keys.hero.center)) app.keys.delete('center')
    const allySlot = [0, 1, 2, 3].findIndex(index =>
      matchesBinding(bcode, keys.hero['ally' + (index + 1)]))
    if (allySlot >= 0) releaseAlly(allySlot)
    if (matchesBinding(bcode, keys.hero.stats) && app.statsHeld) {
      app.statsHeld = false
      update()
    }
  }
  function releaseCastAndSuspend(bcode) {
    const keys = bindings()
    if (castHold && matchesBinding(bcode, keys.hero['cast' + castHold.slot])) {
      const hold = castHold
      castHold = null
      if (app.tool === hold.slot) {
        app.tool = 'move'
        app.menu = null
        app.shiftPlaced = false
        update()
        smartCast(hold.slot)
      }
    }
    if (app.hero && matchesBinding(bcode, keys.hero.suspend)) stopSuspend()
  }

  function executePending(e, g, point, i, world, unit, { mini = false } = {}) {
    if (app.tool === 'attackOnly') {
      const target = unit ?? (mini ? nearestUnitAtWorld(g, point)
        : pickEnemy(g.units, world, view.z, g.party, g, view))
      if (target?.remembered) return true
      if (target) sendOrder('attack', null, { id: target.id, queue: false })
      app.tool = 'move'
      app.menu = null
      update()
      return true
    }
    if (app.tool === 'attackMove') {
      const target = unit ?? (mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view))
      if (target?.remembered) return true
      if (target) sendOrder('attack', null, { id: target.id, queue: false })
      else if (i != null) sendOrder('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() })
      app.tool = 'move'
      app.menu = null
      update()
      return true
    }
    if (Number.isInteger(app.tool)) {
      // Only keyup may commit an indicator cast. A map click is consumed.
      if (castHold?.slot === app.tool) return true
      if (i == null) return false
      commitCast(i, { a: point[0], b: point[1], slot: app.tool, queue: false })
      return true
    }
    return false
  }

  function rightClickWorld(point, i, e, { mini = false, world = null } = {}) {
    const g = app.g
    if (!g || ended() || !app.online) return false
    const unit = mini ? nearestUnitAtWorld(g, point) : pickEnemy(g.units, world, view.z, g.party, g, view)
    if (unit?.remembered) return false
    const friendly = !unit && !e.shiftKey
      ? (mini ? friendlyAtWorld(g, point) : friendlyAtScreen(g, e.clientX, e.clientY))
      : null
    if (e.shiftKey) {
      if (unit) { sendOrder('attack', null, { id: unit.id, queue: false }); markLocalOrder('attack', position(unit, g)) }
      else if (i != null) { sendOrder('attackMove', i, { a: point[0], b: point[1], nearest: true, queue: false, ...priorityPayload() }); markLocalOrder('move', point) }
    } else if (unit) { sendOrder('attack', null, { id: unit.id, queue: false }); markLocalOrder('attack', position(unit, g)) }
    else if (friendly) { sendFollow(friendly, false); markLocalOrder('follow', point) }
    else if (i != null) { sendOrder('move', i, { a: point[0], b: point[1], nearest: true, queue: false }); markLocalOrder('move', point) }
    app.tool = 'move'
    app.menu = null
    app.shiftPlaced = false
    update()
    return unit ? 'attack' : friendly ? 'follow' : i != null ? 'move' : false
  }

  return {
    setCancelPending, beginCast, smartCast, selfCast, castError: heroCastError,
    stop, oneStepAttackMove, startSuspend, stopSuspend, clearCast,
    pressAlly, releaseAlly, clearPeeks, peeks, releaseHeroKeys, releaseCastAndSuspend,
    executePending, rightClickWorld,
  }
}
