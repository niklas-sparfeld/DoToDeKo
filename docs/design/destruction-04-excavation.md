# 04 · Excavation and integration

[Destructible worlds](destruction.md) · Integrated. Original scope follows. Paths below are relative to the repository root or public/.

Start after 01 and the playable 02 + 03 breach. Own terrain.js, land.js,
voxel-world.js ground sampling and the final range tick, save and navigation
integration. Keep this optional and independently switchable. Existing worlds
must retain their original surface, movement and weapons.

## Starting point after review

- Keep the fixed-ground baseline in `destruction-range.test.mjs`. Two desktop
  clients saw the same HE breach and untouched control wall. The server test
  checks both clients' edits, persisted restart, reconnect and shared reset.
- Start at `rangeTravel` in `public/range.js`. It still uses legacy landing
  and idle handling. Follow `travel` in `public/camp.js` for stride and debt.
  Test actual contact on diagonals. `moveBody` sweeps the requested segment
  before trying a slide. Give `directedEdge` the Rifleman body and check
  the reverse direction explicitly. Use the existing profile fixtures in
  `terrain-movement.test.mjs`.
- `stepRange` flushes both weapons once. `applyRangeStructureBatch` mutates
  live owners immediately. Capture any required starting cover before calling
  it. Its returned dirty tiles currently do not need a range route cache.
  Keep per-owner mesh revisions separate from the shared geometry revision.
  Ground-only changes must also invalidate navigation. The current impact
  queue checks structural permission. Revisit that guard if allowing soil
  edits independently of rigid damage.
- `public/range-structure.js` scopes snapshots by range or edit object identity.
  Keep soil data outside the rigid codec. Its decoded cell limit is derived
  from the fixed blueprints. Do not reuse the generic event array limit for
  terrain records. Test reset with damage, movement debt and ordnance together.

Run `destruction-bench.mjs` before and after the integration. It includes a
real five-grenade breach, normal ticks, client reconstruction and edit bytes.
The local host replay stayed below one tick per impact after the shielding
optimization. This measures simulation only. Concurrent VM runs, simultaneous
worst-case impacts, full SSE bandwidth, retained memory and desktop frame
times remain unverified. Keep excavation off until the load and safety
checks pass.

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

Use reverse reachability from spawn with 01's directed crossing predicate.
Check all legal landing floors, including jump destinations, against the
return set. Do not rely on a forward flood or symmetric step limits. Include
body clearance and corner checks. Preserve the existing g.next contract in
all other worlds. No campaign rollout, tunneling, bridges or undermining.

## Acceptance

**Excavation.** Show an HE crater and a connected trench with a gradual
exit and a steep side. Verify level travel along the bottom, ray contact,
shared rendering, protected foundations, simultaneous cuts, no trapped
players, restart and reset. Keep excavation optional if safety or performance
checks fail.

Compare both desktop clients after reconnect, server restart and reset.
Verify flat travel at the bottom, one-way descent with a separate walkable
exit, blocked escape after simultaneous blasts rejected atomically, no
double revision and an unchanged fixed-ground range when excavation is off.
Repeat the destruction benchmark with maximal legal terrain edits and record
server tick, route recomputation, patch size and client frame costs.

## Implemented contracts

- `public/world-policy.js` enables the independent `movementProfiles` and
  `excavation` permissions for the versioned Sprengplatz definition; unknown,
  unversioned or other worlds keep them off. `range-impact.js` queues a
  Rifleman impact when either structural or excavation edits are permitted.
- `public/range-models.js` owns `RANGE_AUTHORED_STEPS` on the protected rim,
  the protected spawn/return lane and rigid foundation footprints.
- `public/range-ground.js` owns the versioned sparse integer depth state
  (`g.range.terrain`, outside the rigid codec), validation, normalization,
  reset and non-enumerable runtime lookup used by collision.
- `public/range-terrain.js` owns `RANGE_MOVEMENT_PROFILE`, deterministic
  radial soil cuts from one impact batch, directed reverse-reachability exit
  validation (including live players and every standable/jump landing floor),
  atomic soil rejection, and shared geometry revision commits. Runtime soil is
  staged against surviving rigid solids; rejected soil keeps rigid results.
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
