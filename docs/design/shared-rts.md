# Shared RTS simulation

**Implemented after the [forward-only cleanup](forward-only.md).** Read [AGENTS.md](../../AGENTS.md), the relevant [development index](../development.md) rows and [world creation guide](../add-world.md). This direction supersedes the two-board implementation instructions in [Maul War](maul-war.md). Keep its gameplay.

See [composable worlds](composable-worlds.md) for the next steps and the current movement contract.

## Design from the scenario author's perspective

A map author should describe who acts, what orders they receive, where they go and what their actions mean. The simulation should execute those orders consistently, whether the player, a bot or the scenario issued them. Tower defense is one use of those mechanics. A wave counter, an enemy roster and a keep are assumptions to justify at the scenario boundary.

Start a design by writing down a few player-visible interactions. For each, ask which existing operation the author can call and what information it is missing.

| Author's intent | Shared operation | Decision that belongs to the scenario |
| --- | --- | --- |
| Defend several forest entrances | Send several groups toward one objective | When each group leaves and the cost of a breach |
| Send a Maul column | Assign a destination independently of the sender and march through terrain | Who paid, where the column enters and which side loses lives |
| Escort a convoy (design probe) | March to an assigned point and report arrival | Whether an arrival earns progress or ends the mission |
| Open a crossing (test only) | Change traversability and refresh affected routes | When it opens and who may cross |

A unit's owner, controller, available actions and current order answer different questions. Do not infer its enemies from the array it lives in or infer a destination from its team. Share operations across existing records where they make sense. A tower can use the same targeting rules as another weapon without gaining a walk order. Keep the last two examples as design probes until a real world needs more machinery.

### Command groups

A command group owns membership, a shared order queue and the policy for executing it. An independently commanded unit is a group of one. Units own capabilities, position, health, cooldowns, effects and local progress through an order. A shared order can let each member advance independently. A stunned creep must not stall its peers. Keep the interface able to support coordinated movement later.

A saved selection or control group is a client shortcut. Selecting, recalling or editing it never changes simulation membership. A launch records payment and attribution. Neither a launch nor a team defines which units must keep receiving orders together.

## Current implementation boundary

[March](../../public/march.js) advances groups of units toward assigned goals and reports completed legs. [Tower fire](../../public/tower-fire.js) takes a ready tower and encounter targeting and friendly-fire rules. Both ordinary defense and Maul use them. The opposite-goal case in [traversal](../../traversal.test.mjs) exercises two routes on the same terrain.

[Watch defense](../../public/watch-defense.js) now selects the rules for the four trade forests. Three Watches, Forked Path and Ironwood share the timed schedule lifecycle. Gathering Storm owns its votes, reveal and round resolution. The common simulation has no individual branches for those four worlds. Greatwood, Rook, Last Light and the other distinct encounters still have their own integration points.

[Standard tower fire](../../public/tower-fire.js) takes a firing side separately from the builder credited for damage. Focus orders, acquisition and splash use the same [hostility rule](../../public/combat.js). Ordinary defense defaults to defenders against untagged marchers. Maul supplies the firing side from the tower and each marcher's side from its committed launch. The launch order retains the issuer through disconnects and side changes. Human commands enter through the seat dispatcher. The captain and seat dispatcher both call the same private executor. Never accept a command field as proof of authority.

[Defense routes](../../public/defense-routes.js) computes one route per distinct goal and checks entrances and in-flight tiles against the proposed layout. Both Maul keeps use one plan at creation. The closed divider allows each board to validate only its own affected objective during play. Construction, blueprint, relocation, recipe and captain evaluations use the same raider checks. Actual placement rechecks access after waiting on occupied sites. [Traversal](../../traversal.test.mjs) exercises two opposing columns through the live movement pass.

[Maul teams](maul-war.md) own gold and orders. Each builder and tower has a side. Standing towers keep their side when the credited builder changes teams. Human orders and the captain pass the authorized team account to shared construction. Walking orders resolve the account from the acting builder on execution. [Building slots](../../public/building-slots.js) count local towers and reservations together. The server projects the viewer's funds into the normal HUD wallet and strips balances from shared side records.

Maul towers and marchers draw from one saved match counter. Both viewers see the same positive IDs. [The two-army regression](../../maul.test.mjs) covers construction, simultaneous sends, foreign sell and focus commands, and continued allocation after restore.

Maul now stores marchers and shots once. Each committed launch assigns a goal tile. [Movement](../../public/march.js) advances one roster against the goal-indexed routes. Arrivals charge the assigned keep before either team's towers fire. Both armies share targeting, death processing and status aging. Captains and placement checks select incoming units by objective. [The relocation test](../../maul.test.mjs) compares the other army with a control match.

Maul now creates one game. All builders use the same navigation and construction code on one tower layout. Each team owns an entrance, keep, lives, route and relocation allowance. Team authority follows the acting builder. The server projects local HUD values and hides opposing orders. There is no home-board swap. [The concurrent relocation test](../../maul.test.mjs) exercises save, restore and independent cancellation.

[Command groups](../../public/command-groups.js) own orders in Maul. Each walking builder has a group of one. Marchers from a send share an order and track progress individually. [Maul tests](../../maul.test.mjs) cover launch, cleanup and restore. [Traversal tests](../../traversal.test.mjs) exercise mixed speeds, stun, splitting and mid-order replay. Other worlds still use their existing builder queues and single-keep routes. Formations and speed matching remain deferred.

[The crossing](../../crossing.test.mjs) opens a passage on ordinary forest terrain. It shares [the field tick](../../public/defense-field.js) with Maul. The scenario supplies layout changes, routes, orders and arrival scoring. Maul supplies builder movement through the simulation caller, launch accounting and victory rules. The example is headless only. Live Maul keeps its closed divider.

## Outcome

Make the cheapest way for an agent to add a scenario the one that reuses the simulation. A new combination of existing teams, spawns, orders, routes and objectives should require scenario code and normal destination registration. It should require zero edits to movement, targeting, placement, damage or the central tick.

Prove this with two existing families. Maul War must run on one battlefield with two defended objectives. The timed forests must share the same ordinary movement and combat machinery while retaining their different clocks, weapons and outcomes. Keep one isolated board per campaign attempt. Never join campaign destinations together.

**Scope** — Preserve the defining rules of each scenario, controls, visuals, progression and deterministic 20 Hz replay. When nearly identical mechanics differ incidentally, choose one coherent rule if that simplifies the engine. Explain the player impact and verify it. Exact parity with the previous revision is a diagnostic, not a goal. Keep the dividing forest closed in live Maul. No new playable mode, bridge, siege, PvP rollout, bot strategy, scripting language, ECS conversion or plugin framework. Keep distinct mechanics such as Rifleman movement and soil simulation where they belong. Require two real uses before adding a general interface.

## Why start here

Before the cutover, `freshMaul` in [maul.js](../../public/maul.js) created two full games. One clock advanced both through `tickMaulBoard`. [client.js](../../public/client.js) swapped the home board and combined rosters with negative opponent IDs. This gave cheap isolation because the normal game assumes one friendly party, one enemy list, one route destination and one budget. Simply joining arrays would break targeting, splash, route validation, spending and private observations.

Previously, [sim.js](../../public/sim.js) named individual trade forests in firing, breaches, clocks and completion. Keep those decisions in the selected scenario when adding further schedules.

## Ownership contract

| Owner | Responsibilities |
| --- | --- |
| Campaign | Choose, start, park, restore, retry and finish an isolated attempt. Consume its result once. |
| Scenario | Lay out terrain and objectives, assign teams, schedule spawns and orders, choose enabled mechanics, define leak costs, rewards, special encounters and victory. Maul owns sends, income, captain decisions and cutoff. |
| Shared simulation | Advance one clock and ordered passes. Execute commands, construction, movement, target selection, attacks, damage, effects and removals. Report arrivals and deaths with attribution. |
| Client and server | Authorize commands, project permitted information per viewer, render the same world coordinates and select only controllable entities. |

Use plain serializable data and ordinary module functions. Resolve behavior from the current destination outside saved state. Keep the public simulation facade and headless callers usable. Prefer direct calls at a few defined points in the tick. Avoid a callback for every line, a global event bus or an options object carrying every world flag.

## Implementation checks

Use these checks for each affected system. Capture behavior before changing it. Keep each change reviewable and main playable. Develop dependent pieces together where a partial switch would expose inconsistent state. Never publish two competing authoritative models.

### 1. Capture the behavior that must survive

- Trace one ordinary TD wave, a timed forest round and a two-sided Maul send from command through save, restore and result. Start in `public/actions.js`, `sim.js`, `maul.js`, `state.js`, `command-construction.js` and `server.mjs`. Identify who writes each clock, entity ID, route, balance and result.
- Use current seeded runs as a before/after comparison. Record commands, seed, difficulty, tick of releases, arrivals, kills, balances, lives and terminal result in temporary output. Include a captain match and a build during movement. Compare gameplay by seat, team, position and event order across the representation change. Require exact deterministic replay within the new representation.
- Extend [maul.test.mjs](../../maul.test.mjs) and relevant lifecycle flows only for gaps. Separate assertions about actual isolation from assertions about nested boards. Keep meaningful player guarantees when replacing the latter.

**Exit check** — The same input can be replayed on both revisions. Capture the actual order of same-tick operations, including when a new stun expires, whether an arriving creep can be shot, and when a checkpoint is taken. Explain any pre-existing differences before merging code paths.

### 2. Timed forest lifecycle (implemented)

The simulation orders construction, movement, breach resolution, attacks and removals. The selected defense supplies its planning rule, due releases, weapons, effects, breach cost and outcome. Select it from the board at runtime. Never store functions in a snapshot.

A timed defense checks due work before movement and after advancing combat time. Save a horn only after its grants and spawns. Resolve lethal leaks before considering victory. Storm reveal owns its entire tick and releases units only during a fight. Its round checkpoint belongs to the transition, independent of timed horns.

**Checks** — [Wave tests](../../watch-waves.test.mjs) compare uninterrupted and repeated second-horn retries for solo and co-op play. [Storm lifecycle](../../gathering-storm-lifecycle.test.mjs) covers readiness, reveal, restore and release.

### 3. Make ownership and destinations explicit

- Separate **team**, **issuing seat**, **controller** and **destination**. A west creep sent east belongs to west, targets the east keep and credits its issuer. A defending tower credits its builder. Derive command authority from the authenticated seat. Preserve co-op spending, personal building shares, seat changes and AI takeover.
- Use one authoritative collection per entity kind and stable unambiguous IDs across the battlefield. Keep existing specialized records for heroes, marchers and buildings. Separate hostility, target eligibility, selection and friendly-fire rules. Apply them to focus orders, automatic targeting, area damage and kills. Preserve intentional friendly fire.
- Build on `routeFor` in [pathing.js](../../public/pathing.js). Keep the ordinary single-goal `g.next` path simple. For multiple goals resolve the appropriate route by assigned destination and movement profile. Share route computations between units. Never choose a keep solely by proximity, side of the map or viewer.
- Trace preview, queued placement, final commit, sale, destruction and route refresh in `command-construction.js`, `construction.js`, `world.js` and navigation. Validate all affected entrances, in-flight destinations and builder access against proposed terrain. Reject a blocked route without changing resources or live routes. Reuse the same checks for AI. Keep tile IDs based on `g.width`.
- Introduce these pieces through real callers. If a change requires the Maul cutover, land it with phase 5. Avoid parallel writable copies of lives, gold or routes.

**Exit check** — Exercise multiple forest entrances sharing a goal and Maul's distinct goals. A legal build can reroute one column without disturbing the other. An illegal one cannot strand a moving unit. Check queued walking, tower ownership and budget isolation from both sides.

### 4. Share the mechanics that Maul copied

- Movement and status aging are shared. Compare the remaining breach and death paths and extract common work into owning modules. Remove the `sim.js` ↔ `maul.js` dependency for walking. Keep movement edge costs, blockage, progress, facing and status timing in one implementation.
- Share ordinary firing, focus fallback, line of sight, cooldown, shot creation and impact. Audit [combat.js](../../public/combat.js) since splash currently scans the unit list. Keep special weapons explicit. Preserve deterministic tie breaking when two candidates are equally eligible.
- Let movement report who reached which objective. Apply scenario consequences once. Let death processing report killer, issuer and victim before removal. Keep campaign loot, XP, rewards and battle counters distinct from Maul group accounting. No normal kill reward in Maul.
- Use one end-of-combat status pass. Maul now ages stun alongside slow and vulnerability after firing, removing the old movement-only decrement. Check that each effect ages once.

**Exit check** — Compare phase 1 runs. Exercise blocked movement, slow, stun, focus, splash, a lethal hit and an arrival on a firing tick. A shared mechanic fix must now reach ordinary TD and Maul through the same code.

### 5. Cut Maul over end to end (implemented)

Keep existing order execution during consolidation. Preserve stable actor identities and separate authorization, destinations and per-unit progress. Avoid new queues tied to a board, territory or unit type. The command-group model below is a design constraint here, with implementation after the cutover.

- Replace the second `freshBase`, nested `maul.rival`, board getters, side-local entity counters and per-side tick with one game. Keep per-team ledgers, queues, controllers, objective references and launch state. Terrain separates the two territories. Explicit rules restrict building and commands.
- Run captain decisions, order locking, income and launches in their established order. Advance both armies in the same passes. Resolve both objectives before deciding victory. Preserve simultaneous lethal draws, final stretch, committed launches after cutoff, refunds, duplicate request handling and issuer permissions.
- Update the live captain and [balance runner](../../balance/maul.mjs) to query the same battlefield through permitted observations. Keep planning estimates separate from authoritative simulation. Private drafts, budgets and intentions must never affect an opponent's decisions.
- Switch [server filtering](../../server.mjs), snapshots, reconnects, campaign reconciliation, battle stats, client selection, control groups, HUD, route previews and rendering together. Remove home-board swapping, negative-ID merging and board-shaped adapters. Project private data without mutating authoritative state. Check both viewers' actual wire payloads, including nested fields and references.
- Update creation, validation, restore, parked attempts and fixtures in the same cutover. Validate team, objective and entity references, reservations and pending launches. Follow current forward-only policy. If the save shape must break, coordinate deployment before publishing it. Inspect deployed compatibility read-only through documented operations. Never reset, move, migrate or overwrite deployed data. Flag a startup risk for operator decision. Keep a single current reader.
- Delete obsolete helpers, imports and tests tied only to the old shape. Search callers in server, client, tools, balance and docs. Update the Maul design, development index and durable route instructions so another agent will not recreate the split.

**Exit check** — Run Maul, roster, campaign results, persistence, streams and run tests. Restore during muster, active combat and an unfinished walk/build. Verify identical continuation, result and counters. Check co-op disconnect and reconnect, hidden drafts, shared queue ownership and captain behavior. In desktop multiplayer check both building counters beside gold, barracks grid, selection, walking and both armies on one field.

### 6. Give command groups ownership of orders

Use walking builders and TD marchers as the first two consumers. Give solo orders and multi-member orders the same deterministic path through submission, validation, execution, interruption and completion. Preserve existing player controls. Keep economic reservations and issuer credit independent of later membership changes.

- Resolve targets by stable identity and authorize the full requested membership before mutation. A replacement order to a subset splits those members off. The remainder keeps its queue and progress. Define append, stop, death, departure and control transfer, including release of reservations exactly once and removal of empty groups.
- Store shared intent once. Track each member's progress so an independent mover can reach the next order while a slower or stunned peer continues the previous one. Derive routes from goals. Keep local steering and targeting on the unit.
- Serialize membership, queue and progress with strict reference checks. Replace the old queues and update snapshots, AI, controls and saved attempts together. Leave formation geometry, speed matching, regrouping and coordinated engagement for a later gameplay requirement. Add no placeholder implementations.

**Exit check** — Exercise a solo builder, a multi-member send and a mixed-speed group on the same command path. Interrupt a subset, stun one member, remove another and replay from a mid-order save. Check that the others continue, selections never issue orders and no member executes twice.

### 7. Prove that authoring got easier

Add a small headless test using the real simulation and a test-only layout. Open a passage between two territories at a deterministic tick. Issue group orders to route opposing units through shared ground to different goals. Include a group of one. Verify that each keeps its destination, only eligible enemies are targeted, splash respects allegiance, and a blocked placement cannot sever either required path. Save before opening and replay through combat. Keep this out of the playable catalogue.

**Acceptance** — The example supplies layout, teams, objectives, scheduled changes and orders. It adds no world-name checks or branches to shared systems, no alternate tick and no copied movement or combat. If it needs one, repair the missing boundary and repeat. Keep live Maul closed.

Update [add-world.md](../add-world.md) with the shortest working path from a destination to its first spawn, order, arrival and result. Link the executable example and one real forest. Explain which files an agent touches for a new scenario, a new weapon and a new movement rule. Include the timing and serialization contracts. Mark this handoff complete in the [index](README.md) only after verification.

## Verification and handback

Follow current repository instructions for separate worktrees, rebase, publication and VM operations. On the host prefix every Node command with `mise x node@24.20.0 --`. Use focused files during edits. Run the regular `node tools/check.mjs` on each final revision before publishing. Use [balance simulation](../balance-simulation.md) for `node balance/cli.mjs` and the documented Maul both-sides run with identical seeds before and after. Investigate any gameplay drift. Use the quick suite for pacing or balance changes. Reserve the full Journey playthrough for progression or winning-strategy changes. Follow the [desktop two-tab checks](../development.md#browser-checks) where applicable.

Return phase commits, checks actually run, before/after outcomes, removed duplication, remaining special cases with reasons, save and deployment status, and a link to the authoring example. List any shared files the example forced you to edit and why. Report incomplete gates explicitly.
