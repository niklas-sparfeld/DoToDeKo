// Shared pointer-to-order transport for hero and builder controls: target
// selection around the cursor, reliable move steering, local order echoes and
// ping placement. Role modules decide what order to issue; this owner sends it.
import { boardHeight, position, worldCell } from './world.js'
import { queueAllowed, screenPoint } from './selection.js'
import { isBuilderType } from './builders.js'
import { t } from './i18n.js'

export function createOrderChannel(app, { view, send, toast, overWorld }) {
  const ended = () => app.g?.phase === 'lost'

  // Builder Shift queues; hero commands never append.
  function queueOrder(e) {
    return queueAllowed('builder', !!e.shiftKey, false)
  }

  let steer = null, steerTimer = 0, orderSeq = 0
  function sendOrder(kind, i, data = {}) {
    if (app.g?.hero?.remembered) return
    return data.queue ? send(kind, i, data) : send(kind, i, { ...data, seq: ++orderSeq })
  }
  function markLocalOrder(kind, point) {
    if (!point) return
    app.localOrder = { kind, a: point[0], b: point[1], until: performance.now() + 900 }
  }
  function stopSteer() {
    steer = null
    clearTimeout(steerTimer)
    steerTimer = 0
  }
  function startSteer(point, i) {
    if (!app.hero) return
    stopSteer()
    steer = { a: point[0], b: point[1], i, at: performance.now() }
  }
  function flushSteer() {
    clearTimeout(steerTimer)
    steerTimer = 0
    if (!steer || !app.hero || ended() || !app.online || !overWorld()) {
      stopSteer()
      return
    }
    const now = performance.now()
    const wait = 75 - (now - steer.at)
    if (wait > 0) {
      steerTimer = setTimeout(flushSteer, wait)
      return
    }
    steer.at = now
    markLocalOrder('move', [steer.a, steer.b])
    send('move', steer.i, { a: steer.a, b: steer.b, nearest: true, queue: false, seq: ++orderSeq }, { continuous: true })
  }
  function updateSteerFromPointer(x, y) {
    if (!steer) return
    if (!app.hero || ended() || !app.online || !overWorld()) {
      stopSteer()
      return
    }
    const g = app.g
    if (!g) return stopSteer()
    const world = view.world(x, y)
    const point = view.surfacePoint(...world, g)
    const i = worldCell(g, ...point)
    if (i == null) return
    if (Math.hypot(point[0] - steer.a, point[1] - steer.b) < 0.55) return
    steer.a = point[0]
    steer.b = point[1]
    steer.i = i
    flushSteer()
  }

  function sendFollow(target, queue = false) {
    if (!target) return
    const follow = target.kind === 'party' ? { player: target.player } : { id: target.id }
    sendOrder('follow', null, { follow, queue })
  }
  function friendlyAtScreen(g, clientX, clientY) {
    let best = null, bestDistance = Math.max(25, 17 * view.z)
    for (const p of g.party ?? []) {
      if (p.player === app.seat || p.remembered || p.maulOpponent || !p.active || p.respawn || !(p.hp > 0) || !Number.isFinite(p.a)) continue
      const point = screenPoint(view, p.a, p.b, 0.45)
      const d = Math.hypot(clientX - point[0], clientY - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'party', player: p.player } }
    }
    for (const u of g.allies ?? []) {
      if (u.remembered || !(u.hp > 0)) continue
      const [a, b] = position(u, g)
      const point = screenPoint(view, a, b, u.structure ? 0.8 : 0.45)
      const d = Math.hypot(clientX - point[0], clientY - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'ally', id: u.id } }
    }
    return best
  }
  function friendlyAtWorld(g, point) {
    let best = null, bestDistance = 1.05
    for (const p of g.party ?? []) {
      if (p.player === app.seat || p.remembered || p.maulOpponent || !p.active || p.respawn || !(p.hp > 0)) continue
      const d = Math.hypot(p.a - point[0], p.b - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'party', player: p.player } }
    }
    for (const u of g.allies ?? []) {
      if (u.remembered || !(u.hp > 0)) continue
      const [a, b] = position(u, g)
      const d = Math.hypot(a - point[0], b - point[1])
      if (d < bestDistance) { bestDistance = d; best = { kind: 'ally', id: u.id } }
    }
    return best
  }
  function nearestUnitAtWorld(g, point) {
    let best = null, bestDistance = 0.85
    for (const u of g.units) {
      if (u.remembered || !(u.hp > 0)) continue
      const [a, b] = position(u, g)
      const d = Math.hypot(a - point[0], b - point[1])
      if (d < bestDistance) {
        bestDistance = d
        best = u
      }
    }
    return best
  }
  function clickHitsWorker(e, g) {
    const h = g?.hero
    if (!h || !isBuilderType(h.type) || !h.active || h.respawn || !Number.isFinite(h.a)) return false
    const point = screenPoint(view, h.a, h.b, 0.45)
    return Math.hypot(e.clientX - point[0], e.clientY - point[1]) <= Math.max(18, 12 * view.z)
  }

  function sendPingPoint(point, g = app.g, { requireCell = true, kind = 'alert' } = {}) {
    if (!g || ended() || !app.online) return false
    if (!Number.isFinite(point?.[0]) || !Number.isFinite(point?.[1])) return false
    const i = worldCell(g, ...point)
    if (requireCell && i == null) {
      toast(t('input.pingInside'))
      return false
    }
    send('ping', null, {
      a: Math.max(0, Math.min(g.width - 1, point[0])),
      b: Math.max(-view.margin, Math.min(boardHeight(g) - 1 + view.margin, point[1])),
      ...(kind === 'caution' ? { pingKind: 'caution' } : {}),
    })
    return true
  }

  return {
    queueOrder, sendOrder, markLocalOrder, stopSteer, startSteer, updateSteerFromPointer,
    sendFollow, friendlyAtScreen, friendlyAtWorld, nearestUnitAtWorld, clickHitsWorker,
    sendPingPoint,
  }
}
