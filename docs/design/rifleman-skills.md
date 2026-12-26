# Rifleman skills

Playable first pass of a small Rifleman field kit: a pressure-pan trip mine
that throws a walker back and a bouncing watch grenade that explodes after a
short fuse. It is available in Timberwatch, its practice run, Halyards and
Ferry Bell. No catalog entries, skill points or save version were added; older
saves receive the kit with default charges when restored. Live cooldowns,
damage, radii and fuses live in `public/rifle-skills.js` and the skill tests;
this note records the design, optional gating and open questions.

## The two tools

Both are fixed kit tools with timed charges or cooldowns, not skill points,
ranks or a new resource. **Q** plants a Trip Mine (watch snare); **E** throws a
Watch Grenade; **R** reloads the rifle and **T** starts Ready in first person.

- **Trip Mine.** Taps plant a low powder pan at the player's feet on standable
  ground away from living hostiles. After a short arm delay, the first eligible
  hostile body that overlaps the pan triggers it; allies step over it safely,
  and jumping over an armed pan clears it. It deals physical damage and throws
  the unit away: Riflemen, bots and standard bearers are pushed horizontally
  through the voxel world, sliding along walls and rails and stopping at solid
  cover or playable bounds; road marchers and lane creeps are pushed backward
  along their route without landing on the keep, nexus or blocked tiles.
  Structures, champions, task officers and warded units never trigger it;
  standard bearers do. Mines recharge while play runs, expire after a time,
  clear on leaving the Rifleman role, and pause their timers during planning,
  deployment and pause. Counterplay is visible to allies and marked, while
  hostiles only see a small glint within line of sight. Bots avoid visible mines
  without gaining hidden information.
- **Watch Grenade.** Throws a grenade along the current crosshair yaw and pitch,
  including upward or sky aim. It is simulated deterministically at 20 Hz: a
  low ballistic arc with gravity, swept voxel raycasts and bounces, rolling
  friction, and a fuse that explodes wherever it is, whether resting, rolling
  or still in the air. The blast is a physical sphere blocked by cover and
  harmless to allies, the thrower and structures; warded officers are immune.
  Kills credit the thrower, while mixed sites keep the road or lane death and
  reward rules, including unpaid bonus runners.

Both tools work against road and lane creeps in mixed sites and against
opposing Riflemen and bearers in first-person flag fights. Kill credit follows
the existing death and reward rules.

## Controls and presentation

Bind **Q** and **E** in first-person play and include both in the browser
Keyboard Lock list. Presses are one-shot server commands, not part of the
continuous movement/fire input. Cooldowns are tick-based and deterministic like
hero skills. The HUD reuses the bottom-left skill slots with cooldown sweeps,
charge pips and tooltips. A pan is a small brass pan with a teal collar and a
visible armed pulse; a grenade is a dark iron ball with a team band and a
blinking fuse spark, ending in a warm expanding ring and sparks.

## Where it enters

The first playable pass is available to every Rifleman in Timberwatch, its
practice run, Halyards and Ferry Bell. If playtesting shows the two tools crowd
the first flag fight, gate the kit behind a new branch from Camp: teach the mine
on a flag approach, then the grenade over a short defended road, one tool before
combining them. Unlock the kit for Riflemen after that find while keeping the
trunk beatable without it and requiring no other branch's reward.

## Open questions and what would convince us

- Is the mine push too disruptive to flag rings? Measure how often a triggered
  mine flips a contested ring or cancels a capture. If it dominates, shorten the
  push or lengthen the arm delay before touching damage.
- Can a party of Riflemen stack enough mines to trivialize a wave? Count pushes
  per wave and extra tower time bought; adjust charge capacity or cooldown
  before giving up single-target clarity.
- Does the grenade crowd the heroes' area-damage identity? Measure throw hits
  and damage per cast in Timberwatch duels and mixed waves; lower damage or
  radius before changing the cooldown.
- Is the fuse readable and fair? A bouncing grenade can roll into a new group
  or be dodged; tune friction and restitution before shortening it.
- Does the kit read as one Rifleman identity rather than two disconnected
  gadgets? Players should use both tools for the same job: delay a push, then
  bounce a grenade into the delayed target.
- Would a third skill earn its slot? A candidate is **X · Stand the Watch**, a
  short nearby Rifleman/tower fire-speed aura on a long cooldown. It adds aura
  math and tower balance, so do not add it until the two-tool kit is stable and
  tests show a missing teamfight moment.

**Status:** playable first pass in all current Rifleman scenes; live values live
in code and tests.
