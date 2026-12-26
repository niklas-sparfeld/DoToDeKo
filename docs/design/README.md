# Future ideas and design notes

## Active work

- [Reduce development cost](development-cost/README.md) gives the order and individual implementation plans for preserving gameplay while simplifying maintenance.

## Standing design decisions

- [Per-player building slots in each world](building-slots.md) requires an even split of each world’s team limit and both counters inside the gold panel. Implemented; older saves keep their previous rules.

## Research and proposals

- [Remove story](remove-story.md) is a pending implementation handoff for preserving gameplay unlocks and archiving narrative material.

- [English and German text](language.md) covers the implemented first-start chooser, live language controls, bundled dictionaries, catalog translation coverage and mixed-language multiplayer checks.

- [Sound effects implementation plan](sound-effects.md) maps gameplay events to free sound libraries, mixing priorities and desktop multiplayer checks.

- [The Three Watches](three-watches.md) follows Greatwood with a builder-only defense, three watch trades, local auras and mixed waves across six glades.
- [Greatwood siege proposal](greatwood-siege.md) targets a 20-minute battle with 100 towers, a central flag fight, three long mazes and a wave 21 Nexus assault.
- [The Greatwood implementation handoff](greatwood.md) proposes one 155 × 63 forest patrol combining shared fog, tower defense, Rifleman flags and roaming heroes. See [local verification](greatwood-verification.md) and the [AI and balance handoff](greatwood-balance.md).
- [Foreman and Engineer implementation handoff](builder-specialization.md) proposes a growing fleet of two to four Engineer robots, area tools and Worker orders for focus fire, rush construction and relocation. Persistent blueprints and automatic upgrade queues are deferred.
- [Blueprint Builder](blueprint-builder.md) offers freehand painting and reusable layouts in worlds whose config enables builders. Personal robots work within the builder’s construction range. See [local verification notes](blueprint-builder-verification.md).
- [Overhead controls implementation handoff](role-controls.md) compares Warcraft III worker and League Click-to-Move controls and proposes camera, selection, order and verification changes. Local implementation notes and the remaining native comparison checklist are in [role-controls-verification.md](role-controls-verification.md).
- [Tower defense competitor research](tower-defense-research.md) compares 27 games and collects ideas from whole campaigns to individual UI details. Start with the [playtest priorities](tower-defense-research.md#playtest-priorities) for a shortlist.
- [Chapters, Acts and Camp](acts.md) defines the first boss boundary and sketches how independent roads fit into larger stories.
- [Act I implementation handoff](act-i-economy.md) specifies local gold, garrisons, team slots, save compatibility and verification.
- [Act I balancing record](act-i-balance.md) records the tuned local budgets, difficulty and party-scaling findings, and world-specific behavior across all ten frontier lands.
- [Economies for future Acts](finished-worlds.md) compares four later expeditions and preserves the opening budget experiment.
- [Keep in world 1 and resource abundance](keep-in-world-1.md) explores carrying leaks back through earlier defenses and balancing the growing economy.
- [Watch trades](watch-trades.md) proposes three builder specializations for The Three Watches. Each adds an automatic attack tower and a local aura tower.

## Shelved ideas for the future

- [Towers that depend on road shapes](shelved/road-shapes.md) preserves the Trip Drum, Bank of Bows and Answering Bell experiments. These are outside the current Watch trades proposal.

## Playable designs and their history

- [Voxel-authoritative collision and projectiles](voxel-collision.md) covers playable Rifleman collision and sight against terrain, trees, towers, cover and lane landmarks, overhead navigation and placement, and cover checks for attacks and skills.
- [Rifleman buy menu and team sizes](rifleman-buy.md) plans shared-gold purchases, four weapon slots and AI support for 5v5 and larger flag fights.
- [Rifleman weapon](rifleman-weapon.md) covers the playable AK-47 pass: automatic fire, magazine reload, recoil and movement/stance accuracy, dynamic crosshair and head/body/leg hit zones.
- [Rifleman skills](rifleman-skills.md) covers the playable two-tool field kit (Trip Mine and Watch Grenade) for first-person flag duels and against tower-defense waves, with balance, bot and gating questions.
- [Exploration and hidden forest trails](exploration.md) records the first playable pass on forest paths and caches.
- [Inventory and ground items](inventory.md) records the 2×2 per-hero inventory, drag-and-drop ground piles/handover, 3D ground-item presentation and active/consumable hooks.
- [The last light](last-light.md) covers the route beyond Timberwatch and ideas for what comes next.

Add proposals here with a short description and status. Follow the [contributing guide](../contributing.md) when developing an idea. The [lore](../lore.md) and [expedition journal](../../config/journal.json) record what the party has actually discovered.
