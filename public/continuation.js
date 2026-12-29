import { rebalancedForest, forestColumn } from './forest-layout.js'
import { forestWidth, forestDepth } from './world.js'
import { W, H, WOODS, FIELD_H, northWidth, roadWidth, GREATWOOD_WIDTH, GREATWOOD_HEIGHT, GREATWOOD_KEEP, GREATWOOD_ID, THREE_WATCHES_ID } from './world.js'
import { remapGroundItems } from './inventory.js'

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function continuationOld(game) {
  return {
    width: game.width,
    seed: game.seed >>> 0,
    mode: game.mode,
    frontier: game.frontier,
    depth: game.depth,
    area: game.area,
    discovered: game.discovered ?? null,
    firstCamp: game.firstCamp ?? null,
    routeVersion: game.routeVersion ?? 0,
    blocks: Array.isArray(game.blocks) ? [...game.blocks] : null,
    savedLanes: game.savedLanes ? structuredClone(game.savedLanes) : null,
  }
}

// Align the south entrance with the muster point five tiles into Timberwatch.
export function northOrigin(old, game) {
  return (old.blocks?.indexOf(5) ?? old.frontier - 5) * W + 5 - forestColumn(game, GREATWOOD_KEEP.col)
}
export function validContinuation(state) {
  const c = state?.continuation
  if (!isRecord(c) || ![1, 2].includes(c.version) || !isRecord(c.old)) return false
  if (!Number.isInteger(c.left) || c.left <= 0 || (c.version === 1 && c.left % GREATWOOD_WIDTH !== 0)) return false
  if (!Number.isInteger(c.yOffset) || c.yOffset < 0) return false
  const old = c.old
  if (!Number.isInteger(old.width) || old.width < W || old.width % W !== 0) return false
  if (!Number.isInteger(old.seed) || old.seed < 0 || old.seed > 0xffffffff) return false
  if (!Number.isInteger(old.frontier) || old.frontier < 1) return false
  if (old.blocks !== null && old.blocks !== undefined &&
      (!Array.isArray(old.blocks) || !old.blocks.every(d => Number.isInteger(d) && d >= 1))) return false
  if (!Array.isArray(c.forests ?? []) || !(c.forests ?? []).every(forest =>
    isRecord(forest) && Number.isInteger(forest.left) && forest.left >= 0 &&
    (forest.branch === GREATWOOD_ID || forest.branch === THREE_WATCHES_ID) &&
    Number.isInteger(forest.seed))) return false
  if (old.fold != null && (!Number.isInteger(old.fold) || old.fold <= 0 ||
      old.fold % W || old.fold > old.width / 2)) return false
  if (c.version === 2) {
    const count = state.branch === THREE_WATCHES_ID ? 2 : 1
    const previous = c.forests?.[0]
    const legacyPrevious = count === 2 && !rebalancedForest(previous)
    const previousHeight = previous ? forestDepth(previous) : 0
    return !old.fold && c.left === northOrigin(old, state) && c.left + forestWidth(state) <= old.width &&
      c.yOffset === forestDepth(state) + previousHeight + WOODS &&
      state.width === northWidth(old, count, rebalancedForest(state), rebalancedForest(state) && legacyPrevious) &&
      c.forests?.length === count - 1 && c.forests.every(f => f.top === forestDepth(state) &&
        f.left === northOrigin(old, f) && f.branch === GREATWOOD_ID)
  }
  return state.width === c.left + roadWidth(old)
}

// Only the first expansion needs to decode the old wrapped rows.
export function remapToContinuation(g, old, left, yOffset, newWidth) {
  remapPositions(g, newWidth, !!old, (a, b) => [a + left, b + yOffset])
}
export function remapPositions(g, newWidth, wrapped, point) {
  const oldWidth = g.width
  function locate(u) {
    if (Number.isFinite(u.a) && Number.isFinite(u.b)) [u.a, u.b] = point(u.a, u.b)
  }
  const mapId = i => {
    if (!Number.isInteger(i) || i < 0) return i
    const row = Math.floor(i / oldWidth)
    const [a, b] = point(i % oldWidth, wrapped && row >= H + WOODS ? row - FIELD_H : row)
    return b * newWidth + a
  }
  for (const t of g.towers ?? []) {
    t.i = mapId(t.i)
    t.fixed = true
  }
  for (const h of g.party ?? []) {
    h.i = mapId(h.i)
    h.to = mapId(h.to)
    locate(h)
  }
  // Orders, attackers, projectiles and transient jobs expire on expansion.
  for (const u of g.allies ?? []) {
    if (!u.structure) continue
    u.i = mapId(u.i)
    if (u.to != null) u.to = mapId(u.to)
    locate(u)
  }
  for (const item of g.groundItems ?? []) {
    locate(item)
    if (Number.isFinite(item.sourceA) && Number.isFinite(item.sourceB))
      [item.sourceA, item.sourceB] = point(item.sourceA, item.sourceB)
  }
}

export function remapTiles(g, oldWidth, newWidth) {
  const shiftX = newWidth - oldWidth
  const map = i => {
    if (i == null) return i
    const col = i % oldWidth, row = Math.floor(i / oldWidth)
    return row * newWidth + col + shiftX
  }
  const shift = point => {
    if (point) point[0] += shiftX
    return point
  }
  for (const t of g.towers) t.i = map(t.i)
  for (const h of g.party) {
    h.i = map(h.i)
    h.to = map(h.to)
    if (Number.isFinite(h.a)) h.a += shiftX
    shift(h.destination)
    if (h.attackMove) {
      if (h.attackMove.i != null) h.attackMove.i = map(h.attackMove.i)
      if (Number.isFinite(h.attackMove.a)) h.attackMove.a += shiftX
    }
    if (h.patrol) {
      shift(h.patrol.from)
      shift(h.patrol.to)
    }
    for (const o of h.orders ?? []) {
      if (o.i != null) o.i = map(o.i)
      if (o.goal != null) o.goal = map(o.goal)
      if (Number.isInteger(o.to)) o.to = map(o.to)
      if (Number.isFinite(o.a)) o.a += shiftX
    }
  }
  for (const u of [...g.units, ...g.allies]) {
    if (u.i != null) u.i = map(u.i)
    if (u.to != null) u.to = map(u.to)
    if (Number.isFinite(u.a)) u.a += shiftX
  }
  for (const s of g.shots) {
    if (s.i != null) s.i = map(s.i)
    shift(s.from)
    shift(s.target)
    shift(s.point)
  }
  for (const job of g.blueprintJobs ?? []) job.i = map(job.i)
  if (g.towerMove) {
    g.towerMove.from = map(g.towerMove.from)
    g.towerMove.to = map(g.towerMove.to)
  }
  for (const p of g.pings ?? []) p.a += shiftX
  remapGroundItems(g, shiftX)
}
