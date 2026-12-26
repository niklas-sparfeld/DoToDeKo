import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, act, step, snapshotState, restoreState } from './public/game.js'
import {
  W, cell, x, y, buildableAt, treeAt, elevationAt, laneAt, sectorStart, sectorEnd,
} from './public/world.js'
import { rules, waves } from './public/config.js'
import {
  isRookArena, phaseFor, rookPhaseLabel, rookTuning,
  ROOK_CENTER, ROOK_FLAGS, ROOK_BRIEFING, ROOK_ROAD, ROOK_TREES, ROOK_CENTER_RESERVE, ROOK_ARENA,
} from './public/rook.js'
import { hasLineOfSight } from './public/attack-ray.js'
import { walkRoute } from './public/pathing.js'
import { availableCharacters } from './public/expedition.js'
import { checkpoints } from './public/state.js'
import { enemy } from './public/config.js'
import { body, limb } from './public/voxels.js'
import { rookHudState, drawRookFloor } from './public/rook-ui.js'
import { readFileSync } from 'node:fs'
import { reach } from './tests/journey.mjs'
import { initParty, assignRoles, playCompanions, partyAction } from './companions.mjs'

const play = (g, command, player = 1) => act(g, command, undefined, player)
const bossOf = g => g.units.find(u => u.arenaBoss)

function place(g, a, b, seat = 1) {
  const h = g.party.find(p => p.player === seat)
  const tile = cell(a, b, g.width)
  Object.assign(h, {
    i: tile, to: tile, a, b, destination: null, target: null, orders: [],
    moving: false, windup: null,
  })
  return h
}

function quiet(g) {
  const rook = g.rook
  rook.nextMinion = 1e9
  rook.nextPack = 1e9
  rook.nextSquad = 1e9
  rook.postReady = ROOK_FLAGS.map(() => 1e9)
  g.units = g.units.filter(u => u.arenaBoss)
  for (const f of g.light?.fillers ?? []) { f.hp = 0; f.respawn = 99999 }
  return g
}

function arena(roles = [], seed = 7, { quietArena = true } = {}) {
  const g = reach(10, seed)
  roles.forEach((type, index) => assert.equal(play(g, { kind: 'deploy', type }, index + 1), undefined))
  assert.equal(play(g, { kind: 'start' }), undefined)
  if (quietArena) quiet(g)
  return g
}

function forceAction(g, phase, stepIndex) {
  const rook = g.rook, boss = bossOf(g)
  const ratios = [1, 0.6, 0.2]
  boss.hp = Math.max(1, Math.round(boss.max * ratios[phase]))
  rook.phase = phase
  rook.patternPhase = phase
  rook.step = stepIndex
  rook.act = null
  rook.recovery = null
  rook.bolts = []
  rook.nextAt = g.tick
}

test('World 10 is a central Rook arena flanked by wooded rifle grounds and a bending road', () => {
  const g = reach(10, 7)
  assert.equal(isRookArena(g), true)
  assert.equal(g.light.location, 'rook')
  assert.equal(g.light.pins, undefined)
  assert.equal(g.rook != null, true)
  assert.equal(g.light.sites.length, 2)
  assert.deepEqual(g.light.sites.map(s => s.name), ['A', 'B'])
  assert.deepEqual(g.light.sites.map(s => [s.name, s.a, s.b]),
    ROOK_FLAGS.map(f => [f.name, f.a, f.b]))
  const spawnDistances = g.light.sites.map(site => [
    Math.hypot(site.a, site.b - 10),
    Math.hypot(site.a - 30, site.b - 10),
  ])
  for (const [index, site] of g.light.sites.entries()) {
    assert.ok(Math.hypot(site.a - ROOK_CENTER.a, site.b - ROOK_CENTER.b) <= 14,
      'flag within rifle range of centre')
    assert.ok((site.b - ROOK_CENTER.b) * (index ? 1 : -1) > 0,
      'flags flank the central arena on opposite sides')
    assert.ok(Math.abs(spawnDistances[index][0] - spawnDistances[index][1]) < 1e-9,
      'each flag is equally far from both team spawns')
    assert.equal(laneAt(g, cell(site.a, site.b, g.width)), false)
  }
  assert.ok(Math.abs(spawnDistances[0][0] - spawnDistances[1][0]) < 0.01,
    'both flags are similarly far from each spawn')
  // The boss is already standing in the middle during planning.
  const boss = bossOf(g)
  assert.ok(boss)
  assert.equal(boss.a, ROOK_CENTER.a)
  assert.equal(boss.b, ROOK_CENTER.b)
  assert.equal(phaseFor(boss.hp, boss.max), 0)
  assert.equal(g.phase, 'plan')
  assert.equal(g.towers.some(t => t.fixed), false)
  // Flat ground: the centre stays open for Rook while trees cover the flanks.
  let trees = 0, leftTrees = 0, rightTrees = 0
  for (let row = 0; row < 21; row++) for (let col = 0; col < 31; col++) {
    const tile = cell(col, row, g.width)
    assert.equal(elevationAt(g, tile), 0)
    if (!treeAt(g, tile)) continue
    trees++
    assert.equal(laneAt(g, tile), false, 'the road stays clear')
    assert.ok(Math.hypot(col - ROOK_CENTER.a, row - ROOK_CENTER.b) >= ROOK_CENTER_RESERVE,
      'central arena stays open')
    for (const site of g.light.sites)
      assert.ok(Math.hypot(col - site.a, row - site.b) > 2.4, 'flag capture ring stays clear')
    if (col < ROOK_CENTER.a) leftTrees++
    else if (col > ROOK_CENTER.a) rightTrees++
  }
  assert.equal(trees, ROOK_TREES.length)
  assert.ok(leftTrees >= 40 && rightTrees >= 40, 'both flanks are forested')
  for (const site of g.light.sites) {
    let cover = 0
    for (const id of ROOK_TREES) {
      const col = id % 31, row = Math.floor(id / 31)
      const d = Math.hypot(col - site.a, row - site.b)
      if (d >= 3 && d <= 5) cover++
    }
    assert.ok(cover >= 8, 'small forest around flag ' + site.name)
  }
  // Trees break open-field sightlines but leave each flag a lane to Rook and
  // walkable routes to the road, spawns and centre.
  assert.equal(hasLineOfSight(g, { a: 0, b: 10, z: 0.53 }, { a: 30, b: 10, z: 0.53 }), false,
    'spawns cannot snipe across the arena')
  assert.equal(hasLineOfSight(g, { a: 5, b: 12, z: 0.53 }, { a: 9, b: 12, z: 0.53 }), false,
    'trees behind the flag stop rifle fire')
  assert.equal(hasLineOfSight(g, { a: 3, b: 10, z: 0.53 }, { a: 9, b: 10, z: 0.53 }), false,
    'a flank tree stops rifle fire')
  for (const site of g.light.sites)
    assert.equal(hasLineOfSight(g, { a: site.a, b: site.b, z: 1.05 },
      { a: ROOK_CENTER.a, b: ROOK_CENTER.b, z: 0.31 }), true,
    'flag post keeps its firing lane to centre')
  const paths = walkRoute(g, cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width), g.towers, true)
  for (const [col, row] of [[0, 10], [30, 10], ...g.light.sites.map(s => [s.a, s.b])])
    assert.ok(paths[cell(col, row, g.width)] >= 0, `route to ${col},${row}`)
  // A single connected road from the entrance around the edge to the keep.
  const start = sectorStart(g), end = sectorEnd(g)
  let at = start, guard = 0
  while (at !== end && guard++ < 200) {
    assert.ok(at >= 0 && g.next[at] >= 0, 'road connects')
    assert.equal(laneAt(g, at), true)
    at = g.next[at]
  }
  assert.equal(at, end)
  let road = 0
  for (let row = 0; row < 21; row++) for (let col = 0; col < 31; col++)
    if (laneAt(g, row * g.width + col)) road++
  assert.ok(road >= 40, 'one long bending road')
  assert.equal(laneAt(g, cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width)), false,
    'road bends around the open fighting ground')
  // Construction reserves the arena centre and flag rings, leaving room to dodge.
  assert.equal(buildableAt(g, cell(ROOK_CENTER.a, ROOK_CENTER.b, g.width)), false)
  for (const site of g.light.sites)
    assert.equal(buildableAt(g, cell(site.a, site.b, g.width)), false)
  let buildable = 0
  for (let row = 0; row < 21; row++) for (let col = 0; col < 31; col++)
    if (buildableAt(g, row * g.width + col)) buildable++
  assert.ok(buildable > 200, 'plenty of room for a working choke')
  // Campaign entrance and ranger role remain, with the one-line briefing.
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2, 'ranger'])
  assert.equal(rules.progression[9].title, 'Rook')
  assert.equal(rules.progression[9].hint, ROOK_BRIEFING)
  assert.equal(ROOK_BRIEFING, 'Kill Rook. Hold the road. Take the flags for covering fire.')
  // One planning phase with no automatic countdown or waves.
  for (let n = 0; n < 300; n++) step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.countdown, 0)
})

test('Riflemen fight around the flank cover instead of trading shots across open ground', () => {
  const g = reach(10, 7)
  assert.equal(play(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(play(g, { kind: 'start' }), undefined)
  quiet(g)
  g.rook.nextAt = 1e9
  g.light.fillers = []
  const shots = new Map()
  let shotTicks = 0
  for (let n = 0; n < 500; n++) {
    step(g)
    if (g.light.shots.length) shotTicks++
    for (const shot of g.light.shots) shots.set(JSON.stringify(shot), shot)
  }
  assert.ok(shotTicks > 0, 'both Rifleman sides engage')
  assert.ok([...shots.values()].some(shot => shot.blocked), 'trees stop some rifle rounds')
  assert.ok([...shots.values()].some(shot => shot.hit), 'Riflemen still trade fire through the cover')
  assert.ok(g.light.sites.some(site => Math.abs(site.progress) === 60), 'flank flags are captured')
  assert.equal(g.phase, 'play')
})

test('Rook phase I alternates a locked cleave projectile and a ground slam with a stuck window', () => {
  // Locked cleave is sidestepped.
  let g = arena([0])
  const h = place(g, 15, 4)
  forceAction(g, 0, 0)
  step(g)
  const cleave = g.rook.act
  assert.equal(cleave.kind, 'cleave')
  assert.ok(cleave.releaseAt - cleave.startedAt >= 20, 'aim locks for at least a second')
  assert.equal(cleave.lines.length, 1)
  assert.ok(cleave.lines[0].db < -0.9, 'aimed at the fighter')
  place(g, 19, 4)
  const hp = h.hp
  for (let n = 0; n < 80 && (g.rook.act || g.rook.bolts.length); n++) step(g)
  assert.equal(h.hp, hp, 'sidestep avoids the projectile')
  assert.equal(g.rook.bolts.length, 0)

  // Staying in the line takes the hit.
  g = arena([0])
  const victim = place(g, 15, 4)
  forceAction(g, 0, 0)
  step(g)
  const before = victim.hp
  for (let n = 0; n < 70 && victim.hp === before; n++) step(g)
  assert.ok(victim.hp < before, 'cleave hits a stationary fighter')
  assert.ok(g.rook.recovery?.until > g.tick || g.rook.act || g.rook.nextAt > g.tick)

  // The slam circle fills before impact and leaves his weapon stuck.
  g = arena([2])
  const bram = place(g, 16.5, 9)
  forceAction(g, 0, 1)
  step(g)
  const slam = g.rook.act
  assert.equal(slam.kind, 'slam')
  assert.deepEqual(slam.point, { a: ROOK_CENTER.a, b: ROOK_CENTER.b })
  const maxHeroRange = Math.max(rules.loadouts.builder.range,
    ...rules.loadouts.heroes.map(h => h.range))
  assert.ok(slam.radius > maxHeroRange, 'slam reaches past every hero normal attack range')
  assert.ok(slam.releaseAt - slam.startedAt >= slam.radius / 0.15, 'slowest fighter can escape on foot')
  place(g, 15, 16)
  const bramHp = bram.hp
  while (g.rook.act && g.tick < slam.releaseAt + 5) step(g)
  assert.equal(bram.hp, bramHp, 'leaving the circle avoids the slam')
  assert.equal(g.rook.recovery.kind, 'stuck')
  const stuckUntil = g.rook.recovery.until
  assert.ok(stuckUntil - g.tick >= 40, 'weapon stays stuck for a punish window')

  // A stationary fighter is hit, and the next attack alternates back to cleave.
  g = arena([2])
  const bram2 = place(g, 16.5, 9)
  const bramBefore = bram2.hp
  forceAction(g, 0, 1)
  step(g)
  while (g.rook.act) step(g)
  assert.ok(bram2.hp < bramBefore, 'slam hits inside the circle')
  while (!g.rook.act && g.tick < g.rook.nextAt + 5) step(g)
  assert.equal(g.rook.act.kind, 'cleave')
})

test('a Warden standing at normal attack range still takes the ground slam', () => {
  const g = arena([1])
  const maxHeroRange = Math.max(...rules.loadouts.heroes.map(h => h.range))
  const vela = place(g, ROOK_CENTER.a + maxHeroRange, ROOK_CENTER.b)
  forceAction(g, 0, 1)
  step(g)
  const slam = g.rook.act
  assert.equal(slam.kind, 'slam')
  assert.ok(slam.radius > maxHeroRange)
  const before = vela.hp
  while (g.rook.act) step(g)
  assert.ok(vela.hp < before, 'standing at maximum attack range is not safe')
})

test('Rook paces around the arena centre between attacks and holds still while a pattern locks', () => {
  const g = arena([0])
  const boss = bossOf(g), tuning = rookTuning()
  const start = { a: boss.a, b: boss.b }
  for (let n = 0; n < 80 && !g.rook.act; n++) step(g)
  assert.equal(g.rook.act.kind, 'cleave')
  const locked = { a: boss.a, b: boss.b }
  assert.ok(Math.hypot(locked.a - start.a, locked.b - start.b) > 0.5,
    'Rook leaves the centre before his first attack')
  assert.ok(Math.hypot(locked.a - ROOK_CENTER.a, locked.b - ROOK_CENTER.b) <= tuning.walkRadius + 0.2,
    'Rook stays in the open centre while pacing')
  for (let n = 0; n < 20; n++) step(g)
  assert.ok(Math.hypot(boss.a - locked.a, boss.b - locked.b) < 1e-9,
    'Rook does not move while the cleave is locked')
  while (g.rook.act) step(g)
  const beforeWalk = { a: boss.a, b: boss.b }
  for (let n = 0; n < 20; n++) step(g)
  assert.ok(Math.hypot(boss.a - beforeWalk.a, boss.b - beforeWalk.b) > 0.5,
    'Rook walks during the recovery between attacks')
  assert.equal(boss.moving, true)
  assert.ok(boss.a >= ROOK_ARENA.minA && boss.a <= ROOK_ARENA.maxA &&
    boss.b >= ROOK_ARENA.minB && boss.b <= ROOK_ARENA.maxB, 'Rook stays inside the arena')
})

test('phase changes wait for the current attack and Rook never interrupts play, heals, recalls or respawns', () => {
  const g = arena([0])
  const boss = bossOf(g), h = place(g, 15, 4)
  const id = boss.id
  forceAction(g, 0, 0)
  step(g)
  const release = g.rook.act.releaseAt
  boss.hp = Math.round(boss.max * 0.6)
  const lowered = boss.hp
  step(g)
  assert.equal(g.rook.phase, 1, 'phase bar changes immediately')
  assert.equal(g.rook.act.kind, 'cleave')
  assert.equal(g.rook.act.releaseAt, release, 'current attack is not interrupted')
  for (let n = 0; n < 120 && g.rook.act; n++) step(g)
  assert.ok(boss.hp <= lowered)
  assert.equal(g.rook.phase, 1)
  assert.equal(boss.state, undefined, 'never recalls')
  for (let n = 0; n < 200; n++) {
    g.hp = 5
    step(g)
    assert.ok(bossOf(g)?.id === id)
    assert.ok(bossOf(g).hp <= lowered, 'never heals')
  }
  // The next attack changed to phase II's charge.
  assert.equal(g.rook.patternPhase, 1)
  assert.equal(g.rook.act?.kind === 'charge' || g.rook.recovery !== null || g.rook.nextAt >= g.tick, true)
  assert.equal(rookPhaseLabel(g.rook.phase), 'Phase II')
  // He can always be targeted and damaged in every phase.
  const dmgGame = arena([0])
  dmgGame.rook.nextAt = 1e9
  const dmgHero = place(dmgGame, ROOK_CENTER.a + 1.8, ROOK_CENTER.b)
  for (const ratio of [1, 0.5, 0.2]) {
    const target = bossOf(dmgGame)
    target.hp = Math.max(2, Math.round(target.max * ratio))
    dmgGame.rook.act = null
    dmgGame.rook.bolts = []
    dmgHero.target = null
    dmgHero.ready = 0
    dmgHero.windup = null
    const before = target.hp
    assert.equal(play(dmgGame, { kind: 'attack', id: target.id }), undefined)
    for (let n = 0; n < 30 && target.hp === before; n++) step(dmgGame)
    assert.ok(target.hp < before, 'damage always lands')
  }
})

test('phase II charges a locked path to a distant fighter and slams where he lands', () => {
  // Sidestepping the marked charge path keeps the hero safe.
  let g = arena([0])
  const boss = bossOf(g), h = place(g, 15, 4)
  forceAction(g, 1, 0)
  step(g)
  const charge = g.rook.act
  assert.equal(charge.kind, 'charge')
  assert.equal(g.rook.phase, 1)
  assert.ok(charge.releaseAt - charge.startedAt >= 20, 'path and landing lock for at least a second')
  assert.ok(charge.landingSlam)
  assert.ok(charge.landingSlam.radius >= 2)
  assert.ok(charge.landingSlam.at > charge.releaseAt)
  const lockedTo = { ...charge.to }
  assert.ok(charge.arriveAt - charge.startedAt >= charge.landingSlam.radius / 0.15,
    'landing circle warns even the slowest fighter long enough to escape')
  place(g, 22, 4)
  const hp = h.hp
  for (let n = 0; n < 90 && g.rook.act; n++) step(g)
  assert.equal(h.hp, hp, 'moving sideways avoids the charge and landing slam')
  assert.ok(Math.hypot(boss.a - lockedTo.a, boss.b - lockedTo.b) < 0.01, 'landing point stays locked')
  // The next attack is a cleave before the next charge.
  while (!g.rook.act && g.tick < g.rook.nextAt + 5) step(g)
  assert.equal(g.rook.act.kind, 'cleave')
  while (g.rook.act) step(g)
  while (!g.rook.act) step(g)
  assert.equal(g.rook.act.kind, 'charge')

  // Standing still takes the charge and the landing slam.
  g = arena([2])
  const bram = place(g, 15, 4)
  const before = bram.hp
  forceAction(g, 1, 0)
  step(g)
  while (g.rook.act) step(g)
  assert.ok(bram.hp < before)
})

test('phase III fans three cleaves, charges, then double-slams the same spot and takes a long breath', () => {
  // The fan has gaps a fighter can slip through after the lock.
  const g = arena([0])
  const boss = bossOf(g), h = place(g, 15, 4)
  forceAction(g, 2, 0)
  step(g)
  const fan = g.rook.act
  assert.equal(fan.kind, 'fan')
  assert.equal(g.rook.phase, 2)
  assert.equal(fan.lines.length, 3)
  assert.ok(fan.releaseAt - fan.startedAt >= 20)
  const angles = fan.lines.map(line => Math.atan2(line.db, line.da))
  assert.equal(new Set(angles.map(a => a.toFixed(3))).size, 3)
  const gapAngle = angles[1] + (angles[2] - angles[1]) / 2
  place(g, ROOK_CENTER.a + Math.cos(gapAngle) * 3.2, ROOK_CENTER.b + Math.sin(gapAngle) * 3.2)
  const hp = h.hp
  for (let n = 0; n < 80 && h.hp === hp; n++) step(g)
  assert.equal(h.hp, hp, 'slip through the gap')
  // Standing on a fan line is hit.
  const hitG = arena([2])
  const bram = place(hitG, 15, 4)
  const bramHp = bram.hp
  forceAction(hitG, 2, 0)
  step(hitG)
  for (let n = 0; n < 90 && bram.hp === bramHp; n++) step(hitG)
  assert.ok(bram.hp < bramHp)
  // After the fan, phase III charges and then double-slams.
  const g2 = arena([0])
  place(g2, 15, 4)
  forceAction(g2, 2, 0)
  step(g2)
  while (g2.rook.act) step(g2)
  while (!g2.rook.act) step(g2)
  assert.equal(g2.rook.act.kind, 'charge')
  assert.equal(g2.rook.act.doubleSlam, true)
  while (g2.rook.act) step(g2)
  while (!g2.rook.act) step(g2)
  assert.equal(g2.rook.act.kind, 'doubleSlam')
  const ds = g2.rook.act
  assert.equal(ds.pulses.length, 2)
  assert.ok(ds.pulses[1] - ds.pulses[0] >= 20, 'both pulses are telegraphed up front')
  assert.ok(ds.releaseAt - ds.startedAt >= 20)
  assert.equal(ds.point.a, bossOf(g2).a)
  assert.equal(ds.point.b, bossOf(g2).b)

  // Both pulses hit the same circle and then he takes a long breath.
  const g3 = arena([2])
  const target = place(g3, ROOK_CENTER.a + 1.5, ROOK_CENTER.b)
  forceAction(g3, 2, 2)
  step(g3)
  const slam = g3.rook.act
  assert.equal(slam.kind, 'doubleSlam')
  const firstPoint = { ...slam.point }
  const health0 = target.hp
  while (g3.rook.act && g3.tick < slam.pulses[0] + 3) step(g3)
  const health1 = target.hp
  assert.ok(health1 < health0, 'first pulse lands')
  while (g3.rook.act) step(g3)
  assert.ok(target.hp < health1, 'second pulse lands in the same spot')
  assert.deepEqual(slam.point, firstPoint)
  assert.equal(g3.rook.recovery.kind, 'breath')
  const breath = g3.rook.recovery.until - g3.tick
  const tuning = rookTuning()
  assert.ok(breath >= tuning.doubleRecoverTicks - 1 && breath <= tuning.doubleRecoverTicks)
  assert.ok(tuning.doubleRecoverTicks > tuning.slamStuckTicks,
    'the long breath after the second slam is longer than the stuck window')
})

test('ignoring towers loses, leaks cost hearts and the retry restores arena setup', () => {
  const g = arena([0], 7, { quietArena: false })
  let leaks = 0, hp = g.hp
  for (let n = 0; n < 1200 && g.phase === 'play'; n++) {
    step(g)
    if (g.hp < hp) { leaks += hp - g.hp; hp = g.hp }
  }
  assert.equal(g.phase, 'lost')
  assert.equal(g.hp, 0)
  assert.ok(leaks >= rules.wave.hearts)
  assert.equal(g.light.location, 'rook')
  // Retry returns to the arena setup, not a wave or cleanup fight.
  const boss = bossOf(g)
  boss.hp = 10
  g.gold = 0
  g.light.sites[0].progress = -60
  assert.equal(play(g, { kind: 'reset' }), undefined)
  assert.equal(g.phase, 'plan')
  assert.equal(g.depth, 10)
  assert.equal(g.hp, rules.wave.hearts)
  assert.equal(g.gold, rules.wave.act1Gold[9])
  assert.equal(g.light.location, 'rook')
  assert.equal(g.light.pins, undefined)
  assert.ok(g.light.sites.every(site => site.progress === 0 && !site.powered))
  const fresh = bossOf(g)
  assert.ok(fresh && fresh.hp === fresh.max)
  assert.equal(fresh.a, ROOK_CENTER.a)
  assert.equal(fresh.b, ROOK_CENTER.b)
  assert.equal(g.rook.defeated, false)
  assert.equal(g.rook.act, null)
  assert.equal(g.rook.bolts.length, 0)
})

test('the road sends a steady stream with a denser pack every 12 seconds; builders build and upgrade in combat', () => {
  const g = arena([-1], 7, { quietArena: false })
  const base = g.tick
  const born = new Map()
  const seen = new Set(g.units.map(u => u.id))
  for (let n = 0; n < 260; n++) {
    step(g)
    for (const u of g.units) if (!seen.has(u.id)) {
      seen.add(u.id)
      born.set(u.id, g.tick)
    }
  }
  const times = [...born.values()]
  assert.ok(times.some(t => t > base && t < base + rules.wave.rook.packInterval),
    'steady arrivals between packs')
  const packTick = base + rules.wave.rook.packInterval
  const pack = times.filter(t => Math.abs(t - packTick) <= 1)
  assert.ok(pack.length >= rules.wave.rook.packSize,
    'a denser pack arrives at 12 seconds')

  // Build during planning, then upgrade during combat.
  const plan = reach(10, 7)
  assert.equal(play(plan, { kind: 'deploy', type: -1 }), undefined)
  const builder = plan.party[0]
  let buildTile = null, side = null
  for (let row = 2; row < 18 && buildTile == null; row++) for (let col = 2; col < 29; col++) {
    const tile = row * plan.width + col
    if (!buildableAt(plan, tile)) continue
    const beside = [tile - plan.width, tile + plan.width].find(t =>
      !treeAt(plan, t) && buildableAt(plan, t))
    if (beside != null) { buildTile = tile; side = beside; break }
  }
  assert.ok(buildTile != null && side != null)
  Object.assign(builder, {
    i: side, to: side, a: x(side, plan.width), b: y(side, plan.width), destination: null, orders: [],
  })
  assert.equal(play(plan, { kind: 'build', i: buildTile, type: 0 }), undefined)
  for (let n = 0; n < rules.wave.buildTicks + 2; n++) step(plan)
  const tower = plan.towers.find(t => t.i === buildTile)
  assert.ok(tower && tower.level === 0 && !tower.building)
  assert.equal(play(plan, { kind: 'start' }), undefined)
  const gold = plan.gold
  assert.equal(play(plan, { kind: 'upgrade', i: buildTile }), undefined)
  assert.equal(tower.level, 1)
  assert.equal(plan.gold, gold - rules.towers[0].levels[1].cost)

  // Towers shoot the stream and never Rook.
  const g2 = arena([-1])
  g2.rook.nextMinion = g2.tick + 1
  g2.rook.nextPack = 1e9
  g2.towers.push({ id: 1, i: cell(25, 15, g2.width), type: 2, level: 2, hp: 100, max: 100, spent: 30, owner: 1, ready: 0 })
  g2.units.push({ id: ++g2.serial, type: 'runner', i: cell(25, 15, g2.width), to: cell(26, 15, g2.width), p: 0, hp: 50, max: 50, attack: 5 })
  const bossHp = bossOf(g2).hp
  for (let n = 0; n < 60; n++) step(g2)
  assert.equal(bossOf(g2).hp, bossHp, 'towers leave Rook to the Wardens')
  // A tower within range of Rook still does not fire at him.
  const g3 = arena([-1])
  g3.towers.push({ id: 1, i: cell(20, 9, g3.width), type: 2, level: 2, hp: 100, max: 100, spent: 30, owner: 1, ready: 0 })
  const bossHp3 = bossOf(g3).hp
  for (let n = 0; n < 40; n++) step(g3)
  assert.equal(bossOf(g3).hp, bossHp3)
})

test('flag posts stay silent neutral, fire for their owner, cover Rook and hurt the party when red', () => {
  // Neutral posts are silent.
  const quietArena = arena([0])
  quietArena.rook.nextAt = 1e9
  const quietBoss = bossOf(quietArena)
  const quietStart = quietBoss.hp
  place(quietArena, ROOK_CENTER.a + 6, ROOK_CENTER.b)
  const hero = quietArena.party[0], heroHp = hero.hp
  for (let n = 0; n < 100; n++) step(quietArena)
  assert.equal(quietBoss.hp, quietStart)
  assert.equal(hero.hp, heroHp)

  // A Ranger takes a flag during play (not planning) and its post fires at Rook.
  const g = reach(10, 7)
  assert.equal(play(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(play(g, { kind: 'start' }), undefined)
  quiet(g)
  g.rook.nextAt = 1e9
  g.rook.postReady = [g.tick, g.tick]
  const ranger = g.party[0]
  const site = g.light.sites[0]
  place(g, site.a, site.b)
  const beforeCapture = site.progress
  for (let n = 0; n < 60; n++) step(g)
  assert.equal(site.progress, 60)
  assert.equal(site.powered, true)
  assert.ok(site.progress > beforeCapture)
  const boss = bossOf(g), bossBefore = boss.hp
  for (let n = 0; n < 100; n++) step(g)
  assert.ok(boss.hp < bossBefore, 'a teal flag post fires at Rook')
  assert.equal(bossOf(g).max, boss.max)

  // One flag versus two flags: taking the second makes a noticeable difference.
  const one = arena()
  const two = arena()
  for (const [game, count] of [[one, 1], [two, 2]]) {
    game.rook.nextAt = 1e9
    game.rook.postReady = [game.tick, game.tick]
    for (let i = 0; i < count; i++) Object.assign(game.light.sites[i], { progress: 60, powered: true })
  }
  const oneBoss = bossOf(one), twoBoss = bossOf(two)
  const oneHp = oneBoss.hp, twoHp = twoBoss.hp
  for (let n = 0; n < 400; n++) { step(one); step(two) }
  const oneLoss = oneHp - bossOf(one).hp
  const twoLoss = twoHp - bossOf(two).hp
  assert.ok(oneLoss > 0)
  assert.ok(twoLoss > oneLoss * 1.5, 'second flag adds substantial covering fire')

  // Red flags fire at the party; losing both hurts but the fight continues.
  const red = arena([2])
  const bram = place(red, 15, 9)
  red.rook.nextAt = 1e9
  red.rook.postReady = [red.tick, red.tick]
  for (const s of red.light.sites) Object.assign(s, { progress: -60, powered: false })
  const bramHp = bram.hp
  for (let n = 0; n < 120; n++) step(red)
  assert.ok(bram.hp < bramHp, 'red posts fire at Wardens')
  assert.equal(red.phase, 'play', 'losing both flags never ends the fight')
  assert.equal(red.rook.bothLost, true)
  assert.ok(red.notices.some(n => /Both flags lost/.test(n.text ?? '')))
})

test('small enemy Rifleman squads retake alternating flags', () => {
  const g = arena([], 7, { quietArena: true })
  g.rook.nextSquad = g.tick + 5
  g.rook.nextAt = 1e9
  const seen = new Map()
  for (let n = 0; n < 1400; n++) {
    step(g)
    for (const u of g.units) if (u.task === 'bearer' && !seen.has(u.id)) seen.set(u.id, u.goal)
  }
  const goals = [...seen.values()]
  assert.ok(goals.length >= 4)
  assert.deepEqual(goals.slice(0, 4), ['A', 'A', 'B', 'B'], 'squads alternate between the two flags')
  assert.equal(new Set(goals.slice(0, 2)).size, 1)
  assert.ok(new Set(seen.keys()).size <= 12)
  assert.ok(g.light.sites.every(s => s.progress === -60), 'both flags can fall to red squads')
  assert.equal(g.phase, 'play', 'the fight continues after both flags fall')
})

test('Rook falling ends immediately: attacks stop, enemies rout and the existing unlocks open', () => {
  const g = reach(10, 7)
  assert.equal(play(g, { kind: 'deploy', type: 0 }), undefined)
  assert.equal(play(g, { kind: 'start' }), undefined)
  quiet(g)
  g.gold = 80
  const hero = g.party[0], boss = bossOf(g)
  place(g, ROOK_CENTER.a + 1.7, ROOK_CENTER.b)
  // Leave a squad and a pending projectile alive to verify immediate cleanup.
  g.units.push({ id: ++g.serial, type: 'guard', task: 'bearer', team: 1, goal: 'A', i: cell(10, 10, g.width), to: cell(10, 10, g.width), a: 10, b: 10, hp: 50, max: 50, attack: 10, yaw: 0, pitch: 0, slot: 1 })
  boss.hp = 1
  assert.equal(play(g, { kind: 'attack', id: boss.id }), undefined)
  for (let n = 0; n < 40 && !g.gates; n++) step(g)
  assert.ok(g.gates)
  assert.equal(g.cleared, true)
  assert.equal(g.phase, 'plan')
  assert.equal(g.countdown, 0)
  assert.equal(g.units.length, 0, 'remaining enemies rout')
  assert.equal(g.shots.length, 0)
  assert.equal(g.rook.defeated, true)
  assert.equal(g.rook.act, null)
  assert.equal(g.rook.bolts.length, 0)
  assert.equal(g.gold, 0)
  assert.ok(g.gates.west && g.gates.east)
  const saved = snapshotState(g).checkpoint
  assert.ok(saved?.gates)
  assert.equal(saved.gold, 0)
  assert.equal(checkpoints.get(g).gates.west != null, true)
  // Existing return and refuge road unlocks still work.
  assert.equal(play(g, { kind: 'returnCamp' }, 1), undefined)
  assert.equal(g.depth, 5)
  for (const type of ['west', 'east']) assert.equal(play(g, { kind: 'scout', type }, 1), undefined)
  assert.equal(play(g, { kind: 'departGate', type: 'west' }, 1), undefined)
  assert.equal(g.depth, 5)
  assert.equal(g.outing, 'west')
})

test('saved Rook arenas migrate retired flag sites to the current glades', () => {
  const g = reach(10, 7)
  assert.equal(play(g, { kind: 'deploy', type: 'ranger' }), undefined)
  assert.equal(play(g, { kind: 'start' }), undefined)
  quiet(g)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const oldSites = progress => [
    { name: 'A', a: 6, b: 12, progress, powered: false },
    { name: 'B', a: 24, b: 12, progress: -progress, powered: progress === -60 },
  ]
  saved.game.light.sites = oldSites(25)
  saved.checkpoint.light.sites = oldSites(0)
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.deepEqual(restored.light.sites.map(s => [s.name, s.a, s.b, s.progress]), [
    ['A', 15, 4, 25], ['B', 15, 16, -25],
  ])
  // Retrying from an older checkpoint also re-seats its stored flag sites.
  restored.phase = 'lost'
  restored.hp = 0
  assert.equal(play(restored, { kind: 'reset' }), undefined)
  assert.deepEqual(restored.light.sites.map(s => [s.name, s.a, s.b]),
    ROOK_FLAGS.map(f => [f.name, f.a, f.b]))
  assert.equal(restored.phase, 'plan')
})

test('old World 10 saves reset to the start of the Rook arena and keep earlier lands', () => {
  const points = [[0, 10], [6, 10], [6, 14], [19, 14], [19, 10], [30, 10]]
  const oldLane = []
  let [a, b] = points[0]
  for (const [x0, y0] of points) {
    while (a !== x0 || b !== y0) {
      oldLane.push(b * W + a)
      a += Math.sign(x0 - a)
      b += Math.sign(y0 - b)
    }
  }
  oldLane.push(b * W + a)
  function legacyWorld10(g) {
    const garrison = {
      i: cell(g.mode === 'journey' ? 40 : 4, 12, g.width),
      type: 0, level: 1, spent: 20, owner: 1, hp: 100, max: 100, ready: 0,
    }
    g.towers = [
      garrison,
      { i: cell(24, 12, g.width), type: 1, level: 1, spent: 0, owner: 1, fixed: true },
      { i: cell(22, 15, g.width), type: 0, level: 0, spent: 10, owner: 1 },
    ]
    delete g.rook
    g.units = [{ id: 900, type: 'guard', task: 'pin', i: cell(23, 6, g.width), to: cell(23, 6, g.width), p: 0, hp: 1, max: 3 }]
    g.light = {
      sites: [23, 15, 7].map((col, i) => ({ name: 'ABC'[i], a: col, b: 5, progress: 0, powered: false }))
        .concat({ name: 'Winch', a: 19, b: 8 }),
      location: 'blind', deaths: [], pinStart: waves(g).length - 3, pins: [1, 3, 0],
      clamp: 10, repeat: true,
    }
    g.savedLanes = { ...g.savedLanes, 10: oldLane }
    g.phase = 'play'
    g.wave = 6
    g.gold = 7
    g.hp = 1
    if (g.mode === 'journey') {
      g.cleared = true
      g.gates = { west: { scouted: true }, east: {} }
    } else {
      g.cleared = false
      delete g.gates
    }
    return { garrison, g }
  }

  const journey = reach(10, 7)
  assert.equal(play(journey, { kind: 'deploy', type: -1 }), undefined)
  const saved = JSON.parse(JSON.stringify(snapshotState(journey)))
  const { garrison } = legacyWorld10(saved.game)
  legacyWorld10(saved.checkpoint)
  const restored = {}
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.light.location, 'rook')
  assert.equal(restored.light.pins, undefined)
  assert.equal(restored.light.pinStart, undefined)
  assert.deepEqual(restored.light.sites.map(s => [s.name, s.a, s.b, s.progress, s.powered]), [
    ['A', 15, 4, 0, false], ['B', 15, 16, 0, false],
  ])
  assert.equal(restored.phase, 'plan')
  assert.equal(restored.wave, 0)
  assert.equal(restored.spawned, 0)
  assert.equal(restored.countdown, 0)
  assert.equal(restored.cleared, false)
  assert.equal(restored.gates, undefined)
  assert.equal(restored.hp, 3)
  assert.equal(restored.gold, rules.wave.act1Gold[9])
  assert.deepEqual(restored.savedLanes[10], [...ROOK_ROAD])
  assert.equal(restored.units.length, 1)
  const freshBoss = bossOf(restored)
  assert.ok(freshBoss && freshBoss.arenaBoss && freshBoss.hp === freshBoss.max)
  assert.equal(freshBoss.a, ROOK_CENTER.a)
  assert.equal(freshBoss.b, ROOK_CENTER.b)
  assert.equal(restored.rook.phase, 0)
  assert.equal(restored.rook.defeated, false)
  assert.equal(restored.rook.act, null)
  assert.deepEqual(restored.towers.map(t => t.i), [garrison.i], 'earlier garrisons remain, old arena towers and devices go')
  assert.equal(restored.party.length, 1)
  assert.equal(restored.party[0].type, -1)
  assert.equal(restored.party[0].active, true)
  assert.equal(restored.party[0].respawn, 0)
  assert.equal(restored.party[0].hp, rules.loadouts.builder.hp)
  assert.ok(Math.abs((restored.party[0].i % restored.width) - (sectorEnd(restored) % restored.width)) <= 3)
  const checkpoint = checkpoints.get(restored)
  assert.equal(checkpoint.light.location, 'rook')
  assert.equal(checkpoint.light.pins, undefined)
  assert.equal(checkpoint.rook.defeated, false)
  assert.equal(checkpoint.wave, 0)
  assert.deepEqual(checkpoint.savedLanes[10], [...ROOK_ROAD])
  assert.equal(play(restored, { kind: 'start' }), undefined)
  assert.equal(restored.phase, 'play')

  const endless = fresh('endless', 1, 7, 'normal', undefined, 'blind-end')
  const endlessSave = JSON.parse(JSON.stringify(snapshotState(endless)))
  legacyWorld10(endlessSave.game)
  const endlessRestored = {}
  assert.equal(restoreState(endlessRestored, endlessSave), true)
  assert.equal(endlessRestored.light.location, 'rook')
  assert.equal(endlessRestored.phase, 'plan')
  assert.equal(endlessRestored.wave, 0)
  assert.equal(endlessRestored.towers.length, 0)
  assert.deepEqual(endlessRestored.light.sites.map(s => s.name), ['A', 'B'])
  assert.equal(endlessRestored.rook.defeated, false)
  assert.equal(bossOf(endlessRestored).hp, bossOf(endlessRestored).max)
})

test('an arena fight saves and restores mid-action, and AI companions cover builder, Warden and Rifleman', () => {
  const g = arena([0, 'ranger'], 7, { quietArena: false })
  for (let n = 0; n < 80; n++) step(g)
  assert.equal(g.rook.act?.kind, 'slam')
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = { ...{} }
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.light.location, 'rook')
  assert.equal(restored.rook.phase, g.rook.phase)
  assert.equal(restored.rook.act.kind, g.rook.act.kind)
  assert.equal(bossOf(restored).hp, bossOf(g).hp)
  assert.deepEqual(restored.light.sites.map(s => s.progress), g.light.sites.map(s => s.progress))
  assert.equal(restored.units.filter(u => u.task === 'bearer').length,
    g.units.filter(u => u.task === 'bearer').length)

  for (const humanType of [-1, 0, 'ranger']) {
    const runGame = reach(10, 7)
    assert.equal(play(runGame, { kind: 'deploy', type: humanType }, 1), undefined)
    const run = { game: runGame, serial: 1, sessions: new Set([{ seat: 1 }]), names: new Map(), skins: new Map() }
    initParty(run)
    for (let n = 0; n < 2; n++) partyAction(run, 1, { kind: 'addBot' })
    assignRoles(run)
    const types = runGame.party.map(p => p.type)
    assert.equal(types.includes('ranger'), true, 'a Rifleman companion is assigned')
    assert.equal(types.some(type => type === -1 || type === -2), true, 'a Builder companion is assigned')
    assert.equal(types.some(type => Number.isInteger(type) && type >= 0), true, 'a Warden companion is assigned')
    // Companions act through normal commands during the fight.
    for (let n = 0; n < 120; n++) { playCompanions(run); step(runGame) }
  }
})


test('Rook has the tall jagged black fighter model, health bar wiring and readable floor marks', () => {
  const boxes = []
  const block = (...args) => boxes.push(args)
  body(block, '#222', 'rook', false)
  limb(block, '#222', 'rook', 1, true, false)
  limb(block, '#222', 'rook', -1, true, false)
  limb(block, '#222', 'rook', 1, false, false)
  limb(block, '#222', 'rook', -1, false, false)
  assert.ok(boxes.length > 30)
  const colors = new Set(boxes.map(args => args[6]))
  assert.ok(colors.has('#12141a'), 'jagged black armour')
  assert.ok(colors.has('#ff2a39'), 'narrow red visor')
  assert.ok(boxes.some(args => (args[3] ?? 0) >= 10 || (args[5] ?? 0) >= 20), 'oversized weapon')
  const g = reach(10, 7)
  const boss = bossOf(g)
  assert.ok(enemy(boss).size >= 6, 'roughly three times the Sunken Road fighter height')
  assert.equal(boss.arenaBoss, true)

  let state = rookHudState(g)
  assert.equal(state.phase, 0)
  assert.equal(state.phaseLabel, 'Phase I')
  assert.equal(state.ratio, 1)
  g.rook.phase = 1
  boss.hp = Math.round(boss.max * 0.5)
  state = rookHudState(g)
  assert.equal(state.phaseLabel, 'Phase II')
  assert.ok(Math.abs(state.ratio - 0.5) < 0.01)
  g.rook.phase = 2
  assert.equal(rookHudState(g).phaseLabel, 'Phase III')
  g.gates = { west: {}, east: {} }
  assert.equal(rookHudState(g), null)
  delete g.gates
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  assert.match(html, /id="rookBar"/)
  assert.match(html, /id="rookDivider1"/)
  assert.match(html, /id="rookDivider2"/)
  assert.match(html, /href="\/styles\/rook\.css"/)
  const css = readFileSync(new URL('./public/styles/rook.css', import.meta.url), 'utf8')
  assert.match(css, /rook-divider-break/)

  // The overhead floor overlay draws every attack without depending on the world.
  const c = new Proxy({}, {
    get: (target, key) => key in target ? target[key] : () => {},
    set: (target, key, value) => { target[key] = value; return true },
  })
  const view = { project: (a, b, h = 0) => [a * 12 + h * 4, b * 12 - h * 5], w: 800, h: 600 }
  const point = (a, b, h = 0) => view.project(a, b, h)
  const marks = reach(10, 7)
  marks.phase = 'play'
  marks.rook.act = { kind: 'fan', startedAt: 0, releaseAt: 20,
    lines: [{ from: { a: 15, b: 9 }, da: 1, db: 0, range: 12, width: 0.45 },
      { from: { a: 15, b: 9 }, da: 0.7, db: 0.7, range: 12, width: 0.45 }] }
  drawRookFloor(c, marks, view, 2, point)
  marks.rook.act = { kind: 'slam', startedAt: 0, releaseAt: 24, pulses: [24],
    point: { a: 15, b: 9 }, radius: 2.5 }
  drawRookFloor(c, marks, view, 2, point)
  marks.rook.act = { kind: 'doubleSlam', startedAt: 0, releaseAt: 24, lockTicks: 24,
    pulses: [24, 50], point: { a: 15, b: 9 }, radius: 2.5 }
  drawRookFloor(c, marks, view, 2, point)
  marks.rook.act = { kind: 'charge', startedAt: 0, releaseAt: 24, lockTicks: 24,
    from: { a: 15, b: 9 }, to: { a: 15, b: 4 }, da: 0, db: -1, distance: 5, pathWidth: 0.85,
    landingSlam: { at: 35, radius: 2.5 } }
  drawRookFloor(c, marks, view, 2, point)
  marks.rook.act = { kind: 'cleave', startedAt: 0, releaseAt: 20, lockTicks: 20,
    lines: [{ from: { a: 15, b: 9 }, da: 1, db: 0, range: 12, width: 0.45 }] }
  marks.rook.bolts = [{ a: 15, b: 9, da: 1, db: 0, travelled: 4, range: 12, speed: 0.9, width: 0.45, hitIds: [] }]
  drawRookFloor(c, marks, view, 2, point)
})
