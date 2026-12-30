# Feldspaten · Rifleman implementation plan

Proposed follow-up to [destructible worlds](destruction.md) and
[excavation](destruction-04-excavation.md). The goal is to extend a teammate's
maze on foot, fire across the trench, then make room for a tower. A successful
playtest needs a real wave, a Rifleman and a Builder on the same ground.

## Playable scope

1. Prove the tool in Sprengplatz. Issue it in slot 3 for free there, since
   the range has no purchase economy. Keep reset, rockets and grenades usable.
2. Prove the complete loop in a separate, versioned, opt-in Endless TD variant.
   Reuse a small existing buildable layout with soil, one entry and one keep,
   normal construction, gold and waves. Allow Rifleman and Builder together.
   Use a timed start and advancing waves. No new campaign land or changes to
   existing runs. This variant is a proposed test venue. If a destructible TD
   world already exists at implementation time, use that instead.
3. Ship only after both proofs. Do not silently enable terrain edits on every
   map that offers a Rifleman. Preserve ordinary knife behavior elsewhere.

This extends the original explosives-only scope to hand tools and soil repair.
It grants no new ability to damage or repair rigid objects. All tuning below
is a first playtest hypothesis.

## 1. Prove trench movement before building the weapon

Start with real edited floor samples in `terrain-movement.test.mjs` and
`destruction-excavation.test.mjs`. Reuse `movement.js` crossing limits and
debt, navigation's directed edges, body sweeps, `voxel-world.js` floor and
headroom queries and `pathing.js` routing. Use the raider profile for the
route and actual raider movement, and the Rifleman profile for walking.

- Compare flat ground, a shallow cut, a full trench and a filled tile. Shallow
  crossings should cost extra on descent and ascent. A flat trench bottom
  incurs no repeated slow. A full cut must divert ground raiders in both
  directions and leave a clear line of fire across the top.
- The original range cap was within the Rifleman's normal step.
  The first tests used stricter raider limits. Measure standing and crouched
  exposure with actual rays. Keep the Rifleman able to enter, move along and
  leave the cut. If cover is too shallow, test a deeper versioned floor with
  jump or climb exits before changing the cap. Check mesh bottoms, save
  bounds and exit validation together. Never fake cover with a defense buff.
- Test diagonal corners, two connected trenches, a shallow ramp into a deep
  cut and a blast crater adjoining it. Step limits alone may permit a gradual
  descent. If demonstrated, reject deep ground for raider footing in the
  shared traversal predicate used by both planning and walking. Derive depth
  from the usable surface under the body. A single deep pit in noisy relief
  must not close a whole tile. Avoid a separate trench occupancy map.
- Record the first swing that actually blocks movement. Tune the cut sequence
  so the last swing closes the tile. Earlier swings must leave a crossing.
  Check whether partial cuts chained across a lane outperform a full trench.

## 2. Add reversible soil edits

In `world-policy.js`, authorize the shovel only in named versioned definitions
with excavation and movement enabled. Keep explosive and structural permissions
independent. Reject unknown versions, forged input and stale generations.
The current range codecs, dimensions, protected cells and runtime attachments
are range-specific. At the second world, extract only the shared soil operations,
supply each layout's bounds and protections, and key cells by row × `g.width`
+ column. Preserve existing range payloads and reset behavior.

Extend the proposal and commit flow in `range-ground.js`, `range-terrain.js`
and `range-impact.js`. A digging swing lowers a voxel brush centred on the first visible soil hit.
Use the existing sparse depth and relief data. Do not synthesize an explosion.

- Lower soil progressively toward a continuous floor with irregular edges.
  Merge adjacent cuts without leaving walkable ridges. Preserve deeper blast
  samples. Right-click raises missing soil toward the original surface,
  including blast damage. Never create hills, duplicate soil or restore
  destroyed scenery. Drop fully restored entries. No dirt inventory.
- Allow natural soil even where construction is forbidden. Preserve the
  underlying build mask. Exclude rock, water, map edges, protected routes
  and objectives, spawns, foundations and active construction footprints.
  Validate return paths on both dig and fill. Riflemen fall when a cut
  removes support. Refuse a fill over an occupied tile.
- Resolve simultaneous edits deterministically at 20 Hz. Process existing
  impacts in their established order, then completed swings in stable player
  order against the updated ground. Recheck reach and legality at commitment.
  Prevent duplicate input or multiple players from skipping stages on one
  tile. Allow parallel work on different tiles.
- Validate tentative ground before publishing. Retain the range exit check.
  In TD, use the same real route checks as `command-construction.js` for
  every entry, live raider and committed destination. Protect in-flight
  crossings too. A tower breach fallback cannot legalize a sealed path.
  Apply this rule to blast cuts as well. If a soil proposal fails, preserve
  unrelated combat results and the last valid terrain and routes.
- Publish accepted geometry, refresh `g.next` and invalidate affected floor,
  path, collision and mesh caches including neighboring seams. Keep prediction,
  save/restore, late join and reset consistent. A rejected edit must leave no
  partial depth change or stale preview. Test simultaneous last-gap closures.

## 3. Equip and operate the shovel

In `rifle.js` and `rifle-skills.js`, replace hard-coded knife assumptions
with the equipped melee item wherever slot 3 is selected, cycled, restored,
purchased or used. Keep the starter knife until purchase. Charge 10 gold
once through normal spending rules, reject duplicate buys and retain the
shovel across respawns within the encounter. Follow existing fresh-kit rules
on role or encounter change. Old saves default to knife outside the range.

- Left-click swings at a reachable enemy for slightly less damage than the
  knife, otherwise digs the first visible soil hit. Right-click fills.
  Resolve one action per swing on the server from the actor's current aim,
  reach and occlusion. Never accept a client-supplied depth or remote tile.
- Hold to repeat every 10 ticks. Aim for two swings to shallow, six total to
  deep and three to refill a full cut. Restore smaller holes proportionally.
  Keep completed work when interrupted. Let players backpedal along a line,
  with a clear handoff to the next aimed patch. Allow the cut to extend
  across seams while clipping its footprint against protected tiles. No shooting while working.
- In `camp-client.js` and the shared input path, preserve Ctrl-click, scope,
  ping, buy menu and pointer lock. Stop on release, focus loss, switching,
  death, disconnect or reset. Expire stale held input on the server.
- Show a spade in hand and slot 3, flying dirt, impact sounds and a short
  progress cue. Signal blocked work before spending a swing where predictable.
  Use German hints such as “Graben”, “Auffüllen” and “Weg versperrt”.
  Keep loose dirt cosmetic. Check both clay and voxel views.

## 4. Build over damaged ground

Use the same footprint and floor samples for the ghost, queued order and
actual placement in `construction.js` and `command-construction.js`.
Apply ordinary terrain, cost, capacity and route rules first. Never turn
unbuildable soil into a building site by filling it.

| Footprint | Builder action |
| --- | --- |
| Intact | Normal construction |
| Minor blast damage or shallow cut | Level automatically at normal duration |
| Deep cut or crater | Offer automatic fill with five seconds extra, or let a Rifleman fill first |

Show the extra time in the preview. Recompute at actual start. Validate the
restored floor and tower together. Reserve the site under normal construction
rules. For shallow damage, level at reservation. For deep damage, keep the cut
until the five seconds elapse, then revalidate and level under the reserved
site. Keep that footprint blocked throughout. A preview, queued order or failed
purchase changes nothing. Early cancellation leaves the deep cut untouched.
After leveling, cancellation, sale or destruction leaves the ground level.
Preserve personal and team slot counts.

## 5. Playtest and release gates

- **Feel.** Dig a five-tile line in about 15 seconds of uninterrupted work,
  switch to the rifle, shoot across it, then fill one tile in 1.5 seconds.
  Try from both sides, inside the trench and beside damaged foundations.
- **Balance.** Replay fixed seeds with no shovel, one digger and multiple
  diggers. Compare time spent away from combat, route length, leaks, kills,
  gold and towers by wave. Include a long preparation attempt, repeated
  opening and closing of a shortcut to reverse waves, and cheap blast mazes.
  Start with no per-tile fee, upkeep, decay or slot cost. If waiting permits
  unlimited free walls, bound productive preparation first. If repeated
  rerouting dominates, test a short local rework delay. Retest before adding
  any recurring cost.
- **Regression.** Extend excavation, destruction-range, navigation, traversal,
  rifle, rifle-buy, rifle-skills, construction, roster and persistence coverage.
  Include invalid commands, old saves, crater round trips, restart mid-build
  and disabled worlds. Check two desktop clients digging, filling, building
  and reconnecting against the same geometry using the
  [development checks](../development.md#browser-checks). Verify both gold
  counters and shooting through the changed landscape.
- **Publication.** Follow [AGENTS.md](../../AGENTS.md) for focused checks,
  balance runs and the final publication check. Update the destruction scope
  and development index when the new world and owners are established.


## Implemented contracts

- `public/world-policy.js` keeps the four independent permission keys and adds
  the versioned Endless TD world `trenchworks` (Feldstellung). The shovel is
  authorized only when both `excavation` and `movementProfiles` are true for a
  named versioned definition; unknown versions and old worlds keep knife
  behavior. `shovelAllowed` is the shared gate.
- `public/soil-ground.js` owns the shared sparse depth/relief codec and runtime
  lookup helpers keyed by row × width + column. `range-ground.js` preserves the
  Sprengplatz payload shape, dimensions, protections and reset behavior;
  `trench-ground.js` supplies the Feldstellung bounds, protections and
  generation state. `trenchworks-map.js` holds the deterministic flat TD layout.
- `public/movement.js` adds the stricter raider profile and a shared `maxTrench`
  footing predicate sampled from the usable floor under the body, used by both
  `directedEdge` planning and sim raider movement. The TD lifecycle lives in
  `fresh.js`, `state.js`, `sim.js` and the shared impact/route modules.
- `public/range-terrain.js` shares impact cuts and shovel proposals for both
  worlds, validates tentative ground atomically (range exit graph or TD
  real raider/walker routes with in-flight crossings), commits under one
  geometry revision and refreshes `g.next`. Blasts launch exposed Riflemen
  without reserving the soil under them. `public/shovel.js` resolves swings
  server-side from the actor's current aim, reach and occlusion, deduplicates
  per tile/tick and resolves player order after impacts.
- `public/rifle.js` and `public/rifle-skills.js` treat slot 3 as the equipped
  melee item. Feldspaten costs 10 gold, is free on Sprengplatz, persists across
  respawns/inventory saves and resets with fresh kits. `camp-client.js` and
  `camp-scene.js` handle left dig/melee, right fill, hold keepalive/expiry,
  slot 3 icons, first-person spade and cosmetic dirt.
- `public/construction.js` and `public/command-construction.js` share soil
  leveling probes for ghosts, queued orders and placement. Shallow damage levels
  at reservation; deep cuts reserve the site with five extra seconds, level
  under the reserved tower after revalidation, and remain cut if canceled,
  sold or destroyed early.
- `public/scene.js` meshes the same heightfield in Feldstellung and
  Sprengplatz. Both styles use darker earth at maximum depth, where a
  standing Rifleman fits below the surrounding surface.
- Focused coverage lives in `shovel.test.mjs`, `destruction-excavation.test.mjs`,
  `destruction-range.test.mjs`, `terrain-movement.test.mjs`, `rifle*.test.mjs`,
  `construction.test.mjs`, `roster.test.mjs` and `server-persistence.test.mjs`.
