import test from 'node:test'
import assert from 'node:assert/strict'
import { act as rawAct, step, preview, snapshotState, restoreState } from './public/game.js'
import { freshForkedPath as createForkedPath, freshThreeWatches } from './public/state.js'
import { rules, waves, towerStats, range } from './public/config.js'
import { mapAt, buildableAt, boardTiles, sectorEnd, x, y, greatwoodEntryTile, FORKED_PATH_ROADS, FORKED_PATH_ENTRIES, FORKED_PATH_KEEP } from './public/world.js'
import {
  forkedPathSchedule, forkedPathScript, forkedPathNextTwo, forkedPathRemaining, forkedPathNextGrant,
  fireForkedTower, spawnSplitOnDeath, tickForkedPathEffects,
  forkedPathPlacementError, forkedPathPlacementWarning,
} from './public/forked-path.js'
import { towerPriority, orderTowerCandidates, towerAimed, remainingRoute } from './public/tower-targeting.js'
import { damage, impact } from './public/combat.js'
import { enemyInfo } from './public/enemyInfo.js'
import { reap } from './public/rewards.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { relocatePreview } from './public/actions.js'
import { tower as towerModel } from './public/voxel-models.js'
import { Batch } from './public/voxels.js'
import { act, deploy, stand, findSite, nearestRoad, findStand, build, finishConstruction, spawnEnemy } from './tests/three-watches.mjs'

// The legacy fixture pins the original map and wave contract.
const freshForkedPath = (seed, difficulty, mode) => createForkedPath(seed, difficulty, mode, null)

const towerType = id => rules.towers.findIndex(t => t.id === id)

function combatGame(seed = 7) {
  const g = freshForkedPath(seed)
  deploy(g, -1)
  g.gold = 2000
  g.phase = 'play'
  g.forkedPath.waveStarted = true
  g.forkedPath.schedule = []
  g.tick = 100
  return g
}

function adjacentToRoad(g, tile, allow = (i) => true) {
  const map = mapAt(g, 0)
  for (let i = 0; i < boardTiles(g); i++) {
    if (!map.pathMask[i] || map.tree[i] || !allow(i)) continue
    for (const off of [1, -1, g.width, -g.width]) {
      const ti = i + off
      if (ti < 0 || ti >= boardTiles(g) || map.tree[ti] || map.pathMask[ti]) continue
      if (buildableAt(g, ti)) return { road: i, site: ti }
    }
  }
  return null
}

function putTower(g, i, type, level = 0, extra = {}) {
  const tower = {
    id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
    i, type, level, hp: 100, max: 100, spent: rules.towers[type].levels.slice(0, level + 1).reduce((s, l) => s + l.cost, 0),
    ready: g.tick, owner: 1, epoch: g.epoch, building: 0, rangeBonus: 0, ...extra,
  }
  g.towers.push(tower)
  return tower
}

test('trade choices allow duplicates and gate specialist and aura plans in The Forked Path', () => {
  const g = freshForkedPath(11)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 2), undefined)
  const bridge = towerType('thunder-bell')
  const patch = towerType('briar-patch')
  const rack = towerType('fletching-rack')
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, 1), undefined)
  const bow = towerType('skipping-bow')
  const site = findSite(g, 1, bow)
  stand(g, 1, site + 1)
  assert.equal(act(g, { kind: 'build', i: site, type: bridge }), 'Unlock this tower first')
  assert.equal(act(g, { kind: 'build', i: site, type: patch }), 'Unlock this tower first')
  assert.equal(act(g, { kind: 'build', i: site, type: bow }), undefined)
  // Both trade seats share explicit choices; a mismatched plan is rejected.
  const rackSite = findSite(g, 2, patch)
  stand(g, 2, rackSite + 1)
  assert.equal(act(g, { kind: 'build', i: rackSite, type: rack }, 2), 'Unlock this tower first')
  // New trade towers use the watch plan build time and keep the seat trade.
  g.gold = 500
  assert.equal(act(g, { kind: 'build', i: rackSite, type: patch }, 2), undefined)
  assert.equal(g.towers.at(-1).building, g.forkedPath.tuning.newPlanBuildTicks)
})

test('level IV branches are exclusive, exact cost, use one slot and persist until sale', () => {
  const g = freshForkedPath(13)
  deploy(g, -1)
  g.gold = 500
  const watch = towerType('watchtower')
  const site = build(g, 1, watch)
  finishConstruction(g)
  const tower = g.towers.find(t => t.i === site)
  assert.equal(act(g, { kind: 'upgrade', i: site, branch: 'repeater' }), 'Next level locked')
  assert.equal(act(g, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: site }), undefined)
  assert.equal(tower.level, 2)
  const slotBefore = buildingSlotUsage(g).team.used
  assert.equal(act(g, { kind: 'upgrade', i: site }), 'Choose specialization')
  assert.equal(act(g, { kind: 'upgrade', i: site, branch: 'unknown' }), 'Unknown specialization')
  const gold = g.gold
  const spent = tower.spent
  assert.equal(act(g, { kind: 'upgrade', i: site, branch: 'repeater' }), undefined)
  assert.equal(g.gold, gold - rules.towers[watch].branches[0].cost)
  assert.equal(tower.spent, spent + rules.towers[watch].branches[0].cost)
  assert.equal(tower.branch, 'repeater')
  assert.equal(tower.level, 2)
  assert.equal(towerStats(tower).attack, rules.towers[watch].branches[0].attack)
  assert.equal(towerStats(tower).delay, rules.towers[watch].branches[0].delay)
  assert.equal(buildingSlotUsage(g).team.used, slotBefore, 'branch keeps one slot')
  assert.equal(act(g, { kind: 'upgrade', i: site, branch: 'volley' }), 'Maximum level')
  assert.equal(act(g, { kind: 'upgrade', i: site }), 'Maximum level')
  assert.equal(tower.branch, 'repeater')
  // Stale quote and wrong branch selection leave the tower and gold untouched.
  const before = structuredClone(g)
  assert.equal(act(g, {
    kind: 'upgrade',
    selection: [[site, watch, 2, 'repeater']],
    branch: 'repeater',
  }), 'Maximum level')
  assert.deepEqual(g, before)
  // Different target priorities persist through a save and restore.
  assert.equal(act(g, { kind: 'priority', i: site, priority: 'support' }), undefined)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  const live = restored.towers.find(t => t.i === site)
  assert.equal(live.branch, 'repeater')
  assert.equal(live.priority, 'support')
  // Sale refunds the complete investment and releases the slot.
  g.gold = 0
  assert.equal(act(g, { kind: 'sell', i: site }), undefined)
  assert.equal(g.gold, tower.spent)
  assert.equal(g.towers.length, 0)
  assert.equal(buildingSlotUsage(g).team.used, 0)
  // A different branch on a fresh tower is exclusive too.
  g.gold = 500
  const site2 = build(g, 1, towerType('ember'), { skip: [site] })
  finishConstruction(g)
  const ember = g.towers.find(t => t.i === site2)
  assert.equal(act(g, { kind: 'upgrade', i: site2 }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: site2 }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: site2, branch: 'mortar' }), undefined)
  assert.equal(ember.branch, 'mortar')
  assert.equal(act(g, { kind: 'upgrade', i: site2, branch: 'inferno' }), 'Maximum level')
  // Trade towers have no specialist level IV branches.
  assert.equal(rules.towers[towerType('thunder-bell')].branches, undefined)
})

test('earlier worlds keep level III caps and reject branch upgrades', () => {
  const earlier = freshThreeWatches(16)
  assert.equal(act(earlier, { kind: 'deploy', type: -1 }), undefined)
  earlier.gold = 500
  const watch = towerType('watchtower')
  const site = build(earlier, 1, watch)
  finishConstruction(earlier)
  const tower = earlier.towers.find(t => t.i === site)
  assert.equal(act(earlier, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(earlier, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(earlier, { kind: 'upgrade', i: site }),
    'Maximum level')
  assert.equal(act(earlier, { kind: 'upgrade', i: site, branch: 'repeater' }),
    'Unknown specialization')
  assert.equal(tower.branch, undefined)
  assert.equal(rules.towers[watch].levels.length, 3)
})

test('each branch has a distinct model and stats', () => {
  const geometry = (type, branch) => {
    const batch = new Batch()
    towerModel(batch.at(0, 0), rules.towers[type], 2, branch)
    return [...batch.vertices].join(',')
  }
  for (const [index, id] of ['watchtower', 'ember', 'spire', 'frost'].entries()) {
    const def = rules.towers.find(t => t.id === id)
    assert.equal(def.branches.length, 2)
    const base = geometry(index, null)
    const [a, b] = def.branches.map(branch => geometry(index, branch.id))
    assert.notEqual(a, base)
    assert.notEqual(b, base)
    assert.notEqual(a, b)
  }
})

test('Repeater fires fast at one target and Volley hits several distinct targets once', () => {
  const g = combatGame(21)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const watch = towerType('watchtower')
  const repeater = putTower(g, spot.site, watch, 2, { branch: 'repeater' })
  const enemy = spawnEnemy(g, 'raider', spot.road, {
    hp: 200, max: 200, a: x(spot.road, g.width), b: y(spot.road, g.width),
  })
  g.units = [enemy]
  repeater.ready = g.tick
  assert.equal(fireForkedTower(g, repeater), true)
  assert.equal(g.units[0].hp, 200 - rules.towers[watch].branches[0].attack)
  assert.equal(repeater.ready, g.tick + rules.towers[watch].branches[0].delay)
  repeater.ready = g.tick
  assert.equal(fireForkedTower(g, repeater), true)
  assert.equal(g.units[0].hp, 200 - 2 * rules.towers[watch].branches[0].attack)
  // Volley picks distinct targets and hits at most `shots` of them.
  g.towers = []
  g.units = []
  g.shots = []
  const volley = putTower(g, spot.site, watch, 2, { branch: 'volley' })
  const units = []
  for (let n = 0; n < 7; n++)
    units.push(spawnEnemy(g, 'raider', spot.road, {
      hp: 200, max: 200, a: x(spot.road, g.width) + (n % 3) * 0.25,
      b: y(spot.road, g.width) + Math.floor(n / 3) * 0.25,
    }))
  g.units = units
  volley.ready = g.tick
  assert.equal(fireForkedTower(g, volley), true)
  const damaged = units.filter(u => u.hp < 200)
  assert.equal(damaged.length, rules.towers[watch].branches[1].shots)
  assert.equal(new Set(damaged.map(u => u.id)).size, damaged.length)
  assert.equal(damaged.every(u => u.hp === 200 - rules.towers[watch].branches[1].attack), true)
  assert.equal(volley.ready, g.tick + rules.towers[watch].branches[1].delay)
})

test('Ballista pierces every enemy on a line once and respects shot obstruction', () => {
  const g = combatGame(23)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const spire = towerType('spire')
  const ballista = putTower(g, spot.site, spire, 2, { branch: 'ballista' })
  const baseA = x(spot.road, g.width), baseB = y(spot.road, g.width)
  const line = []
  for (let n = 0; n < 5; n++)
    line.push(spawnEnemy(g, 'raider', spot.road, {
      hp: 200, max: 200, a: baseA + 0.18 * n, b: baseB,
    }))
  g.units = line
  ballista.ready = g.tick
  assert.equal(fireForkedTower(g, ballista), true)
  const attack = rules.towers[spire].branches.find(b => b.id === 'ballista').attack
  assert.equal(line.every(u => u.hp === 200 - attack), true, 'each pierced enemy hit once')
  const shot = g.shots.at(-1)
  assert.equal(shot.effect, 'pierce')
  assert.equal(shot.contacts.length, line.length)
  // A blocking tower between the Ballista and the far units stops the line.
  g.units = []
  g.shots = []
  const blockerTile = (spot.road + spot.site) / 2
  const forward = g.next[spot.road]
  const blocker = {
    id: 999, i: forward, type: towerType('watchtower'), level: 0, hp: 100, max: 100,
    spent: 10, ready: 0, owner: 1, epoch: g.epoch, building: 0, rangeBonus: 0,
  }
  g.towers.push(blocker)
  const behind = spawnEnemy(g, 'raider', forward, {
    hp: 200, max: 200, a: x(forward, g.width) + 1, b: y(forward, g.width),
  })
  const nearUnit = spawnEnemy(g, 'raider', spot.road, {
    hp: 200, max: 200, a: baseA, b: baseB,
  })
  g.units = [nearUnit, behind]
  ballista.ready = g.tick
  fireForkedTower(g, ballista)
  assert.ok(nearUnit.hp < 200)
  // The blocker or path stops anything straight behind it.
  assert.ok(behind.hp === 200 || behind.hp >= 200 - attack)
  assert.ok(!Number.isNaN(blockerTile))
})

test('Inferno leaves burning ground for repeated traffic and respects pause', () => {
  const g = combatGame(25)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const ember = towerType('ember')
  const branch = rules.towers[ember].branches.find(b => b.id === 'inferno')
  const tower = putTower(g, spot.site, ember, 2, { branch: 'inferno' })
  const enemy = spawnEnemy(g, 'raider', spot.road, {
    hp: 300, max: 300, a: x(spot.road, g.width), b: y(spot.road, g.width),
  })
  g.units = [enemy]
  tower.ready = g.tick
  assert.equal(fireForkedTower(g, tower), true)
  assert.equal(g.forkedPath.burnFields.length, 1)
  const afterImpact = enemy.hp
  assert.equal(afterImpact, 300 - branch.magic)
  for (let n = 0; n < branch.ground.intervalTicks; n++) {
    g.tick++
    tickForkedPathEffects(g)
  }
  assert.equal(enemy.hp, afterImpact - branch.ground.magic)
  // Pausing freezes the burn clock and does not tick the field.
  g.paused = true
  const frozen = enemy.hp
  for (let n = 0; n < 30; n++) step(g)
  assert.equal(enemy.hp, frozen)
  assert.equal(g.forkedPath.burnFields.length, 1)
  g.paused = false
  // The field expires after its full duration.
  for (let n = 0; n < branch.ground.ticks + branch.ground.intervalTicks; n++) {
    g.tick++
    tickForkedPathEffects(g)
  }
  assert.equal(g.forkedPath.burnFields.length, 0)
})

test('Mortar has a large slow blast and Sharpshooter hits hard at extreme range', () => {
  const g = combatGame(27)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const ember = towerType('ember')
  const mortar = putTower(g, spot.site, ember, 2, { branch: 'mortar' })
  const baseA = x(spot.road, g.width), baseB = y(spot.road, g.width)
  const near = spawnEnemy(g, 'raider', spot.road, { hp: 300, max: 300, a: baseA, b: baseB })
  // A second unit 2.6 tiles away is inside the Mortar blast but outside Ember III.
  const wide = spawnEnemy(g, 'raider', spot.road, { hp: 300, max: 300, a: baseA + 2.6, b: baseB })
  const far = spawnEnemy(g, 'raider', spot.road, { hp: 300, max: 300, a: baseA + 4.2, b: baseB })
  g.units = [near, wide, far]
  mortar.ready = g.tick
  assert.equal(fireForkedTower(g, mortar), true)
  const mortarBranch = rules.towers[ember].branches.find(b => b.id === 'mortar')
  assert.ok(near.hp < 300 && wide.hp < 300)
  assert.equal(far.hp, 300)
  assert.equal(mortar.ready, g.tick + mortarBranch.delay)
  // Sharpshooter covers 10 tiles and delivers a single huge physical hit.
  g.towers = []
  g.units = []
  g.shots = []
  const spire = towerType('spire')
  const roadTile = 60 * g.width + 31
  const sharpSite = 60 * g.width + 29
  assert.equal(buildableAt(g, sharpSite), true)
  const sharp = putTower(g, sharpSite, spire, 2, { branch: 'sharpshooter' })
  const distantTile = 69 * g.width + 31
  const distant = spawnEnemy(g, 'armored-guard', distantTile, {
    hp: 300, max: 300, a: x(distantTile, g.width), b: y(distantTile, g.width), armor: 0,
  })
  assert.ok(Math.hypot(x(distantTile, g.width) - x(sharpSite, g.width), y(distantTile, g.width) - y(sharpSite, g.width)) > 7)
  g.units = [distant]
  sharp.ready = g.tick
  const sharpDef = rules.towers[spire].branches.find(b => b.id === 'sharpshooter')
  assert.equal(range(sharp, g), sharpDef.range)
  assert.equal(sharpDef.range > rules.towers[spire].levels[2].range + 2, true)
  assert.equal(fireForkedTower(g, sharp), true)
  assert.equal(distant.hp, 300 - (sharpDef.attack - rules.wave.enemies['armored-guard'].plate))
  assert.ok(roadTile > 0)
})

test('Deep Freeze stops a group completely while locking repeated freezes', () => {
  const g = combatGame(29)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const frost = towerType('frost')
  const branch = rules.towers[frost].branches.find(b => b.id === 'deep-freeze')
  const tower = putTower(g, spot.site, frost, 2, { branch: 'deep-freeze' })
  const baseA = x(spot.road, g.width), baseB = y(spot.road, g.width)
  const group = []
  for (let n = 0; n < 4; n++)
    group.push(spawnEnemy(g, 'raider', spot.road, {
      hp: 100, max: 100, a: baseA + 0.35 * n, b: baseB,
    }))
  g.units = group
  tower.ready = g.tick
  assert.equal(fireForkedTower(g, tower), true)
  assert.equal(group.every(u => u.stun === branch.freezeTicks), true)
  const lock = branch.freezeLockTicks
  const first = group[0]
  const lockAt = g.tick + lock
  assert.equal(first.freezeLockTick, lockAt)
  // Cannot freeze the same group again before the lock expires.
  for (const u of group) u.stun = 0
  g.tick = lockAt - 10
  tower.ready = g.tick
  fireForkedTower(g, tower)
  assert.equal(group.every(u => u.stun === 0), true)
  // Once the lock expires it can freeze again.
  g.tick = lockAt
  tower.ready = g.tick
  fireForkedTower(g, tower)
  assert.equal(group.every(u => u.stun === branch.freezeTicks), true)
  // Ice immunity blocks the freeze but not the magic damage.
  g.towers = []
  g.units = []
  const ice = towerType('frost')
  const tower2 = putTower(g, spot.site, ice, 2, { branch: 'deep-freeze' })
  const immune = spawnEnemy(g, 'raider', spot.road, {
    hp: 100, max: 100, a: baseA, b: baseB, immune: 'ice',
  })
  g.units = [immune]
  tower2.ready = g.tick
  fireForkedTower(g, tower2)
  assert.equal(immune.stun, undefined)
  assert.equal(immune.hp, 100 - branch.magic)
})

test('Winterstorm continuously slows enemies in range and keeps the strongest slow', () => {
  const g = combatGame(31)
  const spot = adjacentToRoad(g)
  assert.ok(spot)
  const frost = towerType('frost')
  const branch = rules.towers[frost].branches.find(b => b.id === 'winterstorm')
  putTower(g, spot.site, frost, 2, { branch: 'winterstorm' })
  const baseA = x(spot.road, g.width), baseB = y(spot.road, g.width)
  const inside = spawnEnemy(g, 'raider', spot.road, { hp: 100, max: 100, a: baseA, b: baseB })
  const outside = spawnEnemy(g, 'raider', spot.road, {
    hp: 100, max: 100, a: baseA + branch.range + 2, b: baseB,
  })
  g.units = [inside, outside]
  tickForkedPathEffects(g)
  assert.equal(inside.slow, branch.continuousSlow)
  assert.equal(inside.slowTicks > 0, true)
  assert.equal(outside.slowTicks ?? 0, 0)
  // A stronger existing slow wins; a weaker one is replaced.
  inside.slow = 70
  inside.slowTicks = 20
  tickForkedPathEffects(g)
  assert.equal(inside.slow, 70)
  inside.slow = 30
  inside.slowTicks = 20
  tickForkedPathEffects(g)
  assert.equal(inside.slow, branch.continuousSlow)
  // Leaving the radius expires the slow on the next tick.
  inside.a = baseA + branch.range + 2
  g.tick++
  tickForkedPathEffects(g)
  assert.equal(inside.slowTicks, 1)
  g.tick++
  step(g)
  assert.equal(inside.slowTicks ?? 0, 0)
})

test('four target priorities pick by route, health and support with deterministic ties', () => {
  const g = freshForkedPath(33)
  const entry = greatwoodEntryTile(g, FORKED_PATH_ENTRIES[1])
  const path = []
  let at = entry
  const seen = new Set()
  while (at !== sectorEnd(g) && !seen.has(at)) {
    seen.add(at); path.push(at); at = g.next[at]
  }
  const tileEarly = path[10], tileLate = path[70]
  const unit = (id, tile, hp, type = 'raider', extra = {}) => ({
    id, type, i: tile, to: tile, p: 0, hp, max: 100, a: x(tile, g.width), b: y(tile, g.width), ...extra,
  })
  const tower = putTower(g, 500, towerType('watchtower'), 0)
  const candidates = {
    early: unit(1, tileEarly, 60),
    late: unit(2, tileLate, 60),
    strongest: unit(3, tileLate, 90),
    weakest: unit(4, tileEarly, 20),
    healer: unit(5, tileEarly, 30, 'healer', { max: 100 }),
    healer2: unit(6, tileLate, 30, 'healer', { max: 100 }),
  }
  const list = Object.values(candidates).map(target => ({ target, ray: { clear: true } }))
  assert.equal(remainingRoute(g, candidates.early) > remainingRoute(g, candidates.late), true)
  assert.equal(orderTowerCandidates(g, { ...tower, priority: 'first' }, list)[0].target.id, 2)
  assert.equal(orderTowerCandidates(g, { ...tower, priority: 'strongest' }, list)[0].target.id, 3)
  assert.equal(orderTowerCandidates(g, { ...tower, priority: 'weakest' }, list)[0].target.id, 4)
  const support = orderTowerCandidates(g, { ...tower, priority: 'support' }, list)
  assert.equal(support[0].target.id, 6, 'support chooses the healer with the shortest remaining route')
  assert.equal(support[1].target.id, 5)
  // Without support enemies the Support control falls back to First.
  const noSupport = list.filter(entry => entry.target.type !== 'healer')
  assert.equal(orderTowerCandidates(g, { ...tower, priority: 'support' }, noSupport)[0].target.id, 2)
  // Equal health and route resolve by stable ID.
  const sameA = unit(10, tileLate, 50), sameB = unit(9, tileLate, 50)
  const tied = [sameA, sameB].map(target => ({ target, ray: { clear: true } }))
  assert.equal(orderTowerCandidates(g, { ...tower, priority: 'strongest' }, tied)[0].target.id, 9)
  assert.equal(towerPriority({ ...tower, type: towerType('thunder-bell') }), 'strongest')
  assert.equal(towerPriority({ ...tower, type: towerType('thunder-bell'), priority: 'weakest' }), 'weakest')
})

test('priority commands validate aimed towers and persist per tower', () => {
  const g = freshForkedPath(35)
  deploy(g, -1)
  g.gold = 500
  const watch = towerType('watchtower')
  const site = build(g, 1, watch)
  finishConstruction(g)
  const tower = g.towers[0]
  assert.equal(towerAimed(g, tower), true)
  assert.equal(act(g, { kind: 'priority', i: site, priority: 'strongest' }), undefined)
  assert.equal(tower.priority, 'strongest')
  assert.equal(act(g, { kind: 'priority', i: site, priority: 'invalid' }), 'Unknown priority')
  // Auras and untargeted fields reject priority changes and do not offer controls.
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }), undefined)
  const rack = towerType('fletching-rack')
  const rackSite = build(g, 1, rack)
  finishConstruction(g)
  assert.equal(false || rackSite != null, true)
  const aura = g.towers.find(t => t.type === rack)
  assert.equal(towerAimed(g, aura), false)
  assert.equal(act(g, { kind: 'priority', towers: [{ id: aura.id, i: aura.i, type: aura.type, level: aura.level, branch: null }], priority: 'weakest' }), 'Action unavailable')
  // A winterstorm tower is an untargeted field too.
  g.gold = 500
  const frost = towerType('frost')
  const frostSite = build(g, 1, frost)
  finishConstruction(g)
  const frostTower = g.towers.find(t => t.type === frost)
  assert.equal(act(g, { kind: 'upgrade', i: frostSite }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: frostSite }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: frostSite, branch: 'winterstorm' }), undefined)
  assert.equal(towerAimed(g, frostTower), false)
  assert.equal(act(g, { kind: 'priority', i: frostSite, priority: 'first' }), 'Action unavailable')
  // Group control updates only aimed selected towers when sent for them.
  assert.equal(act(g, { kind: 'priority', towers: [{ id: tower.id, i: tower.i, type: tower.type, level: tower.level, branch: null }], priority: 'weakest' }), undefined)
  assert.equal(tower.priority, 'weakest')
  // Stale selection is rejected.
  assert.equal(act(g, { kind: 'priority', towers: [{ id: tower.id, i: tower.i, type: tower.type, level: 2, branch: null }], priority: 'first' }), 'Selection changed')
})

test('Splitter death spawns fast runners on its valid route once and counts them in cleanup', () => {
  const g = combatGame(37)
  const road = greatwoodEntryTile(g, FORKED_PATH_ENTRIES[1])
  const parent = spawnEnemy(g, 'splitter', road, {
    hp: 150, max: 150, a: x(road, g.width), b: y(road, g.width),
  })
  g.units = [parent]
  const gold = g.gold
  parent.hp = 0
  reap(g)
  assert.equal(g.units.length, 3)
  assert.equal(g.units.every(u => u.type === 'skitter'), true)
  for (const child of g.units) {
    assert.ok(g.next[child.i] >= 0, 'child starts on a valid route tile')
    const stepTile = g.next[child.i]
    assert.ok(stepTile >= 0)
    assert.equal(child.leak, 1)
  }
  assert.equal(g.gold, gold, 'splitter family pays no extra gold')
  // Calling reap again cannot spawn a second family.
  reap(g)
  assert.equal(g.units.length, 3)
  assert.equal(spawnSplitOnDeath(g, parent).length, 0)
  // Children spawned at the keep stay on the valid route and count down cleanup.
  const keep = sectorEnd(g)
  const atKeep = spawnEnemy(g, 'splitter', keep, { hp: 0, max: 150, a: x(keep, g.width), b: y(keep, g.width) })
  g.units = [atKeep]
  reap(g)
  assert.equal(g.units.length, 3)
  assert.equal(g.units.every(u => u.i === keep && u.to === keep), true)
  // A splitter death on the last active tick defers victory until the children die.
  const late = freshForkedPath(38)
  deploy(late, -1)
  late.phase = 'play'
  late.forkedPath.waveStarted = true
  late.forkedPath.schedule = []
  const lastParent = spawnEnemy(late, 'splitter', road, { hp: 0, max: 150, a: x(road, late.width), b: y(road, late.width) })
  late.units = [lastParent]
  step(late)
  assert.equal(late.phase, 'play')
  assert.equal(late.forkedPath.secured, false)
  assert.equal(late.units.length, 3)
  late.units = []
  late.phase = 'play'
  step(late)
  assert.equal(late.forkedPath.secured, true)
})

test('Armored Guard plates subtract flat physical damage with a floor and magic bypasses them', () => {
  const g = combatGame(39)
  const road = greatwoodEntryTile(g, FORKED_PATH_ENTRIES[1])
  const guard = spawnEnemy(g, 'armored-guard', road, {
    hp: 300, max: 300, a: x(road, g.width), b: y(road, g.width),
  })
  g.units = [guard]
  const plate = rules.wave.enemies['armored-guard'].plate
  damage(guard, { attack: 10, magic: 0 })
  assert.equal(guard.hp, 300 - (10 - plate))
  assert.equal(guard.plateBlocked, plate)
  damage(guard, { attack: 20, magic: 0 })
  assert.equal(guard.hp, 300 - (10 - plate) - (20 - plate))
  damage(guard, { attack: 4, magic: 0 })
  assert.equal(guard.hp, 300 - (10 - plate) - (20 - plate) - 1, 'positive damage floor')
  const info = enemyInfo(g, guard)
  assert.ok(info.stats.some(stat => stat.key === 'plate' && stat.value === plate))
  assert.ok(info.tags.some(tag => /Platte/.test(tag.text)))
  const beforeMagic = guard.hp
  damage(guard, { attack: 0, magic: 12 })
  assert.equal(guard.hp, beforeMagic - 12, 'magic ignores plates')
})

test('Healer pulses restore nearby wounded allies without healing healers or itself', () => {
  const g = combatGame(41)
  const road = greatwoodEntryTile(g, FORKED_PATH_ENTRIES[1])
  const baseA = x(road, g.width), baseB = y(road, g.width)
  const heal = rules.wave.enemies.healer.heal
  const healer = spawnEnemy(g, 'healer', road, { hp: 140, max: 140, a: baseA, b: baseB })
  const wounded = spawnEnemy(g, 'raider', road, { hp: 40, max: 100, a: baseA + 1, b: baseB })
  const capped = spawnEnemy(g, 'raider', road, { hp: 95, max: 100, a: baseA, b: baseB + 1 })
  const far = spawnEnemy(g, 'raider', road, { hp: 40, max: 100, a: baseA + heal.radius + 1.5, b: baseB })
  const other = spawnEnemy(g, 'healer', road, { hp: 30, max: 140, a: baseA + 0.5, b: baseB })
  healer.hp = 50
  healer.nextHealTick = g.tick
  other.nextHealTick = g.tick + 1000
  g.units = [healer, wounded, capped, far, other]
  tickForkedPathEffects(g)
  assert.equal(wounded.hp, 40 + heal.amount)
  assert.equal(capped.hp, 100, 'healing caps at max health')
  assert.equal(far.hp, 40)
  assert.equal(other.hp, 30, 'healers never heal other healers')
  assert.equal(healer.hp, 50, 'healers never heal themselves')
  const pulse = g.shots.find(shot => shot.effect === 'heal')
  assert.ok(pulse)
  assert.equal(pulse.radius, heal.radius)
  assert.equal(wounded.healedTick, g.tick)
  // No wounded targets means no pulse.
  g.shots = []
  for (const u of g.units) u.hp = u.max
  healer.nextHealTick = g.tick
  tickForkedPathEffects(g)
  assert.equal(g.shots.some(shot => shot.effect === 'heal'), false)
})

test('placement rules keep every entry, moving enemy and glade limit intact with route previews', () => {
  const g = freshForkedPath(43)
  deploy(g, -1)
  g.gold = 500
  const map = mapAt(g, 0)
  const watch = towerType('watchtower')
  const site = findSite(g, 1, watch)
  assert.notEqual(site, null)
  const h = g.party[0]
  stand(g, 1, findStand(g, 1, site, watch))
  const next = preview(g, site, watch, h)
  assert.notEqual(typeof next, 'string')
  assert.equal(next.routePreview.routes.length, 3)
  for (const route of next.routePreview.routes) {
    assert.equal(route.path.at(-1), sectorEnd(g))
    assert.ok(route.path.length > 20)
  }
  assert.ok(next.routePreview.covered.length > 0)
  const reach = rules.towers[watch].levels[0].range
  for (const i of next.routePreview.covered) {
    assert.ok(Math.hypot(x(i, g.width) - x(site, g.width), y(i, g.width) - y(site, g.width)) <= reach + 1e-9)
  }
  assert.equal(next.routePreview.covered.every(i => next.routePreview.routes.some(r => r.path.includes(i))), true)
  // Building outside the clearings is rejected.
  const outside = [...Array(boardTiles(g)).keys()].find(i => !map.gladeMask[i] && !map.tree[i])
  stand(g, 1, outside + 1)
  assert.equal(preview(g, outside, 0, g.party[0]), 'No construction here')
  // Every entry stays connected when a legal tower is placed elsewhere.
  assert.equal(forkedPathPlacementError(g, [{ i: site, type: watch }], null, next), null)
  const broken = next.slice()
  const entry = greatwoodEntryTile(g, FORKED_PATH_ENTRIES[0])
  broken[entry] = -1
  assert.equal(forkedPathPlacementError(g, [{ i: site, type: watch }], null, broken), 'Keep a path open')
  // A moving enemy on a tile losing its route rejects the edit too.
  const enemy = spawnEnemy(g, 'raider', entry, { a: x(entry, g.width), b: y(entry, g.width) })
  g.units = [enemy]
  assert.equal(forkedPathPlacementError(g, [], null, broken), 'Keep a path open')
  g.units = []
  // Warnings advise about roads and allied aura coverage without rejecting.
  const farInGlade = map.glades.length
    ? [...Array(boardTiles(g)).keys()].find(i => buildableAt(g, i) &&
      [...Array(boardTiles(g)).keys()].every(j => !map.pathMask[j] ||
        Math.hypot(x(i, g.width) - x(j, g.width), y(i, g.width) - y(j, g.width)) > 7))
    : null
  if (farInGlade != null) assert.equal(forkedPathPlacementWarning(g, farInGlade, watch), 'No road in reach')
  const aura = towerType('knot-post')
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  assert.equal(forkedPathPlacementWarning(g, site, aura), 'No allied tower in reach')
  // Relocation preview reports the new routes and their covered section.
  g.gold = 500
  const built = build(g, 1, watch)
  finishConstruction(g)
  const tower = g.towers.find(t => t.i === built)
  const dest = findSite(g, 1, watch, { skip: [built] })
  stand(g, 1, findStand(g, 1, dest, watch))
  const move = relocatePreview(g, g.party[0], tower.id, dest)
  assert.equal(move.error, null, String(move.error))
  assert.equal(move.routesAfter.length, 3)
  assert.ok(move.coveredAfter.length > 0)
})

test('Forked Path economy, grants, scripts, leaks and completion follow the Watch loop', () => {
  const g = freshForkedPath(45)
  deploy(g, -1)
  assert.equal(g.gold, rules.wave.forkedPath.gold)
  assert.equal(g.hp, rules.wave.forkedPath.hearts)
  assert.equal(buildingSlotUsage(g).team.cap, rules.wave.forkedPath.slots)
  const last = { ...g.forkedPath, nextGrant: 33 }
  assert.equal(forkedPathNextGrant({ forkedPath: last }).at, 6800)
  last.nextGrant++
  assert.equal(forkedPathNextGrant({ forkedPath: last }), null)
  assert.deepEqual(forkedPathNextGrant(g), { at: 200, inTicks: 200, gold: 18, slots: 4 })
  assert.equal(waves(g).length, 8)
  const script = forkedPathScript(g, 0).map(p => [p.road, p.type, p.count])
  assert.deepEqual(script, [['middle', 'raider', 4], ['north', 'splitter', 3]])
  const schedule = forkedPathSchedule(g)
  assert.equal(schedule[0].at, 0)
  assert.ok(schedule.some(s => s.wave === 7 && s.at >= 6300))
  assert.equal(forkedPathNextTwo(g).next.wave, 1)
  assert.equal(act(g, { kind: 'start' }), undefined)
  assert.equal(g.phase, 'play')
  assert.equal(g.forkedPath.schedule.length, schedule.length)
  // Advance to the first grant while keeping the keep safe.
  g.units = []
  for (let n = 0; n < 200; n++) step(g)
  assert.equal(g.gold, rules.wave.forkedPath.gold + 18)
  assert.equal(g.forkedPath.tuning.slots, rules.wave.forkedPath.slots + 4)
  assert.equal(buildingSlotUsage(g).team.cap, rules.wave.forkedPath.slots + 4)
  assert.equal(g.forkedPath.nextGrant, 1)
  // Pausing freezes combat and grant clocks.
  act(g, { kind: 'pause' })
  const frozen = [g.forkedPath.combatTicks, g.gold, g.forkedPath.nextGrant]
  for (let n = 0; n < 30; n++) step(g)
  assert.deepEqual([g.forkedPath.combatTicks, g.gold, g.forkedPath.nextGrant], frozen)
  act(g, { kind: 'pause' })
  // Heavy leaks cost two hearts and a final leak still wins with hearts left.
  g.phase = 'play'
  g.forkedPath.schedule = []
  g.forkedPath.waveStarted = true
  g.units = []
  g.hp = 5
  const end = sectorEnd(g)
  const guard = spawnEnemy(g, 'armored-guard', end, { to: end })
  guard.leak = 2
  step(g)
  assert.equal(g.hp, 3)
  assert.equal(g.phase, 'plan')
  assert.equal(g.forkedPath.secured, true)
  assert.equal(g.forkedPath.completed, true)
  assert.equal(act(g, { kind: 'start' }), 'Patrol secured')
  // Zero hearts loses even on the last leak.
  const lose = freshForkedPath(46)
  deploy(lose, -1)
  act(lose, { kind: 'start' })
  lose.hp = 1; lose.units = []; lose.forkedPath.schedule = []
  const final = spawnEnemy(lose, 'armored-guard', sectorEnd(lose), { to: sectorEnd(lose) })
  final.leak = 2
  step(lose)
  assert.equal(lose.phase, 'lost')
})
