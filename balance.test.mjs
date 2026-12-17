import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { runMatch, aggregate } from './balance/runner.mjs'
import { compareSummary, baselineDocument } from './balance/compare.mjs'
import { buildJobs } from './balance/scenarios.mjs'

const cli = fileURLToPath(new URL('./balance/cli.mjs', import.meta.url))
const root = fileURLToPath(new URL('./', import.meta.url))

function jobFor(scenario, overrides = {}) {
  const jobs = buildJobs('full', { seeds: [1], waves: 4, frontiers: 5 })
  const job = jobs.find((entry) => entry.scenario === scenario)
  assert.ok(job, 'missing scenario ' + scenario)
  return { ...job, ...overrides }
}

test('headless builder wins forest defense deterministically through act commands', () => {
  const job = jobFor('forest:balanced')
  const first = runMatch(job)
  const second = runMatch(job)
  assert.deepEqual(first, second)
  assert.equal(first.outcome, 'win')
  assert.equal(first.waves.length, 4)
  assert.ok(first.waves.every((wave) => wave.cleared))
  assert.ok(first.hpEnd >= 1)
  assert.ok(first.towers.count > 0)
  assert.ok(first.towers.investment > 0)
  assert.ok(first.ticks > 0)
})

test('headless hero and tower policies cover every hero and co-op lane', () => {
  for (const hero of ['rowan', 'vela', 'bram']) {
    const solo = runMatch(jobFor('ruins:' + hero))
    assert.equal(solo.outcome, 'win', hero + ' should clear the practice Sunken Road')
    assert.ok(solo.heroLevel >= 2)
  }
  const team = runMatch(jobFor('ruins:team:rowan'))
  assert.equal(team.outcome, 'win')
  assert.ok(team.towers.count >= 1, 'builder places towers on the ruin pads')
  assert.ok(team.towers.investment > 0)
  const defense = runMatch(jobFor('forest:hero:rowan'))
  assert.equal(defense.outcome, 'win')
  assert.equal(defense.party.length, 2, 'builder and hero both deployed')
  assert.ok(defense.heroLevel >= 3)
})

test('camp and full Journey scenarios run headlessly to their win states', () => {
  const camp = runMatch(jobFor('camp:bot'))
  assert.equal(camp.outcome, 'win')
  assert.ok(camp.camp)
  assert.ok(camp.camp.time > 0)
  assert.ok(camp.camp.score[0] >= 1200)

  const journey = runMatch(jobFor('journey:rowan'))
  assert.equal(journey.outcome, 'win')
  assert.equal(journey.reached.frontiersCleared, 5)
  assert.deepEqual(journey.areas.map((area) => area.area), ['ravine', 'forest', 'ravine', 'ruins', 'camp'])
  assert.ok(journey.areas.at(-1).camp?.winner === 0)
  assert.equal(journey.waves.length, 12)
})

test('aggregation and baseline comparison flag meaningful regressions', () => {
  const baseRuns = [0, 1].map((seed) => ({
    scenario: 'forest:balanced', kind: 'defense', mode: 'forest', seed,
    outcome: 'win', ticks: 4000, hpEnd: 5, heartsLost: 0, goldEnd: 60,
    towers: { count: 6, byType: { 0: 2, 1: 4 }, byLevel: { 0: 6 }, investment: 180 },
    heroLevel: 0, reached: { frontier: 1, frontiersCleared: 0, wave: 4 },
    waves: [], areas: [], camp: null, failures: null,
  }))
  const summary = aggregate(baseRuns)
  assert.equal(summary['forest:balanced'].winRate, 1)
  assert.equal(summary['forest:balanced'].meanHearts, 5)

  const degraded = structuredClone(summary)
  degraded['forest:balanced'].winRate = 0.5
  degraded['forest:balanced'].meanHearts = 3.5
  degraded['forest:balanced'].meanSeconds += 0
  const cmp = compareSummary(degraded, summary)
  assert.equal(cmp.regressions.length, 1)
  assert.ok(cmp.regressions[0].regressions.some((note) => note.includes('win rate')))
  assert.ok(cmp.regressions[0].regressions.some((note) => note.includes('hearts')))
  assert.equal(compareSummary(summary, summary).regressions.length, 0)

  const doc = baselineDocument({ suite: 'standard', catalogHash: 'abc', seeds: [1], waves: 4, frontiers: 5, summary })
  assert.equal(doc.summary['forest:balanced'].kind, 'defense')
  assert.equal(doc.runs, undefined)
})

test('CLI writes a machine-readable report for a filtered suite', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-balance-'))
  try {
    const json = join(dir, 'report.json')
    const result = spawnSync(process.execPath, [
      cli, '--suite', 'quick', '--seeds', '1', '--only', 'forest:balanced',
      '--workers', '1', '--no-history', '--no-baseline', '--json', json,
    ], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stderr || result.stdout)
    const report = JSON.parse(readFileSync(json, 'utf8'))
    assert.equal(report.suite, 'quick')
    assert.equal(report.runs.length, 1)
    assert.equal(report.summary['forest:balanced'].kind, 'defense')
    assert.ok(report.catalogHash.length >= 8)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
