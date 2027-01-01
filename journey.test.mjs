import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START } from './public/game.js'
import { rules, waveSize } from './public/config.js'
import { act, start } from './tests/helpers.mjs'

const play = act

function siege(g) {
  assert.equal(play(g, { kind: 'deploy' }), undefined)
  start(g)
  const h = g.party[0]
  for (let n = 0; n < 20000 && !g.camp && g.phase === 'play'; n++) {
    if (!h.respawn) {
      if ((h.points ?? 0) > 0)
        for (const slot of [0, 1, 2, 3]) if (!play(g, { kind: 'learn', slot })) break
      const u = g.units.filter(u => !u.locked).sort((a, b) => b.a - a.a)[0]
      if (u && h.target !== u.id) play(g, { kind: 'attack', id: u.id })
      if (u && h.a - u.a < 6)
        for (const slot of [0, 1, 2, 3]) play(g, { kind: 'cast', slot, i: u.i, a: u.a, b: u.b })
    }
    step(g)
  }
}

test('practice modes stay in the selected area and defense scales past the last wave', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy' })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  start(g)
  step(g)
  assert.equal(g.area, 'forest')
  assert.ok(g.units[0].hp > rules.wave.enemies.raider.hp)
  assert.ok(play(g, { kind: 'mode', mode: 'missing' }))
  assert.equal(play(g, { kind: 'mode', mode: 'ruins' }), undefined)
  const seed = g.seed
  siege(g)
  assert.equal(g.mode, 'endless')
  assert.equal(g.area, 'ruins')
  assert.equal(g.depth, 2)
  assert.notEqual(g.seed, seed)
})

test('queued local walks retain precise targets and can be interrupted', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  const [h] = g.party
  start(g)
  const targetA = 11.2
  const there = { kind: 'move', i: START + 11, a: targetA, b: 10.1 }
  assert.equal(play(g, there), undefined)
  for (let n = 0; n < 8; n++) step(g)
  assert.equal(play(g, { kind: 'move', i: START + 25 }), undefined)
  for (let n = 0; n < 60; n++) step(g)
  assert.equal(h.i, START + 25)
  assert.equal(play(g, there), undefined)
  assert.equal(play(g, { kind: 'move', i: START + 4, queue: true }), undefined)
  let visited = false
  for (let n = 0; n < 600; n++) {
    step(g)
    if (h.a === targetA && h.b === 10.1) visited = true
  }
  assert.ok(visited)
  assert.equal(h.i, START + 4)
  assert.equal(h.orders.length, 0)
})

test('builders walk from the keep to a distant Spire site in Mosswood', () => {
  const g = fresh('journey', 1, 1, 'normal', undefined, 'mosswood-pass')
  assert.equal(g.standalone, 'mosswood-pass')
  assert.equal(g.area, 'forest')
  play(g, { kind: 'deploy', type: -1 })
  const i = START + 17
  assert.equal(play(g, { kind: 'build', type: 2, i }), undefined)
  for (let n = 0; n < rules.wave.countdown && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0]?.i, i)
  assert.equal(g.towers[0].type, 2)
})
