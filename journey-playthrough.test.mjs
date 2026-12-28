import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, W, sectorStart, sectorEnd } from './public/game.js'
import { FIELD_H, WOODS, GREATWOOD_HEIGHT, GREATWOOD_WIDTH, GREATWOOD_KEEP } from './public/world.js'
import { GREATWOOD_MIDPOINT } from './public/greatwood-map.js'
import { waves } from './public/config.js'
import { nextForest } from './public/deep-wood.js'
import { createBot } from './balance/bot.mjs'
import { act } from './tests/helpers.mjs'
import { walkTo } from './tests/journey.mjs'
import { FORESTS } from './tests/forest.mjs'

// A single player, one live run. Only commands and normal 20 Hz ticks change it.
// Bound each objective separately so a missing trigger fails at the relevant site.
function playUntil(g, objective, limit, done, play) {
  for (let n = 0; !done(); n++) {
    if (n >= limit || g.phase === 'lost' || g.camp?.winner === 1)
      assert.fail(`${objective} after ${n} ticks: ${g.branch ?? g.area} ${g.phase}, wave ${g.wave + 1}, hearts ${g.hp}`)
    play(n)
    step(g)
  }
}

function deploy(g, type) {
  assert.equal(act(g, { kind: 'deploy', type }), undefined)
}

const areas = ['ravine', 'forest', 'ravine', 'ruins', 'camp', 'ravine', 'forest', 'ruins', 'forest', 'ravine']
const lights = ['rime', 'yard', 'ferry', 'lamp', 'rook']

function playRoad(g, bot, depth) {
  assert.equal(g.mode, 'journey')
  assert.equal(g.phase, 'plan')
  assert.equal(g.frontier, depth)
  assert.equal(g.depth, depth)
  assert.equal(g.area, areas[depth - 1])
  assert.equal(g.light?.location, lights[depth - 6])
  assert.equal(g.width, (depth + Number(depth >= 5)) * W)
  assert.equal(sectorStart(g), 10 * g.width)
  if (depth > 1) assert.equal(sectorEnd(g) + 1, sectorStart(g, depth - 1))
  if (depth <= 4) assert.equal(g.discovered, depth - 1)

  // Timberwatch switches to rifle controls. Leaving it or leaving Halyards
  // removes the Rifleman, so the next world requires a fresh deployment.
  if (depth === 5) {
    assert.ok(g.camp)
    assert.equal(g.party.length, 0)
  } else {
    if ([1, 6, 8].includes(depth)) {
      assert.equal(g.party.length, 0)
      deploy(g, depth === 8 ? 0 : -1)
      assert.equal(g.party[0].i, sectorEnd(g) - 2)
    } else {
      assert.ok(g.party[0].a >= W && g.party[0].a < 2 * W, 'start in the previous sector')
    }
    walkTo(g, sectorEnd(g) - (depth === 10 ? 2 : 4))
  }

  // A siege can end as soon as its Nexus falls. Defences must play the last wave.
  const defence = [1, 2, 3, 6, 7, 9].includes(depth)
  const finalWave = defence ? waves(g).length - 1 : 0
  let fought = false, walked = false, wonCamp = false
  playUntil(g, 'clear frontier ' + depth, 12000, () => g.frontier !== depth || g.gates, n => {
    // The bot issues finishCamp immediately once it sees the winning ticket count.
    if (g.camp?.winner === 0) wonCamp = true
    bot.act(g)
    if (!n && depth <= 4) assert.equal(g.discovered, depth, 'trigger discovery ' + depth)
    if (!n && depth === 5) assert.equal(g.party[0].a, 56, 'spawn at the east end of Timberwatch')
    if (g.phase === 'play' && g.wave >= finalWave) fought = true
    if (g.camp && g.party[0]?.a < W) walked = true
  })
  assert.ok(fought, 'fight through frontier ' + depth)
  if (depth === 5) assert.ok(walked && wonCamp, 'cross Timberwatch and win the ticket battle')
}

// Timberwatch occupies two blocks. Its muster point is five tiles in from
// the west edge, directly south of the two continuous forest boards.
const gate = 5 * W + 5
function checkNorthRoad(g, count) {
  assert.equal(g.width, 11 * W + 2 + count)
  assert.equal(g.continuation.approach, true)
  assert.equal(g.continuation.left + GREATWOOD_KEEP.col, gate)
  assert.equal(g.continuation.yOffset, count * GREATWOOD_HEIGHT + WOODS)
  assert.equal(g.height, count * GREATWOOD_HEIGHT + FIELD_H)
  assert.equal(sectorEnd(g), GREATWOOD_KEEP.row * g.width + gate)
  assert.ok(act(g, { kind: 'start' }), 'cannot skip the approach')
}

function playGreatwood(g) {
  assert.equal(g.branch, 'greatwood')
  assert.ok(g.savedCamp.rook.defeated)
  checkNorthRoad(g, 1)
  assert.equal(g.party[0].i, (g.continuation.yOffset + 10) * g.width + gate)
  const firstTower = g.towers.length
  const builder = () => createBot({ greatwoodStrategy: 'home' }, { role: -1 })
  const opening = builder()
  deploy(g, -1)
  assert.equal(act(g, { kind: 'move', i: sectorEnd(g) - 2 * g.width }), undefined)
  // Fortify the keep before entering the clearing.
  playUntil(g, 'build home defence', 1500, () => !g.gold && !g.party[0].destination,
    n => { if (n % 5 === 0) opening.act(g) })
  assert.ok(g.continuation.approach)
  deploy(g, 0)
  const mid = GREATWOOD_MIDPOINT.b * g.width + gate
  walkTo(g, mid)
  assert.ok(!g.continuation.approach)
  assert.equal(g.phase, 'play')
  const archer = createBot({}, { role: 0 })
  playUntil(g, 'hold the clearing', 6000, () => g.greatwood.phase === 'reveal', n => {
    if (n % 5) return
    if (g.units.some(u => u.task === 'bearer')) archer.act(g)
    else if (!g.party[0].destination && g.party[0].i !== mid) act(g, { kind: 'move', i: mid })
  })
  assert.ok(g.greatwood.holdBanked)
  deploy(g, -1)
  const field = builder()
  playUntil(g, 'survive to the siege', 24000, () => g.greatwood.siege.started, n => {
    if (g.wave < 7) {
      if (n % 5 === 0) field.act(g)
    } else if (n % 100 === 0) {
      // Reuse the layout instead of scoring every possible build each payout.
      for (const t of g.towers.slice(firstTower)) if (g.gold > 5) act(g, { kind: 'upgrade', i: t.i })
    }
  })
  assert.ok(g.greatwood.revealDone)
  // Bram can survive the march against the incoming columns. Take down
  // two towers to expose the Nexus while the keep holds on its own.
  deploy(g, 2)
  playUntil(g, 'break the shield and destroy the Nexus', 5000, () => g.greatwood.secured, n => {
    const h = g.party[0]
    if (n % 10 || h.respawn) return
    const siege = g.units.filter(u => u.siege)
    const target = siege.find(u => u.lane === 'centre') ?? siege.find(u => u.lane === 'south') ??
      siege.find(u => u.structure === 'Nexus')
    assert.ok(target)
    if (h.target !== target.id) act(g, { kind: 'attack', id: target.id })
    for (const slot of [1, 3, 2, 0]) if (h.points) act(g, { kind: 'learn', slot })
    if (h.target === target.id)
      for (const slot of [0, 1, 2, 3]) act(g, { kind: 'cast', slot, i: target.i, a: target.a, b: target.b })
  })
  assert.ok(g.greatwood.siege.towersDown >= 2)
}

function playWatch(g, { id, stateKey }) {
  assert.equal(nextForest(g)?.id, id)
  if (id === 'three-watches') {
    const { a, b } = g.party[0]
    step(g)
    checkNorthRoad(g, 2)
    assert.deepEqual([g.party[0].a, g.party[0].b], [a, b + GREATWOOD_HEIGHT])
  } else {
    assert.equal(act(g, { kind: 'departGate', type: id }), undefined)
    assert.deepEqual([g.width, g.height], [GREATWOOD_WIDTH, GREATWOOD_HEIGHT])
    assert.equal(sectorEnd(g), GREATWOOD_KEEP.row * g.width + GREATWOOD_KEEP.col)
    assert.equal(g.party[0].i, sectorEnd(g) - 2)
  }
  assert.equal(g.branch, id)
  assert.equal(g.party[0].player, 1)
  assert.equal(g[stateKey].secured, false)
  walkTo(g, sectorEnd(g))
  assert.ok(!g.continuation?.approach)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }), undefined)
  const bot = createBot({ towerWeights: [1, 1, 1], diversity: 0.3 }, { role: -1 })
  playUntil(g, 'secure ' + id, 25000, () => g[stateKey].secured, () => bot.act(g))
  assert.ok(g.cleared && g.hp > 0)
  assert.equal(g.wave, waves(g).length - 1, id + ' reached the final wave')
}

test('complete Journey from the Ravine to Gathering Storm (Easy, seed 1)', () => {
  const g = fresh('journey', 1, 1, 'easy')
  const bot = createBot()
  for (let depth = 1; depth <= areas.length; depth++) playRoad(g, bot, depth)
  if (!g.branch) step(g)
  playGreatwood(g)
  for (const forest of FORESTS.slice(1)) playWatch(g, forest)
  assert.equal(g.gatheringStorm.phase, 'completed')
  assert.equal(nextForest(g), undefined)
})
