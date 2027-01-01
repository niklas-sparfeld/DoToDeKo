# 7 · Preserve campaigns and retire connected travel

> **Historical migration receipt.** The format 4 converter, `.v4.bak` backups, compatibility reader, connected travel and predecessor fixtures described here have been removed. The server now accepts only the strict current format 5 envelope; see [operations](../../../infra/README.md) and [development](../../development.md).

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

## Receipt (DeepSeek phase 7)

- **Branch / commit:** `main`, published with “Implement party map phase 7: convert campaigns and stage launch cutover”.
- **Default still disabled:** without `BRAMBLEWATCH_PARTY_MAP=1` the server keeps the existing format 4 flow, legacy creation and live controls; `mode: "campaign"` stays hidden/rejected. No production default or lobby menu was switched in this pass. With the switch on, `POST /runs` always creates a boardless campaign map run (including ordinary lobby, campaign and old mode/world/alias bodies); mode and world choices cannot start a connected board or bypass destination locks, and `mode`/`departGate` stay rejected during play. `GET /runs` reports `campaign: true`.
- **Format 5 conversion (`campaign-migrate.mjs`, `server.mjs`):** format 5 is the unified campaign envelope; format 4 is its single predecessor. With the switch on, startup inventories and converts every run (map, active or defeated Journey, ticket battle, post-Rook Camp, later gates, parked forests, Maul, Endless world/area runs, Sprengplatz and Feldstellung) plus existing campaign runs. It validates every converted run and parked/current checkpoint before writing, preserves the untouched original as `.v4.bak`, and atomically replaces the state file. Format 3 and older, future, corrupt or partially invalid files stop startup with a diagnostic and are never rewritten or reset; format 4 still loads directly when the switch is off. A second restart loads format 5 without reconverting or duplicating unlocks.
- **Conversion facts:** run IDs, names, timestamps, serials, seats, bot flags, names, skins, difficulty, hero/character progress, player stats, ranger inventories and existing campaign facts/reveals are preserved. Completion records are inferred only from trustworthy route evidence (past frontier depth, branch index/completed markers, Rook gates, ticket winner, parked secured forests) with minimal `wins: 1` records and no invented timestamps, bests, optional wins or current-board wins when no result exists. Old standalone boards stay resumable without a fabricated win. Parent `savedCamp` snapshots are stripped/deduplicated; parked forests flatten into suspended/defeated attempts keyed by destination+variant with their sibling checkpoints retained. Post-Timberwatch existing campaign records/reveals (including optional roads) are copied unchanged. Returning humans reclaim converted seats by nickname/seat; bots keep their seats.
- **Compatibility reader:** converted live boards keep their original connected terrain, routes (`next`), units, pending orders, coordinates and checkpoints under `attempt.compatibility: "legacy"`. `restoreCampaignSnapshot`/`restoreCompatibilitySnapshot` and `campaignOutcome` let that attempt suspend, resume, retry, finish and return to the map on its original board; new attempts use isolated campaign boards and carry no compatibility flag. `campaign-launch.test.mjs` compares an uninterrupted seeded legacy board with its converted counterpart over 120 ticks across units, towers, party/inventory/orders, routes, ground items, hero progress and battle counters, and verifies a converted board finishes in place before returning to the map.
- **Intentionally retained compatibility paths:** `onward`, `extendWest`, `departGate`/forest transfer, garrison carryover (`savedCamp`, `forest-state.js`, `completeForestBranch`, `leave*`), legacy route validation and `stripLegacySaveFields` remain because format 4 production/default saves, converted legacy attempts, tests and balance/remote fixtures still call them. Isolated campaign boards use `standalone` and never trigger them. `devBoard` remains a development-only test fixture behind the switch. No public unlock shortcut was added.
- **Docs and standing instructions:** updated `docs/development.md` (phase 7 row, format 5 contract), `docs/contributing.md` (campaign map route/save rules), `docs/add-world.md` (isolated destination workflow), `config/README.md` (progression/isolation), `README.md`, `AGENTS.md` and `infra/README.md` (`.v4.bak` recovery, including the loss of later writes when restoring). Historical phase notes remain history.
- **Fixtures / tests (`campaign-launch.test.mjs`, `tests/server.mjs`, `server-persistence.test.mjs`):** `campaign-launch.test.mjs` covers all listed format 4 shapes in one mixed batch, inferred vs current completions, optional preservation, flattened parked forests with sibling checkpoint and parent deduplication, compatibility continuation and finish/map return, cutover creation for ordinary/campaign/alias bodies and lock rejection, returning-human seats, converted ticket victory/map return, malformed current/nested/parked checkpoints and partial batches with untouched files/no backup. `predecessorState`/`predecessorBackup` now describe format 4 / `.v4.bak`.
- **Astra rehearsal procedure (isolated loopback only):**
  1. Create a synthetic format 4 state (or copy a backup) with active/defeated Journey, ticket, parked forest, Maul/Endless/playground runs; start with `BRAMBLEWATCH_PARTY_MAP=1` and a separate state path. Confirm `.v4.bak` matches the input bytes and each run appears on the map or attempt.
  2. Run two desktop clients through a fresh evening and the converted campaign: map selection, briefing, ready, play, results, replay, suspend/resume, optional detour to Maul and back, loss/retry, last victory and map return; reconnect on each screen and change leader. Check disabled reasons, chat, role controls, both building counters and that no old connected board is created.
  3. Restart twice; verify no duplicate unlocks/records and no reconversion. Run `node tools/check.mjs journey-playthrough.test.mjs`, `voxel` and the normal publication suite on the cutover/default path after switching normal creation (Astra's final step).
- **Checks:** focused `node tools/check.mjs campaign-launch.test.mjs campaign-map.test.mjs campaign-slice.test.mjs campaign-results.test.mjs campaign-worlds.test.mjs server-persistence.test.mjs server-runs.test.mjs server-streams.test.mjs journey-checkpoints.test.mjs forest-lifecycle.test.mjs maul.test.mjs endless.test.mjs roster.test.mjs i18n.test.mjs client-startup.test.mjs` passed; `node tools/check.mjs journey-playthrough.test.mjs` passed (2/2); `node catalog.mjs` passed; full `node tools/check.mjs` passed.
- **Remaining placeholders / risks:** Astra still owns final journey rehearsal, desktop visual review, removing remaining temporary views/opt-in and switching the normal default. Until then `BRAMBLEWATCH_PARTY_MAP=1` is required for cutover and format 5. Compatibility attempts intentionally retain the old connected-board runtime until they finish; old standalone terminal optional results do not synthesize records. No browser/voxel verdict is recorded by this pass (no model/camera changes).

## Astra launch receipt · astra-seven

Reviewed 07601d9. The default server now creates map runs, converts format 4
and loads format 5. The old opt-in is retired. Recovery requires the matching
previous release and untouched .v4.bak and loses subsequent writes, as described
in infra/README.md. No live state was used. Keep connected simulation for
converted attempts, predecessor fixtures and balance workloads. Arbitrary board
swaps and predecessor creation are confined to isolated test servers.

- Repeat with a temporary loopback state and two Chrome clients at 1366×768.
  Use #openCreateRun, #createRunButton, #partyDestinationInspect-ravine,
  #partyDestinationDetailsLaunch and #campaignReady. The new dialog shows the
  actual first landmark, difficulty and name. No mode or world picker remains.
  Checked leadership transfers, reconnect on map, briefing, battle and result,
  chat, AI, Tab, Alt-click, both capacity counts, shared gold, building from
  both clients, selection, upgrade, sale, wave start and H/P. Three successive
  suspensions released both gameplay and stage references on each client
  and left the map responsive with a stable canvas count.
- Use campaign-launch fixtures for converted Old Foundry loss, retry and
  confirmed restart, and Rime Cut Endless suspension. #partySaved-endless
  resumes the exact attempt without unlocking a road. Fixed discarded corrupt
  checkpoints, locked legacy recovery, repeated reveal updates and the
  Gathering Storm ready command after briefing. Verified round readiness
  across both clients. Practice grounds keep local reset controls.
- Use the seeded journey-playthrough saves at Timberwatch and Gathering Storm
  before mapReturn for the optional Maul detour and final victory, map return
  and Ravine replay. Desktop verdict passed. Browser checks sampled the route,
  both full routes ran headlessly. No temporary views remain.
- Checks cover campaign launch, persistence, route, streams, roster, modes,
  German text, startup, voxel rendering and the regular publication suite.
