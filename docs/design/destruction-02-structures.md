# 02 · Structural voxel destruction

[Destructible worlds](destruction.md) · Integrated. Original scope follows. Paths below are relative to the repository root or public/.

Start independently with synthetic server impacts. Own rigid model emitters,
voxel-grid.js, voxel-world.js resolve and ray queries, a separate damage
module, mesh builder and edit codec. Leave moveBody, navigation, gameplay
dispatch, shared save entry points and range views to their owners.

1. Build a wall and identical untouched twin. Extend the ray query with
   optional owner, face and local cell while preserving existing hit fraction
   and tie rules. Prove a pistol ray can pass before a body fits.
2. Feed a tick of impacts into a pure batch calculation. Use tick, projectile
   ID, shooter ID, role, weapon ID, origin in tile coordinates (a, b, z),
   incoming direction, radius in voxels and integer energy. Direct hits may
   carry owner, face and local cell. Accept only authorized Rifleman HE and
   rocket records. Missing permission leaves state unchanged. Test a radial
   burst in air and a directional strike, including overlapping owners.
3. Add the supported building and tree. Return replacement edits, dirty tile
   IDs, revision change and bounded cosmetic events. Supply mesh and validated
   save round-trip helpers. Keep all fixtures independent of the range.
4. Give 03 the tested helpers for live wiring. The persistence and rendering
   requirements below describe the joint result. Do not edit the server,
   scene dispatch or save lifecycle in parallel.

Use this proposed impact shape in both independent test fixtures. The run
and layout generation scope the batch. Omit hit for an airborne detonation.

```js
{ tick, projectileId, shooterId, role: 'ranger', weapon: 'explosive', // or 'rocket'
  origin: { a, b, z }, direction: { a: 0, b: 0, z: 0 }, radiusVoxels, energy,
  hit: { ownerId, localCell, face } }
```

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

## Acceptance without the playground

Prove cracks, a through-hole, swept body passage, unchanged twin and
cross-seam collapse. Reverse simultaneous hit order and compare resulting
HP, dirty tiles and serialized edits. Test a floating trim piece, complete
removal, decoded size limits, intact model reuse and no edits in a second
run. Inspect generated cut faces and disposal. Live two-tab checks belong
to the 02 + 03 join. No physical debris, fire damage or soil editing.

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

Run the repeatable headless benchmark with `node destruction-bench.mjs` (or pass another checkout for before/after comparison).

## Implemented contracts

- `public/structure-material.js`: integer material table (`timber`, `stone`,
  `foliage`, `iron`), armor/durability/vulnerability metadata and color parsing.
  Color is normalized shading and never selects material or armor.
- `public/structure-blueprint.js`: `bakeBlueprint` and model bakers
  (`bakeTowerBlueprint`, `bakeLandmarkBlueprint`, `bakeGateBlueprint`,
  `bakeBarricadeBlueprint`, `bakeCoverBlueprints`, `bakeTreeBlueprint`) resolve
  overlapping boxes by priority then emission order and validate anchors,
  unsupported islands, colors and component size. `campObjects`/`yardObjects`
  split combined clearing batches into addressable solids. One owner spans all
  touched tiles, including tree crowns across seams. `structuralSupport` /
  `structuralSupportFlags` flood face neighbors with a shared per-blueprint
  typed graph and reuse scratch arrays.
- `public/structure-damage.js`: `createStructureState`, `placeStructure`,
  `applyImpactBatch`, `structureHealth`, `encodeStructureEdits`,
  `serializeStructureEdits`, `decodeStructureEdits`, `restoreStructureEdits`
  and `setStructureWidth`. Permission is checked before allocating edit maps;
  missing permission ignores the batch. Impact records use the handoff shape
  (`origin`/`direction` on world axes `a,b,z`, integer radius/energy, optional
  `hit` with owner, local cell and face normal `{a,b,z}`). Batches collect
  damage against starting solids with deterministic seeded-noise rim and depth
  variation, shield through intervening cells, apply
  armor per hit and vulnerability with integer rounding, sum by owner/cell,
  then drop disconnected matter and commit one revision with dirty tiles and
  bounded events. Edit codecs are versioned, pin blueprint revisions, use
  sparse runs or packed masks plus sparse durability, and validate decoded
  bounds and sizes. Tombstones cover fully removed owners.
- `public/structure-mesh.js`: `buildStructureChunkMesh` emits merged coplanar
  faces from authoritative occupancy, cut faces with fresh inner material,
  damage tint/cracks and bounded cosmetic flames. `structureMeshGeometry`,
  `replaceStructureMesh` and `disposeStructureMesh` dispose replaced buffers
  and suppress stale meshes.
- `public/voxel-grid.js` and `public/voxel-world.js`: `traceTile` accepts an
  optional query that returns tile-local cell and face normal; `raycast` reports
  owner, ownerId, face, owner-local cell and revision. `resolve` appends
  `g.structureState.partsAt(col, row)` composed from immutable blueprint layers
  with fresh per-revision tile identities; existing worlds with no structure
  state keep their old path and geometry.
- Focused coverage lives in `destruction.test.mjs`; the headless benchmark is
  `destruction-bench.mjs`.

## Verification

Run the focused checks from the repository root, then the full suite.
Follow [development](../development.md) for desktop and multiplayer checks.
Keep simulation deterministic at 20 Hz and preserve existing worlds and saves.

```sh
mise x node@24.20.0 -- node --test destruction.test.mjs collision.test.mjs attack-ray.test.mjs traversal.test.mjs voxel.test.mjs
mise x node@24.20.0 -- node destruction-bench.mjs
mise x node@24.20.0 -- node tools/check.mjs
```
