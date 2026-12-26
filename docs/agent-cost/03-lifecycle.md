# 3. Separate world state and persistence

Requires [Batch 2](02-tests.md) lifecycle tests. Start at `public/state.js`, `public/game.js` and the persistence contract in the development index. Preserve the existing save envelope and single predecessor converter.

## Steps

1. Trace `fresh`, `snapshotState`, `restoreState`, `restoreCheckpoint`, forest entry and return. Record which functions mutate the live game, clone parked snapshots or own the checkpoint map. Capture fixed-seed comparisons for fresh, active, parked, resumed and retried games before moving code.
2. Extract checkpoint storage and installation primitives first. Maintain one shared checkpoint map and stable game object identity. Preserve cloning and snapshot options. Keep existing exports available through their current entry points. Avoid imports back into the orchestrator.
3. Move validation rooted at `storedGame` and the forest validators into a focused owner. Separate legacy conversions and normalization from validation. Keep server envelope conversion and file replacement in their existing layer. Preserve rejection of corrupt nested checkpoints and existing backup behavior.
4. Isolate continuation geometry around `northOrigin`, `remapToContinuation`, `remapPositions` and `remapTiles`. Trace tile IDs and positions across both width changes and northward growth. Use `g.width` for world IDs and retain earlier accessible sectors. Leave unrelated generation alone.
5. Move Greatwood and Three Watches restoration, entry, departure and fresh setup to separate owners, one forest per change. Keep seed selection, legacy parked shapes, hero availability, secured flags and continuation versions explicit. Separate mode lookup from `fresh` if it reduces the read set.
6. Compare the two moved parked-game paths. Share the verified common sequence for cloning, installing, attaching Camp and restoring checkpoints. Preserve branch-specific validation, normalization, checkpoint timing and Greatwood-to-Three-Watches expansion. Do not merge the two encounter state shapes.

## Acceptance

- Compare pre/post snapshots and subsequent deterministic steps for each fixture. Explain every difference. Check independent clones by modifying resumed state and inspecting the original parked data.
- Run forest lifecycle and map tests, Journey checkpoints and traversal, Endless, server persistence and relevant voxel tests. Include fresh and supported old saves, invalid nested data, predecessor conversion and failure without overwriting disk data.
- Verify no new browser or network dependencies in simulation and no import initialization cycles. Confirm existing facade imports work. Keep migration behavior and version identifiers unchanged.
- Update the ownership index and repeat the sibling-road exercise. Give [Batch 4](04-worlds.md) the new entry points and a short list of intentionally distinct forest rules.
