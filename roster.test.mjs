import test from 'node:test'
import assert from 'node:assert/strict'
import {
  characterKind, characterLabel, characterTitle, controllerName, memberKind, overviewLabel, playerState,
} from './public/roster.js'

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

test('personal crew and shared Wardens get distinct ownership labels', () => {
  const roster = [
    { seat: 1, name: 'Mira', bot: false },
    { seat: 2, name: '', bot: false },
    { seat: 3, name: 'AI 3', bot: true },
  ]
  assert.equal(characterKind(-1), 'crew')
  assert.equal(characterKind('ranger'), 'crew')
  assert.equal(characterKind(0), 'warden')
  assert.equal(characterKind(undefined), null)
  assert.equal(characterTitle(-1), 'Builder')
  assert.equal(characterTitle('ranger'), 'Rifleman')
  assert.equal(characterTitle(0), 'Rowan')
  assert.deepEqual(characterLabel({ type: -1, player: 1 }, roster, true), {
    kind: 'crew', title: 'Builder', controller: 'You', level: null,
  })
  assert.deepEqual(characterLabel({ type: 0, player: 3, level: 4 }, roster, false), {
    kind: 'warden', title: 'Rowan', controller: 'AI 3', level: 4,
  })
  assert.equal(overviewLabel({ type: 'ranger', player: 1 }, roster, true), 'Rifleman · You')
  assert.equal(overviewLabel({ type: 0, player: 3, level: 4 }, roster, false), 'Rowan · AI 3')
})

test('roster member kind uses server metadata and falls back to the role name', () => {
  assert.equal(memberKind({ role: 'Rowan', kind: 'warden' }), 'warden')
  assert.equal(memberKind({ role: 'Builder', kind: 'crew' }), 'crew')
  assert.equal(memberKind({ role: 'Watching', kind: null }), null)
  assert.equal(memberKind({ role: 'Rowan' }), 'warden')
  assert.equal(memberKind({ role: 'Rifleman' }), 'crew')
  assert.equal(memberKind({ role: 'Builder' }), 'crew')
  assert.equal(memberKind(null), null)
})
