# The Three Watches

Proposed Journey outing after [The Greatwood](greatwood-siege.md). All numbers are first playtest values. This plan specifies how [Watch trades](watch-trades.md) work for friends who play two or three times a year.

**“I’ll trap them by the bridge. Can you put your bouncing arrows here? There’s an ox getting through down south!”**

A returning player should be able to pick a favorite, build beside a busy road and see the payoff on the first attack. Save the difficult decisions for the team. Which glade needs help next? Is there room for my friend's aura?

## A second forest defense

After the first Greatwood victory, mark a new trail at Camp. The Wardens find three sets of tool marks on the same watch platform. Let the players discover why. Return to Camp after victory. Keep Greatwood replayable and its checkpoint independent. Recognize an existing recorded victory. Do not infer one from visiting the map.

Reuse the seeded forest, three winding roads, two glades per road, wooded islands and shared keep. Roll a fresh seed for the outing and retain it on retry. Reveal the roads and glades at deployment. Give each road a name and a camera shortcut. Keep open ground between glades for travel but restrict new sites to the six highlighted glades. Check every entrance and moving enemy after each edit. Prevent shortcuts between roads that let one central cluster cover all three.

All seats deploy as builders here. Let each player choose either existing builder style and restore their prior role on return. Towers attack automatically. No player shooting, hero combat, flag capture, supply errands, hostile fire or Nexus assault. Start with 24 hearts. Small leaks cost one, heavy leaks cost four. Lose at zero. Win when the last scheduled enemy dies or exits with hearts remaining.

## Choose a trade alongside the builder style

Keep Watchtower, Ember, Spire and Frost for everyone. Foreman and Engineer describe how you build. A trade determines which two extra plans you can place. Show both plans, teammates' choices and duplicate picks before ready. Allow duplicates. Lock a pick on the first specialist reservation or the start horn, whichever comes first. Keep it with the seat through retry, takeover and reconnect. Offer a fresh choice on a new outing. Bots prefer missing trades. Never add a bot solely to fill a trade.

Each new plan costs 20 shared gold, one personal slot and 40 construction ticks. Start with one level. Keep ordinary sale, reservation and management rules. Only a matching seat can start or queue the plan, including from copied layouts. Existing structures continue to work without their maker.

| Trade | Specialist tower | Local aura tower |
| --- | --- | --- |
| Rigger | **Briar Patch** grabs a group with roots and holds it still. | **Knot Post** gives nearby towers one extra tile of range. |
| Bowyer | **Skipping Bow** fires an arrow that bounces from enemy to enemy. | **Fletching Rack** makes nearby towers fire faster. |
| Bellfounder | **Thunder Bell** strikes the toughest enemy in reach with a bolt of lightning. | **Resonator** makes nearby towers hit harder. |

### What players see

Put the tower first on each choice card. Use the short labels **Trap groups**, **Clear swarms** and **Smash giants**. Show a looping example against the same ox and trailing skitters. Keep the aura as a second line. Repeat both descriptions on the toolbar all game. No mandatory tutorial, extra aiming step or special road shape. All three attack automatically wherever their range circle covers the road.

- **Briar Patch.** Thick roots burst under several feet at once. The front stops and the tail piles into it. Cut vines snap off immune enemies. A player can see exactly where to put Ember.
- **Skipping Bow.** A bright arrow zigzags through the pack, with a quick ascending pluck on each bounce. Let it jump around a curve. Even the last lone skitter takes a hit.
- **Thunder Bell.** The bell swings, a white bolt cracks down and a visible chunk of the ox's health disappears. Give the strike one low toll. Avoid screen shake and limit overlapping audio from repeated towers.

### First tuning pass for implementation

Use ordinary range and visibility checks, with four tiles of base range. Use normal targeting for roots and arrows. Values below are for testing. Keep them out of the choice cards.

| Tower | Delay at 20 Hz | Effect |
| --- | ---: | --- |
| Briar Patch | 40 ticks | Deal 8 magic damage within 1.5 tiles of the target and root for 15 ticks. Plant immunity blocks only the hold. Overlapping holds refresh to the later expiry. |
| Skipping Bow | 24 ticks | Deal 16 physical damage to the first target and up to four more distinct enemies. Jump to the nearest visible enemy within two tiles of the last hit. Resolve the chain in one tick. |
| Thunder Bell | 50 ticks | Deal 80 magic damage to the enemy with the most current HP in range. Break ties by normal targeting priority. |

Break equal jump distances by stable enemy ID. Frost timers keep running during a hold. Check that massed roots cannot stall a road indefinitely. If needed, shorten the hold first.

**Auras affect allied attack towers of every owner within three tiles, center to center, inclusive.** Different bonuses combine. Identical bonuses apply once. No relays. Range increases initial targeting distance only. The Rack cuts attack delay by 20%, rounded up to whole ticks. The Resonator adds 20% damage before mitigation to every hit, including jumps and splash. Recompute coverage on completion, sale and relocation. Inactive sites give no bonus. Sample delay and damage when firing. Never reset a running cooldown by moving a post.

### One outer glade

The Rigger builds beside the entrance. A pack stops in the roots. The Bowyer sees the clump and drops a Skipping Bow across the road. Both towers light up when the Bowyer previews a Rack between them. The Bellfounder can fit a Resonator beside it, but a heavy is already approaching the south glade.

**Build the Bell south first or boost both friends here?** Both choices work on a straight road. A clever switchback buys more attacks for all three towers without requiring anyone to remember a special trigger.

Full coverage of six compact clusters costs 18 sites and 360 gold. A long glade can need two clusters. Keep the glades far enough apart that a single post cannot serve two. Full coverage is optional. Solo and duplicate teams must have a viable ordinary counter to every packet.

## Keep the purse ahead of the players

Balance pass: the per-grant purse was lowered to 18 gold per ten seconds so the shared income matches a Foreman's travel and construction pace instead of banking unused gold, and Thunder Bell was lowered from 120 to 80 magic damage so it no longer outscales every ordinary plan. Run difficulty scales Three Watches health relative to Normal, which keeps the raw 14/480 prototype stats on Normal.

Use a local clock at 20 Hz. Give 30 seconds to plan, then start eight waves 45 seconds apart even if stragglers remain. No ready checks between waves. Last wave starts at 5:15 of combat. Keep building through cleanup. Pause freezes all clocks.

| Combat time | New shared gold | New team slots | Cumulative gold / slots |
| --- | ---: | ---: | ---: |
| Deployment | 360 | 24 | 360 / 24 |
| Every 10 seconds from 10 through 90 | 18 × 9 | 4 × 9 | 522 / 60 |
| Every 10 seconds from 100 through 180 | 18 × 9 | 4 × 9 | 684 / 96 |
| Every 10 seconds from 190 through 270 | 18 × 9 | 4 × 9 | 846 / 132 |
| Every 10 seconds from 280 through 340 | 18 × 7 | 4 × 7 | 972 / 160 |

Replace bounty, supply and wave payouts here. A leak never cuts the next payment. Split the cumulative cap with the existing [seat rules](building-slots.md). Show the next grant, personal free and reserved slots and shared purse in the gold panel. At four seats each still receives a fresh slot every ten seconds and a pair gets two each, while the shared gold covers roughly one trade plan or watchtower per grant; upgrade costs and cheaper walls absorb the rest. Check that real travel, construction and robot limits allow this pace.

For a lone seat start with two active roads per wave, omit the third listed road and halve each packet count rounded up. Keep the treasury and clocks for the first trial. Rotate road order as listed. Measure solo workload separately. If solo is overloaded, widen warnings before cutting income.

## Make the order inside each wave matter

Normal prototypes use raw HP and tiles per second. Skitters have 14 HP and speed 2.4. Oxen have 480 HP and speed 0.8. Both take normal damage. A blue broken snowflake rejects only ice slow. A cut green vine rejects only plant snare. Show shape and text as well as color. Never roll hidden immunities. Frost still damages ice-immune enemies. Do not block unrelated slows or the ordinary turn pause.

One pack is 12 skitters at four-tick intervals. One pair is two oxen 40 ticks apart. Times below are seconds after the horn on each road. A suffix applies only to the named group. Plain groups have no immunity. N, M and S mean north, middle and south. Omitted roads rest.

| Wave | Road order and spawn script | Decision |
| --- | --- | --- |
| 1 | N pack 0, pack 12. M pack 8 | Try bouncing arrows on the pack. |
| 2 | S pair 0. N pair 5, pack 13 | Save a lane for heavy damage. |
| 3 | M ice-immune pack 0 and 10. S plain pack 4. N pair 12 | Try roots or more splash. |
| 4 | N plant-immune pack 0. S plant-immune pair 2, plain pack 10. M pack 14 | Move Frost to the front. |
| 5 | S pair 0, ice-immune pack 8. M pair 2, plant-immune pack 10. N pack 5 and 15 | Split the control tools. |
| 6 | M pack 0, ice-immune pair 3, pack 11. N plant-immune pair 0, pack 8. S pair 6 | Put a Bell where it can reach both heavy groups. |
| 7 | N ice-immune pack 0, plant-immune pack 3. S reverse those packs. M pair 0 and 9 | Cover both controls or use raw damage. |
| 8 | S plant-immune pair 0, ice-immune pack 8 and 12. N ice-immune pair 0, plant-immune pack 8 and 12. M plain pair 4, both pack types at 12 and 15 respectively, ice first | Decide which outer glade can leak into its fallback. |

On an unobstructed road a skitter released eight seconds behind an ox catches it after four more seconds, 9.6 tiles from entry. Check actual arrivals after path edits. Tune offsets so the pass often happens in the outer glade. A slower lead should absorb single-target attacks while the fast tail slips through. Avoid scaling the whole wave into identical bags of HP.

Show the next two scripts on the road strip. At 15 seconds before each horn mark the first threatened glades. Give each packet an arrival estimate based on the current route. Update after edits. Let players ping a missing aura on a square. Show the matching teammate, planned versus active circles, affected towers and redundant coverage on hover. Show the attack circle and highlight affected allies in the shared placement preview. Warn if no road or allied tower is in reach. Keep the battlefield clear when no tool is active.

## Implementation and proof

1. **Prove one straight road first.** In a disposable seeded map, run two builders against wave 5 with real orders and the timed grants. Implement the Patch, Bow and both auras first. Verify exact hit lists, immunity filtering, cap splits, ghost cancellation and sale. Compare the same route with the Rack one tile outside coverage. Confirm the preview predicts the change.
2. **Isolate the outing.** Add a versioned Camp destination, victory flag, world and wave definitions, catalog checks and a separate checkpoint. Reuse forest generation from public/greatwood-map.js. Keep Greatwood capture and siege logic out. Audit public/act1.js and public/building-slots.js for Journey fallbacks. Validate six usable glades, sites for overlapping aura coverage on each road across 32 seeds.
3. **Finish simulation.** Add the remaining plans, tagged effects, packet scheduler and payments. Store seat picks, root expiry, wave and grant cursors and timers in deterministic state. Derive aura coverage. Test overlapping waves, simultaneous grants and orders, duplicate auras, last-frame leaks and restart one tick before a payment and a lightning strike. Compare uninterrupted and restored results. Preserve existing Journey, Endless and Greatwood saves.
4. **Finish team play.** Wire both palettes, rotated stamps, server validation, shared previews, enemy inspection, companion placement and road pings. Update lore, journal, open questions, controls and translations together at implementation. Check two desktop tabs with different trades, a reconnect and a bot takeover. Verify the prior roles return at Camp.
5. **Tune before release.** Run catalog validation, the full Node suite and matched Normal simulations on the same seeds with solo trades, duplicate pairs, mixed pairs, three different trades and four seats. Compare ordinary-only, coordinated and deliberately misplaced auras at equal spend and path length. Record leaks by packet, effective buff uptime, hits per arrow, enemies rooted and heavy damage per Bell, build starts, wallet, reservations and time between decisions. Profile the busiest overlapping wave with 160 sites.

### Playtest gates

- Give six occasional players the choice cards without coaching. Let each place a tower against a mixed group on a straight road. Cover all three trades twice. Aim for five of six to predict the target or effect before the first shot and recognize it afterward. Ask which moment they would like to repeat. If they understand a tower but prefer an ordinary one, investigate the payoff before increasing its damage.
- Test each tower alone against a single skitter, a pack, an ox and plant-immune runners. Check jump limits and ties, root overlap and immunity, lightning priority and aura combinations. Compare equal spending on Ember, Frost and Spire. Preserve a reason to use each ordinary plan.
- In waves 3–7, target at least three new sites per ten seconds across a coordinated pair. Flag any 15-second stretch where both players want to build and lack gold or slots. If gold piles up with waiting ghosts, inspect travel and dispatch first.
- Watch two unfamiliar pairs without giving them the example. Each should request or leave a specific square for a teammate and change priorities between roads during combat. Ask which enemy forced the change. If they always divide roads permanently, move the paired threats closer in time. If they stamp the same three posts everywhere, compare smaller radii and more varied glade shapes.
- Require a demonstrated Normal clear for each solo trade and a duplicate pair. A mixed team should save hearts through placement on matched boards. If every solo run wins unattended after planning, move more pressure into later packets. If players spend the battle fighting the camera or waiting for money, the pacing has failed even on a win.
