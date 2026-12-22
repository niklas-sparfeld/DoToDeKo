# The Three Watches

Proposed Journey outing after [The Greatwood](greatwood-siege.md). All numbers are first playtest values. This is the first playable target for [Watch trades](watch-trades.md).

**“Leave the tip for my bows. Put your roots one square back. We have eight seconds before the little ones pass the ox.”** That exchange should happen while both players can afford to build on another road too.

## A second forest defense

After the first Greatwood victory, mark a new trail at Camp. The Wardens find three sets of tool marks on the same watch platform. Let the players discover why. Return to Camp after victory. Keep Greatwood replayable and its checkpoint independent. Recognize an existing recorded victory. Do not infer one from visiting the map.

Reuse the seeded forest, three winding roads, two glades per road, wooded islands and shared keep. Roll a fresh seed for the outing and retain it on retry. Reveal the roads and glades at deployment. Give each road a name and a camera shortcut. Keep open ground between glades for travel but restrict new sites to the six highlighted glades. Check every entrance and moving enemy after each edit. Prevent shortcuts between roads that let one central cluster cover all three.

All seats deploy as builders here. Let each player choose either existing builder style and restore their prior role on return. Towers attack automatically. No player shooting, hero combat, flag capture, supply errands, hostile fire or Nexus assault. Start with 24 hearts. Small leaks cost one, heavy leaks cost four. Lose at zero. Win when the last scheduled enemy dies or exits with hearts remaining.

## Choose a trade alongside the builder style

Keep Watchtower, Ember, Spire and Frost for everyone. Foreman and Engineer describe how you build. A trade determines which two extra plans you can place. Show both plans, teammates' choices and duplicate picks before ready. Allow duplicates. Lock a pick on the first specialist reservation or the start horn, whichever comes first. Keep it with the seat through retry, takeover and reconnect. Offer a fresh choice on a new outing. Bots prefer missing trades. Never add a bot solely to fill a trade.

Each new plan costs 20 shared gold, one personal slot and 40 construction ticks. Start with one level. Keep ordinary sale, reservation and management rules. Only a matching seat can start or queue the plan, including from copied layouts. Existing structures continue to work without their maker.

| Trade | Specialist tower | Local aura tower |
| --- | --- | --- |
| Rigger | **Briar Drum** snares the first enemy to take an adjacent sharp turn for 12 ticks. Rewinds in 60 ticks. Skip plant-immune targets. | **Knot Post** adds one tile of acquisition range to nearby radial attack towers. |
| Bowyer | **Bank of Bows** faces a cardinal direction. Every 40 ticks it deals 16 physical damage to each of the first six enemies along six clear tiles. Trees and towers stop the volley. | **Fletching Rack** reduces attack delay by 20%, rounded up to whole ticks. |
| Bellfounder | **Answering Bell** deals 100 magic damage on the first re-entry into its two-tile radius per enemy per bell. A continuous stay does nothing. | **Resonator** adds 20% damage to each damaging hit before mitigation. |

Use the existing sharp-turn test. Include diagonal neighbors. A turn can trigger only one drum. A snare stops movement and does not pause the Frost timer. Clear bell records on enemy removal. The Bellfounder joins the opening roster here because a returning road gives the team a third distinct site to reserve.

**Auras affect allied towers of every owner within three tiles, center to center, inclusive.** Use squared distance. Different effects combine. Identical effects apply once. No relays. Range never changes a bend, line, bell or aura. Haste affects ordinary attack cycles and volleys, never drum rewinds or bell triggers. Damage includes bells and splash. Recompute on completion, sale and relocation. Inactive sites give no bonus. Sample delay when firing and damage at launch. Never reset a running cooldown by moving a post.

### One outer glade

Imagine a straight entering from the west and turning south. Coordinates count tiles from the local upper left. Leave row 4 open through (6,4), then column 6 open below it.

- The Bowyer needs (7,4) facing west. The Rigger takes (5,5) beside the bend. An Ember at (5,3) catches the queue.
- A Rack at (7,3), Post at (4,3) and Resonator at (5,2) all reach Ember. The Post is too far from the bows, which would gain no range anyway. Save the inside of a later switchback for the Bell.
- Now announce plant-immune runners here and a heavy on the far road. Does the Bellfounder finish this cluster or put the Resonator beside two far Spires first? A teammate can substitute Frost here. Nobody else can supply the missing damage aura unless they also picked Bellfounder.

Full coverage of six compact clusters costs 18 sites and 360 gold. A long glade can need two clusters. Keep the glades far enough apart that a single post cannot serve two. Full coverage is optional. Solo and duplicate teams must have a viable ordinary counter to every packet.

## Keep the purse ahead of the players

Use a local clock at 20 Hz. Give 30 seconds to plan, then start eight waves 45 seconds apart even if stragglers remain. No ready checks between waves. Last wave starts at 5:15 of combat. Keep building through cleanup. Pause freezes all clocks.

| Combat time | New shared gold | New team slots | Cumulative gold / slots |
| --- | ---: | ---: | ---: |
| Deployment | 360 | 24 | 360 / 24 |
| Every 10 seconds from 10 through 90 | 80 × 9 | 4 × 9 | 1,080 / 60 |
| Every 10 seconds from 100 through 180 | 80 × 9 | 4 × 9 | 1,800 / 96 |
| Every 10 seconds from 190 through 270 | 80 × 9 | 4 × 9 | 2,520 / 132 |
| Every 10 seconds from 280 through 340 | 80 × 7 | 4 × 7 | 3,080 / 160 |

Replace bounty, supply and wave payouts here. A leak never cuts the next payment. Split the cumulative cap with the existing [seat rules](building-slots.md). Show the next grant, personal free and reserved slots and shared purse in the gold panel. At four seats each gets one fresh site every ten seconds. A pair gets two each. Four 20-gold plans can start per grant, or spend the difference from cheaper walls on upgrades. Check that real travel, construction and robot limits allow this pace.

For a lone seat start with two active roads per wave, omit the third listed road and halve each packet count rounded up. Keep the treasury and clocks for the first trial. Rotate road order as listed. Measure solo workload separately. If solo is overloaded, widen warnings before cutting income.

## Make the order inside each wave matter

Normal prototypes use raw HP and tiles per second. Skitters have 14 HP and speed 2.4. Oxen have 480 HP and speed 0.8. Both take normal damage. A blue broken snowflake rejects only ice slow. A cut green vine rejects only plant snare. Show shape and text as well as color. Never roll hidden immunities. Frost still damages ice-immune enemies. Do not block unrelated slows or the ordinary turn pause.

One pack is 12 skitters at four-tick intervals. One pair is two oxen 40 ticks apart. Times below are seconds after the horn on each road. A suffix applies only to the named group. Plain groups have no immunity. N, M and S mean north, middle and south. Omitted roads rest.

| Wave | Road order and spawn script | Decision |
| --- | --- | --- |
| 1 | N pack 0, pack 12. M pack 8 | Find a straight and a splash bend. |
| 2 | S pair 0. N pair 5, pack 13 | Save a lane for heavy damage. |
| 3 | M ice-immune pack 0 and 10. S plain pack 4. N pair 12 | Try roots or more splash. |
| 4 | N plant-immune pack 0. S plant-immune pair 2, plain pack 10. M pack 14 | Move Frost to the front. |
| 5 | S pair 0, ice-immune pack 8. M pair 2, plant-immune pack 10. N pack 5 and 15 | Split the control tools. |
| 6 | M pack 0, ice-immune pair 3, pack 11. N plant-immune pair 0, pack 8. S pair 6 | Save a second pass for survivors. |
| 7 | N ice-immune pack 0, plant-immune pack 3. S reverse those packs. M pair 0 and 9 | Cover both controls or use raw damage. |
| 8 | S plant-immune pair 0, ice-immune pack 8 and 12. N ice-immune pair 0, plant-immune pack 8 and 12. M plain pair 4, both pack types at 12 and 15 respectively, ice first | Decide which outer glade can leak into its fallback. |

On an unobstructed road a skitter released eight seconds behind an ox catches it after four more seconds, 9.6 tiles from entry. Check actual arrivals after path edits. Tune offsets so the pass often happens in the outer glade. A slower lead should absorb single-target attacks while the fast tail slips through. Avoid scaling the whole wave into identical bags of HP.

Show the next two scripts on the road strip. At 15 seconds before each horn mark the first threatened glades. Give each packet an arrival estimate based on the current route. Update after edits. Let players ping a missing aura on a square. Show the matching teammate, planned versus active circles, affected towers and redundant coverage on hover. Show all planned lines, turns and return crossings to allies while placing. Warn about an idle plan without blocking a deliberate setup. Keep the battlefield clear when no tool is active.

## Implementation and proof

1. **Prove one bend first.** In a disposable seeded map, run two builders against wave 5 with real orders and the timed grants. Implement the Drum, bows and both posts first. Verify exact hit lists, immunity filtering, cap splits, ghost cancellation and sale. Compare the same route with the Rack one tile outside coverage. Confirm the preview predicts the change.
2. **Isolate the outing.** Add a versioned Camp destination, victory flag, world and wave definitions, catalog checks and a separate checkpoint. Reuse forest generation from public/greatwood-map.js. Keep Greatwood capture and siege logic out. Audit public/act1.js and public/building-slots.js for Journey fallbacks. Validate six usable glades, a legal six-tile volley and a possible return bend per road across 32 seeds.
3. **Finish simulation.** Add the remaining plans, tagged effects, packet scheduler and payments. Store seat picks, facing, per-enemy bell visits, wave and grant cursors and timers in deterministic state. Derive aura coverage. Test overlapping waves, simultaneous grants and orders, duplicate auras, last-frame leaks and restart one tick before a payment and a bell return. Compare uninterrupted and restored results. Preserve existing Journey, Endless and Greatwood saves.
4. **Finish team play.** Wire both palettes, rotated stamps, server validation, shared previews, enemy inspection, companion placement and road pings. Update lore, journal, open questions, controls and translations together at implementation. Check two desktop tabs with different trades, a reconnect and a bot takeover. Verify the prior roles return at Camp.
5. **Tune before release.** Run catalog validation, the full Node suite and matched Normal simulations on the same seeds with solo trades, duplicate pairs, mixed pairs, three different trades and four seats. Compare ordinary-only, coordinated and deliberately misplaced auras at equal spend and path length. Record leaks by packet, effective buff uptime, idle bells, build starts, wallet, reservations and time between decisions. Profile the busiest overlapping wave with 160 sites.

### Playtest gates

- In waves 3–7, target at least three new sites per ten seconds across a coordinated pair. Flag any 15-second stretch where both players want to build and lack gold or slots. If gold piles up with waiting ghosts, inspect travel and dispatch first.
- Watch two unfamiliar pairs without giving them the example. Each should request or leave a specific square for a teammate and change priorities between roads during combat. Ask which enemy forced the change. If they always divide roads permanently, move the paired threats closer in time. If they stamp the same three posts everywhere, compare smaller radii and more varied glade shapes.
- Require a demonstrated Normal clear for each solo trade and a duplicate pair. A mixed team should save hearts through placement on matched boards. If every solo run wins unattended after planning, move more pressure into later packets. If players spend the battle fighting the camera or waiting for money, the pacing has failed even on a win.
