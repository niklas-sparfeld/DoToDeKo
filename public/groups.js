// Local builder control groups. Groups hold only the player's own worker and
// manageable tower identities, and resolve live members when recalled.
import { sameTower } from './selection.js'
import { WORKER } from './builders.js'

export const GROUP_DIGITS = '0123456789'

function towerRef(tower) {
  return {
    id: tower.id ?? null,
    i: tower.i,
    type: tower.type,
    level: tower.level ?? 0,
  }
}

function sameStoredTower(a, b) {
  if (!a || !b) return false
  if (a.id != null && b.id != null) return a.id === b.id
  return a.i === b.i && a.type === b.type
}

function cloneGroups(groups) {
  const out = {}
  if (!groups || typeof groups !== 'object') return out
  for (const [digit, group] of Object.entries(groups)) {
    if (!GROUP_DIGITS.includes(digit) || !group) continue
    out[digit] = {
      ...(group.barracks && { barracks: true }),
      worker: Number.isInteger(group.worker) ? group.worker : null,
      towers: Array.isArray(group.towers) ? group.towers.map(towerRef) : [],
    }
  }
  return out
}

export function createGroups() {
  return {}
}

export function selectionGroup(selection, seat) {
  if (!selection) return null
  if (selection.kind === 'barracks') return { barracks: true, towers: [], worker: null }
  if (selection.kind === 'worker') {
    const worker = Number.isInteger(selection.worker) ? selection.worker : seat
    return Number.isInteger(worker) ? { worker, towers: [] } : null
  }
  if (selection.kind === 'towers' && Array.isArray(selection.towers) && selection.towers.length) {
    return { worker: null, towers: selection.towers.map(towerRef) }
  }
  return null
}

export function storeGroup(groups, digit, selection, { seat = null, add = false } = {}) {
  const key = String(digit)
  const next = cloneGroups(groups)
  if (!GROUP_DIGITS.includes(key)) return { groups: next, changed: false }
  const incoming = selectionGroup(selection, seat)
  if (!incoming) return { groups: next, changed: false }
  if (!add || incoming.barracks || next[key]?.barracks) {
    next[key] = incoming
    return { groups: next, changed: true }
  }
  const existing = next[key] ?? { worker: null, towers: [] }
  const towers = [...existing.towers]
  for (const tower of incoming.towers) {
    const index = towers.findIndex(candidate => sameStoredTower(candidate, tower))
    if (index >= 0) towers[index] = tower
    else towers.push(tower)
  }
  next[key] = {
    worker: incoming.worker ?? existing.worker ?? null,
    towers,
  }
  return { groups: next, changed: true }
}

export function resolveGroup(group, g, seat) {
  if (!group) return null
  if (group.barracks) return g?.maul ? group : null
  let worker = null
  if (Number.isInteger(group.worker)) {
    const own = g?.party?.find(p => p.player === seat)
    if (own && !own.remembered && own.type === WORKER && own.active) worker = seat
  }
  const towers = []
  const seen = new Set()
  for (const ref of group.towers ?? []) {
    const live = g?.towers?.find(t => sameTower(ref, t))
    if (!live || live.remembered) continue
    const key = live.id != null ? 'id:' + live.id : `tile:${live.i}:${live.type}:${live.level ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    towers.push(live)
  }
  if (worker == null && !towers.length) return null
  return { worker, towers }
}

export function towerTypes(towers) {
  const seen = new Set()
  const types = []
  for (const tower of towers ?? []) {
    if (seen.has(tower.type)) continue
    seen.add(tower.type)
    types.push(tower.type)
  }
  return types
}

export function cycleSubgroup(towers, activeType = null) {
  const types = towerTypes(towers)
  if (types.length < 2) return activeType != null && types.includes(activeType) ? activeType : types[0] ?? null
  const index = types.indexOf(activeType)
  if (index < 0) return types[0]
  return types[(index + 1) % types.length]
}

export function scopedTowers(towers, activeType = null, scope = false) {
  if (!scope || activeType == null) return [...(towers ?? [])]
  return (towers ?? []).filter(tower => tower.type === activeType)
}
