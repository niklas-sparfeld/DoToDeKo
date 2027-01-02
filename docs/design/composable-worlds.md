# Composable world simulation

Next steps are in the [core RTS plan](core-rts.md).

This continues [shared RTS](shared-rts.md). Its Maul and group contracts still apply.
Movement outcomes, coordinates, static placement masks and shared discovery
queries are implemented. [World-controlled visibility](#world-controlled-visibility)
works through the desktop client. Splitters now work across fields.
Heroes and standard towers share targeting checks and damage accounting.
The caravan demonstrates region entry and destructible release schedules.

## Authoring goal

A destination chooses the initial terrain, entities, relationships, orders and
rules. Its game type emerges during play. A map author should be able to move a
splitter to another battlefield with its behavior intact, or change deliveries
into breaches on the same road by changing the objective alone.

Keep destination identity for catalog lookup, creation, validation, translation,
presentation and campaign results. Resolve behavior in ordinary modules outside
saved state. A theme can choose trees and art. Shared mechanics should read the
actual terrain, visibility, actor capabilities and orders. A bag of booleans
that mirrors today's destination list would keep the same coupling.

| Author needs | Mechanism | Example |
| --- | --- | --- |
| Decide whether an action is legal | Synchronous query before mutation | Proposed tower preserves required routes |
| Know what holds now | State or spatial query | Hostiles currently in a clearing |
| Know what happened and why | Ordered facts from the responsible pass | A specific unit completed a specific leg |
| Remember work across ticks | Plain saved state | Departure tick after unloading |
| Decide what happens next | Entity, region or scenario behavior | Split, open a gate, count deliveries |

An end-of-tick diff loses intermediate changes, cause and ordering. Two hits
and a heal can leave health unchanged. Use diffs for observation if useful.
Avoid a global bus, recursive dispatch, stored function references, a generic
scripting language and a wholesale entity storage rewrite. Add a shared
operation only with two concrete consumers.

## First increment — completed orders

[March](../../public/march.js) advances each eligible actor once. It returns
completed legs in roster order. Each record captures the actor reference, the
goal just reached and whether the queue ended. The actor is live. Reading its
current order can already give the *next* goal. Consume the records immediately,
never retain them across phases or serialize them.

[Groups](../../public/command-groups.js) keep the completed member's cursor
one past the last order while slower members catch up. Common prefix compaction
eventually leaves an empty queue. A new order can resume an idle member. A
queued or newly issued leg first moves on the next movement pass.

The [field](../../public/defense-field.js) resolves movement before firing.
The scenario returns the actors to remove. A surviving actor can wait, take
damage or receive an order. After firing, the field detaches casualties,
spawns children, scores the batch, compacts groups and ages effects. These are local phase batches.
Introduce additional facts only when behavior needs them.

- [Maul](../../public/maul.js) charges final arrivals to their assigned keeps
  and removes them before targeting. Evaluate the result after both sides act.
- [Crossing](../../crossing.test.mjs) records and consumes both columns.
- [Caravan](../../caravan.test.mjs) uses the same field. A cart waits under
  fire at market and gets another order immediately at the depot. Loss wins
  over delivery victory in the same tick. The test restores during unloading
  from JSON and rebuilds routes. It exercises no campaign save reader.
- Single-goal defense still uses `g.next`. [Simulation](../../public/sim.js)
  interprets completions as breaches and owns the keep marker used by shields.
  Its combat and reward paths remain distinct.

The guarded variant adds a gate and a nest to the same delivery loop.
Neutral diplomacy and bandits remain design probes. Keep the example
headless and outside the catalogue.

## Implemented increments

Land each independently with focused player flows and deterministic replay.
Keep one authoritative model and delete displaced branches and tests.

1. **Separate terrain policy from coordinates.** [World](../../public/world.js)
   now reads rectangular bounds from board dimensions. Sector boards keep
   their existing wrapped exploration strips and Maul offsets. The
   [camera test](../../camera.test.mjs) round-trips the corners of equal-width
   rectangles with different heights through rotated picking and the minimap.
   Static construction now reads the generated local mask across layouts.
   [Forest lifecycle](../../forest-lifecycle.test.mjs) compares the construction
   grid with placement permissions after compaction and changes discovery on
   the same terrain. [Exploration](../../public/explore.js) resolves the saved
   mask owner. Selection, combat, rendering and construction use permanent
   discovery. A mirrored sight mask never hides discovered ground. Sector
   trails and Greatwood share [line tracing](../../public/discovery.js).
   Greatwood still owns reveal sources and scripted reveals. Live access
   checks, map selection and terrain rendering retain scenario branches.
2. **Give scenarios control over visibility.** The
   [observer view below](#world-controlled-visibility) now reaches desktop
   clients. Existing encounters keep permanent discovery.
3. **Make death behavior portable.** [Casualties](../../public/casualties.js)
   detaches one ordered batch. The victims retain their position, killing
   blow and order identity until the caller finishes accounting. Catalog
   `split` spawns children before victory checks. Arrivals consumed earlier
   never enter this batch. The [road defenses](../../public/watch-waves.js)
   count transient children separately from the army roster. [Maul](../../public/maul.js)
   supplies launch scaling, IDs and remaining orders. [Its test](../../maul.test.mjs)
   temporarily puts a splitter in the shop, checks a simultaneous breach
   and death, then restores mid-march. The shipped order list stays unchanged.
   [Rewards](../../public/rewards.js) retains kill credit, caps and XP.
4. **Shared weapon operations implemented.** [Combat](../../public/combat.js)
   supplies one sight check per candidate for hero hold, attack move and
   standard towers. The caller supplies side, reach and target restrictions.
   Seat ownership only affects credit. Heroes rank candidates and trace again
   on release. Towers prefer focus then roster order and fire immediately.
   Both count actual HP lost after mitigation and finishing rules.
   [The firing test](../../attack-ray.test.mjs) exercises both with an ally
   and cover. Lane combat now shares sight. Rifle movement and destruction
   are core operations in [rifle-field](../../public/rifle-field.js).
5. **Objectives and schedules implemented.** [Maul](../../public/maul.js)
   launches and the [caravan](../../caravan.test.mjs) nest use the same
   finite release schedule. Release due units before marching, check region
   entry after movement even without a completed order, then fire. Opening
   a gate changes the next march. A nest killed this tick loses future
   releases while already released units keep their orders. The nest owns
   the schedule, so removing the nest cancels it without a second registry.
   Replay covers both sides of the crossing and Maul restores mid-launch.

## Criteria for further work

A new combination of existing operations should require only setup,
behaviors and normal registration. Avoid copying a tick or adding a central
destination branch or game-type switch.

Keep the deterministic 20 Hz simulation and the existing campaign boundary.
Check save and replay during a pending action and after resolution. For playable
changes validate every nested board and checkpoint. Coordinate incompatible
state changes before deployment. Follow [development](../development.md) for
focused and publication checks.

## World-controlled visibility

**Implemented for the shared RTS board.** A scenario decides what each observer can see and when that
changes. Keep the simulation running while an observer's view is frozen.
Players are trusted friends. Clients may receive full world state. Anti-cheat
and new server-side secrecy or packet filtering are outside this work.
Preserve existing command authority and private projections.

[observation.js](../../public/observation.js) supplies the scenario API.
Keep one `createObserver()` record per independent player or team in scenario
state. Pass a side to keep its own units live through all transitions.
Call `setVisibility(g, observer, preset, { tiles, layers })` at the transition.
Omitting tiles or layers selects the whole field or all layers respectively.
Use `discovery` to resume ordinary exploration. Read `observe(g, observer)`
again after changes. Treat the results as read-only. Only the live lists
supply candidates for interaction.

Store `g.observation = { views, seats }` on the board. Each seat number maps
to an index in `views`. Share an index for team vision. Unassigned seats
retain the ordinary view. Set `side` on friendly units and party members
when using the live-side exception. Structures in the combat roster follow
the structure layer. Keep IDs stable for the whole encounter, including
after an actor leaves play.

[The desktop projection](../../public/observer-client.js) runs after network
patch merging and before motion, sound, HUD and input. Only the original
snapshot receives subsequent patches. On a view change, clear interpolation
and sound history so an old location or a disappearance produces no false
movement or hit. Frozen actors carry a read-only marker in the projection.
[Save validation](../../public/save-validation.js) checks retained sightings
separately from live actors, since the originals may have been destroyed.

The [two-team fixture](../../tests/observation.mjs) opts in on a campaign
layout. No shipped encounter opts in. [Observation tests](../../observation.test.mjs)
exercise combat, layer changes, inspection and orders. [Stream tests](../../server-streams.test.mjs)
cover two seats, patches and reconnect. Desktop checks also exercised a
temporary scenario on Three Watches and Mosswood Pass.

The renderer assumes seeded terrain stays fixed. Rectangular patrol boards
reuse their terrain chunks. When part of a sector's central strip is hidden,
the client uses the strategic painter at all zoom levels until the whole strip
is visible. Its 3D mesh otherwise exposes the entire strip. Destructible
first-person terrain and encounter-specific overlays need their own checks
before opting in.

### What the observer sees

| State | Landscape | Structures | Units |
| --- | --- | --- | --- |
| Hidden | Hidden | Hidden | Hidden |
| Terrain only | Live | Hidden | Hidden |
| Scouted | Live | Live | Hidden |
| Frozen | Last observed | Last observed | Last observed |
| Fully visible | Live | Live | Live |

Treat the rows as presets for the three layers. A world can keep friendly
units live while freezing the opposing formation. Permanent discovery
continues to supply the default view in existing encounters. Changing a
temporary view must leave the discovery history intact.

### Transitions

1. Let world code set a preset for a player or team, across the board or in
   a region. Allow changes in either direction from a phase transition,
   timer or gameplay event. Resolve overlapping changes in deterministic
   scenario order, with the last change winning for each affected layer.
2. On freeze, retain the last visible values, including position, appearance,
   upgrades and health. Keep unseen entities unknown. Repeating freeze
   preserves the same observation. Never read a live actor through a retained
   reference. Movement, purchases, damage and destruction stay invisible
   until the world allows an update.
3. On reveal, replace stale observations with the current view together.
   Remove missing actors and show newcomers once. On conceal, hide the
   affected layers immediately. Frozen observations can be inspected but
   cannot themselves receive commands or act as live targets.
4. Use the same observer view for the scene, overview, minimap, picking,
   selection, tooltips, health bars and effects. Keep simulation targeting,
   movement and construction rules independent of a viewer's display.
   Preserve explicit gameplay requirements such as exploring a build site.

### First proof — round-based planning

Use a headless two-team scenario. Start with terrain and structures visible.
When planning closes, reveal both formations together and show live combat.
After combat resolves, freeze each opponent's final formation before the
next planning orders run. Keep each team's own edits live. Repeat for a
second round without adding a destination check to the tick or renderer.

- On the same layout, exercise all five presets and change one region for
  one observer. Verify the other observer and unaffected tiles stay unchanged.
- During planning, move, upgrade, remove and add opposing units. Check the
  old formation throughout planning and the exact new one at reveal. Include
  an entity crossing the region boundary and check for duplicate markers.
- Restore mid-planning and reconnect a viewer. Reproduce the same frozen
  view even when the live formation has changed. Retain the observation and
  transition timing as plain data wherever needed for deterministic replay.
- Check two desktop clients through planning, combat and the next freeze.
  Rerun exploration and forest lifecycle flows to verify permanent discovery.
