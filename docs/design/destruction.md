# Destructible worlds

Implementation plan · [Voxel collision](voxel-collision.md) is the baseline.
Deliver **Endless → Sprengplatz** as a permanent, directly selectable technical
playground. A Rifleman can blow a slit in a wall, shoot through it, widen it
until they can walk through, then sever a tree trunk and watch the crown fall
away. A second player sees the same holes and can follow through them.

## Scope and rollout

| World | Rifleman equipment | Environment |
| --- | --- | --- |
| All existing Journey and Endless worlds, legacy runs and saves | Unchanged, no launcher | No new voxel or ground damage. Preserve existing actor, objective and structure damage |
| Sprengplatz | Launcher, pistol and replenishing explosive grenade | Destructible rigid scenery. Test elevation changes separately |
| Future worlds explicitly opting in | Enable the launcher and destructive HE grenades only where authored | Reuse the proven rules. Ground damage requires its own opt-in |

Only Rifleman-fired rockets and Rifleman explosive grenades may edit the world.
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

## The playground

- Append a dedicated non-numbered entry to the Endless list in public/modes.js
  and server.mjs (worldListForApi). Accept the exact ID `sprengplatz` only
  with Endless in resolveMode. Handle its label and selection in public/lobby.js
  and German locales. Keep Journey's world catalog, numeric lookup, progression
  indices, existing default selection and unlocks intact.
- In public/state.js route that ID to a small fixed, separately versioned map.
  Reuse first-person Rifleman controls, movement, camera and projectile stepping
  from camp and rifle-skills. Bypass flag logic, rounds, waves, bots, builders,
  purchases, rewards, difficulty scaling and win conditions. Spawn directly
  as Rifleman, alone or with other players. Allow unlimited practice via normal
  reload and automatic grenade refill after cooldown. No supply economy.
- Provide a protected spawn strip facing a timber wall and identical control
  wall, a stone building with two supports and a walkable interior, trees
  including a boundary-crossing crown, and open ground for repeated blasts.
  Keep a clear return lane. Mark immutable boundaries and protected ground.
  Include a target behind the wall to verify line of fire.
- Keep the map open indefinitely. Reuse run restart for a shared reset to the
  same pristine layout, clearing edits, in-flight ordnance and effects and
  respawning all players. Retain normal run permissions. Rejoining alone never
  resets the map. No writes to Journey checkpoints, inventory or treasury.

## Rifleman impacts

Use public/rifle.js for a world-gated primary launcher, existing slot switching,
reload and ammunition. Keep the pistol for testing holes. Add a visible rocket,
impact effect, weapon icon and German name in the Rifleman views. Use the
existing input sequence and validate shooter, weapon, cooldown and ammo at
launch. Store authoritative source role, weapon and owner on each projectile.
Do not infer provenance from the currently equipped weapon at detonation.

| Source | Resolution |
| --- | --- |
| Explosive grenade | In public/rifle-skills.js queue one bounded radial edit at explodeGrenade after the flash return and before the camp/other split. Preserve fuse, trajectory, actor splash and team rules |
| Rocket launcher | Fire one straight projectile, sweep muzzle to first obstruction and each 20 Hz segment via voxel-world. Detonate once on contact with a concentrated, deeper burst along travel. Expire harmlessly out of bounds or at range |
| Pistol, rifle, knife, flash and every other source | Query surviving geometry as usual. Never queue structural or terrain edits |

Extend the ray query behind attack-ray to return first cell, face, stable
owner and local coordinates for scenery while preserving fraction and tie
behavior. Use the near side of the impact for blast exposure. A wall must
shield its far side. Repeated hits can deepen a breach. No separate penetration
or ricochet system. Only authoritative impacts enqueue edits, never visual
events, duplicate inputs or replayed network effects.

## Evidence and limits

The simulation already queries 32 cells per tile axis. In public/voxel-grid.js
a full 32³ layer costs 4 KiB of occupancy. One extra durability byte per cell
would cost 32 KiB per layer, or 32 MiB for just one storey over 1,024 tiles
before owners, materials or replication. Keep intact models shared. A tile is
a storage boundary, never a support boundary.

Local Node 24.20.0 probe at 1f4b21b, indicative only. Run
`mise x node@24.20.0 -- node --expose-gc collision-bench.mjs` on the host.
Timberwatch p95 was 0.44 ms, the 24-tower defense 0.38 ms and the wooded
Journey retained delta 14.92 MiB. A cold Journey tile reached 44 ms. Prewarm
the arena before play. These are isolated workloads, not available tick budgets.

A scratch support probe on towerVolume for types 0–3 at level 2 counted
16,784 / 4,848 / 25,406 / 4,928 occupied cells. All were reachable from the
bottom face. Expanding once to bytes, copying to scratch and flooding six
neighbors with a reused integer queue took respectively 0.16 / 0.06 / 0.30 /
0.06 ms p95 over 500 warm runs after 100 warmups. This supports trying exact
connectivity per touched object. It excludes edits, detached pieces, navigation,
networking and graphics. Do not extrapolate to a whole forest or the VM.

## One rule for rigid matter

1. **Bake an intact blueprint.** Extend the pure box emitters in voxel-models,
   cover-models and land-models. Give each occupied local cell a material,
   durability, structural weight and support role. Start with timber and stone.
   Resolve overlapping boxes once by declared priority then stable emission
   order. Color is shading, never armor. Keep cosmetic trim attached to a parent.
   Validate intact roots, unsupported islands and interior colors at bake time.
   Intentionally floating ornaments remain cosmetic. Split combined clearing
   batches into addressable objects. A tree has one owner across all nine
   possible tiles. Index world tiles with g.width and keep local coordinates
   stable across frontier shifts.
2. **Resolve a tick.** Collect impacts against the tick's starting solids.
   Enumerate clipped integer bounds, use squared distance and integer falloff.
   For a burst, test shielding along the path from the near side of impact,
   charging intervening material against energy. Bound radius and sample work.
   Apply armor per hit, then material vulnerability with fixed-point rounding.
   Sum residual damage by owner and cell, clamp to remaining durability. A
   cell at zero disappears. Ordinary bullets can use the hole next tick.
   Resolve actor splash against the same starting cover once. Never also
   apply generic combat.impact HP loss to the structure.
3. **Drop disconnected matter.** After all cuts, flood face neighbors from
   surviving foundation contacts across the entire owner. Fixed building feet and
   trunk roots define anchors independently of ground damage. Only
   structural cells carry load. Leaves and trim follow attached wood or stone
   and cannot hold it up. No diagonal glue or incidental support from adjacent
   owners. Remove unreachable cells immediately, even across seams. One thin
   connected strut can hold a roof. Bound authored component size and concurrent
   blasts before admitting a scenario. Avoid a world-wide support graph.
4. **Commit once.** Update health, occupancy, dirty neighbors and movement
   queries in stable owner order before subsequent movement. If a player was
   standing on removed cells, let normal movement settle them onto surviving
   ground. Animate detached groups with a short downward drop and fade on
   clients. Cap fragments, skip distant effects and discard late effects.
   Collision disappears immediately. No debris damage or persistent solids.

### Health and appearance

Use **one derived health bar**. For cell i let w be its share weight, d its
remaining durability and D its intact durability. Integrity is the sum of
w × d/D divided by total intact weight. Implement with integer strength units
(e.g. w = D × importance, remaining units = d × importance). Multiply by
the configured maximum HP for display, round up once, and test death on zero
remaining units. Tune D for cutting effort and importance for structural value.
Increasing displayed HP alone cannot make a model tougher. Calibrate each
blueprint against hits to breach and hits to fell. A hollow tower and a solid
block of the same size must be tested separately.

For 1,000 initial units, a shot removing 80 and cracking another 20 units
leaves 90%. If the cut detaches 350 **remaining** units, the result is 55%.
Count the full abandoned share once. A severed trunk can therefore destroy a
healthy crown. No extra percentage penalty.

Damage stays at the hit. Tint, chip and crack partially damaged faces, expose
fresh inner material and show the actual silhouette loss. Use short localized
flames and embers on badly damaged surviving faces as a purely visual cue.
Remove them with the surface. No damage ticks, propagation or saved fire state.

## Make the hole real on both clients

- Keep compiled models and sector caches immutable. In voxel-world.resolve
  compose per-instance removed masks with intact layers, union surviving
  overlapping owners and create a fresh tile identity on change. Audit direct
  towerVolume and coverVolume callers in navigation as well as cached projections,
  route previews, topAt, ceilings, jumps, sight, muzzle and bot queries. A
  bullet slit may pass a ray while a body still fails its swept clearance.
- In scene, land, voxels and camp-scene isolate eligible solids from static
  batches before the first hit. For damaged chunks generate faces bordering
  air, merge coplanar runs of equal finish, include cut faces and refresh
  seam neighbors. Match the intact grid silhouette on first hit, including
  fractional boxes. Suppress stale meshes, dispose replaced buffers and bound
  fragment counts. Lower cosmetic detail first. Never approximate collision
  with the rendered debris.
- Persist only versioned edits keyed by world, stable instance generation,
  blueprint revision and chunk. Use sorted cell runs for sparse removals,
  packed masks when smaller and sparse partial durability. Bound worst-case
  fragmentation with a dense packed fallback. A fully gone static object
  needs a tombstone. Rebuild support, meshes and caches from validated data.
  Pin blueprint versions for active saves. Reject mismatches explicitly until
  migrated. Existing worlds need no edit fields.
- Wire through checkpoints, save-validation, save-normalize and server snapshots.
  Use immutable changed chunks with revisions for existing SSE patches in net.
  Full joins and coalesced updates carry current state even after missed effects.
  Validate bounds, owner, revision, durability and maximum decoded size.
  Server restart and reconnect restore exact holes. Explicit playground reset
  advances the layout generation so stale patches cannot restore old damage.

## Terrain experiment · height changes and movement classes

Use the same rule for a natural ledge, a step at a doorway and a crater rim.
**Passability belongs to a crossing in a direction for a particular unit.**
A deep trench can be easy to walk along, impossible to climb out of at one
end and accessible by a staircase at the other. Flat ground inside it costs
normal movement. Store heights, never slow or blocked flags on a tile.

### Shared rule

Start with two concrete consumers, the Rifleman in the range and the overhead
walker in navigation tests. Define a movement profile per class. A unit can
select a different profile by ID when authored. Keep the resolved profile
stable for a movement segment. Use existing body radius, height and stance
for clearance. Add four nonnegative integer parameters with the following
meaning.

| Field | Meaning |
| --- | --- |
| maxUp | Largest single rise the unit can walk up, in voxels |
| maxDown | Largest single drop the unit can walk down, in voxels |
| upCost | Extra movement distance per voxel climbed, in thousandths of a tile |
| downCost | Extra movement distance per voxel descended, in the same units |

In a pure helper shared by navigation and movement, take the signed difference
between successive supported floor heights in integer voxels. For positive
differences use maxUp and upCost, for negative use maxDown and downCost.
Reject a magnitude **greater** than the relevant limit. Otherwise charge
absolute magnitude times directional cost **once** in addition to horizontal
distance. Flat steps add zero. Do not treat small rises as one large cliff
or cancel a rise against the next drop.

Illustrative fixture only. With maxUp 4, maxDown 6, upCost 100 and downCost
50, a one-tile crossing up four costs 1,400 instead of 1,000. Coming back
costs 1,200. A five-voxel ledge permits descent only. A second class with
maxUp 6 can climb it. Two three-voxel stairs are walkable for both if each
landing supports the body. Tune the range separately from these test values.

### Movement and path agreement

- In public/voxel-world.js and camp.js use the same profile for grounded
  step reach and downward snapping. Today moveBody and the landing check
  have separate thresholds. Sweep the actual footprint and check ceilings
  before accepting a new support height. Compare successive contact heights,
  including intermediate surfaces, even if a tick crosses several boundaries.
  Count one transition when the support changes, never per foot sample, axis
  probe, failed move or frame spent touching a ledge.
- Spend horizontal movement budget plus the step cost. For continuous input
  consume remaining budget on a successful crossing and carry any unpaid
  distance into subsequent ticks before further horizontal travel. Persist
  that remainder for replay and reconnect. Pay it down even if input stops.
  Do not freeze gravity or accumulate credit while idle. Block only the
  offending direction and allow sliding. Jumping uses existing airborne
  clearance and landing rules. A walk limit is not an invisible wall in
  midair. Forced falls when support disappears still use gravity.
- For public/navigation.js and pathing.js use the same ordered transitions
  for swept edges, route previews, shortcuts and actual travel. Add their
  cost to the existing integer cardinal or diagonal distance. In buildRoute,
  visit(i, n, length) expands backwards from the goal, so evaluate **n → i**.
  Check both sides of diagonal corners for legal clearance without charging
  both alternative paths. Key cached routes and obstacle projections by
  relevant profile and geometry revision. Invalidate affected neighbors too.
  Verify that a longer flat detour wins when it takes less time.
- Keep existing worlds on their current movement behavior. An authored world
  can enable step costs independently of excavation. In future TD worlds
  keep g.next for the default raider profile and derive separate routes only
  for distinct movement profiles in use. Validate every required entry,
  walker and moving destination to the keep for its own class before edits
  or construction. Do not change global walker clearance for the experiment.

### Creating the steps

Start on a level range with one bounded integer depth per tile using g.width.
A Rifleman rocket or HE burst reaching exposed ground lowers the center
more than the rim. Repeated hits deepen it to a cap. Adjacent depressions
form trenches. Protect spawn, the return lane and foundations. Leave authored
rigid anchors fixed. No soil overhangs or undermining.

Compose the depth with the ground sampled by terrainBase and terrainGrid.
Use the same edited surface for rendered tops and sides, topAt, traceGround,
grenade contact, aiming and feet. Persist sparse depth changes with the other
edits. This introduces real elevation and potentially cover. Test the rule
on authored steps before implementing excavation.

Prevent one-way traps. Test candidate cuts as a batch with the Rifleman's
directed walking graph, without relying on jumps. Every reachable floor must
retain a walk back to spawn, including current player positions. A voluntary
jump must also have a safe landing exit on the range. Protect occupied ground
and reject unsafe cuts while preserving independent rigid damage. Start with
shallow cuts, then enable steeper rims once return paths are verified.

## Delivery and acceptance

1. **Selectable range.** Implement the Endless entry, spawn, reset and save
   isolation first. Test modes, endless, server-runs, server-persistence and
   rifle. Open two desktop tabs, start without Journey progress, join directly
   and verify no round ends or automatic world transitions.
2. **First real breach.** Use HE on the timber wall. Prove a cracked cell,
   open sight line, blocked body, then a walkable breach. Verify the untouched
   twin, flash and pistol controls, no edits in existing worlds, reconnect
   and reset. Cover rifle-skills, collision, attack-ray, traversal and voxel.
3. **Launcher and rigid scenery.** Add rocket sweeps, material resistance,
   building and seam tree, support loss, falling visuals and damage flames.
   Test high-speed shots, switched weapons, duplicate input, simultaneous
   cuts in reversed order, anchor loss, correct HP and a player on a falling
   floor. Verify both clients agree after restart and no damage leaks between
   runs. Reject launcher equip, buy and fire in every existing world.
4. **Authored steps.** Test both classes at, below and above each limit,
   asymmetric costs, a narrow ridge, stairs, diagonal corners, headroom,
   jumping, sliding, saved movement debt and a faster detour. Compare planned
   and measured travel time within one simulation tick. Verify legacy movement
   in navigation, traversal, camp and journey tests.
5. **Excavation.** Show an HE crater and a connected trench with a gradual
   exit and a steep side. Verify level travel along the bottom, ray contact,
   shared rendering, protected foundations, simultaneous cuts, no trapped
   players, restart and reset. Keep excavation optional if safety or performance
   checks fail.

Add a repeatable headless destruction benchmark alongside collision-bench.mjs.
At each gate compare intact, typical, sustained and worst legal loads on the
target VM and desktop. Include concurrent runs, cold loads, repeated cuts,
fragmented saves, full reconnect bytes, patch bytes/second, retained memory,
tick p95/p99/max, mesh build and frame time. Proposed initial gates are ≤1 ms
added p95 on ordinary ticks, full server work p99 below the 50 ms tick interval
without backlog, and 60 fps on the reference desktop during normal combat.
Set explicit arena caps from measured worst cases before shipping. If over
budget, first limit simultaneous ordnance, editable extent and component size,
then test coarser structural cells. Never silently discard accepted hits or
use wall-clock cutoffs in the simulation. Run the repository checks at each stage. Run the balance quick suite
if any changes affect pacing or balance.
