# The Greatwood · From the clearing to the Nexus

**Design proposal for new outings · December 2026.** Keep the forest. Move the first fight into view, then make the party defend more ground than it can comfortably afford. The last decision should be whether the mazes can hold while the fighters leave for the enemy base.

Start with **two opening waves, ten waves on three roads, then a siege from wave 13**. Aim for a win around waves 15–18. These are playtest values. The [current wave file](../../config/wave.json) already lists 16 waves, though the [earlier balance handoff](greatwood-balance.md) discusses four. Waves 5–15 each send a single lane. The first experiment changes how long all three roads matter together.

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

| Waves | What changes | Decision for the party |
| --- | --- | --- |
| 1–2 | Visible midpoint packs head east. Wave 1 teaches a single contest. Wave 2 attacks a second ring from another angle. | Fight for two flags while the first bend stops leaks. |
| 3–5 | Switch to three western entries. Stagger Top, Mid and Bottom by a few seconds. Rotate the leading lane. | Catch the first groups near home or spend early on a side glade. |
| 6–9 | Send a light group on every road and a second surge on the marked road. Alternate fast runners and dense guards. | Extend the marked lane, upgrade a bend or take a trail flag for space. |
| 10–12 | Time groups to reach the final junction together. Announce the coming siege at the start of wave 11. | Make each road survive a fighter leaving it. Choose a first assault route. |
| 13 onward | Raise the Nexus and three enemy hero towers. Keep sending all three roads, rotating the heavy lane. | Attack during a lull on one road while the other two hold. |

**Winning the clearing.** Bank a win once two uncontested teal flags are held together for eight continuous combat seconds. Start counting in wave 1. Finish both opening packs before switching. If wave 2 clears first, keep the fight live with small reinforcement packs every 15 seconds until resolved. Limit their rewards to prevent farming. Losing all three rings to red ends the opening as today. Zero keep hearts loses throughout.

For a party without a Rifleman, count eight seconds with two non-red rings after defeating both waves’ designated bearers. Keep the clock running through cleanup. If two rings have already fallen, let killing the next reinforcement bearer neutralize one red ring so recovery remains possible. Announce this condition up front. Determine eligibility from the deployed roster at opening start, so death or a mid-fight swap cannot skip capture. If the last Rifleman permanently leaves, allow the intercept condition once the seat is vacated or replaced by another role. Never demand a respawn from an empty seat.

**The reveal.** On victory retire the central capture objective, stop midpoint spawns and keep the clearing as a friendly rally point. Open all three roads together. Give six seconds of shared sight over the western muster yard, three moving columns and empty tower foundations. Show it in a minimap inset without moving anyone’s camera. The columns wait for wave 3. Run this one-time preview during the transition before planning, freeze it on pause and save remaining ticks. Afterwards retain mapped terrain and lane arrows, fade live contacts and leave the forest dark. Show the road surfaces and first inner glades so a Builder can act immediately. A scout finds deeper building pockets, shortcuts and optional flags.

**Keep the tempo.** Preserve host planning before the opening, wave 3 and wave 13. Between other waves try a visible ten-second regroup after cleanup, with an early start option. During siege send the next wave automatically. No damage to objectives during planning. Stage the first three-road groups far enough forward along their roads that the clearing defenders meet trouble within 15 seconds of starting wave 3. Use measured travel times, show staging on the preview and never spawn behind forward defenses. For later waves, overlap departing columns with the tail of the previous one if empty travel dominates. Keep the two major transitions clear of overlapping groups.

## Make room worth fighting for

Keep **380 starting gold and 20 team slots** for the first test. Gold buys strength. A slot buys another bend. A glade supplies enough contiguous ground to make that bend useful.

- Keep a small common fallback near the keep. Let the three roads merge late enough that a single home maze gets only a short firing window. Give each road at least two separated buildable pockets before the merge, including the opening bend on Mid. Preserve irregular edges. A useful pocket fits two staggered rows with a walkable turn. Show usable ground in the placement overlay.
- Test a layout with four structures at home and five per road. That spends 19 slots before a second line. Try to make the next good placement compete with upgrading or selling by waves 8–10. If home wins alone, shorten its usable approach or spread the junctions before raising health everywhere. If gold runs out long before space, adjust income or the opening budget first.
- Put one supply flag on each cross-trail between Mid and an outer lane, within a short detour of a useful glade. Hint at both with trail signs. Any field fighter can secure supplies by standing uncontested for five seconds during play. Use a crate emblem to distinguish this from Rifleman capture. Each grants **+2 permanent team slots for this outing**, once. No recurring patrol, loss condition or eviction. A team can finish without either.
- Keep the [personal share rules](building-slots.md). Four seats go from 5/5/5/5 to 6/6/5/5 to 6/6/6/6. Show who gained space in the capture notice and update both gold-panel counters. Companions should extend a teammate’s maze with their own share. Check how often the player who made the detour gains nothing usable. Compare against a flat 24-slot control before keeping the reward.

## Give the push a finish

**Why wave 13?** Ten full waves after the switch give each road several turns under heavy pressure and leave time to use a newly won slot. A visible wave number lets players plan a sortie. Tying the spawn to slots spent would penalize efficient teams and invite delays.

At wave 13, light the foundations shown in the preview. Place one enemy hero tower at each western lane mouth, outside the creep path, and the Nexus behind them. Show tower ranges, the shield count and a single vulnerable-target marker. Give fighters safe approach cover and room to retreat. Towers threaten nearby fighters, never the keep from afar. Reserve their footprints and the yard against player construction from generation onward.

Destroy **any two towers** to drop the Nexus shield. The third guards its own approach. Taking it is a choice if the exposed route is too costly. Heroes and Riflemen can damage the structures with ordinary attacks in range and sight. Defensive buildings cannot snipe the base. Keep damage between sorties and allow a safe return via the secured clearing on respawn. If everyone is building, use the wave 13 planning break to prompt a switch to a field role through the existing roster controls. Keep the built mazes firing while their owners fight.

Destroying the Nexus with the keep alive wins immediately and returns through the existing Camp completion flow. Resolve keep loss first on a simultaneous lethal tick. Surviving wave 16 alone grants no victory. Beyond the authored waves, repeat the last three attack patterns with a small announced increase in pressure each cycle. Cap kill income per cycle so waiting cannot buy unlimited upgrades. Never reset tower damage or reopen the flag battle.

## Prototype and decision checks

1. **Opening first.** In [map generation](../../public/greatwood-map.js), [vision](../../public/greatwood-vision.js) and [capture](../../public/greatwood.js), test the clearing, sight and switch across seeds. Aim for first contact within five seconds and a typical opening under 90 combat seconds. Record time spent walking versus fighting. Verify solo interception, contested respawns, disconnects and no hidden contacts after the preview.
2. **Then the roads.** Validate every entry and moving destination against the keep after builds, sales and phase changes. Compare home-only, distributed and mixed layouts on matched Camp boards with the [dedicated runner](../balance-simulation.md#greatwood-dedicated-runner). Log first slot saturation per seat, affordable builds refused for lack of space, unused shares, detour times, firing time and leaks by road. Check that each lane benefits from a maze and that losing one side does not decide the entire run.
3. **Then the siege.** Compare starts at waves 11, 13 and 15 with the same seeds, earned kits and rosters. Move earlier if teams spend two waves capped with no useful decisions. Move later if they have yet to extend all three roads when the warning arrives. Aim for two to five waves of pushing. If teams cannot leave home, inspect overlap and travel time before weakening the Nexus.
4. **Before release.** Version new Greatwood outings separately. Keep existing patrol saves on their original map, waves and victory rules. Persist the phase, hold timer, reveal, supply claims, structures and wave cycle. Test reloads on both transitions and two desktop clients with different cameras. Update companions, objectives, Day 38 journal and lore together when adopted. Keep the origin of the three rings an open question.

The first playtest should settle one question above all others. When the Nexus rises, can the team point to the bend that buys them enough time to go west?
