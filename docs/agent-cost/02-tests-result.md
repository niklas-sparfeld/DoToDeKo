# Batch 2 result — tests and fixtures

Date: 2026-12-26. Base revision: `ccfcdae`. Implementation commits:
`1e64422` (server helpers and split), `5dd05f4` (behavior splits),
`f38b41a` (fixtures and forest lifecycles), `2fe3e2d` (behavior replacements
for source assertions). No production behavior, tuning, routes, saves, network
commands or dependencies changed. Batch 1 remains the measurement and context
interface.

## What landed

- `tests/server.mjs` owns the shared launch, stop, auth, API, SSE connection,
  action and state-fixture helpers. The 46 server tests were moved unchanged
  into root files by concern:
  - `server.test.mjs` (7): password, local mode, exposed flags, Host validation
    and static asset/version/new-module serving.
  - `server-runs.test.mjs` (20): run creation/worlds/difficulty, commands and
    rosters, listing/rename/delete, waiting rooms, seats/reconnects, idle
    retreat/slots, companions and scaling.
  - `server-persistence.test.mjs` (10): restart persistence, format 3
    migration/backup, active/stopped loading, invalid/corrupt state, failed
    writes, nested parked branches and Timberwatch restoration.
  - `server-streams.test.mjs` (6): pings, compact patches, large forest
    patches, global history/chat/presence and SSE keepalive.
  - `server-catalog.test.mjs` (3): earlier-catalog restoration and both edited
    catalog replay cases.
- Forest, Blueprint and hero suites are split without changing test bodies in
  the move commit:
  - Greatwood: `greatwood.test.mjs` (9 encounter/rule checks),
    `greatwood-map.test.mjs` (4) and `greatwood-lifecycle.test.mjs` (7).
  - Three Watches: `three-watches.test.mjs` (16 encounter/trade/aura checks),
    `three-watches-map.test.mjs` (2) and `three-watches-lifecycle.test.mjs` (5).
  - Blueprint: `blueprint.test.mjs` (18 planner/placement/job checks) and
    `blueprint-ui.test.mjs` (15 controls, quickbar, camera, DOM and ownership
    checks).
  - Hero: `hero.test.mjs` (27 combat, progression and skill checks) and
    `hero-movement.test.mjs` (6 movement, waypoint and approach checks).
  - Balance suites remain independent and were not changed.
- `tests/forest.mjs` separates fixtures explicitly:
  - `freshEncounter` builds a standalone branch with explicit seed, difficulty,
    mode and seats; it does not claim the Camp gate was traversed.
  - `legalCamp` reaches Camp through the Rook arena completion and the real
    `returnCamp` action. `campDeparture` uses the real `departGreatwood` /
    `departThreeWatches` actions; Three Watches first calls `winGreatwood`,
    which runs `secureGreatwood` through the simulation siege-completion
    transition and returns to Camp before allowing the trail. No completion
    flag is written by hand for unlock assertions.
  - `tests/three-watches.mjs` and `tests/hero.mjs` hold helpers that the split
    had duplicated. Greatwood/Three Watches lifecycle and parked-branch server
    tests now use the shared forest fixtures.
- `forest-lifecycle.test.mjs` adds the same six checks over both forests where
  behavior matches: deterministic seeded creation with explicit roles/shared
  slots/connected entries/coordinates; save and checkpoint round trips with
  retained Camp data; wave-start retry with seeds, seats, slots, routes,
  coordinates and Camp retained; parking/resuming with Camp fields and
  coordinates; sequential Camp and sibling branch retention; and supported
  Endless creation/restoration without Camp. Greatwood's siege securing and
  Three Watches' approach/trade rules remain in their separate branch cases.
- Source-text assertions were replaced only where behavior detects the same
  regression:
  - `builder-input.test.mjs` now exercises a confined cursor with both a
    programmatic click (reaches its listener) and a native click (suppressed),
    while also invoking a builder tower shortcut.
  - `roster.test.mjs` keeps the HTML gold-panel structure check and the
    team-slot regression, and now runs the real HUD across Journey/Endless
    Greatwood/Three Watches worlds asserting the team counter stays visible.
  - `blueprint-ui.test.mjs` keeps the meaningful HTML/CSS panel checks and the
    explicit role-ownership architecture test; brittle JS source-name checks
    for HUD/input/art/draft implementation details were removed.
- Index rows, focused commands and lookup assertions now use the split files:
  `server*`, `server-catalog` for the edited-catalog pattern, `forest-lifecycle`,
  `greatwood-map/lifecycle`, `three-watches-map/lifecycle`, `blueprint-ui` and
  `hero-movement`. `docs/development.md` documents the new fixture modules.

## Measurements

| Check | Before (`ccfcdae`) | After |
|---|---:|---:|
| Full suite through `node tools/check.mjs` | 771 tests (77.6s direct spec log 70,310 bytes) | 778 tests (77.0s in check wrapper) |
| Preserved test names | 771 names | all 771 names preserved with same multiplicity |
| New tests | — | 7, listed below |
| Spec child log for full suite | 70,310 bytes | 71,111 bytes |
| Per-file largest server suite | `server.test.mjs` 102,660 bytes | 5 files, 11.2–43.7 KB (`tests/server.mjs` 8.5 KB) |
| Greatwood suite | 45,280 bytes | 24.9 KB + map 6.5 KB + lifecycle 14.8 KB |
| Three Watches suite | 42,658 bytes | 28.5 KB + map 3.6 KB + lifecycle 7.9 KB |
| Blueprint suite | 53,117 bytes | 29.4 KB + UI 23.2 KB |
| Hero suite | 35,939 bytes | 30.2 KB + movement 5.9 KB |

The seven new tests are the six `forest-lifecycle.test.mjs` cases and
`team building counter stays visible in every shared building mode` in
`roster.test.mjs`. All 771 baseline names (including multiplicities) were
compared against the moved files as raw source test declarations; no focused
or full test body changed in the pure split commits. Each new/moved file was
run alone (`node --test --test-reporter=dot <file>`), then together with its
family, then through the 778-test full suite. Focused checks were rechecked:
`--feature "hero cast"` selected 14 files (139 tests), `public/greatwood.js`
selected 9 files (83 tests), `public/blueprint.js` selected 24 files (233
tests), and `--test-name-pattern='edited catalog' server-catalog.test.mjs`
selected both replay cases. `docs/development.md` index rows, `agent-tools`
lookup assertions and the shell test-loop command were updated to the new
names.

## Acceptance mutation check

In an isolated detached worktree at `2fe3e2d` (`/tmp/opencode/bw-mutation`):

1. Removing `restored.savedCamp = structuredClone(savedCamp)` from both branch
   cases of `restoreCheckpoint` in `public/state.js` made
   `node --test forest-lifecycle.test.mjs` exit 1, failing
   `both forests retry from the wave-start checkpoint with seeds, seats, routes and shares intact`.
2. Restoring the file, then deleting `camp.threeWatches` in `leaveGreatwood`,
   made the same command exit 1, failing
   `both forest branches keep Camp and sibling outing data when parking and resuming`.

Both mutations were removed (first with `git checkout -- public/state.js`, then
the worktree was removed); the production checkout was never modified by the
mutation check. Local logs: `/tmp/opencode/mutation-checkpoint.log` and
`/tmp/opencode/mutation-sibling.log`.

## Handoff to Batch 3 — state and persistence

- Real progression/gate fixtures: `tests/forest.mjs` `legalCamp` runs Rook's
  completion and the real `returnCamp`; `campDeparture` runs the real branch
  departure; `winGreatwood` / `secureGreatwood` run the simulation's siege
  completion transition before Three Watches unlocks. These are the fixtures to
  keep for gate/unlock assertions. Earlier Act I waves are not replayed in
  `legalCamp` (the late-world Journey fixture supplies that route); the existing
  balance `campDeparture` remains the full bot-played Day 37 progression case.
- Shortcut fixtures: `tests/journey.mjs` `reach(depth, seed)` sets
  `discovered = 4`, deletes Camp and calls `onward`, so it skips unlocks and
  Camp victories. `forestSave` restores a pre-Ravine legacy save and skips
  early progression. `freshEncounter` enters a branch directly from a compact
  valid Camp snapshot and does not prove the Camp gate. Do not use these to
  assert unlock gates.
- Remaining exceptions: the explicit architecture test
  `Blueprint role behavior and panel stay in blueprint-ui while input
  dispatches events` and the HTML/CSS panel checks remain intentional source
  contracts. Other unrelated source-text tests outside these three files
  (`cursor.test.mjs`, `discovery.test.mjs`, etc.) were out of Batch 2 scope.
  `/tmp/opencode/bw-mutation` was removed and no worktree remains.
