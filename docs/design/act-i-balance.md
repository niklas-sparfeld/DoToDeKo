# Act I balancing record

Specific findings from the Act I local-economy rebalance. For the reusable
method and bot lessons see [balancing learnings](../balance-simulation.md#balancing-learnings).
The live values live in [wave.json](../../config/wave.json); this note records
what the current numbers mean and which levers were sensitive.

## Current Act I setup

| Frontier | World | Area / objective | Local gold | Slots | Unlocks / entry scaling |
| ---: | --- | --- | ---: | ---: | --- |
| 1 | The Ravine | Ravine defense | 40 | 20 | Builder, 2 towers, level I, scale 0.10 |
| 2 | Mosswood Pass | Forest maze | 65 | 20 | Spire, level II, scale 0.18 |
| 3 | The Old Foundry | Ravine defense | 100 | 20 | Level III, scale 0.24 |
| 4 | The Sunken Road | Ruins siege | 60 | 2 pads | Rowan, Vela, Bram; lane repairs and bounty soft cap |
| 5 | Timberwatch | Camp ticket battle | 0 | 0 | Rifleman; victory opens Rime Cut |
| 6 | Rime Cut | Ravine + winch | 400 | 20 | Frost, hero/shield objective, bypass runners |
| 7 | The Halyards | Forest + yard flags | 380 | 20 | Rifleman flags raise barricades |
| 8 | The Ferry Bell | Ruins + ferry flag | 40 | 2 pads | Rifleman holds the ferry; lane siege |
| 9 | The Lamp House | Forest + shutters | 120 | 20 | Hero at the crank, three runner shutters |
| 10 | Rook | Ravine + open arena | 220 | 20 | Three boss phases, road stream, two flank flags, 3+ heart floor |

Global levers currently set:

- Difficulty: easy `0.8`, normal `1`, hard `1.4`.
- Builder party health for 3 / 4 / 5 seats: `0.40 / 0.43 / 0.42`.
- Builder ravine party-area multiplier: `0.8`.
- Unchanged: area health `forest 1.02`, `ravine 0.975`, `ruins 0.24`; hero
  party health `1 / 1.55 / 1.45`; slot table `20,20,20,2,0,20,20,2,20,20`.

## Measured outcomes

With `catalog` hash `a5cd2950de1e` and the committed baselines:

- **Journey normal:** all three heroes clear all ten frontiers in the six-seed
  `full` baseline (100% wins, mean 4.33 hearts, ~20m52s–21m22s), with pressure
  appearing as individual one- or two-heart areas. `standard` (five frontiers,
  four seeds) is 100% wins at 4.75 hearts; `long` is 100% at 4.5 hearts.
- **Journey hard:** sampled seeds 1–6 with Rowan at `hard = 1.4` win roughly a
  third (2/6) of campaigns. Failures are concentrated at Rime Cut wave 3 and
  Halyards late waves rather than a single guaranteed death; surviving runs
  finish with 1–3 hearts after earlier losses.
- **Party baselines (seeds 1–4):** normal and easy are 100% wins on both maps
  at every party size. Normal means are 4.0–5.0 hearts; easy is 5.0. Hard is
  50% wins for 3p forest/ravine, 50% for 4p ravine and 75% for 4p forest,
  50% for 5p ravine and 75% for 5p forest, with 2.5–3.5 mean hearts.
- Solo builder still loses even wave 1 on normal; spend-all profiles match
  normal builders because the default bot now always invests surplus gold.

## World-by-world knowledge

- **The Ravine (40 gold).** Original 80 gold was comfortably full-heart on
  normal and hard. Budgets around 15–25 make the opener knife-edge: normal can
  drop seeds below 10–15 gold, and hard starts losing runs to the first or
  second wave. Forty keeps normal reliable while letting the cumulative
  Act I heart pool create hard pressure later. Two tower types and no upgrades
  make the opening mainly about bend coverage and Ember grouping.
- **Mosswood Pass (65 gold).** This forest maze is the most forgiving early
  layout once the bot can value rerouted paths. Below roughly 40–50 gold,
  normal seeds begin to fail or carry heavy heart losses; 65 keeps normal
  reliable and lets hard leak a heart on some seeds. The Spire/level-II unlock
  is more useful for hard than the raw starting gold suggests.
- **The Old Foundry (100 gold).** The second ravine is more sensitive than
  Mosswood because the lane bends create long covered runs but also gaps at
  the end if towers over-concentrate. At 90 gold normal seed 2 could lose four
  hearts and hard lost that seed; 100 gold restores normal reliability while
  hard still loses occasional runs. Level III upgrades compete well with new
  level-I towers here.
- **The Sunken Road (60 gold, 2 pads).** Gold is not the main difficulty
  lever: a competent hero can finish the lane alone, while the two shared pads
  turn 60 gold into useful cover for the nexus and lane. Builder-to-hero role
  switching must happen before the auto-started siege; lowering this budget
  mostly removes optional pads rather than changing the baseline outcome.
  Enemy health in the lane uses difficulty and party scaling directly, not
  `waveScale`.
- **Timberwatch (0 gold).** Ticket battle, fixed map and bot behavior; local
  economy does not apply. `camp:bot` wins at roughly 2m30s with a large teal
  ticket lead. `camp:even` is noisy across seeds (50–67% teal wins in the
  committed suites) and is best read as a side/team-bias diagnostic rather
  than a difficulty scenario.
- **Rime Cut (400 gold).** The biggest budget jump is deliberate. Rime has two
  simultaneous jobs: hold the winch so the warded officer can be killed, and
  cover the bypass runners spawned near the keep if the officer finishes his
  six-second lift. Normal was full-heart at 220 with the improved bot, but
  hard needed roughly 380–400 gold to avoid an all-seed wave-3 wall. The bot
  also had to model the six bonus runners from `(22, 10)`; without them it
  over-invested in the loop and leaked the bypass. Hero level and skills from
  Sunken Road matter; isolated level-1 reach runs understate campaign power.
  Pre-positioning the hero at the winch during planning is important for
  slower heroes such as Bram.
- **The Halyards (380 gold).** Gold and tower policy are both sensitive here:
  at 160 gold all tested tower policies lost around wave 2; at 200–280 only
  Spire-heavy or better-positioned builds cleared all seeds; at 380 balanced
  normal is reliable. A Rifleman must capture flags to raise barricades and
  shoot red bearers; doing that requires a planning role switch from builder
  to ranger after spending gold. Barricades shorten shortcuts, but the bot
  still has to leave a legal raider route open or towers take breach damage.
  Hard losses here are late-wave leaks, not flag wipes.
- **The Ferry Bell (40 gold, 2 pads).** The failure mode is binary: one red
  bearer completing a three-second capture on the only ferry flag ends the
  run regardless of hearts. Gold was lowered from 60 to 40 without hurting
  normal because hero targeting of bearers and two pad towers matter more than
  extra towers. Hero and Rifleman roles can both be relevant; the current bot
  plays hero with bearer priority and wins reliably, while tower policy still
  affects whether the bearer dies before the flag. Gold is not the useful
  difficulty knob here.
- **The Lamp House (120 gold).** Three shutter waves each demand a share of
  runner kills, and a hero inside the crank radius saves two slips per
  shutter. Normal was full-heart at 160; 120 still clears with occasional
  one-heart pressure, and 90 was close to the same edge. Bram's slower speed
  makes pre-positioning at the active crank during planning essential; the
  hero's ordinary wave damage is deliberately small, so tower coverage between
  portal and gold line does most of the work.
- **The Blind End (220 gold).** Heart losses here were not tower leaks once
  the bot learned the objective: an officer at 20s in the final wave can open
  the bypass and spawn four runners at `(19, 10)`, and the ring/pin checks can
  cost a heart directly. The bot now includes that bypass threat in planning
  and moves the hero to a clear adjacent tile to hit pins (the ring center's
  sightline is blocked for short-range heroes like Bram). Raising gold from
  160 to 320 without these bot fixes did not reduce the leaks; 220 with the
  objective micro clears normal reliably across heroes and seeds. The fixed
  Ember at `(24, 12)` and the three-heart entry floor remain part of the
  world's budget.

## Party-size early-world findings

- The old builder table (`0.31 / 0.32 / 0.34`) made normal parties too
  forgiving (often full hearts) once the bot spent all gold and used mazing
  and coverage. Raising it to `0.40 / 0.43 / 0.42` puts normal at 4.0–5.0
  hearts while hard drops to 50–75% wins.
- The old ravine multiplier `1.12` made ravine harder than forest for parties.
  Reducing it to `0.8` keeps ravine and forest hard roughly comparable despite
  the forest maze layout.
- The size curve is not monotonic because tower costs and placement thresholds
  are discrete: 5p needed a slightly lower scale than 4p to keep normal seed 2
  from losing a run while hard still failed other seeds.
- Because normal budgets are shared by all difficulties, hard is separated by
  the global `1.4` health multiplier instead of squeezing normal budgets into
  a narrow knife-edge window.
