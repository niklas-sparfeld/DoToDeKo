# 4 · Teach the world and celebrate the result

Read the [dispatch](README.md) and phase 3 receipt. Inspect config/progression.json, public/locales/de, combat.js, sim.js, maul.js, checkpoints.js and existing player statistics before adding counters.

## DeepSeek

1. Supply German briefing data for each slice world. One goal, one highlighted novelty, up to three instructions with actual controls and model/icon references. Explain placement in Ravine, the same-slot upgrade in Mosswood and the defense versus income decision in Maul. Reuse existing hints after copy review.
2. First launch waits for all connected participating humans. Bots are ready automatically. No mandatory countdown. Joiners during briefing join the ready set. Disconnects leave it. Require a human before starting. After launch late joiners get a local recap without stopping others. Allow reopening help locally, compact replay briefs and direct checkpoint retries. Reset readiness on a new launch.
3. Count resolved enemy deaths once at the authoritative event, including simultaneous splash kills. Separate leaks, despawns, friendly kills and sends. Attribute to the correct seat at the event, retaining departed players and bots. Keep team totals even for unattributed kills. Track active simulation time excluding briefing, pauses and suspension. Restore counters with checkpoints. A fresh replay resets them.
4. Freeze the result once at the actual terminal signal. Atomically persist outcome, team totals, player rows, newly opened destinations and eligible records with completion. Reconnect or repeated clicks cannot grant rewards twice. Key comparable records by destination, variant and difficulty. Keep victories, completed difficulties and applicable bests. Never invent historical totals.
5. Render a plain briefing, readiness count, summary table and leader controls. TD shows creeps killed, waves, lives, towers and damage. Maul shows sends, income, lives taken and defended creeps. Support win, loss and draw. Offer map, replay or valid checkpoint retry. Clients can inspect results without controlling the party.

## Astra

Review counter reconciliation and terminal timing. Frame the actual board behind the intro, with a readable overlay and recognizable model demonstration. For Mosswood show the real tower before and after upgrading. On victory hold the frozen battlefield briefly and allow immediate dismissal of the celebration. Lead with three or four team figures, then player contributions, records and unlocks. On defeat show distance reached and put retry first. Avoid empty columns, forced waits and false victories.

## Exit

Test solo, two humans, bots, disconnect on last ready, join during combat, simultaneous kills, checkpoint replay, draw, restart at result and duplicate final commands. Verify the last kill is counted and the next wave never starts behind the overlay. Cover i18n, combat, maul, journey-checkpoints and server persistence. Record the receipt.
