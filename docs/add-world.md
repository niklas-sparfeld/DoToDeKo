# Adding a world

Read the [contribution rules](contributing.md) first. Write a short design note
in [docs/design](design/README.md) before making a branch playable. Start from
[The Greatwood](design/greatwood.md) for a full encounter and
[The Three Watches](design/three-watches.md) for a trade-based variation.

## From a destination to its first result

[Campaign creation](../campaign.mjs) resolves each destination in
`campaignBoardFor`. Keep that board local to the attempt. Choose a clock
and a result rule before adding state. See the [shared RTS boundaries](design/shared-rts.md).

- **Timed forest.** Follow [Forked Path](../public/forked-path.js). Register
  its preparation, clock and victory in [watch-defense](../public/watch-defense.js).
  The clock releases scheduled packets through [watch-waves](../public/watch-waves.js).
  `spawnForkedUnit` chooses an entry. [Simulation](../public/sim.js) uses
  `marchRaiders(g)` with `g.next`, charges breaches and resolves combat.
  The defense finishes after the last scheduled wave and survivor. Keep
  special weapons and effects local. Gathering Storm reuses these combat
  passes with its own round sequence.
- **Several objectives.** Run `node tools/check.mjs crossing.test.mjs` and
  follow the [executable crossing](../crossing.test.mjs). Its scheduled
  event opens a gap, spawns two columns and gives each a destination.
  [Maul](../public/maul.js) uses the same [field tick](../public/defense-field.js)
  with purchases, walking builders and life loss. It checks both keeps
  after the pass so simultaneous breaches can draw.
- **Persistent arrivals.** Follow the [caravan](../caravan.test.mjs) to wait
  at a destination, receive fire and issue a return order. Its guarded
  variant checks region entry by comparing the cart tile before and after
  movement. The nest and Maul both call `releaseDue(group, tick, spawn)`
  before marching. Keep `count`, `spawned`, `nextSpawnTick` and
  `unitGapTicks` on the source. Its destruction ends future releases. See the
  [composition plan](design/composable-worlds.md) for ownership and timing.

Call `tickDefenseField` once per active 20 Hz tick for a grouped defense.
Its `prepare` callback runs after construction timers and returns current
routes. After one march, `afterMovement(g, completed)` receives a possibly
empty batch of `{ unit, goal, final }` records in roster order. Return a Set of
unit references to remove before firing or return nothing to keep everyone.
A finished group member waits for new orders. Use the record's goal because
the current order may have advanced. After firing, `afterCombat(g, dead)`
receives detached casualties after splitting. The field
then compacts groups and ages effects. The caller advances
`g.tick` once. Store plain data, including any pending event tick, goals,
group queues and actor progress. Rebuild transient maps after restore.
The crossing round-trips a headless snapshot through JSON. Playable boards
also need strict destination and checkpoint validation.

For automatic targeting create one [weaponSight](../public/combat.js)
per scan with the shooter, side, reach and encounter target rules. It returns
a clear ray for eligible targets. Choose priority separately. See
[tower-fire](../public/tower-fire.js) for immediate fire or
[hero hold](../public/sim.js) for a fresh ray after windup. Supply special
forest attacks through the defense's weapons. For new movement costs,
start with [movement profiles](../public/movement.js) and
[navigation](../public/navigation.js). Check both [route planning](../public/pathing.js)
and [movement](../public/march.js) against the same edges.

For a unit that splits on death, set `split` on its enemy definition.
[Casualty processing](../public/casualties.js) detaches victims in roster
order and appends the children before scoring. The default uses `g.serial`
and inherits side and march progress. For custom scaling or launch credit,
supply `spawnChild(g, parent, type)` to the field. Append and return one
child per call. Keep orders valid until `afterCombat` finishes. Count leaks
during arrival processing and leave bounties and victory to the scenario.

## Orders and layout changes

Use [defenseState and defenseGoal](../public/defense-routes.js) to resolve a
builder's team route and keep. Selection groups remain client shortcuts.
For several keeps, follow [Maul](../public/maul.js) and the
[traversal example](../traversal.test.mjs). Initialize
`g.commandGroups = createCommandGroups()` from [command-groups](../public/command-groups.js).
Give each builder a solo queue with `assignGroup(g, [h])` and read it with
`orderQueue(g, h)`. Put marchers in `g.units` and submit
`orderMarch(g, side, ids, goalTile, routes)` with the authorized side and
one or more unit IDs. Check the return value before committing a spawn.
Pass `{ append: true }` as the last argument to queue another leg, or use
a null goal without append to stop. Read each destination with
`marchGoal(g, u)` and call `compactGroups(g)` after removals. Include group
validation in the scenario's save contract as Maul does.

Keep allegiance separate from the destination.
Give [planDefenseRoutes](../public/defense-routes.js) the proposed layout
and each goal with its entrances and incoming marchers. Reject the entire
proposal on any error. [placementRoutes](../public/construction.js) also
checks builder access for single-goal edits.

Replan on terrain or layout changes. Commit the proposed layout and all
accepted route arrays together. Live Maul's closed divider isolates edits
to one keep. On shared ground check every affected objective.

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

- Give the branch a stable ID in its map owner, for example `GREATWOOD_ID` in
  `greatwood-map.js`, and keep any internal state version in that branch's meta
  object. The exported `isGreatwood`/`isThreeWatches` predicate checks the
  branch ID. Never infer a branch from `area`, `mode`, display name or map
  width. All five forests use the single compact 47×117 layout generated from
  the shared source maps; do not add a second playable layout or mixed-revision
  selection path.
- Keep world identity, aliases and progress in `modes.js` (`findWorld`,
  `worldDefFor`, `worldProgressionIndex`). Read `rules.worlds` and
  `rules.progression` live on each call so catalog reloads stay current.
- New content is a campaign destination in `public/campaign.js`, unlocked by
  its predecessor and launched from the map with an independent local board.
  `campaignBoardFor` and the lifecycle owner create it with `standalone:
  <destination>`; no predecessor sectors, nested `savedCamp` parent or
  connected Camp travel are stored. Keep gameplay inside the current land and
  intra-world movement. Map, suspend, resume, retry, result and replay belong
  to the campaign lifecycle in `server.mjs` and `campaign.mjs`.
- The continuous Camp road, gate walking, parent snapshots, predecessor sector
  growth and coordinate remapping are retired. Use `tests/forest.mjs`'s direct
  `freshEncounter` standalone setup or real campaign map commands. Do not build
  new destinations on retired travel paths.

## Geometry, terrain and visibility

- Own the map generator in its map module. It must be deterministic from the
  seed, validate its entries, keep and connected routes, and stay independent of
  game state. Simulation modules must not import browser, Three.js or network
  APIs.
- Reuse the shared board geometry in [world.js](../public/world.js):
  `boardHeight(g)`, `boardTiles(g)`, `boardRow(g, i)`, `position(unit, g)`,
  `fieldTile`, `worldCell`, `mapAt`, `treeAt`, `buildableAt` and `sectorStart`/`sectorEnd`.
  Pass the board to row and position queries. Width alone only gives the
  stride. Rectangular boards supply `g.height`. Sector boards omit it and
  may have wrapped exploration rows. Use `worldCell(g, a, b)` for picking.
  Lower-level `fieldCell` takes the raw width and optional height.
  Use `g.width` for tile IDs. Test the campaign destination and any supported
  Endless variant independently. Register forest constructors once in
  `state.js` and use `forest-validation.js` for shared four-way road distances
  and clearing checks. Keep world-specific requirements in the map module.
  Destinations are isolated local boards; do not add cross-sector remapping.
- Generate static construction restrictions in the layout's `unbuildable`
  mask, indexed by local tile. Finalize it after terrain and lane generation
  or layout compaction. Keep live trees, side ownership and changing objectives
  in `world.js`/`buildableAt`. Placement still validates routes and occupancy.
  Exploration belongs to
  `explore.js` (`isExplored`, `isHidden`, `isVisible`). Explored forest ground
  stays revealed permanently; derive discovery masks outside saved state and
  keep any sight mask mirrored to discovery. Pathing, scene, minimap and world
  overview consume these shared queries instead of duplicating terrain or fog
  rules.
- For temporary or per-team sight, use [observation.js](../public/observation.js)
  and the [two-team example](../tests/observation.mjs). Assign seats to view
  indices in `g.observation`. Call `setVisibility` when the world changes phase
  or a region changes hands. Freeze before accepting new orders. Use
  `{ layers: ['units'] }` to keep landscape and buildings live during planning.
  Keep simulation checks on the live board. See [observer rules and limits](design/composable-worlds.md#world-controlled-visibility).

## Checkpoints, saves and rules

- Destination checkpoints hold only the encounter wave start and stay with its
  suspended or defeated attempt; victory records and unlocks live in the party
  campaign record. Save and restore through `checkpoints.js`, the destination
  lifecycle owner, `save-validation.js`, `save-normalize.js` and
  `campaign.mjs`; `state.js` remains the public facade. Format 5 is the only
  current campaign envelope. Validate the whole file and every nested checkpoint
  before writing; reject incompatible, corrupt, partial, older or future files
  without resetting, converting or backing them up automatically.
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

Using the existing mechanics for another destination should mainly add its
configuration, design note, map/rule module if new, lifecycle owner, campaign
catalog entry, German keys, index row and tests. Reuse `world.js` geometry,
`explore.js` visibility, `building-slots.js`, `expedition.js`,
`watch-trades.js`, `freshCampaignBoard` and the campaign fixtures; keep
unavoidable shared edits small and listed in the batch result rather than
hiding dependencies behind a registry.
