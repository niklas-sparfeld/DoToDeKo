import test from 'node:test'
import assert from 'node:assert/strict'
import {
  fresh, step, START, END, W, x,
  depart, snapshotState, restoreState, sectorStart, sectorEnd, builtBuilds, usedBuilds,
} from './public/game.js'
import { plannedBuilds, ghostBlocked } from './public/actions.js'
import { buildingCap, onward, retreat } from './public/state.js'
import { rules, waveSize, heroStats, configure } from './public/config.js'
import { treeAt, lanePath, y, regionX, cell } from './public/world.js'
import { routeFor } from './public/pathing.js'
import { validate } from './catalog.mjs'
import { act, start } from './tests/helpers.mjs'

import { ruinTile } from './public/expedition.js'
const play = act
function discover(g) {
  const i = g.frontier <= 3 ? ruinTile(g, g.frontier) : null
  assert.equal(play(g, { kind: 'discover', slot: g.frontier, i }), undefined)
}
function tile(g, depth, local) {
  return Math.floor(local / W) * g.width + (local % W) + regionX(depth, g.frontier, g)
}
function mapWidth(frontier, firstCamp) {
  let camps = 0
  for (let depth = firstCamp; depth <= frontier; depth += 4) camps++
  return (frontier + camps) * W
}
function move(g, i) {
  assert.equal(play(g, { kind: 'move', i }), undefined)
  for (let n = 0; n < 180 && g.party[0].destination; n++) step(g)
  assert.equal(g.party[0].i, i)
}
function walkTo(g, i, player = 1) {
  const h = g.party.find(p => p.player === player)
  assert.equal(play(g, { kind: 'move', i }, player), undefined)
  for (let n = 0; n < 10000 && (h.destination || h.orders.length); n++) {
    const a = h.a, b = h.b
    step(g)
    assert.ok(Math.hypot(h.a - a, h.b - b) <= heroStats(h).speed + 1e-9)
  }
  assert.equal(h.i, i)
}
function siege(g, ready = false) {
  if (!ready) assert.equal(play(g, { kind: 'deploy' }), undefined)
  start(g)
  const h = g.party[0]
  for (let n = 0; n < 20000 && !g.camp && g.phase === 'play'; n++) {
    if (!h.respawn) {
      if ((h.points ?? 0) > 0)
        for (const slot of [0, 1, 2, 3]) if (!play(g, { kind: 'learn', slot })) break
      const u = g.units.filter(u => !u.locked).sort((a, b) => b.a - a.a)[0]
      if (u && h.target !== u.id) play(g, { kind: 'attack', id: u.id })
      if (u && h.a - u.a < 6)
        for (const slot of [0, 1, 2, 3]) play(g, { kind: 'cast', slot, i: u.i, a: u.a, b: u.b })
    }
    step(g)
  }
}

function winCamp(g) {
  assert.ok(g.camp)
  g.camp.winner = 0
  assert.equal(play(g, { kind: 'finishCamp' }), undefined)
}

// Pre-Ravine saves have a forest at depth one, including in their checkpoint.
function forestSave(seed) {
  const opening = fresh('forest', 1, seed)
  opening.mode = 'journey'
  const g = fresh()
  assert.ok(restoreState(g, { game: opening, checkpoint: opening }))
  assert.equal(g.firstCamp, 3)
  return g
}

test('a restored forest journey clears four waves, opens a siege and advances into the ravine', () => {
  const g = forestSave(6)
  assert.equal(g.width, W)
  assert.equal(g.frontier, 1)
  assert.equal(g.regions, undefined)
  assert.equal(g.visits, undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  play(g, { kind: 'move', i: START + 8, a: 7.5, b: 10 })
  for (let n = 0; n < 3; n++) step(g)
  assert.ok(play(g, { kind: 'fps' }))
  const tree = [...Array(W * 21).keys()].find((i) => treeAt(g, i))
  assert.ok(tree != null, 'forest has generated trees')
  assert.ok(play(g, { kind: 'build', i: tree }))
  for (const offset of [0, W, 2 * W, 3 * W, 3, 3 - W, 3 - 2 * W, 3 - 3 * W])
    assert.equal(play(g, { kind: 'build', i: START + 6 + offset }), undefined)
  for (let wave = 0; wave < 4; wave++) {
    assert.equal(g.wave, wave)
    for (const t of g.towers) play(g, { kind: 'upgrade', i: t.i })
    start(g)
    for (let i = 0; i < 2500 && g.phase === 'play'; i++) step(g)
    assert.equal(g.phase, 'plan')
  }
  assert.ok(g.reward)
  assert.equal(g.frontier, 2)
  assert.equal(g.depth, 2)
  assert.equal(g.width, 2 * W)
  assert.equal(g.area, 'ruins')
  assert.equal(g.party.length, 1)
  assert.equal(g.towers.length, 8)
  assert.ok(g.towers.some(t => t.i === tile(g, 1, START + 6)))
  const revealedGold = g.gold
  play(g, { kind: 'relic', slot: 2 })
  assert.equal(g.gold, revealedGold + 20)
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  walkTo(g, tile(g, 2, START + 28))
  siege(g, true)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  assert.equal(g.width, mapWidth(4, g.firstCamp))
  assert.equal(g.depth, 4)
  assert.ok(g.reward)
  assert.ok(g.laneGold > 0)
  const lanePaid = g.gold - revealedGold - 60
  assert.ok(lanePaid > 0 && lanePaid <= g.laneGold)
  if (g.laneGold <= rules.wave.lane.goldBudget) assert.equal(lanePaid, g.laneGold)
  else assert.ok(lanePaid < g.laneGold, 'lane bounty soft cap applies past its budget')
  play(g, { kind: 'relic', slot: 0 })
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, tile(g, 4, START + 14))

  for (const dx of [0, 1, -1, -2, -3]) for (const dy of [1, 2])
    assert.equal(play(g, { kind: 'build', i: tile(g, 4, START + 14 + dx + dy * W) }), undefined)
  assert.ok(g.towers.at(-1).building < rules.wave.buildTicks)
  for (let wave = 0; wave < 4; wave++) {
    for (const t of g.towers) play(g, { kind: 'upgrade', i: t.i })
    start(g)
    for (let i = 0; i < 2500 && g.phase === 'play'; i++) step(g)
  }
  assert.equal(g.frontier, 5)
  assert.equal(g.depth, 5)
  assert.equal(g.area, 'forest')
  assert.equal(g.width, mapWidth(5, g.firstCamp))
  assert.deepEqual(g.relics, [1, 0, 1])
  assert.equal(g.party.length, 1)
})

test('journey opens every new frontier on the side enemies enter from', () => {
  const g = forestSave()
  const play = command => act(g, command, 1)
  assert.equal(play({ kind: 'deploy', type: -1 }), undefined)
  start(g)
  step(g)
  const first = g.units[0]
  assert.equal(first.i, sectorStart(g))
  assert.ok(x(g.next[first.i], g.width) > x(first.i, g.width))

  g.wave = rules.wave.forest.length - 1
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.frontier, 2)
  assert.equal(g.area, 'ruins')
  assert.equal(x(sectorEnd(g, 2), g.width) + 1, x(sectorStart(g, 1), g.width))

  play({ kind: 'relic', slot: 1 })
  start(g)
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.frontier, 4)
  assert.equal(g.area, 'ravine')
  assert.equal(x(sectorEnd(g, 4), g.width) + 1, x(sectorStart(g, 3), g.width))
  play({ kind: 'relic', slot: 1 })
  play({ kind: 'deploy', type: -1 })
  start(g)
  step(g)
  const ravineRaider = g.units[0]
  assert.equal(ravineRaider.i, sectorStart(g))
  assert.ok(x(g.next[ravineRaider.i], g.width) > x(ravineRaider.i, g.width))

  g.wave = rules.wave.forest.length - 1
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.frontier, 5)
  assert.equal(g.area, 'forest')
  assert.equal(x(sectorEnd(g, 5), g.width) + 1, x(sectorStart(g, 4), g.width))
})

test('journey Sunken Road pushes leftward into the new frontier', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.ok(g.reward)
  play(g, { kind: 'relic', slot: 1 })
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
  play(g, { kind: 'relic', slot: 1 })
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

test('practice modes stay in the selected area and defense scales past the last wave', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy' })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  start(g)
  step(g)
  assert.equal(g.area, 'forest')
  assert.ok(g.units[0].hp > rules.wave.enemies.raider.hp)
  assert.ok(play(g, { kind: 'mode', mode: 'missing' }))
  assert.equal(play(g, { kind: 'mode', mode: 'ruins' }), undefined)
  const seed = g.seed
  siege(g)
  assert.equal(g.mode, 'ruins')
  assert.equal(g.depth, 2)
  assert.notEqual(g.seed, seed)
})

test('lane rejects building on the road and locked objectives, pauses when empty, and respawns both heroes', () => {
  const g = fresh('ruins')
  assert.ok(play(g, { kind: 'build', i: START + 3 }))
  assert.ok(play(g, { kind: 'fps' }))
  assert.ok(play(g, { kind: 'start' }))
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
  const paused = structuredClone(g)
  step(g)
  assert.deepEqual(g, paused)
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
  assert.equal(g.mode, 'ruins')
  assert.notEqual(g.seed, seed)
})

test('defense waves cannot require hero damage', () => {
  const config = structuredClone(rules)
  config.wave.forest[0].pattern.push('champion')
  assert.throws(() => validate(config), /Role enemy/)
})

test('deployment reserves heroes during cooldown and leaves other players in control', () => {
  const g = fresh('forest')
  const pick = (player, type) => play(g, { kind: 'deploy', type }, player)
  assert.ok(play(g, { kind: 'start' }))
  assert.equal(pick(1, 0), undefined)
  assert.ok(pick(2, 0))
  assert.equal(pick(2, 1), undefined)
  assert.ok(play(g, { kind: 'build', i: START + 26 }))
  assert.equal(g.phase, 'plan')
  assert.ok(g.countdown > 0)
  start(g)
  assert.equal(g.phase, 'play')
  const [a, b] = g.party
  assert.ok(pick(1, 2))
  assert.equal(play(g, { kind: 'redeploy' }), undefined)
  assert.ok(pick(3, 0))
  assert.ok(pick(1, 1))
  assert.equal(pick(1, -1), undefined)
  assert.equal(pick(3, 0), undefined)
  assert.ok(play(g, { kind: 'move', i: START + 20 }))
  assert.equal(play(g, { kind: 'move', i: START + 20 }, 2), undefined)
  step(g)
  assert.equal(a.respawn, rules.wave.respawn - 1)
  assert.ok(b.a < 29)
  for (let i = 1; i < rules.wave.respawn; i++) step(g)
  assert.equal(a.hp, rules.loadouts.builder.hp)
  assert.equal(a.type, -1)
  assert.ok(play(g, { kind: 'cast', i: a.i }))
})

test('construction charges follow the player through sales, death, role changes and wave boundaries', () => {
  const g = fresh('ravine')
  for (const player of [1, 2]) play(g, { kind: 'deploy', type: -1 }, player)
  const build = (i, player = 1) => play(g, { kind: 'build', i }, player)
  const i = START + 28 - 2 * W
  assert.match(build(START + 26), /Ravine floor.*raised banks/)
  assert.equal(build(START + 14), undefined)
  assert.equal(g.towers.length, 0) // The next non-queued placement cancels this trip.
  for (let j = -2; j <= 2; j++) assert.equal(build(i + j), undefined)
  assert.ok(build(i + 4 * W))
  assert.equal(build(i + 4 * W, 2), undefined)
  assert.equal(g.gold, rules.wave.gold - 60)
  assert.equal(g.towers[0].building, 40)
  for (let j = 0; j < 40; j++) step(g)
  assert.equal(g.towers[0].building, 0)
  assert.equal(play(g, { kind: 'sell', i }, 2), undefined)
  assert.equal(g.party[0].used, 4)
  assert.equal(build(i), undefined)
  const lane = lanePath(g.seed, g.area, g.depth)
  assert.ok(lane.some(id => y(id) !== 10))
  assert.ok(lane.every(id => g.next[id] >= 0))
  start(g)
  play(g, { kind: 'sell', i })
  assert.ok(build(i))
  play(g, { kind: 'redeploy' })
  play(g, { kind: 'deploy', type: 0 })
  play(g, { kind: 'deploy', type: -1 })
  for (let j = 0; j < rules.wave.respawn; j++) step(g)
  assert.ok(build(i))
  g.units = []
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.wave, 1)
  assert.deepEqual(g.party.map(p => p.used), [0, 0])
  assert.equal(build(i), undefined)
})

test('built counter totals personal buildings across waves and sales', () => {
  const g = fresh('forest', 1, 6)
  g.gold = 100
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  const first = START + 10, second = START + 12
  assert.equal(play(g, { kind: 'build', i: first }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, queue: true }), undefined)
  for (let n = 0; n < 5 && g.towers.length < 2; n++) step(g)
  assert.equal(g.towers.length, 2)
  assert.equal(builtBuilds(g, 1), 2)
  assert.equal(usedBuilds(g, 1), 2)

  assert.equal(play(g, { kind: 'sell', i: first }), undefined)
  assert.equal(usedBuilds(g, 1), 1)
  assert.equal(builtBuilds(g, 1), 1)

  start(g)
  g.units = []
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.wave, 1)
  assert.equal(usedBuilds(g, 1), 0)
  assert.equal(builtBuilds(g, 1), 1)
  assert.equal(play(g, { kind: 'build', i: first }), undefined)
  assert.equal(builtBuilds(g, 1), 2)
})

test('revealing a Journey frontier adds building slots without selling old towers', () => {
  const original = rules,
    c = structuredClone(original)
  c.wave.maxBuildings = 1
  validate(c)
  try {
    configure(c)
    const g = fresh('journey', 1, 1)
    assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
    discover(g)
    walkTo(g, tile(g, 1, START + 14 + W))
    assert.equal(buildingCap(g), 2)
    assert.equal(play(g, { kind: 'build', i: tile(g, 1, START + 14) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 1, START + 14 - W) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 1, START + 13) }), 'Building limit reached')

    onward(g)
    assert.equal(play(g, { kind: 'relic', slot: 1 }), undefined)
    discover(g)
    assert.equal(g.frontier, 2)
    assert.equal(buildingCap(g), 4)
    walkTo(g, tile(g, 2, START + 8))
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6 + W) }), undefined)
    assert.equal(play(g, { kind: 'build', i: tile(g, 2, START + 6 + 2 * W) }), 'Building limit reached')
  } finally {
    configure(original)
  }
})

test('construction charges survive departures, combat sales and snapshot restores', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy', type: -1 })
  const pad = START + 22 + 2 * W
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  assert.equal(g.party[0].used, 1)
  depart(g, 1)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest')
  assert.equal(restoreState(restored, saved), true)
  assert.equal(play(restored, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(restored.party[0].used, 1)
  assert.equal(restored.placements[1], 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].used, 1)

  start(g)
  assert.equal(play(g, { kind: 'sell', i: pad }), undefined)
  assert.equal(g.towers.length, 0)
  assert.equal(g.party[0].used, 1)
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].used, 1)
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  assert.equal(g.party[0].used, 2)
})

test('idle characters retreat to the nearest spawn point and clear orders', () => {
  const g = fresh('forest')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  const h = g.party[0]
  const at = START + 5
  Object.assign(h, {
    i: at, to: at, a: x(at, g.width), b: y(at, g.width), hp: 10, respawn: 50,
    destination: [x(START + 8, g.width), y(START + 8, g.width)], target: 7,
    orders: [{ kind: 'move', i: START + 8 }], stun: 4, slow: 30, slowTicks: 20,
    vuln: 10, vulnTicks: 20, shield: 20, shieldTicks: 30,
  })
  assert.equal(retreat(g, 1), true)
  assert.ok(Math.hypot(x(h.i, g.width) - x(END, g.width), y(h.i, g.width) - y(END, g.width)) <= 3)
  assert.equal(h.hp, heroStats(h).hp)
  assert.equal(h.respawn, 0)
  assert.equal(h.destination, null)
  assert.equal(h.target, null)
  assert.deepEqual(h.orders, [])
  assert.equal(h.stun, 0)
  assert.equal(h.slowTicks, 0)
  assert.equal(h.vulnTicks, 0)
  assert.equal(h.shieldTicks, 0)
})

test('an idle character in an older Journey sector retreats to that sector keep', () => {
  const g = forestSave(6)
  onward(g)
  g.reward = false
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const h = g.party[0]
  const at = tile(g, 1, START + 28)
  Object.assign(h, { i: at, to: at, a: x(at, g.width), b: y(at, g.width), destination: null })
  assert.equal(retreat(g, 1), true)
  assert.equal(h.i, sectorEnd(g, 1) - 2)
  assert.notEqual(h.i, sectorEnd(g) - 2)
})

test('planning sales refund the original seat even after it disconnects', () => {
  const g = fresh('ruins')
  for (const player of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, player), undefined)
  const pad = START + 22 + 2 * W
  assert.equal(play(g, { kind: 'build', i: pad }, 1), undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), 'Redeploy first')
  depart(g, 1)
  assert.equal(play(g, { kind: 'sell', i: pad }, 2), undefined)
  assert.equal(g.placements[1], undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(g.party.find(p => p.player === 1).used, 0)
})

test('ruins refreshes clear detached seats construction charges', () => {
  const g = fresh('ruins')
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), undefined)
  const pad = START + 22 + 2 * W
  assert.equal(play(g, { kind: 'build', i: pad }, 1), undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 2), undefined)
  start(g)
  depart(g, 1)
  g.tick = rules.wave.lane.interval
  step(g)
  assert.equal(g.placements[1], undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 1), undefined)
  assert.equal(g.party.find(p => p.player === 1).used, 0)
})

test('ruins allow only marked pads and nearby repairs', () => {
  const g = fresh('ruins')
  play(g, { kind: 'deploy', type: -1 })
  const tower = g.allies[0]
  tower.hp -= 50
  assert.ok(play(g, { kind: 'repair', id: tower.id }))
  move(g, START + 22)
  assert.ok(play(g, { kind: 'build', i: START + 22 + W }))
  assert.equal(play(g, { kind: 'build', i: START + 22 + 2 * W }), undefined)
  assert.equal(play(g, { kind: 'repair', id: tower.id }), undefined)
  assert.equal(tower.hp, tower.max - 15)
  assert.equal(g.gold, rules.wave.gold - 15)
  assert.equal(g.party[0].used, 1)
})

test('builders stop within seven tiles, then follow mixed orders without waiting for construction', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: -1 })
  const [h] = g.party
  const site = START + 10
  const second = site + 1
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  assert.equal(play(g, { kind: 'move', i: START + 16, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, type: 1, queue: true }), undefined)
  assert.equal(play(g, { kind: 'move', i: START + 21, queue: true }), undefined)
  assert.equal(g.gold, rules.wave.gold)
  assert.equal(h.used, 0)
  for (let n = 0; n < 100 && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0].i, site)
  assert.ok(h.a <= 17 && h.a > 16.7)
  for (let n = 0; n < 20 && g.towers.length < 2; n++) step(g)
  assert.equal(h.a, 16)
  assert.equal(g.towers[1].type, 1)
  assert.ok(g.towers[0].building)
  assert.equal(h.used, 2)
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(h.i, START + 21)
  assert.equal(h.orders.length, 0)
})

test('shift-queued buildings wait as shared ghosts until gold is available', () => {
  const g = fresh('forest')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  g.gold = 10
  const first = START + 10, second = START + 12
  assert.equal(play(g, { kind: 'build', i: first, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i: second, type: 1, queue: true }), undefined)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, 10)
  let plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.equal(ghostBlocked(g, plans.find(o => o.i === first).order), false)
  assert.equal(ghostBlocked(g, plans.find(o => o.i === second).order), true)
  step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, first)
  assert.equal(g.gold, 0)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 1)
  assert.equal(plans[0].i, second)
  assert.ok(ghostBlocked(g, plans[0].order))
  for (let n = 0; n < 5; n++) step(g)
  assert.equal(g.towers.length, 1)
  g.gold = rules.towers[1].levels[0].cost
  assert.equal(ghostBlocked(g, plans[0].order), false)
  step(g)
  assert.equal(g.towers.length, 2)
  assert.equal(g.towers[1].i, second)
  assert.equal(g.towers[1].type, 1)
  assert.equal(g.gold, 0)
  assert.equal(plannedBuilds(g).length, 0)
})

test('red planned buildings wait for enemies and characters to clear the site', () => {
  const g = fresh('forest', 1, 6)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 8)
  const site = START + 10
  const enemy = { id: -901, type: 'raider', i: site, to: site, p: 0, hp: 100, max: 100, pause: 1000 }
  g.units.push(enemy)
  assert.equal(play(g, { kind: 'build', i: site, queue: true }), undefined)
  assert.ok(ghostBlocked(g, plannedBuilds(g)[0].order))
  for (let n = 0; n < 4; n++) step(g)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, rules.wave.gold)
  enemy.i = enemy.to = site + 1
  assert.equal(ghostBlocked(g, plannedBuilds(g)[0].order), false)
  step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, site)

  const h = fresh('forest', 1, 6)
  for (const player of [1, 2]) assert.equal(play(h, { kind: 'deploy', type: -1 }, player), undefined)
  move(h, START + 8)
  const [first, other] = h.party
  Object.assign(other, {
    i: site, to: site, a: x(site, h.width), b: y(site, h.width),
    destination: null, target: null, moving: false, orders: [],
  })
  assert.equal(play(h, { kind: 'build', i: site, queue: true }, 1), undefined)
  assert.ok(ghostBlocked(h, plannedBuilds(h)[0].order))
  for (let n = 0; n < 4; n++) step(h)
  assert.equal(h.towers.length, 0)
  Object.assign(other, {
    i: site + 1, to: site + 1, a: x(site + 1, h.width), b: y(site + 1, h.width),
  })
  step(h)
  assert.equal(h.towers.length, 1)
  assert.equal(h.towers[0].i, site)
  assert.equal(h.party.find(p => p.player === 1), first)
})

test('planned ghost tiles block every players building plans and new commands clear the queue', () => {
  const g = fresh('forest')
  for (const player of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, player), undefined)
  move(g, START + 8)
  g.gold = 0
  const first = START + 10, second = START + 12, third = START + 14
  assert.equal(play(g, { kind: 'build', i: first, queue: true }, 1), undefined)
  assert.equal(play(g, { kind: 'build', i: first, queue: true }, 2), 'Occupied tile')
  assert.equal(play(g, { kind: 'build', i: first }, 2), 'Occupied tile')
  assert.equal(play(g, { kind: 'build', i: second, queue: true }, 2), undefined)
  let plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.deepEqual(new Set(plans.map(o => o.player)), new Set([1, 2]))
  assert.ok(plans.every(o => ghostBlocked(g, o.order)))
  assert.equal(play(g, { kind: 'move', i: START + 20 }, 2), undefined)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 1)
  assert.equal(plans[0].player, 1)
  g.gold = 100
  assert.equal(play(g, { kind: 'build', i: third, queue: true }, 1), undefined)
  plans = plannedBuilds(g)
  assert.equal(plans.length, 2)
  assert.ok(plans.some(o => o.i === third && !ghostBlocked(g, o.order)))
  assert.equal(play(g, { kind: 'move', i: START + 24 }, 1), undefined)
  assert.equal(plannedBuilds(g).length, 0)
  for (let n = 0; n < 10; n++) step(g)
  assert.equal(g.towers.length, 0)
})

test('a ghost on the builders own tile makes the builder step aside before building', () => {
  const g = fresh('forest')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, START + 10)
  const site = START + 10
  assert.equal(play(g, { kind: 'build', i: site, queue: true }), undefined)
  assert.equal(g.towers.length, 0)
  assert.ok(ghostBlocked(g, plannedBuilds(g)[0].order))
  for (let n = 0; n < 80 && !g.towers.length; n++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, site)
  assert.notEqual(g.party[0].i, site)
  assert.equal(plannedBuilds(g).length, 0)
})

test('two builders racing for one site pay once and the other continues walking', () => {
  const g = fresh('forest')
  for (const player of [1, 2]) {
    play(g, { kind: 'deploy', type: -1 }, player)
    play(g, { kind: 'build', i: START + 12 }, player)
    play(g, { kind: 'move', i: START + 22, queue: true }, player)
  }
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.towers.length, 1)
  assert.equal(g.gold, rules.wave.gold - g.towers[0].spent)
  assert.equal(g.party.find(h => !h.used).reason, 'Occupied tile')
  assert.ok(g.party.every(h => h.i === START + 22))
})

test('builder can survive a group briefly but prolonged contact kills and cancels work', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: -1 })
  start(g)
  const [h] = g.party
  for (let n = 0; n < 4; n++)
    g.units.push({ id: -1 - n, type: 'guard', i: h.i, to: h.i, p: 0, hp: 42, pause: 100 })
  for (let n = 0; n < 40; n++) step(g)
  assert.ok(h.hp > 0 && h.hp < rules.loadouts.builder.hp)
  play(g, { kind: 'build', i: START + 5 })
  step(g)
  assert.ok(h.respawn)
  assert.equal(h.orders.length, 0)
})

test('right-click approaches forest and map edges while preserving precise open coordinates', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: 0 })
  const [h] = g.party
  function approach(i, a, b) {
    assert.equal(play(g, { kind: 'move', nearest: true, i, a, b }), undefined)
    for (let n = 0; n < 180 && h.destination; n++) step(g)
    assert.equal(h.destination, null)
  }
  approach(null, 33, 10.1)
  assert.ok(h.a > 30 && h.a < 30.5)
  assert.equal(h.b, 10.1)
  const blocked = [...Array(W * 21).keys()].find((i) => treeAt(g, i))
  assert.ok(blocked != null, 'forest has generated trees')
  approach(blocked, blocked % W, Math.floor(blocked / W))
  assert.ok(!treeAt(g, h.i))
  approach(START + 27, 27.1, 10.25)
  assert.deepEqual([h.a, h.b], [27.1, 10.25])
  assert.ok(play(g, { kind: 'move', nearest: true, i: null, a: null, b: 10 }))
})

test('queued right-click approaches a new tower instead of skipping the walk', () => {
  const g = fresh('forest')
  for (const seat of [1, 2]) play(g, { kind: 'deploy', type: -1 }, seat)
  const i = START + 24
  play(g, { kind: 'move', i: START + 26 })
  assert.equal(play(g, { kind: 'move', i, nearest: true, queue: true }), undefined)
  assert.equal(play(g, { kind: 'build', i }, 2), undefined)
  for (let n = 0; n < 50; n++) step(g)
  const [h] = g.party
  assert.equal(h.i, i + 1)
  assert.ok(h.a < 24.6)
  assert.equal(h.skipped, undefined)
})

test('hero queues a cast from a future position, attacks until the kill and resumes walking', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: 1 })
  start(g)
  const [h] = g.party
  assert.equal(play(g, { kind: 'learn', slot: 0 }), undefined)
  const queue = command => assert.equal(play(g, { ...command, queue: true }), undefined)
  const i = START + 17
  g.units.push({ id: -1, type: 'raider', hp: 24, max: 24, i, to: i, p: 0, pause: 200 })
  queue({ kind: 'move', i: START + 20 })
  queue({ kind: 'cast', i: START + 14, slot: 0 })
  queue({ kind: 'attack', id: -1 })
  queue({ kind: 'move', i: START + 22 })
  assert.equal(h.cool[0], 0)
  for (let n = 0; n < 35; n++) step(g)
  assert.ok(h.cool[0] > 0)
  assert.equal(h.target, -1)
  assert.equal(h.a, 20)
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(h.target, null)
  assert.equal(h.a, 22)
  assert.equal(h.orders.length, 0)
})

test('queued hero skips a vanished target and invalid cast without losing later orders', () => {
  const g = fresh('forest')
  play(g, { kind: 'deploy', type: 0 })
  start(g)
  step(g)
  assert.equal(play(g, { kind: 'learn', slot: 1 }), undefined)
  const tree = [...Array(W * 21).keys()].find(i => treeAt(g, i))
  play(g, { kind: 'move', i: START + 26 })
  play(g, { kind: 'attack', id: g.units[0].id, queue: true })
  play(g, { kind: 'cast', slot: 1, i: tree, queue: true })
  play(g, { kind: 'move', i: START + 24, queue: true })
  g.units = []
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(g.party[0].skipped, 2)
  assert.equal(g.party[0].a, 24)
  assert.equal(g.party[0].cool[1], 0)
})

test('journey is one continuous map with shared gold, health, defenses and relics', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  const oldSite = START + 25
  assert.equal(play(g, { kind: 'build', i: oldSite }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: oldSite }), undefined)
  g.hp--
  const hp = g.hp
  const gold = g.gold
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.ok(g.reward)
  assert.equal(g.frontier, 2)
  assert.equal(g.width, 2 * W)
  assert.equal(g.hp, hp)
  assert.equal(g.gold, gold)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, tile(g, 1, oldSite))
  assert.equal(g.towers[0].level, 1)
  assert.equal(play(g, { kind: 'relic', slot: 1 }), undefined)
  assert.deepEqual(g.relics, [0, 1, 0])

  for (let depth = 2; depth < 34; depth++) {
    if (!g.camp) start(g)
    if (g.camp) winCamp(g)
    else if (g.area === 'ruins') {
      const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === g.frontier)
      assert.ok(nexus)
      nexus.hp -= 10
      g.cleared = true
      step(g)
    } else {
      g.wave = rules.wave.forest.length - 1
      g.spawned = waveSize(g)
      g.units = []
      step(g)
    }
    assert.equal(g.frontier, depth + 1)
    assert.equal(g.width, mapWidth(depth + 1, g.firstCamp))
    assert.equal(g.hp, hp)
    assert.equal(g.gold, gold)
    if (g.camp) continue
    assert.equal(play(g, { kind: 'relic', slot: 1 }, 2), undefined)
    if (!g.party.length) play(g, { kind: 'deploy', type: -1 })
  }
  assert.equal(g.relics[1], 25)
  assert.equal(g.depth, 34)
  assert.equal(g.party.length, 1)
  assert.equal(g.gold, gold)
  const oldTower = g.towers.find(t => t.i === tile(g, 1, oldSite))
  assert.ok(oldTower)
  assert.equal(oldTower.level, 1)
  assert.equal(g.allies.filter(u => u.structure === 'Nexus').length > 1, true)
  assert.equal(g.next.length, g.width * 21)
  assert.equal(play(g, { kind: 'sell', i: oldTower.i }), undefined)
  assert.ok(g.gold > gold)
  // A lost run restores the last area reveal, including its waiting relic pick.
  const goldAtReveal = gold
  start(g)
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === g.frontier)
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, 34)
  assert.equal(g.depth, 34)
  assert.equal(g.area, 'ruins')
  assert.equal(g.width, mapWidth(34, g.firstCamp))
  assert.ok(g.reward)
  assert.deepEqual(g.relics, [0, 24, 0])
  assert.equal(g.gold, goldAtReveal)
  assert.equal(g.hp, hp)
  assert.ok(g.towers.some(t => t.i === tile(g, 1, oldSite) && t.level === 1))
})

test('walking keeps planning charges and replay restores the last reveal', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.ok(g.reward)
  const goldAtReveal = g.gold
  play(g, { kind: 'relic', slot: 1 })
  const pad = tile(g, 2, START + 22 + 2 * W)
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  walkTo(g, tile(g, 1, START + 28))
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(g.party[0].used, 1)
  start(g)
  walkTo(g, tile(g, 2, START + 24))
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].used, 1)
  walkTo(g, tile(g, 2, START + 28))
  const sector = g.frontier
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, 2)
  assert.equal(g.area, 'ruins')
  assert.equal(g.width, 2 * W)
  assert.ok(g.reward)
  assert.deepEqual(g.relics, [0, 0, 0])
  assert.equal(g.gold, goldAtReveal)
  assert.equal(g.towers.length, 0)
  assert.equal(g.party.length, 1)
  assert.equal(g.party[0].type, -1)
  assert.equal(play(g, { kind: 'relic', slot: 1 }), undefined)
  assert.deepEqual(g.relics, [0, 1, 0])
})

test('a lost journey restores the exact area-reveal checkpoint, rolling back later progress', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  const site = START + 25
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: site }), undefined)
  g.hp = 4
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.frontier, 2)
  assert.ok(g.reward)
  const checkpoint = structuredClone(g)
  const pad = tile(g, 2, START + 22 + 2 * W)
  play(g, { kind: 'relic', slot: 2 })
  walkTo(g, tile(g, 2, START + 28))
  assert.equal(play(g, { kind: 'build', i: pad }), undefined)
  for (let n = 0; n < rules.wave.buildTicks; n++) step(g)
  assert.equal(play(g, { kind: 'upgrade', i: g.towers[0].i }), undefined)
  g.gold = 0
  g.hp = 1
  start(g)
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === g.frontier)
  nexus.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual(g, checkpoint)
})

test('a lost journey before the first reveal restores the opening checkpoint', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  start(g)
  g.gold = 0
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  const seed = g.seed
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual(g, { ...fresh('journey', 1, seed), discovered: 1 })
})

test('a camp victory replaces the checkpoint and keeps detached players out', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  play(g, { kind: 'relic', slot: 1 })
  start(g)
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  assert.ok(g.reward)
  const checkpoint = structuredClone(g)
  play(g, { kind: 'relic', slot: 0 })
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: 0 }, 2), undefined)
  start(g)
  g.hp = 0
  step(g)
  assert.equal(g.phase, 'lost')
  assert.equal(play(g, { kind: 'reset' }, 2), undefined)
  assert.deepEqual(g, { ...checkpoint, party: [] })
})

test('restored snapshots keep the journey checkpoint for a later loss', () => {
  const g = forestSave()
  play(g, { kind: 'deploy', type: -1 })
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  assert.ok(g.reward)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const h = fresh('forest')
  assert.equal(restoreState(h, saved), true)
  assert.equal(h.mode, 'journey')
  assert.equal(h.frontier, 2)
  assert.ok(h.reward)
  assert.equal(h.party[0].type, -1)
  assert.equal(play(h, { kind: 'relic', slot: 1 }), undefined)
  start(h)
  const nexus = h.allies.find(u => u.structure === 'Nexus' && u.sector === h.frontier)
  nexus.hp = 0
  step(h)
  assert.equal(h.phase, 'lost')
  assert.equal(play(h, { kind: 'reset' }), undefined)
  assert.equal(h.frontier, 2)
  assert.ok(h.reward)
  assert.deepEqual(h.relics, [0, 0, 0])
  assert.equal(h.party[0].type, -1)
  assert.equal(restoreState(h, { game: null }), false)
})

test('queued global walks retain precise targets and can be interrupted', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  const [h] = g.party
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  play(g, { kind: 'relic', slot: 1 })
  const targetA = 11.2
  const there = { kind: 'move', i: tile(g, 2, START + 11), a: targetA, b: 10.1 }
  assert.equal(play(g, there), undefined)
  for (let n = 0; n < 8; n++) step(g)
  assert.equal(play(g, { kind: 'move', i: tile(g, 1, START + 25) }), undefined)
  for (let n = 0; n < 60; n++) step(g)
  assert.equal(h.i, tile(g, 1, START + 25))
  assert.equal(play(g, there), undefined)
  assert.equal(play(g, { kind: 'move', i: tile(g, 1, START + 4), queue: true }), undefined)
  let visited = false
  for (let n = 0; n < 600; n++) {
    step(g)
    if (h.a === targetA && h.b === 10.1) visited = true
  }
  assert.ok(visited)
  assert.equal(h.i, tile(g, 1, START + 4))
  assert.equal(h.orders.length, 0)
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
  const first = spawnGuard(lane.guardStart)
  assert.ok(first)
  assert.equal(first.max, lane.guardHP)
  const second = spawnGuard(lane.guardStart + 1)
  assert.equal(second.max, lane.guardHP + lane.guardGrowth)
  const capped = spawnGuard(lane.guardStart + 100)
  assert.equal(capped.max, lane.guardMax)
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
  play(g, { kind: 'relic', slot: 1 })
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
  const lane = rules.wave.lane
  g.laneGold = lane.goldBudget
  const before = g.gold
  kill('champion')
  assert.equal(g.gold - before, Math.round(rules.wave.enemies.champion.reward * lane.overGoldScale))
  g.laneGold = lane.goldBudget * 100
  const floored = g.gold
  kill('champion')
  assert.equal(g.gold - floored, Math.max(1, Math.round(rules.wave.enemies.champion.reward * lane.minGoldScale)))

  g.gold = guard * 3
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  assert.ok(g.reward)
  play(g, { kind: 'relic', slot: 1 })
  assert.equal(g.phase, 'plan')
  assert.equal(g.gold, guard * 3)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  walkTo(g, tile(g, 4, START + 28))
  assert.equal(play(g, { kind: 'build', i: tile(g, 4, START + 28 - 2 * W) }), undefined)
  assert.equal(g.gold, guard * 3 - rules.towers[0].levels[0].cost)
})

test('planning redeploy switches roles immediately and respawn ticks during planning', () => {
  const g = fresh('ravine')
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), 'Redeploy first')
  assert.equal(play(g, { kind: 'redeploy' }), undefined)
  assert.equal(g.party[0].respawn, rules.wave.respawn)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(g.party[0].type, -1)
  assert.equal(g.party[0].respawn, 0)
  assert.equal(g.party[0].hp, rules.loadouts.builder.hp)
  assert.equal(play(g, { kind: 'build', i: START + 26 - 2 * W }), undefined)
  assert.equal(g.towers.length, 1)

  const f = fresh('forest')
  play(f, { kind: 'deploy', type: 0 }, 1)
  const a = f.party[0]
  assert.equal(play(f, { kind: 'redeploy' }), undefined)
  assert.equal(a.respawn, rules.wave.respawn)
  for (let n = 0; n < rules.wave.respawn - 1; n++) step(f)
  assert.ok(a.respawn > 0)
  step(f)
  assert.equal(a.respawn, 0)
  assert.equal(a.type, 0)
  assert.equal(a.hp, rules.loadouts.heroes[0].hp)
})

test('walking across a sector seam maintains speed on every tick', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  const [h] = g.party
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  play(g, { kind: 'relic', slot: 1 })
  walkTo(g, tile(g, 1, START + 2))
  for (const [depth, local] of [[2, START + 27], [1, START + 2]]) {
    const target = tile(g, depth, local)
    assert.equal(play(g, { kind: 'move', i: target }), undefined)
    for (let n = 0; n < 400 && (h.destination || h.orders.length); n++) {
      const a = h.a, b = h.b
      step(g)
      if (h.destination || h.orders.length)
        assert.ok(Math.abs(Math.hypot(h.a - a, h.b - b) - heroStats(h).speed) < 1e-8)
    }
    assert.equal(h.i, target)
  }
})

test('fresh Journeys defend the Ravine, maze in Mosswood, defend the Foundry and siege the Sunken Road', () => {
  const g = fresh('journey', 1, 1)
  play(g, { kind: 'deploy', type: -1 })
  for (const area of ['ravine', 'forest', 'ravine']) {
    discover(g)
    if (g.frontier > 1) {
      const i = g.towers[0].i
      assert.equal(play(g, { kind: 'upgrade', i }), undefined)
      assert.equal(g.towers[0].level, g.frontier - 1)
      assert.ok(play(g, { kind: 'upgrade', i }))
    }
    assert.equal(g.area, area)
    assert.equal(g.next.length, g.width * 21)
    const sites = g.frontier === 3
      ? [0, 1, -1, 2].flatMap(dx => [0, 1].map(dy => START + 14 + dx + dy * W))
      : area === 'ravine'
      ? [0, 1, -1, -2].flatMap(dx => [-1, 0].map(dy => START + 14 + dx + dy * W))
      : [0, W, 2 * W, 3 * W, -W, 3 + 3 * W, 3 + 4 * W, 3 + 5 * W].map(offset => START + 6 + offset)
    walkTo(g, tile(g, g.frontier, START + (g.frontier === 3 ? 14 + 2 * W : area === 'ravine' ? 14 + W : 8)))
    for (const i of sites) assert.equal(play(g, { kind: 'build', i: tile(g, g.frontier, i) }), undefined)
    for (let wave = 0; wave < rules.wave.forest.length; wave++) {
      assert.equal(g.wave, wave)
      for (const t of g.towers.slice(-8)) play(g, { kind: 'upgrade', i: t.i })
      start(g)
      for (let n = 0; n < 3000 && g.phase === 'play'; n++) step(g)
      assert.equal(g.phase, 'plan')
    }
    assert.ok(g.reward)
    play(g, { kind: 'relic', slot: 1 })
  }
  assert.equal(g.area, 'ruins')
  discover(g)
  assert.equal(g.frontier, 4)
  assert.ok(g.units.some(u => u.structure === 'Nexus' && u.sector === 4))
  depart(g, 1)
  siege(g)
  assert.ok(g.camp)
  assert.equal(g.frontier, 5)
  assert.equal(g.width, mapWidth(5, g.firstCamp))
  assert.equal(g.area, 'camp')
  assert.ok(play(g, { kind: 'deploy', type: -1 }))
  assert.ok(play(g, { kind: 'deploy', type: 0 }))
  assert.equal(play(g, { kind: 'deploy', type: 'ranger' }), undefined)
  const f = g.party[0], c = g.camp
  for (let n = 0; n < 2500 && c.winner === null; n++) {
    const enemy = c.bots
      .filter(u => u.hp && u.team !== f.team)
      .map(u => ({ u, d: Math.hypot(u.a - f.a, u.b - f.b) }))
      .sort((a, b) => a.d - b.d)[0]
    let command
    if (enemy && enemy.d < 14) {
      command = {
        yaw: Math.atan2(enemy.u.a - f.a, f.b - enemy.u.b),
        pitch: Math.atan2(enemy.u.z - f.z - 0.13, enemy.d),
        forward: 0, fire: true,
      }
    } else {
      const flag = c.flags[1]
      const goal = Math.floor(flag.b) * g.width + Math.floor(flag.a)
      const at = cell(f.a, f.b, g.width)
      const next = routeFor(g, g.towers, goal, true)[at]
      const dx = x(next, g.width) - f.a, dy = y(next, g.width) - f.b
      command = { yaw: Math.atan2(dx, -dy), pitch: 0, forward: Math.hypot(dx, dy) > 0.12 ? 1 : 0, fire: false }
    }
    play(g, { kind: 'campInput', input: { ...command, right: 0 } })
    step(g)
  }
  assert.equal(c.winner, 0)
  assert.equal(play(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.frontier, 6)
  assert.equal(g.area, 'ravine')
  assert.ok(g.reward)
})

test('ruin plans are shared, gated by the current site and retained across retries and restores', () => {
  const g = fresh('journey', 1, 1)
  for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  const site = ruinTile(g, 1)
  assert.ok(treeAt(g, site))
  step(g)
  assert.equal(g.countdown, rules.wave.countdown)
  assert.ok(play(g, { kind: 'deploy', type: 0 }, 3))
  assert.ok(play(g, { kind: 'discover', slot: 1, i: site + 1 }))
  assert.ok(play(g, { kind: 'discover', slot: 2, i: site }))
  assert.ok(play(g, { kind: 'build', i: START + 14 }, 2))
  discover(g)
  assert.ok(play(g, { kind: 'discover', slot: 1, i: site }, 2))
  assert.ok(play(g, { kind: 'build', type: 2, i: START + 14 }, 2))
  walkTo(g, START + 14 + W, 2)
  assert.equal(play(g, { kind: 'build', i: START + 14 }, 2), undefined)
  assert.ok(play(g, { kind: 'upgrade', i: START + 14 }))
  const loaded = fresh()
  assert.ok(restoreState(loaded, JSON.parse(JSON.stringify(snapshotState(g)))))
  assert.equal(loaded.discovered, 1)
  loaded.phase = 'lost'
  play(loaded, { kind: 'reset' })
  assert.equal(loaded.discovered, 1)
  assert.equal(loaded.towers.length, 0)
  play(loaded, { kind: 'mode', mode: 'journey' })
  assert.equal(loaded.discovered, 0)
})

test('builders walk from the first keep to a distant Spire site in Mosswood', () => {
  const g = fresh('journey', 1, 1)
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
  play(g, { kind: 'relic', slot: 1 })
  discover(g)
  const i = tile(g, 2, START + 17)
  assert.equal(play(g, { kind: 'build', type: 2, i }), undefined)
  for (let n = 0; n < rules.wave.countdown && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0]?.i, i)
  assert.equal(g.towers[0].type, 2)
})
