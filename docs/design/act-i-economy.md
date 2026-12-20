# Implement local construction budgets for Act I

> **Building slots update.** For future runs, [per-player building slots](building-slots.md) supersedes the unrestricted pool below. Keep the world total, split it evenly among players and show both limits at the top right. Implemented for new runs (`buildingShares: 1`); older saves keep their previous rules.

**Implementation handoff · new Journey runs only.** Read [AGENTS.md](../../AGENTS.md) and [the development index](../development.md) first. The rules below are the implementation target. The amounts are first-pass tuning values; the live rebalanced Act I budgets and per-world findings are in [wave.json](../../config/wave.json) and the [Act I balancing record](act-i-balance.md). [Opening experiments](finished-worlds.md#what-the-opening-experiment-showed) tested only the first three gold amounts. [Campaign structure](acts.md) defines the story boundary.

## Player outcome

Spend everything saving the Ravine or keep every coin. Either way, Mosswood opens with 120 shared gold before bonuses and twenty free team slots. Every surviving Ravine tower is still there to inspect. Selling before departure cannot improve the next opening. Nobody has to visit the old map to recover money or capacity.

Act I starts in the Ravine and ends when the party defeats the Snuffer at The Blind End. Timberwatch's ticket battle is world 5. Returning there after the boss opens the Camp hub. Preserve both gates, scouting and visits. Do not implement future Acts, new currencies, chapter UI, changes to boss mechanics or a general rules engine.

## 1. Add the data and isolate the save change

Add `act1Gold` and `act1Slots` to [wave.json](../../config/wave.json). Each array has exactly ten nonnegative integer entries in frontier order. Validate both in [catalog.mjs](../../catalog.mjs), reject malformed lengths and fractional or negative amounts, and document them in [the catalog guide](../../config/README.md). These are **totals per party per world**. Keep the existing gold and cumulative buildingSlots fields for other rules.

| Frontier | World | Gold | Slots | Keep intact |
| ---: | --- | ---: | ---: | --- |
| 1 | The Ravine | 80 | 20 | Existing unlocks and countdown |
| 2 | Mosswood Pass | 120 | 20 | Spire and level II |
| 3 | The Old Foundry | 160 | 20 | Level III |
| 4 | The Sunken Road | 60 | 2 | Two pads, repairs and siege income |
| 5 | Timberwatch | 0 | 0 | Ticket battle and role switch |
| 6 | Rime Cut | 160 | 20 | Frost and winch |
| 7 | The Halyards | 160 | 20 | Barricades and breach damage |
| 8 | The Ferry Bell | 60 | 2 | Siege pads and ferry flag |
| 9 | The Lamp House | 160 | 20 | One budget for all three shutters |
| 10 | The Blind End | 160 | 20 | One budget for all pins, fixed device and existing heart floor |

Use a separate serialized `act1Economy: 1` on newly created Journey games in [state.js](../../public/state.js) before the initial checkpoint. Leave routeVersion alone. Gate every new behavior on Journey plus this flag. Validate the flag only on the current ten-world Journey route. Reject unknown versions and mismatched game/checkpoint flags. A missing flag on both means legacy behavior. Never infer it from depth or add it while restoring. Check restore paths that call fresh or onward. Save, server reload, reconnect and retry preserve the original choice. A deliberately new run uses the new rules.

Keep Endless, practice worlds and unversioned or pre-change Journeys unchanged, including cumulative slots, sales and the Last Light minimum. Preserve existing public/game.js exports.

## 2. Open each treasury exactly once

Use one small initialization function in state.js for fresh Journey and onward. Call after frontier and area are set and before saveCheckpoint. Use `g.frontier - 1` for the table index. A wave start, role swap, gate visit, shutter change or repeated boss phase must never call it.

1. On leaving a world cancel all pending orders and unpaid ghosts. Settle paid, unfinished towers as completed garrison models. Preserve type, level, owner, spent amount, tile remapping and existing physical footprint. Destroyed towers stay destroyed. Keep remapTiles, discovery, hero progress, equipment, exploration, health and status handling intact.
2. Replace the old gold balance with the new world's base. Discard surplus, with no transfer based on tower count, resale value or saved cash. Keep wave bounties, build costs, upgrades, repairs and sale rates unchanged within the current world. Do not add a final-wave payout to the next treasury.
3. For a funded world add 20 per active Prospector stack using the existing coin buff calculation exactly once, then add any deferred find and clear it. Bypass the old onward bonus and the gold floor in [setupLight](../../public/light.js) for these games only. Preserve its other effects. Timberwatch starts at zero and pays no recurring bonus. Its victory opens Rime Cut once through finishCamp.
4. In [explore.js](../../public/explore.js), a newly collected cache pays the current funded world even if found on an older trail. Preserve the immediate Prospector find award separately from its recurring bonus. If collection occurs with no funded world, store only that immediate award as optional nonnegative integer `pendingFindGold` for the next funded reveal. Validate and checkpoint it. Never bank ordinary earnings. Preserve the existing found-site guard. After the boss leave deferred finds saved at Camp for a future road, without adding a spend action.
5. At the existing successful final-pin resolution in [sim.js](../../public/sim.js), close the last treasury, zero spendable gold, clear outstanding construction orders and finish paid builds before the gates checkpoint. Do this only when gates are actually awarded. ReturnCamp changes depth to 5 while frontier stays 10. Neither returning nor scouting reopens either treasury. Use the existing gates state as the completion signal.
6. Retry restores the saved reveal snapshot directly. Never recompute its gold using today's catalog or award bonuses again.

## 3. Enforce one active construction area

Use a shared predicate for simulation, UI and bots. For flagged games a funded battlefield exists when there are no gates, no ticket battle and the frontier is a construction world. A tile belongs to it when `sectorOf(g, i) === g.frontier`. Use [world.js](../../public/world.js) helpers with g.width. Timberwatch occupies two blocks. Never use a saved screen coordinate, tower owner, camera depth or a hard-coded column shift.

- **Commands.** In [actions.js](../../public/actions.js) check immediate preview, queued placement, execution, upgrade, sell and repair targets. Reject any selection containing an old tower before computing a transaction. Preserve fixed-device protection and existing reach rules for repairs. Reject stale commands without charging gold, modifying towers or refreshing a route. Keep free-camera building. Any builder may manage current team towers. Planning refunds 100%, combat refunds the existing rounded-down half.
- **Slots.** Use a single shared pool for this version. Count all standing player-built local towers including construction and disconnected owners. Exclude old towers, fixed devices and lane structures. Each queued local build reserves one team slot until canceled, skipped or started. Count all players' reservations, exclude the executing order exactly once and check immediate orders against reservations too. Waiting for gold reserves a slot without spending. Canceling, selling or losing a tower releases its slot as applicable. Never repartition on role or seat changes. A lone builder can use both siege pads while others play heroes. Keep owner attribution for stats.
- **Combat.** Skip old towers in fireTowers and target selection even within range of the seam. Prevent damage, breach targeting and repair of retired structures. Keep active fixed devices functional. Preserve physical collision and line of sight, existing route and connectivity checks, moving destinations and g.next. Leave the keep at the current frontier. Verify the return road and side trails are reachable without selling locked defenses. If a valid layout traps players, fix traversal before shipping.
- **Bots.** In [balance/bot.mjs](../../balance/bot.mjs) bypass liquidateObsolete for this version. Restrict build candidates, damage estimates, upgrades, repairs and slot checks to the same legal battlefield. Keep companion safeguards for human plans. Check waiting bots reconsider after another player frees a slot.

## 4. Explain the change in play

Before the first purchase show “Gold is for this land. Your towers stay here. Mosswood starts with 120 gold.” Generate amounts from the catalog. At each reveal give one brief handover notice, for example “9 towers guard the Ravine. Mosswood supplies 120 gold.” Show bonuses separately. Avoid a confirmation dialog or an extra countdown. Explain the ticket battle and the first funded stop after it.

Show team usage and reservations consistently in [hud.js](../../public/hud.js), the [server roster](../../server.mjs) and [Tab dashboard](../../public/roster.js). Example “Team towers 12/20 · 2 queued” means six available. Keep individual kills and ownership. Hide spending controls at Camp. Retain the old personal wording on legacy games.

On an old tower show “Guarding the Ravine”, builder, type and level. Remove sale, upgrade and attack previews. Keep the actual layout visible. Mark secured lands with a lit watchfire on the overview. Mixed selections must explain why management is unavailable. Update README rules, in-game help and relevant journal hints together. Reconcile the older [lore](../lore.md) sentence about using discoveries on earlier defenses with this handover when implementing. Keep journal voice, dates and unlock columns. Add no new plot event.

## 5. Verify before publishing

Add deterministic tests with explicit seeds. Use existing test files where practical. Run focused tests after each step.

| Test area | Required assertions |
| --- | --- |
| content, journey, expedition | Bad tables rejected. Reach each frontier with zero and with 999 gold, same base either way. Selling an upgraded tower before transition has no effect on next gold. Same-world wave advances preserve funds. |
| journey-orders, traversal, collision | Old tower survives remapping past the double-width camp. No seam fire, remote edits, mixed sale, repair, breach or queued exploit. Current devices work. Old paths remain usable. |
| journey-checkpoints, explore, server | Game and checkpoint round-trip. Both legacy formats retain their behavior. Two coin stacks yield 160 at Mosswood. A deferred 12 adds once. Repeated retry, late join and reload duplicate nothing. Reject invalid flags and pending amounts. |
| last-light, lane, camp | Both pads work. Camp loss and retry pay nothing. Winning once opens Rime Cut. Each shutter and boss retry within the fight preserves spending. Gates close the economy before save. Return, scout both ways, visit and reload without changing funds. |
| roster, companions, balance | With one slot left and two simultaneous orders exactly one reserves it. Test cancel, gold wait, destruction, role swap, disconnect and rejoin. No bot sells garrisons. Legacy personal caps still work. |

Follow [balance simulation](../balance-simulation.md) for affected baselines. On the host run from the worktree root under Node 24, following the VM exceptions in AGENTS.md.

```sh
mise x node@24.20.0 -- node catalog.mjs
mise x node@24.20.0 -- node balance/cli.mjs --suite quick
mise x node@24.20.0 -- node balance/cli.mjs
mise x node@24.20.0 -- node --test
```

Repeat the [opening comparison](finished-worlds.md#what-the-opening-experiment-showed) with actual local slots and retired towers. Record first-wave losses, gold at entry and exit, use of upgrades, queue stalls and remaining hearts. Compare seeds 1–4 with cautious and spend-all policies. Investigate any opening loss against the earlier results before tuning. Test later sites at 160 versus 60 for defense maps, with no caches, solo and with mixed parties. Demonstrate a winning plan for each site. A passing opening simulation says nothing about boss balance.

For the opening check, run this from the repository root after implementation. It uses real Journey transitions without overriding gold or forcing sales. Inspect the first two goldEnd values for the next world's opening balance. The third is entry to Sunken Road.

```sh
mise x node@24.20.0 -- node --input-type=module <<'JS'
import { buildJobs } from './balance/scenarios.mjs'
import { runMatch } from './balance/runner.mjs'
for (const job of buildJobs('standard').filter(j => j.scenario === 'journey:rowan')) {
  for (const spend of [false, true]) {
    const policy = { ...job.policy, liquidateOld: false }
    if (spend) policy.bankCap = 0
    const r = runMatch({ ...job, frontiers: 3, policy })
    console.log(job.seed, spend, r.outcome, r.hpEnd, r.areas.map(a => a.goldEnd))
  }
}
JS
```

Follow the [two-tab checks](../development.md#browser-checks) on desktop and narrow layouts. Include a human builder and hero, then a companion, a simultaneous last-slot race, inspecting an old tower and returning to Camp. Run voxel tests for overview or model changes. Report observed results, untested paths and intentional baseline changes. Keep this diff limited to Act I.
