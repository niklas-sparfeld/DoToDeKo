# Foreman and Engineer implementation handoff

Proposed gameplay changes. The current Worker and Blueprint controls remain the starting point. Foreman and Engineer are working names for those two choices. Keep the existing Builder seat, type IDs, defaults, deployment rules and saved choices. No new class or required teammate.

**The Foreman selects towers and gives orders. The Engineer equips tools and applies them to the map.** The Engineer can already paint, copy, rotate, paste and start multiple nearby sites. The Foreman should be able to direct those same towers, finish one urgent site early and move a valuable tower to the next fight. Both keep every ordinary plan, upgrade, repair, cost, slot rule and sale rule. Neither receives a passive bonus. A solo player can finish the same lands with either choice.

## Deployment dialog

When both builders are available, use the existing card descriptions in `public/draft.js` to explain the choice before deployment. Keep both descriptions visible without hovering, including on narrow screens. Suggested wording once all three orders ship follows.

- **Blueprint (Engineer)** — Excels at building large defenses. Drag to place rows of towers, copy and paste layouts, and let robots build several towers at once.
- **Builder (Foreman)** — Excels at directing the front line. Focus tower fire on one enemy, rush construction and move towers where they’re needed.

Keep the current card names. Mention each new order only once playable. Both builders can repair, so keep repair in the shared controls help.

## 0. Protect existing behavior

- Read [development](../development.md), [contributing](../contributing.md) and the current code before editing. The older [controls](role-controls.md) and [Blueprint](blueprint-builder.md) notes include historical proposals. In particular, both deployed builders currently approach sites within personal build range.
- **Ctrl+Z cancels only the Engineer's own unstarted ghosts from the last placement.** Keep the keyboard and toolbar on the same path. In public/input.js, undoBlueprint sends a blueprint cancel by request ID. In public/actions.js, cancel filters blueprintJobs and returns the cells actually removed. Redo submits only that receipt for fresh validation. Never route undo to sell, remove a started site, refund gold or infer cancellation from a tile alone. Keep explicit sale separate.
- Extend blueprint.test.mjs with a real mixed batch. Finish one tower, start a second and leave a third waiting. Cancel in combat after the second starts, even if the client last saw a ghost. Assert unchanged gold, tower IDs, construction progress and occupied slots, release only the third reservation, and redo only that cell. Repeat with all started, stale requests, replacement jobs and another player's ghosts.
- Introduce the following orders in separate reviewable changes. Use existing builder modes and unlocks. Expose contextual actions as their targets become relevant, without adding mandatory opening lessons. Preserve Rifleman, hero, bot and Engineer inputs. Update README controls and deployment descriptions as each order ships.

## First phase — Limit construction robots per Engineer

**First tuning trial.** Give each Engineer two robots at the start, a third at the Old Foundry and a fourth at Rime Cut after Timberwatch. Scale by world within Act I so the player experiences the improvement during the current campaign. Cap the fleet at four through later worlds and acts until playtesting warrants a change.

| World | Robots per Engineer | Time for six nearby sites |
| --- | ---: | ---: |
| 1–2 | 2 | 6 seconds |
| 3–5 | 3 | 4 seconds |
| 6 onward | 4 | 4 seconds |

Times assume six clear, funded sites, 40 ticks per tower at 20 Hz and no travel or bonuses. The fourth robot lets four sites finish in the first two seconds. Use the run’s unlocked frontier in Journey and current depth in Endless, including direct world starts. Revisiting an earlier sector does not shrink the fleet. Existing land restrictions, including Rifleman-only Timberwatch, still apply.

- **One robot per active construction site.** All Engineer placements share that player's fleet across strokes, stamps and individual clicks. A robot stays busy until construction finishes or the site is removed, even if its Engineer walks away. Keep normal build time and personal range checks at dispatch. Upgrades, sales, repairs and Foreman construction or relocation use no robots.
- In `public/sim.js`, bound `dispatchBlueprintJobs` by available robots per owner. Keep `blueprintOrder`, skipping blocked, distant or unfunded jobs so eligible sites can start. When full, leave remaining ghosts cancelable with slots reserved and gold unspent. Continue processing other Engineers. Refill free capacity on the next dispatch, including after a Foreman finishes a site early with Rush.
- Track robot work on started sites and derive occupancy from live construction. Preserve it across saves, role swaps and reconnects. Let pre-update builds finish without interruption. Show busy/total robots on the Engineer toolbar and distinguish waiting for a robot from waiting for gold.
- **Proof.** Extend the nearby robot test in `blueprint.test.mjs` across both thresholds. At two robots, five funded sites should start in groups of 2, 2 and 1, even across separate stamps. Test two Engineers, pause, reload, sale during construction and cancellation of waiting ghosts. Compare time to finish a full row against a Worker using Shift orders as well as Rush. Check the cap against the planning countdown before tuning it.

## First phase — Engineer ghost removal (Ctrl+D)

Ship this alongside the first Worker order. The Engineer can erase any subset of their own pending plans across multiple strokes and stamps. Use the separate deconstruction planner for sales.

- **Ctrl+D** equips Remove ghosts. Add a rebindable Engineer shortcut and a toolbar button for touch and browsers that reserve the shortcut. Keep plain D for walking right.
- **Click** one ghost or **drag** a grid-aligned rectangle in any direction. Highlight only eligible ghosts in red and show the count before release. On release cancel the highlighted jobs and keep the tool active for another selection.
- **Esc or right-click** discards any unfinished selection and exits without removing anything. Consume that input so it cannot also trigger ordinary right-click removal. Outside the tool, preserve right-click removal and Ctrl+Z undo.

In `public/input.js`, reuse the copy tool’s grid selection. Send only the highlighted job IDs through the existing blueprint cancel action in `public/actions.js`. Omit the placement request ID so unselected ghosts from the same stamp survive. Respect the server batch limit. At execution, remove only matching jobs still pending for this player. Release their reserved slots and stop any approach to canceled jobs. Never sell, spend or refund gold, touch started or finished towers, or remove a teammate’s plan.

**Proof.** Extend `blueprint.test.mjs` with single clicks, a box spanning several placements, empty selections and both exit gestures during a drag. Start construction on one highlighted site and replace another on the same tile before the server processes cancellation. Both must survive. Check the exact remaining jobs, slot count, unchanged gold and Ctrl+Z behavior. Verify the preview and toolbar on desktop and narrow touch layouts.

## First phase — Engineer tower planners and inspection

Ship both planners before removing the Engineer’s existing tower actions. A solo Engineer must always be able to upgrade towers and free occupied slots.

**Shared gesture.** Equip a tool from the Engineer toolbar or a rebindable shortcut. Click one tower or drag a grid-aligned rectangle across several. Preview the affected towers and totals before release. Count each tower once. Respect existing shared management permissions, including teammate towers. Ignore ghosts, fixed devices, old garrisons and towers being relocated. Esc or right-click cancels the gesture and exits without spending or selling. Keep toolbar buttons available on touch and when the browser captures a shortcut such as Alt+D. Preserve plain D movement, Ctrl+D ghost removal and Alt-click pings.

### Upgrade planner (Alt+U)

Mark eligible towers in green with upward arrows. Show the eligible count and total gold cost. Skip max-level and progression-locked towers. On release upgrade each eligible tower exactly one level and keep the tool equipped. If the team cannot afford the whole batch, show the shortfall and spend nothing. Do not queue unpaid upgrades.

### Deconstruction planner (Alt+D)

Use red stripes and a sale icon distinct from ghost removal. Show the count, total refund and gold lost (total invested minus refund). Require explicit confirmation for every multi-tower sale and every combat sale, including a single tower. Repeat the amounts in the confirmation. A single planning sale with a full refund can proceed on release. Exit the tool after a sale. Ctrl+Z never reverses a sale or an upgrade.

### Inspection and implementation

- With an empty hand, clicking a tower opens read-only inspection with level, range, combat stats, next-level changes and cost or max/locked status. Remove Engineer Upgrade and Sell buttons, selection shortcuts and tower control groups. Clear stale selections and active tools on role changes. Keep quickbar numbers, Q picking, R rotation and repair. Foreman tower selection, groups, Q upgrade and R sell stay intact.
- Connect the toolbar and gesture previews in `public/hud.js`, `public/input.js` and `public/bindings.js`. Reuse `public/towerInfo.js` for inspection. Keep planner targets separate from command selection. Update controls help and the full-slot hint to point Engineers to the sale tool.
- Reuse `towerTotals`, refund rules and the existing management logic in `public/actions.js`. Send the previewed tower IDs, tiles, types and levels plus the quoted amounts and phase. Validate against current server state and commit atomically. Reject stale targets, changed prices or a planning-to-combat transition and refresh the preview. Require fresh confirmation when applicable. Never substitute a replacement on the same tile. Preserve route updates, slot accounting and owner credit.
- **Proof.** Test single and mixed-level area upgrades, insufficient shared gold, both confirmation triggers, cancellation and a wave starting mid-sale. In two tabs change or replace a target during confirmation. Verify no unintended sale or spend. Check inspection and both planners on desktop and narrow touch layouts, then swap roles and verify Foreman commands. Cover Blueprint input, bindings, selection, tower info and server validation.

## 1. Focus fire

**Player action.** Select manageable towers and right-click a visible enemy. A tower selection issues a focus order even if the Worker is far away. Worker selected still attacks or moves as today. Respect mixed groups, Tab and Ctrl subgroup scope. Provide a Focus targeting button for touch and a Clear focus action. Show the marked enemy and the count of selected towers assigned to it. Do not pan the camera or interrupt Worker orders.

**Implementation.** Start in public/input.js, groups.js, selection.js and hud.js. Add a Worker-only server action in actions.js. Validate the entire selection against current tower identity, land and eligibility before applying anything. Existing manage tuples contain tile, type and level. Include stable tower IDs for these new commands so a same-type replacement cannot inherit a delayed order. Validate live enemy identity and visibility on the server. Allow completed, active teammate towers. Last valid order per tower wins. Preserve owner and kill credit.

In public/sim.js fireTowers, try the marked unit first through the same eligibility, range and attackRay checks as ordinary fire. On failure immediately use ordinary targeting for that shot. Keep the mark through temporary obstruction or range loss. Clear on death, removal, wave end or land change. Never alter cooldowns or bypass wards, locked targets or hero-only finishes. Store only serializable IDs and expire stale marks even on idle towers.

**Proof.** Two groups can focus different enemies. A third fires normally. Move one target behind cover and back, then kill it. Verify fallback, reacquisition, correct shot endpoints and automatic clearing. Check an Engineer-owned tower from a second tab and reject forged Engineer orders.

## 2. Rush construction

**Player action.** Make Rush available on a single funded, unfinished allied tower and as a Worker command targeting such a site. Let players arm Rush when placing one Worker tower so they can use it even with a short build timer. Show the approaching Worker, then a hammer icon and remaining time. No automatic rushing of a queue.

**First tuning trial.** In public/state.js buildTime currently starts from 40 ticks before bonuses. While the Worker actively works in normal build range, subtract one extra tick per simulation tick, clamped at zero. A fresh 40-tick site takes 20 ticks with uninterrupted help. Keep all existing modifiers. No extra cost, instant completion, extra site or stacking helpers.

**Implementation.** Reuse Worker approach and order handling in actions.js and sim.js. Bind the rush to the actual tower ID on placement. An unfunded ghost stays subject to normal queue and spending rules. While working, suspend movement, attacks, follow, repairs and later orders. Shift appends work. A replacement order or Stop interrupts immediately. Losing range, death, role change, sale or destruction ends assistance. The site keeps earned progress and continues normally if still present. Resume queued work on completion. Give a clear reason if a second helper tries to join.

**Proof.** Compare assisted and ordinary sites tick by tick, including late arrival, interruption, a buffed odd duration, simultaneous helpers, pause and reload. Rushing an Engineer's started site must survive that Engineer pressing Undo. Verify that manually starting one urgent tower beats a robot while parallel robots still win a row of sites.

## 3. Relocate a tower

**Player action.** Select one completed, active player-built tower, choose Relocate and preview a legal destination. Show both endpoints, the changed route, lost or gained terrain bonuses and the combat limit before confirmation. Allow teammate towers under existing shared management rules. Make the move visible to both players. Exclude fixed devices, previous garrisons, objectives, unfinished sites and towers already moving.

**First tuning trial.** Allow repeated moves during planning and one committed move per team per combat wave. Count moves finishing in combat even when ordered in planning. Only allow one pending team move at a time for the first pass. Track the allowance in shared wave state so swapping roles, reconnecting or replacing a tower cannot reset it. Clear it at the next wave boundary. Display availability in the command card.

**Safe move sequence**

1. Validate source ID, destination, Worker access and the proposed final layout. Reserve the destination against both kinds of construction without consuming a second slot or blocking movement. Walk into build range of the source.
2. On pickup, silence the tower and leave its scaffold occupying the original tile. It can still take damage. Walk to within build range of the destination. Require a reachable approach with the scaffold present. Disallow selling, upgrading or rushing that tower during transit. This keeps the original path intact until a single atomic move and gives cancellation a safe outcome.
3. At arrival recheck the phase, allowance, source identity, occupancy, terrain, reservations and connectivity using the current board with the source replaced by the destination. Check entrances, moving units and their destinations, heroes, objectives, diagonal corners and queued sites just as for construction. Use g.width for tile IDs. Reject a blocked move without changing the route. Reuse public/pathing.js and refreshRaiderRoute to update g.next and affected movement on success.
4. Commit once. Move the same tower, retain ID, owner, level, spent, current health, maximum health and cooldown, recompute tile bonuses and start a normal buildTime reconstruction. Keep it silent until complete. Do not call sell or placeTower, which change gold and identity. Charge the combat allowance only on commit. Update tower selections and control groups by ID or drop stale entries. Never redirect a command to a replacement on the old tile.
5. Before commit, Stop, interrupted travel, invalidation, departure or a role change releases the reservation and reactivates the surviving source. Destruction frees its slot and never resurrects it. After commit, ordinary construction rules apply. Clear pending moves before archiving a land. Persist the move and allowance across server restart, with absent fields meaning idle and unused on older saves.

**Proof.** Move an upgraded, damaged tower from a spent bend to the keep during combat. Compare gold, sale value, slot usage, HP, attack timer, terrain bonus and attribution. Test a newly occupied destination, source destruction, two simultaneous requests, a planning order crossing wave start, failed path checks and reconnect mid-carry. Verify a second combat move fails even from another seat. Exercise Journey team slots and Endless personal slots.

## Verification and playtest

- Add focused simulation tests for each order plus input, HUD and server tests. Start with builder-input, groups, selection, blueprint, journey-orders, traversal, attack-ray, journey-checkpoints and server tests. Verify old saves, paused ticks, role swaps and deterministic replay. Keep the simulation at 20 Hz and preserve public/game.js exports.
- Follow the [browser checks](../development.md#browser-checks) on desktop and narrow touch layouts. In two tabs have the Engineer paint a bend, the Foreman rush one site and command the completed towers, then relocate one as the wave passes. Check shared feedback, independent selections, cancel behavior and existing Engineer shortcuts.
- Compare the same seed, unlocks and budget with each solo builder and a mixed pair. Record time to first shot, time to finish a row, leaks and whether moving one upgraded tower repeatedly decides a wave. Check for an incentive to plan as Engineer and always switch to Worker at wave start. Tune the trial numbers using these observations. Existing bots cannot demonstrate the value of orders they never issue.
- Follow [balance simulation](../balance-simulation.md). Run node catalog.mjs, node balance/cli.mjs, node balance/cli.mjs --suite quick and node --test with the environment prefix and publish workflow in AGENTS.md. Report playtest limitations separately from automated results.

## Later Engineer work

Keep today's in-run clipboard and history. **Defer named, persistent blueprints across runs until the two playstyles work well in actual waves.** When revisited, validate saved patterns against current unlocks, terrain, budgets and available slots on every use. Defer automatic upgrade queues that wait for gold and funding priorities for pending sites. Conditional automation can wait for evidence that manual priorities are insufficient. None of these belong in the first pass.

Revisit the Foreman's rally horn only after testing the three orders together. Avoid adding another damage bonus while measuring focus fire.
