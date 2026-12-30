// Sprengplatz lifecycle, movement, weapons and impact dispatch. The map is
// deliberately isolated from campaign progression, waves, flags, bots and
// supply. Resolve rigid damage after all projectiles have moved.
import { W, H, cell, worldCell } from './world.js'
import { emptyExploration } from './explore.js'
import { topAt, moveBody, campOpen, raycast } from './voxel-world.js'
import { eyeOf, heightOf, rifleRadius, rangerHeight, deathMemory } from './camp-map.js'
import {
  WEAPONS, LAUNCHER_ID,
  ensureRangerWeapon, startReload, advanceRifle, takeWeaponShot, traceRifle, syncAmmo,
} from './rifle.js'
import {
  ensureRangerKit, resetRangerKit, clearPlayerRangerSkills, cancelRangerHold, stepRifleSkills,
} from './rifle-skills.js'
import { SPRENGLPATZ_ID, SPRENGLPATZ_VERSION, worldPolicy, isSprengplatz } from './world-policy.js'
import { RANGE_SPAWN_POINTS } from './range-models.js'
import {
  beginRangeImpactTick, queueRangeImpact, flushRangeImpacts, validRangeImpact,
  ROCKET_SPEED, ROCKET_RADIUS_VOXELS, ROCKET_ENERGY, RANGE_GRENADE_REFILL_TICKS,
} from './range-impact.js'
import {
  createRangeStructure, attachRangeStructure, normalizeRangeStructure, resetRangeStructure,
  expireRangeStructureEvents, validateRangeStructureEdits,
} from './range-structure.js'
import {
  normalizeRangeGround, resetRangeGround, validateRangeGroundEdits,
} from './range-ground.js'
import { applyRangeWorldBatch, validateRangeTerrainExits, RANGE_MOVEMENT_PROFILE } from './range-terrain.js'
import { queueShovelSwing, applySoilSwings } from './shovel.js'
import { normalizeMovementDebt, resolveMovementProfile, rifleBlastStride } from './movement.js'

const finite = value => typeof value === 'number' && Number.isFinite(value)
const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const ROCKET_MUZZLE = 0.25

export function isRange(g) {
  return isSprengplatz(g)
}

function newRangeStore() {
  return {
    version: SPRENGLPATZ_VERSION,
    generation: 1,
    time: 0,
    bots: [],
    deaths: [],
    shots: [],
    intel: [],
    grenades: [],
    grenadeBursts: [],
    rockets: [],
    rocketBursts: [],
    fillers: [],
    nextRifleId: 1,
    nextFillerId: 1,
    saved: {},
    buyOrders: [],
    pendingImpacts: [],
    pendingSwings: [],
    soilEvents: [],
    impacts: [],
    lastBatch: null,
    impactTick: 0,
    impactGeneration: 1,
    winner: null,
  }
}

export function freshRangeState(seed, difficulty = 'normal') {
  const g = {
    mode: 'endless',
    area: 'range',
    depth: 1,
    frontier: 1,
    world: SPRENGLPATZ_ID,
    routeVersion: 1,
    width: W,
    difficulty,
    seed: seed >>> 0,
    party: [],
    heroProgress: {},
    playerStats: {},
    exploration: emptyExploration(),
    allies: [],
    serial: 0,
    towerSerial: 0,
    reviveAt: 0,
    cleared: false,
    phase: 'play',
    paused: false,
    countdown: 0,
    gold: 0,
    hp: 1,
    tick: 0,
    wave: 0,
    epoch: 0,
    waveStart: 0,
    spawned: 0,
    towers: [],
    units: [],
    diagonalRoutes: true,
    next: Array(W * H).fill(-1),
    shots: [],
    pings: [],
    notices: [],
    noticeSerial: 0,
    groundItems: [],
    itemSerial: 0,
    blueprintJobs: [],
    blueprintSerial: 0,
    blueprintBatchSerial: 0,
    blueprintRequests: [],
    towerMove: null,
    combatMoveUsed: false,
    range: newRangeStore(),
  }
  attachRangeStructure(g, createRangeStructure({ generation: g.range.generation }))
  normalizeRangeGround(g)
  if (worldPolicy(g).movementProfiles) g.movementProfile = RANGE_MOVEMENT_PROFILE
  prepareRangeExits(g)
  return g
}

function spawnCandidate(index) {
  if (index < RANGE_SPAWN_POINTS.length) return RANGE_SPAWN_POINTS[index]
  const extra = index - RANGE_SPAWN_POINTS.length
  const angle = extra * 2.399963229728653
  const a = clamp(3.5 + Math.cos(angle) * Math.min(2.2, 0.8 + extra * 0.1), 1.2, 5.2)
  const b = clamp(10 + Math.sin(angle) * Math.min(3.6, 1.1 + extra * 0.18), 6.5, 13.5)
  return [a, b]
}

function rangeSpawnSpot(g, actor, preferred = null) {
  const others = g.party.filter(p => p !== actor && p && p.hp > 0)
  const free = (a, b) => {
    if (!finite(a) || !finite(b)) return false
    if (a < 1.2 || a > 5.4 || b < 6.4 || b > 13.6) return false
    if (!Number.isFinite(topAt(g, a, b, rifleRadius))) return false
    if (!campOpen(g, a, b, rifleRadius, rangerHeight)) return false
    for (const u of others) {
      if (!finite(u.a) || !finite(u.b)) continue
      if (Math.hypot(u.a - a, u.b - b) < 0.46) return false
    }
    return true
  }
  const start = Number.isInteger(preferred) ? preferred
    : Number.isInteger(actor?.player) ? Math.max(0, actor.player - 1)
      : Number.isInteger(actor?.slot) ? Math.max(0, actor.slot) : 0
  for (let n = 0; n < 32; n++) {
    const [a, b] = spawnCandidate(start + n)
    if (free(a, b)) return [a, b]
  }
  return spawnCandidate(start)
}

export function resetRangeKit(h) {
  if (!h) return
  resetRangerKit(h, { launcher: true })
  h.meleeItem = 'shovel'
  ensureRangerWeapon(h, { launcher: true })
  h.ammoByGun[LAUNCHER_ID] = WEAPONS[LAUNCHER_ID].magazine
  h.primary = LAUNCHER_ID
  h.weapon = LAUNCHER_ID
  h.lastWeapon = LAUNCHER_ID
  h.grenades.flash = 0
  h.grenades.explosive = 1
  delete h.grenadeRefillAt
  h.ammo = WEAPONS[LAUNCHER_ID].magazine
  syncAmmo(h)
}

function ensureRangeActorFields(g, f, { kit = false } = {}) {
  if (!f || typeof f !== 'object') return f
  if (f.type !== 'ranger') f.type = 'ranger'
  f.team = 0
  if (!IntegerSlot(f.slot)) f.slot = Number.isInteger(f.player) ? Math.max(0, f.player - 1) : 0
  if (!finite(f.a) || !finite(f.b)) {
    const [a, b] = rangeSpawnSpot(g, f)
    f.a = a; f.b = b
  }
  if (!Number.isFinite(f.z)) {
    const floor = topAt(g, f.a, f.b, rifleRadius)
    f.z = Number.isFinite(floor) ? floor : 0
  }
  if (!Number.isFinite(f.vz)) f.vz = 0
  if (typeof f.grounded !== 'boolean') f.grounded = true
  if (!Number.isFinite(f.yaw)) f.yaw = Math.PI / 2
  if (!Number.isFinite(f.pitch)) f.pitch = 0
  if (!Number.isFinite(f.hp)) f.hp = 100
  if (!Number.isInteger(f.respawn) || f.respawn < 0) f.respawn = 0
  if (typeof f.active !== 'boolean') f.active = true
  if (!Number.isFinite(f.cooldown)) f.cooldown = 0
  if (!Number.isFinite(f.hurt)) f.hurt = null
  if (!Number.isFinite(f.blindTicks)) f.blindTicks = 0
  if (!Number.isFinite(f.blind)) f.blind = f.blindTicks
  if (typeof f.crouch !== 'boolean') f.crouch = false
  if (typeof f.slow !== 'boolean') f.slow = false
  if (typeof f.moving !== 'boolean') f.moving = false
  if (typeof f.trigger !== 'boolean') f.trigger = false
  if (typeof f.fireQueued !== 'boolean') f.fireQueued = false
  if (typeof f.semiHeld !== 'boolean') f.semiHeld = false
  if (f.input === undefined) f.input = null
  if (!Number.isInteger(f.i)) f.i = cell(f.a, f.b, g.width) ?? 0
  if (!Number.isInteger(f.to)) f.to = f.i
  ensureRangerKit(f, { launcher: true })
  ensureRangerWeapon(f, { launcher: true })
  if (!f.ammoByGun || f.primary !== LAUNCHER_ID) {
    resetRangerKit(f, { launcher: true })
    ensureRangerWeapon(f, { launcher: true })
    f.primary = LAUNCHER_ID
  }
  if (!Number.isInteger(f.ammoByGun[LAUNCHER_ID])) f.ammoByGun[LAUNCHER_ID] = WEAPONS[LAUNCHER_ID].magazine
  if (!f.grenades || typeof f.grenades !== 'object') f.grenades = { flash: 0, explosive: 1 }
  if (kit) resetRangeKit(f)
  if (f.meleeItem !== 'shovel') {
    f.meleeItem = 'shovel'
    if (f.weapon === 'knife') f.weapon = 'shovel'
    if (f.lastWeapon === 'knife') f.lastWeapon = 'shovel'
    ensureRangerWeapon(f, { launcher: true })
  }
  if (f.weapon === LAUNCHER_ID && f.primary !== LAUNCHER_ID) f.primary = LAUNCHER_ID
  syncAmmo(f)
  return f
}

const IntegerSlot = value => Number.isInteger(value) && value >= 0

function placeRangeActor(g, f, { preferred = null, reset = false } = {}) {
  const [a, b] = rangeSpawnSpot(g, f, preferred)
  const i = cell(a, b, g.width)
  delete f.moveDebt
  delete f.blastVelocity
  Object.assign(f, {
    type: 'ranger', team: 0, active: true, a, b, i, to: i,
    z: topAt(g, a, b, rifleRadius), vz: 0, grounded: true,
    hp: 100, respawn: 0, hurt: null, plan: null,
    yaw: Math.PI / 2, pitch: 0, cooldown: 0, input: null,
    crouch: false, slow: false, moving: false,
    markTicks: 0, markTeam: null, blindTicks: 0, blind: 0,
    trigger: false, triggerSource: null, fireQueued: false, semiHeld: false, pressId: 0,
  })
  if (!Number.isFinite(f.z)) f.z = 0
  if (reset) resetRangeKit(f)
  else ensureRangeActorFields(g, f)
  return f
}

export function deployRange(g, player, type) {
  if (!Number.isInteger(player) || player <= 0) return 'Missing player'
  if (type !== 'ranger') return 'Choose Rifleman'
  if (g.party.some(p => p.player === player)) return 'Redeploy first'
  const f = { player, level: 1, xp: 0, points: 1, learned: {} }
  const slot = g.party.length
  f.slot = slot
  placeRangeActor(g, f, { preferred: slot, reset: true })
  g.party.push(f)
  return undefined
}

export function redeployRange(g, player) {
  const f = g.party.find(p => p.player === player && p.type === 'ranger')
  if (!f) return 'Deploy first'
  cancelRangerHold(f)
  clearPlayerRangerSkills(g, player)
  placeRangeActor(g, f, { preferred: f.slot ?? 0, reset: true })
  return undefined
}

export function retreatRange(g, player) {
  const f = g.party.find(p => p.player === player && p.type === 'ranger')
  if (!f) return false
  cancelRangerHold(f)
  clearPlayerRangerSkills(g, player)
  placeRangeActor(g, f, { preferred: f.slot ?? 0, reset: true })
  return true
}

export function resetRange(g) {
  const r = g.range
  r.generation = (Number.isInteger(r.generation) ? r.generation : 1) + 1
  r.time = 0
  r.impactGeneration = r.generation
  r.impactTick = 0
  g.tick = 0
  g.epoch = (Number.isInteger(g.epoch) ? g.epoch : 0) + 1
  r.shots = []
  r.deaths = []
  r.intel = []
  r.grenades = []
  r.grenadeBursts = []
  r.rockets = []
  r.rocketBursts = []
  r.fillers = []
  r.saved = {}
  r.buyOrders = []
  r.pendingImpacts = []
  r.pendingSwings = []
  r.soilEvents = []
  r.impacts = []
  r.lastBatch = null
  r.nextRifleId = 1
  r.nextFillerId = 1
  r.structureEvents = []
  delete r.edits
  delete r.terrain
  resetRangeStructure(g)
  resetRangeGround(g)
  if (worldPolicy(g).movementProfiles) g.movementProfile = RANGE_MOVEMENT_PROFILE
  else delete g.movementProfile
  g.paused = false
  g.phase = 'play'
  g.countdown = 0
  g.wave = 0
  g.spawned = 0
  g.shots = []
  g.pings = []
  g.notices = []
  g.blueprintJobs = []
  g.blueprintRequests = []
  g.towerMove = null
  g.combatMoveUsed = false
  const players = [...g.party].filter(p => p.type === 'ranger').sort((a, b) => (a.player ?? 0) - (b.player ?? 0))
  g.party = players
  players.forEach((f, index) => {
    clearPlayerRangerSkills(g, f.player)
    placeRangeActor(g, f, { preferred: index, reset: true })
  })
  prepareRangeExits(g)
  return undefined
}

function validRangeRecordList(list, { max = 256 } = {}) {
  return Array.isArray(list) && list.length <= max && list.every(item =>
    item !== null && typeof item === 'object' && !Array.isArray(item) && finiteDeep(item))
}

function finiteDeep(value, depth = 0) {
  if (depth > 8) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (Array.isArray(value)) return value.length <= 4096 && value.every(item => finiteDeep(item, depth + 1))
  if (typeof value === 'object') {
    const entries = Object.entries(value)
    return entries.length <= 128 && entries.every(([, item]) => finiteDeep(item, depth + 1))
  }
  return false
}

function validOrdnance(r) {
  const ids = new Set()
  for (const shot of [...(r.rockets ?? []), ...(r.grenades ?? [])]) {
    if (!Number.isSafeInteger(shot.id) || shot.id < 1 || shot.id >= r.nextRifleId || ids.has(shot.id) ||
        shot.role !== 'ranger' || !Number.isSafeInteger(shot.player) || shot.player < 1 ||
        shot.owner !== shot.player || ![shot.a, shot.b, shot.z].every(finite)) return false
    ids.add(shot.id)
  }
  for (const rocket of r.rockets ?? []) {
    const d = rocket.direction
    if (rocket.weapon !== LAUNCHER_ID || rocket.shooterId !== rocket.player ||
        rocket.generation !== r.generation || rocket.maxRange !== WEAPONS.rocket.range ||
        !finite(rocket.traveled) || rocket.traveled < 0 || rocket.traveled >= rocket.maxRange ||
        !d || ![d.a, d.b, d.z].every(finite) || Math.abs(Math.hypot(d.a, d.b, d.z) - 1) > 1e-6) return false
  }
  for (const grenade of r.grenades ?? []) {
    if (grenade.weapon !== 'explosive' || grenade.kind !== grenade.weapon ||
        ![grenade.va, grenade.vb, grenade.vz].every(finite) ||
        !Number.isInteger(grenade.fuse) || grenade.fuse <= 0) return false
  }
  return true
}

export function validRangeState(state) {
  if (!state || typeof state !== 'object') return false
  const r = state.range
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false
  if (r.version !== SPRENGLPATZ_VERSION) return false
  if (!Number.isInteger(r.generation) || r.generation < 1) return false
  if (!Number.isInteger(r.time) || r.time < 0) return false
  if (!Number.isInteger(r.nextRifleId) || r.nextRifleId < 1) return false
  if (!Number.isInteger(r.nextFillerId) || r.nextFillerId < 1) return false
  if (r.winner !== null && r.winner !== undefined) return false
  for (const key of ['shots', 'deaths', 'intel', 'grenades', 'grenadeBursts', 'rockets', 'rocketBursts', 'fillers', 'structureEvents'])
    if (!validRangeRecordList(r[key] ?? [])) return false
  if (!validOrdnance(r)) return false
  if ((r.structureEvents?.length ?? 0) > 64) return false
  if (r.edits !== undefined && !validateRangeStructureEdits(r.edits, { generation: r.generation })) return false
  if (r.terrain !== undefined &&
      !validateRangeGroundEdits(r.terrain, { generation: r.generation })) return false
  for (const f of state.party ?? []) {
    if (f && f.moveDebt !== undefined &&
        !Number.isInteger(f.moveDebt)) return false
    if (f && f.moveDebt !== undefined &&
        normalizeMovementDebt(f.moveDebt, RANGE_MOVEMENT_PROFILE) !== f.moveDebt) return false
  }
  if (r.impacts !== undefined && (!Array.isArray(r.impacts) ||
      r.impacts.length > 64 || !r.impacts.every(validRangeImpact))) return false
  if (r.lastBatch !== undefined && r.lastBatch !== null) {
    const batch = r.lastBatch
    if (!batch || typeof batch !== 'object' || Array.isArray(batch)) return false
    if (!Number.isInteger(batch.tick) || batch.tick < 0) return false
    if (!Number.isInteger(batch.generation) || batch.generation < 1) return false
    if (!Array.isArray(batch.impacts) || batch.impacts.length > 64 ||
        !batch.impacts.every(validRangeImpact)) return false
  }
  if (r.saved !== undefined && (r.saved === null || typeof r.saved !== 'object' || Array.isArray(r.saved))) return false
  if (r.buyOrders !== undefined && !Array.isArray(r.buyOrders)) return false
  // The rigid and soil codecs bound their own records. Dense durability or
  // sparse depth pairs can legitimately exceed the generic event array limit.
  const { edits, terrain, ...records } = r
  if (!finiteDeep(records)) return false
  return true
}

export function normalizeRangeState(g) {
  if (!g.range || typeof g.range !== 'object' || Array.isArray(g.range) ||
      g.range.version !== SPRENGLPATZ_VERSION) throw new Error('Unknown world')
  const r = g.range
  if (!Number.isInteger(r.generation) || r.generation < 1) r.generation = 1
  if (!Number.isInteger(r.time) || r.time < 0) r.time = 0
  for (const key of ['shots', 'deaths', 'intel', 'grenades', 'grenadeBursts', 'rockets', 'rocketBursts'])
    if (!Array.isArray(r[key])) r[key] = []
  r.fillers = []
  r.bots = []
  r.intel = []
  r.pendingImpacts = []
  r.pendingSwings = []
  if (!Array.isArray(r.soilEvents)) r.soilEvents = []
  if (!Array.isArray(r.impacts)) r.impacts = []
  if (r.lastBatch != null && (!r.lastBatch || !Array.isArray(r.lastBatch.impacts))) r.lastBatch = null
  if (!r.saved || typeof r.saved !== 'object' || Array.isArray(r.saved)) r.saved = {}
  r.buyOrders = []
  r.winner = null
  if (!Number.isInteger(r.nextRifleId) || r.nextRifleId < 1) {
    let next = 1
    for (const item of [...r.grenades, ...r.rockets]) {
      if (Number.isInteger(item?.id) && item.id >= next) next = item.id + 1
    }
    r.nextRifleId = next
  }
  if (!Number.isInteger(r.nextFillerId) || r.nextFillerId < 1) r.nextFillerId = 1
  if (!Number.isInteger(r.impactTick) || r.impactTick < 0) r.impactTick = 0
  if (!Number.isInteger(r.impactGeneration) || r.impactGeneration < 1) r.impactGeneration = r.generation
  r.grenades = r.grenades.filter(item => item && typeof item === 'object' && Number.isInteger(item.id) &&
    typeof item.kind === 'string' && finite(item.a) && finite(item.b) && finite(item.z))
  r.shots = r.shots.filter(item => item && typeof item === 'object')
  r.deaths = r.deaths.filter(item => item && typeof item === 'object')
  r.grenadeBursts = r.grenadeBursts.filter(item => item && typeof item === 'object')
  r.rockets = r.rockets.filter(item => item && typeof item === 'object' &&
    Number.isInteger(item.id) && finite(item.a) && finite(item.b) && finite(item.z) &&
    item.direction && finite(item.direction.a) && finite(item.direction.b) && finite(item.direction.z))
  r.rocketBursts = r.rocketBursts.filter(item => item && typeof item === 'object')
  r.impacts = r.impacts.filter(validRangeImpact)
  if (r.lastBatch && (!Array.isArray(r.lastBatch.impacts) ||
      !r.lastBatch.impacts.every(validRangeImpact))) r.lastBatch = null
  g.party = Array.isArray(g.party) ? g.party.filter(p => p?.type === 'ranger') : []
  for (const f of g.party) {
    ensureRangeActorFields(g, f)
    if (!(f.grenades.explosive > 0) && !finite(f.grenadeRefillAt))
      f.grenadeRefillAt = (g.range.time ?? 0) + RANGE_GRENADE_REFILL_TICKS
  }
  const profile = worldPolicy(g).movementProfiles ? RANGE_MOVEMENT_PROFILE : null
  if (profile) g.movementProfile = profile
  else delete g.movementProfile
  for (const f of g.party) {
    if (f?.moveDebt !== undefined)
      f.moveDebt = normalizeMovementDebt(f.moveDebt, profile ?? RANGE_MOVEMENT_PROFILE)
  }
  const soil = normalizeRangeGround(g)
  const structures = normalizeRangeStructure(g)
  // Mixed wall tiles may contain cuts, but never below a standing foot.
  for (const [id, depth] of soil.depths) {
    const grid = soil.relief.get(id)?.grid
    for (const part of structures.partsAt(id % W, Math.floor(id / W))) {
      const base = part.layers[0]
      if (!base) continue
      for (let i = 0; i < base.length; i++)
        if ((base[i] & 1) && grid?.[i] !== depth) throw Error('Unsupported range foundation')
    }
  }
  prepareRangeExits(g)
  return g
}

// Warm solid crossings during setup, outside the first live impact tick.
function prepareRangeExits(g) {
  if (!worldPolicy(g).excavation) return
  validateRangeTerrainExits(g)
}

function rangeMove(g, f, r) {
  if (!f.input || f.input.until < r.time) {
    if (f.triggerSource === 'input') {
      f.trigger = false
      f.triggerSource = null
      f.semiHeld = false
      f.fireQueued = false
    }
    return { da: 0, db: 0, reload: false, crouch: false, slow: false }
  }
  const { forward, right, reload, jump, crouch, slow } = f.input
  f.input.jump = false
  f.input.reload = false
  const stride = (crouch ? 0.58 : 1) * (slow ? 0.52 : 1)
  const speed = 0.15 * stride / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return {
    da: (s * forward + k * right) * speed,
    db: (s * right - k * forward) * speed,
    reload, jump, crouch, slow,
  }
}

function rangeTravel(g, f, { da, db, jump, crouch: orderCrouch }) {
  if (jump && f.grounded) f.vz = 0.23
  f.vz -= 0.023
  if (f.crouch && !orderCrouch && topAt(g, f.a, f.b, rifleRadius, f.z + rangerHeight) <= f.z)
    f.crouch = false
  if (orderCrouch) f.crouch = true
  const profile = resolveMovementProfile(g, f)
  ;[da, db] = rifleBlastStride(f, da, db)
  const requested = Math.hypot(da, db)
  const stride = 0.15 * (f.crouch ? 0.58 : 1) * (f.slow ? 0.52 : 1)
  const budget = requested > 0 ? requested : stride
  const { ground, z } = moveBody(g, f, da, db, f.z + f.vz, rifleRadius, heightOf(f), profile,
    profile ? { budget } : undefined)
  const drop = profile ? profile.maxDown / 32 : 0.16
  f.grounded = z <= ground || (f.grounded && f.vz <= 0 && f.z - ground <= drop)
  f.z = f.grounded ? ground : z
  if (f.grounded) f.vz = 0
  f.i = f.to = worldCell(g, f.a, f.b) ?? f.i
}

function rocketHitInfo(query) {
  // Only authoritative structural parts carry an owner id. Immutable ground and
  // boundary furniture still detonate the rocket but never receive structure
  // edits, so their direct-hit metadata is omitted.
  if (!query?.ownerId || !query.localCell || !query.face) return null
  return { ownerId: query.ownerId, localCell: query.localCell, face: query.face }
}

function detonateRocket(g, r, rocket, origin, hit) {
  const radiusTiles = ROCKET_RADIUS_VOXELS / 32
  r.rocketBursts.push({
    id: rocket.id, player: rocket.player, a: origin.a, b: origin.b, z: origin.z, life: 32,
    radius: radiusTiles, team: rocket.team ?? 0, kind: 'rocket',
  })
  queueRangeImpact(g, {
    tick: g.tick,
    projectileId: rocket.id,
    shooterId: rocket.shooterId,
    role: rocket.role,
    weapon: rocket.weapon,
    origin: { a: origin.a, b: origin.b, z: origin.z },
    direction: { a: rocket.direction.a, b: rocket.direction.b, z: rocket.direction.z },
    radiusVoxels: ROCKET_RADIUS_VOXELS,
    energy: ROCKET_ENERGY,
    ...(hit ? { hit } : {}),
  })
}

function detonateRocketOnContact(g, r, rocket, from, to, fraction, query) {
  const origin = {
    a: from.a + (to.a - from.a) * fraction,
    b: from.b + (to.b - from.b) * fraction,
    z: from.z + (to.z - from.z) * fraction,
  }
  // The collision grid treats the outside as solid. Expire at that
  // boundary, but keep real hits earlier in the same segment.
  if (query.outOfBounds) return
  const hit = rocketHitInfo(query)
  detonateRocket(g, r, rocket, origin, hit)
}

function launchRocket(g, f, aim) {
  const r = g.range
  const yaw = aim.yaw ?? f.yaw ?? 0
  const pitch = aim.pitch ?? f.pitch ?? 0
  const cos = Math.cos(pitch)
  const direction = {
    a: Math.sin(yaw) * cos,
    b: -Math.cos(yaw) * cos,
    z: Math.sin(pitch),
  }
  const projectileId = r.nextRifleId++
  const eye = {
    a: f.a, b: f.b,
    z: (Number.isFinite(f.z) ? f.z : 0) + eyeOf(f),
  }
  const rocket = {
    id: projectileId,
    generation: r.generation,
    shooterId: f.player ?? 0,
    owner: f.player ?? 0,
    player: f.player ?? 0,
    role: 'ranger',
    weapon: 'rocket',
    team: f.team ?? 0,
    a: eye.a, b: eye.b, z: eye.z,
    direction,
    traveled: 0,
    maxRange: Number.isFinite(aim.range) ? aim.range : WEAPONS[LAUNCHER_ID].range,
    launchTick: g.tick,
  }
  const muzzle = {
    a: eye.a + direction.a * ROCKET_MUZZLE,
    b: eye.b + direction.b * ROCKET_MUZZLE,
    z: eye.z + direction.z * ROCKET_MUZZLE,
  }
  const query = {}
  const fraction = Math.min(1, raycast(g, eye, muzzle, query))
  if (fraction < 1) {
    detonateRocketOnContact(g, r, rocket, eye, muzzle, fraction, query)
    return
  }
  rocket.a = muzzle.a
  rocket.b = muzzle.b
  rocket.z = muzzle.z
  r.rockets.push(rocket)
}

function advanceRocket(g, r, rocket) {
  const dir = rocket.direction
  const remaining = rocket.maxRange - (rocket.traveled ?? 0)
  if (!(remaining > 0) || !(ROCKET_SPEED > 0)) return false
  const distance = Math.min(ROCKET_SPEED, remaining)
  const from = { a: rocket.a, b: rocket.b, z: rocket.z }
  const to = {
    a: from.a + dir.a * distance,
    b: from.b + dir.b * distance,
    z: from.z + dir.z * distance,
  }
  const query = {}
  const fraction = Math.min(1, raycast(g, from, to, query))
  if (fraction < 1) {
    detonateRocketOnContact(g, r, rocket, from, to, fraction, query)
    return false
  }
  if (worldCell(g, to.a, to.b) == null || to.z < -1 || to.z > 12) return false
  rocket.a = to.a
  rocket.b = to.b
  rocket.z = to.z
  rocket.traveled = (rocket.traveled ?? 0) + distance
  if (rocket.traveled >= rocket.maxRange) return false
  return true
}

function stepRocketRefill(g, f, r) {
  if (!f.grenades) f.grenades = { flash: 0, explosive: 0 }
  if ((f.grenades.explosive ?? 0) > 0) {
    delete f.grenadeRefillAt
    return
  }
  if (!finite(f.grenadeRefillAt)) f.grenadeRefillAt = r.time + RANGE_GRENADE_REFILL_TICKS
  else if (r.time >= f.grenadeRefillAt) {
    f.grenades.explosive = 1
    delete f.grenadeRefillAt
  }
}

export function stepRange(g) {
  const r = g.range
  if (!r || g.paused) return
  const policy = worldPolicy(g)
  r.time = (Number.isInteger(r.time) ? r.time : 0) + 1
  g.tick = (Number.isInteger(g.tick) ? g.tick : 0) + 1
  r.shots = (r.shots ?? []).filter(shot => r.time - shot.time < 3)
  r.deaths = (r.deaths ?? []).filter(death => r.time - death.time < deathMemory)
  for (const burst of r.rocketBursts ?? []) burst.life--
  r.rocketBursts = (r.rocketBursts ?? []).filter(burst => burst.life > 0)
  beginRangeImpactTick(g)
  expireRangeStructureEvents(g)
  for (const f of g.party) {
    if (f?.type !== 'ranger') continue
    ensureRangeActorFields(g, f)
    stepRocketRefill(g, f, r)
  }
  for (const f of g.party) {
    if (f?.type !== 'ranger' || f.hp <= 0 || f.respawn) continue
    const order = rangeMove(g, f, r)
    f.slow = !!order.slow
    const a0 = f.a, b0 = f.b
    rangeTravel(g, f, order)
    f.moving = Math.abs(f.a - a0) + Math.abs(f.b - b0) > 1e-4
    advanceRifle(f, { launcher: policy.launcher })
    if (order.reload) startReload(f, { launcher: policy.launcher })
    const wants = f.player ? !!(f.trigger || f.fireQueued) : false
    if (!wants) f.spray = 0
    if (!wants || f.cooldown || g.phase !== 'play') continue
    const aim = takeWeaponShot(f, r.time, { launcher: policy.launcher })
    if (!aim) continue
    if (aim.weapon === LAUNCHER_ID) {
      launchRocket(g, f, aim)
      continue
    }
    if (aim.weapon === 'shovel') {
      queueShovelSwing(g, f, f.shovelMode === 'fill' ? 'fill' : 'dig', g.tick)
      continue
    }
    for (const pellet of aim.shots) {
      traceRifle(g, [], f, pellet.yaw, pellet.pitch, r.shots, r.time, f.player, {
        range: aim.range, weapon: aim.weapon, melee: aim.melee,
      })
    }
  }
  if (r.rockets?.length) {
    const keep = []
    for (const rocket of r.rockets) if (advanceRocket(g, r, rocket)) keep.push(rocket)
    r.rockets = keep
  }
  stepRifleSkills(g)
  const batch = flushRangeImpacts(g)
  if (batch) applyRangeWorldBatch(g, batch)
  applySoilSwings(g, g.tick)
}

export { SPRENGLPATZ_ID, SPRENGLPATZ_VERSION, RANGE_MOVEMENT_PROFILE }
