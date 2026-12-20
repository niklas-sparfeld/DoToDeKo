import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import { configure, rules, waveSize, waves, heroStats } from './public/config.js'
import { fresh, act, step, preview, snapshotState, restoreState, START, W, x, y } from './public/game.js'
import { onward, buildingCap, partyBuildingCap, builtBuilds, checkpoints, depart } from './public/state.js'
import { buildingSlotUsage, hasBuildingSlot, buildingSlotError } from './public/building-slots.js'
import { planPreview } from './public/actions.js'
import { partyAction } from './companions.mjs'
import { act1TeamUsage, act1OldTower, act1Battlefield } from './public/act1.js'
import { buildableAt, cell } from './public/world.js'
import { playerRoute } from './public/pathing.js'
import { createBot } from './balance/bot.mjs'
import { slotSummary } from './public/roster.js'
import { discover, reach, tile } from './tests/journey.mjs'

const play = (g, command, player = 1) => act(g, command, undefined, player)
const nextGold = depth => rules.wave.act1Gold[depth - 1]
const nextSlots = depth => rules.wave.act1Slots[depth - 1]

function buildableNear(g, fromCol = 8, fromRow = 8) {
  let best = null, score = Infinity
  for (let i = 0; i < g.width * 21; i++) {
    if (!buildableAt(g, i)) continue
    const d = Math.abs((i % g.width) - fromCol) + Math.abs(Math.floor(i / g.width) - fromRow)
    if (d < score) { score = d; best = i }
  }
  return best
}

function stand(h, i, g) {
  Object.assign(h, {
    i, to: i, a: x(i, g.width), b: y(i, g.width),
    destination: null, target: null, moving: false, orders: [],
  })
}

function standNear(g, h, site) {
  const paths = playerRoute(g)
  const occupied = new Set([...g.towers.map(t => t.i), ...g.allies.filter(u => u.structure).map(u => u.i)])
  for (const j of [site - 1, site + 1, site - g.width, site + g.width, site - g.width - 1, site - g.width + 1]) {
    if (j < 0 || j >= g.width * 21 || paths[j] < 0 || occupied.has(j) || j === site) continue
    stand(h, j, g)
    return j
  }
  throw new Error('No place to stand near ' + site)
}

test('Act I tables validate and fresh Journeys start with the local flag and budget', () => {
  for (const change of [
    c => { c.wave.act1Gold = c.wave.act1Gold.slice(0, 9) },
    c => { c.wave.act1Gold.push(1) },
    c => { c.wave.act1Gold[0] = -1 },
    c => { c.wave.act1Gold[0] = 1.5 },
    c => { c.wave.act1Slots = c.wave.act1Slots.slice(0, 9) },
    c => { c.wave.act1Slots.push(1) },
    c => { c.wave.act1Slots[0] = -1 },
    c => { c.wave.act1Slots[0] = 0.5 },
  ]) {
    const candidate = structuredClone(rules)
    change(candidate)
    assert.throws(() => validate(candidate))
  }
  const g = fresh('journey', 1, 7)
  assert.equal(g.act1Economy, 1)
  assert.equal(g.routeVersion, 1)
  assert.equal(g.gold, nextGold(1))
  assert.equal(partyBuildingCap(g), nextSlots(1))
  assert.equal(g.buildingShares, 1)
  assert.equal(buildingCap(g, 1), 0, 'no deployed seats accept no builds')
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(buildingCap(g, 1), nextSlots(1))
  assert.equal(act(g, { kind: 'deploy', type: 0 }, undefined, 2), 'Meet the Wardens first')
})

test('every Act I frontier opens the catalog base regardless of old gold or sales', () => {
  const advance = (g, depth) => {
    while (g.frontier < depth) {
      delete g.camp
      onward(g)
    }
    return g
  }
  for (let depth = 2; depth <= 10; depth++) {
    const poor = advance(fresh('journey', 1, 13), depth - 1)
    poor.gold = 0
    onward(poor)
    const rich = advance(fresh('journey', 1, 13), depth - 1)
    rich.gold = 999
    onward(rich)
    assert.equal(poor.gold, nextGold(depth))
    assert.equal(rich.gold, nextGold(depth))
  }
  // Selling an upgraded tower before leaving does not improve the next opening.
  const seller = reach(2, 7)
  assert.equal(play(seller, { kind: 'deploy', type: -1 }), undefined)
  const h = seller.party[0]
  const site = buildableNear(seller)
  standNear(seller, h, site)
  seller.gold = 100
  assert.equal(play(seller, { kind: 'build', i: site }), undefined)
  assert.equal(play(seller, { kind: 'upgrade', i: site }), undefined)
  const soldGold = seller.gold + seller.towers[0].spent
  assert.equal(play(seller, { kind: 'sell', i: site }), undefined)
  assert.equal(seller.gold, soldGold)
  onward(seller)
  assert.equal(seller.gold, nextGold(3))

  // A same-world wave advance keeps current funds.
  const same = reach(2, 17)
  assert.equal(play(same, { kind: 'deploy', type: -1 }), undefined)
  same.gold = 77
  same.phase = 'play'
  same.wave = 0
  same.spawned = waveSize(same)
  same.units = []
  step(same)
  assert.equal(same.wave, 1)
  assert.equal(same.gold, 77)
})

test('leaving a land keeps garrisons, cancels ghosts and replaces gold with the new base', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  discover(g)
  const site = buildableNear(g)
  const h = g.party[0]
  standNear(g, h, site)
  assert.equal(play(g, { kind: 'build', i: site }), undefined)
  const old = g.towers[0]
  old.building = 12
  old.level = 1
  old.spent = 18
  old.owner = 1
  old.hp = 55
  g.gold = 999
  assert.equal(play(g, { kind: 'build', i: buildableNear(g, 20, 10), queue: true }), undefined)
  assert.ok(act1TeamUsage(g).queued > 0)
  onward(g)
  assert.equal(g.frontier, 2)
  assert.equal(g.gold, nextGold(2))
  assert.equal(g.pendingFindGold, undefined)
  assert.equal(g.party[0].orders.length, 0)
  assert.equal(g.towers.length, 1)
  assert.equal(g.towers[0].building, 0)
  assert.deepEqual(
    [g.towers[0].type, g.towers[0].level, g.towers[0].owner, g.towers[0].spent, g.towers[0].hp],
    [old.type, 1, 1, 18, 55],
  )
  assert.equal(g.towers[0].i, tile(g, 1, site))
  assert.equal(act1OldTower(g, g.towers[0]), true)
  assert.equal(act1TeamUsage(g).used, 0)
  assert.equal(act1TeamUsage(g).queued, 0)
  assert.ok(g.notices.some(n => n.kind === 'handover' && /tower/.test(n.text) &&
    n.text.includes(nextGold(2) + ' gold')))
})

test('old towers cannot be sold, upgraded, repaired, targeted or fired on near the seam', () => {
  const g = reach(2, 7)
  assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const h = g.party[0]
  const oldI = tile(g, 1, START + 14)
  const old = { i: oldI, type: 0, level: 1, spent: 18, owner: 1, hp: 100, max: 100, ready: 0 }
  g.towers.push(old)
  const currentI = tile(g, 2, START + 8)
  const current = { i: currentI, type: 0, level: 0, spent: 10, owner: 1, hp: 100, max: 100, ready: 0 }
  g.towers.push(current)
  g.gold = 100
  const before = structuredClone(g)
  for (const command of [
    { kind: 'sell', i: oldI },
    { kind: 'upgrade', i: oldI },
    { kind: 'sell', selection: [[currentI, 0, 0], [oldI, 0, 1]] },
    { kind: 'upgrade', selection: [[currentI, 0, 0], [oldI, 0, 1]] },
    { kind: 'build', i: tile(g, 1, START + 20) },
    { kind: 'build', i: tile(g, 1, START + 21), queue: true },
  ]) assert.ok(play(g, command), JSON.stringify(command))
  assert.deepEqual(g, before)
  assert.ok(typeof preview(g, tile(g, 1, START + 20), 0, h) === 'string')

  // Old allied lane structure cannot be repaired.
  const oldAlly = { id: 9001, structure: 'Tower', i: oldI, a: x(oldI, g.width), b: y(oldI, g.width), hp: 40, max: 100 }
  g.allies.push(oldAlly)
  stand(h, oldI, g)
  g.gold = 50
  assert.ok(play(g, { kind: 'repair', id: oldAlly.id }))
  assert.equal(oldAlly.hp, 40)
  assert.equal(g.gold, 50)

  // Old tower does not fire at an enemy across the seam.
  const enemyI = tile(g, 2, START + W - 2)
  const enemy = { id: 1, type: 'raider', i: enemyI, to: enemyI, p: 0, hp: 100, max: 100, pause: 1e9, attack: 1 }
  g.units = [enemy]
  g.phase = 'play'
  g.wave = 0
  g.tick = 5
  g.waveStart = 5
  g.spawned = waveSize(g)
  old.ready = 0
  step(g)
  assert.equal(enemy.hp, 100)
  assert.equal(old.hp, 100)

  // An old blocking tower also does not take breach damage.
  const g2 = reach(2, 7)
  play(g2, { kind: 'deploy', type: -1 })
  const old2I = tile(g2, 1, START + 14)
  const old2 = { i: old2I, type: 0, level: 0, spent: 10, owner: 1, hp: 50, max: 100, ready: 0 }
  g2.towers.push(old2)
  const blockerI = tile(g2, 2, START + 14)
  const raider = { id: 2, type: 'raider', i: blockerI, to: blockerI, p: 0, hp: 100, max: 100, attack: 20, bite: 0, pause: 1e9 }
  g2.units = [raider]
  g2.next[blockerI] = old2I
  g2.phase = 'play'
  g2.wave = 0
  g2.tick = 5
  g2.waveStart = 5
  g2.spawned = waveSize(g2)
  step(g2)
  assert.equal(old2.hp, 50)
})

test('a current fixed device still fires and a queued old-land order cannot build', () => {
  const g = reach(10, 7)
  const device = g.towers.find(t => t.fixed)
  assert.ok(device)
  assert.equal(act1Battlefield(g), true)
  const h = g.party.find(p => p.player === 1)
  // A queued build order in an earlier land is skipped without spending.
  const order = { kind: 'build', i: tile(g, 1, START + 14), type: 0, planned: true }
  if (!h) {
    g.party.push({ player: 1, active: true, respawn: 0, type: -1, orders: [order], i: device.i, to: device.i, a: x(device.i, g.width), b: y(device.i, g.width), hp: 100, cool: [0,0,0,0], ready: 0, level: 1, xp: 0, points: 0, learned: {} })
  } else h.orders.push(order)
  g.gold = 40
  const towerCount = g.towers.length
  const enemy = { id: 77, type: 'raider', i: device.i, to: device.i, p: 0, hp: 100, max: 100, pause: 1e9, attack: 1 }
  // Place the enemy on a nearby tile in the current sector within the device range.
  const col = device.i % g.width
  const spot = device.i + 1
  enemy.i = enemy.to = spot
  g.units = [enemy]
  if (g.light) { g.light.pins = [0,0,0]; g.light.resolved = true }
  g.phase = 'play'
  g.wave = 0
  g.tick = g.waveStart = 5
  g.spawned = waveSize(g)
  step(g)
  assert.equal(g.towers.length, towerCount)
  assert.equal(g.gold, 40)
  assert.ok(enemy.hp < 100, 'fixed device fired')
  void col
})

test('shared team slots count officers, reservations, waiting builds and free on sale or loss', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.act1Slots = [1, ...Array(9).fill(0)]
  validate(c)
  configure(c)
  try {
    const g = fresh('journey', 1, 7)
    delete g.buildingShares // Old unrestricted team pool fixture
    for (const player of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, player), undefined)
    discover(g)
    const site = buildableNear(g)
    const other = buildableNear(g, 20, 10)
    assert.notEqual(site, other)
    // Two simultaneous queued orders: exactly one reserves the only slot.
    assert.equal(play(g, { kind: 'build', i: site, queue: true }, 1), undefined)
    assert.equal(play(g, { kind: 'build', i: other, queue: true }, 2), 'Building limit reached')
    assert.equal(act1TeamUsage(g).queued, 1)
    // Immediate orders also respect the reservation.
    g.gold = 100
    assert.equal(play(g, { kind: 'build', i: other }, 2), 'Building limit reached')
    // Canceling the ghost releases the slot.
    const h1 = g.party.find(p => p.player === 1)
    assert.equal(play(g, { kind: 'move', i: site }, 1), undefined)
    assert.equal(act1TeamUsage(g).queued, 0)
    stand(h1, site - 1, g)
    // Waiting for gold still reserves a slot.
    g.gold = 0
    assert.equal(play(g, { kind: 'build', i: site, queue: true }, 1), undefined)
    assert.equal(act1TeamUsage(g).queued, 1)
    assert.equal(play(g, { kind: 'build', i: other }, 2), 'Building limit reached')
    g.gold = 100
    for (let n = 0; n < 120 && !g.towers.length; n++) step(g)
    assert.equal(g.towers.length, 1)
    assert.equal(act1TeamUsage(g).used, 1)
    assert.equal(act1TeamUsage(g).queued, 0)
    // Destruction releases the slot.
    const tower = g.towers[0]
    tower.hp = 1
    const enemyI = buildableNear(g, 4, 8)
    g.next[enemyI] = tower.i
    g.units = [{ id: 501, type: 'raider', i: enemyI, to: enemyI, p: 0, hp: 100, max: 100, attack: 10, bite: 0, pause: 1e9 }]
    g.phase = 'play'
    g.wave = 0
    g.tick = g.waveStart = 5
    g.spawned = waveSize(g)
    step(g)
    assert.equal(g.towers.length, 0)
    assert.equal(act1TeamUsage(g).used, 0)
    // Selling frees the slot.
    g.phase = 'plan'
    g.units = []
    standNear(g, g.party.find(p => p.player === 2), site)
    assert.equal(play(g, { kind: 'build', i: site, queue: true }, 2), undefined)
    g.gold = 100
    for (let n = 0; n < 120 && !g.towers.length; n++) step(g)
    assert.equal(act1TeamUsage(g).used, 1)
    const owner = g.towers[0].owner
    g.phase = 'plan'
    assert.equal(play(g, { kind: 'sell', i: g.towers[0].i }, owner), undefined)
    assert.equal(act1TeamUsage(g).used, 0)
    // Role changes never repartition the shared pool.
    configure(original)
    const role = reach(4, 7)
    delete role.buildingShares // Old unrestricted team pool fixture
    assert.equal(play(role, { kind: 'deploy', type: -1 }, 1), undefined)
    const rb = role.party.find(p => p.player === 1)
    const pad = tile(role, 4, START + 13 - 2 * W)
    standNear(role, rb, pad)
    role.gold = 100
    assert.equal(play(role, { kind: 'build', i: pad }, 1), undefined)
    assert.equal(act1TeamUsage(role).used, 1)
    assert.equal(play(role, { kind: 'redeploy' }, 1), undefined)
    assert.equal(play(role, { kind: 'deploy', type: 0 }, 1), undefined)
    assert.equal(act1TeamUsage(role).used, 1)
    assert.equal(buildingCap(role, 1), nextSlots(4))
    assert.equal(buildingCap(role, 2), nextSlots(4))
  } finally {
    configure(original)
  }
})

test('legacy Journey personal slots and cumulative gold rules remain unchanged', () => {
  const g = fresh('journey', 1, 7)
  delete g.act1Economy
  g.act1Economy = undefined
  delete g.buildingShares
  g.gold = rules.wave.gold
  const legacy = { ...g }
  delete legacy.act1Economy
  assert.equal(act1Battlefield(legacy), false)
  assert.equal(partyBuildingCap(legacy), rules.wave.buildingSlots[0])
  onward(legacy)
  assert.equal(legacy.gold, rules.wave.gold)
  assert.equal(legacy.act1Economy, undefined)
  const saved = JSON.parse(JSON.stringify(snapshotState(legacy)))
  const restored = fresh('journey', 1, 7)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.act1Economy, undefined)
  assert.equal(restored.gold, legacy.gold)
})

test('Act I checkpoints preserve flags, deferred finds and exact reveal gold', () => {
  const g = fresh('journey', 1, 7)
  play(g, { kind: 'deploy', type: -1 })
  discover(g)
  g.exploration.found = [
    { site: 'test:5', treasure: 'prospector' },
    { site: 'test:6', treasure: 'prospector' },
  ]
  g.pendingFindGold = 12
  onward(g)
  const expected = nextGold(2) + 40 + 12
  assert.equal(g.gold, expected)
  assert.equal(g.pendingFindGold, undefined)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('journey', 1, 99)
  assert.equal(restoreState(restored, snapshot), true)
  assert.equal(restored.act1Economy, 1)
  assert.equal(restored.gold, expected)
  // Retry restores the reveal snapshot without recomputing or re-awarding.
  const after = fresh('journey', 1, 7)
  assert.equal(restoreState(after, snapshot), true)
  after.phase = 'lost'
  play(after, { kind: 'reset' })
  assert.equal(after.gold, expected)
  assert.equal(after.pendingFindGold, undefined)
  // A deferred find at an unfunded stop adds once at the next funded reveal.
  const deferred = reach(5, 7)
  delete deferred.camp
  deferred.gold = 0
  deferred.pendingFindGold = 12
  onward(deferred)
  assert.equal(deferred.gold, rules.wave.act1Gold[5] + 12)
  assert.equal(deferred.pendingFindGold, undefined)
  const again = fresh('journey', 1, 7)
  assert.equal(restoreState(again, JSON.parse(JSON.stringify(snapshotState(deferred)))), true)
  assert.equal(again.gold, rules.wave.act1Gold[5] + 12)
  // Invalid flags and pending amounts reject.
  for (const mutate of [
    b => { delete b.checkpoint.act1Economy },
    b => { delete b.game.act1Economy },
    b => { b.game.act1Economy = 2; b.checkpoint.act1Economy = 2 },
    b => { b.game.pendingFindGold = -1; b.checkpoint.pendingFindGold = -1 },
    b => { b.game.pendingFindGold = 1.5; b.checkpoint.pendingFindGold = 1.5 },
    b => { b.game.pendingFindGold = '12'; b.checkpoint.pendingFindGold = '12' },
  ]) {
    const bad = JSON.parse(JSON.stringify(snapshot))
    mutate(bad)
    assert.equal(restoreState(fresh('journey', 1, 7), bad), false)
  }
})

test('Act I bots keep old garrisons and roster summaries show shared team usage', () => {
  const g = reach(2, 7)
  const oldI = tile(g, 1, START + 14)
  const old = { i: oldI, type: 0, level: 1, spent: 18, owner: 1, hp: 100, max: 100, ready: 0 }
  g.towers.push(old)
  play(g, { kind: 'deploy', type: -1 })
  const bot = createBot({ liquidateOld: true, bankCap: 0 }, { seat: 1 })
  bot.act(g)
  assert.ok(g.towers.some(t => t.i === oldI), 'bot did not sell the garrison')
  assert.equal(slotSummary({ used: 12, cap: 20, queued: 2 }), '12/20 · 2 queued')
  assert.equal(slotSummary({ used: 2, cap: 5 }), '2 / 5')
})

test('both Sunken Road and Ferry Bell pads work for one builder and shared slots', () => {
  for (const depth of [4, 8]) {
    const g = reach(depth, 7)
    delete g.buildingShares // Old unrestricted team pool fixture
    g.gold = 120
    for (const [seat, type] of [[1, -1], [2, 0], [3, 1]])
      assert.equal(play(g, { kind: 'deploy', type }, seat), undefined)
    const builder = g.party.find(p => p.player === 1)
    for (const local of [START + 13 - 2 * W, START + 22 + 2 * W]) {
      const i = tile(g, depth, local)
      standNear(g, builder, i)
      assert.equal(play(g, { kind: 'build', i }, 1), undefined, `depth ${depth} pad ${local}`)
    }
    assert.equal(act1TeamUsage(g).used, 2)
    assert.equal(act1TeamUsage(g).cap, 2)
    const third = buildableNear(g, 8, 8)
    void third
  }
})


test('shutter changes and repeated boss phases preserve the current purse', () => {
  const lamp = reach(9, 7)
  lamp.gold = 42
  lamp.phase = 'play'
  lamp.wave = 0
  lamp.waveStart = 5
  lamp.tick = 10
  lamp.spawned = waveSize(lamp)
  lamp.units = []
  lamp.light.open = true
  step(lamp)
  assert.equal(lamp.wave, 1)
  assert.equal(lamp.gold, 42)
  lamp.phase = 'play'
  lamp.spawned = waveSize(lamp)
  lamp.units = []
  lamp.light.open = true
  lamp.tick += 10
  step(lamp)
  assert.equal(lamp.wave, 2)
  assert.equal(lamp.gold, 42)

  const boss = reach(10, 7)
  boss.gold = 37
  boss.phase = 'play'
  const pinWave = waves(boss).length - 3
  boss.wave = pinWave
  boss.waveStart = 5
  boss.tick = 10
  boss.spawned = waveSize(boss)
  boss.units = []
  boss.light.pins = [3, 3, 3]
  boss.light.resolved = true
  boss.light.repeat = true
  step(boss)
  assert.equal(boss.phase, 'plan')
  assert.equal(boss.wave, pinWave)
  assert.equal(boss.gold, 37)
  assert.equal(act1Battlefield(boss), true)
})

test('gates close the treasury before the checkpoint and camp opens Rime Cut once', () => {
  const g = reach(10, 7)
  g.gold = 90
  g.hp = 5
  const h = g.party[0]
  if (!h) assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
  const player = g.party[0]
  player.orders = [{ kind: 'build', i: tile(g, 10, START + 14), type: 0, planned: true }]
  const tower = { i: tile(g, 10, START + 15), type: 0, level: 0, spent: 10, owner: player.player, hp: 100, max: 100, building: 10, ready: 0 }
  g.towers.push(tower)
  g.light.pins = [0, 0, 0]
  g.light.resolved = true
  g.light.repeat = false
  g.wave = waves(g).length - 1
  g.phase = 'play'
  g.waveStart = 5
  g.tick = 10
  g.spawned = waveSize(g)
  g.units = []
  step(g)
  assert.ok(g.gates)
  assert.equal(g.gold, 0)
  assert.equal(player.orders.length, 0)
  assert.equal(tower.building, 0)
  assert.equal(checkpoints.get(g).gold, 0)
  assert.equal(play(g, { kind: 'returnCamp' }, 2), undefined)
  assert.equal(g.depth, 5)
  assert.equal(g.frontier, 10)
  assert.equal(g.gold, 0)
  for (const type of ['west', 'east']) assert.equal(play(g, { kind: 'scout', type }, 2), undefined)
  assert.equal(play(g, { kind: 'departGate', type: 'east' }, 2), undefined)
  assert.equal(play(g, { kind: 'returnCamp' }, 2), undefined)
  assert.equal(play(g, { kind: 'departGate', type: 'west' }, 2), undefined)
  assert.equal(g.depth, 5)
  assert.equal(g.outing, 'west')
  assert.equal(g.gold, 0)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('journey', 1, 7)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.gold, 0)
  assert.equal(restored.outing, 'west')
  assert.equal(restored.gates.east.visited, true)
  assert.equal(restored.gates.west.visited, true)

  const camp = reach(5, 7)
  camp.gold = 0
  assert.ok(camp.camp)
  const before = camp.gold
  camp.camp.winner = 1
  assert.equal(play(camp, { kind: 'finishCamp' }, 1), undefined)
  assert.equal(camp.frontier, 5)
  assert.equal(camp.gold, before)
  camp.gold = 0
  camp.camp.winner = 0
  assert.equal(play(camp, { kind: 'finishCamp' }, 1), undefined)
  assert.equal(camp.frontier, 6)
  assert.equal(camp.gold, nextGold(6))
  assert.equal(camp.area, 'ravine')
})


function freeBuildSite(g, occupied = new Set()) {
  for (let i = 0; i < g.width * 21; i++) {
    if (!buildableAt(g, i) || occupied.has(i)) continue
    if (g.towers.some(t => t.i === i)) continue
    if (g.party.some(h => h.orders?.some(o => o.kind === 'build' && o.i === i))) continue
    if ((g.blueprintJobs ?? []).some(j => j && j.i === i)) continue
    return i
  }
  throw new Error('No free build site')
}

function queueBuildings(g, player, count) {
  const h = g.party.find(p => p.player === player)
  const occupied = new Set()
  let accepted = 0
  for (let i = 0; i < g.width * 21 && accepted < count; i++) {
    if (!buildableAt(g, i) || occupied.has(i)) continue
    if (g.towers.some(t => t.i === i)) continue
    if (g.party.some(p => p.orders?.some(o => o.kind === 'build' && o.i === i))) continue
    if (typeof planPreview(g, i, 0, h) === 'string') continue
    const error = play(g, { kind: 'build', i, type: 0, queue: true }, player)
    if (error) continue
    occupied.add(i)
    accepted++
  }
  return accepted
}

test('new Journeys split each world limit by deployed seat, including heroes and zero shares', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.act1Slots = [2, ...Array(9).fill(0)]
  validate(c)
  configure(c)
  try {
    const g = fresh('journey', 1, 7)
    for (const seat of [1, 2, 3]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
    assert.deepEqual([1, 2, 3].map(seat => buildingCap(g, seat)), [1, 1, 0])
    const usage = buildingSlotUsage(g)
    assert.deepEqual(usage.rows.map(row => [row.seat, row.cap, row.used, row.free]), [
      [1, 1, 0, 1], [2, 1, 0, 1], [3, 0, 0, 0],
    ])
    assert.equal(usage.team.cap, 2)
    discover(g)
    g.gold = 100
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 3), 'Building limit reached')
    assert.equal(hasBuildingSlot(g, 3), false)
    assert.equal(buildingSlotError(g, 3), 'Building limit reached')
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), undefined)
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 2), undefined)
  } finally {
    configure(original)
  }
  // A zero total is a real budget: no seat can place anything.
  const z = structuredClone(original)
  z.wave.act1Slots = [0, ...Array(9).fill(0)]
  validate(z)
  configure(z)
  try {
    const g = fresh('journey', 1, 7)
    assert.equal(play(g, { kind: 'deploy', type: -1 }), undefined)
    discover(g)
    assert.equal(buildingCap(g, 1), 0)
    assert.equal(buildingSlotUsage(g).rows[0].cap, 0)
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }), 'Building limit reached')
  } finally {
    configure(original)
  }
})

test('7/7 blocks an eighth order at 7/20 while seat 2 builds and seat 3 stops at six', () => {
  const g = fresh('journey', 1, 7)
  for (const seat of [1, 2, 3]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  discover(g)
  g.gold = 1000
  assert.deepEqual([1, 2, 3].map(seat => buildingCap(g, seat)), [7, 7, 6])
  assert.equal(queueBuildings(g, 1, 7), 7)
  let usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.built, row.reserved, row.used, row.cap]), [
    [1, 0, 7, 7, 7], [2, 0, 0, 0, 7], [3, 0, 0, 0, 6],
  ])
  assert.deepEqual([usage.team.built, usage.team.reserved, usage.team.used, usage.team.cap], [0, 7, 7, 20])
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), 'Building limit reached')
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 2), undefined)
  assert.equal(buildingSlotUsage(g).team.used, 8)
  assert.equal(queueBuildings(g, 3, 6), 6)
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 3), 'Building limit reached')
  usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.used, row.cap]), [[1, 7, 7], [2, 1, 7], [3, 6, 6]])
  assert.equal(usage.team.used, 14)

  // Completion replaces each reservation once without changing either count.
  for (let n = 0; n < 1000 && g.towers.length < 14; n++) step(g)
  assert.equal(g.towers.length, 14)
  usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.built, row.reserved, row.used]), [
    [1, 7, 0, 7], [2, 1, 0, 1], [3, 6, 0, 6],
  ])
  assert.equal(usage.team.used, 14)
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), 'Building limit reached')

  // Selling frees the seat and team slot; cancellation releases a reservation.
  const sold = g.towers.find(t => t.owner === 1)
  g.phase = 'plan'
  assert.equal(play(g, { kind: 'sell', i: sold.i }, 1), undefined)
  assert.deepEqual([buildingSlotUsage(g).rows[0].used, buildingSlotUsage(g).team.used], [6, 13])
  const site = freeBuildSite(g)
  assert.equal(play(g, { kind: 'build', i: site, queue: true }, 1), undefined)
  assert.deepEqual([buildingSlotUsage(g).rows[0].reserved, buildingSlotUsage(g).team.reserved], [1, 1])
  assert.equal(play(g, { kind: 'stop' }, 1), undefined)
  assert.deepEqual([buildingSlotUsage(g).rows[0].used, buildingSlotUsage(g).team.used], [6, 13])
})

test('two simultaneous orders race for one eligible slot and takeover moves seat ownership', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.act1Slots = [3, ...Array(9).fill(0)]
  validate(c)
  configure(c)
  try {
    const g = fresh('journey', 1, 7)
    for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
    discover(g)
    g.gold = 100
    assert.deepEqual([1, 2].map(seat => buildingCap(g, seat)), [2, 1])
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), undefined)
    assert.equal(buildingSlotUsage(g).rows[0].free, 1)
    // Seat 1 has exactly one personal slot left; only one racing order may claim it.
    const first = play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1)
    const second = play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1)
    assert.equal([first, second].filter(error => error === undefined).length, 1)
    assert.equal([first, second].filter(error => error === 'Building limit reached').length, 1)
    assert.deepEqual([buildingSlotUsage(g).rows[0].used, buildingSlotUsage(g).team.used], [2, 2])
    // Seat 2 still has its own share and can claim the last world slot.
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 2), undefined)
    assert.equal(buildingSlotUsage(g).team.free, 0)
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 2), 'Building limit reached')
    // Takeover exchanges seats and queued work; the receiving seat owns the share.
    const before = buildingSlotUsage(g).rows.map(row => [row.seat, row.used, row.cap])
    const run = { game: g, bots: new Map([[2, null]]), sessions: new Set(), serial: 2, swaps: new Map(), names: new Map() }
    assert.equal(partyAction(run, 1, { kind: 'swapRole', target: 2, type: -1 }), undefined)
    const after = buildingSlotUsage(g).rows.map(row => [row.seat, row.used, row.cap])
    assert.deepEqual(after, [
      [1, before[1][1], 2], [2, before[0][1], 1],
    ])
    assert.equal(g.party.find(p => p.player === 1).type, -1)
    assert.equal(g.party.find(p => p.player === 2).type, -1)
  } finally {
    configure(original)
  }
})

test('a late join preserves accepted Worker orders above the new share', () => {
  const g = fresh('journey', 1, 7)
  for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  discover(g)
  g.gold = 1000
  assert.equal(queueBuildings(g, 1, 8), 8)
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 3), undefined)
  assert.equal(buildingSlotUsage(g).rows[0].excess, 1)
  const order = g.party[0].orders[0]
  assert.equal(hasBuildingSlot(g, 1, 1, order), true)
  assert.equal(hasBuildingSlot(g, 2, 1, order), false)
  assert.equal(hasBuildingSlot(g, 1, 1, { ...order }), false)
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }), 'Building limit reached')
  for (let n = 0; n < 500 && g.towers.length < 8; n++) step(g)
  assert.equal(g.towers.length, 8)
  assert.equal(buildingSlotUsage(g).team.reserved, 0)
  assert.equal(hasBuildingSlot(g, 1), false)
})

test('joining players can create excess over a share while departed towers still count for the team', () => {
  const g = fresh('journey', 1, 7)
  for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  discover(g)
  g.gold = 1000
  assert.equal(queueBuildings(g, 1, 8), 8)
  for (let n = 0; n < 500 && g.towers.length < 8; n++) step(g)
  assert.equal(g.towers.length, 8)
  assert.equal(buildingSlotUsage(g).rows[0].used, 8)
  // Seat 3 joins, splitting the world into 7, 7 and 6. Existing towers stay.
  assert.equal(play(g, { kind: 'deploy', type: -1 }, 3), undefined)
  let usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.used, row.cap, row.excess]), [
    [1, 8, 7, 1], [2, 0, 7, 0], [3, 0, 6, 0],
  ])
  assert.equal(usage.team.used, 8)
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), 'Building limit reached')
  // A seat that leaves keeps its towers counted against the world total.
  g.gold = 1000
  assert.equal(queueBuildings(g, 3, 1), 1)
  for (let n = 0; n < 200 && !g.towers.some(t => t.owner === 3); n++) step(g)
  assert.equal(g.towers.filter(t => t.owner === 3).length, 1)
  depart(g, 3)
  usage = buildingSlotUsage(g)
  assert.deepEqual(usage.rows.map(row => [row.seat, row.used, row.cap]), [[1, 8, 10], [2, 0, 10]])
  assert.equal(usage.team.used, 9, 'departed owner tower remains in the team total')
  assert.equal(usage.team.cap, 20)
  assert.equal(buildingSlotUsage(g).rows.some(row => row.seat === 3), false)
})

test('new slot rules survive save/reload, reject bad flags and reset on a fresh world', () => {
  const g = fresh('journey', 1, 7)
  for (const seat of [1, 2, 3]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
  discover(g)
  g.gold = 1000
  assert.equal(queueBuildings(g, 1, 2), 2)
  assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 2), undefined)
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('journey', 1, 99)
  assert.equal(restoreState(restored, snapshot), true)
  assert.equal(restored.buildingShares, 1)
  assert.deepEqual([1, 2, 3].map(seat => buildingCap(restored, seat)), [7, 7, 6])
  const before = buildingSlotUsage(g), after = buildingSlotUsage(restored)
  assert.deepEqual(after.rows.map(r => [r.seat, r.cap, r.built, r.reserved, r.used]),
    before.rows.map(r => [r.seat, r.cap, r.built, r.reserved, r.used]))
  assert.deepEqual([after.team.built, after.team.reserved, after.team.used], [
    before.team.built, before.team.reserved, before.team.used,
  ])
  for (const mutate of [
    b => { b.game.buildingShares = 2; b.checkpoint.buildingShares = 2 },
    b => { b.checkpoint.buildingShares = 2 },
    b => { delete b.game.buildingShares },
    b => { b.game.buildingShares = 1; b.checkpoint.buildingShares = 1; b.game.act1Economy = undefined },
  ]) {
    const bad = JSON.parse(JSON.stringify(snapshot))
    mutate(bad)
    assert.equal(restoreState(fresh('journey', 1, 7), bad), false)
  }
  // A fresh frontier clears orders and earlier garrisons from the count.
  onward(g)
  const next = buildingSlotUsage(g)
  assert.deepEqual([next.team.built, next.team.reserved, next.team.used], [0, 0, 0])
  assert.deepEqual(next.rows.map(r => [r.seat, r.cap]), [[1, 7], [2, 7], [3, 6]])
})

test('destruction in a new Journey releases the owner and team slot', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.act1Slots = [2, ...Array(9).fill(0)]
  validate(c)
  configure(c)
  try {
    const g = fresh('journey', 1, 7)
    for (const seat of [1, 2]) assert.equal(play(g, { kind: 'deploy', type: -1 }, seat), undefined)
    discover(g)
    g.gold = 100
    assert.equal(play(g, { kind: 'build', i: freeBuildSite(g), queue: true }, 1), undefined)
    for (let n = 0; n < 200 && !g.towers.length; n++) step(g)
    assert.equal(g.towers.length, 1)
    assert.equal(buildingSlotUsage(g).rows[0].used, 1)
    const tower = g.towers[0]
    tower.hp = 1
    const enemyI = freeBuildSite(g)
    g.next[enemyI] = tower.i
    g.units = [{ id: 501, type: 'raider', i: enemyI, to: enemyI, p: 0, hp: 100, max: 100, attack: 10, bite: 0, pause: 1e9 }]
    g.phase = 'play'
    g.wave = 0
    g.tick = g.waveStart = 5
    g.spawned = waveSize(g)
    step(g)
    assert.equal(g.towers.length, 0)
    assert.equal(buildingSlotUsage(g).team.used, 0)
    assert.equal(buildingSlotUsage(g).rows[0].used, 0)
    assert.equal(hasBuildingSlot(g, 1), true)
  } finally {
    configure(original)
  }
})
