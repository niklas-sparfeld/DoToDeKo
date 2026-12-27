# Batch 4 result — world integration

Date: 2026-12-27. Base revision: `780d810`. Implementation commits: `581db89`
(shared world queries, slots, towers and visibility) and `4443050` (simulation
tick extraction), followed by the test and guide commit. Concurrent Batch 5
commits sit on the same line; no production behavior, tuning, route, save
envelope, network command or dependency changed.

## What landed

- **World identity and board queries.** `modes.js` owns
  `worldProgressionIndex` alongside `worldDefFor`; `expedition.js` uses both
  instead of re-reading `worlds.json` by branch ID. `areaName` resolves branch
  titles through the world definition, and HUD, defeat and approach copy stop
  repeating branch names. Combined branch checks now use `isForestBoard`;
  `world.js` adds `isForestMap` for generated maps and `boardRow` for plain
  forest rows, consumed by pathing, mapart, landing models, terrain and voxel
  static terrain. Continuation and lifecycle code uses the branch ID constants.
- **Rule and tower ownership.** `building-slots.js` owns `isAct1`,
  `act1SlotsFor`, `act1Battlefield` and the canonical `threeWatchesSlotTotal`;
  `act1.js` and `three-watches.js` re-export them and
  `buildingSlotScope`/`partyBuildingCap` read the same totals. `watch-trades.js`
  owns `tradeTowerAllowed` and `tradeTowerIndices`; `expedition.js` keeps only
  the role/tower facade over them and uses `ordinaryTowerCount`. Trade IDs come
  from `WATCH_TRADE_IDS` in save validation and Three Watches normalization.
  `greatwoodWaves`/`threeWatchesWaves` now alias `config.js`'s `waves`, the
  single catalog-driven wave query. Per-run tuning, Greatwood fog/siege/respawn
  and Three Watches trade/aura/clock rules stay explicit.
- **Simulation tick.** `sim.step` is now a 46-line ordered sequence of named
  calls, down from 306 lines. Helpers beside it own Three Watches' opening
  clock, approach arrival, planning per branch, ruins resolution, wave
  spawning, raider movement and breaches, raider attacks, broken-tower cleanup,
  Rook completion, light phases, Greatwood resolution, Three Watches combat end
  and final victory/defeat/next-wave transitions. Early returns still propagate
  in the same order.
- **Shared visibility.** `explore.js` has one forest mask helper used by
  `isExplored`, `isHidden`, `isVisible` and `revealedTiles` for both forests.
  Render, minimap, overview, selection and simulation visibility checks use the
  shared predicates; simulation still has no rendering imports. Companions and
  balance runners were checked to use `availableCharacters`, `towerLimit`,
  `towerAllowed`, `levelLimit`, slot usage and trade helpers rather than local
  copies.
- **Guide.** `docs/add-world.md` covers design notes, stable identity/version,
  Camp access, geometry, visibility, saves/checkpoints, subsystem-owned rules,
  German copy, presentation, AI and checks, separating data-only worlds from
  new mechanics. `docs/development.md` links it and records the new ownership.

## Verification

- **Tick-by-tick preservation.** Before/after SHA-256 hashes of the full game
  state at every tick matched for 11 fixed-seed scenarios over 360 ticks each
  (standalone and Endless Greatwood and Three Watches, Journey ravine/practice,
  Journey forest, Endless forest, Sunken Road, Rime Cut, Rook). A second
  comparison of `581db89` against `4443050` covered Greatwood approach arrival,
  siege victory and defeat, Three Watches victory and defeat, and 500 opening
  ticks; every tick matched, including checkpoint snapshots.
- **Focused checks.** The combined run of content, expedition, Journey, both
  forest families, construction, roster, traversal, Endless, mapart, voxel,
  companion and related feature suites passed 267/267 tests in 81.5s. New
  behavior checks in `discovery.test.mjs` and `three-watches-map.test.mjs`
  cover progression-row lookup and shared forest geometry. `node catalog.mjs`
  and `node tools/check.mjs` (full suite) passed before deployment.
- **Balance.** `node tools/check.mjs balance --suite quick --no-history` passed
  20 matches in 5.2s. No baseline was refreshed. The pre-existing
  `standard --check` comparison still reports its older catalog hash and camp
  win-rate deltas; that mismatch is outside Batch 4.
- **Desktop two-tab check.** An isolated loopback server with two desktop
  Chromium tabs plus an observer seat built a tower in Journey Greatwood. Both
  tabs showed the shared `1/100` team counter with `0/0` personal visibility,
  retained terrain, coordinates and the parked tower across a return to Camp
  and resume, reconnected the same seat after reload, and logged no console
  errors. The script lives at `/tmp/opencode/batch4-browser.mjs`.
- **Sibling-road dry-run.** Following the new guide, a sibling Camp road using
  existing mechanics needs world-owned additions (design note, world/progression
  rows, German content, map/lifecycle/rule owners if new, tests) and roughly
  5–6 shared production edits: `modes.js` for identity/route lookup,
  `state.js` for fresh/restore dispatch and facade exports, `save-validation.js`
  for its branch validator, `command-world.js` for Camp departure/return,
  `building-slots.js` for its slot total and, only if the board is new in
  `world.js`, geometry integration. Routing changes stay explicit rather than
  hidden behind a registry. `node tools/context.mjs world timberwatch --limit 5`
  returned 932 bytes and `--feature placement` selected 7 files (81 tests,
  passed in 0.4s).

## Handoff to Batch 5 — controls, commands and presentation

- Use `modes.worldDefFor`/`worldProgressionIndex` for world identity and
  progression, `world.isForestBoard`/`isForestMap`/`boardRow` for forest board
  geometry, `explore.isExplored`/`isVisible` for shared fog/sight,
  `watch-trades.tradeTowerAllowed`/`tradeTowerIndices` for trade towers,
  `building-slots.isAct1`/`act1SlotsFor`/`act1Battlefield`/
  `threeWatchesSlotTotal` for slot scope and totals, and the named helpers in
  `sim.js` for tick stages.
- Keep these intentional exceptions explicit: Greatwood exploration gating,
  rings, siege, fog and death timers; Three Watches trade locks, local auras,
  clock and schedule; legacy cumulative slots in old saves; and the per-branch
  entry constants in `world.js` while both forests share the same entry
  coordinates.
- Batch 5's concurrent command and HUD extractions preserved these queries and
  the simulation order; no speculative registry or hook ordering was added.
