# Headless balance simulation

The balance simulator runs deterministic, browser-free matches with AI players and
summarizes how the current catalog performs across seeds, modes, tower builds and
heroes. It is meant to be run after content or feature edits, before and after a
rebalance, and periodically to track long-run trends.

Everything goes through the real simulation modules (`public/state.js`,
`public/actions.js`, `public/sim.js`). Bots only observe game state and issue
validated `act` commands, so their results are constrained by the same rules,
pathfinding, cooldowns, allowances and economy as browser players. The runner
never mutates a match directly.

## Quick start

From the repository root, with Node 24:

```sh
# Standard matrix: forest/ravine build profiles, co-op hero defense,
# Sunken Road heroes, Timberwatch bot and three Journey campaigns.
node balance/cli.mjs

# Fast smoke run (fewer seeds and profiles)
node balance/cli.mjs --suite quick

# Larger long-horizon run: more seeds, 8 defense waves, 10 Journey frontiers
node balance/cli.mjs --suite full --workers 8

# Arbitrary long-horizon checks
node balance/cli.mjs --only forest,ravine --waves 16 --seeds 8
node balance/cli.mjs --only journey:rowan --frontiers 20 --seeds 4

# Compare/detect regressions against the committed baseline
node balance/cli.mjs --suite standard --check

# Save full per-run data (trajectories, wave records, area records)
node balance/cli.mjs --json balance-report.json --details

# After an intentional balance change, refresh the committed baseline
node balance/cli.mjs --suite standard --update-baseline

# Review long-term local history
node balance/cli.mjs --trend 10
```

Useful options: `--seeds N`, `--waves N`, `--frontiers N`,
`--only a,b` (substring match on scenario keys), `--workers N`, `--json PATH`,
`--baseline PATH`, `--no-baseline`, `--history PATH`, `--no-history`,
`--update-baseline [PATH]`, `--check`, `--details`, `--trend [N]`, `--help`.

By default each run appends a compact summary to the git-ignored
`.bramblewatch-balance-history.jsonl`. `balance/baseline.json` is the committed
reference snapshot for the `standard` suite.

## What is simulated

| Scenario key | Mode | Players | What it exercises |
|---|---|---|---|
| `forest:<strategy>` | Endless defense | Solo builder | Tower placement, mazing, economy, wave scaling |
| `ravine:<strategy>` | Endless ravine | Solo builder | Meandering lane, banks, bogs and highlands |
| `forest:hero:<hero>` / `ravine:hero:<hero>` | Defense | Builder + hero | Co-op allowance, tower + hero kit interaction |
| `ruins:<hero>` | Sunken Road | Solo hero | Lane pushing, Rook, vanguards, hero kits |
| `ruins:team:<hero>` (full suite) | Sunken Road | Builder + hero | Ruin pads, lane towers, repairs, team play |
| `camp:bot` | Timberwatch practice | Bot ranger | Bot-vs-bot rifle battle duration and score |
| `journey:<hero>` | Journey | Solo role-switching player | Discoveries, relics, 3 defense areas, Sunken Road, Timberwatch and onward cycles |

Tower strategies are `balanced` (mixed with a diversity preference),
`watchtower`, `ember` and `spire`. Suites:

- **quick**: 2 seeds, 4 waves, 5 frontiers, balanced defense + all heroes +
  camp + Journey.
- **standard** (default): 4 seeds, 4 waves, 5 frontiers, all four tower
  strategies, co-op hero defense, all heroes in Sunken Road and Journey, camp.
- **full**: 6 seeds, 8 waves, 10 frontiers, plus `ruins:team:*` (and co-op hero
  defense). Good for long-horizon scaling and trends.

Seeds are deterministic and fixed (`1..N` by default) so two runs against the
same catalog are bit-for-bit identical, including all metrics. Parallel worker
threads only change wall-clock run time.

## AI players

`balance/bot.mjs` contains the headless policies:

- **Builder macro**: computes the current raider route, scores candidate tower
  positions by expected wave damage per gold (coverage, terrain speed/range,
  enemy armor/resist and splash, including route changes from mazing), and
  compares them with upgrades. It respects tower/level limits, placement
  allowances, builder travel/construction range, bogs/highlands and hero
  connectivity through `preview`/`act`.
- **Economy discipline**: an estimator compares total tower output for the
  upcoming wave against scaled enemy HP (`defenseMargin`). The bot stops
  spending once its defense is comfortable, which models saving gold across
  Journey sectors instead of wasting it in obsolete sectors. `balanced` also
  uses a `diversity` penalty so it mixes tower types; the mono strategies show
  each tower's ceiling.
- **Lifecycle**: discovers ruin sites, picks relics, deploys/switches roles
  when planning allows, equips matching items (Fang physical, Prism magic),
  learns skills (ultimate first when unlocked), and redeploys through the
  normal validation rules.
- **Hero micro**: focuses raiders closest to the keep in defense waves, pushes
  with the lane in the Sunken Road, and casts ready skills at valid targets
  with range/shape checks. A builder in the Sunken Road repairs damaged nearby
  structures for 5 gold.
- **Timberwatch**: drives its rifleman through `campInput` using the existing
  `public/camp-ai.js` decision helper, so the camp match is played under normal
  movement, aim and fire rules.

Policies are plain objects (`towerWeights`, `diversity`, `upgradeBias`,
`defenseMargin`, `relicOrder`, `skillOrder`, `castOrder`, `items`,
`buildDuringCombat`) so new build styles or balance hypotheses are easy to add
in `balance/scenarios.mjs` or via a custom `runMatch({ policy })` call.

## Metrics and reports

`balance/runner.mjs` records per-match and per-scenario summaries:

- `winRate`, `wins/losses/timeouts`, `failureCounts` (where and why a run
  stopped, e.g. `ravine:hearts@f3:w2` or `camp@5`).
- `meanHearts`, `minHearts`, `meanHeartsLost` for defense and Journey (ignored
  for lane/camp, where hearts are not the fail condition).
- `meanSeconds`, `meanTicks`, `medianTicks` (20 Hz ticks and simulated seconds).
- `meanGold`, `meanTowers`, `meanTowerInvestment`, `meanHeroLevel`.
- `meanFrontiersCleared` for Journey; `meanCampTime` and
  `meanCampScoreDiff` for Timberwatch.
- Per-run `waves` (ticks, hearts lost, gold, towers, cleared) and Journey
  `areas` (ticks, hearts/gold, towers, relics, camp result).

The CLI prints a readable table, compares against
`balance/baseline.json` with deltas, and can flag regressions
(`--check`): win-rate drops, defense/Journey heart losses, fewer Journey
frontiers cleared, or a visibly slower Sunken Road clear.

## Regular balancing workflow

1. Make a content or code change.
2. Run `node catalog.mjs` (for JSON) and `node balance/cli.mjs --suite standard`.
   Read the baseline delta table and, with `--details`, wave leak and Journey
   area timings.
3. If the change was an intentional rebalance, run
   `node balance/cli.mjs --suite standard --update-baseline` and commit the
   updated `balance/baseline.json` with the change.
4. For long-term tracking, keep the local history file (or point
   `--history` at a shared file). `--trend 10` prints compact historical runs
   with catalog hashes, win rates, defense hearts, Journey frontiers, lane
   times and camp times.
5. Periodically run a long-horizon pass, e.g.
   `node balance/cli.mjs --suite full --workers 8` and/or
   `node balance/cli.mjs --only forest,ravine --waves 16 --seeds 8`.

Because the catalog hash is derived from all five JSON files, history entries
immediately show which config revision produced which balance point.

## Design notes and limits

- Bots are intentionally bounded approximations of competent players, not
  optimal solvers. They use the public `act`/`preview` contracts and the
  catalog's own scaling formulas for their threat estimator; if a new mechanic
  changes scaling or adds a resource the bot does not understand, extend the
  policy rather than hardcoding outcomes.
- Practice Sunken Road matches end at the first victory (`depth > 1`); the
  game intentionally generates a fresh random map on `onward`, so the
  simulator stops before that random step. Use Journey for long multi-area
  runs.
- `camp:bot` plays one bot-controlled ranger with AI teammates against AI
  opponents; it measures the practice battle under the shared rifleman bot AI
  rather than modeling human Capture-the-Flag skill.
- Combat runs in deterministic 20 Hz ticks; seeds control generated terrain
  and lane shapes. Keep the committed baseline generated with the standard
  suite/seeds so deltas are comparable.
- Tests for the simulator itself are in `balance.test.mjs` and run with the
  normal `node --test` suite.

## Agent checklist

- Bots must keep playing only through validated `act` commands; do not mutate
  game state from `balance/` code.
- After content or simulation changes, run `node catalog.mjs`,
  `node --test`, and `node balance/cli.mjs --suite standard`. Use `--details`
  and `--json` when investigating specific leaks or timings.
- Only refresh `balance/baseline.json` with
  `node balance/cli.mjs --suite standard --update-baseline` for intentional
  rebalances, and commit it with the change.
- Add new build/hero policies or scenarios in `balance/scenarios.mjs`; keep
  `balance/runner.mjs` metrics stable so baseline diffs remain comparable.
- Remember practice Sunken Road stops at first victory, Timberwatch uses the
  shared rifleman bot AI, and long runs can use `--waves`, `--frontiers`,
  `--seeds` or `--suite full`.
