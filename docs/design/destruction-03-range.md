# 03 · Sprengplatz and Rifleman weapons

[Destructible worlds](destruction.md) · Integrated. Original scope follows. Paths below are relative to the repository root or public/.

Start independently. Own the Endless entry, server policy, range lifecycle,
weapon definitions, simulation dispatch, German UI, scene integration,
reset and save entry points. Keep movement changes in 01 and rigid query
changes in 02. Reuse camp exports without refactoring camp.js in parallel.

## Independent delivery

1. Make the isolated range selectable and resumable using intact geometry.
2. Add weapons and test their server impact records without a damage consumer.
   Keep structural edits disabled until the join. Do not require movement
   profiles or editable ground.
3. Test controls, projectile cleanup and reset in two desktop tabs.

Only Rifleman-fired rockets and Rifleman explosive grenades may edit the world.
No vehicle work, including damage models. Exclude mortars, other classes,
bridges, undermining, spreading fire, tunneling, physical collapse, persistent
rubble and repairs. No campaign content, progression or balance work here.

Treat missing permission as infinite environmental durability. Implement it
as an early return before allocating edit state. Never serialize Infinity.
Resolve the capability from the server's versioned world definition, never
a depth threshold, client flag or the presence of a grenade. Default off on
unknown or missing definitions. Gate launcher availability at loadout, shop,
selection, restore and fire, including forged commands. Keep existing weapon
lists, bot choices and inventories unchanged outside eligible worlds.
Future adoption needs a named new world, explicit permissions, equipment
access and route checks. No existing world is scheduled for conversion.

## The playground

- Append a dedicated non-numbered entry to the Endless list in public/modes.js
  and server.mjs (worldListForApi). Accept the exact ID `sprengplatz` only
  with Endless in resolveMode. Handle its label and selection in public/lobby.js
  and German locales. Keep Journey's world catalog, numeric lookup, progression
  indices, existing default selection and unlocks intact.
- In public/state.js route that ID to a small fixed, separately versioned map.
  Reuse first-person Rifleman controls, movement, camera and projectile stepping
  from camp and rifle-skills. Bypass flag logic, rounds, waves, bots, builders,
  purchases, rewards, difficulty scaling and win conditions. Spawn directly
  as Rifleman, alone or with other players. Allow unlimited practice via normal
  reload and automatic grenade refill after cooldown. No supply economy.
- Provide a protected spawn strip facing a timber wall and identical control
  wall, a stone building with two supports and a walkable interior, trees
  including a boundary-crossing crown, and open ground for repeated blasts.
  Keep a clear return lane. Mark immutable boundaries and protected ground.
  Include a target behind the wall to verify line of fire.
- Keep the map open indefinitely. Reuse run restart for a shared reset to the
  same pristine layout, clearing edits, in-flight ordnance and effects and
  respawning all players. Retain normal run permissions. Rejoining alone never
  resets the map. No writes to Journey checkpoints, inventory or treasury.

## Rifleman impacts

Use public/rifle.js for a world-gated primary launcher, existing slot switching,
reload and ammunition. Keep the pistol for testing holes. Add a visible rocket,
impact effect, weapon icon and German name in the Rifleman views. Use the
existing input sequence and validate shooter, weapon, cooldown and ammo at
launch. Store authoritative source role, weapon and owner on each projectile.
Do not infer provenance from the currently equipped weapon at detonation.

| Source | Resolution |
| --- | --- |
| Explosive grenade | In public/rifle-skills.js queue one bounded radial edit at explodeGrenade after the flash return and before the camp/other split. Preserve fuse, trajectory, actor splash and team rules |
| Rocket launcher | Fire one straight projectile, sweep muzzle to first obstruction and each 20 Hz segment via voxel-world. Detonate once on contact with a concentrated, deeper burst along travel. Expire harmlessly out of bounds or at range |
| Pistol, rifle, knife, flash and every other source | Query surviving geometry as usual. Never queue structural or terrain edits |

Until 02 lands, use existing ray endpoints. At the join consume its optional
cell, face, owner and local coordinates. Use the near side of the impact for blast exposure. A wall must
shield its far side. Repeated hits can deepen a breach. No separate penetration
or ricochet system. Only authoritative impacts enqueue edits, never visual
events, duplicate inputs or replayed network effects.

## Impact dispatch

Use this proposed impact shape in both independent test fixtures. The run
and layout generation scope the batch. Omit hit for an airborne detonation.

```js
{ tick, projectileId, shooterId, role: 'ranger', weapon: 'explosive', // or 'rocket'
  origin: { a, b, z }, direction: { a: 0, b: 0, z: 0 }, radiusVoxels, energy,
  hit: { ownerId, localCell, face } }
```

Resolve world permissions for launcher, structural damage, movement profiles
and excavation separately. Emit tick, projectile ID unique in this generation,
shooter ID, role, weapon ID, tile origin (a, b, z), incoming direction,
radius in voxels and integer energy. Use zero direction for radial HE.
Include owner, local cell and face where available. Test an airborne burst
and direct strike. Do not keep an unbounded event log.

Trace the range through sim.step and stepCamp before wiring stepRifleSkills.
The camp branch returns early. Choose one range tick owner so each projectile
advances once. Collect both weapons against starting geometry, resolve actor
effects once and flush a single ordered batch before the next movement phase.
Ensure in-flight ordnance survives reconnect and is cleared by shared reset.

## Independent acceptance

**Selectable range.** Implement the Endless entry, spawn, reset and save
isolation first. Test modes, endless, server-runs, server-persistence and
rifle. Open two desktop tabs, start without Journey progress, join directly
and verify no round ends or automatic world transitions.

Verify rocket sweeps, switched weapons, input replay, grenade refill, flash
exclusion, save restoration and rejection of forged launcher commands in
existing worlds. Nothing outside the range gains new equipment or edits.

## Join after 02 lands

The 03 owner now connects 02's rigid helpers to the batch, scene, validation,
snapshots and reset. Enable structural edits for Sprengplatz only. Replace
changed tiles and invalidate dependent queries once per geometry revision.
Keep the ground fixed. This is a separate deliverable with no 01 dependency.

1. **First real breach.** Use HE on the timber wall. Prove a cracked cell,
   open sight line, blocked body, then a walkable breach. Verify the untouched
   twin, flash and pistol controls, no edits in existing worlds, reconnect
   and reset. Cover rifle-skills, collision, attack-ray, traversal and voxel.
2. **Launcher and rigid scenery.** Verify rocket sweeps, material resistance,
   building and seam tree, support loss, falling visuals and damage flames.
   Test high-speed shots, switched weapons, duplicate input, simultaneous
   cuts in reversed order, anchor loss, correct HP and a player on a falling
   floor. Verify both clients agree after restart and no damage leaks between
   runs. Reject launcher equip, buy and fire in every existing world.

Check a late join and coalesced SSE patch after multiple impacts. Verify
the shared generation advances on reset and stale effects cannot damage
the pristine map. Rerun 02's checks and benchmark before handing off to 04.

## Implemented contracts

- `public/world-policy.js` owns the versioned Sprengplatz definition and
  independent `launcher`, `structural`, `movementProfiles` and `excavation`
  permissions. Unknown or unversioned definitions resolve all permissions off.
- `public/range-models.js` emits the fixed intact geometry (spawn strip, two
  identical timber walls, target, supported stone building, boundary-crossing
  tree crown, open blast ground and immutable rim markers) shared by collision
  and scene rendering. `RANGE_PROTECTED_TILES` marks spawn and rim ground.
  `rangeStaticModels` keeps immutable markers and rim furniture separate while
  `rangeObjects` supplies addressable material-tagged rigid objects.
- `public/range-impact.js` builds, validates, queues and flushes one ordered
  impact batch per tick. `queueRangeImpact` returns before allocating state
  when structural permission is absent; only the latest batch is retained.
- `public/range-structure.js` bakes and caches the immutable range blueprints,
  attaches non-enumerable runtime structure state, rebuilds it from validated
  edits after restore/client snapshots, applies one tick's batch with the
  layout generation, writes bounded `g.range.edits` and `structureEvents`, and
  expires cosmetic collapse/damage events. Tampered edit payloads fail range
  validation. The static base and live structure parts resolve together in
  `voxel-world.js`; scene rendering rebuilds only owners whose structure
  revision changed and static chunks are discarded with their terrain group.
- `public/range.js` owns `freshRangeState`, `deployRange`, `redeployRange`,
  `resetRange`, `retreatRange`, `normalizeRangeState`, `validRangeState` and
  `stepRange`. Grenades and rockets persist in `g.range`; reset advances
  `g.range.generation`, clears edits, in-flight ordnance/effects and respawns
  seated players without touching campaign checkpoints or treasuries.
- `public/rifle.js` contains the world-gated `rocket` primary launcher; it is
  absent from ordinary weapon, shop, bot and inventory lists. Launcher
  selection, restore, shop purchase and firing require the explicit launcher
  permission. Rifleman views render the launcher model, rocket, impact burst,
  slot icon and German name.
- Focused coverage lives in `destruction-range.test.mjs`; the full check covers
  collision, traversal, voxel and save regressions.

## Verification

Run the focused checks from the repository root, then the full suite.
Follow [development](../development.md) for desktop and multiplayer checks.
Keep simulation deterministic at 20 Hz and preserve existing worlds and saves.

```sh
mise x node@24.20.0 -- node --test destruction-range.test.mjs endless.test.mjs rifle.test.mjs rifle-skills.test.mjs camp.test.mjs server-runs.test.mjs server-persistence.test.mjs
mise x node@24.20.0 -- node tools/check.mjs
```
