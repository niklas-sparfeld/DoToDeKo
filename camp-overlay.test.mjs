import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { drawPlayerBars, playerBarColor } from './public/player-bars.js'
import { createCombatSoundTracker } from './public/combat-audio.js'

const root = new URL('.', import.meta.url).pathname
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
  assert.match(audio, /return g\?\.camp \?\? g\?\.greatwood\?\.rifle \?\? g\?\.light \?\? null/)
  const client = readFileSync(root + 'public/client.js', 'utf8')
  assert.match(client, /combatSounds\.update\(g, app\.seat\)/)
  assert.match(client, /window\.addEventListener\('pointerdown', \(\) => combatAudio\.arm\(\)/)
  assert.match(client, /window\.addEventListener\('keydown', \(\) => combatAudio\.arm\(\)/)
})
