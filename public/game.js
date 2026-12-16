import {
  rules,
  currentWave,
  waves,
  waveSize,
  heroStats,
  heroSpeed,
  skill,
  skillDef,
  skillRank,
  skillId,
  enemy,
  item,
  towerStats,
  structure,
  range,
  refund,
  awardXp,
} from './config.js'
import { damage, impact, near, absorb, slowFactor } from './combat.js'
// Fixed 20 Hz simulation. Raiders use edges, heroes and champions use world coordinates.
import { setupLane, cleanLane, fightLane } from './lane.js'
import {
  buildableAt, treeAt, specialAt, laneAt, randomSeed, W, H, START, END, x, y, rocks, position, cell,
  localTile, areaOf, areaAt, sectorStart, sectorEnd, elevationAt, elevation,
} from './world.js'
export {
  W, H, START, END, x, y, rocks, position,
  localTile, areaOf, areaAt, sectorStart, sectorEnd, elevationAt,
}
export const distance = (a, b) => Math.hypot(x(a) - x(b), y(a) - y(b))

function routeFor(g, towers, goal, player = false) {
  const width = g.width
  const next = Array(width * H).fill(-1)
  if (goal < 0 || goal >= width * H) return next
  next[goal] = goal
  const queue = [goal]
  const blocked = new Set(towers.map(t => t.i))
  if (player) {
    for (const u of [...(g.units ?? []), ...(g.allies ?? [])])
      if (u.structure && u.i != null) blocked.add(u.i)
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q], col = x(i, width), row = y(i, width)
    const neighbors = []
    if (col > 0) neighbors.push(i - 1)
    if (col < width - 1) neighbors.push(i + 1)
    if (row > 0) neighbors.push(i - width)
    if (row < H - 1) neighbors.push(i + width)
    for (const n of neighbors) {
      if (next[n] !== -1 || blocked.has(n)) continue
      const area = areaOf(g, n)
      if (!player && area === 'ravine' && !laneAt(g, n)) continue
      if (treeAt(g, n)) continue
      next[n] = i
      queue.push(n)
    }
  }
  return next
}

// Single-board compat helper for older callers.
export function route(towers, goal = END, area, player = false) {
  return routeFor({ mode: 'practice', area: area ?? 'forest', width: W, depth: 1, seed: 0 }, towers, goal, player)
}
// Every tower blocks raiders. Players can cross runes.
function walkRoute(g, goal = sectorEnd(g), towers = g.towers) {
  return routeFor(g, towers.filter(t => structure(t) !== 'rune'), goal, true)
}
export function playerRoute(g, towers = g.towers, goal = sectorEnd(g)) {
  return walkRoute(g, goal, towers)
}
// Project onto reachable tile interiors. Leave a small margin so rounding
// never puts the destination inside a wall. Prefer the nearer side on ties.
function closestGround(paths, h, a, b, g) {
  const width = g.width
  let best = Infinity, approach = Infinity, goal = [h.a, h.b]
  for (let i = 0; i < paths.length; i++) {
    if (paths[i] < 0) continue
    const cx = x(i, width), cy = y(i, width)
    const u = Math.max(cx - 0.49, Math.min(a, cx + 0.49))
    const v = Math.max(cy - 0.49, Math.min(b, cy + 0.49))
    const d = Math.hypot(u - a, v - b)
    const walk = Math.hypot(u - h.a, v - h.b)
    if (d < best - 1e-9 || (Math.abs(d - best) <= 1e-9 && walk < approach)) {
      goal = [u, v]
      best = d
      approach = walk
    }
  }
  return goal
}

const modes = ['journey', 'forest', 'ruins', 'ravine']
// Journey checkpoints live outside the serialized state. Each area reveal saves
// one, and a lost run restores it for the players still connected.
const checkpoints = new WeakMap()
function install(g, state) {
  for (const key of Object.keys(g)) delete g[key]
  Object.assign(g, state)
}
function saveCheckpoint(g) {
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

function onward(g) {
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

function restoreCheckpoint(g) {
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

function deploy(g, player, type) {
  if (!Number.isInteger(player)) return 'Missing player'
  if (!Number.isInteger(type) || (type !== -1 && !rules.loadouts.heroes[type])) return 'Unknown character'
  let h = g.party.find(p => p.player === player)
  if (h && !h.respawn) return 'Redeploy first'
  if (type !== -1 && g.party.some(p => p !== h && p.type === type)) return 'Already taken'
  if (!h) {
    const used = g.towers.filter(t => t.owner === player && t.epoch === g.epoch).length
    h = {
      player, active: true, used, item: 0, respawn: 0, cool: [0, 0, 0, 0], ready: 0,
      level: 1, xp: 0, points: 1, learned: {},
    }
    g.party.push(h)
  }
  h.orders = []
  h.type = type
  if (h.respawn && g.phase === 'plan') h.respawn = 0
  if (!h.respawn) revive(g, h)
}
function clearStatus(u) {
  u.stun = u.slow = u.slowTicks = u.vuln = u.vulnTicks = 0
}
function clearBuffs(h) {
  h.shield = h.shieldTicks = h.boost = h.boostTicks = h.haste = h.hasteTicks = 0
}
function revive(g, h) {
  const end = sectorEnd(g)
  const paths = walkRoute(g)
  const sites = [end - 2, end - 1, end - 3, end - 2 - g.width, end - 2 + g.width, end]
  const i = sites.find(i => paths[i] >= 0 && !g.allies.some(u => u.structure && u.i === i) &&
    !g.party.some(p => p !== h && !p.respawn && p.i === i))
  Object.assign(h, station(i ?? end, g.width), { hp: heroStats(h).hp })
  clearBuffs(h)
}
export function preview(g, i, type = 0, builder) {
  if (!Number.isInteger(i) || i < 0 || i >= g.width * H || !buildableAt(g, i))
    return 'No construction here'
  if (builder?.type !== -1 || builder.respawn) return 'Builder required'
  if (builder.used >= allowance(g)) return 'No builds left this wave'
  if (!Number.isInteger(type) || !rules.towers[type]) return 'Unknown tower'
  if (g.towers.some((t) => t.i === i))
    return 'Occupied tile'
  if (g.gold < rules.towers[type].levels[0].cost) return 'Need more gold'
  if (g.units.some((u) => u.i === i || u.to === i)) return 'Enemy crossing'
  for (const h of g.party)
    if (h.active && !h.respawn && (i === h.i || i === h.to)) return heroStats(h).name + ' crossing'
  const towers = [...g.towers, { i, type }]
  const next = routeFor(g, towers, sectorEnd(g), false)
  const start = sectorStart(g)
  if (next[start] < 0 || g.units.some((u) => next[u.to] < 0)) return 'Keep a path open'
  const paths = walkRoute(g, sectorEnd(g), towers)
  for (const h of g.party) if (h.active && !h.respawn) {
    if (paths[h.i] < 0 || paths[h.to] < 0 || (h.destination && paths[cell(...h.destination, g.width)] < 0))
      return 'Keep ' + heroStats(h).name + ' connected'
  }
  return next
}
export function towerTotals(g, towers) {
  let cost = 0,
    sale = 0
  for (const t of towers) {
    cost += rules.towers[t.type].levels[t.level + 1]?.cost ?? 0
    sale += refund(g, t)
  }
  return { cost, sale }
}

function manage(g, kind, i, selection) {
  // Compare the displayed types and levels before spending shared gold.
  if (selection === undefined) {
    const t = g.towers.find((t) => t.i === i)
    if (!t) return 'Choose a tower'
    selection = [[i, t.type, t.level]]
  }
  if (!Array.isArray(selection) || !selection.length || selection.length > g.towers.length)
    return 'Choose a tower'
  const remaining = new Map(g.towers.map((t) => [t.i, t]))
  const towers = []
  for (const entry of selection) {
    if (!Array.isArray(entry) || entry.length !== 3) return 'Invalid selection'
    const [tile, type, level] = entry
    const t = remaining.get(tile)
    if (!t || t.type !== type || t.level !== level) return 'Selection changed'
    remaining.delete(tile)
    towers.push(t)
  }
  const { cost, sale } = towerTotals(g, towers)
  if (kind === 'sell') {
    if (g.phase === 'plan') for (const t of towers) {
      const owner = g.party.find(p => p.player === t.owner)
      if (owner && t.epoch === g.epoch) owner.used--
    }
    g.gold += sale
    g.towers = [...remaining.values()]
    g.next = routeFor(g, g.towers, sectorEnd(g), false)
    return
  }
  if (!cost) return 'Maximum level'
  if (g.gold < cost) return 'Need more gold'
  g.gold -= cost
  for (const t of towers) {
    const next = rules.towers[t.type].levels[t.level + 1]
    if (!next) continue
    t.spent += next.cost
    t.level++
  }
}

export function act(
  g,
  { kind, mode, i, selection, type = 0, a, b, id, slot = 0, queue = false, nearest = false, paused, self: selfCast = false },
  _role,
  player,
) {
  const h = g.party.find(p => p.player === player)
  if (kind === 'pause') {
    if (g.phase === 'lost') return 'Round over'
    g.paused = typeof paused === 'boolean' ? paused : !g.paused
    return
  }
  if (g.paused) return 'Paused'
  if (kind === 'mode') {
    if (!modes.includes(mode)) return 'Unknown mode'
    install(g, fresh(mode))
    checkpoints.delete(g)
    if (g.mode === 'journey') saveCheckpoint(g)
    return
  }
  if (g.phase === 'lost') {
    if (kind !== 'reset') return 'Round over'
    if (g.mode === 'journey') restoreCheckpoint(g)
    else install(g, fresh(g.mode))
    return
  }
  if (g.reward) {
    if (kind !== 'relic' || !Number.isInteger(slot) || slot < 0 || slot > 2) return 'Choose a relic'
    g.reward = false
    g.relics[slot]++
    if (slot === 2) g.gold += 20
    return
  }
  if (kind === 'deploy') return deploy(g, player, type)
  if (!h) return 'Deploy first'
  if (kind === 'learn') {
    if (h.type === -1) return 'Heroes only'
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) return 'Invalid action'
    const base = skillDef(h, slot),
      rank = skillRank(h, slot)
    const unlock = base.unlockLevel ?? 1
    if ((h.level ?? 1) < unlock) return base.name + ' unlocks at level ' + unlock
    if (rank >= (base.maxRank ?? 4)) return 'Skill maxed'
    if (!((h.points ?? 0) > 0)) return 'No skill points'
    h.learned ??= {}
    h.points--
    h.learned[skillId(h, slot)] = rank + 1
    return
  }
  if (h.respawn) return 'Deploy first'
  if (kind === 'redeploy' && (g.phase === 'play' || g.phase === 'plan')) {
    h.orders = []
    halt(h)
    h.hp = 0
    h.respawn = rules.wave.respawn
    return
  }
  if (kind === 'repair' && h.type === -1) {
    const target = g.allies.find(u => u.structure && u.id === id)
    if (!target || target.hp >= target.max) return 'Choose a damaged allied structure'
    if (!near(target, h.a, h.b, rules.wave.buildRange, g.width)) return 'Move closer to repair'
    if (g.gold < 5) return 'Need 5 gold'
    g.gold -= 5
    target.hp = Math.min(target.max, target.hp + 35)
    return
  }
  if (kind === 'cast' && h.type === -1) return 'Heroes only'
  const building = ['upgrade', 'sell', 'build'].includes(kind)
  if (building && h.type !== -1) return 'Builder required'
  if (kind === 'equip' && g.phase === 'plan') {
    if (!Number.isInteger(type) || !rules.loadouts.items[type]) return 'Unknown item'
    h.item = type
    return
  }
  if (kind === 'attack') {
    if (g.phase !== 'play') return 'Hero unavailable'
    const error = attackError(g, id)
    if (error) return error
    if (queue && busy(h)) return enqueue(h, { kind, id })
    h.orders = []
    halt(h)
    h.target = id
    return
  }
  if (kind === 'upgrade' || kind === 'sell') return manage(g, kind, i, selection)
  const approach = kind === 'move' && nearest === true
  const outside = approach && i === null && Number.isFinite(a) && Number.isFinite(b)
  if (!outside && (!Number.isInteger(i) || i < 0 || i >= g.width * H)) return 'Invalid action'
  if (!building) {
    if (a === undefined && b === undefined) {
      a = x(i, g.width)
      b = y(i, g.width)
    }
    if (!Number.isFinite(a) || !Number.isFinite(b) || cell(a, b, g.width) !== i) return 'Invalid point'
    if (kind === 'move') {
      const paths = walkRoute(g)
      if (outside || paths[i] < 0) {
        if (!approach) return 'Choose open ground'
        ;[a, b] = closestGround(paths, h, a, b, g)
        i = cell(a, b, g.width)
      }
      if (queue && busy(h)) return enqueue(h, { kind, i, a, b, nearest: approach })
      h.orders = []
      halt(h)
      h.destination = [a, b]
      return
    }
    if (
      kind === 'cast' &&
      g.phase === 'play' &&
      Number.isInteger(slot) &&
      slot >= 0 &&
      slot < 4
    ) {
      const error = castError(h, slot)
      if (error) return error
      if (queue && busy(h)) return enqueue(h, { kind, i, a, b, slot, self: selfCast })
      return castSkill(g, h, slot, [a, b], selfCast)
    }
    return 'Action unavailable'
  }
  if (kind !== 'build') return 'Action unavailable'
  const next = preview(g, i, type, h)
  if (typeof next === 'string') return next
  if (queue && busy(h)) {
    if (h.orders.some(o => o.kind === 'build' && o.i === i)) return 'Already queued'
    return enqueue(h, { kind, i, type })
  }
  halt(h)
  h.orders = []
  if (!near(h, x(i, g.width), y(i, g.width), rules.wave.buildRange, g.width))
    return enqueue(h, { kind, i, type })
  placeTower(g, h, i, type, next)
}
function attackError(g, id) {
  const target = g.units.find(u => u.id === id)
  if (!Number.isInteger(id) || !target) return 'Target gone'
  if (target.locked) return 'Destroy the outer tower first'
}
function castError(h, slot) {
  const base = skillDef(h, slot),
    unlock = base.unlockLevel ?? 1
  if ((h.level ?? 1) < unlock) return base.name + ' unlocks at level ' + unlock
  if (skillRank(h, slot) < 1) return 'Learn ' + base.name + ' first'
  if (h.cool[slot]) return 'Skill on cooldown'
}
function battleSpell(h, spell) {
  const boost = (h.boostTicks ?? 0) > 0 ? h.boost ?? 0 : 0
  return boost && spell.attack ? { ...spell, attack: spell.attack + boost } : spell
}
function roadRoute(g) {
  const route = [sectorStart(g)]
  for (let n = 0; n < g.width * H; n++) {
    const at = route[route.length - 1]
    if (at === sectorEnd(g)) break
    const next = g.next[at]
    if (!Number.isInteger(next) || next < 0 || next === at || route.includes(next)) break
    route.push(next)
  }
  return route
}
// Pull road marchers along their path toward the point, never onto the keep tile.
function pullRoad(g, u, point, tiles) {
  const route = roadRoute(g)
  if (route.length < 3) return
  const idx = route.indexOf(u.i)
  if (idx < 0 || idx >= route.length - 1) return
  const last = route.length - 2
  let target = 0, best = Infinity
  for (let k = 0; k <= last; k++) {
    const d = Math.hypot(x(route[k], g.width) - point[0], y(route[k], g.width) - point[1])
    if (d < best) {
      best = d
      target = k
    }
  }
  const p = Number.isFinite(u.p) ? Math.max(0, Math.min(0.9999, u.p)) : 0
  const current = Math.min(idx, last) + p
  const q = Math.max(0, Math.min(last, current + Math.max(-tiles, Math.min(tiles, target - current))))
  const base = Math.min(last, Math.floor(q + 1e-9))
  u.i = route[base]
  u.to = g.next[u.i] ?? route[base + 1]
  u.p = base >= last ? 0 : Math.max(0, Math.min(0.9999, q - base))
  u.moving = false
}
// Pull lane fighters across the open lane toward the point without entering structures.
function pullLane(g, u, point, tiles) {
  if (u.structure) return
  const dx = point[0] - u.a, dy = point[1] - u.b
  const d = Math.hypot(dx, dy)
  if (d < 0.05) return
  const travel = Math.min(tiles, Math.max(0, d - 0.3))
  if (!(travel > 0)) return
  const nx = Math.max(1, Math.min(W - 2, u.a + (dx / d) * travel))
  const ny = Math.max(8.2, Math.min(11.8, u.b + (dy / d) * travel))
  const blocked = (a, b) => [...g.units, ...g.allies].some(s =>
    s !== u && s.structure && s.hp > 0 && Math.hypot(s.a - a, s.b - b) < 1.05)
  let tx = nx, ty = ny, ok = !blocked(nx, ny)
  if (!ok) for (let k = 0.5; k >= 0.125; k /= 2) {
    tx = u.a + (nx - u.a) * k
    ty = u.b + (ny - u.b) * k
    if (!blocked(tx, ty)) {
      ok = true
      break
    }
  }
  if (!ok) return
  u.a = tx
  u.b = ty
  u.i = u.to = cell(u.a, u.b, g.width) ?? u.i
  u.moving = false
}
function pullTarget(g, u, point, tiles) {
  if (g.area === 'ruins') pullLane(g, u, point, tiles)
  else pullRoad(g, u, point, tiles)
}
function applyHits(g, h, spell, hits, center) {
  const bonus = item(h)
  for (const u of hits) {
    if (u.locked || !(u.hp > 0)) continue
    if (spell.attack || spell.magic) damage(u, spell, bonus, 'hero')
    if (u.locked || !(u.hp > 0)) continue
    if (!u.structure) {
      if (spell.stun > 0) u.stun = Math.max(u.stun ?? 0, Math.round(spell.stun))
      if (spell.slow > 0 && spell.slowTicks > 0) {
        u.slow = Math.max((u.slowTicks ?? 0) > 0 ? u.slow ?? 0 : 0, spell.slow)
        u.slowTicks = Math.max(u.slowTicks ?? 0, Math.round(spell.slowTicks))
      }
    }
    if (spell.vuln > 0 && spell.vulnTicks > 0) {
      u.vuln = Math.max((u.vulnTicks ?? 0) > 0 ? u.vuln ?? 0 : 0, spell.vuln)
      u.vulnTicks = Math.max(u.vulnTicks ?? 0, Math.round(spell.vulnTicks))
    }
  }
  if (spell.pull > 0)
    for (const u of hits) if (!u.structure && !u.locked && u.hp > 0) pullTarget(g, u, center, spell.pull)
}
function applySelf(g, h, spell, center) {
  if (!(spell.shield || spell.boost || spell.haste || spell.heal)) return
  const targets = [h]
  if (spell.shape === 'self' && spell.radius > 0)
    for (const p of g.party)
      if (p !== h && p.active && !p.respawn && p.type !== -1 &&
          Math.hypot(p.a - center[0], p.b - center[1]) <= spell.radius) targets.push(p)
  for (const t of targets) {
    if (spell.shield > 0) {
      const active = (t.shieldTicks ?? 0) > 0 && (t.shield ?? 0) > 0
      t.shield = Math.max(active ? t.shield : 0, spell.shield)
      t.shieldTicks = Math.max(active ? t.shieldTicks ?? 0 : 0, Math.max(1, Math.round(spell.shieldTicks || 80)))
    }
    if (spell.boost > 0) {
      const active = (t.boostTicks ?? 0) > 0
      t.boost = Math.max(active ? t.boost ?? 0 : 0, spell.boost)
      t.boostTicks = Math.max(active ? t.boostTicks : 0, Math.max(1, Math.round(spell.boostTicks || 80)))
    }
    if (spell.haste > 0) {
      const active = (t.hasteTicks ?? 0) > 0
      t.haste = Math.max(active ? t.haste ?? 0 : 0, spell.haste)
      t.hasteTicks = Math.max(active ? t.hasteTicks : 0, Math.max(1, Math.round(spell.hasteTicks || 80)))
    }
    if (spell.heal > 0 && !t.respawn) t.hp = Math.min(heroStats(t).hp, t.hp + spell.heal)
  }
}
function castSkill(g, h, slot, target, selfCast = false) {
  const error = castError(h, slot)
  if (error) return error
  const base = skill(h, slot)
  const [a, b] = position(h, g.width)
  if (selfCast && base.shape === 'line') return 'Cannot self-cast'
  const point = base.shape === 'self' || selfCast ? [a, b] : target
  if (!['self', 'line'].includes(base.shape) && !selfCast &&
      Math.hypot(point[0] - a, point[1] - b) > base.range) return 'Out of range'
  const spell = battleSpell(h, base)
  const hits = []
  let center = point
  if (spell.shape === 'line') {
    const beam = aim(h, target, slot)
    if (!beam) return 'Aim away from hero'
    g.shots.push({ ...beam, life: 7, pierce: true, color: heroStats(h).color })
    for (const u of g.units) {
      if (!(u.hp > 0)) continue
      const [px, py] = position(u, g.width)
      const along = (px - a) * beam.dx + (py - b) * beam.dy
      const across = (px - a) * beam.dy - (py - b) * beam.dx
      if (along >= 0 && along <= spell.range && Math.abs(across) <= spell.radius) hits.push(u)
    }
    center = [a, b]
  } else if (spell.shape === 'dash') {
    const paths = walkRoute(g)
    const landing = cell(point[0], point[1], g.width)
    if (landing == null || paths[landing] < 0) return 'Cannot leap there'
    const from = [a, b]
    halt(h)
    h.a = point[0]
    h.b = point[1]
    h.i = h.to = landing
    h.moving = false
    h.facing = Math.atan2(point[0] - a, point[1] - b)
    center = point
    for (const u of g.units)
      if (u.hp > 0 && near(u, center[0], center[1], spell.radius, g.width)) hits.push(u)
    g.shots.push({ from, target: center, radius: spell.radius, color: heroStats(h).color, life: 8 })
  } else {
    for (const u of g.units)
      if (u.hp > 0 && near(u, center[0], center[1], spell.radius, g.width)) hits.push(u)
    g.shots.push({ point: center, radius: spell.radius, color: heroStats(h).color, life: 8 })
  }
  applyHits(g, h, spell, hits, center)
  applySelf(g, h, spell, center)
  h.cool[slot] = spell.delay
  reap(g)
}
function placeTower(g, h, i, type, next) {
  const spent = rules.towers[type].levels[0].cost
  const special = specialAt(g, i)
  const tower = {
    i, type, hp: 100, level: 0, spent, ready: g.tick, localI: localTile(g, i),
    rangeBonus: special?.range ?? 0,
  }
  h.used++
  Object.assign(tower, { owner: h.player, epoch: g.epoch, building: buildTime(g) })
  g.towers.push(tower)
  g.gold -= spent
  g.next = next
}
function busy(h) {
  return h.destination || h.target != null || h.orders.length
}
function enqueue(h, order) {
  if (order.kind !== 'move' && h.orders.some(o => o.depth != null)) return 'Finish the walk first'
  if (h.orders.length >= 64) return 'Command queue full'
  h.orders.push(order)
}

// Walk to reachable ground in range, even if the site itself is across a wall.
function runOrder(g, h) {
  const order = h.orders[0]
  const { i, kind, type } = order
  let error
  if (kind === 'attack') {
    error = attackError(g, order.id)
    if (!error) h.target = order.id
  } else if (kind === 'cast') {
    error = castSkill(g, h, order.slot, [order.a, order.b], order.self)
  } else if (kind === 'move') {
    const paths = walkRoute(g)
    if (paths[i] >= 0) h.destination = [order.a, order.b]
    else if (order.nearest) h.destination = closestGround(paths, h, order.a, order.b, g)
    else error = 'Route blocked'
  } else if (near(h, x(i, g.width), y(i, g.width), rules.wave.buildRange, g.width)) {
    halt(h)
    const next = preview(g, i, type, h)
    if (typeof next === 'string') error = next
    else placeTower(g, h, i, type, next)
  } else {
    const paths = walkRoute(g)
    if (order.goal == null || paths[order.goal] < 0) {
      let best = Infinity
      order.goal = null
      for (let j = 0; j < paths.length; j++) {
        if (paths[j] < 0 || distance(i, j) > rules.wave.buildRange) continue
        const d = Math.hypot(h.a - x(j, g.width), h.b - y(j, g.width))
        if (d < best) {
          best = d
          order.goal = j
        }
      }
    }
    if (order.goal != null) {
      travel(g, h, [x(order.goal, g.width), y(order.goal, g.width)], heroSpeed(h))
      return
    }
    error = 'No route to build site'
  }
  h.orders.shift()
  if (error) {
    halt(h)
    h.skipped = (h.skipped ?? 0) + 1
    h.reason = error
  }
}
function reap(g) {
  if (g.area === 'ruins') return cleanLane(g)
  g.units = g.units.filter((u) => {
    if (u.hp > 0) return true
    for (const h of g.party) if (h.target === u.id) halt(h)
    const stats = enemy(u)
    g.gold += stats.reward
    if (!u.structure && stats.xp) {
      const [a, b] = position(u, g.width)
      awardXp(g, stats.xp, a, b)
    }
    return false
  })
}
function station(i, width = W) {
  return { i, to: i, a: x(i, width), b: y(i, width), destination: null, target: null, moving: false }
}
function halt(u) {
  u.to = u.i
  u.destination = u.target = null
  u.moving = false
}
export function aim(h, point, slot) {
  const from = position(h)
  const a = point[0] - from[0],
    b = point[1] - from[1]
  const length = Math.hypot(a, b)
  if (!length) return
  const dx = a / length,
    dy = b / length,
    range = skill(h, slot).range
  return { from, dx, dy, target: [from[0] + range * dx, from[1] + range * dy] }
}

// Test every grid boundary crossed by a straight segment, including both sides of corners.
function clearPath(u, [a, b], paths, g) {
  const width = g.width
  const dx = a - u.a,
    dy = b - u.b
  const sx = Math.sign(dx),
    sy = Math.sign(dy)
  let i = u.i
  const end = cell(a, b, width)
  while (i !== end) {
    const cx = x(i, width), cy = y(i, width)
    const tx = cx === x(end, width) ? Infinity : (cx + sx * 0.5 - u.a) / dx
    const ty = cy === y(end, width) ? Infinity : (cy + sy * 0.5 - u.b) / dy
    if (tx <= ty) {
      if (paths[i + sx] < 0) return false
      i += sx
    }
    if (ty <= tx) {
      if (paths[i + sy * width] < 0) return false
      i += sy * width
    }
    if (paths[i] < 0) return false
  }
  return true
}
function travel(g, u, point, speed) {
  const width = g.width
  let goal = cell(...point, width)
  const paths = walkRoute(g)
  if (paths[u.i] < 0) return halt(u)
  if (goal == null || paths[goal] < 0) {
    // Approach the nearest reachable ground, e.g. when targeting a structure.
    point = closestGround(paths, u, point[0], point[1], g)
    goal = cell(...point, width)
  }
  // Follow the furthest visible waypoint when the direct path is blocked.
  if (!clearPath(u, point, paths, g)) {
    const next = walkRoute(g, goal)
    for (let i = next[u.i]; i >= 0; i = next[i]) {
      const waypoint = [x(i, width), y(i, width)]
      if (!clearPath(u, waypoint, paths, g)) break
      point = waypoint
      if (i === goal) break
    }
  }
  const dx = point[0] - u.a,
    dy = point[1] - u.b
  const d = Math.hypot(dx, dy)
  u.facing = Math.atan2(dx, dy)
  u.moving = d > 0
  u.a = d <= speed ? point[0] : u.a + (speed * dx) / d
  u.b = d <= speed ? point[1] : u.b + (speed * dy) / d
  u.i = cell(u.a, u.b, width)
  const ahead = d <= speed ? 0 : Math.min(speed, d - speed) / d
  u.to = cell(u.a + dx * ahead, u.b + dy * ahead, width)
  if (d <= speed && point === u.destination) halt(u)
}
function walk(g) {
  for (const h of g.party) {
    if (!h.active || h.respawn) continue
    if (h.target != null) {
      const target = g.units.find((u) => u.id === h.target)
      if (!target) {
        halt(h)
        continue
      }
      if (near(target, h.a, h.b, heroStats(h).range, g.width)) {
        const [a, b] = position(target, g.width)
        h.facing = Math.atan2(a - h.a, b - h.b)
        h.moving = false
        h.to = h.i
        continue
      }
      travel(g, h, position(target, g.width), heroSpeed(h))
    } else if (h.destination) travel(g, h, h.destination, heroSpeed(h))
    else if (h.orders?.length) runOrder(g, h)
  }
}

function hitHero(h, u) {
  h.hp = Math.max(0, h.hp - absorb(h, bite(u, h, heroStats(h))))
  if (!h.hp) {
    if (h.orders) h.orders = []
    halt(h)
    h.respawn = rules.wave.respawn
  }
}

function bite(u, actor, base) {
  return Math.max(1, Math.round(((u.attack ?? enemy(u).attack) * (100 - base.armor - item(actor).armor)) / 100))
}
// A marcher stops for the nearest living character in reach and faces it.
function engage(g, u) {
  const [a, b] = position(u, g.width)
  let target = null, best = Infinity
  for (const h of g.party) {
    if (!h.active || h.respawn || h.hp <= 0) continue
    const d = Math.hypot(h.a - a, h.b - b)
    if (d <= 1.25 && d < best) {
      target = h
      best = d
    }
  }
  if (target) {
    u.facing = Math.atan2(target.a - a, target.b - b)
    u.moving = false
  }
  return target
}
function fight(g, h, down = h.respawn > 0) {
  h.cool = h.cool.map((n) => Math.max(0, n - 1))
  if (down) {
    if (!--h.respawn) revive(g, h)
    return
  }
  if (h.respawn || !h.active) return
  const [a, b] = position(h, g.width)
  let target
  for (const u of g.units) {
    if (u.hp <= 0) continue
    const [px, py] = position(u, g.width)
    const d = Math.hypot(px - a, py - b)
    if (h.target != null && u.id === h.target && d <= heroStats(h).range) target = u
  }
  if (target && g.tick >= h.ready) {
    const stats = heroStats(h)
    const source = (h.boostTicks ?? 0) > 0 && h.boost ? { ...stats, attack: stats.attack + h.boost } : stats
    damage(target, source, item(h), 'hero')
    h.ready = g.tick + Math.max(3, stats.delay - g.relics[1])
    g.shots.push({ from: [a, b], target: position(target, g.width), life: 4 })
  }
}
function tickTimers(g) {
  for (const h of g.party) {
    if (!h.active || h.respawn) continue
    if (h.shieldTicks > 0 && --h.shieldTicks <= 0) h.shield = h.shieldTicks = 0
    if (h.boostTicks > 0 && --h.boostTicks <= 0) h.boost = h.boostTicks = 0
    if (h.hasteTicks > 0 && --h.hasteTicks <= 0) h.haste = h.hasteTicks = 0
  }
  for (const side of [g.units, g.allies])
    for (const u of side) {
      if (u.stun > 0) u.stun--
      if (u.slowTicks > 0 && --u.slowTicks <= 0) u.slowTicks = u.slow = 0
      if (u.vulnTicks > 0 && --u.vulnTicks <= 0) u.vulnTicks = u.vuln = 0
    }
}
export function step(g) {
  if (g.paused || g.reward || g.phase === 'lost') return
  if (!g.party.length) return
  for (const t of g.towers) if (t.building) t.building--
  walk(g)
  if (g.phase === 'plan') {
    for (const h of g.party) if (h.respawn && !--h.respawn) revive(g, h)
    if (g.countdown > 0) g.countdown--
    if (!g.countdown) {
      g.waveStart = g.tick
      g.phase = 'play'
    }
    return
  }
  g.shots = g.shots.filter((s) => --s.life > 0)
  if (g.area === 'ruins') {
    if (!g.cleared) {
      if (g.tick && g.tick % rules.wave.lane.interval === 0)
        for (const h of g.party) h.used = 0
      fireTowers(g)
      for (const h of g.party) fight(g, h)
      fightLane(g)
      tickTimers(g)
    }
    const sector = g.mode === 'journey' ? g.frontier : 1
    if (g.phase === 'lost' || !g.allies.some(u => u.structure === 'Nexus' && u.sector === sector))
      g.phase = 'lost'
    else if (g.cleared) onward(g)
    return
  }
  const wave = currentWave(g)
  const start = sectorStart(g), end = sectorEnd(g)
  if (g.spawned < waveSize(g) && (g.tick - g.waveStart) % wave.interval === 0) {
    const type = wave.pattern[g.spawned % wave.pattern.length]
    const stats = rules.wave.enemies[type]
    const scale = wave.minionScale
    const hp = stats.hp + Math.floor(g.spawned / wave.pattern.length) * wave.growth
    const cycle = ['forest', 'ravine'].includes(g.mode) ? Math.floor(g.wave / waves(g).length) : 0
    const max = Math.max(1, Math.round(hp * scale * (1 + cycle * 0.6)))
    const attack = Math.max(1, Math.round(stats.attack * scale))
    g.units.push({ id: g.tick, type, i: start, to: g.next[start], p: 0, hp: max, max, attack })
    g.spawned++
  }
  for (const u of g.units) {
    if (u.stun > 0) {
      u.moving = false
      continue
    }
    if (engage(g, u)) continue
    if (u.pause) {
      u.pause--
      continue
    }
    u.p += enemy(u).speed * (specialAt(g, u.i)?.speed ?? 1) * slowFactor(u)
    if (u.p >= 1) {
      u.p -= 1
      if (u.to - u.i !== g.next[u.to] - u.to) u.pause = rules.wave.turnPause
      u.i = u.to
      u.to = g.next[u.i]
    }
    if (engage(g, u)) continue
    if (u.i === end) u.reachedKeep = true
    else {
      u.facing = Math.atan2(x(u.to, g.width) - x(u.i, g.width), y(u.to, g.width) - y(u.i, g.width))
      u.moving = true
    }
  }
  g.units = g.units.filter((u) => {
    if (!u.reachedKeep) return true
    g.hp = Math.max(0, g.hp - 1)
    for (const h of g.party) if (h.target === u.id) halt(h)
    return false
  })
  fireTowers(g)
  const down = new Set(g.party.filter((h) => h.respawn))
  for (const u of g.units) {
    if (u.hp <= 0 || u.bite > g.tick || u.stun > 0) continue
    const target = engage(g, u)
    if (!target) continue
    u.bite = g.tick + 20
    hitHero(target, u)
  }
  for (const h of g.party) fight(g, h, down.has(h))
  reap(g)
  tickTimers(g)
  g.tick++
  if (!g.hp) g.phase = 'lost'
  else if (g.spawned === waveSize(g) && !g.units.length) {
    if (g.mode === 'journey' && g.wave + 1 === waves(g).length) onward(g)
    else prepareNextWave(g)
  }
}

function prepareNextWave(g) {
  g.phase = 'plan'
  g.countdown = rules.wave.countdown
  g.wave++
  g.epoch++
  g.spawned = 0
  g.shots = []
  for (const tower of g.towers) tower.ready = g.tick
  for (const h of g.party) {
    h.orders = []
    h.used = h.respawn = 0
    h.ready = g.tick
    h.cool.fill(0)
    if (!h.hp) revive(g, h)
    halt(h)
    h.hp = heroStats(h).hp
    clearBuffs(h)
  }
  for (const u of g.allies) clearStatus(u)
}

function fireTowers(g) {
  for (const t of g.towers) {
    if (t.building || t.ready > g.tick) continue
    const tx = x(t.i, g.width), ty = y(t.i, g.width)
    const u = g.units.find(
      (u) => !u.locked && !u.structure && u.hp > (enemy(u).heroFinish ? 1 : 0) && near(u, tx, ty, range(t, g), g.width),
    )
    if (!u) continue
    const stats = towerStats(t)
    impact(g, u, stats)
    g.shots.push({
      i: t.i,
      color: rules.towers[t.type].color,
      height: { rune: 0.12, deck: 0.49, solid: 1 }[structure(t)],
      radius: stats.radius,
      target: position(u, g.width),
      life: 4,
    })
    t.ready = g.tick + stats.delay
  }
}
