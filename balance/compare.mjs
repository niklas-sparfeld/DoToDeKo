// Baseline diffing for balance reports.
const NUMERIC_FIELDS = [
  'winRate', 'meanHearts', 'meanHeartsLost', 'meanSeconds', 'medianTicks',
  'meanTowers', 'meanTowerInvestment', 'meanGold', 'meanHeroLevel',
  'meanFrontier', 'meanFrontiersCleared', 'meanCampTime', 'meanCampScoreDiff',
]
const HEART_KINDS = new Set(['defense', 'coop-defense', 'journey'])
const LANE_KINDS = new Set(['lane', 'lane-coop'])

function delta(current, baseline, field) {
  const a = current?.[field]
  const b = baseline?.[field]
  if (typeof a !== 'number' || typeof b !== 'number') return 0
  return a - b
}

export function compareSummary(current, baseline) {
  const rows = []
  const keys = new Set([...Object.keys(current), ...Object.keys(baseline ?? {})])
  for (const key of [...keys].sort()) {
    const now = current[key]
    const old = baseline?.[key]
    if (!now) {
      rows.push({ scenario: key, status: 'removed', regressions: [], improvements: [], deltas: {} })
      continue
    }
    if (!old) {
      rows.push({ scenario: key, status: 'new', regressions: [], improvements: [], deltas: {} })
      continue
    }
    const deltas = {}
    for (const field of NUMERIC_FIELDS) deltas[field] = delta(now, old, field)
    const regressions = []
    const improvements = []
    const kind = now.kind ?? old.kind
    if (deltas.winRate < -1e-9) regressions.push(`win rate ${(deltas.winRate * 100).toFixed(1)}pp`)
    else if (deltas.winRate > 1e-9) improvements.push(`win rate +${(deltas.winRate * 100).toFixed(1)}pp`)
    if (HEART_KINDS.has(kind)) {
      if (deltas.meanHearts < -0.05) regressions.push(`hearts ${deltas.meanHearts.toFixed(2)}`)
      else if (deltas.meanHearts > 0.05) improvements.push(`hearts +${deltas.meanHearts.toFixed(2)}`)
    }
    if (kind === 'journey') {
      if (deltas.meanFrontiersCleared < -0.05)
        regressions.push(`frontiers cleared ${deltas.meanFrontiersCleared.toFixed(2)}`)
      else if (deltas.meanFrontiersCleared > 0.05)
        improvements.push(`frontiers cleared +${deltas.meanFrontiersCleared.toFixed(2)}`)
    }
    if (LANE_KINDS.has(kind) && old.meanSeconds > 0) {
      const change = deltas.meanSeconds / old.meanSeconds
      if (change > 0.1 && deltas.meanSeconds > 2)
        regressions.push(`lane clear ${(change * 100).toFixed(0)}% slower`)
      else if (change < -0.1 && deltas.meanSeconds < -2)
        improvements.push(`lane clear ${(-change * 100).toFixed(0)}% faster`)
    }
    const changed = NUMERIC_FIELDS.some((field) => Math.abs(deltas[field]) > 1e-9)
    rows.push({
      scenario: key,
      kind,
      status: changed ? 'changed' : 'same',
      regressions, improvements, deltas,
    })
  }
  return {
    rows,
    regressions: rows.filter((r) => r.regressions.length),
    improvements: rows.filter((r) => r.improvements.length),
  }
}

export function baselineDocument(report) {
  return {
    version: report.version ?? 1,
    suite: report.suite,
    catalogHash: report.catalogHash,
    seeds: report.seeds,
    waves: report.waves,
    frontiers: report.frontiers,
    summary: report.summary,
  }
}
