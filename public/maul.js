// Maul War: an optional, versioned duel mode. The top-level game object is
// board 0 (seat 1's home) and carries the shared match state on `maul`; board 1
// lives on `maul.rival`. Both boards use ordinary local `width`/`next` route
// tables and share one 20 Hz tick. Only locked launches are revealed.
import { rules, enemy, towerStats, range, buffTotal } from './config.js'
import {
  W, H, boardTiles, buildableAt, treeAt, sectorStart, sectorEnd, x, y, position, specialAt, fieldCell, hashSeed,
} from './world.js'
import { availableGold, spendGold } from './gold.js'
import { routeFor, refreshRaiderRoute, walkRoute, stepLength, towerAt } from './pathing.js'
import { resolveRaiderProfile } from './movement.js'
import { directedEdge, walker, overlapsSite } from './navigation.js'
import { attackRay, muzzle, endpoints } from './attack-ray.js'
import { impact, near, slowFactor } from './combat.js'
import { targetableUnit } from './invisible.js'
import { WORKER, isBuilderType } from './builders.js'
import { station } from './units.js'
import { tickPings } from './ping.js'
import { freshBase } from './fresh.js'
import {
  recordBattleFriendlyKill, recordBattleIncome, recordBattleKill,
  recordBattleLeak, recordBattleLivesTaken, recordBattleSend,
} from './battle-stats.js'

export const MAUL_VERSION = 1
const MAUL_AREA = 'maul'
const MAUL_TOWER_IDS = ['watchtower', 'ember', 'spire', 'frost']
const MAUL_STYLES = ['saver', 'raider', 'mason']

const cfg = () => rules.wave.maul
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const round = (value, digits = 3) => {
  const scale = 10 ** digits
  return Math.round(value * scale) / scale
}

export const isMaulMatch = g => !!g?.maul && !!g?.maul?.rival
export const isMaulBoard = g => !!g?.maulBoard && !g?.maul

export function maulBoards(g) {
  if (!isMaulMatch(g)) return []
  return [g, g.maul.rival]
}

export function boardForSide(g, side) {
  if (!isMaulMatch(g)) return null
  return side === 1 ? g.maul.rival : g
}

export function maulTowerIndices() {
  return MAUL_TOWER_IDS.map(id => rules.towers.findIndex(t => t.id === id)).filter(index => index >= 0)
}

export function maulSeatSide(g, player) {
  const m = g?.maul
  if (!m) return 0
  const key = String(player)
  if (m.seatSides && Number.isInteger(m.seatSides[key])) return m.seatSides[key]
  if (m.sides?.[0]?.seats?.includes(player)) return 0
  if (m.sides?.[1]?.seats?.includes(player)) return 1
  if (m.captain?.enabled) return 1 - m.captain.side
  return (player - 1) & 1
}

export function maulSideForSeat(g, player, assign = true) {
  const side = maulSeatSide(g, player)
  if (assign && isMaulMatch(g)) {
    const m = g.maul
    m.seatSides ??= {}
    m.seatSides[String(player)] = side
    const seats = m.sides[side].seats ??= []
    if (!seats.includes(player)) {
      seats.push(player)
      seats.sort((a, b) => a - b)
    }
    const board = boardForSide(g, side)
    if (!board.party.some(h => h.player === player)) addMaulBuilder(board, player)
  }
  return side
}

export function maulSlotsAt(g, tick = g?.tick ?? 0) {
  const tuning = cfg()
  const schedule = Array.isArray(tuning.slotUnlocks) && tuning.slotUnlocks.length
    ? tuning.slotUnlocks
    : [{ tick: 0, slots: tuning.baseSlots }]
  let slots = tuning.baseSlots
  for (const entry of schedule) {
    if (tick >= entry.tick) slots = entry.slots
  }
  return slots
}

export function maulBuildTicks(board) {
  return Math.max(5, Math.round(rules.wave.buildTicks / (1 + buffTotal(board, 'build') * 0.5)))
}

export function maulSlotUsage(board) {
  const tuning = cfg()
  const seats = [...new Set((board.party ?? [])
    .filter(h => h && Number.isInteger(h.player) && h.player > 0 && h.active !== false)
    .map(h => h.player))].sort((a, b) => a - b)
  const total = tuning.buildingSlots
  const count = seats.length || 1
  const base = Math.floor(total / count)
  const extra = total % count
  const rows = new Map()
  for (const [index, seat] of seats.entries()) {
    rows.set(seat, { seat, cap: base + (index < extra ? 1 : 0), built: 0 })
  }
  for (const tower of board.towers ?? []) {
    const row = rows.get(tower.owner)
    if (row) row.built++
  }
  return { total, used: (board.towers ?? []).length, seats, rows, capFor: seat => rows.get(seat)?.cap ?? 0 }
}

function addMaulBuilder(board, player) {
  let h = board.party.find(p => p.player === player)
  if (h) return h
  const stats = rules.loadouts.builder
  const end = sectorEnd(board)
  const tile = Math.max(sectorStart(board) + 2, end - 2 - board.party.length)
  h = {
    player, active: true, respawn: 0, cool: [0, 0, 0, 0], ready: board.tick,
    level: 1, xp: 0, points: 0, learned: {}, type: WORKER, hp: stats.hp,
    ...station(tile, board.width),
  }
  h.orders = []
  board.party.push(h)
  return h
}

function initMaulBoard(board, side, seed, difficulty) {
  const tuning = cfg()
  board.mode = 'maul'
  board.area = MAUL_AREA
  board.depth = 1
  board.frontier = 1
  board.width = W
  board.seed = seed >>> 0
  board.difficulty = difficulty
  board.phase = 'play'
  board.paused = false
  board.countdown = 0
  board.tick = 0
  board.wave = 0
  board.waveStart = 0
  board.spawned = 0
  board.epoch = 1
  board.gold = tuning.openingGold
  board.hp = tuning.lives
  delete board.personalGold
  board.party = []
  board.towers = []
  board.units = []
  board.allies = []
  board.shots = []
  board.pings = []
  board.notices = []
  board.noticeSerial = 0
  board.groundItems = []
  board.blueprintJobs = []
  board.blueprintRequests = []
  board.towerMove = null
  board.combatMoveUsed = false
  board.towerSerial = 0
  board.serial = 0
  board.cleared = false
  board.maulBoard = { version: MAUL_VERSION, side, nextUnitId: 1 }
  board.next = routeFor(board, board.towers, sectorEnd(board), false)
  return board
}

function newSideState(side, seat, tuning, controller = 'human') {
  return {
    side, seat, seats: [seat], controller,
    income: 0, orders: [], orderSerial: 0, requestIds: [],
    launches: [], latestLaunchId: 0, launchesCount: 0, sendsLocked: 0,
    lastPayout: 0, lastIncomeGain: 0, payouts: 0, totalPayout: 0,
    lastPayoutToNew: tuning.baseIncome, nextPayout: tuning.baseIncome,
    rejected: 0,
  }
}

function pickStyle(seed, difficulty, explicit) {
  if (MAUL_STYLES.includes(explicit)) return explicit
  const r = hashSeed(seed >>> 0, 0x6d61756c, String(difficulty ?? 'normal').length)
  return MAUL_STYLES[r % MAUL_STYLES.length]
}

export function freshMaul(seed = 1, difficulty = 'normal', extra = {}) {
  const tuning = cfg()
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  if (!rules.wave.difficulties?.[difficulty]) throw new Error('Unknown difficulty')
  const board0 = initMaulBoard(freshBase('maul', 1, seed, difficulty), 0, seed, difficulty)
  const board1 = initMaulBoard(freshBase('maul', 1, seed, difficulty), 1, seed, difficulty)
  delete board1.maul
  const captainEnabled = extra.captain !== false && extra.opponent !== 'human'
  const captainSide = extra.captainSide === 0 ? 0 : 1
  const style = pickStyle(seed, difficulty, extra.captainStyle ?? extra.style)
  const m = {
    version: MAUL_VERSION,
    rival: board1,
    clock: 0,
    nextLockTick: tuning.openingTicks,
    finalStretchTick: tuning.finalStretchTick,
    finalCutoffTick: tuning.finalCutoffTick,
    finalStretchAnnounced: false,
    ordersClosed: false,
    stretchStep: 0,
    launchSerial: 0,
    timeline: [],
    seatSides: { 1: 0, 2: 1 },
    sides: [
      newSideState(0, 1, tuning, captainEnabled && captainSide === 0 ? 'captain' : 'human'),
      newSideState(1, 2, tuning, captainEnabled && captainSide === 1 ? 'captain' : 'human'),
    ],
    captain: {
      enabled: captainEnabled,
      side: captainSide,
      style,
      difficulty,
      scout: extra.captainScout !== false,
      greedy: extra.captainGreedy === true,
      nextDecisionTick: extra.captainDelay ?? 0,
      plan: null,
      save: null,
      rngState: hashSeed(seed >>> 0, 0x63617074) || 1,
      lastObservationTick: -1,
      lastRouteSig: '',
      lastThreatSig: '',
      decisions: 0,
      failures: 0,
      lastPrediction: null,
      memory: {},
      cache: {},
    },
    result: null,
  }
  board0.maul = m
  defineMaulBoards(board0)
  addMaulBuilder(board0, 1)
  addMaulBuilder(board1, 2)
  return board0
}

function defineMaulBoards(g) {
  if (!isRecord(g.maul)) return
  try {
    Object.defineProperty(g.maul, 'boards', {
      enumerable: false, configurable: true,
      get() { return [g, g.maul.rival] },
    })
  } catch {}
}

// ---------- public order catalogue ----------

export function maulOrderCatalog(g = null) {
  const tuning = cfg()
  const tick = g?.tick ?? 0
  const list = []
  for (const base of tuning.orders) {
    const stats = rules.wave.enemies[base.type]
    const baseTier = {
      key: base.id,
      orderId: base.id,
      tier: 0,
      tierName: 'standard',
      name: base.name,
      type: base.type,
      count: base.count,
      cost: base.cost,
      income: base.income,
      unlockTick: base.unlockTick,
      unitGapTicks: base.unitGapTicks ?? tuning.unitGapTicks,
      hpScale: base.hpScale ?? 1,
      attackScale: base.attackScale ?? 1,
    }
    const veteranTier = {
      ...baseTier,
      key: base.id + ':veteran',
      tier: 1,
      tierName: 'veteran',
      name: base.name + ' (Veteran)',
      cost: Math.max(1, Math.round(base.cost * tuning.veteranCostScale)),
      unlockTick: Math.max(base.unlockTick, tuning.veteranUnlockTick),
      hpScale: (base.hpScale ?? 1) * tuning.veteranHealthScale,
      attackScale: (base.attackScale ?? 1) * tuning.veteranAttackScale,
    }
    for (const entry of [baseTier, veteranTier]) {
      const leak = Math.max(1, stats.leak ?? (entry.type === 'ox' ? 4 : 1))
      list.push({
        ...entry,
        locked: tick < entry.unlockTick,
        unitLeak: leak,
        leakDamage: leak * entry.count,
        unitStats: {
          hp: Math.max(1, Math.round(stats.hp * entry.hpScale)),
          attack: Math.max(1, Math.round(stats.attack * entry.attackScale)),
          speed: stats.speed,
          armor: stats.armor ?? 0,
          resist: stats.resist ?? 0,
          plate: stats.plate ?? 0,
          leak,
        },
      })
    }
  }
  return list
}

export function findMaulOrder(g, key, tier = 0, tick = g?.tick ?? 0) {
  const catalogue = maulOrderCatalog({ tick })
  const wantTier = tier === 'veteran' ? 1 : tier === 'standard' ? 0 : Number.isInteger(Number(tier)) ? Number(tier) : 0
  let entry = catalogue.find(o => (o.key === key || o.orderId === key) && o.tier === wantTier)
  if (!entry && typeof key === 'string' && key.endsWith(':veteran'))
    entry = catalogue.find(o => o.key === key)
  if (!entry) entry = catalogue.find(o => o.key === key) ?? catalogue.find(o => o.orderId === key)
  return entry ?? null
}

// ---------- board simulation ----------

function maulRouteLength(board) {
  const end = sectorEnd(board)
  let at = sectorStart(board)
  const seen = new Set()
  let length = 0
  while (at >= 0 && at < board.next.length && !seen.has(at) && at !== end && length < board.next.length) {
    seen.add(at)
    const next = board.next[at]
    if (!(next >= 0) || next === at) break
    at = next
    length++
  }
  return Math.max(1, length)
}

function maulProgress(board, tile) {
  const end = sectorEnd(board)
  let at = sectorStart(board)
  const seen = new Set()
  let index = 0
  while (at >= 0 && at < board.next.length && !seen.has(at) && index < board.next.length) {
    if (at === tile) return clamp(index / maulRouteLength(board), 0, 1)
    if (at === end) break
    seen.add(at)
    const next = board.next[at]
    if (!(next >= 0) || next === at) break
    at = next
    index++
  }
  return clamp(x(tile, board.width) / Math.max(1, board.width - 1), 0, 1)
}

function spawnMaulUnit(g, board, attackerSide, launch, group, groupIndex, tick) {
  const tuning = cfg()
  const stats = rules.wave.enemies[group.type]
  const healthScale = Number.isFinite(launch.healthScale) ? launch.healthScale : 1
  const hp = Math.max(1, Math.round(stats.hp * (group.hpScale ?? 1) * healthScale))
  const attack = Math.max(1, Math.round(stats.attack * (group.attackScale ?? 1)))
  const start = sectorStart(board)
  const step = board.next[start] >= 0 ? board.next[start] : start
  const leak = Math.max(1, stats.leak ?? (group.type === 'ox' ? 4 : 1))
  const unit = {
    id: board.maulBoard.nextUnitId++,
    type: group.type, i: start, to: step, p: 0, hp, max: hp, attack,
    side: attackerSide, launchId: launch.id, groupIndex,
    leak, spawnedAt: tick,
  }
  board.serial = Math.max(board.serial ?? 0, unit.id)
  board.units.push(unit)
  group.lastSpawnTick = tick
  return unit
}

function advanceMaulLaunches(g, tick) {
  const m = g.maul
  const tuning = cfg()
  for (const side of [0, 1]) {
    const state = m.sides[side]
    const target = boardForSide(g, 1 - side)
    for (const launch of state.launches) {
      if (launch.spawnDone) continue
      while (launch.cursor < launch.orders.length && tick >= launch.nextReleaseTick) {
        const group = launch.orders[launch.cursor]
        group.releasedAt = launch.nextReleaseTick
        group.nextSpawnTick = launch.nextReleaseTick
        launch.cursor++
        launch.nextReleaseTick += launch.releaseIntervalTicks ?? tuning.groupIntervalTicks
      }
      for (let index = 0; index < launch.cursor; index++) {
        const group = launch.orders[index]
        while ((group.spawned ?? 0) < group.count &&
               tick >= (group.nextSpawnTick ?? group.releasedAt ?? tick)) {
          spawnMaulUnit(g, target, side, launch, group, index, tick)
          group.spawned = (group.spawned ?? 0) + 1
          group.nextSpawnTick = (group.nextSpawnTick ?? tick) + (group.unitGapTicks ?? tuning.unitGapTicks)
        }
      }
      if (launch.cursor >= launch.orders.length &&
          launch.orders.every(group => (group.spawned ?? 0) >= group.count)) {
        launch.spawnDone = true
      }
    }
  }
}

function moveMaulRaiders(board, tick, g) {
  const profile = resolveRaiderProfile(board)
  const edgeCache = new Map()
  const edgeCost = (from, to) => {
    if (!profile || from === to) return 0
    const key = from + '>' + to
    if (edgeCache.has(key)) return edgeCache.get(key)
    const value = directedEdge(board, from, to, profile, { body: walker })
    const result = value === null ? null : value / 1000
    edgeCache.set(key, result)
    return result
  }
  const end = sectorEnd(board)
  for (const u of board.units) {
    if (u.structure || !(u.hp > 0) || u.reachedKeep) continue
    if (u.stun > 0) {
      u.stun--
      u.moving = false
      continue
    }
    const paused = (u.pause ?? 0) > 0
    if (paused) u.pause--
    if (paused) {
      u.moving = false
      continue
    }
    if (towerAt(board, u.to)) {
      u.to = u.i
      u.p = 0
    }
    if (u.to === u.i && towerAt(board, board.next[u.i])) {
      const tower = towerAt(board, board.next[u.i])
      u.moving = false
      u.facing = Math.atan2(x(tower.i, board.width) - x(u.i, board.width), y(tower.i, board.width) - y(u.i, board.width))
      continue
    }
    const length = stepLength(u.i, u.to, board.width)
    const extra = edgeCost(u.i, u.to)
    if (extra === null) {
      u.to = u.i
      u.p = 0
      continue
    }
    const span = length + extra
    const stats = enemy(u)
    const travel = stats.speed * (specialAt(board, u.i)?.speed ?? 1) * slowFactor(u)
    u.p += travel / Math.max(1e-6, span)
    if (u.p >= 1) {
      const remaining = (u.p - 1) * span
      const next = board.next[u.to]
      const dx = x(u.to, board.width) - x(u.i, board.width)
      const dy = y(u.to, board.width) - y(u.i, board.width)
      const stop = !(next >= 0) || !!towerAt(board, next)
      if (!stop && dx * (x(next, board.width) - x(u.to, board.width)) +
          dy * (y(next, board.width) - y(u.to, board.width)) <= 0)
        u.pause = rules.wave.turnPause
      u.i = u.to
      if (stop) {
        u.to = u.i
        u.p = 0
      } else {
        u.to = next
        const nextExtra = edgeCost(u.i, u.to)
        u.p = nextExtra === null ? 0 : remaining / Math.max(1e-6, stepLength(u.i, u.to, board.width) + nextExtra)
      }
    }
    if (u.i === end) u.reachedKeep = true
    else {
      const step = u.to !== u.i ? u.to : board.next[u.i] >= 0 ? board.next[u.i] : u.to
      u.facing = Math.atan2(x(step, board.width) - x(u.i, board.width), y(step, board.width) - y(u.i, board.width))
      u.moving = !(u.to === u.i && towerAt(board, board.next[u.i]))
    }
  }
}

function recordGroupResult(g, board, u, outcome) {
  const m = g.maul
  const state = m.sides[u.side]
  if (!state) return
  const launch = state.launches.find(entry => entry.id === u.launchId)
  const group = launch?.orders?.[u.groupIndex]
  if (!group) return
  group.killed ??= 0
  group.leaked ??= 0
  const progress = maulProgress(board, u.i)
  if (!(group.deepest >= progress)) {
    group.deepest = round(progress, 4)
    group.deepestTile = u.i
    group.deepestBoard = board.maulBoard.side
    group.deepestAt = board.tick
  }
  if (outcome === 'killed') group.killed++
  else if (outcome === 'leaked') group.leaked++
  group.lastResultTick = board.tick
}

function maulGroupIssuer(g, u) {
  const state = g.maul?.sides?.[u.side]
  const launch = state?.launches?.find(entry => entry.id === u.launchId)
  const issuer = launch?.orders?.[u.groupIndex]?.issuer
  return Number.isInteger(issuer) && issuer > 0 ? issuer : null
}

function resolveMaulLeaks(g, board, side, tick) {
  const survivors = []
  for (const u of board.units) {
    if (u.hp > 0 && u.reachedKeep) {
      const loss = Math.max(1, Number.isFinite(u.leak) ? u.leak : (enemy(u).leak ?? 1))
      board.hp = Math.max(0, board.hp - loss)
      if (u.side === 0) recordBattleLivesTaken(g, maulGroupIssuer(g, u), loss)
      else recordBattleLeak(g)
      recordGroupResult(g, board, u, 'leaked')
      u.leaked = true
      continue
    }
    survivors.push(u)
  }
  board.units = survivors
}

function fireMaulTowers(g, board, side, tick) {
  for (const tower of board.towers) {
    if (tower.building > 0 || tower.ready > tick) continue
    const tx = x(tower.i, board.width), ty = y(tower.i, board.width)
    const origin = muzzle(board, tower)
    const reach = range(tower, board)
    let ray
    const eligible = u => u.task !== 'officer' && !u.structure && u.hp > 0 && !u.reachedKeep &&
      targetableUnit(board, u) && near(u, tx, ty, reach, board.width) &&
      (ray = attackRay(board, tower, u, origin)).clear
    let target = null
    if (tower.focusId != null) {
      const marked = board.units.find(u => u.id === tower.focusId && eligible(u))
      if (marked) target = marked
    }
    if (!target) target = board.units.find(u => eligible(u))
    if (!target) continue
    const stats = towerStats(tower)
    impact(board, target, stats, board.width, { player: tower.owner, source: 'tower' }, side === 0 ? g : null)
    board.shots.push({
      i: tower.i,
      tick,
      color: rules.towers[tower.type].color,
      effect: stats.slow ? 'frost' : stats.radius ? 'ember' : rules.towers[tower.type].structure === 'solid' ? 'spire' : 'bolt',
      ...endpoints(ray),
      radius: stats.radius,
      life: 4,
    })
    tower.ready = tick + stats.delay
  }
}

function reapMaulUnits(g, board, side, tick) {
  const survivors = []
  for (const u of board.units) {
    if (u.hp > 0) {
      survivors.push(u)
      continue
    }
    if (u.side === 0) recordBattleFriendlyKill(g, maulGroupIssuer(g, u))
    else recordBattleKill(g, u.killedBy?.player, { defended: true })
    recordGroupResult(g, board, u, 'killed')
    u.killed = true
  }
  board.units = survivors
}

function tickMaulBoard(g, board, side, tick) {
  board.tick = tick
  tickPings(board)
  board.shots = board.shots.filter(shot => {
    shot.life = (shot.life ?? 1) - 1
    return shot.life > 0
  })
  for (const tower of board.towers) {
    if (tower.building > 0) tower.building--
  }
  moveMaulRaiders(board, tick, g)
  resolveMaulLeaks(g, board, side, tick)
  fireMaulTowers(g, board, side, tick)
  reapMaulUnits(g, board, side, tick)
  for (const u of board.units) {
    if (u.slowTicks > 0 && --u.slowTicks <= 0) {
      u.slowTicks = 0
      u.slow = 0
    }
    if (u.vulnTicks > 0 && --u.vulnTicks <= 0) {
      u.vulnTicks = 0
      u.vuln = 0
    }
  }
}

function maulTimelinePush(g, entry) {
  const timeline = g.maul.timeline
  timeline.push(entry)
  if (timeline.length > 240) timeline.splice(0, timeline.length - 240)
}

function lockMaulOrders(g, tick) {
  const m = g.maul
  const tuning = cfg()
  const bothAlive = g.hp > 0 && m.rival.hp > 0
  let healthScale = 1
  if (m.finalStretchAnnounced && bothAlive) {
    m.stretchStep = (m.stretchStep ?? 0) + 1
    healthScale = round(1 + tuning.stretchHealthStep * m.stretchStep, 4)
  }
  for (const side of [0, 1]) {
    const state = m.sides[side]
    const board = boardForSide(g, side)
    const payout = tuning.baseIncome + (state.income ?? 0)
    board.gold += payout
    state.lastPayout = payout
    state.nextPayout = tuning.baseIncome + (state.income ?? 0)
    state.payouts = (state.payouts ?? 0) + 1
    state.totalPayout = (state.totalPayout ?? 0) + payout
    const orders = state.orders.map((entry, index) => ({
      id: entry.id,
      orderId: entry.orderId,
      key: entry.key,
      name: entry.name,
      type: entry.type,
      tier: entry.tier,
      tierName: entry.tierName,
      count: entry.count,
      cost: entry.cost,
      income: entry.income,
      issuer: entry.issuer,
      unitGapTicks: entry.unitGapTicks,
      hpScale: entry.hpScale,
      attackScale: entry.attackScale,
      slot: index,
      spawned: 0,
      killed: 0,
      leaked: 0,
      deepest: 0,
    }))
    const launchId = ++m.launchSerial
    const incomeGain = orders.reduce((sum, order) => sum + (order.income ?? 0), 0)
    if (side === 0) {
      for (const order of orders) {
        recordBattleSend(g, order.issuer, order.count)
        recordBattleIncome(g, order.issuer, order.income ?? 0)
      }
    }
    state.income = (state.income ?? 0) + incomeGain
    state.lastIncomeGain = incomeGain
    state.nextPayout = tuning.baseIncome + state.income
    state.launches.push({
      id: launchId,
      side,
      lockTick: tick,
      orders,
      cursor: 0,
      nextReleaseTick: tick + tuning.musterTicks,
      musterTicks: tuning.musterTicks,
      releaseIntervalTicks: tuning.groupIntervalTicks,
      healthScale,
      spawnDone: orders.length === 0,
      revealed: true,
    })
    state.latestLaunchId = launchId
    state.launchesCount = (state.launchesCount ?? 0) + 1
    state.sendsLocked = (state.sendsLocked ?? 0) + orders.length
    state.orders = []
    state.requestIds = []
    maulTimelinePush(g, {
      tick, kind: 'lock', side, payout, incomeGain, income: state.income,
      orders: orders.map(order => ({
        orderId: order.orderId, tier: order.tier, count: order.count, type: order.type, income: order.income,
      })),
      healthScale,
    })
  }
}

function closeMaulOrders(g, tick) {
  const m = g.maul
  if (m.ordersClosed) return
  m.ordersClosed = true
  for (const side of [0, 1]) {
    const state = m.sides[side]
    const board = boardForSide(g, side)
    for (const entry of state.orders) board.gold += entry.cost
    state.orders = []
    state.requestIds = []
  }
  maulTimelinePush(g, { tick, kind: 'ordersClosed', reason: 'cutoff' })
}

function finishMaul(g, winner, reason, tick) {
  const m = g.maul
  if (m.result) return m.result
  const tuning = cfg()
  m.result = {
    winner,
    draw: winner == null,
    reason,
    tick,
    lives: [g.hp, m.rival.hp],
    income: [tuning.baseIncome + (m.sides[0].income ?? 0), tuning.baseIncome + (m.sides[1].income ?? 0)],
    timeout: reason === 'cutoff',
  }
  m.timeline.push({
    tick, kind: 'result', winner, reason, draw: winner == null,
    lives: [g.hp, m.rival.hp],
  })
  g.phase = 'lost'
  g.cleared = winner === 0
  return m.result
}

export function stepMaul(g) {
  const m = g.maul
  const tuning = cfg()
  const tick = g.tick
  const r = m.rival
  const board0 = g
  const board1 = r
  m.clock = tick
  board0.tick = tick
  board1.tick = tick

  if (m.captain?.enabled && !m.ordersClosed && !m.result) stepMaulCaptain(g, tick)

  if (!m.ordersClosed && !m.finalStretchAnnounced && tick >= m.finalStretchTick &&
      g.hp > 0 && r.hp > 0) {
    m.finalStretchAnnounced = true
    m.stretchStep = 0
    maulTimelinePush(g, { tick, kind: 'stretch', healthStep: tuning.stretchHealthStep })
  }

  while (!m.ordersClosed && tick >= m.nextLockTick && m.nextLockTick < m.finalCutoffTick) {
    lockMaulOrders(g, m.nextLockTick)
    m.nextLockTick += tuning.incomeTicks
  }

  if (!m.ordersClosed && tick >= m.finalCutoffTick) closeMaulOrders(g, tick)

  advanceMaulLaunches(g, tick)
  tickMaulBoard(g, board0, 0, tick)
  tickMaulBoard(g, board1, 1, tick)

  if (g.hp <= 0 && r.hp <= 0) finishMaul(g, null, 'simultaneous', tick)
  else if (g.hp <= 0) finishMaul(g, 1, 'breach', tick)
  else if (r.hp <= 0) finishMaul(g, 0, 'breach', tick)
  else if (m.ordersClosed) {
    const spawning = m.sides.some(state => state.launches.some(launch => !launch.spawnDone))
    const alive = board0.units.some(u => u.hp > 0 && !u.reachedKeep) ||
      board1.units.some(u => u.hp > 0 && !u.reachedKeep)
    if (!spawning && !alive) {
      const winner = g.hp > r.hp ? 0 : r.hp > g.hp ? 1 : null
      finishMaul(g, winner, 'cutoff', tick)
    }
  }

  g.tick = tick + 1
  board0.tick = g.tick
  board1.tick = g.tick
  m.clock = g.tick
}

// ---------- actions ----------

function maulOrderEntryInput(g, side, player, command) {
  const m = g.maul
  const tuning = cfg()
  if (m.result) return { error: 'Match over' }
  if (m.ordersClosed) return { error: 'Orders closed' }
  const state = m.sides[side]
  if (!state) return { error: 'Unknown side' }
  const rawKey = command.order ?? command.orderId ?? command.orderType ?? command.send ?? command.sendId
  if (rawKey == null) return { error: 'Unknown order' }
  let tier = command.tier ?? command.version ?? 0
  if (typeof tier === 'string') tier = tier.toLowerCase() === 'veteran' ? 1 : Number(tier) || 0
  const def = findMaulOrder(g, String(rawKey), tier, g.tick)
  if (!def) return { error: 'Unknown order' }
  if (g.tick < def.unlockTick) return { error: 'Order locked' }
  const cap = maulSlotsAt(g, g.tick)
  if (command.requestId != null) {
    const key = String(command.requestId).slice(0, 80)
    if (state.requestIds?.includes(key)) return { ok: true, duplicate: true }
  }
  if (state.orders.length >= cap) return { error: 'Send queue full' }
  const board = boardForSide(g, side)
  if (!spendGold(board, player, def.cost)) return { error: 'Need more gold' }
  const entry = {
    id: ++state.orderSerial,
    key: def.key,
    orderId: def.orderId,
    name: def.name,
    type: def.type,
    tier: def.tier,
    tierName: def.tierName,
    count: def.count,
    cost: def.cost,
    income: def.income,
    unlockTick: def.unlockTick,
    unitGapTicks: def.unitGapTicks,
    hpScale: def.hpScale,
    attackScale: def.attackScale,
    leakDamage: def.leakDamage,
    issuer: player,
    queuedAt: g.tick,
    requestId: command.requestId != null ? String(command.requestId).slice(0, 80) : null,
  }
  state.orders.push(entry)
  state.requestIds ??= []
  if (entry.requestId) {
    state.requestIds.push(entry.requestId)
    if (state.requestIds.length > 128) state.requestIds.splice(0, state.requestIds.length - 128)
  }
  return { ok: true, entry }
}

function orderIndex(state, command, { allowSlot = true } = {}) {
  let id = command.entryId ?? command.orderEntryId
  if (!Number.isInteger(id) && Number.isInteger(command.id)) id = command.id
  if (Number.isInteger(id)) {
    const index = state.orders.findIndex(entry => entry.id === id)
    if (index >= 0) return index
  }
  if (allowSlot) {
    const slot = command.slot ?? command.index ?? command.from
    if (Number.isInteger(slot) && slot >= 0 && slot < state.orders.length) return slot
  }
  return -1
}

function canEditOrder(board, state, entry, player) {
  if (!entry) return false
  const seats = (board.party ?? []).filter(h => h && h.active !== false).map(h => h.player)
  if (new Set(seats).size <= 1) return true
  return entry.issuer === player
}

export function maulQueueOrder(g, side, player, orderId, tier = 0, requestId = null) {
  return maulOrderEntryInput(g, side, player, { orderId, tier, requestId })
}

export function maulCancelOrder(g, side, player, entryId) {
  const m = g.maul
  if (m.result) return { error: 'Match over' }
  if (m.ordersClosed) return { error: 'Orders closed' }
  const state = m.sides[side]
  const board = boardForSide(g, side)
  const index = state.orders.findIndex(entry => entry.id === entryId)
  if (index < 0) return { error: 'Choose an order' }
  const entry = state.orders[index]
  if (!canEditOrder(board, state, entry, player)) return { error: 'Not your order' }
  board.gold += entry.cost
  state.orders.splice(index, 1)
  return { ok: true }
}

export function maulMoveOrder(g, side, player, entryId, to) {
  const m = g.maul
  if (m.result) return { error: 'Match over' }
  if (m.ordersClosed) return { error: 'Orders closed' }
  const state = m.sides[side]
  const board = boardForSide(g, side)
  const index = state.orders.findIndex(entry => entry.id === entryId)
  if (index < 0) return { error: 'Choose an order' }
  if (!canEditOrder(board, state, state.orders[index], player)) return { error: 'Not your order' }
  if (!Number.isInteger(to) || to < 0 || to >= state.orders.length) return { error: 'Invalid position' }
  const [entry] = state.orders.splice(index, 1)
  state.orders.splice(to, 0, entry)
  return { ok: true }
}

export function maulClearOrders(g, side, player) {
  const m = g.maul
  if (m.result) return { error: 'Match over' }
  if (m.ordersClosed) return { error: 'Orders closed' }
  const state = m.sides[side]
  const board = boardForSide(g, side)
  const keep = []
  for (const entry of state.orders) {
    if (!canEditOrder(board, state, entry, player)) {
      keep.push(entry)
      continue
    }
    board.gold += entry.cost
  }
  state.orders = keep
  return { ok: true }
}

export function maulPreviewBuild(g, side, player, i, type) {
  const board = boardForSide(g, side)
  if (!board || board.mode !== 'maul') return { error: 'Unknown land' }
  if (!Number.isInteger(i) || i < 0 || i >= boardTiles(board)) return { error: 'No construction here' }
  if (!Number.isInteger(type) || !maulTowerIndices().includes(type)) return { error: 'Tower unavailable' }
  if (!buildableAt(board, i)) return { error: 'No construction here' }
  if (i === sectorStart(board) || i === sectorEnd(board)) return { error: 'No construction here' }
  if ((board.towers ?? []).some(t => t.i === i)) return { error: 'Occupied tile' }
  if ((board.units ?? []).some(u => u.i === i || u.to === i || overlapsSite(u, i, board.width)))
    return { error: 'Enemy crossing' }
  if ((board.party ?? []).some(h => h && h.active !== false && (h.i === i || h.to === i || overlapsSite(h, i, board.width))))
    return { error: 'Builder crossing' }
  const slots = maulSlotUsage(board)
  const row = slots.rows.get(player)
  if (!row) return { error: 'Deploy first' }
  if (slots.used >= slots.total || row.built >= row.cap) return { error: 'Building limit reached' }
  const cost = rules.towers[type].levels[0].cost
  if (availableGold(board, player) < cost) return { error: 'Need more gold' }
  const towers = [...board.towers, { i, type }]
  const next = routeFor(board, towers, sectorEnd(board), false)
  const start = sectorStart(board)
  if (!(next[start] >= 0)) return { error: 'Keep a path open', next }
  for (const u of board.units ?? []) {
    if (!(u.hp > 0) || u.reachedKeep || u.structure) continue
    if (!(next[u.i] >= 0) || !(next[u.to] >= 0)) return { error: 'Keep a path open', next }
  }
  for (const h of board.party ?? []) {
    if (!h || h.active === false || h.respawn) continue
    if (h.destination) {
      const goal = fieldCell(h.destination[0], h.destination[1], board.width)
      if (goal == null || !(next[goal] >= 0)) return { error: 'Keep a path open', next }
    }
  }
  const paths = walkRoute(board, sectorEnd(board), towers)
  for (const h of board.party ?? []) {
    if (!h || h.active === false || h.respawn) continue
    if (!(paths[h.i] >= 0) || !(paths[h.to] >= 0)) return { error: 'Keep a path open', next }
  }
  return {
    error: null,
    next,
    cost,
    buildTicks: maulBuildTicks(board),
    startsFiringTick: board.tick + maulBuildTicks(board),
    route: routeTiles(next, board),
  }
}

function routeTiles(next, board) {
  const route = []
  const seen = new Set()
  const end = sectorEnd(board)
  let at = sectorStart(board)
  while (at >= 0 && at < next.length && !seen.has(at) && route.length < next.length) {
    seen.add(at)
    route.push(at)
    if (at === end) break
    const step = next[at]
    if (!(step >= 0) || step === at) break
    at = step
  }
  return route
}

export function maulBuild(g, side, player, i, type) {
  const m = g.maul
  if (m.result) return 'Match over'
  const board = boardForSide(g, side)
  if (!board.party.some(h => h.player === player && h.active !== false)) return 'Deploy first'
  const check = maulPreviewBuild(g, side, player, i, type)
  if (check.error) return check.error
  const def = rules.towers[type]
  if (!spendGold(board, player, check.cost)) return 'Need more gold'
  const health = rules.wave.towerHealth
  const tower = {
    id: ++board.towerSerial,
    i, type, hp: health, max: health, level: 0, spent: check.cost,
    ready: board.tick, rangeBonus: specialAt(board, i)?.range ?? 0,
    owner: player, epoch: board.epoch, building: check.buildTicks,
  }
  board.towers.push(tower)
  board.next = check.next
  return undefined
}

export function maulUpgrade(g, side, player, command) {
  const m = g.maul
  if (m.result) return 'Match over'
  const board = boardForSide(g, side)
  if (!board.party.some(h => h.player === player && h.active !== false)) return 'Deploy first'
  let tower = null
  if (Number.isInteger(command.id)) tower = board.towers.find(t => t.id === command.id)
  if (!tower && Number.isInteger(command.i)) tower = board.towers.find(t => t.i === command.i)
  if (!tower) return 'Choose a tower'
  const def = rules.towers[tower.type]
  const next = def?.levels?.[(tower.level ?? 0) + 1]
  if (!next) return 'Maximum level'
  if (!spendGold(board, player, next.cost)) return 'Need more gold'
  tower.level = (tower.level ?? 0) + 1
  tower.spent = (tower.spent ?? 0) + next.cost
  return undefined
}

function moveMaulBuilder(board, player, command) {
  const h = board.party.find(p => p.player === player)
  if (!h) return 'Deploy first'
  const width = board.width
  const tile = Number.isInteger(command.i) ? command.i : fieldCell(command.a, command.b, width)
  if (tile == null || tile < 0 || tile >= boardTiles(board)) return 'Route blocked'
  const paths = walkRoute(board)
  if (!(paths[tile] >= 0)) return 'Route blocked'
  Object.assign(h, station(tile, width))
  return undefined
}

export function runMaulCommand(g, command, player, receipt) {
  const m = g.maul
  const kind = command?.kind
  if (!isMaulMatch(g)) return 'Unknown mode'
  if (!Number.isInteger(player) || player <= 0) return 'Missing player'
  if (m.captain?.enabled && maulSeatSide(g, player) === m.captain.side)
    return 'Side is commanded by a captain'
  const side = maulSideForSeat(g, player, true)
  const board = boardForSide(g, side)
  if (kind === 'deploy') {
    const type = command.type ?? WORKER
    if (!isBuilderType(type)) return 'Choose an available character'
    const h = addMaulBuilder(board, player)
    h.type = type
    if (g.phase === 'lost') return 'Round over'
    return undefined
  }
  if (kind === 'start') return m.result ? 'Round over' : undefined
  if (kind === 'build') {
    const result = maulBuild(g, side, player, command.i, command.type ?? 0)
    return result
  }
  if (kind === 'upgrade') return maulUpgrade(g, side, player, command)
  if (kind === 'sell') return 'Selling is disabled'
  if (kind === 'relocate' || kind === 'relocateTower' || kind === 'moveTower')
    return 'Tower moves are disabled'
  if (kind === 'move' || kind === 'stop') {
    if (kind === 'stop') {
      const h = board.party.find(p => p.player === player)
      if (h) Object.assign(h, station(h.i, board.width))
      return undefined
    }
    return moveMaulBuilder(board, player, command)
  }
  const sendKinds = ['send', 'queueSend', 'cancelSend', 'moveSend', 'reorderSend', 'clearSend', 'maulOrder']
  if (sendKinds.includes(kind)) {
    let action = command.action
    if (!action) {
      if (kind === 'cancelSend') action = 'cancel'
      else if (kind === 'moveSend' || kind === 'reorderSend') action = 'move'
      else if (kind === 'clearSend') action = 'clear'
      else action = 'queue'
    }
    action = String(action).toLowerCase()
    const state = m.sides[side]
    if (action === 'queue' || action === 'enqueue' || action === 'order' || action === 'add') {
      const result = maulOrderEntryInput(g, side, player, command)
      if (result.error) return result.error
      if (receipt && result.entry) receipt.order = { ...result.entry }
      return undefined
    }
    if (action === 'cancel' || action === 'remove' || action === 'delete') {
      let index = orderIndex(state, command)
      let entryId = index >= 0 ? state.orders[index].id : command.entryId ?? command.id
      if (!Number.isInteger(entryId) && Number.isInteger(command.slot)) {
        const slot = command.slot
        if (slot >= 0 && slot < state.orders.length) entryId = state.orders[slot].id
      }
      if (!Number.isInteger(entryId)) return 'Choose an order'
      const result = maulCancelOrder(g, side, player, entryId)
      return result.error
    }
    if (action === 'move' || action === 'reorder' || action === 'up' || action === 'down') {
      let index = orderIndex(state, command)
      if (index < 0) return 'Choose an order'
      const entry = state.orders[index]
      let to = command.to ?? command.toIndex
      if (action === 'up') to = index - 1
      else if (action === 'down') to = index + 1
      if (!Number.isInteger(to) && Number.isInteger(command.slot) && Number.isInteger(command.to))
        to = command.to
      const result = maulMoveOrder(g, side, player, entry.id, to)
      return result.error
    }
    if (action === 'clear' || action === 'clearall' || action === 'cancelall') {
      const result = maulClearOrders(g, side, player)
      return result.error
    }
    return 'Unknown send action'
  }
  if (kind === 'joinSide' || kind === 'side') {
    if (g.phase === 'lost') return 'Round over'
    const wanted = command.side === 1 || command.side === '1' ? 1 : 0
    if (m.sides[wanted].controller === 'captain') return 'Side is commanded by a captain'
    const oldSide = side
    if (oldSide !== wanted) {
      const oldBoard = boardForSide(g, oldSide)
      const newBoard = boardForSide(g, wanted)
      const index = oldBoard.party.findIndex(h => h.player === player)
      if (index >= 0) {
        const [h] = oldBoard.party.splice(index, 1)
        newBoard.party.push(h)
      }
      m.sides[oldSide].seats = m.sides[oldSide].seats.filter(seat => seat !== player)
      if (!m.sides[wanted].seats.includes(player)) m.sides[wanted].seats.push(player)
      m.seatSides[String(player)] = wanted
    }
    return undefined
  }
  return 'Action unavailable'
}

export function departMaul(g, player) {
  if (!isMaulMatch(g)) return false
  for (const side of [0, 1]) {
    const board = boardForSide(g, side)
    const before = board.party.length
    board.party = board.party.filter(h => h.player !== player)
    if (board.party.length !== before) return true
  }
  return false
}

export function retreatMaul(g, player) {
  if (!isMaulMatch(g)) return false
  for (const side of [0, 1]) {
    const board = boardForSide(g, side)
    const h = board.party.find(p => p.player === player)
    if (h) {
      Object.assign(h, station(h.i, board.width))
      return true
    }
  }
  return false
}

// ---------- serialization ----------

function validBoard(state) {
  if (!isRecord(state)) return false
  if (state.mode !== 'maul' || state.area !== MAUL_AREA || state.width !== W) return false
  if (!Number.isInteger(state.seed) || state.seed < 0 || state.seed > 0xffffffff) return false
  if (!['play', 'lost', 'plan'].includes(state.phase)) return false
  if (!Number.isFinite(state.gold) || !Number.isFinite(state.hp)) return false
  if (!['frontier', 'depth', 'tick', 'wave'].every(key => Number.isInteger(state[key]))) return false
  if (!Array.isArray(state.party) || !Array.isArray(state.towers) || !Array.isArray(state.units) ||
      !Array.isArray(state.allies) || !Array.isArray(state.shots) || !Array.isArray(state.next)) return false
  const tiles = state.width * H
  if (state.next.length !== tiles) return false
  if (!state.next.every(v => Number.isInteger(v) && v >= -1 && v < tiles)) return false
  if (!state.towers.every(t => isRecord(t) && Number.isInteger(t.i) && t.i >= 0 && t.i < tiles &&
      Number.isInteger(t.type) && !!rules.towers[t.type])) return false
  if (!state.units.every(u => isRecord(u) && Number.isInteger(u.i) && u.i >= 0 && u.i < tiles &&
      typeof u.type === 'string' && !!rules.wave.enemies[u.type])) return false
  if (!isRecord(state.maulBoard) || state.maulBoard.version !== MAUL_VERSION ||
      !Number.isInteger(state.maulBoard.side)) return false
  return true
}

function validOrderEntry(entry, side) {
  if (!isRecord(entry) || !Number.isInteger(entry.id) || entry.id <= 0) return false
  if (typeof entry.orderId !== 'string' || typeof entry.type !== 'string' || !rules.wave.enemies[entry.type]) return false
  if (!Number.isInteger(entry.tier) || (entry.tier !== 0 && entry.tier !== 1)) return false
  if (!Number.isFinite(entry.cost) || !Number.isFinite(entry.income) || !Number.isInteger(entry.count)) return false
  if (!Number.isInteger(entry.issuer) || entry.issuer <= 0) return false
  return side === 0 || side === 1
}

export function validMaulState(state) {
  if (!isRecord(state) || state.mode !== 'maul') return false
  const m = state.maul
  if (!isRecord(m) || m.version !== MAUL_VERSION) return false
  if (!validBoard(state) || !validBoard(m.rival)) return false
  if (state.seed !== m.rival.seed) return false
  if (!m.rival.maulBoard || m.rival.maulBoard.side !== 1) return false
  if (!state.maulBoard || state.maulBoard.side !== 0) return false
  if (!Number.isInteger(state.tick) || state.tick < 0) return false
  if (!Array.isArray(m.sides) || m.sides.length !== 2) return false
  for (const [index, side] of m.sides.entries()) {
    if (!isRecord(side) || side.side !== index) return false
    if (!Number.isFinite(side.income) || side.income < 0) return false
    if (!Array.isArray(side.orders) || !side.orders.every(entry => validOrderEntry(entry, index))) return false
    if (!Array.isArray(side.launches)) return false
    for (const launch of side.launches) {
      if (!isRecord(launch) || !Number.isInteger(launch.id) || launch.id <= 0) return false
      if (!Number.isFinite(launch.nextReleaseTick) || !Number.isInteger(launch.cursor)) return false
      if (!Array.isArray(launch.orders)) return false
      for (const order of launch.orders) {
        if (!validOrderEntry(order, index)) return false
        if (!Number.isInteger(order.spawned) || order.spawned < 0) return false
      }
    }
  }
  if (!Number.isFinite(m.nextLockTick) || !Number.isFinite(m.finalStretchTick) ||
      !Number.isFinite(m.finalCutoffTick)) return false
  if (!isRecord(m.captain)) return false
  if (!MAUL_STYLES.includes(m.captain.style)) return false
  if (m.captain.side !== 0 && m.captain.side !== 1) return false
  if (!Number.isInteger(m.captain.rngState)) return false
  if (!Array.isArray(m.timeline)) return false
  if (m.result != null && (!isRecord(m.result) ||
      ![null, 0, 1].includes(m.result.winner) || typeof m.result.reason !== 'string')) return false
  return true
}

export function normalizeMaulState(g) {
  const m = g.maul
  for (const board of [g, m.rival]) {
    board.mode = 'maul'
    board.area = MAUL_AREA
    board.width = W
    board.maulBoard ??= { version: MAUL_VERSION, side: board === g ? 0 : 1, nextUnitId: 1 }
    board.maulBoard.version = MAUL_VERSION
    board.party ??= []
    board.towers ??= []
    board.units ??= []
    board.allies ??= []
    board.shots ??= []
    board.pings ??= []
    board.notices ??= []
    board.next ??= routeFor(board, board.towers, sectorEnd(board), false)
    for (const h of board.party) {
      h.cool ??= [0, 0, 0, 0]
      h.orders ??= []
      h.learned ??= {}
    }
    if (!Number.isInteger(board.towerSerial)) board.towerSerial = 0
    if (!Number.isInteger(board.serial)) board.serial = 0
    let maxUnit = board.serial
    for (const u of board.units) if (Number.isInteger(u.id)) maxUnit = Math.max(maxUnit, u.id)
    board.serial = maxUnit
    board.maulBoard.nextUnitId = Math.max(board.maulBoard.nextUnitId ?? 1, maxUnit + 1)
  }
  delete m.rival.maul
  const tuning = cfg()
  m.clock ??= g.tick
  m.seatSides ??= { 1: 0, 2: 1 }
  m.timeline ??= []
  m.launchSerial ??= m.sides.reduce((max, side) =>
    Math.max(max, ...side.launches.map(launch => launch.id), 0), 0)
  m.sides ??= []
  for (const index of [0, 1]) {
    const side = m.sides[index] ?? newSideState(index, index + 1, tuning)
    side.side = index
    side.seats ??= [side.seat ?? index + 1]
    side.income ??= 0
    side.orders ??= []
    side.orderSerial ??= 0
    side.requestIds ??= []
    side.launches ??= []
    side.latestLaunchId ??= 0
    side.launchesCount ??= side.launches.length
    side.sendsLocked ??= side.launches.reduce((sum, l) => sum + l.orders.length, 0)
    side.lastPayout ??= 0
    side.lastIncomeGain ??= 0
    side.payouts ??= 0
    side.totalPayout ??= side.payouts * tuning.baseIncome
    side.lastPayoutToNew ??= tuning.baseIncome + side.income
    side.nextPayout ??= tuning.baseIncome + side.income
    side.rejected ??= 0
    side.controller ??= index === 1 && m.captain?.enabled ? 'captain' : 'human'
    for (const entry of side.orders) {
      entry.requestId ??= null
      entry.issuer ??= side.seat ?? index + 1
    }
    m.sides[index] = side
  }
  m.captain ??= { enabled: false, side: 1, style: 'mason', difficulty: 'normal' }
  m.captain.enabled = m.captain.enabled === true
  m.captain.side = m.captain.side === 0 ? 0 : 1
  m.captain.scout = m.captain.scout !== false
  m.captain.greedy = m.captain.greedy === true
  m.captain.lastPrediction ??= null
  if (!MAUL_STYLES.includes(m.captain.style)) m.captain.style = 'mason'
  m.captain.difficulty ??= g.difficulty ?? 'normal'
  m.captain.nextDecisionTick ??= g.tick
  m.captain.plan ??= null
  m.captain.save ??= null
  m.captain.rngState = Number.isInteger(m.captain.rngState) && m.captain.rngState
    ? m.captain.rngState : (hashSeed(g.seed >>> 0, 0x63617074) || 1)
  m.captain.lastObservationTick ??= -1
  m.captain.lastRouteSig ??= ''
  m.captain.lastThreatSig ??= ''
  m.captain.decisions ??= 0
  m.captain.failures ??= 0
  m.captain.memory ??= {}
  m.captain.cache ??= {}
  m.result ??= null
  g.maul = m
  defineMaulBoards(g)
  return g
}


// ---------- filtered observation ----------

function publicTower(tower) {
  return {
    id: tower.id, i: tower.i, type: tower.type, level: tower.level ?? 0,
    branch: tower.branch ?? null, hp: tower.hp, max: tower.max,
    building: Math.max(0, tower.building ?? 0),
    spent: tower.spent ?? 0, owner: tower.owner ?? null,
    priority: tower.priority ?? null,
  }
}

function publicUnit(u) {
  const [a, b] = position(u)
  return {
    id: u.id, type: u.type, side: u.side, i: u.i, to: u.to, p: u.p ?? 0,
    a: round(a, 3), b: round(b, 3), hp: u.hp, max: u.max,
    launchId: u.launchId ?? null, groupIndex: u.groupIndex ?? null,
    slowTicks: u.slowTicks ?? 0, slow: u.slow ?? 0,
  }
}

function publicLaunch(launch) {
  return {
    id: launch.id, side: launch.side, lockTick: launch.lockTick,
    healthScale: launch.healthScale ?? 1, spawnDone: !!launch.spawnDone,
    cursor: launch.cursor, nextReleaseTick: launch.nextReleaseTick,
    orders: launch.orders.map(order => ({
      orderId: order.orderId, type: order.type, tier: order.tier, count: order.count,
      spawned: order.spawned ?? 0, killed: order.killed ?? 0, leaked: order.leaked ?? 0,
      deepest: order.deepest ?? 0, income: order.income ?? 0, cost: order.cost ?? 0,
      hpScale: order.hpScale ?? 1, attackScale: order.attackScale ?? 1,
      unitGapTicks: order.unitGapTicks ?? cfg().unitGapTicks,
      issuer: order.issuer ?? null,
    })),
  }
}

export function maulObservation(g, viewerSide) {
  const m = g.maul
  const tuning = cfg()
  const own = boardForSide(g, viewerSide)
  const other = boardForSide(g, 1 - viewerSide)
  const boardView = (board, ownBoard) => ({
    side: board.maulBoard.side,
    width: board.width,
    seed: board.seed,
    lives: board.hp,
    towers: board.towers.map(publicTower),
    units: board.units.filter(u => u.hp > 0).map(publicUnit),
    next: [...board.next],
    gold: ownBoard ? board.gold : undefined,
    party: board.party.map(h => ({
      player: h.player, type: h.type, i: h.i, to: h.to, a: round(h.a, 3), b: round(h.b, 3),
    })),
    orders: ownBoard
      ? m.sides[viewerSide].orders.map(entry => ({ ...entry }))
      : undefined,
  })
  const sides = m.sides.map((state, side) => ({
    side,
    lives: boardForSide(g, side).hp,
    income: tuning.baseIncome + (state.income ?? 0),
    incomeGain: state.lastIncomeGain ?? 0,
    lastPayout: state.lastPayout ?? 0,
    nextPayout: tuning.baseIncome + (state.income ?? 0),
    payouts: state.payouts ?? 0,
    totalPayout: state.totalPayout ?? 0,
    slots: maulSlotsAt(g, g.tick),
    latestLaunchId: state.latestLaunchId,
    launches: state.launches.slice(-4).map(publicLaunch),
    historyLaunches: state.launches.map(launch => ({
      id: launch.id, lockTick: launch.lockTick,
      orders: launch.orders.map(order => ({
        orderId: order.orderId, type: order.type, tier: order.tier, count: order.count,
        spawned: order.spawned ?? 0, killed: order.killed ?? 0, leaked: order.leaked ?? 0,
        deepest: order.deepest ?? 0, cost: order.cost ?? 0, income: order.income ?? 0,
      })),
    })),
  }))
  return {
    version: MAUL_VERSION,
    observationTick: g.tick,
    viewerSide,
    clock: {
      tick: g.tick,
      nextLockTick: m.nextLockTick,
      incomeTicks: tuning.incomeTicks,
      finalStretchTick: m.finalStretchTick,
      finalCutoffTick: m.finalCutoffTick,
      finalStretchAnnounced: m.finalStretchAnnounced,
      ordersClosed: m.ordersClosed,
      slots: maulSlotsAt(g, g.tick),
      stretchStep: m.stretchStep ?? 0,
      result: m.result ? { ...m.result } : null,
    },
    own: boardView(own, true),
    opponent: boardView(other, false),
    sides,
    orders: maulOrderCatalog(g).map(order => ({ ...order })),
    ownOrders: m.sides[viewerSide].orders.map(entry => ({ ...entry })),
    ownIncome: tuning.baseIncome + (m.sides[viewerSide].income ?? 0),
    ownSlots: maulSlotsAt(g, g.tick),
    createdBySide: m.sides.map(state => state.controller),
  }
}

// ---------- shared captain policy ----------

const CAPTAIN_DIFFICULTY = {
  easy: { reaction: 100, candidates: 4, pairs: 1, horizon: 1, nearBest: 0.55, uncertainty: 1.35, counterDiscount: 0.9 },
  normal: { reaction: 45, candidates: 8, pairs: 2, horizon: 2, nearBest: 0.2, uncertainty: 1, counterDiscount: 0.74 },
  hard: { reaction: 18, candidates: 14, pairs: 4, horizon: 3, nearBest: 0, uncertainty: 0.82, counterDiscount: 0.55 },
  brutal: { reaction: 10, candidates: 20, pairs: 6, horizon: 3, nearBest: 0, uncertainty: 0.72, counterDiscount: 0.46 },
  nightmare: { reaction: 6, candidates: 24, pairs: 8, horizon: 4, nearBest: 0, uncertainty: 0.62, counterDiscount: 0.4 },
}

function captainParams(c) {
  return CAPTAIN_DIFFICULTY[c.difficulty] ?? CAPTAIN_DIFFICULTY.normal
}

function captainRandom(c) {
  let x = (c.rngState >>> 0) || 1
  x ^= x << 13
  x ^= x >>> 17
  x ^= x << 5
  c.rngState = x >>> 0
  return (c.rngState >>> 0) / 0x100000000
}

function routePathFromNext(next, board) {
  const path = []
  if (!Array.isArray(next)) return path
  const start = sectorStart(board), end = sectorEnd(board)
  const seen = new Set()
  let at = start
  while (at >= 0 && at < next.length && !seen.has(at) && path.length < next.length) {
    if (at === end) break
    seen.add(at)
    path.push(at)
    const step = next[at]
    if (!(step >= 0) || step === at) break
    at = step
  }
  return path
}

function towerFake(t, mapBoard, overrides = {}) {
  const building = Math.max(0, t.building ?? 0)
  return {
    i: t.i, type: t.type, level: t.level ?? 0, branch: t.branch ?? null,
    hp: t.hp ?? rules.wave.towerHealth, max: t.max ?? rules.wave.towerHealth,
    id: t.id ?? null, owner: t.owner ?? 0, building,
    rangeBonus: specialAt(mapBoard, t.i)?.range ?? 0,
    ...overrides,
  }
}

function plannedTower(i, type, mapBoard, building) {
  const health = rules.wave.towerHealth
  return {
    i, type, level: 0, branch: null, hp: health, max: health, id: null, owner: 0,
    building, planned: true, rangeBonus: specialAt(mapBoard, i)?.range ?? 0,
  }
}

function towerDamagePerShot(stats, def) {
  const armor = def?.armor ?? 0
  const resist = def?.resist ?? 0
  const plate = Math.max(0, Number(def?.plate) || 0)
  let physical = (stats.attack ?? 0) * (100 - armor) / 100
  if (plate > 0 && physical > 0) physical = Math.max(0, physical - plate)
  const magic = (stats.magic ?? 0) * (100 - resist) / 100
  const raw = physical + magic
  return raw > 0 ? Math.max(1, Math.round(raw)) : 0
}

function unionLength(intervals) {
  if (!intervals.length) return 0
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  let total = 0
  let start = intervals[0][0], end = intervals[0][1]
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i]
    if (s > end) {
      total += end - start
      start = s
      end = e
    } else if (e > end) end = e
  }
  total += end - start
  return total
}

function groupStartIndex(path, mapBoard, group, px, py) {
  if (group.liveTile != null) {
    const exact = path.indexOf(group.liveTile)
    if (exact >= 0) return exact
    let best = 0, bestDistance = Infinity
    const tx = x(group.liveTile, mapBoard.width ?? W), ty = y(group.liveTile, mapBoard.width ?? W)
    for (let k = 0; k < path.length; k++) {
      const d = Math.hypot(px[k] - tx, py[k] - ty)
      if (d < bestDistance) {
        bestDistance = d
        best = k
      }
    }
    return best
  }
  if (!path.length) return 0
  return clamp(group.startIndex ?? 0, 0, path.length - 1)
}

// Estimate leaked lives for one defense layout against a list of threat
// cohorts. The model uses the real route, spawn spacing, turn pauses, plate,
// splash overlap, slow fields and tower construction delays rather than raw
// path length.
function estimateLeaks(mapBoard, path, towers, groups, tuning) {
  const P = path.length
  let rawLeakTotal = 0
  const byType = {}
  for (const group of groups) {
    if (!(group.count > 0)) continue
    const stats = rules.wave.enemies[group.type]
    if (!stats) continue
    const leak = Math.max(1, group.unitLeak ?? stats.leak ?? (group.type === 'ox' ? 4 : 1))
    rawLeakTotal += group.count * leak
    byType[group.type] = (byType[group.type] ?? 0) + group.count
  }
  if (!P) return { leaks: rawLeakTotal, byType, allLeak: true, prevented: 0 }
  const width = mapBoard.width ?? W
  const px = new Float64Array(P), py = new Float64Array(P)
  for (let k = 0; k < P; k++) {
    px[k] = x(path[k], width)
    py[k] = y(path[k], width)
  }
  const slowAt = new Float64Array(P)
  const fakeTowers = towers.filter(t => t && (t.hp == null || t.hp > 0))
  for (const tower of fakeTowers) {
    const stats = towerStats(tower)
    if (!(stats.slow > 0 && stats.slowTicks > 0)) continue
    const reach = range(tower, mapBoard)
    if (!(reach > 0)) continue
    const tx = x(tower.i, width), ty = y(tower.i, width)
    for (let k = 0; k < P; k++) {
      if (Math.hypot(px[k] - tx, py[k] - ty) <= reach)
        slowAt[k] = Math.max(slowAt[k], stats.slow)
    }
  }
  const arrivalCache = new Map()
  function arrivalFor(type) {
    let data = arrivalCache.get(type)
    if (data) return data
    const stats = rules.wave.enemies[type]
    const speed = Math.max(0.001, stats?.speed ?? 0.05)
    const arrival = new Float64Array(P + 1)
    arrival[0] = 0
    const turnPause = rules.wave.turnPause ?? 12
    for (let k = 0; k < P; k++) {
      const slow = Math.min(95, slowAt[k])
      const factor = 1 - slow / 100
      const step = 1 / (speed * Math.max(0.05, factor))
      let turn = 0
      if (k > 0 && k < P - 1) {
        const dx1 = px[k] - px[k - 1], dy1 = py[k] - py[k - 1]
        const dx2 = px[k + 1] - px[k], dy2 = py[k + 1] - py[k]
        if (dx1 * dx2 + dy1 * dy2 <= 0) turn = turnPause
      }
      arrival[k + 1] = arrival[k] + step + turn
    }
    data = { arrival, speed }
    arrivalCache.set(type, data)
    return data
  }
  const totalUnitsByType = {}
  for (const group of groups) {
    if (!(group.count > 0)) continue
    totalUnitsByType[group.type] = (totalUnitsByType[group.type] ?? 0) + group.count
  }
  const hpByGroup = new Float64Array(groups.length)
  const unitHpByGroup = new Float64Array(groups.length)
  const leakByGroup = new Float64Array(groups.length)
  const damageByGroup = new Float64Array(groups.length)
  const typeByGroup = []
  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi]
    const stats = rules.wave.enemies[group.type]
    typeByGroup[gi] = group.type
    if (!(group.count > 0) || !stats) continue
    const unitHp = Math.max(1, stats.hp * (group.hpScale ?? 1) * (group.hpRatio ?? 1))
    unitHpByGroup[gi] = unitHp
    hpByGroup[gi] = unitHp * group.count
    leakByGroup[gi] = Math.max(1, group.unitLeak ?? stats.leak ?? (group.type === 'ox' ? 4 : 1))
  }
  const densityCache = new Map()
  function densityFor(radius) {
    const key = Math.round(radius * 100)
    let list = densityCache.get(key)
    if (list) return list
    list = new Float64Array(P)
    for (let k = 0; k < P; k++) {
      let count = 0
      for (let j = 0; j < P; j++)
        if (Math.hypot(px[k] - px[j], py[k] - py[j]) <= radius) count++
      list[k] = count
    }
    densityCache.set(key, list)
    return list
  }
  for (const tower of fakeTowers) {
    const stats = towerStats(tower)
    const delay = Math.max(1, stats.delay ?? 1)
    const reach = range(tower, mapBoard)
    if (!(reach > 0)) continue
    const tx = x(tower.i, width), ty = y(tower.i, width)
    const runs = []
    let runStart = -1, runEnd = -1
    for (let k = 0; k < P; k++) {
      if (Math.hypot(px[k] - tx, py[k] - ty) <= reach) {
        if (runStart < 0) runStart = k
        runEnd = k
      } else if (runStart >= 0) {
        runs.push([runStart, runEnd])
        runStart = -1
      }
    }
    if (runStart >= 0) runs.push([runStart, runEnd])
    if (!runs.length) continue
    const towerStart = Math.max(0, tower.building ?? 0)
    const intervalsAll = []
    const exposure = new Float64Array(groups.length)
    for (let gi = 0; gi < groups.length; gi++) {
      const group = groups[gi]
      if (!(group.count > 0) || !rules.wave.enemies[group.type]) continue
      const data = arrivalFor(group.type)
      const startIndex = groupStartIndex(path, mapBoard, group, px, py)
      const gap = Math.max(1, group.unitGapTicks ?? tuning.unitGapTicks)
      const units = Math.min(group.count, 32)
      for (let n = 0; n < units; n++) {
        const spawnDelay = (group.delayTicks ?? 0) + n * gap
        const base = data.arrival[startIndex]
        for (const [a0, b] of runs) {
          const a = Math.max(a0, startIndex)
          if (a > b) continue
          const relStart = data.arrival[a] - base
          const relEnd = data.arrival[b + 1] - base
          let s = spawnDelay + relStart, e = spawnDelay + relEnd
          if (e <= towerStart) continue
          if (s < towerStart) s = towerStart
          if (e > s) {
            exposure[gi] += e - s
            intervalsAll.push([s, e])
          }
        }
      }
    }
    if (!intervalsAll.length) continue
    const union = unionLength(intervalsAll)
    if (!(union > 0)) continue
    const shots = Math.floor(union / delay) + 1
    let totalExposure = 0
    for (let gi = 0; gi < groups.length; gi++) totalExposure += exposure[gi]
    if (!(totalExposure > 0)) continue
    let densityAvg = 0
    if (stats.radius > 0) {
      const density = densityFor(stats.radius)
      let sum = 0, count = 0
      for (const [a, b] of runs)
        for (let k = a; k <= b; k++) {
          sum += density[k]
          count++
        }
      densityAvg = count ? sum / count : 1
    }
    for (let gi = 0; gi < groups.length; gi++) {
      if (!(exposure[gi] > 0)) continue
      const group = groups[gi]
      const def = rules.wave.enemies[group.type]
      if (!def) continue
      const rawDamage = towerDamagePerShot(stats, def)
      if (!(rawDamage > 0)) continue
      let hits = 1
      if (stats.radius > 0) {
        const gap = group.unitGapTicks ?? tuning.unitGapTicks
        const spacing = Math.max(0.25, gap * Math.max(0.001, def.speed))
        const cap = Math.min(5, Math.max(1, totalUnitsByType[group.type] ?? 1))
        hits = clamp(densityAvg / spacing, 1, cap)
      }
      const share = shots * exposure[gi] / totalExposure
      const unitHp = unitHpByGroup[gi]
      const effective = Math.min(rawDamage, unitHp) * hits
      damageByGroup[gi] += share * effective
    }
  }
  let leaks = 0
  const details = []
  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi]
    if (!(group.count > 0) || !rules.wave.enemies[group.type]) continue
    const hp = hpByGroup[gi]
    if (!(hp > 0)) continue
    const damage = damageByGroup[gi]
    const killedFraction = damage > 0 ? 1 - Math.exp(-1.35 * damage / hp) : 0
    const killed = Math.min(group.count, killedFraction * group.count)
    const leaked = Math.max(0, group.count - killed)
    const lost = leaked * leakByGroup[gi]
    leaks += lost
    details.push({
      type: group.type, source: group.source ?? null, count: group.count,
      killed, leaked, lost, damage,
    })
  }
  return { leaks, byType, details, rawLeakTotal, allLeak: false }
}

function trailingQuiet(history) {
  let quiet = 0
  for (let i = (history?.length ?? 0) - 1; i >= 0; i--) {
    if (history[i].orders?.length === 0) quiet++
    else break
  }
  return quiet
}

function estimateOpponentBudget(g, side, obs, tick, params) {
  const tuning = cfg()
  const oppSide = 1 - side
  const opp = obs.sides[oppSide]
  const history = opp.historyLaunches ?? []
  let visibleSpend = 0
  for (const tower of obs.opponent.towers ?? []) visibleSpend += Number(tower.spent) || 0
  for (const launch of history) {
    for (const order of launch.orders ?? []) {
      if (Number.isFinite(order.cost)) visibleSpend += order.cost
      else {
        const def = findMaulOrder(g, order.orderId, order.tier ?? 0, tick)
        visibleSpend += def?.cost ?? 0
      }
    }
  }
  const estGold = Math.max(0, tuning.openingGold + (opp.totalPayout ?? 0) - visibleSpend)
  const quiet = trailingQuiet(history)
  const factor = params.uncertainty * (1 + Math.min(2, quiet) * 0.15)
  const nextPayout = opp.nextPayout ?? tuning.baseIncome
  const available = Math.max(0, estGold + nextPayout) * factor
  const catalogue = obs.orders ?? maulOrderCatalog(g)
  const unlocked = catalogue.filter(order => !order.locked)
  const minCost = unlocked.reduce((min, order) => Math.min(min, order.cost), Infinity)
  const maxGroups = Math.max(1, Math.min(maulSlotsAt(g, tick),
    Math.floor(available / Math.max(1, minCost))))
  return { estGold, available, nextPayout, maxGroups, visibleSpend, quiet }
}

function plausibleOpponentCounter(g, side, obs, ownBoard, tick, path) {
  const towers = obs.own.towers ?? []
  const width = ownBoard.width ?? W
  const exitStart = Math.floor(path.length * 0.7)
  let splash = 0, small = 0, slow = 0, longRange = 0, exitCover = 0
  for (const tower of towers) {
    const fake = towerFake(tower, ownBoard)
    const stats = towerStats(fake)
    const reach = range(fake, ownBoard)
    if (stats.radius > 0) splash++
    if ((stats.attack ?? 0) > 0 && (stats.attack ?? 0) <= 6) small++
    if ((stats.slow ?? 0) > 0 || (stats.slowTicks ?? 0) > 0) slow++
    if ((stats.range ?? 0) >= 5) longRange++
    const tx = x(tower.i, width), ty = y(tower.i, width)
    let covers = false
    for (let k = exitStart; k < path.length; k++)
      if (Math.hypot(x(path[k], width) - tx, y(path[k], width) - ty) <= reach) {
        covers = true
        break
      }
    if (covers) exitCover++
  }
  const catalogue = obs.orders ?? maulOrderCatalog(g)
  const unlocked = catalogue.filter(order => !order.locked && order.tier === 0)
  const has = id => unlocked.find(order => order.orderId === id)
  const exitRatio = towers.length ? exitCover / Math.max(1, Math.min(3, towers.length)) : 0
  let pick
  if (towers.length === 0) pick = has('runners') ?? has('patrol')
  else if (splash > 0 && splash * 2 >= towers.length) pick = has('ox') ?? has('guard') ?? has('patrol')
  else if (small > 0 && small >= longRange + slow) pick = has('guard') ?? has('runners') ?? has('patrol')
  else if (exitRatio < 0.55) pick = has('runners') ?? has('patrol')
  else if (longRange > 0 || slow > 0) pick = has('skitters') ?? has('patrol')
  else pick = has('patrol')
  return { orderId: pick?.orderId ?? 'patrol', tier: pick?.tier ?? 0 }
}

function buildCaptainThreats(g, side, obs, tick, params) {
  const tuning = cfg()
  const ownBoard = boardForSide(g, side)
  const oppSide = 1 - side
  const path = routePathFromNext(obs.own.next, ownBoard)
  const groups = []
  for (const unit of obs.own.units ?? []) {
    if (unit.side !== oppSide) continue
    groups.push({
      source: 'live', liveTile: unit.i, type: unit.type, count: 1,
      hpRatio: clamp(unit.hp / Math.max(1, unit.max), 0.05, 1),
      hpScale: 1, attackScale: 1, unitLeak: null,
      delayTicks: 0, unitGapTicks: tuning.unitGapTicks,
    })
  }
  const opp = obs.sides[oppSide]
  for (const launch of opp.launches ?? []) {
    if (launch.spawnDone) continue
    const releaseDelta = Math.max(0, launch.nextReleaseTick - tick)
    const interval = launch.releaseIntervalTicks ?? tuning.groupIntervalTicks
    launch.orders.forEach((order, index) => {
      const remaining = Math.max(0, order.count - (order.spawned ?? 0))
      if (!remaining) return
      const delay = index < launch.cursor
        ? 0
        : releaseDelta + Math.max(0, index - launch.cursor) * interval
      groups.push({
        source: 'revealed', type: order.type, count: remaining,
        hpRatio: 1, hpScale: order.hpScale ?? 1, attackScale: order.attackScale ?? 1,
        unitLeak: null, delayTicks: delay,
        unitGapTicks: order.unitGapTicks ?? tuning.unitGapTicks,
        launchId: launch.id, orderId: order.orderId, tier: order.tier,
      })
    })
  }
  const catalogue = obs.orders ?? maulOrderCatalog(g)
  const unlocked = catalogue.filter(order => !order.locked)
  const counter = plausibleOpponentCounter(g, side, obs, ownBoard, tick, path)
  const budget = estimateOpponentBudget(g, side, obs, tick, params)
  const history = opp.historyLaunches ?? []
  const recent = history.filter(launch => launch.orders?.length).slice(-3)
  const quiet = trailingQuiet(history)
  let targetGroups = Math.max(1, Math.min(maulSlotsAt(g, tick), budget.maxGroups))
  if (quiet > 0) targetGroups = Math.min(maulSlotsAt(g, tick), targetGroups + Math.min(2, quiet))
  const flat = recent.flatMap(launch => launch.orders.map(order => ({ orderId: order.orderId, tier: order.tier ?? 0 })))
  const picks = [counter]
  let cursor = 0
  while (picks.length < targetGroups) {
    picks.push(flat.length ? flat[cursor % flat.length] : { orderId: 'patrol', tier: 0 })
    cursor++
  }
  const nextLock = obs.clock.nextLockTick
  const lockDelta = Math.max(0, nextLock - tick)
  picks.forEach((pick, index) => {
    let def = findMaulOrder(g, pick.orderId, pick.tier ?? 0, Math.max(tick, nextLock))
    if (!def || (def.locked && def.unlockTick > nextLock))
      def = unlocked.find(order => order.orderId === 'patrol') ?? unlocked[0]
    if (!def) return
    const delay = lockDelta + tuning.musterTicks + index * tuning.groupIntervalTicks
    groups.push({
      source: 'forecast', type: def.type, count: def.count,
      hpRatio: 1, hpScale: def.hpScale ?? 1, attackScale: def.attackScale ?? 1,
      unitLeak: def.unitLeak, delayTicks: delay,
      unitGapTicks: def.unitGapTicks ?? tuning.unitGapTicks,
      orderId: def.orderId, tier: def.tier,
    })
  })
  return { groups, path, counter, budget, quiet }
}

function layoutLegal(g, side, towers) {
  const board = boardForSide(g, side)
  const next = routeFor(board, towers, sectorEnd(board), false)
  const start = sectorStart(board)
  if (!(next[start] >= 0)) return null
  for (const u of board.units ?? []) {
    if (!(u.hp > 0) || u.reachedKeep || u.structure) continue
    if (!(next[u.i] >= 0) || !(next[u.to] >= 0)) return null
  }
  return next
}

function captainTileScore(mapBoard, tile, path, pathSet) {
  const width = mapBoard.width ?? W
  const tx = x(tile, width), ty = y(tile, width)
  let cover = 0
  for (const p of path)
    if (Math.hypot(x(p, width) - tx, y(p, width) - ty) <= 5.6) cover++
  let rockAdj = 0
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const c = tx + dx, r = ty + dy
    if (c < 0 || c >= width || r < 0 || r >= H) continue
    const neighbor = r * width + c
    if (treeAt(mapBoard, neighbor)) rockAdj++
  }
  return cover + (pathSet.has(tile) ? 5 : 0) + rockAdj * 1.4
}

function analyzeOpponentDefense(obs, mapBoard, tick) {
  const path = routePathFromNext(obs.opponent.next, mapBoard)
  const width = mapBoard.width ?? W
  const towers = obs.opponent.towers ?? []
  let splash = 0, smallHits = 0, slow = 0, longRange = 0, single = 0
  const covered = new Uint8Array(path.length)
  for (const tower of towers) {
    const fake = towerFake(tower, mapBoard)
    const stats = towerStats(fake)
    const reach = range(fake, mapBoard)
    if (stats.radius > 0) splash++
    if ((stats.attack ?? 0) > 0 && (stats.attack ?? 0) <= 6) smallHits++
    if ((stats.slow ?? 0) > 0 || (stats.slowTicks ?? 0) > 0) slow++
    if ((stats.range ?? 0) >= 5) longRange++
    if ((stats.attack ?? 0) >= 8 || (stats.magic ?? 0) >= 16) single++
    const tx = x(tower.i, width), ty = y(tower.i, width)
    if (!(reach > 0)) continue
    for (let k = 0; k < path.length; k++)
      if (Math.hypot(x(path[k], width) - tx, y(path[k], width) - ty) <= reach) covered[k] = 1
  }
  const exitStart = Math.floor(path.length * 0.7)
  let exitTiles = 0, exitCovered = 0, allCovered = 0
  for (let k = 0; k < path.length; k++) {
    if (covered[k]) allCovered++
    if (k >= exitStart) {
      exitTiles++
      if (covered[k]) exitCovered++
    }
  }
  const exitCoverage = exitTiles ? exitCovered / exitTiles : 0
  const coverage = path.length ? allCovered / path.length : 0
  const profile = {
    splash, smallHits, slow, longRange, single, coverage, exitCoverage,
    towers: towers.length,
  }
  profile.kind = splash > 0 && splash * 2 >= Math.max(1, towers.length) ? 'splash'
    : smallHits >= 2 && smallHits >= longRange + slow ? 'small-hits'
      : exitCoverage < 0.55 ? 'weak-exit'
        : longRange + slow > 0 ? 'slow-single'
          : 'plain'
  return profile
}

function generateDefenseOptions(g, side, obs, tick, params, forecast, modelCache) {
  const tuning = cfg()
  const board = boardForSide(g, side)
  const mapBoard = board
  const currentTowers = obs.own.towers.map(t => towerFake(t, mapBoard))
  const basePath = routePathFromNext(obs.own.next, mapBoard)
  const baseEstimate = estimateLeaks(mapBoard, basePath, currentTowers, forecast.groups, tuning)
  const options = [{
    actions: [], cost: 0, towers: currentTowers, path: basePath,
    leaks: baseEstimate, prevented: 0, slotsUsed: currentTowers.length,
    kind: 'none',
  }]
  const gold = obs.own.gold ?? 0
  const slots = obs.ownSlots ?? maulSlotsAt(g, tick)
  if (currentTowers.length < slots) {
    const occupied = new Set(currentTowers.map(t => t.i))
    const pathSet = new Set(basePath)
    const candidates = []
    const maxTile = Math.min(W * H, boardTiles(board))
    for (let i = 0; i < maxTile; i++) {
      if (occupied.has(i) || i === sectorStart(board) || i === sectorEnd(board)) continue
      if (!buildableAt(board, i)) continue
      const score = captainTileScore(board, i, basePath, pathSet)
      if (score > 0) candidates.push({ i, score })
    }
    candidates.sort((a, b) => b.score - a.score || a.i - b.i)
    const tileLimit = clamp(params.candidates, 3, 10)
    const tiles = candidates.slice(0, tileLimit).map(entry => entry.i)
    const buildTicks = maulBuildTicks(board)
    const towerTypes = maulTowerIndices()
    const singles = []
    const modelKey = (towers, path) => {
      let key = path.length ? path.join(',') : 'none'
      for (const t of towers) key += '|' + t.i + ':' + t.type + ':' + (t.level ?? 0) + ':' + (t.building ?? 0)
      return key
    }
    for (const tile of tiles) {
      for (const type of towerTypes) {
        const def = rules.towers[type]
        const cost = def.levels[0].cost
        if (cost > gold) continue
        const planned = plannedTower(tile, type, mapBoard, buildTicks)
        const layout = [...currentTowers, planned]
        const next = layoutLegal(g, side, layout)
        if (!next) continue
        const path = routePathFromNext(next, mapBoard)
        const cacheKey = modelKey(layout, path)
        let estimate = modelCache.get(cacheKey)
        if (!estimate) {
          estimate = estimateLeaks(mapBoard, path, layout, forecast.groups, tuning)
          modelCache.set(cacheKey, estimate)
        }
        const prevented = Math.max(0, baseEstimate.leaks - estimate.leaks)
        const option = {
          actions: [{ kind: 'build', i: tile, type }],
          cost, towers: layout, path, leaks: estimate, prevented,
          slotsUsed: currentTowers.length + 1, kind: 'build', tile, type,
          rank: prevented / Math.max(1, cost) * 60 + prevented * 2 + Math.max(0, slots - currentTowers.length - 1) * 0.04,
        }
        options.push(option)
        singles.push(option)
      }
    }
    // Two-placement wall prefixes: a tile that changes no path on its own can
    // still be the first half of a useful double pass.
    singles.sort((a, b) => b.rank - a.rank || a.cost - b.cost || a.tile - b.tile)
    const pairBase = singles.slice(0, Math.min(8, singles.length))
    let pairsMade = 0
    const pairLimit = g.maul.captain?.greedy ? 0 : params.pairs
    for (let a = 0; a < pairBase.length && pairsMade < pairLimit; a++) {
      for (let b = a + 1; b < pairBase.length && pairsMade < pairLimit; b++) {
        const first = pairBase[a], second = pairBase[b]
        if (first.tile === second.tile) continue
        const distance = Math.hypot(x(first.tile, W) - x(second.tile, W), y(first.tile, W) - y(second.tile, W))
        if (distance > 4.5) continue
        if (first.cost + second.cost > gold) continue
        const plannedFirst = plannedTower(first.tile, first.type, mapBoard, buildTicks)
        const nextFirst = layoutLegal(g, side, [...currentTowers, plannedFirst])
        if (!nextFirst) continue
        const plannedSecond = plannedTower(second.tile, second.type, mapBoard, buildTicks)
        const layout = [...currentTowers, plannedFirst, plannedSecond]
        const next = layoutLegal(g, side, layout)
        if (!next) continue
        const path = routePathFromNext(next, mapBoard)
        const cacheKey = modelKey(layout, path)
        let estimate = modelCache.get(cacheKey)
        if (!estimate) {
          estimate = estimateLeaks(mapBoard, path, layout, forecast.groups, tuning)
          modelCache.set(cacheKey, estimate)
        }
        const cost = first.cost + second.cost
        const prevented = Math.max(0, baseEstimate.leaks - estimate.leaks)
        options.push({
          actions: [
            { kind: 'build', i: first.tile, type: first.type },
            { kind: 'build', i: second.tile, type: second.type },
          ],
          cost, towers: layout, path, leaks: estimate, prevented,
          slotsUsed: currentTowers.length + 2, kind: 'buildPair',
          rank: prevented / Math.max(1, cost) * 60 + prevented * 2,
        })
        pairsMade++
      }
    }
  }
  // Upgrades at the slot cap and as a short combination option.
  const upgrades = []
  for (let index = 0; index < currentTowers.length; index++) {
    const tower = currentTowers[index]
    const def = rules.towers[tower.type]
    const nextLevel = def?.levels?.[(tower.level ?? 0) + 1]
    if (!nextLevel) continue
    const cost = nextLevel.cost
    if (cost > gold) continue
    const upgraded = { ...tower, level: (tower.level ?? 0) + 1 }
    const layout = currentTowers.map((entry, i) => i === index ? upgraded : entry)
    const cacheKey = 'up:' + index + ':' + (upgraded.level) + '|' + basePath.length
    let estimate = modelCache.get(cacheKey)
    if (!estimate) {
      estimate = estimateLeaks(mapBoard, basePath, layout, forecast.groups, tuning)
      modelCache.set(cacheKey, estimate)
    }
    const prevented = Math.max(0, baseEstimate.leaks - estimate.leaks)
    const option = {
      actions: [{ kind: 'upgrade', id: tower.id, i: tower.i }],
      cost, towers: layout, path: basePath, leaks: estimate, prevented,
      slotsUsed: currentTowers.length, kind: 'upgrade', towerId: tower.id, towerIndex: index,
      rank: prevented / Math.max(1, cost) * 60 + prevented * 2,
    }
    options.push(option)
    upgrades.push(option)
  }
  upgrades.sort((a, b) => b.rank - a.rank)
  // Short upgrade + cheap wall combination.
  if (upgrades.length && gold > 0 && g.maul.captain?.greedy !== true) {
    const cheapWalls = options.filter(option => option.kind === 'build')
      .sort((a, b) => a.cost - b.cost || b.prevented - a.prevented).slice(0, 3)
    let combos = 0
    for (const up of upgrades.slice(0, 3)) {
      for (const wall of cheapWalls) {
        if (combos >= params.pairs) break
        if (up.cost + wall.cost > gold) continue
        const upgradedTower = up.towers[up.towerIndex]
        const planned = plannedTower(wall.tile, wall.type, mapBoard, maulBuildTicks(board))
        const layout = [...currentTowers.map((t, i) => i === up.towerIndex ? upgradedTower : t), planned]
        const next = layoutLegal(g, side, layout)
        if (!next) continue
        const path = routePathFromNext(next, mapBoard)
        const estimate = estimateLeaks(mapBoard, path, layout, forecast.groups, tuning)
        const cost = up.cost + wall.cost
        options.push({
          actions: [...up.actions, ...wall.actions],
          cost, towers: layout, path, leaks: estimate,
          prevented: Math.max(0, baseEstimate.leaks - estimate.leaks),
          slotsUsed: currentTowers.length + 1, kind: 'combo',
          rank: Math.max(0, baseEstimate.leaks - estimate.leaks) / Math.max(1, cost) * 60,
        })
        combos++
      }
      if (combos >= params.pairs) break
    }
  }
  // Prune: keep no-op, the strongest holds, the cheapest holds and the best
  // value per gold. This bounds candidate work without dropping a leaner hold.
  const limit = clamp(params.candidates + 4, 6, 20)
  if (options.length > limit) {
    const keep = new Map()
    const add = option => { if (option) keep.set(option.kind + ':' + option.actions.map(a => `${a.kind}:${a.i ?? a.id}:${a.type ?? ''}`).join(','), option) }
    add(options[0])
    const byPrevented = [...options].sort((a, b) => b.prevented - a.prevented || a.cost - b.cost)
    for (const option of byPrevented.slice(0, Math.ceil(limit * 0.45))) add(option)
    const byValue = [...options].filter(o => o.prevented > 0)
      .sort((a, b) => b.rank - a.rank || a.cost - b.cost)
    for (const option of byValue.slice(0, Math.ceil(limit * 0.35))) add(option)
    const byCost = [...options].filter(o => o.prevented > 0)
      .sort((a, b) => a.cost - b.cost || b.prevented - a.prevented)
    for (const option of byCost.slice(0, Math.ceil(limit * 0.25))) add(option)
    return [...keep.values()].slice(0, limit)
  }
  return options
}

function orderDescriptor(def) {
  const leak = def.unitLeak ?? Math.max(1, rules.wave.enemies[def.type]?.leak ?? (def.type === 'ox' ? 4 : 1))
  return {
    key: def.key ?? (def.orderId + (def.tier ? ':veteran' : '')),
    orderId: def.orderId, tier: def.tier ?? 0, name: def.name ?? def.orderId,
    type: def.type, count: def.count, cost: def.cost, income: def.income ?? 0,
    unitGapTicks: def.unitGapTicks ?? cfg().unitGapTicks,
    hpScale: def.hpScale ?? 1, attackScale: def.attackScale ?? 1,
    unitLeak: leak, leakDamage: leak * def.count, unlockTick: def.unlockTick ?? 0,
  }
}

function existingOrderDescriptors(obs, g, tick) {
  const list = []
  for (const entry of obs.ownOrders ?? []) {
    const def = findMaulOrder(g, entry.orderId, entry.tier ?? 0, tick)
    if (!def) continue
    const descriptor = orderDescriptor({ ...def, ...entry, cost: 0 })
    descriptor.alreadyPaid = true
    list.push(descriptor)
  }
  return list
}

function evaluateRaid(g, side, obs, tick, orders, opponentBudget, params, sendCache, scout = true) {
  if (!orders.length) return { enemyLeaks: 0, rawLeaks: 0, counterUsed: false }
  const opponentSide = 1 - side
  const mapBoard = boardForSide(g, side)
  const tuning = cfg()
  const key = orders.map(order => `${order.key ?? order.orderId}:${order.tier ?? 0}`).join(',')
  if (sendCache.has(key)) return sendCache.get(key)
  const oppPath = routePathFromNext(obs.opponent.next, mapBoard)
  const oppTowers = scout ? (obs.opponent.towers ?? []).map(t => towerFake(t, mapBoard)) : []
  const lockDelta = Math.max(0, obs.clock.nextLockTick - tick)
  const groups = orders.map((order, index) => ({
    source: 'raid', type: order.type, count: order.count,
    hpRatio: 1, hpScale: order.hpScale ?? 1, attackScale: order.attackScale ?? 1,
    unitLeak: order.unitLeak, delayTicks: lockDelta + tuning.musterTicks + index * tuning.groupIntervalTicks,
    unitGapTicks: order.unitGapTicks ?? tuning.unitGapTicks,
  }))
  const estimate = estimateLeaks(mapBoard, oppPath, oppTowers, groups, tuning)
  // A cheap visible counter can still be built during muster. Hard captains
  // discount for it; equal resources mean the opponent still pays for it.
  const counterCosts = []
  const types = new Set(orders.map(order => order.type))
  const towerFor = id => {
    const index = rules.towers.findIndex(t => t.id === id)
    return index >= 0 ? rules.towers[index].levels[0].cost : null
  }
  if (types.has('skitter')) counterCosts.push(towerFor('ember'))
  if (types.has('armored-guard') || types.has('ox')) counterCosts.push(towerFor('spire'))
  if (types.has('runner') || types.has('raider')) counterCosts.push(towerFor('watchtower'))
  const costs = counterCosts.filter(v => Number.isFinite(v))
  const minCounter = costs.length ? Math.min(...costs) : Infinity
  const slots = obs.opponent.towers?.length ?? 0
  const opponentCanCounter = slots < tuning.buildingSlots &&
    (opponentBudget?.estGold ?? 0) >= minCounter
  const discount = opponentCanCounter ? params.counterDiscount : 1
  const result = {
    enemyLeaks: estimate.leaks * discount,
    rawLeaks: estimate.leaks,
    counterUsed: opponentCanCounter,
    details: estimate.details,
  }
  sendCache.set(key, result)
  return result
}

function captainSendCandidateSets(existing, unlocked, gold, freeSlots, evaluate, tick, m, tuning) {
  const sets = []
  const seen = new Set()
  const add = (newOrders, save = null) => {
    if (newOrders.length > freeSlots) return
    const cost = newOrders.reduce((sum, order) => sum + order.cost, 0)
    if (cost > gold) return
    const key = newOrders.map(order => order.key).join('|') + '#' + (save?.orderId ?? '') + ':' + (save?.tier ?? '')
    if (seen.has(key)) return
    seen.add(key)
    sets.push({ newOrders, cost, save })
  }
  add([])
  if (!unlocked.length) return sets
  const affordable = unlocked.filter(order => order.cost <= gold)
  if (!affordable.length) return sets
  const byAffordability = sortOrderDefs(affordable, evaluate)
  const fillWith = (lead, maxSlots) => {
    const fill = []
    let remaining = gold
    let slots = Math.min(freeSlots, maxSlots)
    if (!lead.length) return fill
    for (let step = 0; step < slots * lead.length + 4 && slots > 0; step++) {
      const order = lead[step % lead.length]
      if (order.cost > remaining) {
        if (!lead.some(candidate => candidate.cost <= remaining)) break
        continue
      }
      fill.push(order)
      remaining -= order.cost
      slots--
    }
    return fill
  }
  for (const order of affordable) {
    const filled = fillWith([order], order.type === 'skitter' ? 1 : 4)
    if (filled.length) add(filled)
    add([order])
  }
  for (const order of byAffordability.slice(0, 5)) {
    const filled = fillWith([order], 4)
    if (filled.length) add(filled)
  }
  const top = byAffordability.slice(0, 4)
  for (let i = 0; i < top.length; i++) {
    for (let j = 0; j < top.length; j++) {
      if (i === j) continue
      const first = top[i], second = top[j]
      const orders = [first, second]
      let remaining = gold - first.cost - second.cost
      let slots = freeSlots - 2
      if (remaining < 0 || slots < 0) continue
      // Fill leftover slots with the best income order (patrol) or the lead.
      const filler = unlocked.find(order => order.orderId === 'patrol' && order.tier === 0) ?? first
      while (slots > 0 && filler.cost <= remaining) {
        orders.push(filler)
        remaining -= filler.cost
        slots--
      }
      add(orders)
      // Mixed burst with two copies of the primary when affordable.
      if (freeSlots >= 3 && gold >= first.cost * 2 + second.cost)
        add([first, first, second])
    }
  }
  // Saving for a named purchase next payday.
  const nextPayout = m.sides[m.captain.side].nextPayout ?? tuning.baseIncome
  const heavy = [...unlocked]
    .filter(order => order.cost > gold || (order.orderId === 'ox' || order.orderId === 'guard' || order.tier === 1))
    .sort((a, b) => b.cost - a.cost)
  for (const target of heavy.slice(0, 3)) {
    const need = Math.max(0, target.cost - gold)
    const paydays = Math.max(1, Math.ceil(need / Math.max(1, nextPayout)))
    const deadline = Math.max(tick + 2 * tuning.incomeTicks, target.unlockTick + 2 * tuning.incomeTicks)
    if (target.unlockTick > deadline) continue
    add([], { orderId: target.orderId, tier: target.tier, deadlineTick: deadline, paydays })
  }
  // Heavy targets still locked by time can be saved for when they open soon.
  if (m.captain.style === 'saver') {
    const locked = (m.sides[m.captain.side] && maulOrderCatalog({ tick: m.finalCutoffTick }))
      .filter(order => order.orderId === 'ox' && order.tier === 0)
    for (const target of locked) {
      const deadline = target.unlockTick + 2 * tuning.incomeTicks
      if (deadline < m.finalCutoffTick)
        add([], { orderId: target.orderId, tier: target.tier, deadlineTick: deadline, paydays: 2 })
    }
  }
  return sets
}

function sortOrderDefs(defs, evaluate) {
  return [...defs].sort((a, b) => {
    const ea = evaluate([a]).rawLeaks / Math.max(1, a.cost) + (a.income ?? 0) * 0.04
    const eb = evaluate([b]).rawLeaks / Math.max(1, b.cost) + (b.income ?? 0) * 0.04
    return eb - ea || a.cost - b.cost || a.key.localeCompare(b.key)
  })
}

function goldPerLifeFor(defenseOptions) {
  let best = Infinity
  for (const option of defenseOptions) {
    if (!(option.prevented > 0.05)) continue
    best = Math.min(best, option.cost / option.prevented)
  }
  return Number.isFinite(best) ? clamp(best, 4, 80) : 15
}

function buildCaptainPlans(g, side, obs, tick) {
  const m = g.maul
  const c = m.captain
  const tuning = cfg()
  const params = captainParams(c)
  const mapBoard = boardForSide(g, side)
  const forecast = buildCaptainThreats(g, side, obs, tick, params)
  const modelCache = new Map()
  const defenseOptions = generateDefenseOptions(g, side, obs, tick, params, forecast, modelCache)
  const existing = existingOrderDescriptors(obs, g, tick)
  const catalogue = obs.orders ?? maulOrderCatalog(g)
  const unlocked = catalogue.filter(order => !order.locked).map(orderDescriptor)
  const scout = c.scout !== false
  const opponentBudget = estimateOpponentBudget(g, side, obs, tick, params)
  const opponentProfile = scout ? analyzeOpponentDefense(obs, mapBoard, tick)
    : { splash: 0, smallHits: 0, slow: 0, longRange: 0, single: 0, coverage: 0, exitCoverage: 1, towers: 0, kind: 'plain' }
  const sendCache = new Map()
  const evaluate = orders => evaluateRaid(g, side, obs, tick, orders, opponentBudget, params, sendCache, scout)
  const ownLives = g.maul.sides[side] && boardForSide(g, side).hp
  const oppLives = boardForSide(g, 1 - side).hp
  const goldPerLife = goldPerLifeFor(defenseOptions)
  const remainingPaydays = Math.max(0, Math.floor((m.finalCutoffTick - m.nextLockTick) / tuning.incomeTicks))
  const horizon = Math.max(1, Math.min(params.horizon, remainingPaydays || 1))
  const slotsCap = obs.ownSlots ?? maulSlotsAt(g, tick)
  const gold = obs.own.gold ?? 0
  const plans = []
  for (const defense of defenseOptions) {
    const remainingGold = gold - defense.cost
    if (remainingGold < 0) continue
    const freeSlots = Math.max(0, slotsCap - existing.length)
    const sendBudget = Math.max(0, remainingGold - (remainingGold > 1 ? 1 : 0))
    const sets = captainSendCandidateSets(existing, unlocked, sendBudget, freeSlots,
      evaluate, tick, m, tuning)
    for (const set of sets) {
      const orders = [...existing, ...set.newOrders]
      const raid = evaluate(orders)
      const futureIncome = orders.reduce((sum, order) => sum + (order.income ?? 0), 0) * horizon
      const banked = Math.max(0, remainingGold - set.cost)
      let score = raid.enemyLeaks - defense.leaks.leaks +
        futureIncome / goldPerLife + banked / goldPerLife * 0.25
      const lethal = defense.leaks.leaks >= ownLives - 1e-6
      if (lethal) score -= 100
      // Public maze shape changes what is worth sending. These are not hidden
      // preferences: they mirror the table of counters and break close calls.
      const orderTypes = new Set(orders.map(order => order.type))
      const hasOrder = id => orders.some(order => order.orderId === id)
      if (opponentProfile.splash > 0 && opponentProfile.splash * 2 >= Math.max(1, opponentProfile.towers)) {
        if (hasOrder('ox')) score += 1.5
        if (orderTypes.has('skitter')) score -= 0.25
      }
      if (opponentProfile.smallHits >= 2 && opponentProfile.smallHits >= opponentProfile.longRange + opponentProfile.slow) {
        if (orderTypes.has('armored-guard')) score += 1.6
        if (orderTypes.has('runner')) score += 0.12
      }
      if (opponentProfile.exitCoverage < 0.55) {
        if (orderTypes.has('runner')) score += 1.0
      }
      if (opponentProfile.longRange > 0 || opponentProfile.slow > 0) {
        if (orderTypes.has('skitter')) score += 1.0
      }
      const style = c.style
      if (style === 'saver') {
        if (set.newOrders.length === 0 && set.save) score += 1.2
        if (orders.some(order => order.orderId === 'ox')) score += 0.35
        if (defense.kind === 'none' && defense.leaks.leaks <= 1 && ownLives > 1) score += 0.2
      } else if (style === 'raider') {
        if (set.newOrders.some(order => order.type === 'runner')) score += 0.35
        if (set.newOrders.length === 1) score += 0.15
        if (defense.kind === 'none' && ownLives > 1 && defense.leaks.leaks <= 1) score += 0.1
      } else if (style === 'mason') {
        if (defense.kind === 'buildPair' || defense.kind === 'combo') score += 0.35
        else if (defense.kind === 'upgrade') score += 0.2
        if (set.newOrders.some(order => order.orderId === 'patrol')) score += 0.12
      }
      if (set.save) {
        const rawTarget = findMaulOrder(g, set.save.orderId, set.save.tier, m.finalCutoffTick)
        const targetDef = rawTarget ? orderDescriptor(rawTarget) : null
        if (targetDef) {
          const savedRaid = evaluate([targetDef])
          const waitPaydays = Math.max(1, Math.ceil(Math.max(0, (targetDef.unlockTick ?? 0) - tick) / tuning.incomeTicks))
          const discount = 1 / (1 + Math.max(0, (set.save.paydays ?? 1) - 1) * 0.5 + Math.max(0, waitPaydays - 1) * 0.2)
          score += savedRaid.enemyLeaks * 0.5 * discount
        }
      }
      plans.push({
        score,
        actions: [
          ...defense.actions,
          ...set.newOrders.map(order => ({ kind: 'send', orderId: order.orderId, tier: order.tier })),
        ],
        save: set.save,
        defense,
        enemyLeaks: raid.enemyLeaks,
        ownLeak: defense.leaks.leaks,
        cost: defense.cost + set.cost,
        style: c.style,
      })
    }
  }
  plans.sort((a, b) => b.score - a.score ||
    a.actions.length - b.actions.length ||
    a.cost - b.cost)
  return { plans, defenseOptions, forecast, goldPerLife, params }
}

function chooseCaptainPlan(c, analysis) {
  const plans = analysis.plans
  if (!plans.length) return null
  const params = analysis.params
  if (!(params.nearBest > 0) || plans.length === 1) return plans[0]
  if (captainRandom(c) >= params.nearBest) return plans[0]
  const best = plans[0].score
  const near = plans.slice(1, 5).filter(plan => plan.score >= best - 1.5 && plan.score > -40)
  if (!near.length) return plans[0]
  const index = Math.floor(captainRandom(c) * near.length)
  return near[Math.min(near.length - 1, index)]
}

function nextCaptainEvent(g) {
  const m = g.maul
  const tuning = cfg()
  if (m.ordersClosed || m.result) return g.tick + tuning.incomeTicks
  return Math.max(g.tick + 1, m.nextLockTick)
}

function captainRouteSignature(g) {
  const boards = maulBoards(g)
  return boards.map(board =>
    board.towers.map(t => `${t.i}:${t.type}:${t.level ?? 0}`).sort().join(',') +
    '/' + board.towers.length + '/' + board.hp).join('~')
}

function executeCaptainAction(g, c, side, tick) {
  const m = g.maul
  const plan = c.plan
  if (!plan || plan.index >= plan.actions.length) {
    c.plan = null
    c.nextDecisionTick = nextCaptainEvent(g) + captainParams(c).reaction
    return 'done'
  }
  const action = plan.actions[plan.index]
  const player = m.sides[side].seat ?? (side + 1)
  if (!boardForSide(g, side).party.some(h => h.player === player)) addMaulBuilder(boardForSide(g, side), player)
  let error
  if (action.kind === 'build') {
    error = maulBuild(g, side, player, action.i, action.type)
  } else if (action.kind === 'upgrade') {
    error = maulUpgrade(g, side, player, { id: action.id, i: action.i })
  } else if (action.kind === 'send') {
    const result = maulOrderEntryInput(g, side, player, {
      orderId: action.orderId, tier: action.tier,
    })
    error = result.error
  } else {
    error = 'Unknown action'
  }
  if (error) {
    c.failures++
    m.sides[side].rejected = (m.sides[side].rejected ?? 0) + 1
    c.plan = null
    c.nextDecisionTick = tick + captainParams(c).reaction
    return 'failed'
  }
  plan.index++
  if (plan.index >= plan.actions.length) {
    c.plan = null
    c.nextDecisionTick = nextCaptainEvent(g) + captainParams(c).reaction
    return 'done'
  }
  return 'ok'
}

export function stepMaulCaptain(g, tick) {
  const m = g.maul
  const c = m.captain
  if (!c?.enabled || m.result || m.ordersClosed) return
  const side = c.side
  if (m.sides[side]?.controller !== 'captain') return
  const params = captainParams(c)
  if (c.save && tick > c.save.deadlineTick) c.save = null
  if (c.plan) {
    executeCaptainAction(g, c, side, tick)
    return
  }
  const signature = captainRouteSignature(g)
  if (c.lastRouteSig && signature !== c.lastRouteSig) {
    c.nextDecisionTick = Math.min(c.nextDecisionTick ?? tick, tick + params.reaction)
  }
  c.lastRouteSig = signature
  if (tick < (c.nextDecisionTick ?? 0)) return
  const obs = maulObservation(g, side)
  c.lastObservationTick = tick
  const analysis = buildCaptainPlans(g, side, obs, tick)
  const chosen = chooseCaptainPlan(c, analysis)
  c.decisions++
  if (!chosen || !chosen.actions.length) {
    c.plan = null
    c.save = chosen?.save ?? null
    if (chosen) c.lastPrediction = {
      tick, ownLeak: round(chosen.ownLeak, 3), enemyLeaks: round(chosen.enemyLeaks, 3),
    }
    c.nextDecisionTick = nextCaptainEvent(g) + params.reaction
    return
  }
  c.save = chosen.save ?? null
  c.lastPrediction = {
    tick, ownLeak: round(chosen.ownLeak, 3), enemyLeaks: round(chosen.enemyLeaks, 3),
  }
  c.plan = {
    createdTick: tick,
    actions: chosen.actions,
    index: 0,
    routeSig: signature,
    score: round(chosen.score, 3),
    ownLeak: round(chosen.ownLeak, 3),
    enemyLeaks: round(chosen.enemyLeaks, 3),
  }
}

export function maulCaptainPlan(g, side = g.maul?.captain?.side ?? 1, tick = g.tick) {
  if (!isMaulMatch(g)) return null
  const obs = maulObservation(g, side)
  const analysis = buildCaptainPlans(g, side, obs, tick)
  return {
    chosen: analysis.plans[0] ?? null,
    plans: analysis.plans.slice(0, 8),
    params: analysis.params,
    forecast: analysis.forecast,
  }
}
