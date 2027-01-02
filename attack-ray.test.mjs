import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState } from './public/game.js'
import { act, heroWorld, start } from './tests/helpers.mjs'
import { attackRay, endpoints } from './public/attack-ray.js'
import { controlChampion, spawnChampion } from './public/ai.js'
import { station } from './public/units.js'
import { rules, waveSize, heroStats, heroArmor, heroSpeed } from './public/config.js'
import { emptyBattleStats } from './public/battle-stats.js'
import { hurtHero, impact } from './public/combat.js'
import { cell } from './public/world.js'
import { weaponEffects } from './public/effects.js'

const tower = (a, type = 2) => ({ i: cell(a, 10), type, level: 0, ready: 0, spent: 14 })
function target(g, a, b = 10) {
  const u = { ...station(cell(a, b)), a, b, type: 'raider', id: ++g.serial, hp: 100, max: 100, pause: 40 }
  g.units.push(u)
  return u
}

function arena(type = 0, slot) {
  const g = heroWorld('forest', 7)
  assert.equal(act(g, { kind: 'deploy', type }), undefined)
  if (slot != null) assert.equal(act(g, { kind: 'learn', slot }), undefined)
  start(g)
  g.spawned = waveSize(g)
  Object.assign(g.party[0], station(cell(8, 10)))
  g.towers.push({ ...tower(10), ready: 10000 })
  return g
}

test('a holding hero and a tower skip allies and cover and credit the firing seat', () => {
  for (const mobile of [true, false]) {
    const g = arena()
    g.battleStats = emptyBattleStats()
    const h = g.party[0]
    const ally = Object.assign(target(g, 9), { side: 0 })
    const blocked = target(g, 11)
    const exposed = target(g, 5)
    if (mobile) {
      h.side = 0
      assert.equal(act(g, { kind: 'hold' }), undefined)
    } else {
      Object.assign(h, station(cell(8, 8)))
      g.towers.push({ ...tower(8), owner: 2, focusId: ally.id })
    }
    for (let n = 0; n < 15 && exposed.hp === 100; n++) step(g)
    assert.equal(ally.hp, 100)
    assert.equal(blocked.hp, 100)
    assert.ok(exposed.hp < 100)
    assert.equal(g.battleStats.team.damage, 100 - exposed.hp)
    assert.equal(g.battleStats.players[mobile ? 1 : 2].damage, 100 - exposed.hp)
  }
})

test('Watchtower and Spire ignore themselves, skip blocked targets and hold fire behind cover', () => {
  for (const type of [0, 2]) {
    const g = arena()
    const gun = tower(9, type)
    g.towers.push(gun)
    const hidden = target(g, 11)
    const ray = attackRay(g, gun, hidden)
    assert.equal(ray.owner, g.towers[0])
    assert.equal(ray.clear, false)
    step(g)
    assert.equal(g.shots.length, 0)
    assert.equal(gun.ready, 0)
    const visible = target(g, 7)
    step(g)
    assert.equal(hidden.hp, 100)
    assert.ok(visible.hp < 100)
    assert.deepEqual(g.shots[0].target, [7,10])
  }
  const g = fresh('camp', 1, 7)
  const gun = { ...tower(8, 0), i: cell(8, 5, g.width, g.height) }
  g.towers.push(gun)
  assert.equal(attackRay(g, gun, { a: 12, b: 5 }).clear, false)
})

test('Watchtower and Spire shots hit friendly heroes in the firing line', () => {
  for (const type of [0, 2]) {
    const g = arena()
    const hero = g.party[0]
    const start = hero.hp
    const stats = rules.towers[type].levels[0]
    const damage = Math.max(1, Math.round(stats.attack * (100 - heroArmor(hero)) / 100 + stats.magic))
    g.towers.push(tower(9, type))
    target(g, 7).stun = 10
    step(g)
    assert.equal(hero.hp, start - damage, 'a friendly hero between the tower and its target is hit')
    assert.ok(g.units[0].hp < 100, 'the enemy target still takes the shot')

    const clear = arena()
    const offLine = clear.party[0]
    const before = offLine.hp
    clear.towers.push(tower(9, type))
    target(clear, 7, 12).stun = 10
    step(clear)
    assert.equal(offLine.hp, before, 'heroes away from the firing line are safe')
  }
})

test('friendly tower fire respects shields and can down a hero', () => {
  const g = arena()
  const hero = g.party[0]
  const start = hero.hp
  hero.shield = 2
  hero.shieldTicks = 20
  g.towers.push(tower(9, 0))
  target(g, 7).stun = 10
  step(g)
  assert.equal(hero.shield, 0)
  assert.equal(hero.hp, start - 1, 'a 3-damage shot spends 2 on the shield and 1 on health')

  const down = arena()
  const victim = down.party[0]
  victim.hp = 1
  down.towers.push(tower(9, 0))
  target(down, 7).stun = 10
  step(down)
  assert.equal(victim.hp, 0)
  assert.ok(victim.respawn > 0, 'friendly fire starts the normal respawn countdown')
})

test('friendly tower fire applies armor, shields and vulnerability only to active named heroes', () => {
  const g = arena(2)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 3), undefined)
  const hero = g.party.find(p => p.player === 1)
  const builder = g.party.find(p => p.player === 2)
  const inactive = g.party.find(p => p.player === 3)
  inactive.active = false
  for (const h of [builder, inactive]) Object.assign(h, station(cell(8, 10, g.width, g.height), g.width, g.height))
  hero.shield = 1
  hero.shieldTicks = 20
  hero.vuln = 25
  hero.vulnTicks = 20
  const armor = heroArmor(hero)
  assert.equal(armor, 50)
  const stats = rules.towers[0].levels[0]
  g.towers.push(tower(9, 0))
  target(g, 7).stun = 10
  const hp = hero.hp, builderHp = builder.hp, inactiveHp = inactive.hp
  step(g)
  const dealt = Math.max(1, Math.round(stats.attack * (100 - armor) / 100 * 1.25))
  assert.equal(dealt, 2)
  assert.equal(hero.shield, 0)
  assert.equal(hero.hp, hp - (dealt - 1))
  assert.equal(hero.vulnTicks, 19)
  assert.equal(builder.hp, builderHp)
  assert.equal(inactive.hp, inactiveHp)
})

test('tower magic bypasses resistance while friendly spells use it', () => {
  const g = arena()
  const hero = g.party[0], original = rules.loadouts.heroes[hero.type]
  rules.loadouts.heroes[hero.type] = { ...original, resist: 75 }
  try {
    const stats = rules.towers[1].levels[1]
    g.towers.push({ ...tower(9, 1), level: 1 })
    target(g, 7).stun = 10
    const hp = hero.hp
    step(g)
    assert.equal(hp - hero.hp, stats.magic)
    assert.equal(hurtHero(hero, stats), Math.max(1, Math.round(stats.magic / 4)))
  } finally {
    rules.loadouts.heroes[hero.type] = original
  }
})

test('friendly blasts behind cover stay safe and Frost line hits chill for the tower duration', () => {
  for (const type of [1, 3]) {
    const g = arena(0)
    assert.equal(act(g, { kind: 'deploy', type: 2 }, 2), undefined)
    const visible = g.party.find(p => p.player === 1)
    const hidden = g.party.find(p => p.player === 2)
    g.towers.push({ ...tower(7, type), level: 1 })
    const stats = rules.towers[type].levels[1]
    Object.assign(visible, station(cell(8.5, 10, g.width, g.height), g.width, g.height), { a: 8.5, b: 10 })
    Object.assign(hidden, station(cell(10.75, 10, g.width, g.height), g.width, g.height), { a: 10.75, b: 10 })
    target(g, 9.25).stun = 10
    const hiddenHp = hidden.hp
    step(g)
    const expected = Math.max(1, Math.round(stats.magic))
    assert.equal(visible.hp, heroStats(visible).hp - expected)
    if (type === 3) {
      assert.equal(visible.slow, stats.slow)
      assert.equal(visible.slowTicks, stats.slowTicks - 1)
    }
    assert.equal(hidden.hp, hiddenHp)
    assert.equal(hidden.slow ?? 0, 0)
    assert.equal(hidden.slowTicks ?? 0, 0)
  }

  const g = arena()
  const hero = g.party[0]
  const stats = rules.towers[3].levels[0]
  g.towers.push(tower(9, 3))
  target(g, 7).stun = 10
  step(g)
  assert.equal(hero.slow, stats.slow)
  assert.equal(hero.slowTicks, stats.slowTicks - 1)
})

test('Ember and Frost blasts also hit exposed friendly heroes and chill them', () => {
  for (const type of [1, 3]) {
    const g = arena()
    const hero = g.party[0]
    const start = hero.hp, baseSpeed = heroSpeed(hero)
    const stats = rules.towers[type].levels[0]
    g.towers = [{ ...tower(11, type), ready: 0 }]
    Object.assign(hero, { a: 9.8, b: 10.9, i: cell(9.8, 10.9, g.width, g.height), to: cell(9.8, 10.9, g.width, g.height) })
    target(g, 9, 10).stun = 10
    step(g)
    const expected = Math.max(1, Math.round(stats.magic))
    assert.equal(hero.hp, start - expected)
    if (type === 3) {
      assert.equal(hero.slow, stats.slow)
      assert.ok(hero.slowTicks > 0)
      assert.ok(heroSpeed(hero) < baseSpeed)
    }
  }
})

test('Ember and Frost splash require exposure even within the blast radius', () => {
  for (const type of [1, 3]) {
    const g = arena()
    const primary = target(g, 9.25), hidden = target(g, 10.75), visible = target(g, 8)
    impact(g, primary, rules.towers[type].levels[2])
    assert.ok(visible.hp < 100 && primary.hp < 100)
    assert.equal(hidden.hp, 100)
    assert.equal(hidden.slow, undefined)
    if (type === 3) assert.ok(visible.slow > 0)
  }
})

test('a blocked basic shot misses, keeps its exact wall contact after reload and draws at that height', () => {
  const g = arena()
  const u = target(g, 11)
  const ray = attackRay(g, g.party[0], u)
  g.party[0].target = u.id
  step(g)
  for (let n = 0; n < 8 && g.party[0].windup; n++) step(g)
  assert.equal(u.hp, 100)
  assert.ok(g.party[0].ready > g.tick)
  const restored = {}
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  const shot = restored.shots[0]
  assert.deepEqual(shot.target, endpoints(ray).target)
  assert.ok(shot.target[0] > 9.5 && shot.target[0] < 10)
  const sparks = []
  const draw = weaponEffects({ spark(...args) { sparks.push(args); return { rotation: { set() {} } } } })
  shot.life = 1
  draw(restored, 1, () => 99)
  assert.deepEqual(sparks[0].slice(0,3), [ray.end.a, ray.end.z, ray.end.b])
})

test('piercing stops at the wall and contact marks use the shortened segment', () => {
  const g = arena(0, 0)
  const visible = target(g, 9), hidden = target(g, 11)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: hidden.i }), undefined)
  const shot = g.shots.at(-1)
  assert.equal(shot.contacts.length, 1)
  assert.equal(8 + shot.contacts[0]*(shot.target[0]-8), 9)
  assert.ok(shot.target[0] < 10 && visible.slow > 0)
  assert.equal(hidden.hp, 100)
  assert.equal(hidden.slow, undefined)
})

test('Bola bursts against the incident face and a vault can cross but cannot land in cover', () => {
  const g = arena(0, 2)
  const visible = target(g, 9), hidden = target(g, 11)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: hidden.i }), undefined)
  const shot = g.shots.at(-1)
  assert.ok(shot.point[0] > 9.5 && shot.point[0] < 10)
  assert.ok(visible.stun > 0)
  assert.equal(hidden.stun, undefined)
  const v = arena(0, 1)
  assert.equal(act(v, { kind: 'cast', slot: 1, i: cell(10,10) }), 'Cannot leap there')
  assert.equal(act(v, { kind: 'cast', slot: 1, i: cell(11,10) }), undefined)
  assert.equal(v.party[0].a, 11)
})

test('Bulwark shields through cover while its bash requires a clear ray', () => {
  const g = arena(2, 1)
  const h = g.party[0]
  Object.assign(h, station(cell(9, 10)))
  const hidden = target(g, 11)
  const friend = { ...h, ...station(hidden.i), player: 2 }
  g.party.push(friend)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, self: true }), undefined)
  assert.equal(hidden.hp, 100)
  assert.ok(friend.shield > 0)
})

test('lane structures accept surface hits and block attacks beyond them', () => {
  const g = fresh('ruins', 1, 7)
  const outer = g.units[0], inner = g.units[1]
  const creep = target(g, 11)
  const direct = attackRay(g, creep, outer)
  assert.ok(direct.clear && direct.fraction < 1)
  assert.equal(direct.owner, outer)
  assert.equal(attackRay(g, creep, inner).clear, false)
  assert.equal(attackRay(g, outer, creep).clear, true)
  assert.equal(attackRay(g, inner, creep).clear, false)
  const rook = spawnChampion(g)
  Object.assign(rook, station(cell(9,10)))
  g.allies.push(creep)
  for (const shape of ['line', 'circle', 'self']) {
    rook.cast = { at: g.tick, shape, from: [9,10], point: shape === 'self' ? [9,10] : [11,10],
      dx: 1, dy: 0, range: 6, radius: 3, attack: 30, magic: 0 }
    controlChampion(g, rook, () => assert.fail('unexpected basic attack'))
    assert.equal(creep.hp, 100)
  }
})
