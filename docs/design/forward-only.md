# Forward-only Bramblewatch · DeepSeek implementation handoff

**Status — Completed (phases 1–6).** All six phases were implemented and published in order; this plan is retained as historical handoff evidence. Current contracts live in [AGENTS.md](../../AGENTS.md), [development](../development.md), [contributing](../contributing.md) and [add-world](../add-world.md). Earlier campaign launch notes describe retired systems.

## Decision and scope

The owner has no installed user base to support and wants development to move only forward. Keep one current campaign model and one current save format. Delete obsolete behavior along with its callers, fixtures, tests, configuration and instructions. Prefer a smaller implementation over a new abstraction. No migration framework, dual readers, compatibility flags, placeholder exports or transition period.

This is an agent-only repository. Future agents should be able to follow a feature from its current entry point to a real player outcome without learning the predecessor architecture. Fix the instructions that would otherwise make the next agent restore it.

**Preserve current play.** A continuous party starts on the map. Every destination owns an isolated board. Keep route prerequisites, optional roads, briefings, trade selection, party progression, results, retries, parked attempts and legitimate checkpoints. Preserve Endless, Maul, practice grounds, Rifleman, both builders, co-op, AI seats, swaps, team and personal building limits, exploration, loot and combat. Keep deterministic 20 Hz simulation, current catalog reloads and multiplayer reconnects. No redesign, balance pass or visual changes.

**Data boundary.** Breaking historical formats is intentional. Never delete, reset, edit or migrate deployed state as part of this work. Use temporary files in tests. A missing file may start empty. An incompatible, corrupt or partially invalid file must fail clearly before any write. Preserve current-format restart and restore. Before publishing a breaking reader, check the deployed format and attempt shapes read-only through the documented VM workflow if accessible. Report a potential startup blocker before deployment and request an explicit operator decision if existing data must be moved. Do not silently drop a run.

## Execution

Work in order. Each numbered phase is a separate reviewable change. Keep main runnable after each one. Follow the repository worktree, verification and publication workflow. Record completed phases, commit IDs, checks and remaining dependencies in the handback. Re-read only the relevant source and tests at each step.

### 1. Align agent instructions and identify live dependencies

- Update the compatibility clauses in `AGENTS.md` when assigned this implementation. They currently require predecessor conversion, preservation of old saves and stable internal exports. Replace them with current-format validation, current route preservation, updating all internal callers together and explicit legacy retirement. Keep unrelated safeguards. Distinguish the target policy from code still awaiting removal.
- Trace each candidate through the server, client, simulation, balance tools, test helpers and performance runners. Classify consumers as current gameplay, historical save loading, or development fixtures. Search identifiers and serialized fields as well as imports.
- Start with `rg -n 'convertSavedRun|retainedCampaign|freshConnectedJourney|restoreCompatibilitySnapshot|predecessorState' --glob '!public/vendor/**'`. Follow the actual dependencies before deleting files.

**Done when** future agents have an unambiguous forward-only instruction and each remaining historical dependency has a destination in the phases below. Keep the dependency inventory in the handback, without adding a permanent generated report.

### 2. Remove isolated compatibility repairs

- In `public/bindings.js`, remove old builder and camera default remapping. Keep validation, defaults for absent actions, conflict handling and storage. Confirm that assigning a formerly remapped key survives a write and read.
- Inspect `public/save-normalize.js` and both restore paths in `public/state.js`. Candidates include old placement counters, relic-to-exploration conversion, reconstructed ground loot, score-to-ticket conversion and retired parked fields. Preserve initialization needed by fresh boards, valid checkpoints and live catalog edits. Move any repair still required by the converter into the deletion scope of phase 4.
- Audit `public/rifle.js` weapon initialization separately. Missing ammunition state can also mean a freshly spawned actor. Exercise a new player, a bot, a respawn and a current magazine restored mid-reload before dropping old AK reconstruction.

**Check** `bindings.test.mjs`, `inventory.test.mjs`, `rifle.test.mjs`, `camp.test.mjs`, `server-persistence.test.mjs` as applicable. Existing player choices and current saves round-trip without historical inference.

### 3. Free the development tools from the old game

- Replace `freshConnectedJourney` consumers in `balance/runner.mjs`, `balance/greatwood.mjs` and `tests/journey.mjs`. Use `campaignBoardFor`, [campaign helpers](../../tests/campaign.mjs) and real campaign commands where progression matters. Use a single current board for isolated mechanics. Retire comparisons whose only question is whether an old Camp departure matches a fresh start.
- Replace `retainedCampaign` in `tools/client.mjs` and `tools/remote.mjs` with current campaign fixtures, then delete `tools/remote/retained.mjs`. Preserve the measured work where meaningful, including active units, built towers, players, checkpoints and parked attempts. Keep setup outside timing. For impossible connected-world workloads, rename or retire the scenario and document the changed measurement. Never compare unlike baselines.
- Update helper consumers, CLI descriptions, scenario selection, test mappings and [balance documentation](../balance-simulation.md). Keep the existing isolated campaign playthrough as the route authority.

**Check** `balance.test.mjs`, `greatwood-balance.test.mjs`, `client-perf.test.mjs`, `remote.test.mjs` and the affected fixture consumers. Run `node balance/cli.mjs --suite quick` for changes to simulation workloads. Smoke one affected client scenario and one remote world using the [documented prerequisites](../development.md#client-rendering-performance). Confirm each actually loads the intended board and population. No development runner should require the converter before phase 4.

### 4. Cut over to a single save reader

- Remove `campaign-migrate.mjs`, its import and test-server copy list entry. In `server.mjs` remove predecessor version handling, conversion, backup creation and migration-only writes. Preserve atomic saves, whole-file validation, messages, ordinary persistence and clear startup diagnostics.
- Remove `restoreCompatibilitySnapshot` and the legacy branch in `campaign.mjs`. Remove compatibility metadata and its exceptions in `public/campaign.js`, `public/party-map.js` and server resume/retry handling. A persisted compatibility-marked attempt must be rejected explicitly while the envelope still accepts that shape. Never silently reinterpret its coordinates as a local board.
- Keep the current version if its valid native payloads remain unchanged. If a deliberately incompatible schema needs a new version, accept only the new version. Coordinate any breaking deployment as described above.
- Remove predecessor generators from `tests/server.mjs` and migration cases in `campaign-launch.test.mjs`. Keep native creation, authorization, progression and rejection coverage even when it shares a file with obsolete cases.

**Check** native map, active encounter, checkpoint and parked attempt across actual server restarts. Exercise resume, defeat/retry, locked destinations and a victory credited once. Reject unsupported versions, malformed nested attempts and mixed valid/invalid files without changing file bytes or creating migration backups. Run the relevant campaign launch and server persistence, runs and streams tests.

### 5. Retire connected Journey

- Remove `public/connected-journey.js` and `public/continuation.js` after replacing their remaining live callers. Trace `public/fresh.js`, `state.js`, `command-world.js`, `world.js`, `save-validation.js`, forest lifecycle modules, camera, rendering, pathing, HUD and localization.
- Delete predecessor sector growth, gate walking, terrain stitching, coordinate remapping, nested Camp parents, garrison carryover and historical cross-sector navigation. Preserve real local movement, entry connectivity, current forest routes and the party map’s parked attempts.
- Current campaign destinations still use `mode === 'journey'` internally. Trace that distinction before removing any mode, helper or export. Move tests for meaningful mechanics onto isolated boards. Delete seam, gate and prior-sector tests that describe unreachable behavior. Keep the real server playthrough.
- Remove manual discovery commands and pending-discovery UI where unreachable. Preserve early tower and upgrade limits, hero availability, terrain exploration and campaign progression. Verify each unlock at destination entry.

**Check** start a new party, reach a later world, suspend, play another destination, resume and retry. Confirm the local board has no predecessor terrain or parent snapshots. Exercise forest lifecycle, camera, pathing, campaign worlds, roster and multiplayer checks. Run `node tools/check.mjs journey-playthrough.test.mjs` for this route cutover.

### 6. Collapse historical rules and finish the audit

- Review `public/forest-layout.js`, `forest-tuning.js`, forest generators, `modes.js`, `config.js`, `expedition.js`, `building-slots.js` and their catalog inputs. Keep one playable forest revision. The current compact generator can consume a larger source map. Preserve that generation step if needed. Remove only the alternative playable layout and mixed-revision paths.
- Audit `routeVersion`, `branchVersion`, `forestRevision`, `act1Economy`, `buildingShares`, `standalone`, `discovered`, area aliases and the internal export surface. Remove a flag when its remaining meaning is constant or already encoded by a destination. Preserve genuine mode distinctions. Never remove building shares themselves or use a blanket search-and-delete for “legacy”.
- Remove stale migration tests, unreachable strings and orphaned tooling. Update [development](../development.md), [contributing](../contributing.md), [world creation](../add-world.md), [campaign ownership](party-map/README.md), relevant ops notes and this index. Mark superseded design instructions historical. Keep current test lookup and commands accurate.

**Check** fixed-seed current boards retain their playable terrain, routes, rosters, grants, schedules and objectives. Verify all five forests, Endless, Maul and both practice worlds. Run catalog validation if content changes, the relevant balance checks if simulation changes, and desktop HUD or two-tab checks where affected. Search for retired imports, commands and flags and explain any intentional survivors.

## Verification and handback

Use the smallest relevant checks during edits. On the host prefix Node commands with `mise x node@24.20.0 --`. Before each publication rebase onto current main and run `node tools/check.mjs` using the host prefix. Follow the VM-specific workflow inside Lima. Run the expensive campaign check only for progression-related revisions. Avoid broad performance matrices.

Extend an existing player flow before adding a lower-level test. Keep focused checks for distinct failures such as corrupt state, blocked routes or interrupted actions. Do not freeze source spelling, layout internals, obsolete data shapes or numeric tuning to prove deletion. Do not change gameplay to satisfy an obsolete assertion.

Return a short phase-by-phase summary of deleted systems, retained dependencies and why, checks actually run, any workload or baseline changes, publication status and operational risks. Report unfinished work explicitly.
