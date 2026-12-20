import { rules, buffTotal, heroStats, enemy, waveScale, difficultyAttack, currentWave, waves, waveSize } from './config.js'
import {
  x, y, position, mapAt, treeAt, boardHeight, boardTiles, greatwoodKeepTile, greatwoodEntryTile,
  fieldCell, worldCell, sectorEnd, isGreatwood, GREATWOOD_WIDTH, GREATWOOD_HEIGHT,
  GREATWOOD_ENTRIES, GREATWOOD_RINGS, GREATWOOD_KEEP,
} from './world.js'
import { radius, capture, surface, rifleRadius } from './camp-map.js'
import { pushNotice } from './notices.js'
import { routeFor, walkRoute, closestGround, stepLength } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import { station, halt, clearOrders, clearBuffs, clearStatus } from './units.js'
import { slowFactor } from './combat.js'
import { isBuilderType } from './builders.js'
import { blankGreatwoodMask } from './greatwood-map.js'

export { isGreatwood }

export const greatwoodTuning = () => rules.wave.greatwood ?? {}
export const greatwoodWaves = g =>
  g?.greatwood?.waves ?? greatwoodTuning().waves ?? []

export function newGreatwoodState(g, { completed = false } = {}) {
  const tuning = greatwoodTuning()
  return {
    version: 1,
    completed: !!completed,
    secured: false,
    explored: blankGreatwoodMask(),
    sight: blankGreatwoodMask(),
    rings: GREATWOOD_RINGS.map(ring => ({
      id: ring.id, band: ring.band, name: ring.name, a: ring.a, b: ring.b,
      entry: ring.entry, progress: 0, powered: false, inside: [0, 0],
    })),
    waves: tuning.waves ? structuredClone(tuning.waves) : [],
    schedule: [],
    waveStarted: false,
    cleanupAt: 0,
    worldPlayTicks: 0,
    deaths: {},
    spawnPreference: {},
    rifle: { time: 0, shots: [], deaths: [], nextRifleId: 1, mines: [], grenades: [], grenadeBursts: [] },
    tuning: {
      respawn: tuning.respawn ?? rules.wave.respawn,
      slots: tuning.slots ?? 20,
      gold: tuning.gold ?? 380,
      deathDelay: tuning.deathDelay ?? 20,
      deathTimeDivisor: tuning.deathTimeDivisor ?? 5,
    },
  }
}

// Visibility lives in its own leaf module so explore.js can refresh it too.
import { greatwoodExplored, greatwoodVisible, updateGreatwoodVision } from './greatwood-vision.js'
export { greatwoodExplored, greatwoodVisible, updateGreatwoodVision }

// ---------- rings / capture ----------

export const greatwoodRingAt = (g, ringId) =>
  g?.greatwood?.rings?.find(ring => ring.id === ringId || ring.name === ringId)

export function ringFriendlyOwned(ring) {
  return ring?.progress === capture && (ring.inside?.[1] ?? 0) === 0
}

export function ringKnown(g, ring) {
  return greatwoodExplored(g, ring.b * GREATWOOD_WIDTH + ring.a)
}

export function captureGreatwood(g) {
  if (!isGreatwood(g) || !g.greatwood) return false
  const rings = g.greatwood.rings ?? []
  if (g.phase !== 'play') return false
  for (const ring of rings) {
    const inside = u => u.hp > 0 && Math.hypot(u.a - ring.a, u.b - ring.b) <= radius
    const teal = (g.party ?? []).filter(h =>
      h.type === 'ranger' && h.active !== false && !h.respawn && h.hp > 0 && inside(h)).length
    const red = (g.units ?? []).filter(u => u.task === 'bearer' && inside(u)).length
    ring.inside = [teal, red]
    const before = ring.progress
    ring.progress = Math.max(-capture, Math.min(capture, ring.progress + Math.sign(teal - red)))
    ring.powered = !red && ring.progress === capture
    if (ring.progress === capture && before < capture)
      pushNotice(g, { kind: 'flag', team: 0, flag: ring.name })
    else if (ring.progress === -capture && before > -capture)
      pushNotice(g, { kind: 'flag', team: 1, flag: ring.name })
  }
  // A bearer leaves as soon as its ring turns fully red.
  g.units = (g.units ?? []).filter(u => {
    if (u.task !== 'bearer') return true
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    return !ring || ring.progress !== -capture
  })
  return rings.length > 0 && rings.every(ring => ring.progress === -capture)
}

export function allRingsLost(g) {
  const rings = g?.greatwood?.rings ?? []
  return rings.length > 0 && rings.every(ring => ring.progress === -capture)
}

export function allRingsTeal(g) {
  const rings = g?.greatwood?.rings ?? []
  return rings.length > 0 && rings.every(ring => ring.progress === capture)
}

// ---------- waves / spawning ----------

function pathSteps(next, start, goal, width, maxSteps = 20000) {
  if (!Array.isArray(next) || next[start] < 0) return Infinity
  let at = start, steps = 0, prev = start
  for (let n = 0; n < maxSteps; n++) {
    if (at === goal) return steps
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) return Infinity
    steps += stepLength(at, to, width)
    prev = at
    at = to
  }
  return Infinity
}

function scheduleWave(g, wave) {
  const width = g.width
  const baseTick = g.tick
  const interval = Math.max(1, Math.round(wave.interval ?? 20))
  const growth = wave.growth ?? 0
  const entriesById = new Map(GREATWOOD_ENTRIES.map(entry => [entry.id, entry]))
  const schedule = []
  let maxBearerArrival = 0
  let order = 0
  const groups = Array.isArray(wave.groups) && wave.groups.length
    ? wave.groups
    : [{ band: 'north', pattern: wave.pattern ?? ['raider'], repeats: wave.repeats ?? 1 }]
  for (const group of groups) {
    const entryDef = entriesById.get(group.band ?? group.entry ?? 'north') ?? GREATWOOD_ENTRIES[0]
    const entry = { ...entryDef }
    const entryTile = greatwoodEntryTile(g, entry)
    const pattern = group.pattern ?? ['raider']
    const repeats = group.repeats ?? 1
    const delay = Math.max(0, Math.round(group.delay ?? 0))
    const count = pattern.length * repeats
    for (let n = 0; n < count; n++) {
      schedule.push({
        at: baseTick + delay + n * interval,
        type: pattern[n % pattern.length],
        entryId: entry.id,
        band: entry.band,
        role: 'column',
        cycle: Math.floor(n / pattern.length),
        growth,
        order: order++,
      })
    }
    const firstStats = rules.wave.enemies[pattern[0]] ?? rules.wave.enemies.raider ?? { speed: 0.075 }
    const columnSteps = pathSteps(g.next, entryTile, sectorEnd(g), width)
    const columnTicks = Number.isFinite(columnSteps)
      ? columnSteps / Math.max(0.02, firstStats.speed ?? 0.075) : 900
    const bearers = group.bearers ?? []
    for (const bearerDef of bearers) {
      const type = typeof bearerDef === 'string' ? 'guard' : (bearerDef.type ?? 'guard')
      const ringId = typeof bearerDef === 'string' ? bearerDef : (bearerDef.ring ?? entry.id)
      const ring = greatwoodRingAt(g, ringId) ?? greatwoodRingAt(g, entry.band)
      if (!ring) continue
      const ringTile = ring.b * width + ring.a
      const route = routeFor(g, g.towers, ringTile, true, { ignoreFog: true })
      const bearerSteps = pathSteps(route, entryTile, ringTile, width)
      const bearerSpeed = 0.085
      const bearerTicks = Number.isFinite(bearerSteps)
        ? bearerSteps / bearerSpeed
        : Math.hypot(ring.a - entry.a, ring.b - entry.b) / bearerSpeed
      const target = delay + Math.round(columnTicks * (bearerDef.lead ?? 0.55))
      const offset = Math.max(delay, Math.round(target - bearerTicks))
      const at = baseTick + offset
      schedule.push({
        at,
        type,
        entryId: entry.id,
        band: entry.band,
        role: 'bearer',
        ring: ring.id,
        cycle: 0,
        growth,
        arrivalAt: at + Math.ceil(bearerTicks),
        order: order++,
      })
      maxBearerArrival = Math.max(maxBearerArrival, at + Math.ceil(bearerTicks))
    }
  }
  schedule.sort((a, b) => a.at - b.at || a.order - b.order)
  return { schedule, maxBearerArrival }
}

// Read-only schedule preview for balance fixtures and entry summaries.
export function greatwoodWaveSchedule(g, wave = currentWave(g)) {
  return scheduleWave(g, wave)
}

export function prepareGreatwoodWave(g) {
  if (!isGreatwood(g)) return
  const wave = currentWave(g)
  const { schedule, maxBearerArrival } = scheduleWave(g, wave)
  g.greatwood.schedule = schedule
  g.greatwood.lastBearerArrival = maxBearerArrival
  g.greatwood.cleanupAt = 0
  g.greatwood.waveStarted = true
  g.spawned = 0
}

function spawnGreatwoodUnit(g, spawn) {
  const width = g.width
  const wave = currentWave(g)
  const stats = rules.wave.enemies[spawn.type] ?? rules.wave.enemies.raider
  const entry = GREATWOOD_ENTRIES.find(item => item.id === spawn.entryId) ?? GREATWOOD_ENTRIES[0]
  const i = greatwoodEntryTile(g, entry)
  const scaling = waveScale(g, wave)
  const hp = (stats.hp ?? 100) + (spawn.cycle ?? 0) * (spawn.growth ?? wave.growth ?? 0)
  const max = Math.max(1, Math.round(hp * scaling.healthScale))
  const attack = Math.max(1, Math.round((stats.attack ?? 1) * scaling.areaScale * difficultyAttack(g)))
  const step = g.next[i] >= 0 ? g.next[i] : i
  const unit = {
    id: ++g.serial,
    type: spawn.type,
    i,
    to: step,
    p: 0,
    hp: max,
    max,
    attack,
    spawnedAt: g.tick,
  }
  if (spawn.role === 'bearer') {
    const ring = greatwoodRingAt(g, spawn.ring ?? spawn.band)
    unit.task = 'bearer'
    unit.ring = ring?.id ?? spawn.ring
    unit.goal = ring?.name ?? spawn.ring
    Object.assign(unit, station(i, width), { team: 1, z: 0, yaw: Math.PI / 2 })
    unit.arrivalAt = spawn.arrivalAt ?? g.tick
    unit.strikeRing = ring?.id ?? spawn.ring
  }
  g.units.push(unit)
  g.spawned++
}

export function spawnScheduledGreatwood(g) {
  if (!isGreatwood(g) || g.phase !== 'play' || !g.greatwood) return
  const schedule = g.greatwood.schedule ?? []
  while (schedule.length && schedule[0].at <= g.tick) {
    const spawn = schedule.shift()
    spawnGreatwoodUnit(g, spawn)
  }
}

// Bearers walk the walkable ring approach without fog blocking their movement.
export function moveGreatwoodPatrols(g) {
  if (!isGreatwood(g) || g.phase !== 'play' || !g.greatwood) return
  for (const u of g.units) {
    if (u.task !== 'bearer') continue
    if (!(u.hp > 0)) continue
    if (u.stun > 0) { u.moving = false; continue }
    const ring = greatwoodRingAt(g, u.ring ?? u.goal)
    if (!ring) { u.leave = true; continue }
    if (ring.progress === -capture) { u.leave = true; continue }
    if (!Number.isFinite(u.a) || !Number.isFinite(u.b)) Object.assign(u, station(u.i, g.width), { a: x(u.i, g.width), b: y(u.i, g.width), hp: u.hp, max: u.max })
    const ringTile = ring.b * g.width + ring.a
    const paths = walkRoute(g, ringTile, g.towers, true)
    if (paths[u.i] < 0) {
      const [na, nb] = closestGround(paths, u, u.a, u.b, g)
      u.a = na; u.b = nb
      u.i = u.to = fieldCell(na, nb, g.width, GREATWOOD_HEIGHT)
    }
    if (Math.hypot(ring.a - u.a, ring.b - u.b) <= 0.12) {
      u.a = ring.a; u.b = ring.b
      u.i = u.to = ringTile
      u.moving = false
      u.facing = Math.PI
      u.arrived = g.tick
      continue
    }
    let target = paths[u.i]
    let point = null
    if (target >= 0 && target !== u.i) {
      if (target === ringTile) point = [ring.a, ring.b]
      else point = [x(target, g.width), y(target, g.width)]
    } else {
      point = [ring.a, ring.b]
    }
    const dx = point[0] - u.a, dy = point[1] - u.b
    const d = Math.hypot(dx, dy)
    if (!(d > 1e-6)) continue
    const speed = 0.085 * slowFactor(u)
    const distance = Math.min(d, speed)
    const na = u.a + dx / d * distance
    const nb = u.b + dy / d * distance
    slide(g, paths, u, na, nb)
    u.i = fieldCell(u.a, u.b, g.width, GREATWOOD_HEIGHT) ?? u.i
    const ahead = paths[u.i] >= 0 ? paths[u.i] : u.to
    u.to = Number.isInteger(ahead) && ahead >= 0 && ahead !== u.i ? ahead : u.i
    u.facing = Math.atan2(dx, dy)
    u.moving = true
  }
  g.units = g.units.filter(u => !u.leave)
}

// ---------- death and reinforcement ----------

export function greatwoodSeat(g, seat) {
  const key = String(seat)
  const store = g.greatwood.deaths ??= {}
  return store[key] ??= {
    deaths: 0, total: 0, remaining: 0, deathTick: null, a: null, b: null,
    spawn: null,
  }
}

export function greatwoodDelay(g, priorDeaths) {
  const tuning = g.greatwood?.tuning ?? {}
  const base = tuning.respawn ?? rules.wave.greatwood?.respawn ?? rules.wave.respawn
  const deathDelay = tuning.deathDelay ?? 20
  const divisor = Math.max(1, tuning.deathTimeDivisor ?? 5)
  const seconds = Math.floor((g.greatwood?.worldPlayTicks ?? 0) / 20)
  return base + deathDelay * priorDeaths + Math.ceil(seconds / divisor)
}

export function greatwoodDeath(g, h, { voluntary = false } = {}) {
  if (!isGreatwood(g) || !h) return 0
  if (h.respawn > 0) return h.respawn
  h.hp = 0
  const entry = greatwoodSeat(g, h.player)
  const prior = entry.deaths
  const delay = greatwoodDelay(g, prior)
  entry.total = delay
  entry.remaining = delay
  entry.deathTick = g.tick
  entry.a = Number.isFinite(h.a) ? h.a : null
  entry.b = Number.isFinite(h.b) ? h.b : null
  entry.spawn = null
  if (g.greatwood.spawnPreference && typeof g.greatwood.spawnPreference === 'object')
    delete g.greatwood.spawnPreference[String(h.player)]
  if (!voluntary) entry.deaths = prior + 1
  h.respawn = delay
  return delay
}

export function keepSpawnTiles(g) {
  const keep = greatwoodKeepTile(g)
  const col = keep % g.width, row = Math.floor(keep / g.width)
  const offsets = [[-2, 0], [-1, 0], [-3, 0], [-2, -1], [-2, 1], [-3, -1], [-3, 1], [-4, 0], [-4, -1], [-4, 1]]
  return offsets.map(([da, db]) => ({ col: col + da, row: row + db }))
    .filter(p => p.col >= 0 && p.col < g.width && p.row >= 0 && p.row < GREATWOOD_HEIGHT)
    .map(p => p.row * g.width + p.col)
}

export function ringSpawnTiles(g, ring) {
  const offsets = [[3, 0], [3, -1], [3, 1], [4, 0], [4, -1], [4, 1], [2, 2], [2, -2], [5, 0]]
  return offsets.map(([da, db]) => [ring.a + da, ring.b + db])
    .filter(([a, b]) => a >= 1 && a < g.width - 1 && b >= 1 && b < GREATWOOD_HEIGHT - 1)
    .map(([a, b]) => b * g.width + a)
}

function spawnTileOpen(g, h, i, paths, reserved) {
  if (i == null || paths[i] < 0 || reserved.has(i)) return false
  if (!pointOpenish(g, paths, i)) return false
  if ((g.party ?? []).some(p => p !== h && p.active !== false && !p.respawn && p.i === i)) return false
  if ((g.units ?? []).some(u => u.hp > 0 && u.i === i)) return false
  if (h.type === 'ranger') {
    const a = x(i, g.width), b = y(i, g.width)
    const ground = surface(g, a, b, rifleRadius)
    if (!(ground <= 0.16)) return false
  }
  return true
}

function pointOpenish(g, paths, i) {
  const a = x(i, g.width), b = y(i, g.width)
  return paths[i] >= 0 && Number.isFinite(a) && Number.isFinite(b) && pointOpen(g, paths, a, b)
}

function distanceAlong(next, start, goal, width) {
  if (!Array.isArray(next) || start == null || start < 0 || start >= next.length || next[start] < 0) return Infinity
  let at = start, distance = 0
  const seen = new Set()
  for (let n = 0; n < 20000; n++) {
    if (at === goal) return distance
    if (seen.has(at)) return Infinity
    seen.add(at)
    const to = next[at]
    if (!Number.isInteger(to) || to < 0 || to === at) return Infinity
    distance += stepLength(at, to, width)
    at = to
  }
  return Infinity
}

export function greatwoodSpawnOptions(g, h, { includeHidden = false } = {}) {
  const entry = greatwoodSeat(g, h.player)
  const deathTile = Number.isFinite(entry.a) && Number.isFinite(entry.b)
    ? worldCell(g, entry.a, entry.b) : null
  const goal = deathTile ?? greatwoodKeepTile(g)
  const sites = [{
    id: 'keep', label: 'Keep', ring: null, tiles: keepSpawnTiles(g),
  }]
  if (!isBuilderType(h.type)) {
    for (const ring of g.greatwood?.rings ?? []) {
      if (ring.progress !== capture) continue
      const redPresent = (g.units ?? []).some(u => u.task === 'bearer' && u.hp > 0 &&
        Math.hypot(u.a - ring.a, u.b - ring.b) <= radius)
      if (redPresent || (!includeHidden && !ringKnown(g, ring))) continue
      sites.push({ id: ring.id, label: ring.name, ring, tiles: ringSpawnTiles(g, ring) })
    }
  }
  const next = walkRoute(g, goal, g.towers, true)
  const scored = sites.map(site => {
    let distance = Infinity
    for (const tile of site.tiles) {
      const d = distanceAlong(next, tile, goal, g.width)
      if (d < distance) distance = d
    }
    if (!Number.isFinite(distance)) {
      const fallback = site.id === 'keep' ? 0 : Math.hypot((site.ring?.a ?? 0) - x(goal, g.width), (site.ring?.b ?? 0) - y(goal, g.width))
      distance = fallback
    }
    return { ...site, distance }
  })
  const rank = (a, b) => a.distance - b.distance || a.id.localeCompare(b.id)
  const pref = entry.spawn
  const chosen = pref ? scored.find(site => site.id === pref) : null
  const keep = scored.find(site => site.id === 'keep')
  const picked = chosen ?? scored.slice().sort(rank)[0]
  const others = scored.filter(site => site.id !== 'keep' && site !== picked).sort(rank)
  const result = [picked, ...others]
  if (!result.includes(keep)) result.push(keep)
  // If the preferred site is no longer eligible/known, rank the rest by distance.
  return result
}

export function setGreatwoodSpawn(g, seat, siteId) {
  if (!isGreatwood(g)) return null
  const h = g.party?.find(p => p.player === seat)
  if (!h) return 'Deploy first'
  if (!h.respawn || h.respawn < 0) return 'Not down'
  if (typeof siteId !== 'string' && typeof siteId !== 'number') return 'Choose a respawn site'
  const id = String(siteId)
  const options = greatwoodSpawnOptions(g, h)
  const pick = options.find(site => site.id === id)
  if (!pick) return 'Choose an eligible site'
  const entry = greatwoodSeat(g, seat)
  entry.remaining ??= h.respawn
  entry.spawn = pick.id
  if (g.greatwood.spawnPreference && typeof g.greatwood.spawnPreference === 'object')
    g.greatwood.spawnPreference[String(seat)] = pick.id
  return undefined
}

function reviveAtTile(g, h, tile, reserved) {
  const a = x(tile, g.width), b = y(tile, g.width)
  Object.assign(h, station(tile, g.width), {
    a, b, hp: heroStats(h).hp, respawn: 0,
  })
  h.i = h.to = tile
  h.destination = null
  h.target = null
  h.moving = false
  h.windup = null
  clearOrders(h)
  clearStatus(h)
  clearBuffs(h)
  if (h.type === 'ranger') {
    Object.assign(h, {
      z: surface(g, a, b, rifleRadius), vz: 0, grounded: true, input: null,
      cooldown: 0, crouch: false, slow: false,
    })
  }
  reserved.add(tile)
}

export function greatwoodRevive(g, h, reserved = new Set(), { forcedSite = null } = {}) {
  const paths = walkRoute(g, sectorEnd(g), g.towers, true)
  const options = greatwoodSpawnOptions(g, h)
  let ordered = options
  if (forcedSite) {
    const picked = options.find(site => site.id === forcedSite)
    ordered = picked ? [picked, ...options.filter(site => site !== picked)] : options
  }
  for (const site of ordered) {
    for (const tile of site.tiles) {
      if (!spawnTileOpen(g, h, tile, paths, reserved)) continue
      reviveAtTile(g, h, tile, reserved)
      return site.id
    }
  }
  // Last resort: any free keep-side tile, then the keep tile itself.
  const keep = greatwoodKeepTile(g)
  const keepSite = options.find(site => site.id === 'keep')
  let fallback = (keepSite?.tiles ?? keepSpawnTiles(g)).find(tile => spawnTileOpen(g, h, tile, paths, reserved))
  if (fallback == null) {
    const kc = keep % g.width, kr = Math.floor(keep / g.width)
    for (let radius = 1; radius <= 6 && fallback == null; radius++) {
      for (let db = -radius; db <= radius && fallback == null; db++)
        for (let da = -radius; da <= radius; da++) {
          if (Math.max(Math.abs(da), Math.abs(db)) !== radius) continue
          const col = kc + da, row = kr + db
          if (col < 0 || col >= g.width || row < 0 || row >= GREATWOOD_HEIGHT) continue
          const tile = row * g.width + col
          if (spawnTileOpen(g, h, tile, paths, reserved)) { fallback = tile; break }
        }
    }
  }
  const tile = fallback ?? keep
  Object.assign(h, station(tile, g.width), { a: x(tile, g.width), b: y(tile, g.width), hp: heroStats(h).hp, respawn: 0 })
  h.i = h.to = tile
  clearOrders(h); clearStatus(h); clearBuffs(h)
  if (h.type === 'ranger') Object.assign(h, { z: surface(g, h.a, h.b, rifleRadius), vz: 0, grounded: true, input: null })
  reserved.add(tile)
  return 'keep'
}

export function tickGreatwoodRespawns(g) {
  if (!isGreatwood(g) || !g.greatwood) return
  const reserved = new Set()
  const order = [...(g.party ?? [])].sort((a, b) => (a.player ?? 0) - (b.player ?? 0))
  for (const h of order) {
    if (!(h.respawn > 0)) continue
    const entry = greatwoodSeat(g, h.player)
    if (g.phase === 'play' && entry.deathTick === g.tick) continue
    entry.remaining = Math.min(entry.remaining ?? h.respawn, h.respawn)
    if (entry.remaining > 0) entry.remaining--
    h.respawn = entry.remaining
    if (h.respawn <= 0) {
      h.respawn = 0
      greatwoodRevive(g, h, reserved, { forcedSite: entry.spawn })
    }
  }
  return reserved.size > 0
}

export function deathProgressTotal(g, h) {
  if (!isGreatwood(g)) return h.type === 'ranger' ? rules.wave.respawn : rules.wave.respawn
  const entry = greatwoodSeat(g, h.player)
  return entry.total || h.respawn || 1
}

// ---------- wave resolution ----------

export function greatwoodKeepThreats(g) {
  return (g.units ?? []).some(u => u.hp > 0 && u.task !== 'bearer' && !u.leave)
}

export function greatwoodWaveReady(g) {
  if (!isGreatwood(g) || g.phase !== 'play') return false
  if ((g.greatwood.schedule?.length ?? 0) > 0) return false
  if (g.spawned < waveSize(g)) return false
  if (greatwoodKeepThreats(g)) return false
  const bearers = (g.units ?? []).filter(u => u.task === 'bearer' && u.hp > 0)
  if (bearers.length) {
    const latest = Math.max(...bearers.map(u => u.arrivalAt ?? 0))
    const readyAt = Math.max(g.greatwood.lastBearerArrival ?? 0, latest) + 40
    if (g.tick < readyAt) return false
  }
  return true
}

export function withdrawGreatwoodPatrols(g) {
  if (!isGreatwood(g)) return
  g.units = (g.units ?? []).filter(u => u.task !== 'bearer')
}
