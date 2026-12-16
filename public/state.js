import { rules, heroStats } from './config.js'
import { setupLane } from './lane.js'
import { W, H, randomSeed, areaAt, sectorEnd } from './world.js'
import { routeFor } from './pathing.js'
import { halt, clearStatus, clearBuffs } from './units.js'

export const modes = ['journey', 'forest', 'ruins', 'ravine']
// Journey checkpoints live outside the serialized state. Each area reveal saves
// one, and a lost run restores it for the players still connected.
export const checkpoints = new WeakMap()

export function install(g, state) {
  for (const key of Object.keys(g)) delete g[key]
  Object.assign(g, state)
}

export function saveCheckpoint(g) {
  checkpoints.set(g, structuredClone(g))
}

function storedGame(state) {
  return state && typeof state === 'object' && modes.includes(state.mode) &&
    Number.isInteger(state.seed) && state.seed >= 0 && state.seed <= 0xffffffff &&
    Number.isInteger(state.width) && state.width >= W &&
    Number.isInteger(state.frontier) && Number.isInteger(state.depth) && Number.isInteger(state.tick) &&
    Number.isInteger(state.wave) && Number.isFinite(state.gold) && Number.isFinite(state.hp) &&
    Array.isArray(state.relics) && Array.isArray(state.party) && Array.isArray(state.towers) && Array.isArray(state.units) &&
    Array.isArray(state.allies) && Array.isArray(state.shots) &&
    Array.isArray(state.next) && state.next.length === state.width * H
}

export function snapshotState(g) {
  return {
    game: structuredClone(g),
    checkpoint: checkpoints.has(g) ? structuredClone(checkpoints.get(g)) : null,
  }
}

export function restoreState(g, snapshot) {
  if (!storedGame(snapshot?.game) || (snapshot.checkpoint != null && !storedGame(snapshot.checkpoint)))
    return false
  install(g, structuredClone(snapshot.game))
  if (snapshot.checkpoint) checkpoints.set(g, structuredClone(snapshot.checkpoint))
  else checkpoints.delete(g)
  return true
}

export function fresh(mode = 'journey', depth = 1, seed = randomSeed()) {
  if (!modes.includes(mode)) throw new Error('Unknown mode')
  if (!Number.isInteger(seed)) throw new Error('Invalid seed')
  const area = mode === 'journey' ? 'forest' : mode
  const g = {
    mode, area, depth: mode === 'journey' ? 1 : depth, frontier: 1, width: W,
    seed: seed >>> 0,
    party: [], relics: [0, 0, 0], reward: false, allies: [], serial: 0, reviveAt: 0, cleared: false,
    phase: 'plan',
    paused: false,
    countdown: rules.wave.countdown,
    gold: rules.wave.gold,
    hp: rules.wave.hearts,
    tick: 0,
    wave: 0,
    epoch: 0,
    waveStart: 0,
    spawned: 0,
    towers: [],
    units: [],
    next: Array(W * H).fill(-1),
    shots: [],
  }
  if (area === 'ruins') setupLane(g)
  g.next = routeFor(g, g.towers, sectorEnd(g), false)
  if (mode === 'journey') saveCheckpoint(g)
  return g
}

function remapTiles(g, oldWidth, newWidth) {
  // New land is prepended on the left, so every existing column moves right by W.
  const map = i => {
    if (i == null) return i
    const col = i % oldWidth, row = Math.floor(i / oldWidth)
    return row * newWidth + col + W
  }
  const shift = point => {
    if (point) point[0] += W
    return point
  }
  for (const t of g.towers) t.i = map(t.i)
  for (const h of g.party) {
    h.i = map(h.i)
    h.to = map(h.to)
    if (Number.isFinite(h.a)) h.a += W
    shift(h.destination)
    for (const o of h.orders ?? []) {
      if (o.i != null) o.i = map(o.i)
      if (o.goal != null) o.goal = map(o.goal)
      if (Number.isFinite(o.a)) o.a += W
    }
  }
  for (const u of [...g.units, ...g.allies]) {
    if (u.i != null) u.i = map(u.i)
    if (u.to != null) u.to = map(u.to)
    if (Number.isFinite(u.a)) u.a += W
  }
  for (const s of g.shots) {
    if (s.i != null) s.i = map(s.i)
    shift(s.from)
    shift(s.target)
    shift(s.point)
  }
}

export function onward(g) {
  if (g.mode !== 'journey') {
    Object.assign(g, fresh(g.mode, g.depth + 1))
    return
  }
  const oldWidth = g.width, newWidth = oldWidth + W
  remapTiles(g, oldWidth, newWidth)
  g.width = newWidth
  g.frontier++
  g.depth = g.frontier
  g.area = areaAt(g.frontier)
  g.cleared = false
  g.reward = true
  g.phase = 'plan'
  g.countdown = rules.wave.countdown
  g.wave = 0
  g.epoch++
  g.spawned = 0
  g.waveStart = 0
  g.units = []
  g.shots = []
  g.allies = g.allies.filter(u => u.structure)
  for (const u of g.allies) clearStatus(u)
  g.reviveAt = 0
  for (const h of g.party) {
    h.orders = []
    halt(h)
    h.used = 0
    h.respawn = 0
    h.cool.fill(0)
    h.ready = g.tick
    h.hp = heroStats(h).hp
    clearBuffs(h)
  }
  g.gold += g.relics[2] * 20
  if (g.area === 'ruins') setupLane(g)
  g.next = routeFor(g, g.towers, sectorEnd(g), false)
  saveCheckpoint(g)
}

export function restoreCheckpoint(g) {
  const saved = checkpoints.get(g)
  if (!saved) {
    install(g, fresh('journey'))
    saveCheckpoint(g)
    return
  }
  const present = new Set(g.party.map(p => p.player))
  const restored = structuredClone(saved)
  restored.party = restored.party.filter(p => present.has(p.player))
  install(g, restored)
}

// All players share one world. These helpers remain for callers that used
// the old per-area queries.
export const location = g => g
export function depart(g, player) {
  g.party = g.party.filter(p => p.player !== player)
}

export const allowance = g => rules.wave.builds * (g.party.length === 1 ? 2 : 1)
export const buildTime = g => Math.max(5, Math.round(rules.wave.buildTicks / (1 + g.relics[0] * 0.5)))
