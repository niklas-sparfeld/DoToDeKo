# Future ideas and design notes

## Standing design decisions

- [Core RTS plan](core-rts.md) applies shared mechanics to Sprengplatz, League and round defense using ordinary JavaScript, timers and local events.
- [Composable worlds](composable-worlds.md) continues the RTS work. The [caravan](../../caravan.test.mjs) demonstrates persistent arrivals and delayed orders. Board coordinates use layout dimensions. Static placement uses map masks. Discovery queries are shared. [World-controlled visibility](composable-worlds.md#world-controlled-visibility) now reaches desktop clients. Splitter behavior travels with its unit definition. Heroes and towers share sight checks and damage accounting. The guarded caravan opens a gate on region entry and shares release timing with Maul.
- [Shared RTS simulation](shared-rts.md) is complete. Maul runs on one battlefield. See the [crossing example](../../crossing.test.mjs) and [world authoring guide](../add-world.md) for shared orders, routes and combat.
- [Per-player building slots in each world](building-slots.md) requires an even split of each world’s team limit and both counters inside the gold panel. Implemented for campaign and route-selected worlds; area-practice boards keep cumulative rules.
- [The Greatwood](greatwood.md) owns the continuous forest patrol, encounter contract and forward-respawn rules.
- [Foreman and Engineer](builder-specialization.md) records the two builder styles and deferred builder work.

## Pending plans and sign-off

- [Forward-only cleanup · DeepSeek handoff](forward-only.md) records the completed retirement of save migration, connected Journey and predecessor fixtures.

- [Continuous party and campaign map](party-map/README.md) tracks current ownership, follow-up work and the original implementation receipts.

- [Destructible worlds](destruction.md) links the four integrated handoffs for terrain movement, rigid destruction, the Endless Sprengplatz and excavation.
- [Rifleman shovel](rifleman-shovel.md) plans reversible trenches, raider routing and building on damaged soil.

- [Deep Wood quintology](deep-wood.md) covers Worlds 11–15, from the Greatwood and the Three Watches through tower specializations and combined weapons to the Gathering Storm.
- [Forest rebalance](forest-rebalance.md) records the compact forest layout, merged 20-wave/round tuning and balance targets for Worlds 11–15.

- [In-game menu restructuring](in-game-menu.md) proposes the two-destination menu, How to play routing and tabbed Settings dialog.
- [Rifleman buy menu and team sizes](rifleman-buy.md) plans shared-gold purchases, four weapon slots and AI support for larger flag fights.
- [Overhead controls native sign-off](role-controls-verification.md) preserves the deferred controls and remaining side-by-side comparison checklist.
- [Greatwood AI and balance handoff](greatwood-balance.md) records the remaining Greatwood balance checks and held-out comparisons.
- [Sound effects implementation plan](sound-effects.md) maps gameplay events to free sound libraries, mixing priorities and desktop multiplayer checks.
- [The Three Watches playtest gates](three-watches.md) records the playable forest defense design and gates for further tuning.

## Research and proposals

- [The Greatwood siege proposal](greatwood-siege.md) targets a long final battle with a central flag fight, long mazes and a Nexus assault.
- [Tower defense competitor research](tower-defense-research.md) compares 27 games and collects ideas from whole campaigns to individual UI details. Start with the [playtest priorities](tower-defense-research.md#playtest-priorities) for a shortlist.
- [Economies for future Acts](finished-worlds.md) compares four later expeditions and preserves the opening budget experiment.
- [Keep in world 1 and resource abundance](keep-in-world-1.md) explores carrying leaks back through earlier defenses and balancing the growing economy.
- [Watch trades](watch-trades.md) describes the three builder specializations used by The Three Watches, each adding an automatic attack tower and a local aura tower.
- [Shelved road-shape experiments](shelved/road-shapes.md) preserves the Trip Drum, Bank of Bows and Answering Bell experiments outside the current Watch trades.

## Balance records and evidence

- [Act I balancing record](act-i-balance.md) records the measured local budgets, difficulty and party-scaling findings, and world-specific behavior across the Act I frontier lands.
- [The Greatwood verification and balance evidence](greatwood-verification.md) preserves the historical Greatwood checks, rebalancing pass and comparison setup.

## Playable designs and their history

- [Maul War](maul-war.md) implements the competitive maze duel against a shared AI captain, its German send strip, save contract and dedicated balance runner; the later siege experiment remains deferred.
- [Optional clay rendering](clay/README.md) records the browser-local setting, surface and roof rules, and desktop verification.

- [Voxel-authoritative collision and projectiles](voxel-collision.md) covers playable Rifleman collision and sight against terrain, trees, towers, cover and lane landmarks, overhead navigation and placement, and cover checks for attacks and skills.
- [Rifleman weapon](rifleman-weapon.md) covers the playable AK-47 pass: automatic fire, magazine reload, recoil and movement/stance accuracy, dynamic crosshair and head/body/leg hit zones.
- [Rifleman skills](rifleman-skills.md) covers the playable two-tool field kit (Trip Mine and Watch Grenade) for first-person flag duels and against tower-defense waves, with balance, bot and gating questions.
- [Exploration and hidden forest trails](exploration.md) records the first playable pass on forest paths and caches.
- [Inventory and ground items](inventory.md) records the 2×2 per-hero inventory, drag-and-drop ground piles/handover, 3D ground-item presentation and active/consumable hooks.
- [The last light](last-light.md) covers the route beyond Timberwatch and ideas for what comes next.

Add proposals here with a short description and status. Follow the [contributing guide](../contributing.md) when developing an idea. The [progression data](../../config/progression.json) records route pacing and unlocks; the [progression guide](../../config/README.md#progression) explains its fields.
