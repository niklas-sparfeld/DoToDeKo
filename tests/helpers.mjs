import assert from 'node:assert/strict'
import { act as rawAct, step, START } from '../public/game.js'

export function act(g, command, player = 1) {
  return rawAct(g, command, undefined, player)
}

export function start(g) {
  if (g.phase === 'plan') {
    g.countdown = 1
    step(g)
  }
  assert.equal(g.phase, 'play')
}

// Deploy a character and walk it to the usual starting offset.
export function deployAt(g, type = -1, offset = 6) {
  assert.equal(act(g, { kind: 'deploy', type }), undefined)
  assert.equal(act(g, { kind: 'move', i: START + offset }), undefined)
  for (let n = 0; n < 180 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, START + offset)
  return g
}
