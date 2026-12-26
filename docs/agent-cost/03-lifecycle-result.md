# Batch 3 result — world state and persistence

Date: 2026-12-26. Base revision: `7f68f93`. Implementation commits:
`ece967e` (checkpoint storage and installation), `f666654` (mode lookup and
continuation geometry), `490e901` (save validation and normalization),
`896d086` (fresh run construction), `6740131` (Greatwood lifecycle),
`f9c67d9` (Three Watches lifecycle) and `a0c5b72` (shared forest parking and
checkpoint installation). No production behavior, tuning, routes, save
envelope, format version, network command or dependency changed.

## What landed

- `public/checkpoints.js` owns the single checkpoint `WeakMap`, `install`,
  `saveCheckpoint` and `snapshotState`. Game object identity, checkpoint
  cloning and the `snapshotState(g, { clone: false })` option are unchanged;
  `state.js` re-exports the same names.
- `public/modes.js` owns mode and world definitions, aliases, blueprint
  lookup and `resolveMode`/`worldDefFor`. `public/continuation.js` owns
  `continuationOld`, `northOrigin`, `validContinuation`, `remapToContinuation`,
  `remapPositions` and `remapTiles`, using `g.width` for world tile IDs.
- `public/save-validation.js` owns `storedGame`, `isRecord`/`isTile` and the
  tower, party, camp, notice, Greatwood and Three Watches validators.
  `public/save-normalize.js` owns the shared restoration normalizers and
  legacy conversions (`sanitizeCatalogState`, `normalizeBlueprintState`,
  `clearLegacyBuilds`, `migrateLegacyRelics`, `restoreRavines`,
  `migrateLegacyLoot`, `normalizeMoveState`, `restoreWalkers`).
- `public/fresh.js` owns base fresh-run construction (`freshBase`), `onward`,
  `initializeAct1` and `closeAct1Economy`. `state.js` keeps the public `fresh`
  dispatcher and forest routing plus mode/object argument parsing.
- `public/greatwood-lifecycle.js` owns Greatwood restoration, v1 save
  conversion, folded-approach unfolding, entry, departure, fresh setup and
  opening seat placement. `public/three-watches-lifecycle.js` owns Three
  Watches restoration, entry/departure (including Greatwood-to-Three-Watches
  expansion), fresh setup, `beginThreeWatches`, trade normalization and keep
  seating. `public/forest-state.js` shares only Camp snapshot stripping,
  parked-branch parking and parked-game installation/checkpoint timing.
- `public/state.js` remains the run orchestrator and facade: snapshot restore,
  checkpoint replay, Journey progression, Rook completion, `extendWest`,
  wave starts, party/caps helpers and all re-exports. `server.mjs` keeps the
  envelope conversion, backup and atomic file replacement layer.
- `forest-lifecycle.test.mjs` now mutates a resumed forest and asserts that the
  original parked game and checkpoint stay byte-identical. Index rows,
  persistence/tile contracts, context assertions and design pointers were
  updated.

## Trace recorded before moving code

- `snapshotState` saves hero progress and clones the live game and checkpoint
  separately; it does not mutate the game object other than hero progress.
- `fresh` mutates the new game object, calls `initializeAct1`/light/lane setup,
  and saves a Journey checkpoint; forest modes delegate to branch entry and
  settled at the branch owner.
- `restoreState` validates the envelope's game/checkpoint pairing, converts
  legacy v1 Greatwood saves, restores both worlds through new objects and then
  installs them into the stable live game object, replacing the checkpoint map
  entry.
- `enterGreatwood`/`enterThreeWatches` mutate the live game on fresh entry;
  the parked path clones the parked game and checkpoint, installs them, runs
  branch normalization on a deep clone and restores the live checkpoint map.
- `leaveGreatwood`/`leaveThreeWatches` clone the Camp snapshot, active
  battlefield and checkpoint, install Camp and attach the parked metadata.
- `restoreCheckpoint` clones the stored battlefield, drops detached seats and
  rebuilds branch-specific state before installing it and refreshing the map.

The only shared parked logic is the verified clone/install/branch/Camp/
checkpoint sequence in `forest-state.js`; encounter state normalization stays
in each forest owner.

## Verification

- Fixed-seed snapshots for fresh, active, resumed, parked, retried, expanded
  and legacy-v1 paths across Journey, Endless, Greatwood and Three Watches
  (24 captured fixtures) were byte-identical before and after every extraction
  commit; subsequent deterministic steps matched the uninterrupted runs.
- Focused checks passed throughout, finishing with:
  `node tools/check.mjs forest-lifecycle.test.mjs greatwood-lifecycle.test.mjs
  greatwood-map.test.mjs three-watches-lifecycle.test.mjs
  three-watches-map.test.mjs journey-checkpoints.test.mjs journey.test.mjs
  endless.test.mjs server-persistence.test.mjs voxel.test.mjs
  agent-tools.test.mjs` (80 tests) plus the full `node tools/check.mjs` suite
  through deployment (778 tests including the new clone assertion).
- `worldgen.test.mjs` and `server-persistence.test.mjs` cover corrupt nested
  checkpoints, invalid parked branches, format 3 predecessor conversion and
  untouched files on failed or rejected writes. `journey-checkpoints.test.mjs`
  and `journey.test.mjs` cover retries and traversal.
- New modules import only simulation modules; none import Node, browser or
  network APIs. The static import graph has no new cycle; the pre-existing
  `world.js` ↔ `light-models.js` edge is unchanged. `public/game.js` still
  exports the same 44 facade names.
- `public/state.js` dropped from 2,326 lines / 97,207 bytes to 595 lines /
  23,822 bytes; its outline output is 639 bytes. The focused owners are
  34–391 lines each.

## Sibling-road exercise

`node tools/context.mjs world timberwatch --limit 5` returned 919 bytes and
`node tools/check.mjs --world timberwatch` passed all 40 tests in 2.1s. The
Saves and retries row now starts at `checkpoints`, `save-validation`,
`save-normalize`, `state` and `server.mjs`, with the forest lifecycle owners
listed as related.

## Handoff to Batch 4 — world integration

New entry points:

- `public/greatwood-lifecycle.js`: `restoreGreatwoodWorld`,
  `unfoldGreatwoodApproach`, `isLegacyGreatwoodSave`,
  `replaceLegacyGreatwoodWorld`, `enterGreatwood`, `leaveGreatwood`,
  `freshGreatwood`.
- `public/three-watches-lifecycle.js`: `restoreThreeWatchesWorld`,
  `enterThreeWatches`, `leaveThreeWatches`, `freshThreeWatches`,
  `beginThreeWatches`.
- Shared: `public/forest-state.js` parking/installation,
  `public/continuation.js` geometry, `public/checkpoints.js` storage,
  `public/save-validation.js` validation, `public/save-normalize.js`
  normalization, `public/modes.js` lookup and `public/fresh.js` base setup;
  `public/state.js` remains the facade.

Intentionally distinct forest rules to keep explicit:

- Greatwood has retired v1 save replacement, folded-approach `unfold`, opening
  seat placement/vision refresh and the `meetHeroes` post-step on parked
  resume.
- Three Watches normalizes trades/locks, checks the saved route and tower
  catalog mutation before rebuilding paths, converts non-builder roles to
  Workers, seats at keep spawns, and expands from a secured Greatwood with
  legacy continuation versions and recorded forest seeds.
- Both keep their own seed hashes, secured/completed flags, checkpoint timing
  and separate encounter state shapes.
