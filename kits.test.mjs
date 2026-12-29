import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import {
  rules, heroStats, heroArmor, heroSpeed, skill, waveSize, rankedSkill, configure, difficultyAttack,
} from './public/config.js'
import {
  fresh, step, START, END, W, playerRoute,
} from './public/game.js'
import { cell, position, treeAt, specialAt } from './public/world.js'
import { act, start, deployAt, heroWorld } from './tests/helpers.mjs'

function forest(type = 0, offset = 6) {
  return deployAt(heroWorld('forest'), type, offset)
}
let serial = 700
function spawn(g, offset, options = {}) {
  const { type = 'raider', hp = 100, p = 0, pause = 0, row = 10 } = options
  const i = row * g.width + (START % g.width) + offset
  return {
    id: ++serial, type, i, to: g.next[i] ?? i, p, hp, max: hp,
    ...(pause ? { pause } : {}),
  }
}
function quiet(g) {
  start(g)
  g.spawned = waveSize(g)
  g.units = [spawn(g, 28, { hp: 1000000, pause: 1e9 })]
  return g
}
function at(unit) {
  return [unit.a, unit.b]
}

test('Pinning Shot pierces a line, slows movement and expires', () => {
  const g = forest(0)
  quiet(g)
  const h = g.party[0]
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  const onA = spawn(g, 9)
  const onB = spawn(g, 11)
  const off = spawn(g, 10, { row: 11 })
  g.units.push(onA, onB, off)
  const target = START + 11
  assert.equal(act(g, { kind: 'cast', slot: 0, i: target }), undefined)
  assert.deepEqual([onA.hp, onB.hp, off.hp], [98, 98, 100])
  assert.equal(g.shots.at(-1).pierce, true)
  assert.equal(g.shots.at(-1).effect, 'pin')
  assert.deepEqual(g.shots.at(-1).contacts, [3 / 8, 5 / 8])
  assert.deepEqual([onA.slow, onA.slowTicks], [40, 45])
  assert.deepEqual([onB.slow, onB.slowTicks], [40, 45])
  assert.equal(off.slow, undefined)
  g.units = [onB]
  onB.p = 0
  step(g)
  const base = rules.wave.enemies.raider.speed
  const bog = specialAt(g, onB.i)?.speed ?? 1
  assert.ok(Math.abs(onB.p - base * bog * 0.6) < 1e-9)
  assert.equal(onB.slowTicks, 44)
  for (let n = 0; n < 44; n++) step(g)
  assert.equal(onB.slowTicks, 0)
  assert.equal(onB.slow, 0)
  assert.equal(h.cool[0], 80 - 45)
})

test('Snare Bola stuns, halts a march, prevents bites, then leaves a slow', () => {
  {
    const g = forest(0)
    quiet(g)
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    const u = spawn(g, 10)
    g.units.push(u)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 10 }), undefined)
    assert.equal(u.hp, 98)
    assert.deepEqual([u.stun, u.slow, u.slowTicks], [24, 30, 40])
    for (let n = 0; n < 24; n++) {
      step(g)
      assert.equal(u.p, 0, 'stunned raider cannot advance')
    }
    assert.equal(u.stun, 0)
    assert.equal(u.slowTicks, 16)
    step(g)
    const base = rules.wave.enemies.raider.speed
    const bog = specialAt(g, u.i)?.speed ?? 1
    assert.ok(Math.abs(u.p - base * bog * 0.7) < 1e-9)
  }
  {
    const g = forest(0)
    quiet(g)
    const h = g.party[0]
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    const biter = spawn(g, 6)
    g.units.push(biter)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: h.i, self: true }), undefined)
    assert.equal(biter.stun, 24)
    step(g)
    assert.equal(h.hp, heroStats(h).hp, 'a stunned enemy does not bite')
  }
})

test('Singularity and Black Star pull enemies toward the center with a distance cap', () => {
  {
    const g = forest(1)
    quiet(g)
    const h = g.party[0]
    assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
    const left = spawn(g, 11)
    const right = spawn(g, 14)
    const far = spawn(g, 16)
    g.units.push(left, right, far)
    assert.equal(act(g, { kind: 'cast', slot: 0, i: START + 12 }), undefined)
    assert.deepEqual([left.hp, right.hp], [96, 96])
    assert.deepEqual([left.i, left.p, left.to], [START + 12, 0, START + 13])
    assert.equal(right.i, START + 12)
    assert.deepEqual([right.p, right.to], [0, START + 13])
    assert.equal(far.hp, 100)
    assert.equal(far.i, START + 16)
    assert.deepEqual([left.slow, left.slowTicks], [35, 40])
    assert.equal(h.cool[0], 105)
  }
  {
    const g = forest(1)
    quiet(g)
    const h = g.party[0]
    Object.assign(h, { level: 6, points: 4, hp: heroStats(h).hp })
    for (const slot of [0, 1, 2, 3]) assert.equal(act(g, { kind: 'learn', slot }), undefined)
    const left = spawn(g, 10)
    const right = spawn(g, 14)
    const far = spawn(g, 16)
    g.units.push(left, right, far)
    assert.equal(act(g, { kind: 'cast', slot: 3, i: START + 12 }), undefined)
    assert.deepEqual([left.hp, right.hp], [95, 95])
    assert.deepEqual([left.i, left.p], [START + 11, 0.5])
    assert.deepEqual([right.i, right.p], [START + 12, 0.5])
    assert.deepEqual([left.stun, right.stun], [24, 24])
    assert.equal(far.hp, 100)
  }
})

test('Briar Hook drags a line of enemies toward Bram', () => {
  const g = forest(2)
  quiet(g)
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  const near = spawn(g, 9)
  const far = spawn(g, 11)
  const outsider = spawn(g, 10, { row: 12 })
  const outsideTile = outsider.i
  g.units.push(near, far, outsider)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: START + 11 }), undefined)
  assert.deepEqual([near.hp, far.hp, outsider.hp], [98, 98, 100])
  assert.deepEqual([near.i, near.p, near.to], [START + 6, 0.5, START + 7])
  assert.deepEqual([far.i, far.p, far.to], [START + 8, 0.5, START + 9])
  assert.equal(outsider.i, outsideTile)
})

test('Hex marks targets for extra damage from skills and expires', () => {
  const g = forest(1)
  quiet(g)
  const h = g.party[0]
  Object.assign(h, { level: 2, points: 2, hp: heroStats(h).hp })
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
  const u = spawn(g, 11, { pause: 1e9 })
  g.units.push(u)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 11 }), undefined)
  assert.equal(u.hp, 97)
  assert.deepEqual([u.vuln, u.vulnTicks, u.slow, u.slowTicks], [25, 70, 30, 45])
  assert.equal(act(g, { kind: 'cast', slot: 0, i: START + 11 }), undefined)
  assert.equal(u.hp, 93, 'Hex amplifies Pinning Shot damage after rounding')
  const tick = g.tick
  for (let n = 0; n < 70; n++) step(g)
  assert.equal(g.tick, tick + 70, '70 quiet ticks pass without another wave')
  assert.equal(u.vulnTicks, 0)
  assert.equal(u.vuln, 0)
  assert.equal(u.slowTicks, 0)
})

test('Vault leaps, kicks nearby foes, then grants haste and attack that also boost skills', () => {
  const g = forest(0)
  quiet(g)
  const h = g.party[0]
  Object.assign(h, { level: 2, points: 2, hp: heroStats(h).hp })
  assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
  assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
  const kick = spawn(g, 9)
  const target = spawn(g, 12)
  g.units.push(kick, target)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: START + 15 }), 'Out of range')
  assert.equal(h.cool[1], 0)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: START + 9 }), undefined)
  assert.equal(h.i, START + 9)
  assert.equal(h.a, 9)
  assert.equal(kick.hp, 99)
  assert.equal(kick.stun, undefined)
  assert.deepEqual([h.boost, h.boostTicks, h.haste, h.hasteTicks], [4, 60, 50, 45])
  assert.equal(heroSpeed(h), heroStats(h).speed * 1.5)
  assert.equal(act(g, { kind: 'cast', slot: 0, i: START + 12 }), undefined)
  assert.equal(target.hp, 97, 'Fang and boost carry Pinning Shot to 3 damage against a raider')
  g.units = [target]
  h.target = target.id
  h.ready = g.tick
  step(g)
  for (let n = 0; n < 8 && h.windup; n++) step(g)
  assert.equal(target.hp, 97 - Math.round((heroStats(h).attack + 4 + 2) * 0.1), 'basic attack gains the boosted attack and Fang')
  h.target = null
  h.destination = [13, 10]
  const before = h.a
  step(g)
  assert.ok(Math.abs(h.a - before - heroStats(h).speed * 1.5) < 1e-9, 'haste speeds walking')
  for (let n = 0; n < 60; n++) step(g)
  assert.deepEqual([h.boost, h.boostTicks, h.haste, h.hasteTicks], [0, 0, 0, 0])
})

test('Vault cannot land inside blocked terrain', () => {
  const g = forest(0)
  quiet(g)
  const h = g.party[0]
  assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
  const paths = playerRoute(g)
  let tree, stand
  for (let i = 0; i < W * 21 && stand == null; i++) {
    if (!treeAt(g, i)) continue
    for (const n of [i + 1, i - 1, i + W, i - W]) {
      const adjacent = Math.abs((n % W) - (i % W)) + Math.abs(Math.floor(n / W) - Math.floor(i / W)) === 1
      if (adjacent && paths[n] >= 0) {
        tree = i
        stand = n
        break
      }
    }
  }
  assert.ok(tree != null && stand != null, 'a walkable tile touches a tree')
  Object.assign(h, {
    i: stand, to: stand, a: stand % W, b: Math.floor(stand / W),
    destination: null, target: null, moving: false, orders: [],
  })
  const col = tree % W, row = Math.floor(tree / W)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: tree, a: col, b: row }), 'Cannot leap there')
  assert.equal(h.hp, heroStats(h).hp)
  assert.equal(h.i, stand)
  assert.equal(h.a, stand % W)
  assert.equal(h.b, Math.floor(stand / W))
  assert.equal(h.cool[1], 0)
})

test('Phase Step shields against bites and Rook spells, and the shield expires', () => {
  {
    const g = forest(1)
    quiet(g)
    const h = g.party[0]
    assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, self: true }), undefined)
    assert.deepEqual([h.shield, h.shieldTicks], [22, 80])
    g.units.push(spawn(g, 6))
    step(g)
    assert.equal(h.hp, heroStats(h).hp, 'the bite is fully absorbed')
    const bite = Math.max(1, Math.round(
      rules.wave.enemies.raider.attack * (100 - heroArmor(h)) / 100 * rules.wave.heroDamageScale,
    ))
    assert.equal(h.shield, 22 - bite)
    for (let n = 0; n < 80; n++) step(g)
    assert.equal(h.shield, 0)
    assert.equal(h.shieldTicks, 0)
  }
  {
    const g = fresh('ruins')
    assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
    g.countdown = 1
    step(g)
    step(g)
    g.units = g.units.filter(u => u.structure || u.type === 'champion')
    g.allies = g.allies.filter(u => u.structure)
    for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
    const h = g.party[0]
    const rook = g.units.find(u => u.type === 'champion')
    Object.assign(h, {
      i: cell(14, 10, g.width), to: cell(14, 10, g.width), a: 14, b: 10,
      destination: null, target: null, moving: false, orders: [],
    })
    Object.assign(rook, {
      a: 12.5, b: 10, i: cell(12.5, 10, g.width), to: cell(12.5, 10, g.width),
      ready: 1e9, skillReady: [0, 1e9, 1e9, 1e9], cast: null, state: 'lane',
    })
    assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, self: true }), undefined)
    assert.equal(h.shield, 22)
    let released = false
    for (let n = 0; n < 60 && !released; n++) {
      const wasCasting = !!rook.cast
      step(g)
      if (wasCasting && !rook.cast) released = true
    }
    assert.ok(released, 'Rook finishes his Quake windup')
    assert.equal(h.hp, heroStats(h).hp - (Math.round(26 * difficultyAttack(g)) - 22), '22 of the 26 magic damage is absorbed')
    assert.equal(h.shield, 0)
  }
})

test('Bulwark shields and boosts nearby allied heroes but not distant ones', () => {
  {
    const g = heroWorld('forest')
    assert.equal(act(g, { kind: 'deploy', type: 2 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
    quiet(g)
    const [bram, rowan] = g.party
    const dummy = g.units[0]
    const dummyHp = dummy.hp
    assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 1, i: bram.i, self: true }), undefined)
    assert.equal(dummy.hp, dummyHp - 2, 'the shield bash also hits enemies in range')
    for (const h of [bram, rowan]) {
      assert.deepEqual([h.shield, h.shieldTicks, h.boost, h.boostTicks], [40, 100, 6, 100])
    }
  }
  {
    const g = heroWorld('forest')
    assert.equal(act(g, { kind: 'deploy', type: 2 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), undefined)
    assert.equal(act(g, { kind: 'move', i: START + 10 }, 2), undefined)
    for (let n = 0; n < 200 && g.party[1].destination; n++) step(g)
    quiet(g)
    const [bram, rowan] = g.party
    assert.equal(act(g, { kind: 'learn', slot: 1 }, 1), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 1, i: bram.i, self: true }, 1), undefined)
    assert.equal(bram.shield, 40)
    assert.equal(bram.boost, 6)
    assert.equal(rowan.shield, 0)
    assert.equal(rowan.boost, 0)
  }
})

test('Thunder Leap lands and stuns, then Earthshatter yanks nearby enemies in', () => {
  const g = forest(2)
  quiet(g)
  const h = g.party[0]
  Object.assign(h, { level: 6, points: 4, hp: heroStats(h).hp })
  for (const slot of [0, 1, 2, 3]) assert.equal(act(g, { kind: 'learn', slot }), undefined)
  const landed = spawn(g, 9)
  const beside = spawn(g, 8)
  const far = spawn(g, 13)
  g.units.push(landed, beside, far)
  assert.equal(act(g, { kind: 'cast', slot: 2, i: START + 9 }), undefined)
  assert.equal(h.i, START + 9)
  assert.deepEqual([landed.hp, beside.hp, far.hp], [97, 97, 100])
  assert.deepEqual([landed.stun, beside.stun], [24, 24])
  assert.equal(far.stun, undefined)
  g.units = g.units.filter(u => u !== far)
  const dragged = spawn(g, 11)
  g.units.push(dragged)
  assert.equal(act(g, { kind: 'cast', slot: 3, i: h.i, self: true }), undefined)
  assert.deepEqual([landed.hp, beside.hp, dragged.hp], [93, 93, 96])
  assert.deepEqual([landed.i, beside.i, dragged.i], [START + 9, START + 9, START + 9])
  assert.deepEqual([landed.stun, beside.stun, dragged.stun], [32, 32, 32])
})

test('Rook is pulled, stunned, interrupted mid-cast and shaken out of recall', () => {
  {
    const g = fresh('ruins')
    assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
    g.countdown = 1
    step(g)
    step(g)
    g.units = g.units.filter(u => u.structure || u.type === 'champion')
    g.allies = g.allies.filter(u => u.structure)
    for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
    const h = g.party[0]
    const rook = g.units.find(u => u.type === 'champion')
    const place = (u, a, b) => Object.assign(u, {
      a, b, i: cell(a, b, g.width), to: cell(a, b, g.width),
      destination: null, target: null, moving: false, orders: [],
    })
    Object.assign(h, { level: 2, points: 2, hp: heroStats(h).hp })
    place(h, 12, 10)
    place(rook, 16, 10)
    rook.ready = 1e9
    rook.skillReady = [1e9, 1e9, 1e9, 1e9]
    assert.equal(act(g, { kind: 'learn', slot: 0 }), undefined)
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 0, i: cell(14, 10, g.width), a: 14, b: 10 }), undefined)
    assert.equal(rook.hp, rook.max - 32)
    assert.ok(Math.abs(rook.a - 14.3) < 1e-9, 'pulled 1.7 tiles toward the center')
    assert.deepEqual([rook.slow, rook.slowTicks], [35, 40])
    const tower = g.units.find(u => u.structure === 'Tower' && !u.locked)
    const hpBefore = tower.hp
    const prismMagic = rules.loadouts.items[rules.loadouts.heroes[1].startingItems[0]].magic
    assert.equal(act(g, { kind: 'cast', slot: 2, i: tower.i, a: tower.a, b: tower.b }), undefined)
    assert.equal(tower.hp, hpBefore - rules.loadouts.skills.hex.magic - prismMagic)
    assert.deepEqual([tower.vuln, tower.vulnTicks], [25, 70])
    h.target = tower.id
    h.ready = g.tick
    const tick = g.tick
    step(g)
    for (let n = 0; n < 10 && h.windup; n++) step(g)
    assert.ok(g.tick >= tick)
    const amplified = Math.round((heroStats(h).magic + prismMagic) * 1.25)
    assert.equal(tower.hp, hpBefore - rules.loadouts.skills.hex.magic - prismMagic - amplified, 'Vela basic magic is amplified by Hex')
  }
  {
    const g = fresh('ruins')
    assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
    g.countdown = 1
    step(g)
    step(g)
    g.units = g.units.filter(u => u.structure || u.type === 'champion')
    g.allies = g.allies.filter(u => u.structure)
    for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
    const h = g.party[0]
    const rook = g.units.find(u => u.type === 'champion')
    Object.assign(h, {
      a: 14, b: 10, i: cell(14, 10, g.width), to: cell(14, 10, g.width),
      destination: null, target: null, moving: false, orders: [],
    })
    Object.assign(rook, {
      a: 12, b: 10, i: cell(12, 10, g.width), to: cell(12, 10, g.width),
      ready: 1e9, skillReady: [0, 1e9, 1e9, 1e9], cast: null, state: 'lane', gcdUntil: 0,
    })
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    let pending = false
    for (let n = 0; n < 40 && !pending; n++) {
      step(g)
      pending = !!rook.cast
    }
    assert.ok(pending, 'Rook begins casting Quake')
    assert.equal(act(g, { kind: 'cast', slot: 2, i: rook.i, a: rook.a, b: rook.b }), undefined)
    assert.equal(rook.stun, 24)
    const where = rook.a
    step(g)
    assert.equal(rook.cast, null, 'the stun cancels the windup')
    for (let n = 0; n < 22; n++) step(g)
    assert.equal(rook.a, where, 'Rook stays stunned in place')
    assert.equal(h.hp, heroStats(h).hp)
  }
  {
    const g = fresh('ruins')
    assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
    g.countdown = 1
    step(g)
    step(g)
    g.units = g.units.filter(u => u.structure || u.type === 'champion')
    g.allies = g.allies.filter(u => u.structure)
    for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
    const h = g.party[0]
    const rook = g.units.find(u => u.type === 'champion')
    // Cast on the same side of the lane tower as the recalling champion.
    Object.assign(h, {
      a: 14, b: 10, i: cell(14, 10, g.width), to: cell(14, 10, g.width),
      destination: null, target: null, moving: false, orders: [],
    })
    Object.assign(rook, {
      a: 12, b: 10, i: cell(12, 10, g.width), to: cell(12, 10, g.width),
      ready: 1e9, skillReady: [1e9, 1e9, 1e9, 1e9], cast: null,
      state: 'recall', recallAt: g.tick + 200, recallHp: rook.hp,
    })
    assert.equal(act(g, { kind: 'learn', slot: 2 }), undefined)
    assert.equal(act(g, { kind: 'cast', slot: 2, i: rook.i, a: rook.a, b: rook.b }), undefined)
    assert.equal(rook.stun, 24)
    step(g)
    assert.equal(rook.state, 'retreat')
    assert.equal(rook.recallAt, 0)
  }
})

test('Rook basic attacks are absorbed by Phase Step shield', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: 1 }), undefined)
  g.countdown = 1
  step(g)
  step(g)
  g.units = g.units.filter(u => u.structure || u.type === 'champion')
  g.allies = g.allies.filter(u => u.structure)
  for (const s of [...g.units, ...g.allies]) if (s.structure) s.ready = 1e9
  const h = g.party[0]
  const rook = g.units.find(u => u.type === 'champion')
  const place = (u, a, b) => Object.assign(u, {
    a, b, i: cell(a, b, g.width), to: cell(a, b, g.width),
    destination: null, target: null, moving: false, orders: [],
  })
  place(h, 11, 10)
  place(rook, 9, 10)
  rook.ready = 0
  rook.skillReady = [1e9, 1e9, 1e9, 1e9]
  assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
  assert.equal(act(g, { kind: 'cast', slot: 1, i: cell(13, 10, g.width), a: 13, b: 10 }), undefined)
  assert.equal(h.a, 13)
  assert.equal(h.shield, 22)
  place(rook, 12, 10)
  step(g)
  assert.equal(h.hp, heroStats(h).hp)
  assert.equal(h.shield, 22 - Math.round(rules.wave.lane.championAttack * difficultyAttack(g)))
})

test('catalog accepts effect fields and rejects malformed kits', () => {
  validate(rules)
  for (const change of [
    c => (c.loadouts.skills.pin.slow = 96),
    c => (c.loadouts.skills.vault.shape = 'teleport'),
    c => (c.loadouts.skills.hook.pull = 11),
    c => (c.loadouts.skills.pin.icon = 'nope'),
    c => (c.loadouts.skills.pin.stun = -1),
    c => (c.loadouts.skills.pin.dash = true),
    c => (c.loadouts.skills.pin.growth.stun = -1),
    c => (c.loadouts.heroes[0].skills[0] = 'missing'),
  ]) {
    const candidate = structuredClone(rules)
    change(candidate)
    assert.throws(() => validate(candidate))
  }
  const c = structuredClone(rules)
  c.loadouts.skills.pin.slow = 50
  c.loadouts.skills.pin.growth.slow = 10
  validate(c)
  const ranked = rankedSkill(c.loadouts.skills.pin, 3)
  assert.equal(ranked.slow, 70)
  assert.equal(ranked.slowTicks, 55)
  assert.equal(skill({ type: 0, learned: { pin: 3 } }, 0).slow, 48)
})

test('self skills heal the caster up to max health using catalog heal values', () => {
  const original = rules
  const c = structuredClone(original)
  c.loadouts.skills.bulwark.heal = 15
  validate(c)
  try {
    configure(c)
    const g = heroWorld('forest', 31)
    assert.equal(act(g, { kind: 'deploy', type: 2 }), undefined)
    const h = g.party[0]
    assert.equal(act(g, { kind: 'learn', slot: 1 }), undefined)
    start(g)
    h.hp = 100
    assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, a: h.a, b: h.b, self: true }), undefined)
    assert.equal(h.hp, 115)
    h.hp = 150
    h.cool[1] = 0
    assert.equal(act(g, { kind: 'cast', slot: 1, i: h.i, a: h.a, b: h.b, self: true }), undefined)
    assert.equal(h.hp, heroStats(h).hp)
  } finally {
    configure(original)
  }
})

test('every hero kit can break the Sunken Road practice siege', () => {
  for (const type of [0, 1, 2]) {
    const g = fresh('ruins')
    assert.equal(act(g, { kind: 'deploy', type }), undefined)
    g.countdown = 1
    step(g)
    const h = g.party[0]
    for (let n = 0; n < 20000 && g.phase === 'play'; n++) {
      if (h.respawn) {
        step(g)
        continue
      }
      if ((h.points ?? 0) > 0)
        for (const slot of [0, 1, 2, 3])
          if (act(g, { kind: 'learn', slot }) === undefined) break
      const u = g.units.filter(u => !u.locked).sort((a, b) => b.a - a.a)[0]
      if (u && h.target !== u.id) act(g, { kind: 'attack', id: u.id })
      if (u && Math.abs(h.a - u.a) < 6) {
        const [a, b] = position(u, g.width)
        const i = cell(a, b, g.width)
        if (i != null && g.units.some(v => v.i === i || v.to === i))
          for (const slot of [0, 1, 2, 3]) act(g, { kind: 'cast', slot, i, a, b })
      }
      step(g)
    }
    assert.ok(g.phase === 'plan' && g.depth > 1,
      rules.loadouts.heroes[type].name + ' should break the Sunken Road within 20000 ticks')
  }
})

test('every hero has a distinct kit with a pinnable identity', () => {
  const kits = rules.loadouts.heroes.map(h => h.skills)
  for (const kit of kits) {
    assert.equal(new Set(kit).size, 4)
    for (const id of kit) assert.ok(rules.loadouts.skills[id])
  }
  const used = kits.flat()
  assert.equal(new Set(used).size, 12)
  assert.deepEqual(rules.loadouts.heroes.map(h => h.name), ['Rowan', 'Vela', 'Bram'])
  for (const id of ['quake', 'starfall', 'nova', 'eclipse'])
    assert.ok(rules.loadouts.skills[id], 'Rook keeps his classic kit')
})
