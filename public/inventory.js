import { rules, emptyCooldowns, emptyInventory, normalizeInventory, saveHeroProgress, INVENTORY_SIZE } from './config.js'

// Items live in a 2x2 pack on each named hero, or on the ground as physical
// piles. A ground item keeps its own id so drop, pickup and handover stay
// deterministic across snapshots and checkpoints.
export const PICKUP_RADIUS = 0.75
export const PICKUP_REACH = 1.5
export const GIVE_RANGE = 2
export const DROP_RANGE = 3
export const DROP_LOCK_RADIUS = 1.25

export const isNamedHero = (h) =>
  Number.isInteger(h?.type) && h.type >= 0 && !!rules.loadouts.heroes[h.type]

export function ensureInventory(h) {
  h.inventory = Array.isArray(h.inventory) ? normalizeInventory(h.inventory) : emptyInventory()
  if (!Array.isArray(h.itemCool) || h.itemCool.length !== INVENTORY_SIZE)
    h.itemCool = emptyCooldowns()
  return h.inventory
}

export function itemAt(h, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return null
  const id = h?.inventory?.[slot]
  return Number.isInteger(id) && id > 0 ? rules.loadouts.items[id] ?? null : null
}

export function freeSlot(h) {
  const inventory = ensureInventory(h)
  return inventory.indexOf(null)
}

export function placeItem(h, itemId) {
  if (!(Number.isInteger(itemId) && itemId > 0 && rules.loadouts.items[itemId])) return -1
  const inventory = ensureInventory(h)
  const slot = inventory.indexOf(null)
  if (slot < 0) return -1
  inventory[slot] = itemId
  h.itemCool[slot] = 0
  return slot
}

export function takeItem(h, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return null
  const inventory = ensureInventory(h)
  const id = inventory[slot]
  if (!(Number.isInteger(id) && id > 0)) return null
  inventory[slot] = null
  h.itemCool[slot] = 0
  return id
}

export function ensureGroundItems(g) {
  if (!Array.isArray(g.groundItems)) g.groundItems = []
  if (!Number.isInteger(g.itemSerial) || g.itemSerial < 0) g.itemSerial = 0
  return g.groundItems
}

export function spawnGroundItem(g, itemId, a, b, source) {
  if (!(Number.isInteger(itemId) && itemId > 0 && rules.loadouts.items[itemId])) return null
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const list = ensureGroundItems(g)
  const entry = { id: ++g.itemSerial, item: itemId, a, b }
  if (Number.isInteger(source) && source > 0) {
    entry.source = source
    entry.sourceA = a
    entry.sourceB = b
  }
  list.push(entry)
  return entry
}

export function removeGroundItem(g, entry) {
  const list = ensureGroundItems(g)
  const at = list.indexOf(entry)
  if (at < 0) return false
  list.splice(at, 1)
  return true
}

export function nearbyGiveTargets(g, h) {
  if (!isNamedHero(h) || !h.active || h.respawn || !(h.hp > 0)) return []
  return (g.party ?? []).filter((p) =>
    p !== h && isNamedHero(p) && p.active && !p.respawn && p.hp > 0 &&
    Number.isFinite(p.a) && Number.isFinite(p.b) &&
    Math.hypot(p.a - h.a, p.b - h.b) <= GIVE_RANGE,
  )
}

// Called after walking and exploration. Living named heroes automatically
// pick up ground items they walk over when a slot is free. A dropped item
// ignores its dropper until that player walks away, so dropping never snaps
// straight back into the same slot.
export function updateGroundItems(g) {
  const list = ensureGroundItems(g)
  if (!list.length) return
  for (const h of g.party ?? []) {
    if (!isNamedHero(h) || !h.active || h.respawn || !(h.hp > 0)) continue
    if (!Number.isFinite(h.a) || !Number.isFinite(h.b)) continue
    for (let n = 0; n < list.length; ) {
      const entry = list[n]
      if (entry.source === h.player) {
        const sourceA = Number.isFinite(entry.sourceA) ? entry.sourceA : entry.a
        const sourceB = Number.isFinite(entry.sourceB) ? entry.sourceB : entry.b
        if (Math.hypot(h.a - sourceA, h.b - sourceB) <= DROP_LOCK_RADIUS) {
          n++
          continue
        }
        delete entry.source
        delete entry.sourceA
        delete entry.sourceB
      }
      if (Math.hypot(h.a - entry.a, h.b - entry.b) > PICKUP_RADIUS) {
        n++
        continue
      }
      if (placeItem(h, entry.item) < 0) {
        n++
        continue
      }
      list.splice(n, 1)
      saveHeroProgress(g, h)
    }
  }
}

export function tickItemCooldowns(g) {
  for (const h of g.party ?? []) {
    if (!Array.isArray(h.itemCool) || !h.active || h.respawn) continue
    for (let slot = 0; slot < INVENTORY_SIZE; slot++)
      if (h.itemCool[slot] > 0) h.itemCool[slot]--
  }
}

export function validGroundItems(value) {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  return value.every((entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry) &&
    Number.isInteger(entry.id) && entry.id > 0 && entry.id <= 1e9 &&
    Number.isInteger(entry.item) && entry.item > 0 && entry.item <= 10000 &&
    Number.isFinite(entry.a) && Number.isFinite(entry.b) &&
    (entry.source === undefined || (Number.isInteger(entry.source) && entry.source > 0)) &&
    (entry.sourceA === undefined || Number.isFinite(entry.sourceA)) &&
    (entry.sourceB === undefined || Number.isFinite(entry.sourceB)))
}

// Reconcile saved ground piles with the active catalog. Unknown items are
// dropped and duplicate or missing ids are repaired without touching valid piles.
export function normalizeGroundItems(g) {
  const raw = Array.isArray(g.groundItems) ? g.groundItems : []
  let maxId = Number.isInteger(g.itemSerial) && g.itemSerial >= 0 ? g.itemSerial : 0
  const seen = new Set()
  const list = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const item = entry.item
    if (!Number.isInteger(item) || item <= 0 || !rules.loadouts.items[item]) continue
    if (!Number.isFinite(entry.a) || !Number.isFinite(entry.b)) continue
    let id = entry.id
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) id = ++maxId
    else if (id > maxId) maxId = id
    seen.add(id)
    const clean = { id, item, a: entry.a, b: entry.b }
    if (Number.isInteger(entry.source) && entry.source > 0) {
      clean.source = entry.source
      clean.sourceA = Number.isFinite(entry.sourceA) ? entry.sourceA : entry.a
      clean.sourceB = Number.isFinite(entry.sourceB) ? entry.sourceB : entry.b
    }
    list.push(clean)
  }
  g.groundItems = list
  g.itemSerial = maxId
}

export function remapGroundItems(g, shiftX) {
  for (const entry of g.groundItems ?? []) {
    entry.a += shiftX
    if (Number.isFinite(entry.sourceA)) entry.sourceA += shiftX
  }
}
