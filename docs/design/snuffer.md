# World 10 · The Snuffer walks

Design proposal for The Blind End. Replace the three pin rounds in [The last light](last-light.md#10--the-blind-end--first-boss-the-snuffer) for new encounters. Keep the approach, the boss checkpoint and the ending. All numbers below are starting points for playtesting.

## Day 36 · The keeper’s whistle

> We found two little flags in the keeper’s box. One for each chimney. Under the lid someone had written, “If he whistles, open both.”
>
> The riflemen up on the gallery had sewn the flags down.
>
> Then the hood stood up.

The old hearth tender walked on iron legs, lowering its hood over the fires while the keepers trimmed the wicks. Steam drove it. The raiders have chained its shoulders to the great bar and shut the vents. Every step now winds the shutters tighter. The riflemen know exactly what happens if we let the steam out.

**Briefing** — “Break the Snuffer. Towers hold the road. Rangers, raise the chimney flags to vent the steam. When it whistles, watch its feet.”

## One pull, three jobs

Give the party one planning interval with the lane, vents and boss visible. Start all three fights together. Aim for 2½–3 minutes on a competent first clear. No wave breaks, pin interactions, winch errands or immunity windows. Keep building and upgrading live.

- **Wardens fight the machine.** A soot-black figure about three Wardens tall walks the hearth rail with a brass whistle for a face, a great bell-shaped hood and a chain wound round one fist. It turns, plants its feet and winds up before every blow. Give the whole silhouette one generous attack target. Keep its feet reachable from the floor. Melee orders follow it between hearths. Movement cancels pursuit for dodging. It takes damage throughout and ignores displacement.
- **Builders hold the road.** Keep the existing route and last-bend Ember. Feed one runner every 2 seconds from the cliff. Every 12 seconds replace one runner with a tight pack of three. Each leak costs a heart. Preview the next pack at the entrance. Towers focus exclusively on the stream. Start with enough budget for a viable choke. Pay a fixed, finite upgrade allowance across the first two broken pins to prevent farming. Tune so the free Ember alone leaks early, a mixed defense holds ordinary traffic and the last third rewards spending both upgrades.
- **Rangers fight for air.** Put a flag at each outer hearth, with cover against rifle fire and a short route across the middle hearth. Start neutral. Send a pair of enemy riflemen every 15 seconds, alternating sides, with a 4-second warning and at most four alive. They take the ring, then defend from cover. Use existing Ranger capture and contest rules. Friendly flags open vents, enemy flags close them, neutral vents stay shut. Contest freezes progress. Rangers can shoot the boss between pushes. Losing both flags is recoverable.

**Why leave the boss to take a flag?** Every 12 seconds the whistle sounds. Each shut vent marks one steam blast on its half of the floor, aimed at the nearest living fighter there, falling back to the ring. Show a filling, hissing circle for 1.8 seconds, then hit once within 2 tiles for roughly 20% of a typical fighter’s health. Raising the flag before impact visibly cancels that blast. Closing a vent never adds a late blast. Both open buys a clean attack cycle. Show steam escaping harmlessly above the chimneys.

## Read the body, then dodge

| Remaining HP | Behaviour and opportunity |
| --- | --- |
| I · 100% to ⅔ · On the rail | Paces between hearths. Every 5 seconds alternate **Harpoon** and **Hood drop**. The raised fist tracks a distant fighter briefly, then locks a bright 1-tile-wide line for 1.2 seconds. A real hook travels down it at 9 tiles/s, stopping on first hit for ~25%. Sidestep, then close in during the 2-second rewind. For the drop, both knees buckle and a 2.5-tile disk fills under the hood over 1.6 seconds. Step out before the ~30% slam, then punish while it pries itself free for 2 seconds. |
| II · ⅔ to ⅓ · Off the rail | The first pin shears. It steps off the track. Alternate Harpoon with **Chain run**. Face a fighter, stamp twice and lock a broad striped corridor to their current position for 1.6 seconds. Rush to the marked end, hitting each fighter once for ~25%. Leave the corridor. Its chain catches for 2.5 seconds at the far end. Lure it toward friendly guns or away from a contested flag. |
| III · Last ⅓ · Running blind | The second pin tears free and the hood slips over its eyes. It follows sound. Harpoon now aims at the last attacker’s position, then a second hook repeats the **same line** 0.9 seconds later. Show two bright links counting down. Hold the sidestep. Follow with Chain run into Hood drop at the landing point. Mark the disk from the start of the rush, give the full slam warning, then leave it stranded for 3 seconds. Repeat until the last pin breaks. |

Thresholds fire once on crossing, with damage carried through. Finish the current move before starting the new pattern. Never queue skipped phases. Keep the lane and vent clocks running. Add one runner per pack in II and shorten ordinary spawn spacing to 1.6 seconds in III. Avoid further speed increases. Difficulty comes from choosing when to commit to an attack.

**Fair overlap** — Only one boss sequence at a time. Never retarget a locked tell. Check the combined footprints against walkable ground. Delay a steam blast if it would seal the only exit. Allow the slowest fighter to clear from the centre with ordinary movement and reaction time. Keep rushes on reachable arena ground, away from spawn. No body blocking the lane, damaging buildings or tracking dead players. With nobody alive, pace until someone returns. The lane continues.

## What players see

Centre a large persistent bar across roughly half the top of the desktop viewport, clear of the gold panel and objectives, in both overhead and rifle views.

```text
             THE SNUFFER     II · OFF THE RAIL     54%
       ███████████████│█████████░░░░░░│░░░░░░░░░░░░░░░
       West ↑ OPEN         ♫  3s          East ↓ SHUT
```

Drain from the right. Put brass pins at both thirds and the left end. Snap the corresponding pin on crossing, drop a visible chain from the model and ring the bell once. Keep the phase name and percent readable. Replace the whistle countdown with “Steam” during the warning. Pair sounds with shapes and text. Draw hazard edges above combat clutter. In first person add a directional warning for off-screen casts. Keep the camera under player control.

## Resolution and implementation checks

- At zero HP the last pin goes. Cancel hazards and spawns immediately, rout survivors without leak damage and lift the bar. Two chains drop through the floor. Two distant bells answer from Timberwatch. Preserve Day 37, both refuge roads and the epilogue. Zero hearts before the kill retries from boss setup with the existing checkpoint resources. Reset the entire encounter together.
- Keep this local to depth 10. Start with `public/light.js` and `public/sim.js`. Separate the continuous fight from wave completion and the Yard/Ferry all-flags defeat rule. Version at encounter creation. Existing pin saves finish under their original rules. Save HP, phase, locked geometry, timers, projectiles, ownership and payouts in deterministic 20 Hz state. Rejoining mid-cast must show the remaining warning.
- Teach companion Wardens to dodge and resume attacking, Rangers to secure one vent before contesting the other and Builders to spend on the choke. Test each human role with companions. Scale health by expected party damage at entry, never by mid-fight takeovers. A solo player must be able to leave the other jobs to companions.
- Extend Last Light and objective tests for threshold bursts, vent cancellation, simultaneous threats, retries, save recovery and victory during a pack. Run balance simulations and two-tab desktop checks. Verify that ignoring towers loses, conceding one flag is survivable and a missed dodge hurts without deciding the fight. Playtest melee uptime and rifle-view warning visibility separately.
- On implementation update briefings, objectives, journal, lore and the earlier design together. Leave who taught the raiders to hitch the machine unanswered.
