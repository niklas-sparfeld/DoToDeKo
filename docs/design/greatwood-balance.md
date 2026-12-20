# Greatwood AI and balance handoff

Reviewed implementation `48659b7` · AI and smoke runner landed · balance validation pending.

**Hold encounter values fixed until the team can scout, build and rotate under live rules, and the runner can explain each loss.** Run small diagnostic fixtures throughout. Start the balance matrix only after gates 1–3 pass. Then freeze the AI, measure current content, tune and validate on unseen seeds.

Keep the [encounter contract](greatwood.md#encounter-contract). Four waves, loss on zero hearts or three fully red rings, only Riflemen capture for the team. A well-timed intercept must work without a Rifleman. Holding one ring can be enough. Home defenses should spare travel and money but still require field play. Forward positions should buy time at the cost of a weaker fallback.

## Review findings and next work

[Smoke results](greatwood-verification.md#checks-run) cover four seeds with a scripted Builder and two companions on the default fresh fixture. They support continuing with the AI. They do not establish Camp difficulty, other rosters or a target win rate. Keep the current tuning pending the following checks, in order.

| Priority | Finding at review | Acceptance test for the executor |
| --- | --- | --- |
| 1 | `summarizeGreatwoodRuns` includes the index after the last clear. A synthetic four-wave win produced survival keys 0 through 4. Invalid starts also enter wave zero. | Use actual wave starts and clears. A win plus a first-wave defeat yields 1/2, 1/1, 1/1, 1/1. Adding a rejected start changes none of those fractions. Report incomplete observations separately. |
| 2 | `compareGreatwoodReports` treats every non-win as a defeat and calculates the rate delta across unmatched rows. A synthetic win paired with an invalid run counted as a lost win. | Pair unique decisive rows only. A win against a timeout or invalid row is excluded with a reason. Missing partners and duplicate keys must be visible. With zero valid pairs return no delta. Otherwise use (gained − lost) / valid pairs. Reject mismatched cadence, planning limits, strategy, progression or map within a content comparison. Record the intended config difference. |
| 3 | Camp departure derives its board seed from the parent. Fresh uses the supplied seed directly. The parity test compares a six-spawn preview and resources, with intentionally different hero levels. | Store both input seed and `entry.seed`. For a matched-board check use the Camp board seed for fresh. Synchronize identical seats on both sides before start and compare actual spawned HP and locked scaling for each wave. Report kit differences separately. If a Journey fails before Camp, record the missing fixture and retain the seed in the manifest. |
| 4 | Live presets request explicit companion roles. `assignGreatwoodRoles` preserves existing characters, so passing a preset does not demonstrate automatic gap filling after Camp or a human role change. | Test empty seats and inherited duplicate roles separately. Start with a human Builder and two existing bot heroes. Verify a bot can cover Rifleman duty at a safe planning boundary without deleting orders, changing a human seat or clearing a death timer. Log actual roles at each start. |
| 5 | The ledger infers rewards from the positive remainder of the gold delta. A zero reconciliation error can therefore mask an untracked credit. | Cross-check kill payouts and refunds independently against the catalog and event history. Test simultaneous purchase and reward, tower destruction versus sale, and an unexplained credit that must fail reconciliation. |

Run these checks before spending time on the full matrix. Sections 1–3 specify the readiness criteria for existing and follow-up work. Record evidence or remaining exceptions for each gate in the verification notes.

## 1. Reproduce the live outing

The [four-seed results](greatwood-verification.md#automated-checks) are historical smoke checks. The original “solo” run deployed two fixed bots and allowed individual seats to start. Use the [dedicated runner](../balance-simulation.md#greatwood-dedicated-runner) in explicit live mode for balance work. Neither standard nor quick exercises this patrol.

- Keep fixed seats as a diagnostic mode. Verify live mode with scripted human seats, real companion seats and the server order in `server.mjs`. Use `initParty`, `syncSeats`, `playCompanions`, then `step` at 20 Hz. Initialize once. Preserve the five-tick decision cadence and one rotating Builder every 20 ticks. Drive scripted humans through validated `act` commands at a declared, bounded cadence. Never edit combat state to help a policy.
- Compare `freshGreatwood` in `public/state.js` with a reproducible Day 37 Camp departure through the real action. Pin representative earned levels, learned skills, equipment, plans, roster and difficulty from a legal Journey. Record effective `waveScale`, spawned HP, resources and kit on entry. Use the Camp fixture for tuning until parity is proven. Keep a lower-progression sensitivity case. Never read or commit live saves.
- Give the simulated host sole control of `start`. Suppress per-seat auto-start in coordinated runs. Wait for the agreed scouting waypoint, committed opening jobs and defenders in position, or a documented time budget. Log early starts, unfinished jobs and reasons. A deliberate rushed start is a separate case. Never require complete exploration, a dead seat to revive during planning or all gold to be spent. Live companions leave start to humans.

**Gate 1** — Test matching entry and first spawns for identical inputs, seat counts and scaling, one start per wave, delayed Builder orders, interrupted scouting and a downed seat between waves. A stalled controller or rejected start produces a diagnostic with seed and recent commands. It cannot count as a defeat.

## 2. Make the team capable of the intended choices

Work in `companions.mjs` and `balance/bot.mjs`, scoped to Greatwood. Share decisions between live companions and the harness. Keep strategy overrides in the harness. Cover each change in companion and bot tests before comparing wins.

1. **Fill gaps.** Reserve missing roles before filling spare seats. Keep an existing Rifleman, provide construction when absent, then cover a ring and add an interceptor. With only one vacancy and both roles missing, prefer construction and have the human hero intercept. Test each human role, scarce seats, two Builders, takeover, swap, disconnect and rejoin. Release old assignments immediately without erasing queued human work or bypassing death timers.
2. **Scout fairly.** Use announced bands, shared explored ground, known rings, public ownership and current sight. Divide reachable trail mouths during planning, reveal one bend at a time and report useful build sites. Replan on discovery or obstruction. Use legal movement into fog without scoring unseen terrain, routes, enemies or ring coordinates. Keep omniscient telemetry separate. Two states with identical observations and different hidden threats must yield identical commands until reveal.
3. **Build across three roads.** Evaluate discovered segments of each approach, counting shared coverage per incoming group. Score bends, additional time under fire, visible bearer coverage, travel and construction time, upgrades and remaining fallback budget. Respect the shared 380 gold and 20 slots, queued costs, reserved cells and actual Builder variants. Extend human bends first. Reconsider cached failures and idle choices after discovery, changed routes, reservations or spending. Use ordinary placement validation for all entries, moving destinations and friendly access. Never grant sight from camera or ghosts.
4. **Rotate and recover.** Assign separate targets by known walking time, visible bearer ETA, remaining capture ticks, teammate coverage and keep danger. Heroes intercept and use skills, then return to leaks. Riflemen hold through ties, shoot with real line of fire and reload, recapture when safe and protect the last defensible ring before chasing a distant one. Avoid switching targets every decision. Choose eligible forward spawns through the normal action and fall back if contested. Track time to rejoin. During planning, outstanding respawn countdowns continue while the shared combat clock and ring progress stay frozen. Pause freezes all three. Test short and long planning windows so free recovery time cannot obscure combat downtime.
5. **Express three strategies.** Home concentrates construction on the common approach with mobile interception. Split invests in two separate forward lanes as they become known. Mixed buys a forward bend and a modest common fallback. Adapt to human placements in live play. Record completed tower spend and firing time by region, plus the reason for any fallback. Keep a separate unattended-home control with no interception.

**Gate 2** — On fixed scenarios show a discovered northern bend followed by a legal build, separate responses to centre and south, a tie held, a red ring recovered, a last-ring save, a no-Rifleman kill and a safe respawn fallback. Show different completed layouts for all three policies on the same feasible map. If they converge, identify whether visibility, economics or the planner prevented the choice. Do not select only seeds where they worked.

## 3. Make runs explainable and repeatable

Verify the dedicated runner against the [simulation guide](../balance-simulation.md). Cover explicit seed lists, roster, policy, difficulty, tick limits, per-run JSON, aggregate comparison and single-seed replay. Store revision, config and policy versions, fixture identity, actual roles and seed with every row. Keep Greatwood results separate from Journey baselines.

| Current blind spot | Required measurement |
| --- | --- |
| First contact means a raider within ten tiles of home | Separate planning and play clocks. Record first sight, first hostile exchange and keep approach per wave. Measure travel, fighting, building, down time and unexplained idle time per role. Report missing events as missing. |
| Ring travel uses Manhattan distance divided by one hero speed | Time actual departures and arrivals at capture radius by role, including detours. Convert ticks to seconds at 20 Hz. Separate uninterrupted trips from interrupted rotations. |
| One arrival and at most one loss per ring | Track each bearer by wave, band and ID from spawn through sight, intercept, actual radius entry, death, red departure or withdrawal. Compare predicted arrival and cleanup with actual opportunity. Count every red transition, contest, recovery and time at risk of all-red. |
| Final gold and tower count hide decisions | Reconcile starting gold, rewards, completed purchases, upgrades, sales, refunds and ending gold. Track pending commitments separately. Record build completion, slot use, coverage and leaks by origin even after lanes merge. |
| Win, loss or timeout | Record completed waves, failing wave, hearts lost, keep destruction, all-red and simultaneous causes before cleanup. Preserve loss priority. Separate planning stalls, play timeouts and invalid runs. Report denominators and conditional wave survival. |

**Gate 3** — Hand-check traces against `public/greatwood.js` and `public/sim.js` for pre-arrival kills, repeated red after recovery, tied withdrawal, a leak, simultaneous final loss and clean victory. Repeat seeds 1–4 twice with identical substantive output, including reversed run order. Resolve unexplained timeouts, command loops, hidden information use and ledger mismatches before freezing. Profile path searches and final-wave tick cost before scaling out. Keep derived caches outside saved state.

## 4. Establish the baseline

Use these proposed sample sizes and thresholds for scripted teams only. Freeze the experiment manifest before tuning. First replay a single cell from the repository root.

```sh
mise x node@24.20.0 -- node balance/greatwood.mjs --mode live --fixture camp \
  --roster core-hero --policy mixed --difficulty normal --seed 1 \
  --human-cadence 5 --planning-ticks 1000 --json /tmp/greatwood-core-hero-mixed.json
```

For the core matrix, run each roster and policy explicitly, giving every report a distinct path. At the reviewed revision, `--suite strategies` fixes the roster to `core-builder` even if passed another roster. Omitting `--fixture camp` selects fresh. Use `--seed 101` for one replay, since `--seeds 101` means the first 101 seeds.

- **Smoke** with seeds 1–4 on Normal for every case. Retain the old four fixed rosters for diagnosis only. Estimate runtime before the larger sweep.
- **Core** on Normal with Camp seeds 1–32, paired across home, mixed and split. Four rosters × three strategies × 32 seeds gives 384 requested runs per configuration before controls. Run one scripted human as Builder, hero and Rifleman in turn with two live companions, then a four-human proxy team of two Builders, one hero and one Rifleman. Hold hero choice, loadout, cadence and planning budget constant within each comparison. Test a second hero separately.
- **Controls** on the same seeds include a hero plus Builder with companions off, two Builders, unattended home, one delayed rotation and a rushed first start with little scouting. Change one variable at a time. Compare automatic versus prescribed roles at equal cadence and scaling, then vary cadence with roles held fixed. Where a roster cannot execute a strategy, label it explicitly.
- **Validation** reserves seeds 101–164 untouched for the selected candidate and frozen original. Check Easy, Normal and Hard with identical rosters and seeds. Report paired wins gained/lost, 95% Wilson intervals per roster and strategy, median and p90 times, worst seeds, wave attrition and cause splits. Expand paired samples if uncertainty changes the decision. Retain failed rows and replay outliers. If the AI or fixture changes, rerun both sides and reserve fresh validation seeds.

Provisional Normal goals for the mixed strategy are at least 90% through wave one and 60–85% clearing the outing per core roster. Investigate sustained gaps over 15 percentage points between comparable roles or strategies. Require repeatable wins without a Rifleman through interception, a clear advantage over unattended home, and recoveries after a missed rotation. Do not force equal win rates for stress controls. Check that Easy is more forgiving and Hard still allows counterplay. Review human sessions before adopting numerical targets permanently.

## 5. Tune the outing and verify

Start from the frozen baseline. Change one family at a time in `config/wave.json` under `greatwood`, rerun paired development seeds and retain a short table of old value, candidate, expected effect, observed trade-off and decision. Revert changes that merely conceal bad decisions. Keep global enemy stats, other worlds, existing parked patrols and Camp rewards intact.

1. **Pacing and overlap.** Compare first exchange, idle stretches and actual bearer arrivals with column pressure. If waiting dominates, overlap departures using group delays and intervals. Inspect `scheduleWave` before changing `lead`. It targets a fraction of column travel and clamps spawn to group delay. A smaller value can have zero effect. Check the last patrol against the estimated arrival plus 40-tick cleanup rule. Fix incorrect timing separately before tuning.
2. **Flags and rotations.** If unattended home wins reliably, bring effective bearer pressure into the fight. If one miss decides the run, widen band staggering relative to measured response times. Check north teaching, centre/south split, cross-map north/south rotation and final three-way overlap independently. Preserve ties, recoverability and the loss rule.
3. **Keep pressure.** For leaks with sound coverage, adjust the failing group’s pattern or repeats. Interval, growth and minionScale are wave-wide. Growth affects repeated cycles only, so it has no effect on the current single-cycle finale. If flags alone decide every run, check that columns actually threaten home. Recheck bearer timing after speed or route changes.
4. **Economy and reinforcement.** Price two useful bends plus fallback from completed builds. Adjust starting gold only if viable plans consistently miss or trivialize that budget. Change slots only when binding. Touch local respawn settings last if measured downtime still prevents recovery after safe spawn selection. Rerun earlier checks after each change.
5. **Release check.** Run held-out comparisons and the [two-tab checks](../development.md#browser-checks) on desktop and narrow layouts. Have people try all three strategies, including solo with companions. Check fog, command handover, a missed rotation, forward respawn, retry, park/resume and return. Profile 60 seconds of the final wave against ordinary forest, including p95 tick time below 50 ms, spikes, frame times and snapshot cost.

Follow [content validation](../../config/README.md) and the [simulation checklist](../balance-simulation.md#agent-checklist). Run catalog, full tests, standard and quick, plus normal 3p/4p/5p and long for economy or scaling changes. Use the host Node prefix from AGENTS.md. Investigate unrelated baseline drift. Publish verified stages separately. Deliver the replay commands, dedicated baseline, paired results, human observations, accepted config diff and remaining risks in the [verification notes](greatwood-verification.md). A justified decision to retain current values is a valid outcome.
