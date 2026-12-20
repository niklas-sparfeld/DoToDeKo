# The Greatwood · local verification notes

Status · implemented 20 December 2026. The Camp branch is available after the Day 37 gates open as **Forest patrol · The Greatwood**. The West and East gates, their scout/visit flags and the existing route versions are unchanged.

## Landed behavior

- **One board** — 155 × 63 continuous forest with the keep at (146, 31), entries at (5, 10), (5, 31) and (5, 52), and rings at (78, 12), (111, 31) and (87, 50). Plain row-major IDs coexist with the old negative woodland-row encoding. The seeded generator validates the dressed skeleton and falls back to its fixed skeleton deterministically.
- **Approaches and routes** — one reverse raider graph from the keep, three entries, explicit walkable ring approaches, and seeded walkable/unbuildable flanking trails excluded from the raider graph. Placement validation covers every entry, living raider destination, ring access and friendly access, including diagonal corner clearance and shared 20-slot reservations.
- **Shared fog** — persistent 9,765-bit (2,442 hex digit) discovery mask plus derived per-tick sight from living friendly bodies, the keep and completed towers. Unknown ground hides terrain, actors, flags and drops; explored ground outside sight stays dim and keeps discovered ring locations. Hidden enemies cannot be targeted; Rifleman shots still use physical collision. Save/restore regenerates sight before the first draw.
- **Four waves** — north, centre + south, north + south staggered, then all three staggered. Bearers use measured travel leads and are given a real arrival window before tied patrols are withdrawn. Capture follows the existing ±60 arithmetic with Riflemen versus bearers only. Loss resolves before victory, including all-red rings on the final tick.
- **Scale** — 380 shared gold and 20 shared team towers, normal rewards, sales and upgrades. The parent Journey remains parked while the outing is active; voluntary returns park the exact battlefield, successful returns retain the secured field for revisits, and Camp restores unchanged with no loot or gold export.
- **Reinforcement** — seat-local death counts and a shared combat clock use `respawn + 20 × prior deaths + ceil(floor(playTicks / 20) / 5)` ticks, frozen during planning and pause. Fully friendly, uncontested, discovered rings offer forward respawns; blocked or unsafe selections fall back through the eligible sites to the keep with distinct reserved tiles. Role changes and reconnects preserve outstanding timers.
- **Fog-aware displays** — objectives show global ring ownership without coordinates; minimap, overhead markers, selection, tower fire, hero targeting and Rifleman bots use the current visibility query.

## Automated checks

- `greatwood.test.mjs` covers coordinate round trips and old negative rows, 100-seed generator sweeps, placement/seal validation, fog/discovery/occlusion/save restore, capture/contested/all-red/resolution, wave schedule/cleanup, death timing/forward spawns/reconnect, Camp park/resume/revisit, old saves, seam collision and objectives.
- `node catalog.mjs` and the full `node --test` suite pass.
- `node balance/cli.mjs` (standard) matches the committed baseline with no metric changes; `node balance/cli.mjs --suite quick` also completes.
- Explicit branch check: `node balance/greatwood.mjs --seeds 4` on seeds 1–4 gave 1/4 wins for solo builder + Rifleman, 3/4 for builder + hero + Rifleman, 1/4 for two builders + hero + Rifleman, and 0/4 for two builders without a Rifleman. The script reports first contact, waves cleared, ring losses and towers.

## Remaining uncertainty

The current balance bots inherit the existing defense placement heuristic and do not yet express the three requested human strategies (home maze, split forward defense, mixed defense). Human playtesting should tune wave budget, bearer lead and tower coverage before treating these numbers as final balance. The browser 3D scene has not been visually swept at every Greatwood edge in this environment; simulation, collision and marker/minimap paths are covered by tests.
