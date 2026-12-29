import { isResonatorDetector } from './watch-trades.js'
import { watchTowerAura } from './watch-trades.js'
import { targetableUnit } from './invisible.js'
import { forestTuning } from './forest-tuning.js'
// World 14 · The Ironwood simulation module: wide forest waves, two-trade
// weapons, shield fields, broodmothers, colossi and shared recipe proposals.
import { availableGold, spendGold } from './gold.js'
import { rules, enemy, towerStats, range, heroStats } from './config.js'
import {
  x, y, position, boardTiles, boardHeight, sectorEnd, mapAt, worldCell, buildableAt,
  greatwoodKeepTile, greatwoodEntryTile, isIronwood, isGatheringStorm,
  IRONWOOD_ID, IRONWOOD_VERSION, IRONWOOD_ROADS, IRONWOOD_ENTRIES,
} from './world.js'
import { pushNotice } from './notices.js'
import { stepLength } from './pathing.js'
import { endpoints, muzzle } from './attack-ray.js'
import { damage, impact, applySlow, controlScale, controlTicks } from './combat.js'
import { isVisible } from './explore.js'
import { clearBuilderCombat } from './builder-health.js'
import { ironwoodSlotTotal } from './building-slots.js'
import {
  deriveWatchAuras, towerAuraBonus, towerDamageWithAura, towerDelayWithAura,
  isAuraTower, towerAura, towerAuraActive, isCombinedComponent, watchAuraCoverage,
  lockWatchTrades, towerTrade,
} from './watch-trades.js'
import {
  enemyImmune, fireWatchTower, fireOrdinaryWatchTower, applyRoot,
} from './three-watches.js'
import {
  chooseTowerCandidate, orderTowerCandidates, towerPriority, towerAimed, branchFor,
} from './tower-targeting.js'
import {
  forkedPathPlacementError, forkedPathPlacementWarning, forkedPathRoutePreview,
  forkedPathRoutes, spawnSplitOnDeath, tickForkedPathEffects,
} from './forked-path.js'
import { blankGreatwoodMask, GREATWOOD_MASK_CHARS } from './greatwood-map.js'

export const isRecipeWorld = g => isIronwood(g) || isGatheringStorm(g)
export const recipeState = g => isIronwood(g) ? g?.ironwood : isGatheringStorm(g) ? g?.gatheringStorm : null
export const ironwoodTuning = g => forestTuning(g, 'ironwood')
export const ironwoodRecipes = (g = null) =>
  recipeState(g)?.tuning?.recipes ?? rules.wave.ironwood?.recipes ?? []
export const ironwoodRecipe = (id, g = null) =>
  ironwoodRecipes(g).find(recipe => recipe.id === id) ?? null
export const ironwoodWeaponFee = (g = null) =>
  recipeState(g)?.tuning?.weaponFee ?? rules.wave.ironwood?.weaponFee ?? 30

export function ironwoodDifficultyScale(g) {
  const normal = rules.wave.difficulties?.normal?.health ?? 1
  const health = rules.wave.difficulties?.[g?.difficulty]?.health ?? normal
  return health > 0 && normal > 0 ? health / normal : 1
}
function difficultyAttack(g) {
  const normal = rules.wave.difficulties?.normal?.attack ?? 1
  const attack = rules.wave.difficulties?.[g?.difficulty]?.attack ?? normal
  return attack > 0 && normal > 0 ? attack / normal : 1
}
export const ironwoodWaves = g => isIronwood(g)
  ? (g.ironwood?.waves ?? rules.wave.ironwood?.waves ?? [])
  : (rules.wave.ironwood?.waves ?? [])

function fullMask() {
  return 'f'.repeat(GREATWOOD_MASK_CHARS)
}

export function newIronwoodState(g, { completed = false } = {}) {
  const tuning = ironwoodTuning(g)
  const explored = fullMask()
  const trades = tuning.trades ?? rules.wave.threeWatches?.trades ?? []
  return {
    version: IRONWOOD_VERSION,
    completed: !!completed,
    secured: false,
    explored,
    sight: explored,
    trades: {},
    lockedTrades: {},
    waves: tuning.waves ? structuredClone(tuning.waves) : [],
    schedule: [],
    waveStarted: false,
    waveAdvancedAt: 0,
    combatTicks: 0,
    nextGrant: 0,
    burnFields: [],
    fieldSerial: 0,
    weapons: [],
    weaponSerial: 0,
    recipePlans: [],
    planSerial: 0,
    proposals: [],
    proposalSerial: 0,
    marks: [],
    markSerial: 0,
    pulses: [],
    pulseSerial: 0,
    tuning: {
      gold: tuning.gold ?? 480,
      slots: tuning.slots ?? 40,
      hearts: tuning.hearts ?? 24,
      planTicks: tuning.planTicks ?? 600,
      waveIntervalTicks: tuning.waveIntervalTicks ?? 900,
      grantFirstTick: tuning.grantFirstTick ?? 200,
      grantEveryTicks: tuning.grantEveryTicks ?? 200,
      grantLastTick: tuning.grantLastTick ?? 6800,
      grantGold: tuning.grantGold ?? 20,
      grantSlots: tuning.grantSlots ?? 4,
      newPlanCost: tuning.newPlanCost ?? 20,
      newPlanBuildTicks: tuning.newPlanBuildTicks ?? 40,
      auraRadius: tuning.auraRadius ?? 3,
      rangeBonus: tuning.rangeBonus ?? 1,
      delayReduction: tuning.delayReduction ?? 0.2,
      damageBonus: tuning.damageBonus ?? 0.2,
      leakSmall: tuning.leakSmall ?? 1,
      leakHeavy: tuning.leakHeavy ?? 4,
      weaponFee: tuning.weaponFee ?? 30,
      recipes: tuning.recipes ? structuredClone(tuning.recipes) : [],
      trades: trades ? structuredClone(trades) : [],
    },
  }
}

export { ironwoodSlotTotal }
export const ironwoodSlots = ironwoodSlotTotal

export function ironwoodGrantTicks(g) {
  const tuning = g?.ironwood?.tuning ?? ironwoodTuning()
  const first = tuning.grantFirstTick ?? 200
  const every = Math.max(1, tuning.grantEveryTicks ?? 200)
  const last = tuning.grantLastTick ?? 6800
  const list = []
  for (let at = first; at <= last; at += every) list.push(at)
  return list
}
export function ironwoodNextGrant(g) {
  if (!g?.ironwood) return null
  const ticks = ironwoodGrantTicks(g)
  const index = g.ironwood.nextGrant ?? 0
  if (index >= ticks.length) return null
  const at = ticks[index]
  const tuning = g.ironwood.tuning
  return {
    at,
    inTicks: Math.max(0, at - (g.ironwood.combatTicks ?? 0)),
    gold: tuning.grantGold,
    slots: tuning.grantSlots,
  }
}

export function ironwoodWavePackets(g, waveIndex) {
  const list = ironwoodWaves(g)
  const wave = list[waveIndex]
  if (!wave) return []
  const tuning = g?.ironwood?.tuning ?? ironwoodTuning()
  const packets = []
  let order = 0
  for (const packet of wave.packets ?? []) {
    const stats = rules.wave.enemies?.[packet.type]
    if (!stats) continue
    const waveStart = waveIndex * (tuning.waveIntervalTicks ?? 900)
    packets.push({
      road: packet.road, type: packet.type, count: packet.count,
      intervalTicks: packet.intervalTicks ?? 20, leak: packet.leak ?? stats.leak ?? 1,
      ...(packet.immune ? { immune: packet.immune } : {}),
      at: packet.at, wave: waveIndex, startTick: waveStart + Math.round((packet.at ?? 0) * 20),
      order: order++,
    })
  }
  return packets
}

export function ironwoodSchedule(g) {
  const list = ironwoodWaves(g)
  const schedule = []
  let order = 0
  for (let waveIndex = 0; waveIndex < list.length; waveIndex++) {
    for (const packet of ironwoodWavePackets(g, waveIndex)) {
      for (let n = 0; n < packet.count; n++) {
        schedule.push({
          at: packet.startTick + n * packet.intervalTicks,
          type: packet.type,
          road: packet.road,
          entryId: packet.road,
          wave: waveIndex,
          leak: packet.leak,
          ...(packet.immune ? { immune: packet.immune } : {}),
          intervalTicks: packet.intervalTicks,
          cycle: 0,
          order: order++,
          packet: packet.order,
        })
      }
    }
  }
  schedule.sort((a, b) => a.at - b.at || a.order - b.order)
  return schedule
}

export function prepareIronwoodStart(g) {
  if (!isIronwood(g)) return
  const state = g.ironwood
  const tuning = state.tuning
  lockWatchTrades(g)
  state.schedule = ironwoodSchedule(g)
  state.waveStarted = true
  state.waveAdvancedAt = 0
  state.combatTicks = 0
  state.nextGrant = 0
  state.burnFields = []
  state.fieldSerial = 0
  state.pulses = []
  g.wave = 0
  g.spawned = 0
  g.waveStart = g.tick
  g.phase = 'play'
  g.countdown = 0
  state.tuning.slots = Math.max(state.tuning.slots ?? 0, tuning.slots ?? 40)
  for (const weapon of state.weapons ?? []) weapon.ready = Math.max(weapon.ready ?? 0, g.tick)
}

export function prepareIronwoodCheckpoint(g) {
  if (!isIronwood(g) || !g.ironwood) return
  g.ironwood.schedule = ironwoodSchedule(g)
}

function entryTile(g, roadId) {
  const road = IRONWOOD_ROADS.find(item => item.id === roadId) ?? IRONWOOD_ROADS[1]
  return greatwoodEntryTile(g, road.entry)
}

export function spawnIronwoodUnit(g, spawn) {
  const stats = rules.wave.enemies[spawn.type] ?? rules.wave.enemies.raider
  const i = entryTile(g, spawn.road)
  const step = g.next?.[i] >= 0 ? g.next[i] : i
  const scale = ironwoodDifficultyScale(g)
  const hp = Math.max(1, Math.round((stats.hp ?? 100) * scale))
  const unit = {
    id: ++g.serial,
    type: spawn.type,
    i, to: step, p: 0,
    hp, max: hp,
    attack: Math.max(1, Math.round((stats.attack ?? 1) * difficultyAttack(g))),
    spawnedAt: g.tick,
    road: spawn.road,
    wave: spawn.wave,
    leak: spawn.leak ?? stats.leak ?? 1,
    spawnedTick: g.tick,
  }
  if (spawn.immune) unit.immune = spawn.immune
  if (stats.heal) unit.nextHealTick = g.tick + (stats.heal.intervalTicks ?? 60)
  if (stats.brood) {
    unit.broodBorn = 0
    unit.nextBroodTick = g.tick + (stats.brood.intervalTicks ?? 75)
  }
  g.units.push(unit)
  g.spawned++
  return unit
}

export function spawnScheduledIronwood(g) {
  if (!isIronwood(g) || g.phase !== 'play' || !g.ironwood?.waveStarted) return 0
  const state = g.ironwood
  const schedule = state.schedule ?? []
  let spawned = 0
  while (schedule.length && schedule[0].at <= state.combatTicks) {
    spawnIronwoodUnit(g, schedule.shift())
    spawned++
  }
  return spawned
}

export function tickIronwoodClock(g) {
  const state = g?.ironwood
  if (!state || !isIronwood(g) || g.phase !== 'play' || !state.waveStarted) return false
  const list = ironwoodWaves(g)
  const interval = Math.max(1, state.tuning.waveIntervalTicks ?? 900)
  const targetWave = Math.min(Math.max(0, list.length - 1), Math.floor((state.combatTicks ?? 0) / interval))
  let advanced = false
  if (targetWave > (g.wave ?? 0)) {
    g.wave = targetWave
    state.waveAdvancedAt = g.tick
    advanced = true
    const wave = list[targetWave]
    pushNotice(g, {
      kind: 'breach',
      text: 'Wave ' + (targetWave + 1) + ' begins' + (wave?.name ? ' · ' + wave.name : ''),
      code: 'waveBegins', params: { wave: targetWave + 1, name: wave?.name ?? '' },
    })
  }
  const grants = ironwoodGrantTicks(g)
  while ((state.nextGrant ?? 0) < grants.length && state.combatTicks >= grants[state.nextGrant]) {
    state.tuning.slots = (state.tuning.slots ?? 0) + (state.tuning.grantSlots ?? 4)
    g.gold = (g.gold ?? 0) + (state.tuning.grantGold ?? 20)
    state.nextGrant++
    pushNotice(g, {
      kind: 'bonus',
      text: 'Watch supplies · +' + (state.tuning.grantGold ?? 20) + ' gold, +' +
        (state.tuning.grantSlots ?? 4) + ' team slots',
      code: 'watchSupply', params: { gold: state.tuning.grantGold ?? 20, slots: state.tuning.grantSlots ?? 4 },
    })
  }
  spawnScheduledIronwood(g)
  return advanced
}

export function finishIronwoodCombatTick(g) {
  if (!isIronwood(g) || !g.ironwood) return
  g.ironwood.combatTicks = (g.ironwood.combatTicks ?? 0) + 1
}

export function ironwoodRemaining(g) {
  let left = g.units.length
  for (const spawn of g.ironwood.schedule ?? []) {
    if (spawn.wave > g.wave) break
    left++
  }
  return left
}

export function ironwoodVictoryReady(g) {
  if (!isIronwood(g) || !g.ironwood?.waveStarted) return false
  return g.phase === 'play' && g.ironwood.schedule.length === 0 &&
    (g.units ?? []).length === 0 && g.hp > 0
}

export function completeIronwood(g) {
  const state = g.ironwood
  if (!state) return
  state.secured = true
  state.completed = true
  state.schedule = []
  state.burnFields = []
  state.pulses = []
  g.cleared = true
  g.phase = 'plan'
  g.countdown = 0
  g.units = []
  g.shots = []
  g.spawned = 0
  for (const h of g.party ?? []) {
    h.ready = g.tick
    if (Array.isArray(h.cool)) h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    if (!h.respawn) h.hp = heroStats(h).hp
    clearBuilderCombat(h)
  }
  pushNotice(g, { kind: 'bonus', text: 'The Ironwood is held', code: 'ironwoodHeld' })
}

// ---------- placement validation and route previews ----------

export const ironwoodPlacementError = forkedPathPlacementError
export const ironwoodPlacementWarning = forkedPathPlacementWarning
export const ironwoodRoutePreview = forkedPathRoutePreview
export const ironwoodRoutes = forkedPathRoutes

// ---------- timing / scripts / warnings ----------

export function ironwoodArrivalTicks(g, roadOrPacket, type = null) {
  if (!isIronwood(g)) return Infinity
  const roadId = typeof roadOrPacket === 'string' ? roadOrPacket : roadOrPacket?.road ?? 'middle'
  const enemyType = type ?? roadOrPacket?.type ?? 'raider'
  const stats = rules.wave.enemies[enemyType] ?? rules.wave.enemies.raider
  const speed = Math.max(0.001, stats.speed ?? 0.075)
  const entry = entryTile(g, roadId)
  const goal = sectorEnd(g)
  if (entry === goal) return 0
  let at = entry, ticks = 0, previous = null
  const seen = new Set()
  for (let n = 0; n < 20000; n++) {
    if (at === goal) return ticks
    if (seen.has(at)) return Infinity
    seen.add(at)
    const next = g.next?.[at]
    if (!Number.isInteger(next) || next < 0 || next === at) return Infinity
    const length = stepLength(at, next, g.width)
    ticks += length / speed
    const dx = x(next, g.width) - x(at, g.width)
    const dy = y(next, g.width) - y(at, g.width)
    if (previous && dx * previous[0] + dy * previous[1] <= 0)
      ticks += rules.wave.turnPause ?? 12
    previous = [dx, dy]
    at = next
  }
  return Infinity
}

export function ironwoodScript(g, waveIndex = g.wave ?? 0) {
  const list = ironwoodWaves(g)
  if (!list.length) return []
  const index = Math.max(0, Math.min(list.length - 1, Number(waveIndex) || 0))
  return ironwoodWavePackets(g, index).map(packet => ({
    ...packet,
    arrivalTicks: ironwoodArrivalTicks(g, packet),
  }))
}

export function ironwoodNextTwo(g) {
  const list = ironwoodWaves(g)
  const current = ironwoodScript(g, g.wave ?? 0)
  const nextIndex = (g.wave ?? 0) + 1
  return {
    current: { wave: g.wave ?? 0, name: list[g.wave ?? 0]?.name ?? '', packets: current },
    next: nextIndex < list.length
      ? { wave: nextIndex, name: list[nextIndex]?.name ?? '', packets: ironwoodScript(g, nextIndex) }
      : null,
  }
}

export function ironwoodThreatened(g, leadTicks = 300) {
  const state = g.ironwood
  if (!state?.waveStarted) return []
  const interval = state.tuning.waveIntervalTicks ?? 900
  const list = ironwoodWaves(g)
  const upcoming = []
  const firstWave = Math.max(0, Math.ceil((state.combatTicks ?? 0) / interval))
  for (let index = firstWave; index < list.length; index++) {
    const start = index * interval
    if (start - state.combatTicks > leadTicks) break
    for (const packet of ironwoodWavePackets(g, index)) {
      upcoming.push({
        wave: index, road: packet.road, type: packet.type, startTick: packet.startTick,
        arrivalTicks: ironwoodArrivalTicks(g, packet),
      })
    }
  }
  return upcoming
}

// ---------- enemies: shield fields, broodmothers, pulses ----------

export function applyShieldAuras(g) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state) return
  for (const u of g.units ?? []) {
    delete u.shieldReduction
    delete u.shieldedBy
    if (u.shieldBearerRef) delete u.shieldBearerRef
  }
  const bearers = []
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.structure || u.reachedKeep) continue
    const field = rules.wave.enemies?.[u.type]?.shieldField
    if (!field) continue
    const [a, b] = position(u, g.width)
    bearers.push({ u, a, b, field })
  }
  if (!bearers.length) return
  for (const v of g.units ?? []) {
    if (!(v.hp > 0) || v.structure || v.reachedKeep) continue
    // Support units do not shield one another, preventing stacking shield loops.
    if (rules.wave.enemies?.[v.type]?.shieldField) continue
    const [va, vb] = position(v, g.width)
    let best = null, bestReduction = 0
    for (const bearer of bearers) {
      if (bearer.u === v) continue
      if (Math.hypot(va - bearer.a, vb - bearer.b) > bearer.field.radius) continue
      if (bearer.field.reduction > bestReduction) {
        bestReduction = bearer.field.reduction
        best = bearer.u
      }
    }
    if (best) {
      v.shieldReduction = bestReduction
      v.shieldedBy = best.id
      Object.defineProperty(v, 'shieldBearerRef', {
        value: best, enumerable: false, configurable: true, writable: true,
      })
    }
  }
}

function spawnBroodChild(g, parent, stats) {
  const childStats = rules.wave.enemies?.[stats.type]
  if (!childStats) return null
  const i = Number.isInteger(parent.i) && parent.i >= 0 && parent.i < boardTiles(g) ? parent.i : sectorEnd(g)
  let to = Number.isInteger(parent.to) && parent.to >= 0 && parent.to < boardTiles(g) && parent.to !== i
    ? parent.to : i
  if (to === i && g.next?.[i] >= 0 && g.next[i] !== i) to = g.next[i]
  const scale = ironwoodDifficultyScale(g)
  const hp = Math.max(1, Math.round((childStats.hp ?? 1) * scale))
  const child = {
    id: ++g.serial,
    type: stats.type,
    i, to,
    p: Number.isFinite(parent.p) ? Math.max(0, Math.min(0.98, parent.p)) : 0,
    hp, max: hp,
    attack: Math.max(1, Math.round((childStats.attack ?? 1) * difficultyAttack(g))),
    spawnedAt: g.tick,
    spawnedTick: g.tick,
    road: parent.road,
    wave: parent.wave,
    leak: childStats.leak ?? 1,
    parent: parent.id,
    broodChild: true,
  }
  if (childStats.heal) child.nextHealTick = g.tick + (childStats.heal.intervalTicks ?? 60)
  g.units.push(child)
  g.spawned++
  return child
}

function tickBroodmothers(g) {
  for (const u of [...(g.units ?? [])]) {
    if (!(u.hp > 0) || u.structure || u.reachedKeep) continue
    const brood = rules.wave.enemies?.[u.type]?.brood
    if (!brood) continue
    const cap = Math.max(0, Math.round(brood.count ?? 0))
    const born = Number.isInteger(u.broodBorn) ? u.broodBorn : (u.broodBorn = 0)
    if (born >= cap) continue
    const interval = Math.max(1, brood.intervalTicks ?? 75)
    if (!Number.isInteger(u.nextBroodTick)) u.nextBroodTick = g.tick + interval
    if (g.tick < u.nextBroodTick) continue
    u.nextBroodTick = g.tick + interval
    if (spawnBroodChild(g, u, brood)) u.broodBorn = born + 1
  }
}

export function pulseIronwood(g, pulse) {
  const killer = { player: pulse.owner ?? 1, source: 'tower' }
  const source = { attack: pulse.attack ?? 0, magic: pulse.magic ?? 0 }
  let hit = 0
  for (const u of g.units ?? []) {
    if (!(u.hp > 0) || u.structure || u.reachedKeep || u.warded || u.locked ||
        u.task === 'officer' || u.arenaBoss) continue
    const finish = enemy(u).heroFinish ? 1 : 0
    if (!(u.hp > finish) || !isVisible(g, u.i)) continue
    const [ua, ub] = position(u, g.width)
    if (Math.hypot(ua - pulse.a, ub - pulse.b) > pulse.radius) continue
    damage(u, source, undefined, undefined, killer)
    hit++
    if (u.hp > 0 && pulse.stun > 0) u.stun = Math.max(u.stun ?? 0, controlTicks(u, pulse.stun))
  }
  g.shots.push({
    point: [pulse.a, pulse.b], target: [pulse.a, pulse.b], tick: g.tick,
    color: pulse.color ?? '#ffd27a', effect: 'shockwave', radius: pulse.radius, life: 6,
  })
  return hit
}

function tickIronwoodPulses(g) {
  const state = recipeState(g)
  if (!state || !Array.isArray(state.pulses) || !state.pulses.length) return
  const due = []
  const later = []
  for (const pulse of state.pulses) {
    if (!Number.isFinite(pulse.at) || pulse.at <= g.tick) due.push(pulse)
    else later.push(pulse)
  }
  if (!due.length) return
  state.pulses = later
  for (const pulse of due) pulseIronwood(g, pulse)
}

export function tickIronwoodEffects(g) {
  if (!isRecipeWorld(g) || g.phase !== 'play') return
  tickForkedPathEffects(g)
  applyShieldAuras(g)
  tickBroodmothers(g)
  tickIronwoodPulses(g)
  cleanupIronwoodProposals(g)
  tickIronwoodRecipes(g)
}

// ---------- recipes, weapons and previews ----------

export function ironwoodSquareTiles(g, anchor) {
  if (!Number.isInteger(anchor) || anchor < 0 || anchor >= boardTiles(g)) return null
  const width = g.width, col = anchor % width, row = Math.floor(anchor / width)
  if (col < 0 || col + 1 >= width || row < 0 || row + 1 >= boardHeight(g)) return null
  return [anchor, anchor + 1, anchor + width, anchor + width + 1]
}

export function ironwoodSquareAnchor(g, tile) {
  if (!Number.isInteger(tile)) return null
  const width = g.width, col = tile % width, row = Math.floor(tile / width)
  if (col < 0 || col + 1 >= width || row < 0 || row + 1 >= boardHeight(g)) return null
  return tile
}

function tileListCoverSquare(tiles) {
  return Array.isArray(tiles) && tiles.length === 4 && new Set(tiles).size === 4
}

export function recipeForComponentSet(components, g = null) {
  if (!Array.isArray(components) || components.length !== 4) return null
  const key = [...components].sort().join(',')
  return ironwoodRecipes(g).find(recipe => [...recipe.components].sort().join(',') === key) ?? null
}

export function recipePlanBySquare(g, tiles) {
  const key = [...tiles].sort().join(',')
  return (recipeState(g)?.recipePlans ?? []).find(plan => [...plan.tiles].sort().join(',') === key) ?? null
}

export function ironwoodWeaponAtSquare(g, tiles) {
  const components = tiles.map(tile => g.towers.find(tower => tower.i === tile))
  const weaponId = components.every(tower => tower?.weapon != null) ? components[0].weapon : null
  if (weaponId == null) return null
  return (recipeState(g)?.weapons ?? []).find(weapon => weapon.id === weaponId) ?? null
}

export function ironwoodTowerInWeapon(g, tower) {
  if (!isRecipeWorld(g) || !tower) return null
  if (tower.weapon == null) return null
  return (recipeState(g)?.weapons ?? []).find(weapon => weapon.id === tower.weapon) ?? null
}

function auraBonusAt(g, centerA, centerB, excludeTiles = null) {
  const excluded = excludeTiles ? new Set(excludeTiles) : null
  const radius = recipeState(g)?.tuning?.auraRadius ?? 3
  let rangeBonus = 0, delayReduction = 0, damageBonus = 0
  let rangeSeen = false
  for (const tower of g.towers ?? []) {
    if (!tower || !towerAuraActive(g, tower)) continue
    if (excluded && excluded.has(tower.i)) continue
    const aura = watchTowerAura(g, tower.type)
    if (!aura) continue
    const ac = tower.i % g.width, ar = Math.floor(tower.i / g.width)
    if (Math.hypot(ac - centerA, ar - centerB) > (aura.radius ?? radius)) continue
    if (aura.kind === 'range') {
      if (!rangeSeen) { rangeBonus += aura.value; rangeSeen = true }
    } else if (aura.kind === 'delay') delayReduction = Math.max(delayReduction, aura.value)
    else if (aura.kind === 'damage') damageBonus = Math.max(damageBonus, aura.value)
  }
  return rangeBonus || delayReduction || damageBonus
    ? { range: rangeBonus, delayReduction, damage: damageBonus } : null
}

export function ironwoodWeaponBonus(g, weapon) {
  if (!g || !weapon) return null
  const [a, b] = weapon.center ?? [0, 0]
  return auraBonusAt(g, a, b)
}

export function ironwoodWeaponStats(g, weapon) {
  const recipe = ironwoodRecipe(weapon?.recipe, g)
  if (!recipe) return null
  const bonus = ironwoodWeaponBonus(g, weapon)
  const factor = 1 + (bonus?.damage ?? 0)
  return {
    ...recipe.stats,
    attack: (recipe.stats.attack ?? 0) * factor,
    magic: (recipe.stats.magic ?? 0) * factor,
    range: (recipe.stats.range ?? 0) + (bonus?.range ?? 0),
    delay: bonus?.delayReduction
      ? Math.max(1, Math.ceil((recipe.stats.delay ?? 1) * (1 - bonus.delayReduction)))
      : (recipe.stats.delay ?? 1),
  }
}

function squareState(g, tiles, recipe, player = null) {
  const existing = [], missing = [], invalid = []
  const counts = new Map()
  for (const component of recipe.components) counts.set(component, (counts.get(component) ?? 0) + 1)
  const plannedByTile = new Map()
  for (const h of g.party ?? [])
    for (const order of h.orders ?? [])
      if (order?.kind === 'build' && Number.isInteger(order.i) && !plannedByTile.has(order.i))
        plannedByTile.set(order.i, { type: order.type, owner: h.player, order })
  for (const job of g.blueprintJobs ?? [])
    if (Number.isInteger(job?.i) && !plannedByTile.has(job.i))
      plannedByTile.set(job.i, { type: job.type, owner: job.player, job })
  let missingOk = true
  for (const tile of tiles) {
    const tower = (g.towers ?? []).find(t => t.i === tile && !t.fixed)
    if (tower) {
      if (tower.weapon != null) { invalid.push({ tile, error: 'Already combined' }); continue }
      const needed = counts.get(rules.towers[tower.type]?.id)
      if (!needed) { invalid.push({ tile, error: 'Wrong tower in square' }); continue }
      counts.set(rules.towers[tower.type].id, needed - 1)
      existing.push({
        tile, tower, id: tower.id, type: rules.towers[tower.type].id, towerType: tower.type,
        owner: tower.owner, building: tower.building ?? 0,
      })
      continue
    }
    const plan = plannedByTile.get(tile)
    if (plan) {
      const needed = counts.get(rules.towers[plan.type]?.id)
      if (!needed) { invalid.push({ tile, error: 'Wrong tower in square' }); missingOk = false; continue }
      counts.set(rules.towers[plan.type].id, needed - 1)
      existing.push({
        tile, planned: true, type: rules.towers[plan.type].id, towerType: plan.type,
        owner: plan.owner, order: plan.order ?? null, job: plan.job ?? null,
      })
      continue
    }
    if (plan === undefined && !buildableAt(g, tile)) {
      invalid.push({ tile, error: 'No construction here' })
      missingOk = false
    }
    missing.push({ i: tile, tile, type: null })
  }
  const remainingTypes = []
  for (const component of recipe.components) {
    const id = component
    let need = counts.get(id) ?? 0
    while (need > 0) { remainingTypes.push(id); need-- }
  }
  if (remainingTypes.length === missing.length && missingOk) {
    for (let n = 0; n < missing.length; n++) {
      const towerType = rules.towers.findIndex(t => t.id === remainingTypes[n])
      missing[n].type = towerType
      missing[n].typeId = remainingTypes[n]
      missing[n].cost = rules.towers[towerType]?.levels?.[0]?.cost ?? 0
    }
  } else if (missing.length) {
    invalid.push({ tile: missing[0]?.tile, error: 'Choose a recipe' })
  }
  return { existing, missing, invalid }
}

export function ironwoodRecipePreview(g, recipeId, anchor, player = null) {
  if (!isRecipeWorld(g)) return { error: 'Action unavailable' }
  const tiles = Array.isArray(anchor) && anchor.length === 4
    ? ironwoodSquareTiles(g, Math.min(...anchor))
    : ironwoodSquareTiles(g, anchor)
  if (!tiles) return { error: 'No construction here' }
  let recipe = recipeId ? ironwoodRecipe(recipeId, g) : null
  if (recipeId && !recipe) return { error: 'Unknown recipe' }
  const existingTowers = tiles.map(tile => g.towers.find(t => t.i === tile && !t.fixed)).filter(Boolean)
  if (!recipe) {
    const candidates = ironwoodRecipes(g).filter(candidate =>
      existingTowers.every(t => candidate.components.includes(rules.towers[t.type]?.id)))
    if (candidates.length === 1) recipe = candidates[0]
    else return { error: 'Choose a recipe', tiles, possibleRecipes: candidates.map(c => c.id) }
  }
  const { existing, missing, invalid } = squareState(g, tiles, recipe, player)
  const centerA = (tiles[0] % g.width + tiles[3] % g.width) / 2
  const centerB = (Math.floor(tiles[0] / g.width) + Math.floor(tiles[3] / g.width)) / 2
  const bonus = auraBonusAt(g, centerA, centerB, tiles)
  const reach = (recipe.stats.range ?? 0) + (bonus?.range ?? 0)
  const fee = ironwoodWeaponFee(g)
  const missingCost = missing.reduce((sum, entry) => sum + (entry.cost ?? 0), 0)
  const cost = missingCost + fee
  const owners = [...new Set([
    ...existing.map(entry => entry.owner).filter(Number.isInteger),
    ...(player != null && missing.some(entry => !entry.tower) ? [player] : []),
  ])].sort((a, b) => a - b)
  const lostAuras = []
  const radius = recipeState(g)?.tuning?.auraRadius ?? 3
  const bonuses = deriveWatchAuras(g)
  const squareAuras = [...new Set(existing.map(entry => rules.towers[entry.towerType ?? entry.type]?.id))]
    .map(id => rules.towers.find(t => t.id === id))
    .filter(def => def?.levels?.[0]?.aura)
  for (const tower of g.towers ?? []) {
    if (!tower || tower.weapon != null || tower.borrowed || tower.fixed) continue
    if (!(towerStats(tower).attack > 0 || towerStats(tower).magic > 0)) continue
    if (tiles.includes(tower.i)) continue
    const bonusNow = bonuses.get(tower.id ?? tower.i)
    for (const def of squareAuras) {
      const aura = watchTowerAura(g, rules.towers.indexOf(def))
      if (aura.kind === 'detect') continue
      if (!bonusNow) continue
      if (aura.kind === 'range' && !bonusNow.range) continue
      if (aura.kind === 'delay' && !bonusNow.delayReduction) continue
      if (aura.kind === 'damage' && !bonusNow.damage) continue
      const tc = tower.i % g.width, tr = Math.floor(tower.i / g.width)
      const tile = existing.find(entry => rules.towers[entry.towerType ?? entry.type]?.id === def.id)?.tile
      if (!Number.isInteger(tile)) continue
      const ac = tile % g.width, ar = Math.floor(tile / g.width)
      if (Math.hypot(tc - ac, tr - ar) > (aura.radius ?? radius)) continue
      let other = false
      for (const source of g.towers ?? []) {
        if (!source || source.weapon != null || source.borrowed || tiles.includes(source.i)) continue
        if (!towerAuraActive(g, source)) continue
        const sourceAura = watchTowerAura(g, source.type)
        if (!sourceAura || sourceAura.kind !== aura.kind) continue
        const sc = source.i % g.width, sr = Math.floor(source.i / g.width)
        if (Math.hypot(tc - sc, tr - sr) <= (sourceAura.radius ?? radius)) { other = true; break }
      }
      if (!other) lostAuras.push({ tile: tower.i, kind: aura.kind, source: tile })
    }
  }
  const losesDetection = existing.some(entry => isResonatorDetector(g, entry.towerType ?? entry.type) &&
    g.towers.some(tower => tower.i === entry.tile && !tower.fixed && towerAuraActive(g, tower)))
  const usingRecipePlan = !!recipePlanBySquare(g, tiles)
  const possibleRecipes = ironwoodRecipes(g)
    .filter(candidate => existing.every(entry => candidate.components.includes(entry.type)))
    .map(candidate => candidate.id)
  return {
    recipe: recipe.id, name: recipe.name, tiles, center: [centerA, centerB],
    existing, missing, owners, invalid, overlap: invalid.length > 0,
    possibleRecipes, losesDetection, lostAuras: [...new Map(lostAuras.map(entry => [entry.tile + ':' + entry.kind, entry])).values()],
    reach, cost, fee, missingCost, additionalGold: cost, goldNeeded: Math.max(0, cost - availableGold(g, player)),
    affordable: availableGold(g, player) >= cost, shortfall: Math.max(0, cost - availableGold(g, player)),
    slots: missing.length, usingRecipePlan,
    missingPieces: missing, lostAuraCoverage: [...new Map(lostAuras.map(entry => [entry.tile + ':' + entry.kind, entry])).values()],
    overlappingSquares: [...new Set(tiles.flatMap(tile => {
      const col = tile % g.width, row = Math.floor(tile / g.width)
      return [[col - 1, row - 1], [col, row - 1], [col - 1, row], [col, row]]
        .filter(([a, b]) => a >= 0 && b >= 0 && a + 1 < g.width && b + 1 < boardHeight(g))
        .map(([a, b]) => b * g.width + a)
        .filter(anchor => anchor !== tiles[0] && ironwoodSquareTiles(g, anchor)?.some(t => tiles.includes(t)))
    }))].sort((a, b) => a - b),
  }
}

export function formIronwoodWeapon(g, recipeId, tiles, { feePaid = false, player } = {}) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state) return 'Action unavailable'
  const recipe = ironwoodRecipe(recipeId, g)
  if (!recipe) return 'Unknown recipe'
  if (!tileListCoverSquare(tiles)) return 'Choose a square'
  const sorted = [...tiles].sort((a, b) => a - b)
  const expected = ironwoodSquareTiles(g, sorted[0])
  if (!expected || [...expected].sort((a, b) => a - b).join(',') !== sorted.join(','))
    return 'Choose a square'
  const towers = tiles.map(tile => g.towers.find(tower => tower.i === tile && !tower.fixed))
  if (towers.some(tower => !tower)) return 'Missing component'
  if (towers.some(tower => tower.building > 0)) return 'Tower is still building'
  if (towers.some(tower => tower.weapon != null)) return 'Already combined'
  if (towers.some(tower => !(tower.hp == null || tower.hp > 0))) return 'Missing component'
  const defs = towers.map(tower => rules.towers[tower.type]?.id)
  if (!recipeForComponentSet(defs, g) || recipeForComponentSet(defs, g).id !== recipe.id)
    return 'Wrong tower in square'
  const fee = ironwoodWeaponFee(g)
  if (!feePaid && !spendGold(g, player, fee)) return 'Need more gold'
  const width = g.width
  const center = [
    (towers.reduce((sum, tower) => sum + (tower.i % width), 0)) / 4,
    (towers.reduce((sum, tower) => sum + Math.floor(tower.i / width), 0)) / 4,
  ]
  state.weaponSerial = (state.weaponSerial ?? 0) + 1
  const weapon = {
    id: state.weaponSerial,
    recipe: recipe.id,
    tiles: [...tiles],
    center,
    owners: [...new Set(towers.map(tower => tower.owner).filter(Number.isInteger))].sort((a, b) => a - b),
    ready: g.tick,
    createdAt: g.tick,
  }
  state.weapons ??= []
  state.weapons.push(weapon)
  for (const tower of towers) {
    tower.weapon = weapon.id
    tower.weaponReady = tower.ready ?? g.tick
    delete tower.focusId
  }
  const key = sorted.join(',')
  state.proposals = (state.proposals ?? []).filter(proposal =>
    proposal.kind === 'mark' || (proposal.tiles ?? []).slice().sort((a, b) => a - b).join(',') !== key)
  for (const plan of [...(state.recipePlans ?? [])]) {
    if ((plan.tiles ?? []).slice().sort((a, b) => a - b).join(',') === key) cancelRecipePlan(g, plan, false)
  }
  cleanupIronwoodProposals(g)
  pushNotice(g, {
    kind: 'bonus', text: recipe.name + ' formed',
    code: 'weaponFormed', params: { name: recipe.name },
  })
  return undefined
}

export function dismantleIronwoodWeapon(g, weaponId, { notify = true } = {}) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state) return 'Action unavailable'
  const weapon = (state.weapons ?? []).find(w => w.id === weaponId)
  if (!weapon) return 'Choose a weapon'
  for (const tower of g.towers ?? []) {
    if (tower.weapon !== weapon.id) continue
    delete tower.weapon
    if (Number.isFinite(tower.weaponReady)) tower.ready = Math.max(tower.ready ?? 0, tower.weaponReady)
    delete tower.weaponReady
  }
  state.weapons = state.weapons.filter(w => w.id !== weapon.id)
  state.proposals = (state.proposals ?? []).filter(proposal =>
    proposal.kind === 'mark' || proposal.weaponId !== weapon.id)
  cleanupIronwoodProposals(g)
  if (notify) {
    const recipe = ironwoodRecipe(weapon.recipe, g)
    pushNotice(g, {
      kind: 'bonus', text: (recipe?.name ?? 'Weapon') + ' dismantled',
      code: 'weaponDismantled', params: { name: recipe?.name ?? 'Weapon' },
    })
  }
  return undefined
}

export function cancelRecipePlan(g, plan, refund = true) {
  const state = recipeState(g)
  if (!state || !plan) return
  state.recipePlans = (state.recipePlans ?? []).filter(item => item.id !== plan.id)
  let unplaced = 0
  for (const h of g.party ?? []) {
    const before = h.orders?.length ?? 0
    if (before) h.orders = h.orders.filter(order => order.recipePlan !== plan.id)
  }
  if (refund) {
    const builtTypes = new Set()
    for (const tile of plan.tiles ?? []) {
      const tower = g.towers?.find(t => t.i === tile)
      if (tower) builtTypes.add(tile)
    }
    for (const missing of plan.missing ?? [])
      if (!builtTypes.has(missing.i)) unplaced += rules.towers[missing.type]?.levels?.[0]?.cost ?? 0
    g.gold = (g.gold ?? 0) + unplaced + (plan.fee ?? 0)
  }
  state.recipePlans = state.recipePlans
  for (const proposal of state.proposals ?? [])
    if (proposal.recipePlan === plan.id) proposal.stale = true
}

function deployedSeats(g) {
  const seats = new Set()
  for (const h of g.party ?? [])
    if (Number.isInteger(h?.player) && h.player > 0) seats.add(h.player)
  return [...seats].sort((a, b) => a - b)
}

export function ironwoodProposalSignature(g, tiles) {
  const towers = tiles.map(tile => {
    const tower = (g.towers ?? []).find(t => t.i === tile)
    if (!tower) return '-'
    return [tower.id ?? 0, tower.type, tower.owner ?? 0, tower.level ?? 0,
      tower.building ?? 0, tower.weapon ?? 0].join(':')
  }).join('|')
  const orders = []
  for (const h of g.party ?? []) {
    for (const order of h.orders ?? []) {
      if (order?.kind !== 'build' || !tiles.includes(order.i)) continue
      orders.push([h.player, order.i, order.type, order.recipePlan ?? ''].join(':'))
    }
  }
  for (const job of g.blueprintJobs ?? [])
    if (tiles.includes(job?.i)) orders.push(['job', job.player, job.i, job.type].join(':'))
  return [towers, orders.sort().join('|'), deployedSeats(g).join(',')].join('#')
}

export function cleanupIronwoodProposals(g) {
  const state = recipeState(g)
  if (!state || !Array.isArray(state.proposals) || !state.proposals.length) return
  state.proposals = state.proposals.filter(proposal => {
    if (proposal.kind === 'mark') return true
    if (proposal.phase !== g.phase) return false
    if (proposal.signature !== ironwoodProposalSignature(g, proposal.tiles)) return false
    return true
  })
}

export function tickIronwoodRecipes(g) {
  const state = recipeState(g)
  if (!state || !Array.isArray(state.recipePlans) || !state.recipePlans.length) return
  for (const plan of [...state.recipePlans]) {
    const recipe = ironwoodRecipe(plan.recipe, g)
    if (!recipe) { cancelRecipePlan(g, plan); continue }
    let stale = false
    if (plan.existing) {
      for (const [tileKey, towerId] of Object.entries(plan.existing)) {
        const tower = g.towers.find(t => t.id === towerId && t.i === Number(tileKey))
        if (!tower || tower.weapon != null) { stale = true; break }
      }
    }
    if (!stale) {
      for (const waiting of plan.pending ?? []) {
        const tower = g.towers.find(t => t.i === waiting.i)
        if (tower) {
          if (tower.type !== waiting.type || tower.weapon != null) { stale = true; break }
          continue
        }
        const queued = (g.party ?? []).some(h => (h.orders ?? []).some(order =>
          order.kind === 'build' && order.recipePlan !== plan.id &&
          order.i === waiting.i && order.type === waiting.type))
        const job = (g.blueprintJobs ?? []).some(job =>
          job.i === waiting.i && job.type === waiting.type)
        if (!queued && !job) { stale = true; break }
      }
    }
    if (!stale) {
      for (const missing of plan.missing ?? []) {
        const tower = g.towers.find(t => t.i === missing.i)
        if (tower) {
          if (tower.type !== missing.type || tower.weapon != null) { stale = true; break }
          continue
        }
        const pending = (g.party ?? []).some(h => (h.orders ?? []).some(order =>
          order.recipePlan === plan.id && order.i === missing.i))
        const job = (g.blueprintJobs ?? []).some(job => job.tilePlan === plan.id && job.i === missing.i)
        if (!pending && !job) { stale = true; break }
      }
    }
    if (stale) { cancelRecipePlan(g, plan); continue }
    const allBuilt = (plan.tiles ?? []).every(tile => {
      const tower = g.towers.find(t => t.i === tile)
      return tower && !(tower.building > 0)
    })
    if (!allBuilt) continue
    const error = formIronwoodWeapon(g, recipe.id, plan.tiles, { feePaid: true })
    if (!error) {
      state.recipePlans = state.recipePlans.filter(item => item.id !== plan.id)
      if (plan.proposalId != null) {
        state.proposals = (state.proposals ?? []).filter(p => p.id !== plan.proposalId)
      }
    }
  }
}

// ---------- weapon combat ----------

function eligibleWeaponTarget(g, u, centerA, centerB, reach) {
  if (!(u.hp > 0) || u.structure || u.task === 'officer' || u.warded ||
      u.locked || u.arenaBoss) return false
  const finish = enemy(u).heroFinish ? 1 : 0
  if (!(u.hp > finish)) return false
  if (!isVisible(g, u.i) || !targetableUnit(g, u)) return false
  const [ua, ub] = position(u, g.width)
  return Math.hypot(ua - centerA, ub - centerB) <= reach
}

function weaponCandidates(g, centerA, centerB, reach) {
  const list = []
  for (const u of g.units ?? []) {
    if (eligibleWeaponTarget(g, u, centerA, centerB, reach)) list.push({ target: u })
  }
  return list
}

function damageUnit(g, target, source, killer) {
  if (!target || !(target.hp > 0)) return
  damage(target, source, undefined, undefined, killer)
}

export function fireIronwoodWeapons(g) {
  const state = recipeState(g)
  if (!isRecipeWorld(g) || !state || g.phase !== 'play') return false
  let fired = false
  for (const weapon of state.weapons ?? []) {
    if (!weapon || weapon.ready > g.tick) continue
    const recipe = ironwoodRecipe(weapon.recipe, g)
    const stats = ironwoodWeaponStats(g, weapon)
    if (!recipe || !stats) continue
    const [centerA, centerB] = weapon.center ?? [0, 0]
    const owner = weapon.owners?.[0] ?? 1
    const killer = { player: owner, source: 'tower' }
    const source = { attack: stats.attack ?? 0, magic: stats.magic ?? 0 }
    if (recipe.id === 'earthshaker') {
      const radius = stats.radius ?? stats.range ?? 4.2
      let found = false
      for (const u of g.units ?? []) {
        if (eligibleWeaponTarget(g, u, centerA, centerB, radius)) { found = true; break }
      }
      if (!found) continue
      const pulse = {
        a: centerA, b: centerB, radius,
        attack: source.attack, magic: source.magic,
        stun: stats.stun ?? 0, owner, color: '#ffd27a',
      }
      pulseIronwood(g, pulse)
      const pulses = Math.max(1, Math.round(stats.pulses ?? 1))
      const gap = Math.max(1, Math.round(stats.pulseGap ?? 18))
      for (let n = 1; n < pulses; n++) {
        state.pulseSerial = (state.pulseSerial ?? 0) + 1
        state.pulses ??= []
        state.pulses.push({ ...pulse, at: g.tick + gap * n, id: state.pulseSerial })
      }
      weapon.ready = g.tick + (stats.delay ?? 64)
      fired = true
      continue
    }
    const candidates = weaponCandidates(g, centerA, centerB, stats.range ?? 0)
    if (!candidates.length) continue
    const picked = chooseTowerCandidate(g, { priority: 'first' }, candidates)
    if (!picked) continue
    const first = picked.target
    if (recipe.id === 'thorn-battery') {
      const [ca, cb] = position(first, g.width)
      const radius = stats.radius ?? 3
      const hits = orderTowerCandidates(g, { priority: 'first' },
        weaponCandidates(g, ca, cb, radius))
        .map(entry => entry.target ?? entry)
        .slice(0, Math.max(1, Math.round(stats.shots ?? 4)))
      if (!hits.length) continue
      for (const u of hits) {
        damageUnit(g, u, source, killer)
        if (u.hp > 0) applyRoot(g, u, stats.rootTicks ?? 10)
      }
      g.shots.push({
        from: [centerA, centerB], fromZ: 1, target: [ca, cb], point: [ca, cb],
        tick: g.tick, color: '#9be36b', effect: 'barrage', radius, life: 6,
      })
      weapon.ready = g.tick + (stats.delay ?? 28)
      fired = true
      continue
    }
    if (recipe.id === 'storm-battery') {
      const chain = [first]
      let last = first
      const maxJumps = Math.max(0, Math.round(stats.bounces ?? 6))
      const jumpReach = stats.bounceRange ?? 3
      const hit = new Set([first.id])
      for (let jump = 0; jump < maxJumps; jump++) {
        const [la, lb] = position(last, g.width)
        let best = null, bestD = Infinity
        for (const u of g.units ?? []) {
          if (!(u.hp > 0) || hit.has(u.id)) continue
          if (u.task === 'officer' || u.warded || u.locked || u.structure || u.arenaBoss) continue
          if (!isVisible(g, u.i) || !targetableUnit(g, u)) continue
          const [ua, ub] = position(u, g.width)
          const d = Math.hypot(ua - la, ub - lb)
          if (d > jumpReach) continue
          if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && u.id < best.id)) {
            best = u
            bestD = d
          }
        }
        if (!best) break
        hit.add(best.id)
        chain.push(best)
        last = best
      }
      for (const u of chain) damageUnit(g, u, source, killer)
      const [fa, fb] = position(first, g.width)
      g.shots.push({
        from: [centerA, centerB], fromZ: 1, target: [fa, fb], point: [fa, fb],
        tick: g.tick, color: '#9fe8ff', effect: 'storm',
        chain: chain.map(u => u.id), life: 6,
      })
      for (let n = 1; n < chain.length; n++) {
        const [pa, pb] = position(chain[n - 1], g.width)
        const [ua, ub] = position(chain[n], g.width)
        g.shots.push({
          from: [pa, pb], to: [ua, ub], target: [ua, ub], targetHeight: 0.4,
          tick: g.tick, color: '#9fe8ff', effect: 'storm', bounce: n,
          chain: chain.map(u => u.id), life: 5,
        })
      }
      weapon.ready = g.tick + (stats.delay ?? 36)
      fired = true
    }
  }
  return fired
}

// Friendly-fire helper for weapons uses existing shot effects only; no direct
// tower damage is applied to heroes.

export function ironwoodWeaponRange(g, weapon) {
  return ironwoodWeaponStats(g, weapon)?.range ?? 0
}

export {
  deriveWatchAuras, watchAuraCoverage, blankGreatwoodMask, towerAura, towerPriority,
  spawnSplitOnDeath, towerTrade,
}
