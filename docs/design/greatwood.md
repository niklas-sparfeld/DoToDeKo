# The Greatwood · implementation handoff

> **Building slots update.** For future runs, [per-player building slots](building-slots.md) supersedes the unrestricted pool below. Keep the world total, split it evenly among players and show both limits at the top right. Implemented for new runs (`buildingShares: 1`); older saves keep their previous rules.

Proposal only. Working name. Build **one continuous forest battlefield, 155 × 63 tiles**, with one keep, one team budget, three approaches and three flags. The team has to decide how far forward it can afford to fight. Use familiar units and rules. Extend fog across the whole battlefield and use held flags to offset longer respawn delays.

Interpret “5 × 3” as fifteen 31 × 21 playable boards (9,765 cells), excluding decorative woods. Interpret “CFT” as the existing fight for control of flags at Halyards and Ferry Bell. No stolen flag to carry home, ticket counter, unlock puzzle, boss, new currency, tower, hero, vehicle or fast travel. All numbers below are starting values for playtesting.

## The fight we want

From the keep you see a meadow and three paths disappearing into trees. In planning, a hero takes the northern path and finds a flag across a clearing. The Builder can now place a bend at its wooded exit. A Rifleman moves up to the ring. During the first attack the bend holds the column in range while the hero cuts down bearers on the other side of the trees. The Rifleman can stay on the ring under cover.

Later, the southern attack starts while the north is still busy. A hero who scouted the diagonal trail can reach the southern field without going home. The Rifleman can surrender the distant ring and cover the nearer one. Builders who spent everything on the northern bend have little left for the common approach. A compact defense near home saves walking and gold but leaves bearers free to take all three flags. Forward defenses protect both the flags and the road but spread the team thin.

**Win** by surviving four waves with the keep standing. **Lose** on keep destruction or all three rings fully red, including on the last tick. Owning every flag never ends a wave. No exploration quota. Finding the bends, flanking trails and rings in time is the reason to scout.

## Lay out the ground first

North is up. Coordinates are zero-based tile centres. Each column below is about 31 tiles wide. These are design guides only. No internal borders, sector transitions, loading, separate wallets or camera snaps.

| Band | Western edge | Outer woods | Middle | Inner woods | Home |
| --- | --- | --- | --- | --- | --- |
| North | Entry (5,10) | Long open pasture | North flag (78,12) at treeline | Narrow winding exit | Sweep south into meadow |
| Centre | Entry (5,31) | Dense woods with two breaks | Broad central field | Home flag (111,31) | Keep (146,31) |
| South | Entry (5,52) | Tight dogleg | South flag (87,50) in open grass | Wide buildable field | Sweep north into meadow |

- Make three distinct west-to-east raider paths. Keep them separated by trees until they join near (127,31). Leave about 19 tiles of shared approach. Stagger the bends so the best firing positions differ. Keep each ring beside its path, within ordinary tower reach of traffic. Put trees on one flank for Rifleman cover, leave two entrances and keep the capture disc clear of construction.
- Carve walkable, unbuildable woodland trails across the dividers, including a diagonal from the north exit through the home ring to the south field and a western loop linking the outer approaches. Use existing forest flank traversal. Keep these out of the raider graph so a new tower cannot divert all three columns into one lane. Heroes and Riflemen must fit through turns with actual collision radii.
- Aim for open patches at least 18 × 12 with room for several maze shapes and wooded passages 3–6 tiles across with small buildable pockets. Mix both in every band. Break up sightlines with irregular stands of trees. Preserve clear ground markings, natural forest edges and fading scenery beyond. Avoid long empty walks along straight parallel roads.
- Start with a fixed playable skeleton. Then vary curves, treelines, cover and trail mouths using the existing seeded generator. Pin required clearances and endpoints. Validate after dressing and fall back deterministically to the tested skeleton on failure. Never regenerate a saved layout under a different generator version.

## Encounter contract

1. **Planning.** Start together at the keep with existing Camp roster, kits and plans. Allow movement, scouting and construction during untimed planning. Show only home ground, friendly positions, three neutral flag slots and the upcoming attack directions by band. No hidden location pins. Use the usual start action. Planning never changes capture progress.
2. **Pressure.** Start with north, then centre + south, then north + south staggered, then all three staggered. Use the same four-wave budget for the whole field, split among active entries. Use ordinary raiders, runners and durable enemies from the existing catalog. Send existing bearers down the corresponding approach toward its ring while the column goes to the keep. Give them a lead or delay based on measured travel so the fights overlap. Avoid spawning unseen units directly on a ring.
3. **Capture.** Follow public/light.js captureLight and public/camp-map.js radius and capture. Only living active first-person Riflemen count for teal, living bearers for red. Apply the sign of the difference once per play tick, clamp to the endpoints, retain progress on ties and absence. Heroes kill bearers and hold paths. Builders shape traffic. Neither contributes capture weight. Preserve ownership progress across waves. A red ring remains recoverable. A bearer leaves on full red. No barricade, ferry or ticket side effect.
4. **Resolution.** Resolve damage, capture and loss before victory. End each wave once scheduled spawns are exhausted and keep-bound threats are resolved. Withdraw remaining flag patrols then, so a tied ring cannot stall play. Preserve between-wave planning, repairs where available and retry checkpoints. Carry outstanding respawn timers into planning. Verify a final bearer has a real opportunity to reach its ring before cleanup.
5. **Economy.** Start trials at 380 shared gold and 20 team slots (Halyards reference in config/wave.json), with normal rewards, reservation, sale and upgrade rules. One pool across the field. Measure whether two useful forward positions and a modest fallback fit. Adjust the outing alone. Avoid scaling income, enemy count or construction capacity by fifteen. Use the Builder variants actually shipped. Keep free camera and existing order semantics. Camera movement and blueprint ghosts grant no sight.
6. **Small parties.** Use companions.mjs and balance/bot.mjs to fill gaps with existing seats. Include a Rifleman for an unattended ring, hero interception and Builder coverage of exposed routes. Prefer the last defensible ring over a distant lost one. Follow discovered paths, scout unexplored trail mouths, extend human mazes, respect queued spend and relinquish seats on takeover. With companions disabled, killing bearers before capture must remain viable. Never require three simultaneous friendly captures.

## Death and reinforcement

Keep the cost of death in the countdown predictable. A straight walk from the keep to the north ring already takes a Rifleman about 24 seconds before detours. Aim for 5–10 seconds of walking back to a defended fight when the team holds a nearby flag. Losing ground should lengthen that walk.

### Countdown per world

Track one shared elapsed combat clock and a separate death count per party seat in this world. Each death increases only that seat’s future delay. Each completed second of active play increases everyone's next delay, including time spent dead. Count from the first wave across all waves. Exclude planning, pauses, time in Camp, offline time and time after the encounter ends. This leaves scouting during planning free of time pressure.

Start playtesting with the usual 5 seconds, plus 1 second per previous death and 0.01 seconds per completed combat second. Use integer ticks at 20 Hz. At the start of each play tick use the number of already completed play ticks. Increment the clock once at the end of that tick.

```text
seconds = floor(worldPlayTicks / 20)
delayTicks = rules.wave.respawn + 20 * priorDeaths[seat] + ceil(seconds / 5)
```

The time term accrues every second and rounds up once to the next 50 ms tick. Never round each second's contribution separately. On the living-to-dead transition, lock in both total and remaining ticks, then increment the seat's death count once. Start decrementing next tick. Never extend a running countdown. No cap in the first trial. Tune both rates against actual outing length before release.

| Completed combat time | First death | Third death | Fifth death |
| --- | ---: | ---: | ---: |
| 0 s | 5 s | 7 s | 9 s |
| 100 s | 6 s | 8 s | 10 s |
| 300 s | 8 s | 10 s | 12 s |
| 600 s | 11 s | 13 s | 15 s |

- Initialize both counters on first entry to a fresh world. Resume them on revisit. Save counters, remaining and total ticks, death position and spawn preference in saves and wave checkpoints. Retry restores the checkpoint values, discarding the failed attempt. Reconnect, AI takeover and character changes preserve the seat's history and outstanding delay. Voluntary switches, retreats and destroyed construction robots do not count as deaths.
- In sim.js guard the death transition and adapt prepareNextWave, which normally clears timers and revives dead units. Keep the existing planning countdown for outstanding deaths while the world clock is frozen. Pausing freezes both. In actions.js prevent character selection from replacing a death timer, including the negative choose-character sentinel. In hud.js use the locked total for the progress bar and round remaining seconds up for display. Keep the roster consistent.
- Scope this first implementation to Greatwood. Leave existing worlds and Timberwatch's separate ticket battle timers unchanged. Store tuning with the outing's wave settings.

### Where to respawn

- The keep is always available. Fully friendly, uncontested flags offer forward respawns to heroes and Riflemen, including bots. Capture remains Rifleman-only. No travel between flags while alive.
- During the countdown offer eligible locations on the existing respawn HUD. Default to the shortest walkable distance back to the death site, breaking ties by stable site ID. Bots use the same default. Never wait for input. Accept only a site ID from the owning seat while down.
- Recheck ownership, enemy presence and collision at revival after capture resolves. Use units.js spawnOpen and revive behavior with tested spawn tiles behind cover on the keep side, outside the capture circle. Reserve distinct spaces for simultaneous revivals. If the selection becomes unsafe or blocked, automatically try the next eligible site, then the keep. Preserve Rifleman grounding and input reset. Never reveal terrain through the spawn picker.
- Test deaths at 19/20 and 119/120 completed ticks, repeated damage while down, two seats with different histories, planning, pause, wave change, save mid-countdown, retry, fresh world and takeover. Test losing a chosen ring on the revival tick, blocked spawns and simultaneous arrivals. Record countdown and walk-back time separately for early and late waves.

## Implementation order and gates

Work in small passing changes behind an explicit Greatwood version check. Keep the Camp action unavailable until the complete loop passes. Paths below are under public/ unless stated otherwise. Follow [development](../development.md) and [contributing](../contributing.md). Avoid a general branch engine or a rewrite of every existing map.

### 1. Isolate a playable test fixture and fix coordinates

- In state.js create a seeded Greatwood fixture with forest terrain, width 155, height 63, branch ID and version 1. Keep depth, frontier and routeVersion of the parent Journey untouched. Use a separate active battlefield state with a serializable suspended Camp snapshot, excluding recursive snapshots and connections. Keep public/game.js exports stable.
- In world.js use game-aware bounds and conversions for this board. IDs are row × g.width + column. Reject out-of-range coordinates before flattening. Existing y() wraps row 31 to −10 and fieldCell rejects row 31. Preserve that encoding for old boards. Do not change global W, H, WOODS or multiply Journey depths. Treat this whole board as one map for terrain, occupancy, construction and economy.
- Audit callers of y, fieldCell, localTile, sectorOf, mapAt, H, FIELD_H and width / W, including state validation, command payloads, collision, picking, camera, bot and snapshot code. Test every cell round trip, particularly rows 20/21, 30/31, 40/41 and 62, and movement, shots and orders across each seam. Old negative woodland rows must still round trip.

### 2. Make all three approaches playable

- Add a dedicated Greatwood map generator beside world.js. Feed terrain to navigation.js, voxel-world.js and pathing.js. Use one reverse route from the keep with g.next for raiders. Spawn at the designated entry per group in sim.js. Use explicit reachable ring approaches for bearers, borrowing travel from light.js. Do not reuse depth-specific hardcoded coordinates.
- On placement and queued execution validate **all** entries, living raiders and their moving destinations against the keep, plus bearer access to each ring and friendly access from home. Reject a last-gap block, including diagonal corner cuts. Use existing rollback, closest reachable movement and build queue behavior. Test a legal diversion and an illegal seal on each arm and after the merge.
- Prove this with a fixed seed and one wave before adding variation. Then sweep at least 100 seeds for connectivity, clear rings, usable trails and bounds.

### 3. Make discovery and current sight separate

- explore.js currently treats the main board as explored and packs only W × FIELD_H cells per depth. Add a branch-only persistent explored mask (9,765 bits, 2,442 hex digits with zero padding) and a derived current-sight mask. Union living friendly bodies, including bots, with local keep and completed tower vision. Use existing exploration sight and vision buffs for bodies, base sight for structures. Apply existing tree, structure and corner occlusion, ignoring the source itself. Never grant sight from an inactive seat or free camera.
- Unknown ground hides terrain, routes, flags and actors. Explored ground outside sight shows dim terrain and discovered ring locations. Only current sight shows hostiles, drops and live ring occupants. Keep team flag ownership and loss warnings available globally without disclosing unseen coordinates. Permit construction on explored legal ground. Allow movement toward fog using normal nearest-reachable orders, hide path previews beyond sight and reject targeting hidden enemies. Preserve untargeted Rifleman fire and normal physical collision.
- Use one visibility query across art.js, land.js, scene.js, mapart.js, minimap.js, map-markers.js, objectives.js, selection, effects, notices, pings and bots. Check overhead and first person. Enforce action rules in simulation. This is cooperative gameplay fog. Existing shared snapshots may still contain hidden data. No promise of anti-cheat secrecy.
- Batch reveals per tick. Save exploration, regenerate current sight on restore before first draw. Test two players splitting up, leaving sight, dying, rejoining and retrying. Trees behind a visible trunk must stay hidden until approached from another angle.

### 4. Wire combat, saves and Camp

- Add branch-local wave definitions, flags, timers and victory handling. Reuse the capture arithmetic with focused tests. Do not set g.camp or masquerade as Last Light. g.gates disables captureLight and lightReady, act1.js excludes open gates, and state.js rejects a versioned frontier beyond 10. Explicitly dispatch the outing before those assumptions. Check expedition.js availability, actions.js, sim.js, objectives.js, defeat, companions and server.mjs save validation together.
- Offer a forest patrol from the Day 37 Camp after the gates open. Leave West (Glasswright’s Row) and East (Reed Beds) and their scout/visit flags untouched. Add a separate Camp choice alongside them. Update docs/lore.md, its open questions and config/journal.json together at release. Keep existing journal indexing and ending intact. Use a branch entry with a practical hint. No new story revelation.
- Save the active outing, seed, generator version, wave schedule, units, towers, orders, gold, inventory, mask, rings and checkpoint. Restore after restart straight into the same run with current seat ownership. A checkpoint holds the battlefield only. Retry restores the start of that wave, including discovery at that point. On voluntary return, park the exact outing for resume. On success retain the secured field for revisits. Restore Camp unchanged, track completion separately and grant no repeatable export of local loot or gold. Keep the party's outing loadouts local after initial copy. Validate old saves without branch fields.

### 5. Verify scale before exposing the patrol

- Keep deterministic 20 Hz simulation. Cache static terrain and route geometry, invalidate paths on topology changes, cull off-camera scenery and reuse the minimap terrain layer. Measure before optimizing. Profile final-wave play with bots and two tabs for 60 seconds. Record tick p95/max, route rebuild time, snapshot bytes, save time and frame times against a normal forest. Target p95 under 50 ms per tick, report spikes and avoid sending derived geometry or sight caches.
- Add greatwood.test.mjs covering the gates above, all-neutral, contested, all-teal, all-red, simultaneous loss and clear, disconnect, save/restore and both gate visits. Run relevant worldgen, exploration, traversal, navigation, voxel, collision, Last Light, companions, checkpoint and server tests. Run catalog validation, full tests and both balance commands per [simulation guide](../balance-simulation.md). On host prefix each command with mise x node@24.20.0 --.

```sh
node catalog.mjs
node --test
node balance/cli.mjs
node balance/cli.mjs --suite quick
```

- Add explicit branch simulations because the standard quick suite does not reach this outing. Compare a home maze, split forward defense and mixed defense on identical seeds with solo + companions and a full party. Record first contact, time between rings on foot, bearer arrival versus hero response, idle time, leaks, ring losses and spending. If waiting dominates, overlap departures or move the approaches closer to the action within the same footprint. If the home maze always wins unattended, adjust bearer timing. If a single missed rotation always loses, spread the attacks. Keep existing worlds and baselines unchanged.
- Follow the two-tab browser checks on desktop and narrow layouts. Walk a hero across the full height while a Rifleman captures and a Builder changes the route. Verify shared discovery, camera/minimap agreement at every corner, flag alerts, no hidden markers, takeover, restart, retry, return and revisit. Publish only after the full suite passes. Report seeds, measured results and any remaining balance uncertainty.
