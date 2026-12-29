# Headless balance simulation

The balance simulator runs deterministic, browser-free matches with AI players and
summarizes how the current catalog performs across seeds, modes, tower builds and
heroes. It is meant to be run after content or feature edits, before and after a
rebalance, and periodically to track long-run trends.

Everything goes through the real simulation modules (`public/state.js`,
`public/actions.js`, `public/sim.js`). Bots only observe game state and issue
validated `act` commands, so their results are constrained by the same rules,
pathfinding, cooldowns, building slots and economy as browser players. The runner
never mutates a match directly.

## Quick start

From the repository root, with Node 24:

```sh
# Standard matrix: forest/ravine build profiles, co-op hero defense,
# Sunken Road heroes, Timberwatch bot and three Journey campaigns.
node balance/cli.mjs

# Fast smoke run (fewer seeds and profiles)
node balance/cli.mjs --suite quick

# Larger run: more seeds, 8 defense waves, 10 Journey frontiers
node balance/cli.mjs --suite full --workers 8

# Long-horizon check: 16 defense waves and 15 Journey frontiers
node balance/cli.mjs --suite long --workers 8

# Arbitrary long-horizon checks
node balance/cli.mjs --only forest,ravine --waves 16 --seeds 8
node balance/cli.mjs --only journey:rowan --frontiers 20 --seeds 4

# Builder-only early-world party baselines and difficulty curve
node balance/cli.mjs --suite 3p --difficulty normal
node balance/cli.mjs --suite 4p --difficulty normal
node balance/cli.mjs --suite 5p --difficulty normal
node balance/cli.mjs --suite 3p --difficulty easy
node balance/cli.mjs --suite 3p --difficulty hard

# Compare/detect regressions against the suite's committed baseline
node balance/cli.mjs --suite standard --check
node balance/cli.mjs --suite 3p --difficulty normal --check
node balance/cli.mjs --suite 4p --difficulty normal --check
node balance/cli.mjs --suite 5p --difficulty normal --check
node balance/cli.mjs --suite long --check

# Save full per-run data (trajectories, wave records, area records)
node balance/cli.mjs --json balance-report.json --details

# After an intentional balance change, refresh the suite's committed baseline
node balance/cli.mjs --suite standard --update-baseline
for suite in 3p 4p 5p; do
  for difficulty in easy normal hard; do
    node balance/cli.mjs --suite "$suite" --difficulty "$difficulty" --update-baseline
  done
done
node balance/cli.mjs --suite full --update-baseline
node balance/cli.mjs --suite long --update-baseline

# Review long-term local history
node balance/cli.mjs --trend 10
```

Useful options: `--seeds N`, `--waves N`, `--frontiers N`,
`--difficulty easy|normal|hard|brutal|nightmare`, `--only a,b` (substring match on scenario
keys), `--workers N`, `--json PATH`, `--baseline PATH`, `--no-baseline`,
`--history PATH`, `--no-history`, `--update-baseline [PATH]`, `--check`,
`--details`, `--trend [N]`, `--help`.

By default each run appends a compact summary to the git-ignored
`.bramblewatch-balance-history.jsonl`. Committed reference snapshots are
`balance/baseline.json` (`standard`), `balance/baseline-full.json` (`full`),
`balance/baseline-long.json` (`long`), and for each of the `3p`, `4p` and `5p`
suites `balance/baseline-<suite>.json` (`normal`),
`balance/baseline-<suite>-easy.json` and `balance/baseline-<suite>-hard.json`.
`quick` has no default baseline. A baseline is only compared when its suite,
difficulty, seeds, waves and frontiers match the current run; mismatches are
skipped with a note instead of producing noisy deltas across different
matrices. `--update-baseline` without a path writes the suite's default
baseline file.

## What is simulated

| Scenario key | Mode | Players | What it exercises |
|---|---|---|---|
| `forest:<strategy>` | Endless · Mosswood Pass | Solo builder | Tower placement, mazing, economy, wave scaling |
| `ravine:<strategy>` | Endless · The Ravine | Solo builder | Meandering lane, banks, bogs and highlands |
| `forest:spender` / `ravine:spender` | Endless | Solo builder | Balanced builds that keep investing surplus gold instead of banking it |
| `forest:hero:<hero>` / `ravine:hero:<hero>` | Defense | Builder plus a hero slot | Two-player check; early worlds are builder-only, so both seats practise as builders |
| `forest:<N>p:builders` / `ravine:<N>p:builders` (N = 3, 4, 5) | Defense | Three, four or five builders | Builder-only early-world party baselines with rotated policies |
| `forest:<N>p:spender` / `ravine:<N>p:spender` (N = 3, 4, 5) | Defense | Three, four or five builders | Every builder spends every available coin immediately |
| `ruins:<hero>` | Sunken Road | Solo hero | Lane pushing, Rook, vanguards, hero kits |
| `ruins:team:<hero>` (full/long) | Sunken Road | Builder + hero | Ruin pads, lane towers, repairs, team play |
| `camp:bot` | Timberwatch practice | Bot ranger | Bot-vs-bot rifle battle duration and ticket countdown |
| `camp:even` | Timberwatch practice | Bot ranger per team | Equalized player-controlled rangers on both sides; checks side/team balance |
| `journey:<hero>` | Journey | Solo role-switching player | Discoveries, exploration finds, defense areas, Sunken Road, Timberwatch and onward cycles |

Tower strategies are `balanced` (mixed with a diversity preference),
`watchtower`, `ember` and `spire`. Item and skill policies rotate by seed
across the hero scenarios so every seed set exercises matched items, Shell on
physical heroes and alternative skill-learning/casting orders (see
`POLICY_PROFILES` in `balance/scenarios.mjs`). Bots do not detour into the
hidden forest trails, so the baselines measure play without exploration finds. Suites:

- **quick**: 2 seeds, 4 waves, 5 frontiers, balanced defense + all heroes +
  camp + Journey (smoke run, no default baseline).
- **standard** (default): 4 seeds, 4 waves, 5 frontiers, all four tower
  strategies, spend-all defense profiles, co-op hero defense, all heroes in
  Sunken Road and Journey, camp.
- **full**: 6 seeds, 8 waves, 10 frontiers, plus `ruins:team:*` (and co-op hero
  defense).
- **long**: 4 seeds, 16 waves, 15 frontiers, all strategies, co-op defense,
  Sunken Road teams, spend-all profiles, camp and Journey. Use it to see
  scaling pressure and late-game economy trends.
- **3p / 4p / 5p**: 4 seeds, 4 waves, both early builder-only defense maps and
  the spend-all builder profile, with 3, 4 or 5 builder seats. Run them with
  `--difficulty easy|normal|hard|brutal|nightmare` to check the committed difficulty curves.

### Party-size baselines and difficulty scaling

Mosswood Pass and Ravine (including Endless on those worlds) are early builder-only
worlds, so the `3p`, `4p` and `5p` suites are all-builder parties of those
sizes defending four waves with rotated skill/item profiles. The normal baselines
are calibrated so that hard difficulty is barely winnable with lower remaining
hearts, while:

- all three, four or five builders win, with pressure along the way;
- a solo builder still cannot clear even wave 1 at the unscaled one-player
  curve;
- builders who spend every coin immediately still win together, ending near
  zero banked gold;
- later hero-enabled parties use the separate `heroes` scaling table, keeping
  the original three-player builder-plus-two-Wardens curve while scaling four
  and five active characters to the same pressure.

Difficulty is an enemy health and optional attack multiplier per level in
`config/wave.json`. Gold rewards do not scale with difficulty, so Easy is more
forgiving and Hard forces tighter builds and hero play. `areaHealth` in
`wave.json` applies a small per-area correction so the seeded forest and ravine
layouts share one accessible curve. `partyHealth` maps each party shape
(`builder` when every active character is a builder, `heroes` when any Warden
is active) and player count to an enemy-health multiplier; optional
`partyAreaHealth` adds a per-area correction for that shape, and
`partyWeights` weights human and AI seats. Counts between configured keys
interpolate. This lookup lives in the shared `partyHealthScale` helper used by
waves, the Sunken Road, Rook and Last Light. Current values live in
`config/wave.json` and the committed baselines.

The server mirrors connected human seats and AI companions into the world; the
active deployed roster is locked when each world's first wave begins and stays
fixed for that world (including all four endless waves and a Journey frontier).
Changes to who is active take effect in the next world. Headless simulations
have no server roster, so every deployed bot counts as a human-scale player and
the committed baselines stay comparable. Difficulty is stored on the run and
visible in the lobby; the game scales wave, lane, Rook and Last Light enemy
health by it.

The committed party baselines, difficulty curves and `balance.test.mjs` own the
current win rates, hearts and invariants. In general, normal party
configurations should clear consistently with pressure, Easy should be more
forgiving, solo builders should still feel the early-world wall, and Hard
should be barely winnable with losses spread across real pressure points
rather than one fixed wall. Act I Journey normal campaigns should complete
every frontier with pressure while hard depends on route and heart luck.

Seeds are deterministic and fixed (`1..N` by default) so two runs against the
same catalog are bit-for-bit identical, including all metrics. Parallel worker
threads only change wall-clock run time. By default the CLI uses all available
CPU cores (use `--workers N` to leave headroom or cap large hosts) and
dispatches the longest Journey and camp matches first so workers stay busy at
the tail of the matrix.

## AI players

`balance/bot.mjs` contains the headless policies:

- **Builder macro**: builds a timing model of the current raider route with
  terrain speed, corner pauses, slow fields and the full spawn sequence. It
  scores every candidate tower and upgrade by marginal expected kills per gold
  on the whole route, using per-enemy armor/resist, actual coverage time,
  route-loop splash density, and route changes from mazing (including the
  longer exposure existing towers gain on the new route). This directly
  compares tower DPS, upgrades and new construction, and favors covering more
  of the lane and its loops in ravine and forest mazes. It respects
  tower/level limits, building slots, construction travel, bogs/highlands,
  line-of-sight-friendly positions for the Rook arena's road and flags, and hero
  connectivity.
- **Economy discipline**: default bots spend every available coin on the best
  affordable build or upgrade instead of banking. `defenseMargin` and
  `bankCap` remain optional policy knobs for cautious experiments; the
  spend-all scenarios explicitly set `bankCap: 0`. Candidate lists are cached
  per structural state so combat bounties can immediately buy the next
  affordable option. In legacy Journey planning the bot sells towers left in
  cleared sectors (`liquidateOld`); Act I keeps old garrisons. `balanced` uses
  a small `diversity` penalty to mix tower types; the mono strategies show
  each tower's ceiling.
- **Lifecycle**: discovers ruin sites, deploys/switches roles when planning
  allows, uses each named hero's starting inventory, learns and casts skills
  in the policy's order, and redeploys through the normal validation rules.
  Journey bots spend local gold as builders, pre-position heroes at Rime Cut's
  winch, Lamp House cranks and Rook's arena during planning, drive a
  Rifleman through the yard, ferry and arena flag battles, and redeem Act I gates as
  completing the campaign. Scenario item policy fields remain in reports as
  legacy profile metadata; bots do not create or swap items.
- **Hero micro**: focuses raiders closest to the keep in defense waves, holds
  objective rings, dodges Rook's floor warnings and attacks him from a clear line of sight,
  pushes with the lane in the Sunken Road, prioritizes flag bearers and casts
  ready skills at valid targets with range/shape checks. A builder in the
  Sunken Road repairs damaged nearby structures for 5 gold.
- **Timberwatch**: drives its rifleman through `campInput` using the existing
  `public/camp-ai.js` decision helper, so the camp match is played under normal
  movement, aim and fire rules.

Policies are plain objects (`towerWeights`, `diversity`, `upgradeBias`,
`defenseMargin`, `bankCap`, `liquidateOld`, `skillOrder`,
`castOrder`, `items`, `buildDuringCombat`) so new build styles or balance
hypotheses are easy to add in `balance/scenarios.mjs` or via a custom
`runMatch({ policy })` call. Each rotated run records its `policyProfile` in
the JSON report.

## Metrics and reports

`balance/runner.mjs` records per-match and per-scenario summaries:

- `winRate`, `wins/losses/timeouts`, `failureCounts` (where and why a run
  stopped, e.g. `ravine:hearts@f3:w2` or `camp@5`).
- `meanHearts`, `minHearts`, `meanHeartsLost` for defense and Journey (ignored
  for lane/camp, where hearts are not the fail condition).
- `meanSeconds`, `meanTicks`, `medianTicks` (20 Hz ticks and simulated seconds).
- `meanGold`, `meanTowers`, `meanTowerInvestment`, `meanHeroLevel`.
- Per-run `contributions` per seat: role, tower count/investment and
  hero/tower kill totals, including helper `idle: true` seats for role tests.
- `meanFrontiersCleared` for Journey; `meanCampTime` and
  `meanCampTicketDiff` for Timberwatch.
- Per-run `waves` (ticks, hearts lost, gold, towers, cleared) and Journey
  `areas` (ticks, hearts/gold, towers, exploration finds, camp result).

The CLI prints a readable table, compares against the suite's baseline with
deltas, and can flag regressions (`--check`): win-rate drops, defense/Journey
heart losses, fewer Journey frontiers cleared, or a visibly slower Sunken Road
clear. It also prints **easy-mode signals** separately from regressions: no
losses, no hearts lost, or large banked gold (150+ mean) for defense/Journey
scenarios. These are warnings that the current content may lack pressure, not
failures; use the `long` suite and `--details` to judge whether scaling is
actually rising.

## Regular balancing workflow

1. Make a content or code change.
2. Run `node catalog.mjs` (for JSON), `node balance/cli.mjs --suite standard`
   and the party-size baselines (`--suite 3p`, `4p`, `5p` with
   `--difficulty easy|normal|hard|brutal|nightmare`). Read the baseline delta table, easy-mode
   signals and, with `--details`, wave leak and Journey area timings.
3. If the change was an intentional balance or simulation change, run
   `--update-baseline` for each affected suite (`standard`, `3p`, `4p`, `5p`,
   `full`, `long`) and commit the updated `balance/baseline*.json` files with
   the change.
4. For long-term tracking, keep the local history file (or point
   `--history` at a shared file). `--trend 10` prints compact historical runs
   with catalog hashes, win rates, defense hearts, Journey frontiers, lane
   times and camp times.
5. Periodically run the long-horizon suite:
   `node balance/cli.mjs --suite long --workers 8`.

Because the catalog hash is derived from the config files, history entries
immediately show which config revision produced which balance point.

## Balancing learnings

- **Strengthen the benchmark before tuning the catalog.** A bot that banks gold
  made old worlds look harder than they were once a spender or a mazing build
  was found. Make the baseline agent spend all legal gold, compare upgrades
  against new towers by marginal expected kills per gold, model the whole
  route including turns/terrain/slow/splash density, and score rerouted mazes
  against every existing tower. This raised the bar for both normal and hard
  and exposed worlds whose budgets were previously supported by carried gold
  or overkill-blind estimates.
- **Tune normal and hard with different levers.** Shared per-world gold is
  discrete: one coin can cross a tower cost and flip several seeds, and the
  same budget must serve every difficulty. Keep normal budgets high enough for
  reliable clears across heroes and seeds, then use the global difficulty
  health multiplier to make hard barely winnable. Hard targets are not "all
  seeds win": measure win rate over the seed set and check that losses are
  spread across real pressure points rather than a single wall.
- **Use the economy where it is expressive.** For defense worlds, local gold
  changes coverage and upgrade depth. For objective worlds, the useful lever is
  often the mechanic itself: Rime's winch/bypass and Rook's arena stream/flags/phases
  produced losses that extra gold did not fix until the bot understood them. Lane sieges, camp and Ferry Bell are less sensitive to local gold than
  to roles and objective execution.
- **Measure whole campaigns, not just isolated worlds.** Hearts are shared
  across Act I. A normal world that survives at one heart can make a later
  seed look broken even when that later world is fine in isolation. Conversely,
  isolation helpers (`reach`) skip hero levels, skills, discoveries and buffs;
  they are useful for mechanic debugging but can exaggerate late difficulty.
  Tune with real progression runs across all heroes and seeds, then inspect
  per-area heart loss and failures.
- **Party scaling is nonlinear and seed-dependent.** More builders add action
  throughput, not extra shared gold or slots, so increasing health scaling is
  a steep lever. The 3 / 4 / 5 builder curve may need slightly different values,
  and the ravine party-area correction may need separate tuning from forest, to
  keep both maps' hard curves comparable. Always test both maps and the
  spend-all profile at committed seeds because tower cost thresholds make
  adjacent seeds swing sharply.
- **Bot gaps are balance findings.** Several apparent world walls were missing
  AI capabilities: light worlds need an explicit `start` action; solo Journey
  needs planning-phase builder↔hero/ranger role switches; heroes must
  pre-position at winches, cranks and rings; and special bypass runners at
  Rime Cut and Rook's arena stream must be in the threat profile or the bot
  overbuilds the main loop and leaks the tail. When a world looks impossible, compare bot
  behavior against the objective and add the missing mechanic to both the bot
  and the test before changing numbers.
- **Performance is part of the loop.** Candidate evaluation multiplies by
  structural changes, and path previews are expensive on grown Journey maps.
  Cache terrain/buildability per world, cache affordable build/upgrade lists
  per structural state (excluding gold/unit counts), evaluate blocking-tile
  routes once per structural state, and reuse old-tower breakdowns on unchanged
  routes. The shared simulation also caches per-game map lookups, static
  pathing clearance (invalidated on frontier, blocks, saved lanes and light
  setup), voxel tile bounds/height grids, and reuses interval and camp-solver
  scratch buffers. Without these, full ten-world baselines make iteration
  impractical.
- **Keep baselines and tests honest.** `buildJobs` must stamp the requested
  difficulty on every scenario (not only party suites), runner Journey wins
  must recognize the Act I gates as frontier-10 completion, and tests that
  assumed the old opening gold or handover text need to derive from
  `act1Gold`. Refresh every affected suite baseline together so the catalog
  hash and metrics stay comparable, and keep old hard numbers out of docs once
  difficulty scaling changes.

For the concrete Act I result and world-by-world notes, see the
[Act I balancing record](design/act-i-balance.md).

## Design notes and limits

- Bots are intentionally bounded approximations of competent players, not
  optimal solvers. They use the public `act`/`preview` contracts and the shared
  `waveScale` helper in `public/config.js` for their threat estimator; if a
  new mechanic or world changes scaling, update that helper and extend the
  policy rather than duplicating or hardcoding formulas.
- Practice Sunken Road matches end at the first victory (`depth > 1`); the
  game intentionally generates a fresh random map on `onward`, so the
  simulator stops before that random step. Use Journey for long multi-area
  runs. New Journeys complete Act I when Rook falls and opens the
  refuge gates; the simulator records that tenth area and ends the run there
  even when a higher frontier target is requested. Local `act1Gold` budgets
  are tuned per world with normal clears reliable and hard barely winnable.
- `camp:bot` plays one bot-controlled ranger with AI teammates against AI
  opponents; it measures the practice battle under the shared rifleman bot AI
  rather than modeling human Capture-the-Flag skill. `camp:even` puts a
  bot-controlled ranger on both teams, equalizing the player damage/cooldown
  advantage to expose side or team bias. Both camp scenarios are deterministic
  and seed-independent because the camp map is fixed.
- Combat runs in deterministic 20 Hz ticks; seeds control generated terrain
  and lane shapes. Keep each committed baseline generated with its own suite
  and seeds so deltas are comparable; the CLI refuses to diff mismatched
  suites, seeds, waves or frontiers.
- Tests for the simulator itself are in `balance.test.mjs` and run with the
  normal `node --test` suite.

## Agent checklist

- Bots must keep playing only through validated `act` commands; do not mutate
  game state from `balance/` code.
- After content or simulation changes, run `node catalog.mjs`,
  `node --test`, and `node balance/cli.mjs --suite standard` plus
  `--suite 3p`, `4p`, `5p --difficulty normal`. Use `--details` and `--json`
  when investigating specific leaks or timings, and run `--suite long` for
  scaling/economy checks.
- Refresh affected baselines with
  `node balance/cli.mjs --suite <standard|3p|4p|5p|full|long> --update-baseline`
  (add `--difficulty easy|normal|hard|brutal|nightmare` for `3p`, `4p`, `5p`) only for
  intentional balance or simulation changes, and commit them with the change.
- Add new build/hero policies or scenarios in `balance/scenarios.mjs`; keep
  `balance/runner.mjs` metrics stable so baseline diffs remain comparable.
- Keep scaling formulas in the shared `waveScale` helper so bots and the
  simulation stay in sync.
- Remember practice Sunken Road stops at first victory and Timberwatch uses
  the shared rifleman bot AI.


## Maul War dedicated runner

Maul War is outside the Journey and Endless suites. Use `balance/maul.mjs` to
drive the shared captain against scripted one-note opponents through the same
validated `act`/`step` surface as the game:

```sh
node balance/maul.mjs --seeds 1-4 --difficulty normal --style mason --opponent mixed --both-sides --json /tmp/maul.json
node balance/maul.mjs --seeds 1 --opponent rush --no-scout --greedy
```

Options cover seeds/lists/ranges, difficulty, seeded or explicit captain style,
opponents (`economy`, `rush`, `turtle`, `mixed`, `fixed`), both side assignments,
`--no-scout` and `--greedy` controls, tick limits and JSON output. Rows report
win rate, duration, timeouts, first-leak ticks, income lead, tower/send spend,
unused launch slots, failed orders, predicted versus actual leaks and decision
cost. The captain policy itself lives in `public/maul.js`; the runner never
mutates match state.

## Three Watches dedicated runner

The Three Watches is also outside the standard Journey matrices. Use
`balance/three-watches.mjs` to replay its builder-only trade profiles with the
shared bot. It runs the real wave packets, timed grants and local aura rules.

```sh
node balance/three-watches.mjs --seeds 1-4 --difficulty normal
node balance/three-watches.mjs --seed 1 --profile mixed-rigger-bellfounder --json /tmp/watches.json
```

Profiles cover every solo trade, duplicate pair, mixed pair, three different
trades and a fourth duplicate seat. Normal settings are calibrated so all
profiles clear seeds 1–4 with pressure; mixed pairs retain more hearts than
duplicate pairs and difficulty scales away from the raw Normal enemy stats.
`three-watches-balance.test.mjs` keeps the seed-1 acceptance check fast.

## Greatwood dedicated runner

The Greatwood patrol is not part of the standard Journey matrices. Use
`balance/greatwood.mjs` so its baseline stays separate. The CLI defaults to live mode. After setup, scripted humans issue validated
`act` commands at a bounded cadence. The host checks readiness before
`syncSeats`, `playCompanions` and `step` at 20 Hz.
`--mode fixed` keeps the old every-seat diagnostic rosters.

```sh
# Single-seed replay with the complete trace as JSON
node balance/greatwood.mjs --seed 1 --mode live --policy mixed --roster core-builder   --json /tmp/greatwood-seed1.json

# Explicit seed list/range, strategy, roster and difficulty
node balance/greatwood.mjs --seeds 1,2,3,4 --policy split --roster four-human   --difficulty normal --planning-ticks 1000 --max-ticks 60000

# Legal Day 37 Camp departure fixture (cached per process) and lower-progression fresh fixture
node balance/greatwood.mjs --seed 1 --fixture camp --roster core-builder
node balance/greatwood.mjs --seeds 1 --fixture fresh --policy home

# Three strategies plus the unattended control, defaulting to core-builder
node balance/greatwood.mjs --suite strategies --seeds 1,2,3,4 --json /tmp/greatwood.json

# Compare two existing full reports for the same scenarios and seeds
node balance/greatwood.mjs --json /tmp/current.json --compare /tmp/original.json

# Legacy fixed rosters remain available for diagnosis
node balance/greatwood.mjs --suite legacy --seeds 1,2,3,4 --mode fixed
```

Options:

- `--mode live|fixed` (`--live`, `--fixed`), `--fixture fresh|camp`
  (`--camp`, `--fresh`): runtime order and fixture identity. `fresh` is the
  lower-progression `freshGreatwood` fixture; `camp` plays a legal Journey to
  the gates and walks the continuous Camp road into Greatwood.
- `--seed N`, `--seeds N` (first `N` seeds, historical syntax) or
  `--seeds 1,2,5-8` (explicit list/range).
- `--roster` accepts role tokens, `human:`/`companion:` prefixes, `auto`
  companions or named presets (`solo-builder-ranger`, `core-builder`,
  `core-hero`, `core-ranger`, `four-human`). The core live presets leave their
  two companion roles on `auto` so `assignRoles` fills the missing jobs from
  the human role; explicit role tokens remain available for fixed experiments.
  `--policy home|split|mixed|unattended|balanced` overrides the strategy;
  `unattended` is the no-interception home control.
- `--difficulty easy|normal|hard|brutal|nightmare`, `--max-ticks N` / `--tick-limit N`,
  `--planning-ticks N` (host readiness time budget), `--human-cadence N` and
  `--config-note TEXT` (recorded in the manifest for report comparisons).
- At `01365f6`, `--rushed` bypasses readiness on every wave. `--no-scout`
  waives the host discovery check while bots can still scout.
  `--host-stall` / `--reject-start` emit diagnostics for
  stalled/rejected controllers without counting them as defeats.
- `--json PATH`, `--per-run-dir DIR`, `--compare PATH` (alias `--baseline`),
  `--replay SEED`, `--list`, `--quiet` and `--help`.

Every report row stores revision, config hash, policy version, fixture
identity (input seed, board seed and progression), roster, actual roles, seed,
mode, difficulty and experiment settings (cadence, planning budget, strategy).
Metrics include planning and play clocks, per-wave first sight/first exchange/
keep approach, role travel/fighting/building/down/idle time, actual ring
transit and interruption times, per-bearer lifecycle records, red/recovery/
contest transitions and all-red risk time, independently tracked kill rewards
and sale refunds reconciled against gold with pending commitments, completed
tower spend and firing time by region, origin coverage and leaks, respawn/
rejoin times, fallback reasons, actual roles at every wave start, locked wave
scaling, actual spawned HP and compact events. Wave survival counts actual wave
starts and clears; incomplete observations are reported separately. Report
comparison pairs unique decisive rows only, surfaces missing partners and
duplicate keys, rejects mismatched cadence, planning limits, strategy,
fixture progression label or map, and records config differences between reports.
Check earned kit, policy version, control settings and ledger integrity separately.

Fixes or tuning should freeze the runner, compare paired reports with
`--compare`, and keep `--suite strategies --seeds 1-4` as a quick diagnosis
before larger sweeps. The committed `balance/greatwood-baseline.json` at `01365f6` is a
summary only. For `--compare`, use [two full reports](design/greatwood-verification.md#second-review-of-the-development-results)
with `meta` and `runs`. Keep these separate from Journey baselines.
For a matched-board fixture comparison, run fresh with
the Camp report's `entry.seed`/`boardSeed` and identical seats; compare locked
scaling and actual spawned HP separately from kit progression.
