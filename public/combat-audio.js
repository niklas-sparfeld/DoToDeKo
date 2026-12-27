// Synthesized battlefield audio shared by every browser. Keeps one lazily
// created AudioContext and stays a safe no-op where Web Audio is unavailable.
import { isBuilderType } from './builders.js'
import { position } from './world.js'

let ctx = null
let master = null
let effectsBus = null
let alertsBus = null
let ambienceBus = null
let noise = null
let unavailable = false
let armed = false
let hidden = false
let activeNodes = new Set()
let ambience = null
const lastTowerAt = new Map()
let lastHitAt = -Infinity
const DEFAULT_MASTER = 0.55
const RAMP_SECONDS = 0.03
const levels = { muted: false, effects: 1, ambience: 1 }

function AudioContextCtor() {
  if (typeof globalThis === 'undefined') return null
  return globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, Number.isFinite(value) ? value : low))
}

function rampParam(param, value, seconds = RAMP_SECONDS) {
  if (!param) return
  const now = ctx?.currentTime ?? 0
  const next = Math.max(0, value)
  if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now)
  if (typeof param.setValueAtTime === 'function') param.setValueAtTime(param.value, now)
  if (seconds > 0 && typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(next, now + seconds)
  } else {
    param.value = next
  }
}

function applyLevels(ramp = false) {
  if (!ctx) return
  const seconds = ramp ? RAMP_SECONDS : 0
  rampParam(master?.gain, levels.muted ? 0 : DEFAULT_MASTER, seconds)
  rampParam(effectsBus?.gain, clamp(levels.effects, 0, 1), seconds)
  rampParam(alertsBus?.gain, clamp(levels.effects, 0, 1), seconds)
  rampParam(ambienceBus?.gain, clamp(levels.ambience, 0, 1), seconds)
}

function ensure() {
  if (ctx) return ctx
  if (unavailable) return null
  const Ctor = AudioContextCtor()
  if (!Ctor) return (unavailable = true, null)
  try {
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = DEFAULT_MASTER
    effectsBus = ctx.createGain()
    effectsBus.gain.value = 1
    alertsBus = ctx.createGain()
    alertsBus.gain.value = 1
    ambienceBus = ctx.createGain()
    ambienceBus.gain.value = 1
    effectsBus.connect(master)
    alertsBus.connect(master)
    ambienceBus.connect(master)
    const compressor = ctx.createDynamicsCompressor?.()
    if (compressor) {
      master.connect(compressor)
      compressor.connect(ctx.destination)
    } else master.connect(ctx.destination)
    applyLevels(false)
  } catch {
    unavailable = true
    ctx = null
    master = effectsBus = alertsBus = ambienceBus = null
    return null
  }
  return ctx
}

function busFor(name) {
  if (name === 'alerts') return alertsBus
  if (name === 'ambience') return ambienceBus
  return effectsBus
}

function running() {
  if (hidden) return null
  if (!armed) return null
  const c = ensure()
  if (!c) return null
  if (c.state === 'suspended') c.resume?.().catch?.(() => {})
  return c.state === 'running' || c.state === 'suspended' ? c : null
}

function trackNode(node) {
  if (!node) return node
  activeNodes.add(node)
  const done = () => activeNodes.delete(node)
  try { node.addEventListener?.('ended', done) } catch {}
  try { node.onended = done } catch {}
  return node
}

function stopActiveNodes() {
  for (const node of activeNodes) {
    try { node.stop?.(0) } catch {}
    try { node.disconnect?.() } catch {}
  }
  activeNodes = new Set()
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

function output(c, gain = 1, pan = 0, bus = 'effects') {
  const out = c.createGain()
  out.gain.value = Math.max(0, Math.min(1.5, gain)) * 0.8
  const dest = busFor(bus) ?? master
  let tail = out
  if (typeof c.createStereoPanner === 'function') {
    const panner = c.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan || 0))
    tail.connect(panner)
    tail = panner
  }
  // Give every effect a fuller low end and soften brittle highs.
  if (typeof c.createBiquadFilter === 'function') {
    const bass = c.createBiquadFilter()
    bass.type = 'lowshelf'
    bass.frequency.value = 155
    bass.gain.value = 7
    tail.connect(bass)
    const warmth = c.createBiquadFilter()
    warmth.type = 'peaking'
    warmth.frequency.value = 280
    warmth.Q.value = 0.7
    warmth.gain.value = 2.5
    bass.connect(warmth)
    const air = c.createBiquadFilter()
    air.type = 'highshelf'
    air.frequency.value = 4200
    air.gain.value = -2
    warmth.connect(air)
    tail = air
  }
  tail.connect(dest)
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
  trackNode(source)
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
  trackNode(osc)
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
  trackNode(osc)
  osc.start(t)
  osc.stop(t + duration + 0.06)
}

function stopAmbience(immediate = false) {
  if (!ambience) return
  const { source, lfo, gain } = ambience
  ambience = null
  const now = ctx?.currentTime ?? 0
  try {
    if (gain && !immediate) {
      gain.gain.cancelScheduledValues?.(now)
      gain.gain.setValueAtTime(gain.gain.value, now)
      gain.gain.linearRampToValueAtTime(0.0001, now + 0.18)
    }
  } catch {}
  for (const node of [source, lfo]) {
    if (!node) continue
    try { node.stop?.(immediate ? 0 : now + 0.2) } catch {}
  }
  if (immediate) { try { source?.disconnect?.() } catch {} }
}

function startAmbience(kind = 'wind') {
  const c = running()
  if (!c) return false
  stopAmbience()
  try {
    const source = c.createBufferSource()
    source.buffer = noiseBuffer(c)
    source.loop = true
    const filter = c.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = kind === 'camp' ? 520 : 390
    filter.Q.value = 0.45
    const gain = c.createGain()
    gain.gain.value = 0.0001
    source.connect(filter)
    filter.connect(gain)
    gain.connect(ambienceBus)
    const lfo = c.createOscillator()
    const lfoGain = c.createGain()
    lfo.frequency.value = 0.11
    lfoGain.gain.value = kind === 'camp' ? 180 : 120
    lfo.connect(lfoGain)
    lfoGain.connect(filter.frequency)
    const now = c.currentTime
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(kind === 'camp' ? 0.22 : 0.16, now + 0.45)
    source.start(now)
    lfo.start(now)
    ambience = { source, lfo, gain }
    return true
  } catch {
    return false
  }
}

const rangeClips = new Map()

export const combatAudio = {
  preloadRange() {
    for (const name of ['launch', 'detonation']) {
      if (rangeClips.has(name)) continue
      rangeClips.set(name, null)
      fetch('/audio/sfx/' + name + '.mp3')
        .then(response => response.ok ? response.arrayBuffer() : null)
        .then(data => data && combatAudio.decode(data))
        .then(buffer => rangeClips.set(name, buffer))
        .catch(() => {})
    }
  },
  rocketLaunch({ gain, pan }) {
    const c = running()
    if (!c) return
    const out = output(c, gain, pan)
    if (!combatAudio.playClip(rangeClips.get('launch'), { gain, pan }))
      thump(c, out, { duration: 0.22, volume: 0.54, from: 175, to: 48 })
    thump(c, out, { duration: 0.38, volume: 0.34, from: 82, to: 28, wave: 'sine' })
    burst(c, out, { start: 0.05, duration: 0.85, volume: 0.68, from: 3100, to: 180, q: 0.45 })
  },
  rangeBlast(detail) {
    const options = detail ?? {}
    if (combatAudio.playClip(rangeClips.get('detonation'), options)) {
      const c = running()
      if (c) {
        const out = output(c, options.gain ?? 1, options.pan ?? 0)
        thump(c, out, { duration: 0.62, volume: 0.44, from: 72, to: 22, wave: 'sine' })
        burst(c, out, { duration: 0.56, volume: 0.26, type: 'lowpass', from: 280, to: 38, q: 0.8 })
      }
      return
    }
    combatAudio.grenadeBlast(options)
  },
  arm() {
    const c = ensure()
    if (!c) return false
    armed = true
    if (!hidden && c.state === 'suspended') c.resume?.().catch?.(() => {})
    return true
  },
  levels() {
    return { ...levels }
  },
  setLevels(next = {}) {
    if (typeof next.muted === 'boolean') levels.muted = next.muted
    if (next.effects !== undefined) levels.effects = clamp(Number(next.effects), 0, 1)
    if (next.ambience !== undefined) levels.ambience = clamp(Number(next.ambience), 0, 1)
    applyLevels(!!ctx)
    return { ...levels }
  },
  setHidden(value) {
    hidden = !!value
    lastTowerAt.clear()
    lastHitAt = -Infinity
    if (hidden) {
      stopActiveNodes()
      stopAmbience(true)
      try { ctx?.suspend?.().catch?.(() => {}) } catch {}
    } else {
      applyLevels(true)
      if (armed && ctx?.state === 'suspended') ctx.resume?.().catch?.(() => {})
    }
    return !hidden
  },
  isHidden: () => hidden,
  stopVoices() {
    stopActiveNodes()
  },
  stopAmbience() {
    stopAmbience()
  },
  startAmbience(kind = 'wind') {
    return startAmbience(kind)
  },
  duckEffects(duration = 0.4, factor = 0.5) {
    const c = running()
    if (!c || !effectsBus) return false
    const now = c.currentTime
    const base = clamp(levels.effects, 0, 1)
    const quiet = base * factor
    try {
      const param = effectsBus.gain
      param.cancelScheduledValues(now)
      param.setValueAtTime(param.value, now)
      param.linearRampToValueAtTime(quiet, now + RAMP_SECONDS)
      param.setValueAtTime(quiet, now + duration)
      param.linearRampToValueAtTime(base, now + duration + RAMP_SECONDS)
      return true
    } catch {
      return false
    }
  },
  decode(data) {
    const c = ensure()
    if (!c || typeof c.decodeAudioData !== 'function') return Promise.resolve(null)
    return new Promise(resolve => {
      let settled = false
      const finish = value => {
        if (settled) return
        settled = true
        resolve(value)
      }
      try {
        if (c.decodeAudioData.length >= 2) {
          const result = c.decodeAudioData(data, buffer => finish(buffer), () => finish(null))
          if (result?.then) result.then(buffer => finish(buffer), () => finish(null))
        } else {
          const result = c.decodeAudioData(data)
          if (result?.then) result.then(buffer => finish(buffer), () => finish(null))
          else finish(result ?? null)
        }
      } catch {
        finish(null)
      }
    })
  },
  playClip(buffer, { gain = 1, pan = 0, bus = 'effects', start = 0, duration, rate = 1, offset = 0 } = {}) {
    const c = running()
    if (!c || !buffer) return false
    try {
      const source = c.createBufferSource()
      source.buffer = buffer
      if (source.playbackRate) source.playbackRate.value = rate
      const out = output(c, gain, pan, bus)
      source.connect(out)
      const t = c.currentTime + Math.max(0, start)
      trackNode(source)
      source.start(t, Math.max(0, offset))
      const end = duration != null ? duration : (buffer.duration ? buffer.duration - offset : null)
      if (end != null && Number.isFinite(end) && typeof source.stop === 'function') source.stop(t + Math.max(0.01, end))
      return true
    } catch {
      return false
    }
  },
  synthCue(name, { gain = 1, pan = 0, bus = 'effects', start = 0, loss = false, light = false } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain * (light ? 0.72 : 1), pan, bus)
    const at = Math.max(0, start)
    if (name === 'peg') {
      burst(c, out, { start: at, duration: 0.052, volume: 0.4, type: 'bandpass', from: 1320, to: 640, q: 1.15, offset: 0.12 })
      thump(c, out, { start: at, duration: 0.046, volume: 0.25, from: 245, to: 124, wave: 'triangle' })
    } else if (name === 'scrape') {
      burst(c, out, { start: at, duration: 0.18, volume: 0.34, type: 'lowpass', from: 520, to: 140, q: 0.9, offset: 0.08 })
      thump(c, out, { start: at, duration: 0.1, volume: 0.17, from: 116, to: 58, wave: 'triangle' })
    } else if (name === 'timber') {
      thump(c, out, { start: at, duration: 0.16, volume: 0.58, from: 150, to: 58, wave: 'triangle' })
      thump(c, out, { start: at + 0.008, duration: 0.19, volume: 0.34, from: 82, to: 36, wave: 'sine' })
      burst(c, out, { start: at, duration: 0.11, volume: 0.3, type: 'lowpass', from: 430, to: 160, q: 0.7, offset: 0.31 })
    } else if (name === 'catch') {
      burst(c, out, { start: at, duration: 0.042, volume: 0.28, type: 'highpass', from: 3200, to: 1900, q: 0.6, offset: 0.21 })
      note(c, out, { start: at, duration: 0.14, frequency: 1760, volume: 0.14, type: 'triangle' })
      note(c, out, { start: at + 0.008, duration: 0.095, frequency: 2780, volume: 0.07, type: 'triangle' })
    } else if (name === 'impact') {
      const heavy = loss ? 1.15 : 1
      thump(c, out, { start: at, duration: loss ? 0.86 : 0.66, volume: 0.78 * heavy, from: 100, to: 27, wave: 'sine' })
      thump(c, out, { start: at + 0.01, duration: loss ? 1.0 : 0.78, volume: 0.46 * heavy, from: 58, to: 21, wave: 'sine' })
      burst(c, out, { start: at, duration: 0.48, volume: 0.58 * heavy, type: 'lowpass', from: 700, to: 58, q: 0.75, offset: 0.19 })
      thump(c, out, { start: at + 0.075, duration: loss ? 0.68 : 0.55, volume: 0.34 * heavy, from: 160, to: 34, wave: 'triangle' })
    } else if (name === 'groan') {
      thump(c, out, { start: at, duration: 0.52, volume: 0.27, from: 102, to: 50, wave: 'sawtooth' })
      thump(c, out, { start: at + 0.015, duration: 0.46, volume: 0.22, from: 62, to: 32, wave: 'sine' })
      burst(c, out, { start: at, duration: 0.36, volume: 0.2, type: 'lowpass', from: 480, to: 130, q: 0.85, offset: 0.27 })
    } else if (name === 'scuff') {
      burst(c, out, { start: at, duration: 0.105, volume: 0.25, type: 'lowpass', from: 290, to: 115, q: 0.7, offset: 0.33 })
      thump(c, out, { start: at, duration: 0.06, volume: 0.13, from: 110, to: 72, wave: 'triangle' })
    } else if (name === 'sticks') {
      burst(c, out, { start: at, duration: 0.028, volume: 0.32, type: 'bandpass', from: 1950, to: 1050, q: 1.4, offset: 0.05 })
      burst(c, out, { start: at + 0.052, duration: 0.032, volume: 0.26, type: 'bandpass', from: 1700, to: 920, q: 1.3, offset: 0.17 })
    } else if (name === 'stop') {
      thump(c, out, { start: at, duration: 0.08, volume: 0.24, from: 145, to: 76, wave: 'sine' })
      burst(c, out, { start: at, duration: 0.06, volume: 0.18, type: 'lowpass', from: 340, to: 150, q: 0.7, offset: 0.22 })
    } else if (name === 'lift') {
      burst(c, out, { start: at, duration: 0.045, volume: 0.24, type: 'bandpass', from: 1120, to: 710, q: 1.1, offset: 0.29 })
      thump(c, out, { start: at, duration: 0.042, volume: 0.1, from: 285, to: 195, wave: 'triangle' })
    } else if (name === 'stamp') {
      burst(c, out, { start: at, duration: 0.07, volume: 0.36, type: 'bandpass', from: 980, to: 440, q: 1.05, offset: 0.14 })
      thump(c, out, { start: at, duration: 0.09, volume: 0.34, from: 132, to: 58, wave: 'triangle' })
      thump(c, out, { start: at + 0.006, duration: 0.12, volume: 0.24, from: 74, to: 36, wave: 'sine' })
    } else if (name === 'reloadStart') {
      burst(c, out, { start: at, duration: 0.075, volume: 0.22, type: 'highpass', from: 1900, to: 760, q: 0.8, offset: 0.23 })
      thump(c, out, { start: at, duration: 0.05, volume: 0.12, from: 210, to: 130, wave: 'triangle' })
    } else if (name === 'reloadReady') {
      burst(c, out, { start: at, duration: 0.045, volume: 0.2, type: 'bandpass', from: 1300, to: 2100, q: 1.1, offset: 0.16 })
      thump(c, out, { start: at, duration: 0.06, volume: 0.16, from: 260, to: 170, wave: 'triangle' })
    } else if (name === 'empty') {
      burst(c, out, { start: at, duration: 0.022, volume: 0.24, type: 'highpass', from: 2700, to: 1500, q: 0.8, offset: 0.09 })
      thump(c, out, { start: at, duration: 0.025, volume: 0.08, from: 330, to: 220, wave: 'triangle' })
    } else return false
    return true
  },
  bell({ delay = 0, pan = 0, pitch = 523, gain = 1 } = {}) {
    const c = running()
    if (!c) return false
    const at = c.currentTime + Math.max(0, delay)
    const dest = busFor('alerts') ?? master
    const channel = typeof c.createStereoPanner === 'function' ? c.createStereoPanner() : null
    if (channel) {
      channel.pan.value = Math.max(-1, Math.min(1, pan || 0))
      channel.connect(dest)
    }
    for (const ratio of [1, 2.01, 2.98]) {
      const tone = c.createOscillator(), env = c.createGain()
      tone.frequency.value = pitch * ratio
      env.gain.setValueAtTime((0.09 * gain) / ratio, at)
      env.gain.exponentialRampToValueAtTime(0.0001, at + 1.6)
      tone.connect(env).connect(channel ?? dest)
      trackNode(tone)
      tone.start(at)
      tone.stop(at + 1.65)
    }
    return true
  },
  shot({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    const jitter = (Math.random() - 0.5) * 0.12
    const offset = Math.random() * 0.3
    burst(c, out, { duration: 0.04, volume: 0.5, type: 'highpass', from: 2900 + jitter * 1800, to: 900, q: 0.7, offset })
    burst(c, out, { duration: 0.16, volume: 0.78, type: 'lowpass', from: 1250 + jitter * 700, to: 180, q: 0.65, offset: offset + 0.05 })
    burst(c, out, { start: 0.015, duration: 0.32, volume: 0.24, type: 'lowpass', from: 360, to: 55, q: 0.8, offset: offset + 0.1 })
    thump(c, out, { duration: 0.16, volume: 0.58, from: 132 + jitter * 55, to: 32, wave: 'sine' })
    thump(c, out, { start: 0.012, duration: 0.24, volume: 0.34, from: 68, to: 26, wave: 'triangle' })
    return true
  },
  grenadeThrow({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    burst(c, out, { duration: 0.28, volume: 0.34, type: 'lowpass', from: 920, to: 230, q: 0.9, offset: Math.random() * 0.2 })
    thump(c, out, { duration: 0.14, volume: 0.22, from: 180, to: 70, wave: 'sine' })
    return true
  },
  grenadeBlast({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, pan)
    const offset = Math.random() * 0.15
    burst(c, out, { duration: 0.82, volume: 0.92, type: 'lowpass', from: 1150, to: 55, q: 0.8, offset })
    burst(c, out, { start: 0.01, duration: 0.11, volume: 0.34, type: 'highpass', from: 1900, to: 520, q: 0.6, offset: Math.random() * 0.3 })
    burst(c, out, { start: 0.05, duration: 0.7, volume: 0.28, type: 'lowpass', from: 300, to: 40, q: 0.7, offset: offset + 0.2 })
    thump(c, out, { duration: 0.52, volume: 0.72, from: 88, to: 25, wave: 'sine' })
    thump(c, out, { start: 0.015, duration: 0.78, volume: 0.52, from: 58, to: 21, wave: 'sine' })
    thump(c, out, { start: 0.035, duration: 0.5, volume: 0.3, from: 155, to: 38, wave: 'triangle' })
    return true
  },
  towerShot({ kind = 'bolt', gain = 1, pan = 0, bounce = 0 } = {}) {
    const c = running()
    if (!c) return false
    const now = c.currentTime
    const key = kind === 'bounce' ? 'bounce-' + bounce : kind
    const gap = kind === 'thunder' ? 0.18 : kind === 'bounce' ? 0.02 : 0.09
    if (lastTowerAt.has(key) && now - lastTowerAt.get(key) < gap) return false
    lastTowerAt.set(key, now)
    const out = output(c, gain, pan)
    const jitter = 1 + (Math.random() - 0.5) * 0.12
    if (kind === 'bounce') {
      const pitch = (520 + 120 * bounce) * jitter
      burst(c, out, { duration: 0.06, volume: 0.3, type: 'highpass', from: pitch * 1.8, to: pitch, q: 0.7, offset: Math.random() * 0.2 })
      thump(c, out, { duration: 0.07, volume: 0.2, from: pitch, to: pitch * 0.72, wave: 'triangle' })
      thump(c, out, { duration: 0.09, volume: 0.14, from: 170, to: 82, wave: 'sine' })
    } else if (kind === 'thunder') {
      thump(c, out, { duration: 0.56, volume: 0.64, from: 132 * jitter, to: 44, wave: 'sine' })
      thump(c, out, { start: 0.015, duration: 0.72, volume: 0.52, from: 66 * jitter, to: 24, wave: 'sine' })
      thump(c, out, { duration: 0.22, volume: 0.26, from: 272 * jitter, to: 156, wave: 'triangle' })
      burst(c, out, { start: 0.01, duration: 0.085, volume: 0.28, type: 'highpass', from: 3000 * jitter, to: 800, q: 0.8, offset: Math.random() * 0.2 })
    } else if (kind === 'roots') {
      burst(c, out, { duration: 0.17, volume: 0.42, type: 'lowpass', from: 420 * jitter, to: 105, q: 0.9, offset: Math.random() * 0.2 })
      thump(c, out, { duration: 0.17, volume: 0.34, from: 112 * jitter, to: 46, wave: 'triangle' })
      thump(c, out, { start: 0.01, duration: 0.21, volume: 0.24, from: 68 * jitter, to: 28, wave: 'sine' })
    } else if (kind === 'spire') {
      burst(c, out, { duration: 0.28, volume: 0.88, type: 'lowpass', from: 960 * jitter, to: 120, q: 0.8, offset: Math.random() * 0.2 })
      thump(c, out, { duration: 0.34, volume: 0.64, from: 112 * jitter, to: 30, wave: 'sine' })
      thump(c, out, { start: 0.012, duration: 0.42, volume: 0.42, from: 62 * jitter, to: 24, wave: 'triangle' })
    } else if (kind === 'ember') {
      burst(c, out, { duration: 0.22, volume: 0.66, type: 'lowpass', from: 900 * jitter, to: 170, q: 0.85, offset: Math.random() * 0.25 })
      thump(c, out, { duration: 0.2, volume: 0.36, from: 172 * jitter, to: 54, wave: 'triangle' })
      thump(c, out, { start: 0.01, duration: 0.24, volume: 0.28, from: 78 * jitter, to: 32, wave: 'sine' })
    } else if (kind === 'frost') {
      burst(c, out, { duration: 0.11, volume: 0.3, type: 'highpass', from: 2600 * jitter, to: 1450, q: 0.6, offset: Math.random() * 0.3 })
      thump(c, out, { duration: 0.18, volume: 0.16, from: 1280 * jitter, to: 940, wave: 'sine' })
      thump(c, out, { start: 0.02, duration: 0.15, volume: 0.1, from: 1860 * jitter, to: 1320, wave: 'sine' })
    } else {
      burst(c, out, { duration: 0.13, volume: 0.58, type: 'lowpass', from: 1180 * jitter, to: 320, q: 0.8, offset: Math.random() * 0.3 })
      thump(c, out, { duration: 0.14, volume: 0.42, from: 142 * jitter, to: 46, wave: 'sine' })
      thump(c, out, { start: 0.008, duration: 0.17, volume: 0.28, from: 76 * jitter, to: 32, wave: 'triangle' })
    }
    return true
  },
  creepHit({ gain = 1, pan = 0 } = {}) {
    const c = running()
    if (!c) return false
    const now = c.currentTime
    if (now - lastHitAt < 0.15) return false
    lastHitAt = now
    const out = output(c, gain, pan)
    const pitch = 0.9 + Math.random() * 0.24
    burst(c, out, { duration: 0.11, volume: 0.46, type: 'lowpass', from: 540 * pitch, to: 130, q: 0.8, offset: Math.random() * 0.3 })
    thump(c, out, { duration: 0.12, volume: 0.38, from: 84 * pitch, to: 32, wave: 'sine' })
    thump(c, out, { start: 0.006, duration: 0.1, volume: 0.2, from: 128 * pitch, to: 48, wave: 'triangle' })
    return true
  },
  roundStart({ gain = 1 } = {}) {
    const c = running()
    if (!c) return false
    const out = output(c, gain, 0, 'alerts')
    // Four low drum hits: "tamm tamm tamm tamm".
    const hits = [
      [0.00, 0.17, 0.6, 118, 48],
      [0.24, 0.17, 0.58, 112, 45],
      [0.48, 0.18, 0.62, 118, 48],
      [0.72, 0.36, 0.78, 108, 36],
    ]
    for (const [start, duration, volume, from, to] of hits) {
      thump(c, out, { start, duration, volume, from, to, wave: 'sine' })
      thump(c, out, { start: start + 0.006, duration: duration * 1.9, volume: volume * 0.48, from: from * 0.55, to: Math.max(24, to * 0.62), wave: 'sine' })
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
  return g?.range ?? g?.camp ?? g?.greatwood?.rifle ?? g?.light ?? null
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
  if (burst.id != null) return burst.kind + ':' + burst.id
  return [burst.a, burst.b, burst.z, burst.team ?? 0]
    .map(value => typeof value === 'number' ? value.toFixed(3) : String(value ?? '')).join('|')
}

export function listenerFor(g, seat, view) {
  const own = g?.hero ?? g?.party?.find?.(p => p.player === seat)
  if (view && isBuilderType(own?.type)) {
    const [a, b] = view.ground(view.a, view.b)
    return { a, b, view }
  }
  if (!Number.isFinite(own?.a) || !Number.isFinite(own?.b)) return null
  return { a: own.a, b: own.b, view: own.type === 'ranger' ? null : view }
}

function distanceGain(listener, a, b, own) {
  if (own) return 1
  if (!listener || !Number.isFinite(a) || !Number.isFinite(b)) return 0.55
  const distance = Math.hypot(a - listener.a, b - listener.b)
  return Math.max(0.12, Math.min(0.85, 0.85 / (1 + distance * 0.16)))
}

export function panFor(listener, a, b) {
  if (!listener || !Number.isFinite(a) || !Number.isFinite(b)) return 0
  const { view } = listener
  const right = view
    ? ((a - listener.a) * view.dz - (b - listener.b) * view.dx) / Math.SQRT2
    : a - listener.a
  return Math.max(-0.8, Math.min(0.8, right / 12))
}

// Watch serialized battle stores and play each new shot, grenade throw and
// grenade explosion once, for every team and seat. Injectable for unit tests.
export function createCombatSoundTracker(audio = combatAudio, view) {
  const seenShots = new Set()
  const seenGrenades = new Set()
  const seenBursts = new Set()
  let seenRockets = new Set()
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
    const mode = g.range ? 'range:' + g.range.generation : g.camp ? 'camp' : g.greatwood?.rifle ? 'greatwood' : g.light ? `light:${g.area ?? ''}:${g.depth ?? ''}:${g.light.location ?? ''}` : ''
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
    const bursts = store.grenadeBursts ?? []
    // A close impact can skip the in-flight snapshot entirely. Carry the
    // launch identity through the burst to cover that case without echoes.
    if (g.range) {
      if (!primed) audio.preloadRange?.()
      const live = new Set()
      for (const rocket of [...store.rockets, ...store.rocketBursts]) {
        if (rocket.id == null || live.has(rocket.id)) continue
        live.add(rocket.id)
        if (!primed || seenRockets.has(rocket.id)) continue
        audio.rocketLaunch?.({
          gain: distanceGain(listener, rocket.a, rocket.b, rocket.player === seat),
          pan: panFor(listener, rocket.a, rocket.b),
        })
      }
      seenRockets = live
    }
    const impacts = g.range ? [...bursts, ...store.rocketBursts] : bursts
    if (!primed) {
      primed = true
      for (const s of shots) seenShots.add(shotKey(s))
      for (const gr of grenades) seenGrenades.add('g' + (gr.id ?? `${gr.a}|${gr.b}`))
      for (const b of impacts) seenBursts.add(burstKey(b))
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
    for (const blast of impacts) {
      const key = burstKey(blast)
      liveBursts.add(key)
      if (seenBursts.has(key)) continue
      seenBursts.add(key)
      const own = seat != null && blast.player === seat
      const detail = {
        gain: distanceGain(listener, blast.a, blast.b, own),
        pan: panFor(listener, blast.a, blast.b),
      }
      if (g.range) audio.rangeBlast?.(detail)
      else audio.grenadeBlast?.(detail)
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
    const keepHp = Number.isFinite(g.hp) ? g.hp : null
    const lostHeart = lastKeepHp != null && keepHp != null && keepHp < lastKeepHp
    for (const u of units) {
      if (!u || u.structure || !(u.hp >= 0)) continue
      const key = u.id != null ? 'id:' + u.id : `t:${u.type}:${u.i}:${u.to}:${u.p}`
      const point = position(u, g.width)
      current.set(key, { hp: u.hp, a: point[0], b: point[1] })
      if (!towerPrimed || g.phase !== 'play' || lostHeart) continue
      const previous = unitHp.get(key)
      if (previous && u.hp < previous.hp - 1e-6) hits.push({ a: point[0], b: point[1] })
    }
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
        bounce: shot.bounce ?? 0,
        gain: distanceGain(listener, from?.[0], from?.[1], false),
        pan: panFor(listener, from?.[0], from?.[1]),
      })
      towerVoices++
    }
    for (const key of seenTowerShots) if (!liveTower.has(key)) seenTowerShots.delete(key)
    if (g.phase === 'play' && !lostHeart) {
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
    const listener = listenerFor(g, seat, view)
    updateRanger(g, seat, listener)
    updateTowerDefense(g, listener)
  }
  return { update, reset }
}
