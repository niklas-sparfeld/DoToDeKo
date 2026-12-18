# Rifleman skills

Playable first pass of a small Rifleman field kit. It is available in Timberwatch, its practice run, Halyards and Ferry Bell. No catalog entries, skill points or save version were added; older saves receive the kit with default charges when restored. The branch-unlock idea in “Where it enters” remains an option if we decide to gate the kit later.

A Rifleman should prepare ground and call the watch on a target whether the threat is an opposing Rifleman over a flag ring or a raider column on the road below. Two tools carry that idea without turning the rifle into another tower: a pressure-pan trip mine that throws a walker back, and a signal flare that marks a group. Both use the same controls and rules in pure first-person fighting and in tower-defense waves. Only the push and the reveal adapt to how the target moves.

## The two tools

| Key | Tool | In a Rifleman duel | Against tower-defense creeps | Cooldown |
| --- | --- | --- | --- | --- |
| **Q** | **Trip Mine** (Warden name: watch snare) | Damages and throws an enemy Rifleman away from the pan, off a ring or out of cover. | Damages a marcher and pushes it two tiles back along its route, back into tower fire. | 2 charges, 12s each |
| **E** | **Watch Flare** | Marks enemies in an area: live position on the team minimap, a beacon over the model and +20% damage taken. | Marks creeps the same way, so towers, heroes and other skills deal +20% damage to them. | 18s |

Both are fixed kit tools with cooldown timers. No skill points, ranks or new resource. **R** reloads the rifle; **T** starts Ready in first person, so do not put a skill on either key.

## Q · Trip Mine

Tap **Q** to set a low brass powder pan on the ground at the player's feet. It must sit on a standable surface and cannot be placed within one tile of a living hostile.

After **0.6s** it arms. The first eligible hostile body that overlaps the pan triggers it; allies step over it safely. Since it checks the body, jumping over an armed pan clears it. Pins, structures, champions (including Rook), task officers and warded units never trigger it; standard bearers do.

- Deals **20 physical damage** to the unit that triggered it (after armor and resistances, using the normal damage path).
- Throws that unit **2 tiles** away from the pan, with the push resolved according to the target:
  - **Riflemen (players, bots and red standard bearers):** push horizontally away from the pan in small swept steps through the voxel world. The body follows the ground, slides along walls and rails, and stops at solid cover or the edge of the playable ground. It never vaults a barricade, a tent eave or a rune post. A bearer pushed off a ring resumes walking toward its flag from the new position.
  - **Road marchers and Ferry Bell lane creeps:** push two tiles of path distance backward along the unit's current route, preserving partial progress between tiles. Clamp at the route start and never push onto the keep, nexus or a blocked tile. The trigger uses actual world proximity, so a pan still works at a bend or after a Halyards barricade changes the route; a pan left on an old route simply waits.
- **Ownership:** a mine kill credits the player who placed it as a self kill. In mixed sites the road or lane still owns the death and reward rules; bonus runners marked `unpaid` stay unpaid.
- **Limits:** start a battle with **2 charges**, recharge one every **12s** while play is running, and keep at most **2 armed pans per Rifleman**. Each pan lasts 45s of play until triggered. Timers pause in planning, deployment and pause. Leaving the Rifleman role clears that player's mines; a new deployment starts ready. Respawning does not refill charges.
- **Counterplay:** allies always see the pan and its owner's marker. Hostiles see a small glint within **5 tiles** with clear line of sight. Bots that can see an enemy pan treat its tile as costly and route around it when another way exists; they do not get hidden information. Only one pan triggers per unit per tick; simultaneous triggers resolve in stable placement order.

## E · Watch Flare

Tap **E** to throw a signal flare toward the surface under the crosshair. The server traces from the Rifleman's eye along the aim for up to **18 tiles** to the first solid surface. If there is no surface in range, the action is rejected and no cooldown is spent.

The flare lands after **0.5s** and bursts in a **3.2-tile sphere**. Hostiles caught in the burst are **marked for 6s**:

- They take **+20% damage from every teal source**, including rifle shots, towers, heroes and other skills. Use the existing vulnerability rule: the strongest mark applies and marks do not stack with Rowan's Arrow Storm or Vela's Hex.
- Their live position stays on the team minimap for the duration, even when they move behind cover, and a small beacon shows over the model. Marks do not slow, stun or reveal through the fog of an unrevealed sector.
- The burst deals no damage itself. It never affects allies, structures, pins or warded officers.

A human Rifleman's 40-damage shot becomes 48, so it still takes three shots to kill a full-health Rifleman; a bot's 17 becomes 20, dropping from six hits to five. The mark is mainly a team tool rather than a duel finisher. In tower defense it reuses the existing `vuln` / `vulnTicks` status on units, so a marked guard or standard bearer takes 20% more from every tower and hero hit.

The flare lands on the first solid surface. Only enemies exposed to the burst receive a mark. Moving behind cover after the burst does not remove an existing mark.

## Targets at a glance

| Hostile | Trip Mine | Watch Flare |
| --- | --- | --- |
| Enemy Rifleman (human or bot, Timberwatch) | 20 damage, 2-tile collision-safe push | Mark, 6s |
| Red standard bearer | 20 damage, 2-tile push away from the ring, resumes path | Mark, 6s |
| Road marcher (Halyards and future road waves) | 20 damage, 2-tile route pushback | Mark, 6s |
| Lane creep (Ferry Bell and future lane waves) | 20 damage, 2-tile lane-route pushback | Mark, 6s |
| Rook / champions | Pan does not trigger | Mark allowed |
| Unwarded task officers | Pan does not trigger | Mark allowed |
| Warded officers, pins, structures | Ignored, as with hero skills | Ignored |
| Allies | Safe | Safe |

## Controls and feedback

- Bind **Q** and **E** in first-person play and add both to the browser Keyboard Lock list. Add matching touch buttons beside the existing fire and jump controls. Presses are one-shot commands to the server, not part of the continuous movement/fire input.
- Skills only run for a living Ranger while the battle is in play. Cooldowns are tick-based and deterministic, like hero skills.
- The HUD uses the same bottom-left skill slots as hero skills for Trip Mine (Q) and Watch Flare (E), with cooldown sweeps, mine charge count and hover tooltips, plus matching touch buttons. A ground placement/landing preview is left for later polish.
- The first-person minimap is larger, has no legend and drops the area heading and panel frame; it sits directly in the corner. The minimap still shows teammates, spotted enemies, recent deaths (×) and lost contact (?) at an enemy's last known position.
- A pan is a small brass pan with a teal collar and a visible armed pulse. The flare has a short warm trail and burst light. Marked targets get a brass beacon over the model, a minimap ring and live minimap tracking.

## Where it enters

The first playable pass is available to every Rifleman in Timberwatch, its practice run, Halyards and Ferry Bell. That means first-time Timberwatch players now meet Q/E during the first flag fight, which bends the original one-idea pacing for that battle. If playtesting shows it is too much, gate the kit behind a new branch from Camp as originally proposed:

1. **Teach it in a new branch from Camp.** A Warden watch-post or gatehouse outing finds the kit and teaches the mine on a flag approach, then the flare over a short defended road. Teach one tool before combining them.
2. **Unlock for Riflemen after the find.** The trunk (Sunken Road → Timberwatch → The last light) stays beatable without it, and the new branch requires no other branch's reward.
3. **Lore hook.** Warden watch posts kept a brass pressure pan to wake a dark bend and a sealed pitch tube to signal the next tower. Both are old watchcraft copied into the pack, not modern explosives. Keep proposed journal and lore text in this note until a branch or discovery makes it playable in the story.

## Bots and multiplayer

Red and teal bots should have the same kit humans do, or a human on one team has an unfair advantage in a split match. Start with a simple, readable policy:

- **Flare:** cast when at least two visible enemies are within 12 tiles, or when a flag is being contested, and the cooldown is ready.
- **Mine:** place on the approach to the flag the bot is holding or contesting when no enemy is within 2 tiles and a charge is ready; avoid stacking all bots' pans on the same square.
- **Avoidance:** use the same 5-tile line-of-sight rule as humans. If a pan sits inside a ring, route to another spot inside the ring rather than giving up the capture.
- Red standard bearers never cast skills. They only trigger or receive them as targets.

## Implementation notes

- Put the pure definitions and resolvers in a browser-safe module (working name `public/rifle-skills.js`): range and radius checks, mine placement/trigger, push adapters, flare landing and mark application. Keep it free of Three.js, DOM and networking imports.
- Use one explicit server action for a skill press, carrying the slot and the actor's aim yaw/pitch; the server recomputes the flare landing with `raycast` instead of trusting a client point. Route it through `act` beside the existing Ranger-only commands, not through continuous `campInput`.
- Store charges, cooldowns, armed mines, flares in flight and Rifleman marks as plain serializable state on the active battle (`g.camp` in pure matches, `g.light` in mixed sites, or one small accessor over both). Reuse `u.vuln` / `u.vulnTicks` for column targets. Clean transient mines and flares up on role release, battle end, sector transition and checkpoint restore.
- Resolve movement first, then mine triggers, then shooting and flag capture in the same tick. That way a push can genuinely knock a bearer out of a ring before the capture tick, and a round never depends on update order. In mixed sites this pass must run after road/lane movement and patrol movement settle.
- Use one shared helper for Rifleman damage so marks apply consistently to shots, mines and bot damage. Keep warded/immune checks in one place alongside the existing `applyHits` exclusions.
- Reuse the existing collision-safe movement for Rifleman pushes (no teleporting through voxels) and add a backward route mover for road and lane units; do not just invert a pull toward a point, because bends and changed routes matter.

## Tests to write before shipping

- Mine: arm delay, hostile-only trigger, jump-over clearance, two-charge cap, 12s recharge, 45s expiry, no trigger on allies or structures.
- Rifleman push: two tiles away from the pan, stops and slides at walls, rails, rune posts and tent eaves, never vaults a barricade, stays inside playable bounds, can move a target out of a ring and swing capture progress.
- Column push: two tiles of path distance on a straight, a bend and after a Halyards barricade changes the route; partial `p` preserved; clamped at spawn; Ferry Bell lane route works; never lands on blocked tiles, keep or nexus; standard bearer pushed off a ring and resumes walking.
- Flare: origin/aim raycast, 18-tile range rejection, 0.5s landing, 3.2-tile burst, mark expiry, +20% for shots and towers, no stacking beyond the strongest vulnerability, minimap/beacon visibility, warded and structure exclusions.
- Kills and state: mine kill credit, unpaid bonus runners stay unpaid, respawn/redeploy cleanup, save/restore and deterministic replay with mines and flares in flight.
- Bots and UI: bots place and avoid mines without seeing hidden ones, Keyboard Lock includes Q/E, touch buttons work, cooldown sweeps and charge pips match server state.

## Open questions and what would convince us

- Is a 2-tile push too disruptive to flag rings? Measure how often a triggered mine flips a contested ring or cancels a capture. If it dominates, shorten the push to 1.5 tiles or lengthen the arm delay before touching damage.
- Can a party of Riflemen stack enough mines to trivialize a wave? Count pushes per wave and extra tower time bought. Keep damage modest and adjust charge capacity or cooldown before giving up single-target clarity.
- Does the flare crowd the heroes' vulnerability identity? If +20% to all sources makes Rifleman mark feel mandatory on bosses, limit the bonus to tower and Rifleman fire rather than adding another stacking multiplier.
- Does the kit still read as one Rifleman identity rather than two disconnected gadgets? The test is whether players use both tools for the same job: delay a push, then call the watch onto the delayed target.
- Would a third skill earn its slot? A candidate is **X · Stand the Watch**: for 6s, nearby Riflemen fire faster and nearby teal towers fire faster, on a long cooldown. It works in both arenas, but it adds aura math and tower balance. Do not add it until the two-tool kit is stable and tests show a missing teamfight moment.

**Status:** playable first pass in all current Rifleman scenes; no journal or catalog changes yet. All numbers remain tuning hypotheses.
