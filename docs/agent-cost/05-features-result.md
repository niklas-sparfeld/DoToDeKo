# Batch 5 result — controls, commands and presentation

Date: 2026-12-27. Base revision: `780d810`. Implementation commits:
`95eb7bf` (input roles and pointer confinement), `b002f3f` (German key
families), `e660d2c` (command families), `91c73b5` (HUD panels) and `1436b10`
(client settings, camera persistence and restart transitions). No production
behavior, tuning, routes, save envelope, network command or public facade export
changed. Batch 4's concurrent commits (`581db89`, `4443050`) remain on the
line between the input and command slices.

## What landed

### 1. Input

- `public/input-orders.js` owns reliable move steering, sequence numbers, local
  order echoes, cursor friendly/enemy targeting and ping placement.
- `public/input-hero.js` owns hero skill casts, attack-move/stop/suspend,
  ally peeks, cast targeting and hero right-click orders.
- `public/input-builder.js` owns Foreman tower/group/focus/relocate/repair/rush
  commands, builder right-click orders and worker card shortcuts.
- `public/input-pointer.js` owns logical cursor confinement, software cursor
  and hover dispatch, synthetic pointer/click/wheel events and pointer-lock
  transitions.
- `public/input.js` keeps event registration, dispatch precedence, shared
  modifiers, pending cancellation, camera/draft shortcuts, selection and
  minimap/key bindings. `input.js` dropped from 2,442 lines / 90,413 bytes to
  1,444 lines / 53,062 bytes; focused input checks passed throughout.

### 2. Commands

- `public/actions.js` is now the public dispatcher alone (46 lines / 2,755
  bytes, from 1,587 lines / 70,106 bytes). Existing exports are re-exported
  unchanged, including `preview`, `planPreview`, `evaluateBlueprint`,
  `relocatePreview`, `castSkill`, `attackError`, `heroDown`, `aim`,
  `engineerRobotUsage` and `clearBlueprintJobs`.
- `public/command-world.js` owns pause, world/Camp travel and scouts, start,
  mode, ping, difficulty, Camp actions, retry, deploy and trade commands.
- `public/command-blueprint.js` owns blueprint placement/removal/cancellation,
  retry receipts and held movement, plus `evaluateBlueprint`/`blueprintOrder`.
- `public/command-construction.js` owns Foreman previews, build/repair/rush/
  relocate, tower upgrade/sale quotes and Focus Fire, plus shared preview and
  placement exports.
- `public/command-hero.js` owns discovery/learning, hero control orders,
  attacks/casts, inventory actions and the cast/combat helpers.
- `public/command-utils.js` provides `UNHANDLED`, `busy`, `enqueue` and the
  legacy `commandDetails` shape used by Camp/Rifleman handlers.
  `public/blueprint-jobs.js` shares job cleanup and robot accounting without
  importing the dispatcher.
- Shared placement checks (`crossingError`, `ghostBlocked`, `waitingError`,
  `inBuildRange`, `greatwoodPlacementError`) moved into `construction.js`.
  Each family returns `UNHANDLED` distinctly from a successful `undefined`
  result, preserving exact error order and queue/receipt behavior.

### 3. HUD

- `public/hud.js` keeps update ordering, tooltip state, skill slots and shared
  panel visibility (723 lines / 33,687 bytes from 1,372 lines / 63,558 bytes).
- `public/hud-builds.js` owns personal/team counters, seat dots, hover
  breakdown, legacy forest/battlefield pools and the exported `resourceSlots`.
- `public/hud-inventory.js` owns hero equipment slots, drag/use actions,
  cooldown sweeps and selection.
- `public/hud-status.js` owns the Rook phase bar, wave composition, keep/phase
  status, threats, countdown, start labels and enemy stat rows.
- `public/hud-construction.js` owns simple/trade tower rows, Choose trade and
  the catalog guide.

### 4. Client

- `public/client.js` keeps app creation, net orchestration, frame loop, menu
  stack and listeners (1,046 lines / 39,277 bytes from 1,342 lines / 50,299
  bytes).
- `public/client-settings.js` owns binding and cast-mode rows, settings tab
  state/visibility, pointer/audio values and profile form persistence.
- `public/client-camera.js` owns throttled camera/minimap persistence and
  restoration.
- `public/client-runs.js` owns restart confirmation identity/payload and
  restart panel transitions.

### 5. German text

- `public/locales/de.js` is now a small central merge (15 lines) with a
  duplicate-key guard.
- Key families live in `public/locales/de/common.js` (shell, menus, settings,
  bindings, lobby/draft/chat labels), `commands.js` (commands, HUD, roles,
  enemies, Camp/Rook/light), `notices.js` (errors, notices, progress) and
  `content.js` (authored catalog content keyed by stable IDs).
- Sorted keys and deep values matched before and after: 1,580 keys, SHA-256
  `40ec46bc80cf58b5cd8a57f92fde1257ea69da50e5c8c0963f13e3d5b71cb383`;
  plurals, placeholders and fallbacks are byte-identical.

## Verification

- Focused runs included input/bindings/cursor/controls/hero/foreman/engineer,
  blueprint/construction/roster/builder-health/worker-card, settings/camera/
  skins, i18n/notices and server/network checks. Final targeted checks:
  96 tests for client settings/camera/bindings/cursor/controls/camp-overlay/
  discovery/lol-controls/sound-effects; 121 HUD/blueprint/roster/journey
  tests; 180 command/hero/blueprint/construction/controls tests; 43 German
  text tests; 81 input ownership tests.
- `node tools/check.mjs` full suite passed 780 tests after updating the source
  ownership assertions in `agent-tools`, `bindings`, `blueprint-ui`, `camera`,
  `cursor`, `settings` and `skins` tests. No behavior assertion was weakened.
- German dictionary equality was checked with the same sorted-key SHA-256
  before and after splitting.

## Handoff to Batch 6 — measure and evaluate

Owned entry points for follow-up exercises:

- Hero cast/input: `input.js` dispatches precedence; `input-hero.js` owns cast
  targeting and keyup commits; `input-orders.js` owns move order sequence.
- Foreman/Engineer placement: `input-builder.js` previews and orders;
  `command-construction.js` owns server preview/execution; `command-blueprint.js`
  owns Engineer batches; `construction.js` owns shared cell/crossing/slot rules.
- German hint: display keys remain under `content.*` in `locales/de/content.js`;
  shared UI/notice copy is in the other three family modules; `i18n.js` keeps the
  API and fallback behavior unchanged.
- Presentation: `hud-builds.js` owns both gold-panel counters and seat dots;
  `hud-status.js` owns phase/threats; `hud-inventory.js` owns equipment.

Remaining intentional couplings:

- `input.js` keeps the single keydown/keyup precedence ladder and event
  registration in `createInput`; role modules expose only the handlers needed
  at each precedence point.
- `actions.js` calls command families in the original order; a family returns
  `UNHANDLED` until its command kind is reached. `campAction`/`rangerControl`
  still accept the legacy broad details shape through `commandDetails` in
  `command-utils.js`.
- `hud.js` still owns update ordering, tooltip state, skill layout and the
  hooking of panel owners; `client.js` still owns menu/dialog orchestration and
  `clearRunState` orchestration, with settings, camera persistence and restart
  transitions delegated to their owners.
