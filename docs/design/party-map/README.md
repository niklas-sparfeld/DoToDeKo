# Continuous party and campaign map

Released through [phase 7](07-launch.md). Earlier opt-in instructions are historical. One saved campaign belongs to the group, independent of who is online. One run stays connected across an evening of different games. Every playable land gets its own destination, introduction and conclusion. The overview replaces mandatory Camp navigation. No walking, building, combat, economy or background simulation on the overview.

## Dispatch

Use “DeepSeek implement phase 3 of the party map” or “Astra review, improve and add the visuals for phase 3 of the party map”. Read this page and the linked phase. Work in order, one pass at a time. Review the actual published diff and tests before assuming a prerequisite is complete. If a phase has several batches, finish and verify them in order.

| Phase | DeepSeek delivers | Astra delivers |
|---|---|---|
| [1. Party](01-party.md) | Session independent of deployment | Reconnect review and party strip |
| [2. Encounters](02-encounters.md) | Safe transitions, suspend and retry | Recovery controls and destructive confirmations |
| [3. Playable slice](03-slice.md) | Two opening lands and Maul War | Polished selection panel and playable flow |
| [4. Briefing and results](04-results.md) | Ready state, counters, records and outcomes | Intros, celebration, results and defeat |
| [5. Campaign map](05-map.md) | Destination graph and reveal events | Clay landscape, camera, roads and animation |
| [6. All worlds](06-worlds.md) | Isolated encounters and objectives | Landmarks, previews and mode-specific screens |
| [7. Migration and launch](07-launch.md) | Conversion, cutover and retirement | Full journey review and final polish |

### Working agreement for every phase

1. **DeepSeek** owns authoritative state, validation, persistence, commands, localized content keys, small client selectors, tests and a deliberately plain working view. Use real buttons, text and lists with stable hooks and keyboard focus. Exercise all actions, disabled reasons, errors and reconnects. No bespoke art, CSS overhaul, new renderer, fake production data or hardcoded client unlocks. Supply reproducible fixtures through test helpers and document how to reach each state.
2. **Astra** reviews the diff against the contract first. Reproduce and repair defects with regression tests. Then replace only the temporary presentation through the same selectors and commands. Own layout, German wording, icons, models, animation, input and visual QA. Preserve test hooks. Coordinate any necessary contract change in code, tests and notes together. Remove replaced placeholders. Do not silently defer a logic defect to the next phase.
3. **Both** follow root AGENTS.md, [development index](../../development.md) and its publication workflow. Each pass leaves a short receipt in its phase file with commit reference or branch, entry points, selectors/actions, fixture steps, checks, remaining placeholders and risks. Astra records desktop viewport, observed states and verdict. Advance after review passes. Avoid generic frameworks and unrelated balance changes.
4. Use focused headless tests with real simulation and fixed seeds. Run the journey playthrough for route/progression changes and the normal publication check for each finished revision. For multiplayer UI use the documented two-tab checks. Check both building counters in play, TAB, bots, chat and callouts. Use voxel checks for camera/models. Desktop only. No English player-facing placeholders.

### Release boundary

Published intermediate commits must keep existing sessions playable. Until phase 7, expose the new flow only in explicitly opted-in isolated development runs with separate test state. Keep normal creation, saves and live controls unchanged. Never add a public unlock shortcut. Exercise restart and serialization from phase 1. Phase 7 switches defaults only after both passes validate conversion and the complete route.

This plan deliberately replaces the continuous departures in [contributing](../../contributing.md) and [adding worlds](../../add-world.md) for the new flow. Keep existing route prerequisites, early teaching order, mode rules and saved progress. Update standing instructions at cutover. No global shop, stars, permanent combat boosts, mandatory vote or new playable hub.

### Shared contract

- Run identity is stable. Server owns the roster, leader, chosen difficulty, campaign unlocks, progression, records and suspended attempts. Existing global chat stays connected and keeps its scope. The current encounter owns deployed actors, local gold, buildings, terrain, waves, temporary effects and checkpoints. Only that encounter can tick.
- Separate a destination ID from mode, variant, attempt ID and transition revision. Use stable catalog IDs. A replay creates a new attempt. A resume restores the same one. Campaign progress is monotonic. A replay of an early land uses its original teaching limits.
- Give clients a small read-only view of party, destinations, active stage, allowed actions, localized reasons and results. Keep camera, hover, local inspection and animation client-side. Never send parked boards or checkpoints to render the map. Reject stale actions on the server. A full snapshot can reconstruct any screen without replaying prior animations.
- Reuse the game's command and snapshot conventions. The field names in these notes describe responsibilities. Record the actual interface in each receipt so the next pass can use it without guessing.
