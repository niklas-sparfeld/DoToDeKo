# 4. Localize world integration

Start after [Batch 3](03-lifecycle.md). Use Greatwood and Three Watches as the concrete examples. The deliverable is a cheaper path for the next world. Do not add a playable branch or alter existing prerequisites.

## Steps

1. Group references to both branch predicates by purpose. Start with `public/world.js`, `config.js`, `expedition.js`, `building-slots.js`, `construction.js` and `sim.js`. Classify shared board geometry, world-specific rules and intentional exceptions. Include standalones, Journey, Endless and legacy shapes in the comparison.
2. Reuse `config/worlds.json`, progression data and the existing branch ID/version predicates. Consolidate repeated identity, title, progression and board lookups at their existing owners. Prefer `isForestBoard` where semantics match. Keep low-level dependencies acyclic and catalog reloads live. Derive duplicate metadata only if validation, aliases, callers and old saves remain compatible.
3. Move repeated role, tower, slot and wave decisions behind narrow queries owned by the relevant subsystem. Keep per-run locked tuning, trade restrictions and exploration checks explicit. Share a small definition only for properties with multiple real consumers. Keep functions out of serialized state.
4. Extract encounter-specific blocks from `sim.step` into named functions beside their mechanics. Preserve the visible ordered calls and early returns in `step`. Compare clock and checkpoint timing, walking, patrols, visibility, approach arrival, planning, combat, victory and defeat tick by tick.
5. Trace terrain and visibility through pathing, scene, minimap and world overview. Share existing geometry queries where equivalent. Keep rendering dependencies out of simulation. Check companion decisions and balance runners consume the same available roles and rules. Avoid mass file moves, dynamic hook ordering and speculative plugin APIs.
6. Write a short `docs/add-world.md` linked from the development index. Walk through a design note, stable identity and version, independent Camp access, geometry, checkpoint and return, rules, German text, presentation, AI and checks. Distinguish a data-only change from a new mechanic. Point to existing examples and the [contribution rules](../contributing.md).

## Acceptance

- Run content, expedition, Journey, both forest families, construction, roster, traversal, Endless, mapart, voxel and companion checks as applicable. Follow the balance workflow for simulation changes. Preserve existing outcomes without refreshing baselines.
- Check both desktop tabs for shared construction, slot counters, retained terrain, departure and reconnect. Verify equivalent maps and wave outcomes on fixed seeds.
- Dry-run the sibling-road exercise using the guide. Record unavoidable shared edits separately from world-owned files. Aim for 3–6 existing production files for reuse of established mechanics. Document real exceptions instead of hiding dependencies behind a registry.
- Pass identified command and presentation boundaries to [Batch 5](05-features.md).
