import assert from 'node:assert/strict'
import { act as rawAct, step, fresh, START } from '../public/game.js'
import { INVENTORY_SIZE } from '../public/config.js'

export function slots(...items) {
  const list = Array(INVENTORY_SIZE).fill(null)
  for (let slot = 0; slot < items.length && slot < INVENTORY_SIZE; slot++) {
    if (items[slot] !== undefined) list[slot] = items[slot]
  }
  return list
}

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

// Legacy Journeys keep the original full roster. Tests reuse this frontier-1
// arena for the early maps while exercising hero mechanics that are unlocked
// in later worlds.
export function heroWorld(area = 'forest', seed) {
  if (area !== 'forest' && area !== 'ravine') throw new Error('Unknown hero arena')
  const g = fresh(area, 1, seed)
  g.mode = 'journey'
  delete g.discovered
  g.firstCamp = area === 'forest' ? 3 : 4
  return g
}
