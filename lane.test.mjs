import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, W, depart } from './public/game.js'
import { rules, waveSize, difficultyStats } from './public/config.js'
import { treeAt, cell } from './public/world.js'
import { validate } from './catalog.mjs'
import { start, act as play } from './tests/helpers.mjs'
import { tile, walkTo, winCamp, forestSave } from './tests/journey.mjs'

test('journey Sunken Road pushes leftward into the new frontier', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.area, 'ruins')
  assert.equal(g.frontier, 2)
  const allyNexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === 2)
  const enemyNexus = g.units.find(u => u.structure === 'Nexus' && u.sector === 2)
  assert.equal(allyNexus.i, tile(g, 2, START + W - 2))
  assert.equal(enemyNexus.i, tile(g, 2, START + 1))
  assert.ok(allyNexus.a > enemyNexus.a)
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(g.party[0].i, tile(g, 2, START + 28))
  start(g)
  step(g)
  const allyCreep = g.allies.find(u => !u.structure)
  const enemyCreep = g.units.find(u => !u.structure && u.type !== 'champion')
  assert.ok(allyCreep && enemyCreep)
  const allyBefore = allyCreep.a, enemyBefore = enemyCreep.a
  assert.ok(allyBefore < allyNexus.a && allyBefore > allyNexus.a - 1)
  assert.ok(enemyBefore > enemyNexus.a && enemyBefore < enemyNexus.a + 1)
  step(g)
  assert.ok(allyCreep.a < allyBefore)
  assert.ok(enemyCreep.a > enemyBefore)
  const practice = fresh('ruins')
  assert.equal(practice.units.find(u => u.structure === 'Nexus').a, 1)
  assert.equal(practice.allies.find(u => u.structure === 'Nexus').a, W - 2)
})

test('journey Sunken Road starts its own lane clock with Rook and no early vanguards', () => {
  const g = forestSave(6)
  play(g, { kind: 'deploy', type: -1 })
  g.tick = 900
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.area, 'ruins')
  const baseline = g.tick
  assert.equal(g.laneStart, baseline)
  assert.ok(baseline > 0)
  start(g)
  step(g)
  assert.ok(g.units.some(u => u.type === 'champion'), 'Rook spawns without resetting the world tick')
  assert.ok(!g.units.some(u => u.type === 'guard'), 'vanguards wait for the lane guard wave')
  assert.ok(g.units.some(u => !u.structure && u.type !== 'champion'), 'first creep wave spawns at lane elapsed zero')
  g.tick = baseline + rules.wave.lane.interval * rules.wave.lane.guardStart
  step(g)
  assert.ok(g.units.some(u => u.type === 'guard'), 'vanguards arrive at the configured lane wave')
})

test('Sunken Road creeps stay inside the lane while chasing an off-lane hero', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  g.phase = 'play'
  g.tick = 10
  g.reviveAt = 1e9
  for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
  const h = g.party[0]
  Object.assign(h, {
    a: 15, b: 13.5, i: cell(15, 13.5, g.width), to: cell(15, 13.5, g.width),
    destination: null, target: null, orders: [], moving: false,
  })
  const creep = {
    id: ++g.serial, type: 'raider', a: 15, b: 10,
    i: cell(15, 10, g.width), to: cell(15, 10, g.width),
    hp: 100, max: 100, ready: 0, sector: 1,
  }
  g.units.push(creep)
  for (let n = 0; n < 80; n++) {
    step(g)
    assert.ok(creep.b >= 8.2 - 1e-9 && creep.b <= 11.8 + 1e-9)
    assert.notEqual(creep.i, null)
  }
  assert.equal(creep.b, 11.8)
})

test('Sunken Road lane strikes respect armor and drop stale hero targets', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  g.phase = 'play'
  g.tick = 1
  g.reviveAt = 1e9
  for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
  const tower = g.allies.find(u => u.structure === 'Tower' && u.a === W - 1 - 10)
  assert.ok(tower)
  tower.ready = 0
  const guard = {
    id: ++g.serial, type: 'guard', a: 21, b: 10, i: cell(21, 10, g.width), to: cell(21, 10, g.width),
    max: 100, hp: 100, ready: 0, sector: 1,
  }
  g.units.push(guard)
  step(g)
  const expected = Math.max(1, Math.round(
    rules.wave.lane.towerAttack * (100 - rules.wave.enemies.guard.armor) / 100,
  ))
  assert.equal(guard.hp, 100 - expected)

  const chase = fresh('ruins')
  assert.equal(play(chase, { kind: 'deploy', type: 0 }), undefined)
  chase.phase = 'play'
  chase.tick = 10
  chase.reviveAt = 1e9
  for (const s of [...chase.units, ...chase.allies]) if (s.structure) s.ready = 1e9
  const h = chase.party[0]
  const from = cell(15, 10, chase.width)
  Object.assign(h, {
    a: 15, b: 10, i: from, to: from, destination: null, target: null, orders: [], moving: false,
  })
  const target = {
    id: ++chase.serial, type: 'raider', a: 25, b: 10,
    i: cell(25, 10, chase.width), to: cell(25, 10, chase.width),
    hp: 100, max: 100, ready: 0, sector: 1,
  }
  chase.units.push(target)
  assert.equal(play(chase, { kind: 'attack', id: target.id }), undefined)
  for (let n = 0; n < 5; n++) step(chase)
  assert.equal(h.moving, true)
  target.hp = 0
  step(chase)
  assert.equal(h.target, null)
  assert.equal(h.moving, false)
  assert.equal(h.to, h.i)
})

test('lane rejects building on the road and locked objectives, keeps running when empty, and respawns both heroes', () => {
  const g = fresh('ruins')
  assert.ok(play(g, { kind: 'build', i: START + 3 }))
  assert.ok(play(g, { kind: 'fps' }))
  play(g, { kind: 'deploy' })
  const tree = [...Array(W * 21).keys()].find((i) => treeAt(g, i))
  assert.ok(tree != null, 'ruins have generated trees')
  assert.ok(play(g, { kind: 'move', i: tree }))
  start(g)
  step(g)
  const nexus = g.units.find(u => u.structure === 'Nexus')
  assert.ok(play(g, { kind: 'attack', id: nexus.id }))
  const rook = g.units.find(u => u.type === 'champion')
  rook.hp = 0
  step(g)
  assert.ok(!g.units.includes(rook))
  g.party = []
  const tick = g.tick
  step(g)
  assert.equal(g.tick, tick + 1)
  play(g, { kind: 'deploy' })
  g.party[0].hp = 1
  play(g, { kind: 'move', i: START + 9 })
  for (let n = 0; n < 100 && !g.party[0].respawn; n++) step(g)
  assert.ok(g.party[0].respawn)
  for (let n = 0; n < 170; n++) step(g)
  assert.ok(g.party[0].hp > 0)
  assert.ok(g.units.some(u => u.type === 'champion' && u.id !== rook.id))
})

test('an unattended lane loses its nexus and replay keeps the practice mode', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy' })
  start(g)
  for (let n = 0; n < 5000 && g.phase === 'play'; n++) step(g)
  assert.equal(g.phase, 'lost')
  assert.ok(!g.allies.some(u => u.structure === 'Nexus'))
  assert.equal(g.hp, rules.wave.hearts)
  const seed = g.seed
  play(g, { kind: 'reset' })
  assert.equal(g.mode, 'endless')
  assert.equal(g.area, 'ruins')
  assert.notEqual(g.seed, seed)
})

test('defense waves cannot require hero damage', () => {
  const config = structuredClone(rules)
  config.wave.forest[0].pattern.push('champion')
  assert.throws(() => validate(config), /Role enemy/)
})

test('Sunken Road vanguard HP grows gently to a cap and lane kills grant XP', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy', type: 0 })
  assert.equal(play(g, { kind: 'learn', slot: 0 }), undefined)
  start(g)
  const lane = rules.wave.lane
  const h = g.party[0]
  const spawnGuard = (offset) => {
    g.units = g.units.filter(u => u.structure)
    g.tick = lane.interval * offset
    step(g)
    return g.units.filter(u => u.type === 'guard').at(-1)
  }
  const scaled = hp => Math.max(1, Math.round(hp * difficultyStats(g).health))
  const first = spawnGuard(lane.guardStart)
  assert.ok(first)
  assert.equal(first.max, scaled(lane.guardHP))
  const second = spawnGuard(lane.guardStart + 1)
  assert.equal(second.max, scaled(lane.guardHP + lane.guardGrowth))
  const capped = spawnGuard(lane.guardStart + 100)
  assert.equal(capped.max, scaled(lane.guardMax))
  assert.ok(capped.max > second.max)
  g.units = [{ id: 9999, type: 'guard', i: h.i + 1, to: h.i + 1, p: 0, a: h.a + 1, b: h.b, hp: 1, max: 42, ready: 0 }]
  h.xp = 0
  assert.equal(play(g, { kind: 'cast', slot: 0, i: h.i + 1, a: h.a + 1, b: h.b }), undefined)
  assert.equal(h.xp, rules.wave.enemies.guard.xp)
})

test('ruins kills fund the ravine and lane bounty soft-caps after its budget', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: 0 })
  assert.equal(play(g, { kind: 'learn', slot: 0 }), undefined)
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.area, 'ruins')
  assert.equal(g.frontier, 2)
  g.gold = 0
  start(g)
  const h = g.party[0]
  const kill = (type) => {
    g.units = [{ id: ++g.serial, type, i: h.i + 1, to: h.i + 1, p: 0, a: h.a + 1, b: h.b, hp: 1, max: 42, ready: 0 }]
    h.cool[0] = 0
    assert.equal(play(g, { kind: 'cast', slot: 0, i: h.i + 1, a: h.a + 1, b: h.b }), undefined)
  }
  const guard = rules.wave.enemies.guard.reward
  for (let n = 0; n < 3; n++) kill('guard')
  assert.equal(g.gold, guard * 3)
  assert.equal(g.laneGold, guard * 3)
  assert.equal(g.personalGold[h.player], guard * 3 / 2)
  const lane = rules.wave.lane
  g.laneGold = lane.goldBudget
  const before = g.gold
  kill('champion')
  assert.equal(g.gold - before, Math.round(rules.wave.enemies.champion.reward * lane.overGoldScale))
  g.laneGold = lane.goldBudget * 100
  const floored = g.gold
  kill('champion')
  assert.equal(g.gold - floored, Math.max(1, Math.round(rules.wave.enemies.champion.reward * lane.minGoldScale)))

  delete g.personalGold
  g.gold = guard * 3
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  assert.equal(g.phase, 'plan')
  assert.equal(g.gold, guard * 3)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  walkTo(g, tile(g, 4, START + 28))
  assert.equal(play(g, { kind: 'build', i: tile(g, 4, START + 28 - 2 * W) }), undefined)
  assert.equal(g.gold, guard * 3 - rules.towers[0].levels[0].cost)
})
