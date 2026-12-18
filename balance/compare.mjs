// Baseline diffing for balance reports.
const NUMERIC_FIELDS = [
  'winRate', 'meanHearts', 'meanHeartsLost', 'meanSeconds', 'medianTicks',
  'meanTowers', 'meanTowerInvestment', 'meanGold', 'meanHeroLevel',
  'meanFrontier', 'meanFrontiersCleared', 'meanCampTime', 'meanCampTicketDiff',
]
const HEART_KINDS = new Set(['defense', 'coop-defense', 'journey'])
const LANE_KINDS = new Set(['lane', 'lane-coop'])
const EASY_KINDS = new Set(['defense', 'coop-defense', 'journey'])
export const EASY_GOLD_THRESHOLD = 150

// Positive-only checks cannot tell an appropriately difficult game from an
// easy one. Collect the signals that a scenario currently has no pressure so
// callers can review them separately from regressions/improvements.
export function easySignals(summary) {
  const rows = []
  for (const [scenario, entry] of Object.entries(summary ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (!EASY_KINDS.has(entry.kind) || !(entry.runs > 0)) continue
    const reasons = []
    if (entry.winRate === 1) reasons.push('no losses')
    if (HEART_KINDS.has(entry.kind) && entry.meanHeartsLost === 0) reasons.push('no hearts lost')
    if ((entry.meanGold ?? 0) >= EASY_GOLD_THRESHOLD) reasons.push(`banked gold ${Math.round(entry.meanGold)}`)
    if (reasons.length) rows.push({ scenario, kind: entry.kind, reasons, meanGold: entry.meanGold })
  }
  return {
    rows,
    unbeaten: rows.filter((row) => row.reasons.includes('no losses')).map((row) => row.scenario),
    fullHearts: rows.filter((row) => row.reasons.includes('no hearts lost')).map((row) => row.scenario),
    hoarding: rows.filter((row) => row.reasons.some((reason) => reason.startsWith('banked gold')))
      .map((row) => ({ scenario: row.scenario, meanGold: row.meanGold })),
  }
}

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
    difficulty: report.difficulty ?? 'normal',
    catalogHash: report.catalogHash,
    seeds: report.seeds,
    waves: report.waves,
    frontiers: report.frontiers,
    summary: report.summary,
  }
}
