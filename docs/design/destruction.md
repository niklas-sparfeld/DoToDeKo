# Destructible worlds

Implementation plan · [Voxel collision](voxel-collision.md) is the baseline.
Deliver **Endless → Sprengplatz** as a permanent, directly selectable technical
playground. A Rifleman can blow a slit in a wall, shoot through it, widen it
until they can walk through, then sever a tree trunk and watch the crown fall
away. A second player sees the same holes and can follow through them.

## Current handoff

Phases 01–04 are integrated. [04 · Excavation and integration](destruction-04-excavation.md)
enables the movement profile on the authored Sprengplatz steps and sparse
editable soil on the Sprengplatz range; the permission can be disabled in the
versioned world definition to keep the fixed-ground range. The ownership split
below records the original integration boundaries.

## Work split

The numbers identify owners. The first three parts have independent tests.

| Handoff | Independent proof | Required before integration |
| --- | --- | --- |
| [01 · Terrain movement](destruction-01-movement.md) | Traverse authored stairs with two profiles and choose the faster route | Nothing |
| [02 · Structural destruction](destruction-02-structures.md) | Apply synthetic impacts to a wall, building and tree and query surviving solids | Nothing |
| [03 · Sprengplatz and weapons](destruction-03-range.md) | Start Endless, fire both weapons at intact cover and reset | Nothing |
| [04 · Excavation and integration](destruction-04-excavation.md) | Dig a trench with different entry and exit costs | 01 plus the joined 02 and 03 range |

**First playable breach.** Keep the fixed-ground range usable even if ground
editing never ships. Enable movement on authored steps before ground edits.

## Scope and rollout

| World | Rifleman equipment | Environment |
| --- | --- | --- |
| All existing Journey and Endless worlds, legacy runs and saves | Unchanged, no launcher | No new voxel or ground damage. Preserve existing actor, objective and structure damage |
| Sprengplatz | Launcher, pistol, free Feldspaten and replenishing explosive grenade | Destructible rigid scenery, authored steps and opt-in sparse soil depth |
| Feldstellung (`trenchworks`) | Builder and Rifleman (shovel purchase), timed Endless TD waves | Opt-in sparse soil depth and movement profiles; no rigid structural edits |
| Future worlds explicitly opting in | Enable the launcher and destructive HE grenades only where authored | Reuse the proven rules. Ground damage requires its own opt-in |

Only Rifleman-fired rockets and Rifleman explosive grenades may edit the world; in opted-in shovel worlds a Rifleman may also dig and fill natural soil with the Feldspaten.
No vehicle work, including damage models. Exclude mortars, other classes,
bridges, undermining, spreading fire, tunneling, physical collapse, persistent
rubble and repairs. No campaign content, progression or balance work here.

Treat missing permission as infinite environmental durability. Implement it
as an early return before allocating edit state. Never serialize Infinity.
Resolve the capability from the server's versioned world definition, never
a depth threshold, client flag or the presence of a grenade. Default off on
unknown or missing definitions. Gate launcher availability at loadout, shop,
selection, restore and fire, including forged commands. Keep existing weapon
lists, bot choices and inventories unchanged outside eligible worlds.
Future adoption needs a named new world, explicit permissions, equipment
access and route checks. No existing world is scheduled for conversion.

## Interfaces to agree before parallel work

These are proposed data contracts, not existing exports. Use small pure
functions and fixture data. No preliminary framework or shared stub commit.

- **World policy (03).** Resolve independent permissions for launcher,
  structural edits, movement profiles and excavation from the versioned world.
  Absent means off. Pass explicit values into 01 and 02. Preserve current
  defaults and the public/game.js facade. Only 04 requires all four together.
Use this proposed impact shape in both independent test fixtures. The run
and layout generation scope the batch. Omit hit for an airborne detonation.

```js
{ tick, projectileId, shooterId, role: 'ranger', weapon: 'explosive', // or 'rocket'
  origin: { a, b, z }, direction: { a: 0, b: 0, z: 0 }, radiusVoxels, energy,
  hit: { ownerId, localCell, face } }
```

- **Impact (03 produces, 02 and 04 consume).** A server-only record carries
  tick, unique projectile ID within the run generation, shooter ID, source
  role, weapon ID, origin and incoming direction in world axes (a, b, z),
  integer radius in voxels and integer energy. Use tile units for position,
  quantize once at the grid boundary and allow zero direction for radial HE.
  A direct hit may include owner, local cell and face. Bursts can affect
  several owners. No client-supplied damage or edits. Both producers and
  consumers test a burst in air and a direct hit against this shape.
- **Surface (01 consumes, 02 composes solids, 04 edits ground).** Sample
  supported floors using the existing footprint and head clearance.
  Convert tile heights to integer voxels at 32 per tile for step comparisons.
  The pure crossing result is blocked or extra integer distance. Keep ground
  separate from rigid occupancy so excavation cannot detach foundations.
- **Edits (02, then 04).** Scope edits to the run and layout generation.
  Key dirty tiles with g.width. Replace changed parts, advance one geometry
  revision per changed batch and invalidate touched tiles, seam neighbors
  and affected route caches. Persist versioned data only. Rebuild derived
  caches on load. 03 owns reset and generation, 02 owns structural records,
  04 adds sparse depth. Never reconstruct state from animation events.

## Ownership and merge checks

| Shared area | Parallel owner | Follow-up |
| --- | --- | --- |
| voxel-world.js | 01 owns moveBody. 02 owns resolve, ray hits and surviving volumes | 04 integrates ground sampling. Rebase by function and rerun collision plus traversal |
| navigation.js, pathing.js and camp.js | 01 owns movement and route code. 03 reuses existing exports or adds range-specific code in its own module | 03 wires dirty geometry after 02. 04 validates directed exits |
| sim.js, rifle-skills.js, range lifecycle, save entry points, server and UI | 03 owns dispatch, reset, persistence calls and range views. 01 and 02 supply isolated helpers and tests | 03 attaches structural codecs and visuals. 04 attaches height and movement state |
| Tests and docs | Each owner adds a separate focused test file and updates only their handoff | Integration owner reruns combined tests and records remaining limitations |

On each join rebase on current main, preserve both sides, run the focused
tests from both plans and the full repository check. Keep time and size
measurements outside unit assertions.

At each gate compare intact, typical, sustained and worst legal loads on the
target VM and desktop. Include concurrent runs, cold loads, repeated cuts,
fragmented saves, full reconnect bytes, patch bytes/second, retained memory,
tick p95/p99/max, mesh build and frame time. Proposed initial gates are ≤1 ms
added p95 on ordinary ticks, full server work p99 below the 50 ms tick interval
without backlog, and 60 fps on the reference desktop during normal combat.
Set explicit arena caps from measured worst cases before shipping. If over
budget, first limit simultaneous ordnance, editable extent and component size,
then test coarser structural cells. Never silently discard accepted hits or
use wall-clock cutoffs in the simulation.
Run the repository checks at each stage. Run the balance quick suite
if any changes affect pacing or balance.
