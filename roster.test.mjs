import test from 'node:test'
import { resourceSlots } from './public/hud.js'
import { fresh } from './public/game.js'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  battleState, characterKind, characterTitle, controllerName, inventoryEntries, memberKind,
  playerState, slotSummary,
} from './public/roster.js'

test('roster status labels dead players with their respawn countdown or pending choice', () => {
  assert.deepEqual(playerState({ dead: true, respawn: 5, online: true }), ['Besiegt · 5s', 'down'])
  assert.deepEqual(playerState({ dead: true, respawn: 0, online: true }), ['Besiegt · Auswahl', 'down'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: true, ready: true }), ['Bereit', 'ready'])
  assert.deepEqual(playerState({ dead: false, respawn: 0, online: false }), ['Abwesend', 'away'])
})

test('battle dashboard status labels alive, respawning, downed and undeployed players', () => {
  assert.deepEqual(battleState({ deployed: true, online: true, dead: false, respawn: 0, role: 'Rowan' }), ['Lebendig', 'alive'])
  assert.deepEqual(battleState({ deployed: true, online: true, dead: true, respawn: 4, role: 'Rowan' }), ['Respawn · 4s', 'down'])
  assert.deepEqual(battleState({ deployed: true, online: true, dead: true, respawn: 0, role: 'Rowan' }), ['Besiegt · Auswahl', 'down'])
  assert.deepEqual(battleState({ deployed: false, online: true, dead: false, respawn: 0, role: 'Watching' }), ['Nicht eingesetzt', 'away'])
  assert.deepEqual(battleState({ deployed: false, online: true, dead: false, respawn: 0, waiting: true }), ['Wartet', 'away'])
})

test('the gold panel contains the personal and team building counters and seat dots', () => {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const panel = html.match(/^([ \t]*)<div class="panel resources"[^>]*>([\s\S]*?)^\1<\/div>/m)?.[2]
  assert.ok(panel)
  for (const id of ['gold', 'hp', 'hearts', 'builds', 'buildsYou', 'buildsTeam', 'youCharges', 'charges', 'buildDots', 'buildsBreakdown']) {
    const attr = 'id="' + id + '"'
    assert.equal(html.split(attr).length - 1, 1, id)
    assert.ok(panel.includes(attr), id + ' belongs beside gold')
  }
  assert.doesNotMatch(panel, /id="players"/)
  assert.doesNotMatch(panel, /id="buildsTeam"[^>]*hidden/)
  const hud = readFileSync(new URL('./public/hud.js', import.meta.url), 'utf8')
  assert.doesNotMatch(hud, /\$\('buildsTeam'\)\.hidden\s*=/, 'keep the team counter visible in every building mode')
  assert.equal(slotSummary({ used: 3, cap: 7, queued: 1, team: { used: 5, cap: 20 } }), '3/7 · Team 5/20')
})

test('dashboard summarizes tower slots and normalized Warden items', () => {
  assert.equal(slotSummary({ used: 2, cap: 5 }), '2 / 5')
  assert.equal(slotSummary(null), null)
  assert.equal(slotSummary({ used: 0 }), null)
  assert.equal(inventoryEntries(null), null)
  const items = inventoryEntries([1, null, 2, 0])
  assert.equal(items.length, 4)
  assert.equal(items[0].name, 'Fang')
  assert.equal(items[1], null)
  assert.equal(items[2].name, 'Prism')
  assert.equal(items[3], null)
})

test('controller labels resolve player names, AI seats and fallbacks', () => {
  const roster = [
    { seat: 1, name: 'Mira', bot: false },
    { seat: 2, name: '', bot: false },
    { seat: 3, name: 'AI 3', bot: true },
  ]
  assert.equal(controllerName(roster, 1), 'Mira')
  assert.equal(controllerName(roster, 2), 'Spieler 2')
  assert.equal(controllerName(roster, 3), 'AI 3')
  assert.equal(controllerName(roster, 9), 'Spieler 9')
  assert.equal(controllerName(undefined, 1), 'Spieler 1')
  assert.equal(controllerName(roster, null), '')
})

test('personal crew and shared Wardens get distinct kinds and titles', () => {
  assert.equal(characterKind(-1), 'crew')
  assert.equal(characterKind('ranger'), 'crew')
  assert.equal(characterKind(0), 'warden')
  assert.equal(characterKind(undefined), null)
  assert.equal(characterTitle(-1), 'Baumeister')
  assert.equal(characterTitle('ranger'), 'Schütze')
  assert.equal(characterTitle(0), 'Rowan')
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

test('gold panel counts the whole team in Journey and Endless, including reservations from other seats', () => {
  for (const g of [fresh('journey', 1, 7), fresh('endless', 1, 7, 'normal', 'forest')]) {
    g.party = [{ player: 1, type: 0 }, { player: 2, type: -1, orders: [{ kind: 'build', planned: true, i: 18 }] }]
    g.towers = [{ owner: 1, i: 17 }]
    const slots = resourceSlots(g)
    assert.equal(slots.scope.active, true)
    assert.deepEqual(slots.rows.map(row => [row.used, row.cap]), [[1, 10], [1, 10]])
    assert.deepEqual([slots.team.built, slots.team.reserved, slots.team.used, slots.team.cap], [1, 1, 2, 20])
  }
})
