import test from 'node:test'
import assert from 'node:assert/strict'
import { controllerName, playerState } from './public/roster.js'

test('roster status labels dead players with their respawn countdown or pending choice', () => {
  assert.deepEqual(playerState({ dead: true, respawn: 5, online: true }), ['Dead · 5s', 'down'])
  assert.deepEqual(playerState({ dead: true, respawn: 0, online: true }), ['Dead · choosing', 'down'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: true, ready: true }), ['Ready', 'ready'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: false }), ['Away', 'away'])
})

test('controller labels resolve player names, AI seats and fallbacks', () => {
  const roster = [
    { seat: 1, name: 'Mira', bot: false },
    { seat: 2, name: '', bot: false },
    { seat: 3, name: 'AI 3', bot: true },
  ]
  assert.equal(controllerName(roster, 1), 'Mira')
  assert.equal(controllerName(roster, 2), 'Player 2')
  assert.equal(controllerName(roster, 3), 'AI 3')
  assert.equal(controllerName(roster, 9), 'Player 9')
  assert.equal(controllerName(undefined, 1), 'Player 1')
  assert.equal(controllerName(roster, null), '')
})
