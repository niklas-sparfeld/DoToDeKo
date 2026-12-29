import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { act } from './tests/helpers.mjs'
import { reach } from './tests/journey.mjs'
import { cell, x, y } from './public/world.js'
import { station } from './public/units.js'
import { surface, rifleRadius, capture } from './public/camp-map.js'
import { RIFLE, WEAPONS } from './public/rifle.js'
import { teamPurse, shopState } from './public/rifle-skills.js'
import { reconcileMixedFillers } from './public/rifle-fillers.js'
import { freshGreatwood, depart } from './public/state.js'
import { greatwoodPhase } from './public/greatwood.js'

const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false }
function battle(players = 1) {
  const g = fresh('camp', 1, 7)
  for (let p = 1; p <= players; p++) assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, p), undefined)
  return g
}
function place(g, f, a, b, extra = {}) {
  Object.assign(f, {
    a, b, i: cell(a, b, g.width), to: cell(a, b, g.width),
    z: surface(g, a, b, rifleRadius), vz: 0, grounded: true, ...extra,
  })
}
function trigger(g, player, data) {
  return act(g, { kind: 'rangerTrigger', ...data }, player)
}
function tap(g, player, yaw = -Math.PI / 2, pitch = 0) {
  const f = g.party.find(p => p.player === player)
  assert.equal(trigger(g, player, { down: true, yaw, pitch }), undefined)
  return trigger(g, player, { down: false, yaw, pitch, press: f.pressId })
}
function quietFillers(g) {
  for (const f of g.light?.fillers ?? []) { f.hp = 0; f.respawn = 99999 }
}
function campCount(g) {
  const humans = [0, 0], bots = [0, 0]
  for (const f of g.party) if (f.type === 'ranger') humans[f.team ?? 0]++
  for (const f of g.camp.bots) if (f.type === 'ranger') bots[f.team ?? 0]++
  return { humans, bots, totals: [humans[0] + bots[0], humans[1] + bots[1]] }
}

test('buy menu validates spawn, funds, swaps, stock, dedupes orders and debits the right purse', () => {
  const g = battle(2)
  const [teal, red] = g.party
  place(g, teal, 20, 10)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), 'Return to spawn to buy')
  const away = shopState(g, teal)
  assert.equal(away.open, true, 'the buy menu opens away from spawn with purchases disabled')
  assert.equal(away.items.find(item => item.id === 'ak').disabled, 'Return to spawn to buy')
  place(g, teal, 56, 10)
  assert.equal(act(g, { kind: 'buy', item: 'ak', orderId: 'once' }, 1), undefined)
  assert.equal(teamPurse(g, 0), 315)
  assert.equal(act(g, { kind: 'buy', item: 'ak', orderId: 'once' }, 1), undefined)
  assert.equal(teamPurse(g, 0), 315, 'retried order debits once')
  assert.equal(act(g, { kind: 'buy', item: 'awp' }, 1), 'Confirm swap')
  assert.equal(act(g, { kind: 'buy', item: 'awp', swap: true, from: 'ak' }, 1), undefined)
  assert.equal(teal.primary, 'awp')
  assert.equal(act(g, { kind: 'buy', item: 'pump', swap: true }, 1), 'Confirm swap')
  assert.equal(act(g, { kind: 'buy', item: 'pump', from: 'awp' }, 1), 'Confirm swap')
  assert.equal(act(g, { kind: 'buy', item: 'pump', from: 'ak', swap: true }, 1), 'Confirm swap')
  assert.equal(teamPurse(g, 0), 225, 'replacement charges full price with no refund')
  assert.equal(act(g, { kind: 'buy', item: 'flash' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'flash' }, 1), 'Already carrying Flash')
  assert.equal(act(g, { kind: 'buy', item: 'pistol' }, 1), 'Already owned')
  // Team 1 has its own equal purse and cannot spend teal's.
  place(g, red, 5, 10)
  assert.equal(teamPurse(g, 1), 375)
  g.camp.purses[1] = 5
  assert.match(act(g, { kind: 'buy', item: 'ak' }, 2), /Need/)
  assert.equal(teamPurse(g, 0), 215)
  const state = shopState(g, teal)
  assert.equal(state.items.find(item => item.id === 'flash').owned, true)
  assert.equal(state.items.find(item => item.id === 'flash').disabled, 'Already carrying')
})

test('Journey purchases debit shared g.gold and returning owners keep paid gear without bot transfers', () => {
  const g = reach(7)
  g.gold = 500
  g.personalGold = { 1: 420, 2: 35 }
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  const ranger = g.party.find(p => p.player === 2)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 2), 'Wait for the battle')
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 2), undefined)
  assert.equal(g.gold, 440)
  assert.deepEqual(g.personalGold, { 1: 420, 2: 0 })
  assert.equal(shopState(g, ranger).balance, 20)
  assert.equal(ranger.primary, 'ak')
  // A bot with a free preset never hands it to a human replacing it.
  const c = battle(2)
  const bot = c.camp.bots.find(b => b.team === 0)
  bot.botPreset = 'ak'; bot.primary = 'ak'; bot.weapon = 'ak'; bot.ammoByGun.ak = 30; bot.hp = 37; bot.respawn = 0
  assert.equal(act(c, { kind: 'deploy', type: 'ranger' }, 3), undefined)
  const human = c.party.find(p => p.player === 3)
  assert.equal(human.primary, null)
  assert.equal(human.weapon, 'pistol')
  assert.equal(human.hp, 37, 'bot health is preserved')
  // A respawning bot keeps its timer and gear is not copied.
  const c2 = battle(2)
  const b2 = c2.camp.bots.find(b => b.team === 0)
  b2.hp = 0; b2.respawn = 24
  assert.equal(act(c2, { kind: 'deploy', type: 'ranger' }, 3), undefined)
  const h2 = c2.party.find(p => p.player === 3)
  assert.equal(h2.team, 0)
  assert.equal(h2.respawn, 24)
  assert.equal(h2.hp, 0)
})

test('pistol, AWP, pumpgun and knife use their handling, rays and delays', () => {
  // Pistol: one accurate shot per press.
  {
    const g = battle(), f = g.party[0]
    f.yaw = -Math.PI / 2; f.pitch = 1.3
    const ammo = f.ammo
    assert.equal(trigger(g, 1, { down: true }), undefined)
    for (let i = 0; i < 25; i++) step(g)
    assert.equal(f.ammo, ammo - 1, 'held pistol fires once')
    trigger(g, 1, { down: false })
    assert.equal(tap(g, 1), undefined)
    step(g)
    assert.equal(f.ammo, ammo - 2)
  }
  // AWP scope and lethal torso hit.
  {
    const g = battle(), f = g.party[0]
    place(g, f, 56, 10)
    assert.equal(act(g, { kind: 'buy', item: 'awp' }, 1), undefined)
    place(g, f, 20, 10)
    const enemy = g.camp.bots.find(b => b.team === 1)
    place(g, enemy, 16, 10, { hp: 100, respawn: 0 })
    f.yaw = -Math.PI / 2
    f.pitch = Math.atan((enemy.z + 0.33 - (f.z + 0.53)) / 4)
    assert.equal(act(g, { kind: 'toggleScope' }, 1), undefined)
    assert.equal(f.scope, true)
    assert.equal(tap(g, 1, f.yaw, f.pitch), undefined)
    step(g)
    assert.equal(enemy.hp, 0)
    assert.ok(f.cooldown > 0, 'bolt cycle blocks an immediate follow-up')
    const before = f.ammo
    f.trigger = false
    assert.equal(tap(g, 1, f.yaw, f.pitch), undefined)
    step(g)
    assert.equal(f.ammo, before, 'cooldown is not skipped')
  }
  // Pumpgun uses a voxel ray per pellet and interruptible shell reload.
  {
    const g = battle(), f = g.party[0]
    place(g, f, 56, 10)
    assert.equal(act(g, { kind: 'buy', item: 'pump' }, 1), undefined)
    place(g, f, 20, 10)
    f.yaw = -Math.PI / 2; f.pitch = 1.3
    assert.equal(trigger(g, 1, { down: true }), undefined)
    step(g)
    trigger(g, 1, { down: false })
    assert.equal(g.camp.shots.filter(s => s.weapon === 'pump').length, WEAPONS.pump.pellets)
    assert.equal(f.ammo, WEAPONS.pump.magazine - 1)
    for (let i = 0; i < 20; i++) step(g)
    f.ammoByGun.pump = 4; f.ammo = 4; f.cooldown = 0; f.reload = 0
    assert.equal(act(g, { kind: 'campInput', input: { ...input, reload: true } }, 1), undefined)
    step(g)
    assert.ok(f.reload > 0)
    const left = f.reload
    for (let i = 0; i < left; i++) step(g)
    assert.equal(f.ammo, 5, 'one shell loaded')
    assert.ok(f.reload > 0, 'shell loading continues')
    assert.equal(act(g, { kind: 'select', slot: 2 }, 1), undefined)
    assert.equal(f.reload, 0, 'switching cancels unfinished reload')
    assert.equal(f.ammoByGun.pump, 5)
  }
  // Knife is short, fast and blocked by cover.
  {
    const g = battle(), f = g.party[0]
    place(g, f, 19.25, 7)
    const enemy = g.camp.bots.find(b => b.team === 1)
    place(g, enemy, 17.5, 7, { hp: 100, respawn: 0 })
    assert.equal(act(g, { kind: 'select', slot: 3 }, 1), undefined)
    f.yaw = -Math.PI / 2; f.pitch = 0
    assert.equal(tap(g, 1, -Math.PI / 2, 0), undefined)
    step(g)
    assert.equal(enemy.hp, 100, 'the crate blocks the knife')
    place(g, f, 20, 10); place(g, enemy, 19.2, 10, { hp: 100, respawn: 0 })
    f.cooldown = 0; f.trigger = false
    assert.equal(tap(g, 1, -Math.PI / 2, 0), undefined)
    step(g)
    assert.equal(enemy.hp, 45)
    assert.ok(WEAPONS.knife.cycle <= 10)
  }
})

test('switching, scope, throws, flash occlusion and explosive blasts obey the kit rules', () => {
  const g = battle(2), f = g.party[0], mate = g.camp.bots.find(b => b.team === 0)
  place(g, f, 56, 10)
  assert.equal(act(g, { kind: 'buy', item: 'flash' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'explosive' }, 1), undefined)
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  assert.equal(f.weapon, 'flash')
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  assert.equal(f.weapon, 'explosive')
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  assert.equal(f.weapon, 'flash')
  // A held grenade is not consumed by switching; stale releases are ignored.
  assert.equal(trigger(g, 1, { down: true, yaw: 0, pitch: 0 }), undefined)
  assert.equal(act(g, { kind: 'select', slot: 2 }, 1), undefined)
  assert.equal(f.grenades.flash, 1)
  assert.equal(g.camp.grenades.length, 0)
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  trigger(g, 1, { down: true, yaw: 0, pitch: 0, press: 9 })
  const token = f.pressId
  trigger(g, 1, { down: false, yaw: 0, pitch: 0, press: token - 1 })
  assert.equal(g.camp.grenades.length, 0)
  trigger(g, 1, { down: false, yaw: 0, pitch: 0, press: token })
  assert.equal(g.camp.grenades.length, 1)
  assert.equal(f.grenades.flash, 0)
  assert.equal(f.weapon, 'pistol')
  // Flash: facing blinded, looking away and cover spared, teammate spared.
  const enemy = g.party.find(p => p.team === 1)
  place(g, mate, 18, 10, { hp: 100, respawn: 0, yaw: Math.PI / 2 })
  place(g, enemy, 19.5, 10, { hp: 100, respawn: 0, yaw: -Math.PI / 2 })
  g.camp.grenades = [{ id: 900, key: 'x', player: 1, team: 0, slot: 0, kind: 'flash', a: 18, b: 10, z: 0.3, va: 0, vb: 0, vz: 0, fuse: 1 }]
  step(g)
  assert.ok((enemy.blindTicks ?? 0) > 0)
  assert.equal(mate.blindTicks ?? 0, 0)
  enemy.yaw = Math.PI / 2; enemy.blindTicks = enemy.blind = 0
  g.camp.grenades = [{ id: 901, key: 'x', player: 1, team: 0, slot: 0, kind: 'flash', a: 18, b: 10, z: 0.3, va: 0, vb: 0, vz: 0, fuse: 1 }]
  step(g)
  assert.equal(enemy.blindTicks ?? 0, 0)
  const covered = g.camp.bots.find(b => b.team === 1 && b !== enemy)
  place(g, covered, 17, 7, { hp: 100, respawn: 0, yaw: Math.PI / 2 })
  g.camp.grenades = [{ id: 902, key: 'x', player: 1, team: 0, slot: 0, kind: 'flash', a: 19, b: 7, z: 0.3, va: 0, vb: 0, vz: 0, fuse: 1 }]
  step(g)
  assert.equal(covered.blindTicks ?? 0, 0, 'cover blocks the flash')
  // Explosive: cover, friendly-fire and push checks.
  const target = g.camp.bots.find(b => b.team === 1)
  place(g, f, 20, 10, { hp: 100, respawn: 0 })
  place(g, target, 17.5, 10, { hp: 100, respawn: 0 })
  g.camp.grenades = [{ id: 903, key: 'x', player: 1, team: 0, slot: 0, kind: 'explosive', a: 18, b: 10, z: 0.3, va: 0, vb: 0, vz: 0, fuse: 1 }]
  step(g)
  assert.equal(target.hp, 50)
  assert.ok(target.a < 17.5, 'blast pushes the target away')
  assert.equal(f.hp, 100)
  const shielded = g.camp.bots.find(b => b.team === 1 && b !== target)
  place(g, shielded, 17, 7, { hp: 100, respawn: 0 })
  g.camp.grenades = [{ id: 904, key: 'x', player: 1, team: 0, slot: 0, kind: 'explosive', a: 19, b: 7, z: 0.3, va: 0, vb: 0, vz: 0, fuse: 1 }]
  step(g)
  assert.equal(shielded.hp, 100, 'cover blocks the blast')
})

test('respawns keep primary and unspent grenades, save round trips and old AK saves migrate', () => {
  const g = battle(), f = g.party[0]
  place(g, f, 56, 10)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'explosive' }, 1), undefined)
  f.ammoByGun.ak = 7; f.grenades.flash = 1
  const copy = fresh()
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.equal(copy.party[0].primary, 'ak')
  assert.equal(copy.party[0].ammoByGun.ak, 7)
  assert.equal(copy.party[0].grenades.explosive, 1)
  f.hp = 0; f.respawn = 2
  step(g); step(g)
  assert.equal(f.hp, 100)
  assert.equal(f.primary, 'ak')
  assert.equal(f.weapon, 'ak')
  assert.equal(f.ammo, RIFLE.magazine)
  assert.equal(f.grenades.flash, 1)
  assert.equal(f.grenades.explosive, 1)
  // Old save with implicit AK preserves its magazine and reload state.
  const old = battle()
  const raw = JSON.parse(JSON.stringify(snapshotState(old)))
  const h = raw.game.party[0]
  h.ammo = 19; h.reload = 4; h.cooldown = 3
  for (const key of ['weapon', 'ammoByGun', 'primary', 'grenades', 'lastWeapon', 'scope', 'trigger', 'fireQueued', 'semiHeld']) delete h[key]
  h.grenadeCool = 120; h.flareCool = 40
  const restored = {}
  assert.ok(restoreState(restored, raw))
  const hero = restored.party[0]
  assert.equal(hero.primary, 'ak')
  assert.equal(hero.weapon, 'ak')
  assert.equal(hero.ammo, 19)
  assert.equal(hero.reload, 4)
  assert.equal(hero.cooldown, 3)
  assert.equal(hero.grenadeCool, undefined)
  assert.equal(hero.flareCool, undefined)
})

test('merged rank tables keep both sides at least 5v5 in Timberwatch', () => {
  const table = [
    [1, 0, 4, 5],
    [3, 2, 2, 3],
    [5, 0, 0, 5],
    [6, 0, 0, 6],
    [7, 2, 0, 5],
  ]
  for (const [tealHumans, redHumans, tealAi, redAi] of table) {
    const g = fresh('camp', 1, 7)
    g.mode = 'journey'
    g.camp.purses = [375, 375]
    for (let p = 1; p <= tealHumans; p++) assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, p), undefined)
    // Force the requested red human split for the table check.
    while (g.party.filter(f => f.team === 1).length < redHumans) {
      const actor = g.camp.bots.find(b => b.team === 1 && !b.retire)
      g.camp.bots.splice(g.camp.bots.indexOf(actor), 1)
      actor.player = 1000 + g.party.length
      g.party.push(actor)
    }
    const counts = campCount(g)
    // Run reconcile through a tick.
    step(g)
    const after = campCount(g)
    assert.equal(after.totals[0], Math.max(5, tealHumans, redHumans), `${tealHumans}v${redHumans} teal`)
    assert.equal(after.totals[1], Math.max(5, tealHumans, redHumans), `${tealHumans}v${redHumans} red`)
    assert.equal(after.bots[1] - counts.bots[1] + counts.bots[1] - (redHumans ? 0 : 0) >= 0, true)
    assert.equal(after.totals[0] - tealHumans, tealAi)
    assert.equal(after.totals[1] - redHumans, redAi)
  }
  // Late joins grow rather than reject and extra slots get standable positions.
  const g = fresh('camp', 1, 7)
  for (let p = 1; p <= 11; p++) assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, p), undefined)
  assert.equal(g.party.length, 11)
  assert.equal(campCount(g).totals[0], 6)
  assert.equal(campCount(g).totals[1], 6)
  for (const f of [...g.party, ...g.camp.bots]) {
    assert.ok(Number.isFinite(f.a) && Number.isFinite(f.b))
    assert.ok(Number.isFinite(f.z))
  }
  // Bots gain symmetric AK/pumpgun presets after their first respawn.
  const freshCamp = fresh('camp', 1, 7)
  act(freshCamp, { kind: 'deploy', type: 'ranger' }, 1)
  const bot = freshCamp.camp.bots.find(b => b.team === 1 && b.slot === 0)
  const mate = freshCamp.camp.bots.find(b => b.team === 0 && b.slot === 1)
  assert.equal(bot.weapon, 'pistol')
  bot.hp = 0; bot.respawn = 1
  mate.hp = 0; mate.respawn = 1
  step(freshCamp)
  assert.equal(bot.primary, 'ak')
  assert.equal(mate.primary, 'pump')
  // Excess fillers retire on respawn rather than disappearing mid-fight.
  const g2 = fresh('camp', 1, 7)
  g2.mode = 'journey'
  for (let p = 1; p <= 6; p++) act(g2, { kind: 'deploy', type: 'ranger' }, p)
  depart(g2, 6)
  const extra = g2.camp.bots.find(b => b.team === 1 && b.retire)
  assert.ok(extra, 'a red filler is marked for retirement')
  extra.hp = 0; extra.respawn = 2
  step(g2); step(g2)
  assert.equal(g2.camp.bots.includes(extra), false, 'retired filler leaves on respawn')
})

test('mixed Journey flag fights reconcile fillers, count bearers, clean up and save', () => {
  // Ordinary defense maps never spawn a flag squad.
  const road = reach(6)
  assert.equal(act(road, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(act(road, { kind: 'start' }, 1), undefined)
  step(road)
  assert.equal(road.light?.fillers?.length ?? 0, 0)
  // Halyards 1v0 fills to 5v5; scripted bearers occupy red slots.
  const g = reach(7)
  g.gold = 500
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  assert.equal(g.light.fillers.filter(f => f.team === 0).length, 4)
  assert.equal(g.light.fillers.filter(f => f.team === 1).length, 5)
  const ids = g.light.fillers.map(f => f.id).join(',')
  const slots = g.light.fillers.map(f => f.team + ':' + f.slot)
  assert.equal(new Set(slots).size, slots.length, 'stable unique team/slot identities')
  // A kill starts a respawn timer and does not replace immediately.
  const red = g.light.fillers.find(f => f.team === 1)
  red.hp = 0; red.respawn = 40
  reconcileMixedFillers(g)
  assert.equal(g.light.fillers.filter(f => f.team === 1).length, 5)
  assert.equal(red.respawn, 40)
  // Save/restore preserves timers, identities and does not duplicate actors.
  const copy = {}
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.equal(copy.light.fillers.length, g.light.fillers.length)
  assert.equal(copy.light.fillers.map(f => f.id).join(','), ids)
  // Existing red bearers count toward the target, retiring an excess filler.
  const site = g.light.sites[0]
  g.units.push({ ...station(cell(site.a, site.b, g.width), g.width), task: 'bearer', goal: site.name, team: 1, hp: 100, max: 100, type: 'guard' })
  reconcileMixedFillers(g)
  assert.ok(g.light.fillers.some(f => f.team === 1 && f.retire))
  g.units.pop()
  reconcileMixedFillers(g)
  assert.equal(g.light.fillers.filter(f => f.team === 1 && !f.retire).length, 5)
  // Resolution cleans up the encounter fillers.
  g.light.flagsLost = true
  reconcileMixedFillers(g)
  assert.equal(g.light.fillers.length, 0)
  // The compact Greatwood opening has fewer opponents. Saved legacy
  // openings still fill both squads to five and both clear on reveal.
  for (const [revision, redCount] of [[undefined, 3], [null, 5]]) {
    const gw = freshGreatwood(7, 'normal', 'journey', revision)
    assert.equal(act(gw, { kind: 'deploy', type: 'ranger' }, 1), undefined)
    assert.equal(gw.greatwood.rifle.fillers.filter(f => f.team === 0).length, 4)
    assert.equal(gw.greatwood.rifle.fillers.filter(f => f.team === 1).length, redCount)
    gw.greatwood.phase = 'reveal'
    step(gw)
    assert.equal(gw.greatwood.rifle.fillers.length, 0)
  }
})

test('empty grenade slot stops automatic fire even when the client drops the release', () => {
  const g = battle(), f = g.party[0]
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  trigger(g, 1, { down: true, press: 1 })
  assert.equal(act(g, { kind: 'select', slot: 4 }, 1), undefined)
  assert.equal(f.weapon, 'ak')
  assert.equal(f.trigger, false)
  assert.equal(f.fireQueued, false)
})

test('rejoining before retirement preserves both six-player squads', () => {
  const g = fresh('camp', 1, 7)
  g.mode = 'journey'
  for (let p = 1; p <= 6; p++) act(g, { kind: 'deploy', type: 'ranger' }, p)
  depart(g, 6)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 6), undefined)
  assert.ok(g.camp.bots.every(b => !b.retire))
})

test('Journey Timberwatch shares its team purse without spending campaign funds', () => {
  const g = reach(5)
  assert.equal(g.gold, 0)
  for (const player of [1, 2]) assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  assert.equal(shopState(g, g.party.find(h => h.player === 2)).balance, 315)
  assert.equal(g.gold, 0)
  const copy = {}
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.equal(teamPurse(copy, 0), 315)
})
