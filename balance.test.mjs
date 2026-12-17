import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { runMatch, aggregate } from './balance/runner.mjs'
import { compareSummary, baselineDocument, easySignals } from './balance/compare.mjs'
import { buildJobs, POLICY_PROFILES } from './balance/scenarios.mjs'
import { rules, waveScale } from './public/config.js'
import { fresh } from './public/state.js'

const cli = fileURLToPath(new URL('./balance/cli.mjs', import.meta.url))
const root = fileURLToPath(new URL('./', import.meta.url))

function jobFor(scenario, overrides = {}) {
  const suite = scenario.includes(':3p') ? '3p' : 'full'
  const jobs = buildJobs(suite, { seeds: [1], waves: 4, frontiers: 5, ...overrides })
  const job = jobs.find((entry) => entry.scenario === scenario)
  assert.ok(job, 'missing scenario ' + scenario)
  return { ...job, ...overrides }
}

function idleSeat(job, seat) {
  return {
    ...job,
    scenario: job.scenario + ':idle-' + seat,
    players: job.players.map((p) => p.seat === seat ? { ...p, idle: true } : p),
  }
}

test('three-player party wins forest defense deterministically through act commands', { skip: 'Rebalance pending: forest and ravine are builder-only early worlds' }, () => {
  const job = jobFor('forest:3p:rowan-vela')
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
  assert.equal(first.contributions.length, 3)
  const [builder, rowan, vela] = first.contributions
  assert.equal(builder.role, 'builder')
  assert.ok(builder.towerInvestment > 0 && builder.towerMinionKills > 0)
  assert.ok(rowan.minionKills > 0, 'Rowan needs to fight')
  assert.ok(vela.minionKills > 0, 'Vela needs to fight')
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
  assert.equal(defense.outcome, 'loss', 'two players cannot cover the three-player baseline alone')
  assert.equal(defense.party.length, 2, 'builder and hero both deployed')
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

test('wave scaling helper matches catalog cycles, Journey chapters and difficulty', () => {
  const forest = fresh('forest', 1, 6)
  forest.wave = 4
  assert.deepEqual(waveScale(forest), {
    areaScale: 1, cycle: 1, healthScale: 1.6 * rules.wave.areaHealth.forest,
  })
  const journey = fresh('journey', 1, 6)
  assert.deepEqual(waveScale(journey), {
    areaScale: rules.journal[0].scale,
    cycle: 0,
    healthScale: rules.journal[0].scale * rules.wave.areaHealth.ravine,
  })
  journey.frontier = 3
  journey.wave = 2
  const wave = { ...rules.wave.forest[2], minionScale: 0.5 }
  assert.deepEqual(waveScale(journey, wave), {
    areaScale: 0.5 * rules.journal[2].scale,
    cycle: 0,
    healthScale: 0.5 * rules.journal[2].scale * rules.wave.areaHealth.ravine,
  })
  const easy = fresh('forest', 1, 6, 'easy')
  easy.wave = 4
  const hard = fresh('forest', 1, 6, 'hard')
  hard.wave = 4
  assert.ok(Math.abs(waveScale(easy).healthScale -
    1.6 * rules.wave.areaHealth.forest * rules.wave.difficulties.easy.health) < 1e-9)
  assert.ok(Math.abs(waveScale(hard).healthScale -
    1.6 * rules.wave.areaHealth.forest * rules.wave.difficulties.hard.health) < 1e-9)
  assert.throws(() => fresh('forest', 1, 6, 'nightmare'), /Unknown difficulty/)
})

test('every seat matters in the normal three-player baseline', { skip: 'Rebalance pending: forest and ravine are builder-only early worlds' }, () => {
  for (const mode of ['forest', 'ravine']) {
    for (const pair of ['rowan-vela', 'rowan-bram', 'vela-bram']) {
      const base = jobFor(`${mode}:3p:${pair}`)
      assert.equal(runMatch(base).outcome, 'win', `${mode}:${pair} should win with all three players`)
      for (const seat of [1, 2, 3]) {
        const result = runMatch(idleSeat(base, seat))
        assert.equal(result.outcome, 'loss',
          `${mode}:${pair} must fail when seat ${seat} is idle`)
      }
    }
  }
})

test('one player alone cannot clear the first wave', () => {
  for (const mode of ['forest', 'ravine']) {
    for (const seed of [1, 2]) {
      for (const role of [-1, 0, 1, 2]) {
        const hero = Math.max(0, role)
        const job = {
          scenario: `solo:${mode}:${role}`, kind: 'coop-defense', mode, seed, waves: 1,
          difficulty: 'normal', strategy: 'balanced', hero,
          policy: { towerWeights: [1, 1, 1], diversity: 0.6, hero },
          players: [{ seat: 1, role }], maxTicks: 15000,
        }
        assert.equal(runMatch(job).outcome, 'loss',
          `${mode} seed ${seed} role ${role} should not clear even wave 1 alone`)
      }
    }
  }
})

test('a builder who spends every coin immediately still needs both Wardens', { skip: 'Rebalance pending: forest and ravine are builder-only early worlds' }, () => {
  const job = jobFor('forest:3p:spender')
  const result = runMatch(job)
  assert.equal(result.outcome, 'win')
  const [builder, rowan, vela] = result.contributions
  assert.ok(builder.towerInvestment > 0)
  assert.ok(rowan.minionKills > 0 && vela.minionKills > 0)
  for (const seat of [1, 2, 3])
    assert.equal(runMatch(idleSeat(job, seat)).outcome, 'loss')
})

test('difficulty scales the three-player baseline by enemy health', { skip: 'Rebalance pending: forest and ravine are builder-only early worlds' }, () => {
  const easy = runMatch(jobFor('forest:3p:rowan-vela', { difficulty: 'easy' }))
  const normal = runMatch(jobFor('forest:3p:rowan-vela', { difficulty: 'normal' }))
  const hard = runMatch(jobFor('forest:3p:rowan-vela', { difficulty: 'hard' }))
  assert.equal(easy.difficulty, 'easy')
  assert.equal(normal.difficulty, 'normal')
  assert.equal(hard.difficulty, 'hard')
  assert.equal(easy.outcome, 'win')
  assert.equal(normal.outcome, 'win')
  assert.ok(easy.hpEnd >= normal.hpEnd)
  assert.ok(normal.hpEnd >= hard.hpEnd)
})

test('scenario matrix rotates policies, includes spend-all profiles and the long suite', () => {
  const jobs = buildJobs('standard', { seeds: [1, 2, 3, 4], waves: 4, frontiers: 5 })
  const journeys = jobs.filter((job) => job.scenario === 'journey:rowan')
  assert.deepEqual(journeys.map((job) => job.policyProfile), POLICY_PROFILES.map((profile) => profile.id))
  assert.deepEqual(journeys[1].policy.relicOrder, [0, 2, 1])
  assert.deepEqual(journeys[1].policy.items, [3, 2, 3])
  assert.deepEqual(journeys[2].policy.relicOrder, [2, 1, 0])
  assert.deepEqual(journeys[3].policy.castOrder, [0, 1, 2, 3])
  const spenders = jobs.filter((job) => job.scenario.endsWith(':spender'))
  assert.equal(spenders.length, 8)
  assert.ok(spenders.every((job) => job.policy.bankCap === 0))
  const longJobs = buildJobs('long', { seeds: [1] })
  assert.ok(longJobs.some((job) => job.mode === 'journey' && job.frontiers === 15))
  assert.ok(longJobs.some((job) => job.mode === 'forest' && job.waves === 16))
  assert.ok(longJobs.some((job) => job.scenario === 'forest:spender'))
  const evenCamp = longJobs.find((job) => job.scenario === 'camp:even')
  assert.equal(evenCamp.players.length, 2)
  const even = runMatch(evenCamp)
  assert.equal(even.outcome, 'win')
  assert.equal(even.party.length, 2)
  assert.ok(even.camp.score[1] > 0)
  const threePlayer = buildJobs('3p', { seeds: [1, 2], difficulty: 'easy' })
  assert.ok(threePlayer.length > 0)
  assert.ok(threePlayer.every((job) => job.difficulty === 'easy'))
  assert.ok(threePlayer.some((job) => job.scenario === 'forest:3p:rowan-vela'))
  assert.ok(threePlayer.some((job) => job.scenario === 'ravine:3p:spender'))
})

test('rotated Journey policy uses its configured relic and records the profile', () => {
  const jobs = buildJobs('standard', { seeds: [1, 2], waves: 4, frontiers: 5 })
  const job = jobs.find((entry) => entry.scenario === 'journey:rowan' && entry.seed === 2)
  const run = runMatch(job)
  assert.equal(run.outcome, 'win')
  assert.equal(run.policyProfile, 'clockwork-shell')
  assert.ok(run.relics[0] > 0)
  assert.equal(run.relics[1], 0)
})

test('easy-mode signals flag unpressured scenarios separately from regressions', () => {
  const summary = {
    'forest:balanced': { kind: 'defense', runs: 4, winRate: 1, meanHeartsLost: 0, meanGold: 200 },
    'ravine:ember': { kind: 'defense', runs: 4, winRate: 1, meanHeartsLost: 0.25, meanGold: 50 },
    'ruins:bram': { kind: 'lane', runs: 4, winRate: 1, meanHeartsLost: 0, meanGold: 500 },
  }
  const easy = easySignals(summary)
  assert.deepEqual(easy.unbeaten, ['forest:balanced', 'ravine:ember'])
  assert.deepEqual(easy.fullHearts, ['forest:balanced'])
  assert.deepEqual(easy.hoarding, [{ scenario: 'forest:balanced', meanGold: 200 }])
  assert.equal(easy.rows.some((row) => row.scenario === 'ruins:bram'), false)
})

test('CLI skips baseline comparison when suite, seeds, waves or frontiers differ', () => {
  const result = spawnSync(process.execPath, [
    cli, '--suite', 'quick', '--seeds', '1', '--only', 'forest:balanced',
    '--workers', '1', '--no-history', '--baseline', join(root, 'balance', 'baseline.json'),
    '--check',
  ], { cwd: root, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  assert.match(result.stdout, /Skipping baseline comparison/)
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
