import test from 'node:test'
import assert from 'node:assert/strict'
import { initParty, assignRoles, playCompanions, partyAction, requestFor, syncSeats } from './companions.mjs'
import { fresh, step, START } from './public/game.js'
import { act, heroWorld } from './tests/helpers.mjs'

function party(mode, count) {
  const run = { game: mode === 'forest' ? heroWorld('forest', 1) : fresh(mode, 1, 1), serial: 1, sessions: new Set([{ seat: 1 }]) }
  initParty(run)
  for (let i = 0; i < count; i++) partyAction(run, 1, { kind: 'addBot' })
  return run
}

test('syncSeats mirrors connected humans and AI companions into the world', () => {
  const run = party('forest', 2)
  run.sessions.add({ seat: 4 })
  syncSeats(run)
  assert.deepEqual(run.game.seats, { humans: [1, 4], bots: [2, 3] })
  run.sessions.delete([...run.sessions][0])
  run.bots.delete(2)
  syncSeats(run)
  assert.deepEqual(run.game.seats, { humans: [4], bots: [3] })
})

test('live builders let humans lead, wait for queued orders and extend their wall', () => {
  const run = party('forest', 4), g = run.game
  act(g, { kind: 'deploy', type: -1 })
  playCompanions(run)
  assert.equal(g.towers.length, 0)
  assert.equal(act(g, { kind: 'build', i: START + 25 }), undefined)
  assert.equal(act(g, { kind: 'build', i: START + 24, queue: true }), undefined)
  const gold = g.gold
  for (let i = 0; i < 20; i++) playCompanions(run)
  assert.equal(g.gold, gold)
  step(g)
  assert.equal(g.towers.length, 2)
  for (let i = 0; i < 20; i++) playCompanions(run)
  const extension = g.towers[2]
  assert.equal(extension.owner, 5)
  assert.ok([START + 23, START + 26].includes(extension.i))
  assert.ok(g.gold > 0)
})

test('campaign companions follow destination unlocks and checkpoint replay', () => {
  const earlyRun = {
    game: fresh('journey', 1, 1, 'normal', undefined, 'old-foundry'),
    serial: 1, sessions: new Set([{ seat: 1 }]),
  }
  initParty(earlyRun)
  for (let i = 0; i < 2; i++) partyAction(earlyRun, 1, { kind: 'addBot' })
  act(earlyRun.game, { kind: 'deploy', type: -1 })
  playCompanions(earlyRun)
  assignRoles(earlyRun)
  assert.deepEqual(earlyRun.game.party.map(h => h.type), [-1, -1, -1])

  const run = {
    game: fresh('journey', 1, 1, 'normal', undefined, 'sunken-road'),
    serial: 1, sessions: new Set([{ seat: 1 }]),
  }
  const g = run.game
  initParty(run)
  for (let i = 0; i < 2; i++) partyAction(run, 1, { kind: 'addBot' })
  act(g, { kind: 'deploy', type: -1 })
  playCompanions(run)
  assignRoles(run)
  assert.deepEqual(g.party.map(h => h.type), [-1, 0, 1])
  g.phase = 'lost'
  assert.equal(act(g, { kind: 'reset' }), undefined)
  assignRoles(run)
  assert.deepEqual(g.party.map(h => h.type), [-1, 0, 1])
})

test('AI handoff preserves characters and gives the former builder an active companion', () => {
  const run = party('forest', 1), g = run.game
  act(g, { kind: 'deploy', type: -1 })
  playCompanions(run)
  const [builder, hero] = g.party
  const before = structuredClone(hero)
  assert.equal(partyAction(run, 1, { kind: 'swapRole', target: 2, type: 0 }), undefined)
  assignRoles(run)
  assert.deepEqual(hero, { ...before, player: 1 })
  assert.equal(builder.player, 2)
  for (let i = 0; i < 150; i++) {
    playCompanions(run)
    step(g)
  }
  assert.ok(g.towers.some(t => t.owner === 2))
})

test('an expired or stale request never transfers control', () => {
  const run = party('forest', 0)
  run.sessions.add({ seat: 2 })
  act(run.game, { kind: 'deploy', type: -1 })
  act(run.game, { kind: 'deploy', type: 0 }, 2)
  const request = () => partyAction(run, 1, { kind: 'swapRole', target: 2, type: 0 })
  assert.equal(request(), undefined)
  run.swaps.get(2).expires = 0
  assert.equal(requestFor(run, 2), undefined)
  assert.equal(request(), undefined)
  act(run.game, { kind: 'redeploy' }, 2)
  act(run.game, { kind: 'deploy', type: 1 }, 2)
  assert.equal(partyAction(run, 2, { kind: 'answerSwap', target: 1, accept: true }), 'Request expired')
  assert.equal(run.game.party[0].player, 1)
})

test('hero companions split targets and converge on a ping', () => {
  const run = party('forest', 2), g = run.game
  act(g, { kind: 'deploy', type: -1 })
  assignRoles(run)
  act(g, { kind: 'start' })
  g.units = [2, 11].map(id => ({
    id, i: START + id, to: START + id + 1, p: 0, hp: 100, max: 100, type: 'runner',
  }))
  playCompanions(run)
  const targets = () => g.party.slice(1).map(h => h.target)
  assert.deepEqual(targets(), [11, 2])
  act(g, { kind: 'ping', a: 2, b: 10 })
  for (let i = 0; i < 5; i++) playCompanions(run)
  assert.deepEqual(targets(), [2, 2])
})

test('hero companions leave shielded officers to raiders and answer the winch', () => {
  const run = party('forest', 2), g = run.game
  act(g, { kind: 'deploy', type: -1 })
  assignRoles(run)
  act(g, { kind: 'start' })
  const raider = { id: 20, i: START + 20, to: START + 21, p: 0, hp: 100, max: 100, type: 'runner' }
  const officer = {
    id: 21, i: START + 22, to: START + 22, p: 0, hp: 100, max: 100,
    type: 'guard', task: 'officer', warded: true,
  }
  const targets = () => g.party.slice(1).map(h => h.target)
  const runBots = () => { for (let i = 0; i < 5; i++) playCompanions(run) }
  g.units = [officer, raider]
  runBots()
  assert.deepEqual(targets(), [20, 20])
  g.units = [officer]
  for (const h of g.party.slice(1)) h.target = null
  runBots()
  assert.deepEqual(targets(), [null, null])
  officer.warded = false
  runBots()
  assert.deepEqual(targets(), [21, 21])
})
