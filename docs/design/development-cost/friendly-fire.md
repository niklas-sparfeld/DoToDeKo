# Keep friendly fire and share repeated combat calculations

Follow AGENTS.md. Coordinate public/actions.js and sim.js with builder changes. Scope this to duplicated calculations. Preserve current damage, secondary effects, exclusions, targeting, collision, death and respawn behavior. Leave Rifleman rules alone.

1. Trace hurtFriendlyHero, applyFriendlyHits and friendlyHeroes in public/actions.js, hurtHeroByTower and towerFriendlyFire in public/sim.js, and the relevant public/combat.js and attack-ray.js helpers. Compare actual formulas before extracting code.
2. Lock down examples for tower line hits, splash behind cover, hero lines, areas and landing bursts. Include the caster, builders, inactive heroes, shields, armor, resistance, vulnerability, slow and lethal damage. Assert who is hit, how often, final health, status duration and respawn.
3. Share identical damage or hit calculations using existing owners. Preserve order of mitigation, rounding, effect application and kill attribution. Keep attack-specific targeting local. Avoid a new combat framework. If calculations differ intentionally, retain those differences and report where sharing would change gameplay.
4. Compare deterministic before/after outcomes. A change to a shared calculation should affect its intended callers without separately editing friendly-fire copies.

Run attack-ray, hero, combat-feel and collision tests, simulation checks and the full suite per AGENTS.md. Verify allied hits and respawn in two desktop tabs. Investigate any changed damage or balance result before publishing.
