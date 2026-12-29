# Deep Wood rebalancing

[Deep Wood](deep-wood.md) · Applies to fresh outings

Fresh Greatwood, Three Watches, Forked Path, Ironwood and Gathering Storm
outings each have 20 authored waves or rounds. The compact maps remove long
stretches between the glades and keep distinct roads, defenses and objectives.
Greatwood's Nexus still determines victory, and the final three columns repeat
if the siege continues beyond the authored schedule.

The first four waves give builders time to establish the base mazes.
Ice immunity and plant immunity first appear in wave 5. They block their
respective control effects. In Three Watches, the first trade shields also
appear in wave 5.

The layout revision is saved with each outing and with any forest retained
on the north road. Active outings, parked outings and retry checkpoints from
earlier versions keep their original coordinates, schedules and trade
effects. [wave.json](../../config/wave.json) contains both tuning sets.

## Implemented changes

- **Greatwood** has two small keep shoulders, larger forward pockets, extra
  team gold when the roads reopen and after wave 6, and a larger team slot
  pool. The opening still features two banner waves. The siege starts in
  wave 16. Builders get time to start the forward mazes when the roads reopen
  and regroup after waves 6, 11 and 15. The opening uses a smaller opposing
  rifle squad to give the party time to contest the banners.
- **Three Watches** sends protected oxen through all three roads beginning
  in wave 5. Two different trade marks break a shield and the hit that
  breaks it deals damage. Specialists and nearby active support posts
  contribute marks to attacks, including splash and bounces. Easy reduces
  damage while the shield is up. A party with one locked trade gets a
  second trade's support plan for the outing.
- **Three Watches, Forked Path, Ironwood and Gathering Storm** use the
  Resonator for continuous detection. Parties with no Bellfounder get a
  short-range Eye after trade lock. Three Watches announces its first
  scouts in the wave preview. Gathering Storm reveals its scouts during
  planning so the team can prepare before committing. A Resonator used as
  a weapon component loses its detection coverage.
- **Forked Path** keeps its short central road, flanking bends and level IV
  branches. **Ironwood** keeps 2×2 recipe sites. **Gathering Storm** keeps
  its returning army, hidden additions, round commitment and fatal final
  boss leak.

## Balance acceptance targets

Compare the compact and earlier boards on identical seeds, rosters and
policies. Measure unbuilt route length, time to first contact, leaks, money
spent, unused personal shares and siege repeat cycles. Use the same assault
policy in each Greatwood defense comparison. Keep losses and timeouts visible
alongside victory times.

The original plan proposed shorter schedules. The 20-wave requirement
supersedes those cuts. Shorter travel and spawn gaps can still keep each
wave moving, but compare total duration separately from travel and cleanup.

For Greatwood on Normal, target at most 2/16 home-only wins and at least
12/16 wins with three distributed mazes. For Three Watches, test each mixed
pair sharing roads and working isolated roads. Coordinated pairs should win
at least 12/16 matches and isolated single-trade defenses should lose. Check
solo and duplicate parties can finish using the loan.

Follow the [balance workflow](../balance-simulation.md) and
[development index](../development.md) for reproduction. Use eight development
seeds and sixteen unseen seeds per comparison, including real Camp departures,
all-human parties and teams with companions. Record the results before
replacing the existing balance baselines.

## Verification

Unbuilt routes were measured on seeds 1–8 and 101–116. These are mean route
lengths in tiles, in the order each encounter exposes its entry points.

| World | Earlier layout | Compact layout |
| --- | --- | --- |
| Greatwood | 165 / 149 / 167 | 121 / 110 / 122 |
| Three Watches | 165 / 149 / 167 | 122 / 110 / 123 |
| Forked Path | 171 / 141 / 171 | 128 / 103 / 127 |
| Ironwood | 168 / 141 / 170 | 123 / 103 / 126 |
| Gathering Storm | 170 / 141 / 168 | 126 / 103 / 123 |

The Easy campaign replay cleared all 15 worlds on seed 1. Two desktop tabs
confirmed the German wave preview, support plans, shared gold, personal
shares, team slots and resumed towers after reconnecting.

The earlier Normal Greatwood diagnostic recorded zero wins in 32 fresh
fixture runs across its four strategies. In later Normal Camp-departure trials,
split defenses reached the siege. Those trials did not establish the
Normal Greatwood targets. The matched isolated-versus-coordinated
Three Watches matrix still need playtest evidence. Existing balance
baselines were retained.
