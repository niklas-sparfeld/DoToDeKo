// Render-only interpolation between 20 Hz server snapshots. The latest
// authoritative state stays in app.g for input and HUD logic; characters are
// sampled on a short fixed-delay timeline so their motion stays continuous
// across render frames and network jitter.
import { position, W, isRouteBoard } from './world.js'

export const MOTION_DELAY = 100
const MAX_HISTORY = 16
const MAX_STEP = 2.5
const MAX_Z_STEP = 2.5
const MAX_ARRIVAL_GAP = 400
const MAX_TICK_GAP = 20

const finite = n => Number.isFinite(n)
const lerp = (a, b, t) => a + (b - a) * t
function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  else if (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function entityKey(u, index = 0) {
  if (!u || typeof u !== 'object') return '#' + index
  if (Number.isInteger(u.player) && u.player > 0) return 'p' + u.player
  if (Number.isInteger(u.id)) return 'i' + u.id
  if (Number.isInteger(u.botId)) return 'b' + u.botId
  if (typeof u.key === 'string' || typeof u.key === 'number') return 'k' + u.key
  if (Number.isInteger(u.slot)) return 's' + (u.team ?? '') + ':' + u.slot
  return '#' + index
}

function coords(u, width) {
  if (!u) return null
  if (finite(u.a) && finite(u.b)) return [u.a, u.b]
  if (u.a == null && u.i == null) return null
  const [a, b] = position(u, width)
  return finite(a) && finite(b) ? [a, b] : null
}

function continuous(from, to) {
  if (!from || !to) return false
  if (from.active === false || to.active === false) return false
  if ((from.respawn ?? 0) > 0 || (to.respawn ?? 0) > 0) return false
  if (finite(from.hp) && finite(to.hp) && (from.hp <= 0 || to.hp <= 0)) return false
  return true
}

function stateDiffers(a, b) {
  if (a === b) return false
  if (finite(a) && finite(b)) return Math.abs(a - b) > 1e-6
  return (a == null) !== (b == null)
}

function listDiffers(fromList, toList, width) {
  if (fromList === toList) return false
  if (!Array.isArray(fromList) || !Array.isArray(toList)) {
    return Array.isArray(fromList) !== Array.isArray(toList)
  }
  if (fromList.length !== toList.length) return true
  const previous = new Map()
  for (let i = 0; i < fromList.length; i++) {
    const u = fromList[i]
    if (u && typeof u === 'object') previous.set(entityKey(u, i), u)
  }
  for (let i = 0; i < toList.length; i++) {
    const to = toList[i]
    if (!to || typeof to !== 'object') continue
    const from = previous.get(entityKey(to, i))
    if (!from) return true
    const fc = coords(from, width), tc = coords(to, width)
    if (!fc || !tc) {
      if (fc !== tc) return true
    } else if (Math.abs(fc[0] - tc[0]) > 1e-6 || Math.abs(fc[1] - tc[1]) > 1e-6) return true
    for (const key of ['z', 'facing', 'yaw']) {
      if (stateDiffers(from[key], to[key])) return true
    }
  }
  return false
}

export function snapshotsChanged(from, to) {
  if (!from || !to) return false
  const width = to.width ?? from.width ?? W
  return listDiffers(from.party, to.party, width) ||
    listDiffers(from.units, to.units, width) ||
    listDiffers(from.allies, to.allies, width) ||
    listDiffers(from.camp?.bots, to.camp?.bots, width) ||
    listDiffers(from.light?.fillers, to.light?.fillers, width) ||
    listDiffers(from.greatwood?.rifle?.fillers, to.greatwood?.rifle?.fillers, width)
}

function hasLiveMotion(g) {
  if (!g) return false
  for (const store of [g, g.camp, g.range, g.light, g.greatwood?.rifle]) {
    if (!store) continue
    for (const list of [store.shots, store.rockets, store.rocketBursts, store.grenades, store.grenadeBursts, store.deaths])
      if (Array.isArray(list) && list.length) return true
  }
  return Array.isArray(g.rook?.bolts) && g.rook.bolts.length > 0
}

function contextKey(g) {
  const hero = g.hero
  return [
    g.run?.id ?? '', g.seed ?? '', g.mode ?? '', g.area ?? '', g.world ?? '',
    g.branch ?? '', g.depth ?? '', g.frontier ?? '', g.width ?? '',
    isRouteBoard(g), g.epoch ?? '', g.greatwood?.phase ?? '',
    g.camp ? 'camp' : '', g.threeWatches ? 'watches' : '',
    hero?.player ?? '', hero?.type ?? '',
  ].join('|')
}

function interpolateList(fromList, toList, alpha, width) {
  if (!Array.isArray(toList)) return toList
  if (!Array.isArray(fromList) || fromList === toList || !listDiffers(fromList, toList, width))
    return toList
  const previous = new Map()
  for (let i = 0; i < fromList.length; i++) {
    const u = fromList[i]
    if (u && typeof u === 'object') {
      const key = entityKey(u, i)
      if (!previous.has(key)) previous.set(key, u)
    }
  }
  return toList.map((to, i) => {
    if (!to || typeof to !== 'object') return to
    const clone = { ...to }
    const target = coords(to, width)
    if (!target) return clone
    const from = previous.get(entityKey(to, i))
    const source = from && continuous(from, to) ? coords(from, width) : null
    let a = target[0], b = target[1]
    if (source && Math.hypot(target[0] - source[0], target[1] - source[1]) <= MAX_STEP) {
      a = lerp(source[0], target[0], alpha)
      b = lerp(source[1], target[1], alpha)
    }
    clone.a = a
    clone.b = b
    if (finite(to.z)) {
      if (from && continuous(from, to) && finite(from.z) && Math.abs(to.z - from.z) <= MAX_Z_STEP)
        clone.z = lerp(from.z, to.z, alpha)
      else clone.z = to.z
    }
    if (from && continuous(from, to)) {
      if (finite(from.facing) && finite(to.facing))
        clone.facing = lerpAngle(from.facing, to.facing, alpha)
      if (finite(from.yaw) && finite(to.yaw))
        clone.yaw = lerpAngle(from.yaw, to.yaw, alpha)
      if (finite(from.pitch) && finite(to.pitch))
        clone.pitch = lerp(from.pitch, to.pitch, alpha)
    }
    return clone
  })
}

function interpolateStore(fromStore, toStore, alpha, width, listKeys) {
  if (!toStore || typeof toStore !== 'object') return toStore
  const out = { ...toStore }
  let changed = false
  for (const key of listKeys) {
    if (!Array.isArray(toStore[key]) && !Array.isArray(fromStore?.[key])) continue
    const list = interpolateList(fromStore?.[key], toStore[key], alpha, width)
    if (list !== toStore[key]) {
      out[key] = list
      changed = true
    }
  }
  if (finite(fromStore?.time) && finite(toStore.time) &&
      Math.abs(toStore.time - fromStore.time) <= MAX_TICK_GAP) {
    const time = lerp(fromStore.time, toStore.time, alpha)
    if (time !== toStore.time) {
      out.time = time
      changed = true
    }
  }
  return changed ? out : toStore
}

export function interpolateSnapshots(from, to, alpha) {
  if (!from || !to || from === to) return to
  const t = Math.max(0, Math.min(1, alpha))
  if (t <= 0) return from
  if (t >= 1) return to
  const width = to.width ?? from.width ?? W
  const render = { ...to }
  if (to.range && from.range?.generation === to.range.generation) {
    render.range = interpolateStore(from.range, to.range, t, width, ['rockets', 'grenades'])
    const delay = to.range.time - render.range.time
    if (delay > 0) {
      for (const key of ['rocketBursts', 'grenadeBursts']) {
        if (to.range[key]?.length) render.range[key] = to.range[key].map(b => ({ ...b, life: Math.min(32, b.life + delay) }))
      }
    }
  }
  if (to.range && to.structureState) {
    Object.defineProperty(render, 'structureState', { value: to.structureState, configurable: true })
  }
  const party = interpolateList(from.party, to.party, t, width)
  if (party !== to.party) {
    render.party = party
    if (to.hero && Number.isInteger(to.hero.player)) {
      const hero = Array.isArray(party)
        ? party.find(member => member?.player === to.hero.player)
        : null
      render.hero = hero ?? to.hero
    }
  }
  render.units = interpolateList(from.units, to.units, t, width)
  render.allies = interpolateList(from.allies, to.allies, t, width)
  const camp = interpolateStore(from.camp, to.camp, t, width, ['bots'])
  if (camp !== to.camp) render.camp = camp
  const light = interpolateStore(from.light, to.light, t, width, ['fillers'])
  if (light !== to.light) render.light = light
  if (to.greatwood?.rifle) {
    const rifle = interpolateStore(from.greatwood?.rifle, to.greatwood.rifle, t, width, ['fillers'])
    if (rifle !== to.greatwood.rifle) render.greatwood = { ...to.greatwood, rifle }
  }
  if (finite(from.tick) && finite(to.tick) && Math.abs(to.tick - from.tick) <= MAX_TICK_GAP)
    render.tick = lerp(from.tick, to.tick, t)
  return render
}

export function createMotion({ delay = MOTION_DELAY } = {}) {
  let history = []
  function reset() {
    history = []
  }
  function push(snapshot, now = performance.now()) {
    if (!snapshot) {
      reset()
      return
    }
    const key = contextKey(snapshot)
    const last = history[history.length - 1]
    const dt = last ? now - last.time : 0
    const tick = finite(snapshot.tick) ? snapshot.tick : null
    const lastTick = last && finite(last.snapshot.tick) ? last.snapshot.tick : null
    const incompatible = !last || key !== last.key || now < last.time ||
      dt > MAX_ARRIVAL_GAP ||
      (tick != null && lastTick != null && (tick < lastTick || tick - lastTick > MAX_TICK_GAP))
    if (incompatible) {
      history = [{ snapshot, time: now, key, moving: false }]
      return
    }
    history.push({ snapshot, time: now, key, moving: snapshotsChanged(last.snapshot, snapshot) })
    if (history.length > MAX_HISTORY) history.shift()
  }
  function frame(now = performance.now()) {
    if (!history.length) return { game: null, active: false }
    if (history.length === 1) return { game: history[0].snapshot, active: false }
    const target = now - delay
    if (target <= history[0].time) return { game: history[0].snapshot, active: false }
    const last = history[history.length - 1]
    if (target >= last.time) return { game: last.snapshot, active: false }
    let index = 0
    for (let i = 1; i < history.length; i++) {
      if (history[i].time <= target) index = i
      else break
    }
    const older = history[index], newer = history[index + 1]
    const span = newer.time - older.time
    const alpha = span > 0 ? (target - older.time) / span : 1
    const active = newer.moving || hasLiveMotion(newer.snapshot)
    if (!active) return { game: newer.snapshot, active: false }
    return { game: interpolateSnapshots(older.snapshot, newer.snapshot, alpha), active: true }
  }
  return {
    reset,
    push,
    frame,
    sample: (now = performance.now()) => frame(now).game,
  }
}
