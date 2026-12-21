import { x, y, fieldCell, boardHeight, isGreatwood, sectorStart, sectorEnd, greatwoodKeepTile, greatwoodEntryTile, GREATWOOD_ENTRIES } from './world.js'
import { GREATWOOD_MIDPOINT } from './greatwood-map.js'
import { topAt } from './voxel-world.js'
import { walkRoute, closestGround } from './pathing.js'
import { pointOpen, slide } from './navigation.js'
import { rifleRadius, heightOf, eyeOf, respawnTicks, recordDeath, radius } from './camp-map.js'
import { vulnFactor } from './combat.js'
import { creditKill } from './stats.js'
import {
  WEAPONS, starterRangerWeapon, ensureRangerWeapon, refillRangerWeapons,
  zoneDamageFor,
} from './rifle.js'

// Encounter-local Rifleman fillers keep both flag sides at least 5v5. They
// live in the battle store instead of g.party/g.units so they never occupy
// human seats, building shares, progression rewards or wave completion counts.
export const FILLER_MIN_SIDE = 5
const SLOT_SEARCH = 16

function widthOf(g) {
  return g.width ?? 31
}

export function mixedFlagBattle(g) {
  if (!g || g.camp) return false
  if (g.phase === 'lost') return false
  if (isGreatwood(g)) {
    const gw = g.greatwood
    return !!gw && gw.phase === 'opening' && !gw.revealDone && g.phase !== 'lost'
  }
  return !!g.light && ['yard', 'ferry', 'rook'].includes(g.light.location) &&
    g.light.location !== 'timberwatch' && !g.light.flagsLost
}

export function mixedAssignedRiflemen(g, team) {
  return (g.party ?? []).filter(h =>
    h && h.type === 'ranger' && h.active !== false && (h.team ?? 0) === team)
}

export function mixedRedBearers(g) {
  return (g.units ?? []).filter(u => u && u.task === 'bearer' && u.hp > 0)
}

function anchorTile(g, team) {
  if (isGreatwood(g)) {
    return team === 0
      ? greatwoodKeepTile(g)
      : greatwoodEntryTile(g, GREATWOOD_ENTRIES[1])
  }
  return team === 0 ? sectorEnd(g) : sectorStart(g)
}

function occupiedBy(list, a, b, radius = 0.34, ignore) {
  for (const f of list) {
    if (!f || f === ignore || !(f.hp > 0) || f.respawn) continue
    if (!Number.isFinite(f.a) || !Number.isFinite(f.b)) continue
    if (Math.hypot(f.a - a, f.b - b) < radius) return true
  }
  return false
}

function allMixedBodies(g, store) {
  return [...(g.party ?? []), ...(g.units ?? []), ...(g.allies ?? []), ...(store?.fillers ?? [])]
}

// Deterministic collision-checked spawn positions. Slots use a stable ring of
// offsets and grow into a spiral when more fighters than the core slots join.
export function mixedSpawnPosition(g, team, slot, store, ignore) {
  const width = widthOf(g)
  const goal = anchorTile(g, team)
  const paths = walkRoute(g, goal, g.towers ?? [], true)
  const bodies = allMixedBodies(g, store)
  const ga = x(goal, width), gb = y(goal, width)
  const base = Number.isInteger(slot) && slot >= 0 ? slot : 0
  const offsets = []
  // The first ring keeps slots legible around the keep/entry.
  const core = [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, -1], [-1, 1], [1, -1], [1, 1],
    [0, -2], [0, 2], [-2, 0], [2, 0]]
  for (const [da, db] of core) offsets.push([da * (team === 0 ? -1 : 1), db])
  for (let r = 2; r <= 12; r++) {
    for (let da = -r; da <= r; da++) {
      for (const db of [-r, r]) offsets.push([da * (team === 0 ? -1 : 1), db])
    }
    for (let db = -r + 1; db <= r - 1; db++) {
      for (const da of [-r, r]) offsets.push([da * (team === 0 ? -1 : 1), db])
    }
  }
  function candidate(offsetIndex) {
    const [da, db] = offsets[offsetIndex % offsets.length]
    const a = ga + da, b = gb + db
    if (a < 0.5 || a > g.width - 1.5 || b < 0.5 || b > boardHeight(g) - 1.5) return null
    const tile = fieldCell(a, b, width, boardHeight(g))
    if (tile == null || !(paths[tile] >= 0) || !pointOpen(g, paths, a, b)) return null
    if (occupiedBy(bodies, a, b, 0.34, ignore)) return null
    const ground = topAt(g, a, b, rifleRadius)
    if (!Number.isFinite(ground)) return null
    return { a, b, z: ground, i: tile, to: tile }
  }
  // Rotate the core by slot so new slots fan out around the anchor first.
  for (let i = 0; i < offsets.length; i++) {
    const spot = candidate(i + base * 2)
    if (spot) return spot
  }
  // Fallback to the nearest reachable ground to the anchor.
  const [a, b] = closestGround(paths, { a: ga, b: gb }, ga, gb, g)
  const tile = fieldCell(a, b, width, boardHeight(g)) ?? goal
  const z = topAt(g, a, b, rifleRadius)
  return { a, b, z: Number.isFinite(z) ? z : 0, i: tile, to: tile }
}

export function makeMixedFiller(g, store, team, slot) {
  const pos = mixedSpawnPosition(g, team, slot, store)
  const f = {
    id: store.nextFillerId++, filler: true, type: 'ranger', team, slot,
    key: 'f' + team + 's' + slot,
    hp: 100, respawn: 0, hurt: null,
    a: pos.a, b: pos.b, z: pos.z, i: pos.i, to: pos.to,
    vz: 0, grounded: true, yaw: team === 0 ? -Math.PI / 2 : Math.PI / 2, pitch: 0,
    moving: false, crouch: false, slow: false,
    markTicks: 0, markTeam: null, blindTicks: 0, blind: 0,
    respawns: 0, botPreset: null, retire: false,
    nextThink: g.tick ?? 0, plan: null,
  }
  starterRangerWeapon(f)
  ensureRangerWeapon(f)
  store.fillers.push(f)
  return f
}

export function ensureFiller(g, f, store) {
  if (!f || typeof f !== 'object') return f
  if (!f.filler) f.filler = true
  if (f.type !== 'ranger') f.type = 'ranger'
  if (f.team !== 0 && f.team !== 1) f.team = 0
  if (!Number.isInteger(f.slot) || f.slot < 0) f.slot = 0
  f.key = 'f' + f.team + 's' + f.slot
  if (!Number.isInteger(f.id) || f.id < 1) f.id = store.nextFillerId++
  if (!Number.isFinite(f.hp)) f.hp = 100
  if (!Number.isInteger(f.respawn) || f.respawn < 0) f.respawn = 0
  if (typeof f.retire !== 'boolean') f.retire = false
  if (!Number.isInteger(f.respawns) || f.respawns < 0) f.respawns = 0
  if (!Number.isFinite(f.a) || !Number.isFinite(f.b)) {
    const pos = mixedSpawnPosition(g, f.team, f.slot, store, f)
    f.a = pos.a; f.b = pos.b; f.z = pos.z; f.i = pos.i; f.to = pos.to
  }
  if (!Number.isFinite(f.z)) {
    const ground = topAt(g, f.a, f.b, rifleRadius)
    f.z = Number.isFinite(ground) ? ground : 0
  }
  if (!Number.isFinite(f.yaw)) f.yaw = f.team === 0 ? -Math.PI / 2 : Math.PI / 2
  if (!Number.isFinite(f.pitch)) f.pitch = 0
  if (!Number.isInteger(f.i)) f.i = fieldCell(f.a, f.b, widthOf(g), boardHeight(g)) ?? 0
  if (!Number.isInteger(f.to)) f.to = f.i
  if (!Number.isFinite(f.blindTicks)) f.blindTicks = Number.isFinite(f.blind) ? Math.max(0, Math.floor(f.blind)) : 0
  if (!Number.isFinite(f.blind)) f.blind = f.blindTicks
  ensureRangerWeapon(f)
  return f
}

function normalizeFillers(g, store) {
  if (!Array.isArray(store.fillers)) store.fillers = []
  if (!Number.isInteger(store.nextFillerId) || store.nextFillerId < 1) store.nextFillerId = 1
  const seenKeys = new Set(), seenIds = new Set(), keep = []
  for (const raw of store.fillers) {
    if (!raw || typeof raw !== 'object') continue
    const f = ensureFiller(g, raw, store)
    const key = f.key
    if (seenKeys.has(key) || seenIds.has(f.id)) continue
    seenKeys.add(key)
    seenIds.add(f.id)
    if (f.id >= store.nextFillerId) store.nextFillerId = f.id + 1
    keep.push(f)
  }
  store.fillers = keep
}

function usedSlots(g, store, team) {
  const used = new Set()
  for (const h of g.party ?? []) {
    if (!h || h.type !== 'ranger' || (h.team ?? 0) !== team) continue
    const slot = Number.isInteger(h.slot) ? h.slot : Number.isInteger(h.player) ? h.player : null
    if (slot != null) used.add(slot)
  }
  for (const f of store.fillers ?? []) if (f.team === team) used.add(f.slot)
  return used
}

function nextFreeSlot(g, store, team) {
  const used = usedSlots(g, store, team)
  for (let slot = 0; slot < SLOT_SEARCH * 8; slot++) if (!used.has(slot)) return slot
  return used.size + 1
}

function fillerNearSpawn(g, f, team, store) {
  const spot = mixedSpawnPosition(g, team, f.slot, store, f)
  return Number.isFinite(f.a) && Math.hypot(f.a - spot.a, f.b - spot.b) <= 1.5
}

// Reconcile both sides from assigned Riflemen and scripted red bearers.
// Existing fillers are never renumbered; excess fillers retire at a safe
// respawn (or immediately if they are already standing at their spawn).
export function reconcileMixedFillers(g) {
  if (!g) return
  const store = g.camp ?? g.light ?? g.greatwood?.rifle
  if (!store || typeof store !== 'object') return
  normalizeFillers(g, store)
  if (!mixedFlagBattle(g)) {
    store.fillers = []
    return
  }
  const active = g.phase === 'play' || g.phase === 'plan'
  if (!active) {
    if (g.phase === 'lost') store.fillers = []
    return
  }
  const human = [
    mixedAssignedRiflemen(g, 0).length,
    mixedAssignedRiflemen(g, 1).length,
  ]
  // With no assigned Rifleman and no existing encounter squad, ordinary
  // defenses and scripted columns keep their own rosters. Once a flag fight
  // has fielded AI fillers, leaving the Rifleman role still fills to 5v5.
  if (human[0] + human[1] === 0 && store.fillers.length === 0) {
    store.fillers = []
    return
  }
  const target = Math.max(FILLER_MIN_SIDE, human[0], human[1])
  // Existing scripted red bearers already occupy red side slots.
  const redBearers = mixedRedBearers(g).length
  for (const team of [0, 1]) {
    const occupied = team === 0 ? human[0] : human[1] + redBearers
    const fillers = store.fillers.filter(f => f.team === team)
    const total = occupied + fillers.length
    if (total < target) {
      let add = target - total
      while (add-- > 0) makeMixedFiller(g, store, team, nextFreeSlot(g, store, team))
    } else if (total > target) {
      let excess = total - target
      // Prefer retired/respawning/dead or spawn-standing fillers first.
      const candidates = fillers.slice().sort((a, b) => {
        const score = f => (f.retire ? 0 : 2) + (f.respawn > 0 || !(f.hp > 0) ? 1 : 0)
        return score(a) - score(b) || a.slot - b.slot
      })
      for (const f of candidates) {
        if (excess <= 0) break
        if (f.retire) { excess--; continue }
        f.retire = true
        excess--
        // Excess fillers finish their current life and retire on respawn.
      }
    }
  }
}

// A human taking a Rifleman seat replaces one encounter filler and inherits
// its position, health and respawn delay. Gear is never transferred.
export function adoptMixedFiller(g, h) {
  if (!g || !h || h.type !== 'ranger' || g.camp) return false
  const store = g.light ?? g.greatwood?.rifle
  if (!store || !Array.isArray(store.fillers) || !store.fillers.length) return false
  const team = h.team ?? 0
  const fillers = store.fillers.filter(f => f.team === team && !f.retire)
  if (!fillers.length) return false
  const f = fillers.find(u => u.respawn > 0) ?? fillers[0]
  for (const key of ['a', 'b', 'z', 'i', 'to', 'vz', 'grounded', 'yaw', 'pitch',
    'crouch', 'slow', 'moving', 'hurt', 'markTicks', 'markTeam', 'blindTicks', 'blind']) {
    if (f[key] !== undefined) h[key] = f[key]
  }
  h.hp = f.hp
  h.respawn = f.respawn
  h.slot = f.slot
  h.key = f.key
  store.fillers = store.fillers.filter(u => u !== f)
  reconcileMixedFillers(g)
  return true
}

// Mixed side roster counts used by capture and AI.
export function mixedSideFighters(g, team, { alive = true } = {}) {
  const store = g.camp ?? g.light ?? g.greatwood?.rifle
  const out = []
  for (const h of g.party ?? []) {
    if (!h || h.type !== 'ranger' || h.active === false || (h.team ?? 0) !== team) continue
    if (alive && (h.respawn || !(h.hp > 0))) continue
    out.push(h)
  }
  for (const f of store?.fillers ?? []) {
    if (!f || f.retire || f.team !== team) continue
    if (alive && (f.respawn || !(f.hp > 0))) continue
    out.push(f)
  }
  if (team === 1 && alive) out.push(...mixedRedBearers(g))
  return out
}

export function mixedFightersForCapture(g, site, team) {
  const store = g.camp ?? g.light ?? g.greatwood?.rifle
  const inside = u => u && !u.retire && u.hp > 0 && !u.respawn &&
    Math.hypot(u.a - site.a, u.b - site.b) <= radius
  let count = 0
  for (const h of g.party ?? []) {
    if (h && h.type === 'ranger' && h.active !== false && (h.team ?? 0) === team && inside(h)) count++
  }
  for (const f of store?.fillers ?? []) {
    if (f && f.team === team && inside(f)) count++
  }
  if (team === 1) {
    for (const u of g.units ?? []) if (u.task === 'bearer' && inside(u)) count++
  }
  return count
}

// Damage normal mixed units or encounter fillers through one path. Fillers
// have no progression reward, building slot or wave-completion membership.
export function hurtMixedRifleTarget(g, store, target, rawDamage, source = {}) {
  if (!target || !(target.hp > 0) || target.locked || target.warded) return false
  const scaled = Math.max(1, Math.round((rawDamage ?? 1) * vulnFactor(target)))
  target.hp = Math.max(0, target.hp - scaled)
  target.hurt = g.tick ?? g.camp?.time ?? store.time ?? 0
  if (target.hp > 0) return false
  target.respawn = target.filler ? respawnTicks : target.respawn ?? 0
  if (target.filler) {
    target.respawn = respawnTicks
    target.respawnedOnce = true
    recordDeath(store.deaths ??= [], target, store.time ?? g.tick ?? 0, source.zone)
    if (source.player) {
      target.killedBy = { player: source.player, source: source.source ?? 'rifle', zone: source.zone }
      creditKill(g, target, {
        player: source.player, source: source.source ?? 'rifle', zone: source.zone,
        weapon: source.weapon, heroVictim: true,
      })
    }
    return true
  }
  if (target.type === 'ranger') {
    target.respawn = respawnTicks
    recordDeath(store.deaths ??= [], target, store.time ?? g.tick ?? 0, source.zone)
    if (source.player) target.killedBy = { player: source.player, source: source.source ?? 'rifle', zone: source.zone }
  } else {
    target.killedBy = {
      player: source.player, source: source.source ?? 'rifle', zone: source.zone,
    }
  }
  return true
}

export function fillerPresetForSlot(slot) {
  return slot % 2 === 0 ? 'ak' : 'pump'
}

export function applyBotPreset(f, { afterRespawn = false } = {}) {
  if (!f) return
  ensureRangerWeapon(f)
  if (!f.botPreset) f.botPreset = afterRespawn ? fillerPresetForSlot(f.slot ?? 0) : null
  else if (afterRespawn && f.botPreset === 'pistol') f.botPreset = fillerPresetForSlot(f.slot ?? 0)
  const preset = f.botPreset
  if (preset === 'ak' || preset === 'pump') {
    if (f.primary !== preset) {
      f.primary = preset
      f.ammoByGun[preset] = WEAPONS[preset].magazine
    }
    f.weapon = preset
    f.lastWeapon = preset
  } else if (!f.primary) {
    f.weapon = 'pistol'
    f.lastWeapon = 'pistol'
  }
  ensureRangerWeapon(f)
}

export function isNearFriendlySpawn(g, h) {
  if (!h || h.type !== 'ranger') return false
  const team = h.team ?? 0
  if (g.camp) {
    const sign = team ? -1 : 1
    const a = 30.5 + 25.5 * sign, b = 10
    return Math.hypot((h.a ?? 0) - a, (h.b ?? 0) - b) <= 6.5
  }
  const store = g.light ?? g.greatwood?.rifle
  const goal = anchorTile(g, team)
  const ga = x(goal, widthOf(g)), gb = y(goal, widthOf(g))
  return Math.hypot((h.a ?? 0) - ga, (h.b ?? 0) - gb) <= 7
}

export { slide, eyeOf, heightOf }
