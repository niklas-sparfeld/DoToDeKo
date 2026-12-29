# Shorter forests and shared mazes

[Deep Wood](deep-wood.md) · Proposed playtest plan for new outings only

The first playtest reached World 12. On Normal, one builder could defend
Greatwood at home and still run out of slots before filling the clearing.
Three Watches successfully separated the roads, but each builder could solve
a road alone. Keep the separate roads. Make the strongest place to spend the
next few coins a teammate's bend on another road.

Treat the numbers below as starting experiments. Keep final tuning in
[wave.json](../../config/wave.json). The goals for 11–12 supersede older
pacing and single-trade targets for those encounters. Test 13–15 separately
before adopting further difficulty changes.

## Footprint and pace

Try **47 × 117** playable tiles throughout, down from 63 × 155. Odd dimensions
keep a centerline. That leaves only 56% of the area. Cut long walks, empty
forest and straight road between decisions first. Keep tower ranges, tile
scale, natural borders and enough room for two turns around a firing position.
Measure unbuilt route lengths and time to first contact on each approach.
Check that a long-range cluster cannot cover all three roads before they join.

| World | First trial | Keep intact |
| --- | --- | --- |
| 11 Greatwood | 26 → 20 authored waves, siege starts on 16 | Two banners, forward rings, supplies, siege and Nexus |
| 12 Three Watches | 8 → 6 waves | Three roads, two distinct buildable glades per road |
| 13 Forked Path | 8 → 6 waves | Short road versus hairpins, targeting and level IV choices |
| 14 Ironwood | 8 → 6 waves | Clear 2×2 recipe sites and space to turn around them |
| 15 Gathering Storm | 10 → 8 committed rounds | Returning army, hidden additions, fatal final boss leak |

Aim for a median **70–80% of prior time to victory** on matched successful
runs. Count planning, combat, cleanup and the Nexus assault separately.
Record player deliberation separately in 15. Compare wins and losses alongside
time so early defeats cannot make the game look faster. Keep the first
planning window. If still long, trim idle gaps and tails before cutting
another decision.

## 11 · Let home catch leaks

1. **Shape the last stretch.** Give the keep two small buildable shoulders
   with roughly 12–16 legal tower sites total. Run the final road straight
   between visible roots, rocks and wet ground. Keep the merge close to the
   gate. Prevent long switchbacks and a second fallback maze just upstream.
   Test the entire shared approach including firing positions across its banks,
   with upgraded Spires and splash. A small home line should save a run from
   stragglers and hold the opening while teammates contest the banners.
2. **Give each road a better investment.** Beyond the merge, put a roomy
   bend near each ring and another usable pocket farther out. Let a tower
   cover both passes of a well-built hairpin. Reveal the near bends as the
   roads reopen, with short scout trips for the outer pockets and crates.
   Preserve shared fog, forward respawns and access for the assault party.
   Preview the resulting enemy path and make the ground restrictions visible.
3. **Pay for the move.** Trial 140 base team slots and 480 starting gold
   against 100 and 380. Keep supply bonuses. Add 120 team gold once when the
   roads reopen and 120 after wave 6. The first grant alone buys four basic
   posts per road. Reconcile bounty income lost to the cuts, personal balances,
   team spending and reservations. By the second window a team should be able
   to afford a bend on every road plus selected upgrades. Check actual build
   times and each builder's share, especially with heroes in the party.
   If a share binds while team slots sit empty, tune the total against that
   roster before adding more gold. Preserve the split and both HUD counters.
4. **Compress the escalation.** Trial old waves 1–6, 9–12, 14–15, 18–22
   and 24–26 in order. Move regroup windows to 6, 11 and 15. Warn on 14.
   Check all phase triggers against one-based wave numbers. Preserve the
   final three-wave repeat and reward cap. Winning still requires the Nexus.
5. **Stress the bends on Normal.** Keep waves 1–2 readable. Rotate the first
   heavy road on 3–6. On 7–11 send guards followed closely by runners on
   two roads, then align arrivals from all three on 12–15. Start with one
   extra repeat on the lead road and 10% more local enemy health from 7.
   Shorten spawn spacing enough to keep the wave duration flat. Tune against
   actual arrival ticks. During siege leave time for a hero to attack while
   builders hold. If successful teams routinely enter repeat cycles, check
   assault travel, siege health and warning lead before weakening the roads.

Test geometry alone, then funding, then pressure. Keep all adjustments local.
Protect Easy and check the difficulty ordering without changing global stats.

## 12 · Make each road a team project

Keep live building and six glades. Show the next threatened road and immunity
symbol during planning. Let two builders split the work along a route or
interleave their towers at the same bend.

| Wave | Pressure and response |
| --- | --- |
| 1 | North pack and middle probe. Show an ice-immune tail on north. Teach that Frost still deals damage. |
| 2 | Plant-immune heavy pair south, ice-immune pack north. Preview the first protected pair and the two trade icons it needs. |
| 3 | One protected pair down middle. Give time to add a partner's tower before the next test. |
| 4 | Protected pairs on both outer roads. Reverse the control immunities and keep middle active. |
| 5 | Send another protected pair on each road with overlapping packs. Send the first announced invisible scouts on one road. |
| 6 | Protected heavies on all three roads with staggered fast tails. Reward defenses in both glades. |

**Two-trade protection.** Ice and plant immunity block control. Neither stops
ordinary damage spam. Give the marked heavies a visible shield that absorbs
damage until two distinct trade symbols have touched that enemy. A specialist
hit supplies its trade. A shot from an attack tower inside an active trade
aura also carries that aura's trade. Count each trade once, including on
bounces and splash. Record marks before damage, let the breaking hit land,
then leave the shield down for the rest of the road. An ordinary unaided
tower supplies no symbol. Control still obeys the existing immunities.
Show filled symbols over the shield and preview which shots supply them.
For example, a Rigger's briars at the first bend and a Bowyer's bow at the
second open the shield. A bow under a Rigger's range aura opens it immediately.

Use this rule on Normal and above in 12 only. Any two different trades work.
With four hearts lost per ox and 24 hearts, six unbroken oxen exhaust the
budget. Ensure neglecting even one road eventually costs that much by sending
a pair on each road in wave 5. Make the lesson recoverable
after missing the first pair. On Easy use partial damage reduction instead.

**Avoid a dead end.** Determine available trades from locked party picks at
combat start, including companions. If only one distinct trade is represented,
lend the party one other trade's support plan for this outing. Show it as a
clearly labelled alternative in the support slot. Charge its normal price and
slot, keep the original trade locked and allow both plans to remain placed.
This lets solo and duplicate teams build mixed mazes. A pure single-trade
maze still fails. Never offer the loan to a mixed roster. Preserve availability
and marks across saves, swaps and reconnects. A temporary disconnect must
leave the missing seat playable via takeover. Teach bots to fill missing
coverage on a threatened road before expanding their own.

**Economy.** Keep the opening budget initially. At the current 45-second
spacing the sixth wave starts at combat second 225. Move the final timed
grant to second 220 and trial 24 gold per ten seconds. Check that every pair
can fund two-trade coverage before waves 3 and 4. Tune ordinary pack density
and heavy health only after testing shield breaks. A mixed but unmazed line
should struggle even when it breaks every shield.

## Give the Bellfounder detection

Replace the Resonator's flat damage bonus in new trade worlds with a sonar
pulse that reveals invisible enemies to everyone in its radius. Its old
bonus makes much the same placement decision as the Bowyer's attack-speed
rack. Keep the bell silhouette, component ID, cost and quickbar position.
Show a ripple and a range circle. Apply detection continuously so fast enemies
cannot slip between visual pulses. Shots from towers in range still carry
the Bellfounder symbol in 12. Retest Bellfounder damage after losing the buff.

Use the existing Eye and targeting rules. Reserve full detection for the
Resonator in trade worlds. When the locked party lacks a Bellfounder, offer
a short-range Eye through the same support menu, with no trade mark.
Enforce availability on the server, including blueprints and pre-lock orders.
Keep ordinary Eye access elsewhere. Spent or borrowed weapon components
provide no passive detection. Show coverage loss before combining a weapon.

Author the scout packet explicitly in 12. The generic eighth-wave trigger
cannot teach detection in six waves. Show road, timing and detector before
players commit gold. Keep scouts separate from shielded heavies. Check that
one well-placed detector covers a kill zone and that undetected scouts leak.
Use the same announced test once in 13–14 if it fits their teaching sequence.
In 15 only add scouts to a visible returning formation with a planning turn
to respond. If detection sees too little use, keep a reduced damage aura
alongside it in those later worlds.

## 13–15 · Provisional cuts

- **13** trial waves 1, 2, 3, 5, 7, 8. Keep separate introductions for
  splitters, armor and healers. Check that a level IV choice matters before
  the final column and that the short road still rewards priority targeting.
- **14** trial waves 1, 2, 3, 5, 6, 8. Preserve each new threat and leave
  enough time and income to finish a combined weapon before the first
  mixed march. For both timed worlds move grants inside the shorter battle,
  matching purchasing power at the first major choice.
- **15** fold central guards into the healer round and drop the penultimate
  elite draw first. Preserve opposite-flank references, recurring survivors
  in the army roster, secret draws and the final Giant. Reprice round grants
  against cumulative army size and verify deployment capacity on the narrower
  strip. Keep the commitment and order lock.
- Carry forward the incentive to overlap allied coverage. Keep the shield
  lesson in 12 pending playtests. Apply no blanket health increase in 13–15.

## Delivery and evidence

1. Capture the current baseline using real Camp departures and legal commands.
   Follow the [balance workflow](../balance-simulation.md). Freeze policies,
   earned loadouts and seeds. Use eight development seeds and sixteen unseen
   seeds per comparison, reporting failed entries separately. Include solo,
   two and four seats, all-human and companion teams. Keep hero and siege
   play identical across Greatwood defense comparisons.
2. Version fresh layouts and schedules together. Follow the [source and test
   index](../development.md). The maps inherit Greatwood geometry. Separate
   old dimensions, masks, connections and wave lookups before resizing.
   Reauthor rotated landmarks, glades, entries and exits together. Preserve
   old active, parked and retry boards with their rules, including Resonator
   behavior. Never reinterpret saved tile IDs. Check all road and gate
   crossings, diagonal routes, moving destinations and raider next steps.
3. Tune 11 first. Compare optimized home-only, one forward road, scattered
   towers and three deliberate mazes with equal resources. On Normal aim for
   at most 2/16 home-only wins and at least 12/16 distributed wins per tested
   roster. Inspect leaks, path extension, damage by road, gold, unused shares,
   siege start and repeat cycles. Verify a solo builder can spread out.
4. Test 12 with each mixed pair at equal spend, first on isolated roads and
   then sharing each road. Require isolated single-trade defenses to lose,
   and target at least 12/16 wins per coordinated pair. Demonstrate solo and
   duplicate clears using the loan. Test every source of marks, shield save
   and reload, missing detection, takeover and command rejection. Play two
   desktop clients with German previews and verify gold, team and personal
   counters. Ask players to identify the missing trade before the first leak.
5. Only then validate each later cut against its own baseline. Retain a wave
   if removing it buries a lesson. Run focused map, lifecycle, encounter,
   balance, roster, voxel, persistence and Journey playthrough tests. Run
   catalog validation, balance CLI and quick suite, then the full check per
   [repository instructions](../../AGENTS.md). Record measured results and
   remaining human playtest gaps before updating baselines.
