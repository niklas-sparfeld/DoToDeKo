// Illustrated opening story. A skippable, self-contained HTML sequence with
// locally generated narration, music and sound effects. The visuals are SVG
// plates so they stay sharp on any screen and swap cleanly later.

const $ = id => document.getElementById(id)

export const introScenes = [
  {
    id: 'watchfires',
    numeral: 'I',
    title: 'The Watchfires',
    plate: 'plate-1.svg',
    alt: 'A grandmother and child watch a chain of glowing watchfires across a forest valley at dusk.',
    duration: 6.324,
    drift: { scale0: 1.06, scale1: 1.13, x0: 1.1, y0: 0.4, x1: -1.1, y1: -0.7 },
    lines: [
      { start: 1.8, duration: 3.024, file: 'narration-01.mp3', text: 'My grandmother used to count the watchfires from her window.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 6.324, gain: 0.16, loop: true },
      { file: 'sfx-fire.mp3', start: 0.2, end: 6.324, gain: 0.24, loop: true },
    ],
  },
  {
    id: 'long-night',
    numeral: 'II',
    title: 'The Long Night',
    plate: 'plate-2.svg',
    alt: 'The same tower window at night; the old woman is alone and every watchfire has gone dark.',
    duration: 5.984,
    drift: { scale0: 1.15, scale1: 1.07, x0: -1.2, y0: -0.6, x1: 0.9, y1: 0.5 },
    lines: [
      { start: 1.2, duration: 3.384, file: 'narration-02.mp3', text: 'One night, she said, every light went out at once.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 5.984, gain: 0.22, loop: true },
    ],
    events: [
      { file: 'sfx-bell.mp3', at: 0.2, gain: 0.4 },
    ],
  },
  {
    id: 'hearthstone',
    numeral: 'III',
    title: 'The Hearthstone',
    plate: 'plate-3.svg',
    alt: 'A young explorer lifts a loose hearthstone in a ruined tower and finds old tower drawings and a charcoal rubbing.',
    duration: 12.882,
    drift: { scale0: 1.05, scale1: 1.14, x0: 1.6, y0: 0.8, x1: -1.4, y1: -0.4 },
    lines: [
      { start: 1.4, duration: 3.24, file: 'narration-03.mp3', text: 'Years later, I slept beneath the first of those towers.' },
      { start: 5.19, duration: 6.192, file: 'narration-04.mp3', text: "Beneath a loose hearthstone, I found a carpenter's drawings, and a rubbing of the strange marks on the embers." },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 12.882, gain: 0.12, loop: true },
      { file: 'sfx-fire.mp3', start: 0.1, end: 12.882, gain: 0.3, loop: true },
    ],
    events: [
      { file: 'sfx-ink.mp3', at: 4.95, gain: 0.42 },
    ],
  },
  {
    id: 'old-road',
    numeral: 'IV',
    title: 'The Old Road',
    plate: 'plate-4.svg',
    alt: 'Parchment map of the forest road, with a ravine outpost, fallen observatory, old foundry, sunken road and Timberwatch keep.',
    duration: 12.326,
    drift: { scale0: 1.12, scale1: 1.06, x0: 0, y0: 0.6, x1: 0, y1: -0.6 },
    map: true,
    mapRouteStart: 1.0,
    mapRouteEnd: 10.7,
    lines: [
      { start: 1.3, duration: 2.352, file: 'narration-05.mp3', text: 'So we followed the old road into the forest.' },
      { start: 4.102, duration: 6.624, file: 'narration-06.mp3', text: 'Past the ravine, and the moss-grown pass, through a foundry lost to ivy, toward the keep at the end of the watch.' },
    ],
    pins: [
      { at: 4.2, x: 235, y: 625, label: 'The Ravine', lx: 250, ly: 728 },
      { at: 5.35, x: 500, y: 505, label: 'Mosswood Pass', lx: 500, ly: 420 },
      { at: 6.55, x: 805, y: 390, label: 'Old Foundry', lx: 805, ly: 308 },
      { at: 7.95, x: 1060, y: 545, label: 'Sunken Road', lx: 1060, ly: 648 },
      { at: 9.25, x: 1350, y: 240, label: 'Timberwatch', lx: 1350, ly: 150 },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 12.326, gain: 0.16, loop: true },
    ],
  },
  {
    id: 'wardens',
    numeral: 'V',
    title: 'The Last Wardens',
    plate: 'plate-5.svg',
    alt: 'Rowan the ranger, Vela the mage and Bram the armored Warden sit around a campfire in the forest at night.',
    duration: 13.892,
    drift: { scale0: 1.12, scale1: 1.04, x0: -0.8, y0: 0.5, x1: 0.8, y1: -0.4 },
    lines: [
      { start: 1.4, duration: 2.448, file: 'narration-07.mp3', text: 'On the Sunken Road we met the last Wardens.' },
      { start: 4.348, duration: 7.944, file: 'narration-08.mp3', text: "Rowan of the bow. Vela of the old craft. And Bram, who wore his father's iron on his shoulders." },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 13.892, gain: 0.13, loop: true },
      { file: 'sfx-fire.mp3', start: 0.1, end: 13.892, gain: 0.3, loop: true },
    ],
    events: [
      { file: 'sfx-magic.mp3', at: 5.9, gain: 0.3 },
    ],
  },
  {
    id: 'raiders',
    numeral: 'VI',
    title: 'Raiders on the Road',
    plate: 'plate-6.svg',
    alt: 'Armored raiders carrying torches and red banners march through a dark forest toward the distant keep.',
    duration: 6.3,
    drift: { scale0: 1.06, scale1: 1.15, x0: -1.2, y0: -0.6, x1: 1.1, y1: 0.5 },
    lines: [
      { start: 1.6, duration: 3.0, file: 'narration-09.mp3', text: 'Beyond the canopy, raiders were already on the road.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 6.3, gain: 0.2, loop: true },
      { file: 'sfx-fire.mp3', start: 0.8, end: 6.3, gain: 0.12, loop: true },
    ],
    events: [
      { file: 'sfx-horn.mp3', at: 0.25, gain: 0.26 },
    ],
  },
  {
    id: 'watch-begins',
    numeral: 'VII',
    title: 'The Watch Begins',
    plate: 'plate-7.svg',
    alt: 'At dawn the expedition gathers below a ruined keep as a new watchfire burns on the tower.',
    duration: 11.908,
    drift: { scale0: 1.14, scale1: 1.04, x0: 0.8, y0: 0.6, x1: -0.5, y1: -0.5 },
    titleAt: 6.45,
    lines: [
      { start: 1.8, duration: 2.04, file: 'narration-10.mp3', text: 'The old towers can be raised again.' },
      { start: 4.74, duration: 1.968, file: 'narration-11.mp3', text: 'Tonight, the watch begins anew.' },
    ],
    ambience: [
      { file: 'sfx-wind.mp3', start: 0, end: 11.908, gain: 0.14, loop: true },
      { file: 'sfx-fire.mp3', start: 0.4, end: 11.908, gain: 0.28, loop: true },
    ],
    events: [
      { file: 'sfx-ignite.mp3', at: 0.35, gain: 0.4 },
      { file: 'sfx-bell.mp3', at: 6.55, gain: 0.3 },
    ],
  },
]

let running = 0
for (const scene of introScenes) {
  scene.start = running
  running += scene.duration
}
export const introDuration = running
export const introStorageKey = 'bramblewatch.introSeen'
export const introSoundKey = 'bramblewatch.introSound'

const MAP_ROUTE = 'M215 660 C300 672 342 660 380 640 C438 610 470 578 520 560 C572 532 620 514 690 500 C760 486 790 486 840 500 C906 518 968 548 1030 560 C1090 552 1128 504 1180 430 C1224 366 1280 312 1335 270'

function introFiles() {
  const files = new Set(['music.mp3'])
  for (const scene of introScenes) {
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

export function createIntro({ version = '' } = {}) {
  const dialog = $('storyIntro')
  if (!dialog) return { open() {}, seen: () => true, isOpen: () => false }
  const plates = $('introPlates')
  const mapLayer = $('introMap')
  const mapSvg = mapLayer.querySelector('svg')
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

  // Preload the next plate as soon as the story is opened.
  const plateEls = introScenes.map(scene => {
    const img = document.createElement('img')
    img.className = 'intro-plate'
    img.src = plateUrl(scene.plate)
    img.alt = scene.alt
    img.draggable = false
    img.decoding = 'async'
    plates.append(img)
    return img
  })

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
    soundButton.textContent = mute ? 'Sound off' : runningAudio || !ctx ? 'Sound on' : 'Tap for sound'
    soundButton.setAttribute('aria-pressed', String(!mute))
    soundButton.dataset.hint = String(!mute && !!ctx && ctx.state !== 'running')
    soundButton.title = mute ? 'Turn opening sound on' : 'Mute opening sound'
  }

  function applyMute() {
    if (master && ctx) {
      const now = ctx.currentTime
      master.gain.cancelScheduledValues(now)
      master.gain.setTargetAtTime(mute ? 0 : 1, now, 0.04)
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
    if (elapsed >= introDuration - 0.1) return
    const source = ctx.createBufferSource()
    source.buffer = buffer
    const gain = ctx.createGain()
    source.connect(gain).connect(master)
    const offset = clamp(elapsed, 0, Math.max(0, buffer.duration - 0.2))
    const when = now
    const endAt = now + (introDuration - elapsed)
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
    for (const scene of introScenes) {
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
    master.gain.value = mute ? 0 : 1
    master.connect(ctx.destination)
    decoded = new Map()
    const files = introFiles()
    for (const file of files) {
      try {
        let ab = rawCache.get(file)
        if (!ab) {
          const response = await fetch(audioUrl(file))
          if (!response.ok) continue
          ab = await response.arrayBuffer()
          rawCache.set(file, ab)
        }
        decoded.set(file, await ctx.decodeAudioData(ab.slice(0)))
      } catch {}
    }
    if (!active) return ctx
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
    for (let i = introScenes.length - 1; i >= 0; i--) {
      if (time >= introScenes[i].start) return i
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
    current.classList.add('active')
    currentScene = index
    const scene = introScenes[index]
    sceneLabel.textContent = scene.numeral + ' · ' + scene.title
    const showMap = !!scene.map
    mapLayer.hidden = !showMap
    if (showMap) {
      for (const pin of pins) pin.classList.remove('visible')
    }
  }

  function updateFrame(now) {
    if (!active) return
    const elapsed = Math.max(0, (now - startPerf) / 1000)
    const time = Math.min(elapsed, introDuration)
    const index = sceneAt(time)
    if (index !== currentScene) showScene(index)
    const scene = introScenes[index]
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
        caption.textContent = scene.lines[lineIndex].text
        captionWrap.classList.add('visible')
      } else {
        captionWrap.classList.remove('visible')
      }
    }

    if (scene.map) {
      // Match the plate's contain/cover choice on portrait screens.
      const fit = window.innerWidth < window.innerHeight ? 'xMidYMid meet' : 'xMidYMid slice'
      if (mapSvg.getAttribute('preserveAspectRatio') !== fit) mapSvg.setAttribute('preserveAspectRatio', fit)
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

    progressBar.style.width = (clamp(elapsed / introDuration, 0, 1) * 100).toFixed(2) + '%'
    progress.setAttribute('aria-valuenow', String(Math.round(clamp(elapsed / introDuration, 0, 1) * 100)))

    if (elapsed >= introDuration && !ended) {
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
    sceneLabel.textContent = 'VII · The Watch Begins'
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
    writeSeen()
    if (dialog.open) dialog.close()
    resetPlates()
    captionWrap.classList.remove('visible')
    const callback = onDone
    onDone = null
    callback?.()
  }

  function open({ onClose = null } = {}) {
    if (active) return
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
  soundButton.onclick = () => {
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

  return {
    open,
    close: finish,
    seen: readSeen,
    isOpen: () => active,
    // Exported for focused tests and future maintenance.
    scenes: introScenes,
    duration: introDuration,
  }
}
