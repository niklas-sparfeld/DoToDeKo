# Keep in world 1 & resource abundance

Status: design discussion, not implemented or committed to.
Captured: 2026-12-17.

## Idea

When revealing later worlds in Journey, leave the keep in world 1. Enemies that
"defeat" the frontier sector (world 2, 3, ...) do not immediately cost a heart;
they keep walking through every earlier sector to the original keep. Earlier
worlds therefore stay live battlefields and give players extra buffer to finish
leaked enemies.

To keep this from becoming too easy, enemies of later worlds should get stronger
with each world, so that earlier-world defenses only stay capable if players keep
upgrading them.

## How Journey works today

- Journey is one continuous map, 31 tiles wide per sector, 21 rows. Each newly
  revealed frontier is prepended on the left (enemy side); existing columns shift
  right by `W` (`onward()` / `remapTiles()` in `public/game.js`).
- Raiders spawn at `sectorStart(g)` (the frontier's left portal) and BFS-path via
  `routeFor()` to `sectorEnd(g)`. `sectorEnd(g)` defaults to the **frontier's**
  right edge, so the effective keep jumps left with every new sector.
- Reaching that goal costs one heart (`g.hp`). Old sectors stay buildable, but
  their towers essentially never see enemies again except those within range of
  the seam. They are mostly sunk gold today.
- `onward()` clears `g.units`/`g.shots` and keeps allied structures in old ruins
  sectors (`g.allies.filter(u => u.structure)`). `setupLane()` only builds the
  current frontier's lane structures.
- `scene.js` already hides each sector's exit gate unless `depth === 1`, and only
  shows the portal/entrance at the frontier. The art already implies one keep in
  world 1 (the terrain batch still draws a gate at each sector's local end tile).
- `routeFor()` already searches the full revealed width and enforces area rules:
  ravine raiders must stay on the lane, trees and towers block, ruins are open
  corridor except the lane units.
- Journey waves currently have **no per-frontier scaling**: `step()` applies the
  endless-mode cycle multiplier only when mode is `forest`/`ravine`; in `journey`
  the cycle is 0. Worlds reuse the same wave HP/stats. Meanwhile heroes level
  against `expectedLevel = areasRevealed * levelsPerArea` (4 per area) and carry
  over towers, so revealed worlds get easier today.

## Rough numbers (from current config; treat as order of magnitude)

- Sector length ~30 tile steps. Straight-line transit under fire:
  - Runner (speed 0.115): ~13s
  - Raider (0.075): ~20s
  - Guard (0.056): ~27s
  - Bogs (8 per sector, 0.55 speed), maze detours and turn pauses (12 ticks per
    bend) all add more. By world 3 a leaked raider is exposed for roughly 30-50s
    across two old sectors; by world 4 roughly 45-80s.
- One maxed Spire (31 damage / 34 ticks) covering ~10 path tiles deals roughly 120
  raw damage during a single pass; wave-4 raiders top out around 100 HP. A dozen
  old towers covering the route would delete unscaled waves instantly, so scaling
  is mandatory if the keep stays in world 1.
- Forest income is ~222 gold per four-wave world (wave rewards 40 + 48 + 64 + 70)
  plus 80 starting gold; placements are `builds` 5 per wave per player, doubled
  solo. Tower levels cap at 3. Relics are Clockwork, Quickdraw, Treasury (+20 gold
  now and per frontier).

## Why it is promising

- Fixes the mismatch between "one continuous world" and a keep that teleports to
  each new frontier; makes old-sector towers relevant again.
- Turns old sectors into permanent defense-in-depth and makes spending later gold
  on earlier upgrades natural.
- Upgrades already cost no placement allowance, so "invest later gold into older
  towers" fits the existing economy.
- Great attention tension: a hero can only stand in one sector, so a leak in the
  frontier forces a choice between holding the front and falling back to help the
  buffer sectors.
- Mechanically small at the core: point the raider goal at world 1's keep
  (`sectorEnd(g, 1)`) instead of the frontier, and let the existing wide BFS do
  the rest. Scene road pathing for older sectors gets simpler because every
  sector's path now runs left-to-right.

## What will bite / risks

1. **Per-world scaling is missing and must be designed.** Scaling only HP is not
   enough: attack matters for hero danger, and reward/XP must scale too or later
   worlds get economically worse while retrofit costs rise. Put multipliers in
   `wave.json` (per frontier HP/attack/reward/XP) so it stays moddable.
2. **Avoid convex/exponential HP growth.** Old-tower DPS, hero levels and transit
   time all accumulate roughly linearly with worlds, while tower levels cap at 3.
   Superlinear scaling turns the run into a world-1 build check; a weak reveal
   checkpoint can soft-lock retries (lost runs restore the reveal checkpoint).
   Target: old worlds contribute a meaningful cushion (e.g. a third to half of
   the work), while the frontier still carries most of the fight.
3. **Retrofit constraint.** Placement allowance is global per wave (5, doubled
   solo) and shared across all sectors. A player who reaches world 3 with weak
   earlier defenses must be able to retrofit via upgrades/limited placements, or
   the checkpoint trap returns.
4. **Old ruins sectors are undefined.** Old allied nexus/towers persist. Decide
   whether they participate in the fallback defense or are stripped. Lane combat
   logic only operates in the current frontier.
5. **Small `sectorEnd(g)` assumptions across the code.** Hero `revive()` spawns
   near `sectorEnd(g)`; with the real keep in world 1, decide whether heroes
   respawn at the frontier edge instead of trekking from the keep. `art.js` uses
   `sectorEnd` for keep/hover/minimap markers. Journey tests assert frontier-end
   routing. `scene.js` reverse-trace workaround for older sectors can be
   simplified.
6. **Death by buffer.** Long mazes, bogs and many old towers can make leaks
   toothless. Watch whether optimal play devolves into path-engineering in old
   sectors instead of fighting at the frontier.

## Resource philosophy (follow-up discussion)

Author's hope: giving players "a bit too much power" via abundant gold, maybe XP,
is okay if micro/macro management stays intense ("where do I invest my
attention?") and other dimensions stay constrained ("I cannot build more
buildings, which do I delete?", "there is no more space for towers, which are the
most relevant?").

Opinion: the principle is sound — shift scarcity from the currency to opportunity
cost — but it only works if the non-gold constraints bind before gold does and
stay situational rather than one solved loadout.

- **Static cap = solved loadout.** With abundant gold and a fixed cap, "15 maxed
  best towers" becomes the answer and upgrades become clicking Q. Keep constraints
  situational: per-sector slots/pads, enemy mixes that punish mono-builds
  (armor vs resist already exist), highland/bog tradeoffs, multi-front pressure.
- **Prefer per-sector space/slot budgets over one global cap.** A global cap pushes
  toward a traveling deathball and deleting world-1 towers, which fights the
  keep-in-world-1 fantasy. Local caps keep every world as a shaped permanent
  defense and make "which tower makes way for this one?" recurring.
- **Deletion vs reconfiguration.** Forced deletion with punitive refunds feels bad.
  Planning already refunds 100% gold; placement refunds only for towers built this
  wave (`t.epoch === g.epoch`), combat sales refund 50%. With slots/caps, return
  the slot and full gold in planning; keep combat sales expensive. Make it
  rebuilding, not loss. Clarify shared/co-op slot ownership.
- **Audit systems that assume gold scarcity.**
  - Treasury relic (+20 now / +20 per frontier) becomes a dead pick; replace with
    something structural (slot, range, repair, build time).
  - If gold is generous and tower levels stay capped at 3, players cap out early;
    keep upgrade costs meaningful or add sinks tied to scarce things (repairs,
    unlocking pads, item choices).
  - Solo doubling and shared gold/slots affect who can churn what in co-op.
- **XP is the weaker lever.** Extra XP only buys stats automatically. Skill points
  are the choice, but a hero can max all 15 ranks by about level 15 while expected
  level at frontier 4 is already 16 — abundant XP just produces an omni-hero.
  Keep skill points scarce relative to expected level (can't max everything) or
  add branching choices; items (None/Fang/Prism/Shell) are another thin build
  dimension to expand.
- **Prefer pressure on non-money resources.** Builder/hero attention, travel and
  tower uptime are better sinks: e.g. later-world raiders damaging/disabling old
  towers as they pass (repair already exists in ruins for 5 gold / 35 HP), leaks
  splitting attention across sectors, limited-use tools.

## Suggested next step (if pursued)

Prototype on a branch before committing to full balance:

1. Point raider goal at world 1's keep (`sectorEnd(g, 1)`); keep spawn at the
   frontier portal. Update preview/route invalidation, hero revive placement,
   HUD/minimap markers, scene road tracing, tests.
2. Add configurable per-frontier enemy scaling (HP, attack, reward, XP) in
   `wave.json`, linear-ish to start.
3. Decide old-ruins structure behavior and whether retrofits/slots are per-sector
   or per-wave.
4. Simulate/play several worlds: verify old sectors are a cushion (not trivial
   and not mandatory), leaks stay dramatic, and reveal checkpoints remain winnable.

If tuning drags or other content takes priority, the idea is safe to defer: it is
localized to Journey routing/goal and wave scaling, and no other system depends
on the keep staying at the frontier.

## Code touchpoints

- `public/game.js`: `onward()`, `routeFor()`, `step()` (spawn, goal, hearts,
  cycle scaling), `revive()`, `preview()`, `manage()` (sell/upgrade/placement
  charges), `fresh()`, checkpoints.
- `public/world.js`: `sectorStart`, `sectorEnd`, `areaOf`, `route` restrictions.
- `public/config.js`: `expectedLevel`, `xpScale`, wave sizing.
- `public/scene.js`: per-sector paths, exit/entrance/portal visibility.
- `public/art.js`: minimap/overlay keep and hover markers.
- `public/lane.js`: `setupLane()`, `fightLane()` (frontier-local offset).
- `config/wave.json`, `config/loadouts.json`, `config/towers.json`.
- Tests: `journey.test.mjs`, `game.test.mjs`, `traversal.test.mjs`,
  `worldgen.test.mjs`, `hero.test.mjs`.
