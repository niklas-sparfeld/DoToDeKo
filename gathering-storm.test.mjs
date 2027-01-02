import { preview, planPreview } from './public/command-construction.js'
import { createBot } from './balance/bot.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { step, snapshotState, restoreState } from './public/game.js'
import { freshGatheringStorm } from './public/state.js'
import { rules } from './public/config.js'
import {
  x, boardRow, boardTiles, mapAt, buildableAt, GATHERING_STORM_ROADS, greatwoodEntryTile, sectorEnd,
  formationPosition,
} from './public/world.js'
import {
  newGatheringStormState, inspectGatheringStormGroup, gatheringStormGroupRoute, gatheringStormRoundInfo,
  gatheringStormPendingUnits, gatheringStormSettled, isGatheringStormNewcomer,
} from './public/gathering-storm.js'
import { gladeSquareSites } from './public/gathering-storm-map.js'
import {
  ironwoodRecipePreview, formIronwoodWeapon, ironwoodSquareTiles, recipeState,
  ironwoodProposalSignature, applyShieldAuras,
} from './public/ironwood.js'
import { towerAimed } from './public/tower-targeting.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { enemyInfo } from './public/enemyInfo.js'
import { act, deploy, stand, findSite, build } from './tests/three-watches.mjs'

const STORM_ROADS = GATHERING_STORM_ROADS.map(road => road.id)
const SURPRISES = ['runner', 'armored-guard', 'healer', 'splitter', 'shield-bearer', 'broodmother', 'colossus', 'storm-giant']

function enterReveal(g) {
  for (const h of g.party) assert.equal(act(g, { kind: 'ready' }, h.player), undefined)
  return g.gatheringStorm.phase
}

function enterFight(g) {
  if (g.gatheringStorm.phase === 'plan') enterReveal(g)
  for (let n = 0; n < 120 && g.gatheringStorm.phase === 'reveal'; n++) step(g)
  assert.equal(g.gatheringStorm.phase, 'fight')
}

test('the splitters reinforce the opposite flank from the runners across both openings', () => {
  const openings = new Set()
  for (let seed = 1; seed <= 100; seed++) {
    const { schedule } = newGatheringStormState({ seed }).secret
    const runners = schedule[1].groups.find(group => group.type === 'runner')
    const splitters = schedule[3].groups.find(group => group.type === 'splitter')
    openings.add(runners.road)
    assert.equal(splitters.road, runners.road === 'left' ? 'right' : 'left')
  }
  assert.deepEqual(openings, new Set(['left', 'right']))
})

test('a Storm bot can plan from visible groups and hand its pending vote back to a player', () => {
  const g = freshGatheringStorm(7)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  const state = g.gatheringStorm
  const secret = state.secret
  const bot = createBot({}, { seat: 2 })
  Object.defineProperty(state, 'secret', { get() { assert.fail('private schedule read before lock') } })
  for (let n = 0; n < 3000 && !state.ready[2]; n++) {
    if (n % 10 === 0) bot.act(g)
    step(g)
  }
  assert.ok(g.towers.length)
  assert.equal(state.ready[2], true)
  assert.equal(act(g, { kind: 'unready' }, 2), undefined)
  assert.equal(act(g, { kind: 'startGatheringStorm' }, 1), undefined)
  assert.deepEqual(state.ready, { 1: true })
  Object.defineProperty(state, 'secret', { get() {
    assert.equal(state.phase, 'reveal')
    return secret
  } })
  assert.equal(act(g, { kind: 'ready' }, 2), undefined)
  assert.equal(state.phase, 'reveal')
  assert.deepEqual(snapshotState(g).checkpoint.gatheringStorm.secret, secret)
})

test('the visible starting army and seeded secret reinforcements stay separate and inspectable', () => {
  const g = freshGatheringStorm(7)
  deploy(g, -1, 1)
  const state = g.gatheringStorm
  assert.equal(state.phase, 'plan')
  assert.equal(state.army.length, 1, 'small visible starting army')
  const starting = state.army[0]
  assert.equal(starting.starting, true)
  assert.equal(starting.type, 'raider')
  const info = inspectGatheringStormGroup(g, starting.id)
  assert.equal(info.type, 'raider')
  assert.equal(info.count, starting.count)
  assert.equal(info.entry, starting.road)
  assert.equal(info.marchingOrder, starting.order)
  assert.ok(info.route.length > 0)
  assert.equal(info.route.at(-1), sectorEnd(g))
  assert.ok(STORM_ROADS.includes(info.entry))
  assert.ok(Array.isArray(info.abilities))
  const map = mapAt(g, 0)
  for (const unit of gatheringStormPendingUnits(g)) {
    const tile = Math.round(unit.b) * g.width + Math.round(unit.a)
    assert.equal(map.deploymentMask[tile], 1)
    assert.equal(formationPosition(g, starting, unit.unitIndex)[0], unit.a)
  }
  // Same seed reproduces the same private schedule; a different seed varies it.
  const same = freshGatheringStorm(7)
  const other = freshGatheringStorm(8)
  assert.deepEqual(same.gatheringStorm.secret, state.secret)
  assert.notDeepEqual(other.gatheringStorm.secret, state.secret)
  const schedule = state.secret.schedule
  assert.equal(schedule.length, gatheringStormRoundInfo(g).total)
  const seenTypes = new Set(state.army.map(group => group.type))
  const seenIds = new Set(state.army.map(group => group.id))
  for (const round of schedule) {
    assert.ok(round.groups.length > 0, 'round ' + round.round + ' adds groups')
    for (const group of round.groups) {
      assert.equal(seenIds.has(group.id), false)
      seenIds.add(group.id)
      seenTypes.add(group.type)
      assert.ok(STORM_ROADS.includes(group.road))
      assert.ok(group.rank >= 0 && group.rank < 4)
      assert.ok(Number.isFinite(group.offset))
      assert.ok(rules.wave.enemies[group.type])
    }
  }
  for (const type of SURPRISES) assert.ok(seenTypes.has(type), 'schedule contains ' + type)
  assert.ok(schedule.at(-1).final)
  assert.ok(schedule.at(-1).groups.some(group => group.type === 'storm-giant'))
  // Routes are recomputed after edits that touch the live maze.
  const routeBefore = gatheringStormGroupRoute(g, starting)
  const site = routeBefore.find(tile => buildableAt(g, tile))
  assert.ok(site != null, 'a live route tile is buildable in the glades')
  const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
    .map(([da, db]) => site + db * g.width + da)
    .filter(tile => tile >= 0 && tile < boardTiles(g) && !map.tree[tile] && tile !== site)
  const neighbor = neighbors.find(tile => !map.pathMask[tile]) ?? neighbors[0]
  assert.ok(neighbor != null, 'a stand tile exists beside the route')
  const h = g.party[0]
  Object.assign(h, { i: neighbor, to: neighbor, a: x(neighbor, g.width), b: boardRow(g, neighbor), destination: null })
  assert.equal(act(g, { kind: 'build', i: site, type: 0 }, 1), undefined)
  for (let n = 0; n < 800 && !(g.towers.some(tower => tower.i === site) && !g.towers.find(tower => tower.i === site).building); n++) step(g)
  assert.ok(g.towers.some(tower => tower.i === site), 'route-blocking tower completes in planning')
  const routeAfter = gatheringStormGroupRoute(g, starting)
  assert.ok(routeAfter.length > 0)
  assert.notDeepEqual(routeAfter, routeBefore)
})

test('readiness, committed edits, reveal, release spacing and round budget follow the round contract', () => {
  const g = freshGatheringStorm(13)
  deploy(g, -1, 1)
  deploy(g, -1, 2)
  const state = g.gatheringStorm
  // An edit clears every ready seat.
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 1), undefined)
  assert.equal(act(g, { kind: 'ready' }, 1), undefined)
  assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, 2), undefined)
  assert.deepEqual(state.ready, {})
  // Construction advances in untimed planning without passive gold.
  const gold = g.gold
  const site = findSite(g, 1, 0)
  assert.ok(site != null)
  stand(g, 2, site + 1)
  assert.equal(act(g, { kind: 'build', i: site, type: 0 }, 2), undefined)
  const tower = g.towers[0]
  const building = tower.building
  assert.ok(building > 0)
  for (let n = 0; n < 20; n++) step(g)
  assert.ok(g.towers[0].building < building, 'planning advances construction')
  assert.equal(g.gold, gold - rules.towers[0].levels[0].cost, 'planning pays no passive gold')
  assert.equal(gatheringStormSettled(g), false)
  // Ready seats wait for construction to settle, then commit atomically.
  assert.equal(act(g, { kind: 'ready' }, 1), undefined)
  assert.equal(act(g, { kind: 'ready' }, 2), undefined)
  assert.equal(state.phase, 'plan')
  for (let n = 0; n < 200 && state.phase === 'plan'; n++) step(g)
  assert.equal(state.phase, 'reveal')
  assert.equal(g.phase, 'play')
  assert.equal(gatheringStormRoundInfo(g).name, state.secret.schedule[0].name)
  assert.deepEqual(snapshotState(g).checkpoint.gatheringStorm.army, state.army)
  const announced = state.army.length
  assert.ok(state.newcomerIds.length > 0)
  assert.ok(state.army.filter(group => state.newcomerIds.includes(group.id))
    .every(group => isGatheringStormNewcomer(g, group)))
  assert.equal(gatheringStormPendingUnits(g).filter(unit => unit.newcomer).length,
    state.army.filter(group => state.newcomerIds.includes(group.id)).reduce((sum, group) => sum + group.count, 0))
  assert.equal(state.highlightUntil > g.tick, true)
  for (const check of [preview, planPreview])
    assert.equal(check(g, site + 2, 0, g.party[0]), 'Round locked')
  assert.equal(ironwoodRecipePreview(g, 'thorn-battery', site, 1).error, 'Round locked')
  // Reveal and fight reject build/sale/move/upgrade/targeting/combination edits.
  for (const command of [
    { kind: 'build', i: site + 2, type: 0 },
    { kind: 'sell', i: g.towers[0].i },
    { kind: 'upgrade', i: g.towers[0].i },
    { kind: 'priority', towers: [{ id: g.towers[0].id, i: g.towers[0].i, type: 0, level: 0 }], priority: 'support' },
    { kind: 'relocate', id: g.towers[0].id, i: site + 3 },
    { kind: 'combine', recipe: 'thorn-battery', i: ironwoodSquareTiles(g, 0)[0] },
    { kind: 'markSquare', recipe: 'thorn-battery', i: 0 },
    { kind: 'deploy', type: -1 },
  ]) assert.equal(act(g, command, 1), 'Round locked', command.kind)
  // Pause and inspection stay available.
  assert.equal(act(g, { kind: 'pause', paused: true }, 1), undefined)
  assert.equal(g.paused, true)
  const pausedTick = g.tick
  step(g)
  assert.equal(g.tick, pausedTick)
  assert.equal(act(g, { kind: 'pause', paused: false }, 1), undefined)
  // Reveal ends by itself and releases the augmented army with spacing.
  enterFight(g)
  assert.equal(state.phase, 'fight')
  const release = state.release.map(item => ({ at: item.at, road: item.road, unitIndex: item.unitIndex }))
  assert.equal(release.length, state.army.reduce((sum, group) => sum + group.count, 0))
  assert.ok(new Set(release.map(item => item.at)).size > 1, 'release ticks spread the formation')
  assert.ok(release.every((item, index) => index === 0 || item.at >= release[index - 1].at))
  const spawned = []
  for (let n = 0; n < 80 && spawned.length < 6; n++) {
    const before = g.units.length
    step(g)
    if (g.units.length > before) spawned.push(...g.units.slice(before).map(unit => ({ tick: g.tick, type: unit.type, group: unit.group, i: unit.i })))
  }
  assert.ok(spawned.length >= 2)
  assert.ok(new Set(spawned.map(unit => unit.tick)).size > 1, 'units release over separate ticks')
  const entryTiles = new Set(GATHERING_STORM_ROADS.map(road => greatwoodEntryTile(g, road.entry)))
  assert.ok(spawned.every(unit => entryTiles.has(unit.i)))
  assert.ok(spawned.every(unit => Number.isInteger(unit.group)))
  // No kill income during combat; resolve carries the same roster and grants once.
  const goldBeforeResolve = g.gold
  const heartsBefore = g.hp
  const rosterBefore = JSON.stringify(state.army)
  while (state.phase === 'fight' && state.release.length) step(g)
  for (const unit of g.units) unit.hp = 0
  g.units = g.units.filter(unit => unit.hp > 0)
  for (let n = 0; n < 10 && state.phase === 'fight'; n++) step(g)
  assert.equal(state.phase, 'plan')
  assert.equal(state.round, 1)
  assert.equal(g.phase, 'plan')
  assert.equal(JSON.stringify(state.army), rosterBefore, 'roster persists including leaked groups')
  assert.equal(g.gold, goldBeforeResolve + state.tuning.roundGold)
  assert.equal(state.roundCleared, 1)
  const goldAfterGrant = g.gold
  for (let n = 0; n < 100; n++) step(g)
  assert.equal(g.gold, goldAfterGrant, 'budget is granted once and planning has no passive income')
  assert.equal(g.hp, heartsBefore)
  assert.equal(gatheringStormRoundInfo(g).round, 2)
  assert.equal(gatheringStormRoundInfo(g).name, '')
  assert.equal(gatheringStormRoundInfo(g).id, '')
  assert.equal(buildingSlotUsage(g).scope.kind, 'gathering-storm')
})

test('pending proposals block locking until resolved and repeated ready clicks are idempotent', () => {
  const g = freshGatheringStorm(23)
  deploy(g, -1, 1)
  const state = g.gatheringStorm
  const proposalTiles = [0, 1, g.width, g.width + 1]
  state.proposals.push({
    id: 1, kind: 'combine', recipe: 'thorn-battery', tiles: proposalTiles,
    player: 1, owners: [1], approved: [], declined: [], phase: g.phase,
    signature: ironwoodProposalSignature(g, proposalTiles), cost: 30, createdAt: 0,
  })
  assert.equal(act(g, { kind: 'ready' }, 1), 'Resolve proposals')
  assert.equal(state.phase, 'plan')
  assert.equal(act(g, { kind: 'ready' }, 1), 'Resolve proposals')
  state.proposals = []
  assert.equal(act(g, { kind: 'ready' }, 1), undefined)
  assert.equal(state.phase, 'reveal')
  assert.equal(act(g, { kind: 'ready' }, 1), 'Round locked')
  assert.equal(act(g, { kind: 'unready' }, 1), 'Round locked')
})

test('all weapons, branches and targeting remain available during planning', () => {
  const g = freshGatheringStorm(29)
  deploy(g, -1, 1)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }, 1), undefined)
  g.gold = 500
  const map = mapAt(g, 0)
  let anchor = null
  for (const glade of map.glades) for (const candidate of gladeSquareSites(map, glade)) {
    const tiles = ironwoodSquareTiles(g, candidate)
    if (tiles?.every(tile => buildableAt(g, tile))) { anchor = candidate; break }
    if (anchor != null) break
  }
  assert.ok(anchor != null)
  const preview = ironwoodRecipePreview(g, 'thorn-battery', anchor, 1)
  assert.equal(preview.error, undefined)
  assert.equal(preview.missing.length, 4)
  const tiles = ironwoodSquareTiles(g, anchor)
  const recipe = rules.wave.ironwood.recipes.find(entry => entry.id === 'thorn-battery')
  for (const [index, id] of recipe.components.entries()) {
    const type = rules.towers.findIndex(tower => tower.id === id)
    g.towers.push({
      id: (g.towerSerial = (g.towerSerial ?? 0) + 1),
      i: tiles[index], type, level: 0, hp: 100, max: 100,
      spent: 20, ready: g.tick, owner: 1, epoch: 0, building: 0,
    })
  }
  const before = g.gold
  assert.equal(formIronwoodWeapon(g, 'thorn-battery', tiles), undefined)
  assert.equal(g.gold, before - rules.wave.gatheringStorm.weaponFee)
  assert.equal(recipeState(g).weapons.length, 1)
  const ordinary = { i: tiles[0] + 100, type: 2, level: 0, building: 0 }
  assert.equal(towerAimed(g, ordinary), true)
  assert.equal(act(g, { kind: 'dismantle', weaponId: recipeState(g).weapons[0].id }, 1), undefined)
  assert.equal(recipeState(g).weapons.length, 0)
})

test('boss leaks are fatal, escorts must be cleared, and shield aura protects without stacking', () => {
  const makeFinal = seed => {
    const g = freshGatheringStorm(seed)
    deploy(g, -1, 1)
    const state = g.gatheringStorm
    const final = state.secret.schedule.length - 1
    state.round = final
    state.budgetRound = final
    g.wave = final
    g.gold = 1000
    return g
  }
  const g = makeFinal(31)
  enterFight(g)
  const state = g.gatheringStorm
  // Wait for the whole formation to spawn so the boss and its escorts exist.
  for (let n = 0; n < 1200 && state.release.length; n++) step(g)
  const boss = g.units.find(unit => unit.type === 'storm-giant')
  assert.ok(boss)
  assert.equal(boss.boss, true)
  const escort = g.units.find(unit => unit !== boss && unit.type !== 'shield-bearer' &&
    Math.hypot(x(unit.i, g.width) - x(boss.i, g.width), boardRow(g, unit.i) - boardRow(g, boss.i)) < 40)
  assert.ok(escort)
  // Place a shielded ally in reach and apply the shared shield rule. Remove
  // other field bearers first so the boss is the chosen source.
  g.units = g.units.filter(unit => unit === boss || unit === escort ||
    !rules.wave.enemies?.[unit.type]?.shieldField)
  escort.i = boss.i
  escort.to = boss.to
  escort.p = boss.p
  applyShieldAuras(g)
  assert.ok(escort.shieldReduction > 0)
  assert.equal(escort.shieldedBy, boss.id)
  assert.equal(escort.shieldReduction, rules.wave.enemies['storm-giant'].shieldField.reduction)
  assert.equal(boss.shieldReduction, undefined, 'support units do not shield one another')
  // Two overlapping fields never stack: the strongest reduction applies once.
  const bearer = {
    id: ++g.serial, type: 'shield-bearer', i: boss.i, to: boss.to, p: 0,
    hp: 10, max: 10, attack: 1, road: 'center', wave: state.round, leak: 1,
  }
  g.units.push(bearer)
  applyShieldAuras(g)
  assert.equal(escort.shieldReduction, Math.max(
    rules.wave.enemies['storm-giant'].shieldField.reduction,
    rules.wave.enemies['shield-bearer'].shieldField.reduction,
  ))
  // A lethal boss leak ends the run even with hearts remaining.
  assert.ok(g.hp > 1)
  boss.reachedKeep = true
  step(g)
  assert.equal(g.hp, 0)
  assert.equal(g.phase, 'lost')

  // Killing the boss with escorts still alive does not end the round.
  const h = makeFinal(37)
  enterFight(h)
  const hs = h.gatheringStorm
  for (let n = 0; n < 1200 && hs.release.length; n++) step(h)
  const hBoss = h.units.find(unit => unit.type === 'storm-giant')
  assert.ok(hBoss)
  h.units = h.units.filter(unit => unit !== hBoss)
  step(h)
  assert.equal(hs.phase, 'fight')
  assert.equal(hs.secured, false)
  // Offspring are transient and count as living field units before resolution.
  const splitter = {
    id: ++h.serial, type: 'splitter', i: boss.i, to: boss.to, p: 0,
    hp: 0, max: 1, attack: 1, road: 'center', wave: hs.round, leak: 1, group: undefined,
  }
  h.units.push(splitter)
  step(h)
  assert.ok(h.units.some(unit => unit.splitChild), 'split offspring stay in combat')
  assert.equal(hs.phase, 'fight', 'live offspring block round resolution')
  assert.ok(h.units.every(unit => !hs.army.some(group => group.id === unit.group && unit.splitChild)))
  for (const unit of h.units) unit.hp = 0
  h.units = []
  hs.release = []
  step(h)
  assert.equal(hs.secured, true)
  assert.equal(hs.completed, true)
  assert.equal(hs.phase, 'completed')
  assert.equal(h.phase, 'plan')
  assert.ok(h.hp > 0)
})

test('reload resumes reveal and fight without duplicating money, units, reveals or schedules', () => {
  const g = freshGatheringStorm(41)
  deploy(g, -1, 1)
  assert.equal(act(g, { kind: 'ready' }, 1), undefined)
  const revealSnapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const revealRestored = {}
  assert.equal(restoreState(revealRestored, revealSnapshot), true)
  assert.equal(revealRestored.gatheringStorm.phase, 'reveal')
  assert.equal(revealRestored.gatheringStorm.army.length, g.gatheringStorm.army.length)
  for (let n = 0; n < 100 && g.gatheringStorm.phase === 'reveal'; n++) {
    step(g)
    step(revealRestored)
  }
  assert.equal(g.gatheringStorm.phase, 'fight')
  assert.equal(revealRestored.gatheringStorm.phase, 'fight')
  for (let n = 0; n < 80; n++) { step(g); step(revealRestored) }
  const snapshot = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = {}
  assert.equal(restoreState(restored, snapshot), true)
  const clone = structuredClone(g)
  for (let n = 0; n < 300; n++) { step(clone); step(restored) }
  const pick = game => ({
    tick: game.tick, hp: game.hp, phase: game.phase, gold: game.gold,
    round: game.gatheringStorm.round, statePhase: game.gatheringStorm.phase,
    release: game.gatheringStorm.release,
    units: game.units.map(unit => [unit.id, unit.type, unit.group, unit.i, unit.to, Math.round(unit.hp), +unit.p.toFixed(4)]),
    army: game.gatheringStorm.army,
    secret: game.gatheringStorm.secret,
  })
  assert.deepEqual(pick(restored), pick(clone))
  assert.equal(restored.gatheringStorm.secret.seed >= 0, true)
  assert.equal(JSON.stringify(snapshotState(g).checkpoint).includes('savedCamp'), false)
})
