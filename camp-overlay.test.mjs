import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { drawPlayerBars, playerBarColor } from './public/player-bars.js'
import { createCombatSoundTracker, isRoundStart } from './public/combat-audio.js'

const root = fileURLToPath(new URL('.', import.meta.url))
function fakeContext() {
  const calls = []
  const gradient = { addColorStop() {} }
  const ctx = new Proxy({
    calls,
    createLinearGradient() { return gradient },
    measureText(text) { return { width: String(text).length * 6 } },
  }, {
    get(target, key) {
      if (key in target) return target[key]
      return (...args) => { calls.push(String(key)) }
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
  })
  return ctx
}

test('projected Rifleman health bars draw above visible teammates and enemies', () => {
  assert.equal(playerBarColor(0, 0), '#51f8d6')
  assert.equal(playerBarColor(1, 0), '#ff8475')
  const ctx = fakeContext()
  const canvas = { width: 0, height: 0, getContext: () => ctx }
  drawPlayerBars(canvas, [
    { x: 100, y: 120, hp: 68, max: 100, color: '#51f8d6', distance: 8 },
    { x: 220, y: 90, hp: 20, max: 100, color: '#ff8475', distance: 12 },
  ], 640, 360)
  assert.equal(canvas.width, 640)
  assert.equal(canvas.height, 360)
  assert.ok(ctx.calls.includes('clearRect'))
  assert.ok(ctx.calls.includes('strokeText'))
  assert.ok(ctx.calls.includes('fillRect'))
  drawPlayerBars(canvas, [], 640, 360)
  assert.ok(ctx.calls.filter(name => name === 'strokeText').length >= 2)
  const css = readFileSync(root + 'public/styles/camp.css', 'utf8')
  assert.match(css, /#campOverlay\s*\{[^}]*pointer-events:\s*none/s)
  const html = readFileSync(root + 'public/index.html', 'utf8')
  assert.match(html, /<section id="camp"[\s\S]*?<canvas id="campOverlay"/)
  const scene = readFileSync(root + 'public/scene.js', 'utf8')
  assert.match(scene, /function projectPlayerBars\(g, view, camera, pov\)/)
  assert.match(scene, /hasLineOfSight\(g, eye, \{ a: f\.a, b: f\.b, z: base \+ height \* 0\.85 \}\)/)
  assert.match(scene, /return pov \? projectPlayerBars\(g, view, camera, pov\) : null/)
  const client = readFileSync(root + 'public/client.js', 'utf8')
  assert.match(client, /drawPlayerBars\(campOverlay, bars, view\.w, view\.h\)/)
  assert.match(client, /campOverlay\.hidden = false/)
})

test('first-person camp hides the stale overhead labels canvas', () => {
  const css = readFileSync(root + 'public/styles/camp.css', 'utf8')
  assert.match(
    css,
    /body:has\(#camp:not\(\[hidden\]\)\)\s*:is\([^)]*#map[^)]*\)\s*\{[^}]*display:\s*none\s*!important/s,
  )
  const html = readFileSync(root + 'public/index.html', 'utf8')
  assert.ok(html.indexOf('<canvas id="map"') < html.indexOf('<section id="camp"'))
})

test('combat sound tracker plays every team shot, grenade throw and blast once', () => {
  const events = []
  const tracker = createCombatSoundTracker({
    shot: event => events.push(['shot', event]),
    grenadeThrow: event => events.push(['throw', event]),
    grenadeBlast: event => events.push(['blast', event]),
  })
  const g = {
    hero: { player: 1, a: 10, b: 10 },
    party: [],
    camp: { time: 10, shots: [], grenades: [], grenadeBursts: [] },
  }
  tracker.update(g, 1)
  assert.deepEqual(events, [], 'joining mid-battle does not replay old sounds')

  g.camp.time = 11
  g.camp.shots.push({ time: 11, player: 1, team: 0, from: [10, 0.5, 10], to: [20, 0.5, 10] })
  g.camp.shots.push({ time: 11, team: 1, from: [40, 0.5, 12], to: [10, 0.5, 12] })
  tracker.update(g, 1)
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'shot').length, 2, 'local and remote shots both play once')
  assert.ok(events[0][1].gain > events[1][1].gain, 'own shots are louder than distant opponents')

  g.camp.time = 12
  g.camp.shots = g.camp.shots.slice(1)
  g.camp.grenades.push({ id: 7, player: 3, team: 1, a: 30, b: 10 })
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'throw').length, 1)
  assert.ok(events.find(([kind]) => kind === 'throw')[1].gain > 0)
  assert.equal(events.filter(([kind]) => kind === 'shot').length, 2, 'old shots are not replayed')

  g.camp.time = 13
  g.camp.grenades = []
  g.camp.grenadeBursts.push({ a: 30, b: 10, z: 0.08, team: 1, radius: 3.2, life: 8 })
  tracker.update(g, 1)
  g.camp.grenadeBursts[0].life = 7
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'blast').length, 1, 'the same explosion keeps one voice while fading')

  g.camp.time = 1
  g.camp.shots = []
  g.camp.grenadeBursts = []
  tracker.update(g, 1)
  g.camp.time = 2
  g.camp.shots.push({ time: 2, player: 1, team: 0, from: [10, 0.5, 10], to: [15, 0.5, 10] })
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'shot').length, 3, 'a restarted battle plays new shots again')

  const audio = readFileSync(root + 'public/combat-audio.js', 'utf8')
  assert.match(audio, /globalThis\.AudioContext \?\? globalThis\.webkitAudioContext/)
  assert.match(audio, /audio\.shot\?\./)
  assert.match(audio, /audio\.grenadeThrow\?\./)
  assert.match(audio, /audio\.grenadeBlast\?\./)
  assert.match(audio, /return g\?\.range \?\? g\?\.camp \?\? g\?\.greatwood\?\.rifle \?\? g\?\.light \?\? null/)
  const client = readFileSync(root + 'public/client.js', 'utf8')
  assert.match(client, /combatSounds\.update\(g, app\.seat\)/)
  assert.match(client, /window\.addEventListener\('pointerdown', \(\) => soundEffects\.arm\(\)/)
  assert.match(client, /window\.addEventListener\('keydown', \(\) => soundEffects\.arm\(\)/)
})

test('tower defense tracker plays tower fire and creep hit sounds once', () => {
  const events = []
  const tracker = createCombatSoundTracker({
    towerShot: event => events.push(['tower', event]),
    creepHit: event => events.push(['hit', event]),
  })
  const g = {
    hero: { player: 1, a: 10, b: 10 },
    party: [],
    phase: 'play', seed: 4, mode: 'journey', area: 'ravine', depth: 1, world: undefined, frontier: 1,
    tick: 10, hp: 5, width: 31, shots: [],
    units: [{ id: 5, type: 'raider', i: 100, to: 101, p: 0.5, hp: 20, max: 20 }],
  }
  tracker.update(g, 1)
  assert.deepEqual(events, [], 'joining mid-wave does not replay old tower fire or hits')

  g.tick = 11
  g.shots = [{ i: 55, tick: 11, effect: 'ember', from: [10, 10], target: [3, 3], radius: 1.6, life: 4 }]
  g.units[0].hp = 12
  tracker.update(g, 1)
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'tower').length, 1)
  assert.equal(events.find(([kind]) => kind === 'tower')[1].kind, 'ember')
  assert.equal(events.filter(([kind]) => kind === 'hit').length, 1)

  g.tick = 12
  g.shots[0].life = 3
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'tower').length, 1, 'fading shots keep one sound')

  g.tick = 14
  g.shots = [{ i: 55, tick: 14, effect: 'spire', from: [10, 10], target: [3, 3], life: 4 }]
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'tower').length, 2, 'the same tower firing again is a new shot')
  assert.equal(events.filter(([kind]) => kind === 'tower')[1][1].kind, 'spire')

  g.tick = 15
  g.shots = []
  g.units = []
  g.units.push({ id: 6, type: 'raider', i: 101, to: 102, p: 0, hp: 20, max: 20 })
  tracker.update(g, 1)
  assert.equal(events.filter(([kind]) => kind === 'hit').length, 2, 'a killed creep still makes a hit sound')
  assert.equal(events.filter(([kind]) => kind === 'hit')[1][1].gone, true)

  const sim = readFileSync(root + 'public/sim.js', 'utf8')
  assert.match(sim, /g\.shots\.push\(\{\s*i:\s*t\.i,\s*tick:\s*g\.tick,/)
  const audio = readFileSync(root + 'public/combat-audio.js', 'utf8')
  assert.match(audio, /towerShot\(\{ kind = 'bolt'/)
  assert.match(audio, /creepHit\(\{ gain = 1, pan = 0 \}/)
  assert.match(audio, /audio\.towerShot\?\./)
  assert.match(audio, /audio\.creepHit\?\./)
})

test('round start cue triggers once only for the same run moving from plan to play', () => {
  const base = { phase: 'plan', seed: 7, mode: 'journey', area: 'ravine', depth: 1, frontier: 1, branch: undefined }
  assert.equal(isRoundStart(undefined, { ...base, phase: 'play' }), false, 'joining mid-wave is silent')
  assert.equal(isRoundStart({ ...base, area: 'forest' }, { ...base, phase: 'play' }), false, 'a world change is not a round start')
  assert.equal(isRoundStart(base, { ...base, phase: 'plan' }), false)
  assert.equal(isRoundStart(base, { ...base, phase: 'play' }), true)
  assert.equal(isRoundStart({ ...base, phase: 'play' }, { ...base, phase: 'play' }), false)
  assert.equal(isRoundStart({ ...base, phase: 'play' }, { ...base, phase: 'plan' }), false)
  assert.equal(isRoundStart({ ...base, phase: 'lost' }, { ...base, phase: 'play' }), false)
  assert.equal(isRoundStart({ ...base, phase: 'plan' }, { ...base, phase: 'play', epoch: 1 }), true,
    'later waves in the same run start a new round')

  const audio = readFileSync(root + 'public/combat-audio.js', 'utf8')
  assert.match(audio, /roundStart\(\{ gain = 1 \} = \{\}\)/)
  assert.match(audio, /Four low drum hits/)
  assert.match(audio, /\[0\.72, 0\.36, 0\.78, 108, 36\]/)
  assert.match(audio, /from: from \* 0\.55, to: Math\.max\(24, to \* 0\.62\)/)
  assert.doesNotMatch(audio, /587\.33/)
  const client = readFileSync(root + 'public/client.js', 'utf8')
  assert.match(client, /if \(isRoundStart\(previous, snapshot\)\) combatAudio\.roundStart\(\)/)
})

test('range rockets and HE sound once across flight, contact, late join and reset', () => {
  const events = []
  const tracker = createCombatSoundTracker({
    rocketLaunch: () => events.push('launch'),
    rangeBlast: () => events.push('boom'),
    grenadeThrow: () => events.push('throw'),
  })
  const range = { generation: 1, rockets: [{ id: 1 }], rocketBursts: [], grenades: [], grenadeBursts: [] }
  const update = () => tracker.update({ range }, 1)
  update()
  range.rockets.push({ id: 2 })
  update()
  range.rocketBursts = range.rockets.splice(0).map(r => ({ ...r, kind: 'rocket' }))
  update()
  update()
  assert.deepEqual(events, ['launch', 'boom', 'boom'])
  range.rocketBursts.push({ id: 3, kind: 'rocket' })
  range.grenades.push({ id: 4 })
  update()
  range.grenadeBursts.push({ id: 4, kind: 'explosive' })
  update()
  update()
  assert.deepEqual(events.slice(3), ['launch', 'throw', 'boom', 'boom'])
  range.generation++
  range.rocketBursts = []
  update()
  range.rockets.push({ id: 1 })
  update()
  assert.equal(events.at(-1), 'launch')
})
