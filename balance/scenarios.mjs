// Scenario matrix and policy presets for the balance simulator.
export const DEFAULT_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

export const TOWER_STRATEGIES = {
  balanced: { label: 'Balanced', policy: { towerWeights: [1, 1, 1], diversity: 0.6 } },
  watchtower: { label: 'Watchtower', policy: { towerWeights: [1, 0, 0] } },
  ember: { label: 'Ember', policy: { towerWeights: [0, 1, 0] } },
  spire: { label: 'Spire', policy: { towerWeights: [0, 0, 1] } },
}

export const HERO_OPTIONS = [
  { id: 'rowan', index: 0, name: 'Rowan' },
  { id: 'vela', index: 1, name: 'Vela' },
  { id: 'bram', index: 2, name: 'Bram' },
]

export const SUITES = {
  quick: {
    seeds: 2, waves: 4, frontiers: 5,
    strategies: ['balanced'], heroDefense: false, heroTeamDefense: false,
    ruinsTeam: false, camp: true,
  },
  standard: {
    seeds: 4, waves: 4, frontiers: 5,
    strategies: ['balanced', 'watchtower', 'ember', 'spire'], heroDefense: true, heroTeamDefense: false,
    ruinsTeam: false, camp: true,
  },
  full: {
    seeds: 6, waves: 8, frontiers: 10,
    strategies: ['balanced', 'watchtower', 'ember', 'spire'], heroDefense: true, heroTeamDefense: true,
    ruinsTeam: true, camp: true,
  },
}

export function buildJobs(suiteName = 'standard', overrides = {}) {
  const suite = { ...(SUITES[suiteName] ?? SUITES.standard), ...overrides }
  const seedCount = overrides.seeds ?? suite.seeds
  const seeds = Array.isArray(seedCount)
    ? seedCount
    : DEFAULT_SEEDS.slice(0, Math.max(1, Math.min(DEFAULT_SEEDS.length, Number(seedCount) || suite.seeds)))
  const waves = suite.waves
  const frontiers = suite.frontiers
  const jobs = []
  const balanced = TOWER_STRATEGIES.balanced.policy

  for (const mode of ['forest', 'ravine']) {
    for (const strategy of suite.strategies) {
      const preset = TOWER_STRATEGIES[strategy]
      if (!preset) continue
      for (const seed of seeds) {
        jobs.push({
          scenario: `${mode}:${strategy}`,
          kind: 'defense',
          mode, seed, waves, strategy,
          policy: { ...preset.policy },
          maxTicks: 10000 * waves + 5000,
        })
      }
    }
    if (suite.heroDefense || suite.heroTeamDefense) {
      for (const hero of HERO_OPTIONS) {
        for (const seed of seeds) {
          jobs.push({
            scenario: `${mode}:hero:${hero.id}`,
            kind: 'coop-defense',
            mode, seed, waves, strategy: 'balanced',
            hero: hero.index, heroName: hero.name,
            players: [{ seat: 1, role: -1 }, { seat: 2, role: 'hero', hero: hero.index }],
            policy: { ...balanced, hero: hero.index },
            maxTicks: 10000 * waves + 5000,
          })
        }
      }
    }
  }

  for (const hero of HERO_OPTIONS) {
    for (const seed of seeds) {
      jobs.push({
        scenario: `ruins:${hero.id}`,
        kind: 'lane',
        mode: 'ruins', seed, strategy: 'solo',
        hero: hero.index, heroName: hero.name,
        policy: { hero: hero.index },
        maxTicks: 25000,
      })
    }
  }
  if (suite.ruinsTeam) {
    for (const hero of HERO_OPTIONS) {
      for (const seed of seeds) {
        jobs.push({
          scenario: `ruins:team:${hero.id}`,
          kind: 'lane-coop',
          mode: 'ruins', seed, strategy: 'builder+hero',
          hero: hero.index, heroName: hero.name,
          players: [{ seat: 1, role: -1 }, { seat: 2, role: 'hero', hero: hero.index }],
          policy: { ...balanced, hero: hero.index },
          maxTicks: 25000,
        })
      }
    }
  }

  if (suite.camp) {
    for (const seed of seeds) {
      jobs.push({
        scenario: 'camp:bot',
        kind: 'camp',
        mode: 'camp', seed, strategy: 'camp-ai',
        policy: {},
        maxTicks: 5000,
      })
    }
  }

  for (const hero of HERO_OPTIONS) {
    for (const seed of seeds) {
      jobs.push({
        scenario: `journey:${hero.id}`,
        kind: 'journey',
        mode: 'journey', seed, frontiers, strategy: 'balanced',
        hero: hero.index, heroName: hero.name,
        policy: { ...balanced, hero: hero.index },
        maxTicks: 12000 * frontiers + 10000,
      })
    }
  }
  return jobs
}

export function jobKey(job) {
  return job.scenario
}
