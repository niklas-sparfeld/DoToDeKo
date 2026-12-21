import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { act, start } from './tests/helpers.mjs'
import { rules, difficultyAvailable, difficultyAttack, difficultyStats, waveScale } from './public/config.js'
import { onward } from './public/state.js'

const EXPECTED = {
  easy: [0.9, 0.9],
  normal: [1.15, 1.15],
  hard: [1.5, 1.5],
  brutal: [2, 2],
  nightmare: [2.8, 2.8],
}

test('five difficulty levels scale enemy health and attack', () => {
  assert.deepEqual(Object.keys(rules.wave.difficulties), Object.keys(EXPECTED))
  for (const [key, [health, attack]] of Object.entries(EXPECTED)) {
    assert.equal(rules.wave.difficulties[key].health, health)
    assert.equal(rules.wave.difficulties[key].attack, attack)
    const g = fresh('forest', 1, 6, key)
    assert.equal(difficultyStats(g).health, health)
    assert.equal(difficultyAttack(g), attack)
    assert.equal(waveScale(g).healthScale, health * rules.wave.areaHealth.forest)
    assert.equal(g.difficulty, key)
  }
})

test('difficulty can be chosen before the first wave of each new world and then locks', () => {
  const g = fresh('journey', 1, 6, 'normal')
  assert.equal(difficultyAvailable(g), true)
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'brutal' }), undefined)
  assert.equal(g.difficulty, 'brutal')
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'impossible' }), 'Unknown difficulty')
  act(g, { kind: 'start' })
  assert.equal(g.phase, 'play')
  assert.equal(difficultyAvailable(g), false)
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'nightmare' }), 'Difficulty locked for this world')
  onward(g)
  assert.equal(g.phase, 'plan')
  assert.equal(difficultyAvailable(g), true, 'the next frontier can choose again')
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'nightmare' }), undefined)
  assert.equal(g.difficulty, 'nightmare')
})

test('a new Endless world can choose difficulty independently', () => {
  const g = fresh('endless', 1, 6, 'easy', 'forest')
  assert.equal(difficultyAvailable(g), true)
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'hard' }), undefined)
  assert.equal(g.difficulty, 'hard')
  act(g, { kind: 'start' })
  assert.equal(difficultyAvailable(g), false)
  g.wave = rules.wave.forest.length - 1
  g.spawned = 0
  g.units = []
  onward(g)
  assert.equal(difficultyAvailable(g), true)
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'brutal' }), undefined)
  assert.equal(g.difficulty, 'brutal')
})

test('the client shows a difficulty chooser at each new world start', () => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const client = readFileSync(new URL('./public/client.js', import.meta.url), 'utf8')
  const module = readFileSync(new URL('./public/difficulty.js', import.meta.url), 'utf8')
  assert.match(html, /id="difficulty"/)
  assert.match(html, /id="difficultyChoices"/)
  assert.match(html, /id="difficultyButton"/)
  assert.match(client, /createDifficulty\(app, \{ send: net\.send \}\)/)
  assert.match(module, /difficultyAvailable\(snapshot\)/)
  assert.match(module, /snapshot\.mode, snapshot\.seed, snapshot\.area/)
})

test('spawned enemies use the selected attack multiplier', () => {
  for (const key of ['easy', 'normal', 'nightmare']) {
    const g = fresh('journey', 1, 6, key)
    start(g)
    g.units = []
    g.spawned = 0
    step(g)
    assert.ok(g.units.length > 0)
    const base = rules.wave.enemies[g.units[0].type]
    const expected = Math.max(1, Math.round(base.attack * waveScale(g).areaScale * EXPECTED[key][1]))
    assert.equal(g.units[0].attack, expected)
  }
})

test('changing difficulty preserves the reveal checkpoint through save and retry', () => {
  const g = fresh('journey', 1, 6)
  const { gold, countdown } = g
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  step(g)
  g.gold -= 10
  assert.equal(act(g, { kind: 'difficulty', difficulty: 'hard' }), undefined)
  start(g)
  const restored = {}
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  restored.phase = 'lost'
  assert.equal(act(restored, { kind: 'reset' }), undefined)
  assert.equal(restored.difficulty, 'hard')
  assert.equal(restored.gold, gold)
  assert.equal(restored.countdown, countdown)
  assert.equal(restored.party[0].type, -1)
})
