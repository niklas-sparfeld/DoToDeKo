import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { onward } from './public/state.js'
import { act } from './tests/helpers.mjs'
import { cell, W, sectorStart, sectorEnd, x, y } from './public/world.js'
import { station } from './public/units.js'
import { topAt } from './public/voxel-world.js'
import { eyeOf, rifleRadius, surface } from './public/camp-map.js'
import { stepLength } from './public/pathing.js'
import { waveSize } from './public/config.js'
import { vulnFactor } from './public/combat.js'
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
function aimAt(g, from, toA, toB, height = 0.05) {
  const da = toA - from.a, db = toB - from.b, d = Math.hypot(da, db)
  const yaw = Math.atan2(da / d, -db / d)
  const eye = from.z + eyeOf({ crouch: false })
  const pitch = Math.atan((height - eye) / d)
  return { yaw, pitch }
}
function reach(depth, seed = 7) {
  const g = fresh('journey', 1, seed)
  g.discovered = 4
  while (g.frontier < depth) {
    delete g.camp
    g.gold = 1
    onward(g)
  }
  return g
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

test('Watch Flare lands after its flight, retains marks behind cover and boosts rifle damage', () => {
  const g = battle(), [actor] = g.party
  const enemy = g.party.find(f => f.team !== actor.team)
  placeFighter(g, actor, 20, 10)
  placeFighter(g, enemy, 16, 10)
  const { yaw, pitch } = aimAt(g, actor, enemy.a, enemy.b)
  assert.equal(skill(g, 1, 1, yaw, pitch), undefined)
  assert.equal(actor.flareCool, RIFLE_SKILLS.flare.cooldown)
  assert.equal(g.camp.flares.length, 1)
  assert.equal(skill(g, 1, 1, yaw, pitch), 'Watch Flare recharging')
  ticks(g, RIFLE_SKILLS.flare.travel)
  assert.equal(g.camp.flares.length, 0)
  assert.equal(enemy.markTicks, RIFLE_SKILLS.flare.mark)
  assert.equal(enemy.markTeam, actor.team)
  assert.equal(g.camp.flareBursts.length, 1)
  // 40 damage becomes 48, so a full-health human still needs three shots.
  const before = enemy.hp
  act(g, { kind: 'campInput', input: { ...input, yaw: -Math.PI / 2, fire: true } }, 1)
  step(g)
  assert.equal(enemy.hp, before - 48)
  // The marked enemy stays on the minimap intel even far out of sight.
  placeFighter(g, enemy, 5, 10)
  step(g)
  const contact = g.camp.intel.find(e => e.team === actor.team && e.slot === enemy.slot)
  assert.ok(contact && contact.marked)
  // Mark expires after six seconds of play.
  ticks(g, RIFLE_SKILLS.flare.mark)
  assert.equal(enemy.markTicks, 0)
  // A shot at the sky is rejected without spending the cooldown.
  actor.flareCool = 0
  placeFighter(g, actor, 20, 10)
  const sky = skill(g, 1, 1, Math.PI / 2, 1.3)
  assert.equal(sky, 'Aim at the ground')
  assert.equal(actor.flareCool, 0)
})

test('save and restore preserve mines and flares in flight', () => {
  const g = battle(), [actor] = g.party
  placeFighter(g, actor, 20, 10)
  assert.equal(skill(g, 1, 0), undefined)
  const { yaw, pitch } = aimAt(g, actor, 16, 10)
  assert.equal(skill(g, 1, 1, yaw, pitch), undefined)
  ticks(g, 3)
  const copy = fresh()
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.deepEqual(copy.camp.mines, g.camp.mines)
  assert.deepEqual(copy.camp.flares, g.camp.flares)
  ticks(g, 80)
  ticks(copy, 80)
  assert.deepEqual(copy.camp.mines, g.camp.mines)
  assert.deepEqual(copy.camp.flares, g.camp.flares)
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

test('Halyards Watch Flare marks a guard and boosts tower/received damage', () => {
  const g = reach(7)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  const ranger = g.party.find(h => h.player === 2)
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  g.units = []
  g.spawned = waveSize(g)
  placeFighter(g, ranger, 20, 10, { team: 0, hp: 100, respawn: 0, input: null, crouch: false, slow: false })
  const u = { id: 9004, i: cell(18, 10, g.width), to: cell(18, 10, g.width), p: 0, type: 'guard', hp: 179, max: 179, attack: 24, pause: 9999 }
  g.units.push(u)
  const { yaw, pitch } = aimAt(g, ranger, 18, 10)
  assert.equal(skill(g, 2, 1, yaw, pitch), undefined)
  const hp = u.hp
  ticks(g, RIFLE_SKILLS.flare.travel)
  assert.equal(u.hp, hp, 'the flare itself deals no damage')
  assert.equal(u.vuln, 20)
  assert.ok(u.vulnTicks > 0)
  assert.ok(Math.abs(vulnFactor(u) - 1.2) < 1e-9)
  assert.equal(g.light.flareBursts.length, 1)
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

test('Watch Flare bursts on a crate without marking a fighter behind it', () => {
  const g = battle(), [actor] = g.party
  const enemy = g.party.find(f => f.team !== actor.team)
  placeFighter(g, actor, 19.25, 7)
  placeFighter(g, enemy, 17, 7)
  assert.equal(skill(g, 1, 1, -Math.PI / 2, 0), undefined)
  const { target } = g.camp.flares[0]
  assert.ok(target.a >= 18.4 && target.a < 19)
  assert.ok(Math.hypot(enemy.a-target.a, enemy.b-target.b) < RIFLE_SKILLS.flare.radius)
  ticks(g, RIFLE_SKILLS.flare.travel)
  assert.ok(!enemy.markTicks)
})
