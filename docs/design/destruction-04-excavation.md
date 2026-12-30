# 04 · Excavation and integration

[Destructible worlds](destruction.md) · Integrated. Original scope follows. Paths below are relative to the repository root or public/.

Start after 01 and the playable 02 + 03 breach. Own terrain.js, land.js,
voxel-world.js ground sampling and the final range tick, save and navigation
integration. Keep this optional and independently switchable. Existing worlds
must retain their original surface, movement and weapons.

## Review notes

- Protect the full circular footprint of each live Rifleman and static
  supports during proposal. After rigid damage, check the remaining exits
  with the Rifleman body. Tile centres alone miss posts and trunks between
  them. Trace from actual player positions beside walls.
- The range warms directed solid crossings during setup. Cache each edge
  only for the same structure state, movement profile, local owner revisions
  and relief. Open soil needs no sweep when the movement profile can cross
  the full depth range. Stricter profiles still trace uneven terrain.
- Keep depth in voxels through `terrainBase`. Convert to world units once
  for collision. `install` must replace the non-enumerable ground lookup
  together with the rigid state, including when restoring into a live game.
- The benchmark includes a five-grenade breach and a dense surface with
  every editable tile lowered. It measures simulation, reconstruction and
  serialized records. Concurrent VM load, worst-case simultaneous impacts,
  transport bandwidth and GPU frame times require separate measurements.

## Order of work

1. Enable 01's movement profiles on authored steps in Sprengplatz with
   excavation off. Wire movement debt validation, save, reconnect and reset.
   Prove the same directed edge has the same cost for pathfinding and walking.
2. Sample the joined range's authoritative Rifleman HE and rocket batch once.
   Derive soil cuts from starting cover alongside the rigid damage proposal.
   No other source edits ground. Use a single deterministic batch per tick.
3. Stage the new surface against surviving rigid solids. Validate exits before
   accepting any soil changes. If unsafe, discard the soil batch only. Keep
   the rigid result. Never replay splash or change actor damage.
4. Commit both results under one geometry revision. Invalidate affected
   tiles, seams, floor and route caches. Rebuild meshes only where dirty.
   Include bounded sparse integer depths in existing validated range saves
   and SSE updates. Reset clears depths and movement debt with the generation.
5. Enable excavation only on the range after the checks below. Keep the
   fixed-ground version available by disabling that permission.

## Creating the steps

Index edited tiles by g.width. Each tile stores its deepest floor and, for
uneven ground, a run-length encoded grid of column heights above that floor.
Old flat tiles omit the grid. Ground and rigid cells share the same voxel scale.
A Rifleman rocket or HE burst reaching exposed ground lowers the center
more than the rim. Repeated hits deepen it to a cap. Adjacent depressions
form trenches. Protect spawn, the return lane and foundations. Leave authored
rigid anchors fixed. Both timber wall lanes allow excavation up to the
standing wall feet. Within a wall tile, test cover and support per voxel
column against the pre-impact wall. A later blast can dig through a breach.
No soil overhangs or undermining.

Compose the depth with the ground sampled by terrainBase and terrainGrid.
Use the same edited surface for rendered tops and sides, topAt, traceGround,
grenade contact, aiming and feet. Persist sparse depth changes with the other
edits. This introduces real elevation and potentially cover. Test the rule
on authored steps before implementing excavation.

Prevent one-way traps. Test candidate cuts as a batch with the Rifleman's
directed walking graph, without relying on jumps. Every reachable floor must
retain a walk back to spawn, including current player positions. A voluntary
jump must also have a safe landing exit on the range. Apply the blast impulse
to exposed Riflemen and reject unsafe cuts while preserving independent rigid damage. Start with
shallow cuts, then enable steeper rims once return paths are verified.

Use reverse reachability from spawn with 01's directed crossing predicate.
Check all legal landing floors, including jump destinations, against the
return set. Do not rely on a forward flood or symmetric step limits. Include
body clearance and corner checks. Preserve the existing g.next contract in
all other worlds. No campaign rollout, tunneling, bridges or undermining.

## Acceptance

**Excavation.** Show an HE crater and a connected trench with a steep side.
Verify level travel along the bottom, climbing out of the deepest side, ray
contact, shared rendering, protected foundations, simultaneous cuts, no
trapped players, restart and reset. Keep excavation optional if safety or
performance checks fail.

Compare both desktop clients after reconnect, server restart and reset.
Verify flat travel at the bottom, easy ascent and descent over maximum-depth
edges, simultaneous blast and wall edits under one revision, no trapped
players and an unchanged fixed-ground range when excavation is off. Keep
directed exit validation for stricter profiles, rigid obstructions and live
player positions. Repeat the destruction benchmark with maximal legal terrain
edits and record server tick, route recomputation, patch size and client
frame costs.

## Implemented contracts

- `public/world-policy.js` enables the independent `movementProfiles` and
  `excavation` permissions for the versioned Sprengplatz definition; unknown,
  unversioned or other worlds keep them off. `range-impact.js` queues a
  Rifleman impact when either structural or excavation edits are permitted.
- `public/range-models.js` owns `RANGE_AUTHORED_STEPS` on the protected rim,
  the protected spawn/return lane and fixed scenery.
- `public/range-structure.js` derives the permanent stone foundation columns
  from the original building blueprint’s ground contacts. Soil cuts and saved
  relief preserve those columns even after the building collapses.
  `public/range-foundation-mesh.js` renders the same columns, leaving clay and
  voxel terrain meshes to draw the excavatable soil around them.
- `public/range-ground.js` owns the versioned sparse integer depth state
  (`g.range.terrain`, outside the rigid codec), validation, normalization,
  reset and non-enumerable runtime lookup used by collision.
- `public/range-terrain.js` owns `RANGE_MOVEMENT_PROFILE` (every legal soil
  depth step is climbable with bounded directional costs), deterministic
  seeded-noise soil cuts from one impact batch, directed reverse-reachability exit
  validation (including live players and every standable/jump landing floor),
  atomic soil rejection, and shared geometry revision commits. Runtime soil is
  staged against surviving rigid solids; rejected soil keeps rigid results.
  Later explosions test rigid cover only, so earlier craters do not shield
  neighboring ground or clip craters at tile edges.
- `public/range.js` uses the profile and debt in `rangeTravel`, validates
  bounded saved debt and normalizes forged values, and dispatches one combined
  rigid/soil batch per tick. Reset clears depths, debt, edits and ordnance with
  the generation.
- `public/voxel-world.js`, `public/terrain.js`, `public/world.js` and
  `public/scene.js` share the edited surface for collision, raycasts, aiming,
  grenades, feet, rendered tops/sides and dirty-chunk meshes. Two-tab updates,
  restart, reconnect and reset all rebuild from the same validated payload.
- Focused coverage lives in `destruction-excavation.test.mjs` and
  `destruction-range.test.mjs`; `destruction-bench.mjs` reports the
  excavation workload alongside structural costs.

## Verification

Run the focused checks from the repository root, then the full suite.
Follow [development](../development.md) for desktop and multiplayer checks.
Keep simulation deterministic at 20 Hz and preserve existing worlds and saves.

```sh
mise x node@24.20.0 -- node --test terrain-movement.test.mjs destruction.test.mjs destruction-range.test.mjs destruction-excavation.test.mjs navigation.test.mjs traversal.test.mjs collision.test.mjs voxel.test.mjs rifle-skills.test.mjs endless.test.mjs server-persistence.test.mjs
mise x node@24.20.0 -- node destruction-bench.mjs
mise x node@24.20.0 -- node tools/check.mjs
```
