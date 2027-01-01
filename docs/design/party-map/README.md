# Continuous party and campaign map

Released through [phase 7](07-launch.md). Earlier opt-in instructions are historical. One saved campaign belongs to the group, independent of who is online. One run stays connected across an evening of different games. Every playable land gets its own destination, introduction and conclusion. The overview replaces mandatory Camp navigation. No walking, building, combat, economy or background simulation on the overview.

## Current ownership

See [development](../../development.md#contracts) for save formats and
[adding worlds](../../add-world.md) for board construction. Party seats,
launches and results use the same campaign flow in production and tests.
The old waiting room, arbitrary board swaps and direct world creation have
been retired. A local reset is available only in the two practice grounds
that support it. Use [campaign fixtures](../../../tests/campaign.mjs) to
prepare route progress between isolated server restarts.

## Follow-up work

1. **Retire the predecessor server harness.** `server.mjs` still has a separate
   creation, readiness, roster and persistence path for `--fixture-legacy`.
   Move `server-*.test.mjs` and the client and remote runners to campaign
   fixtures in batches. Verify seat recovery, bot takeover, wire patches,
   catalog reloads and comparable loads before deleting the switch. Keep raw
   format 4 inputs for conversion tests.
2. **Separate connected Journey fixtures from live simulation.** Audit
   `fresh.js`, `state.js`, `continuation.js` and the forest lifecycle modules
   together with `tests/journey.mjs` and the balance runners. Decide how to
   handle converted attempts before deleting coordinate remapping and Camp
   snapshots. Verify current and parked attempts, retries and rejection of
   unsupported files without writes.
3. **Compare the three timed forest wave loops.** `three-watches.js`,
   `forked-path.js` and `ironwood.js` now share grants. Before sharing packet
   scheduling and wave advancement, compare fixed-seed spawn ticks, roads,
   warnings and checkpoint replay for solo and multiplayer. Keep solo packet
   selection, splits, recipes and the separate Gathering Storm ready rounds
   with their owners.

## Historical implementation receipts

The numbered notes below record intermediate behavior. Their switches,
temporary commands and rollout instructions are obsolete.

| Phase | DeepSeek delivers | Astra delivers |
|---|---|---|
| [1. Party](01-party.md) | Session independent of deployment | Reconnect review and party strip |
| [2. Encounters](02-encounters.md) | Safe transitions, suspend and retry | Recovery controls and destructive confirmations |
| [3. Playable slice](03-slice.md) | Two opening lands and Maul War | Polished selection panel and playable flow |
| [4. Briefing and results](04-results.md) | Ready state, counters, records and outcomes | Intros, celebration, results and defeat |
| [5. Campaign map](05-map.md) | Destination graph and reveal events | Clay landscape, camera, roads and animation |
| [6. All worlds](06-worlds.md) | Isolated encounters and objectives | Landmarks, previews and mode-specific screens |
| [7. Migration and launch](07-launch.md) | Conversion, cutover and retirement | Full journey review and final polish |

### Shared contract

- Run identity is stable. Server owns the roster, leader, chosen difficulty, campaign unlocks, progression, records and suspended attempts. Existing global chat stays connected and keeps its scope. The current encounter owns deployed actors, local gold, buildings, terrain, waves, temporary effects and checkpoints. Only that encounter can tick.
- Separate a destination ID from mode, variant, attempt ID and transition revision. Use stable catalog IDs. A replay creates a new attempt. A resume restores the same one. Campaign progress is monotonic. A replay of an early land uses its original teaching limits.
- Give clients a small read-only view of party, destinations, active stage, allowed actions, localized reasons and results. Keep camera, hover, local inspection and animation client-side. Never send parked boards or checkpoints to render the map. Reject stale actions on the server. A full snapshot can reconstruct any screen without replaying prior animations.
- Reuse the game's command and snapshot conventions. The field names in these notes describe responsibilities. Record the actual interface in each receipt so the next pass can use it without guessing.
