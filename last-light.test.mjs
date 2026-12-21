import { raycast } from './public/voxel-world.js'
import { siteApproach, pinPhase } from './public/light.js'
import { stepRifles } from './public/camp.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act, step, snapshotState, restoreState, preview } from './public/game.js'
import { onward } from './public/state.js'
import { reach } from './tests/journey.mjs'
import {
  W, cell, sectorStart, sectorEnd, buildableAt, treeAt, mapAt, yardHeight, yardFlags, x, y, yardBarricades,
  yardBarricadeCrossing, yardBarricadeHeight,
} from './public/world.js'
import { station } from './public/units.js'
import { walkRoute, routeFor } from './public/pathing.js'
import { towerLimit, chapter } from './public/expedition.js'
import { heroStats, rules, structure, waveSize, waveScale, waves } from './public/config.js'
import { impact, characterDamage } from './public/combat.js'
import { surface, visible, deathMemory } from './public/camp-map.js'

function command(g, kind, data = {}, player = 1) {
  assert.equal(act(g, { kind, ...data }, undefined, player), undefined)
}
function tick(g, n) {
  for (let i = 0; i < n; i++) step(g)
}
function reload(g) {
  const copy = {}
  assert.ok(restoreState(copy, JSON.parse(JSON.stringify(snapshotState(g)))))
  return copy
}
function stand(g, a, b, player = 1) {
  Object.assign(g.party.find(p => p.player === player), station(cell(a,b,g.width),g.width))
}
// Legacy pre-replacement Blind End saves keep the Snuffer pin encounter.
function legacyBlind(seed = 7) {
  const g = reach(10, seed)
  delete g.rook
  g.units = []
  g.towers = g.towers.filter(t => !t.fixed)
  g.light = {
    sites: [23, 15, 7].map((a, i) => ({ name: 'ABC'[i], a, b: 5, progress: 0, powered: false }))
      .concat({ name: 'Winch', a: 19, b: 8 }),
    location: 'blind', deaths: [], pinStart: waves(g).length - 3, pins: [3, 3, 3],
  }
  // Restore the old Blind End road geometry with the legacy encounter.
  const points = [[0,10],[6,10],[6,14],[19,14],[19,10],[30,10]]
  const lane = []
  let [a, b] = points[0]
  for (const [x0, y0] of points) {
    while (a !== x0 || b !== y0) {
      lane.push(b * W + a)
      a += Math.sign(x0 - a)
      b += Math.sign(y0 - b)
    }
  }
  lane.push(b * W + a)
  g.savedLanes = { ...g.savedLanes, 10: lane }
  return g
}

test('the route is versioned, preserves old cycles and keeps every site connected', () => {
  const old = reach(5)
  delete old.routeVersion
  delete old.camp
  for (let n = 0; n < 4; n++) onward(old)
  assert.ok(old.camp)
  assert.equal(old.light, undefined)
  assert.equal(towerLimit(old), 3)
  for (const seed of [0, 7, 42, 0xffffffff]) {
    const g = reach(5, seed)
    delete g.camp
    for (let d = 6; d <= 10; d++) {
      onward(g)
      assert.equal(towerLimit(g), 4)
      let at = sectorStart(g)
      for (let n = 0; n < 651 && at !== sectorEnd(g); n++) at = g.next[at]
      assert.equal(at, sectorEnd(g))
      const paths = walkRoute(g)
      for (const s of g.light.sites) {
        const i = cell(s.a,s.b,g.width)
        const approach = siteApproach(g, paths, s)
        assert.ok(approach && paths[cell(...approach, g.width)] >= 0, s.name)
        assert.ok(Math.hypot(approach[0]-s.a, approach[1]-s.b) <= 1)
        assert.equal(buildableAt(g,i), false)
      }
      assert.equal(reload(g).depth,d)
    }
  }
})

test('Rime Cut waits for Ready and Frost spares officers even in splash', () => {
  const g = reach(6)
  tick(g, 500)
  assert.equal(g.phase,'plan')
  assert.equal(g.gold, rules.wave.act1Gold[5])
  g.wave = 2
  command(g,'start')
  step(g)
  const [officer, runner] = g.units
  assert.equal(officer.task,'officer')
  assert.equal(runner.max, Math.round(rules.wave.enemies.runner.hp * waveScale(g).healthScale * 0.5))
  Object.assign(officer,station(runner.i,g.width))
  impact(g,runner,rules.towers[3].levels[2])
  assert.equal(runner.slow,40)
  assert.equal(officer.hp,officer.max)
  assert.equal(officer.slow,undefined)
  Object.assign(officer,station(cell(19,8,g.width),g.width))
  tick(g,60)
  officer.stun = 2
  step(g)
  assert.equal(officer.lift,0)
  tick(g,121)
  assert.equal(g.units.filter(u => u.unpaid).length,6)
})

test('the striped officer is shielded until the winch, then can be struck or cast on', () => {
  const g = reach(6)
  command(g, 'deploy', { type: 1 })
  command(g, 'learn', { slot: 0 })
  g.wave = 1
  command(g, 'start')
  step(g)
  const officer = g.units.find(u => u.task === 'officer')
  const hero = g.party[0]
  assert.ok(officer?.warded)
  assert.equal(act(g, { kind: 'attack', id: officer.id }, undefined, 1), 'Shielded until the winch')
  stand(g, 1, 7)
  const before = officer.hp
  command(g, 'cast', { slot: 0, i: cell(1, 5, g.width), a: 1, b: 5 })
  assert.equal(officer.hp, before)
  assert.equal(officer.slow, undefined)
  assert.equal(officer.vuln, undefined)
  for (let n = 0; n < 400 && officer.warded; n++) step(g)
  assert.equal(officer.warded, false)
  assert.ok(officer.lift > 0)
  assert.equal(act(g, { kind: 'attack', id: officer.id }, undefined, 1), undefined)
  characterDamage(g, hero, officer, { attack: 10, magic: 0 })
  assert.ok(officer.hp < before)
})

test('Rime guards stay shielded on the march, then fire in sequence and withdraw with their officer', () => {
  let g = reach(6)
  command(g, 'deploy', { type: 0 })
  g.wave = 1
  command(g, 'start')
  stand(g, 19, 11)
  tick(g, 190)
  assert.deepEqual(g.units.map(u => u.task), ['officer', 'escort', 'escort'])
  for (const u of g.units) {
    assert.ok(u.warded)
    assert.equal(act(g, { kind: 'attack', id: u.id }, undefined, 1), 'Shielded until the winch')
    impact(g, u, rules.towers[3].levels[2])
    assert.equal(u.slow, undefined)
  }
  g = reload(g)
  const hero = g.party[0]
  for (let n = 0; n < 100 && g.units[0].warded; n++) step(g)
  assert.ok(g.units.every(u => !u.warded))
  assert.equal(hero.hp, heroStats(hero).hp)
  const [officer, first, second] = g.units
  for (const u of [officer, first, second]) {
    const hp = hero.hp
    tick(g, u.bite - g.tick + 1)
    assert.equal(hero.hp, hp - u.attack)
  }
  const gold = g.gold
  characterDamage(g, hero, officer, { attack: 1000 })
  step(g)
  assert.equal(g.units.length, 0)
  assert.equal(g.gold, gold + rules.wave.enemies.guard.reward)
  assert.equal(g.wave, 2)
})

test('level 12 Wardens can stop the squad with timed skills and focused attacks', () => {
  for (const type of [0, 1, 2]) {
    const g = reach(6)
    command(g, 'deploy', { type })
    const hero = g.party[0]
    Object.assign(hero, { level: 12, points: 12 })
    hero.hp = heroStats(hero).hp
    for (const slot of [0,1,2,2,0,3,3,0,1,1,2,2]) command(g, 'learn', { slot })
    g.wave = 1
    command(g, 'start')
    stand(g, 19, type === 2 ? 10 : 11)
    step(g)
    const officer = g.units[0]
    for (let n = 0; n < 400 && officer.warded; n++) step(g)
    assert.equal(officer.max, Math.round(265 * rules.wave.difficulties.normal.health))
    for (let n = 0; n < 120 && g.phase === 'play'; n++) {
      const slot = ({ 1: 0, 4: 2, 36: 1, 60: 3 })[n]
      if (slot != null) command(g, 'cast', { slot, i: cell(19,9,g.width), a: 19, b: 9.3 })
      if (officer.hp && hero.target !== officer.id) command(g, 'attack', { id: officer.id })
      step(g)
      if (n === 20) assert.ok(officer.hp > 0, 'survives the opening burst')
    }
    assert.equal(officer.hp, 0, heroStats(hero).name)
    assert.equal(g.wave, 2)
  }
})

test('a final blocking build names the ring', () => {
  const g = reach(7)
  command(g,'deploy',{type:-1})
  command(g,'deploy',{type:'ranger'},2)
  stand(g,7,5,2)
  command(g,'start')
  tick(g,60)
  assert.ok(g.light.sites[0].powered)
  g.units = []
  stand(g,23,10)
  for (const [a,b] of [[6,5],[8,5],[7,4]]) g.towers.push({i:cell(a,b,g.width),type:0})
  assert.match(preview(g,cell(7,6,g.width),0,g.party[0]),/Keep A/)
})

test('Riflemen walk across Ember and Frost runes without jumping', () => {
  const g = reach(7)
  command(g, 'deploy', { type: 'ranger' }, 2)
  const ranger = g.party.find(p => p.type === 'ranger')
  const input = { yaw: Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false, jump: false }
  for (const [a, b, type] of [[12, 12, 1], [26, 11, 3]]) {
    const i = cell(a, b, g.width)
    assert.equal(buildableAt(g, i), true)
    g.towers.push({ i, type, level: 1, rangeBonus: 0, ready: 0, spent: 0 })
    const tower = g.towers.find(t => t.i === i)
    assert.equal(tower?.type, type)
    assert.equal(structure(tower), 'rune')
    const top = surface(g, a, b)
    assert.equal(top, 1 / 32, 'The low hearth occupies one voxel')
    Object.assign(ranger, {
      a: a - 0.7, b, i: cell(a - 0.7, b, g.width), to: cell(a - 0.7, b, g.width),
      z: surface(g, a - 0.7, b), vz: 0, grounded: true, input: null,
    })
    let onRune = false
    let runeZ = 0
    for (let n = 0; n < 30 && ranger.a < a + 0.7; n++) {
      assert.equal(act(g, { kind: 'campInput', input }, undefined, 2), undefined)
      step(g)
      if (Math.abs(ranger.a - a) <= 0.3) {
        onRune = true
        runeZ = Math.max(runeZ, ranger.z)
      }
      assert.equal(ranger.grounded, true)
    }
    assert.ok(ranger.a >= a + 0.7, 'Rifleman reaches the far side of the rune')
    assert.ok(onRune, 'Rifleman steps onto the rune')
    assert.equal(runeZ, top, 'Rifleman stands on the hearth slab, not above it')
  }
})

test('Ferry Bell plays all eight columns across reloads and still requires the Nexus', () => {
  let g = reach(8)
  command(g, 'start')
  let elapsed = 0
  for (const [i, wave] of waves(g).entries()) {
    for (let n = 0; n < wave.repeats * wave.pattern.length; n++) {
      // Isolate each arrival from combat, the champion and timed flag patrols.
      g.units = g.units.filter(u => u.structure)
      g.allies = g.allies.filter(u => u.structure)
      g.reviveAt = g.laneStart + 10000
      g.tick = g.laneStart + elapsed
      step(g)
      assert.equal(g.wave, i)
      assert.equal(g.spawned, n + 1)
      assert.equal(g.units.find(u => !u.structure && !u.task).type, wave.pattern[n % wave.pattern.length])
      assert.ok(g.allies.some(u => !u.structure && !u.crew))
      elapsed += n + 1 === waveSize(g) ? rules.wave.lane.interval : wave.interval
      if (i === 3 && n === 5) g = reload(g)
    }
  }
  assert.equal(g.wave, 7)
  assert.equal(g.phase, 'play')
  assert.equal(g.frontier, 8)
  g.units.find(u => u.structure === 'Nexus').hp = 0
  step(g)
  assert.equal(g.frontier, 9)
})

test('ferry commits once and shells the outer structure three times', () => {
  const g = reach(8)
  command(g,'start')
  const target = g.units[0]
  g.light.sites[0].progress = 60
  const crew = { ...station(cell(15,10,g.width),g.width), type:'raider', hp:36, max:36, ready:0, crew:'approach' }
  g.allies.push(crew)
  step(g)
  assert.equal(crew.crew,'cross')
  g.light.sites[0].progress = -59
  tick(g,120)
  assert.equal(crew.shots,0)
  assert.ok(Math.abs(target.hp - target.max * 0.7) < 1e-9)
})

test('an unattended chute forces a shutter for exactly one heart', () => {
  const g = reach(9)
  tick(g,60)
  command(g,'start')
  for (let n = 0; n < 1200 && !g.wave; n++) step(g)
  assert.equal(g.wave,1)
  assert.equal(g.hp,4)
  assert.equal(g.phase,'plan')
})

test('a forward defence can relight all three fires with starting funds and earned upgrades', () => {
  const g = reach(9)
  command(g,'deploy',{type:-1})
  for (const [a,b,type] of [[4,13,2],[3,9,2],[4,9,2],[5,9,2],[2,10,2],[2,12,0]])
    command(g,'build',{i:cell(a,b,g.width),type,queue:true})
  for (let wave = 0; wave < waves(g).length; wave++) {
    tick(g,100)
    for (let pass = 0; pass < 8; pass++) {
      let upgraded = false
      for (const t of g.towers)
        if (act(g, { kind: 'upgrade', i: t.i }, undefined, 1) === undefined) upgraded = true
      if (!upgraded) break
    }
    command(g,'start')
    for (let n=0; n<600 && g.phase === 'play'; n++) step(g)
    assert.equal(g.hp,5)
    assert.equal(g.phase,'plan')
    assert.equal(g.wave,(wave+1)%waves(g).length)
    assert.ok(!g.light.open)
  }
  assert.equal(g.frontier,10)
})

test('the crank saves two slips per shutter, even across a reload', () => {
  let g = reach(9)
  command(g,'deploy',{type:0})
  stand(g,23,6)
  tick(g,60)
  command(g,'start')
  for (let n=0; n<450 && !g.light.braced; n++) step(g)
  assert.equal(g.light.braced,1)
  g = reload(g)
  for (let n=0; n<120 && !g.light.slips; n++) step(g)
  assert.equal(g.light.braced,2)
  assert.equal(g.light.slips,1)
  assert.equal(g.light.lift,2)
  // Three remaining kills are enough. No timer runs after the road clears.
  for (const u of g.units.slice(0,3)) u.hp = 0
  step(g)
  assert.equal(g.light.lift,5)
  assert.ok(g.light.open)
  tick(g,200)
  assert.equal(g.hp,5)
  assert.equal(g.wave,1)
  assert.equal(g.light.braced,0)
  assert.equal(g.light.lift,0)
})

function bell(g) {
  const pin = pinPhase(g)
  const site = g.light.sites[pin]
  stand(g,site.a,5)
  command(g,'start')
  for (let n = 0; n < 60; n++) { step(g); g.units = [] }
  assert.ok(site.powered)
  g.spawned = waveSize(g)
  g.tick = g.waveStart + 399
  tick(g,2)
}
test('an unversioned three-round save resumes a live pin and advances after the attack', () => {
  let g = legacyBlind()
  command(g, 'deploy', { type: 0 })
  g.wave = 5
  bell(g)
  g.wave = 0
  delete g.light.pinStart
  g = reload(g)
  assert.equal(pinPhase(g), 0)
  command(g, 'attack', { id: g.units[0].id })
  tick(g, 100)
  assert.deepEqual(g.light.pins, [0, 3, 3])
  assert.equal(g.phase, 'plan')
  assert.equal(pinPhase(reload(g)), 1)
})

test('unversioned introductory waves reload without skipping to the pins', () => {
  let g = legacyBlind()
  for (let i = 0; i < 5; i++) {
    command(g, 'start')
    tick(g, 2)
    delete g.light.pinStart
    g = reload(g)
    assert.equal(g.wave, i)
    assert.equal(pinPhase(g), -1)
    g.spawned = waveSize(g)
    g.units = []
    step(g)
    assert.equal(g.phase, 'plan')
  }
  assert.equal(pinPhase(g), 0)
})

test('a contested bell misses, dents persist and the return survives rejoining', () => {
  let g = legacyBlind()
  const firstPin = waves(g).length - 3
  g.wave = firstPin
  command(g,'deploy',{type:0})
  stand(g,23,5)
  tick(g,60)
  assert.equal(g.light.sites[0].progress,0, 'standing in the ring during planning does not light it')
  command(g,'start')
  g.spawned = waveSize(g)
  g.tick = g.waveStart + 400
  g.units.push({...station(cell(23,5,g.width),g.width), task:'bearer', goal:'A', type:'guard', hp:10})
  step(g)
  assert.equal(g.hp,4)
  assert.equal(g.wave,firstPin)
  bell(g)
  command(g,'attack',{id:g.units[0].id})
  for (let n = 0; n < 10 && g.light.pins[0] === 3; n++) step(g)
  assert.equal(g.light.pins[0],2)
  g.party[0].target = null
  tick(g,200)
  assert.equal(g.hp,3)
  for (let n = 0; n < 3; n++) {
    bell(g)
    g = reload(g)
    command(g,'attack',{id:g.units[0].id})
    tick(g,100)
    assert.equal(g.light.pins[n],0)
  }
  g = reload(g)
  assert.ok(g.gates)
  command(g,'returnCamp')
  assert.equal(g.depth,5)
  assert.equal(g.frontier,10)
  assert.equal(chapter(g),11)
  assert.equal(towerLimit(g),4)
  for (const type of ['east','west']) command(g,'scout',{type})
  command(g,'departGate',{type:'east'})
  assert.ok(act(g,{kind:'departGate',type:'west'},undefined,2))
  g = reload(g)
  assert.equal(g.outing,'east')
  command(g,'returnCamp')
  command(g,'departGate',{type:'west'})
  assert.ok(g.gates.east.visited && g.gates.west.visited)
})

test('the boss entry restores three hearts and the fresh local purse', () => {
  const g = reach(9)
  g.hp = g.gold = 1
  onward(g)
  g.hp = g.gold = 0
  g.phase = 'lost'
  command(g,'reset')
  assert.equal(g.hp,3)
  assert.equal(g.gold,rules.wave.act1Gold[9])
})

test('each hero can clear all three pins with a rear defence and concede the winch', () => {
  for (const type of [0,1,2]) {
    const g = legacyBlind()
    g.difficulty = 'easy'
    g.wave = waves(g).length - 3
    command(g,'deploy',{type:-1})
    for (const [a,b,t] of [[22,8,2],[23,8,2],[26,8,2],[22,12,2],[23,12,2],[27,12,0]]) {
      command(g,'build',{i:cell(a,b,g.width),type:t})
    }
    for (let n = 0; n < 1000 &&
      (g.party[0].orders?.length || g.party[0].destination || g.towers.some(t => t.building)); n++) step(g)
    for (let pass = 0; pass < 8; pass++) {
      let upgraded = false
      for (const t of g.towers) {
        if (t.fixed) continue
        if (act(g, { kind: 'upgrade', i: t.i }, undefined, 1) === undefined) upgraded = true
      }
      if (!upgraded) break
    }
    command(g,'redeploy')
    command(g,'deploy',{type})
    for (let n = 0; n < 3; n++) {
      const s = g.light.sites[n]
      command(g,'move',{i:cell(s.a,s.b,g.width)})
      tick(g,400)
      command(g,'start')
      for (let k=0;k<1100 && g.phase === 'play';k++) {
        const foe = g.units.find(u => u.task === 'pin' || u.task === 'bearer' && Math.abs(u.a-s.a) < 1.8)
        if (foe && !g.party[0].target) command(g,'attack',{id:foe.id})
        step(g)
      }
      assert.equal(g.light.pins[n],0,JSON.stringify([type,n,g.hp,g.phase,g.light]))
    }
    assert.ok(g.gates)
  }
})

test('only Riflemen capture flags and a matching red presence suspends the flag', () => {
  const g = reach(7)
  command(g,'deploy',{type:-1})
  command(g,'deploy',{type:1},2)
  for (const seat of [1,2]) stand(g,7,5,seat)
  tick(g,60)
  assert.equal(g.light.sites[0].progress,0)
  command(g,'deploy',{type:'ranger'},3)
  stand(g,7,5,3)
  tick(g,60)
  assert.equal(g.light.sites[0].progress,0, 'planning never captures the flag')
  command(g,'start')
  tick(g,59)
  assert.equal(g.light.sites[0].progress,59)
  step(g)
  assert.ok(g.light.sites[0].powered)
  g.units.push({...station(cell(7,5,g.width),g.width),task:'bearer',goal:'A',hp:30,type:'guard'})
  step(g)
  assert.equal(g.light.sites[0].powered,false)
  assert.equal(g.light.sites[0].progress,60)
  g.units = []
  step(g)
  assert.equal(g.light.sites[0].powered,true)
})

test('rings and hearths only capture while a wave is active', () => {
  for (const [depth, type] of [[7, 'ranger'], [8, 'ranger'], [10, 'ranger']]) {
    const g = reach(depth)
    command(g, 'deploy', { type })
    const site = g.light.sites[0]
    stand(g, site.a, site.b)
    tick(g, 120)
    assert.equal(g.phase, 'plan')
    assert.equal(site.progress, 0, 'still neutral in planning at depth ' + depth)
    assert.equal(site.powered, false)
    command(g, 'start')
    assert.equal(g.phase, 'play')
    tick(g, 60)
    assert.equal(site.progress, 60, 'captures in play at depth ' + depth)
    assert.equal(site.powered, true)
  }
})

test('repeat runners have no bounty and the landing decision can be declined', () => {
  const g = legacyBlind()
  command(g,'deploy',{type:1})
  g.light.repeat = true
  stand(g,23,5)
  tick(g,60)
  command(g,'start')
  step(g)
  assert.ok(g.units[0].unpaid)
  const gold = g.gold
  g.units[0].hp = 0
  step(g)
  assert.equal(g.gold,gold)
  const f = reach(8)
  command(f,'start')
  const crew = {...station(cell(15,10,f.width),f.width), type:'raider', hp:36, max:36, ready:0, crew:'approach'}
  f.allies.push(crew)
  step(f)
  assert.equal(crew.crew,null)
  f.light.sites[0].progress = 60
  tick(f,10)
  assert.ok(crew.a < 15)
})

test('red Riflemen march to unguarded signals and can take the last flag before the wave ends', () => {
  for (const depth of [7, 8]) {
    const g = reach(depth)
    const sites = g.light.sites
    for (const s of sites.slice(1)) s.progress = -60
    command(g, 'start')
    for (let i = 0; i < 800 && g.phase === 'play'; i++) step(g)
    assert.equal(g.phase, 'lost')
    assert.ok(g.light.flagsLost)
    assert.ok(sites.every(s => s.progress === -60))
    assert.ok(g.hp > 0)
    command(g, 'reset')
    assert.equal(g.phase, 'plan')
    assert.ok(g.light.sites.every(s => s.progress === 0))
  }
})

test('Riflemen can move, save, shoot and redeploy alongside heroes on signal maps', () => {
  for (const depth of [7, 8]) {
    let g = reach(depth)
    command(g, 'deploy', { type: 'ranger' })
    command(g, 'deploy', { type: 0 }, 2)
    const input = { yaw: -Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false }
    const before = g.party[0].a
    command(g, 'campInput', { input })
    step(g)
    assert.ok(g.party[0].a < before)
    g = reload(g)
    assert.equal(g.party[0].type, 'ranger')
    assert.ok(act(g, {kind: 'learn', slot: 0}, undefined, 1))
    for (const s of g.light.sites) s.progress = 60
    command(g, 'start')
    step(g)
    assert.equal(g.phase, 'play')
    assert.equal(g.frontier, depth)
    const s = g.light.sites[0]
    const [a,b] = siteApproach(g, walkRoute(g), s)
    stand(g, a + 1, b)
    g.party[0].z = surface(g, a + 1, b, 0.16)
    const red = { ...station(cell(a,b,g.width),g.width), task:'bearer', goal:s.name, hp:42, max:42, type:'guard', id:++g.serial }
    g.units.push(red)
    command(g, 'campInput', { input: { ...input, forward:0, fire:true } })
    step(g)
    assert.equal(red.hp, 2)
    assert.equal(g.party[0].hp, 83)
    command(g, 'redeploy')
    command(g, 'deploy', { type: -1 })
    assert.equal(g.party[0].type, -1)
  }
})

test('Halyards keeps its middle field open and puts cover camps in small forests around the flags', () => {
  const g = reach(7)
  const map = mapAt(g, cell(15, 5, g.width))
  assert.deepEqual(g.light.sites.map(s => [s.name, s.a, s.b]), yardFlags.map(f => [f.name, f.a, f.b]))
  for (let a = 11; a <= 20; a++) for (let b = 4; b <= 8; b++) {
    const i = cell(a, b, g.width)
    assert.ok(!treeAt(g, i), 'open middle field at ' + a + ',' + b)
    assert.equal(yardHeight(a, b), 0)
  }
  for (const f of yardFlags) {
    let trees = 0
    for (let a = 0; a < W; a++) for (let b = 3; b <= 17; b++) {
      const d = Math.hypot(a - f.a, b - f.b)
      if (d >= 3.4 && d <= 5 && map.tree[b * W + a]) trees++
    }
    assert.ok(trees >= 6, 'small forest around flag ' + f.name)
  }
  assert.ok(yardHeight(5, 3) > 1, 'a tent roof rises over flag A')
  assert.ok(yardHeight(9, 4) > 0.5, 'crates stand around flag A')
  assert.equal(buildableAt(g, cell(5, 3, g.width)), false)
  assert.equal(buildableAt(g, cell(9, 4, g.width)), false)
  assert.equal(buildableAt(g, cell(15, 6, g.width)), true)
  assert.equal(surface(g, 9, 4), Math.ceil(yardHeight(9, 4) * 32) / 32)
  assert.equal(visible(g, { a: 8, b: 4 }, { a: 10, b: 4 }), false)
  assert.equal(visible(g, { a: 13, b: 6 }, { a: 18, b: 6 }), true)
  const paths = walkRoute(g)
  for (const f of yardFlags) assert.ok(paths[cell(f.a, f.b, g.width)] >= 0, 'flag ' + f.name + ' reachable')
})

test('a Rifleman can take cover and jump onto Halyards camp boxes', () => {
  const g = reach(7)
  command(g, 'deploy', { type: 'ranger' })
  const f = g.party[0]
  const input = { yaw: Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false, jump: false }
  Object.assign(f, {
    ...station(cell(8, 4, g.width), g.width), z: 0, vz: 0, grounded: true, input: null,
  })
  command(g, 'campInput', { input })
  for (let n = 0; n < 8; n++) step(g)
  assert.ok(f.a < 8.45, 'the crate blocks a grounded stride')
  assert.equal(f.z, 0)
  for (let n = 0; n < 24; n++) {
    command(g, 'campInput', { input: { ...input, jump: n < 3 } })
    step(g)
    if (f.z > 0.6) break
  }
  assert.ok(f.z > 0.6, 'jumping mounts the crate')
})

function yardPath(g) {
  const path = []
  let at = sectorStart(g)
  for (let n = 0; n < 400 && at >= 0 && at !== sectorEnd(g); n++) {
    path.push(at)
    const next = g.next[at]
    if (!Number.isInteger(next) || next === at || next < 0) break
    at = next
  }
  if (at === sectorEnd(g)) path.push(at)
  return path
}

test('Halyards barricades reserve unbuildable strips and block only raiders', () => {
  const g = reach(7)
  assert.deepEqual(yardBarricades.map(b => b.flag), ['A', 'B', 'C'])
  const walls = new Set(yardBarricades.flatMap(b => b.tiles.map(([a, b]) => cell(a, b, g.width))))
  command(g, 'deploy', { type: -1 })
  for (const i of walls) {
    assert.equal(buildableAt(g, i), false)
    assert.match(preview(g, i, 0, g.party[0]), /No construction here/)
    assert.ok(walkRoute(g)[i] >= 0, 'defenders can cross a barricade strip')
  }
  const before = yardPath(g)
  for (const s of g.light.sites) {
    s.progress = 60
    s.powered = true
  }
  step(g)
  assert.equal(g.light.raisedKey, 'ABC')
  const after = yardPath(g)
  assert.equal(after.at(-1), sectorEnd(g))
  assert.ok(after.length > before.length, 'raised barricades make the raider route longer')
  assert.ok(after.every(i => !walls.has(i)), 'raiders never walk through raised barricades')
  assert.ok(after.some(i => Math.hypot(x(i, g.width) - 15, y(i, g.width) - 12) <= 3),
    'the barricades funnel raiders through the middle of the yard')
})

test('a raised barricade stops a Rifleman on foot and can be jumped over', () => {
  const g = reach(7)
  command(g, 'deploy', { type: 'ranger' })
  const f = g.party.find(p => p.type === 'ranger')
  const site = g.light.sites.find(s => s.name === 'B')
  site.progress = 60
  site.powered = true
  const input = { yaw: Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false, jump: false }
  Object.assign(f, {
    ...station(cell(14, 13, g.width), g.width), z: 0, vz: 0, grounded: true, input: null,
  })
  assert.equal(surface(g, 15, 13), 23 / 32, 'upper rail')
  assert.equal(surface(g, 15, 13.33), 26 / 32, 'post')
  const shot = (b, z) => raycast(g, { a: 14.5, b, z }, { a: 15.5, b, z })
  assert.equal(shot(13, 0.65), 14 / 32, 'rail stops the shot')
  assert.equal(shot(13, 0.47), 14 / 32, 'diagonal brace stops the shot')
  assert.equal(shot(13.18, 0.47), Infinity, 'gap beside the brace')
  site.powered = false
  assert.equal(shot(13, 0.65), Infinity)
  site.powered = true
  assert.equal(surface(g, 14.5, 13), 0)
  for (let n = 0; n < 8; n++) {
    command(g, 'campInput', { input })
    step(g)
  }
  assert.ok(f.a < 14.85, 'grounded stride stops at the fence')
  assert.equal(f.z, 3 / 32, 'standing on the wooden sill')
  let peak = 0
  for (let n = 0; n < 30 && f.a < 15.5; n++) {
    command(g, 'campInput', { input: { ...input, jump: n < 2 } })
    step(g)
    peak = Math.max(peak, f.z)
  }
  assert.ok(f.a >= 15.5, 'jump clears the fence')
  assert.ok(peak > yardBarricadeHeight, 'jump lifts the Rifleman over the fence top')
})

test('overhead defenders step over a raised barricade instead of clipping through it', () => {
  const center = yardBarricadeCrossing(15, 13)
  assert.equal(center.bar.flag, 'B')
  assert.equal(center.ease, 1)
  const flank = yardBarricadeCrossing(14.55, 13)
  assert.equal(flank.bar.flag, 'B')
  assert.ok(flank.ease > 0 && flank.ease < 1)
  assert.equal(yardBarricadeCrossing(14.3, 13), null)
})

test('Halyards flags raise barricades without granting fixed towers', () => {
  const g = reach(7)
  assert.equal(g.towers.length, 0)
  for (const s of g.light.sites) {
    s.progress = 60
    s.powered = true
  }
  step(g)
  assert.equal(g.towers.length, 0)
  const saved = snapshotState(g)
  saved.game.towers.push({
    i: cell(12, 12, g.width), type: 1, level: 1, rangeBonus: 0, ready: g.tick,
    spent: 12, fixed: true, signal: 'B',
  })
  assert.ok(restoreState(g, saved))
  assert.equal(g.towers.length, 0, 'old flag-reward towers are retired on restore')
})

test('a barricade rises and drops with its flag and reroutes a raider caught on the strip', () => {
  const g = reach(7)
  const strip = cell(15, 13, g.width)
  const u = { id: 900, i: strip, to: cell(15, 14, g.width), p: 0.4, type: 'guard', hp: 10, max: 10, attack: 1 }
  g.units.push(u)
  const s = g.light.sites.find(s => s.name === 'B')
  s.progress = 60
  s.powered = true
  step(g)
  assert.ok(g.light.raisedKey.includes('B'))
  assert.ok(g.next[u.i] >= 0 && g.next[u.to] >= 0, 'raider is put back on an open route')
  assert.notEqual(u.i, strip)
  const avoided = routeFor(g, g.towers, sectorEnd(g), false)
  assert.ok(avoided[strip] < 0, 'raiders cannot enter the raised barricade')
  s.progress = 0
  s.powered = false
  step(g)
  assert.ok(!g.light.raisedKey.includes('B'))
  const reopened = routeFor(g, g.towers, sectorEnd(g), false)
  assert.ok(reopened[strip] >= 0, 'lowering the barricade reopens the shortcut')
})

function sealedYard() {
  const g = reach(7)
  const health = rules.wave.towerHealth
  const i = cell(17, 12, g.width)
  g.towers.push({ i, type: 0, level: 0, rangeBonus: 0, ready: 0, spent: 0, hp: health, max: health })
  const s = g.light.sites.find(s => s.name === 'A')
  s.progress = 60
  s.powered = true
  step(g)
  return g
}

function breachTarget(g) {
  const seen = new Set()
  let at = sectorStart(g)
  while (at >= 0 && at !== sectorEnd(g) && !seen.has(at)) {
    seen.add(at)
    const next = g.next[at]
    const tower = g.towers.find(t => t.i === next)
    if (tower) return { tower, from: at, path: [...seen] }
    at = next
  }
  return null
}

test('Halyards placement cannot seal the last road under a raised barricade', () => {
  const g = reach(7)
  command(g, 'deploy', { type: -1 })
  const s = g.light.sites.find(s => s.name === 'A')
  s.progress = 60
  s.powered = true
  step(g)
  const i = cell(17, 12, g.width)
  assert.equal(preview(g, i, 0, g.party[0]), 'Keep a path open')
  assert.equal(act(g, { kind: 'build', i }, undefined, 1), 'Keep a path open')
  assert.equal(g.towers.length, 0)
})

test('raised barricades and towers seal every road into a tower breach', () => {
  const g = reach(7)
  const health = rules.wave.towerHealth
  const i = cell(17, 12, g.width)
  g.towers.push({ i, type: 0, level: 0, rangeBonus: 0, ready: 0, spent: 0, hp: health, max: health })
  assert.ok(routeFor(g, g.towers, sectorEnd(g), false)[sectorStart(g)] >= 0,
    'the north shortcut is open before its flag rises')
  const s = g.light.sites.find(s => s.name === 'A')
  s.progress = 60
  s.powered = true
  step(g)
  assert.equal(routeFor(g, g.towers, sectorEnd(g), false)[sectorStart(g)], -1,
    'the raised barricade closes the last road')
  assert.equal(g.light.breach, true)
  assert.ok(g.notices.some(n => n.kind === 'breach'), 'sealing the road posts a breach warning')
  assert.ok(g.next[sectorStart(g)] >= 0, 'raiders still get a breach route')
  const target = breachTarget(g)
  assert.ok(target, 'the breach route leads into a blocking tower')
  const wall = new Set(yardBarricades.find(b => b.flag === 'A').tiles.map(([a, b]) => cell(a, b, g.width)))
  assert.ok(target.path.every(i => !wall.has(i)), 'the breach route respects the raised barricade')
  const restored = reload(g)
  assert.equal(restored.light.breach, true)
  assert.ok(restored.next[sectorStart(restored)] >= 0, 'restoring a breach save rebuilds the route')
  assert.ok(restored.towers.some(t => t.i === target.tower.i))
})

test('raiders smash blocking towers hard and reopen the road', () => {
  const g = sealedYard()
  const { tower, from } = breachTarget(g)
  assert.ok(tower)
  const u = {
    id: ++g.serial, type: 'raider', i: from, to: from, p: 0,
    hp: 100000, max: 100000, attack: rules.wave.enemies.raider.attack,
  }
  g.units = [u]
  g.phase = 'play'
  g.wave = 0
  g.waveStart = g.tick
  g.spawned = waveSize(g)
  const before = tower.hp
  step(g)
  const hit = rules.wave.enemies.raider.attack * rules.wave.breachTowerMultiplier
  assert.equal(tower.hp, before - hit, 'a breach bite deals the full tower-damage multiplier')
  assert.ok(hit > rules.wave.enemies.raider.attack, 'breach bites are much stronger than normal bites')
  assert.equal(u.i, from)
  assert.equal(u.to, from, 'the raider stops beside the blocking tower instead of entering it')
  for (let n = 0; n < 60 && g.towers.includes(tower); n++) step(g)
  assert.equal(g.towers.includes(tower), false, 'the blocking tower is destroyed')
  assert.ok(g.notices.some(n => n.kind === 'structure' && n.team === 0 && n.structure === rules.towers[tower.type].name))
  assert.ok(routeFor(g, g.towers, sectorEnd(g), false)[sectorStart(g)] >= 0, 'the road reopens after the breach')
  assert.equal(g.light.breach, false)
})

test('Halyards flags no longer boost tower damage', () => {
  const damage = powered => {
    const g = reach(7)
    if (powered) for (const s of g.light.sites) {
      s.progress = 60
      s.powered = true
    }
    step(g)
    g.towers.push({ i: cell(10, 7, g.width), type: 0, level: 0, rangeBonus: 0, ready: 0, spent: 0 })
    const dummy = { ...station(cell(10, 8, g.width), g.width), id: ++g.serial, type: 'guard', hp: 100, max: 100, attack: 1 }
    g.units = [dummy]
    g.phase = 'play'
    g.wave = 0
    g.waveStart = g.tick
    g.spawned = waveSize(g)
    step(g)
    return 100 - dummy.hp
  }
  assert.equal(damage(true), damage(false))
})

test('restoring a Halyards save rebuilds the barricade route', () => {
  const g = reach(7)
  const s = g.light.sites.find(s => s.name === 'C')
  s.progress = 60
  s.powered = true
  step(g)
  const restored = reload(g)
  const raisers = new Set(yardBarricades.filter(b => b.flag === 'C'))
  const walls = new Set([...raisers].flatMap(b => b.tiles.map(([a, b]) => cell(a, b, restored.width))))
  const path = yardPath(restored)
  assert.equal(path.at(-1), sectorEnd(restored))
  assert.ok(path.every(i => !walls.has(i)))
})

test('Halyards and Ferry Bell record fallen Riflemen for the fall animation', () => {
  for (const depth of [7, 8]) {
    const g = reach(depth)
    command(g, 'deploy', { type: 'ranger' })
    for (const s of g.light.sites) s.progress = 60
    command(g, 'start')
    step(g)
    const s = g.light.sites[0]
    const [a, b] = siteApproach(g, walkRoute(g), s)
    stand(g, a + 1, b)
    g.party[0].z = surface(g, a + 1, b, 0.16)
    const red = { ...station(cell(a, b, g.width), g.width), task: 'bearer', goal: s.name, hp: 2, max: 42, type: 'guard', id: ++g.serial }
    g.units.push(red)
    const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: true }
    command(g, 'campInput', { input })
    step(g)
    assert.equal(g.units.includes(red), false)
    const death = g.light.deaths.find(d => d.team === 1 && d.time === g.light.time)
    assert.ok(death, 'depth ' + depth + ' records the red bearer death')
    assert.ok(Math.hypot(death.a - a, death.b - b) < 0.01)
    assert.ok(Number.isFinite(death.z) && Number.isFinite(death.yaw))
    assert.equal(death.zone, 'body')
    tick(g, deathMemory)
    assert.equal(g.light.deaths.some(d => d === death), false)
  }
})

test('red rifle fire records a fallen teal Rifleman for the fall animation', () => {
  const g = reach(7)
  command(g, 'deploy', { type: 'ranger' })
  for (const s of g.light.sites) s.progress = 60
  command(g, 'start')
  step(g)
  const s = g.light.sites[0]
  const [a, b] = siteApproach(g, walkRoute(g), s)
  stand(g, a + 1, b)
  g.party[0].z = surface(g, a + 1, b, 0.16)
  g.party[0].hp = 1
  const red = { ...station(cell(a, b, g.width), g.width), task: 'bearer', goal: s.name, hp: 1000, max: 1000, type: 'guard', id: ++g.serial }
  g.units.push(red)
  step(g)
  assert.equal(g.party[0].hp, 0)
  const death = g.light.deaths.find(d => d.team === 0 && d.time === g.light.time)
  assert.ok(death)
  assert.equal(death.player, g.party[0].player)
  assert.ok(Math.hypot(death.a - (a + 1), death.b - b) < 0.01)
})

test('mixed Rifleman saves restore without light death records', () => {
  const g = reach(7)
  command(g, 'deploy', { type: 'ranger' })
  command(g, 'start')
  step(g)
  const raw = JSON.parse(JSON.stringify(snapshotState(g).game))
  delete raw.light.deaths
  const restored = {}
  assert.equal(restoreState(restored, { game: raw, checkpoint: null }), true)
  assert.deepEqual(restored.light.deaths, [])
})

test('rune corners stop grounded Riflemen, sight and rifle fire while the centre stays clear', () => {
  for (const type of [1, 3]) {
    const g = reach(7)
    command(g, 'deploy', { type: 'ranger' })
    g.towers.push({ i: cell(12, 8, g.width), type, level: 2 })
    const f = g.party[0], b = 8.3125
    const input = { yaw: Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false }
    Object.assign(f, { a: 11, b, z: 0, vz: 0, grounded: true })
    for (let i = 0; i < 8; i++) {
      command(g, 'campInput', { input })
      step(g)
    }
    assert.ok(f.a > 11 && f.a < 11.5)
    assert.equal(f.z, surface(g, f.a, f.b, 0.16))
    assert.equal(visible(g, f, { a: 13, b }), false)
    assert.equal(visible(g, { a: 11, b: 8 }, { a: 13, b: 8 }), true)
    g.phase = 'play'
    const enemy = { task: 'bearer', a: 13, b, hp: 100, ready: Infinity }
    g.units = [enemy]
    for (const row of [b, 8]) {
      f.b = enemy.b = row
      f.cooldown = f.recoil = f.recoilYaw = f.spray = 0
      command(g, 'campInput', { input: { ...input, forward: 0, fire: true } })
      stepRifles(g)
      const shot = g.light.shots.at(-1)
      assert.equal(shot.hit, row === 8)
      assert.equal(enemy.hp, row === 8 ? 60 : 100)
      assert.equal(shot.to[0], row === 8 ? 13 - 0.16 : 12 - (type === 1 ? 15 : 14) / 32)
    }
  }
})
