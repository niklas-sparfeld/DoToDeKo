# The Greatwood · From the clearing to the Nexus

**Design proposal for new outings · December 2026.** Keep the forest. Move the first fight into view, then make the party defend more ground than it can comfortably afford. The last decision should be whether the mazes can hold while the fighters leave for the enemy base.

**First playtest target — 20 minutes and about 100 standing player towers across the map.** Count from starting wave 1 to destroying the Nexus, including ordinary regrouping and construction breaks. Exclude pauses and pre-game planning. Count completed, surviving towers once regardless of level. Neither time nor tower count gates victory.

Keep the opening brisk. Spend the extra time building successive bends, watching each one work under pressure and finally leaving the maze to hold without the fighters. The [current wave file](../../config/wave.json) lists 16 waves, with just one road active in each of waves 5–15. Prototype 26 waves with all three roads active from wave 3.

## Keep the map, change the distances that matter

Keep the seeded 155 × 63 woodland, winding roads, narrow footpaths and eastern keep. Creeps travel right on this sketch. Players advance left.

```text
West                         Centre                              East

          ┌── Top ── outer glade ─────────── inner glade ──╲
          │                  ⚑ north trail                  ╲
Base yard ├── Mid ───────── [ A   B ] ────── first bend ─────┴── Keep
          │                 [   C   ]                        ╱
          │                  ⚑ south trail                  ╱
          └── Bottom ─ outer glade ───────── inner glade ──╱
```

The three iron rings are A, B and C. The two trail flags are optional construction sites. Only Mid from the clearing to the keep carries creeps at first. Later, the western half of Mid connects through that same clearing. Every opening tower keeps its job.

### First sight

- Begin with the entire keep building area, the full central road including its buildable shoulders, and the clearing explored. Trace actual road geometry. Leave the western base yard beyond the road, side glades and paths under fog. Explored ground stays mapped. Live units still require sight.
- Mark the active spawn at the map midpoint near (77, 31). Give the party live sight of the clearing through the opening, including the first creeps leaving it. Start field fighters at the eastern lip in cover, with the Builder looking at the first bend. Show the spawn and creep direction on the minimap from planning onward.
- Keep the spawn mouth, capture circles and short connecting paths clear of construction. Allow a maze on the east exit. Reserve the future through route and all three entry paths during opening placement so the switch can never invalidate a legal defense.

### A fight within running distance

Carve a roughly 24 × 18 clearing around the midpoint. Try rings at local offsets (−6, −4), (+6, −4) and (0, +5). Put low cover on the outside and two staggered tree clumps between sightlines. From any flag a Rifleman should see the approach to another, with no perch covering all three circles. Target **3–5 seconds** between neighbouring circles on foot. Measure real paths in both directions. Move cover or rings before changing movement speed.

Keep the existing capture rules for Riflemen and standard bearers, including frozen progress on ties. A neutral circle takes three uncontested seconds. Ownership persists after leaving. Heroes intercept bearers and clear the road. Send the first bearer toward A, then threaten B or C while the defender is still nearby. Telegraph the next approach with a banner. Avoid three simultaneous solo errands.

## The wave plan

| Elapsed | Waves | Standing towers | What changes |
| --- | --- | ---: | --- |
| 0:00–1:30 | 1–2 | 10–15 | Visible midpoint packs head east. Contest one ring, then defend a second. Build the first bend. |
| 1:30–6:00 | 3–8 | 30–40 | Open all three roads. Stagger arrivals, rotate the leading lane and start an inner maze on each road. |
| 6:00–10:30 | 9–14 | 55–65 | Add a second surge on the marked road. Alternate runners and guards. Scout outer glades and extend paths there. |
| 10:30–15:00 | 15–20 | 85–95 | Synchronize arrivals at the junction, then send runners behind the guards. Test both ends of each maze. Warn of the siege at wave 19. |
| 15:00–20:00 | 21–26 | 95–105 | Raise the Nexus and three enemy hero towers. Finish the last bends and rotate fighters between defense and sorties. |

Budget 26 waves at an average 45 seconds per start plus three extra ten-second construction windows after waves 8, 14 and 20. That gives 1,200 seconds through the end of wave 26. The table rounds intermediate times. Treat the six-second reveal as part of the opening. Faster kills can finish early and a contested clearing can run long.

**Winning the clearing.** Bank a win once two uncontested teal flags are held together for eight continuous combat seconds. Start counting in wave 1. Finish both opening packs before switching. If wave 2 clears first, keep the fight live with small reinforcement packs every 15 seconds until resolved. Limit their rewards to prevent farming. Losing all three rings to red ends the opening as today. Zero keep hearts loses throughout.

For a party without a Rifleman, count eight seconds with two non-red rings after defeating both waves’ designated bearers. Keep the clock running through cleanup. If two rings have already fallen, let killing the next reinforcement bearer neutralize one red ring so recovery remains possible. Announce this condition up front. Determine eligibility from the deployed roster at opening start, so death or a mid-fight swap cannot skip capture. If the last Rifleman permanently leaves, allow the intercept condition once the seat is vacated or replaced by another role. Never demand a respawn from an empty seat.

**The reveal.** On victory retire the central capture objective, stop midpoint spawns and keep the clearing as a friendly rally point. Open all three roads together. Give six seconds of shared sight over the western muster yard, three moving columns and empty tower foundations. Show it in a minimap inset without moving anyone’s camera. The columns wait for wave 3. Run this one-time preview during the transition before planning, freeze it on pause and save remaining ticks. Afterwards retain mapped terrain and lane arrows, fade live contacts and leave the forest dark. Show the road surfaces and first inner glades so a Builder can act immediately. A scout finds deeper building pockets, shortcuts and optional flags.

**Keep the tempo.** Try 35 seconds of pressure and a ten-second lighter tail per wave. Preview the next heavy road during that tail. Start the next column on schedule even if the previous guards are still in a maze. Avoid waiting for the last creep to walk the board. Clear the opening before switching spawns. Stage wave 3 visibly so the clearing defenders meet trouble within 15 seconds, never behind forward defenses. Keep normal combat live during lulls. If several waves pile up, measure time in the maze and adjust group spacing before adding more health.

## Build a hundred-tower maze

Start with **100 team slots and 380 gold**. Let construction grow with income and exploration. No forced sales or new slot pool between phases.

### Give each road a long maze

- Prototype **10 towers at the keep and 30 on each road**. On each lane aim for 18 in one broad inner glade and 12 in an outer glade. Link them with a wooded neck. On Mid the first bend grows into the inner maze. Keep the final junction short enough that a home stack cannot replace three defended roads.
- Start with irregular clearings around 14 × 10 and 10 × 9 tiles. Preserve tree islands and narrow walking trails. Make the road cross the buildable floor so creeps must follow the player’s turns. Keep an unblocked route, without a protected straight shortcut through every bend.
- On every test seed actually place a legal 100-tower layout. Require several alternating turns per lane and try to double travel distance through the two glades versus their empty paths. Verify that towers along earlier bends still fire. If a lane falls short, widen its glade locally before enlarging the forest. Check the extra eight placements too.

### Pay for the whole layout

At [current prices](../../config/towers.json), 40 Watchtowers, 20 Ember, 20 Spire and 20 Frost cost 1,360 gold. Upgrading half of each type once costs another 500. Test **2,000 total available gold by the first siege pushes**, leaving 140 for changes. With 380 at departure that takes 1,620 earned gold, about 81 per wave over the first 20. Count existing rewards toward that budget. Measure actual earnings before adding payouts. Spread income across the three roads and avoid a windfall from repeatedly stalling the opening.

### Make the slots usable

A team starting the siege with 90 towers has averaged one placement every ten seconds. At the base two seconds per build that is 180 seconds of construction before travel or upgrades. Let players queue extensions while the last row is firing. Use the extra windows to rotate seats and review the next threatened glade, with ordinary building available throughout.

Keep the [personal share rules](building-slots.md). Four seats get 25 each. One permanent Builder with three permanent fighters can place only 25. For the first trial have two seats build while two fight, then trade roles in pairs across waves 8 and 14. Keep towers and ownership through swaps. Companions should take construction turns when their shares sit unused. Show remaining slots numerically per seat in the gold panel so players can see who should rotate.

Run a second trial with players who want to keep their roles. If swapping dominates play, test an explicit opt-in order from a fighter to have a Builder execute a queued row against that fighter’s own share. That needs a separate design decision. Record actual completed towers in mixed parties before accepting the target.

### Reward exploration with one more bend

Put a crate flag on each cross-trail between Mid and an outer lane. Hint at both with trail signs. Any field fighter can secure supplies by standing uncontested for five seconds during play. Each grants **four permanent team slots for this outing**, once. Four seats go from 25 each to 26 and then 27. Update both counters. No recurring patrol, loss condition or eviction. A party can build 100 without scouting either flag. Compare against a flat 108-slot control and check whether teams spend the bonus on a useful final turn.

## Give the push a finish

**Why wave 21?** Around minute 15, most of the maze should be working. Give players roughly five minutes to see it withstand successive waves while they fight west. Announce the wave number so teams can plan the handoff.

At wave 21, light the foundations shown in the preview. Place one enemy hero tower at each western lane mouth, outside the creep path, and the Nexus behind them. Show tower ranges, the shield count and a single vulnerable-target marker. Give fighters safe approach cover and room to retreat. Towers threaten nearby fighters, never the keep from afar. Reserve their footprints and the yard against player construction from generation onward.

Destroy **any two towers** to drop the Nexus shield. The third guards its own approach. Taking it is a choice if the exposed route is too costly. Heroes and Riflemen can damage the structures with ordinary attacks in range and sight. Defensive buildings cannot snipe the base. Keep damage between sorties and allow a safe return via the secured clearing on respawn. If everyone is building, use the construction window before wave 21 to prompt a switch to a field role through the existing roster controls. Keep the built mazes firing while their owners fight.

Destroying the Nexus with the keep alive wins immediately and returns through the existing Camp completion flow. Resolve keep loss first on a simultaneous lethal tick. Surviving wave 26 alone grants no victory. Beyond the authored waves, repeat the last three attack patterns with a small announced increase in pressure each cycle. Cap kill income per cycle so waiting cannot buy unlimited upgrades. Never reset tower damage or reopen the flag battle.

## Prototype and decision checks

1. **Opening first.** In [map generation](../../public/greatwood-map.js), [vision](../../public/greatwood-vision.js) and [capture](../../public/greatwood.js), test the clearing, sight and switch across seeds. Aim for first contact within five seconds and a typical opening under 90 combat seconds. Record time spent walking versus fighting. Verify solo interception, contested respawns, disconnects and no hidden contacts after the preview.
2. **Then the roads.** Validate every entry and moving destination against the keep after builds, sales and phase changes. Compare home-only, distributed and mixed layouts on matched Camp boards with the [dedicated runner](../balance-simulation.md#greatwood-dedicated-runner). Log first slot saturation per seat, affordable builds refused for lack of space, unused shares, detour times, firing time and leaks by road. Check that each lane benefits from a maze and that losing one side does not decide the entire run.
3. **Then the siege.** Start with wave 21. Look for a Normal median of 18–22 minutes and 90–108 standing towers at victory. Report both together by roster, alongside losses and their timing. Record combat, idle and build time, tower counts at the table checkpoints, road lengths and time spent swapping. If wins are early, add another pair of contested waves where the layout still changes. If late, check travel and cleanup first. If teams finish with 50 towers, separate gold, usable shares, build speed and legal space before changing the cap. Check 20 Hz simulation and two desktop clients under overlapping waves with 108 towers firing.

4. **Before release.** Version new Greatwood outings separately. Keep existing patrol saves on their original map, waves and victory rules. Persist the phase, hold timer, reveal, supply claims, structures and wave cycle. Test reloads on both transitions and two desktop clients with different cameras. Update companions, objectives, Day 38 journal and lore together when adopted. Keep the origin of the three rings an open question.

The first playtest should settle one question above all others. When the Nexus rises, can the team point to the bend that buys them enough time to go west?
