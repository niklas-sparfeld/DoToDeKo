# Adding a world

Read the [contribution rules](contributing.md) first. Write a short design note
in [docs/design](design/README.md) before making a branch playable. Start from
[The Greatwood](design/greatwood.md) for a full encounter and
[The Three Watches](design/three-watches.md) for a trade-based variation.

## Data-only or new mechanic?

1. **Data-only world.** If an existing board, encounter and rule set already
   teaches the idea, add the route entry instead of new simulation code:
   - Add the world to [worlds.json](../config/worlds.json) with a stable `id`,
     `name` matching the progression row, `act`, `world`, `area`, `depth`,
     `progressionIndex`, description, aliases and `blueprint` flag.
   - Add the matching row to [progression.json](../config/progression.json):
     title, short practical hint, reward/site where displayed, `characters`,
     and tower/level/scale pacing when it is a builder-only land.
   - Add the German copy under the stable content IDs in
     [public/locales/de](../public/locales/de/) (merged by
     [de.js](../public/locales/de.js)). Dynamic labels and hints use those IDs,
     never array positions or English prose.
   - Run `node catalog.mjs`, then the content, i18n, discovery, game and journey
     checks from the [development index](development.md).
2. **New mechanic or board.** Keep the design note and add simulation code and
   independent behavior tests. Introduce one mechanic where the land teaches it,
   gate it with progression data, and record the new owner in the development
   index. Do not bend an older land to teach a later mechanic.

## Identity and Camp access

- Give the branch a stable ID and version in its map owner, for example
  `GREATWOOD_ID`/`GREATWOOD_VERSION` in `greatwood-map.js` and
  `THREE_WATCHES_ID`/`THREE_WATCHES_VERSION` in `three-watches-map.js`. The
  exported `isGreatwood`/`isThreeWatches` predicate checks both the branch ID and
  its saved version. Never infer a branch from `area`, `mode`, display name or
  map width.
- Keep world identity, aliases and progress in `modes.js` (`findWorld`,
  `worldDefFor`, `worldProgressionIndex`). Read `rules.worlds` and
  `rules.progression` live on each call so catalog reloads stay current.
- Branches leave from Camp and return to Camp through the existing
  `command-world.js` Camp actions. `enter*`/`leave*`/`fresh*` live in the branch
  lifecycle owner; `forest-state.js` shares only Camp snapshot
  stripping, parking and parked-game installation. An outing must not clear a
  sibling branch's parked game, checkpoint or Camp fields. Use
  `legalCamp`/`campDeparture` from `tests/forest.mjs` when testing the real gate;
  `freshEncounter` is only a direct encounter fixture.

## Geometry, terrain and visibility

- Own the map generator in its map module. It must be deterministic from the
  seed, validate its entries, keep and connected routes, and stay independent of
  game state. Simulation modules must not import browser, Three.js or network
  APIs.
- Reuse the shared board geometry in [world.js](../public/world.js):
  `isForestBoard`, `isForestMap`, `boardHeight`, `boardTiles`, `boardRow`,
  `greatwoodLocal`/`greatwoodGlobal`/`activeForestTile`, `fieldTile`,
  `worldCell`, `mapAt`, `treeAt`, `buildableAt` and `sectorStart`/`sectorEnd`.
  Use `g.width` for tile IDs and test both a standalone board and a continuous
  Journey/Endless shape when the branch supports them.
- Put northward expansion and coordinate remapping in `continuation.js` plus
  `world.js`'s continuation map; preserve earlier sectors and stored positions.
- Terrain permissions belong to `world.js`/`buildableAt` and exploration to
  `explore.js` (`isExplored`, `isHidden`, `isVisible`). Explored forest ground
  stays revealed permanently; derive discovery masks outside saved state and
  keep any sight mask mirrored to discovery. Pathing, scene, minimap and world
  overview consume these shared queries instead of duplicating terrain or fog
  rules.

## Checkpoints, saves and rules

- Branch checkpoints hold only the battlefield wave start. Save and restore
  through `checkpoints.js`, `greatwood-lifecycle.js`/`three-watches-lifecycle.js`,
  `save-validation.js` and `save-normalize.js`; `state.js` remains the public
  facade. Keep old payloads normalizable, preserve the save envelope and bump
  `STATE_VERSION` only for a breaking envelope change with its single predecessor
  converter.
- Put role and tower availability in [expedition.js](../public/expedition.js),
  trade restrictions and aura/coverage queries in
  [watch-trades.js](../public/watch-trades.js), slot scope and totals in
  [building-slots.js](../public/building-slots.js), and wave selection/tuning
  in [config.js](../public/config.js) plus the branch owner's plain-data state.
  Keep per-run locked tuning, schedule and exceptions explicit in the branch
  state; never store functions in serialized state.
- Share a definition only when two concrete consumers need it. Companions and
  balance runners must call the same role, tower and rule queries as the game
  (`availableCharacters`, `towerLimit`, `towerAllowed`, `levelLimit`, trade
  lookups and `buildingSlotUsage`), not their own copies.

## Presentation and checks

- Route branch titles through `areaName`/`content.world.<id>` and add any new
  labels or notices to the German dictionaries. Keep instructions short and
  practical. Update HUD, minimap, overview and scene markers through the existing
  world queries and translations.
- Add the live index row(s) in [development.md](development.md) on the same
  change. Run the focused family plus content, construction, roster, traversal,
  endless, mapart, voxel, companion and server checks as applicable; follow the
  [balance workflow](balance-simulation.md) for simulation/tuning changes and
  [desktop two-tab checks](development.md#browser-checks) for shared
  construction, slot counters, terrain, departure and reconnect.

## Sibling road example

Using the existing mechanics for another Camp road should mainly add its
configuration, design note, map/rule module if new, lifecycle owner, German
keys, index row and tests. Reuse `world.js` geometry, `explore.js` visibility,
`building-slots.js`, `expedition.js`, `watch-trades.js`, `forest-state.js` and
the forest fixtures; keep unavoidable shared edits small and listed in the
batch result rather than hiding dependencies behind a registry.
