# Blueprint Builder

Design handoff and opt-in practice implementation · 19 December 2026 · inspected at `7a2b934`

> **Current behavior** · Choose Blueprint in Journey or opt in when creating an Endless run. The builder walks toward painted plans and personal robots start nearby sites in parallel within the standard construction range. The original proposal and [practice verification notes](blueprint-builder-verification.md) below predate this change. See the [current controls](../../README.md#blueprint-builder).

Offer **Worker** and **Blueprint** as two choices inside the existing Builder
seat. Show the difference in the choice itself. Worker commands a character.
Blueprint paints construction directly onto the world. The [Worker and hero
handoff](role-controls.md) stays independent. Reuse the shipped native and
confined cursors, edge scrolling and minimap. No second pointer implementation.

**First playtest.** Start on an empty field with the opening plans unlocked
and no clipboard history. Press E, choose Watchtower and drag a six-tile
wall. Press E again, choose Ember and click to cover the bend. Paint the
next row with Watchtowers from the quickbar. The entire maze can be built
this way.

**Reuse a design.** Tap Q to empty the hand, then Q over a tower to paint
more of that type. Or Ctrl+C box the bend including its Ember, release and see
the whole bend attached to the cursor. Rotate with R, flip with H, stamp it
against the next wall, move one row and stamp again. Identical overlap costs
nothing. Every funded clear ghost starts building together. A raider crossing
one tile leaves one waiting outline. As it clears, that gap fills if the road
still connects. The player never selects a worker or dispatches a robot.

## Buildings menu

Make **Buildings (E)** a persistent, clickable button beside the quickbar.
Show it from the first deployment, even when the map and clipboard are empty.
Before the first plans unlock, point to the existing discovery objective.
Once plans unlock, populate the menu from the same world and progression
rules as the Worker card. Every available type is directly selectable,
including types never built and those without a quickbar slot.

- Show an icon grid with name, base cost and shortcut, plus shared gold and
  remaining slots. Hover or focus reveals range and effect. Keep unaffordable
  plans selectable because ghosts can wait for gold. Explain a full slot
  budget before placement. Never require a sample building.
- Click a type to close the menu and put its placement ghost on the cursor.
  Consume that click. Only a fresh field press can build. Choosing a type
  replaces any held layout without changing clipboard history.
- E again or the close button restores the previous hand. Opening mid-stroke
  cancels the unsent stroke. Suspend field gestures and edge scrolling while
  the menu is open. Leave accepted work and the shared simulation running.
  Use the same grid from the touch button and both desktop cursor modes.

## Controls

The [Factorio bindings](https://wiki.factorio.com/Controls) give Q two jobs
and include rotation, flips, planners and history. [Copy and paste](https://wiki.factorio.com/Copy_and_paste)
describes temporary layouts, previous copies, persistent blueprints and
ghost placement. Borrow the workflow. Unlimited remote construction and
the tower-specific rules below are Bramblewatch decisions.

| Gesture | Blueprint behavior |
|---|---|
| E or Buildings button | Toggle the full building menu. Choose a type to start placing from scratch. |
| Q empty-handed | Pick the unlocked base type under the cursor from a tower or accepted ghost. Miss leaves the hand empty. No inventory requirement or spending. |
| Q holding anything | Clear the hand and unfinished gesture. Never erase accepted work. Esc also cancels in native mode. |
| 1–9 or quickbar click | Equip an unlocked type directly. Show icon, cost and available slots. Empty-hand LMB inspects. No selection prerequisite to build. |
| LMB click or drag with single type | Stamp one or paint a continuous row. Interpolate crossed cells even on fast flicks, choose dominant axis first on diagonal ties, deduplicate revisits. Preview locally until release. Keep tool equipped. |
| Ctrl+C, LMB drag, release | Select a rectangle of map tiles, including both corners. Copy visible player-built towers and accepted ghosts, including teammates' designs. Ignore terrain, fixed devices, objectives, creatures and hidden sites. Capture types and holes only. Empty box preserves history. On release immediately hold the new layout. |
| Ctrl+V, Shift+wheel | Recall latest or browse last 20 distinct layouts per player per run. Consume wheel instead of zoom only while browsing. No OS clipboard access. |
| R / Shift+R, H / V | Rotate quarter turn clockwise/counterclockwise, mirror horizontally/vertically in grid coordinates. Keep the same anchor under cursor. H never opens deployment in this tool. |
| LMB with layout | Stamp once per click, keep holding the pattern. No smearing a whole layout on mousemove. RMB removes own pending ghost under cursor, never sells a built tower. |
| Ctrl+Z / Ctrl+Shift+Z | Cancel the remaining unstarted ghosts from the last own stroke/stamp. Report started count left intact. Redo only canceled cells as a fresh validated request. After immediate starts, undo cannot recover spent gold. |
| Ctrl+X, Alt+D, Alt+U, Alt+B | Later tools for cut, area removal, upgrade and named layouts. Cut copies first and removes only own pending ghosts. Show a separate confirmed sale or upgrade quote for built towers using existing permissions and prices. No automatic demolition, terrain clearing or free upgrades. |

Use the same bindings with either cursor. Never intercept clipboard keys in
text fields. Add clickable tools and rebind options for platform conflicts.
Keep Alt+click pings. Put deployment on its visible button. Keep the first tile fixed during
edge scrolling, zoom and rotation. Trace the tile edges at terrain height,
highlight copied buildings and show width × height at the moving corner. Cancel unsubmitted work on lost capture,
lock loss, blur, dialog or role change. No commands through HUD. Offer a
palette and two-tap rectangle on touch before enabling this choice there.

## Make the pattern predictable

- Store offsets from the occupied tile nearest the bounding box center,
  breaking ties by row then column. For grid coordinates increasing right
  and down, clockwise maps (x,y) to (−y,x). Horizontal mirror negates x.
  Use integer coordinates, bounds-check both axes before flattening with
  `g.width`. Never wrap a row. Do not copy IDs, level, HP, owner, terrain
  bonus or construction progress. Reprice at destination.
- Distinguish new, identical, waiting and blocked cells with symbols as
  well as color. Show new count, gold now/total and slots consumed.
  Matching standing towers or reserved plans of the same type in the
  active land are no-ops, even at different levels. Never take ownership.
  A conflict, locked plan, illegal tile, exhausted slots or closed path
  rejects the whole stamp. Let the player adjust it. No silent partial maze.
- Accept valid plans together. Funding and physical construction happen
  per cell. A build timer and ordinary gold and slots still apply. No robot
  inventory, travel, recharge, radius, concurrency cap or head-of-line wait.
  A short local construction effect may signal starts without simulating
  individual robots. Do not add a resource economy or machinery to the lore.

## Implementation boundary

1. **Seat and campaign.** Prototype as a separate server-authorized builder
   variant in an opt-in practice run first. Count it once for party scaling
   and budget. Keep Worker as the default on old saves and for bots.
   Choose at deployment and prevent switching mid-wave to evade constraints.
   For an eventual Journey trial retain the existing character for walking,
   trails, discoveries, danger and nearby repairs. Offer an explicit Walk
   tool then LMB and a portrait focus button. Construction never moves it.
   Keep current death, redeployment and wave-end cleanup for unstarted plans.
   Test a builder-only party can still progress. A bodyless variant would
   need separate exploration, targeting and objective rules.
2. **Input.** In [input.js](../../public/input.js) resolve the variant before
   Worker shortcuts. Keep hand, box, transforms and history local. Project
   against live terrain using the existing [cursor](../../public/cursor.js).
   Do not send mousemove requests. Submit one bounded batch per gesture
   with request ID, land epoch and cells. Start with the existing 64-order
   scale as a request limit, show it before release. Never silently split.
3. **Reservation.** [actions.js](../../public/actions.js) currently derives
   `plannedBuilds` from character orders. Add a serializable list of remote
   jobs separate from walking orders. Include it exactly once in ghost
   snapshots, occupancy, [slot accounting](../../public/act1.js) and path
   validation. Use stable job and batch IDs. Validate sender, variant, land,
   bounds, types, duplicates, unlocks and capacity on the server. Stage
   against all existing plans plus the full candidate shape using
   `planPreview` rules. Check moving raider destinations too. Publish all
   reservations or none. Deduplicate retries. A stale cancellation must
   never affect a replacement at the same tile.
4. **Dispatch.** [sim.js](../../public/sim.js) currently walks to the first
   build in `h.orders`. Bypass that path for remote jobs. On each eligible
   unpaused 20 Hz tick visit pending jobs in server acceptance order then
   row/column order. Check actual affordability, crossings, occupancy and
   connectivity again with `preview`, excluding only the current reservation.
   Skip waiting cells and continue, even to cheaper jobs. Remove permanently
   invalid jobs with reason. For each success replace the reservation with
   one `placeTower` result, charge once, update `g.next` before the next
   cell and retain normal build time. Pause accepts plans without dispatch.
   Ensure ordinary movement cannot erase these jobs. Restore on reload
   without replaying starts. Profile full-board path checks under load.
5. **Balance gate.** Unlimited parallel starts remove travel and ordering
   costs. A personal keymap toggle would conceal a gameplay advantage.
   Compare identical seeds, funds and slot caps for Worker, Blueprint and
   mixed teams. Measure first functional wall, leaks, last-second reroutes,
   gold contention and teammate wait time. If Blueprint dominates, keep it
   an explicit run-wide ruleset instead of weakening it with scarce robots.
   Follow [balance verification](../balance-simulation.md) before campaign use.

## Acceptance checks

- With no towers, ghosts or clipboard, unlock a plan while the menu is open.
  Select it with E and a menu click, verify zero build requests, then drag
  on the field and verify one batch. Complete a mixed maze without Q or
  copying. Check insufficient gold, full slots, cancel back to a held
  layout, and hero E remaining a skill after a role swap.
- Four rotations or two mirrors restore exact offsets, including even-width
  bends, holes, map seams and rotated camera. Crossing a boundary rejects
  without spending. Repeating an identical stamp consumes zero slots.
- Two individually legal halves that together seal the road fail atomically.
  Two simultaneous players competing for the last slot cannot both win.
  A Worker plan and a Blueprint ghost cannot reserve the same tile twice.
- With six clear funded sites all six start on the same tick. With one
  occupied, five start. With no gold all wait. Test later funding, a builder
  standing on its own ghost, cancel during a crossing, pause, disconnect,
  save/reload and epoch changes. Verify undo never sells an ally's tower.
- Run cursor, gestures, camera, journey-orders, traversal, server and full
  suites. Follow [two-tab checks](../development.md#browser-checks) with
  both cursor modes, shared HUD, browser chrome and multi-monitor exits.
