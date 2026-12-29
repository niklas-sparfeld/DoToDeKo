import { rules, normalizeInventory } from './config.js'
import { normalizeGroundItems, spawnGroundItem } from './inventory.js'
import { ensureExploration } from './explore.js'
import {
  W, H, boardTiles, isGreatwood, areaAt, sectorStart, sectorEnd, localTile, sectorOf,
  lanePath, x, y, fieldCell,
} from './world.js'
import { refreshRaiderRoute, walkRoute, closestGround } from './pathing.js'
import { pointOpen } from './navigation.js'
import { WORKER, BLUEPRINT } from './builders.js'
import { characterAvailable } from './expedition.js'
import { isRecord, isTile } from './save-validation.js'
import { isSprengplatz, isTrenchworks } from './world-policy.js'

const BRANCH_SAVE_KEYS = ['greatwood', 'threeWatches', 'forkedPath', 'ironwood', 'gatheringStorm']

// Drop retired parked-battle snapshots and collapse the old gate record to the
// boolean "Camp road open" marker when loading older saves.
export function stripLegacySaveFields(state, depth = 0) {
  if (!isRecord(state) || depth > 16) return
  for (const key of BRANCH_SAVE_KEYS) {
    const meta = state[key]
    if (isRecord(meta)) delete meta.parked
  }
  if (isRecord(state.gates)) state.gates = true
  if (isRecord(state.savedCamp)) stripLegacySaveFields(state.savedCamp, depth + 1)
}

export function sanitizeCatalogState(g) {
  if (Array.isArray(g.towers)) {
    const towers = []
    let dropped = false
    const tiles = boardTiles(g)
    if (!Number.isInteger(g.towerSerial) || g.towerSerial < 0) g.towerSerial = 0
    for (const t of g.towers) {
      // Retire the old flag-reward signal towers; Halyards flags raise barricades only.
      if (isRecord(t) && t.fixed && t.signal) {
        dropped = true
        continue
      }
      if (!isRecord(t) || !isTile(t.i, tiles) || !Number.isInteger(t.type) || !rules.towers[t.type]) {
        dropped = true
        continue
      }
      const levels = rules.towers[t.type].levels
      const previous = t.level
      let branchDropped = false
      if (!Number.isInteger(t.level) || t.level < 0) t.level = 0
      if (t.level >= levels.length) t.level = levels.length - 1
      const branches = rules.towers[t.type].branches
      if (t.branch !== undefined) {
        const branch = branches?.find(entry => entry.id === t.branch)
        if (!branch || t.level + 1 < levels.length) {
          delete t.branch
          branchDropped = true
        } else t.level = levels.length - 1
      }
      if (t.priority !== undefined && !['first', 'strongest', 'weakest', 'support'].includes(t.priority))
        delete t.priority
      if (t.borrowed !== undefined && typeof t.borrowed !== 'boolean') delete t.borrowed
      if (t.weapon !== undefined && (!Number.isInteger(t.weapon) || t.weapon <= 0)) {
        delete t.weapon
        delete t.weaponReady
      }
      if (t.weaponReady !== undefined && !Number.isFinite(t.weaponReady)) delete t.weaponReady
      if (previous !== t.level || branchDropped || !Number.isFinite(t.spent)) {
        const branch = t.branch && branches?.find(entry => entry.id === t.branch)
        t.spent = levels.slice(0, t.level + 1).reduce((sum, level) => sum + level.cost, 0) +
          (branch?.cost ?? 0)
      }
      if (!Number.isInteger(t.owner) || t.owner <= 0) delete t.owner
      if (!Number.isInteger(t.id) || t.id <= 0) t.id = ++g.towerSerial
      else if (t.id > g.towerSerial) g.towerSerial = t.id
      if (t.epoch !== undefined && !Number.isInteger(t.epoch)) t.epoch = g.epoch
      if (!Number.isFinite(t.ready)) t.ready = g.tick
      if (!(Number.isFinite(t.max) && t.max > 0)) t.max = rules.wave.towerHealth
      if (!(Number.isFinite(t.hp) && t.hp >= 0)) t.hp = t.max
      if (t.hp > t.max) t.hp = t.max
      if (t.robot !== undefined && typeof t.robot !== 'boolean') delete t.robot
      towers.push(t)
    }
    g.towers = towers
    if (dropped) refreshRaiderRoute(g)
  }
  if (Array.isArray(g.party)) {
    g.party = g.party.filter(p => {
      if (!isRecord(p)) return false
      delete p.blueprintMove
      if (p.type === 'ranger') return isGreatwood(g) || !!g.camp || isSprengplatz(g) || isTrenchworks(g) || !!g.light && characterAvailable(g, p.type)
      if (p.type === WORKER) return characterAvailable(g, WORKER)
      if (p.type === BLUEPRINT) return g.blueprint === true && characterAvailable(g, BLUEPRINT)
      return Number.isInteger(p.type) && p.type >= 0 && !!rules.loadouts.heroes[p.type] &&
        characterAvailable(g, p.type)
    })
    for (const p of g.party) {
      if (p.type === 'ranger') continue
      if (Array.isArray(p.inventory)) p.inventory = normalizeInventory(p.inventory)
      if (!Array.isArray(p.cool) || p.cool.length !== 4 || !p.cool.every(Number.isFinite))
        p.cool = [0, 0, 0, 0]
      if (!Array.isArray(p.orders)) p.orders = []
      if (!isRecord(p.learned)) p.learned = {}
      if (p.windup != null &&
          (!isRecord(p.windup) || !Number.isInteger(p.windup.target) || !Number.isFinite(p.windup.at)))
        p.windup = null
    }
  }
}

export function normalizeBlueprintState(g) {
  if (g.blueprint === true) g.blueprint = true
  else delete g.blueprint
  if (!Number.isInteger(g.blueprintSerial) || g.blueprintSerial < 0) g.blueprintSerial = 0
  if (!Number.isInteger(g.blueprintBatchSerial) || g.blueprintBatchSerial < 0) g.blueprintBatchSerial = 0
  g.blueprintRequests = Array.isArray(g.blueprintRequests)
    ? g.blueprintRequests.filter(v => typeof v === 'string').slice(-128)
    : []
  const tiles = boardTiles(g)
  const owners = new Set((g.party ?? []).filter(p => p.type === BLUEPRINT).map(p => p.player))
  const seenIds = new Set(), seenTiles = new Set()
  const jobs = []
  for (const raw of Array.isArray(g.blueprintJobs) ? g.blueprintJobs : []) {
    if (!isRecord(raw) || !Number.isInteger(raw.id) || raw.id <= 0 ||
        !Number.isInteger(raw.batch) || raw.batch <= 0 ||
        !owners.has(raw.player) || !isTile(raw.i, tiles) || seenIds.has(raw.id) || seenTiles.has(raw.i) ||
        !Number.isInteger(raw.type) || !rules.towers[raw.type] ||
        g.towers.some(t => t.i === raw.i)) continue
    seenIds.add(raw.id)
    seenTiles.add(raw.i)
    if (raw.id > g.blueprintSerial) g.blueprintSerial = raw.id
    if (raw.batch > g.blueprintBatchSerial) g.blueprintBatchSerial = raw.batch
    jobs.push({ id: raw.id, batch: raw.batch, player: raw.player, i: raw.i, type: raw.type,
      ...(isTile(raw.goal, tiles) ? { goal: raw.goal } : {}),
      kind: 'blueprint', planned: true, request: typeof raw.request === 'string' ? raw.request.slice(0, 80) : '' })
  }
  g.blueprintJobs = jobs
}

export function clearLegacyBuilds(g) {
  delete g.placements
  for (const h of g.party) delete h.used
}

// Old runs picked one of three relics after each frontier. Preserve those
// bonuses as legacy exploration finds when loading an older snapshot.
export function migrateLegacyRelics(g) {
  if (Array.isArray(g.relics)) {
    ensureExploration(g)
    const ids = ['clockwork', 'quickdraw', 'prospector']
    g.relics.forEach((count, slot) => {
      if (!Number.isInteger(count) || count <= 0) return
      for (let n = 0; n < count; n++)
        g.exploration.found.push({ site: 'legacy-' + slot + '-' + n, treasure: ids[slot] })
    })
    delete g.relics
  }
  delete g.reward
  ensureExploration(g)
}


export function restoreRavines(world) {
  if (world.mode !== 'journey' && world.area !== 'ravine') return
  const journey = world.mode === 'journey'
  const last = journey ? world.frontier : world.depth
  for (let depth = journey ? 1 : last; depth <= last; depth++) {
    if (world.savedLanes?.[depth]) continue
    if (journey && areaAt(depth, world) !== 'ravine') continue
    const reverse = journey && depth < world.frontier
    const start = sectorStart(world, depth), end = sectorEnd(world, depth)
    const goal = reverse ? start : end
    const path = []
    let at = reverse ? end : start
    while (at >= 0 && at < world.next.length && path.length < W * H) {
      if (journey && sectorOf(world, at) !== depth) break
      path.push(localTile(world, at))
      if (at === goal) {
        if (reverse) path.reverse()
        const current = lanePath(world.seed, 'ravine', depth)
        if (path.length !== current.length || path.some((id, i) => id !== current[i])) {
          world.savedLanes ??= {}
          world.savedLanes[depth] = path
        }
        break
      }
      at = world.next[at]
    }
  }
}

export function migrateLegacyLoot(g) {
  normalizeGroundItems(g)
  const found = g.exploration?.found
  if (!Array.isArray(found)) return
  const held = new Set()
  for (const entry of Object.values(g.heroProgress ?? {}))
    for (const id of entry?.inventory ?? []) if (Number.isInteger(id)) held.add(id)
  for (const entry of g.groundItems) held.add(entry.item)
  const end = sectorEnd(g)
  for (const entry of found) {
    const treasure = rules.exploration?.treasures?.[entry?.treasure]
    if (treasure?.kind !== 'item') continue
    const id = treasure.item
    if (!(Number.isInteger(id) && id > 0 && rules.loadouts.items[id]) || held.has(id)) continue
    held.add(id)
    spawnGroundItem(g, id, x(end, g.width), y(end, g.width))
  }
}

export function normalizeMoveState(g) {
  g.combatMoveUsed = g.combatMoveUsed === true
  if (!g.towerMove) {
    g.towerMove = null
    return
  }
  const move = g.towerMove
  const tower = g.towers?.find(t => t.id === move.id)
  const owner = g.party?.find(p => p.player === move.player && p.type === WORKER)
  const hasOrder = owner?.orders?.some(o => o.kind === 'relocate' && o.id === move.id)
  if (!tower || tower.i !== move.from || !owner || !hasOrder) g.towerMove = null
  else move.stage = move.stage === 'carry' ? 'carry' : 'approach'
}

// Legacy lanes spawned creeps inside a Nexus. Old orders may also end
// inside a newly solid post. Only move bodies whose position is invalid.
export function restoreWalkers(g) {
  let paths
  for (const u of [...g.party, ...g.units, ...g.allies]) {
    if (u.structure || u.respawn || u.type === 'ranger' ||
        !Number.isFinite(u.a) || !Number.isFinite(u.b)) continue
    paths ??= walkRoute(g)
    if (!pointOpen(g, paths, u.a, u.b)) {
      const [a,b] = closestGround(paths, u, u.a, u.b, g)
      u.a = a
      u.b = b
      u.i = u.to = fieldCell(a,b,g.width)
    }
    if (u.destination && !pointOpen(g, paths, ...u.destination))
      u.destination = closestGround(paths, u, ...u.destination, g)
  }
}
