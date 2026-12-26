# Exploration and hidden forest trails

Status: implemented lightweight pass. Captured: 2026-12-17.

## Idea

Replace the post-frontier team relic pick with optional exploration. Forest
sectors grow wider in playable **feel** through two narrow, meandering trails
above and below the road. Fog of war hides both the trails and their glades,
so nobody is told where they are or what is inside until a builder or hero
walks close enough.

Leaving the defenses is the cost. A run to a deep glade and back takes several
seconds of walking away from the fight, during which the party is one
defender shorter. The trails reuse the existing forest bands instead of
spending a lot of new map on dead space, and the glades stay far enough from
the lane and keep that the choice feels like an investment.

## Playable rules

- Each ordinary wooded sector grows two trails deterministically from the run
  seed, one north and one south. This includes Mosswood Pass and later forest
  sectors, the Old Foundry (later ravine sectors) and the Sunken Road. The
  opening Ravine, Timberwatch and the scripted Last Light sites stay without
  side trails so the mechanic still arrives after the early lessons.
- The trails start at a break in the treeline connected to the keep and end in
  a hidden glade near the far edge of the sector. Forest trailheads near the
  winding bypasses are kept clear as before.
- The wild bands (top and bottom ten rows outside the visible board) are under
  fog until active party members reveal them. The mini-map, voxel overview and
  battlefield hide unrevealed tiles.
- Walking into a glade opens one surprise cache. There is no reward modal and
  no frontier announcement; a small toast reports what was found.
- Caches contain a permanent team buff, a physical item, or a common lesser
  find such as a handful of gold from `config/exploration.json`. Buffs use the
  existing run stat hooks (`build`, `strike`, `coin`, `vision`, `range`).
  Found items lie on the ground at the glade and are picked up by a hero
  walking over them; see [inventory](inventory.md). Optional treasure `weight`
  makes lesser finds more frequent than rare buffs and items.
- Found caches and explored fog are saved in `g.exploration` and included in
  journey checkpoints. Old saves that still have `relics` migrate their counts
  into equivalent exploration buffs and lose the old modal reward.

## Later iteration: jungle monsters

The glades are intentionally quiet for now. A later branch can place a jungle
monster in some glades: reaching the glade reveals the encounter instead of
immediately granting the cache, and beating it needs the right hero
combination or kit. Keep the first pass free of combat so exploration stays
about timing and attention, not another mandatory fight.

## Code touchpoints

- `public/world.js`: deterministic trail/glade carving, which wooded sectors
  carry side trails, and the wild fog mask.
- `public/explore.js`: fog bitsets, vision reveals, cache selection, buffs and
  item unlocking, legacy relic migration.
- `public/sim.js`: one exploration update per tick after walking.
- `public/checkpoints.js`, `public/save-validation.js`, `public/save-normalize.js`: checkpoint storage, save validation and old-save normalization; `public/state.js` orchestrates snapshot restore.
- `public/art.js`, `public/mapart.js`: fog canopies and hidden minimap tiles.
- `config/exploration.json`: tune sight radius, buffs and hidden items.
- Tests: `explore.test.mjs`, `worldgen.test.mjs`, `content.test.mjs`.
