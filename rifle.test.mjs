import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { eyeOf, heightOf } from './public/camp-map.js'
import { RIFLE, WEAPONS, ensureRangerWeapon, rifleSpread } from './public/rifle.js'

const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false }
function battle(players = 10, { arm = true } = {}) {
  const g = fresh('camp', 1, 7)
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  if (arm) assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  return g
}

test('AK-47 fires automatically, spends magazines and reloads', () => {
  const g = battle(10), f = g.party[0]
  Object.assign(f, { a: 34, b: 10 })
  const send = extra => act(g, { kind: 'campInput', input: { ...input, yaw: Math.PI / 2, pitch: 1.3, ...extra } })
  send({ fire: true })
  for (let i = 0; i < 5; i++) step(g)
  assert.equal(f.ammo, RIFLE.magazine - 3, '600 RPM is a shot every two 20 Hz ticks')
  const spent = f.ammo
  for (let i = 0; i < 8; i++) step(g)
  assert.equal(f.ammo, spent, 'releasing fire stops the burst once input expires')

  send({ reload: true })
  step(g)
  assert.equal(f.reload, RIFLE.reload)
  send({ fire: true })
  for (let i = 0; i < 5; i++) step(g)
  assert.equal(f.ammo, spent, 'cannot fire while reloading')
  for (let i = 0; i < RIFLE.reload; i++) step(g)
  assert.equal(f.reload, 0)
  assert.equal(f.ammo, RIFLE.magazine)

  // Emptying the magazine starts an automatic reload.
  f.ammoByGun.ak = 2
  f.recoil = f.recoilYaw = f.spray = 0
  f.cooldown = 0
  send({ fire: true })
  for (let i = 0; i < 8; i++) step(g)
  assert.equal(f.ammo, 0)
  assert.ok(f.reload > 0, 'empty magazine triggers reload')
})

test('aim precision reacts to movement, stance and recoil', () => {
  const steady = { moving: false, crouch: false, slow: false, grounded: true, recoil: 0 }
  assert.equal(rifleSpread(steady), 0)
  const run = rifleSpread({ ...steady, moving: true })
  const slow = rifleSpread({ ...steady, moving: true, slow: true })
  const crouch = rifleSpread({ ...steady, moving: true, crouch: true })
  assert.ok(run > slow && slow > crouch && crouch > 0, 'running is less accurate than slow walking and crouching')
  const recoil = rifleSpread({ ...steady, recoil: 0.06 })
  assert.ok(recoil > 0, 'recoil blooms the cone of fire')
  assert.ok(rifleSpread({ ...steady, recoil: 0.06, crouch: true }) < recoil, 'crouching steadies recoil')
  assert.ok(rifleSpread({ ...steady, grounded: false, moving: true }) >= rifleSpread({ ...steady, moving: true }))

  // Shots climb with recoil and recover when the trigger is released.
  const g = battle(10), f = g.party[0]
  Object.assign(f, { a: 34, b: 10 })
  const send = extra => act(g, { kind: 'campInput', input: { ...input, yaw: Math.PI / 2, pitch: 1.3, ...extra } })
  send({ fire: true })
  for (let i = 0; i < 3; i++) step(g)
  assert.ok(f.recoil > 0)
  const shots = g.camp.shots.slice(-2)
  const slope = shot => (shot.to[1] - shot.from[1]) /
    Math.hypot(shot.to[0] - shot.from[0], shot.to[2] - shot.from[2])
  assert.ok(slope(shots[1]) > slope(shots[0]), 'later shots climb above the first')
  for (let i = 0; i < 120; i++) step(g)
  assert.equal(f.recoil, 0)
  assert.equal(f.recoilYaw, 0)
})

test('locational damage rewards headshots and penalises leg shots', () => {
  const shotAt = fraction => {
    const g = battle(10), [f, target] = g.party
    Object.assign(f, { a: 20, b: 10, cooldown: 0, recoil: 0, recoilYaw: 0, spray: 0 })
    Object.assign(target, { a: 16, b: 10, hp: 100 })
    const start = f.z + eyeOf(f)
    const hitZ = target.z + heightOf(target) * fraction
    const pitch = Math.atan((hitZ - start) / 4)
    assert.equal(act(g, { kind: 'campInput', input: { ...input, yaw: -Math.PI / 2, pitch, fire: true } }, 1), undefined)
    step(g)
    return { hp: target.hp, shot: g.camp.shots.at(-1) }
  }
  const body = shotAt(0.5)
  assert.equal(body.shot.zone, 'body')
  assert.equal(body.hp, 100 - RIFLE.body)
  const head = shotAt(0.92)
  assert.equal(head.shot.zone, 'head')
  assert.equal(head.hp, 0, 'an unmarked headshot kills a full-health Rifleman')
  const legs = shotAt(0.15)
  assert.equal(legs.shot.zone, 'legs')
  assert.equal(legs.hp, 100 - Math.round(RIFLE.body * RIFLE.legMult))
  assert.ok(head.hp < body.hp && body.hp < legs.hp)
})


test('fresh ranger kits start with pistol and knife while missing ammunition initializes the current kit', () => {
  const g = battle(1, { arm: false }), f = g.party[0]
  assert.equal(f.weapon, 'pistol')
  assert.equal(f.primary, null)
  assert.equal(f.meleeItem, 'knife')
  assert.equal(f.grenades.flash, 0)
  assert.equal(f.grenades.explosive, 0)
  assert.equal(f.ammo, WEAPONS.pistol.magazine)
  assert.equal(f.ammoByGun.ak, RIFLE.magazine)
  const bot = g.camp.bots.find(actor => actor.team === 1)
  assert.equal(bot.weapon, 'pistol')
  assert.equal(bot.primary, null)
  assert.equal(bot.ammo, WEAPONS.pistol.magazine)
  for (const actor of [
    { type: 'ranger' },
    { type: 'ranger', team: 0, slot: 3 },
    { type: 'ranger', team: 1, player: 4 },
  ]) {
    ensureRangerWeapon(actor)
    assert.equal(actor.weapon, 'pistol')
    assert.equal(actor.primary, null)
    assert.equal(actor.ammoByGun.pistol, WEAPONS.pistol.magazine)
    assert.equal(actor.ammoByGun.ak, RIFLE.magazine)
  }
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  assert.equal(f.primary, 'ak')
  assert.equal(f.weapon, 'ak')
  assert.equal(act(g, { kind: 'buy', item: 'awp' }, 1), 'Confirm swap')
  assert.equal(act(g, { kind: 'buy', item: 'awp', swap: true, from: 'ak' }, 1), undefined)
  assert.equal(f.primary, 'awp')
  assert.equal(act(g, { kind: 'toggleScope' }, 1), undefined)
  assert.equal(f.scope, true)
  assert.equal(act(g, { kind: 'select', slot: 2 }, 1), undefined)
  assert.equal(f.scope, false)
})
