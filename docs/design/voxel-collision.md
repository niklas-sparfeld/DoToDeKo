# Voxel-authoritative collision and projectiles

**Implemented · 2026-12-18.** Iterations 1a through 3 are playable. Sparse
destruction and editable terrain remain future work.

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
- **2 · Implemented.** Overhead walkers, route previews and placement checks
  share voxel clearance. Restoring a run rebuilds routes and corrects embedded
  walkers and blocked destinations.
- **3 · Implemented.** Towers, lane combat, Riflemen and damaging skills
  resolve cover and structure ownership at impact. Visuals use those endpoints.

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
Overhead movement and lane pulls use segment sweeps. Impact normals,
version tokens and sparse edits remain future work.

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

The query surface spans `voxel-world.js`, `navigation.js` and
`attack-ray.js`. Coordinates use horizontal axes `a` and `b` and height `z`.

```js
topAt(g, a, b, radius, head)
raycast(g, from, to, query)
attackRay(g, attacker, target)
hasLineOfSight(g, from, to, target)
moveBody(g, fighter, da, db, z, radius, height)
sweep(g, paths, a, b, u, v)
```

The optional ray query excludes a live shooter by identity and reports the
first obstructing building or landmark in `owner`. Unowned cover and terrain
win ties. The numeric result remains a segment fraction or Infinity. No
owner reference is written to a shot or save.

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

### Implemented rules

- `navigation.js` projects occupied columns onto the walking plane and merges
  matching runs into rectangles. Overhead walkers have an eight-voxel square
  footprint and twenty voxels of height. They follow terrain, including
  ravine banks, and step over the lowest eight voxels of scenery. A sweep
  expands each rectangle by four voxels and allows tangential contact.
  Riflemen keep their separate jump, crouch and ceiling rules.
- The graph keeps whole-tile reservations for trees, discovery sites, lane
  structures and solid towers. Players cross runes between their posts.
  Raiders avoid every tower when a road is open, respect raised barricades,
  and attack the blocking tower if barricades seal every route.
  Partially open tiles must admit both the centre and the connecting edge.
  Movement also checks shortcuts, precise clicks, forced pulls and landings.
- Candidate layouts use the finished tower geometry, including during
  construction. Walk routes cache the layout, catalog, exploration and world
  inputs. The cache and collision volumes stay out of saves. Ghost orders wait
  for bodies to clear the site. A builder standing on its edge steps away.
- `ruin-model.js` supplies the three discovery meshes. `ruin-volume.js`
  voxelizes their oriented beams, boxes, stones and faceted cylinders into
  local templates, then shifts the columns to each site's foundation.
  The rendered positions, normals, UVs and colours matched the previous
  meshes exactly. The discovery reservation remains wider than some walls.
- Static Last Light equipment, roadside fences, stumps and trail lanterns
  share model definitions. Moving details and flags remain visual. The rock
  portal leaves the entrance open. Characters operate solid devices from
  nearby ground. Lane troops spawn clear of the Nexus. Verge crowns are
  trimmed, lanterns shifted and gaps left in fences to preserve crossings.

### Verification

`navigation.test.mjs` checks rune previews and clicks, lane pulls, save
repair, ruin impacts and sector shifts. It walks the graph through ten
reveals on three seeds. A separate audit of seeds 0–31 checked open centres,
edges, glades, devices and raider routes. The dense Journey benchmark retained
14.88 MiB with tile first-touch p95 of 0.403 ms. A cold discovery touch took
42.3 ms, close to the 50 ms tick budget. Warm camp p95 was 0.784 ms.

Against 1b, all 36 full-suite lane matches still won. Team Rowan slowed from
1m23s to 2m04s and solo Vela from 1m30s to 1m42s. The other four lane profiles
finished faster. All 18 full Journey runs timed out at frontier six in both
versions. The quick Journey scenarios cover earlier progression. Balance
parameters and baselines remain unchanged.

## Iteration 3 — Projectile and line-of-sight rules

### Implemented rules

- A tower fires at the first eligible target with a clear ray. A Watchtower
  shoots from torso height above its deck. Rune and Spire origins track the
  flame and crystal as the model upgrades. A lane tower fires from its
  parapet and the ferry crew fires above the barrel. A ray that reaches the
  intended structure first hits its surface. Other structures block it.
- A blocked hero or builder attack spends its cooldown and misses. Raiders
  need sight to engage. Lane fighters skip blocked targets. Riflemen compare
  the nearest hostile body entry with the terrain and scenery trace, with
  crouching affecting both eye and body heights.
- Piercing shots travel horizontally at caster height. Contacts stop at the
  first solid and check sideways clearance across the beam width. Circle
  casts travel toward torso height over the selected ground. A blocked burst
  starts just outside the incident face to avoid rounding into the wall.
  Damage, debuffs and pulls require exposure, including tower splash and
  self-centred attacks. Rook checks cover again when a windup ends.
- Watch Grenades bounce off the same voxel volumes and check exposure at
  the burst; cover blocks damage. Trip Mines check contact and share road
  displacement with pulls.
  Friendly buffs, shields and healing keep their radius rules. Leaps, blinks
  and vaults cross cover and check the landing and its burst. Road pulls
  sweep each route segment. Lane pulls sweep directly. Breaches, shutter
  deadlines and failed pins cost hearts independently of projectile rules.
- Shots retain horizontal coordinates plus absolute `fromZ` and `targetZ`
  where applicable. Old shots fall back to terrain-relative heights. Rings
  follow terrain and pierce marks use fractions of the clipped beam. Rifle
  misses produce dust only on solid contact.

### Verification

`attack-ray.test.mjs` covers ownership, target selection, splash, missed
basics, saved visual endpoints, skills, movement exceptions and Rook.
On the development host, `collision-bench.mjs` measured 24 towers against
32 stationary raiders at 0.394 ms p95 per tick, up from 0.025 ms on ced1f02.
Timberwatch p95 changed from 0.568 to 0.559 ms. Retained Journey geometry
measured 14.89 MiB. A cold tile took 45 ms and exceeded 50 ms during a
concurrent balance run, so initial compilation can still delay a tick.

The 20-match quick suite won all six early Journey and six lane runs. The
162-match full comparison with ced1f02 kept every scenario's win rate.
All 36 lane matches won. Solo Rowan went from 1m48s to 3m17s and solo Bram
from 3m26s to 1m51s as cover changed which attacks and skills connected.
The 18 longer Journey runs still timed out at frontier six. No catalog
values or balance baselines changed.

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
