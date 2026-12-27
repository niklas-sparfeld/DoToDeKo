// Pure Engineer planner targeting, quotes and eligibility shared by the
// browser preview and server-side atomic validation.
import { availableGold } from './gold.js'
import { boardTiles } from './world.js'
import { rules, refund } from './config.js'
import { levelLimit } from './expedition.js'
import { isAct1, act1TowerActive } from './act1.js'
import { towerMoving } from './relocate.js'
import { MAX_BLUEPRINT_CELLS } from './blueprint.js'

export const MAX_GHOST_CANCEL = MAX_BLUEPRINT_CELLS * 2

function activeTower(g, t) {
  if (!t || !rules.towers[t.type] || t.fixed || t.weapon != null) return false
  if (towerMoving(g, t)) return false
  if (isAct1(g) && !act1TowerActive(g, t)) return false
  return true
}

export function eligibleUpgradeTower(g, t) {
  if (!activeTower(g, t)) return false
  const level = t.level ?? 0
  return level + 1 < levelLimit(g) && !!rules.towers[t.type].levels[level + 1]
}

export function eligibleSaleTower(g, t) {
  return activeTower(g, t)
}

export function towerEntry(t) {
  return { id: t.id, i: t.i, type: t.type, level: t.level ?? 0 }
}

export function towerEntries(towers) {
  return (towers ?? []).map(towerEntry)
}

// Walk a grid-aligned rectangle in any direction and collect each eligible
// tower once, row-major for deterministic quotes and server validation.
export function plannerTowersInBox(g, kind, start, end) {
  if (!g || !Number.isInteger(start) || !Number.isInteger(end)) return []
  const width = g.width
  const colA = start % width, rowA = Math.floor(start / width)
  const colB = end % width, rowB = Math.floor(end / width)
  const left = Math.min(colA, colB), right = Math.max(colA, colB)
  const top = Math.min(rowA, rowB), bottom = Math.max(rowA, rowB)
  const allowed = kind === 'upgrade' ? eligibleUpgradeTower : eligibleSaleTower
  const seen = new Set()
  const out = []
  for (const t of g.towers ?? []) {
    if (!allowed(g, t)) continue
    const col = t.i % width, row = Math.floor(t.i / width)
    if (col < left || col > right || row < top || row > bottom) continue
    const key = t.id != null ? 'id:' + t.id : `tile:${t.i}:${t.type}:${t.level ?? 0}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
  }
  out.sort((a, b) => a.i - b.i || (a.id ?? 0) - (b.id ?? 0))
  return out
}

export function quoteUpgrade(g, towers, player = g?.hero?.player) {
  const eligible = (towers ?? []).filter(t => eligibleUpgradeTower(g, t))
  const entries = towerEntries(eligible)
  const cost = eligible.reduce((sum, t) => {
    const level = t.level ?? 0
    return sum + (rules.towers[t.type]?.levels?.[level + 1]?.cost ?? 0)
  }, 0)
  return {
    towers: eligible,
    entries,
    count: entries.length,
    cost,
    shortfall: Math.max(0, cost - availableGold(g, player)),
    affordable: availableGold(g, player) >= cost,
  }
}

export function quoteSale(g, towers) {
  const eligible = (towers ?? []).filter(t => eligibleSaleTower(g, t))
  const entries = towerEntries(eligible)
  const sale = eligible.reduce((sum, t) => sum + refund(g, t), 0)
  const invested = eligible.reduce((sum, t) => sum + (Number.isFinite(t.spent) ? t.spent : 0), 0)
  const loss = Math.max(0, invested - sale)
  const count = entries.length
  return {
    towers: eligible,
    entries,
    count,
    sale,
    invested,
    loss,
  }
}

// Own pending ghosts inside the selection box. Never touches towers or plans
// belonging to teammates.
export function ghostRemovalSelection(g, player, start, end) {
  if (!g || !Number.isInteger(start) || !Number.isInteger(end) || !Array.isArray(g.blueprintJobs) ||
      start < 0 || end < 0 || start >= boardTiles(g) || end >= boardTiles(g))
    return { jobs: [], ids: [], cells: [], count: 0 }
  const width = g.width
  const colA = start % width, rowA = Math.floor(start / width)
  const colB = end % width, rowB = Math.floor(end / width)
  const left = Math.min(colA, colB), right = Math.max(colA, colB)
  const top = Math.min(rowA, rowB), bottom = Math.max(rowA, rowB)
  const jobs = g.blueprintJobs.filter(job => {
    if (!job || job.player !== player || !Number.isInteger(job.i) || !Number.isInteger(job.id)) return false
    const col = job.i % width, row = Math.floor(job.i / width)
    return col >= left && col <= right && row >= top && row <= bottom
  }).sort((a, b) => (a.batch ?? 0) - (b.batch ?? 0) || a.i - b.i || (a.id ?? 0) - (b.id ?? 0))
  return {
    jobs,
    ids: jobs.map(job => job.id),
    cells: jobs.map(job => ({ i: job.i, type: job.type })),
    count: jobs.length,
  }
}
