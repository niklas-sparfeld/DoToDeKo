import test from 'node:test'
import assert from 'node:assert/strict'
import { createMotion, entityKey, interpolateSnapshots, snapshotsChanged } from './public/motion.js'
import { position, W } from './public/world.js'

function base(overrides = {}) {
  const party = overrides.party ?? [{
    player: 1, type: 'ranger', active: true, hp: 100, respawn: 0,
    a: 10, b: 10, z: 1, yaw: 0, pitch: 0, team: 0,
  }]
  const g = {
    tick: 1, width: W, mode: 'camp', area: 'camp', run: { id: 'run-1' },
    party, units: [], allies: [], ...overrides,
  }
  g.hero = g.hero ?? party[0] ?? { active: false, respawn: 0, type: 0 }
  return g
}

test('interpolateSnapshots blends character coordinates, heights and wrapped angles without mutating state', () => {
  const from = base()
  from.party[0].yaw = 3.1
  const to = base({
    tick: 2,
    party: [{ ...from.party[0], a: 11, b: 10, z: 1.4, yaw: -3.1, pitch: 0.2 }],
  })
  to.hero = to.party[0]
  const mid = interpolateSnapshots(from, to, 0.5)
  const actor = mid.party[0]
  assert.equal(actor.a, 10.5)
  assert.equal(actor.b, 10)
  assert.equal(actor.z, 1.2)
  assert.ok(Math.abs(actor.yaw - Math.PI) < 1e-9, 'wrapped yaw turns across +/- pi')
  assert.equal(actor.pitch, 0.1)
  assert.equal(mid.tick, 1.5)
  assert.equal(mid.hero, actor, 'the render hero points at the interpolated party clone')
  assert.notEqual(mid.hero, to.hero)
  assert.equal(to.party[0].a, 11, 'source snapshots stay untouched')
  assert.equal(from.party[0].a, 10)
})

test('route units and nested rifle stores interpolate by stable identity', () => {
  const i = 5 * W + 10
  const from = base({
    party: [],
    units: [{ id: 7, type: 'raider', i, to: i + 1, p: 0, hp: 50, max: 50 }],
    camp: {
      time: 10,
      bots: [{ team: 1, slot: 2, type: 'ranger', hp: 100, respawn: 0, a: 30, b: 10, z: 1, yaw: 0 }],
    },
  })
  const to = base({
    tick: 2,
    party: [],
    units: [{ id: 7, type: 'raider', i, to: i + 1, p: 1, hp: 50, max: 50 }],
    camp: {
      time: 11,
      bots: [{ team: 1, slot: 2, type: 'ranger', hp: 100, respawn: 0, a: 31, b: 10, z: 1.4, yaw: 0.6 }],
    },
  })
  const mid = interpolateSnapshots(from, to, 0.5)
  const [fa, fb] = position(from.units[0])
  const [ta, tb] = position(to.units[0])
  const unit = mid.units[0]
  assert.ok(Math.abs(unit.a - (fa + ta) / 2) < 1e-9)
  assert.ok(Math.abs(unit.b - (fb + tb) / 2) < 1e-9)
  const bot = mid.camp.bots[0]
  assert.equal(bot.a, 30.5)
  assert.equal(bot.z, 1.2)
  assert.equal(bot.yaw, 0.3)
  assert.equal(mid.camp.time, 10.5)
  assert.equal(entityKey(to.camp.bots[0]), 's1:2')
})

test('teleports, respawns and new or removed entities snap cleanly', () => {
  const from = base({
    units: [
      { id: 1, type: 'raider', i: 5 * W + 10, to: 5 * W + 10, p: 0, hp: 50, max: 50 },
      { id: 2, type: 'raider', i: 5 * W + 12, to: 5 * W + 12, p: 0, hp: 50, max: 50 },
    ],
  })
  const to = base({
    tick: 2,
    units: [
      { id: 1, type: 'raider', i: 15 * W + 10, to: 15 * W + 10, p: 0, hp: 50, max: 50 },
      { id: 2, type: 'raider', i: 5 * W + 12, to: 5 * W + 12, p: 0, hp: 0, max: 50, respawn: 4 },
      { id: 3, type: 'raider', i: 5 * W + 14, to: 5 * W + 14, p: 0, hp: 50, max: 50 },
    ],
  })
  const mid = interpolateSnapshots(from, to, 0.5)
  assert.equal(mid.units.length, 3)
  assert.deepEqual([mid.units[0].a, mid.units[0].b], [10, 15], 'far teleports do not slide across the map')
  assert.deepEqual([mid.units[1].a, mid.units[1].b], [12, 5], 'dead or respawning units snap')
  assert.deepEqual([mid.units[2].a, mid.units[2].b], [14, 5], 'new units appear at their current position')
})

test('motion buffers snapshots with a fixed playout delay and samples between them smoothly', () => {
  const motion = createMotion({ delay: 100 })
  const a = base({ tick: 1, party: [{ ...base().party[0], a: 10 }] })
  const b = base({ tick: 2, party: [{ ...base().party[0], a: 11 }] })
  const c = base({ tick: 3, party: [{ ...base().party[0], a: 12 }] })
  a.hero = a.party[0]; b.hero = b.party[0]; c.hero = c.party[0]
  motion.push(a, 1000)
  motion.push(b, 1050)
  motion.push(c, 1100)
  assert.equal(motion.sample(1100).party[0].a, 10, 'the first buffered frame is held')
  const half = motion.frame(1125)
  assert.equal(half.active, true)
  assert.equal(half.game.party[0].a, 10.5)
  assert.equal(half.game.tick, 1.5)
  assert.equal(motion.sample(1150).party[0].a, 11)
  assert.equal(motion.sample(1175).party[0].a, 11.5)
  assert.equal(motion.sample(1200).party[0].a, 12, 'no extrapolation beyond the latest snapshot')
  assert.equal(motion.frame(1500).active, false)
})

test('irregular arrival times stay continuous on the delayed timeline', () => {
  const motion = createMotion({ delay: 100 })
  const snap = (tick, a) => {
    const g = base({ tick, party: [{ ...base().party[0], a }] })
    g.hero = g.party[0]
    return g
  }
  motion.push(snap(1, 0), 1000)
  motion.push(snap(2, 1), 1060)
  motion.push(snap(3, 2), 1090)
  const before = motion.sample(1150).party[0].a
  const after = motion.sample(1151).party[0].a
  assert.ok(Math.abs(after - before) < 0.05, 'a nearby render frame does not jump when packets are uneven')
})

test('motion resets on run or layout changes and reports static snapshots', () => {
  const motion = createMotion({ delay: 100 })
  const first = base({ tick: 10 })
  motion.push(first, 1000)
  const moved = base({ tick: 11, party: [{ ...base().party[0], a: 11 }] })
  moved.hero = moved.party[0]
  assert.equal(snapshotsChanged(first, moved), true)
  const still = base({ tick: 11 })
  assert.equal(snapshotsChanged(first, still), false)
  const staticMotion = createMotion({ delay: 100 })
  staticMotion.push(first, 1000)
  staticMotion.push(still, 1050)
  staticMotion.push(base({ tick: 12 }), 1100)
  assert.equal(staticMotion.frame(1125).active, false)
  assert.equal(motion.frame(500).active, false)
  const otherRun = base({ tick: 1, run: { id: 'run-2' } })
  motion.push(moved, 1050)
  motion.push(otherRun, 1100)
  assert.equal(motion.sample(1125).run.id, 'run-2')
  assert.equal(motion.sample(1300).party[0].a, 10, 'a new run does not blend from the old one')
})

test('shots and deaths keep effects active between static character snapshots', () => {
  const motion = createMotion({ delay: 100 })
  const first = base({ tick: 1, camp: { time: 1, bots: [], shots: [{ time: 1 }] } })
  const second = base({ tick: 2, camp: { time: 2, bots: [], shots: [{ time: 1 }] } })
  motion.push(first, 1000)
  motion.push(second, 1050)
  assert.equal(motion.frame(1125).active, true)
  assert.equal(motion.sample(1125).camp.time, 1.5)
})
