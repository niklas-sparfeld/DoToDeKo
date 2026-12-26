# Overhead controls native sign-off

Status · implementation landed; native comparison still open. The desktop
overhead controls, rebinding, selection, cast modes, camera focus and HUD
behavior are covered by the automated suite and documented in the in-game help.
This note preserves only the pending comparison and deferred items; current
defaults live in code, settings storage and tests.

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

Treat every behavior above as a tunable hypothesis until those measurements are
captured. Follow [development.md](../development.md#browser-checks) for
desktop two-tab checks and [balance-simulation.md](../balance-simulation.md)
before changing simulation behavior.
