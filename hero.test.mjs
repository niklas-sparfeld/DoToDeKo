import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fresh, step, START, END, W, depart, snapshotState, restoreState, playerRoute,
} from './public/game.js'
import { cell, treeAt, x, y } from './public/world.js'
import { station } from './public/units.js'
import {
  rules, heroStats, heroArmor, skill, skillRank, item, xpForLevel, gainXp, awardXp, xpScale, expectedLevel, areasRevealed, waveSize,
} from './public/config.js'
import { ruinTile } from './public/expedition.js'
import { characterDamage, impact } from './public/combat.js'
import { onward } from './public/state.js'
import { act, start, deployAt, heroWorld, slots } from './tests/helpers.mjs'

function party(type = 0, offset = 6) {
  return deployAt(heroWorld('ravine'), type, offset)
}

function enemy(i, hp = 20) {
  return { i, to: i + 1, p: 0, hp, max: hp }
}

test('only the deployed player can act and skills respect cooldowns', () => {
  const g = party()
  assert.ok(act(g, { kind: 'move', i: END }, 2))
  assert.ok(act(g, { kind: 'build', i: 0 }))
  start(g)
  assert.ok(act(g, { kind: 'cast', i: START }))
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(act(g, { kind: 'cast', i: START }), undefined)
  assert.ok(act(g, { kind: 'cast', i: START }))
  assert.equal(g.party[0].cool[0], 80)
})
test('walk around a new tower while planning, protect current edge', () => {
  const g = deployAt(heroWorld('forest'), 0)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  act(g, { kind: 'move', i: START + 11 }, 2)
  for (let n = 0; n < 100; n++) step(g)
  const i = g.party[0].i
  act(g, { kind: 'move', i: i + 3 })
  step(g)
  assert.equal(act(g, { kind: 'build', i: i + 1 }, 2), 'Rowan crossing')
  assert.equal(act(g, { kind: 'build', i: i + 2 }, 2), undefined)
  g.countdown = 100000
  for (let n = 0; n < 2000 && g.party[0].destination; n++) {
    step(g)
    assert.notEqual(g.party[0].to, i + 2)
  }
  assert.equal(g.party[0].destination, null)
  assert.equal(g.party[0].i, i + 3)
  assert.equal(g.tick, 0)
})
test('piercing shot rewards kills in a finite forward line only', () => {
  const g = party()
  start(g)
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  const i = g.party[0].i
  g.units = [i + 1, i + 5, i + 9, i - 1, i + W].map((j) => enemy(j, 2))
  assert.ok(act(g, { kind: 'cast', i }))
  act(g, { kind: 'cast', i: i + 1 })
  assert.deepEqual(
    g.units.map((u) => u.i),
    [i + 9, i - 1, i + W],
  )
  assert.equal(g.gold, 84)
})
test('no idle fire, contact damage, five second respawn at keep', () => {
  const g = party()
  start(g)
  g.units = [enemy(g.party[0].i)]
  step(g)
  assert.equal(g.units[0].hp, 20)
  assert.ok(g.party[0].hp < heroStats(g.party[0]).hp)
  g.party[0].hp = 1
  g.units = [enemy(g.party[0].i)]
  step(g)
  assert.equal(g.party[0].respawn, 100)
  assert.ok(act(g, { kind: 'move', i: START }))
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.party[0].hp, heroStats(g.party[0]).hp)
  assert.equal(g.party[0].i, END - 2)
})

test('marchers bite once while passing a character in reach and keep walking', () => {
  const g = deployAt(heroWorld('ravine', 1), 0, 9)
  start(g)
  const h = g.party[0]
  g.spawned = waveSize(g)
  const u = { id: 900, type: 'raider', i: START + 7, to: START + 8, p: 0.5, hp: 100, max: 100 }
  g.units = [u]
  const maxHp = heroStats(h).hp
  let last = h.hp, bites = 0, stopped = false
  for (let n = 0; n < 60; n++) {
    const before = u.p, tile = u.i
    step(g)
    if (h.hp < last) {
      bites++
      last = h.hp
    }
    if (u.p === before && u.i === tile) stopped = true
  }
  assert.equal(stopped, false)
  assert.equal(bites, 1)
  assert.equal(h.hp, maxHp - rules.wave.enemies.raider.attack)
  assert.equal(u.moving, true)
  assert.equal(u.struck, false, 'the marcher walks out of reach')
})

test('free movement accepts sub-tile goals, turns immediately and validates coordinates', () => {
  const g = party()
  const i = g.party[0].i
  const move = (a, b) => act(g, { kind: 'move', i, a, b })
  assert.ok(move(7, 10))
  assert.ok(move(null, 10))
  assert.equal(move(6.4, 10.3), undefined)
  step(g)
  assert.equal(g.party[0].a, 6.2)
  assert.equal(g.party[0].b, 10.15)
  assert.equal(move(5.8, 10.3), undefined)
  step(g)
  assert.ok(g.party[0].a < 6.2)
  step(g)
  assert.equal(g.party[0].a, 5.8)
  assert.equal(g.party[0].b, 10.3)
  assert.equal(g.party[0].destination, null)
})

test('Bram chases only the selected unit, then stops attacking on a ground order', () => {
  const g = party(2)
  start(g)
  const other = { ...enemy(START + 6, 90), id: 8 }
  const target = { ...enemy(START + 9, 90), id: 9 }
  g.units = [other, target]
  assert.ok(act(g, { kind: 'attack', id: 100 }))
  assert.ok(act(g, { kind: 'attack', id: 8 }, 2))
  assert.equal(act(g, { kind: 'attack', id: 9 }), undefined)
  step(g)
  assert.equal(target.hp, 90)
  assert.ok(g.party[0].a > 6)
  for (let n = 0; n < 40 && target.hp === 90; n++) step(g)
  const hit = 90 - Math.round(heroStats(g.party[0]).attack * 0.1)
  assert.equal(target.hp, hit)
  assert.equal(other.hp, 90)
  act(g, { kind: 'move', i: START + 11 })
  for (let n = 0; n < 25; n++) step(g)
  assert.equal(target.hp, hit)
  assert.equal(g.party[0].target, null)
})

test('QWER share map targeting with independent cooldowns and precise area centers', () => {
  const g = party(1)
  start(g)
  Object.assign(g.party[0], { level: 6, points: 4 })
  for (const slot of [0, 1, 2, 3]) assert.equal(act(g, { kind: 'learn', slot }), undefined)
  const cast = (slot) => act(g, { kind: 'cast', slot, i: START + 8, a: 8.3, b: 10.2 })
  assert.ok(cast(4))
  for (const slot of [0, 2, 3, 1]) {
    assert.equal(cast(slot), undefined)
    assert.ok(cast(slot))
  }
  assert.deepEqual(g.shots[0].point, [8.3, 10.2])
  assert.deepEqual(g.party[0].cool, [105, 100, 120, 230])
})

test('one attack order follows a moving enemy through repeated hits and stops on its death', () => {
  for (const type of [0, 1, 2]) {
    const g = party(type)
    start(g)
    step(g)
    const target = g.units[0]
    target.hp = target.max = 6
    g.units.push({ ...enemy(START + 28), id: 99999, pause: 1e9 })
    assert.equal(act(g, { kind: 'attack', id: target.id }), undefined)
    let hits = 0
    for (let n = 0; n < 400 && target.hp > 0; n++) {
      assert.equal(g.party[0].target, target.id)
      const hp = target.hp
      step(g)
      if (target.hp < hp) hits++
    }
    assert.ok(hits > 1)
    assert.equal(target.hp, 0)
    assert.equal(g.party[0].target, null)
    assert.ok(g.units.length > 0)
    step(g)
    assert.equal(g.party[0].target, null)
  }
})

test('switching characters while alive kills the current one only in combat', () => {
  const g = heroWorld('ravine')
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), 'Redeploy first')
  const h = g.party[0]
  assert.equal(h.hp, rules.loadouts.heroes[0].hp)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
  assert.equal(h.type, 1)
  assert.equal(h.respawn, 0)
  assert.equal(h.hp, rules.loadouts.heroes[1].hp)
  start(g)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), 'Redeploy first')
  assert.equal(act(g, { kind: 'deploy', type: 2 }), undefined)
  assert.equal(h.type, 2)
  assert.equal(h.hp, 0)
  assert.equal(h.respawn, rules.wave.respawn)
})

test('hero follows queued waypoints in planning and drops pending orders on redeployment', () => {
  const g = party()
  const move = (offset, queue = true) => act(g, { kind: 'move', i: START + offset, queue })
  move(8)
  move(5)
  for (let n = 0; n < 8; n++) step(g)
  assert.equal(g.party[0].a, 8)
  for (let n = 0; n < 15; n++) step(g)
  assert.equal(g.party[0].a, 5)
  move(7)
  move(8)
  move(9, false)
  assert.deepEqual(g.party[0].destination, [9, 10])
  assert.equal(g.party[0].orders.length, 0)
  move(10)
  assert.ok(act(g, { kind: 'deploy', type: 0 }))
  start(g)
  assert.equal(act(g, { kind: 'redeploy' }), undefined)
  assert.equal(g.party[0].orders.length, 0)
  assert.equal(g.party[0].destination, null)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
})

test('queued out-of-range casts walk into range before casting, even behind another order', () => {
  {
    const g = party()
    start(g)
    g.spawned = waveSize(g)
    const [h] = g.party
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    const target = { ...enemy(START + 20, 100), id: 701, type: 'raider', pause: 1e9 }
    g.units = [target]
    const range = skill(h, 2).range
    const distance = () => Math.hypot(h.a - 20, h.b - 10)
    assert.ok(distance() > range)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 20, a: 20, b: 10, queue: true }), undefined)
    assert.equal(h.cool[2], 0, 'not cast while out of range')
    assert.equal(target.hp, 100)
    assert.equal(h.orders.length, 1)
    for (let n = 0; n < 200 && h.orders.length; n++) {
      step(g)
      if (h.orders.length && distance() > range + 1e-9)
        assert.equal(h.cool[2], 0, 'still walking while out of range')
    }
    assert.equal(h.orders.length, 0)
    assert.ok(h.a > 6, 'the hero walked toward the target')
    assert.ok(distance() <= range + 1e-9)
    assert.ok(h.cool[2] > 0, 'cast after entering range')
    assert.ok(target.hp < 100)
  }
  {
    const g = party()
    start(g)
    g.spawned = waveSize(g)
    g.units = [{ ...enemy(START + 28, 1000), id: 702, type: 'raider', pause: 1e9 }]
    const [h] = g.party
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    assert.equal(act(g, { kind: 'move', i: START + 8 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 20, a: 20, b: 10, queue: true }), undefined)
    assert.equal(h.orders.length, 1)
    for (let n = 0; n < 200 && h.orders.length; n++) step(g)
    assert.equal(h.orders.length, 0)
    assert.ok(h.a > 8, 'the hero continued from the queued move into cast range')
    assert.ok(h.cool[2] > 0)
  }
})

test('queued out-of-range leap walks into range before landing at the target', () => {
  const g = party()
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ ...enemy(START + 28, 1000), id: 703, type: 'raider', pause: 1e9 }]
  const [h] = g.party
  assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
  assert.ok(Math.hypot(h.a - 13, h.b - 10) > skill(h, 1).range)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: START + 13, a: 13, b: 10, queue: true }), undefined)
  for (let n = 0; n < 100 && h.orders.length; n++) step(g)
  assert.equal(h.orders.length, 0)
  assert.equal(h.i, START + 13)
  assert.equal(h.a, 13)
  assert.ok(h.cool[1] > 0)
})

test('nearby kills grant XP, levels, stat growth and a skill point', () => {
  const g = party()
  start(g)
  const [h] = g.party
  const target = { ...enemy(h.i + 1, 1), id: 501, type: 'raider' }
  g.units = [target]
  h.xp = xpForLevel(1) - rules.wave.enemies.raider.xp
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(h.points, 0)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: h.i + 1, a: 7, b: 10 }), undefined)
  assert.equal(g.units.length, 0)
  assert.equal(g.gold, rules.wave.gold + rules.wave.enemies.raider.reward)
  assert.equal(h.level, 2)
  assert.equal(h.xp, 0)
  assert.equal(h.points, 1)
  assert.equal(skillRank(h, 0), 1)
  assert.deepEqual(
    { hp: heroStats(h).hp, attack: heroStats(h).attack, armor: heroStats(h).armor },
    {
      hp: rules.loadouts.heroes[0].hp + rules.loadouts.heroes[0].growth.hp,
      attack: rules.loadouts.heroes[0].attack + rules.loadouts.heroes[0].growth.attack,
      armor: rules.loadouts.heroes[0].armor + rules.loadouts.heroes[0].growth.armor,
    },
  )
  assert.equal(h.hp, heroStats(h).hp)
})

test('skill points learn and rank skills while ultimate ranks unlock every six levels', () => {
  const g = party()
  start(g)
  const [h] = g.party
  assert.equal(act(g, { kind: 'cast', slot: 0, i: START + 6 }), 'Learn Pinning Shot first')
  assert.equal(h.cool[0], 0)
  assert.equal(act(g, { kind: 'learn', slot: 3 }), 'Arrow Storm unlocks at level 6')
  assert.equal(act(g, { kind: 'cast', slot: 3, i: START + 7 }), 'Arrow Storm unlocks at level 6')
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(skillRank(h, 0), 1)
  assert.equal(h.points, 0)
  assert.equal(act(g, { kind: 'learn', slot: 0 }), 'No skill points')
  Object.assign(h, { level: 6, points: 4, hp: heroStats(h).hp })
  for (const slot of [1, 2, 3]) assert.equal(act(g, { kind: 'learn', slot }), undefined)
  assert.equal(skillRank(h, 3), 1)
  assert.equal(skill(h, 3).attack, rules.loadouts.skills.arrowstorm.attack)
  assert.equal(act(g, { kind: 'cast', slot: 3, i: START + 7, a: 7, b: 10 }), undefined)
  assert.equal(h.cool[3], rules.loadouts.skills.arrowstorm.delay)
  h.points = 10
  for (let n = 0; n < 3; n++) assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(skillRank(h, 0), 4)
  assert.equal(act(g, { kind: 'learn', slot: 0 }), 'Skill maxed')
  const ranked = skill(h, 0)
  assert.equal(ranked.attack, 41)
  assert.equal(ranked.delay, 68)
  assert.equal(ranked.slow, 52)
  assert.equal(act(g, { kind: 'learn', slot: 3 }), 'Arrow Storm rank 2 unlocks at level 12')
  assert.equal(skillRank(h, 3), 1)
  Object.assign(h, { level: 12 })
  assert.equal(act(g, { kind: 'learn', slot: 3 }), undefined)
  assert.equal(skillRank(h, 3), 2)
  assert.equal(act(g, { kind: 'learn', slot: 3 }), 'Arrow Storm rank 3 unlocks at level 18')
  Object.assign(h, { level: 18 })
  assert.equal(act(g, { kind: 'learn', slot: 3 }), undefined)
  assert.equal(skillRank(h, 3), 3)
  assert.equal(act(g, { kind: 'learn', slot: 3 }), 'Skill maxed')
  assert.equal(skill(h, 3).attack, 66)
  assert.equal(skill(h, 3).vuln, 30)
})

test('self-cast centers area skills on the hero and rejects lines', () => {
  const g = party()
  start(g)
  const [h] = g.party
  Object.assign(h, { level: 6, points: 4, hp: heroStats(h).hp })
  for (const slot of [0, 1, 2, 3]) assert.equal(act(g, { kind: 'learn', slot }), undefined)
  const nearA = { ...enemy(h.i + 1, 100), id: 601, type: 'raider' }
  const nearB = { ...enemy(h.i - 1, 100), id: 602, type: 'raider' }
  const far = { ...enemy(START + 20, 100), id: 603, type: 'raider' }
  g.units = [nearA, nearB, far]
  assert.equal(act(g, { kind: 'cast', slot: 3, i: START + 30, a: 30, b: 10 }), 'Out of range')
  assert.equal(act(g, { kind: 'cast', slot: 0, i: h.i, a: h.a, b: h.b, self: true }), 'Cannot self-cast')
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 20, a: 20, b: 10, self: true }), undefined)
  assert.ok(nearA.hp < 100 && nearB.hp < 100)
  assert.equal(far.hp, 100)
  assert.deepEqual(g.shots.at(-1).point, [h.a, h.b])
  const hpAfterBola = nearA.hp
  assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, a: h.a, b: h.b, self: true }), undefined)
  assert.ok(nearA.hp < hpAfterBola)
  assert.equal(h.boost, 4)
  assert.equal(h.haste, 50)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: h.i + 1, a: 7, b: 10 }), undefined)
  assert.equal(h.cool[0], rules.loadouts.skills.pin.delay)
})

test('hero skills friendly-fire other heroes but never builders or the caster', () => {
  const g = heroWorld('ravine', 1)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
  const rowan = g.party.find(p => p.player === 1)
  const vela = g.party.find(p => p.player === 2)
  const builder = g.party.find(p => p.player === 3)
  const place = (h, a, b) => Object.assign(h, station(cell(a, b, g.width), g.width), { a, b })
  place(rowan, 10, 10)
  place(builder, 12, 10)
  place(vela, 14, 10)
  const builderHp = builder.hp
  start(g)
  g.spawned = waveSize(g)
  const enemy = { ...place({}, 16, 10), type: 'raider', id: 901, hp: 100, max: 100, pause: 1e9 }
  g.units = [enemy]
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: cell(16, 10, g.width), a: 16, b: 10 }, 1), undefined)
  assert.equal(vela.hp, heroStats(vela).hp - (rules.loadouts.skills.pin.attack + item(rowan).attack))
  assert.equal(vela.slow, rules.loadouts.skills.pin.slow)
  assert.equal(builder.hp, builderHp, 'builders are excluded from hero friendly fire')
  assert.equal(rowan.hp, heroStats(rowan).hp, 'the caster is unaffected')
  assert.ok(enemy.hp < 100)

  const area = heroWorld('ravine', 1)
  assert.equal(act(area, { kind: 'deploy', type: 1 }, 1), undefined)
  assert.equal(act(area, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(area, { kind: 'deploy', type: -1 }, 3), undefined)
  const caster = area.party.find(p => p.player === 1)
  const ally = area.party.find(p => p.player === 2)
  const worker = area.party.find(p => p.player === 3)
  const put = (h, a, b) => Object.assign(h, station(cell(a, b, area.width), area.width), { a, b })
  put(caster, 12, 10)
  put(ally, 13, 10)
  put(worker, 13.4, 10)
  const workerHp = worker.hp
  start(area)
  area.spawned = waveSize(area)
  const nova = skill(caster, 0)
  assert.equal(act(area, { kind: 'learn', slot: 0 }, 1), undefined)
  assert.equal(act(area, { kind: 'cast', slot: 0, i: cell(13, 10, area.width), a: 13, b: 10 }, 1), undefined)
  assert.equal(ally.hp, heroStats(ally).hp - (nova.magic + item(caster).magic))
  assert.equal(ally.slow, nova.slow)
  assert.equal(worker.hp, workerHp)
  assert.equal(caster.hp, heroStats(caster).hp)
})

test('friendly hero damage uses mitigation, shields and existing vulnerability before status updates', () => {
  const g = heroWorld('ravine', 1)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 2 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 4), undefined)
  const caster = g.party.find(p => p.player === 1)
  const ally = g.party.find(p => p.player === 2)
  const builder = g.party.find(p => p.player === 3)
  const inactive = g.party.find(p => p.player === 4)
  const put = (h, a, b) => Object.assign(h, station(cell(a, b, g.width), g.width), { a, b })
  put(caster, 12, 10)
  put(ally, 13, 10)
  put(builder, 13.4, 10)
  put(inactive, 13.2, 10.2)
  inactive.active = false
  ally.shield = 10
  ally.shieldTicks = 20
  ally.vuln = 50
  ally.vulnTicks = 10
  ally.slow = 40
  ally.slowTicks = 100
  const builderHp = builder.hp, inactiveHp = inactive.hp
  const runner = { ...station(cell(13.6, 10.2, g.width), g.width), type: 'runner', id: 902, hp: 100, max: 100, pause: 1e9 }
  start(g)
  g.spawned = waveSize(g)
  g.units = [runner]
  const hex = skill(caster, 2)
  assert.equal(act(g, { kind: 'learn', slot: 2 }, 1), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: cell(13, 10, g.width), a: 13, b: 10 }, 1), undefined)
  const magic = hex.magic + item(caster).magic
  const resist = Math.min(95, (heroStats(ally).resist ?? 0) + (item(ally).resist ?? 0))
  const dealt = Math.max(1, Math.round(magic * (100 - resist) / 100 * 1.5))
  assert.equal(dealt, 41)
  assert.equal(ally.shield, 0)
  assert.equal(ally.shieldTicks, 0)
  assert.equal(ally.hp, heroStats(ally).hp - (dealt - 10))
  assert.equal(ally.slow, 40)
  assert.equal(ally.slowTicks, 100)
  assert.equal(ally.vuln, 50)
  assert.equal(ally.vulnTicks, hex.vulnTicks)
  assert.equal(builder.hp, builderHp)
  assert.equal(inactive.hp, inactiveHp)
  assert.equal(caster.hp, heroStats(caster).hp)
  assert.equal(runner.hp, 100 - Math.max(1, Math.round(magic * (100 - 30) / 100 * 0.1)))
  assert.equal(runner.slow, hex.slow)
  assert.equal(runner.vuln, hex.vuln)
})

test('hero skills hit each friendly target in lines and landing bursts once', () => {
  const g = heroWorld('ravine', 1)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 2 }, 3), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 4), undefined)
  const rowan = g.party.find(p => p.player === 1)
  const vela = g.party.find(p => p.player === 2)
  const bram = g.party.find(p => p.player === 3)
  const builder = g.party.find(p => p.player === 4)
  const put = (h, a, b) => Object.assign(h, station(cell(a, b, g.width), g.width), { a, b })
  put(rowan, 10, 10)
  put(vela, 12, 10)
  put(builder, 12.5, 10)
  put(bram, 13, 10)
  start(g)
  g.spawned = waveSize(g)
  const enemy = { ...put({}, 16, 10), type: 'raider', id: 901, hp: 100, max: 100, pause: 1e9 }
  g.units = [enemy]
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: cell(16, 10, g.width), a: 16, b: 10 }, 1), undefined)
  const pin = skill(rowan, 0)
  const attack = pin.attack + item(rowan).attack
  for (const ally of [vela, bram]) {
    const expected = Math.max(1, Math.round(attack * (100 - heroArmor(ally)) / 100))
    assert.equal(ally.hp, heroStats(ally).hp - expected)
    assert.equal(ally.slow, pin.slow)
    assert.equal(ally.slowTicks, Math.round(pin.slowTicks))
  }
  assert.equal(builder.hp, heroStats(builder).hp)
  assert.equal(rowan.hp, heroStats(rowan).hp)
  assert.ok(enemy.hp < 100)

  const d = heroWorld('ravine', 1)
  assert.equal(act(d, { kind: 'deploy', type: 2 }, 1), undefined)
  assert.equal(act(d, { kind: 'deploy', type: 0 }, 2), undefined)
  assert.equal(act(d, { kind: 'deploy', type: 1 }, 3), undefined)
  assert.equal(act(d, { kind: 'deploy', type: -1 }, 4), undefined)
  const leaper = d.party.find(p => p.player === 1)
  const ally = d.party.find(p => p.player === 2)
  const inactive = d.party.find(p => p.player === 3)
  const worker = d.party.find(p => p.player === 4)
  put(leaper, 8, 10)
  put(ally, 11, 10)
  put(inactive, 10.5, 10.5)
  put(worker, 10.8, 10.2)
  inactive.active = false
  start(d)
  d.spawned = waveSize(d)
  assert.equal(act(d, { kind: 'learn', slot: 2 }, 1), undefined)
  const leap = skill(leaper, 2)
  assert.equal(act(d, { kind: 'cast', slot: 2, i: cell(10, 10, d.width), a: 10, b: 10 }, 1), undefined)
  const dealt = Math.max(1, Math.round(leap.attack * (100 - heroArmor(ally)) / 100))
  assert.equal(ally.hp, heroStats(ally).hp - dealt)
  assert.equal(ally.stun, undefined)
  assert.equal(worker.hp, heroStats(worker).hp)
  assert.equal(inactive.hp, heroStats(inactive).hp)
  assert.equal(leaper.hp, heroStats(leaper).hp)
})

test('friendly hero area bursts respect cover and do not stun allies', () => {
  const g = heroWorld('forest', 7)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 2 }, 3), undefined)
  const rowan = g.party.find(p => p.player === 1)
  const visible = g.party.find(p => p.player === 2)
  const hidden = g.party.find(p => p.player === 3)
  const put = (h, i) => Object.assign(h, station(i, g.width))
  put(rowan, cell(8, 10, g.width))
  put(visible, cell(9, 10, g.width))
  put(hidden, cell(11, 10, g.width))
  g.towers.push({ i: cell(10, 10, g.width), type: 2, level: 0, ready: 10000, spent: 14 })
  start(g)
  g.spawned = waveSize(g)
  assert.equal(act(g, { kind: 'learn', slot: 2 }, 1), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: cell(11, 10, g.width), a: 11, b: 10 }, 1), undefined)
  assert.ok(visible.hp < heroStats(visible).hp)
  assert.ok(visible.slow > 0)
  assert.equal(visible.stun, undefined)
  assert.equal(hidden.hp, heroStats(hidden).hp)
  assert.equal(hidden.slow ?? 0, 0)
  assert.equal(rowan.hp, heroStats(rowan).hp)
})

test('lethal friendly fire starts respawn without applying new statuses and clears them on revive', () => {
  const g = heroWorld('ravine', 1)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  const [caster, ally] = g.party
  Object.assign(caster, station(cell(12, 10, g.width), g.width))
  Object.assign(ally, station(cell(13, 10, g.width), g.width))
  start(g)
  g.spawned = waveSize(g)
  g.units = [{ ...station(cell(30, 10, g.width), g.width), type: 'raider', id: 903, hp: 1000, max: 1000, pause: 1e9 }]
  assert.equal(act(g, { kind: 'learn', slot: 2 }, 1), undefined)
  ally.hp = 1
  assert.equal(act(g, { kind: 'cast', slot: 2, i: ally.i, a: ally.a, b: ally.b }, 1), undefined)
  assert.equal(ally.hp, 0)
  assert.equal(ally.respawn, rules.wave.respawn)
  assert.equal(ally.slowTicks ?? 0, 0)
  assert.equal(ally.vulnTicks ?? 0, 0)
  for (let n = 0; n < rules.wave.respawn; n++) step(g)
  assert.equal(ally.respawn, 0)
  assert.equal(ally.hp, heroStats(ally).hp)
  assert.equal(ally.slowTicks, 0)
  assert.equal(ally.vulnTicks, 0)
})

test('hero progress and inventory are shared per character across seats, roles and departures', () => {
  const g = heroWorld('forest')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  const rowan = g.party.find(p => p.player === 1)
  Object.assign(rowan, { level: 5, xp: 37, points: 2, learned: { pin: 3, vault: 1 }, inventory: slots(1, 4) })
  assert.equal(act(g, { kind: 'redeploy' }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 1), undefined)
  const vela = g.party.find(p => p.player === 1)
  assert.equal(vela.type, 1)
  assert.deepEqual(
    { level: vela.level, xp: vela.xp, points: vela.points, learned: vela.learned, inventory: vela.inventory },
    { level: 1, xp: 0, points: 1, learned: {}, inventory: slots(2) },
  )
  vela.inventory = slots(2, 3)
  assert.equal(act(g, { kind: 'redeploy' }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(g.party[0].inventory, undefined)
  depart(g, 1)

  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  const shared = g.party.find(p => p.player === 2)
  assert.equal(shared.type, 0)
  assert.deepEqual(
    { level: shared.level, xp: shared.xp, points: shared.points, learned: shared.learned, inventory: shared.inventory },
    { level: 5, xp: 37, points: 2, learned: { pin: 3, vault: 1 }, inventory: slots(1, 4) },
  )
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 3), undefined)
  const otherVela = g.party.find(p => p.player === 3)
  assert.equal(otherVela.level, 1)
  assert.deepEqual(otherVela.inventory, slots(2, 3))
})

test('shared hero progress follows XP, learning, inventory, snapshots and old saves', () => {
  const g = heroWorld('forest')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  const h = g.party[0]
  gainXp(g, h, xpForLevel(1))
  assert.equal(h.level, 2)
  assert.equal(h.points, 2)
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  h.inventory = slots(1, 4)
  depart(g, 1)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = heroWorld('forest')
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'deploy', type: 0 }, 2), undefined)
  const carried = restored.party.find(p => p.player === 2)
  assert.deepEqual(
    { level: carried.level, xp: carried.xp, points: carried.points, learned: carried.learned, inventory: carried.inventory },
    { level: 2, xp: 0, points: 1, learned: { pin: 1 }, inventory: slots(1, 4) },
  )

  const legacy = heroWorld('forest')
  assert.equal(act(legacy, { kind: 'deploy', type: 0 }, 1), undefined)
  Object.assign(legacy.party[0], { level: 4, xp: 12, points: 1, learned: { pin: 2 }, item: 2 })
  delete legacy.party[0].inventory
  delete legacy.heroProgress
  const migrated = heroWorld('forest')
  assert.equal(restoreState(migrated, { game: legacy, checkpoint: null }), true)
  assert.equal(act(migrated, { kind: 'redeploy' }, 1), undefined)
  assert.equal(act(migrated, { kind: 'deploy', type: 1 }, 1), undefined)
  depart(migrated, 1)
  assert.equal(act(migrated, { kind: 'deploy', type: 0 }, 2), undefined)
  const oldRowan = migrated.party.find(p => p.player === 2)
  assert.deepEqual(
    { level: oldRowan.level, xp: oldRowan.xp, points: oldRowan.points, learned: oldRowan.learned, inventory: oldRowan.inventory },
    { level: 4, xp: 12, points: 1, learned: { pin: 2 }, inventory: slots(2) },
  )
})

test('a destination redirected to closest ground still clears on arrival', () => {
  const g = heroWorld('forest', 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const paths = playerRoute(g)
  let tree, stand
  for (let i = 0; i < W * 21 && stand == null; i++) {
    if (!treeAt(g, i)) continue
    for (const n of [i + 1, i - 1, i + W, i - W]) {
      const adjacent = Math.abs((n % W) - (i % W)) +
        Math.abs(Math.floor(n / W) - Math.floor(i / W)) === 1
      if (adjacent && paths[n] >= 0) {
        tree = i
        stand = n
        break
      }
    }
  }
  assert.ok(tree != null && stand != null)
  const h = g.party[0]
  Object.assign(h, {
    i: stand, to: stand, a: x(stand, g.width), b: y(stand, g.width),
    destination: [x(tree, g.width), y(tree, g.width)], target: null, orders: [], moving: false,
  })
  for (let n = 0; n < 30 && h.destination; n++) step(g)
  assert.equal(h.destination, null)
  assert.equal(h.moving, false)
})

test('unused heroes keep pace through passive bench XP', () => {
  const share = rules.loadouts.leveling.benchXpShare
  assert.ok(share > 0.7 && share < 1)
  const g = heroWorld('forest')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  const h = g.party[0]
  assert.deepEqual(Object.keys(g.heroProgress).map(Number).sort(), [0, 1, 2])
  awardXp(g, 10, h.a, h.b)
  assert.equal(h.xp, 10)
  assert.equal(g.heroProgress[0].xp, 10)
  assert.ok(Math.abs(g.heroProgress[1].xp - 10 * share) < 1e-9)
  assert.ok(Math.abs(g.heroProgress[2].xp - 10 * share) < 1e-9)

  awardXp(g, xpForLevel(1) * 4, h.a, h.b)
  const played = h.level
  assert.ok(g.heroProgress[1].level >= played - 1)
  assert.equal(act(g, { kind: 'redeploy' }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 1), undefined)
  assert.equal(g.party[0].level, g.heroProgress[1].level)
  depart(g, 1)
})

test('builders cannot earn bench XP for the first hero deployment', () => {
  const g = fresh('ruins', 1, 1)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  const h = g.party[0]
  awardXp(g, xpForLevel(1) * 4, h.a, h.b)
  for (const hero of Object.values(g.heroProgress)) {
    assert.equal(hero.level, 1)
    assert.equal(hero.xp, 0)
  }
  assert.equal(act(g, { kind: 'redeploy' }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(g.party[0].level, 1)
})

test('bench XP requires a living active hero in range of each kill', () => {
  const g = party()
  const h = g.party[0]
  awardXp(g, 10, h.a + rules.loadouts.leveling.xpRange + 1, h.b)
  h.respawn = 10
  awardXp(g, 10, h.a, h.b)
  h.respawn = 0
  h.active = false
  awardXp(g, 10, h.a, h.b)
  assert.equal(h.xp, 0)
  assert.equal(g.heroProgress[1].xp, 0)
})

test('new Journeys meet all Wardens together at the Sunken Road discovery', () => {
  const g = fresh('journey', 1, 1)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 1), undefined)
  for (const frontier of [1, 2, 3]) {
    assert.equal(act(g, { kind: 'discover', slot: frontier, i: ruinTile(g, frontier) }, 1), undefined)
    assert.deepEqual(Object.keys(g.heroProgress).filter(key => Number(key) >= 0), [])
    onward(g)
  }
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }, 1), undefined)
  for (let type = 0; type < rules.loadouts.heroes.length; type++)
    assert.equal(g.heroProgress[type]?.level, 1)
})

test('XP gain soft-caps above the area expected level without a hard cap', () => {
  const g = party()
  const [h] = g.party
  const { levelsPerArea, overLevelScale, minXpScale } = rules.loadouts.leveling
  assert.equal(areasRevealed(g), 1)
  assert.equal(expectedLevel(g), levelsPerArea)
  assert.equal(xpScale(g, h), 1)
  const expected = expectedLevel(g)
  Object.assign(h, { level: expected - 1, xp: 0, points: 0 })
  gainXp(g, h, xpForLevel(expected - 1))
  assert.equal(h.level, expected)
  assert.equal(h.points, 1)
  assert.equal(xpScale(g, h), overLevelScale)
  Object.assign(h, { level: expected, xp: 0 })
  gainXp(g, h, 10)
  assert.ok(Math.abs(h.xp - 10 * overLevelScale) < 1e-9)
  Object.assign(h, { level: expected + 1, xp: 0 })
  assert.ok(Math.abs(xpScale(g, h) - Math.max(minXpScale, overLevelScale ** 2)) < 1e-9)
  Object.assign(h, { level: expected + 50, xp: 0 })
  assert.equal(xpScale(g, h), minXpScale)
  Object.assign(h, { level: expected, xp: 0, points: 0 })
  gainXp(g, h, 1e6)
  assert.ok(h.level > 12)
  assert.equal(h.points, h.level - expected)
  g.mode = 'journey'
  g.frontier = 2
  assert.equal(areasRevealed(g), 2)
  assert.equal(expectedLevel(g), 2 * levelsPerArea)
  Object.assign(h, { level: 2 * levelsPerArea - 1, xp: 0 })
  assert.equal(xpScale(g, h), 1)
  Object.assign(h, { level: 2 * levelsPerArea, xp: 0 })
  assert.equal(xpScale(g, h), overLevelScale)
  g.mode = 'ruins'
  g.depth = 3
  assert.equal(areasRevealed(g), 3)
})

test('new Journeys expect level 4 at the first hero-siege on the Sunken Road', () => {
  const { levelsPerArea } = rules.loadouts.leveling
  const g = fresh('journey', 1, 1)
  assert.equal(g.discovered, 0)
  for (const frontier of [1, 2, 3, 4]) {
    g.frontier = frontier
    assert.equal(areasRevealed(g), 1)
    assert.equal(expectedLevel(g), levelsPerArea)
  }
  g.frontier = 5
  assert.equal(areasRevealed(g), 2)
  assert.equal(expectedLevel(g), 2 * levelsPerArea)
  // Older Journeys without discovery progress count from their first frontier.
  delete g.discovered
  g.frontier = 4
  assert.equal(expectedLevel(g), 4 * levelsPerArea)
})

test('restoring a save repairs ultimate ranks above the level requirement and refunds points', () => {
  const g = fresh('journey', 1, 1)
  g.discovered = 4
  g.frontier = 4
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  Object.assign(h, {
    level: 7, xp: 0, points: 0, learned: { pin: 4, bola: 1, arrowstorm: 2 },
    hp: heroStats(h).hp,
  })
  depart(g, 1)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('journey', 1, 1)
  restored.discovered = 4
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'deploy', type: 0 }), undefined)
  const repaired = restored.party[0]
  assert.equal(repaired.learned.arrowstorm, 1)
  assert.equal(repaired.points, 1)
})

test('only Warden damage against ordinary defense waves is reduced', () => {
  const g = party()
  const source = { attack: 30, magic: 10 }
  const h = g.party[0]
  const target = { ...enemy(START, 200), type: 'raider' }
  characterDamage(g, h, target, source)
  assert.equal(target.hp, 196)
  g.units = [target]
  impact(g, target, source)
  assert.equal(target.hp, 156)
  characterDamage(g, { type: -1 }, target, source)
  assert.equal(target.hp, 116)
  target.task = 'officer'
  characterDamage(g, h, target, source)
  assert.equal(target.hp, 76)
  delete target.task
  g.area = 'ruins'
  characterDamage(g, h, target, source)
  assert.equal(target.hp, 36)
})

test('friendly Hex expires on respawn even while its timer is frozen during death', () => {
  const g = heroWorld('ravine', 1)
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
  const [caster, ally] = g.party
  Object.assign(caster, station(cell(12, 10, g.width), g.width))
  Object.assign(ally, station(cell(13, 10, g.width), g.width))
  start(g)
  assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: ally.i, a: ally.a, b: ally.b }), undefined)
  assert.ok(ally.vulnTicks > 0 && ally.slowTicks > 0)
  ally.hp = 0
  ally.respawn = 1
  step(g)
  assert.equal(ally.hp, heroStats(ally).hp)
  assert.equal(ally.slowTicks, 0)
  assert.equal(ally.vulnTicks, 0)
  assert.equal(ally.vuln, 0)
})
