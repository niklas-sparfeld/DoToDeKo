import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, W } from './public/game.js'
import { rules, heroStats, configure, xpForLevel, xpScaleAtLevel, difficultyAttack, difficultyStats } from './public/config.js'
import { cell } from './public/world.js'
import { championSkill, controlChampion, grantChampionXp, spawnChampion } from './public/ai.js'
import { validate } from './catalog.mjs'
import { act as play } from './tests/helpers.mjs'

function creep(g, a, b, hp) {
  const i = cell(a, b, g.width)
  return { a, b, i, to: i, type: 'raider', max: hp, hp, ready: 0, sector: 1 }
}
function place(g, u, a, b) {
  Object.assign(u, {
    a, b, i: cell(a, b, g.width), to: cell(a, b, g.width),
    destination: null, target: null, orders: [], moving: false,
  })
}
function arena(type = 0) {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type }), undefined)
  g.countdown = 1
  step(g)
  step(g)
  g.units = g.units.filter(u => u.structure || u.type === 'champion')
  g.allies = g.allies.filter(u => u.structure)
  for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
  const h = g.party[0]
  const rook = g.units.find(u => u.type === 'champion')
  assert.ok(rook)
  return { g, h, rook }
}

test('Rook telegraphs Quake and a moving hero can dodge it', () => {
  for (const dodge of [false, true]) {
    const { g, h, rook } = arena(0)
    place(g, h, 14.8, 10)
    place(g, rook, 12.5, 10)
    rook.ready = 1e9
    let pending = null, hpBefore = h.hp
    for (let n = 0; n < 100; n++) {
      step(g)
      if (rook.cast && !pending) {
        pending = { ...rook.cast }
        hpBefore = h.hp
        if (dodge) assert.equal(play(g, { kind: 'move', i: cell(17, 10, g.width) }), undefined)
        assert.ok(g.shots.some(s => s.cast && s.radius === rules.loadouts.skills.quake.radius))
      } else if (pending && !rook.cast) break
    }
    assert.ok(pending, 'Rook casts a skill')
    assert.equal(pending.slot, 0)
    if (dodge) {
      assert.equal(h.hp, hpBefore)
      assert.ok(h.a > 16)
    } else {
      const expected = Math.round(rules.loadouts.skills.quake.attack * difficultyAttack(g))
      assert.equal(h.hp, hpBefore - expected)
    }
  }
})

test('Rook unlocks area skills and leads a moving hero with the cast', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  Object.assign(h, { level: 3, points: 0, hp: heroStats(h).hp })
  g.countdown = 1
  step(g)
  step(g)
  g.units = g.units.filter(u => u.structure || u.type === 'champion')
  g.allies = g.allies.filter(u => u.structure)
  for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
  place(g, h, 15.2, 10)
  h.destination = [18, 10]
  const rook = g.units.find(u => u.type === 'champion')
  place(g, rook, 12, 10)
  rook.ready = 1e9
  let cast = null
  for (let n = 0; n < 30 && !cast; n++) {
    step(g)
    if (rook.cast) cast = { ...rook.cast, heroX: h.a }
  }
  assert.ok(cast)
  assert.equal(cast.slot, 2)
  assert.equal(cast.shape, 'circle')
  assert.ok(cast.point[0] > cast.heroX + 1, 'aims ahead of the moving hero')
  const from = cast.from[0]
  const distance = cast.point[0] - from
  assert.ok(distance > 3 && distance <= rules.loadouts.skills.nova.range)
})

test('Rook last-hits a low creep before pushing and earns nearby lane XP', () => {
  const { g, h, rook } = arena(0)
  place(g, h, 28, 10)
  place(g, rook, 12.5, 10)
  rook.ready = g.tick
  rook.skillReady = [1e9, 1e9, 1e9, 1e9]
  const low = creep(g, 13.4, 10, 1)
  const full = creep(g, 13.8, 9.5, rules.wave.lane.creepHP)
  const shielded = { ...creep(g, 13.2, 10, 1), shield: rook.attack * 2 }
  g.allies.push(shielded, low, full)
  step(g)
  assert.equal(shielded.shield, rook.attack * 2, 'Rook chooses an actual kill over a closer shielded creep')
  assert.ok(!g.allies.includes(low))
  assert.equal(full.hp, full.max)
  assert.ok(rook.ready > g.tick)
  assert.equal(g.aiXp, rules.wave.enemies.raider.xp)
})

test('Rook refuses to stand in tower fire without his own creeps', () => {
  const { g, h, rook } = arena(0)
  place(g, h, 28, 10)
  place(g, rook, 16, 10)
  rook.ready = 1e9
  rook.skillReady = [1e9, 1e9, 1e9, 1e9]
  const tower = g.allies.find(u => u.structure === 'Tower' && u.a === 20)
  const hp = tower.hp
  tower.ready = 0
  for (let n = 0; n < 30; n++) step(g)
  assert.ok(Math.hypot(rook.a - tower.a, rook.b - tower.b) > rules.wave.lane.towerRange)
  assert.ok(rook.a < 15)
  assert.equal(tower.hp, hp)
})

test('Rook retreats at low health, recalls behind his towers and returns healed', () => {
  const { g, h, rook } = arena(0)
  place(g, h, 22, 10)
  place(g, rook, 14.5, 10)
  rook.hp = 20
  rook.ready = 1e9
  rook.skillReady = [1e9, 1e9, 1e9, 1e9]
  let sawRetreat = false, sawRecall = false, returned = false
  for (let n = 0; n < 500; n++) {
    step(g)
    if (rook.state === 'retreat') sawRetreat = true
    if (rook.state === 'recall') sawRecall = true
    if (sawRecall && rook.state === 'lane' && rook.hp === rook.max) {
      returned = true
      break
    }
  }
  assert.ok(sawRetreat)
  assert.ok(sawRecall)
  assert.ok(returned)
  assert.equal(rook.hp, rook.max)
  assert.ok(rook.a < 4)
})

test('Rook levels with the party and unlocks his skill ranks', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  Object.assign(h, { level: 5, points: 0, hp: heroStats(h).hp })
  g.countdown = 1
  step(g)
  step(g)
  g.units = g.units.filter(u => u.structure || u.type === 'champion')
  g.allies = g.allies.filter(u => u.structure)
  const rook = g.units.find(u => u.type === 'champion')
  assert.equal(rook.level, 5)
  assert.equal(rook.max, Math.round((rules.wave.lane.championHP + 4 * 14) * difficultyStats(g).health))
  assert.equal(rook.attack, Math.round((rules.wave.lane.championAttack + 4 * 2) * difficultyAttack(g)))
  assert.equal(championSkill(rook, 0).rank, 2)
  assert.equal(championSkill(rook, 3), null)
  g.aiLevel = 6
  assert.equal(championSkill({ level: 6 }, 3).rank, 1)
  assert.equal(championSkill({ level: 11 }, 3).rank, 1)
  assert.equal(championSkill({ level: 12 }, 3).rank, 2)
  assert.equal(championSkill({ level: 18 }, 3).rank, 3)
  place(g, h, 28, 10)
  place(g, rook, 12, 10)
  g.allies.push(creep(g, 12.5, 10, 0))
  step(g)
  assert.ok(Math.abs(g.aiXp - rules.wave.enemies.raider.xp * xpScaleAtLevel(g, g.aiLevel)) < 1e-9)
})

test('Rook kill XP scales down above the expected level', () => {
  const g = fresh('journey', 1, 1)
  g.frontier = 4
  g.aiLevel = 4
  g.aiXp = 0
  grantChampionXp(g, xpForLevel(4))
  assert.equal(g.aiLevel, 4)
  assert.ok(Math.abs(g.aiXp - xpForLevel(4) * xpScaleAtLevel(g, 4)) < 1e-9)
  assert.equal(xpScaleAtLevel(g, 4), rules.loadouts.leveling.overLevelScale)
})

test('Rook base stats, speed and skill unlock/max ranks follow catalog edits', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.lane.championHP = 150
  c.wave.lane.championAttack = 20
  c.wave.enemies.champion.hp = 150
  c.wave.enemies.champion.attack = 20
  c.wave.enemies.champion.speed = 0.2
  c.loadouts.skills.quake.unlockLevel = 3
  c.loadouts.skills.quake.maxRank = 2
  validate(c)
  try {
    configure(c)
    assert.equal(championSkill({ level: 2 }, 0), null)
    assert.equal(championSkill({ level: 3 }, 0).rank, 1)
    assert.equal(championSkill({ level: 40 }, 0).rank, 2)
    const g = fresh('ruins')
    g.units = []
    g.allies = []
    g.tick = 0
    const rook = spawnChampion(g)
    assert.equal(rook.max, Math.round(150 * c.wave.difficulties.normal.health))
    assert.equal(rook.attack, Math.round(20 * c.wave.difficulties.normal.attack))
    rook.ready = 1e9
    rook.skillReady = [1e9, 1e9, 1e9, 1e9]
    const start = [rook.a, rook.b]
    controlChampion(g, rook, () => {})
    assert.ok(Math.abs(Math.hypot(rook.a - start[0], rook.b - start[1]) - 0.2) < 1e-9)
  } finally {
    configure(original)
  }
})

test('Rook magic skills bypass armor and use resistance against heroes', () => {
  const original = rules
  const c = structuredClone(original)
  c.loadouts.skills.quake.attack = 0
  c.loadouts.skills.quake.magic = 26
  validate(c)
  try {
    configure(c)
    const { g, h, rook } = arena(2)
    place(g, h, 14.8, 10)
    place(g, rook, 12.5, 10)
    rook.ready = 1e9
    rook.skillReady = [0, 1e9, 1e9, 1e9]
    const before = h.hp
    let released = false
    for (let n = 0; n < 100 && !released; n++) {
      const casting = !!rook.cast
      step(g)
      if (casting && !rook.cast) released = true
    }
    assert.ok(released)
    assert.equal(h.hp, before - Math.round(26 * difficultyAttack(g)))
  } finally {
    configure(original)
  }
})

test('lethal Quake cancels standing orders and grants one hero kill', () => {
  const { g, h, rook } = arena()
  place(g, h, 14.8, 10)
  place(g, rook, 12.5, 10)
  rook.ready = g.tick + 100
  assert.equal(play(g, { kind: 'hold' }), undefined)
  step(g)
  assert.ok(rook.cast)
  assert.ok(h.hold)
  h.hp = 1
  const xp = g.aiXp
  for (let n = 0; n < 100 && rook.cast; n++) step(g)
  assert.ok(h.respawn > 0)
  assert.equal(h.hold, false)
  assert.equal(h.windup, null)
  assert.equal(h.target, null)
  assert.ok(g.aiXp > xp || g.aiLevel > 1)
  const earned = g.aiXp
  step(g)
  assert.equal(g.aiXp, earned)
})
