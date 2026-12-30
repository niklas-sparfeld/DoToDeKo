// Local command selection and projected hit-box helpers. Selection is local UI
// state and never grants authority over another player's character.
import { x, y, isForestBoard } from './world.js'
import { isAct1, act1Battlefield, act1OldTower } from './act1.js'
import { WORKER } from './builders.js'
import { isVisible } from './explore.js'

export const SELECTION = Object.freeze({
  BARRACKS: 'barracks',
  WORKER: 'worker',
  TOWERS: 'towers',
  INSPECT: 'inspect',
  TOWER_INSPECT: 'towerInspect',
  NONE: 'none',
})

export function createSelection(kind = SELECTION.NONE, fields = {}) {
  return {
    kind,
    worker: kind === SELECTION.WORKER ? fields.worker ?? null : null,
    towers: kind === SELECTION.TOWERS ? [...(fields.towers ?? [])] : [],
    inspectId: kind === SELECTION.INSPECT || kind === SELECTION.TOWER_INSPECT ? fields.inspectId ?? null : null,
  }
}

export const workerSelection = worker => createSelection(SELECTION.WORKER, { worker })
export const towerSelection = towers => createSelection(SELECTION.TOWERS, { towers })
export const inspectSelection = inspectId => createSelection(SELECTION.INSPECT, { inspectId })
export const towerInspectSelection = inspectId => createSelection(SELECTION.TOWER_INSPECT, { inspectId })
export const noneSelection = () => createSelection(SELECTION.NONE)

export function sameTower(selected, live) {
  if (!selected || !live) return false
  // New towers carry a stable instance id so a sold and rebuilt tower on the
  // same tile is never mistaken for the old selection.
  if (selected.id != null || live.id != null) {
    if (selected.id == null || live.id == null) return false
    return selected.id === live.id
  }
  return selected.i === live.i && selected.type === live.type &&
    (selected.level ?? 0) === (live.level ?? 0)
}

export function reconcileSelection(selection, g, seat) {
  if (!g || !selection) return noneSelection()
  if (selection.kind === SELECTION.BARRACKS && g.maul && !g.maul.result) return selection
  if (selection.kind === SELECTION.WORKER) {
    const own = g.party?.find(p => p.player === seat)
    if (!own || own.type !== WORKER || !own.active) return noneSelection()
    return workerSelection(seat)
  }
  if (selection.kind === SELECTION.TOWERS) {
    const towers = []
    const seen = new Set()
    for (const old of selection.towers ?? []) {
      const live = g.towers?.find(t => sameTower(old, t))
      if (!live) continue
      const key = live.id != null ? 'id:' + live.id : `tile:${live.i}:${live.type}:${live.level ?? 0}`
      if (seen.has(key)) continue
      seen.add(key)
      towers.push(live)
    }
    return towers.length ? towerSelection(towers) : noneSelection()
  }
  if (selection.kind === SELECTION.INSPECT) {
    const unit = g.units?.find(u => u.id === selection.inspectId && u.hp > 0)
    const seen = unit && (!isForestBoard(g) || isVisible(g, unit.i))
    return seen ? inspectSelection(selection.inspectId) : noneSelection()
  }
  if (selection.kind === SELECTION.TOWER_INSPECT) {
    const tower = g.towers?.find(t => t.id === selection.inspectId)
    return tower ? towerInspectSelection(selection.inspectId) : noneSelection()
  }
  return noneSelection()
}

export function builderCommandFocus(selection) {
  return selection?.kind === SELECTION.WORKER
}

export function manageableTower(g, tower) {
  if (!tower || tower.fixed) return false
  if (isAct1(g)) return act1Battlefield(g) && !act1OldTower(g, tower)
  return true
}

// Project a world position into viewport CSS pixels using the camera transform.
export function screenPoint(view, u, v, h = 0) {
  const [a, b] = view.project(u, v, h)
  return [view.w / 2 + (a - view.a) * view.z, view.h / 2 + (b - view.b) * view.z]
}

export function towerScreenPoint(tower, g, view) {
  return screenPoint(view, x(tower.i, g.width), y(tower.i, g.width))
}

export function onScreen(point, view, margin = 0, rect = null) {
  if (!point || !view) return false
  const left = rect?.left ?? 0, top = rect?.top ?? 0
  const right = rect?.right ?? view.w, bottom = rect?.bottom ?? view.h
  return point[0] >= left + margin && point[0] <= right - margin &&
    point[1] >= top + margin && point[1] <= bottom - margin
}

export function towerOnScreen(tower, g, view, margin = 0) {
  return onScreen(towerScreenPoint(tower, g, view), view, margin)
}

export function visibleTowersOfType(g, type, view, margin = 0) {
  return (g.towers ?? []).filter(t => t.type === type && towerOnScreen(t, g, view, margin))
}

export function boxFromPoints(list) {
  const xs = list.map(p => p[0]), ys = list.map(p => p[1])
  return {
    left: Math.min(...xs), right: Math.max(...xs),
    top: Math.min(...ys), bottom: Math.max(...ys),
  }
}

export function pointInBox(point, box, slop = 0) {
  return !!point && point[0] >= box.left - slop && point[0] <= box.right + slop &&
    point[1] >= box.top - slop && point[1] <= box.bottom + slop
}

export function workerInBox(worker, box, view, slop = 12) {
  if (!worker?.active || worker.respawn) return false
  const point = screenPoint(view, worker.a, worker.b, 0.4)
  return pointInBox(point, box, slop)
}

export function towersInBox(g, box, view, slop = 4) {
  return (g.towers ?? []).filter(t =>
    manageableTower(g, t) && pointInBox(towerScreenPoint(t, g, view), box, slop))
}

// Resolve a marquee/shift box. Prefer the player's own worker in a mixed box,
// otherwise collect manageable towers. Shift removes the last member to none.
export function boxSelection(selection, { worker = false, towers = [], shift = false } = {}) {
  const current = selection ?? noneSelection()
  if (worker) {
    if (shift && current.kind === SELECTION.WORKER) return noneSelection()
    return workerSelection(typeof worker === 'number' ? worker : current.worker ?? null)
  }
  const unique = []
  const seen = new Set()
  for (const tower of towers) {
    const key = tower.id != null ? 'id:' + tower.id : `tile:${tower.i}:${tower.type}:${tower.level ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(tower)
  }
  if (!unique.length) return current
  if (!shift) return towerSelection(unique)
  if (current.kind !== SELECTION.TOWERS) return towerSelection(unique)
  const byKey = new Map()
  for (const tower of current.towers) {
    const key = tower.id != null ? 'id:' + tower.id : `tile:${tower.i}:${tower.type}:${tower.level ?? 0}`
    byKey.set(key, tower)
  }
  for (const tower of unique) {
    const key = tower.id != null ? 'id:' + tower.id : `tile:${tower.i}:${tower.type}:${tower.level ?? 0}`
    if (byKey.has(key)) byKey.delete(key)
    else byKey.set(key, tower)
  }
  const next = [...byKey.values()]
  return next.length ? towerSelection(next) : noneSelection()
}

export function doubleClickTowerSelection(g, tower, view, selection, shift = false) {
  const same = visibleTowersOfType(g, tower.type, view)
  const base = shift && selection?.kind === SELECTION.TOWERS
    ? selection.towers.filter(t => t.type !== tower.type)
    : []
  const next = []
  const seen = new Set()
  for (const entry of [...base, ...same]) {
    const key = entry.id != null ? 'id:' + entry.id : `tile:${entry.i}:${entry.type}:${entry.level ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    next.push(entry)
  }
  return next.length ? towerSelection(next) : noneSelection()
}

// Builder Shift queues; hero commands never append behind a chase.
export function queueAllowed(role, shift = false, latched = false) {
  return role === 'builder' && (!!shift || !!latched)
}
