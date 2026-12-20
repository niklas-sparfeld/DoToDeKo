# Overhead controls local verification notes

Status · 19 December 2026 · implementation on `main` after the cast-mode,
control-group, camera-focus and selection/targeting passes. This records what the repository
checks locally and what still needs a native side-by-side comparison. It does
not claim measured parity with Warcraft III or League of Legends.

## Landed behavior

- **Camera and cursor modes** — native absolute tracking and click-to-resume
  Pointer Lock with a software cursor, shared edge/arrow/MMB/minimap camera
  ownership, Escape/release key, Settings sliders for cursor sensitivity and
  edge scroll speed, and modal/text unlock paths.
- **Selection and bindings** — explicit local worker/towers/inspect/none
  state, marquee/double-click rules, stable tower IDs, per-role rebindable
  builder/hero commands, skill and item slots, ping/camera shortcuts and shared
  visible-button shortcuts. Settings are stored in this browser only.
- **Orders** — validated move, chase, attack-move, hold, stop, patrol, follow
  and bounded suspend; held RMB steering; local immediate order markers.
- **Combat feel** — deterministic 20 Hz windup, release and recovery; moving
  before release cancels, moving after release keeps the hit and next-ready
  time, and reissuing attack retargets without resetting the cooldown.
- **Command polish** — per-slot Normal / Quick / Quick + indicator cast modes
  with self-only immediate casts, builder control groups (`Ctrl+0–9`,
  `Shift+digit`, digit recall, double-tap center), tower subgroup cycling on
  `Tab` with `Ctrl+Q/R` scoping, `Page Up/Page Down` zoom, held
  `Insert/Delete` temporary rotation, `G`/`Alt+click` pings and `O` pinned
  stats dashboard.
- **Camera focus** — persistent follow lock (`Y` or visible lock button),
  hero hold-to-center (`Space`, `F1`) and hero hold-to-peek on live teammates
  in scoreboard order (`F2–F5` until rebound), with temporary focus overriding
  follow lock and release restoring the prior locked follow. Builder `Space`
  cycles up to eight recent located pings per current area, retaining recent
  pings after they expire while skipping other/expired scopes; `Backspace`
  cycles revealed sector keeps.
- **Selection and targeting polish** — Ctrl-click gathers visible towers of
  the same type, `Ctrl+C`/`Alt+C` centers the current selection or inspection,
  and a rebindable attack-only target mode (`V` by default) accepts enemy
  clicks while a ground miss does nothing. Clicking the worker portrait selects
  and centers the builder; builder `Tab` stays dedicated to tower subgroups
  while `O` pins the stats dashboard for either role. Hero `Space`/`F1` snap immediately
  on keydown and continue tracking while held, with a visible center button
  beside the minimap; holding `C` reveals detailed current hero stats while
  `Ctrl+C` cycles the HUD basic stat strip between Combat and Vitals.
  `Ctrl+click` sends a caution ping with a diamond marker distinct from the
  standard alert flag. Rebound keys refresh HUD shortcut badges, skill/item
  tooltips and guided-tip text immediately.
- **League controls completion** — Hero `Tab` is a held glance and `O` or the
  player count pins the dashboard; releasing unpinned `Tab` hides it. `Esc`
  closes the highest layer (chat, modal, pinned dashboard, targeting, inspect
  or selection) before opening the Menu when nothing remains. Context menus
  are suppressed only on game surfaces, editable fields and keyboard-focused
  HUD buttons keep native activation/navigation, double-click guards cover
  purchases, learning and item use, and out-of-range approach casts replace
  prior intent even while paused before walking into range and revalidating.
  Cast indicators use the same range, cover and dash-landing checks as
  execution.

## Automated checks

Focused coverage added with the implementation:

| Area | Tests |
|---|---|
| Cursor confinement, edge intent, ownership, pan speed and Settings dialog | `cursor.test.mjs`, `camera.test.mjs`, `settings.test.mjs` |
| Selection, reconciliation, projected marquee/double-click | `selection.test.mjs` |
| Local bindings, conflict swapping and labels | `bindings.test.mjs` |
| Cast mode storage, cycling and modifier resolution | `castmodes.test.mjs` |
| Control groups, live-member resolution, subgroups and scoping | `groups.test.mjs` |
| Teammate peek ordering, missing allies, focus priority, ping alerts and base stops | `camera-focus.test.mjs` |
| Attack target priority | `bindings.test.mjs` |
| Attack-move, hold, stop, patrol, follow, suspend, tower identity | `controls.test.mjs`, `combat-feel.test.mjs` |
| Hero basic-stat cycling, held Tab/pinned dashboard, keyboard focus rules and League wiring | `lol-controls.test.mjs` |

Before publishing this pass run `node catalog.mjs`, the full
`node --test` suite, and the focused balance checks. These client-side
controls changes do not alter simulation or bot behavior; the standard
balance baseline should remain unchanged. Browser two-tab desktop checks still
follow [development.md](../development.md#browser-checks).

## Defaults implemented (hypotheses, not native measurements)

| Detail | Current value / rule |
|---|---|
| Edge band | 10 CSS pixels |
| Edge pan speed | 1100 projected px/s at default 1×, diagonals normalized, adjustable 0.25×–4× in Settings |
| Frame cap | 50 ms elapsed per frame |
| Cursor sensitivity | 0.25×–4× slider in Settings, default 1× |
| Cursor release key | Backquote by default, rebindable in Settings |
| Double-tap window | 350 ms (towers and control-group centering) |
| Attack-move cursor priority | 2.5-tile radius around the clicked point, then nearest-to-hero fallback; stable distance then ID tie-break |
| Basic-attack windup | `min(4, max(1, round(delay * 0.25)))` ticks at 20 Hz |
| Cast modes | Normal, Quick and Quick + indicator per skill slot; default Normal |
| Skill/item defaults | Q/W/E/R, 1/2/3/5, U; rebindable per browser |
| Camera shortcuts | Page Up/Page Down zoom, held Insert/Delete returns to the prior angle, Y toggles persistent follow, hero Space/F1 centers while held, hero F2–F5 peeks at live teammates, builder Space cycles recent pings and Backspace cycles keeps |
| Control groups | Digits 0–9, local per run/area, missing members skipped |
| Detailed stats | Hero `C` held reveals health, damage, attack interval, move speed, armor and range; `Ctrl+C` cycles basic Combat/Vitals strips |
| Hero Tab / Esc | Hold `Tab` for a glance; `O` or the player count pins. `Esc` closes the top layer first, then opens the Menu |

## Deliberately omitted or deferred
- Idle auto-attack acquisition remains a separate balance decision.
- Champion-only target filtering is omitted until hostile champions exist.
- Side-offset and semi-locked camera presets are omitted; fixed-center follow
  lock is the supported locked mode.
- Vision pings and extra chat channels are omitted; location pings include
  alert and caution variants, and the game keeps its single shared chat
  channel.

## Still required: native fidelity sign-off

This environment cannot run classic Warcraft III or League of Legends, so the
following side-by-side measurements are still open. Record game build, layout,
bindings, camera settings, resolution and frame rate, then compare matching
gestures with fresh classic worker and Click-to-Move profiles:

- Edge activation distance, crossing time in screen widths, diagonal speed,
  MMB direction, wheel/Page zoom steps, rotation return behavior and drag
  threshold.
- Double-tap window, empty-click behavior, Shift release after building,
  minimap behavior under Pointer Lock, held-RMB refresh cadence.
- Attack-move search radius, attack release/next-movement frames and cast
  cancellation timing with input timestamps and repeated with latency.
- Browser differences: Escape/Alt-Tab/OS interruption, 50 ms simulation ticks,
  pointer-lock denial, browser-reserved shortcuts (Ctrl+W/R, F1/F5, F11/F12,
  Tab, Shift+RMB) and mixed-DPI/multi-monitor seams.

Treat every row above as a tunable hypothesis until those measurements are
captured.
