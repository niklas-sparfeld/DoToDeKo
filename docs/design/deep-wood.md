# Deep Wood quintology

> **Historical design note.** The connected Camp road, walking triggers and gate-to-gate forest travel described below were retired in the forward-only cleanup. Current forests are independent campaign destinations with isolated boards launched from the party map; the encounter mechanics and route order remain current.

Worlds 11–15 · [Design index](README.md)

The north road from Timberwatch opens after Rook. The Greatwood teaches
the team to defend three approaches. The Three Watches turns those roads
into a shared building challenge. The last three worlds add specializations,
combined weapons and a growing army in turn.

## Journey order

The first walk continues through the Greatwood into the Three Watches.
After each subsequent victory, press play to enter the named next forest.
After the Gathering Storm, the route ends. The continuous Camp road enters
the available forest directly; there is no destination picker and no
return-to-Camp teleport. If players ever need to go back, they must travel
back. The server keeps progress, checkpoints and unrevealed reinforcements.

| World | Encounter | What players learn |
| --- | --- | --- |
| 11 | [The Greatwood](greatwood.md) follows Rook | Scout under shared fog, secure forward rings and break the siege |
| 12 | [The Three Watches](three-watches.md) follows Greatwood | Choose a trade and coordinate local auras across six clearings |
| 13 | [The Forked Path](deep-wood-13.md) follows Three Watches | Eight level IV choices, four targeting priorities and three tactical enemies |
| 14 | [The Ironwood](deep-wood-14.md) uses 13's tower and enemy rules | Three two-trade weapons, three more enemy types and coordinated groups |
| 15 | [The Gathering Storm](deep-wood-15.md) uses both prior toolsets | A recurring army, secret additions and one decisive boss wave |

Use the [competitor research](tower-defense-research.md) for the reasoning
behind specializations, legible enemies, targeting and route previews. The
last three plans cover the builder challenges. Recipe access for solo
players, consent rules, tie breaks and the sample round schedule are proposed
first trials. Test them before treating them as permanent rules.

## Builder defense contract for Worlds 13–15

- Continue the forest sequence through the continuous road and next-forest
  transitions. Winning opens the next outing. Keep each independently replayable with its own stable ID,
  version, seed, treasury and checkpoint. Earlier wins in existing saves
  count. Only the available plans and learned mechanics carry forward.
- Keep Foreman and Engineer, one Watch trade per seat, duplicate picks,
  shared gold, construction queues, per-seat shares and team capacity.
  Show both counters beside gold, including reservations, seat dots and
  hover details. Preserve trade and ownership through takeover and reconnect.
  No bots required to unlock content.
- Keep the entire build area and roads visible. Expand from connected
  clearings to a broad front. Show paths and affected coverage during edits.
  Use world-width tile IDs and the same routing rules as combat. Preserve
  routes from every entry and moving destination to the keep, including
  raiders' next steps. Never let a generated shortcut erase a whole approach.
- Use automatic fire and the existing heart defense. Survive final cleanup
  with hearts remaining. For the first trial, make a boss leak fatal in 15 so victory requires
  its defeat. Keep the existing continuous waves and live construction in
  13–14. Only 15 waits for commitment every round and locks combat orders.
- Teach one decision at a time with short German instructions, silhouettes,
  icons and visible effects. Use soft counters throughout. Keep new mechanics
  local to these outings. Preserve all earlier worlds, Endless and saves.

## Release checks for Worlds 13–15

1. Follow [Adding a world](../add-world.md) for catalog rows, mechanical gates,
   German strings, map and lifecycle ownership, Camp actions, checkpoints
   and tests. Start from the Three Watches owners in the
   [development index](../development.md). Register new owners there.
   Keep the first implementation local. Extract shared rules only when
   the next world actually needs them.
2. Build one playable encounter before tuning the full sequence. Use
   deterministic, serializable 20 Hz simulation, server-validated commands
   and the existing game facade. Keep tuning in configuration. Test legal
   campaign launch, failure, retry on the same seed, fresh outing, reload
   during combat and completion on a current save.
3. Exercise each new decision with bots and humans. Use the
   [balance workflow](../balance-simulation.md), including the CLI and quick
   suite. Add direct seeded scenarios for the new outing where existing
   suites do not cover it. Compare equal spending on identical maps, record
   leaks by approach and inspect outliers on held-out seeds. Demonstrate
   Normal clears for each solo trade, duplicate and mixed pairs.
4. Follow the [desktop and two-tab checks](../development.md#browser-checks).
   Verify German inspection, placement, both gold-panel counters, bot
   takeover, reconnect and consistent results. Cover roster, voxel,
   journey-checkpoints, forest-lifecycle, persistence and the plan's focused
   cases. Run catalog validation and the full repository check per
   [AGENTS.md](../../AGENTS.md). Record evidence and remaining playtest gaps.

## Scope boundary

Keep the existing economy and trades. Defer ordinary-tower fusion, further
upgrade tiers, tower XP, elemental systems, drafting, new resources, flying
or destructive enemies, adaptive enemy AI and permanent power progression.
Leave heroes, shooting, flag objectives and multi-phase boss puzzles to
other outings.
