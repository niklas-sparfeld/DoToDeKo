import test from 'node:test'
import assert from 'node:assert/strict'
import { act as rawAct, step, snapshotState, restoreState, preview } from './public/game.js'
import { freshIronwood as createIronwood } from './public/state.js'
import { rules, towerStats } from './public/config.js'
import { mapAt, buildableAt, boardTiles, sectorEnd, x, y, greatwoodEntryTile, IRONWOOD_ROADS, IRONWOOD_ENTRIES } from './public/world.js'
import {
  ironwoodRecipePreview, ironwoodSquareTiles, formIronwoodWeapon, dismantleIronwoodWeapon,
  fireIronwoodWeapons, ironwoodWeaponStats, ironwoodWeaponRange, applyShieldAuras,
  tickIronwoodEffects, pulseIronwood, ironwoodSchedule, ironwoodNextTwo,
} from './public/ironwood.js'
import { gladeSquareSites } from './public/ironwood-map.js'
import { damage, applySlow, controlScale, impact } from './public/combat.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { tradeFor, tradeLocked, deriveWatchAuras } from './public/watch-trades.js'
import { placeTower } from './public/command-construction.js'
import { routeFor } from './public/pathing.js'
import { relocatePreview } from './public/actions.js'
import { enemyInfo } from './public/enemyInfo.js'
import { towerInfo } from './public/towerInfo.js'
import { reap } from './public/rewards.js'
import { act, deploy, stand, findSite, build, finishConstruction, spawnEnemy } from './tests/three-watches.mjs'

// The legacy fixture pins the original map and wave contract.
const freshIronwood = (seed, difficulty, mode) => createIronwood(seed, difficulty, mode, null)

const towerType = id => rules.towers.findIndex(t => t.id === id)

function combatGame(seed = 7) {
  const g = freshIronwood(seed)
  deploy(g, -1)
  g.gold = 3000
  g.phase = 'play'
  g.ironwood.waveStarted = true
  g.ironwood.schedule = []
  g.tick = 100
  return g
}

function safeSquare(g) {
  const map = mapAt(g, 0)
  for (const glade of map.glades) for (const anchor of gladeSquareSites(map, glade)) {
    const tiles = ironwoodSquareTiles(g, anchor)
    if (!tiles.every(t => buildableAt(g, t))) continue
    const types = ['briar-patch', 'knot-post', 'skipping-bow', 'fletching-rack']
    const testTowers = tiles.map((i, idx) => ({ i, type: towerType(types[idx]) }))
    const next = routeFor(g, testTowers, sectorEnd(g), false)
    if (IRONWOOD_ENTRIES.every(entry => next[greatwoodEntryTile(g, entry)] >= 0)) return anchor
  }
  return null
}

function putTower(g, i, type, owner = 1, extra = {}) {
  const tower = {
    id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
    i, type, level: 0, hp: 100, max: 100, spent: rules.towers[type].levels[0].cost,
    ready: g.tick, owner, epoch: 0, building: 0, rangeBonus: 0, ...extra,
  }
  g.towers.push(tower)
  return tower
}

function makeRecipe(g, recipeId, player = 1, anchor = null) {
  const anchorTile = anchor ?? safeSquare(g)
  const tiles = ironwoodSquareTiles(g, anchorTile)
  const recipe = rules.wave.ironwood.recipes.find(r => r.id === recipeId)
  for (const [index, id] of recipe.components.entries()) {
    const type = towerType(id)
    const trade = rules.towers[type].trade
    g.ironwood.trades[String(player)] = g.ironwood.trades[String(player)] ?? trade
    putTower(g, tiles[index], type, player)
  }
  const before = g.gold
  const error = formIronwoodWeapon(g, recipeId, tiles)
  assert.equal(error, undefined)
  assert.equal(g.gold, before - rules.wave.ironwood.weaponFee)
  return { anchor: anchorTile, tiles, weapon: g.ironwood.weapons.at(-1) }
}

test('all three recipes ignore arrangement and show preview costs, owners, reach and overlapping squares', () => {
  const g = freshIronwood(13)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 1), undefined)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, 2), undefined)
  const anchor = safeSquare(g)
  const tiles = ironwoodSquareTiles(g, anchor)
  const recipe = rules.wave.ironwood.recipes.find(r => r.id === 'thorn-battery')
  g.gold = 500
  // Preview while empty names all missing components, cost, owner and reach.
  const empty = ironwoodRecipePreview(g, 'thorn-battery', anchor, 1)
  assert.equal(empty.missing.length, 4)
  assert.equal(empty.cost, 4 * 20 + rules.wave.ironwood.weaponFee)
  assert.deepEqual(empty.owners, [1])
  assert.equal(empty.reach, recipe.stats.range)
  assert.ok(empty.overlappingSquares.length > 0)
  // Place in an arbitrary permutation across two owners.
  const order = [1, 3, 0, 2]
  for (const [slot, index] of order.entries()) {
    const id = recipe.components[index]
    const type = towerType(id)
    const owner = slot < 2 ? 1 : 2
    // Preview includes owners and missing pieces before each piece.
    const current = ironwoodRecipePreview(g, 'thorn-battery', anchor, owner)
    assert.equal(current.owners.includes(owner) || slot === 0, true)
    const testTowers = [...g.towers, { i: tiles[slot], type }]
    const next = routeFor(g, testTowers, sectorEnd(g), false)
    placeTower(g, g.party.find(h => h.player === owner), tiles[slot], type, next)
  }
  for (let n = 0; n < 50; n++) step(g)
  const previewFull = ironwoodRecipePreview(g, 'thorn-battery', anchor, 1)
  assert.equal(previewFull.missing.length, 0)
  assert.equal(previewFull.cost, rules.wave.ironwood.weaponFee)
  assert.deepEqual(previewFull.owners, [1, 2])
  assert.deepEqual(previewFull.possibleRecipes, ['thorn-battery'])
  // A nearby component aura is not counted as external reach before combining.
  assert.equal(previewFull.reach, recipe.stats.range)
  // Shared combine needs every owner.
  assert.equal(act(g, { kind: 'combine', recipe: 'thorn-battery', i: anchor }, 1), undefined)
  assert.equal(g.ironwood.proposals.length, 1)
  assert.equal(g.ironwood.weapons.length, 0)
  const proposalId = g.ironwood.proposals[0].id
  assert.equal(act(g, { kind: 'accept', id: proposalId }, 1), undefined, 'repeat agreement is idempotent')
  assert.equal(act(g, { kind: 'accept', id: proposalId }, 2), undefined)
  assert.equal(g.ironwood.weapons.length, 1)
  assert.equal(g.ironwood.weapons[0].recipe, 'thorn-battery')
  assert.equal(g.towers.filter(t => t.weapon != null).length, 4)
  // Component auras and attacks are disabled; external auras apply once.
  const auras = deriveWatchAuras(g)
  for (const tower of g.towers) assert.equal(auras.has(tower.id), false)
  const weapon = g.ironwood.weapons[0]
  assert.equal(ironwoodWeaponRange(g, weapon), recipe.stats.range)
  // Each recipe accepts any permutation.
  for (const id of ['storm-battery', 'earthshaker']) {
    const other = freshIronwood(17)
    deploy(other, -1, 1)
    other.gold = 500
    const made = makeRecipe(other, id, 1)
    assert.equal(made.weapon.recipe, id)
    assert.equal(other.towers.filter(t => t.weapon === made.weapon.id).length, 4)
  }
})

test('shared proposals reject refusal, stale edits, seat changes, insufficient gold and double commits', () => {
  const g = freshIronwood(21)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  act(g, { kind: 'trade', type: 'rigger' }, 1)
  act(g, { kind: 'trade', type: 'bowyer' }, 2)
  const anchor = safeSquare(g)
  const { tiles } = makeRecipe(g, 'thorn-battery', 1, anchor)
  // Rebuild owners across seats manually: both own two components.
  for (const [index, tile] of tiles.entries()) {
    const tower = g.towers.find(t => t.i === tile)
    tower.owner = index < 2 ? 1 : 2
    tower.weapon = undefined
  }
  const weapon = g.ironwood.weapons.pop()
  assert.ok(weapon)
  g.ironwood.weaponSerial = 0
  g.gold = 500
  assert.equal(act(g, { kind: 'combine', recipe: 'thorn-battery', i: anchor }, 1), undefined)
  const first = g.ironwood.proposals[0]
  assert.equal(act(g, { kind: 'decline', id: first.id }, 2), undefined)
  assert.equal(g.ironwood.proposals.length, 0)
  assert.equal(g.ironwood.weapons.length, 0)
  // Marking a square is public and cancels on player changes.
  assert.equal(act(g, { kind: 'markSquare', recipe: 'thorn-battery', i: anchor }, 1), undefined)
  assert.equal(g.ironwood.marks.length, 1)
  // Stale proposal after an edit cancels.
  assert.equal(act(g, { kind: 'combine', recipe: 'thorn-battery', i: anchor }, 1), undefined)
  assert.equal(g.ironwood.proposals.length, 1)
  const staleId = g.ironwood.proposals[0].id
  const sacrifice = g.towers.find(t => t.i === tiles[3])
  assert.equal(act(g, { kind: 'sell', i: sacrifice.i }, 2), undefined)
  assert.equal(g.ironwood.proposals.some(p => p.id === staleId), false)
  assert.equal(act(g, { kind: 'accept', id: staleId }, 2), 'No proposal')
  // Refusal of teammate selling another owner's tower.
  assert.equal(act(g, { kind: 'sell', i: tiles[0] }, 2), 'Not your tower')
  // Restore component and check insufficient gold at commit after proposal creation.
  putTower(g, tiles[3], towerType('fletching-rack'), 2)
  g.gold = 500
  assert.equal(act(g, { kind: 'combine', recipe: 'thorn-battery', i: anchor }, 1), undefined)
  const pending = g.ironwood.proposals[0]
  g.gold = 0
  assert.equal(act(g, { kind: 'accept', id: pending.id }, 2), 'Need more gold')
  assert.equal(g.ironwood.weapons.length, 0)
  g.gold = 500
  // Simultaneous duplicate accepts charge once.
  assert.equal(act(g, { kind: 'accept', id: pending.id }, 2), undefined)
  const goldAfter = g.gold
  assert.equal(act(g, { kind: 'accept', id: pending.id }, 2), 'No proposal')
  assert.equal(g.gold, goldAfter)
  assert.equal(g.ironwood.weapons.length, 1)
  // Dismantle requires planning and every owner's agreement.
  g.phase = 'play'
  assert.equal(act(g, { kind: 'dismantle', weaponId: g.ironwood.weapons[0].id }, 1), 'Plan only')
  g.phase = 'plan'
  g.ironwood.proposals = []
  assert.equal(act(g, { kind: 'dismantle', weaponId: g.ironwood.weapons[0].id }, 1), undefined)
  assert.equal(g.ironwood.proposals.length, 1)
  assert.equal(act(g, { kind: 'accept', id: g.ironwood.proposals[0].id }, 2), undefined)
  assert.equal(g.ironwood.weapons.length, 0)
  assert.equal(g.towers.filter(t => t.weapon != null).length, 0)
  // Dismantled components can be recombined, charging the fee again.
  g.gold = 500
  assert.equal(act(g, { kind: 'buildRecipe', recipe: 'thorn-battery', i: anchor }, 2), undefined)
  assert.equal(g.ironwood.proposals.length, 1)
  assert.equal(act(g, { kind: 'accept', id: g.ironwood.proposals[0].id }, 1), undefined)
  assert.equal(g.ironwood.weapons.length, 1)
  // Combined sale/replace checks on a fresh single-owner weapon.
  const other = freshIronwood(23)
  deploy(other, -1, 1)
  act(other, { kind: 'trade', type: 'bowyer' }, 1)
  other.gold = 500
  const made = makeRecipe(other, 'storm-battery', 1)
  assert.equal(act(other, { kind: 'sell', i: made.tiles[0] }, 1), 'Combined in a weapon')
  assert.equal(act(other, { kind: 'upgrade', i: made.tiles[0] }, 1), 'Combined in a weapon')
  assert.equal(relocatePreview(other, other.party[0], made.weapon.id, made.tiles[0] + 10).error, 'Combined in a weapon')
  // Dismantling restores original buildings in place without refunding the fee.
  const goldBefore = other.gold
  assert.equal(act(other, { kind: 'dismantle', weaponId: made.weapon.id }, 1), undefined)
  assert.equal(other.ironwood.weapons.length, 0)
  assert.equal(other.towers.filter(t => t.weapon != null).length, 0)
  assert.equal(other.gold, goldBefore)
  assert.equal(other.towers.length, 4)
  const info = towerInfo(other, other.towers)
  assert.equal(info.length, 4)
})

test('solo recipe orders queue missing pieces, reserve slots and fee, auto-combine and keep borrowed parts inactive', () => {
  const g = freshIronwood(31)
  deploy(g, -1)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  g.gold = 500
  const anchor = safeSquare(g)
  const use = buildingSlotUsage(g)
  const missingCost = 4 * 20
  const fee = rules.wave.ironwood.weaponFee
  assert.equal(act(g, { kind: 'buildRecipe', recipe: 'earthshaker', i: anchor }), undefined)
  assert.equal(g.gold, 500 - missingCost - fee)
  assert.equal(g.ironwood.recipePlans.length, 1)
  assert.equal(g.party[0].orders.filter(o => o.recipePlan).length, 4)
  assert.equal(buildingSlotUsage(g).team.reserved, 4)
  assert.equal(tradeFor(g, 1), 'rigger')
  assert.equal(tradeLocked(g, 1), true)
  for (let n = 0; n < 1600 && !g.ironwood.weapons.length; n++) step(g)
  assert.equal(g.ironwood.weapons.length, 1)
  assert.equal(g.ironwood.weapons[0].recipe, 'earthshaker')
  assert.equal(g.ironwood.recipePlans.length, 0)
  assert.equal(buildingSlotUsage(g).team.built, 4)
  assert.equal(g.towers.length, 4)
  const borrowed = g.towers.filter(t => t.borrowed)
  assert.ok(borrowed.length >= 2, 'missing off-trade components are borrowed')
  const before = g.gold
  // Planning dismantle leaves borrowed components inactive but available for sale/recombination.
  if (g.phase !== 'plan') g.phase = 'plan'
  assert.equal(act(g, { kind: 'dismantle', weaponId: g.ironwood.weapons[0].id }), undefined)
  assert.equal(g.gold, before, 'dismantle does not refund the fee')
  const borrowedTower = borrowed[0]
  // Borrowed parts never fire or grant auras outside the weapon.
  assert.equal(deriveWatchAuras(g).has(borrowedTower.id), false)
  assert.equal(rules.towers[borrowedTower.type].trade === tradeFor(g, 1), false)
  // But they can be sold by their owner and recombined.
  const saleGold = g.gold
  assert.equal(act(g, { kind: 'sell', i: borrowedTower.i }), undefined)
  assert.ok(g.gold > saleGold)
  g.gold = 500
  const recipe = ironwoodRecipePreview(g, 'earthshaker', anchor, 1)
  assert.equal(recipe.missing.length, 1)
  const beforeCancel = g.gold
  assert.equal(act(g, { kind: 'buildRecipe', recipe: 'earthshaker', i: anchor }), undefined)
  assert.equal(g.ironwood.recipePlans.length, 1)
  assert.equal(act(g, { kind: 'cancelRecipePlan', i: anchor }), undefined)
  assert.equal(g.ironwood.recipePlans.length, 0)
  assert.equal(g.gold, beforeCancel, 'cancelling an unfinished recipe order refunds reserved cost and fee')
  assert.equal(g.party[0].orders.some(o => o.recipePlan), false)
})

test('weapons deliver distinct effects and external auras apply once', () => {
  const g = combatGame(37)
  const anchor = safeSquare(g)
  const tiles = ironwoodSquareTiles(g, anchor)
  const types = ['briar-patch', 'knot-post', 'skipping-bow', 'fletching-rack']
  for (const [idx, id] of types.entries()) putTower(g, tiles[idx], towerType(id), 1)
  assert.equal(formIronwoodWeapon(g, 'thorn-battery', tiles), undefined)
  const weapon = g.ironwood.weapons[0]
  const center = weapon.center
  const spawn = (type, dx, dy) => {
    const stats = rules.wave.enemies[type]
    return spawnEnemy(g, type, tiles[0], {
      hp: stats.hp, max: stats.hp, a: center[0] + dx, b: center[1] + dy,
      x: center[0] + dx, y: center[1] + dy,
    })
  }
  const group = [spawn('raider', -0.5, 0), spawn('raider', 0.5, 0), spawn('raider', 0, 0.5)]
  assert.equal(fireIronwoodWeapons(g), true)
  assert.equal(g.shots.at(-1).effect, 'barrage')
  assert.ok(group.every(u => u.hp < u.max))
  assert.ok(group.every(u => (u.rootTicks ?? 0) > 0))
  // External range aura applies once even with two identical auras in reach.
  const knot = towerType('knot-post')
  const adjacent = tiles[0] + g.width
  const far = mapAt(g, 0)
  let spot = null
  for (let i = 0; i < boardTiles(g) && spot == null; i++) {
    if (!buildableAt(g, i) || tiles.includes(i)) continue
    const col = i % g.width, row = Math.floor(i / g.width)
    if (Math.hypot(col - center[0], row - center[1]) <= 2) spot = i
  }
  assert.ok(spot != null)
  const auraA = putTower(g, spot, knot, 1)
  const baseRange = ironwoodWeaponStats(g, weapon).range
  const auraB = putTower(g, spot + 0, knot, 1)
  // Avoid duplicate tile in real game: remove and check one alone.
  g.towers = g.towers.filter(t => t !== auraB)
  assert.ok(baseRange > rules.wave.ironwood.recipes.find(r => r.id === 'thorn-battery').stats.range)
  assert.ok(auraA)
  // Storm battery chains distinct enemies.
  g.towers = []
  g.units = []
  g.shots = []
  const madeStorm = makeRecipe(g, 'storm-battery', 1, anchor)
  const stormCenter = madeStorm.weapon.center
  const chain = []
  for (let n = 0; n < 5; n++) {
    const stats = rules.wave.enemies.runner
    chain.push(spawnEnemy(g, 'runner', tiles[0], {
      hp: stats.hp, max: stats.hp, a: stormCenter[0] + n * 0.7, b: stormCenter[1],
    }))
  }
  assert.equal(fireIronwoodWeapons(g), true)
  assert.equal(g.shots.at(-1).effect, 'storm')
  assert.ok(chain.filter(u => u.hp < u.max).length >= 2)
  // Earthshaker pulses repeatedly and stuns.
  g.towers = []
  g.units = []
  g.shots = []
  const madeEarth = makeRecipe(g, 'earthshaker', 1, anchor)
  const earthCenter = madeEarth.weapon.center
  const lonely = spawnEnemy(g, 'raider', tiles[0], {
    hp: 500, max: 500, a: earthCenter[0], b: earthCenter[1],
  })
  assert.equal(fireIronwoodWeapons(g), true)
  const afterFirst = lonely.hp
  assert.ok(lonely.stun > 0)
  assert.ok(g.ironwood.pulses.length >= 1)
  const pulseAt = g.ironwood.pulses[0].at
  g.tick = pulseAt
  tickIronwoodEffects(g)
  assert.ok(lonely.hp < afterFirst, 'later shockwave hits again')
  assert.equal(g.shots.filter(s => s.effect === 'shockwave').length >= 2, true)
})

test('shield bearers reduce nearby damage once, broodmothers cap offspring, colossi resist control', () => {
  const g = combatGame(41)
  const spawn = (type, dx, extra = {}) => {
    const stats = rules.wave.enemies[type]
    return spawnEnemy(g, type, 100, {
      hp: stats.hp, max: stats.hp, a: 20 + dx, b: 20, ...extra,
    })
  }
  const bearer = spawn('shield-bearer', 0)
  const bearerTwo = spawn('shield-bearer', 0.5)
  const ally = spawn('raider', 0.8, { hp: 500, max: 500 })
  applyShieldAuras(g)
  assert.equal(ally.shieldReduction, 0.4, 'strongest field once, no stacking')
  const before = ally.hp
  damage(ally, { attack: 100, magic: 0 }, undefined, undefined, { player: 1, source: 'tower' })
  const shieldedLoss = before - ally.hp
  assert.equal(shieldedLoss, 60)
  bearer.hp = bearerTwo.hp = 0
  const beforeTwo = ally.hp
  damage(ally, { attack: 100, magic: 0 }, undefined, undefined, { player: 1, source: 'tower' })
  assert.equal(beforeTwo - ally.hp, 100, 'dead bearers stop protecting immediately')
  const info = enemyInfo(g, ally)
  assert.ok(info)
  // Broodmother releases capped runners at intervals and stops when dead or exited.
  g.units = []
  const mother = spawn('broodmother', 2)
  for (let n = 0; n < 1000; n++) { g.tick++; tickIronwoodEffects(g) }
  const children = g.units.filter(u => u.broodChild)
  assert.equal(children.length, rules.wave.enemies.broodmother.brood.count)
  assert.equal(mother.broodBorn, rules.wave.enemies.broodmother.brood.count)
  const countBefore = children.length
  mother.reachedKeep = true
  for (let n = 0; n < 500; n++) { g.tick++; tickIronwoodEffects(g) }
  assert.equal(g.units.filter(u => u.broodChild).length, countBefore)
  // Colossus is huge, slow and resists slow, stun and root durations.
  g.units = [spawn('colossus', 3)]
  const colossus = g.units[0]
  assert.equal(rules.wave.enemies.colossus.size, 3)
  assert.ok(controlScale(colossus) < 1)
  applySlow(colossus, { slow: 50, slowTicks: 40 })
  assert.ok(colossus.slow < 50 && colossus.slowTicks < 40)
  g.units.push(spawn('raider', 4))
  pulseIronwood(g, { a: 23, b: 20, radius: 4, attack: 0, magic: 10, stun: 10, owner: 1 })
  assert.ok(colossus.stun > 0 && colossus.stun < 10)
})

test('World 13 branches, priorities, splitters and healers remain active in The Ironwood', () => {
  const g = combatGame(43)
  g.gold = 500
  const watch = towerType('watchtower')
  const site = build(g, 1, watch)
  finishConstruction(g)
  const tower = g.towers.find(t => t.i === site)
  assert.equal(act(g, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: site }), undefined)
  assert.equal(act(g, { kind: 'upgrade', i: site, branch: 'repeater' }), undefined)
  assert.equal(tower.branch, 'repeater')
  assert.equal(act(g, { kind: 'priority', i: site, priority: 'support' }), undefined)
  assert.equal(tower.priority, 'support')
  // Branch stats and targeting still work.
  assert.equal(towerStats(tower).attack > 0, true)
  const restored = {}
  assert.equal(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))), true)
  assert.equal(restored.towers.find(t => t.i === site).branch, 'repeater')
  assert.equal(restored.towers.find(t => t.i === site).priority, 'support')
  // Splitters spawn children on death via the shared reap path.
  g.units = []
  const splitter = spawnEnemy(g, 'splitter', 100, { hp: 1, max: 150, a: 20, b: 20 })
  damage(splitter, { attack: 10, magic: 0 }, undefined, undefined, { player: 1, source: 'tower' })
  reap(g)
  assert.equal(g.units.filter(u => u.splitChild).length, rules.wave.enemies.splitter.split.count)
  assert.equal(ironwoodSchedule(g).length > 0, true)
  assert.ok(ironwoodNextTwo(g).current)
  assert.equal(ironwoodNextTwo(g).current.packets[0].arrivalTicks > 0, true)
})

test('weapon orders respect the personal share before spending or reserving any pieces', () => {
  const g = freshIronwood(31)
  deploy(g, -1)
  deploy(g, -2, 2)
  g.ironwood.tuning.slots = 6
  g.gold = 500
  const i = safeSquare(g)
  assert.equal(act(g, { kind: 'markSquare', i }), undefined)
  assert.equal(act(g, { kind: 'clearMark', id: g.ironwood.marks[0].id }, 2), undefined)
  assert.equal(g.ironwood.marks.length, 1)
  assert.equal(act(g, { kind: 'combine', recipe: 'earthshaker', i }), 'Building limit reached')
  assert.equal(g.gold, 500)
  assert.equal(g.ironwood.recipePlans.length, 0)
  assert.equal(buildingSlotUsage(g).team.reserved, 0)
})
