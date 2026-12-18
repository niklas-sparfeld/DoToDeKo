# Rifleman weapon

Playable AK-47 pass for the Rifleman's default first-person weapon. It replaces the old single-shot cadence in Timberwatch, its practice run and the mixed first-person sites (Halyards and Ferry Bell), and it also gives bots and red standard bearers the same weapon rules with burst control. No catalog entries, skills, resources or save version were added; old saves receive fresh weapon fields when restored.

## What changed

| Rule | Value |
| --- | --- |
| Magazine | 30 rounds; reload takes 50 ticks (2.5s), manual **R** or automatic when empty |
| Fire rate | 1 shot every 2 ticks at 20 Hz (600 RPM) while the trigger is held |
| Damage | Body 40 (bots/red bearers 17), head ×2.5, legs ×0.7; Watch Flare's +20% still applies afterwards |
| Hit zones | Vertical hit bands on the same body cylinder: head above 82% of the target's height, legs below 28%, body between |
| Recoil | Each shot adds a deterministic vertical climb and small horizontal drift, then recovers each tick; crouching reduces the kick |
| Accuracy | Airborne / running spread 0.07 / 0.05 rad, slow walk 0.018, crouched walk 0.006, steady first shot 0; accumulated recoil blooms every stance and crouching steadies the bloom |

The crosshair is four ticks around a centre dot. Its gap is computed from the same shared `rifleSpread` helper the server uses, so it opens when running or spraying and tightens when shifting to a slow walk or crouch. The server recoil also lifts the first-person camera so the crosshair remains on the real cone; the view model pulls back, climbs and dips during reloads. A headshot hit marker flashes in orange.

**R** is now reload; starting a wave or siege from first person moved to **T**. The ammo panel shows magazine count, low-ammo state and reload countdown, and doubles as a reload button on touchscreens. Bots and red bearers fire readable three-round bursts with pauses so their damage stays comparable to the old cadence.

## Implementation notes

- `public/rifle.js` owns weapon constants, state normalisation, reload/cadence/recoil advance, spread, hit-zone damage and the shared body/object ray trace. It has no browser or rendering imports, so client UI and server simulation share the same precision formula.
- Actor state stays plain and serialisable: `ammo`, `reload`, `cooldown`, `recoil`, `recoilYaw`, `spray`. `ensureRangerKit` and `resetRangerKit` normalise and reset these alongside the field kit, covering old saves, respawns and redeploys.
- `public/camp.js` runs the same shot path in Timberwatch duels and in mixed-site `stepRifles`, including red standard bearers, with damage/credit still owned by the callers.
- Tests: `rifle.test.mjs` covers automatic fire, magazine/reload, precision ordering, recoil climb/recovery and head/body/leg damage. Existing camp, skill, Last Light and balance expectations were updated where the intended weapon change shifts outcomes.

## Open questions

- Is 30 rounds enough before reload pressure hurts a flag push, or does a spare reserve magazine make the rifle feel better in long duels?
- Do bots and red bearers need a separate damage or burst tuning pass after playtesting, or is the 17-damage burst close enough?
- Are the head and leg bands readable on the small dwarf silhouette without a visible hitbox debug view? If playtesting shows headshots feel random, narrow the head hitbox or teach the height with a training beat.

**Status:** playable pass in all current Rifleman scenes; all numbers remain tuning hypotheses.
