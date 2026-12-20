# The Greatwood · local verification notes

Status · implemented 20 December 2026. The Camp branch is available after the Day 37 gates open as **Forest patrol · The Greatwood**. The West and East gates, their scout/visit flags and the existing route versions are unchanged.

## Landed behavior

- **One board** — 155 × 63 continuous forest with the keep at (146, 31), entries at (5, 10), (5, 31) and (5, 52), and rings at (78, 12), (111, 31) and (87, 50). Plain row-major IDs coexist with the old negative woodland-row encoding. The seeded generator validates the dressed skeleton and falls back to its fixed skeleton deterministically.
- **Approaches and routes** — one reverse raider graph from the keep, three entries, explicit walkable ring approaches, and seeded walkable/unbuildable flanking trails excluded from the raider graph. Placement validation covers every entry, living raider destination, ring access and friendly access, including diagonal corner clearance and shared 20-slot reservations.
- **Shared fog** — persistent 9,765-bit (2,442 hex digit) discovery mask plus derived per-tick sight from living friendly bodies, the keep and completed towers. Unknown ground hides terrain, actors, flags and drops; explored ground outside sight stays dim and keeps discovered ring locations. Hidden enemies cannot be targeted; Rifleman shots still use physical collision. Save/restore regenerates sight before the first draw.
- **Four waves** — north, centre + south, north + south staggered, then all three staggered. Bearers use measured travel leads and are given a real arrival window before tied patrols are withdrawn. Capture follows the existing ±60 arithmetic with Riflemen versus bearers only. Loss resolves before victory, including all-red rings on the final tick.
- **Scale** — 380 shared gold and 20 shared team towers, normal rewards, sales and upgrades. The parent Journey remains parked while the outing is active; voluntary returns park the exact battlefield, successful returns retain the secured field for revisits, and Camp restores unchanged with no loot or gold export.
- **Reinforcement** — seat-local death counts and a shared combat clock use `respawn + 20 × prior deaths + ceil(floor(playTicks / 20) / 5)` ticks. Planning freezes the combat clock while remaining respawn ticks count down. Pause freezes both. Fully friendly, uncontested, discovered rings offer forward respawns; blocked or unsafe selections fall back through the eligible sites to the keep with distinct reserved tiles. Role changes and reconnects preserve outstanding timers.
- **Fog-aware displays** — objectives show global ring ownership without coordinates; minimap, overhead markers, selection, tower fire, hero targeting and Rifleman bots use the current visibility query.

## Automated checks

- `greatwood.test.mjs` covers coordinate round trips and old negative rows, 100-seed generator sweeps, placement/seal validation, fog/discovery/occlusion/save restore, capture/contested/all-red/resolution, wave schedule/cleanup, death timing/forward spawns/reconnect, Camp park/resume/revisit, old saves, seam collision and objectives.
- `node catalog.mjs` and the full `node --test` suite pass.
- `node balance/cli.mjs` (standard) matches the committed baseline with no metric changes; `node balance/cli.mjs --suite quick` also completes.
- Explicit branch check: `node balance/greatwood.mjs --seeds 4` on seeds 1–4 gave 1/4 wins for solo builder + Rifleman, 3/4 for builder + hero + Rifleman, 1/4 for two builders + hero + Rifleman, and 0/4 for two builders without a Rifleman. The script reports first contact, waves cleared, ring losses and towers.

## Initial verification limits

The initial fixed bots lacked separate home, split and mixed strategies. The follow-up below adds them. The browser 3D scene has not been visually swept at every Greatwood edge in this environment; simulation, collision and marker/minimap paths are covered by tests.


## Greatwood AI and balance handoff

Implemented the AI, live runner and trace work from [the balance handoff](greatwood-balance.md). Encounter values under `config/wave.json > greatwood` were held fixed; the committed smoke and seed-1 check retained the current budget, lead and wave patterns pending broader human sessions.

### Live runner and fixtures

- `balance/greatwood.mjs` keeps fixed seats as the diagnostic mode and adds a live mode that mirrors the server order: `initParty`, `syncSeats`, scripted human `act` commands at a bounded cadence, `playCompanions`, then `step` at 20 Hz. Companion decisions keep the five-tick cadence and one rotating Builder every twenty ticks. A simulated host owns `start`, logs readiness and early starts, and records diagnostics for stalled or rejected controllers without counting them as defeats.
- `freshGreatwood` remains the lower-progression Day 37 fixture. `campDeparture()` and `--fixture camp` build a reproducible Camp fixture by playing a legal Journey to the gates, returning through the Camp action, configuring the roster through validated actions and departing through `departGreatwood`. Entry reports include `waveScale`, predicted HP for the first six scheduled spawns, resources, slots and earned kit.
- The runner accepts explicit seed lists/ranges, rosters, strategies, difficulty, tick and planning limits, per-run JSON, report comparison and single-seed replay. Use `node balance/greatwood.mjs --help` for the complete option list.

### Team decisions

- **Roles** — Greatwood companions preserve an existing Rifleman, reserve construction when absent, then ring cover and an interceptor. With one vacancy and missing construction plus cover, construction wins and the human hero/rifleman covers the other job. Swaps and takeovers retain queued human work; role changes preserve locked death timers.
- **Scouting** — scouts use shared explored ground, announced bands, known rings, public ownership and current sight. They descend the western approaches one frontier at a time, divide announced bands during planning, and never score hidden terrain, routes, enemies or ring coordinates. Two states with different hidden threats produced identical commands until reveal.
- **Building** — planners build timing models from discovered segments of each approach, score bends, turns, visible bearer coverage, travel time and upgrades against shared gold, slots, queued costs and reserved cells, and validate all entries, ring reachability and friendly access. Home concentrates on the common approach, split keeps budget for a second forward lane and then invests in two lanes, mixed buys a capped forward bend plus a common fallback, and live companions follow and extend human bends. Unattended-home uses the home layout without mobile interception.
- **Rotation** — Riflemen hold a ring through ties, recover safe red rings and protect the last defensible ring during active threats; heroes intercept visible bearers with skills, split targets, avoid rapid retargeting and return to leaks; bots choose eligible forward respawns through the normal spawn action and fall back to the keep when contested.

### Telemetry and repeatability

Each per-run row stores revision, config hash, policy version, fixture identity, roster, actual roles, seed and mode. It records planning/play clocks, per-wave first sight/exchange/keep approach, role time including down time, actual ring transit times and interruptions, per-bearer spawn/sight/intercept/radius/death/red/withdrawal records, every red/recovery/contest transition and all-red risk time, a reconciled gold ledger with pending commitments, completed spend and firing time by region, origin coverage and leaks, respawn/rejoin records, fallback reasons and compact events. Invalid runs and planning stalls are reported separately from loss and timeout outcomes. Repeating seeds 1–4 twice (including reversed run order) produces identical substantive rows; derived route/vision/observation caches live outside saved state.

### Checks run

```sh
node catalog.mjs
node --test
node --test greatwood-balance.test.mjs
node balance/greatwood.mjs --seed 1 --mode live --policy mixed --roster core-builder --json /tmp/greatwood.json
node balance/greatwood.mjs --seed 1 --mode live --fixture camp --roster core-builder --max-ticks 30000
node balance/greatwood.mjs --suite strategies --seeds 1,2,3,4 --json /tmp/greatwood-strategies.json
```

Focused verification covers companion role gaps/takeover/swap/timer preservation, hidden-threat observational equivalence, distinct legal home/mixed/split layouts, tie holding, red recovery, no-Rifleman interception, safe forward respawn and keep fallback, one host start per wave, ledger reconciliation, stalled/rejected-start diagnostics, and fresh/Camp entry parity. The smoke matrix (`--suite strategies` seeds 1–4, normal, one scripted human Builder + Ranger and hero companions) finished with home 4/4, mixed 4/4, split 3/4 (wave 1 leak on seed 4) and unattended-home 1/4; all teams reached wave one and the attended layouts recovered red rings. These small scripted results are intentionally separate from the Journey baselines.

### Remaining uncertainty

See the [review findings and acceptance tests](greatwood-balance.md#review-findings-and-next-work) before interpreting wave survival, paired outcomes, fixture parity or inferred rewards. The scripted Normal smoke results are a small sample and not human win probabilities. The current encounter values were retained because all three strategies cleared and the unattended control was weaker, while the provisional 60–85% core target and Easy/Normal/Hard held-out comparison still need a full `--seeds 1-32` and `--seeds 101-164` sweep. Review the recorded fallback/recovery traces with human sessions before changing `config/wave.json`.
