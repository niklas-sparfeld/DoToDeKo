// Server-resolved shovel actions. A completed swing carries only the actor and
// mode; the server derives the soil hit from the actor's current aim,
// reach and occlusion, then rechecks legality against the committed ground.
import { W, H, mapAt, localTile, position } from './world.js'
import { eyeOf, rifleRadius } from './camp-map.js'
import { raycast } from './voxel-world.js'
import { shovelAllowed, isSprengplatz } from './world-policy.js'
import { MAX_SOIL_DEPTH, soilColumnDepth, setSoilColumns } from './soil-ground.js'
import { valueNoise2 } from './noise.js'
import {
  soilStoreOf, soilGroundOf, soilProtected, soilFoundationsOf, soilStaticVolumeOf,
  soilMaxDepthOf, soilConstructionBlocked, commitSoilProposal, isSoilWorld, applyRangeWorldBatch,
} from './range-terrain.js'
import { flushRangeImpacts } from './range-impact.js'
import { pushNotice } from './notices.js'

export const SHOVEL_REACH = 2.2
export const SHOVEL_HINTS = Object.freeze({
  dig: 'Graben', fill: 'Auffüllen', blocked: 'Weg versperrt',
})
const SHOVEL_DIG_STAGES = [2, 4, 5, 6, 7, MAX_SOIL_DEPTH]
const BRUSH_RADIUS = 0.62

export function nextDigDepth(depth) {
  return SHOVEL_DIG_STAGES.find(stage => stage > depth) ?? MAX_SOIL_DEPTH
}

export function shovelReady(g, actor) {
  return !!actor && actor.type === 'ranger' && actor.weapon === 'shovel' &&
    actor.hp > 0 && !actor.respawn && shovelAllowed(g)
}

export function queueShovelSwing(g, actor, mode = 'dig', tick = 0) {
  if (!shovelReady(g, actor)) return false
  const store = soilStoreOf(g)
  if (!store) return false
  const list = Array.isArray(store.pendingSwings) ? store.pendingSwings : (store.pendingSwings = [])
  const key = actor.player ? 'p' + actor.player : 't' + (actor.team ?? 0) + 's' + (actor.slot ?? 0)
  if (list.some(entry => entry.key === key && entry.tick === tick)) return false
  list.push({
    key, player: actor.player ?? 0, mode: mode === 'fill' ? 'fill' : 'dig', tick,
    generation: store.generation ?? 1,
  })
  return true
}

function rayTarget(g, actor) {
  if (!actor || !Number.isFinite(actor.a) || !Number.isFinite(actor.b) || !Number.isFinite(actor.yaw) ||
      !Number.isFinite(actor.pitch)) return null
  const from = { a: actor.a, b: actor.b, z: (Number.isFinite(actor.z) ? actor.z : 0) + eyeOf(actor) }
  const cos = Math.cos(actor.pitch)
  const dir = {
    a: Math.sin(actor.yaw) * cos,
    b: -Math.cos(actor.yaw) * cos,
    z: Math.sin(actor.pitch),
  }
  const to = {
    a: from.a + dir.a * SHOVEL_REACH,
    b: from.b + dir.b * SHOVEL_REACH,
    z: from.z + dir.z * SHOVEL_REACH,
  }
  const query = {}
  const fraction = raycast(g, from, to, query)
  if (!(fraction < 1)) return { blocked: 'reach' }
  // The first visible hit must be natural soil, never a rigid wall, tree,
  // building, target or the out-of-bounds shell.
  if (query.outOfBounds || query.owner || query.ownerId || query.localCell) return { blocked: 'rigid' }
  // Step just into the struck column, including when aiming at a cut wall.
  const inside = fraction + 1e-6
  const hit = {
    a: from.a + (to.a - from.a) * inside,
    b: from.b + (to.b - from.b) * inside,
  }
  const width = g.width ?? W
  const col = Math.floor(hit.a + 0.5), row = Math.floor(hit.b + 0.5)
  if (col < 0 || col >= width || row < 0 || row >= H) return { blocked: 'edge' }
  const index = row * width + col
  if (Math.hypot(col - actor.a, row - actor.b) > SHOVEL_REACH + 0.75) return { blocked: 'reach' }
  return { index, col, row, hit }
}

function bodyOccupies(g, col, row) {
  const width = g.width ?? W
  const radius = rifleRadius
  const check = actor => {
    if (!actor || actor.structure || !(actor.hp > 0) || actor.respawn) return false
    let a = actor.a, b = actor.b
    if ((!Number.isFinite(a) || !Number.isFinite(b)) && Number.isInteger(actor.i)) {
      ;[a, b] = position(actor, width)
    }
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false
    const dx = Math.max(0, Math.abs(a - col) - 0.5)
    const dy = Math.max(0, Math.abs(b - row) - 0.5)
    return dx * dx + dy * dy < radius * radius
  }
  for (const list of [g.party, g.units, g.allies, g.trench?.fillers]) {
    if (!Array.isArray(list)) continue
    for (const actor of list) if (check(actor)) return true
  }
  return false
}

function soilTileEditable(g, col, row) {
  const width = g.width ?? W
  if (col < 0 || col >= width || row < 0 || row >= H) return false
  const index = row * width + col
  if (soilProtected(g, col, row) || soilStaticVolumeOf(g).has(index)) return false
  if (isSprengplatz(g)) {
    if (soilFoundationsOf(g).has(index) || g.structureState?.partsAt?.(col, row)?.length) return false
  } else {
    const map = mapAt(g, index)
    if (map?.tree?.[localTile(g, index)]) return false
  }
  return !soilConstructionBlocked(g, index)
}

function digSoil(g, state, candidate, target, dirty) {
  const { col, row, index, hit } = target
  const width = g.width ?? W
  const column = Math.floor((hit.b - row + 0.5) * 32) * 32 + Math.floor((hit.a - col + 0.5) * 32)
  const current = soilColumnDepth(state, index, column)
  const stage = Math.min(soilMaxDepthOf(g), nextDigDepth(current))
  if (stage <= current) return false
  // The broad floor lets repeated swings form a trench. A narrow, irregular
  // bank blends one cut into the next across tile seams.
  const extent = BRUSH_RADIUS + 0.045
  let changed = false
  for (let b = Math.floor(hit.b - extent + 0.5); b <= Math.floor(hit.b + extent + 0.5); b++) {
    for (let a = Math.floor(hit.a - extent + 0.5); a <= Math.floor(hit.a + extent + 0.5); a++) {
      if (!soilTileEditable(g, a, b)) continue
      const tile = b * width + a
      const columns = new Uint8Array(1024)
      let edited = false
      for (let i = 0; i < columns.length; i++) {
        const u = a + ((i % 32) - 15.5) / 32
        const v = b + ((i >> 5) - 15.5) / 32
        const old = soilColumnDepth(candidate, tile, i)
        const distance = Math.hypot(u - hit.a, v - hit.b)
        let depth = old
        if (distance < extent) {
          const rim = BRUSH_RADIUS + (valueNoise2(0x73706164, u * 5, v * 5) * 2 - 1) * 0.045
          const taper = Math.max(0, Math.min(1, (rim - distance) / 0.15))
          depth = Math.max(old, Math.ceil(stage * taper))
        }
        columns[i] = depth
        if (depth !== old) edited = true
      }
      if (!edited) continue
      setSoilColumns(candidate, tile, columns)
      dirty.add(tile)
      changed = true
    }
  }
  return changed
}

function fillSoil(state, index) {
  const columns = new Uint8Array(1024)
  for (let i = 0; i < columns.length; i++) columns[i] = Math.floor(soilColumnDepth(state, index, i) / 3)
  return setSoilColumns(state, index, columns)
}

function recordSoilEvent(g, event) {
  const store = soilStoreOf(g)
  if (!store) return
  const list = Array.isArray(store.soilEvents) ? store.soilEvents : (store.soilEvents = [])
  list.push({ ...event, tick: store.time })
  if (list.length > 32) list.splice(0, list.length - 32)
}

function blockedNotice(g, player, reason) {
  pushNotice(g, {
    kind: 'shovel', player, text: reason, code: 'shovelBlocked',
  })
}

// Process completed swings after the tick's impact batch. Stable player order
// means simultaneous edits are deterministic; one edit per tile per tick keeps
// duplicate input or a second player from skipping a digging stage.
export function applySoilSwings(g, tick = g.tick ?? 0) {
  const store = soilStoreOf(g)
  if (!store) return { changed: false, rejected: null, results: [] }
  const pending = Array.isArray(store.pendingSwings) ? store.pendingSwings.slice() : []
  store.pendingSwings = []
  if (!pending.length) return { changed: false, rejected: null, results: [] }
  if (!shovelAllowed(g)) return { changed: false, rejected: 'permission', results: [] }
  const state = soilGroundOf(g)
  if (!state) return { changed: false, rejected: 'state', results: [] }
  const candidate = {
    ...state,
    depths: new Map(state.depths),
    relief: new Map(state.relief),
  }
  const generation = store.generation ?? 1
  const ordered = pending
    .filter(entry => entry && entry.tick === tick && (entry.generation ?? generation) === generation)
    .sort((a, b) => (a.player ?? 0) - (b.player ?? 0) || String(a.key).localeCompare(String(b.key)))
  const edited = new Set()
  const dirty = new Set()
  const results = []
  for (const entry of ordered) {
    const actor = (g.party ?? []).find(h => h?.type === 'ranger' &&
      ((entry.player && h.player === entry.player) || ('p' + h.player) === entry.key))
    if (!shovelReady(g, actor) || actor.weapon !== 'shovel') continue
    const mode = entry.mode === 'fill' ? 'fill' : 'dig'
    const target = rayTarget(g, actor)
    if (!target || target.blocked) {
      const reason = SHOVEL_HINTS.blocked
      results.push({ key: entry.key, mode, blocked: true, reason })
      recordSoilEvent(g, { tick, player: entry.player ?? 0, mode, blocked: true, reason })
      blockedNotice(g, entry.player ?? 0, reason)
      continue
    }
    const { index, col, row } = target
    if (edited.has(index)) {
      results.push({ key: entry.key, mode, index, col, row, skipped: true })
      continue
    }
    const current = candidate.depths.get(index) ?? 0
    const legal = soilTileEditable(g, col, row)
    let changed = false
    if (legal && mode === 'dig') changed = digSoil(g, state, candidate, target, dirty)
    if (legal && mode === 'fill' && current > 0 && !bodyOccupies(g, col, row)) {
      fillSoil(candidate, index)
      dirty.add(index)
      changed = true
    }
    if (!changed) {
      const reason = SHOVEL_HINTS.blocked
      results.push({ key: entry.key, mode, index, col, row, blocked: true, reason })
      recordSoilEvent(g, { tick, player: entry.player ?? 0, mode, index, col, row, blocked: true, reason })
      blockedNotice(g, entry.player ?? 0, reason)
      continue
    }
    const depth = candidate.depths.get(index) ?? 0
    edited.add(index)
    results.push({
      key: entry.key, mode, index, col, row, blocked: false,
      depth, previous: current, stage: mode === 'dig' ? depth : current - depth,
    })
  }
  if (!edited.size) return { changed: false, rejected: null, results }
  const commit = commitSoilProposal(g, {
    changed: true,
    depths: candidate.depths,
    relief: candidate.relief,
    dirtyTiles: [...dirty].sort((a, b) => a - b),
  })
  if (!commit.changed) {
    for (const result of results) {
      if (!result.blocked && result.depth !== undefined) {
        result.blocked = true
        result.reason = SHOVEL_HINTS.blocked
        const player = ordered.find(e => e.key === result.key).player
        recordSoilEvent(g, { player, mode: result.mode, index: result.index, blocked: true, reason: result.reason })
        blockedNotice(g, player, result.reason)
      }
    }
    return { changed: false, rejected: commit.rejected, results, terrain: commit }
  }
  for (const result of results) {
    if (result.blocked || result.depth === undefined) continue
    recordSoilEvent(g, {
      tick, player: (pending.find(e => e.key === result.key)?.player) ?? 0,
      mode: result.mode, index: result.index, col: result.col, row: result.row,
      depth: result.depth, previous: result.previous, blocked: false,
    })
  }
  return { changed: true, rejected: null, results, terrain: commit }
}

export function stepSoilWorld(g) {
  const batch = flushRangeImpacts(g)
  if (batch) applyRangeWorldBatch(g, batch)
  return applySoilSwings(g, g.tick ?? 0)
}
