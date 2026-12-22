import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { reach } from './tests/journey.mjs'
import { act } from './tests/helpers.mjs'
import { cell } from './public/world.js'
import { rifleRadius, surface } from './public/camp-map.js'
import { waveSize } from './public/config.js'
import { RIFLE_SKILLS } from './public/rifle-skills.js'

function battle(players = 10) {
  const g = fresh('camp', 1, 7)
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  return g
}
function ticks(g, n) { for (let i = 0; i < n; i++) step(g) }
function placeFighter(g, f, a, b, extra = {}) {
  Object.assign(f, { a, b, i: cell(a, b, g.width), to: cell(a, b, g.width), z: surface(g, a, b, rifleRadius), vz: 0, grounded: true, ...extra })
}
function buy(g, player, item) {
  assert.equal(act(g, { kind: 'buy', item }, player), undefined)
}
function throwSelected(g, player, yaw = 0, pitch = 0) {
  const actor = g.party.find(p => p.player === player)
  assert.equal(act(g, { kind: 'select', slot: 4 }, player), undefined)
  assert.equal(act(g, { kind: 'rangerTrigger', down: true, yaw, pitch }, player), undefined)
  return act(g, { kind: 'rangerTrigger', down: false, yaw, pitch, press: actor.pressId }, player)
}
function quietFillers(g) {
  for (const f of g.light?.fillers ?? []) { f.hp = 0; f.respawn = 99999 }
}
test('Explosive throws along the crosshair, bounces and explodes on its fuse', () => {
  const g = battle(), [actor] = g.party
  buy(g, 1, 'explosive')
  placeFighter(g, actor, 19.25, 7)
  assert.equal(throwSelected(g, 1, -Math.PI / 2, 0), undefined)
  assert.equal(actor.grenades.explosive, 0)
  assert.equal(g.camp.grenades.length, 1)
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  assert.equal(g.camp.grenades.length, 1, 'empty slot leaves the current weapon drawn')
  const grenade = g.camp.grenades[0]
  assert.equal(grenade.kind, 'explosive')
  assert.ok(grenade.va < 0, 'thrown toward the crosshair')
  ticks(g, 2)
  assert.ok(grenade.va > 0, 'the camp crate bounces it back')
  assert.ok(grenade.a > 18.5, 'it never crosses the crate')
  ticks(g, RIFLE_SKILLS.explosive.fuse - 2)
  assert.equal(g.camp.grenades.length, 0)
  assert.equal(g.camp.grenadeBursts.length, 1)
})

test('Flash accepts a sky aim without a ground raycast', () => {
  const g = battle(), [actor] = g.party
  buy(g, 1, 'flash')
  placeFighter(g, actor, 20, 10)
  assert.equal(throwSelected(g, 1, -Math.PI / 2, 1.3), undefined)
  assert.equal(actor.grenades.flash, 0)
  const grenade = g.camp.grenades[0]
  assert.equal(grenade.kind, 'flash')
  assert.ok(grenade.vz > 0.4)
  const startZ = grenade.z
  ticks(g, 5)
  assert.ok(grenade.z > startZ)
  ticks(g, RIFLE_SKILLS.flash.fuse - 5)
  assert.equal(g.camp.grenades.length, 0)
  assert.equal(g.camp.grenadeBursts.length, 1)
})

test('Watch Grenade damages exposed hostiles, spares allies and is blocked by cover', () => {
  {
    const g = battle(), [actor] = g.party
    const enemy = g.party.find(f => f.team !== actor.team)
    const ally = g.party.find(f => f !== actor && f.team === actor.team)
    buy(g, 1, 'explosive')
    placeFighter(g, actor, 20, 10)
    placeFighter(g, enemy, 17.5, 10)
    placeFighter(g, ally, 17.5, 10.4)
    assert.equal(throwSelected(g, 1, -Math.PI / 2, -1.3), undefined)
    ticks(g, RIFLE_SKILLS.explosive.fuse)
    const burst = g.camp.grenadeBursts[0]
    assert.ok(Math.hypot(enemy.a - burst.a, enemy.b - burst.b) < RIFLE_SKILLS.grenade.radius)
    assert.equal(enemy.hp, 100 - RIFLE_SKILLS.grenade.damage)
    assert.equal(ally.hp, 100)
    assert.equal(actor.hp, 100)
  }
  {
    const g = battle(), [actor] = g.party
    const enemy = g.party.find(f => f.team !== actor.team)
    buy(g, 1, 'explosive')
    placeFighter(g, actor, 19.25, 7)
    placeFighter(g, enemy, 17.5, 7)
    assert.equal(throwSelected(g, 1, -Math.PI / 2, 0), undefined)
    ticks(g, RIFLE_SKILLS.explosive.fuse)
    const burst = g.camp.grenadeBursts[0]
    assert.ok(Math.hypot(enemy.a - burst.a, enemy.b - burst.b) < RIFLE_SKILLS.grenade.radius)
    assert.equal(enemy.hp, 100, 'the camp crate shields the fighter behind it')
  }
})

test('Watch Grenade kills credit the thrower and post a grenade kill notice', () => {
  const g = battle(), [actor] = g.party
  const enemy = g.party.find(f => f.team !== actor.team)
  buy(g, 1, 'explosive')
  placeFighter(g, actor, 20, 10)
  placeFighter(g, enemy, 17.5, 10, { hp: 40 })
  assert.equal(throwSelected(g, 1, -Math.PI / 2, -1.3), undefined)
  ticks(g, RIFLE_SKILLS.explosive.fuse)
  assert.equal(enemy.hp, 0)
  assert.equal(enemy.respawn, 40)
  const kill = g.notices.find(n => n.kind === 'kill')
  assert.equal(kill?.source, 'grenade')
  assert.equal(kill?.actor, 'Watch Grenade')
})

test('save and restore preserve grenades in flight', () => {
  const g = battle(), [actor] = g.party
  buy(g, 1, 'explosive')
  placeFighter(g, actor, 20, 10)
  assert.equal(throwSelected(g, 1, -Math.PI / 2, 0.2), undefined)
  ticks(g, 3)
  const copy = fresh()
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.deepEqual(copy.camp.grenades, g.camp.grenades)
  ticks(g, 80)
  ticks(copy, 80)
  assert.deepEqual(copy.camp.grenades, g.camp.grenades)
  assert.deepEqual(copy.camp.grenadeBursts, g.camp.grenadeBursts)
})

test('retired flare, grenade cooldown and mine fields clear on restore', () => {
  const g = battle(), [actor] = g.party
  placeFighter(g, actor, 20, 10)
  actor.grenadeCool = 123
  actor.flareCool = 123
  actor.mineCharges = 1
  actor.mineCool = 20
  g.camp.flares = [{ ticks: 4 }]
  g.camp.flareBursts = [{ a: 20, b: 10, z: 0, life: 4, team: 0 }]
  g.camp.mines = [{ id: 1, a: 20, b: 10, z: 0, arm: 4, life: 100 }]
  assert.equal(act(g, { kind: 'rangerSkill', slot: 0 }, 1), 'Invalid action', 'retired skill action is gone')
  const restored = fresh()
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  const migrated = restored.party[0]
  assert.equal(migrated.grenadeCool, undefined)
  assert.equal(migrated.flareCool, undefined)
  assert.equal(migrated.mineCharges, undefined)
  assert.equal(migrated.mineCool, undefined)
  assert.equal(restored.camp.grenades.length, 0)
  assert.equal(restored.camp.grenadeBursts.length, 0)
  assert.equal(restored.camp.flares, undefined)
  assert.equal(restored.camp.flareBursts, undefined)
  assert.equal(restored.camp.mines, undefined)
})

test('Halyards Explosive damages a guard in its blast', () => {
  const g = reach(7)
  g.gold = 500
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  const ranger = g.party.find(h => h.player === 2)
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  quietFillers(g)
  buy(g, 2, 'explosive')
  g.units = []
  g.spawned = waveSize(g)
  placeFighter(g, ranger, 20, 10, { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
  const u = { id: 9004, i: cell(18.5, 10, g.width), to: cell(18.5, 10, g.width), a: 18.5, b: 10, p: 0, type: 'guard', hp: 179, max: 179, attack: 24, pause: 9999 }
  g.units.push(u)
  assert.equal(throwSelected(g, 2, -Math.PI / 2, -1.3), undefined)
  const hp = u.hp
  ticks(g, RIFLE_SKILLS.explosive.fuse)
  assert.equal(u.hp, hp - 38, 'the guard armour reduces the 50 physical damage')
  assert.equal(u.vulnTicks, undefined)
  assert.equal(g.light.grenadeBursts.length, 1)
})
