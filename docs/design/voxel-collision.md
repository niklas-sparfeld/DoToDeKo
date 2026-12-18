# Voxel-authoritative collision and projectiles

**Partially implemented · 2026-12-18.** Iterations 1a and 1b are playable. The rest of
this document describes the target design and acceptance criteria.

## Delivery decisions

Split the work at gameplay boundaries. Riflemen can use precise cover while
the overhead tile graph stays stable. Changing that graph also changes legal
maze placements, saved routes and bot choices. Establish connectivity before
adding sight checks that can change the outcome of every defense.

- **1a · Implemented.** Towers at all levels and construction scales, Timberwatch
  and Halyards tents, crates and palisades share builders with the renderer.
  Rifleman movement, jumps, sight, hit tests and tracers use those volumes.
  Bot graph nodes and respawns check the footprint. Markers use column tops.
  Last Light red patrols still follow overhead routes.
- **1b · Implemented.** Riflemen use terrain columns, tree volumes, lane
  landmarks, boardwalks, pads and the raised Halyards fence. Overhanging
  branches cross tile and sector boundaries. Jumps stop at ceilings and
  crouched players wait for headroom before standing.
- **2 · Next, navigation.** Compile remaining fixtures and ruins, then change path
  previews and movement together. Verify saved routes and every moving unit’s
  destination across seeds before touching damage.
- **3 · Combat.** Introduce owner-aware impacts first. Migrate direct attacks,
  then splash, skills and pulls, with a balance comparison for each group.

### Current implementation and checks

`voxel-models.js` emits tower boxes in voxels. `cover-models.js` emits cover
in tiles and separates road decoration from solids while preserving the seeded
draw order. Positive-volume boxes occupy every grid cell they overlap. A low
hearth takes one voxel and a 0.68-tile crate takes 22. Static cover compiles
once per clearing layout on first use. Tower volumes are cached by catalog
model identity, level and construction state. The query resolves live tiles,
so a sale, build, restore or frontier shift needs no persisted collision state.
Each occupied tile retains source boxes and 32-bit vertical masks per column.

`raycast` currently returns the first segment fraction in [0, 1) or Infinity.
It traverses tiles first and runs 3D DDA only inside attached volumes. Ties
advance every crossed axis. A ray parallel to a grid plane follows the cell
on the positive side. `topAt` supports a circular footprint and optional head
limit. `moveBody` resolves the two horizontal axes at Rifleman tick speeds.
Longer moves and forced displacement will need sweeps. Impact normals, owner
filters, version tokens and sparse edits remain future work.

`terrain.js` supplies bank heights, woodland foundations, tile flattening
and sampled relief, including both exploration bands. `land-models.js` shares
the seeded terrain and tree builders. A tree can contribute to the nine
tiles around its origin. Each tree layer stores just its occupied bounding
rectangle. The client and server resolve seam neighbors from the current
world width and block order. The terrain and collision caches each retain
up to eight sector maps. Nothing is added to saves. Landmark bases and posts
are solid on both teams while floating gems remain visual. The yard fence
switches at flag ownership changes and the renderer animates the transition.
Sills and sockets stay in place. Road tint and grain remain decorative.

Run `node --expose-gc collision-bench.mjs` for camp ticks, first touches on
a densely wooded Journey sector, retained heap and buffer estimates, and a
warm footprint and ray workload. Pass another checkout path to use the same
driver there. On the development host, iteration 1b raised Timberwatch p95
from 0.428 to 0.801 ms over 1,350 warm ticks. First tick went from 12.7 to
13.9 ms. The 1,271-tile Journey sample retained about 14 MiB after GC.
Tile first-touch p95 was 0.40 ms and ten warm footprints plus ten rays
took 0.081 ms at p95. These are measurements on one machine, not limits.

The fixed equal-team match changed from a 1200–710 red win in 1a to
1201–1036 for red in 1b. Terrain changes muzzle and target heights and
bots evaluate cover from the candidate tile's floor. Both seeds in
`node balance/cli.mjs --suite quick --no-history` still produced solo teal
wins and wins for all three Journey profiles. No balance parameters changed.

## Goal

Make the rendered voxel models the authority for character collision and
projectile/line-of-sight queries across every world and mode, while keeping the
simulation deterministic, browser-free and cheap enough for the 20 Hz server.

Before iteration 1a, the renderer and simulation differed in these ways:

- `public/voxels.js` writes boxes straight into Three.js vertex buffers using
  `Batch.box`. Once the geometry is built, no box or voxel list survives.
- Ember and Frost are `rune` towers. Their corner braziers rise 17–32 voxels
  (roughly half a tile to a full tile), but `surface()` in `public/camp-map.js`
  treats the whole rune tile as a 0.38-voxel slab. Rifleman movement, Rifleman
  shooting and AI sight all query `surface()`, so both walking and bullets pass
  through the corner spires.
- Trees are whole-tile infinite-height blockers. Watchtowers are a flat
  `deckHeight` tile and Spires a flat 1.4-tile block. Camp and yard cover use
  hand-written analytical shapes beside their render definitions. The organic
  terrain has a 1/32-tile height grid in `public/terrain.js`, but simulation
  mostly uses `elevationAt()`.
- Overhead raiders and heroes navigate a tile graph. Only Rifleman shooting has
  an obstruction test at all; tower shots, hero attacks, lane attacks and
  skills currently apply damage by range/radius without checking world geometry.

Destruction is explicitly **out of scope** for this work. The architecture must
leave room for it: world geometry must live in a canonical voxel-volume layer
with room for sparse per-tile edits, dirty invalidation and later remeshing, not
in closures or one-off height functions.

## Scope

In scope:

- One shared, pure-data source for solid world geometry: terrain, towers,
  trees, camp/yard cover, land fixtures, lane structures, ruins and playable
  field scenery.
- Character collision against that geometry in first-person (Rifleman,
  Timberwatch and Last Light flags) and overhead (builders, heroes, raiders,
  lane creeps, patrols, Rook, AI bots) modes.
- Projectile and combat line-of-sight queries for every attack and damaging
  skill, including towers, lane towers/creeps, heroes, Rifleman and fixed
  shooting devices.
- Correct impact points in shot visuals, with no drawing through walls.
- Save compatibility, deterministic replay, performance checks and tests.

Out of scope:

- Destructible terrain or props, damage states on world voxels, debris physics.
- New content, art redesigns, new towers/heroes/skills or progression changes.
- Character-vs-character body collision. Units may continue to overlap each
  other as they do now; only the world is voxel-solid.
- Changing the tile-level exploration fog abstraction. Fog remains tile-based;
  combat sight and projectiles use voxels.
- Exact gameplay balance preservation where line-of-sight genuinely changes a
  result; such changes are reviewed intentionally with tests and baselines.

## Core architecture

### Shared pure voxel models

Add a simulation-safe module (working name `public/voxel-models.js`) that owns
the shape definitions, with **no Three.js, DOM or networking imports**:

- Split the world-shape builders out of `public/voxels.js`, `public/scene.js`,
  `public/camp-scene.js`, `public/land.js` and `public/ruins.js` into pure
  builders. Builders emit primitives in voxel units relative to a tile centre
  and base height, matching current `Batch.box` semantics (centred in x/z,
  starting at the base y, 32 units per tile).
- Each primitive carries its colour/material data and a solidity tag. Builders
  cover tower levels and construction scale, gates, camp/yard cover, landmarks
  (`Nexus`, lane `Tower`), trees/groves/pines, terrain props and ruin masonry.
  Character models, limbs, weapons, effects and pings remain render-only.
- Rendering adapters keep producing the exact current `Batch` geometry from
  these builders. `public/ruins.js` keeps its richer rotated/cylinder shapes;
  its primitive list is shared with the voxel compiler rather than rewritten
  visually.

Because the models are ordinary JS with no browser dependency, the server and
client both compile the same shapes. Catalog reloads create a new model cache
keyed by the active rules object (matching the existing `catalog !== rules`
reset convention).

### Voxel world and query API

Add pure modules for storage and queries (working names `public/voxel-grid.js`
and `public/voxel-world.js`). World coordinates stay in tile units; internally
one voxel is `1/32` tile on each axis, with integer voxel coordinates aligned
to tile boundaries. Tile centres have integer game coordinates. Convert with
`x=floor((a+0.5)*32)` and `z=floor((b+0.5)*32)`, with y
pointing up from world zero.

A world view for a run is assembled from:

1. **Terrain top grid**: a 32×32 height column per playable tile, derived from
   the shared `terrain.js` grid plus the same flattening rules the renderer
   uses (camp clearings, yard clearing, ruins road/pads, tower beds, ravine
   banks). Everything below the top is solid. Decorative flecks and flowers are
   not part of the height grid.
2. **Static volume attachments** per tile: compiled local occupancy volumes for
   trees, ruin masonry, camp/yard cover and other fixed fixtures. Volumes are
   compiled once per model/seed and attached lazily; they can contain overhangs
   and holes (unlike a heightfield).
3. **Dynamic volume attachments** resolved from current run state: player
   towers (`type`, `level`, building scale) and allied/enemy structures
   (`Tower`, `Nexus`). A layout/version key invalidates only affected caches;
   planned ghosts are never solid.
4. **Future edit layer**: the query path is defined over base geometry plus an
   optional per-tile sparse override/delta volume. It is empty in this work,
   but it is the hook for later destruction. Compiled occupancy and deltas are
   derived data and are never written to snapshots, checkpoints or
   `.bramblewatch-state.json`.

The target API below expands the smaller iteration 1a interface:

```js
solidAt(g, a, b, z)
topAt(g, a, b, maxZ = Infinity)             // highest solid top at/below maxZ
groundBelow(g, a, b, z, stepUp)             // standing floor for a body
raycast(g, from, to, options)               // first solid voxel hit
bodyBlocked(g, a, b, z, body)               // overlap test for a character body
moveBody(g, bodyState, delta, options)      // swept/axis-separated slide + ground
tileOpen(g, tile, body, rules)              // navigation clearance for a body
worldVersion(g)                             // geometry invalidation token
```

`raycast` uses 3D DDA through the 1/32 grid, skipping empty tiles where
possible, and returns the hit distance, world point, normal, tile and source
volume id. `options` supports excluding the shooter's own volume (a tower
muzzle starts inside its own model) and accepting a target structure's own
volume as the intended impact. Ray/grid boundary ties are deterministic.

`moveBody` replaces scalar `surface()` checks: resolve horizontal x then z
against the voxel body envelope for sliding, query the body footprint floor for
step-up/landing, and keep the existing jump/gravity model for Riflemen. For
ground-snapped overhead characters, keep the existing no-gravity movement but
allow the mode's step-up height.

### Solid and decorative classification

Every persistent rendered box in the playable field is audited exactly once:

| Category | Treatment |
| --- | --- |
| Terrain top, banks, walkable pads/boardwalks, tower beds | Solid up to rendered/walkable top |
| Grass flecks, road grain, flowers, ground decals | Render-only |
| Ember/Frost runes, Watchtower decks, Spires, all build/level models | Solid from shared tower model |
| Trees, groves, pines, ruin masonry/stone/wood/iron and ruin foliage | Solid from shared model |
| Camp and yard tents, walls, crates and static cover | Solid from shared model |
| Lane/ruins `Tower` and `Nexus`, static winches/devices | Solid from shared model |
| Portal/keep gates on reserved start/end tiles | Visual/gameplay zones; must not block spawn/goal movement |
| Halyards barricades | Low wooden fence: raider-only navigation rule; overhead defenders step over it, while Rifleman free-roam uses its low surface to block walking and allow jumping |
| Fires, flames, flags, banners, pings, planned ghosts | Render-only |
| Moving scripted devices (snuffer, lifted beams) | Out of static solid world; handled by their gameplay rules |
| Units, limbs, weapons, projectile effects, background woodland | Render-only |

This classification belongs in the shared builders, not in ad-hoc type checks
in collision code. It also gives a future destruction pass a material/owner
identity for every voxel.

### Character bodies

Add a pure `BODY` definition table per unit role (Rifleman, Builder, heroes,
raiders/runners/guards, champion, lane creeps/patrols). Bodies are upright
capsules/boxes based on the legs/torso gameplay envelope, not the full shoulder,
shield, weapon or ornament silhouette:

- Keep the existing Rifleman dimensions (`rangerHeight`/crouch heights and eye
  heights, radius about 0.16 tile) so camp and flag movement feel unchanged.
- Give other humanoids an explicit radius/height that preserves every current
  one-tile route and lets them pass the centre of a rune tower between its
  corner spires. Do not derive body radius directly from `stats.size`; that
  value scales visual models (including arms/armour) and would make some
  heroes too wide for rune gaps and existing corridors.
- Overhead heroes keep a step-up allowance of at least 0.26 tile so the
  8-voxel ravine banks remain climbable as today. Rifleman grounded reach stays
  0.16 tile, preserving the crate/tent jump rule.
- Units continue not to collide with each other. Target hit tests use the same
  body dimensions so aiming and feedback agree with movement.

## Iterations 1a and 1b — Shared models, terrain and free-roam collision

**Outcome:** the shared geometry pipeline exists, the renderer consumes it with
no visual change, and Timberwatch/Last Light Rifleman worlds use voxel collision
for walking, jumping, sight and bullets. Ember/Frost corner spires become solid.

1. Extract pure builders and the shared terrain-top calculation. For terrain,
   make `land.js` and collision call the same function for heights, flattening
   and bank offsets; keep `terrain.js`'s 32×32 quantisation. Extract tower,
   camp/yard cover, landmark and tree builders from browser modules into
   `voxel-models.js`; keep a thin Three adapter in `voxels.js` and friends.
2. Implement `voxel-grid.js` (rasterising primitives into local volumes,
   terrain columns, DDA, overlap) and `voxel-world.js` (model caches, tile
   attachment cache, world versioning, ignoring self-volume, terrain + dynamic
   tower/cover queries).
3. Migrate camp/light free-roam code:
   - `public/camp.js` `travel()` → `moveBody` with Footprint floor, jump/fall
     and sliding; `trace()` → nearest body hit versus nearest voxel ray hit.
   - `public/camp.js` `shoot()`/`stepRifles()` and `public/camp-map.js`
     `visible()` use the voxel ray; `camp-ai.js` navigation checks body
     clearance at candidate tiles and still prefers cover.
   - `units.js` revive/retreat floor z, `camp-client.js` ping height and any
     other `surface()` caller in camp/light use `groundBelow`/`topAt`.
   - Keep `surface()` temporarily as a compatibility wrapper for code not yet
     migrated; it must not contain its own geometry rules.
4. Add parity tests: every tower/renderer model's bounding box and key solid
   voxels match its compiled volume; rune corner spires are solid up to their
   actual 17/22/27 (Ember) and 18/25/32 (Frost) voxel heights while the central
   hearth remains step-under/over-able.
5. Tests and acceptance:
   - Existing camp movement, cover, jump, bot and Rifleman tests pass.
   - New tests: a Rifleman cannot walk through a rune corner spire, can still
     cross the rune centre/hearth without jumping, a shot aimed at a spire is
     stopped, a shot through the clear centre is not; crates/tents block both
     grounded walking and bullets but can still be mounted by jumping; AI sight
     is blocked by cover/spires.
   - Visual geometry output is unchanged apart from no intentional art edits.

## Iteration 2 — Overhead worlds, terrain, structures and ruins

**Outcome:** every mode and character uses voxel-authoritative world geometry;
the old analytical cover/tower/tree height rules are gone from simulation.

1. Compile the remaining world geometry through the shared models:
   - all playable terrains including ravine banks, paths, boardwalk/pads and
     exploration bands;
   - lane/ruins `Tower`/`Nexus` landmarks and all static `light.js` architecture
     that is classified solid;
   - rotated/cylinder/rock ruin primitives: evaluate each primitive into the
     ruin footprint's local voxel volume at compile time, using local bounds to
     avoid a full-sector scan; cache per depth/seed;
   - remaining camp-scene/landscape static props and `world.js` cover data so
     renderer and collider share one definition.
   Switch `scene.js`, `camp-scene.js`, `land.js` and `ruins.js` render paths to
   the shared primitive lists while preserving current vertices/colours.
2. Derive navigation from voxels:
   - `tileOpen` tests a tile's centre/walkable footprint with the acting body
     and step-up rule, then applies existing mode rules (raiders blocked by all
     towers, players crossing runes, tree/forest rules, Halyards barricades,
     lane-only raider movement, camp/yard clearings).
   - `routeFor`/`walkRoute`/route caches use voxel world version + layout key;
     `preview`/`planPreview` include candidate tower volumes as an overlay
     without rebuilding the sector.
   - `closestGround`/move validation reject points inside solid voxels and
     choose nearest open ground; `clearPath` keeps its tile-corner safety check
     and movement sweeps handle local voxel edges.
   - `buildableAt`, camp/yard cover checks, `blockedSite` and lane pull checks
     use voxel queries/owner tags instead of `campHeight`/`yardHeight`
     geometry copies.
3. Switch overhead movement:
   - `sim.js` `travel()` follows tile-graph waypoints but resolves each step
     with `moveBody` (sliding, step-up); never clips tower models, cover, ruin
     pieces or structures; waypoints that become blocked fall back to the next
     clear route node.
   - Apply to hero/builder orders, `movePatrols` in `light.js`, `units.js`
     revive/retreat, lane creeps/pulls (`pullLane` sweeps against volumes),
     `ai.js`/Rook pathing assumptions and ranger on light maps.
   - Keep raiders moving centre-to-centre along their deterministic tile route;
     the route graph is still the gameplay navigation abstraction, but its open
     tiles are derived from voxel clearance/owner rules rather than stale
     constants.
4. Tests and acceptance:
   - Existing traversal, lane, journey, light, AI, worldgen, cartography and
     save/reload suites pass with updated spatial assumptions.
   - Add tests across modes: no entity ends inside a solid voxel; clicking a
     rune corner or tent wall walks to nearest open ground; a structure body
     blocks heroes as before; ravine banks remain climbable; buildings/cover
     block placement and movement correctly; rendered ground top equals voxel
     collision floor at sampled terrain points (forest, ravine, ruins, camp,
     trails); ruins geometry blocks movement/shots where rendered.
   - Run quick balance checks and review any baseline drift separately from
     intentional line-of-sight changes in iteration 3.

## Iteration 3 — Projectile and line-of-sight rules

**Outcome:** every attack and line-of-sight query uses the voxel world, with
non-shooting exceptions explicit; visuals terminate at actual impacts.

1. Add shared combat-ray helpers on top of `voxel-world`: per-unit/tower aim
   points and muzzle origins (derived from the shared model height/definition,
   with shooter volume excluded), `attackRay(attacker, target)`,
   `hasLineOfSight(from, to, options)`, first-solid impact and a stable rule
   for accepting a target structure's own volume as a hit. Shot records carry
   the resolved world endpoint (and hit normal/owner where useful) for effects.
2. Apply to all attacks:
   - **Defense towers (`sim.js` `fireTowers`)**: candidate targets require a
     clear ray from the tower muzzle to the target aim point; the first clear
     candidate in existing order fires. Ember/Frost resolve their primary
     impact at the target/obstacle; splash damages only victims with a clear
     segment from the impact point at blast height. Visual shots end at the
     obstacle or target surface.
   - **Lane combat (`lane.js`, `ai.js`, `sim.js`)**: tower shots, creep and
     champion attacks, building strikes and the ferry gun crew use the same
     attack ray; blocked targets are skipped/take no damage. Pull movement
     (`actions.js` `pullLane`/`pullTarget`, knock/pull effects) sweeps against
     voxels and stops before solids.
   - **Hero/builder basic attacks (`sim.js` `fight`, lane `strike`)**: direct
     attacks require a clear ray from the attacker's attack origin to the
     target body; blocked attacks miss (no damage) and visuals stop at the
     obstruction.
   - **Skills (`actions.js`)**:
     - Line/pierce skills (`pin`, `starfall`, `hook`): ray from caster along
       aim; truncate at the first solid voxel; only contacts before the hit
       count and visuals end at the wall. Hook's pull stops at solids.
     - Ground-targeted circles (`bola`, `arrowstorm`, `nova`, `hex`,
       `singularity`, `blackstar`, `eclipse`): travel ray from caster to the
       clicked point; if blocked, the impact occurs at the first solid voxel.
       Damage/status victims need a clear segment from impact to their body
       aim point. Self-cast uses the caster point.
     - Self-centred damaging skills (`quake`, `bulwark`, `earthshatter`): each
       enemy victim needs a clear segment from the caster at torso height.
       Friendly shield/buff/heal applications within radius stay unchanged.
     - Dashes/leaps/blinks (`vault`, `blink`, `leap`): still not blocked along
       the arc (they intentionally cross cover), but the landing must have
       body clearance and existing route/range rules. Pulls never drag a body
       into solid voxels.
   - **Rifleman**: camp and flag-battle tracing share the same ray helper
     (nearest hostile body hit versus nearest solid voxel), including crouch
     eye/hit heights; rifle tracers stop at the wall and show dust there.
   - **Light/scripted shots**: convert any direct-damage shot with a rendered
     projectile to the same rule; list any non-projectile scripted effect
     explicitly in code comments/tests rather than leaving it ambiguous.
3. Update `effects.js` and `camp-scene.js`:
   - use explicit shot endpoints/heights (with fallback for existing test shot
     shapes) so arcs/beams/waves/sparks terminate at the real impact;
   - keep wave rings following ground height; clip pierce contact marks at the
     ray endpoint.
4. Tests and acceptance:
   - Add deterministic tests for: tower cannot shoot through a tent/wall/tower;
     watchtower/spire shots stop at cover; Ember/Frost splash blocked around a
     corner; lane tower/creep/Rook attacks blocked; hero line skill stops at
     wall; circle skill impacts obstruction; self AoE does not hit through
     wall; pull stops at wall; leaps validate landing; visuals end at hit;
     target structures still take damage when targeted directly (own volume
     accepted); shooter's own model never blocks its shot.
   - Run `node catalog.mjs`, full `node --test`, and the quick/full balance
     suites as appropriate. Any changed balance baselines must be reviewed and
     tied to the intended LOS rule, not silently updated.

## Cross-cutting contracts

- **Determinism and purity**: `voxel-models.js`, `voxel-grid.js`,
  `voxel-world.js` and body/attack helpers must import no Three.js, DOM,
  timers, randomness or networking. All randomness comes from existing seeded
  generators. Queries use integer grid math and fixed tie rules. Server replay
  and snapshot/restore must produce identical tick results.
- **No persisted derived state**: voxel worlds, compiled volumes and caches
  live in WeakMaps/module caches keyed by run/catalog/map/layout version.
  Snapshots, checkpoints and save migration do not gain geometry fields; old
  saves rebuild from seed, map, catalog and existing tower/structure data.
- **Performance**: compile shapes once per model; build terrain tiles and
  volumes lazily; evict sector caches outside active/visible scope. DDA skips
  empty tiles using tile bounds. Avoid per-voxel allocation in hot loops;
  precompute model bounds and tile attachment lists. Acceptance budget: normal
  20 Hz simulation adds well under 1 ms per tick on the server test workload
  (target p95 increase ≤ ~0.5–1 ms), first-touch tile compile is small and
  cached, and active-sector collision memory stays modest (target ≤ ~16 MB with
  eviction). Add a repeatable headless benchmark script rather than relying on
  wall-clock assertions in unit tests.
- **Catalog/current-round rules**: cache keys include the active `rules` object
  (or a version), so catalog reloads never reuse stale tower geometry while an
  existing round keeps its old rules.
- **Future destruction hooks**: canonical per-tile volumes retain source
  identity/material data, support a sparse tile override/delta layer, expose
  `worldVersion`/tile dirty invalidation, and are separate from rendering
  batches. Later destruction can mutate the delta layer, rebuild affected tile
  meshes and invalidate navigation/ray caches without changing this collision
  API. Do not add speculative destruction state now.
- **Documentation**: update README controls/description only where visible
  behavior changes (e.g. cover and rifle obstruction wording). No lore/journal
  changes are needed because this adds no content.

## Main touchpoints

- New pure modules: `public/voxel-models.js`, `public/voxel-grid.js`,
  `public/voxel-world.js`; shared body/attack helpers alongside.
- `public/voxels.js`, `public/land.js`, `public/terrain.js`,
  `public/camp-scene.js`, `public/scene.js`, `public/ruins.js`: shared builders
  and render adapters.
- `public/camp-map.js`, `public/camp.js`, `public/camp-ai.js`,
  `public/camp-client.js`, `public/units.js`, `public/sim.js`,
  `public/pathing.js`, `public/actions.js`, `public/lane.js`, `public/ai.js`,
  `public/light.js`, `public/effects.js`, `public/world.js`.
- Tests: existing `voxel.test.mjs`, `last-light.test.mjs`, `camp.test.mjs`,
  `traversal.test.mjs`, `hero.test.mjs`, `kits.test.mjs`, `game.test.mjs`,
  `journey.test.mjs`, `ai.test.mjs`, `worldgen.test.mjs`, `camera.test.mjs`,
  plus a new `collision.test.mjs`/benchmark. Run `node catalog.mjs`, `node
  --test`, and the balance quick suite after relevant changes.
