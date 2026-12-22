import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, START, W, x, depart, snapshotState, restoreState, sectorStart, sectorEnd } from './public/game.js'
import { rules, waveSize, heroStats } from './public/config.js'
import { treeAt, y, cell } from './public/world.js'
import { routeFor } from './public/pathing.js'
import { act, start } from './tests/helpers.mjs'
import { ruinTile } from './public/expedition.js'
import { discover, tile, move, walkTo, winCamp, forestSave } from './tests/journey.mjs'

const play = act

function mapWidth(frontier, firstCamp) {
  let camps = 0
  for (let depth = firstCamp; depth <= frontier; depth += 4) camps++
  return (frontier + camps) * W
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
  assert.equal(g.frontier, 2)
  assert.equal(g.depth, 2)
  assert.equal(g.width, 2 * W)
  assert.equal(g.area, 'ruins')
  assert.equal(g.party.length, 1)
  assert.equal(g.towers.length, 8)
  assert.ok(g.towers.some(t => t.i === tile(g, 1, START + 6)))
  const revealedGold = g.gold
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  walkTo(g, tile(g, 2, START + 28))
  siege(g, true)
  winCamp(g)
  assert.equal(g.area, 'ravine')
  assert.equal(g.frontier, 4)
  assert.equal(g.width, mapWidth(4, g.firstCamp))
  assert.equal(g.depth, 4)
  assert.ok(g.laneGold > 0)
  const lanePaid = g.gold - revealedGold
  assert.ok(lanePaid > 0 && lanePaid <= g.laneGold)
  if (g.laneGold <= rules.wave.lane.goldBudget) assert.equal(lanePaid, g.laneGold)
  else assert.ok(lanePaid < g.laneGold, 'lane bounty soft cap applies past its budget')
  depart(g, 1)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  move(g, tile(g, 4, START + 14))
  for (const t of [...g.towers]) assert.equal(play(g, { kind: 'sell', i: t.i }), undefined)

  for (const dx of [0, 1, -1, -2, -3]) for (const dy of [1, 2])
    assert.equal(play(g, { kind: 'build', i: tile(g, 4, START + 14 + dx + dy * W) }), undefined)
  assert.ok(g.towers.at(-1).building > 0 && g.towers.at(-1).building <= rules.wave.buildTicks)
  for (let wave = 0; wave < 4; wave++) {
    for (const t of g.towers) play(g, { kind: 'upgrade', i: t.i })
    start(g)
    for (let i = 0; i < 2500 && g.phase === 'play'; i++) step(g)
  }
  assert.equal(g.frontier, 5)
  assert.equal(g.depth, 5)
  assert.equal(g.area, 'forest')
  assert.equal(g.width, mapWidth(5, g.firstCamp))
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

  start(g)
  g.cleared = true
  step(g)
  winCamp(g)
  assert.equal(g.frontier, 4)
  assert.equal(g.area, 'ravine')
  assert.equal(x(sectorEnd(g, 4), g.width) + 1, x(sectorStart(g, 3), g.width))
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
  assert.equal(g.mode, 'endless')
  assert.equal(g.area, 'ruins')
  assert.equal(g.depth, 2)
  assert.notEqual(g.seed, seed)
})

test('journey is one continuous map with shared gold, health and defenses', () => {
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
  assert.equal(g.frontier, 2)
  assert.equal(g.width, 2 * W)
  assert.equal(g.hp, hp)
  assert.equal(g.gold, gold)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].i, tile(g, 1, oldSite))
  assert.equal(g.towers[0].level, 1)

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
    if (!g.party.length) play(g, { kind: 'deploy', type: -1 })
  }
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
  // A lost run restores the last area reveal exactly.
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
  assert.equal(g.gold, goldAtReveal)
  assert.equal(g.hp, hp)
  assert.ok(g.towers.some(t => t.i === tile(g, 1, oldSite) && t.level === 1))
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

test('walking across a sector seam maintains speed on every tick', () => {
  const g = fresh('journey')
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  const [h] = g.party
  g.wave = rules.wave.forest.length - 1
  start(g)
  g.spawned = waveSize(g)
  step(g)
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
  g.difficulty = 'easy'
  play(g, { kind: 'deploy', type: -1 })
  for (const area of ['ravine', 'forest', 'ravine']) {
    discover(g)
    g.gold = 999
    assert.equal(g.area, area)
    assert.equal(g.next.length, g.width * 21)
    const sites = g.frontier === 3
      ? [0, 1, -1, 2].flatMap(dx => [0, 1].map(dy => START + 14 + dx + dy * W))
      : area === 'ravine'
      ? [
          ...[0, 1, -1, -2].flatMap(dx => [-1, 0].map(dy => START + 14 + dx + dy * W)),
          START + 5, START + 20, START + 25 - 2 * W, START + 26 - 2 * W,
        ]
      : [0, W, 2 * W, 3 * W, -W, 3 + 3 * W, 3 + 4 * W, 3 + 5 * W].map(offset => START + 6 + offset)
    walkTo(g, tile(g, g.frontier, START + (g.frontier === 3 ? 14 + 2 * W : area === 'ravine' ? 14 + W : 8)))
    for (const i of sites) assert.equal(play(g, { kind: 'build', i: tile(g, g.frontier, i) }), undefined)
    if (g.frontier > 1) {
      const t = g.towers.at(-1)
      while (t.level < g.frontier - 1) assert.equal(play(g, { kind: 'upgrade', i: t.i }), undefined)
      assert.equal(t.level, g.frontier - 1)
      assert.ok(play(g, { kind: 'upgrade', i: t.i }))
    }
    for (let wave = 0; wave < rules.wave.forest.length; wave++) {
      assert.equal(g.wave, wave)
      g.gold = 999
      for (const t of g.towers.slice(-8)) play(g, { kind: 'upgrade', i: t.i })
      start(g)
      for (let n = 0; n < 3000 && g.phase === 'play'; n++) step(g)
      assert.equal(g.phase, 'plan')
    }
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
  assert.equal(play(g, { kind: 'buy', item: 'ak' }), undefined)
  const f = g.party[0], c = g.camp
  for (let n = 0; n < 6000 && c.winner === null; n++) {
    const enemy = c.bots
      .filter(u => u.hp && u.team !== f.team)
      .map(u => ({ u, d: Math.hypot(u.a - f.a, u.b - f.b) }))
      .sort((a, b) => a.d - b.d)[0]
    let command
    if (enemy && enemy.d < 14) {
      command = {
        yaw: Math.atan2(enemy.u.a - f.a, f.b - enemy.u.b),
        pitch: Math.atan2(enemy.u.z - f.z - 0.13, enemy.d),
        forward: 0, fire: n % 24 < 6, crouch: true,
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
})

test('ruin plans are shared, gated by the current site and retained across retries and restores', () => {
  const g = fresh('journey', 1, 1)
  for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  const site = ruinTile(g, 1)
  assert.ok(treeAt(g, site))
  step(g)
  assert.equal(g.countdown, rules.wave.countdown - 1)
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
  discover(g)
  const i = tile(g, 2, START + 17)
  assert.equal(play(g, { kind: 'build', type: 2, i }), undefined)
  for (let n = 0; n < rules.wave.countdown && !g.towers.length; n++) step(g)
  assert.equal(g.towers[0]?.i, i)
  assert.equal(g.towers[0].type, 2)
})
