# 2 · Encounter lifecycle

Read the [dispatch](README.md) and phase 1 receipt. Start in public/state.js, fresh.js, checkpoints.js, save-validation.js, save-normalize.js, command-world.js and server.mjs. Use two real board fixtures before sharing lifecycle code.

## DeepSeek

1. Implement map → briefing → active → result → map. Keep the simulation's internal planning and wave phases separate. Use a simple ready stub until phase 4. Validate leader, stage, unlock, destination, revision and attempt before replacing anything. Prepare and validate the replacement first. A failed operation leaves the party and old board intact.
2. Allow the leader to suspend during play and resume from the map. Store one unfinished attempt per destination and variant, including seed, local difficulty, simulation state, objectives, counters and checkpoints. Keep multiple different worlds parked. Reject silent replacement. Explicit abandonment discards only the selected attempt after confirmation. A defeated attempt can retain a valid retry checkpoint. A completed world retains its record and permits a fresh replay.
3. Restore the live party onto the saved board by identity. Reconcile departed owners, building shares, bot seats and role restrictions. Preserve board-dependent state without rolling back campaign rewards earned elsewhere. Commit progression once per eligible event. Clear stale orders, held input and session-specific UI on transitions.
4. Force a fresh streaming baseline at board replacement, including backpressured clients. Invalidate previous commands even across a retry of the same attempt. Render plain controls for suspend, resume, abandon, checkpoint retry, restart and map return with authoritative availability.

## Astra

Review race conditions before styling. Present an unmistakable resume action with world and progress, a separate fresh start and a confirmation naming exactly which attempt will be lost. Cancel must preserve it. Check keyboard focus, double clicks, stale dialogs after leader change and absence of battlefield input behind overlays.

## Exit

Exercise journey-checkpoints, server-persistence, server-runs, server-streams and net. Suspend A, play B, restart the server, resume A and compare a seeded continuation with uninterrupted A under identical inputs. B's rewards survive. Parked ticks stay fixed. Reject duplicate launches, stale retries and corrupted restores without data loss. Confirm no parked board is in the wire snapshot. Record the receipt.
