#!/usr/bin/env node
// Headless balance simulation CLI. Run from the repository root:
//   node balance/cli.mjs
//   node balance/cli.mjs --suite quick --seeds 2 --workers 4
//   node balance/cli.mjs --suite full --frontiers 10 --json balance-report.json
import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { readCatalog } from '../catalog.mjs'
import { buildJobs, SUITES, DEFAULT_SEEDS } from './scenarios.mjs'
import { runMatch, aggregate } from './runner.mjs'
import { compareSummary, baselineDocument, easySignals, EASY_GOLD_THRESHOLD } from './compare.mjs'

const here = (name) => fileURLToPath(new URL('./' + name, import.meta.url))
const rootPath = (name) => fileURLToPath(new URL('../' + name, import.meta.url))
const DEFAULT_BASELINE = here('baseline.json')
const SUITE_BASELINES = {
  standard: DEFAULT_BASELINE,
  full: here('baseline-full.json'),
  long: here('baseline-long.json'),
}
function suiteBaseline(suite, difficulty = 'normal') {
  if (['3p', '4p', '5p'].includes(suite))
    return difficulty === 'normal' ? here(`baseline-${suite}.json`) : here(`baseline-${suite}-${difficulty}.json`)
  return SUITE_BASELINES[suite] ?? null
}
const DEFAULT_HISTORY = rootPath('.bramblewatch-balance-history.jsonl')

function parseArgs(argv) {
  const args = {
    suite: 'standard', seeds: null, waves: null, frontiers: null,
    difficulty: null,
    only: [], workers: null, json: null, baseline: undefined,
    updateBaseline: false, history: DEFAULT_HISTORY, noHistory: false,
    trend: null, check: false, details: false, help: false,
  }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const next = () => argv[++i]
    if (arg === '--help' || arg === '-h') args.help = true
    else if (arg === '--suite') args.suite = next()
    else if (arg === '--seeds') args.seeds = Number(next())
    else if (arg === '--waves') args.waves = Number(next())
    else if (arg === '--frontiers') args.frontiers = Number(next())
    else if (arg === '--difficulty') args.difficulty = next()
    else if (arg === '--only') args.only.push(...next().split(',').map((s) => s.trim()).filter(Boolean))
    else if (arg === '--workers') args.workers = Number(next())
    else if (arg === '--json') args.json = next()
    else if (arg === '--baseline') args.baseline = next()
    else if (arg === '--no-baseline') args.baseline = null
    else if (arg === '--update-baseline') {
      args.updateBaseline = true
      const maybe = argv[i + 1]
      if (maybe && !maybe.startsWith('--')) args.baseline = next()
    } else if (arg === '--history') args.history = next()
    else if (arg === '--no-history') args.noHistory = true
    else if (arg === '--trend') {
      const maybe = argv[i + 1]
      args.trend = maybe && !maybe.startsWith('--') ? Number(next()) : 8
    } else if (arg === '--check') args.check = true
    else if (arg === '--details') args.details = true
    else throw new Error('Unknown option: ' + arg)
  }
  return args
}

function help() {
  console.log(`Usage: node balance/cli.mjs [options]

Runs deterministic headless AI matches and compares aggregate balance metrics.

Options:
  --suite <quick|standard|full|long|3p|4p|5p>  Scenario matrix (default: standard)
  --seeds <N>                    Use the first N deterministic seeds
  --waves <N>                    Defense waves for forest/ravine scenarios
  --frontiers <N>                Journey frontiers to complete
  --difficulty <name>            Enemy difficulty from wave.json (default: normal)
  --only <a,b>                   Only run scenarios whose key contains a filter
  --workers <N>                  Parallel worker threads (default: auto)
  --json <path>                  Write the full report including per-run data
  --baseline <path>              Baseline report to compare against (default: suite baseline)
  --no-baseline                  Skip baseline comparison
  --update-baseline [path]       Replace the baseline with this run's summary (suite default path when omitted)
  --history <path>               History JSONL path (default: .bramblewatch-balance-history.jsonl)
  --no-history                   Do not append to history
  --trend [N]                    Print the last N history summaries and exit
  --check                        Exit with status 1 when a regression is detected
  --details                      Print failure and area breakdowns
`)
}

function catalogHash() {
  const catalog = readCatalog()
  return createHash('sha256').update(JSON.stringify(catalog)).digest('hex').slice(0, 12)
}

function runJobsSequential(jobs) {
  return jobs.map((job) => runMatch(job))
}

function jobCost(job) {
  if (job.mode === 'journey') return 1000000 + (job.frontiers ?? 5) * 100000
  if (job.mode === 'camp') return 800000
  if (job.mode === 'ruins') return 200000 + (job.players?.length ?? 1) * 50000
  return 100000 + (job.waves ?? 4) * 10000 * (job.players?.length ?? 1)
}

function runJobsParallel(jobs, workerCount) {
  const results = new Array(jobs.length)
  // Longest jobs first keeps workers busy near the end of the matrix.
  const order = jobs
    .map((job, index) => ({ job, index }))
    .sort((a, b) => jobCost(b.job) - jobCost(a.job) || a.index - b.index)
  let next = 0
  let completed = 0
  const count = Math.max(1, Math.min(workerCount, jobs.length))
  return new Promise((resolve, reject) => {
    const workers = []
    const finish = () => {
      for (const w of workers) w.terminate()
      resolve(results)
    }
    const fail = (error) => {
      for (const w of workers) w.terminate()
      reject(error)
    }
    const dispatch = (worker) => {
      if (completed >= jobs.length) return
      if (next >= order.length) return
      const item = order[next++]
      worker.postMessage({ index: item.index, job: item.job })
    }
    for (let i = 0; i < count; i++) {
      const worker = new Worker(new URL('./worker.mjs', import.meta.url))
      workers.push(worker)
      worker.on('message', ({ index, result, error }) => {
        if (error) return fail(new Error(error))
        results[index] = result
        completed++
        if (completed === jobs.length) return finish()
        dispatch(worker)
      })
      worker.on('error', fail)
      dispatch(worker)
    }
  })
}

const num = (value, digits = 1) => Number(value).toFixed(digits)
const signed = (value, digits = 2) => (value >= 0 ? '+' : '') + value.toFixed(digits)
const pct = (value) => (value * 100).toFixed(0) + '%'

function duration(seconds) {
  if (seconds >= 60) {
    const m = Math.floor(seconds / 60)
    const s = Math.round(seconds % 60)
    return `${m}m${String(s).padStart(2, '0')}s`
  }
  return `${seconds.toFixed(1)}s`
}

function printSummary(summary) {
  const rows = Object.entries(summary)
  const width = Math.max(22, ...rows.map(([key]) => key.length)) + 2
  console.log('')
  console.log(
    'Scenario'.padEnd(width) + 'Kind'.padEnd(14) + 'Runs'.padStart(5) +
    'Win%'.padStart(6) + 'Hearts'.padStart(8) + 'Time'.padStart(9) +
    'Towers'.padStart(8) + 'Gold'.padStart(8) + '  Notes',
  )
  for (const [key, entry] of rows) {
    const notes = []
    if (entry.kind === 'journey')
      notes.push(`${entry.meanFrontiersCleared.toFixed(1)} frontier(s)`)
    if (entry.kind === 'camp')
      notes.push(`ticket diff ${signed(entry.meanCampTicketDiff, 0)}`)
    if (entry.meanHeroLevel > 0) notes.push(`hero L${entry.meanHeroLevel.toFixed(1)}`)
    const failures = Object.entries(entry.failureCounts ?? {})
    if (failures.length) notes.push('fail ' + failures.map(([k, v]) => `${k}x${v}`).join(', '))
    const hearts = ['lane', 'lane-coop', 'camp'].includes(entry.kind) ? '-' : entry.meanHearts.toFixed(2)
    console.log(
      key.padEnd(width) +
      entry.kind.padEnd(14) +
      String(entry.runs).padStart(5) +
      pct(entry.winRate).padStart(6) +
      String(hearts).padStart(8) +
      duration(entry.meanSeconds).padStart(9) +
      num(entry.meanTowers, 1).padStart(8) +
      num(entry.meanGold, 0).padStart(8) +
      '  ' + notes.join(' · '),
    )
  }
}

function printWrapped(label, items) {
  const indent = ' '.repeat(4)
  let line = '  ' + label + ': '
  for (const item of items) {
    const separator = line.endsWith(': ') ? '' : ', '
    if (line.length + separator.length + item.length > 100 && !line.endsWith(': ')) {
      console.log(line + ',')
      line = indent + item
    } else {
      line += separator + item
    }
  }
  console.log(line)
}

function printEasySignals(summary) {
  const signals = easySignals(summary)
  if (!signals.rows.length) return
  console.log('')
  console.log('Easy-mode signals (not failures; review with long-horizon runs)')
  if (signals.unbeaten.length) printWrapped('No losses', signals.unbeaten)
  if (signals.fullHearts.length) printWrapped('No hearts lost', signals.fullHearts)
  if (signals.hoarding.length)
    printWrapped(`Banked gold >= ${EASY_GOLD_THRESHOLD}`,
      signals.hoarding.map((row) => `${row.scenario} (${Math.round(row.meanGold)})`))
}

function printComparison(comparison, baseline, baselinePath) {
  console.log('')
  console.log(`Baseline comparison: ${baselinePath}` + (baseline.suite ? ` (suite ${baseline.suite})` : ''))
  if (baseline.catalogHash) console.log(`  baseline catalog ${baseline.catalogHash}`)
  const rows = comparison.rows
  const width = Math.max(22, ...rows.map((r) => r.scenario.length)) + 2
  console.log(
    '  ' + 'Scenario'.padEnd(width) + 'ΔWin%'.padStart(8) + 'ΔHearts'.padStart(9) +
    'ΔTime'.padStart(9) + 'ΔTowers'.padStart(9) + 'ΔGold'.padStart(9) + '  Status',
  )
  for (const row of rows) {
    const d = row.deltas
    if (row.status === 'new') {
      console.log('  ' + row.scenario.padEnd(width) + '  new')
      continue
    }
    if (row.status === 'removed') {
      console.log('  ' + row.scenario.padEnd(width) + '  removed from current suite')
      continue
    }
    const status = row.regressions.length
      ? 'REGRESSION: ' + row.regressions.join('; ')
      : row.improvements.length
        ? 'improved: ' + row.improvements.join('; ')
        : 'same'
    const deltaWin = row.kind === 'camp' ? '-' : signed(d.winRate * 100, 1) + 'pp'
    const deltaHearts = ['lane', 'lane-coop', 'camp'].includes(row.kind) ? '-' : signed(d.meanHearts)
    console.log(
      '  ' + row.scenario.padEnd(width) +
      deltaWin.padStart(8) +
      deltaHearts.padStart(9) +
      signed(d.meanSeconds, 1).padStart(9) +
      signed(d.meanTowers, 1).padStart(9) +
      signed(d.meanGold, 0).padStart(9) +
      '  ' + status,
    )
  }
  console.log('')
  if (!comparison.regressions.length && !comparison.improvements.length)
    console.log('No metric changes against the baseline.')
  if (comparison.regressions.length)
    console.log(`Regressions: ${comparison.regressions.map((r) => r.scenario).join(', ')}`)
  if (comparison.improvements.length)
    console.log(`Improvements: ${comparison.improvements.map((r) => r.scenario).join(', ')}`)
}

function printDetails(runs) {
  console.log('')
  console.log('Details')
  // Wave pressure per mode/frontier/area/wave across all runs that contain waves.
  const waveGroups = new Map()
  for (const run of runs) {
    for (const wave of run.waves) {
      const key = `${run.mode}:${wave.area}:f${wave.frontier}:w${wave.wave + 1}`
      if (!waveGroups.has(key)) waveGroups.set(key, [])
      waveGroups.get(key).push(wave)
    }
  }
  const waveKeys = [...waveGroups.keys()].sort()
  if (waveKeys.length) {
    console.log('  Wave pressure (mean hearts lost / mean ticks, across runs)')
    for (const key of waveKeys) {
      const list = waveGroups.get(key)
      const hpLost = list.reduce((s, w) => s + w.hpLost, 0) / list.length
      const ticks = list.reduce((s, w) => s + w.ticks, 0) / list.length
      const leaks = list.filter((w) => w.hpLost > 0).length
      if (hpLost > 0 || leaks > 0)
        console.log(`    ${key.padEnd(34)} leaks ${String(leaks).padStart(2)}/${list.length}  hp ${hpLost.toFixed(2)}  ticks ${ticks.toFixed(0)}`)
    }
  }
  // Journey area timing.
  const areas = new Map()
  for (const run of runs) {
    for (const area of run.areas) {
      const key = `journey:${area.area}`
      if (!areas.has(key)) areas.set(key, [])
      areas.get(key).push(area)
    }
  }
  if (areas.size) {
    console.log('  Journey area averages')
    for (const [key, list] of [...areas.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      const ticks = list.reduce((s, a) => s + a.ticks, 0) / list.length
      const hpLost = list.reduce((s, a) => s + a.hpLost, 0) / list.length
      console.log(`    ${key.padEnd(22)} ticks ${ticks.toFixed(0)}  hp lost ${hpLost.toFixed(2)}  samples ${list.length}`)
    }
  }
}

function summarizeHistoryEntry(entry) {
  const entries = Object.values(entry.summary ?? {})
  const defense = entries.filter((e) => ['defense', 'coop-defense'].includes(e.kind))
  const journey = entries.filter((e) => e.kind === 'journey')
  const lane = entries.filter((e) => ['lane', 'lane-coop'].includes(e.kind))
  const camp = entries.filter((e) => e.kind === 'camp')
  const avg = (list, field) => list.length ? list.reduce((s, e) => s + e[field], 0) / list.length : null
  return {
    scenarios: entries.length,
    meanWin: avg(entries, 'winRate'),
    defenseHearts: avg(defense, 'meanHearts'),
    journeyFrontiers: avg(journey, 'meanFrontiersCleared'),
    laneWin: avg(lane, 'winRate'),
    laneSeconds: avg(lane, 'meanSeconds'),
    campSeconds: avg(camp, 'meanCampTime'),
  }
}

function printTrend(path, count) {
  if (!existsSync(path)) {
    console.log(`No history file at ${path}`)
    return
  }
  const lines = readFileSync(path, 'utf8').split('\n').map((line) => line.trim()).filter(Boolean)
  const records = []
  for (const line of lines) {
    try { records.push(JSON.parse(line)) } catch {}
  }
  const slice = records.slice(-Math.max(1, count))
  if (!slice.length) {
    console.log('History is empty.')
    return
  }
  console.log(`Balance history (last ${slice.length} of ${records.length} runs): ${path}`)
  for (const entry of slice) {
    const s = summarizeHistoryEntry(entry)
    const fmt = (value, digits = 2, suffix = '') => value == null ? '-' : value.toFixed(digits) + suffix
    console.log(
      `${(entry.at ?? '?').slice(0, 19).replace('T', ' ')}  ` +
      `${String(entry.suite ?? '?').padEnd(8)} ${String(entry.catalogHash ?? '?').padEnd(12)} ` +
      `scen ${String(s.scenarios).padStart(2)}  win ${fmt(s.meanWin == null ? null : s.meanWin * 100, 0, '%')}  ` +
      `defHP ${fmt(s.defenseHearts)}  journey ${fmt(s.journeyFrontiers, 1)}  ` +
      `lane ${fmt(s.laneWin == null ? null : s.laneWin * 100, 0, '%')}/${fmt(s.laneSeconds, 0, 's')}  ` +
      `camp ${fmt(s.campSeconds, 0, 's')}`,
    )
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) return help()
  if (args.trend != null) return printTrend(args.history, args.trend)
  if (!SUITES[args.suite]) throw new Error('Unknown suite: ' + args.suite)
  const catalog = readCatalog()
  const difficulty = args.difficulty ?? SUITES[args.suite].difficulty ?? 'normal'
  if (!catalog.wave.difficulties?.[difficulty])
    throw new Error('Unknown difficulty: ' + difficulty + ' (available: ' + Object.keys(catalog.wave.difficulties ?? {}).join(', ') + ')')
  const overrides = { difficulty }
  if (args.seeds != null) overrides.seeds = args.seeds
  if (args.waves != null) overrides.waves = args.waves
  if (args.frontiers != null) overrides.frontiers = args.frontiers
  const suite = { ...SUITES[args.suite], ...overrides }
  const seedCount = Array.isArray(overrides.seeds) ? overrides.seeds.length : (overrides.seeds ?? suite.seeds)
  const seeds = Array.isArray(overrides.seeds)
    ? overrides.seeds
    : DEFAULT_SEEDS.slice(0, Math.max(1, Math.min(DEFAULT_SEEDS.length, Number(seedCount) || suite.seeds)))
  let jobs = buildJobs(args.suite, overrides)
  if (args.only.length)
    jobs = jobs.filter((job) => args.only.some((filter) => job.scenario.includes(filter)))
  if (!jobs.length) throw new Error('No scenarios match the filters')
  const hash = catalogHash()
  const started = performance.now()
  const defaultWorkers = Math.max(1, Math.min(jobs.length, cpus().length))
  const workerCount = args.workers != null ? Math.max(1, args.workers) : defaultWorkers
  console.log(`Balance simulation — suite ${args.suite} · seeds [${seeds.join(', ')}] · ` +
    `${jobs.length} matches · catalog ${hash} · workers ${workerCount}`)
  const runs = workerCount > 1
    ? await runJobsParallel(jobs, workerCount)
    : runJobsSequential(jobs)
  const summary = aggregate(runs)
  const report = {
    version: 1,
    suite: args.suite,
    difficulty,
    catalogHash: hash,
    seeds,
    waves: suite.waves,
    frontiers: suite.frontiers,
    matches: runs.length,
    generatedAt: new Date().toISOString(),
    summary,
    runs,
  }
  const elapsed = (performance.now() - started) / 1000
  console.log(`Completed ${runs.length} matches in ${elapsed.toFixed(1)}s simulated ${runs.reduce((s, r) => s + r.ticks, 0).toLocaleString()} ticks.`)
  printSummary(summary)
  printEasySignals(summary)

  const defaultBaseline = suiteBaseline(args.suite, difficulty)
  const baselinePath = args.baseline === undefined ? defaultBaseline : args.baseline
  if (baselinePath) {
    if (existsSync(baselinePath)) {
      let baseline = null
      try {
        baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
      } catch (error) {
        console.log(`Could not read baseline ${baselinePath}: ${error.message}`)
      }
      if (baseline?.summary) {
        const mismatches = []
        if (baseline.suite && baseline.suite !== args.suite)
          mismatches.push(`baseline suite ${baseline.suite} != ${args.suite}`)
        if (baseline.seeds && baseline.seeds.join(',') !== seeds.join(','))
          mismatches.push(`baseline seeds [${baseline.seeds.join(', ')}] != [${seeds.join(', ')}]`)
        if (baseline.waves != null && baseline.waves !== report.waves)
          mismatches.push(`baseline waves ${baseline.waves} != ${report.waves}`)
        if (baseline.frontiers != null && baseline.frontiers !== report.frontiers)
          mismatches.push(`baseline frontiers ${baseline.frontiers} != ${report.frontiers}`)
        if ((baseline.difficulty ?? 'normal') !== difficulty)
          mismatches.push(`baseline difficulty ${baseline.difficulty ?? 'normal'} != ${difficulty}`)
        if (mismatches.length) {
          console.log(`\nSkipping baseline comparison: ${mismatches.join('; ')}.`)
        } else {
          const comparison = compareSummary(summary, baseline.summary)
          printComparison(comparison, baseline, baselinePath)
          if (args.check && comparison.regressions.length) process.exitCode = 1
        }
      }
    } else if (!args.updateBaseline) {
      console.log(`\nNo baseline file at ${baselinePath} (use --update-baseline to create one).`)
    }
  }

  if (args.details) printDetails(runs)

  if (args.json) {
    writeFileSync(args.json, JSON.stringify(report, null, 2) + '\n')
    console.log(`\nWrote full report: ${args.json}`)
  }
  if (args.updateBaseline) {
    const target = args.baseline ?? defaultBaseline ?? DEFAULT_BASELINE
    writeFileSync(target, JSON.stringify(baselineDocument(report), null, 2) + '\n')
    console.log(`Updated baseline: ${target}`)
  }
  if (!args.noHistory) {
    appendFileSync(args.history, JSON.stringify({
      at: report.generatedAt,
      suite: report.suite,
      difficulty,
      catalogHash: hash,
      seeds,
      waves: report.waves,
      frontiers: report.frontiers,
      matches: runs.length,
      summary,
    }) + '\n')
    console.log(`Appended run to history: ${args.history}`)
  }
}

main().catch((error) => {
  console.error(error?.stack ?? error)
  process.exitCode = 1
})
