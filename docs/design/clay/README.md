# Optional clay rendering

**Knetoptik** is available under **Einstellungen → Allgemein → Grafik** and
defaults on. The browser applies the choice on the next battlefield frame.

[Verification](verification.md) records the live captures and timing runs.

## Visual target

[Approved clay view](clay.jpg) · [Close-up](detail.jpg) ·
[Before roof smoothing](steps.jpg) · [Voxel comparison](voxels.jpg)

![Pressed clay with continuous roofs](detail.jpg)

These are captures from a disposable viewer. The approved look combines
muted pigments, diffuse light, small irregularities, shallow finger impressions
and continuous inclines. Preserve Bramblewatch's camera, motion, backgrounds,
fog, HUD and readability. The viewer controls, cutaway base and studio backdrop
belong only to the study. Use existing Three.js and local assets. No runtime
dependency, video pipeline or second renderer is needed.

For a matching model test, the viewer sampled Ravine depth 1, seed 42,
columns 23–30 and rows 5–14. It placed tower type/level pairs 0/2 at (24,8),
1/1 at (26,8), 3/2 at (28,8) and 2/2 at (26,12), with guards and a mage for
scale. Coordinates are zero-based. This was a staged crop with simplified
ground. Use the actual game for sign-off, including normal terrain and fog.
Compare the existing live renderer against itself with the setting off.
The viewer's voxel screenshot shares experimental lighting.

## Contract

- Add one checkbox **Knetoptik** under **Einstellungen → Allgemein → Grafik**.
  Suggested help text is “Weiche Kanten und matte Oberflächen wie aus Knete.”
  Default on for new and existing browsers with no valid preference. An explicit
  off survives reopening settings, reconnecting, reloading and starting a new run.
  Apply immediately in either direction without reconnecting or resetting the
  camera, selection, placement, controls or world. Keep pressure and slope
  tuning internal. Off restores the existing rendering path including lighting.
- All logical voxels stay exact. Preserve box emissions used by blueprints,
  collision, LOS, weapon traces, placement, navigation, heights, structural
  damage, excavation, picking and saves. No simulation, catalog, protocol,
  server or shared RNG changes. Never raycast against the decorative slope
  for gameplay. Keep doors, gaps, weapon openings and build limits legible.
- Cover Journey, Camp, Endless, Sprengplatz and first-person views. Include
  terrain, foliage, friendly buildings and units, ruins, equipment and items.
  Hostile units and siege structures use voxel geometry and their base
  materials. Riflemen keep their team-relative style during death animations.
  Preserve team colors, skin distinctions, damage states and fog.
  Keep grids, build ghosts, targeting rings, outlines, effects, labels and
  HUD in their existing visual language. Retain both building counters.

## Renderer ownership

- `graphics-settings.js` owns the browser-local boolean. `art.js` provides it
  to the existing battlefield. `scene.js` applies switches at a frame boundary,
  rebinds cached surfaces, and refreshes the shadow map. Shader failure returns
  the renderer to voxels for the life of the page and retains the preference.
- `clay-material.js` stores pigment and its periodic gradients together in
  a mipmapped volume. Static terrain samples map coordinates and moving
  parts sample local coordinates. Interpolating slopes keeps the finish
  stable under subpixel motion. Fingerprints affect only pigment and
  fade with distance. Software rendering skips the prints and streaks.
- `land.js` separates height-field vertices from decorations. The terrain
  worker supplies shared slopes for shallow turf steps in both detail levels.
  Merged quads keep their original silhouettes. `clay-soil.js` instead meshes
  excavated range soil as a continuous surface, sampling across tile and
  chunk corners. `range-tone.js` owns the deterministic grass and earth
  pigment fields shared with voxel range ground, so style switches and chunk
  seams keep the same variation. Keep rigid cuts on their own occupied-face
  path, even where they meet the soil. All gameplay heights stay voxel-exact.
- `voxels.js` reuses the three face vertices at each box corner to bevel
  foliage, stones and exposed bank rims. `land.js` marks the drop sides.
  `terrain-lod.js` prepares the connecting triangles on unpack and counts
  them in the cache. Switching restores exact coordinates from the untouched
  face axes and changes the draw range without reallocating the mesh.
- `clay-geometry.js` builds model bevels and the continuous hipped roofs used
  by the keep and spire. The shared voxel emitter retains its original boxes
  and metadata for gameplay and for build ghosts. Arrangements of steps and
  trim stay authored. Curved bevels shrink near trim and stop at contact strips.
  Contact shading is baked into vertex colors when the model is cached.
- Terrain and destruction workers serialize style-neutral data. Terrain LODs
  identify the keep for the shared model cache. Range replies retain their
  occupied-face geometry and are bound to the current style at installation.
  Existing owner revisions and the active job guard keep superseded replies
  from replacing current surfaces. Geometry never crosses a cut to smooth it.

## Original implementation plan

### 1. Establish a baseline and the switch

Capture fixed desktop views and performance runs before edits. In
`public/index.html`, use the existing general settings panel and toggle pattern.
Populate it in `public/client-settings.js` alongside audio and bind changes
in `public/client.js` near `soundMuted`. Follow existing German localization
and keyboard focus conventions. Read a dedicated local preference before
first draw. Parse an explicit boolean, catch blocked reads and writes, and
keep the current choice in memory if persistence fails. Never send it to peers.

`public/art.js` creates the renderer via `battlefield` in `public/scene.js`.
Have that renderer observe the current preference and apply changes at a
frame boundary. Keep one canvas and WebGL context. Isolate style-specific
materials, lighting and geometry. Keep off free of clay shader work and
subdivision. Test the switch and cache boundary before adding geometry.

### 2. Establish the material on existing geometry

Start with reusable vertex-color materials. Inspect the lit and prelit
woodland paths separately to avoid lighting baked colors twice. Preserve
fog, trail relighting, shadow updates, special ruin materials and existing
software rendering limits. Use warm directional light, diffuse fill, soft
contact shading and very low gloss. Avoid crushing dark wood or bleaching
gold. Test at gameplay zoom before judging close-ups.

The prototype used the following starting points. Adjust to the game's light
and scale using the images above.

- Mix linear RGB about 17% toward luminance and lightly tint toward warm cream.
  Roughness was near 1. Reduce this color shift for gameplay accents. Use a
  stable small variation per physical piece. Adjacent ground should share a
  continuous field across tiles and chunk boundaries.
- The study used 10 model voxels per shader coordinate unit. Bramblewatch
  uses 32 voxels per tile. Convert scales once. Anchor marks to the surface
  in object space for moving models and continuous map coordinates for terrain.
  Rotating the camera, moving limbs and rebuilding chunks must not slide or
  reshuffle the marks.
- For broad presses, hash spatial cells into offset, orientation and depth.
  Use an elliptical depression with a smooth falloff. The study combined
  three offset fields at frequencies 0.32, 0.49 and 0.26 in study coordinates.
  Perturb shading normals with the height gradient. Add faint curved ridges
  within some presses, fine grain and subtle uneven pigment. Fade ridges with
  derivatives before they alias. Drop fine detail at distance. Keep the
  silhouette independent of the finger marks. Budget the shader against
  measured frame times before layering noise everywhere.

### 3. Shape exposed edges and continuous slopes

Start with the spire and keep together. `public/voxel-models.js` already
has a shared `roof` emitter and varies light per course. Use its base pigment
and dimensions before shading. Preserve every original emitted box and its
metadata for nonvisual consumers. A renderer-only emitter hook can substitute
the clay roof for the stepped courses and their tiny shingle boxes. Keep the
contrasting beam, finial, flag and separate towers. Verify that shared model
consumers still receive the identical ordered solids. Avoid scanning every
pair of boxes in a world or guessing by final RGB.

Construct a continuous pitched surface from the eave to the cap, with gently
rounded rectangular sections and softened corner ridges. Join corresponding
vertices, preserve winding and smooth normals across the slope. Close visible
ends. Keep the original footprint and height, following the step centers
within the local step envelope. Interpolate shading along the slope. Check
all four roofs in the reference from above, behind and at eye level.
No floating shingles, dark stripes, missing undersides or disconnected caps.

For other repeated shapes, first identify a second real use before extracting
a generic detector. A safe candidate is at least three touching courses of
one material with consistent rise, aligned faces and a regular inward run.
Allow shading variation. Stop at a gap, direction change, different material,
explicit trim or damage. Preserve isolated ledges, distinct stairs, walkable
steps, road banks, cover and cliff breaks. Color alone never authorizes filling
a gap. Keep narrow details like window frames crisp.

For `public/voxels.js` Batch geometry, round convex, exposed edges selectively.
Use local neighbor coverage or authored boundaries before beveling. Split
partial contacts where needed and keep shared edges flush. Avoid rounded
seams on tiled ground, stacked walls or adjoining blocks. Bound radii by local
thickness. Prefer cheap normal changes at distance and limited extra vertices
on prominent silhouettes. Cache geometry per model, level, branch and style.
Preserve batching, model scale, animated joints and upgrade distinctions.

### 4. Integrate terrain, damage and live switching

- Trace `public/land.js`, `terrain-lod.js`, `terrain-worker.js` and the terrain
  cache in `scene.js`. Carry style through jobs only where geometry depends
  on it. Keep packed meshes, byte accounting, coarse fallback, turf-only
  updates, shared geometry and LOD transitions. Match boundary heights and
  normals across chunks. Preserve exploration tint on every LOD.
- Trace `structure-mesh.js`, `range-mesh-worker.js`, `range-ground.js` and
  both the worker and synchronous replacement paths in `scene.js`. A damaged
  roof must expose the actual cut immediately. Retire the intact slope over
  the affected run and use occupied faces there. Preserve cut material,
  cracks, scorch and debris. Never bridge a hole or remove unrelated roofs.
  Rebuild only affected regions and neighbors whose exposed faces changed.
- On style change, invalidate style-dependent pooled meshes, sector groups,
  materials and shadow caches. Reject late terrain and damage results using
  the current style generation alongside existing revision checks. Release
  obsolete resources once, respecting shared geometry. Avoid a full-world
  rebuild every frame. Verify repeated switches during movement and damage.
  Handle shader failure by keeping the original renderer usable without
  overwriting the user's saved choice.

### 5. Verify before publishing

1. Extend `settings.test.mjs`, `client-startup.test.mjs` and relevant i18n
   coverage for first draw, persisted false, malformed or unavailable storage,
   keyboard toggling and immediate changes. In `voxel.test.mjs`, test positive
   roof cases, contrasting trim, isolated steps, partial joins, finite normals,
   intact silhouettes and deterministic rebuilds. Compare original voxel
   emission and hit results with both preferences.
2. Exercise `terrain-lod.test.mjs`, `destruction.test.mjs`,
   `destruction-range.test.mjs` and `destruction-excavation.test.mjs` for
   boundary cuts, stale jobs, fallback and switching after damage. Keep
   collision, rifle, roster and projection coverage passing. Run the full
   repository check per AGENTS.md.
3. Follow [desktop and two-tab checks](../../development.md#browser-checks).
   Use separate browser profiles for opposite preferences. Compare the same
   target, path, shot, breach, excavation and resulting state. Test an upgrade,
   placement preview, travel, reload, camera zoom, first-person aim and dense
   waves. Verify both building counters beside gold in a running world.
   Inspect close and overhead captures in both styles for seams, shimmer,
   clipping, disappearing cover and lost team colors.
4. Use the [client performance instructions](../../development.md) and
   `tools/client.mjs`. Compare baseline, off and on sequentially on the same
   desktop and browser. Seed the preference before navigation in the harness
   and verify which style actually rendered. Cover `forest`, `watches`,
   `camera`, `camp`, `rockets` and `trees`. Report frame gaps, p95, mesh
   latency, draw calls, triangles and memory after repeated toggles. Keep
   existing limits and workload assertions. Investigate regressions against
   baseline, especially repeated tree impacts. Reduce distant detail first
   if needed. No per-frame remeshing or unbounded cache growth.
5. Deliver paired screenshots, measurements, tests and remaining limitations
   with the implementation. Update the development index for new ownership
   and move this plan out of pending when verified. Publish passing work
   using the repository workflow.
