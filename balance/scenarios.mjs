// Scenario matrix and policy presets for the balance simulator.
export const DEFAULT_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

export const TOWER_STRATEGIES = {
  balanced: { label: 'Balanced', policy: { towerWeights: [1, 1, 1], diversity: 0.6 } },
  watchtower: { label: 'Watchtower', policy: { towerWeights: [1, 0, 0] } },
  ember: { label: 'Ember', policy: { towerWeights: [0, 1, 0] } },
  spire: { label: 'Spire', policy: { towerWeights: [0, 0, 1] } },
}

// Rotate relic, item and skill policies across deterministic seeds so the
// standard matrix exercises every relic, Shell for physical heroes and
// alternative skill learning/casting orders without multiplying run counts.
export const POLICY_PROFILES = [
  {
    id: 'quickdraw-standard',
    label: 'Quickdraw · matched items · ultimate-first',
    policy: { relicOrder: [1, 2, 0], skillOrder: [3, 0, 1, 2], castOrder: [3, 2, 1, 0] },
  },
  {
    id: 'clockwork-shell',
    label: 'Clockwork · Shell for physical heroes · ultimate-first',
    policy: {
      relicOrder: [0, 2, 1], items: [3, 2, 3],
      skillOrder: [3, 0, 1, 2], castOrder: [3, 2, 1, 0],
    },
  },
  {
    id: 'treasury-basic-learning',
    label: 'Treasury · matched items · basics-first learning',
    policy: {
      relicOrder: [2, 1, 0],
      skillOrder: [0, 1, 2, 3], castOrder: [3, 2, 1, 0],
    },
  },
  {
    id: 'quickdraw-shell-basic',
    label: 'Quickdraw · Shell for physical heroes · basics-first learning and casting',
    policy: {
      relicOrder: [1, 2, 0], items: [3, 2, 3],
      skillOrder: [0, 1, 2, 3], castOrder: [0, 1, 2, 3],
    },
  },
]

export function profileForSeed(seed) {
  const index = (Math.max(1, Number(seed) || 1) - 1) % POLICY_PROFILES.length
  return POLICY_PROFILES[index]
}

export const HERO_OPTIONS = [
  { id: 'rowan', index: 0, name: 'Rowan' },
  { id: 'vela', index: 1, name: 'Vela' },
  { id: 'bram', index: 2, name: 'Bram' },
]

// Canonical three-player party: one builder and two different Wardens.
export const HERO_PAIRS = [
  { id: 'rowan-vela', heroes: [0, 1] },
  { id: 'rowan-bram', heroes: [0, 2] },
  { id: 'vela-bram', heroes: [1, 2] },
]

export const SUITES = {
  quick: {
    seeds: 2, waves: 4, frontiers: 5,
    strategies: ['balanced'], heroDefense: false, heroTeamDefense: false,
    ruinsTeam: false, camp: true, spender: false,
  },
  standard: {
    seeds: 4, waves: 4, frontiers: 5,
    strategies: ['balanced', 'watchtower', 'ember', 'spire'], heroDefense: true, heroTeamDefense: false,
    ruinsTeam: false, camp: true, spender: true,
  },
  full: {
    seeds: 6, waves: 8, frontiers: 10,
    strategies: ['balanced', 'watchtower', 'ember', 'spire'], heroDefense: true, heroTeamDefense: true,
    ruinsTeam: true, camp: true, spender: true,
  },
  long: {
    seeds: 4, waves: 16, frontiers: 15,
    strategies: ['balanced', 'watchtower', 'ember', 'spire'], heroDefense: true, heroTeamDefense: true,
    ruinsTeam: true, camp: true, spender: true,
  },
  // Three-player mission baseline. Run with --difficulty easy|normal|hard.
  '3p': {
    seeds: 4, waves: 4, frontiers: 5,
    threePlayer: true, difficulty: 'normal',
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
  const difficulty = overrides.difficulty ?? suite.difficulty ?? 'normal'

  if (suite.threePlayer) {
    for (const mode of ['forest', 'ravine']) {
      for (const pair of HERO_PAIRS) {
        for (const seed of seeds) {
          const profile = profileForSeed(seed)
          jobs.push({
            scenario: `${mode}:3p:${pair.id}`,
            kind: 'coop-defense',
            mode, seed, waves, strategy: 'balanced', difficulty,
            hero: pair.heroes[0],
            policy: { ...balanced, hero: pair.heroes[0], ...profile.policy },
            policyProfile: profile.id,
            players: [
              { seat: 1, role: -1 },
              { seat: 2, role: 'hero', hero: pair.heroes[0] },
              { seat: 3, role: 'hero', hero: pair.heroes[1] },
            ],
            maxTicks: 10000 * waves + 5000,
          })
        }
      }
      // A builder who spends every coin immediately must not make the two
      // Wardens redundant; the same scenario with an idle Warden is a test.
      for (const seed of seeds) {
        const profile = profileForSeed(seed)
        jobs.push({
          scenario: `${mode}:3p:spender`,
          kind: 'coop-defense',
          mode, seed, waves, strategy: 'balanced', difficulty,
          hero: HERO_PAIRS[0].heroes[0],
          policy: { ...balanced, ...profile.policy, bankCap: 0 },
          policyProfile: profile.id,
          players: [
            { seat: 1, role: -1 },
            { seat: 2, role: 'hero', hero: HERO_PAIRS[0].heroes[0] },
            { seat: 3, role: 'hero', hero: HERO_PAIRS[0].heroes[1] },
          ],
          maxTicks: 10000 * waves + 5000,
        })
      }
    }
    return jobs
  }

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
    if (suite.spender) {
      for (const seed of seeds) {
        jobs.push({
          scenario: `${mode}:spender`,
          kind: 'defense',
          mode, seed, waves, strategy: 'balanced',
          policy: { ...balanced, bankCap: 0 },
          maxTicks: 10000 * waves + 5000,
        })
      }
    }
    if (suite.heroDefense || suite.heroTeamDefense) {
      for (const hero of HERO_OPTIONS) {
        for (const seed of seeds) {
          const profile = profileForSeed(seed)
          jobs.push({
            scenario: `${mode}:hero:${hero.id}`,
            kind: 'coop-defense',
            mode, seed, waves, strategy: 'balanced',
            hero: hero.index, heroName: hero.name,
            players: [{ seat: 1, role: -1 }, { seat: 2, role: 'hero', hero: hero.index }],
            policy: { ...balanced, hero: hero.index, ...profile.policy },
            policyProfile: profile.id,
            maxTicks: 10000 * waves + 5000,
          })
        }
      }
    }
  }

  for (const hero of HERO_OPTIONS) {
    for (const seed of seeds) {
      const profile = profileForSeed(seed)
      jobs.push({
        scenario: `ruins:${hero.id}`,
        kind: 'lane',
        mode: 'ruins', seed, strategy: 'solo',
        hero: hero.index, heroName: hero.name,
        policy: { hero: hero.index, ...profile.policy },
        policyProfile: profile.id,
        maxTicks: 25000,
      })
    }
  }
  if (suite.ruinsTeam) {
    for (const hero of HERO_OPTIONS) {
      for (const seed of seeds) {
        const profile = profileForSeed(seed)
        jobs.push({
          scenario: `ruins:team:${hero.id}`,
          kind: 'lane-coop',
          mode: 'ruins', seed, strategy: 'builder+hero',
          hero: hero.index, heroName: hero.name,
          players: [{ seat: 1, role: -1 }, { seat: 2, role: 'hero', hero: hero.index }],
          policy: { ...balanced, hero: hero.index, ...profile.policy },
          policyProfile: profile.id,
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
      // One bot-controlled ranger on each side equalizes the player damage and
      // cooldown advantage so the camp scenario also measures team/side balance.
      jobs.push({
        scenario: 'camp:even',
        kind: 'camp',
        mode: 'camp', seed, strategy: 'camp-ai-even',
        players: [{ seat: 1 }, { seat: 2 }],
        policy: {},
        maxTicks: 5000,
      })
    }
  }

  for (const hero of HERO_OPTIONS) {
    for (const seed of seeds) {
      const profile = profileForSeed(seed)
      jobs.push({
        scenario: `journey:${hero.id}`,
        kind: 'journey',
        mode: 'journey', seed, frontiers, strategy: 'balanced',
        hero: hero.index, heroName: hero.name,
        policy: { ...balanced, hero: hero.index, ...profile.policy },
        policyProfile: profile.id,
        maxTicks: 12000 * frontiers + 10000,
      })
    }
  }
  return jobs
}

export function jobKey(job) {
  return job.scenario
}
