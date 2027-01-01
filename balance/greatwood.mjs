// Dedicated Greatwood simulation runner. Fixed seats remain available as a
// diagnostic mode; live mode mirrors the server's party/companion tick order.
import { freshConnectedJourney } from '../public/fresh.js'
import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { freshGreatwood, snapshotState, restoreState } from '../public/state.js'
import { walkRoute } from '../public/pathing.js'
import { act } from '../public/actions.js'
import { step } from '../public/sim.js'
import { rules, waves, currentWave, waveScale, waveSize, heroStats } from '../public/config.js'
import { availableCharacters, towerLimit } from '../public/expedition.js'
import {
  x, y, position, sectorEnd, sectorStart, boardTiles, boardHeight, greatwoodKeepTile,
  GREATWOOD_ENTRIES, GREATWOOD_RINGS, isGreatwood, worldCell, mapAt, buildableAt,
} from '../public/world.js'
import { capture as ringCapture, radius as ringRadius } from '../public/camp-map.js'
import { isVisible, isExplored } from '../public/explore.js'
import {
  greatwoodSpawnOptions, greatwoodSeat, ringKnown, greatwoodRingAt, greatwoodRevive,
  greatwoodWaveReady, greatwoodWaveSchedule, greatwoodPhase,
} from '../public/greatwood.js'
import { readCatalog } from '../catalog.mjs'
import { createBot, greatwoodChooseSpawn, greatwoodAnnouncedBands, greatwoodRegion } from './bot.mjs'
import { initParty, syncSeats, playCompanions, partyAction, assignRoles } from '../companions.mjs'

const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0
const round = (value, digits = 2) => {
  if (!Number.isFinite(value)) return value
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}
const percentile = (values, p) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index]
}
const median = values => {
  if (!values.length) return null
  return percentile(values, 0.5)
}

export const GREATWOOD_POLICY_VERSION = 'greatwood-ai-v1'
export const GREATWOOD_SCENARIOS = [
  { id: 'solo-builder-ranger', roles: [-1, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3 } },
  { id: 'mixed-builder-hero-ranger', roles: [-1, 0, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3, hero: 0 } },
  { id: 'full-builder-builder-hero-ranger', roles: [-1, -1, 1, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3, hero: 1 } },
  { id: 'all-builder', roles: [-1, -1], policy: { towerWeights: [1, 1, 1], diversity: 0.3 } },
]
export const GREATWOOD_STRATEGIES = ['home', 'split', 'mixed', 'unattended']

const ROLE_NAMES = { '-1': 'builder', '-2': 'blueprint', ranger: 'ranger' }
export function roleName(type) {
  if (typeof type === 'number' && type >= 0) return rules.loadouts.heroes?.[type]?.name ?? ('hero-' + type)
  return ROLE_NAMES[String(type)] ?? String(type)
}

let catalogHashCache = null
function catalogHash() {
  if (catalogHashCache) return catalogHashCache
  try {
    catalogHashCache = createHash('sha256').update(JSON.stringify(readCatalog())).digest('hex').slice(0, 12)
  } catch {
    catalogHashCache = 'unknown'
  }
  return catalogHashCache
}

let revisionCache = null
function revision() {
  if (revisionCache) return revisionCache
  try {
    revisionCache = execSync('git rev-parse --short HEAD', { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    revisionCache = 'unknown'
  }
  return revisionCache
}

// ---------- Day 37 Camp fixture ----------

const campCache = new Map()

function journeyToCamp(seed, difficulty, hero) {
  const key = [seed, difficulty, hero].join('|')
  if (campCache.has(key)) {
    const cached = structuredClone(campCache.get(key))
    if (cached && cached.__missingFixture) throw new Error(cached.error)
    return cached
  }
  let g
  try {
    g = freshConnectedJourney(seed, difficulty)
    const bot = createBot({
      hero, towerWeights: [1, 1, 1], diversity: 0.6,
      skillOrder: [3, 0, 1, 2], castOrder: [3, 2, 1, 0],
    }, { seat: 1 })
    let ticks = 0
    for (; ticks < 120000; ticks++) {
      bot.act(g)
      step(g)
      if (g.gates) break
      if (g.phase === 'lost' || g.camp?.winner === 1) break
    }
    if (!g.gates) throw new Error('Legal Journey fixture did not open the gates for seed ' + seed)
    // A killing command can resolve Rook before the simulation tick.
    if (!isGreatwood(g)) step(g)
    if (!isGreatwood(g)) throw new Error('West gate did not open')
  } catch (error) {
    const message = error?.message ?? String(error)
    campCache.set(key, { __missingFixture: true, error: message, seed, difficulty, hero })
    throw new Error(message)
  }
  const snapshot = snapshotState(g)
  // Only the Camp snapshot is cached; it is restored into a fresh object each run.
  campCache.set(key, snapshot)
  return structuredClone(snapshot)
}

export function campDeparture({ seed = 1, difficulty = 'normal', hero = 0, roster = null } = {}) {
  const saved = journeyToCamp(seed, difficulty, hero)
  const g = freshConnectedJourney(seed, difficulty)
  if (!restoreState(g, saved)) throw new Error('Invalid Camp fixture snapshot')
  if (Array.isArray(roster)) configureRosterOnCamp(g, roster)
  return g
}

function configureRosterOnCamp(g, roster) {
  for (const entry of roster) {
    const seat = entry.seat ?? 1
    const type = entry.role ?? entry.type
    if (type === undefined) continue
    const h = g.party.find(p => p.player === seat)
    if (h?.type === type) continue
    if (h) {
      if (h.respawn > 0) continue
      act(g, { kind: 'redeploy' }, undefined, seat)
    }
    act(g, { kind: 'deploy', type }, undefined, seat)
  }
}

function fixtureIdentity(fixture, seed, difficulty, hero, { boardSeed = null, status = 'ready', error = null } = {}) {
  const normalized = fixture === 'camp' ? 'camp' : 'fresh'
  return {
    id: fixture, fixture: normalized, seed, inputSeed: seed, boardSeed,
    difficulty, hero, generator: 1,
    shape: normalized === 'camp' ? 'legal-day37-camp-departure' : 'fresh-greatwood',
    progression: normalized === 'camp' ? 'representative-journey' : 'lower-fresh',
    status, error: error == null ? null : String(error),
  }
}

function buildFixture({ fixture = 'fresh', seed = 1, difficulty = 'normal', hero = 0, roster = null }) {
  if (fixture === 'camp') return campDeparture({ seed, difficulty, hero, roster })
  if (fixture === 'fresh' || fixture === 'lower' || fixture === 'low') return freshGreatwood(seed, difficulty)
  throw new Error('Unknown fixture: ' + fixture)
}

export function entrySummary(g, options = {}) {
  const wave = currentWave(g)
  const scaling = waveScale(g, wave)
  const preview = g.phase === 'play' && (g.greatwood?.schedule?.length ?? 0) > 0
    ? { schedule: g.greatwood.schedule }
    : greatwoodWaveSchedule(g, wave)
  const schedule = preview.schedule ?? []
  const inputSeed = options.inputSeed ?? g.savedCamp?.seed ?? g.seed
  return {
    branch: g.branch, seed: g.seed, boardSeed: g.seed, inputSeed, difficulty: g.difficulty,
    width: g.width, height: g.height,
    gold: g.gold, hp: g.hp,
    slots: g.greatwood?.tuning?.slots,
    wave: g.wave,
    waveScale: {
      areaScale: scaling.areaScale, cycle: scaling.cycle, healthScale: scaling.healthScale,
    },
    firstSpawns: schedule.slice(0, 6).map(s => ({
      at: s.at, type: s.type, band: s.band, role: s.role, ring: s.ring ?? null,
      growth: s.growth, maxHp: Math.max(1, Math.round(
        ((rules.wave.enemies[s.type]?.hp ?? 100) + (s.cycle ?? 0) * (s.growth ?? wave.growth ?? 0)) *
        scaling.healthScale)),
    })),
    resources: {
      gold: g.gold, slots: g.greatwood?.tuning?.slots,
      plans: {
        towerLimit: towerLimit(g),
        blueprint: g.blueprint === true,
        characters: availableCharacters(g),
      },
      party: (g.party ?? []).map(h => ({
        player: h.player, type: h.type, role: roleName(h.type), level: h.level ?? 1,
        learned: structuredClone(h.learned ?? {}), inventory: structuredClone(h.inventory ?? []),
        orders: structuredClone(h.orders ?? []),
      })),
      kit: {
        ranger: 'rifleman-field-kit', heroes: structuredClone(g.heroProgress ?? {}),
      },
    },
  }
}

// ---------- telemetry ----------

function ringProgressState(g) {
  return (g.greatwood?.rings ?? []).map(ring => ({
    id: ring.id, band: ring.band, progress: ring.progress,
    inside: [...(ring.inside ?? [0, 0])], powered: !!ring.powered,
  }))
}

function towerMap(g) {
  const map = new Map()
  for (const t of g.towers ?? []) map.set(t.id ?? t.i, {
    id: t.id ?? null, i: t.i, type: t.type, level: t.level ?? 0,
    spent: t.spent ?? 0, hp: t.hp ?? 0, max: t.max ?? 0,
    building: t.building ?? 0, owner: t.owner ?? null,
    ref: t,
  })
  return map
}

function partyMap(g) {
  const map = new Map()
  for (const h of g.party ?? []) map.set(h.player, {
    type: h.type, hp: h.hp ?? 0, respawn: h.respawn ?? 0,
    a: h.a, b: h.b, i: h.i, to: h.to,
    destination: h.destination ? [...h.destination] : null,
    target: h.target ?? null, orders: (h.orders ?? []).length,
    moving: !!h.moving, input: h.input ? { forward: h.input.forward, right: h.input.right, fire: !!h.input.fire } : null,
    ammo: h.ammo ?? null, reload: h.reload ?? 0, windup: !!h.windup,
    level: h.level ?? 1,
  })
  return map
}

function unitMap(g) {
  const map = new Map()
  for (const u of g.units ?? []) map.set(u.id, {
    id: u.id, type: u.type, task: u.task ?? null, i: u.i, to: u.to,
    a: u.a, b: u.b, hp: u.hp ?? 0, max: u.max ?? 0,
    ring: u.ring ?? u.goal ?? null,
    spawnedAt: u.spawnedAt ?? null, arrivalAt: u.arrivalAt ?? null,
    attack: u.attack ?? null, unpaid: !!u.unpaid,
    killedBy: u.killedBy ? { ...u.killedBy } : null,
    ref: u,
  })
  return map
}

function regionOfTile(g, tile) {
  return greatwoodRegion(g, tile)
}

function ringTile(g, ring) { return ring.b * g.width + ring.a }

function originBandForUnit(u, g) {
  if (u.task === 'bearer') {
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    if (ring) return ring.band
  }
  let best = null, bestD = Infinity
  const width = g.width
  const [ua, ub] = Number.isFinite(u.a) && Number.isFinite(u.b)
    ? [u.a, u.b] : [x(u.i, width), y(u.i, width)]
  for (const entry of mapAt(g, 0).entries) {
    const d = Math.hypot(ua - entry.a, ub - entry.b)
    if (d < bestD) { bestD = d; best = entry.id }
  }
  return best ?? 'centre'
}

function makeTelemetry(g, config) {
  const state = {
    startedAt: null,
    lastPhase: g.phase,
    lastWave: g.wave,
    loopTick: 0,
    planningTicks: 0,
    playTicks: 0,
    totalLoopTicks: 0,
    waveLogs: [],
    waveStarts: [],
    waveScaling: [],
    spawns: [],
    incompleteWaves: [],
    activeWave: null,
    planningSince: 0,
    lastTowers: towerMap(g),
    lastParty: partyMap(g),
    lastUnits: unitMap(g),
    lastGold: g.gold,
    lastGreatwoodPhase: g.greatwood.phase,
    lastWave: g.wave,
    supplyGrants: 0,
    lastHp: g.hp,
    lastRings: ringProgressState(g),
    seenShots: new WeakSet(),
    initialGold: g.gold,
    initialSlots: g.greatwood?.tuning?.slots ?? 20,
    pendingCommitments: 0,
    peakCommitments: 0,
    events: [],
    // economy (kill rewards and refunds are tracked independently of gold deltas)
    killRewards: 0,
    rewards: 0,
    rewardCycle: 0, cyclePaid: 0,
    purchases: 0,
    upgrades: 0,
    salesCount: 0,
    sales: 0,
    saleRefunds: 0,
    refunds: 0,
    rewardEvents: [],
    refundEvents: [],
    ledgerMismatches: [],
    unexplainedGold: 0,
    pending: 0,
    completedPurchases: 0,
    completedTowerSpendByRegion: {},
    towerSpendByRegion: {},
    upgradeSpendByRegion: {},
    towersByRegion: {},
    firingShotsByRegion: {},
    firingTicksByRegion: {},
    coverageByOrigin: Object.fromEntries(GREATWOOD_ENTRIES.map(e => [e.id, 0])),
    towerCoverage: [],
    leaksByOrigin: Object.fromEntries(GREATWOOD_ENTRIES.map(e => [e.id, 0])),
    slotUseByWave: [],
    // roles
    roleTime: {},
    roleTimeByWave: {},
    // rings
    redTransitions: [],
    recoveryTransitions: [],
    contest: { events: [], ticks: { north: 0, centre: 0, south: 0 } },
    timeAtRiskAllRed: 0,
    ringTravel: [],
    ringTravelActive: new Map(),
    // bearers
    bearers: new Map(),
    bearerByWave: {},
    // losses
    loss: null,
    contactsByWave: {},
    waveStats: [],
    maxAllRed: 0,
    minNonRed: 3,
    fallbackReasons: [],
    spawnChoices: [],
    respawns: [],
    pendingDeaths: new Map(),
    startLogs: [],
    recentCommands: [],
    diagnostics: [],
  }

  function event(type, data = {}) {
    state.events.push({ tick: g.tick, loopTick: state.loopTick, phase: g.phase, ...data, type })
    if (state.events.length > 4000) state.events.splice(0, 1000)
  }

  function waveBucket(wave = g.wave) {
    if (!state.contactsByWave[wave]) {
      state.contactsByWave[wave] = {
        wave,
        firstSight: null,
        firstExchange: null,
        keepApproach: null,
        firstContact: null,
        events: {},
      }
    }
    return state.contactsByWave[wave]
  }

  function roleBucket(role, wave, phase = g.phase) {
    state.roleTime[role] ??= {
      planningTicks: 0, playTicks: 0, travelTicks: 0, fightingTicks: 0,
      buildingTicks: 0, downTicks: 0, idleTicks: 0, unexplainedIdleTicks: 0,
    }
    const bucket = state.roleTime[role]
    const byWave = (state.roleTimeByWave[role] ??= {})
    byWave[wave] ??= {
      planningTicks: 0, playTicks: 0, travelTicks: 0, fightingTicks: 0,
      buildingTicks: 0, downTicks: 0, idleTicks: 0, unexplainedIdleTicks: 0,
    }
    return { bucket, waveBucket: byWave[wave] }
  }

  function pendingCommitments(g) {
    let cost = 0
    const seen = new Set()
    const add = (i, type) => {
      if (!Number.isInteger(i) || !Number.isInteger(type) || seen.has(i)) return
      if ((g.towers ?? []).some(t => t.i === i)) return
      seen.add(i)
      cost += rules.towers[type]?.levels?.[0]?.cost ?? 0
    }
    for (const h of g.party ?? [])
      for (const order of h.orders ?? []) if (order.kind === 'build') add(order.i, order.type)
    for (const job of g.blueprintJobs ?? []) if (job && job.kind === 'blueprint') add(job.i, job.type)
    return cost
  }

  function addRegion(map, region, amount) {
    map[region] = (map[region] ?? 0) + amount
  }

  function bandsForTower(g, tile) {
    const bands = []
    const tx = x(tile, g.width), ty = y(tile, g.width)
    const range = 5.5
    for (const item of config?.coverage || []) {
      // config.coverage is built lazily from paths; see coveragePaths below.
      for (const pt of item.path) {
        if (Math.abs(x(pt, g.width) - tx) <= range && Math.abs(y(pt, g.width) - ty) <= range &&
            Math.hypot(x(pt, g.width) - tx, y(pt, g.width) - ty) <= range) {
          if (!bands.includes(item.band)) bands.push(item.band)
          break
        }
      }
    }
    return bands
  }

  let coveragePaths = null
  function ensureCoveragePaths(g) {
    if (coveragePaths) return coveragePaths
    coveragePaths = []
    const entries = mapAt(g, 0).entries
    for (const entry of entries) {
      const start = entry.b * g.width + entry.a
      let at = start
      const seen = new Set(), path = []
      for (let n = 0; n < boardTiles(g); n++) {
        if (!Number.isInteger(at) || at < 0 || at >= boardTiles(g) || seen.has(at)) break
        seen.add(at)
        path.push(at)
        if (at === sectorEnd(g)) break
        const to = g.next?.[at]
        if (!Number.isInteger(to) || to < 0 || to === at) break
        at = to
      }
      coveragePaths.push({ band: entry.id, path })
    }
    return coveragePaths
  }

  function coverageBandsForTower(g, tile, stats) {
    const paths = ensureCoveragePaths(g)
    const range = (stats?.range ?? 4) + 1.5
    const tx = x(tile, g.width), ty = y(tile, g.width)
    const bands = []
    for (const item of paths) {
      for (const pt of item.path) {
        if (Math.hypot(x(pt, g.width) - tx, y(pt, g.width) - ty) <= range) {
          bands.push(item.band)
          break
        }
      }
    }
    return bands
  }

  function syncState(g) {
    const towers = towerMap(g)
    const party = partyMap(g)
    const units = unitMap(g)
    const actualDelta = g.gold - state.lastGold
    let expectedDelta = 0
    let purchasesNow = 0, upgradesNow = 0, refundsNow = 0, rewardsNow = 0

    // tower placements, upgrades, sales and destruction
    for (const [id, now] of towers) {
      const before = state.lastTowers.get(id)
      if (!before) {
        const cost = rules.towers[now.type]?.levels?.[0]?.cost ?? now.spent ?? 0
        purchasesNow += cost
        state.purchases += cost
        const region = regionOfTile(g, now.i)
        addRegion(state.towerSpendByRegion, region, cost)
        const bands = coverageBandsForTower(g, now.i, rules.towers[now.type]?.levels?.[0])
        state.towerCoverage.push({ id, tile: now.i, type: now.type, region, origins: bands })
        for (const band of bands) state.coverageByOrigin[band] = (state.coverageByOrigin[band] ?? 0) + 1
        event('build-start', { id, tile: now.i, towerType: now.type, cost, region })
      } else {
        if (now.level > before.level) {
          let cost = 0
          for (let level = before.level + 1; level <= now.level; level++)
            cost += rules.towers[now.type]?.levels?.[level]?.cost ?? 0
          upgradesNow += cost
          state.upgrades += cost
          const region = regionOfTile(g, now.i)
          addRegion(state.upgradeSpendByRegion, region, cost)
          addRegion(state.towerSpendByRegion, region, cost)
          event('upgrade', { id, tile: now.i, towerType: now.type, level: now.level, cost, region })
        }
        if (before.building > 0 && !(now.building > 0)) {
          const baseCost = rules.towers[now.type]?.levels?.[0]?.cost ?? now.spent ?? 0
          state.completedPurchases += baseCost
          const region = regionOfTile(g, now.i)
          addRegion(state.completedTowerSpendByRegion, region, baseCost)
          addRegion(state.towersByRegion, region, 1)
          event('build-complete', { id, tile: now.i, towerType: now.type, region })
        }
      }
    }
    for (const [id, before] of state.lastTowers) {
      if (towers.has(id)) continue
      const alive = !(before.hp <= 0) && !(before.ref?.hp <= 0)
      if (alive) {
        // A sale can happen just before a wave starts in the same command
        // batch; plan refunds use the phase the command was issued in.
        const salePhase = g.phase === 'plan' || state.lastPhase === 'plan' ? 'plan' : 'play'
        const refunded = Math.floor((before.spent ?? 0) *
          (salePhase === 'plan' ? 1 : (rules.wave.refund ?? 0.5)))
        refundsNow += refunded
        state.salesCount++
        state.saleRefunds += refunded
        state.refundEvents.push({
          id, tile: before.i, towerType: before.type, spent: before.spent ?? 0,
          level: before.level ?? 0, phase: salePhase, refund: refunded,
          wave: state.activeWave?.wave ?? g.wave, loopTick: state.loopTick,
        })
        event('sale', { id, tile: before.i, towerType: before.type, refund: refunded, phase: salePhase })
      } else {
        event('tower-destroyed', { id, tile: before.i, towerType: before.type })
      }
    }
    expectedDelta += refundsNow - purchasesNow - upgradesNow

    const pending = pendingCommitments(g)
    state.pending = pending
    state.peakCommitments = Math.max(state.peakCommitments, pending)

    // tower firing shots
    for (const shot of g.shots ?? []) {
      if (state.seenShots.has(shot)) continue
      state.seenShots.add(shot)
      if (shot && Number.isInteger(shot.i)) {
        const tower = g.towers?.find(t => t.i === shot.i)
        if (tower) {
          const region = regionOfTile(g, tower.i)
          addRegion(state.firingShotsByRegion, region, 1)
          const delay = rules.towers[tower.type]?.levels?.[tower.level ?? 0]?.delay ?? 1
          addRegion(state.firingTicksByRegion, region, Math.max(1, delay))
        }
      }
    }

    // party transitions and target/combat changes
    for (const [seat, now] of party) {
      const before = state.lastParty.get(seat)
      if (!before) {
        event('deploy', { seat, role: roleName(now.type) })
        continue
      }
      if (now.type !== before.type) event('role-change', { seat, from: roleName(before.type), to: roleName(now.type) })
      if (before.respawn <= 0 && now.respawn > 0) {
        const h = g.party.find(p => p.player === seat)
        const options = h ? greatwoodSpawnOptions(g, h).map(site => site.id) : []
        state.pendingDeaths.set(seat, {
          seat, role: roleName(now.type), wave: g.wave, loopTick: state.loopTick,
          simTick: g.tick, options,
        })
        event('death', { seat, role: roleName(now.type), total: greatwoodSeat(g, seat).total, options })
      }
      if (before.respawn > 0 && now.respawn <= 0) {
        const seatInfo = greatwoodSeat(g, seat)
        const death = state.pendingDeaths.get(seat)
        const chosen = seatInfo.spawn ?? 'keep'
        const row = {
          seat, role: roleName(now.type), wave: death?.wave ?? g.wave,
          deathTick: death?.loopTick ?? null, reviveTick: state.loopTick,
          deathSimTick: death?.simTick ?? null, reviveSimTick: g.tick,
          downTicks: death ? state.loopTick - death.loopTick : null,
          downSeconds: death ? round((state.loopTick - death.loopTick) / 20, 2) : null,
          combatDownTicks: death ? Math.max(0, g.tick - (death.simTick ?? g.tick)) : null,
          combatDownSeconds: death ? round(Math.max(0, g.tick - (death.simTick ?? g.tick)) / 20, 2) : null,
          delayTicks: seatInfo.total ?? null,
          delaySeconds: seatInfo.total == null ? null : round(seatInfo.total / 20, 2),
          site: chosen,
          eligibleAtDeath: death?.options ?? [],
        }
        state.respawns.push(row)
        state.pendingDeaths.delete(seat)
        if (chosen === 'keep' && (death?.options ?? []).some(id => id !== 'keep'))
          state.fallbackReasons.push({
            wave: row.wave, seat, reason: 'spawn: preferred forward site unavailable, fell back to keep',
          })
        event('revive', { seat, role: roleName(now.type), site: chosen, downTicks: row.downTicks })
      }
    }

    // unit spawns / removals
    for (const [id, now] of units) {
      if (!state.lastUnits.has(id)) {
        const band = originBandForUnit(now, g)
        now.origin = band
        state.lastUnits.set(id, now)
        const wave = state.activeWave?.wave ?? g.wave
        state.spawns.push({
          id, wave, band, unitType: now.type, role: now.task ?? 'column',
          maxHp: now.max, hp: now.hp, attack: now.attack,
          spawnedAt: now.spawnedAt ?? g.tick,
        })
        event('spawn', {
          id, unitType: now.type, band, role: now.task ?? 'column', ring: now.ring,
          maxHp: now.max, attack: now.attack, wave,
        })
        if (now.task === 'bearer') {
          const record = {
            id, wave, band, ring: now.ring, type: now.type,
            spawnedAt: now.spawnedAt ?? g.tick, predictedArrival: now.arrivalAt ?? null,
            firstSight: null, firstIntercept: null, radiusEntry: null,
            death: null, redDeparture: null, withdrawal: null,
            predictedCleanup: (now.arrivalAt ?? g.tick) + 40,
            lastHp: now.hp, ref: now.ref, origin: band,
          }
          state.bearers.set(id, record)
          const bucket = state.bearerByWave[wave] ??= []
          bucket.push(record)
        }
      } else {
        now.origin = state.lastUnits.get(id).origin ?? originBandForUnit(now, g)
      }
    }
    for (const [id, before] of state.lastUnits) {
      if (units.has(id)) continue
      const ref = before.ref
      const died = before.hp <= 0 || (ref && ref.hp <= 0)
      if (died && !before.unpaid) {
        const reward = rules.wave.enemies[before.type]?.reward ?? 0
        // Outstanding guards can die after the next cycle starts. Charge
        // their payout to the cycle in which the kill was resolved.
        if (ref?.cycle > 0) {
          const cap = g.greatwood.tuning.cycleRewardCap
          if (state.cyclePaid + reward > cap) continue
          state.cyclePaid += reward
        }
        if (reward > 0) {
          rewardsNow += reward
          state.killRewards += reward
          state.rewardEvents.push({
            id, unitType: before.type, reward,
            wave: state.activeWave?.wave ?? g.wave, loopTick: state.loopTick,
          })
          event('reward', { id, unitType: before.type, reward })
        }
      }
      if (before.task === 'bearer') {
        const record = state.bearers.get(id)
        if (record) {
          if (died) {
            if (record.death == null) {
              record.death = g.tick
              event('bearer-death', { id, wave: record.wave, band: record.band, ring: record.ring })
            }
          } else if (record.redDeparture == null && g.greatwood?.rings?.find(r => r.id === record.ring)?.progress === -ringCapture) {
            record.redDeparture = g.tick
            event('bearer-red-departure', { id, wave: record.wave, band: record.band, ring: record.ring })
          } else if (record.withdrawal == null) {
            record.withdrawal = g.tick
            event('bearer-withdrawal', { id, wave: record.wave, band: record.band, ring: record.ring })
          }
        }
      } else if (!died) {
        // A living column unit disappearing during play reached the keep.
        if (before.origin) state.leaksByOrigin[before.origin] = (state.leaksByOrigin[before.origin] ?? 0) + 1
        event('leak', { id, band: before.origin ?? 'unknown', unitType: before.type })
      }
    }
    expectedDelta += rewardsNow
    const gw = g.greatwood
    const grant = (state.lastGreatwoodPhase === 'reveal' && gw.phase === 'field' ? gw.tuning.reopenGold ?? 0 : 0) +
      (state.lastWave === 5 && g.wave === 6 ? gw.tuning.regroupGold ?? 0 : 0)
    if (grant > 0) {
      expectedDelta += grant
      state.supplyGrants += grant
      event('supply-grant', { gold: grant })
    }
    state.lastGreatwoodPhase = gw.phase
    state.lastWave = g.wave
    // Existing bearers: sight, intercept, radius entry, and live death markers.
    for (const [id, now] of units) {
      if (now.task !== 'bearer') continue
      const record = state.bearers.get(id)
      if (!record) continue
      if (now.hp < record.lastHp && record.firstIntercept == null) {
        record.firstIntercept = g.tick
        event('bearer-intercept', { id, wave: record.wave, band: record.band, ring: record.ring })
      }
      record.lastHp = now.hp
      if (record.firstSight == null && isVisible(g, now.i)) {
        record.firstSight = g.tick
        event('bearer-sight', { id, wave: record.wave, band: record.band, ring: record.ring })
      }
      const ring = greatwoodRingAt(g, now.ring)
      if (ring && record.radiusEntry == null) {
        const [ua, ub] = Number.isFinite(now.a) && Number.isFinite(now.b)
          ? [now.a, now.b] : [x(now.i, g.width), y(now.i, g.width)]
        if (Math.hypot(ua - ring.a, ub - ring.b) <= ringRadius) {
          record.radiusEntry = g.tick
          event('bearer-radius-entry', { id, wave: record.wave, band: record.band, ring: record.ring })
        }
      }
    }
    // Detect deaths that happened in place (ref still present next snapshot).
    for (const [id, record] of state.bearers) {
      if (record.death == null && record.ref && record.ref.hp <= 0)
        record.death = g.tick
      if (record.firstSight == null) {
        const cur = units.get(id)
        if (cur && isVisible(g, cur.i)) record.firstSight = g.tick
      }
      if (record.radiusEntry == null) {
        const cur = units.get(id)
        const ring = greatwoodRingAt(g, record.ring)
        if (cur && ring) {
          const [ua, ub] = Number.isFinite(cur.a) && Number.isFinite(cur.b)
            ? [cur.a, cur.b] : [x(cur.i, g.width), y(cur.i, g.width)]
          if (Math.hypot(ua - ring.a, ub - ring.b) <= ringRadius) record.radiusEntry = g.tick
        }
      }
    }

    if (actualDelta !== expectedDelta) {
      const difference = actualDelta - expectedDelta
      state.unexplainedGold += difference
      state.ledgerMismatches.push({
        loopTick: state.loopTick, phase: g.phase, wave: state.activeWave?.wave ?? g.wave,
        actualDelta, expectedDelta, difference, gold: g.gold,
      })
      event('ledger-mismatch', { actualDelta, expectedDelta, difference })
    }
    state.lastTowers = towers
    state.lastParty = party
    if (state.rewardCycle !== g.greatwood.cycle) {
      state.rewardCycle = g.greatwood.cycle
      state.cyclePaid = 0
    }
    state.lastUnits = units
    state.lastGold = g.gold
    state.lastHp = g.hp
  }

  function loopTickNow() { return state.loopTick }

  function detectWaveEnd(g, loopTick) {
    const ended = state.activeWave && (
      g.wave !== state.activeWave.wave || g.phase === 'plan' || g.phase === 'lost' || g.greatwood?.secured
    )
    if (!ended) return
    const active = state.activeWave
    const wave = active.wave
    const survived = g.phase !== 'lost'
    // The old `cleared` flag is intentionally the survival flag during play.
    const record = {
      wave,
      band: GREATWOOD_ENTRIES.find(e => active.bands.includes(e.id))?.id ?? null,
      bands: active.bands,
      planningTicks: active.planningTicks,
      ticks: active.playTicks,
      playTicks: active.playTicks,
      startLoopTick: active.startLoopTick,
      endLoopTick: loopTick,
      startSimTick: active.startSimTick,
      endSimTick: g.tick,
      hpLost: Math.max(0, active.hpStart - g.hp),
      hpAfter: g.hp,
      goldStart: active.goldStart,
      goldEnd: g.gold,
      towers: g.towers.length,
      cleared: survived,
      incomplete: false,
      scaling: active.scaling ?? null,
      roles: active.roles ?? [],
      contacts: structuredClone(active.contacts),
      rings: structuredClone(state.lastRings),
      bearerIds: [...state.bearers.values()].filter(b => b.wave === wave).map(b => b.id),
    }
    state.waveLogs.push(record)
    state.slotUseByWave.push({ wave, used: g.towers.length, pending: state.pending })
    event(survived ? 'wave-complete' : 'wave-failed', { wave, hpLost: record.hpLost })
    state.activeWave = null
    state.planningSince = loopTick
    state.planningForNextWave = 0
  }

  function beforeStep(g, loopTick) {
    state.loopTick = loopTick
    state.totalLoopTicks = loopTick + 1
    const prePhase = g.phase
    // Host starts and automatic column transitions share the same tracker.
    if (!state.activeWave && g.phase === 'play') {
      const wave = g.wave
      const scaling = waveScale(g, currentWave(g))
      const scalingRecord = {
        worldScaling: g.worldScaling ? structuredClone(g.worldScaling) : null,
        waveScale: { areaScale: scaling.areaScale, cycle: scaling.cycle, healthScale: scaling.healthScale },
        difficulty: g.difficulty ?? 'normal',
      }
      const roles = (g.party ?? []).map(h => ({
        seat: h.player, type: h.type, role: roleName(h.type),
        respawn: h.respawn ?? 0, orders: (h.orders ?? []).length,
      }))
      state.activeWave = {
        wave, bands: greatwoodAnnouncedBands(g),
        startLoopTick: loopTick,
        planningTicks: state.planningForNextWave ?? 0,
        playTicks: 0,
        startSimTick: g.tick,
        hpStart: g.hp,
        goldStart: g.gold,
        contacts: waveBucket(wave),
        ringStart: ringProgressState(g),
        scaling: scalingRecord,
        roles,
      }
      state.waveStarts.push({
        wave, loopTick, simTick: g.tick,
        planningTicks: state.planningForNextWave ?? 0,
        scaling: scalingRecord, roles,
      })
      state.waveScaling.push({ wave, ...scalingRecord })
      state.planningForNextWave = 0
      event('wave-start', { wave, actualRoles: roles, scaling: scalingRecord })
    }
    if (prePhase === 'plan') {
      state.planningTicks++
      state.planningForNextWave = (state.planningForNextWave ?? 0) + 1
    } else if (prePhase === 'play') {
      state.playTicks++
      if (state.activeWave) state.activeWave.playTicks++
    }
    {
      // contact comparison against pre-step snapshot
      const prevUnits = state.lastUnits
      const prevParty = state.lastParty
      const prevTowers = state.lastTowers
      let sight = null, exchange = null, approach = null
      if ((g.units ?? []).some(u => u.hp > 0 && isVisible(g, u.i))) sight = loopTick
      for (const u of g.units ?? []) {
        const before = prevUnits.get(u.id)
        if (before && u.hp < before.hp) { exchange = loopTick; break }
      }
      if (exchange == null) {
        for (const h of g.party ?? []) {
          const before = prevParty.get(h.player)
          if (before && (h.hp ?? 0) < before.hp) { exchange = loopTick; break }
        }
      }
      if (exchange == null) {
        for (const t of g.towers ?? []) {
          const before = prevTowers.get(t.id ?? t.i)
          if (before && (t.hp ?? 0) < before.hp) { exchange = loopTick; break }
        }
      }
      if (exchange == null && (g.greatwood?.rifle?.shots?.length ?? 0) > 0) {
        const shot = g.greatwood.rifle.shots.at(-1)
        if (shot && g.tick === (shot.time ?? -1)) exchange = loopTick
      }
      const keep = greatwoodKeepTile(g)
      const kx = x(keep, g.width), ky = y(keep, g.width)
      for (const u of g.units ?? []) {
        if (!(u.hp > 0) || u.task === 'bearer') continue
        const [ua, ub] = position(u, g.width)
        if (Math.hypot(ua - kx, ub - ky) < 10) { approach = loopTick; break }
      }
      const contactWave = state.activeWave?.wave ?? null
      const bucket = contactWave != null ? waveBucket(contactWave) : null
      if (bucket) {
        if (sight != null && bucket.firstSight == null) { bucket.firstSight = loopTick; event('first-sight', { wave: contactWave }) }
        if (exchange != null && bucket.firstExchange == null) { bucket.firstExchange = loopTick; event('first-exchange', { wave: contactWave }) }
        if (approach != null && bucket.keepApproach == null) {
          bucket.keepApproach = loopTick
          if (bucket.firstContact == null) bucket.firstContact = loopTick
          event('keep-approach', { wave: contactWave })
        }
      }
      // role time buckets
      for (const h of g.party ?? []) {
        const role = roleName(h.type)
        const { bucket: roleB, waveBucket: roleW } = roleBucket(role, g.wave)
        if (prePhase === 'plan') { roleB.planningTicks++; roleW.planningTicks++ }
        else if (prePhase === 'play') { roleB.playTicks++; roleW.playTicks++ }
        let kind = 'idleTicks'
        if (h.respawn > 0) kind = 'downTicks'
        else if (h.type === -1) {
          const building = (h.orders?.length ?? 0) > 0 || h.rush != null || !!h.blueprintMove ||
            (h.destination && h.orders?.[0]?.kind === 'build')
          if (building) kind = 'buildingTicks'
          else if (h.moving || h.destination) kind = 'travelTicks'
          else if (h.target != null || h.windup) kind = 'fightingTicks'
          else kind = 'idleTicks'
        } else if (h.type === 'ranger') {
          const input = h.input
          const moving = !!input && (Math.abs(input.forward ?? 0) > 0.01 || Math.abs(input.right ?? 0) > 0.01)
          const firing = !!input?.fire || h.target != null || h.windup || (h.reload ?? 0) > 0
          if (moving) kind = 'travelTicks'
          else if (firing) kind = 'fightingTicks'
          else if (h.destination) kind = 'travelTicks'
          else kind = 'idleTicks'
        } else {
          if (h.moving || h.destination) kind = 'travelTicks'
          else if (h.target != null || h.windup) kind = 'fightingTicks'
          else kind = 'idleTicks'
        }
        roleB[kind]++; roleW[kind]++
        if (kind === 'idleTicks' && prePhase === 'play') {
          roleB.unexplainedIdleTicks++; roleW.unexplainedIdleTicks++
        }
      }
      // sync tower/unit/party changes caused by commands between ticks
      syncState(g)
    }
    // track spawn band predictions for the next step
    const pendingSpawns = []
    if (g.phase === 'play' && Array.isArray(g.greatwood?.schedule)) {
      for (const spawn of g.greatwood.schedule) {
        if (spawn.at <= g.tick) pendingSpawns.push({
          band: spawn.band, role: spawn.role, type: spawn.type,
          ring: spawn.ring ?? null, arrivalAt: spawn.arrivalAt ?? null,
        })
        else break
      }
    }
    state.pendingSpawns = pendingSpawns
    state.preStep = {
      hp: g.hp,
      gold: g.gold,
      serial: g.serial ?? 0,
      towers: towerMap(g),
      party: partyMap(g),
      units: unitMap(g),
      rings: ringProgressState(g),
      phase: g.phase,
      wave: g.wave,
      unitIds: new Set((g.units ?? []).map(u => u.id)),
    }
  }

  function afterStep(g, loopTick) {
    const pre = state.preStep
    // Some bearers spawn onto an already-red ring and leave inside the same
    // step before the running-state snapshot. Recover their spawn record by
    // matching scheduled spawns with surviving serial IDs.
    if (pre && state.pendingSpawns?.length) {
      const newUnits = (g.units ?? []).filter(u => (u.id ?? 0) > (pre.serial ?? 0))
        .sort((a, b) => a.id - b.id)
      const present = new Set((g.units ?? []).map(u => u.id))
      const missingIds = []
      for (let id = (pre.serial ?? 0) + 1; id <= (g.serial ?? 0); id++)
        if (!present.has(id)) missingIds.push(id)
      const pending = state.pendingSpawns.slice()
      const survivors = newUnits.slice()
      for (const spawnInfo of pending) {
        const matchIndex = survivors.findIndex(u => u.type === spawnInfo.type &&
          (spawnInfo.role === 'bearer' ? u.task === 'bearer' : true))
        if (matchIndex >= 0) { survivors.splice(matchIndex, 1); continue }
        const id = missingIds.shift()
        if (id == null) continue
        if (spawnInfo.role === 'bearer') {
          const wave = state.activeWave?.wave ?? g.wave
          const ring = greatwoodRingAt(g, spawnInfo.ring ?? spawnInfo.band)
          const record = {
            id, wave, band: spawnInfo.band, ring: spawnInfo.ring ?? ring?.id ?? null,
            type: spawnInfo.type, spawnedAt: g.tick,
            predictedArrival: spawnInfo.arrivalAt,
            predictedCleanup: (spawnInfo.arrivalAt ?? g.tick) + 40,
            firstSight: null, firstIntercept: null, radiusEntry: null,
            death: null, redDeparture: null, withdrawal: null,
            lastHp: rules.wave.enemies[spawnInfo.type]?.hp ?? 0, ref: null, origin: spawnInfo.band,
          }
          state.spawns.push({
            id, wave, band: spawnInfo.band, unitType: spawnInfo.type, role: 'bearer',
            maxHp: Math.max(1, Math.round((rules.wave.enemies[spawnInfo.type]?.hp ?? 100) *
              waveScale(g, currentWave(g)).healthScale)),
            attack: rules.wave.enemies[spawnInfo.type]?.attack ?? null,
            spawnedAt: g.tick,
          })
          if (ring && ring.progress === -ringCapture) {
            record.redDeparture = g.tick
            state.bearers.set(id, record)
            ;(state.bearerByWave[wave] ??= []).push(record)
            event('spawn', { id, unitType: spawnInfo.type, band: spawnInfo.band, role: 'bearer', ring: record.ring })
            event('bearer-red-departure', { id, wave, band: spawnInfo.band, ring: record.ring })
          } else {
            record.withdrawal = g.tick
            state.bearers.set(id, record)
            ;(state.bearerByWave[wave] ??= []).push(record)
            event('spawn', { id, unitType: spawnInfo.type, band: spawnInfo.band, role: 'bearer', ring: record.ring })
            event('bearer-withdrawal', { id, wave, band: spawnInfo.band, ring: record.ring })
          }
        }
      }
    }
    syncState(g)

    // post-step contact/exchange detection
    const contactWave = state.activeWave?.wave ?? (g.phase === 'play' ? g.wave : null)
    const bucket = contactWave != null ? waveBucket(contactWave) : null
    let exchangeNow = null
    if (pre) {
      for (const u of g.units ?? []) {
        const before = pre.units.get(u.id)
        if (before && u.hp < before.hp) { exchangeNow = loopTick; break }
      }
      if (exchangeNow == null) {
        for (const h of g.party ?? []) {
          const before = pre.party.get(h.player)
          if (before && (h.hp ?? 0) < before.hp) { exchangeNow = loopTick; break }
        }
      }
      if (exchangeNow == null) {
        for (const t of g.towers ?? []) {
          const before = pre.towers.get(t.id ?? t.i)
          if (before && (t.hp ?? 0) < before.hp) { exchangeNow = loopTick; break }
        }
      }
      if (exchangeNow == null && pre.units.size && (g.units?.length ?? 0) < pre.units.size) {
        // A death counts as an exchange; red departures and withdrawals do not.
        const removed = [...pre.units.values()].some(u =>
          !(g.units ?? []).some(candidate => candidate.id === u.id) &&
          (u.hp <= 0 || (u.ref && u.ref.hp <= 0)))
        if (removed) exchangeNow = loopTick
      }
    }
    if (bucket) {
      if (bucket.firstSight == null && (g.units ?? []).some(u => u.hp > 0 && isVisible(g, u.i))) {
        bucket.firstSight = loopTick
        event('first-sight', { wave: contactWave })
      }
      if (exchangeNow != null && bucket.firstExchange == null) {
        bucket.firstExchange = loopTick
        event('first-exchange', { wave: contactWave })
      }
      const keep = greatwoodKeepTile(g)
      const kx = x(keep, g.width), ky = y(keep, g.width)
      for (const u of g.units ?? []) {
        if (!(u.hp > 0) || u.task === 'bearer') continue
        const [ua, ub] = position(u, g.width)
        if (Math.hypot(ua - kx, ub - ky) < 10) {
          if (bucket.keepApproach == null) {
            bucket.keepApproach = loopTick
            if (bucket.firstContact == null) bucket.firstContact = loopTick
            event('keep-approach', { wave: contactWave })
          }
          break
        }
      }
    }

    // Ring transitions measured at end of step.
    const rings = g.greatwood?.rings ?? []
    const prevRings = state.lastRings
    let atRisk = 0
    for (const ring of rings) {
      const prev = prevRings.find(r => r.id === ring.id)
      const inside = ring.inside ?? [0, 0]
      if (inside[0] > 0 && inside[1] > 0) {
        state.contest.ticks[ring.id] = (state.contest.ticks[ring.id] ?? 0) + 1
        if (prev && !(prev.inside[0] > 0 && prev.inside[1] > 0)) {
          state.contest.events.push({ loopTick, wave: state.activeWave?.wave ?? g.wave, ring: ring.id, inside: [...inside] })
          event('ring-contest', { ring: ring.id, inside: [...inside] })
        }
      }
      if (prev && prev.progress > -ringCapture && ring.progress === -ringCapture) {
        const entry = { loopTick, simTick: g.tick, wave: state.activeWave?.wave ?? g.wave, ring: ring.id, band: ring.band }
        state.redTransitions.push(entry)
        event('ring-red', entry)
      }
      if (prev && prev.progress === -ringCapture && ring.progress > -ringCapture) {
        const entry = { loopTick, simTick: g.tick, wave: state.activeWave?.wave ?? g.wave, ring: ring.id, band: ring.band, progress: ring.progress }
        state.recoveryTransitions.push(entry)
        event('ring-recovered', entry)
      }
      if (ring.progress === -ringCapture) atRisk++
    }
    state.maxAllRed = Math.max(state.maxAllRed, atRisk)
    state.minNonRed = Math.min(state.minNonRed, rings.length - atRisk)
    if (atRisk >= Math.max(0, rings.length - 1) && rings.length > 1) state.timeAtRiskAllRed++
    state.lastRings = ringProgressState(g)

    // record failed start diagnostics / loss snapshot before cleanup
    if (g.phase === 'lost' && !state.loss) {
      const allRed = rings.length > 0 && rings.every(r => r.progress === -ringCapture)
      const keepDestroyed = g.hp <= 0
      const hearts = g.hp <= 0
      state.loss = {
        loopTick, simTick: g.tick, wave: state.activeWave?.wave ?? g.wave,
        heartsZero: hearts, keepDestroyed, allRed,
        simultaneous: hearts && allRed,
        cause: hearts && allRed ? 'hearts+all-red' : hearts ? 'hearts' : allRed ? 'all-red' : 'lost',
        causePriority: [hearts && 'keep', allRed && 'all-red'].filter(Boolean),
        hp: g.hp, rings: structuredClone(state.lastRings),
      }
      event('loss', state.loss)
    }

    detectWaveEnd(g, loopTick)
    // ring travel tracking (after positions settle)
    trackRingTrips(g, loopTick)
    state.lastPhase = g.phase
    state.lastWave = g.wave
  }

  function trackRingTrips(g, loopTick) {
    const closeActive = (reason) => {
      for (const active of state.ringTravelActive.values()) {
        active.interrupted = true
        active.endTick = g.tick
        active.ticks = g.tick - active.departTick
        active.seconds = round(active.ticks / 20, 2)
        active.reason = active.reason ?? reason
        finishTrip(active)
      }
      state.ringTravelActive.clear()
    }
    if (g.phase !== 'play') { closeActive('not-playing'); return }
    const rings = g.greatwood?.rings ?? []
    for (const h of g.party ?? []) {
      if (h.type === -1 || h.type === -2) continue
      const role = roleName(h.type)
      const key = h.player
      const active = state.ringTravelActive.get(key)
      if (h.respawn > 0) {
        if (active) {
          active.interrupted = true
          active.endTick = g.tick
          active.ticks = g.tick - active.departTick
          active.seconds = round(active.ticks / 20, 2)
          active.reason = 'down'
          finishTrip(active)
          state.ringTravelActive.delete(key)
        }
        continue
      }
      const [ha, hb] = [h.a, h.b]
      const inside = rings.find(r => ringKnown(g, r) && Math.hypot(ha - r.a, hb - r.b) <= ringRadius) ?? null
      const moving = h.type === 'ranger'
        ? !!h.input && (Math.abs(h.input.forward ?? 0) > 0.01 || Math.abs(h.input.right ?? 0) > 0.01)
        : !!(h.moving || h.destination || h.target != null)
      if (!active) {
        if (!inside && moving) {
          const destTile = h.destination ? worldCell(g, h.destination[0], h.destination[1]) : null
          const targetRing = h.target != null
            ? null
            : rings.find(r => ringKnown(g, r) && Number.isInteger(destTile) &&
                Math.abs(r.a - x(destTile, g.width)) <= 2 && Math.abs(r.b - y(destTile, g.width)) <= 2) ?? null
          if (targetRing || h.type === 'ranger') {
            state.ringTravelActive.set(key, {
              seat: key, role, wave: g.wave,
              from: inside?.id ?? 'field',
              to: targetRing?.id ?? rings.find(r => ringKnown(g, r))?.id ?? 'unknown',
              departTick: g.tick, departSimTick: g.tick, departLoopTick: loopTick,
              startA: ha, startB: hb,
              distance: 0, lastA: ha, lastB: hb,
              interrupted: false, endTick: null, ticks: null, seconds: null,
              directTiles: targetRing ? Math.hypot(targetRing.a - ha, targetRing.b - hb) : null,
            })
          }
        }
        continue
      }
      // update trip
      active.distance += Math.hypot(ha - active.lastA, hb - active.lastB)
      active.lastA = ha; active.lastB = hb
      if (inside) {
        active.endTick = g.tick
        active.ticks = g.tick - active.departTick
        active.seconds = round(active.ticks / 20, 2)
        active.to = inside.id
        active.arrived = true
        active.directTiles = Math.hypot(inside.a - active.startA, inside.b - active.startB)
        active.detour = active.directTiles > 0 && active.distance > active.directTiles * 1.25
        finishTrip(active)
        state.ringTravelActive.delete(key)
        if (inside.progress < ringCapture) {
          event('ring-arrival', { seat: key, role, ring: inside.id, ticks: active.ticks, seconds: active.seconds })
        }
      } else if (!moving && g.tick - active.departTick > 8) {
        active.interrupted = true
        active.endTick = g.tick
        active.ticks = g.tick - active.departTick
        active.seconds = round(active.ticks / 20, 2)
        active.reason = 'stopped'
        finishTrip(active)
        state.ringTravelActive.delete(key)
      }
    }
  }

  function finishTrip(trip) {
    state.ringTravel.push({
      seat: trip.seat, role: trip.role, wave: trip.wave,
      from: trip.from, to: trip.to, departTick: trip.departTick,
      arriveTick: trip.arrived ? trip.endTick : null,
      endTick: trip.endTick, ticks: trip.ticks, seconds: trip.seconds,
      distance: round(trip.distance, 2), directTiles: trip.directTiles == null ? null : round(trip.directTiles, 2),
      detour: !!trip.detour, interrupted: !!trip.interrupted,
      uninterrupted: !trip.interrupted && !!trip.arrived, reason: trip.reason ?? null,
    })
  }

  function finalize(g, loopTick, outcome) {
    syncState(g)
    // close open trips as interrupted/unfinished
    for (const active of state.ringTravelActive.values()) {
      active.interrupted = true
      active.endTick = g.tick
      active.ticks = Math.max(0, g.tick - active.departTick)
      active.seconds = round(active.ticks / 20, 2)
      active.reason = active.reason ?? 'unfinished'
      finishTrip(active)
    }
    state.ringTravelActive.clear()
    for (const record of state.bearers.values()) {
      if (record.death == null && record.redDeparture == null && record.withdrawal == null) {
        if (record.ref?.hp <= 0) record.death = g.tick
        else record.withdrawal = g.tick
      }
      // strip live refs from serializable output later
    }
    if (state.activeWave) {
      state.incompleteWaves.push({
        wave: state.activeWave.wave,
        startLoopTick: state.activeWave.startLoopTick,
        planningTicks: state.activeWave.planningTicks,
        playTicks: state.activeWave.playTicks,
        hpLost: Math.max(0, state.activeWave.hpStart - g.hp),
        reason: outcome,
        scaling: state.activeWave.scaling ?? null,
        roles: state.activeWave.roles ?? [],
      })
    }
    const waveRows = state.waveLogs.map(wave => ({
      ...wave,
      spawns: state.spawns.filter(spawn => spawn.wave === wave.wave),
      scaling: wave.scaling ?? state.waveStarts.find(start => start.wave === wave.wave)?.scaling ?? null,
    }))
    const pending = pendingCommitments(g)
    const rewards = state.killRewards
    const purchases = state.purchases
    const upgrades = state.upgrades
    const refunds = state.saleRefunds
    const endingGold = g.gold
    const expected = state.initialGold + rewards + state.supplyGrants + refunds - purchases - upgrades
    const ledgerDelta = endingGold - expected
    const bearerRows = [...state.bearers.values()].map(b => {
      const waveLog = state.waveLogs.find(w => w.wave === b.wave)
      const cleanupTick = waveLog?.endSimTick ?? waveLog?.endLoopTick ?? null
      return {
        id: b.id, wave: b.wave, band: b.band, ring: b.ring, type: b.type,
        spawnedAt: b.spawnedAt, predictedArrival: b.predictedArrival,
        predictedCleanup: b.predictedCleanup,
        cleanupTick,
        cleanupLoopTick: waveLog?.endLoopTick ?? null,
        cleanupAfterArrival: cleanupTick != null && b.predictedArrival != null && cleanupTick >= b.predictedArrival,
        arrivalOpportunity: cleanupTick != null && b.predictedArrival != null && cleanupTick >= b.predictedArrival,
        firstSight: b.firstSight, firstIntercept: b.firstIntercept,
        radiusEntry: b.radiusEntry, death: b.death,
        redDeparture: b.redDeparture, withdrawal: b.withdrawal,
        hadCleanupOpportunity: b.withdrawal != null && b.withdrawal >= b.predictedCleanup,
        clearedBeforeCleanup: b.death != null || (b.radiusEntry != null && b.withdrawal != null && b.radiusEntry <= b.predictedCleanup),
      }
    })
    const trips = state.ringTravel
    const uninterrupted = trips.filter(t => t.uninterrupted)
    const interrupted = trips.filter(t => !t.uninterrupted)
    const ringLosses = new Set(state.redTransitions.map(t => t.ring)).size
    const redTransitionCount = state.redTransitions.length
    const lastContact = Object.values(state.contactsByWave)
      .map(c => c.keepApproach ?? c.firstContact)
      .filter(v => v != null)
    return {
      summary: {
        planningTicks: state.planningTicks,
        playTicks: state.playTicks,
        planningSeconds: round(state.planningTicks / 20, 2),
        playSeconds: round(state.playTicks / 20, 2),
        firstContact: lastContact.length ? Math.min(...lastContact) : null,
        firstContactSeconds: lastContact.length ? round(Math.min(...lastContact) / 20, 2) : null,
        ringLosses,
        redTransitions: redTransitionCount,
        recoveryCount: state.recoveryTransitions.length,
        timeAtRiskAllRedTicks: state.timeAtRiskAllRed,
        timeAtRiskAllRedSeconds: round(state.timeAtRiskAllRed / 20, 2),
        maxAllRed: state.maxAllRed,
        contestEvents: state.contest.events.length,
        contestTicks: { ...state.contest.ticks },
        trips: trips.length,
        uninterruptedTrips: uninterrupted.length,
        interruptedTrips: interrupted.length,
        ringWalkSeconds: uninterrupted.length
          ? round(mean(uninterrupted.map(t => t.seconds)), 2)
          : (trips.length ? round(mean(trips.map(t => t.seconds)), 2) : null),
        respawnCount: state.respawns.length,
        meanDownSeconds: state.respawns.length
          ? round(mean(state.respawns.map(r => r.downSeconds ?? 0)), 2) : null,
        incompleteWaveCount: state.incompleteWaves.length,
        startedWaves: state.waveStarts.map(start => start.wave),
        ringTravel: {
          moments: {
            count: uninterrupted.length,
            meanSeconds: uninterrupted.length ? round(mean(uninterrupted.map(t => t.seconds)), 2) : null,
            medianSeconds: median(uninterrupted.map(t => t.seconds)),
            p90Seconds: percentile(uninterrupted.map(t => t.seconds), 0.9),
          },
          interrupted: {
            count: interrupted.length,
            meanSeconds: interrupted.length ? round(mean(interrupted.map(t => t.seconds)), 2) : null,
          },
          byRole: Object.fromEntries(['Builder', ...rules.loadouts.heroes.map(h => h.name), 'Rifleman'].map(role => {
            const list = uninterrupted.filter(t => t.role === role)
            return [role, { count: list.length, meanSeconds: list.length ? round(mean(list.map(t => t.seconds)), 2) : null }]
          })),
        },
      },
      telemetry: {
        entry: config.entry ?? null,
        clocks: {
          planningTicks: state.planningTicks, playTicks: state.playTicks,
          planningSeconds: round(state.planningTicks / 20, 2), playSeconds: round(state.playTicks / 20, 2),
          simTicks: g.tick, worldPlayTicks: g.greatwood?.worldPlayTicks ?? 0,
        },
        contacts: state.contactsByWave,
        roleTime: state.roleTime,
        roleTimeByWave: state.roleTimeByWave,
        bearers: bearerRows,
        bearerSummary: {
          spawned: bearerRows.length,
          sighted: bearerRows.filter(b => b.firstSight != null).length,
          intercepted: bearerRows.filter(b => b.firstIntercept != null).length,
          reachedRadius: bearerRows.filter(b => b.radiusEntry != null).length,
          killed: bearerRows.filter(b => b.death != null).length,
          killedBeforeArrival: bearerRows.filter(b => b.death != null && b.radiusEntry == null).length,
          redDepartures: bearerRows.filter(b => b.redDeparture != null).length,
          withdrawals: bearerRows.filter(b => b.withdrawal != null).length,
          cleanupOpportunity: bearerRows.filter(b => b.hadCleanupOpportunity).length,
          missingEvents: bearerRows.filter(b =>
            b.firstSight == null || b.firstIntercept == null).length === bearerRows.length ? 'missing' : null,
        },
        ringTravel: trips,
        ringTravelSummary: {
          moments: {
            count: uninterrupted.length,
            meanSeconds: uninterrupted.length ? round(mean(uninterrupted.map(t => t.seconds)), 2) : null,
            medianSeconds: median(uninterrupted.map(t => t.seconds)),
            p90Seconds: percentile(uninterrupted.map(t => t.seconds), 0.9),
          },
          interrupted: {
            count: interrupted.length,
            meanSeconds: interrupted.length ? round(mean(interrupted.map(t => t.seconds)), 2) : null,
          },
          byRole: Object.fromEntries([...new Set(trips.map(t => t.role))].map(role => {
            const list = trips.filter(t => t.role === role)
            const ok = list.filter(t => t.uninterrupted)
            return [role, {
              count: list.length, uninterrupted: ok.length,
              meanSeconds: ok.length ? round(mean(ok.map(t => t.seconds)), 2) : null,
              meanInterruptedSeconds: list.length - ok.length
                ? round(mean(list.filter(t => !t.uninterrupted).map(t => t.seconds)), 2) : null,
            }]
          })),
          momentDefinition: 'completed trip entering a ring capture radius',
        },
        ringEvents: {
          redTransitions: state.redTransitions,
          recoveryTransitions: state.recoveryTransitions,
          contestEvents: state.contest.events,
          contestTicks: { ...state.contest.ticks },
          timeAtRiskAllRedTicks: state.timeAtRiskAllRed,
          timeAtRiskAllRedSeconds: round(state.timeAtRiskAllRed / 20, 2),
          maxAllRed: state.maxAllRed,
        },
        economy: {
          startingGold: state.initialGold,
          rewards,
          killRewards: rewards,
          supplyGrants: state.supplyGrants,
          rewardEvents: state.rewardEvents,
          completedPurchases: state.completedPurchases,
          placedPurchases: purchases,
          upgrades,
          sales: state.salesCount,
          salesCount: state.salesCount,
          refunds,
          saleRefunds: refunds,
          refundEvents: state.refundEvents,
          pending,
          peakPendingCommitments: state.peakCommitments,
          endingGold,
          reconciliation: {
            expected,
            actual: endingGold,
            delta: round(ledgerDelta, 3),
            unexplainedGold: state.unexplainedGold,
            ok: ledgerDelta === 0 && state.ledgerMismatches.length === 0,
            passed: ledgerDelta === 0 && state.ledgerMismatches.length === 0,
            mismatches: state.ledgerMismatches,
          },
          towerSpendByRegion: state.towerSpendByRegion,
          completedTowerSpendByRegion: state.completedTowerSpendByRegion,
          upgradeSpendByRegion: state.upgradeSpendByRegion,
          towersByRegion: state.towersByRegion,
          firingShotsByRegion: state.firingShotsByRegion,
          firingTicksByRegion: state.firingTicksByRegion,
          slotLimit: state.initialSlots,
          peakSlotsUsed: Math.max(0, ...state.slotUseByWave.map(s => s.used + s.pending)),
          endingSlotsUsed: g.towers.filter(t => !t.fixed).length,
          coverageByOrigin: state.coverageByOrigin,
          towerCoverage: state.towerCoverage,
          leaksByOrigin: state.leaksByOrigin,
        },
        bearersByWave: Object.fromEntries(Object.entries(state.bearerByWave).map(([wave, list]) =>
          [wave, list.map(b => ({
            id: b.id, band: b.band, ring: b.ring, type: b.type,
            spawnedAt: b.spawnedAt, predictedArrival: b.predictedArrival,
            firstSight: b.firstSight, firstIntercept: b.firstIntercept,
            radiusEntry: b.radiusEntry, death: b.death,
            redDeparture: b.redDeparture, withdrawal: b.withdrawal,
          }))])),
        loss: state.loss,
        fallbackReasons: state.fallbackReasons,
        respawns: state.respawns,
        spawnChoices: state.spawnChoices,
        startLogs: state.startLogs,
        diagnostics: state.diagnostics,
        events: state.events,
        waves: waveRows,
        waveStarts: state.waveStarts,
        waveScaling: state.waveScaling,
        spawns: state.spawns,
        incompleteWaves: state.incompleteWaves,
        slotUseByWave: state.slotUseByWave,
      },
    }
  }

  return { beforeStep, afterStep, finalize, state, event, detectWaveEnd, config }
}

// ---------- command/event log helpers ----------

function roleFromRosterEntry(entry) {
  if (typeof entry === 'string') {
    if (entry === 'builder' || entry === 'worker') return -1
    if (entry === 'ranger' || entry === 'rifleman') return 'ranger'
    if (entry === 'hero') return 0
    if (entry === 'blueprint' || entry === 'engineer') return -2
    if (entry === 'auto' || entry === 'companion' || entry === '') return null
    if (/^-?\d+$/.test(entry)) return Number(entry)
  }
  if (entry && typeof entry === 'object' && (entry.role === 'auto' || entry.role === null)) return null
  return entry?.role ?? entry?.type ?? null
}

function normalizeRoster({ scenario, roster, roles, mode, policy }) {
  let list
  if (Array.isArray(roster) && roster.length) {
    list = roster.map((entry, index) => {
      if (typeof entry === 'string') {
        if (entry.includes(':')) {
          const [kind, role] = entry.split(':')
          return { seat: index + 1, role: roleFromRosterEntry(role), human: kind !== 'companion' && kind !== 'bot' }
        }
        return { seat: index + 1, role: roleFromRosterEntry(entry), human: mode !== 'live' || index === 0 }
      }
      if (typeof entry === 'number' || entry === 'ranger') return { seat: index + 1, role: entry, human: mode !== 'live' || index === 0 }
      const human = entry.human !== undefined
        ? entry.human !== false
        : entry.companion === true || entry.bot === true
          ? false
          : (mode !== 'live' || index === 0)
      const explicit = entry.role === 'auto' || entry.role === null
        ? null
        : (entry.role ?? entry.type ?? null)
      const role = explicit !== null
        ? explicit
        : (human || mode !== 'live' ? -1 : null)
      return {
        seat: entry.seat ?? index + 1,
        role: human ? (role ?? -1) : (mode === 'live' ? role : -1),
        human,
        hero: entry.hero,
      }
    })
  } else if (Array.isArray(roles) && roles.length) {
    list = roles.map((type, index) => ({
      seat: index + 1, role: type,
      human: mode !== 'live' || index === 0,
    }))
  } else {
    // default live core: scripted human builder + two live companions
    const defaults = mode === 'live'
      ? [{ seat: 1, role: -1, human: true }, { seat: 2, role: null, human: false }, { seat: 3, role: null, human: false }]
      : [{ seat: 1, role: -1, human: false }, { seat: 2, role: 'ranger', human: false }]
    list = defaults
  }
  // Normalize seat numbers unique and sorted. Humans default to Builder;
  // only live companions may stay on automatic role filling.
  list = list.map((entry, index) => {
    const seat = entry.seat ?? index + 1
    const human = entry.human !== false
    const role = entry.role == null && (human || mode !== 'live') ? -1 : entry.role
    return { ...entry, seat, human, role }
  })
  return list
}

function deployRole(g, seat, type) {
  const h = g.party.find(p => p.player === seat)
  if (h?.type === type) return null
  if (h) {
    if (h.respawn > 0) return null
    const error = act(g, { kind: 'redeploy' }, undefined, seat)
    if (error) return error
  }
  return act(g, { kind: 'deploy', type }, undefined, seat) ?? null
}

// ---------- main match ----------

export function runGreatwoodMatch(options = {}) {
  const scenario = options.scenario ?? { id: options.id ?? 'greatwood', policy: {} }
  const seed = options.seed ?? scenario.seed ?? 1
  const difficulty = options.difficulty ?? scenario.difficulty ?? 'normal'
  const maxTicks = options.maxTicks ?? options.tickLimit ?? scenario.maxTicks ?? 60000
  const mode = options.mode ?? (options.live === true ? 'live' : options.live === false ? 'fixed' : (scenario.mode ?? 'fixed'))
  const fixture = options.fixture ?? scenario.fixture ?? 'fresh'
  const hero = options.hero ?? scenario.hero ?? scenario.policy?.hero ?? 0
  const policy = {
    ...defaultPolicySafe(scenario.policy ?? {}),
    ...(options.policy ?? {}),
    hero,
  }
  const strategy = options.strategy ?? options.greatwoodStrategy ?? scenario.strategy ?? null
  if (strategy) policy.greatwoodStrategy = strategy
  if (options.hero) policy.hero = options.hero
  const roster = normalizeRoster({
    scenario, roster: options.roster ?? scenario.roster,
    roles: options.roles ?? scenario.roles, mode, policy,
  })
  const planBudget = options.planningTicks ?? options.planningBudget ?? scenario.planningTicks ?? 1000
  const humanCadence = Math.max(1, options.humanCadence ?? scenario.humanCadence ?? 5)
  const hostControl = mode === 'live' ? options.hostControl !== false : options.hostControl === true || options.coordinated === true
  const scouting = options.scouting !== false && scenario.scouting !== false
  const rushedStart = options.rushedStart === true || scenario.rushedStart === true
  const hostStalled = options.stallHost === true || options.hostStalled === true || options.hostStall === true || options.stalledController === true
  const rejectStart = options.rejectStart === true || options.hostRejectStart === true
  const hiddenThreatProbe = options.hiddenThreatProbe ?? null

  let g
  try {
    g = buildFixture({ fixture, seed, difficulty, hero, roster })
  } catch (error) {
    const message = error?.message ?? String(error)
    const identity = fixtureIdentity(fixture, seed, difficulty, hero, {
      boardSeed: null, status: 'missing', error: message,
    })
    const strategyLabel = greatwoodStrategyOf(policy)
    const failure = { area: 'greatwood', cause: 'fixture-missing', message }
    return {
      scenario: scenario.id ?? options.scenarioId ?? 'greatwood',
      id: scenario.id ?? options.scenarioId ?? 'greatwood',
      seed, inputSeed: seed, boardSeed: null, mode, fixture, difficulty,
      strategy: strategyLabel,
      policy: { greatwoodStrategy: strategyLabel, hero: policy.hero ?? 0 },
      policyVersion: GREATWOOD_POLICY_VERSION, revision: revision(), configHash: catalogHash(),
      fixtureIdentity: identity,
      roster: roster.map(r => ({ seat: r.seat, role: r.role, roleName: roleName(r.role), human: r.human !== false })),
      actualRoles: [], rosterEvents: [],
      entry: null, waveScale: null, firstSpawns: [], entryResources: null, kit: null,
      outcome: 'invalid', failureType: 'fixture-missing', timeoutKind: null,
      failure, failures: failure,
      diagnostic: { seed, inputSeed: seed, fixtureError: message, recentCommands: [] },
      ticks: 0, planningTicks: 0, playTicks: 0, seconds: 0, planningSeconds: 0, playSeconds: 0,
      wavesCleared: 0, completedWaves: 0, failingWave: null,
      hearts: rules.wave.hearts, hpEnd: rules.wave.hearts, gold: null, goldEnd: null, towers: 0,
      firstContact: null, ringLosses: 0, maxUnits: 0, ringWalkSeconds: null,
      loss: null, startLogs: [], fallbackReasons: [], respawns: [],
      waves: [], waveStarts: [], waveScaling: [], spawns: [], incompleteWaves: [],
      clocks: { planningTicks: 0, playTicks: 0 }, contacts: {}, roleTime: {}, bearers: [],
      ringEvents: { redTransitions: [], recoveryTransitions: [], contestEvents: [], contestTicks: {}, timeAtRiskAllRedTicks: 0 },
      ringTravel: { trips: [], moments: { count: 0 }, interrupted: { count: 0 }, byRole: {} },
      economy: {
        startingGold: null, rewards: 0, killRewards: 0, rewardEvents: [],
        completedPurchases: 0, placedPurchases: 0, upgrades: 0,
        sales: 0, salesCount: 0, refunds: 0, saleRefunds: 0, refundEvents: [],
        pending: 0, peakPendingCommitments: 0, endingGold: null,
        reconciliation: { expected: null, actual: null, delta: null, ok: false, passed: false, mismatches: [] },
        towerSpendByRegion: {}, completedTowerSpendByRegion: {}, upgradeSpendByRegion: {},
        towersByRegion: {}, firingShotsByRegion: {}, firingTicksByRegion: {},
        slotLimit: rules.wave.greatwood?.slots ?? 20, peakSlotsUsed: 0, endingSlotsUsed: 0,
        coverageByOrigin: {}, towerCoverage: [], leaksByOrigin: {},
      },
      events: [], diagnostics: [], recentCommands: [], settings: {
        fixture, difficulty, hero, strategy: strategyLabel, mode,
        humanCadence, planningBudget: planBudget, planningTicksLimit: planBudget,
        scouting, hostControl, rushedStart,
      },
      humanCadence, planningBudget: planBudget, planningTicksLimit: planBudget,
    }
  }

  let outcome = null, failure = null, diagnostic = null
  let loopTicks = 0
  let bots = []
  let humans = []
  let run = null
  let lastStartedWave = -1
  let startFailures = 0
  let playStall = 0
  let planningStartTick = 0
  let lastPlanningWave = -1
  let lastLoopPhase = g.phase
  let maxUnitsSeen = 0
  let commandsLog = []

  const rosterEvents = []

  function recordCommand(command, seat, error = null) {
    commandsLog.push({ loopTick: loopTicks, seat, kind: command.kind, error: error ?? null })
    if (commandsLog.length > 80) commandsLog.splice(0, commandsLog.length - 80)
  }

  // Deploy/arrange the requested roster through validated actions.
  if (mode === 'live') {
    run = {
      game: g, serial: Math.max(...roster.map(r => r.seat), 1),
      sessions: new Set(), bots: new Map(), swaps: new Map(), botTick: 0,
    }
    if (strategy) run.greatwoodStrategy = strategy
    initParty(run)
    const humanSeats = roster.filter(r => r.human !== false).map(r => r.seat)
    if (!humanSeats.length) {
      humanSeats.push(roster[0]?.seat ?? 1)
      roster[0].human = true
    }
    for (const seat of humanSeats) run.sessions.add({ seat })
    // Deploy scripted human roles first so existing Camp characters cannot
    // block a companion from taking a unique hero seat.
    for (const entry of roster) {
      if (entry.human === false) continue
      const botPolicy = {
        ...policy,
        autoStart: false,
        humanSeats: humanSeats,
        companions: undefined,
      }
      if (entry.hero !== undefined) botPolicy.hero = entry.hero
      const bot = createBot(botPolicy, { seat: entry.seat, role: entry.role })
      humans.push({ ...entry, bot })
      const error = deployRole(g, entry.seat, entry.role)
      if (error && error !== 'Redeploy first') rosterEvents.push({ seat: entry.seat, error })
    }
    for (const entry of roster) {
      if (entry.human !== false) continue
      if (!run.bots.has(entry.seat)) {
        const error = partyAction(run, humanSeats[0], { kind: 'addBot', target: entry.seat })
        if (error) {
          // Seat may be above serial; add then move in roster bookkeeping.
          const addError = partyAction(run, humanSeats[0], { kind: 'addBot' })
          if (addError) throw new Error('Could not add companion: ' + addError)
        }
      }
      if (entry.role != null) {
        const error = deployRole(g, entry.seat, entry.role)
        if (error && error !== 'Redeploy first') rosterEvents.push({ seat: entry.seat, error })
      }
      assignRoles(run)
    }
    syncSeats(run)
    assignRoles(run)
  } else {
    // Fixed seats: deploy the requested roles directly through validated actions.
    for (const entry of roster) {
      const error = deployRole(g, entry.seat, entry.role)
      if (error && error !== 'Redeploy first') rosterEvents.push({ seat: entry.seat, error })
      const botPolicy = { ...policy, autoStart: options.coordinated ? false : (policy.autoStart !== false) }
      if (entry.hero !== undefined) botPolicy.hero = entry.hero
      bots.push(createBot(botPolicy, { seat: entry.seat, role: entry.role }))
    }
    // Match the server's human/bot party weights when an explicit roster is
    // supplied. Legacy fixed rosters have no bot flags and keep all-human scale.
    g.seats = {
      humans: roster.filter(entry => entry.human !== false).map(entry => entry.seat).sort((a, b) => a - b),
      bots: roster.filter(entry => entry.human === false).map(entry => entry.seat).sort((a, b) => a - b),
    }
  }

  const entry = entrySummary(g, { inputSeed: seed })
  const coverage = [] // telemetry builds routes lazily; not needed for AI.
  const telemetry = makeTelemetry(g, { entry, coverage })

  const hostSeat = options.hostSeat ?? roster.find(r => r.human !== false)?.seat ?? roster[0]?.seat ?? 1
  if (hostControl) {
    for (const entry of fixedOrHumanBots()) {
      if (entry.bot?.policy) entry.bot.policy.autoStart = false
    }
    for (const seat of run?.bots?.keys?.() ?? []) {
      // companion bots are created with autoStart false in companions playCompanions
    }
  }

  function fixedOrHumanBots() {
    return mode === 'live'
      ? humans
      : bots.map((bot, index) => ({ seat: roster[index]?.seat ?? index + 1, role: roster[index]?.role, bot }))
  }

  function updateStartLogs(g, loopTick) {
    if (greatwoodPhase(g) === 'reveal' || g.greatwood?.windowTicks > 0) return
    const entry = telemetry.state.activeWave
    const ready = hostReady(g, loopTick)
    if (ready.ready || loopTick >= planBudget + planningStartTick || rushedStart) {
      if (lastStartedWave === g.wave) return
      if (hostStalled) {
        if (!telemetry.state.diagnostics.some(d => d.kind === 'host-stalled' && d.wave === g.wave))
          telemetry.state.diagnostics.push({
            kind: 'host-stalled', seed, wave: g.wave, loopTick,
            recentCommands: commandsLog.length ? [...commandsLog]
              : [{ loopTick, seat: hostSeat, kind: 'wait', error: 'Host controller stalled before start' }],
            state: { phase: g.phase, gold: g.gold, wave: g.wave },
          })
        return
      }
      const rolesAtStart = (g.party ?? [])
        .slice().sort((a, b) => (a.player ?? 0) - (b.player ?? 0))
        .map(h => ({
          seat: h.player, type: h.type, role: roleName(h.type),
          respawn: h.respawn ?? 0, orders: (h.orders ?? []).length,
        }))
      if (rejectStart) {
        const error = 'Start rejected (simulated)'
        const command = { loopTick, seat: hostSeat, kind: 'start', error }
        commandsLog.push(command)
        if (commandsLog.length > 80) commandsLog.splice(0, commandsLog.length - 80)
        telemetry.state.startLogs.push({
          wave: g.wave, loopTick, planningTicks: loopTick - planningStartTick,
          earlyStart: true, rushed: rushedStart,
          unfinishedJobs: ready.unfinishedJobs, reasons: ready.reasons,
          actualRoles: rolesAtStart,
          startError: error, accepted: false,
        })
        telemetry.state.diagnostics.push({
          kind: 'rejected-start', seed, wave: g.wave, loopTick,
          recentCommands: [...commandsLog],
          state: { phase: g.phase, gold: g.gold, wave: g.wave },
        })
        startFailures++
        lastStartedWave = g.wave
        return
      }
      const beforePhase = g.phase
      const beforeWave = g.wave
      const error = act(g, { kind: 'start' }, undefined, hostSeat)
      recordCommand({ kind: 'start' }, hostSeat, error)
      const log = {
        wave: g.wave, loopTick,
        planningTicks: loopTick - planningStartTick,
        earlyStart: !ready.ready,
        rushed: rushedStart,
        unfinishedJobs: ready.unfinishedJobs,
        reasons: ready.reasons,
        actualRoles: rolesAtStart,
        startError: error ?? null,
        accepted: !error && beforePhase === 'plan' && g.phase === 'play' && g.wave === beforeWave,
      }
      telemetry.state.startLogs.push(log)
      if (error) {
        startFailures++
        telemetry.state.diagnostics.push({
          kind: 'rejected-start', seed, wave: g.wave, loopTick,
          recentCommands: [...commandsLog],
          state: { phase: g.phase, gold: g.gold, wave: g.wave },
        })
        return
      }
      if (log.accepted) {
        lastStartedWave = g.wave
        telemetry.event('host-start', { wave: g.wave, early: log.earlyStart, rushed: rushedStart })
      }
      return
    }
  }

  function hostReady(g, loopTick) {
    const stage = greatwoodPhase(g)
    if (stage === 'reveal' && (g.greatwood?.revealTicks ?? 0) > 0) {
      return { ready: false, scoutingDone: true, jobsDone: true, defendersInPosition: true,
        unfinishedJobs: [], reasons: ['muster'] }
    }
    const bands = greatwoodAnnouncedBands(g)
    const rings = g.greatwood?.rings ?? []
    const announcedRings = stage === 'opening' ? rings.filter(r => bands.includes(r.band)) : []
    const scoutingDone = !scouting || stage !== 'opening' ? true : announcedRings.every(r => ringKnown(g, r))
    const live = (g.party ?? []).filter(h => h.active !== false && !(h.respawn > 0))
    const unfinishedJobs = []
    for (const h of live) {
      for (const order of h.orders ?? []) if (order.kind === 'build' || order.kind === 'rush')
        unfinishedJobs.push({ seat: h.player, kind: order.kind, i: order.i, type: order.type })
    }
    for (const t of g.towers ?? []) if (t.building > 0) unfinishedJobs.push({ tower: t.id, building: t.building })
    const jobsDone = unfinishedJobs.length === 0
    const defenders = live.filter(h => h.type !== -1 && h.type !== -2)
    const defendersInPosition = defenders.every(h => {
      if (h.respawn > 0) return true
      if (h.type === 'ranger') {
        const input = h.input
        const moving = !!input && (Math.abs(input.forward ?? 0) > 0.01 || Math.abs(input.right ?? 0) > 0.01)
        if (moving) return false
        if (stage !== 'opening') return true
        const known = announcedRings.filter(r => ringKnown(g, r))
        if (!known.length) return true
        return known.some(r => Math.hypot(h.a - r.a, h.b - r.b) <= ringRadius + 2.5)
      }
      return !h.destination && h.target == null && !h.moving
    })
    const reasons = []
    if (!scoutingDone) reasons.push('scouting')
    if (!jobsDone) reasons.push('opening-jobs')
    if (!defendersInPosition) reasons.push('defenders')
    if (loopTick - planningStartTick >= planBudget) reasons.push('time-budget')
    const ready = scoutingDone && jobsDone && defendersInPosition
    return { ready, scoutingDone, jobsDone, defendersInPosition, unfinishedJobs, reasons }
  }

  // planning start trackers
  planningStartTick = 0
  lastPlanningWave = g.wave
  telemetry.state.lastPhase = g.phase
  telemetry.state.lastWave = g.wave

  for (loopTicks = 0; loopTicks < maxTicks; loopTicks++) {
    if (g.phase === 'plan' && g.wave !== lastPlanningWave) {
      lastPlanningWave = g.wave
      planningStartTick = loopTicks
    }
    // hidden-threat observational probe: supplied by tests to observe commands.
    if (hiddenThreatProbe) hiddenThreatProbe(g, loopTicks, { mode, bots, humans, run })

    if (g.continuation?.approach) {
      // Walk from Timberwatch before timing the encounter. The ordinary
      // host start command is unavailable until the party arrives.
      const h = g.party.find(p => p.player === hostSeat)
      const { a, b } = mapAt(g, 0).midpoint
      if (h?.type === 'ranger') {
        const next = walkRoute(g, b * g.width + a)[h.i]
        const yaw = Math.atan2(x(next, g.width) - h.a, h.b - y(next, g.width))
        act(g, { kind: 'campInput', input: {
          forward: 1, right: 0, yaw, pitch: 0, fire: false,
        } }, undefined, hostSeat)
      } else if (h && !h.destination && !h.orders?.length) {
        act(g, { kind: 'move', i: b * g.width + a }, undefined, hostSeat)
      }
      if (run) playCompanions(run)
    } else if (mode === 'live') {
      if (loopTicks % humanCadence === 0 && g.phase !== 'lost' && !g.paused) {
        for (const human of humans) human.bot.act(g)
      }
      if (hostControl && g.phase === 'plan' && !g.greatwood?.secured) {
        updateStartLogs(g, loopTicks)
      }
      syncSeats(run)
      playCompanions(run)
    } else {
      if (g.phase !== 'lost' && !g.paused) {
        for (const bot of bots) bot.act(g)
      }
      if (hostControl && g.phase === 'plan' && !g.greatwood?.secured) {
        updateStartLogs(g, loopTicks)
      }
    }

    const phaseBeforeStep = g.phase
    telemetry.beforeStep(g, loopTicks)
    step(g)
    telemetry.afterStep(g, loopTicks)
    maxUnitsSeen = Math.max(maxUnitsSeen, g.units?.length ?? 0)
    if (g.phase === 'plan' && phaseBeforeStep === 'play') {
      planningStartTick = loopTicks + 1
      lastPlanningWave = g.wave
    }
    if (g.phase === 'plan' && g.wave !== lastPlanningWave) {
      lastPlanningWave = g.wave
      planningStartTick = loopTicks + 1
    }

    if (g.greatwood?.secured) { outcome = 'win'; break }
    if (g.phase === 'lost') { outcome = 'loss'; break }
    // Detect stalled/rejected starts without counting them as defeats.
    if (hostStalled && g.phase === 'plan' && loopTicks > planningStartTick + Math.max(10, planBudget) + 5) {
      outcome = 'timeout'
      failure = { area: 'greatwood', cause: 'planning-stall', wave: g.wave }
      diagnostic = telemetry.state.diagnostics.find(d => d.kind === 'host-stalled') ?? {
        seed, wave: g.wave, loopTick: loopTicks, recentCommands: [...commandsLog],
      }
      break
    }
    if (startFailures > 0 && g.phase === 'plan' && loopTicks > planningStartTick + (rejectStart ? 25 : Math.max(10, planBudget) + 20)) {
      outcome = rejectStart ? 'invalid' : 'loss'
      failure = { area: 'greatwood', cause: rejectStart ? 'rejected-start' : 'planning-stall', wave: g.wave }
      const lastDiag = telemetry.state.diagnostics.filter(d => d.kind === 'rejected-start').slice(-1)[0]
      diagnostic = {
        seed, wave: g.wave, loopTick: loopTicks,
        recentCommands: lastDiag?.recentCommands?.length ? [...lastDiag.recentCommands] : [...commandsLog],
        errors: telemetry.state.diagnostics.filter(d => d.kind === 'rejected-start').slice(-2),
      }
      break
    }
  }

  if (!outcome) {
    const stalled = g.phase === 'plan' && telemetry.state.startLogs.length === 0 ||
      (g.phase === 'plan' && !hostControl && g.greatwood?.secured !== true)
    outcome = 'timeout'
    failure = { area: 'greatwood', cause: stalled ? 'planning-stall' : 'play-timeout', wave: g.wave }
    if (stalled) diagnostic = {
      seed, wave: g.wave, loopTick: loopTicks > 0 ? loopTicks - 1 : loopTicks,
      recentCommands: [...commandsLog],
      state: { phase: g.phase, wave: g.wave, gold: g.gold },
    }
  }
  // classify explicit rejected-start invalid runs
  if (outcome === 'loss' && rejectStart && telemetry.state.diagnostics.some(d => d.kind === 'rejected-start')) {
    outcome = 'invalid'
    failure = { area: 'greatwood', cause: 'rejected-start', wave: g.wave }
  }
  if (outcome === 'loss' && diagnostic?.errors?.length) {
    outcome = 'invalid'
  }
  if (outcome === 'timeout' && telemetry.state.diagnostics.some(d => d.kind === 'host-stalled')) {
    const diag = telemetry.state.diagnostics.find(d => d.kind === 'host-stalled')
    diagnostic = {
      seed, wave: diag.wave, loopTick: diag.loopTick,
      recentCommands: diag.recentCommands, state: diag.state,
    }
  }

  const botObjects = mode === 'live'
    ? [...humans.map(entry => entry.bot), ...(run?.bots?.values?.() ?? [])].filter(Boolean)
    : bots
  for (const bot of botObjects) {
    for (const entry of bot.gwFallbackReasons ?? []) {
      if (!telemetry.state.fallbackReasons.some(existing =>
        existing.wave === entry.wave && existing.reason === entry.reason))
        telemetry.state.fallbackReasons.push(entry)
    }
  }
  const lastLoop = Math.max(0, loopTicks)
  const { summary, telemetry: trace } = telemetry.finalize(g, lastLoop, outcome)
  const finalParty = (g.party ?? []).map(h => ({
    player: h.player, type: h.type, role: roleName(h.type), level: h.level ?? 1,
    hp: Math.round(h.hp ?? 0),
  }))
  const lossTelemetry = trace.loss
  if (outcome === 'loss') {
    failure = {
      area: 'greatwood', wave: g.wave,
      cause: lossTelemetry?.cause ?? 'hearts',
      heartsZero: !!lossTelemetry?.heartsZero,
      keepDestroyed: !!lossTelemetry?.keepDestroyed,
      allRed: !!lossTelemetry?.allRed,
      simultaneous: !!lossTelemetry?.simultaneous,
    }
  }
  const wavesCleared = g.greatwood?.secured ? waves(g).length : g.wave
  const strategyLabel = greatwoodStrategyOf(policy)
  const fixtureId = fixtureIdentity(fixture, seed, difficulty, hero, {
    boardSeed: g.seed, status: 'ready',
  })
  return {
    // legacy-compatible top-level fields
    scenario: scenario.id ?? options.scenarioId ?? 'greatwood',
    id: scenario.id ?? options.scenarioId ?? 'greatwood',
    seed,
    inputSeed: entry.inputSeed ?? seed,
    boardSeed: entry.seed ?? g.seed,
    mode,
    fixture,
    difficulty,
    strategy: strategyLabel,
    policy: {
      greatwoodStrategy: greatwoodStrategyOf(policy),
      hero: policy.hero ?? 0,
      towerWeights: policy.towerWeights,
      diversity: policy.diversity,
      upgradeBias: policy.upgradeBias,
      buildDuringCombat: policy.buildDuringCombat,
      castOrder: policy.castOrder, castingOrder: policy.castOrder,
      skillOrder: policy.skillOrder,
    },
    policyVersion: GREATWOOD_POLICY_VERSION,
    revision: revision(),
    configHash: catalogHash(),
    fixtureIdentity: fixtureId,
    settings: {
      fixture, difficulty, hero, strategy: strategyLabel, mode,
      humanCadence, planningBudget: planBudget, planningTicksLimit: planBudget,
      scouting, hostControl, rushedStart,
    },
    humanCadence,
    planningBudget: planBudget,
    planningTicksLimit: planBudget,
    roster: roster.map(r => ({ seat: r.seat, role: r.role, roleName: roleName(r.role), human: r.human !== false })),
    actualRoles: finalParty,
    rosterEvents,
    entry,
    waveScale: entry.waveScale,
    firstSpawns: entry.firstSpawns,
    entryResources: entry.resources,
    kit: entry.resources.kit,
    outcome,
    failureType: outcome === 'invalid' ? (failure?.cause ?? 'invalid') : null,
    timeoutKind: outcome === 'timeout' ? (failure?.cause ?? 'play-timeout') : null,
    failure,
    failures: failure,
    diagnostic,
    ticks: loopTicks + 1,
    planningTicks: summary.planningTicks,
    playTicks: summary.playTicks,
    seconds: round((loopTicks + 1) / 20, 2),
    planningSeconds: summary.planningSeconds,
    playSeconds: summary.playSeconds,
    wavesCleared,
    completedWaves: g.greatwood?.secured ? waves(g).length : g.wave,
    failingWave: outcome === 'win' ? null : g.wave,
    hearts: g.hp,
    hpEnd: g.hp,
    gold: g.gold,
    goldEnd: g.gold,
    towers: g.towers.length,
    firstContact: summary.firstContact,
    bearerArrival: Object.fromEntries([...telemetry.state.bearers.values()].map(b => [b.id, b.radiusEntry])),
    ringLosses: summary.ringLosses,
    maxUnits: maxUnitsSeen,
    ringWalkSeconds: summary.ringWalkSeconds,
    loss: lossTelemetry,
    startLogs: trace.startLogs,
    fallbackReasons: trace.fallbackReasons,
    // new measurements
    clocks: trace.clocks,
    contacts: trace.contacts,
    roleTime: trace.roleTime,
    roleTimeByWave: trace.roleTimeByWave,
    bearers: trace.bearers,
    bearerSummary: trace.bearerSummary,
    bearersByWave: trace.bearersByWave,
    ringTravel: trace.ringTravel,
    ringTravelSummary: trace.ringTravelSummary,
    ringEvents: trace.ringEvents,
    economy: trace.economy,
    waves: trace.waves,
    waveStarts: trace.waveStarts,
    waveScaling: trace.waveScaling,
    spawns: trace.spawns,
    actualSpawns: trace.spawns,
    incompleteWaves: trace.incompleteWaves,
    slotUseByWave: trace.slotUseByWave,
    spawnChoices: trace.spawnChoices,
    respawns: trace.respawns,
    events: trace.events,
    diagnostics: trace.diagnostics,
    recentCommands: commandsLog,
    // summary-compatible fields
    ...summary,
    ringTravel: {
      trips: trace.ringTravel,
      ...trace.ringTravelSummary,
    },
    redTransitions: summary.redTransitions,
    recoveryCount: summary.recoveryCount,
    metrics: {
      planningTicks: trace.clocks.planningTicks,
      playTicks: trace.clocks.playTicks,
      firstContact: summary.firstContact,
      ringLosses: summary.ringLosses,
      recoveryCount: summary.recoveryCount,
      timeAtRiskAllRedTicks: summary.timeAtRiskAllRedTicks,
      bearerSummary: trace.bearerSummary,
      ringTravelSummary: trace.ringTravelSummary,
      economy: trace.economy,
      loss: lossTelemetry,
      startLogs: trace.startLogs,
      fallbackReasons: trace.fallbackReasons,
    },
  }
}

function defaultPolicySafe(overrides = {}) {
  return {
    towerWeights: [1, 1, 1], upgradeBias: 1, hero: 0,
    skillOrder: [3, 0, 1, 2], castOrder: [3, 2, 1, 0],
    diversity: 0, buildDuringCombat: true, autoStart: true,
    ...overrides,
  }
}

function greatwoodStrategyOf(policy) {
  return policy.greatwoodStrategy ?? policy.strategy ?? 'mixed'
}

export function runGreatwoodLiveMatch(options = {}) {
  return runGreatwoodMatch({ ...options, mode: 'live' })
}

export function runGreatwoodFixedMatch(options = {}) {
  return runGreatwoodMatch({ ...options, mode: 'fixed' })
}

// ---------- suites, summaries and comparison ----------

export function summarizeGreatwoodRuns(runs, scenarios = null) {
  const summary = {}
  const groups = new Map()
  for (const run of runs) {
    if (!groups.has(run.scenario)) groups.set(run.scenario, [])
    groups.get(run.scenario).push(run)
  }
  const ids = scenarios ? scenarios.map(s => s.id) : [...groups.keys()]
  for (const id of ids) {
    const rows = groups.get(id) ?? []
    if (!rows.length) continue
    const decisive = rows.filter(r => r.outcome === 'win' || r.outcome === 'loss')
    const wins = rows.filter(r => r.outcome === 'win').length
    const losses = rows.filter(r => r.outcome === 'loss').length
    const timeouts = rows.filter(r => r.outcome === 'timeout').length
    const invalid = rows.filter(r => r.outcome === 'invalid').length
    const totalWaves = rules.wave.greatwood?.waves?.length ?? 4
    const waveAttempts = new Map()
    for (const run of rows) {
      const attempts = new Map()
      const add = (wave, cleared) => {
        if (!Number.isInteger(wave) || wave < 0 || wave >= totalWaves) return
        const previous = attempts.get(wave)
        if (previous === undefined) attempts.set(wave, cleared)
        else if (previous === null || cleared === null) attempts.set(wave, cleared === null ? previous ?? null : cleared)
        else attempts.set(wave, previous && cleared)
      }
      if (Array.isArray(run.waveStarts)) {
        for (const entry of run.waveStarts) {
          const wave = typeof entry === 'number' ? entry : entry?.wave
          if (Number.isInteger(wave)) add(wave, null)
        }
      }
      if (Array.isArray(run.waves)) {
        for (const entry of run.waves) {
          const wave = Number.isInteger(entry?.wave) ? entry.wave : null
          if (wave == null) continue
          if (entry.incomplete || entry.cleared === null || entry.cleared === undefined) add(wave, null)
          else add(wave, !!entry.cleared)
        }
      }
      if (Array.isArray(run.incompleteWaves)) {
        for (const entry of run.incompleteWaves) {
          const wave = typeof entry === 'number' ? entry : entry?.wave
          if (Number.isInteger(wave)) add(wave, null)
        }
      }
      if (!attempts.size) {
        if (run.outcome === 'win') {
          const count = Number.isInteger(run.completedWaves)
            ? run.completedWaves
            : (Number.isInteger(run.wavesCleared) ? run.wavesCleared : totalWaves)
          for (let w = 0; w < Math.min(count, totalWaves); w++) add(w, true)
        } else if (run.outcome === 'loss') {
          const cleared = Math.min(Math.max(0, run.wavesCleared ?? 0), totalWaves)
          for (let w = 0; w < cleared; w++) add(w, true)
          const failing = Number.isInteger(run.failingWave)
            ? run.failingWave
            : (Number.isInteger(run.failure?.wave) ? run.failure.wave : cleared)
          if (failing >= 0 && failing < totalWaves) add(failing, false)
        } else if (run.outcome === 'timeout') {
          const reason = run.timeoutKind ?? run.failure?.cause
          if (reason !== 'planning-stall' && Number.isInteger(run.failingWave) &&
              run.failingWave >= 0 && run.failingWave < totalWaves)
            add(run.failingWave, null)
        }
      } else if (![...attempts.values()].some(value => value !== null)) {
        // Explicit starts without wave logs: use the known clear count to
        // fill observations, leaving any unfinished current wave incomplete.
        if (run.outcome === 'win') {
          const cleared = Math.min(attempts.size, Number.isInteger(run.wavesCleared) ? run.wavesCleared : totalWaves)
          const keys = [...attempts.keys()].sort((a, b) => a - b)
          keys.forEach((wave, index) => attempts.set(wave, index < cleared))
        } else if (run.outcome === 'loss') {
          const cleared = run.wavesCleared ?? 0
          for (const wave of attempts.keys()) attempts.set(wave, wave < cleared)
        }
      }
      for (const [wave, cleared] of attempts) {
        if (!waveAttempts.has(wave)) waveAttempts.set(wave, [])
        waveAttempts.get(wave).push(cleared)
      }
    }
    const waveSurvival = {}
    const incompleteWaveObservations = {}
    for (const w of [...waveAttempts.keys()].sort((a, b) => a - b)) {
      const attempts = waveAttempts.get(w)
      const complete = attempts.filter(value => value !== null)
      const incomplete = attempts.length - complete.length
      if (incomplete) incompleteWaveObservations[w] = incomplete
      if (!complete.length) continue
      const survived = complete.filter(Boolean).length
      waveSurvival[w] = { reached: complete.length, survived, rate: round(survived / complete.length, 4) }
    }
    const lossCauses = {}
    const failureCounts = {}
    for (const run of rows) {
      if (run.outcome === 'win') continue
      const label = run.outcome === 'loss'
        ? `wave${(run.failingWave ?? 0) + 1}:${run.failure?.cause ?? 'loss'}`
        : run.outcome === 'timeout'
          ? `timeout:${run.timeoutKind ?? 'play-timeout'}@w${(run.failingWave ?? 0) + 1}`
          : `invalid:${run.failureType ?? 'invalid'}`
      failureCounts[label] = (failureCounts[label] ?? 0) + 1
      if (run.loss) {
        const cause = run.loss.cause ?? 'loss'
        lossCauses[cause] = (lossCauses[cause] ?? 0) + 1
      }
    }
    const regionSum = (field) => {
      const out = {}
      for (const run of rows) {
        for (const [k, v] of Object.entries(run.economy?.[field] ?? {}))
          out[k] = (out[k] ?? 0) + v
      }
      for (const k of Object.keys(out)) out[k] = round(out[k] / rows.length, 2)
      return out
    }
    const meanOptional = values => {
      const list = values.filter(v => v != null && Number.isFinite(v))
      return list.length ? round(mean(list), 2) : null
    }
    const row = {
      runs: rows.length,
      wins,
      losses,
      timeouts,
      invalid,
      decisive: decisive.length,
      winRate: rows.length ? round(wins / rows.length, 4) : 0,
      decisiveWinRate: decisive.length ? round(wins / decisive.length, 4) : null,
      meanHearts: round(mean(rows.map(r => r.hearts)), 2),
      minHearts: Math.min(...rows.map(r => r.hearts)),
      meanWavesCleared: round(mean(rows.map(r => r.wavesCleared ?? 0)), 2),
      meanFirstContact: meanOptional(rows.map(r => r.firstContact)),
      meanFirstContactSeconds: meanOptional(rows.map(r => r.firstContactSeconds)),
      ringLosses: round(mean(rows.map(r => r.ringLosses ?? 0)), 2),
      meanRecoveryCount: round(mean(rows.map(r => r.recoveryCount ?? 0)), 2),
      meanTimeAtRiskAllRed: round(mean(rows.map(r => r.timeAtRiskAllRedTicks ?? 0)), 2),
      meanTowers: round(mean(rows.map(r => r.towers ?? 0)), 2),
      meanPlanningSeconds: meanOptional(rows.map(r => r.planningSeconds)),
      meanPlaySeconds: meanOptional(rows.map(r => r.playSeconds)),
      meanRingWalkSeconds: meanOptional(rows.map(r => r.ringWalkSeconds)),
      meanDownSeconds: meanOptional(rows.map(r => r.meanDownSeconds)),
      respawnCount: round(mean(rows.map(r => r.respawnCount ?? 0)), 2),
      meanRedTransitions: round(mean(rows.map(r => r.redTransitions ?? r.ringEvents?.redTransitions?.length ?? 0)), 2),
      meanUninterruptedTrips: round(mean(rows.map(r => r.uninterruptedTrips ?? 0)), 2),
      meanInterruptedTrips: round(mean(rows.map(r => r.interruptedTrips ?? 0)), 2),
      meanTowerSpendByRegion: regionSum('towerSpendByRegion'),
      meanCompletedTowerSpendByRegion: regionSum('completedTowerSpendByRegion'),
      meanUpgradeSpendByRegion: regionSum('upgradeSpendByRegion'),
      meanFiringShotsByRegion: regionSum('firingShotsByRegion'),
      meanFiringTicksByRegion: regionSum('firingTicksByRegion'),
      coverageByOrigin: regionSum('coverageByOrigin'),
      leaksByOrigin: regionSum('leaksByOrigin'),
      bearerSummary: {
        spawned: round(mean(rows.map(r => r.bearerSummary?.spawned ?? 0)), 2),
        sighted: round(mean(rows.map(r => r.bearerSummary?.sighted ?? 0)), 2),
        intercepted: round(mean(rows.map(r => r.bearerSummary?.intercepted ?? 0)), 2),
        reachedRadius: round(mean(rows.map(r => r.bearerSummary?.reachedRadius ?? 0)), 2),
        killedBeforeArrival: round(mean(rows.map(r => r.bearerSummary?.killedBeforeArrival ?? 0)), 2),
        redDepartures: round(mean(rows.map(r => r.bearerSummary?.redDepartures ?? 0)), 2),
        withdrawals: round(mean(rows.map(r => r.bearerSummary?.withdrawals ?? 0)), 2),
        cleanupOpportunity: round(mean(rows.map(r => r.bearerSummary?.cleanupOpportunity ?? 0)), 2),
      },
      failureCounts,
      lossCauses,
      waveSurvival,
      incompleteWaveObservations,
      incompleteWaves: round(mean(rows.map(r =>
        Array.isArray(r.incompleteWaves) ? r.incompleteWaves.length :
        (r.incompleteWaveCount ?? r.incompleteWaves ?? 0))), 2),
      seeds: [...new Set(rows.map(r => r.seed))].sort((a, b) => a - b),
      fixtures: [...new Set(rows.map(r => r.fixture))],
      difficulties: [...new Set(rows.map(r => r.difficulty))],
      modes: [...new Set(rows.map(r => r.mode))],
      strategies: [...new Set(rows.map(r => r.strategy))],
      rosters: [...new Set(rows.map(r => (r.roster ?? []).map(x => typeof x === 'object' ? `${x.seat}:${x.role ?? x.type}` : String(x)).join(',')))],
      revisions: [...new Set(rows.map(r => r.revision))],
      configHashes: [...new Set(rows.map(r => r.configHash))],
      policyVersions: [...new Set(rows.map(r => r.policyVersion))],
    }
    summary[id] = row
  }
  return summary
}

export function runGreatwoodSuite({ seeds = [1, 2, 3, 4], scenarios = null, roster = null, policy = null, mode = 'fixed', fixture = 'fresh', maxTicks = 60000, difficulty = 'normal', strategy = null, planningTicks = null, hiddenThreatProbe = null, ...rest } = {}) {
  const list = scenarios ?? (roster || mode === 'live' || strategy
    ? [{ id: strategy ? 'greatwood-' + strategy : 'greatwood-live', roster, policy, strategy, fixture }]
    : GREATWOOD_SCENARIOS)
  const runs = []
  for (const scenario of list) {
    for (const seed of seeds) {
      runs.push(runGreatwoodMatch({
        scenario, seed, mode: scenario.mode ?? mode,
        fixture: scenario.fixture ?? fixture, difficulty, maxTicks,
        roster: scenario.roster ?? roster, policy: { ...(scenario.policy ?? {}), ...(policy ?? {}) },
        strategy: scenario.strategy ?? strategy,
        planningTicks: scenario.planningTicks ?? planningTicks,
        hiddenThreatProbe, ...rest,
      }))
    }
  }
  const missingFixtures = runs
    .filter(run => run.fixtureIdentity?.status === 'missing')
    .map(run => ({
      scenario: run.scenario, seed: run.seed, inputSeed: run.inputSeed,
      fixture: run.fixture, error: run.fixtureIdentity?.error ?? run.diagnostic?.fixtureError ?? null,
    }))
  return {
    runs,
    summary: summarizeGreatwoodRuns(runs, list),
    meta: {
      revision: revision(), configHash: catalogHash(), policyVersion: GREATWOOD_POLICY_VERSION,
      config: (() => { try { return readCatalog() } catch { return null } })(),
      seeds: [...seeds], mode, fixture, difficulty,
      humanCadence: rest.humanCadence ?? 5,
      planningTicks: planningTicks ?? 1000,
      planningBudget: planningTicks ?? 1000,
      maxTicks,
      strategy: strategy ?? null,
      configNote: rest.configNote ?? null,
      missingFixtures,
    },
  }
}

export function compareGreatwoodReports(base, current) {
  const baseRuns = Array.isArray(base?.runs) ? base.runs : []
  const curRuns = Array.isArray(current?.runs) ? current.runs : []
  const rosterKey = run => (Array.isArray(run?.roster) ? run.roster : [])
    .map(entry => typeof entry === 'object' && entry
      ? [entry.seat ?? '', entry.role ?? entry.type ?? '', entry.human === false ? 'companion' : 'human'].join(':')
      : String(entry)).join(',')
  const keyOf = run => [run?.scenario ?? run?.id ?? '', run?.seed ?? '', run?.mode ?? '', rosterKey(run)].join('|')
  const metaOf = (report, run) => ({
    cadence: run?.settings?.humanCadence ?? run?.humanCadence ?? report?.meta?.humanCadence ??
      report?.meta?.settings?.humanCadence ?? null,
    planning: run?.settings?.planningBudget ?? run?.settings?.planningTicksLimit ??
      run?.planningBudget ?? run?.planningTicksLimit ?? report?.meta?.planningBudget ??
      report?.meta?.planningTicks ?? report?.meta?.settings?.planningTicks ?? null,
    strategy: run?.strategy ?? run?.policy?.greatwoodStrategy ?? run?.policy?.strategy ??
      run?.settings?.strategy ?? report?.meta?.strategy ?? null,
    fixture: run?.fixtureIdentity?.fixture ?? run?.fixture ?? report?.meta?.fixture ?? null,
    progression: run?.fixtureIdentity?.progression ?? run?.settings?.progression ??
      run?.progression ?? null,
    difficulty: run?.difficulty ?? run?.settings?.difficulty ?? report?.meta?.difficulty ?? null,
    hero: run?.hero ?? run?.fixtureIdentity?.hero ?? run?.policy?.hero ?? null,
    map: run?.boardSeed ?? run?.entry?.seed ?? run?.fixtureIdentity?.boardSeed ??
      run?.mapSeed ?? run?.map ?? report?.meta?.boardSeed ?? report?.meta?.mapSeed ??
      report?.meta?.map ?? null,
  })
  function progressionKey(meta) {
    const parts = {
      fixture: meta.fixture,
      progression: meta.progression,
      difficulty: meta.difficulty,
      hero: meta.hero,
    }
    const values = Object.values(parts).filter(value => value !== null && value !== undefined)
    if (!values.length) return null
    return JSON.stringify(parts)
  }
  function mismatchDimensions(a, b) {
    const dimensions = []
    const compare = (name, av, bv) => {
      if (av == null || bv == null) return
      if (JSON.stringify(av) !== JSON.stringify(bv)) dimensions.push(name)
    }
    compare('cadence', a.cadence, b.cadence)
    compare('planning-limits', a.planning, b.planning)
    compare('strategy', a.strategy, b.strategy)
    compare('progression', progressionKey(a), progressionKey(b))
    compare('map', a.map, b.map)
    return dimensions
  }
  const index = runs => {
    const map = new Map()
    for (const run of runs) {
      const key = keyOf(run)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(run)
    }
    return map
  }
  const baseMap = index(baseRuns), curMap = index(curRuns)
  const duplicateKeys = map => [...map.entries()].filter(([, list]) => list.length > 1)
    .map(([key, list]) => ({ key, count: list.length }))
  const duplicateBase = duplicateKeys(baseMap), duplicateCurrent = duplicateKeys(curMap)
  const duplicateBaseKeys = new Set(duplicateBase.map(entry => entry.key))
  const duplicateCurrentKeys = new Set(duplicateCurrent.map(entry => entry.key))
  const keys = [...new Set([...baseMap.keys(), ...curMap.keys()])].sort()
  const rows = []
  const excluded = []
  const missing = { base: [], current: [] }
  const compatibilityMismatches = []

  // Report-level settings also reject mismatched content comparisons even if
  // an individual row omits the setting.
  const reportBaseMeta = metaOf(base, null), reportCurrentMeta = metaOf(current, null)
  const reportMismatch = mismatchDimensions(reportBaseMeta, reportCurrentMeta)
  for (const dimension of reportMismatch) {
    compatibilityMismatches.push({
      scope: 'report', dimension,
      base: reportBaseMeta[dimension === 'planning-limits' ? 'planning' : dimension],
      current: reportCurrentMeta[dimension === 'planning-limits' ? 'planning' : dimension],
    })
  }
  const reportIncompatible = new Set(reportMismatch)

  let validPairs = 0, same = 0, gained = 0, lost = 0
  for (const key of keys) {
    const baseRows = baseMap.get(key) ?? []
    const curRows = curMap.get(key) ?? []
    if (baseRows.length > 1 || curRows.length > 1) {
      const row = {
        key, status: 'duplicate', reason: 'duplicate-key',
        baseCount: baseRows.length, currentCount: curRows.length,
        base: baseRows[0]?.outcome ?? null, current: curRows[0]?.outcome ?? null,
      }
      rows.push(row)
      excluded.push({ key, reason: 'duplicate-key', baseCount: baseRows.length, currentCount: curRows.length })
      continue
    }
    const a = baseRows[0], b = curRows[0]
    if (!a || !b) {
      const row = {
        key, status: !a ? 'missing-base' : 'missing-current',
        reason: !a ? 'missing base partner' : 'missing current partner',
        base: a?.outcome ?? null, current: b?.outcome ?? null,
      }
      rows.push(row)
      if (!a) missing.base.push({ key, outcome: b?.outcome ?? null })
      else missing.current.push({ key, outcome: a?.outcome ?? null })
      continue
    }
    const metaA = metaOf(base, a), metaB = metaOf(current, b)
    const mismatches = [...reportMismatch]
    for (const dimension of mismatchDimensions(metaA, metaB))
      if (!mismatches.includes(dimension)) mismatches.push(dimension)
    if (mismatches.length) {
      const detail = {
        key, scope: 'row', dimensions: mismatches,
        base: metaA, current: metaB,
      }
      compatibilityMismatches.push(detail)
      const row = {
        key, status: 'incompatible', reason: 'incompatible-settings',
        mismatches, base: a.outcome ?? null, current: b.outcome ?? null,
      }
      rows.push(row)
      excluded.push({ key, reason: 'incompatible-settings', mismatches })
      continue
    }
    const decisive = outcome => outcome === 'win' || outcome === 'loss'
    if (!decisive(a.outcome) || !decisive(b.outcome)) {
      const reason = !decisive(a.outcome)
        ? `non-decisive base ${a.outcome ?? 'missing'}`
        : `non-decisive current ${b.outcome ?? 'missing'}`
      const row = {
        key, status: 'excluded', reason, base: a.outcome ?? null, current: b.outcome ?? null,
      }
      rows.push(row)
      excluded.push({ key, reason, base: a.outcome ?? null, current: b.outcome ?? null })
      continue
    }
    const baseWin = a.outcome === 'win', currentWin = b.outcome === 'win'
    validPairs++
    if (!baseWin && currentWin) gained++
    else if (baseWin && !currentWin) lost++
    else same++
    rows.push({
      key, status: 'paired', scenario: a.scenario ?? a.id ?? null, seed: a.seed ?? null,
      base: a.outcome, current: b.outcome,
      winDelta: (currentWin ? 1 : 0) - (baseWin ? 1 : 0),
      heartsDelta: round((b.hearts ?? 0) - (a.hearts ?? 0), 2),
      secondsDelta: round((b.playSeconds ?? 0) - (a.playSeconds ?? 0), 2),
      towersDelta: (b.towers ?? 0) - (a.towers ?? 0),
    })
  }
  const baseHash = base?.meta?.configHash ?? base?.configHash ?? null
  const currentHash = current?.meta?.configHash ?? current?.configHash ?? null
  const baseConfig = base?.meta?.config ?? null
  const currentConfig = current?.meta?.config ?? null
  const snapshotsPresent = baseConfig != null || currentConfig != null
  const snapshotsDiffer = snapshotsPresent &&
    JSON.stringify(baseConfig) !== JSON.stringify(currentConfig)
  const hashesPresent = baseHash != null || currentHash != null
  const configChanged = (hashesPresent && baseHash !== currentHash) || snapshotsDiffer
  const intendedDifference = current?.meta?.configDiff ?? current?.meta?.configDifference ??
    current?.meta?.configNote ?? current?.meta?.intendedConfigDifference ??
    base?.meta?.configDiff ?? base?.meta?.configDifference ?? null
  const differences = []
  if (snapshotsPresent) {
    const walk = (a, b, prefix = '') => {
      if (a && b && typeof a === 'object' && typeof b === 'object' &&
          !Array.isArray(a) && !Array.isArray(b)) {
        for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
          walk(a[key], b[key], prefix ? prefix + '.' + key : key)
        return
      }
      if (JSON.stringify(a) !== JSON.stringify(b))
        differences.push({ path: prefix, base: a ?? null, current: b ?? null })
    }
    walk(baseConfig, currentConfig)
  }
  const config = {
    baseHash, currentHash, changed: configChanged,
    baseConfig, currentConfig, differences,
    intendedDifference,
    note: intendedDifference ??
      (configChanged ? (differences.length ? differences.map(d => d.path).join(', ') + ' changed' : 'config hash changed') : null),
  }
  const compatible = compatibilityMismatches.length === 0
  return {
    validPairs,
    winRateDelta: validPairs ? (gained - lost) / validPairs : null,
    paired: {
      valid: validPairs, both: validPairs, same, gained, lost,
      excluded: excluded.length, duplicates: duplicateBase.length + duplicateCurrent.length,
      missing: missing.base.length + missing.current.length,
    },
    gained,
    lost,
    same,
    excludedCount: excluded.length,
    excluded,
    missing,
    missingPartners: missing,
    missingFromBase: missing.base,
    missingFromCurrent: missing.current,
    duplicates: { base: duplicateBase, current: duplicateCurrent },
    compatible,
    compatibility: {
      compatible,
      mismatches: compatibilityMismatches,
      dimensions: [...new Set(compatibilityMismatches.flatMap(entry => entry.dimensions ?? [entry.dimension]))],
    },
    config,
    configDiff: config,
    configChanged,
    configDifference: config,
    rows,
  }
}

// Legacy alias used by smoke checks.
export function runGreatwoodSuiteLegacy(options = {}) {
  return runGreatwoodSuite({ ...options, scenarios: GREATWOOD_SCENARIOS })
}

// ---------- CLI ----------

function parseSeedList(value) {
  if (value == null) return null
  const text = String(value).trim()
  if (!text) return null
  const out = []
  for (const part of text.split(',')) {
    const token = part.trim()
    if (!token) continue
    const range = token.match(/^(\d+)-(\d+)$/)
    if (range) {
      const a = Number(range[1]), b = Number(range[2])
      const step = a <= b ? 1 : -1
      for (let n = a; step > 0 ? n <= b : n >= b; n += step) out.push(n)
    } else {
      const n = Number(token)
      if (!Number.isInteger(n)) throw new Error('Invalid seed: ' + token)
      out.push(n)
    }
  }
  return out
}

function parseRosterSpec(spec) {
  if (!spec) return null
  if (typeof spec !== 'string') return spec
  if (spec === 'solo-builder-ranger') return [{ seat: 1, role: -1, human: true }, { seat: 2, role: 'ranger', human: false }]
  if (spec === 'core-builder') return [{ seat: 1, role: -1, human: true }, { seat: 2, role: null, human: false }, { seat: 3, role: null, human: false }]
  if (spec === 'core-hero') return [{ seat: 1, role: 0, human: true }, { seat: 2, role: null, human: false }, { seat: 3, role: null, human: false }]
  if (spec === 'core-ranger') return [{ seat: 1, role: 'ranger', human: true }, { seat: 2, role: null, human: false }, { seat: 3, role: null, human: false }]
  if (spec === 'four-human') return [
    { seat: 1, role: -1, human: true }, { seat: 2, role: -1, human: true },
    { seat: 3, role: 0, human: true }, { seat: 4, role: 'ranger', human: true },
  ]
  return spec.split(',').map((token, index) => {
    const trimmed = token.trim()
    if (!trimmed) return null
    let human = null, role = trimmed
    if (trimmed.includes(':')) {
      const [kind, rest] = trimmed.split(':')
      if (['human', 'companion', 'bot'].includes(kind)) {
        human = kind === 'human'
        role = rest
      }
    }
    const type = roleFromRosterEntry(role)
    return {
      seat: index + 1, role: type,
      human: human == null ? index === 0 : human,
    }
  }).filter(Boolean)
}

function parseArgs(argv) {
  const args = {
    mode: 'live', fixture: 'fresh', seeds: null, seed: null,
    roster: null, policy: null, strategy: null, difficulty: 'normal',
    maxTicks: null, planningTicks: null, json: null, perRunDir: null,
    compare: null, baseline: null, replay: null, suite: null,
    humanCadence: null, configNote: null, quiet: false, help: false,
    rushedStart: false, scouting: true, hostStall: false, rejectStart: false,
    listOnly: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--mode') args.mode = next()
    else if (arg === '--live') args.mode = 'live'
    else if (arg === '--fixed') args.mode = 'fixed'
    else if (arg === '--fixture') args.fixture = next()
    else if (arg === '--camp') args.fixture = 'camp'
    else if (arg === '--fresh') args.fixture = 'fresh'
    else if (arg === '--seed') args.seed = Number(next())
    else if (arg === '--seeds') {
      const raw = next()
      // Preserve the historical `--seeds N` count syntax while accepting
      // explicit lists and ranges like `--seeds 1,2,3` and `--seeds 101-164`.
      if (/^\d+$/.test(raw)) args.seeds = { count: Number(raw) }
      else args.seeds = parseSeedList(raw)
    }
    else if (arg === '--roster') args.roster = parseRosterSpec(next())
    else if (arg === '--policy' || arg === '--strategy') {
      const value = next()
      if (['home', 'split', 'mixed', 'unattended'].includes(value)) args.strategy = value
      else if (value === 'balanced') args.policy = { towerWeights: [1, 1, 1], diversity: 0.3 }
      else args.policy = JSON.parse(value)
    }
    else if (arg === '--difficulty') args.difficulty = next()
    else if (arg === '--max-ticks' || arg === '--tick-limit') args.maxTicks = Number(next())
    else if (arg === '--planning-ticks' || arg === '--planning-budget') args.planningTicks = Number(next())
    else if (arg === '--human-cadence') args.humanCadence = Number(next())
    else if (arg === '--config-note') args.configNote = next()
    else if (arg === '--json' || arg === '--out') args.json = next()
    else if (arg === '--update-baseline') {
      const maybe = argv[i + 1]
      if (maybe && !maybe.startsWith('--')) args.json = next()
      else args.json = 'greatwood-baseline.json'
    }
    else if (arg === '--per-run-dir') args.perRunDir = next()
    else if (arg === '--compare') args.compare = next()
    else if (arg === '--baseline') args.baseline = next()
    else if (arg === '--replay') args.replay = next()
    else if (arg === '--suite') args.suite = next()
    else if (arg === '--rushed') args.rushedStart = true
    else if (arg === '--no-scout') args.scouting = false
    else if (arg === '--host-stall') args.hostStall = true
    else if (arg === '--reject-start') args.rejectStart = true
    else if (arg === '--quiet') args.quiet = true
    else if (arg === '--list') args.listOnly = true
    else throw new Error('Unknown option: ' + arg)
  }
  return args
}

function helpText() {
  return `Greatwood AI and balance runner

Usage: node balance/greatwood.mjs [options]

Modes:
  --mode live|fixed         Live server order (default) or fixed diagnostic seats
  --fixture fresh|camp      freshGreatwood fixture (default) or legal Day 37 Camp departure
  --live, --fixed, --camp, --fresh   Short aliases

Experiment:
  --seed <N>                Run one seed (single-seed replay with --replay N)
  --seeds <N>               First N deterministic seeds (1..N) (historical syntax)
  --seeds <a,b,c|a-b>       Explicit seed list or inclusive range
  --roster <spec>           Role roster, e.g. builder,ranger,hero or
                            human:builder,companion:ranger,companion:hero
                            Named: solo-builder-ranger, core-builder, core-hero,
                            core-ranger, four-human
  --policy <home|split|mixed|unattended|balanced>  Strategy override
  --difficulty <easy|normal|hard>
  --max-ticks <N>           Total loop tick limit (play + planning)
  --planning-ticks <N>      Host planning time budget per wave
  --human-cadence <N>       Scripted human action cadence in ticks
  --config-note <text>      Intended config difference recorded in the report manifest
  --rushed                  Deliberate rushed first start
  --no-scout                Disable planning scouting
  --host-stall              Simulate a stalled host controller (diagnostic)
  --reject-start            Simulate rejected host start (diagnostic)

Output and comparison:
  --json <path>             Write the full per-run report JSON
  --update-baseline [path]  Write a separate Greatwood report baseline
  --per-run-dir <dir>       Also write one JSON file per run
  --compare <report.json>   Compare paired seeds/scenarios against a report
  --baseline <report.json>  Alias for --compare
  --replay <seed>           Single-seed replay (detailed output; implies --seed)
  --list                    Print named scenarios/rosters and exit
  --quiet                   Hide the aggregate table
  --help

Defaults: live mode, fresh fixture, seeds 1-4, normal difficulty.
The dedicated Greatwood report is kept apart from the Journey baseline suites.
`
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) { console.log(helpText()); return }
  if (args.listOnly) {
    console.log(JSON.stringify({
      scenarios: GREATWOOD_SCENARIOS.map(s => ({ id: s.id, roles: s.roles })),
      strategies: GREATWOOD_STRATEGIES,
      rosters: ['solo-builder-ranger', 'core-builder', 'core-hero', 'core-ranger', 'four-human'],
    }, null, 2))
    return
  }
  const comparePath = args.compare ?? args.baseline
  const replaySeed = args.replay != null ? Number(args.replay) : null
  const hasRunArgs = replaySeed != null || args.seed != null || args.seeds != null ||
    args.suite != null || args.roster != null || args.policy != null || args.strategy != null
  if (comparePath && args.json && existsSync(args.json) && !hasRunArgs) {
    const base = JSON.parse(readFileSync(comparePath, 'utf8'))
    const current = JSON.parse(readFileSync(args.json, 'utf8'))
    console.log(JSON.stringify(compareGreatwoodReports(base, current), null, 2))
    return
  }
  const seeds = replaySeed != null ? [replaySeed]
    : args.seed != null ? [args.seed]
    : args.seeds?.count ? Array.from({ length: args.seeds.count }, (_, i) => i + 1)
    : args.seeds ?? [1, 2, 3, 4]
  const roster = args.roster ?? (args.mode === 'fixed' && !args.strategy ? null : null)
  let scenarios = null
  if (args.suite === 'legacy') scenarios = GREATWOOD_SCENARIOS.map(scenario => ({ ...scenario, mode: 'fixed' }))
  else if (args.suite === 'strategies') scenarios = GREATWOOD_STRATEGIES.map(s => ({
    id: `greatwood-${s}`, strategy: s,
    roster: roster ?? parseRosterSpec('core-builder'),
    policy: { towerWeights: [1, 1, 1], diversity: 0.3 },
  }))
  else if (args.suite === 'smoke') scenarios = [
    ...GREATWOOD_SCENARIOS.map(s => ({ ...s, mode: 'fixed' })),
    ...GREATWOOD_STRATEGIES.map(s => ({
      id: `live-${s}`, strategy: s, roster: parseRosterSpec('core-builder'),
      policy: { towerWeights: [1, 1, 1], diversity: 0.3 },
    })),
  ]
  const report = runGreatwoodSuite({
    seeds, scenarios, roster, strategy: args.strategy, policy: args.policy,
    mode: args.mode, fixture: args.fixture, difficulty: args.difficulty,
    maxTicks: args.maxTicks ?? undefined, planningTicks: args.planningTicks ?? undefined,
    humanCadence: args.humanCadence ?? undefined,
    rushedStart: args.rushedStart, scouting: args.scouting,
    hostStall: args.hostStall, rejectStart: args.rejectStart,
    configNote: args.configNote,
  })
  const doc = {
    suite: 'greatwood', generated: 'deterministic',
    meta: report.meta, summary: report.summary, runs: report.runs,
  }
  if (args.json) writeFileSync(args.json, JSON.stringify(doc, null, 2))
  if (args.perRunDir) {
    mkdirSync(args.perRunDir, { recursive: true })
    for (const run of report.runs) {
      const name = `${run.scenario}-seed${run.seed}-${run.mode}-${run.fixture}-${run.difficulty}.json`
      const target = args.perRunDir.replace(/\/$/, '') + '/' + name
      writeFileSync(target, JSON.stringify(run, null, 2))
    }
  }
  if (comparePath && existsSync(comparePath)) {
    const base = JSON.parse(readFileSync(comparePath, 'utf8'))
    console.log(JSON.stringify(compareGreatwoodReports(base, doc), null, 2))
  }
  if (replaySeed != null) {
    const run = report.runs[0]
    console.log(JSON.stringify(run, null, 2))
    return
  }
  if (!args.quiet) {
    for (const [id, row] of Object.entries(report.summary)) {
      console.log(
        id.padEnd(36),
        `${row.wins}/${row.runs} wins`,
        `losses ${row.losses}`,
        `timeouts ${row.timeouts}`,
        `invalid ${row.invalid}`,
        `waves ${row.meanWavesCleared.toFixed(1)}`,
        `hearts ${row.meanHearts.toFixed(1)}`,
        `first contact ${row.meanFirstContact == null ? '-' : row.meanFirstContact.toFixed(0) + 't'}`,
        `ring losses ${row.ringLosses.toFixed(1)}`,
        `towers ${row.meanTowers.toFixed(1)}`,
        `plan ${row.meanPlanningSeconds == null ? '-' : row.meanPlanningSeconds.toFixed(1) + 's'}`,
      )
    }
  }
}

if (import.meta.main) {
  main().catch(error => { console.error(error.stack || error.message); process.exit(1) })
}
