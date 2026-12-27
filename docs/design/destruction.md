# Destructible worlds

Proposal for a separately versioned expedition from Camp. No changes to existing
lands, saves or weapon balance. Build on [voxel collision](voxel-collision.md).
The first playable test is a locked firing lane. Punch a sight slit, fire through
it, cut the remaining pier and advance through the fallen span. Repeat by
felling a tree across the sector seam. Eventually two crews should be able to
make different roads to the same objective with the ammunition they brought.

## How far to take it

| Target | Decision | Hard part |
| --- | --- | --- |
| Real holes anywhere in rigid scenery | Prototype at full collision resolution now | Give every solid an owner and draw the exposed interior |
| Trees, walls, buildings, bridges, parked vehicles | Share one damage and support rule after proving wall and tree | Roots, cross-tile parts, load-bearing materials |
| Shells, rockets, grenades and ramming | Same impact contract, distinct shapes | Occlusion, penetration and simultaneous impacts |
| Craters, trenches, ramps, earthen berms | Ship a bounded height field in the expedition | Movement, foundations and route guarantees |
| Moving destructible tanks | Feasible next experiment on that surface | Rotated local grids, swept hulls and track contact |
| Tunnels, caves, stacked roads, buried bunkers | Separate engine milestone | Multiple floors per column, 3D navigation, picking, camera and AI |
| Persistent falling buildings or simulated rubble piles | Defer | Moving contacts, settling, determinism and replication cost |

Aim for a finite battlefield where the **absence of matter** is authoritative.
Falling pieces can look physical locally and vanish on landing. A genuine
bridge deck, a wreck that blocks a road or a player-built ramp must instead
have explicit server geometry. Keep actors on their existing body and health
rules. Smoke, grass, labels and loose particles have no structural role.
Mark protected spawn pads, map limits and mission anchors distinctly in art
and aim feedback. Everything else rigid in this branch should eventually be
fair game, including friendly fortifications under the mode's friendly-fire rules.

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
2. **Authorize an impact.** Default every weapon to zero structural and ground
   damage. Check mode, team, ownership and weapon on the server. Extend the
   voxel-world ray query behind attack-ray to return first cell, face, stable
   instance ID and local coordinates including static scenery. Preserve current
   fraction and tie behavior. Sweep fast projectiles between ticks. Use a
   bounded radial burst for grenades, a steep burst with soil excavation for
   mortars, a narrow penetrating channel then burst for rockets or AP shells,
   and a swept contact strip for a ram. Deduct penetration energy by material
   along the channel. Stop at exhausted energy. Limit ram work by speed lost
   and charge the vehicle too so resting contact cannot mine a wall.
3. **Resolve a tick.** Collect impacts against the tick's starting solids.
   Enumerate clipped integer bounds, use squared distance and integer falloff.
   For a burst, test shielding along the path from the near side of impact,
   charging intervening material against energy. Bound radius and sample work.
   Apply armor per hit, then material vulnerability with fixed-point rounding.
   Sum residual damage by owner and cell, clamp to remaining durability. A
   cell at zero disappears. Ordinary bullets can use the hole next tick.
   Only a penetrating shot uses its own newly cut channel immediately. Resolve
   actor splash against the same starting cover once. Never also apply generic
   combat.impact HP loss to the structure.
4. **Drop disconnected matter.** After all cuts, flood face neighbors from
   surviving foundation contacts across the entire owner. Feet on soil,
   trunk roots, bridge abutments and chassis mounts define anchors. Only
   structural cells carry load. Leaves and trim follow attached wood or stone
   and cannot hold it up. No diagonal glue or incidental support from adjacent
   owners. Remove unreachable cells immediately, even across seams. One thin
   connected strut can hold a roof in this version. Add strength limits only
   if that produces bad play. Bound authored component size and concurrent
   blasts before admitting a scenario. Avoid a world-wide support graph.
5. **Commit once.** Update health, functionality, death, kill credit, rewards,
   occupancy, dirty neighbors and routes together in stable ID order before
   subsequent movement. Attribute collapse to the largest direct contribution
   that tick with stable attacker ID ties. Emit bounded visual events. No
   second damage pulse, loot or solid debris from detached cells.

### Health, appearance and repair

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
healthy crown. No extra percentage penalty. A missing gun disables firing
even with a healthy hull. Use explicit functional mounts and target surviving
solids instead of firing from or aiming at empty model centers.

Damage stays at the hit. Tint, chip and crack partially damaged faces, expose
fresh inner material and show the actual silhouette loss. No random deletions
to match a rounded percentage. Use localized sparks, embers and short visual
flames first. Reserve sustained fire for a later explicit incendiary weapon
with capped deterministic burn ticks, extinguishing and the same damage path.
No passive spread. Never infer simulation damage from particles.

Start with fixed models. Later repair cracks first, then replace missing cells
from supported edges outward for a cost. Recheck occupancy and routes before
adding solids. Refuse upgrades while damaged until a mapping exists. Sale or
replacement retires the instance ID and its edits. Destruction frees the
building slot exactly once. Preserve personal and team HUD accounting.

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
- Persist only versioned edits keyed by branch, stable instance generation,
  blueprint revision and chunk. Use sorted cell runs for sparse removals,
  packed masks when smaller and sparse partial durability. Bound worst-case
  fragmentation with a dense packed fallback. A fully gone static object
  needs a tombstone. Rebuild support, meshes and caches from validated data.
  Pin blueprint versions for active saves. Reject mismatches explicitly until
  migrated. Old branches need no edit fields.
- Wire through checkpoints, save-validation, save-normalize and server snapshots.
  Use immutable changed chunks with revisions for existing SSE patches in net.
  Full joins and coalesced updates carry current state even after missed effects.
  Validate bounds, owner, revision, durability and maximum decoded size.
  Retry restores the checkpoint including its exact holes. Compare server and
  two desktop clients after reconnect, restart and retry.

## Ground and vehicles

First store signed height changes in touched terrainGrid columns down to a
visible bedrock floor. Cut a bowl with a graded rim. Update exposed sides,
traceGround, elevation queries, fog and picking, build slope, spawn clearance
and support under every footing. No overhangs in soil. A bridge remains an
independent object. A shallow rut can be harmless, a steep lip can stop a tank
and a narrow crossing can carry infantry alone.

Replace navigation's assumption that the surface is always walkable. Derive
edges from swept footprint, step up/down, headroom and slope. Tanks additionally
need track contact, belly clearance, width and turning room. Invalidate edges
out to the largest footprint and rebuild affected paths once per tick. Test
diagonals, both sides of seams, moving destinations and occupied ground.
Drop bodies to the new floor, apply a deterministic fall rule and recover
stranded vehicles at a valid team pad. Bots must see the same graph and have
a way to breach, fill or recover. Show aim previews for likely breaches and
grade failures using only revealed information.

Start in a free arena with protected spawns, a way to reset and no required
raider route. Let players deliberately cut roads and restore them with fill
or bridging. Before any TD adoption, stage the entire edit including support
loss and check every entry, live walker and moving destination against the
keep with g.next rebuilt. Reject unsafe terrain changes atomically and show
why. Preserve existing build and route invariants. Keep unrestricted siege
in its own mode if this protection spoils it.

For moving tanks transform impacts into quantized hull-local space and
broad-phase with a swept hull. Model turret and tracks as mounted components.
A disabled track limits turning, a lost turret stops fire, and a penetrated
ammo rack can trigger one bounded secondary blast next tick. Separate crew
survival from hull integrity. Test a stalled tank as recoverable cover before
adding towing, salvage or persistent wrecks.

## Delivery gates

1. **Headless proof.** One authored wall and one seeded seam tree, one burst
   and an ordinary control shot. Assert untouched twins, local cracks, a
   through-ray, a blocked body, then passage, root loss, no double damage,
   order-independent simultaneous hits, identical replay and save round trip.
   Extend collision, attack-ray, navigation and traversal tests. Record a
   repeatable destruction benchmark before broader integration.
2. **Playable breach.** Separate Camp sandbox with a safe practice wall,
   capped grenades, one mortar and two desktop clients. Aim through a hole,
   cut a pier, cross, reconnect and retry. Check voxel, server-persistence,
   server-runs, roster and bot behavior. Verify both building counters live
   where building is enabled. Keep German player copy and keyboard/mouse input.
3. **Earthworks.** Add excavation and fill together. Demonstrate a passable
   ramp, impassable ditch, undermined foundation, restored crossing and no
   embedded actors. Test a maximal simultaneous volley across a boundary.
4. **Tank battle.** Add one chassis, AP versus explosive rounds, rockets and
   ramming. Compare flanking, cutting through and going around. Playtest
   whether a crew can recover from losing mobility and whether the cheaper
   winning strategy is always flattening the map. Tune ammo, time and repair
   economy before adding more vehicles.
5. **Only after evidence.** Try pre-authored underground galleries before
   arbitrary tunneling. Try weak joints and breakable spans before stress
   simulation. Try a scripted directional tree fall with a validated log
   footprint before general rigid-body physics.

At each gate compare intact, typical, sustained and worst legal loads on the
target VM and desktop. Include concurrent runs, cold loads, repeated cuts,
fragmented saves, full reconnect bytes, patch bytes/second, retained memory,
tick p95/p99/max, mesh build and frame time. Proposed initial gates are ≤1 ms
added p95 on ordinary ticks, full server work p99 below the 50 ms tick interval
without backlog, and 60 fps on the reference desktop during normal combat.
Set explicit arena caps from measured worst cases before shipping. If over
budget, first limit simultaneous ordnance, editable extent and component size,
then test coarser structural cells. Never silently discard accepted hits or
use wall-clock cutoffs in the simulation. Run the repository checks and the
balance quick suite for gameplay changes before opening a gate.
