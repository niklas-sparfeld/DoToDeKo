// Synthesized battlefield audio shared by every browser. Keeps one lazily
// created AudioContext and stays a safe no-op where Web Audio is unavailable.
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
}

function storeOf(g) {
  return g?.camp ?? g?.greatwood?.rifle ?? g?.light ?? null
}

function shotKey(shot) {
  return [shot.time ?? '', shot.player ?? '', shot.team ?? '', ...(shot.from ?? []), ...(shot.to ?? [])].join('|')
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
  let lastTime = null
  let lastMode = ''
  let primed = false
  function reset() {
    seenShots.clear()
    seenGrenades.clear()
    seenBursts.clear()
    lastTime = null
    lastMode = ''
    primed = false
  }
  function update(g, seat) {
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
    const listener = listenerFor(g, seat)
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
  return { update, reset }
}
