// Gameplay sound cues, controllable mix and state/action tracking.
// Pure data and logic are separated from the shared AudioContext in
// combat-audio.js so desktop browsers, hidden tabs and tests can stay safe.
import { combatAudio, listenerFor, panFor } from './combat-audio.js'
import { x, y } from './world.js'
import { RIFLE } from './rifle.js'

export const AUDIO_STORAGE = Object.freeze({
  muted: 'bramblewatch.audio.muted.v1',
  effects: 'bramblewatch.audio.effects.v1',
  ambience: 'bramblewatch.audio.ambience.v1',
})

export const DEFAULT_AUDIO_SETTINGS = Object.freeze({ muted: false, effects: 1, ambience: 1 })

export const SOUND_LIMITS = Object.freeze({
  voices: 12,
  reservedWarnings: 2,
  reservedLocal: 2,
  finishCooldown: 0.35,
  leakCooldown: 0.5,
  towerCooldown: 0.09,
  hitCooldown: 0.15,
})

const clamp = (value, low, high) => Math.max(low, Math.min(high, Number.isFinite(value) ? value : low))

export function readAudioSettings(storage = safeStorage()) {
  const read = key => {
    try { return storage?.getItem(key) } catch { return null }
  }
  const muted = read(AUDIO_STORAGE.muted)
  const numberOr = (raw, fallback) => {
    if (raw == null || raw === '') return fallback
    const value = Number(raw)
    return Number.isFinite(value) ? value : fallback
  }
  return {
    muted: muted === '1' || muted === 'true',
    effects: clamp(numberOr(read(AUDIO_STORAGE.effects), DEFAULT_AUDIO_SETTINGS.effects), 0, 1),
    ambience: clamp(numberOr(read(AUDIO_STORAGE.ambience), DEFAULT_AUDIO_SETTINGS.ambience), 0, 1),
  }
}

export function writeAudioSettings(storage = safeStorage(), settings = {}) {
  const write = (key, value) => {
    try { if (storage) storage.setItem(key, value) } catch {}
  }
  if (typeof settings.muted === 'boolean') write(AUDIO_STORAGE.muted, settings.muted ? '1' : '0')
  if (settings.effects != null) write(AUDIO_STORAGE.effects, String(clamp(Number(settings.effects), 0, 1)))
  if (settings.ambience != null) write(AUDIO_STORAGE.ambience, String(clamp(Number(settings.ambience), 0, 1)))
}

function safeStorage() {
  try { return globalThis.localStorage ?? null } catch { return null }
}

// Initial eight edited takes: two pegs, two timber knocks, two metal catches,
// one scrape and one heavy impact. Longer gestures are built from them or
// from the existing synthesis fallback.
export const CUE_TABLE = Object.freeze({
  peg: {
    files: ['peg-a.mp3', 'peg-b.mp3'], bus: 'effects', gain: 0.72,
    priority: 2, role: 'local', cooldown: 0.04, duration: 0.14,
    parts: [{ files: ['peg-a.mp3', 'peg-b.mp3'], offset: 0, gain: 1, fallback: 'peg' }],
  },
  queued: {
    files: ['peg-a.mp3', 'peg-b.mp3'], bus: 'effects', gain: 0.5,
    priority: 1, role: 'local', cooldown: 0.08, duration: 0.27,
    parts: [
      { files: ['peg-a.mp3', 'peg-b.mp3'], offset: 0, gain: 0.92, fallback: 'peg', light: true },
      { files: ['peg-b.mp3', 'peg-a.mp3'], offset: 0.075, gain: 0.7, fallback: 'peg', light: true },
    ],
  },
  reject: {
    files: ['scrape-a.mp3'], bus: 'effects', gain: 0.65,
    priority: 3, role: 'local', cooldown: 0.12, duration: 0.24,
    parts: [{ files: ['scrape-a.mp3'], offset: 0, gain: 1, fallback: 'scrape' }],
  },
  finish: {
    files: ['timber-a.mp3', 'timber-b.mp3', 'catch-a.mp3', 'catch-b.mp3'],
    bus: 'effects', gain: 0.78, priority: 2, role: 'general',
    cooldown: SOUND_LIMITS.finishCooldown, duration: 0.33,
    parts: [
      { files: ['timber-a.mp3', 'timber-b.mp3'], offset: 0, gain: 1, fallback: 'timber' },
      { files: ['catch-a.mp3', 'catch-b.mp3'], offset: 0.085, gain: 0.86, fallback: 'catch' },
    ],
  },
  upgrade: {
    role: 'local', cooldown: 0.12, duration: 0.3,
    parts: [
      { files: ['catch-a.mp3'], gain: 0.5, fallback: 'catch' },
      { files: ['catch-b.mp3'], offset: 0.09, gain: 0.7, fallback: 'catch' },
    ],
  },
  sale: {
    role: 'local', cooldown: 0.12, duration: 0.36,
    parts: [
      { files: ['timber-b.mp3'], gain: 0.5, fallback: 'timber' },
      { offset: 0.15, gain: 0.8, fallback: 'lift' },
    ],
  },
  allyFinish: {
    files: ['timber-a.mp3', 'timber-b.mp3'], bus: 'effects', gain: 0.38,
    priority: 1, role: 'general', cooldown: SOUND_LIMITS.finishCooldown, duration: 0.25,
    parts: [{ files: ['timber-a.mp3', 'timber-b.mp3'], offset: 0, gain: 1, fallback: 'timber' }],
  },
  leak: {
    files: ['impact-a.mp3'], bus: 'alerts', gain: 0.95,
    priority: 5, role: 'warning', cooldown: SOUND_LIMITS.leakCooldown, duration: 0.9, duck: true,
    parts: [{ files: ['impact-a.mp3'], offset: 0, gain: 1, fallback: 'impact' }],
  },
  defeat: {
    files: ['impact-a.mp3'], bus: 'alerts', gain: 1.05,
    priority: 6, role: 'warning', cooldown: SOUND_LIMITS.leakCooldown, duration: 0.96, duck: true,
    parts: [{ files: ['impact-a.mp3'], offset: 0, gain: 1, fallback: 'impact', loss: true }],
  },
  critical: {
    files: ['timber-a.mp3', 'timber-b.mp3'], bus: 'alerts', gain: 0.55,
    priority: 4, role: 'warning', cooldown: 1, duration: 0.55, duck: true,
    parts: [{ files: ['timber-a.mp3', 'timber-b.mp3'], offset: 0, gain: 1, fallback: 'groan' }],
  },
  stamp: {
    files: ['peg-a.mp3', 'peg-b.mp3'], bus: 'effects', gain: 0.62,
    priority: 2, role: 'local', cooldown: 0.08, duration: 0.16,
    parts: [{ files: ['peg-a.mp3', 'peg-b.mp3'], offset: 0, gain: 1, fallback: 'stamp' }],
  },
  lift: {
    files: ['peg-a.mp3', 'peg-b.mp3'], bus: 'effects', gain: 0.46,
    priority: 1, role: 'local', cooldown: 0.05, duration: 0.12,
    parts: [{ files: ['peg-a.mp3', 'peg-b.mp3'], offset: 0, gain: 0.9, fallback: 'lift', light: true }],
  },
  scuff: {
    files: [], bus: 'effects', gain: 0.58, priority: 1, role: 'local', cooldown: 0.05, duration: 0.14,
    parts: [{ offset: 0, gain: 1, fallback: 'scuff' }],
  },
  sticks: {
    files: [], bus: 'effects', gain: 0.62, priority: 1, role: 'local', cooldown: 0.06, duration: 0.14,
    parts: [{ offset: 0, gain: 1, fallback: 'sticks' }],
  },
  stop: {
    files: [], bus: 'effects', gain: 0.55, priority: 1, role: 'local', cooldown: 0.05, duration: 0.12,
    parts: [{ offset: 0, gain: 1, fallback: 'stop' }],
  },
  reloadStart: {
    files: [], bus: 'effects', gain: 0.56, priority: 2, role: 'local', cooldown: 0.05, duration: 0.12,
    parts: [{ offset: 0, gain: 1, fallback: 'reloadStart' }],
  },
  reloadReady: {
    files: [], bus: 'effects', gain: 0.52, priority: 2, role: 'local', cooldown: 0.05, duration: 0.12,
    parts: [{ offset: 0, gain: 1, fallback: 'reloadReady' }],
  },
  empty: {
    files: [], bus: 'effects', gain: 0.45, priority: 2, role: 'local', cooldown: 0.18, duration: 0.08,
    parts: [{ offset: 0, gain: 1, fallback: 'empty' }],
  },
})

export const SOUND_SETS = Object.freeze({
  initial: ['peg', 'queued', 'reject', 'finish', 'allyFinish', 'leak', 'defeat', 'critical'],
  builder: ['peg', 'queued', 'reject', 'finish', 'allyFinish', 'leak'],
  hero: ['peg', 'queued', 'reject', 'finish', 'allyFinish', 'leak', 'defeat', 'critical', 'scuff', 'sticks', 'stop', 'lift'],
  rifleman: ['reject', 'leak', 'defeat', 'critical', 'reloadStart', 'reloadReady', 'empty'],
})

function clipPath(file) {
  return '/audio/sfx/' + file
}

function partsOf(def) {
  if (Array.isArray(def.parts)) return def.parts
  return [{
    files: def.files ?? [],
    offset: 0,
    gain: 1,
    fallback: def.fallback,
  }]
}

export function createSoundEngine(options = {}) {
  const audio = options.audio ?? combatAudio
  const storage = options.storage !== undefined ? options.storage : safeStorage()
  const fetchImpl = options.fetch !== undefined
    ? options.fetch
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
  const clock = typeof options.clock === 'function'
    ? options.clock
    : () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000
  const baseUrl = options.baseUrl ?? (typeof location !== 'undefined' ? location.href : undefined)
  const doc = options.document !== undefined
    ? options.document
    : (typeof document !== 'undefined' ? document : null)
  const cueTable = options.cues ?? CUE_TABLE

  let settings = options.settings ? { ...DEFAULT_AUDIO_SETTINGS, ...options.settings } : readAudioSettings(storage)
  settings = {
    muted: !!settings.muted,
    effects: clamp(settings.effects, 0, 1),
    ambience: clamp(settings.ambience, 0, 1),
  }
  let armed = false
  let hidden = false
  let storyYielding = false
  let ambientKind = null
  let ambienceStarted = false
  let preloaded = false
  const queuedCues = new Set()
  const buffers = new Map()
  const failed = new Set()
  const loading = new Map()
  const lastPlayed = new Map()
  const takeCounters = new Map()
  let activeVoices = []
  const stats = { plays: 0, suppressed: 0, peakVoices: 0, failedFiles: 0 }
  let disposed = false

  audio.setLevels?.(settings)

  function now() {
    const value = Number(clock())
    return Number.isFinite(value) ? value : 0
  }

  function applyAudioSettings() {
    audio.setLevels?.(settings)
  }

  function persist() {
    writeAudioSettings(storage, settings)
  }

  function pruneVoices(t = now()) {
    activeVoices = activeVoices.filter(voice => voice.until > t)
  }

  function counts() {
    pruneVoices()
    let warnings = 0, local = 0
    for (const voice of activeVoices) {
      if (voice.role === 'warning') warnings++
      else if (voice.role === 'local') local++
    }
    return { total: activeVoices.length, warnings, local }
  }

  function canTakeVoice(def) {
    const current = counts()
    if (current.total >= SOUND_LIMITS.voices) return false
    if (def.role === 'warning') return current.warnings < SOUND_LIMITS.reservedWarnings
    if (def.role === 'local') return current.local < SOUND_LIMITS.reservedLocal
    return current.total < SOUND_LIMITS.voices - SOUND_LIMITS.reservedWarnings - SOUND_LIMITS.reservedLocal
  }

  function sameOrigin(url) {
    if (!baseUrl) return true
    try {
      const base = new URL(baseUrl)
      const target = new URL(url, base)
      return target.origin === base.origin
    } catch {
      return false
    }
  }

  function resolveUrl(path) {
    if (baseUrl) return new URL(path, baseUrl).href
    return path
  }

  function decode(data) {
    if (typeof audio.decode === 'function') return audio.decode(data)
    return Promise.resolve(null)
  }

  function loadFile(file) {
    const path = clipPath(file)
    if (buffers.has(path)) return Promise.resolve(buffers.get(path))
    if (failed.has(path)) return Promise.resolve(null)
    if (loading.has(path)) return loading.get(path)
    const promise = (async () => {
      try {
        if (!fetchImpl) throw new Error('fetch unavailable')
        if (!sameOrigin(path)) throw new Error('cross-origin clip')
        const response = await fetchImpl(resolveUrl(path), { credentials: 'same-origin' })
        if (!response?.ok) throw new Error('clip request failed')
        const data = await response.arrayBuffer()
        const decoded = await decode(data)
        if (!decoded) throw new Error('clip decode failed')
        if (disposed) return null
        buffers.set(path, decoded)
        return decoded
      } catch {
        if (!disposed) {
          failed.add(path)
          stats.failedFiles = failed.size
        }
        return null
      } finally {
        loading.delete(path)
      }
    })()
    loading.set(path, promise)
    return promise
  }

  function cueFiles(name) {
    const def = cueTable[name]
    if (!def) return []
    const files = new Set()
    for (const part of partsOf(def)) for (const file of part.files ?? []) files.add(file)
    return [...files]
  }

  function preload(cues = SOUND_SETS.initial) {
    if (disposed) return Promise.resolve([])
    const files = new Set()
    for (const name of cues) for (const file of cueFiles(name)) files.add(file)
    return Promise.all([...files].map(loadFile))
  }

  function loadForRole(role) {
    const cues = role === 'hero' ? SOUND_SETS.hero
      : role === 'ranger' || role === 'rifleman' ? SOUND_SETS.rifleman
        : role === 'builder' ? SOUND_SETS.builder : SOUND_SETS.initial
    for (const name of cues) queuedCues.add(name)
    if (!armed) return Promise.resolve([])
    return preload(cues)
  }

  function loadForArea(area) {
    // The first pass uses one compact wind bed and the shared cue set; areas
    // can add their own clip ids here without touching game state.
    const cues = SOUND_SETS.initial
    for (const name of cues) queuedCues.add(name)
    if (!armed) return Promise.resolve([])
    return preload(cues)
  }

  function arm() {
    const ok = audio.arm?.() ?? false
    if (ok) {
      armed = true
      if (!preloaded && fetchImpl) {
        preloaded = true
        const cues = [...new Set([...SOUND_SETS.initial, ...queuedCues])]
        void Promise.resolve().then(() => preload(cues)).catch(() => {})
      }
      if (!ambienceStarted && ambientKind && !hidden && !storyYielding && !settings.muted) {
        ambienceStarted = !!audio.startAmbience?.(ambientKind)
      }
    }
    return !!ok
  }

  function takeFile(name, partIndex, files) {
    if (!files.length) return null
    const key = name + ':' + partIndex
    const count = takeCounters.get(key) ?? 0
    takeCounters.set(key, count + 1)
    return files[count % files.length]
  }

  function playPart(def, part, name, partIndex, { gain, pan, start, cueGain }) {
    const files = part.files ?? []
    const file = takeFile(name, partIndex, files)
    const path = file ? clipPath(file) : null
    const partGain = (part.gain ?? 1) * cueGain
    const bus = part.bus ?? def.bus ?? 'effects'
    const at = start + (part.offset ?? 0)
    const common = {
      gain: partGain * gain,
      pan,
      bus,
      start: at,
      loss: !!part.loss,
      light: !!part.light,
    }
    if (file) {
      if (!buffers.has(path) && !failed.has(path) && !loading.has(path) && armed) {
        void loadFile(file)
      }
      if (buffers.has(path) && typeof audio.playClip === 'function') {
        const ok = audio.playClip(buffers.get(path), {
          gain: common.gain,
          pan: common.pan,
          bus: common.bus,
          start: common.start,
        })
        if (ok !== false) return true
      }
    }
    if (part.fallback && typeof audio.synthCue === 'function') {
      const ok = audio.synthCue(part.fallback, common)
      if (ok !== false) return true
    }
    return false
  }

  function play(name, detail = {}) {
    if (disposed) return false
    const def = cueTable[name]
    if (!def) return false
    if (hidden || storyYielding || settings.muted || !armed) {
      stats.suppressed++
      return false
    }
    const t = now()
    const cooldown = def.cooldown ?? 0
    if (cooldown > 0 && lastPlayed.has(name) && t - lastPlayed.get(name) < cooldown) {
      stats.suppressed++
      return false
    }
    if (name === 'defeat') {
      // A leak and its critical warning may already occupy both alert slots.
      audio.stopVoices?.()
      activeVoices = []
    }
    if (!canTakeVoice(def)) {
      stats.suppressed++
      return false
    }
    const gain = Number.isFinite(detail.gain) ? detail.gain : 1
    const pan = Number.isFinite(detail.pan) ? detail.pan : 0
    const start = Number.isFinite(detail.start) ? detail.start : 0
    const parts = partsOf(def)
    let played = false
    for (let index = 0; index < parts.length; index++) {
      if (playPart(def, parts[index], name, index, { gain, pan, start, cueGain: def.gain ?? 1 })) {
        played = true
      }
    }
    if (!played) {
      stats.suppressed++
      return false
    }
    lastPlayed.set(name, t)
    const duration = Number.isFinite(def.duration) ? def.duration : 0.15
    activeVoices.push({ name, role: def.role ?? 'general', until: t + duration })
    stats.plays++
    stats.peakVoices = Math.max(stats.peakVoices, activeVoices.length)
    if (def.duck || def.role === 'warning') audio.duckEffects?.(0.4, 0.5)
    return true
  }

  function updateSettings(patch = {}) {
    const beforeMuted = settings.muted
    const next = {
      muted: typeof patch.muted === 'boolean' ? patch.muted : settings.muted,
      effects: patch.effects !== undefined ? clamp(Number(patch.effects), 0, 1) : settings.effects,
      ambience: patch.ambience !== undefined ? clamp(Number(patch.ambience), 0, 1) : settings.ambience,
    }
    settings = next
    applyAudioSettings()
    persist()
    if (settings.muted !== beforeMuted) {
      if (settings.muted) {
        ambienceStarted = false
        audio.stopAmbience?.()
      } else if (ambientKind && !hidden && !storyYielding) {
        ambienceStarted = !!audio.startAmbience?.(ambientKind)
      }
    }
    return { ...settings }
  }

  function setMuted(value) {
    return updateSettings({ muted: !!value })
  }

  function setEffectsLevel(value) {
    return updateSettings({ effects: Number(value) })
  }

  function setAmbienceLevel(value) {
    return updateSettings({ ambience: Number(value) })
  }

  function setHidden(value) {
    const next = !!value
    if (hidden === next) return
    hidden = next
    syncPlayback()
  }

  function syncPlayback() {
    activeVoices = []
    lastPlayed.clear()
    ambienceStarted = false
    // Combat synthesis and Last Light use this same gameplay context.
    audio.setHidden?.(hidden || storyYielding)
    if (hidden || storyYielding) audio.stopAmbience?.()
    else if (armed && ambientKind && !settings.muted) setAmbience(ambientKind)
  }

  function setAmbience(kind) {
    const next = kind || null
    if (next === ambientKind) {
      if (next && !ambienceStarted && !hidden && !storyYielding && !settings.muted) {
        ambienceStarted = !!audio.startAmbience?.(next)
      }
      return ambienceStarted
    }
    ambientKind = next
    if (!ambientKind || hidden || storyYielding || settings.muted) {
      ambienceStarted = false
      audio.stopAmbience?.()
      return false
    }
    ambienceStarted = !!audio.startAmbience?.(ambientKind)
    return ambienceStarted
  }

  function yieldToStory(active) {
    const next = !!active
    if (storyYielding === next) return
    storyYielding = next
    syncPlayback()
  }

  function resetPlayback({ ambience = true } = {}) {
    activeVoices = []
    lastPlayed.clear()
    takeCounters.clear()
    audio.stopVoices?.()
    ambienceStarted = false
    if (ambience) {
      audio.stopAmbience?.()
      if (ambientKind && !hidden && !storyYielding && !settings.muted) {
        ambienceStarted = !!audio.startAmbience?.(ambientKind)
      }
    }
  }

  if (doc?.addEventListener && options.autoVisibility !== false) {
    setHidden(!!doc.hidden)
    doc.addEventListener('visibilitychange', () => setHidden(!!doc.hidden))
  }

  function dispose() {
    disposed = true
    buffers.clear()
    failed.clear()
    loading.clear()
    activeVoices = []
    audio.stopAmbience?.()
  }

  return {
    arm,
    play,
    preload,
    loadForRole,
    loadForArea,
    setHidden,
    setAmbience,
    stopAmbience() { return setAmbience(null) },
    yieldToStory,
    resetPlayback,
    settings: () => ({ ...settings }),
    isMuted: () => settings.muted,
    setMuted,
    setEffectsLevel,
    setAmbienceLevel,
    updateSettings,
    debugStats() {
      return { ...stats, loaded: buffers.size, failed: failed.size, active: activeVoices.length }
    },
    ready: () => ({ armed, hidden, buffers: buffers.size, failed: failed.size }),
    dispose,
  }
}

export function createSoundEffectTracker(options = {}) {
  const sink = options.sink ?? options.audio ?? null
  const clock = typeof options.clock === 'function' ? options.clock : () => 0
  let primed = false
  let boundary = ''
  let seat = null
  let lastTick = null
  let lastSnapshot = null
  let towers = new Map()
  let keepHp = null
  let critical = false
  let reloadActive = false
  let previousAmmo = null
  let dryHeld = false
  let lastPhase = ''

  function emit(cue, detail = {}) {
    if (!sink) return false
    if (typeof sink.play === 'function') return sink.play(cue, detail) !== false
    if (typeof sink[cue] === 'function') return sink[cue](detail) !== false
    return false
  }

  function boundaryKey(g, currentSeat) {
    const own = g?.party?.find?.(p => p.player === currentSeat) ??
      (g?.hero?.player === currentSeat ? g.hero : null)
    return [
      currentSeat ?? '', g?.seed ?? '', g?.mode ?? '', g?.area ?? '', g?.depth ?? '',
      g?.frontier ?? '', g?.branch ?? '', g?.world ?? '', g?.epoch ?? '',
      own?.player ?? '', own?.type ?? '', g?.hero?.type ?? '',
      g?.camp ? 'camp' : g?.greatwood ? 'greatwood' : g?.light ? 'light' : 'battle',
    ].join('|')
  }

  function towerKey(t) {
    if (t.id != null) return 'id:' + t.id
    return `i:${t.i}:${t.owner}:${t.type}`
  }

  function towerSnapshot(g) {
    const next = new Map()
    for (const t of g?.towers ?? []) {
      if (!t || t.fixed) continue
      next.set(towerKey(t), {
        id: t.id, i: t.i, type: t.type, owner: t.owner,
        building: Number(t.building) > 0,
      })
    }
    return next
  }

  function heroFor(g, currentSeat) {
    const own = g?.party?.find?.(p => p.player === currentSeat)
    const candidate = own ?? (g?.hero?.type ? g.hero : null)
    if (!candidate) return null
    if (g?.hero && g.hero.type && g.hero.player === currentSeat) return g.hero
    return candidate
  }

  function prime(g, currentSeat) {
    primed = true
    boundary = boundaryKey(g, currentSeat)
    seat = currentSeat
    lastTick = Number.isFinite(g?.tick) ? g.tick : null
    lastPhase = g?.phase ?? ''
    lastSnapshot = g
    towers = towerSnapshot(g)
    keepHp = Number.isFinite(g?.hp) ? g.hp : null
    critical = keepHp != null && keepHp > 0 && keepHp <= 1
    const hero = heroFor(g, currentSeat)
    if (hero && Number.isFinite(hero.reload) && Number.isFinite(hero.ammo)) {
      reloadActive = hero.reload > 0
      previousAmmo = hero.ammo
    } else {
      reloadActive = false
      previousAmmo = null
    }
    dryHeld = false
  }

  function reset() {
    primed = false
    boundary = ''
    seat = null
    lastTick = null
    lastSnapshot = null
    towers = new Map()
    keepHp = null
    critical = false
    reloadActive = false
    previousAmmo = null
    dryHeld = false
    lastPhase = ''
  }

  function completedTile(g, currentSeat, tile) {
    if (!Number.isInteger(tile)) return false
    const map = g === lastSnapshot ? towers : towerSnapshot(g)
    for (const t of map.values()) {
      if (t.i !== tile) continue
      if (t.owner != null && currentSeat != null && t.owner !== currentSeat) continue
      if (!t.building) return true
    }
    return false
  }

  function update(g, updateOptions = {}) {
    if (!g) return
    const currentSeat = updateOptions.seat ?? g.seat ?? seat
    const nextBoundary = boundaryKey(g, currentSeat)
    const rewound = lastTick != null && Number.isFinite(g.tick) && g.tick < lastTick
    const retried = lastPhase === 'lost' && g.phase !== 'lost'
    if (!primed || nextBoundary !== boundary || rewound || retried) {
      prime(g, currentSeat)
      return
    }
    const previousPhase = lastPhase
    seat = currentSeat
    lastSnapshot = g
    lastPhase = g.phase ?? lastPhase

    const currentTowers = towerSnapshot(g)
    const finished = []
    for (const [key, tower] of currentTowers) {
      const previous = towers.get(key)
      if (previous?.building && !tower.building) {
        const width = g.width
        finished.push({
          ...tower,
          a: Number.isInteger(width) && Number.isFinite(tower.i) ? x(tower.i, width) : 0,
          b: Number.isInteger(width) && Number.isFinite(tower.i) ? y(tower.i, width) : 0,
          own: currentSeat != null && tower.owner === currentSeat,
        })
      }
    }
    if (finished.length) {
      const own = finished.filter(item => item.own)
      if (own.length) {
        emit('finish', {
          count: own.length,
          tiles: own.map(item => item.i),
          local: true,
          pan: 0,
          gain: 1,
        })
      } else {
        const listener = listenerFor(g, currentSeat, options.view)
        if (listener) {
          const nearby = finished
            .map(item => ({ ...item, distance: Math.hypot(item.a - listener.a, item.b - listener.b) }))
            .filter(item => item.distance <= 12)
            .sort((a, b) => a.distance - b.distance)
          if (nearby.length) {
            const closest = nearby[0]
            emit('allyFinish', {
              count: nearby.length,
              nearby: true,
              gain: clamp(0.8 / (1 + closest.distance * 0.16), 0.18, 0.7),
              pan: panFor(listener, closest.a, closest.b),
            })
          }
        }
      }
    }
    towers = currentTowers

    const hp = Number.isFinite(g.hp) ? g.hp : keepHp
    let defeatEmitted = false
    if (keepHp != null && hp != null && hp < keepHp) {
      const count = keepHp - hp
      const loss = g.phase === 'lost' || hp <= 0
      emit(loss ? 'defeat' : 'leak', { count, loss, gain: 1, pan: 0 })
      defeatEmitted = loss
    }
    if (!defeatEmitted && previousPhase !== 'lost' && g.phase === 'lost') {
      emit('defeat', { count: 0, loss: true, gain: 1, pan: 0 })
    }
    if (hp != null) {
      const isCritical = hp > 0 && hp <= 1
      if (isCritical && !critical && g.phase !== 'lost') emit('critical', { gain: 0.85, pan: 0 })
      critical = isCritical
      keepHp = hp
    }

    const hero = heroFor(g, currentSeat)
    if (!hero || hero.respawn || hero.hp <= 0 || !Number.isFinite(hero.ammo) || !Number.isFinite(hero.reload)) {
      reloadActive = false
      previousAmmo = null
      dryHeld = false
    } else {
      const reloading = hero.reload > 0
      if (reloading && !reloadActive) {
        emit('reloadStart', { local: true, pan: 0 })
      } else if (!reloading && reloadActive) {
        // Interrupted reloads never schedule or later replay the ready tail.
        if (hero.ammo > (previousAmmo ?? 0) || hero.ammo >= RIFLE.magazine) {
          emit('reloadReady', { local: true, pan: 0 })
        }
      }
      reloadActive = reloading
      previousAmmo = hero.ammo
      const firing = !!(hero.input?.fire || g.camp?.input?.fire || g.greatwood?.rifle?.input?.fire)
      const empty = hero.ammo <= 0 && hero.reload <= 0
      if (empty && firing && !dryHeld) emit('empty', { local: true, pan: 0 })
      dryHeld = empty && firing
    }

    lastTick = Number.isFinite(g.tick) ? g.tick : lastTick
  }

  function actionAccepted(kind, i, data = {}, receipt = null) {
    if (kind === 'build') {
      if (completedTile(lastSnapshot, seat, i)) return false
      emit(data.queue ? 'queued' : 'peg', { local: true, pan: 0, queued: !!data.queue })
      return true
    }
    if (kind === 'blueprint' && data.action === 'place') {
      const cells = receipt?.cells ?? data.cells ?? []
      if (cells.length && cells.every(cell => completedTile(lastSnapshot, seat, cell.i))) return false
      emit('stamp', { local: true, pan: 0, count: cells.length || 1 })
      return true
    }
    if (data.queue && ['move', 'attack', 'attackMove', 'patrol', 'follow', 'repair', 'rush'].includes(kind)) {
      emit('queued', { local: true, pan: 0, queued: true })
      return true
    }
    const cues = {
      blueprint: data.action === 'cancel' || data.action === 'remove' ? 'lift' : 'stamp',
      move: 'scuff',
      attack: 'sticks',
      attackMove: 'sticks',
      patrol: 'sticks',
      follow: 'scuff',
      stop: 'stop',
      hold: 'stop',
      relocate: 'sticks',
      rush: 'scuff',
      repair: 'scuff',
      upgrade: 'upgrade',
      sell: 'sale',
      pickup: 'lift',
      drop: 'lift',
      give: 'lift',
      learn: 'peg',
      deploy: 'scuff',
      use: 'scuff',
      useItem: 'scuff',
    }
    const cue = cues[kind]
    if (!cue) return false
    emit(cue, { local: true, pan: 0 })
    return true
  }

  function actionRejected(kind, data = {}, error = '') {
    if (['campInput', 'blueprintMove', 'suspend'].includes(kind)) return false
    emit('reject', { local: true, pan: 0, kind, error })
    return true
  }

  function handleActionResult(result) {
    if (!result || !primed) return false
    if (result.ok) return actionAccepted(result.kind, result.i, result.data ?? {}, result.receipt ?? null)
    return actionRejected(result.kind, result.data ?? {}, result.error ?? '')
  }

  return {
    update,
    reset,
    actionAccepted,
    actionRejected,
    handleActionResult,
    debugState: () => ({ primed, seat, keepHp, critical, towers: towers.size, reloadActive }),
    clock,
  }
}

export const soundEffects = createSoundEngine()
