import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act as rawAct, step, snapshotState, restoreState, endlessWorlds, W, START } from './public/game.js'
import { rules, waves, waveSize, waveScale, worldNumber, currentWave } from './public/config.js'
import { availableCharacters, towerLimit, levelLimit } from './public/expedition.js'
import { buildingCap } from './public/state.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { isAct1, act1TeamUsage } from './public/act1.js'
import { creditKill } from './public/stats.js'
import { treeAt, buildableAt, specialAt, laneAt, forestX, sectorEnd } from './public/world.js'

const play = (g, command, player = 1) => rawAct(g, command, undefined, player)
const deploy = (g, type = -1, player = 1) => assert.equal(play(g, { kind: 'deploy', type }, player), undefined)

test('world-selected Endless shares the Journey world setup for every picker world', () => {
  for (const world of endlessWorlds()) {
    if (world.id === 'sprengplatz' || world.id === 'trenchworks') {
      assert.throws(() => fresh('journey', 1, 7, 'normal', undefined, world.id), /Unknown/)
      continue
    }
    const journey = fresh('journey', 1, 7, 'normal', undefined, world.id)
    const endless = fresh('endless', 1, 7, 'normal', undefined, world.id)
    assert.equal(journey.standalone, world.id)
    assert.equal(endless.mode, 'endless', world.id)
    assert.equal(endless.world, world.id)
    for (const key of [
      'area', 'depth', 'frontier', 'seed', 'difficulty', 'firstCamp',
      'routeVersion', 'act1Economy', 'buildingShares', 'blueprint', 'gold', 'hp',
      'countdown',
    ]) {
      assert.deepEqual(endless[key], journey[key], `${world.id} ${key}`)
    }
    assert.equal(journey.discovered, Math.min(world.depth, 4), world.id + ' campaign entry discovery')
    assert.equal(endless.discovered, 4, world.id + ' Endless full opening')
    assert.deepEqual(availableCharacters(endless), availableCharacters(journey), world.id + ' roster')
    if (world.depth <= 3) {
      const row = rules.progression[world.depth - 1]
      assert.equal(towerLimit(journey), row.towers, world.id + ' campaign tower unlock')
      assert.equal(levelLimit(journey), row.levels, world.id + ' campaign level unlock')
      assert.equal(levelLimit(endless), Infinity, world.id + ' Endless level unlock')
    } else {
      assert.equal(towerLimit(endless), towerLimit(journey), world.id + ' tower unlock')
      assert.equal(levelLimit(endless), levelLimit(journey), world.id + ' level unlock')
    }
    assert.equal(worldNumber(endless), worldNumber(journey), world.id + ' world number')
    assert.deepEqual(currentWave(endless), currentWave(journey), world.id + ' first wave')
    assert.deepEqual(waveScale(endless), waveScale(journey), world.id + ' first-cycle scaling')

    if (!world.id.startsWith('greatwood') && world.id !== 'three-watches') {
      for (let row = 0; row < 21; row++) {
        for (let col = 0; col < endless.width; col++) {
          const e = row * endless.width + col
          const j = row * journey.width + col
          assert.equal(treeAt(endless, e), treeAt(journey, j), `${world.id} tree ${e}`)
          assert.equal(buildableAt(endless, e), buildableAt(journey, j), `${world.id} buildable ${e}`)
          assert.deepEqual(specialAt(endless, e), specialAt(journey, j), `${world.id} special ${e}`)
          assert.equal(laneAt(endless, e), laneAt(journey, j), `${world.id} lane ${e}`)
        }
      }
    }
    if (endless.light) {
      assert.deepEqual(
        [endless.light.location, endless.light.sites.map(s => [s.name, s.a, s.b, s.progress, s.powered])],
        [journey.light.location, journey.light.sites.map(s => [s.name, s.a, s.b, s.progress, s.powered])],
        world.id + ' objective',
      )
    }
    if (endless.camp) {
      assert.deepEqual(
        endless.camp.flags.map(f => [f.id, f.a, f.b, f.progress]),
        journey.camp.flags.map(f => [f.id, f.a, f.b, f.progress]),
        world.id + ' flags',
      )
      assert.deepEqual(endless.camp.tickets, journey.camp.tickets)
    }
    if (endless.branch === 'greatwood') {
      assert.deepEqual(
        endless.greatwood.rings.map(r => [r.id, r.b, r.a - forestX(endless)]),
        journey.greatwood.rings.map(r => [r.id, r.b, r.a - forestX(journey)]),
      )
      assert.deepEqual(endless.greatwood.waves, journey.greatwood.waves)
    }
    if (endless.branch === 'three-watches') {
      assert.deepEqual(endless.threeWatches.waves, journey.threeWatches.waves)
      assert.deepEqual(endless.threeWatches.tuning, journey.threeWatches.tuning)
    }
    if (isAct1(endless)) {
      assert.equal(isAct1(journey), true)
      assert.equal(endless.frontier, world.depth)
    }
    if (world.area !== 'camp') {
      deploy(endless, -1, 1)
      deploy(journey, -1, 1)
      assert.equal(buildingCap(endless, 1), buildingCap(journey, 1), world.id + ' share')
      assert.equal(buildingSlotUsage(endless).team.cap, buildingSlotUsage(journey).team.cap, world.id + ' total')
      assert.equal(act1TeamUsage(endless).cap, act1TeamUsage(journey).cap, world.id + ' usage')
    }
    const restored = {}
    assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(endless)))), true, world.id + ' restore')
    for (const key of ['mode', 'world', 'area', 'depth', 'frontier', 'gold', 'act1Economy', 'buildingShares', 'branch'])
      assert.deepEqual(restored[key], endless[key], `${world.id} restored ${key}`)
  }
})

test('Endless defense cycles carry towers, gold, seed and separate kill statistics', () => {
  const g = fresh('endless', 1, 7, 'normal', undefined, 'mosswood-pass')
  deploy(g)
  const tower = { id: 1, i: START + 4, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 }
  g.towers.push(tower)
  g.gold = 13
  g.playerStats = { 2: { 1: { minionKills: 0, heroKills: 0, towerMinionKills: 2, towerHeroKills: 0 } } }
  const seed = g.seed
  g.wave = waves(g).length - 1
  assert.equal(play(g, { kind: 'start' }), undefined)
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.wave, waves(g).length)
  assert.equal(g.seed, seed, 'defense cycles keep the same world')
  assert.equal(g.gold, 13, 'clearing a cycle does not pay a second reward')
  assert.ok(g.towers.includes(tower), 'towers carry into the next cycle')
  assert.equal(worldNumber(g), 3, 'the next cycle has its own stats world')
  assert.equal(waveScale(g).cycle, 1)
  creditKill(g, { type: 'raider' }, { player: 1, source: 'tower' })
  assert.equal(g.playerStats[2][1].towerMinionKills, 2)
  assert.equal(g.playerStats[3][1].towerMinionKills, 1)

  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(restored.wave, waves(g).length)
  assert.equal(restored.gold, 13)
  assert.equal(restored.towers.length, 1)
  assert.equal(worldNumber(restored), 3)
  assert.equal(restored.playerStats[2][1].towerMinionKills, 2)
  assert.equal(restored.playerStats[3][1].towerMinionKills, 1)

  // Defeat retry starts the selected world again instead of repeating a cycle.
  g.phase = 'lost'
  assert.equal(play(g, { kind: 'reset' }), undefined)
  assert.equal(g.mode, 'endless')
  assert.equal(g.world, 'mosswood-pass')
  assert.equal(g.wave, 0)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, rules.wave.act1Gold[1])
  assert.notEqual(g.seed, seed)
})

test('Sunken Road and Ferry Bell victories rematch the same isolated world without advancing', () => {
  for (const id of ['sunken-road', 'ferry-bell']) {
    const g = fresh('endless', 1, 7, 'normal', undefined, id)
    deploy(g)
    g.towers.push({ id: 1, i: START + 3, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 })
    g.gold = 0
    const seed = g.seed
    const depth = g.depth
    assert.equal(play(g, { kind: 'start' }), undefined)
    g.units.find(u => u.structure === 'Nexus').hp = 0
    step(g)
    assert.equal(g.mode, 'endless', id)
    assert.equal(g.world, id)
    assert.equal(g.depth, depth, id + ' stays on the selected world')
    assert.equal(g.frontier, depth, id + ' does not advance Journey')
    assert.notEqual(g.seed, seed, id + ' rematch draws a fresh map')
    assert.equal(g.phase, 'plan')
    assert.equal(g.cleared, false)
    assert.equal(g.party.length, 0)
    assert.equal(g.towers.length, 0)
    assert.equal(g.gold, rules.wave.act1Gold[depth - 1])
    assert.equal(g.act1Economy, 1)
    assert.equal(g.buildingShares, 1)
    assert.equal(g.gates, undefined)
    assert.ok(g.units.some(u => u.structure === 'Nexus' && u.sector === depth), id + ' has a fresh objective')
    const restored = {}
    assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
    assert.equal(restored.world, id)
    assert.equal(restored.frontier, depth)
  }
})

test('Timberwatch flag victories rematch the same world with fresh flags and tickets', () => {
  const g = fresh('endless', 1, 7, 'normal', undefined, 'timberwatch')
  deploy(g, 'ranger')
  const seed = g.seed
  g.camp.winner = 0
  g.camp.tickets = [1, 40]
  g.camp.bleed = [3, 1]
  g.camp.flags[1].progress = 60
  g.camp.flags[1].inside = [2, 0]
  assert.equal(play(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.mode, 'endless')
  assert.equal(g.world, 'timberwatch')
  assert.equal(g.seed, seed)
  assert.equal(g.frontier, 5)
  assert.equal(g.depth, 5)
  assert.equal(g.gold, 0)
  assert.equal(g.act1Economy, 1)
  assert.equal(g.buildingShares, 1)
  assert.equal(g.phase, 'plan')
  assert.equal(g.party.length, 0)
  assert.equal(g.camp.winner, null)
  assert.deepEqual(g.camp.tickets, [300, 300])
  assert.deepEqual(g.camp.bleed, [0, 0])
  assert.ok(g.camp.flags.every(flag => flag.progress === 0 && flag.inside[0] === 0 && flag.inside[1] === 0))
  deploy(g, 'ranger')
  g.camp.winner = 1
  assert.equal(play(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.camp.winner, null)
  assert.equal(g.gold, 0)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(restored.world, 'timberwatch')
  assert.equal(restored.camp.winner, null)
})

test('Rook keeps its Endless special victory handling and restarts without stale objectives', () => {
  const g = fresh('endless', 1, 7, 'normal', undefined, 'blind-end')
  deploy(g)
  deploy(g, 'ranger', 2)
  assert.equal(play(g, { kind: 'start' }), undefined)
  g.units.find(u => u.arenaBoss).hp = 0
  step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.cleared, true)
  assert.equal(g.rook.defeated, true)
  assert.equal(g.gates, undefined)
  assert.equal(g.frontier, 10)
  assert.equal(g.depth, 10)
  assert.equal(g.gold, rules.wave.act1Gold[9])
  assert.equal(play(g, { kind: 'start' }), 'Rook is down')
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(restored.rook.defeated, true)
  assert.equal(restored.gates, undefined)
  assert.equal(play(g, { kind: 'mode', mode: 'endless', world: 'blind-end' }), undefined)
  assert.equal(g.world, 'blind-end')
  assert.equal(g.rook.defeated, false)
  assert.equal(g.light.location, 'rook')
  assert.ok(g.light.sites.every(site => site.progress === 0 && !site.powered))
  const boss = g.units.find(u => u.arenaBoss)
  assert.equal(boss.hp, boss.max)
})

test('Greatwood and Three Watches keep their Endless victory handling and fresh restart', () => {
  const greatwood = fresh('endless', 1, 7, 'normal', undefined, 'greatwood')
  deploy(greatwood)
  greatwood.phase = 'play'
  greatwood.greatwood.phase = 'field'
  greatwood.greatwood.siege.active = true
  greatwood.greatwood.siege.started = true
  greatwood.units = []
  step(greatwood)
  assert.equal(greatwood.greatwood.secured, true)
  assert.equal(greatwood.greatwood.completed, true)
  assert.equal(greatwood.phase, 'plan')
  assert.equal(greatwood.frontier, 10)
  assert.equal(greatwood.depth, 5)
  assert.equal(play(greatwood, { kind: 'start' }), 'Patrol secured')
  const saved = {}
  assert.equal(restoreState(saved, JSON.parse(JSON.stringify(snapshotState(greatwood)))), true)
  assert.equal(saved.greatwood.secured, true)
  assert.equal(saved.greatwood.completed, true)
  assert.equal(play(greatwood, { kind: 'mode', mode: 'endless', world: 'greatwood' }), undefined)
  assert.equal(greatwood.mode, 'endless')
  assert.equal(greatwood.world, 'greatwood')
  assert.equal(greatwood.greatwood.secured, false)
  assert.equal(greatwood.greatwood.completed, false)
  assert.ok(greatwood.greatwood.rings.every(ring => ring.progress === 0 && !ring.powered))

  const watches = fresh('endless', 1, 7, 'normal', undefined, 'three-watches')
  deploy(watches)
  watches.phase = 'play'
  watches.threeWatches.waveStarted = true
  watches.threeWatches.schedule = []
  watches.units = []
  step(watches)
  assert.equal(watches.threeWatches.secured, true)
  assert.equal(watches.threeWatches.completed, true)
  assert.equal(watches.phase, 'plan')
  assert.equal(watches.frontier, 10)
  assert.equal(watches.depth, 5)
  assert.equal(play(watches, { kind: 'start' }), 'Patrol secured')
  const watchSave = {}
  assert.equal(restoreState(watchSave, JSON.parse(JSON.stringify(snapshotState(watches)))), true)
  assert.equal(watchSave.threeWatches.secured, true)
  assert.equal(play(watches, { kind: 'mode', mode: 'endless', world: 'three-watches' }), undefined)
  assert.equal(watches.mode, 'endless')
  assert.equal(watches.world, 'three-watches')
  assert.equal(watches.threeWatches.secured, false)
  assert.equal(watches.threeWatches.completed, false)
  assert.equal(watches.threeWatches.waveStarted, false)
})
