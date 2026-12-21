import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { reach } from './tests/journey.mjs'
import { act } from './tests/helpers.mjs'
import { cell, W, sectorStart, sectorEnd, x, y } from './public/world.js'
import { station } from './public/units.js'
import { topAt } from './public/voxel-world.js'
import { rifleRadius, surface } from './public/camp-map.js'
import { stepLength } from './public/pathing.js'
import { waveSize } from './public/config.js'
import { RIFLE_SKILLS } from './public/rifle-skills.js'

const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false }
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
function skill(g, player, slot, yaw = 0, pitch = 0) {
  return act(g, { kind: 'rangerSkill', slot, yaw, pitch }, player)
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
function road(g) {
  const out = [sectorStart(g)]
  for (let n = 0; n < g.width * 21; n++) {
    const at = out.at(-1)
    if (at === sectorEnd(g)) break
    const next = g.next[at]
    if (!Number.isInteger(next) || next < 0 || next === at || out.includes(next)) break
    out.push(next)
  }
  return out
}
function roadDistance(g, route, u) {
  const distance = [0]
  for (let i = 1; i < route.length; i++)
    distance.push(distance[i - 1] + stepLength(route[i - 1], route[i], g.width))
  const i = route.indexOf(u.i)
  return distance[i] + (u.p ?? 0) * (distance[i + 1] - distance[i])
}

test('Trip Mine arms, throws a duellist, recharges and ignores allies and jumpers', () => {
  const g = battle(), [actor] = g.party
  const enemy = g.party.find(f => f.team !== actor.team)
  const ally = g.party.find(f => f !== actor && f.team === actor.team)
  placeFighter(g, actor, 20, 10)
  placeFighter(g, enemy, 24, 10)
  assert.equal(skill(g, 1, 0), undefined)
  assert.equal(actor.mineCharges, 1)
  assert.equal(actor.mineCool, RIFLE_SKILLS.mine.recharge)
  assert.equal(g.camp.mines.length, 1)
  assert.equal(skill(g, 1, 0), undefined)
  assert.equal(actor.mineCharges, 0)
  assert.equal(g.camp.mines.length, 2)
  assert.equal(skill(g, 1, 0), 'Trip Mine recharging')
  // An ally can stand on an armed pan safely.
  placeFighter(g, ally, 20, 10)
  ticks(g, RIFLE_SKILLS.mine.arm)
  assert.equal(g.camp.mines.every(m => m.arm === 0), true)
  assert.equal(ally.hp, 100)
  assert.equal(g.camp.mines.length, 2)
  // Jumping over the pan clears it; landing on it triggers the first pan.
  placeFighter(g, enemy, 20.25, 10, { z: g.camp.mines[0].z + 0.5, grounded: false, vz: 0 })
  step(g)
  assert.equal(enemy.hp, 100)
  assert.equal(g.camp.mines.length, 2)
  placeFighter(g, enemy, 20.25, 10)
  step(g)
  assert.equal(enemy.hp, 80)
  assert.equal(g.camp.mines.length, 1)
  assert.ok(enemy.a > 22, 'the duellist is thrown two tiles away')
  // Recharge returns one charge after 12 seconds.
  ticks(g, RIFLE_SKILLS.mine.recharge)
  assert.equal(actor.mineCharges, 1)
})

test('Trip Mine push respects cover and uses the normal mark multiplier', () => {
  const g = battle(), [actor] = g.party
  const enemy = g.party.find(f => f.team !== actor.team)
  placeFighter(g, actor, 19.2, 7)
  placeFighter(g, enemy, 23, 7)
  assert.equal(skill(g, 1, 0), undefined)
  ticks(g, RIFLE_SKILLS.mine.arm)
  enemy.markTicks = 20
  enemy.markTeam = actor.team
  placeFighter(g, enemy, 18.85, 7)
  step(g)
  assert.equal(enemy.hp, 76, '20 damage becomes 24 while marked')
  assert.ok(enemy.a > 18.4 && enemy.a < 18.95, 'the camp crate stops the push')
})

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

test('save and restore preserve mines and grenades in flight', () => {
  const g = battle(), [actor] = g.party
  buy(g, 1, 'explosive')
  placeFighter(g, actor, 20, 10)
  assert.equal(skill(g, 1, 0), undefined)
  assert.equal(throwSelected(g, 1, -Math.PI / 2, 0.2), undefined)
  ticks(g, 3)
  const copy = fresh()
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.deepEqual(copy.camp.mines, g.camp.mines)
  assert.deepEqual(copy.camp.grenades, g.camp.grenades)
  ticks(g, 80)
  ticks(copy, 80)
  assert.deepEqual(copy.camp.mines, g.camp.mines)
  assert.deepEqual(copy.camp.grenades, g.camp.grenades)
  assert.deepEqual(copy.camp.grenadeBursts, g.camp.grenadeBursts)
})

test('retired flare and free grenade cooldown fields clear on restore', () => {
  const g = battle(), [actor] = g.party
  placeFighter(g, actor, 20, 10)
  actor.grenadeCool = 123
  actor.flareCool = 123
  g.camp.flares = [{ ticks: 4 }]
  g.camp.flareBursts = [{ a: 20, b: 10, z: 0, life: 4, team: 0 }]
  const restored = fresh()
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  const migrated = restored.party[0]
  assert.equal(migrated.grenadeCool, undefined)
  assert.equal(migrated.flareCool, undefined)
  assert.equal(restored.camp.grenades.length, 0)
  assert.equal(restored.camp.grenadeBursts.length, 0)
  assert.equal(restored.camp.flares, undefined)
  assert.equal(restored.camp.flareBursts, undefined)
})

test('Halyards Trip Mine pushes a road marcher two tiles back along its route', () => {
  const g = reach(7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  const ranger = g.party.find(h => h.player === 2)
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  g.units = []
  g.spawned = waveSize(g)
  const route = road(g)
  const mineTile = route[3], startTile = route[4]
  placeFighter(g, ranger, x(mineTile, g.width), y(mineTile, g.width), { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
  const u = { id: 9001, i: startTile, to: g.next[startTile], p: 0, type: 'raider', hp: 128, max: 128, attack: 16, pause: 9999 }
  g.units.push(u)
  assert.equal(skill(g, 2, 0), undefined)
  ticks(g, RIFLE_SKILLS.mine.arm)
  assert.equal(g.light.mines.length, 1)
  const before = roadDistance(g, route, u)
  u.i = mineTile
  u.to = g.next[mineTile]
  u.p = 0
  const from = roadDistance(g, route, u)
  step(g)
  assert.equal(u.hp, 108)
  assert.equal(g.light.mines.length, 0)
  assert.equal(route.indexOf(u.i) >= 0, true)
  const after = roadDistance(g, route, u)
  assert.ok(Math.abs((from - after) - 2) < 1e-6, 'the marcher moves exactly two path tiles backwards')
  assert.ok(after < before)
})

test('road pushback clamps at the spawn and ignores structures', () => {
  const g = reach(7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  const ranger = g.party.find(h => h.player === 2)
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  quietFillers(g)
  g.units = []
  g.spawned = waveSize(g)
  const route = road(g)
  const start = route[0], nearStart = route[1]
  placeFighter(g, ranger, x(nearStart, g.width), y(nearStart, g.width), { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
  const u = { id: 9002, i: start, to: g.next[start], p: 0, type: 'raider', hp: 128, max: 128, attack: 16, pause: 9999 }
  g.units.push(u)
  assert.equal(skill(g, 2, 0), undefined)
  ticks(g, RIFLE_SKILLS.mine.arm)
  u.i = nearStart
  u.to = g.next[nearStart]
  u.p = 0
  // A structure beside the trigger is never treated as a marcher and is not moved.
  const tower = { id: 9003, i: nearStart, to: nearStart, p: 0, structure: 'Tower', type: 'raider', hp: 100, max: 100, locked: true }
  g.units.push(tower)
  step(g)
  assert.equal(u.i, start)
  assert.equal(u.p, 0)
  assert.equal(tower.i, nearStart)
  assert.equal(g.light.mines.length, 0)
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

test('standard bearers and Ferry Bell lane creeps trigger the same Trip Mine', () => {
  // Halyards standard bearer: pushed away from the pan and resumes its task.
  {
    const g = reach(7)
    assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
    const ranger = g.party.find(h => h.player === 2)
    assert.equal(act(g, { kind: 'start' }, 1), undefined)
    g.units = []
    g.spawned = waveSize(g)
    const site = g.light.sites[0]
    const ba = site.a + 3, bb = site.b + 3
    placeFighter(g, ranger, ba + 2, bb, { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
    const bearer = {
      ...station(cell(ba, bb, g.width), g.width), type: 'guard', id: 9005, hp: 99, max: 99,
      task: 'bearer', goal: site.name, team: 1, z: topAt(g, ba, bb, rifleRadius), yaw: 0, ready: 0,
    }
    g.units.push(bearer)
    assert.equal(skill(g, 2, 0), undefined)
    ticks(g, RIFLE_SKILLS.mine.arm)
    const m = g.light.mines[0]
    bearer.a = m.a
    bearer.b = m.b
    bearer.i = cell(m.a, m.b, g.width)
    bearer.to = bearer.i
    const old = [bearer.a, bearer.b]
    step(g)
    assert.equal(bearer.hp, 84, 'guard armour reduces the 20 physical damage')
    assert.equal(bearer.task, 'bearer')
    assert.ok(Math.hypot(bearer.a - old[0], bearer.b - old[1]) > 1.2, 'the bearer is thrown away from the pan')
    assert.equal(g.light.mines.length, 0)
  }
  // Ferry Bell lane creep: pushed back toward its own spawn.
  {
    const g = reach(8)
    assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
    const ranger = g.party.find(h => h.player === 2)
    assert.equal(act(g, { kind: 'start' }, 1), undefined)
    const u = {
      ...station(cell(14.5, 9.4, g.width), g.width), type: 'raider', id: 9006, hp: 36, max: 36,
      a: 14.5, b: 9.4, i: cell(14.5, 9.4, g.width), to: cell(14.5, 9.4, g.width), stun: 99,
    }
    g.units.push(u)
    placeFighter(g, ranger, 13, 9.4, { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
    assert.equal(skill(g, 2, 0), undefined)
    ticks(g, RIFLE_SKILLS.mine.arm)
    u.a = g.light.mines[0].a
    u.b = g.light.mines[0].b
    u.i = u.to = cell(u.a, u.b, g.width)
    step(g)
    assert.ok(u.a <= 11.1 && u.a >= 10.9, 'the lane creep is moved two tiles back')
    assert.equal(u.hp, 16)
  }
})
