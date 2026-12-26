# Rifleman weapon

Playable AK-47 pass for the Rifleman's default first-person weapon. It replaces
the old single-shot cadence in Timberwatch, its practice run and the mixed
first-person sites (Halyards and Ferry Bell), and also gives bots and red
standard bearers the same weapon rules with burst control. No catalog entries,
skills, resources or save version were added; old saves receive fresh weapon
fields when restored. Live tuning lives in `public/rifle.js` and the weapon
tests; this note records the playable pass and open questions.

## What changed

The rifle fires automatically from a detachable magazine with manual and
automatic reload, deterministic vertical climb and horizontal drift that
recovers each tick, and stance-dependent spread shared by the crosshair and
server shot path. Crouching reduces recoil and steadies bloom; running and
jumping widen the cone; a steady first shot is precise. Hit zones form
vertical bands on the same body cylinder: head, legs and body, with headshots
multiplying damage and leg shots reducing it. Bots and red bearers fire
readable short bursts with pauses so their damage stays comparable to the old
cadence.

**R** reloads; starting a wave or siege from first person is **T**. The ammo
panel shows magazine count, low-ammo state and reload countdown, and clicking it
also reloads. A headshot hit marker flashes in orange. The server recoil also
lifts the first-person camera so the crosshair remains on the real cone; the
view model pulls back, climbs and dips during reloads.

## Implementation notes

- `public/rifle.js` owns weapon constants, state normalisation,
  reload/cadence/recoil advance, spread, hit-zone damage and the shared
  body/object ray trace. It has no browser or rendering imports, so client UI
  and server simulation share the same precision formula.
- Actor state stays plain and serialisable: `ammo`, `reload`, `cooldown`,
  `recoil`, `recoilYaw`, `spray`. `ensureRangerKit` and `resetRangerKit`
  normalise and reset these alongside the field kit, covering old saves,
  respawns and redeploys.
- `public/camp.js` runs the same shot path in Timberwatch duels and in
  mixed-site `stepRifles`, including red standard bearers, with damage/credit
  still owned by the callers.
- Tests: `rifle.test.mjs` covers automatic fire, magazine/reload, precision
  ordering, recoil climb/recovery and head/body/leg damage. Existing camp,
  skill, Last Light and balance expectations were updated where the intended
  weapon change shifts outcomes.

## Open questions

- Is the magazine size enough before reload pressure hurts a flag push, or does
  a spare reserve magazine make the rifle feel better in long duels?
- Do bots and red bearers need a separate damage or burst tuning pass after
  playtesting?
- Are the head and leg bands readable on the small dwarf silhouette without a
  visible hitbox debug view? If playtesting shows headshots feel random, narrow
  the head hitbox or teach the height with a training beat.

**Status:** playable pass in all current Rifleman scenes; remaining values are
tuning hypotheses in code and tests.
