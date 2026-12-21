// Illustrated Journey stories. A skippable, self-contained HTML sequence with
// locally generated narration, music and sound effects.

import { t, content } from './i18n.js'

const $ = id => document.getElementById(id)
const sceneTitle = scene => content('story', scene.id, 'title', scene.title)
const sceneAlt = scene => content('story', scene.id, 'alt', scene.alt)
const lineText = (scene, line) => content('storyLine', scene.id + '.' + line.file.replace(/\.mp3$/, ''), 'text', line.text)

export const introScenes = [
  {
    id: 'watchfires',
    numeral: 'I',
    title: 'The Watchfires',
    plate: 'plate-1.webp',
    alt: 'A grandmother and child watch a chain of glowing watchfires across a forest valley at dusk.',
    duration: 17.271,
    drift: { scale0: 1.06, scale1: 1.13, x0: 1.1, y0: 0.4, x1: -1.1, y1: -0.7 },
    lines: [
      { start: 1.6, duration: 2.994, file: 'voice-1-1.mp3', text: 'My grandmother used to count the watchfires from her window.' },
      { start: 5.244, duration: 4.466, file: 'voice-1-2.mp3', text: 'She’d lift me onto a chair and let me tap the glass. One tap for every light.' },
      { start: 10.36, duration: 5.511, file: 'voice-1-3.mp3', text: 'Once, I missed the little one at the back. “Somebody’s up all night tending that one,” she said. “Count it.”' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 17.271, gain: 0.16, loop: true },
      { file: 'sfx-fire.mp3', start: 0.2, end: 17.271, gain: 0.24, loop: true },
    ],
  },
  {
    id: 'long-night',
    numeral: 'II',
    title: 'The Long Night',
    plate: 'plate-2.webp',
    alt: 'The same tower window at night; the old woman is alone and every watchfire has gone dark.',
    duration: 10.043,
    drift: { scale0: 1.15, scale1: 1.07, x0: -1.2, y0: -0.6, x1: 0.9, y1: 0.5 },
    lines: [
      { start: 1.6, duration: 2.695, file: 'voice-2-1.mp3', text: 'One night, she said, every light went out at once.' },
      { start: 4.945, duration: 3.698, file: 'voice-2-2.mp3', text: 'For years afterwards, she could still tap out the whole road on the glass.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 10.043, gain: 0.22, loop: true },
    ],
    events: [
      { file: 'sfx-glass.mp3', at: 8.67, gain: 0.36 },
    ],
  },
  {
    id: 'raiders',
    numeral: 'III',
    title: 'Raiders on the Road',
    plate: 'plate-6.webp',
    alt: 'Armored raiders carrying torches and red banners march through a dark forest toward the distant keep.',
    duration: 17.015,
    drift: { scale0: 1.06, scale1: 1.15, x0: -1.2, y0: -0.6, x1: 1.1, y1: 0.5 },
    lines: [
      { start: 1.6, duration: 5.234, file: 'voice-3-1.mp3', text: 'Yesterday we saw lights moving under the trees. Torches. Raiders, on the road to our keep.' },
      { start: 7.484, duration: 4.103, file: 'voice-3-2.mp3', text: 'We’re builders. By the time we finish a wall around the keep, they’ll be inside it.' },
      { start: 12.237, duration: 3.378, file: 'voice-3-3.mp3', text: 'So we took our tools into the forest. We’ll hold them at the bend.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 17.015, gain: 0.2, loop: true },
      { file: 'sfx-fire.mp3', start: 0.8, end: 17.015, gain: 0.12, loop: true },
    ],
  },
  {
    id: 'hearthstone',
    numeral: 'IV',
    title: 'The First Tower',
    plate: 'plate-3.webp',
    alt: 'A young explorer lifts a loose hearthstone in a ruined tower and finds old tower drawings and a charcoal rubbing.',
    duration: 20.872,
    drift: { scale0: 1.05, scale1: 1.14, x0: 1.6, y0: 0.8, x1: -1.4, y1: -0.4 },
    titleAt: 17.072,
    lines: [
      { start: 1.6, duration: 5.426, file: 'voice-4-1.mp3', text: 'The Wardens built a tower at every bend. Even a fallen one ought to give us stone enough to start.' },
      { start: 7.676, duration: 2.205, file: 'voice-4-2.mp3', text: 'And from each tower, you could see the next.' },
      { start: 10.531, duration: 3.122, file: 'voice-4-3.mp3', text: 'If anyone knows what happened that night, I mean to find them.' },
      { start: 14.303, duration: 2.119, file: 'voice-4-4.mp3', text: 'All the way to the little light at the back.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 20.872, gain: 0.12, loop: true },
      { file: 'sfx-fire.mp3', start: 0.1, end: 20.872, gain: 0.3, loop: true },
    ],
  },
]

export const endingScenes = [
  {
    id: 'old-road',
    numeral: 'I',
    title: 'The Old Road',
    plate: 'plate-4.webp',
    alt: 'Parchment map of the forest road, with a ravine bridge, fallen observatory, old foundry, sunken road and Timberwatch keep.',
    duration: 13.691,
    drift: { scale0: 1.12, scale1: 1.06, x0: 0, y0: 0.6, x1: 0, y1: -0.6 },
    map: true,
    mapRouteStart: 3.1,
    mapRouteEnd: 9.25,
    lines: [
      { start: 1.6, duration: 4.935, file: 'voice-5-1.mp3', text: 'I spread our map on the kitchen table at Timberwatch. You can still see where the rain got in.' },
      { start: 7.185, duration: 5.106, file: 'voice-5-2.mp3', text: 'Here’s the bend we thought we’d hold for a night. And here’s where I wrote three names in the margin.' },
    ],
    pins: [
      { at: 4.2, x: 252, y: 555, label: 'The Ravine', lx: 236, ly: 644 },
      { at: 5.35, x: 436, y: 437, label: 'Mosswood Pass', lx: 436, ly: 288 },
      { at: 6.55, x: 847, y: 505, label: 'Old Foundry', lx: 830, ly: 231 },
      { at: 7.95, x: 1214, y: 609, label: 'Sunken Road', lx: 1136, ly: 527 },
      { at: 9.25, x: 1398, y: 273, label: 'Timberwatch', lx: 1184, ly: 246 },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 13.691, gain: 0.16, loop: true },
    ],
  },
  {
    id: 'wardens',
    numeral: 'II',
    title: 'The Last Wardens',
    plate: 'plate-5.webp',
    alt: 'Rowan the ranger, Vela the mage and Bram the armored Warden sit around a campfire in the forest at night.',
    duration: 17.25,
    drift: { scale0: 1.12, scale1: 1.04, x0: -0.8, y0: 0.5, x1: 0.8, y1: -0.4 },
    lines: [
      { start: 1.6, duration: 4.978, file: 'voice-6-1.mp3', text: 'Rowan, Vela, Bram. I copied them off a workbench. Now they’re leaning over my shoulder.' },
      { start: 7.228, duration: 3.442, file: 'voice-6-2.mp3', text: 'Bram’s father showed us how he put out every fire with one pull.' },
      { start: 11.32, duration: 4.53, file: 'voice-6-3.mp3', text: 'The raiders were following the lights to the refuge. He couldn’t see who was still on the road.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 17.25, gain: 0.13, loop: true },
      { file: 'sfx-fire.mp3', start: 0.1, end: 17.25, gain: 0.3, loop: true },
    ],
  },
  {
    id: 'camp',
    numeral: 'III',
    title: 'Camp',
    plate: 'plate-7.webp',
    alt: 'At dawn the expedition gathers below a ruined keep as a new watchfire burns on the tower.',
    duration: 29.551,
    drift: { scale0: 1.14, scale1: 1.04, x0: 0.8, y0: 0.6, x1: -0.5, y1: -0.5 },
    titleAt: 25.751,
    lines: [
      { start: 1.6, duration: 5.341, file: 'voice-7-1.mp3', text: 'When Rook fell, the road to the wall opened. Back here at Timberwatch, both gates swung open.' },
      { start: 7.591, duration: 4.85, file: 'voice-7-2.mp3', text: 'Two roads, one courtyard. Anyone coming home by either road will come through here.' },
      { start: 13.091, duration: 4.807, file: 'voice-7-3.mp3', text: 'So this is Camp. We’ve hung a bell rope by each gate, low enough for a child to reach.' },
      { start: 18.548, duration: 3.954, file: 'voice-7-4.mp3', text: 'Tomorrow we’ll take a lantern and go looking for the people who never made it in.' },
      { start: 23.152, duration: 1.949, file: 'voice-7-5.mp3', text: 'I’ve put the little light on the map.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 29.551, gain: 0.14, loop: true },
      { file: 'sfx-fire.mp3', start: 0.4, end: 29.551, gain: 0.28, loop: true },
    ],
    events: [
      { file: 'sfx-bell.mp3', at: 25.751, gain: 0.3 },
    ],
  },
]

function timeline(scenes) {
  let duration = 0
  for (const scene of scenes) {
    scene.start = duration
    duration += scene.duration
  }
  return duration
}
export const introDuration = timeline(introScenes)
export const endingDuration = timeline(endingScenes)
export const introStorageKey = 'bramblewatch.introSeen'
export const introSoundKey = 'bramblewatch.introSound'

function introFiles(scenes) {
  const files = new Set(['music.mp3'])
  for (const scene of scenes) {
    for (const line of scene.lines) files.add(line.file)
    for (const clip of scene.ambience ?? []) files.add(clip.file)
    for (const clip of scene.events ?? []) files.add(clip.file)
  }
  return [...files]
}

function readSeen() {
  try { return localStorage.getItem(introStorageKey) === '1' } catch { return false }
}
function writeSeen() {
  try { localStorage.setItem(introStorageKey, '1') } catch {}
}
function readSound() {
  try { return localStorage.getItem(introSoundKey) !== 'off' } catch { return true }
}
function writeSound(on) {
  try { localStorage.setItem(introSoundKey, on ? 'on' : 'off') } catch {}
}

const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
const reducedMotion = () => {
  try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

export function createIntro({ version = '', masterMuted = () => false, unmuteMaster = () => {} } = {}) {
  const dialog = $('storyIntro')
  if (!dialog) return { open() {}, seen: () => true, isOpen: () => false }
  const plates = $('introPlates')
  const mapLayer = $('introMap')
  const routePaths = [...dialog.querySelectorAll('.intro-route')]
  const pins = [...dialog.querySelectorAll('.intro-pin')]
  const titleCard = $('introTitleCard')
  const endPanel = $('introEnd')
  const caption = $('introCaption')
  const captionWrap = $('introCaptionWrap')
  const progress = $('introProgress')
  const progressBar = $('introProgressBar')
  const sceneLabel = $('introSceneLabel')
  const soundButton = $('introSound')
  const skipButton = $('introSkip')
  const beginButton = $('introBegin')
  const replayButton = $('introReplay')

  const params = version ? '?v=' + encodeURIComponent(version) : ''
  const audioUrl = file => '/audio/intro/' + file + params
  const plateUrl = file => '/intro/' + file + params

  let scenes = introScenes
  let duration = introDuration
  let plateEls = []
  function createPlate(scene) {
    const img = document.createElement('img')
    img.className = 'intro-plate'
    if (scene.map) img.classList.add('map-plate')
    img.alt = sceneAlt(scene)
    img.draggable = false
    img.decoding = 'async'
    plates.append(img)
    return img
  }

  let active = false
  let ended = false
  let startPerf = 0
  let frame = 0
  let currentScene = -1
  let currentLine = -1
  let onDone = null
  let ctx = null
  let master = null
  let sources = []
  let rawCache = new Map()
  let decoded = null
  let scheduled = false
  let mute = !readSound()
  let titleShown = false
  let unlockAudio = null
  let audioTimer = 0

  function cleanupAudioHooks() {
    if (unlockAudio) {
      dialog.removeEventListener('pointerdown', unlockAudio)
      dialog.removeEventListener('keydown', unlockAudio)
      unlockAudio = null
    }
    if (audioTimer) {
      clearInterval(audioTimer)
      audioTimer = 0
    }
  }

  function speedDown() {
    cleanupAudioHooks()
    if (ctx) ctx.close().catch(() => {})
    ctx = master = null
    sources = []
    decoded = null
    scheduled = false
  }

  function setSoundUi() {
    const runningAudio = !!ctx && ctx.state === 'running'
    if (masterMuted()) {
      soundButton.textContent = t('intro.unmuteAll')
      soundButton.setAttribute('aria-pressed', 'false')
      soundButton.dataset.hint = 'false'
      soundButton.title = t('intro.turnAllOn')
      return
    }
    soundButton.textContent = t(mute ? 'intro.soundOff' : runningAudio || !ctx ? 'intro.soundOn' : 'intro.tapForSound')
    soundButton.setAttribute('aria-pressed', String(!mute))
    soundButton.dataset.hint = String(!mute && !!ctx && ctx.state !== 'running')
    soundButton.title = t(mute ? 'intro.turnSoundOn' : 'intro.muteSound')
  }

  function applyMute() {
    if (master && ctx) {
      const now = ctx.currentTime
      master.gain.cancelScheduledValues(now)
      master.gain.setTargetAtTime(mute || masterMuted() || document.hidden ? 0 : 1, now, 0.04)
    }
    setSoundUi()
  }

  function stopSources() {
    for (const source of sources) {
      try { source.stop() } catch {}
      try { source.disconnect() } catch {}
    }
    sources = []
  }

  function scheduleBuffer(file, globalStart, duration, gainValue, { loop = false } = {}) {
    const buffer = decoded?.get(file)
    if (!buffer || !ctx || !master) return
    const now = ctx.currentTime
    const elapsed = (performance.now() - startPerf) / 1000
    const end = globalStart + duration
    if (elapsed >= end - 0.02) return
    const started = elapsed >= globalStart
    const when = started ? now : ctx.currentTime + (globalStart - elapsed)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    source.connect(gain).connect(master)
    if (loop) {
      const playDur = buffer.duration
      const offset = started ? ((elapsed - globalStart) % playDur) : 0
      source.loop = true
      gain.gain.setValueAtTime(started ? gainValue : 0, when)
      if (!started) gain.gain.linearRampToValueAtTime(gainValue, when + Math.min(0.5, duration / 3))
      const stopAt = now + (end - elapsed)
      if (stopAt - ctx.currentTime > 0.7) {
        const fade = Math.min(0.5, (stopAt - when) / 2)
        gain.gain.setValueAtTime(gainValue, stopAt - fade)
        gain.gain.linearRampToValueAtTime(0.0001, stopAt)
      }
      source.start(when, offset)
      source.stop(Math.max(when + 0.05, stopAt + 0.04))
    } else {
      const offset = started ? elapsed - globalStart : 0
      if (offset >= buffer.duration) return
      gain.gain.setValueAtTime(gainValue, when)
      source.start(when, offset)
    }
    sources.push(source)
  }

  function scheduleMusic() {
    const buffer = decoded?.get('music.mp3')
    if (!buffer || !ctx || !master) return
    const now = ctx.currentTime
    const elapsed = (performance.now() - startPerf) / 1000
    if (elapsed >= duration - 0.1) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    source.connect(gain).connect(master)
    const offset = clamp(elapsed, 0, Math.max(0, buffer.duration - 0.2))
    const when = now
    const endAt = now + (duration - elapsed)
    const level = 0.52
    gain.gain.setValueAtTime(elapsed < 0.8 ? 0 : level, when)
    if (elapsed < 0.8) gain.gain.linearRampToValueAtTime(level, when + 1.1)
    if (endAt - when > 2.4) {
      gain.gain.setValueAtTime(level, endAt - 2.2)
      gain.gain.linearRampToValueAtTime(0.0001, endAt - 0.08)
    }
    source.start(when, offset)
    source.stop(Math.max(when + 0.03, endAt + 0.06))
    sources.push(source)
  }

  function scheduleAudio() {
    if (!ctx || !decoded || scheduled || !active) return
    if (ctx.state !== 'running') {
      setSoundUi()
      return
    }
    scheduled = true
    setSoundUi()
    scheduleMusic()
    for (const scene of scenes) {
      for (const clip of scene.ambience ?? []) {
        scheduleBuffer(clip.file, scene.start + clip.start, clip.end - clip.start, clip.gain, { loop: clip.loop })
      }
      for (const clip of scene.events ?? []) {
        const buffer = decoded.get(clip.file)
        if (buffer) scheduleBuffer(clip.file, scene.start + clip.at, buffer.duration, clip.gain)
      }
      for (const line of scene.lines) {
        scheduleBuffer(line.file, scene.start + line.start, line.duration, 1.0)
      }
    }
  }

  async function loadAudio() {
    if (!window.AudioContext && !window.webkitAudioContext) return null
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    master = ctx.createGain()
    master.gain.value = mute || masterMuted() || document.hidden ? 0 : 1
    master.connect(ctx.destination)
    decoded = new Map()
    const loading = ctx
    const files = introFiles(scenes)
    for (const file of files) {
      if (ctx !== loading) return
      try {
        let ab = rawCache.get(file)
        if (!ab) {
          const response = await fetch(audioUrl(file))
          if (!response.ok) continue
          ab = await response.arrayBuffer()
          rawCache.set(file, ab)
        }
        decoded?.set(file, await loading.decodeAudioData(ab.slice(0)))
      } catch {}
    }
    if (!active || ctx !== loading) return
    // Try to start immediately (works when opened from a click). If the
    // browser blocks autoplay, the next pointer/key press unlocks it.
    const resume = ctx.resume?.()
    if (resume?.then) {
      resume.then(() => { if (active) scheduleAudio() }).catch(() => setSoundUi())
    }
    if (ctx.state === 'running') scheduleAudio()
    else setSoundUi()
    cleanupAudioHooks()
    unlockAudio = () => {
      if (!active || !ctx) return
      ctx.resume?.().then(() => { if (active) scheduleAudio() }).catch(() => {})
      setSoundUi()
    }
    dialog.addEventListener('pointerdown', unlockAudio)
    dialog.addEventListener('keydown', unlockAudio)
    // Keep in sync if the browser finishes resuming on its own.
    audioTimer = setInterval(() => {
      if (!active) {
        cleanupAudioHooks()
        return
      }
      if (ctx?.state === 'running' && !scheduled) scheduleAudio()
      setSoundUi()
      if (scheduled) cleanupAudioHooks()
    }, 500)
    return ctx
  }

  function sceneAt(time) {
    for (let i = scenes.length - 1; i >= 0; i--) {
      if (time >= scenes[i].start) return i
    }
    return 0
  }

  function resetPlates() {
    for (const img of plateEls) {
      img.classList.remove('active')
      img.style.transform = ''
      img.style.opacity = ''
    }
  }

  function showScene(index, instant = false) {
    if (index === currentScene && !instant) return
    const current = plateEls[index]
    if (instant) resetPlates()
    else {
      plateEls.forEach((img, i) => {
        if (i !== index) img.classList.remove('active')
      })
    }
    // Load only the current and upcoming illustrations, including on replay.
    for (const i of [index, index + 1]) {
      const img = plateEls[i]
      if (img && !img.src) img.src = plateUrl(scenes[i].plate)
    }
    current.classList.add('active')
    currentScene = index
    const scene = scenes[index]
    sceneLabel.textContent = scene.numeral + ' · ' + sceneTitle(scene)
    const showMap = !!scene.map
    mapLayer.hidden = !showMap
    if (showMap) {
      for (const pin of pins) pin.classList.remove('visible')
    }
  }

  function updateFrame(now) {
    if (!active) return
    const elapsed = Math.max(0, (now - startPerf) / 1000)
    const time = Math.min(elapsed, duration)
    const index = sceneAt(time)
    if (index !== currentScene) showScene(index)
    const scene = scenes[index]
    const local = time - scene.start
    const sceneProgress = clamp(local / scene.duration, 0, 1)

    // Slow drift on the active plate. The previous plate keeps its last
    // transform while it fades out underneath.
    const plate = plateEls[index]
    if (plate) {
      const d = scene.drift
      if (reducedMotion()) {
        plate.style.transform = 'scale(1.04)'
      } else {
        const s = d.scale0 + (d.scale1 - d.scale0) * sceneProgress
        const x = d.x0 + (d.x1 - d.x0) * sceneProgress
        const y = d.y0 + (d.y1 - d.y0) * sceneProgress
        plate.style.transform = `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) scale(${s.toFixed(3)})`
      }
    }

    // Subtitles follow each line's own clip.
    let lineIndex = -1
    for (let i = 0; i < scene.lines.length; i++) {
      const line = scene.lines[i]
      if (local >= line.start - 0.2 && local <= line.start + line.duration + 0.32) {
        lineIndex = i
        break
      }
    }
    const lineKey = index * 10 + lineIndex
    if (lineKey !== currentLine) {
      currentLine = lineKey
      if (lineIndex >= 0) {
        caption.textContent = lineText(scene, scene.lines[lineIndex])
        captionWrap.classList.add('visible')
      } else {
        captionWrap.classList.remove('visible')
      }
    }

    if (scene.map) {
      mapLayer.style.transform = plate.style.transform
      const span = Math.max(0.1, scene.mapRouteEnd - scene.mapRouteStart)
      const routeProgress = clamp((local - scene.mapRouteStart) / span, 0, 1)
      for (const path of routePaths) path.style.strokeDashoffset = String(1 - routeProgress)
      for (const pin of pins) {
        const at = Number(pin.dataset.show)
        pin.classList.toggle('visible', local >= at)
      }
    }

    const showTitle = !!scene.titleAt && local >= scene.titleAt
    if (showTitle !== titleShown) {
      titleShown = showTitle
      titleCard.classList.toggle('visible', showTitle)
      titleCard.hidden = false
    }

    progressBar.style.width = (clamp(elapsed / duration, 0, 1) * 100).toFixed(2) + '%'
    progress.setAttribute('aria-valuenow', String(Math.round(clamp(elapsed / duration, 0, 1) * 100)))

    if (elapsed >= duration && !ended) {
      ended = true
      endedState()
      return
    }
    if (!ended) frame = requestAnimationFrame(updateFrame)
  }

  function endedState() {
    captionWrap.classList.remove('visible')
    titleCard.hidden = false
    titleCard.classList.add('visible')
    endPanel.hidden = false
    skipButton.hidden = true
    progressBar.style.width = '100%'
    progress.setAttribute('aria-valuenow', '100')
    mapLayer.hidden = true
    if (ctx && master) {
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.5)
    }
    setTimeout(() => { if (ended) stopSources() }, 1600)
    try { beginButton.focus({ preventScroll: true }) } catch {}
  }

  function startPlayback() {
    ended = false
    titleShown = false
    currentScene = -1
    currentLine = -1
    endPanel.hidden = true
    titleCard.classList.remove('visible')
    titleCard.hidden = true
    skipButton.hidden = false
    captionWrap.classList.remove('visible')
    caption.textContent = ''
    progressBar.style.width = '0%'
    progress.setAttribute('aria-valuenow', '0')
    startPerf = performance.now()
    showScene(0, true)
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(updateFrame)
  }

  function finish() {
    if (!active) return
    active = false
    cancelAnimationFrame(frame)
    stopSources()
    speedDown()
    if (scenes === introScenes) writeSeen()
    if (dialog.open) dialog.close()
    resetPlates()
    captionWrap.classList.remove('visible')
    const callback = onDone
    onDone = null
    callback?.()
  }

  function open({ onClose = null, ending = false } = {}) {
    if (active) return
    scenes = ending ? endingScenes : introScenes
    duration = ending ? endingDuration : introDuration
    plates.replaceChildren()
    plateEls = scenes.map(createPlate)
    const label = t(ending ? 'intro.epilogue' : 'intro.openingStory')
    dialog.setAttribute('aria-label', label)
    progress.setAttribute('aria-label', t('intro.progress', { label }))
    $('storyLabel').textContent = label
    $('skipLabel').textContent = t(ending ? 'intro.skip' : 'intro.skipIntro')
    $('introTitle').textContent = t(ending ? 'intro.timberwatch' : 'intro.bramblewatch', undefined, ending ? 'Timberwatch' : 'Bramblewatch')
    $('storyPrompt').textContent = t(ending ? 'intro.endingPrompt' : 'intro.storyPrompt')
    beginButton.textContent = t(ending ? 'intro.continue' : 'intro.beginWatch')
    active = true
    onDone = onClose
    mute = !readSound()
    if (!dialog.open) dialog.showModal()
    resetPlates()
    startPlayback()
    setSoundUi()
    loadAudio().catch(() => {})
  }

  function replay() {
    if (!active) return
    ended = false
    stopSources()
    speedDown()
    resetPlates()
    startPlayback()
    setSoundUi()
    loadAudio().catch(() => {})
  }

  skipButton.onclick = () => finish()
  beginButton.onclick = () => finish()
  replayButton.onclick = () => replay()
  document.addEventListener('visibilitychange', () => {
    if (active && !ended) applyMute()
  })
  soundButton.onclick = () => {
    if (masterMuted()) {
      unmuteMaster()
      mute = true
    }
    // If sound is on but the browser blocked audio until a gesture, the first
    // click unlocks it instead of muting.
    if (!mute && ctx && ctx.state !== 'running') {
      ctx.resume?.().then(() => { if (active) scheduleAudio() }).catch(() => {})
      setSoundUi()
      return
    }
    mute = !mute
    writeSound(!mute)
    applyMute()
    if (!mute && ctx) {
      ctx.resume?.().then(() => { if (active) scheduleAudio() }).catch(() => {})
    }
  }
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    finish()
  })
  dialog.addEventListener('close', () => {
    if (active) finish()
  })

  function refreshLanguage() {
    const ending = scenes === endingScenes
    const label = t(ending ? 'intro.epilogue' : 'intro.openingStory')
    dialog.setAttribute('aria-label', label)
    progress.setAttribute('aria-label', t('intro.progress', { label }))
    $('storyLabel').textContent = label
    $('skipLabel').textContent = t(ending ? 'intro.skip' : 'intro.skipIntro')
    $('storyPrompt').textContent = t(ending ? 'intro.endingPrompt' : 'intro.storyPrompt')
    beginButton.textContent = t(ending ? 'intro.continue' : 'intro.beginWatch')
    setSoundUi()
    if (plateEls.length) {
      for (const [index, img] of plateEls.entries()) {
        if (img && scenes[index]) img.alt = sceneAlt(scenes[index])
      }
    }
    if (currentScene >= 0 && scenes[currentScene]) showScene(currentScene, true)
    currentLine = -1
  }

  return {
    open,
    close: finish,
    seen: readSeen,
    isOpen: () => active,
    refreshLanguage,
    // Exported for focused tests and future maintenance.
    scenes: introScenes,
    duration: introDuration,
  }
}
