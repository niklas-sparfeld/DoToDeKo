# 7 · Preserve campaigns and retire connected travel

Read the [dispatch](README.md) and phase 6 receipts. Inspect the current persistence contract in the development index, server.mjs, public/save-validation.js, save-normalize.js, checkpoints.js and forest-state.js. Verify versions against main before choosing a converter. Use synthetic fixtures only.

## DeepSeek

1. Inventory all supported save shapes, including multiple runs, map, active or defeated Journey, ticket battle, later gates, parked forests, checkpoints, Maul, Endless and playgrounds. Write expected conversion fixtures before removing readers. Follow the single-predecessor policy for a breaking envelope change. Validate every run and nested checkpoint, preserve an untouched backup and replace atomically. Reject corrupt, partial or future data with a diagnostic. Never silently reset.
2. Keep run IDs, seats, campaign facts, character progress, difficulty, unlocks and unfinished attempts. Infer completion only from trustworthy route evidence. Post-Timberwatch campaign saves already have optional roads. Old standalone runs remain resumable without fabricating a campaign win. Do not invent records. Flatten parked worlds, keep sibling checkpoints and deduplicate parent snapshots. Reconcile returning humans with current seats.
3. For an unfinished connected battlefield prove coordinate conversion for units, terrain, routes, pending orders, inventory and checkpoints. If isolation changes a live attempt, retain a scoped compatibility reader and let that attempt finish on its original board before returning to the new map. Keep any required runtime code until that path is covered. Never discard an active attempt to meet the cleanup goal.
4. Stage cutover behind the development switch. Prove a new run enters the map, old standalone entries cannot bypass new campaign locks, and no new connected board can be created. Audit creation menus, aliases, commands, bots, test helpers and balance runners. Remove superseded expansion, travel, garrison and parent snapshot paths only after proving remaining callers. Keep gameplay inside Timberwatch and intra-world movement.
5. Update development, contribution, add-world, progression and relevant standing instructions to describe the actual new route and save contract. Retain historical design notes as history. Hand Astra an isolated rehearsal procedure, conversion evidence and a list of intentionally retained compatibility paths. Keep default release disabled for this pass.

## Astra

Review conversion and fix defects before launch. Rehearse a fresh evening and a converted campaign in two desktop clients. Test a reconnect on each screen, leadership changes, optional detour, suspension, restart, replay, loss, last victory and return. Check readability, landmark picking, camera handoff, German copy, disabled actions, chat, role controls and building counters. Remove remaining temporary views. Verify the map stays responsive and old boards are released after repeated swaps.

Switch normal creation to the campaign map and remove the temporary opt-in only after the rehearsal passes. Run the final checks on the actual default path before publishing. If a gate fails, retain the previous default and document the failing fixture. No live save manipulation.

## Exit

Pass persistence and malformed-save fixtures, network and roster tests, real campaign playthrough, special mode tests, voxel checks, the two-tab review and normal publication suite. Compare an uninterrupted seeded attempt with its converted-and-resumed counterpart. Confirm a second restart does not duplicate unlocks or reconvert data. Document recovery using the matching previous release and untouched backup, including the loss of later writes if restored. Record the final receipt and any compatibility code still required.
