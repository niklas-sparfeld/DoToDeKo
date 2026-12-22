import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import {
  AUDIO_STORAGE, CUE_TABLE, DEFAULT_AUDIO_SETTINGS, SOUND_LIMITS,
  createSoundEffectTracker, createSoundEngine, readAudioSettings, writeAudioSettings,
} from './public/sound-effects.js'
import { createNet } from './public/net.js'

const root = fileURLToPath(new URL('.', import.meta.url))

function fakeStorage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

function fakeAudio({ deny = false } = {}) {
  const events = []
  let levels = { ...DEFAULT_AUDIO_SETTINGS }
  let hidden = false
  return {
    events,
    levels: () => ({ ...levels }),
    arm() {
      if (deny) return false
      events.push(['arm'])
      return true
    },
    setLevels(next) {
      levels = { ...levels, ...next }
      events.push(['levels', { ...levels }])
      return { ...levels }
    },
    decode(data) {
      if (deny) return Promise.resolve(null)
      return Promise.resolve({ duration: 0.2, name: new TextDecoder().decode(data) })
    },
    playClip(buffer, options) {
      if (deny) return false
      events.push(['clip', buffer.name, options])
      return true
    },
    synthCue(name, options) {
      if (deny) return false
      events.push(['synth', name, options])
      return true
    },
    duckEffects(duration, factor) {
      events.push(['duck', duration, factor])
      return true
    },
    setHidden(value) {
      hidden = !!value
      events.push(['hidden', hidden])
      return !hidden
    },
    isHidden: () => hidden,
    startAmbience(kind) {
      if (deny) return false
      events.push(['ambience', kind])
      return true
    },
    stopAmbience() { events.push(['stopAmbience']) },
    stopVoices() { events.push(['stopVoices']) },
  }
}

function fakeFetch({ fail = [] } = {}) {
  const calls = []
  const fn = async url => {
    calls.push(url)
    const name = url.split('/').pop()
    if (fail.some(part => name.includes(part))) {
      return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }
    }
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => new TextEncoder().encode(name).buffer,
    }
  }
  fn.calls = calls
  return fn
}

function makeEngine(options = {}) {
  const audio = options.audio ?? fakeAudio()
  const storage = options.storage ?? fakeStorage()
  let time = options.time ?? 10
  const engine = createSoundEngine({
    audio,
    storage,
    fetch: options.fetch ?? fakeFetch(),
    clock: () => time,
    baseUrl: 'https://game.test/',
    autoVisibility: false,
    cues: options.cues,
  })
  return {
    engine, audio, storage,
    tick(seconds) { time += seconds },
    now: () => time,
  }
}

function primedTracker(snapshot, options = {}) {
  const events = []
  const tracker = createSoundEffectTracker({
    sink: { play: (cue, detail) => { events.push([cue, detail]); return true } },
    clock: () => 1,
  })
  tracker.update(snapshot, { seat: options.seat ?? 1 })
  return { tracker, events }
}

function battle(overrides = {}) {
  return {
    width: 37, tick: 1, seed: 7, mode: 'journey', area: 'ravine', depth: 1,
    phase: 'play', hp: 5, towers: [],
    party: [{ player: 1, active: true, type: 0, a: 4, b: 4 }],
    hero: { player: 1, active: true, type: 0, a: 4, b: 4 },
    ...overrides,
  }
}

test('settings persist mute and effect/ambience levels into the shared audio graph', () => {
  const storage = fakeStorage()
  const { engine, audio } = makeEngine({ storage })
  assert.deepEqual(engine.settings(), DEFAULT_AUDIO_SETTINGS)

  engine.setEffectsLevel(0.45)
  engine.setAmbienceLevel(1.4)
  engine.setMuted(true)
  assert.equal(storage.getItem(AUDIO_STORAGE.effects), '0.45')
  assert.equal(storage.getItem(AUDIO_STORAGE.ambience), '1')
  assert.equal(storage.getItem(AUDIO_STORAGE.muted), '1')
  assert.deepEqual(audio.levels(), { muted: true, effects: 0.45, ambience: 1 })

  const restored = createSoundEngine({
    audio: fakeAudio(), storage, fetch: fakeFetch(), baseUrl: 'https://game.test/', autoVisibility: false,
  })
  assert.deepEqual(restored.settings(), { muted: true, effects: 0.45, ambience: 1 })

  writeAudioSettings(storage, { muted: false, effects: 0.7, ambience: 0.25 })
  assert.deepEqual(readAudioSettings(storage), { muted: false, effects: 0.7, ambience: 0.25 })
})

test('the eight first-pass clips are small mono-friendly MP3s with a maintained source ledger', () => {
  const files = new Set()
  for (const cue of Object.values(CUE_TABLE)) {
    for (const part of cue.parts ?? []) for (const file of part.files ?? []) files.add(file)
  }
  assert.deepEqual([...files].sort(), [
    'catch-a.mp3', 'catch-b.mp3', 'impact-a.mp3', 'peg-a.mp3', 'peg-b.mp3',
    'scrape-a.mp3', 'timber-a.mp3', 'timber-b.mp3',
  ])
  let total = 0
  let mp3 = readFileSync(join(root, 'docs/audio-sources.md'), 'utf8')
  for (const file of files) {
    const path = join(root, 'public/audio/sfx', file)
    assert.ok(existsSync(path), file + ' exists')
    const bytes = readFileSync(path)
    total += statSync(path).size
    assert.ok(statSync(path).size > 500, file + ' is not empty')
    const id3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33
    const frame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
    assert.ok(id3 || frame, file + ' has MP3 frames')
    assert.ok(mp3.includes('public/audio/sfx/' + file), file + ' is in the source ledger')
  }
  assert.ok(total < 250 * 1024, 'first pass stays under the 250 KB budget')
  assert.match(mp3, /tools\/generate-sfx\.py/)
  assert.match(mp3, /21 December 2026|2026-12-21/)
  assert.match(mp3, /Original project asset/)
  assert.match(mp3, /edit and distribute/)
  const server = readFileSync(join(root, 'server.mjs'), 'utf8')
  assert.match(server, /'\.mp3': 'audio\/mpeg'/)
})

test('cue playback alternates takes locally, falls back for failed files and never waits or replays late downloads', async () => {
  const fetch = fakeFetch()
  const { engine, audio, tick } = makeEngine({ fetch })
  assert.equal(engine.arm(), true)
  await engine.preload(['peg', 'queued'])
  assert.equal(engine.play('peg', { gain: 0.8 }), true)
  tick(0.15)
  assert.equal(engine.play('peg', { gain: 0.8 }), true)
  tick(0.15)
  assert.equal(engine.play('peg', { gain: 0.8 }), true)
  const clips = audio.events.filter(([kind]) => kind === 'clip')
  assert.deepEqual(clips.map(([, name]) => name), ['peg-a.mp3', 'peg-b.mp3', 'peg-a.mp3'])
  assert.equal(clips[0][2].gain, 0.8 * CUE_TABLE.peg.gain)

  const failedFetch = fakeFetch({ fail: ['peg-'] })
  const missing = makeEngine({ fetch: failedFetch })
  missing.engine.arm()
  await missing.engine.preload(['peg'])
  assert.equal(missing.engine.play('peg'), true)
  assert.ok(missing.audio.events.some(([kind, name]) => kind === 'synth' && name === 'peg'))
  assert.equal(failedFetch.calls.filter(url => url.endsWith('/peg-a.mp3')).length, 1,
    'a failed file is fetched once')

  // A clip still loading must not play late when its download resolves.
  let release
  const pendingFetch = fakeFetch()
  const original = pendingFetch
  const slowFetch = async url => {
    if (url.endsWith('/peg-a.mp3') && !release) {
      await new Promise(resolve => { release = resolve })
    }
    return original(url)
  }
  const slow = makeEngine({ fetch: slowFetch })
  slow.engine.arm()
  assert.equal(slow.engine.play('peg'), true, 'falls back while the clip downloads')
  assert.ok(slow.audio.events.some(([kind, name]) => kind === 'synth' && name === 'peg'))
  const before = slow.audio.events.filter(([kind]) => kind === 'clip').length
  release()
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(slow.audio.events.filter(([kind]) => kind === 'clip').length, before,
    'the late download is not replayed')

  tick(1)
  assert.equal(engine.play('queued'), true)
  const queued = audio.events.filter(([kind]) => kind === 'clip').slice(-2)
  assert.equal(queued.length, 2, 'queued orders make a double tap')
  assert.ok((queued[1][2].start - queued[0][2].start) > 0.05)
})

test('denied AudioContext stays a safe silent fallback and never throws', async () => {
  const audio = fakeAudio({ deny: true })
  const { engine } = makeEngine({ audio, fetch: fakeFetch() })
  assert.equal(engine.arm(), false)
  await engine.preload(['peg', 'reject'])
  assert.equal(engine.play('peg'), false)
  assert.equal(engine.play('reject'), false)
  assert.equal(audio.events.some(([kind]) => kind === 'clip' || kind === 'synth'), false)
})

test('voice budget reserves warnings and local feedback, cooldowns and warning ducks apply', async () => {
  const fallback = { files: [], bus: 'effects', gain: 1, priority: 1, cooldown: 0, duration: 5, parts: [{ offset: 0, gain: 1, fallback: 'scuff' }] }
  const cues = {
    general: { ...fallback, role: 'general' },
    local: { ...fallback, role: 'local' },
    warning: { ...fallback, role: 'warning', duck: true },
  }
  const { engine, audio } = makeEngine({ cues, fetch: fakeFetch() })
  engine.arm()
  for (let i = 0; i < 8; i++) assert.equal(engine.play('general'), true)
  assert.equal(engine.play('general'), false, 'the last four slots stay reserved')
  assert.equal(engine.play('local'), true)
  assert.equal(engine.play('local'), true)
  assert.equal(engine.play('local'), false)
  assert.equal(engine.play('warning'), true)
  assert.equal(engine.play('warning'), true)
  assert.equal(engine.play('warning'), false)
  assert.equal(audio.events.filter(([kind]) => kind === 'duck').length, 2)
  assert.ok(engine.debugStats().peakVoices <= SOUND_LIMITS.voices)

  const timed = makeEngine({ fetch: fakeFetch() })
  timed.engine.arm()
  await timed.engine.preload(['finish'])
  assert.equal(timed.engine.play('finish'), true)
  assert.equal(timed.engine.play('finish'), false, 'grouped finishes respect cooldown')
  timed.tick(SOUND_LIMITS.finishCooldown + 0.01)
  assert.equal(timed.engine.play('finish'), true)
})

test('hidden tabs stop loops, discard pending voices and resume only the current bed', async () => {
  const { engine, audio } = makeEngine({ fetch: fakeFetch() })
  engine.arm()
  await engine.preload(['peg'])
  engine.setAmbience('wind')
  assert.deepEqual(audio.events.filter(([kind]) => kind === 'ambience').map(([, kind]) => kind), ['wind'])
  assert.equal(engine.play('peg'), true)
  engine.setHidden(true)
  assert.deepEqual(audio.events.find(event => event[0] === 'hidden' && event[1] === true), ['hidden', true])
  assert.equal(engine.play('peg'), false, 'events are suppressed while hidden')
  engine.setHidden(false)
  assert.ok(audio.events.some(event => event[0] === 'hidden' && event[1] === false))
  assert.deepEqual(audio.events.filter(([kind]) => kind === 'ambience').map(([, kind]) => kind), ['wind', 'wind'],
    'only the current bed resumes')
  assert.equal(audio.events.filter(([kind]) => kind === 'clip').length, 1, 'no pending cue is replayed')
  engine.yieldToStory(true)
  assert.equal(audio.events.at(-1)[0], 'stopAmbience')
  engine.yieldToStory(false)
  assert.deepEqual(audio.events.at(-1), ['ambience', 'wind'])
  engine.setMuted(true)
  assert.equal(engine.play('peg'), false)
})

test('accepted, queued and rejected order gestures map to distinct cues and suppress late receipts', () => {
  const { tracker, events } = primedTracker(battle({
    towers: [{ id: 1, i: 100, type: 0, owner: 1, building: 5 }],
  }))
  assert.equal(tracker.actionAccepted('build', 101, { queue: false }), true)
  assert.equal(tracker.actionAccepted('build', 102, { queue: true }), true)
  assert.equal(tracker.actionRejected('build', { queue: false }, 'No construction here'), true)
  assert.deepEqual(events.map(([cue]) => cue), ['peg', 'queued', 'reject'])
  assert.equal(events[0][1].local, true)
  assert.equal(events[2][1].local, true)

  const next = battle({ tick: 2, towers: [{ id: 1, i: 100, type: 0, owner: 1, building: 0 }] })
  tracker.update(next, { seat: 1 })
  assert.deepEqual(events.map(([cue]) => cue), ['peg', 'queued', 'reject', 'finish'])
  const count = events.length
  tracker.update(next, { seat: 1 })
  assert.equal(events.length, count, 'duplicate frames do not repeat the finish')
  assert.equal(tracker.actionAccepted('build', 100, { queue: false }), false,
    'a receipt arriving after snapshot completion is silent')
  assert.equal(events.length, count)
})

test('tower completions group per update and only nearby allies hear the quieter knock', () => {
  const snapshot = battle({
    towers: [
      { id: 1, i: 100, type: 0, owner: 1, building: 5 },
      { id: 2, i: 101, type: 1, owner: 1, building: 5 },
      { id: 3, i: 100, type: 0, owner: 2, building: 5 },
    ],
  })
  snapshot.towers = [
    { id: 1, i: 100, type: 0, owner: 1, building: 5 },
    { id: 2, i: 101, type: 1, owner: 1, building: 5 },
  ]
  const { tracker, events } = primedTracker(snapshot)
  const done = battle({
    tick: 2,
    towers: [
      { id: 1, i: 100, type: 0, owner: 1, building: 0 },
      { id: 2, i: 101, type: 1, owner: 1, building: 0 },
      { id: 3, i: 120, type: 0, owner: 2, building: 5 },
      { id: 4, i: 130, type: 0, owner: 2, building: 5 },
    ],
  })
  tracker.update(done, { seat: 1 })
  assert.equal(events.length, 1)
  assert.equal(events[0][0], 'finish')
  assert.equal(events[0][1].count, 2)
  assert.equal(events[0][1].gain, 1)

  const allyEvents = []
  const allyTracker = createSoundEffectTracker({
    sink: { play: (cue, detail) => { allyEvents.push([cue, detail]); return true } },
  })
  allyTracker.update(battle({
    tick: 1,
    party: [{ player: 1, active: true, type: 0, a: 5, b: 5 }],
    towers: [{ id: 9, i: 192, type: 0, owner: 2, building: 5 }],
  }), { seat: 1 })
  allyTracker.update(battle({
    tick: 2,
    party: [{ player: 1, active: true, type: 0, a: 5, b: 5 }],
    towers: [{ id: 9, i: 192, type: 0, owner: 2, building: 0 }],
  }), { seat: 1 })
  assert.equal(allyEvents.length, 1)
  assert.equal(allyEvents[0][0], 'allyFinish')
  assert.equal(allyEvents[0][1].nearby, true)
  assert.ok(allyEvents[0][1].gain < 0.7, 'ally hears only the quieter physical knock')

  const farEvents = []
  const farTracker = createSoundEffectTracker({
    sink: { play: (cue, detail) => { farEvents.push([cue, detail]); return true } },
  })
  farTracker.update(battle({
    tick: 1, party: [{ player: 1, active: true, type: 0, a: 0, b: 0 }],
    towers: [{ id: 9, i: 100, type: 0, owner: 2, building: 5 }],
  }), { seat: 1 })
  farTracker.update(battle({
    tick: 2, party: [{ player: 1, active: true, type: 0, a: 0, b: 0 }],
    towers: [{ id: 9, i: 100, type: 0, owner: 2, building: 0 }],
  }), { seat: 1 })
  assert.deepEqual(farEvents, [], 'inaudible distant finishes are discarded')
  assert.equal(farTracker.debugState().towers, 1)
})

test('simultaneous leaks make one warning, defeat replaces the final leak, and critical re-arms', () => {
  const { tracker, events } = primedTracker(battle({ tick: 1, hp: 5 }))
  tracker.update(battle({ tick: 2, hp: 3 }), { seat: 1 })
  assert.equal(events.filter(([cue]) => cue === 'leak').length, 1)
  assert.equal(events.at(-1)[1].count, 2, 'two leaks share one gate impact')
  tracker.update(battle({ tick: 3, hp: 3 }), { seat: 1 })
  assert.equal(events.filter(([cue]) => cue === 'leak').length, 1)
  tracker.update(battle({ tick: 4, hp: 2 }), { seat: 1 })
  tracker.update(battle({ tick: 5, hp: 1 }), { seat: 1 })
  assert.equal(events.filter(([cue]) => cue === 'critical').length, 1)
  tracker.update(battle({ tick: 6, hp: 1 }), { seat: 1 })
  assert.equal(events.filter(([cue]) => cue === 'critical').length, 1, 'critical does not heartbeat')
  tracker.update(battle({ tick: 7, hp: 2 }), { seat: 1 })
  tracker.update(battle({ tick: 8, hp: 1 }), { seat: 1 })
  assert.equal(events.filter(([cue]) => cue === 'critical').length, 2, 'critical re-arms after recovery')
  const leaksBeforeDefeat = events.filter(([cue]) => cue === 'leak').length
  tracker.update(battle({ tick: 9, hp: 0, phase: 'lost' }), { seat: 1 })
  assert.equal(events.at(-1)[0], 'defeat')
  assert.equal(events.at(-1)[1].loss, true)
  assert.equal(events.filter(([cue]) => cue === 'leak').length, leaksBeforeDefeat,
    'no ordinary leak after defeat replaces it')
})

test('reset boundaries prime silently and interrupted reloads cancel the ready tail', () => {
  const { tracker, events } = primedTracker(battle({ tick: 20, hp: 5 }))
  tracker.update(battle({ tick: 19, hp: 4 }), { seat: 1 })
  assert.deepEqual(events, [], 'tick rewind primes silently')
  tracker.update(battle({ tick: 21, hp: 3 }), { seat: 1 })
  assert.equal(events.length, 1, 'fresh events after the rewind are heard')

  const reset = primedTracker(battle({ tick: 5, hp: 5 }))
  reset.tracker.update(battle({ tick: 6, hp: 4 }), { seat: 2 })
  assert.deepEqual(reset.events, [], 'seat changes prime silently')
  reset.tracker.update(battle({ tick: 6, hp: 4, seed: 8 }), { seat: 2 })
  assert.deepEqual(reset.events, [], 'run changes prime silently')

  const ranger = (overrides = {}) => battle({
    party: [{ player: 1, active: true, type: 'ranger' }],
    hero: { player: 1, active: true, type: 'ranger', ammo: 30, reload: 0, input: { fire: false } },
    ...overrides,
  })
  const reload = primedTracker(ranger({ tick: 1 }))
  reload.tracker.update(ranger({ tick: 2, hero: { player: 1, active: true, type: 'ranger', ammo: 30, reload: 50, input: { fire: false } } }), { seat: 1 })
  assert.deepEqual(reload.events.map(([cue]) => cue), ['reloadStart'])
  reload.tracker.update(ranger({ tick: 3, hero: { player: 1, active: true, type: 'ranger', ammo: 30, reload: 0, input: { fire: false } } }), { seat: 1 })
  assert.deepEqual(reload.events.map(([cue]) => cue), ['reloadStart', 'reloadReady'])

  reload.tracker.update(ranger({ tick: 4, hero: { player: 1, active: true, type: 'ranger', ammo: 30, reload: 50, input: { fire: false } } }), { seat: 1 })
  reload.tracker.update(ranger({ tick: 5, hero: { player: 1, active: true, type: 'ranger', ammo: 29, reload: 0, input: { fire: false } } }), { seat: 1 })
  assert.deepEqual(reload.events.map(([cue]) => cue), ['reloadStart', 'reloadReady', 'reloadStart'],
    'interrupted reload cancels the ready tail')

  reload.tracker.update(ranger({ tick: 6, hero: { player: 1, active: true, type: 'ranger', ammo: 0, reload: 0, input: { fire: true } } }), { seat: 1 })
  reload.tracker.update(ranger({ tick: 7, hero: { player: 1, active: true, type: 'ranger', ammo: 0, reload: 0, input: { fire: true } } }), { seat: 1 })
  assert.equal(reload.events.filter(([cue]) => cue === 'empty').length, 1, 'held dry fire does not repeat')
})

test('net reports discrete action success and rejection while preserving receipt return values', async t => {
  const responses = []
  const previousFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = previousFetch })
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body)
    const response = responses.shift()
    if (response?.network) throw new Error('offline')
    return {
      ok: response.ok,
      status: response.ok ? 200 : 400,
      text: async () => response.error ?? '',
      json: async () => response.receipt,
    }
  }
  const actions = []
  const toasts = []
  const app = { online: true, seat: 1, g: {} }
  const net = createNet(app, {
    onWarning() {}, onCatalog() {}, onSession() {}, onDeleted() {}, onError() {}, onSnapshot() {},
    onAction: action => actions.push(action),
    toast: message => toasts.push(message),
  }, 'v1')
  // Give the net a token through its normal session flow.
  const created = []
  const previous = globalThis.EventSource
  t.after(() => previous ? (globalThis.EventSource = previous) : delete globalThis.EventSource)
  globalThis.EventSource = class {
    constructor(url) { this.url = url; this.listeners = {}; created.push(this) }
    addEventListener(type, handler) { (this.listeners[type] ??= []).push(handler) }
    close() {}
  }
  net.connect('run-1')
  created[0].listeners.session[0]({ data: 'token-1' })
  app.online = true

  responses.push({ ok: true, receipt: { cells: [{ i: 4, type: 0 }] } })
  const receipt = await net.send('blueprint', null, { action: 'place', cells: [{ i: 4, type: 0 }], receipt: true })
  assert.deepEqual(receipt, { cells: [{ i: 4, type: 0 }] })
  assert.equal(actions[0].ok, true)
  assert.deepEqual(actions[0].receipt, receipt)
  assert.equal(actions[0].data.receipt, true)

  responses.push({ ok: true })
  assert.equal(await net.send('build', 8, { queue: true }), undefined)
  assert.equal(actions[1].ok, true)
  assert.equal(actions[1].i, 8)

  responses.push({ ok: false, error: 'Need more gold' })
  assert.equal(await net.send('build', 9, { queue: false }), undefined)
  assert.equal(actions[2].ok, false)
  assert.equal(actions[2].error, 'Need more gold')
  assert.deepEqual(toasts, ['Need more gold'])

  responses.push({ network: true })
  assert.equal(await net.send('build', 10, { queue: false }), undefined)
  assert.equal(actions.length, 3, 'transport failures stay silent to the sound layer')
  assert.equal(toasts.at(-1), 'Connection interrupted')

  responses.push({ ok: true }, { ok: true })
  await net.send('move', 8, { seq: 2 }, { continuous: true })
  const late = net.send('build', 10)
  created[0].listeners.session[0]({ data: 'token-2' })
  await late
  assert.equal(actions.length, 3, 'steering updates and stale replies are silent')

  app.online = false
  assert.equal(await net.send('build', 11, { queue: false }), undefined)
  assert.equal(actions.length, 3, 'offline gestures are silent')
})

test('client, bells, settings and mix implement the controllable desktop sound path', () => {
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.match(client, /createSoundEffectTracker\(\{ sink: soundEffects/)
  assert.match(client, /soundTracker\.update\(snapshot, \{ seat: app\.seat \}\)/)
  assert.match(client, /onAction: result => soundTracker\.handleActionResult\(result\)/)
  assert.match(client, /soundEffects\.setHidden\(document\.hidden\)/)
  assert.match(client, /soundEffects\.setAmbience\(ambience\)/)
  assert.match(client, /soundEffects\.yieldToStory/)
  assert.match(client, /soundEffects\.loadForRole\(/)
  assert.match(client, /soundEffects\.loadForArea\(/)
  assert.match(client, /bindSettingSlider\('effectsVolume'/)
  assert.match(client, /bindSettingSlider\('ambienceVolume'/)
  assert.match(client, /\$\('soundMuted'\)\.onchange/)
  assert.match(client, /combatSounds\.update\(g, app\.seat\)/)

  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.doesNotMatch(html, /id="soundMute"/)
  assert.match(html, /id="soundSettings"/)
  assert.match(html, /id="soundMuted" type="checkbox"/)
  assert.match(html, /id="effectsVolume" type="range"/)
  assert.match(html, /id="ambienceVolume" type="range"/)

  const light = readFileSync(join(root, 'public/light-ui.js'), 'utf8')
  assert.match(light, /combatAudio\.bell\(\{ delay, pan, pitch \}\)/)
  assert.doesNotMatch(light, /new AudioContext\(\)/)
  assert.match(light, /this\.stroke\(1\.3, -0\.85, 392\)/)
  assert.match(light, /this\.stroke\(1\.65, 0\.85, 659\)/)

  const audio = readFileSync(join(root, 'public/combat-audio.js'), 'utf8')
  assert.match(audio, /const RAMP_SECONDS = 0\.03/)
  assert.match(audio, /effectsBus\.connect\(master\)/)
  assert.match(audio, /alertsBus\.connect\(master\)/)
  assert.match(audio, /ambienceBus\.connect\(master\)/)
  assert.match(audio, /duckEffects\(/)
  assert.match(audio, /setHidden\(/)
  assert.match(audio, /startAmbience\(/)
  assert.match(audio, /playClip\(/)
  assert.match(audio, /synthCue\(/)
  assert.match(audio, /lostHeart/)
})

test('repeated input leaves ambience running and story suppression survives a tab switch', () => {
  const { engine, audio } = makeEngine()
  engine.arm()
  engine.setAmbience('wind')
  engine.arm()
  engine.arm()
  const starts = () => audio.events.filter(([kind]) => kind === 'ambience').length
  assert.equal(starts(), 1)
  engine.yieldToStory(true)
  engine.setHidden(true)
  engine.setHidden(false)
  engine.arm()
  assert.equal(audio.isHidden(), true)
  assert.equal(engine.play('peg'), false)
  assert.equal(starts(), 1)
  engine.yieldToStory(false)
  assert.equal(audio.isHidden(), false)
  assert.equal(starts(), 2)
  assert.equal(engine.play('peg'), true)
})

test('defeat takes precedence when a leak and critical alert fill the warning slots', () => {
  const { engine, audio } = makeEngine()
  engine.arm()
  assert.ok(engine.play('leak'))
  assert.ok(engine.play('critical'))
  assert.ok(engine.play('defeat'))
  assert.ok(audio.events.some(([kind]) => kind === 'stopVoices'))
  assert.equal(engine.debugStats().active, 1)
})

test('builder hears completion near the camera and panning follows camera rotation', () => {
  const events = []
  const view = { ground: () => [30, 12], dx: 1, dz: 1 }
  const tracker = createSoundEffectTracker({ view, sink: { play: (cue, d) => events.push([cue, d.pan]) } })
  const hero = { player: 1, type: -1, a: 2, b: 2 }
  function frame(tick, building) {
    const towers = [{ id: 8, i: 12 * 37 + 33, type: 0, owner: 2, building }]
    tracker.update(battle({ tick, hero, party: [hero], towers }), { seat: 1 })
  }
  frame(1, 1)
  frame(2, 0)
  view.dx = view.dz = -1
  frame(3, 1)
  frame(4, 0)
  assert.deepEqual(events.map(([cue]) => cue), ['allyFinish', 'allyFinish'])
  assert.ok(events[0][1] > 0 && events[1][1] === -events[0][1])
})

test('death interrupts reload even when the respawn snapshot restores a full magazine', () => {
  const frame = (tick, ammo, reload, respawn) => {
    const hero = { player: 1, type: 'ranger', ammo, reload, respawn }
    return battle({ tick, hero, party: [hero] })
  }
  const { tracker, events } = primedTracker(frame(1, 2, 0, 0))
  tracker.update(frame(2, 2, 30, 0))
  tracker.update(frame(3, 30, 0, 40))
  tracker.update(frame(4, 30, 0, 0))
  assert.deepEqual(events.map(([cue]) => cue), ['reloadStart'])
})
