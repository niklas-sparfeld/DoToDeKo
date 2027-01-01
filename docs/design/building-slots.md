# Per-player building slots in each world

**Design decision · implemented.** This is the reference for future worlds,
construction changes and HUD redesigns. It supersedes the original unrestricted
team pool in the [Act I local economy](../../config/README.md#construction) and
[The Greatwood](greatwood.md). Campaign destinations and world-selected Endless
boards always use the per-seat split; area-only practice boards keep their
cumulative rules. Keep this requirement and its regression tests when replacing
either system.

**Each world has one team building limit. Divide it evenly among all players.
Enforce both limits and always show both counts inside the gold panel while building
is available.** A player who has used their share cannot spend a teammate’s
unused slots. Extra players never increase the world total.

## Allocation

Use the active world's configured total, including small and zero budgets.
Greatwood's three roads share one world. On entering a new world, start with
its full allowance. Neither unused capacity nor earlier garrisons carry into
the count. A wave change, camera pan, reconnect or reload grants no new slots.

Count each deployed player seat once, including heroes and AI companions.
Exclude spectators and empty seats. Robots act for their owner. Follow the
existing seat order in [state.js](../../public/state.js). For N seats and S
slots give each seat floor(S/N), then one extra to each of the first S mod N
seats in ascending seat ID order. With no seats, accept no builds.

| World total | Players | Personal limits in seat order |
| ---: | ---: | --- |
| 20 | 1 | 20 |
| 20 | 2 | 10, 10 |
| 20 | 3 | 7, 7, 6 |
| 20 | 4 | 5, 5, 5, 5 |
| 2 | 3 | 1, 1, 0 |

**Role consequence.** Only Builders can currently place towers. A Builder
with two heroes can therefore build at most seven of twenty if seated first.
Keep the heroes' shares available for role changes. Check mixed parties and
low-cap worlds in balance simulations before rollout. Lending, delegation or
changing who can build would require a separate design decision.

**Roster handling.** Ownership follows the seat through role changes,
AI takeover and reconnect. Recompute shares on actual membership changes only.
Preserve existing towers and accepted orders. Count departed owners' remaining
structures against the world total. Show any excess honestly (e.g. 8/7) and
block new placements until both limits have room.

## Gold panel in the top-left HUD

Keep the slot display inside the same resource panel as gold, beside the
gold and keep health. Use the existing building icon, two visible used/limit counters and a strip of
dots grouped by seat. Each dot represents one slot. Here seat 1 is local.

```text
You 0/7       Team 0/20
[○○○○○○○]  ○○○○○○○  ○○○○○○

You 3/7       Team 5/20
[●●◐○○○○]  ●●○○○○○  ○○○○○○
```

Solid means standing or under construction, half-filled means reserved and
hollow means free. Both counters include reservations. In the second example
you can place four more. Outline your group and use player colors as an
additional cue. Hover or focus reveals names, built and reserved counts,
and remaining shares, including seats with zero. Provide the same information
as accessible text. If ownership exceeds a share, show excess separately in
the breakdown and keep the team count accurate.

Keep both numbers visible. Avoid covering gold or wave controls. Hide the widget in worlds
without construction. Show 0/0 for a zero-share player in a buildable world.
At 7/7 and 7/20, highlight **You** and explain “Your building slots are full”.
When the team is full, highlight **Team** and explain “World building limit
reached”. Keep upgrades available subject to their usual rules.

## Implementation and regression checks

[buildingSlotUsage](../../public/building-slots.js) supplies both counts for
campaign runs. [buildingCap](../../public/state.js) returns the seat share.
Preserve current saves, retries and area-practice cumulative modes.

- Derive per-seat and team usage together from authoritative towers and orders.
  Cover [Act I](../../public/act1.js), Greatwood and every placement path in
  [actions.js](../../public/actions.js), including preview, queues, blueprint
  batches, execution and bots. Check both limits atomically for each acceptance.
- A queued build reserves one slot immediately, even while waiting for gold.
  Transitioning to construction replaces its reservation exactly once.
  Cancellation, failure, sale or destruction releases the corresponding slot.
  Exclude upgrades, repairs, fixed devices, lane structures and old garrisons.
- Feed the same counts to [refreshBuilds](../../public/hud.js), the
  [roster](../../public/roster.js), placement feedback and help text. Update
  [progression guidance](../../config/README.md#progression) and
  [progression.json](../../config/progression.json) with the implementation.
- Add permanent tests alongside act1.test.mjs, journey-orders.test.mjs,
  blueprint.test.mjs and Greatwood coverage. Keep the unrestricted-pool
  assertions on area-practice fixtures. Prove 7/7 blocks an eighth order at
  7/20, seat 2 can still build, and seat 3 cannot exceed six. Race two
  commands for one eligible slot. Verify cancellation, completion, sale,
  destruction, takeover, save/reload and a fresh world.
- Follow the [two-tab checks](../development.md#browser-checks) on desktop.
  With three seats, compare seats 1 and 3 after seat 1
  queues one build. Expect **1/7 and 1/20** versus **0/6 and 1/20**. Check
  that completion changes only the dot style and cancellation before building
  restores both views. Run the full suite and the balance quick suite.
