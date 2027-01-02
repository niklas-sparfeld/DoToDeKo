# Composing existing worlds in JavaScript

Continue [Composable worlds](composable-worlds.md) on playable boards. The first
milestone is a simple Sprengplatz. Put a Rifleman with a legal loadout on terrain
with destructible objects and let the normal simulation run. The map supplies
spawn points, supplies and reset. Adding objectives, opponents or a builder
should leave the weapon and terrain code untouched.

## How to write a rule

Use ordinary game code. No editor format, DSL, interpreter, global event bus or
mandatory phase machine. Keep functions in modules and save only plain state.
Introduce shared operations when two concrete callers need them.

- **Time** belongs to the activity being measured. Compare a due tick with
  the simulation clock that advances during that activity. Advance a repeating
  deadline from its previous deadline. Pause stops the simulation. Construction
  and digging may continue while an enemy release clock is stopped.
- **Events** come from the operation that knows what happened. Return ordered
  arrivals, deaths or impacts to the immediate caller. React once before the
  next dependent operation. Keep the existing movement before fire and
  casualty processing after fire. Avoid polling snapshots to infer events.
- **Authority** stays with the simulation. A JS query tells the preview and the
  command handler whether this actor may perform this action now. Check again
  before queued work mutates the world. Selectable characters and equipment
  determine what can enter play. An in-flight projectile still resolves after
  its shooter leaves. Keep terrain constraints, ownership and legal target
  checks independent of selection.
- **State** can include a local round number or a display label. No shared
  phase list should determine which mechanics can coexist. For example, a
  team can lose building permission while inspection and combat continue.

## Ordered implementation

1. **Share live mechanics (implemented).** [Rifle field](../../public/rifle-field.js)
   owns input expiry, locomotion, weapon timing, field firing, rockets and
   effect resolution. Timberwatch keeps its simultaneous shooting order.
   Sprengplatz and Feldstellung use the same blast then shovel settlement.
   Lane towers and creeps use shared weapon sight. Verify the same player
   input in both soil worlds, unseen lane targets, cover, reload, pause,
   projectile replay and the existing camp and mixed battle flows.
2. **Run practice on the common field (implemented).** Sprengplatz has
   an empty wave deck. [Simulation](../../public/sim.js) runs actor orders,
   firing, impacts and cleanup without starting a defense or claiming a
   victory. Unscheduled shots use the incoming tick. The field clock still
   runs without a shooter. The loadout comes from deployment, restore or
   reset. Throwing a practice grenade schedules its refill.
   [Rocket replay](../../destruction-range.test.mjs) pauses two shots in
   flight and checks their shared impact batch after restore. [Soil
   tests](../../shovel.test.mjs) cover placement and cuts on both layouts.
   Keep the desktop rockets check for changes to this path.
   Layout adapters still supply protected tiles, terrain storage and exit
   tests. Sprengplatz checks escape to spawn. Feldstellung also preserves
   raider routes. Keep weapon availability in the loadout and command rules.
3. **League combat (implemented).** [Lane](../../public/lane.js) owns
   reinforcement deadlines, escort priority, corridor movement, Ferry Bell
   orders, rewards and Nexus results. The allied Nexus takes precedence if
   both fall together. [Combat](../../public/combat.js) selects opponents for
   lane troops and road attackers. A pursuer can close beyond weapon reach.
   A strike in reach requires a clear shot. Rook uses the same mitigation
   for his last-hit decisions and actual strikes, including shields.
   [Combatant](../../public/combatant.js) handles hits and player defeat.
   [Casualties](../../public/casualties.js) detaches each side in roster order
   and spawns children on the parent's team before scoring. See the [lane
   tests](../../lane.test.mjs), [Rook decisions](../../ai.test.mjs) and
   [Ferry Bell replay](../../last-light.test.mjs).
4. **Exercise triggers and permissions in Gathering Storm (implemented).**
   [Storm](../../public/gathering-storm.js) filters eligible roads before
   drawing a flank. The server supplies an independent reinforcement seed
   and withholds the schedule and upcoming labels from match snapshots.
   Keep the scout and boss warnings. Planning is untimed. The last ready
   vote and completion of outstanding work use one commit operation that
   checks proposals, locks edits, reveals and checkpoints. A timer releases
   the army. Settlement follows the last release and casualty batch including
   offspring. [Round tests](../../gathering-storm.test.mjs) cover bot input,
   seat handoff, late edits and pause. Check the [wire](../../server-runs.test.mjs)
   and [retry and replay](../../gathering-storm-lifecycle.test.mjs) too.
5. **Validate reuse before adding a game style.** Compare Storm with the
   Three Watches clock and Maul sends. Exercise a timer and a ready vote as
   independent triggers for the same action in a headless test. Reuse an
   existing release operation only where ordering, spacing and ownership
   agree. Check Greatwood patrols and Last Light capture continue during the
   correct clocks. New combinations should need ordinary setup and local
   rules without a new branch in shared combat or movement.

Each increment keeps deterministic 20 Hz replay and existing campaign
destinations. Follow the [development index](../development.md) for focused
checks and publication. Coordinate incompatible save changes separately
before deployment. Never migrate or reset deployed state.
