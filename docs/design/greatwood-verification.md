# The Greatwood · verification and balance evidence

Historical evidence for the Greatwood patrol and its balance comparisons.
Current gameplay rules live in [greatwood.md](greatwood.md) and
[config/wave.json](../../config/wave.json); current runner behavior lives in
`balance/greatwood.mjs` and
[balance simulation](../balance-simulation.md#greatwood-dedicated-runner).
Numbers and outcomes below describe the reviewed snapshots, not maintained live
tuning.

## Automated checks

The implementation pass added `greatwood.test.mjs` coverage for coordinate round
trips and old negative rows, generator sweeps, placement/seal validation,
fog/discovery/occlusion/save restore, capture/contested/all-red/resolution, wave
schedule/cleanup, death timing/forward spawns/reconnect, Camp park/resume/revisit,
old saves, seam collision and objectives. Catalog validation and the full test
suite passed.

The historical four-seed smoke check on seeds 1–4 gave 1/4 wins for solo builder
+ Rifleman, 3/4 for builder + hero + Rifleman, 1/4 for two builders + hero +
Rifleman, and 0/4 for two builders without a Rifleman. The original fixed bots
lacked separate home, split and mixed strategies; follow-up runs and live mode
replace these small scripted numbers with the dedicated runner. Neither standard
nor quick balance suites exercise this patrol.

## Review follow-up and acceptance checks

Implemented the five findings from the first review before rebalancing:

- **Wave survival** — summary rows derive reaches and clears from actual
  `waveStarts`/`waves`/`incompleteWaves` records rather than the cleared index.
  Legacy synthetic rows without wave arrays omit the phantom index.
- **Report comparison** — `compareGreatwoodReports` pairs unique keys only,
  marks duplicate keys and missing partners, excludes win-vs-timeout/invalid
  pairs with reasons, returns no delta for zero valid pairs, and rejects
  mismatched cadence, planning limits, strategy, progression or map. Config hash
  and snapshot differences are recorded separately.
- **Fixture parity** — entries retain both `inputSeed` and board
  `seed`/`boardSeed`. Matching the Camp board seed with identical synchronized
  seats reproduces locked `waveScaling` and spawned HP; hero levels and kit
  differences remain separately reported.
- **Automatic role gaps** — live core presets use `auto` companions so role
  filling is exercised instead of pre-assigned heroes. Empty seats, inherited
  duplicate bot heroes, redundant Rifleman duty and preserved human work/timers
  are tested separately.
- **Ledger** — kill payouts and sale refunds are tracked independently of gold
  deltas with reward/refund histories. Reconciliation reports mismatches and
  unexplained gold, including exact injected deltas.

## Rebalancing pass

The corrected telemetry showed wave four's three bearer groups arriving close
together despite delays, while its single-cycle growth had little effect.
Development runs used the Camp fixture, live mode, Normal difficulty and the
four mixed rosters; reports were compared with `--compare` and kept separate
from Journey baselines.

| Family | Setting | Expected effect | Observed on development seeds | Decision |
| --- | --- | --- | --- | --- |
| Baseline | Original wave-four pacing | Authored starting point | Mixed seeds 1–4: builder 3/4, hero 4/4, ranger 3/4, four-human 2/4; failures wave-four all-red; no heart leaks | Replace only wave-four pacing |
| Pacing/overlap | Longer repeat cycle with growth | Let column pressure threaten home and make second-cycle growth meaningful | Four-human takes a heart of leaks by origin; other rosters mostly clear | Keep |
| Flags/stagger | Wider centre/south arrival gaps | Widen stagger | Dev clears rose well outside the provisional band and hid roster gaps | Too generous; narrow |
| Keep pressure | Stronger column pressure | Test home pressure | Four-human and core-hero fell to 1/4 with heavy heart leaks | Too brittle; revert |
| Accepted | Modest stagger, repeat cycle and growth | Balance home pressure and roster gaps | Mixed seeds 1–4: builder 4/4, hero 4/4, ranger 3/4, four-human 2/4 (13/16); wave-one 16/16; four-human mean 4.0 hearts; failures remain wave-four all-red | Adopt |

Gold, slots, local respawn/death timing and global enemy stats, other worlds
and Camp rewards were left unchanged. Easy and Normal small samples cleared on
core-builder seeds 1–2; Hard seeds 1–2 failed the legal Journey before Camp and
were recorded as `fixture-missing`, so they are not combat evidence for Hard
counterplay. The dedicated compact baseline is `balance/greatwood-baseline.json`
(Camp, mixed, seeds 1–4).

## Second review of the development results

At `01365f6` the catalog hash matched the stored value `dd5878a439f5`. The
committed summary gives 13/16 clears, but its `failureCounts` labels the three
defeats as wave one, contradicting the wave-four survival counts and all-red
account above. The file omits individual runs. The comparator found zero pairs
against itself, so the aggregate cannot verify a paired improvement over the
original.

Run this two-pass check once in a clean host worktree. Keep both full reports
for the same roster and configuration. The
[comparison plan](greatwood-balance.md#before-comparing-content) describes the
separate original-versus-candidate test.

```sh
(
for pass in first repeat
do
  mise x node@24.20.0 -- node balance/greatwood.mjs --mode live --fixture camp \
    --roster core-builder --policy mixed --difficulty normal --seeds 1-4 \
    --human-cadence 5 --planning-ticks 1000 --json "/tmp/greatwood-builder-$pass.json" || exit 1
done
mise x node@24.20.0 -- node balance/greatwood.mjs \
  --json /tmp/greatwood-builder-repeat.json --compare /tmp/greatwood-builder-first.json
)
```

Expect four valid pairs, no gains, losses or exclusions and identical
substantive traces. Check the traces even if the outcome delta is zero.

## Remaining uncertainty

The per-roster Normal targets remain unverified. Only four development seeds per
roster appear in the summary, and neither of the two reported Hard Journeys
reached Camp. The broader development matrix, held-out Easy/Normal/Hard
comparison and human sessions remain open. See
[the second review](greatwood-balance.md#review-findings-and-next-work) for the
controls and inherited-seat cases to verify before another tuning pass.
