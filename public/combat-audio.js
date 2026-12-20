// Synthesized battlefield audio shared by every browser. Keeps one lazily
// created AudioContext and stays a safe no-op where Web Audio is unavailable.
import { position } from './world.js'

let ctx = null
let master = null
let noise = null
let unavailable = false
let armed = false

function AudioContextCtor() {
  if (typeof globalThis === 'undefined') return null
  return globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null
}

function ensure() {
  if (ctx) return ctx
  if (unavailable) return null
  const Ctor = AudioContextCtor()
  if (!Ctor) return (unavailable = true, null)
  try {
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = 0.55
    const compressor = ctx.createDynamicsCompressor?.()
    if (compressor) {
      master.connect(compressor)
      compressor.connect(ctx.destination)
    } else master.connect(ctx.destination)
  } catch {
    unavailable = true
    ctx = null
    master = null
    return null
  }
  return ctx
}

function running() {
  if (!armed) return null
  const c = ensure()
  if (!c) return null
  if (c.state === 'suspended') c.resume?.().catch?.(() => {})
  return c.state === 'running' || c.state === 'suspended' ? c : null
}

function noiseBuffer(c) {
  if (noise) return noise
  const length = Math.max(1, Math.floor(c.sampleRate * 1))
  noise = c.createBuffer(1, length, c.sampleRate)
  const data = noise.getChannelData(0)
  let seed = 0x51f15e
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = (seed / 4294967296) * 2 - 1
  }
  return noise
}

function output(c, gain = 1, pan = 0) {
  const out = c.createGain()
  out.gain.value = Math.max(0, Math.min(1.5, gain)) * 0.8
  if (typeof c.createStereoPanner === 'function') {
    const panner = c.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan || 0))
    out.connect(panner)
    panner.connect(master)
  } else out.connect(master)
  return out
}

function burst(c, out, { start = 0, duration = 0.12, volume = 0.8, type = 'bandpass', from = 1600, to = 460, q = 0.7, offset = 0 } = {}) {
  const t = c.currentTime + start
  const source = c.createBufferSource()
  source.buffer = noiseBuffer(c)
  const filter = c.createBiquadFilter()
  filter.type = type
  filter.Q.value = q
  filter.frequency.setValueAtTime(Math.max(30, from), t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration)
  const env = c.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), t + 0.003)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  source.connect(filter)
  filter.connect(env)
  env.connect(out)
  source.start(t, offset % 0.45, duration + 0.02)
}

function thump(c, out, { start = 0, duration = 0.1, volume = 0.3, from = 150, to = 45, wave = 'triangle' } = {}) {
  const t = c.currentTime + start
  const osc = c.createOscillator()
  osc.type = wave
  osc.frequency.setValueAtTime(Math.max(20, from), t)
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration)
  const env = c.createGain()
  env.gain.setValueAtTime(Math.max(0.001, volume), t)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(env)
  env.connect(out)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

function note(c, out, { start = 0, duration = 0.7, frequency = 440, volume = 0.18, type = 'triangle' } = {}) {
  const t = c.currentTime + start
  const osc = c.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(30, frequency), t)
  const filter = c.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(2400, t)
  const env = c.createGain()
  env.gain.setValueAtTime(0.0001, t)
  env.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), t + 0.045)
  env.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(filter)
  filter.connect(env)
  env.connect(out)
  osc.start(t)
  osc.stop(t + duration + 0.06)
}

export const combatAudio = {
  arm() {
    const c = ensure()
    if (!c) return false
    armed = true
    if (c.state === 'suspended') c.resume?.().catch?.(() => {})
    return true
  },
  shot({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    const jitter = (Math.random() - 0.5) * 0.12
    burst(c, out, { duration: 0.105, volume: 0.82, from: 1650 + jitter * 1400, to: 430, q: 0.75, offset: Math.random() * 0.3 })
    thump(c, out, { duration: 0.085, volume: 0.26, from: 165 + jitter * 80, to: 52 })
    return true
  },
  grenadeThrow({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    burst(c, out, { duration: 0.24, volume: 0.3, type: 'bandpass', from: 1100, to: 360, q: 1.1, offset: Math.random() * 0.2 })
    thump(c, out, { duration: 0.09, volume: 0.12, from: 260, to: 150, wave: 'sine' })
    return true
  },
  grenadeBlast({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    burst(c, out, { duration: 0.58, volume: 0.95, type: 'lowpass', from: 1400, to: 90, q: 0.8, offset: Math.random() * 0.15 })
    burst(c, out, { start: 0.01, duration: 0.14, volume: 0.45, type: 'highpass', from: 1800, to: 520, q: 0.6, offset: Math.random() * 0.3 })
    thump(c, out, { duration: 0.46, volume: 0.66, from: 92, to: 28, wave: 'sine' })
    return true
  },
  towerShot({ kind = 'bolt', gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    const jitter = 1 + (Math.random() - 0.5) * 0.12
    if (kind === 'spire') {
      burst(c, out, { duration: 0.22, volume: 0.9, type: 'lowpass', from: 1100 * jitter, to: 170, q: 0.8, offset: Math.random() * 0.2 })
      thump(c, out, { duration: 0.25, volume: 0.62, from: 120 * jitter, to: 38, wave: 'triangle' })
    } else if (kind === 'ember') {
      burst(c, out, { duration: 0.19, volume: 0.68, type: 'bandpass', from: 900 * jitter, to: 230, q: 0.9, offset: Math.random() * 0.25 })
      thump(c, out, { duration: 0.13, volume: 0.32, from: 185 * jitter, to: 68, wave: 'triangle' })
    } else if (kind === 'frost') {
      burst(c, out, { duration: 0.11, volume: 0.3, type: 'highpass', from: 2600 * jitter, to: 1450, q: 0.6, offset: Math.random() * 0.3 })
      thump(c, out, { duration: 0.18, volume: 0.16, from: 1280 * jitter, to: 940, wave: 'sine' })
      thump(c, out, { start: 0.02, duration: 0.15, volume: 0.1, from: 1860 * jitter, to: 1320, wave: 'sine' })
    } else {
      burst(c, out, { duration: 0.085, volume: 0.58, type: 'bandpass', from: 1550 * jitter, to: 620, q: 0.85, offset: Math.random() * 0.3 })
      thump(c, out, { duration: 0.075, volume: 0.2, from: 215 * jitter, to: 92, wave: 'triangle' })
    }
    return true
  },
  creepHit({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    const pitch = 0.9 + Math.random() * 0.24
    burst(c, out, { duration: 0.085, volume: 0.42, type: 'lowpass', from: 680 * pitch, to: 180, q: 0.8, offset: Math.random() * 0.3 })
    thump(c, out, { duration: 0.08, volume: 0.26, from: 96 * pitch, to: 46, wave: 'triangle' })
    return true
  },
  roundStart({ gain = 1 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, 0)
    // Four low drum hits: "tamm tamm tamm tamm".
    const hits = [
      [0.00, 0.17, 0.6, 118, 48],
      [0.24, 0.17, 0.58, 112, 45],
      [0.48, 0.18, 0.62, 118, 48],
      [0.72, 0.36, 0.78, 108, 36],
    ]
    for (const [start, duration, volume, from, to] of hits) {
      thump(c, out, { start, duration, volume, from, to, wave: 'sine' })
      thump(c, out, { start, duration: duration * 0.55, volume: volume * 0.45, from: from * 1.55, to: to * 1.35, wave: 'triangle' })
      burst(c, out, {
        start, duration: Math.min(0.1, duration), volume: volume * 0.28,
        type: 'lowpass', from: from * 7, to: to * 3.5, q: 0.8, offset: start * 0.17,
      })
    }
    return true
  },
}

// A round begins only when the same run moves from planning into play.
// Joining mid-wave, changing worlds or reconnecting does not replay the cue.
export function isRoundStart(previous, snapshot) {
  if (!previous || !snapshot) return false
  if (previous.phase !== 'plan' || snapshot.phase !== 'play') return false
  return previous.seed === snapshot.seed && previous.mode === snapshot.mode &&
    previous.area === snapshot.area && previous.depth === snapshot.depth &&
    previous.frontier === snapshot.frontier && previous.branch === snapshot.branch
}

function storeOf(g) {
  return g?.camp ?? g?.greatwood?.rifle ?? g?.light ?? null
}

function shotKey(shot) {
  return [shot.time ?? '', shot.player ?? '', shot.team ?? '', ...(shot.from ?? []), ...(shot.to ?? [])].join('|')
}

function towerShotKey(shot) {
  const target = Array.isArray(shot.target) ? shot.target.join(',') : ''
  const from = Array.isArray(shot.from) ? shot.from.join(',') : ''
  if (shot.tick != null) return `${shot.tick}|${shot.i}|${shot.effect}|${from}|${target}`
  return `legacy|${shot.i}|${shot.effect}|${from}|${target}`
}

function burstKey(burst) {
  return [burst.a, burst.b, burst.z, burst.team ?? 0]
    .map(value => typeof value === 'number' ? value.toFixed(3) : String(value ?? '')).join('|')
}

function listenerFor(g, seat) {
  const own = g?.hero ?? g?.party?.find?.(p => p.player === seat)
  return own && Number.isFinite(own.a) && Number.isFinite(own.b) ? { a: own.a, b: own.b } : null
}

function distanceGain(listener, a, b, own) {
  if (own) return 1
  if (!listener || !Number.isFinite(a) || !Number.isFinite(b)) return 0.55
  const distance = Math.hypot(a - listener.a, b - listener.b)
  return Math.max(0.12, Math.min(0.85, 0.85 / (1 + distance * 0.16)))
}

function panFor(listener, a, b) {
  if (!listener || !Number.isFinite(a) || !Number.isFinite(b)) return 0
  return Math.max(-0.8, Math.min(0.8, (a - listener.a) / 12))
}

// Watch serialized battle stores and play each new shot, grenade throw and
// grenade explosion once, for every team and seat. Injectable for unit tests.
export function createCombatSoundTracker(audio = combatAudio) {
  const seenShots = new Set()
  const seenGrenades = new Set()
  const seenBursts = new Set()
  const seenTowerShots = new Set()
  const unitHp = new Map()
  let lastTime = null
  let lastMode = ''
  let primed = false
  let towerMode = ''
  let towerTick = null
  let towerPrimed = false
  let lastKeepHp = null
  function resetRanger() {
    seenShots.clear()
    seenGrenades.clear()
    seenBursts.clear()
    lastTime = null
    lastMode = ''
    primed = false
  }
  function resetTower() {
    seenTowerShots.clear()
    unitHp.clear()
    towerMode = ''
    towerTick = null
    towerPrimed = false
    lastKeepHp = null
  }
  function reset() {
    resetRanger()
    resetTower()
  }
  function updateRanger(g, seat, listener) {
    const store = storeOf(g)
    if (!store) return
    const mode = g.camp ? 'camp' : g.greatwood?.rifle ? 'greatwood' : g.light ? `light:${g.area ?? ''}:${g.depth ?? ''}:${g.light.location ?? ''}` : ''
    const time = Number.isFinite(store.time) ? store.time : 0
    if ((lastTime != null && time < lastTime) || (lastMode && mode !== lastMode)) {
      seenShots.clear()
      seenGrenades.clear()
      seenBursts.clear()
      primed = false
    }
    lastMode = mode
    lastTime = time
    const shots = Array.isArray(store.shots) ? store.shots : []
    const grenades = Array.isArray(store.grenades) ? store.grenades : []
    const bursts = Array.isArray(store.grenadeBursts) ? store.grenadeBursts : []
    if (!primed) {
      primed = true
      for (const s of shots) seenShots.add(shotKey(s))
      for (const gr of grenades) seenGrenades.add('g' + (gr.id ?? `${gr.a}|${gr.b}`))
      for (const b of bursts) seenBursts.add(burstKey(b))
      return
    }
    const liveShots = new Set()
    for (const shot of shots) {
      const key = shotKey(shot)
      liveShots.add(key)
      if (seenShots.has(key)) continue
      seenShots.add(key)
      const from = shot.from ?? []
      const own = seat != null && shot.player === seat
      audio.shot?.({
        gain: distanceGain(listener, from[0], from[2], own),
        pan: panFor(listener, from[0], from[2]),
        local: own,
      })
    }
    for (const key of seenShots) if (!liveShots.has(key)) seenShots.delete(key)

    const liveGrenades = new Set()
    for (const grenade of grenades) {
      const key = 'g' + (grenade.id ?? `${grenade.a}|${grenade.b}`)
      liveGrenades.add(key)
      if (seenGrenades.has(key)) continue
      seenGrenades.add(key)
      const own = seat != null && grenade.player === seat
      audio.grenadeThrow?.({
        gain: distanceGain(listener, grenade.a, grenade.b, own),
        pan: panFor(listener, grenade.a, grenade.b),
      })
    }
    for (const key of seenGrenades) if (!liveGrenades.has(key)) seenGrenades.delete(key)

    const liveBursts = new Set()
    for (const blast of bursts) {
      const key = burstKey(blast)
      liveBursts.add(key)
      if (seenBursts.has(key)) continue
      seenBursts.add(key)
      const own = seat != null && blast.player === seat
      audio.grenadeBlast?.({
        gain: distanceGain(listener, blast.a, blast.b, own),
        pan: panFor(listener, blast.a, blast.b),
      })
    }
    for (const key of seenBursts) if (!liveBursts.has(key)) seenBursts.delete(key)
  }
  function updateTowerDefense(g, listener) {
    const shots = Array.isArray(g.shots) ? g.shots : []
    const units = Array.isArray(g.units) ? g.units : []
    const mode = `${g.camp ? 'camp' : g.greatwood?.rifle ? 'greatwood' : g.light ? 'light:' + (g.light.location ?? '') : 'defense'}:${g.seed ?? ''}:${g.mode ?? ''}:${g.area ?? ''}:${g.depth ?? ''}:${g.frontier ?? ''}:${g.world ?? ''}`
    const tick = Number.isFinite(g.tick) ? g.tick : null
    if ((towerMode && mode !== towerMode) || (towerTick != null && tick != null && tick < towerTick)) resetTower()
    towerMode = mode
    towerTick = tick
    const towerShots = shots.filter(s => s && s.i != null && Array.isArray(s.target) && typeof s.effect === 'string')
    const current = new Map()
    const hits = []
    for (const u of units) {
      if (!u || u.structure || !(u.hp >= 0)) continue
      const key = u.id != null ? 'id:' + u.id : `t:${u.type}:${u.i}:${u.to}:${u.p}`
      const point = position(u, g.width)
      current.set(key, { hp: u.hp, a: point[0], b: point[1] })
      if (!towerPrimed || g.phase !== 'play') continue
      const previous = unitHp.get(key)
      if (previous && u.hp < previous.hp - 1e-6) hits.push({ a: point[0], b: point[1] })
    }
    const keepHp = Number.isFinite(g.hp) ? g.hp : null
    const lostHeart = lastKeepHp != null && keepHp != null && keepHp < lastKeepHp
    if (towerPrimed && g.phase === 'play' && !lostHeart) {
      for (const [key, previous] of unitHp) {
        if (current.has(key)) continue
        if (previous.hp > 0) hits.push({ a: previous.a, b: previous.b, gone: true })
      }
    }
    if (!towerPrimed) {
      towerPrimed = true
      for (const shot of towerShots) seenTowerShots.add(towerShotKey(shot))
      for (const [key, entry] of current) unitHp.set(key, entry)
      lastKeepHp = keepHp
      return
    }
    const liveTower = new Set()
    let towerVoices = 0
    for (const shot of towerShots) {
      const key = towerShotKey(shot)
      liveTower.add(key)
      if (seenTowerShots.has(key)) continue
      seenTowerShots.add(key)
      if (towerVoices >= 4) continue
      const from = Array.isArray(shot.from) ? shot.from : shot.target
      audio.towerShot?.({
        kind: shot.effect,
        gain: distanceGain(listener, from?.[0], from?.[1], false),
        pan: panFor(listener, from?.[0], from?.[1]),
      })
      towerVoices++
    }
    for (const key of seenTowerShots) if (!liveTower.has(key)) seenTowerShots.delete(key)
    if (g.phase === 'play') {
      const voices = hits.slice(0, 3)
      for (const hit of voices) {
        audio.creepHit?.({
          gain: distanceGain(listener, hit.a, hit.b, false) * (hit.gone ? 0.85 : 1),
          pan: panFor(listener, hit.a, hit.b),
          gone: !!hit.gone,
        })
      }
    }
    unitHp.clear()
    for (const [key, entry] of current) unitHp.set(key, entry)
    lastKeepHp = keepHp
  }
  function update(g, seat) {
    if (!g) return
    const listener = listenerFor(g, seat)
    updateRanger(g, seat, listener)
    updateTowerDefense(g, listener)
  }
  return { update, reset }
}
