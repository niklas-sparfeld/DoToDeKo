# Blueprint Builder local verification notes

Status · 19 December 2026 · opt-in Endless practice variant implemented.

This records local behavior and automated coverage. It does not claim native
Factorio fidelity or replace the balance gate before a Journey campaign trial.

## Landed behavior

- **Seat and campaign** — Endless runs can opt in with the lobby **Blueprint
  Builder (practice)** checkbox. Worker remains the default for old saves,
  bots, Journey and runs without the flag. Blueprint (`type -2`) shares the
  Builder seat, counts once for party scaling/budget, uses the same body for
  walking, discovery, danger and nearby repair hooks, and cannot be switched
  to or from mid-wave. Unstarted jobs clear on redeployment, death, wave end
  and land change.
- **Buildings menu and quickbar** — A persistent clickable Buildings button
  and Buildings (E) toggle the full available-plan grid with icon, name, cost,
  shortcut, shared gold and free slots. Unaffordable plans stay selectable.
  Clicking a plan or quickbar slot (1–9) equips its type, closes the menu and
  never builds from the HUD. E/close restores the previous hand; opening
  mid-stroke cancels the unsent stroke and suspends field gestures and edge
  scrolling. Hover/focus uses the shared tower tooltip.
- **Hand, painting and layouts** — Q clears a held hand/gesture or picks an
  unlocked base type from a tower or accepted ghost under the cursor. Clear empties the hand on touch. LMB
  click/drag paints one type, retaining turns and deduplicating revisits.
  Releasing over the HUD or outside the map cancels placement. A layout
  stamps once per click and stays equipped. RMB
  removes only your own pending ghost. W/Walk equips a one-shot walk tool,
  and F1 or the portrait button centers the Blueprint body.
- **Copy, history and transforms** — Ctrl+C selects a rectangle of tiles.
  The outline follows terrain and shows width × height. Both corner tiles
  count. Visible towers and accepted plans, including teammates' designs,
  get a stronger highlight. Fixed devices and hidden sites are excluded. Patterns
  store only relative types and holes from the occupied tile nearest the
  bounding-box center (row then column tie-break). Ctrl+V recalls the latest
  layout; Shift+wheel browses up to 20 distinct layouts for that seat/run and
  consumes the wheel while browsing. R/Shift+R rotates in grid coordinates;
  H/V mirror horizontally/vertically while keeping the anchor under the
  cursor. Touch copy uses two taps for the box corners; Buildings and the
  quickbar are clickable.
- **Undo/redo** — Ctrl+Z cancels the remaining unstarted ghosts from the last
  stroke/stamp, reports already-started cells left intact, and never refunds
  started towers. Ctrl+Shift+Z sends only canceled cells as a fresh validated
  batch with a new request ID. The server reports exactly which cells were
  accepted or canceled, so manual removals stay removed. Stale job IDs/requests never remove a
  replacement on the same tile.
- **Atomic reservation and dispatch** — A batch is limited to 64 cells and
  checked as a whole for bounds, land/epoch, buildability, unlock, duplicates,
  conflicts, slots, path connectivity (including moving raider destinations)
  and anchors. Identical same-type overlaps with standing towers or planned
  ghosts (at any level) are no-ops; no ownership transfers. New reserve jobs
  are serialized in `g.blueprintJobs` and included in ghost rendering,
  occupancy, slot accounting and path previews. On each unpaused 20 Hz tick,
  pending jobs are visited in acceptance/batch then row/column order; funded
  clear cells start together with normal gold spending and build timers,
  waiting cells stay, and permanently invalid jobs are removed with a reason.
  Pause accepts plans without dispatching, `snapshotState`/`restoreState`
  preserve pending jobs without replaying starts.
- **Leaving constraints intact** — Default Worker UI, bot destinations,
  saves and balance baselines are unchanged outside the opt-in variant.
  Ctrl+X, Alt+D, Alt+U and Alt+B remain later tools as described in the
  proposal.

## Automated checks

| Area | Tests |
|---|---|
| Pattern anchors, rotations/mirrors, row bounds, interpolation and history | `blueprint.test.mjs` |
| Builder variant availability, wave switching lock, party scaling | `blueprint.test.mjs` |
| Atomic batches, overlap no-ops, retries, stale cancellation, menu/quickbar/clipboard/undo input | `blueprint.test.mjs`, `builder-input.test.mjs` |
| Parallel dispatch, waiting/crossing, pause, invalid cleanup, save/restore | `blueprint.test.mjs`, `controls.test.mjs` |
| Existing Worker, hero, Journey, save and balance behavior | full suite, standard balance check |

## Browser checks

Two local Chrome sessions shared an Endless practice run. Desktop and
390-pixel touch input both equipped a plan, built a tower and copied it.
The touch session used two corners and Clear. Both sessions saw the same
gold, paused reservations, undo, redo, construction, upgrades, sales and
wave start. The touch session reloaded into its Blueprint seat. A separate
Chrome run verified pointer lock, E, a number key and map placement.
Desktop and touch copied the same layout after rotating between corner
selections. Edge scrolling moved the far corner while keeping the first tile fixed.
Toolbar hit tests also covered 768, 1024, 1280 and 1400 pixel widths.

## Still required before campaign use

- Run the Worker vs Blueprint vs mixed-team balance gate with identical seeds,
  funds and slot caps (first wall, leaks, reroutes, gold contention, teammate
  wait). Blueprint is currently opt-in practice only and has no balance
  baseline entries.
- Measure full-board path checks under parallel batches and verify a
  live server restart with pending plans.
