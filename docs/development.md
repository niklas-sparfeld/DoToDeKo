# Development index

Start with the row for your change. Source names without extensions mean
`public/<name>.js`. Test names mean `<name>.test.mjs` at the repository root.
See [AGENTS.md](../AGENTS.md) for workflow and publishing.
For navigation/verification tools and the completed agent-cost evaluation, see
[agent-cost](agent-cost/README.md).
For adding a world or Camp road, start with [add-world.md](add-world.md).

| Change | Start here | Related | Focused tests |
|---|---|---|---|
| Tower cost or stats | [towers.json](../config/towers.json), [towers guide](../config/README.md#towers) | config, content, `balance/` | content, game, balance |
| World name, objective or hint | [worlds.json](../config/worlds.json), [progression.json](../config/progression.json), [progression guide](../config/README.md#progression) | German copy in [locales/de/content.js](../public/locales/de/content.js), campaign, expedition | content, discovery, i18n, journey |
| [Forest rebalancing](design/forest-rebalance.md) | forest-layout, forest-tuning, watch-trades, watch-grants, watch-waves, invisible | world, continuation, save-validation, combat, light-ui, `balance/bot.mjs` | forest-rebalance, forest-lifecycle, watch-waves, journey-playthrough |
| Forest waves and timing | [wave.json](../config/wave.json), [waves guide](../config/README.md#waves), greatwood, three-watches, forked-path | config, sim, `catalog.mjs` | content, game, balance, greatwood, greatwood-balance, three-watches, three-watches-balance, forked-path, forked-path-balance |
| Content and balance | [JSON guide](../config/README.md), `catalog.mjs` | config, [simulation](balance-simulation.md) | content, game, balance |
| Personal and team gold | gold, rewards, lane | command-construction, command-blueprint, rifle-skills, hud, balance/bot.mjs | gold, hero, lane, blueprint, rifle-buy, roster |
| Building slots in the gold panel | [Per-world split and HUD contract](design/building-slots.md), building-slots | state, act1, actions, hud, hud-builds, roster | act1, journey-orders, blueprint, greatwood |
| Placement rules and shared construction | construction, command-construction, command-blueprint, blueprint-ui, builders, planners, building-slots | state, sim, expedition, input-builder, input-orders | construction, builder-input, blueprint, blueprint-ui, foreman, engineer, journey-orders, roster |
| HUD and inspection | hud, hud-builds, hud-inventory, hud-status, hud-construction, statView | [building-slots](design/building-slots.md), towerInfo, enemyInfo, draft, [German copy](../public/locales/de.js) | towerInfo, enemyInfo, roster, i18n |
| Towers, queues, sales | actions, command-construction, construction, sim | state, towerInfo | blueprint, journey-orders, traversal, construction, game |
| Movement and routes | pathing, navigation | world, voxel-world, movement | navigation, traversal, terrain-movement, journey |
| Structural destruction | structure-material, structure-blueprint, structure-damage, structure-mesh | voxel-grid, voxel-world, voxel-models, cover-models, land-models | destruction |
| Terrain and exploration | world, explore, [terrain.json](../config/terrain.json), [exploration.json](../config/exploration.json) | land, terrain | content, worldgen, explore |
| Endless starts, repeats and retries | state, config | expedition, act1, scene | endless, voxel, roster |
| Sprengplatz range and weapons | state, modes, range, range-impact, range-ground, range-terrain, range-structure, world-policy, range-models, range-foundation-mesh, range-mesh-worker, range-blast | rifle, rifle-skills, camp, voxel-world, camp-scene, scene, terrain | destruction-range, destruction-excavation, endless, rifle, rifle-skills, camp, server-runs, server-persistence |
| Campaign unlocks and legacy discoveries | state, expedition | command-hero, [progression](../config/README.md#progression) | journey, journey-playthrough, expedition |
| [Deep Wood route](design/deep-wood.md) and campaign roads | campaign, deep-wood, forest-state, state, command-world | hud-status, client, server | journey-playthrough, forest-lifecycle, mapart, server-runs, server-persistence |
| Greatwood forest | greatwood-map, greatwood-lifecycle, greatwood, greatwood-vision | state, world, explore, sim | greatwood, greatwood-map, greatwood-lifecycle, greatwood-balance, game, journey-checkpoints, forest-lifecycle |
| Forest road and clearing validation | forest-validation, three-watches-map, forked-path-map, ironwood-map, gathering-storm-map | forest-layout, world | three-watches, forked-path, ironwood, gathering-storm, forest-rebalance |
| Three Watches forest | three-watches-map, three-watches-lifecycle, three-watches, watch-trades | state, world, blueprint, explore | three-watches, three-watches-map, three-watches-lifecycle, three-watches-balance, game, journey-checkpoints, forest-lifecycle |
| Forked Path forest | forked-path-map, forked-path-lifecycle, forked-path, tower-targeting | watch-trades, command-construction, combat, sim, explore, state, save-validation | forked-path, forked-path-map, forked-path-lifecycle, forked-path-balance, three-watches, construction, game, towerInfo, enemyInfo, voxel, i18n, forest-lifecycle |
| Ironwood forest | ironwood-map, ironwood-lifecycle, ironwood, command-ironwood, recipe-ui | forked-path, watch-trades, command-construction, combat, sim, explore, state, save-validation | ironwood, ironwood-map, ironwood-lifecycle, ironwood-balance, forked-path, construction, game, towerInfo, enemyInfo, voxel, i18n, forest-lifecycle |
| Gathering Storm forest | gathering-storm-map, gathering-storm-lifecycle, gathering-storm, command-gathering-storm, army-ui | ironwood, forked-path, watch-trades, command-construction, command-ironwood, combat, sim, explore, state, save-validation, server | gathering-storm, gathering-storm-map, gathering-storm-lifecycle, gathering-storm-balance, ironwood, server-runs, construction, towerInfo, enemyInfo, voxel, i18n, forest-lifecycle |
| Gameplay sound effects | sound-effects, combat-audio | [sound plan](design/sound-effects.md), [sources](audio-sources.md), net, client | sound-effects, camp-overlay, last-light, server, server-runs |
| Saves and retries | checkpoints, save-validation, save-normalize, state, `server.mjs` | continuation, fresh, greatwood-lifecycle, three-watches-lifecycle, forked-path-lifecycle, forest-state, party-map | journey-checkpoints, journey, server-persistence, server-runs, forked-path-lifecycle |
| Last Light | light, light-ui | light-models | last-light |
| Maul War duel and captain | [maul-war](design/maul-war.md), maul, maul-ui, world, sim, actions, state, server | pathing, gold, attack-ray, combat, construction, balance/maul.mjs | maul, i18n, roster, server-runs |
| Sunken Road, Rook arena | lane, ai, rook, rook-map, rook-ui | config, pathing | lane, ai, rook, journey |
| Timberwatch and Rifleman | camp, rifle, rifle-skills | camp-map, camp-client, camp-ai | camp, camp-overlay, rifle, rifle-skills |
| Shots, splash, cover, friendly fire | combat, attack-ray, voxel-world | actions, sim | attack-ray, hero, collision, rifle-skills |
| Heroes, XP, equipment | [loadouts.json](../config/loadouts.json), config, units, inventory | actions, rewards, choices | content, hero, hero-movement, kits, inventory |
| Hero shortcuts and casts | input, input-hero, input-orders, castmodes, bindings, hero-stats | actions, command-hero, units, config, hud | hero, hero-movement, hero-input, castmodes, bindings, controls, lol-controls |
| Foreman orders | actions, command-construction, construction, builders, selection, groups, targeting, relocate | state, sim, input-builder, input-orders | foreman, builder-input, groups, selection, towerInfo, journey-orders, journey-checkpoints |
| Engineer tools | blueprint, blueprint-ui, planners, builders, construction | actions, command-blueprint, input, selection, hud, state | engineer, blueprint, blueprint-ui, builder-input, construction, selection, journey-orders, server-runs |
| Pointer lock and cursor | cursor, input, input-pointer | client, client-settings, camp-client, overview, draft, chat, bindings | cursor, bindings, settings, camp-overlay |
| Combat feel | sim, config | actions, units, lane | combat-feel, controls, attack-ray |
| Live companions and swaps | `companions.mjs`, `balance/bot.mjs` | party-map, overview, roster | companions, roster, server-runs |
| Client startup, settings and restart | client, client-settings, client-runs, client-camera | profile, lobby, net, input | client-startup, settings, bindings, camera |
| [Client rendering performance](#client-rendering-performance) | `tools/client.mjs`, `tools/client/` | client, scene, motion, range-blast, range-structure, range-models, `tools/remote/` | client-perf, remote |
| [Remote play performance](#remote-play-performance) | `tools/remote.mjs`, `tools/remote/` | `server.mjs`, net, motion | remote, server-streams |
| Runs, sessions and chat | `server.mjs`, net | lobby, profile, chat, client-runs, client-camera | server, server-runs, server-persistence, server-streams, server-catalog |
| Party seats and leadership | [party design](design/party-map/01-party.md), party, party-map, styles/party-map.css | server, companions, roster, chat, client, net | server-runs, server-streams, server-persistence, net, roster |
| Encounter lifecycle | [encounter design](design/party-map/02-encounters.md), campaign, party-map, styles/party-map.css | state, fresh, checkpoints, save-validation, save-normalize, command-world, `server.mjs`, `campaign.mjs` | server-runs, server-streams, server-persistence, journey-checkpoints, net |
| Opening boards and Maul | [slice design](design/party-map/03-slice.md), campaign, fresh, party-map, party, maul | campaign.mjs, state, sim, command-world, `server.mjs`, locales/de | campaign-slice, server-runs, server-persistence, server-streams, journey, journey-orders, journey-playthrough, maul, roster |
| Briefings and results | [results design](design/party-map/04-results.md), battle-stats, campaign, party-map, save-validation | campaign.mjs, combat, rewards, sim, maul, checkpoints, `server.mjs`, locales/de | campaign-results, campaign-slice, server-runs, server-persistence, server-streams, journey-checkpoints, maul, i18n, client-startup |
| Landscape and campaign roads | [map design](design/party-map/05-map.md), campaign, campaign-landscape, campaign-miniatures, scene, party-map, party, styles/party-map.css | campaign.mjs, server.mjs, locales/de | campaign-map, campaign-slice, campaign-results, server-runs, server-persistence, server-streams, journey-playthrough, i18n, client-startup |
| Connected Journey fixtures | connected-journey, fresh, continuation, state | `tests/forest.mjs`, forest lifecycles, legacy journey tests | journey-checkpoints, campaign-launch, campaign-worlds, server-persistence |
| Isolated campaign boards | [worlds design](design/party-map/06-worlds.md), campaign, campaign.mjs, fresh, party-map, campaign-landscape, campaign-miniatures, client, hud-status | forest lifecycles, state, sim, command-world, save-validation, server.mjs, locales/de, styles/party-map.css | campaign-worlds, campaign-map, campaign-slice, campaign-results, server-runs, server-persistence, server-streams, journey-playthrough, forest-lifecycle, greatwood-lifecycle, three-watches-lifecycle, forked-path-lifecycle, ironwood-lifecycle, gathering-storm-lifecycle, endless, maul, i18n, client-startup, roster, voxel |
| Campaign launch and save conversion | [launch design](design/party-map/07-launch.md), campaign-migrate, campaign, campaign.mjs, save-validation, save-normalize, forest-state, `server.mjs`, `tests/server.mjs` | party, checkpoints, state, fresh, command-world, lobby, `balance/`, `tools/` | campaign-launch, campaign-map, campaign-slice, campaign-results, campaign-worlds, server-persistence, server-runs, server-streams, journey-checkpoints, forest-lifecycle, maul, endless, roster, i18n, client-startup, journey-playthrough |
| Navigation and focused checks | `tools/context.mjs`, `tools/check.mjs`, `tools/lib.mjs` | `docs/development.md` | agent-tools |
| HTTPS and DNS | `cert.mjs`, `internetbs.mjs` | [VM operations](../infra/README.md) | tls |
| Notices, kills, callouts | notices, stats, ping | notice-feed, chat | notices, stats, ping |
| German text | i18n, [locales](../public/locales/de.js) | [common](../public/locales/de/common.js), [commands](../public/locales/de/commands.js), [notices](../public/locales/de/notices.js), messages, client, index | i18n, notices, server-runs, server-streams |
| Input | input, input-orders, input-hero, input-builder, input-pointer, builders, blueprint, blueprint-ui, cursor, selection, bindings, targeting, castmodes, groups, camera-focus, hero-stats, keyboard | client, hud, item-drag, overview, chat, sim | builder-input, hero-input, blueprint, cursor, selection, bindings, castmodes, groups, camera-focus, controls, lol-controls, camera |
| Local minimap | minimap, camera | map-markers, camp-minimap | camera, ping |
| World overview | mapart, camera | art, map-markers | camera, voxel, ping |
| Scene and models | scene, voxels, voxel-models | land, camp-scene, light-models | voxel, collision, rook |
| Feldstellung trench TD and shovel | [shovel design](design/rifleman-shovel.md), world-policy, soil-ground, range-ground, range-terrain, trench-ground, trenchworks-map, shovel, range-impact | range, rifle, rifle-skills, construction, command-construction, movement, pathing, voxel-world | shovel, destruction-excavation, destruction-range, terrain-movement, rifle, rifle-buy, rifle-skills, construction, roster, server-persistence |
| [Clay rendering](design/clay/README.md) | graphics-settings, clay-material, clay-geometry, clay-soil, range-tone, scene | client-settings, voxels, voxel-models, land, terrain-lod, camp-scene, structure-mesh | settings, client-startup, i18n, voxel, terrain-lod, destruction-range, destruction-excavation, client-perf |

## Styles

Follow the link order in [index.html](../public/index.html). Start with the
component under [public/styles](../public/styles/) and check `responsive.css`
last for desktop layout overrides. Component files also contain local media
queries. Mobile and touch layouts are out of scope; do not add touch, safe-area
or narrow-viewport checks.

| UI | Stylesheet |
|---|---|
| Defaults, header, resources, player dashboard, shared buttons | `public/style.css` |
| Corner panels, inventory, vitals, buffs | `hud.css` |
| Enemy inspection and stat chips | `stats.css` |
| Tool grid, skills, minimap, tooltips | `commands.css` |
| Notices, choices, guide, map overlays, menu | `overlays.css` |
| Campaign results and retry | `party-map.css` |
| Deployment, respawn and hero cards | `deploy.css` |
| Discovery marker, unlock prompt and Unlock heroes button | `discovery.css` |
| Timberwatch and rifle controls | `camp.css` |
| Chat preview and expanded chat | `chat.css` |
| Run list and profile | `lobby.css` |
| Tower selection, roads and party controls | `selection.css` |

## Test loop

Start with the player action and its observable outcome. Extend a server run,
client interaction or seeded simulation that already reaches it. Keep a focused
test when it exercises a distinct failure mode, such as a corrupt save, a
geometry boundary or an interrupted command. Use the shared forest lifecycle
cases for behavior common to the Deep Wood.

When requirements change, replace or delete superseded assertions. Check
whether a legacy case still has a supported caller or save format. Avoid
copying catalog tables or matching implementation text, CSS and private
function names. Check visual layout in the desktop browser.

From the root, run relevant files while editing. On the host prefix each
`node` command below with `mise x node@24.20.0 --`. Inside the VM use them directly.

```sh
node --test attack-ray.test.mjs collision.test.mjs rifle-skills.test.mjs
node --test journey.test.mjs journey-orders.test.mjs journey-checkpoints.test.mjs expedition.test.mjs last-light.test.mjs lane.test.mjs
node --test companions.test.mjs roster.test.mjs server*.test.mjs
node --test --test-name-pattern='edited catalog' server-catalog.test.mjs
```

For changes to Journey progression, run `node --test journey-playthrough.test.mjs`.
It plays all 15 worlds in one headless run on Easy with seed 1. It checks westward
reveals, the north road from Timberwatch, both walking triggers and the later
next-forest transitions. A second run uses the isolated map commands and
plays each deployed board at simulation speed between server restarts. It
requires no optional victories. The player uses normal commands and simulation ticks. Keep
the expected route independent of the live unlock list when adding a world.
If a balance change breaks the winning strategy, check the failing objective
before adjusting the player commands.

Use focused tests while editing and `node tools/check.mjs` before publishing.
The regular and inferred selections exclude the campaign playthrough. Name
its test file explicitly for progression work. Raw `node --test` includes it.
Browser and network timing runs are separate opt-in commands. Choose a single
affected scenario first. Use a full matrix for broad performance changes or
to validate the runner itself. The check wrapper prints
totals and elapsed time for success; a failure keeps bounded details and writes
the full log locally with a path to rerun or inspect. It preserves Node's exit
status, signals and stderr, and refuses an empty focused selection. Raw
`node --test` remains available; `--test-reporter=dot` is also compact for a
direct successful run. For content, validate with `node catalog.mjs` first;
`node tools/check.mjs catalog` and `node tools/check.mjs balance ...` summarize
long catalog and balance output while keeping regression status and diagnostics.
Intentional balance changes refresh affected baselines as described in
[balance simulation](balance-simulation.md#regular-balancing-workflow).

### Client rendering performance

Run on a quiet desktop host with Chrome. The optional runner uses external
Playwright via `NODE_PATH` and creates a temporary loopback save per scenario.
No browser dependency is needed for regular checks. For example, with
Playwright already installed outside the checkout, set
`NODE_PATH` to its parent `node_modules` directory. Alternatively use
`mise x node@24.20.0 -- npm exec --package=playwright -- sh -c 'NODE_PATH="$(dirname "$(dirname "$(command -v playwright)")")" node tools/client.mjs'`
to run the default from the npm cache.

```sh
node tools/client.mjs --scenario rockets --seconds 60 --headed --trace /tmp/range --json
node tools/client.mjs --scenario camera --limit 150
node tools/client.mjs --scenario all
```

Use `--clay off` and `--clay on` for sequential style comparisons. The runner
seeds the browser preference before navigation and checks the rendered style.
Add `--switches` to report frame latency and cache size across eight live
switches after each timed scenario. JSON includes draw calls, triangles,
uploaded geometry and texture counts, retained detail bytes and JS heap.

The default rockets case alternates wall and downward shots on Sprengplatz.
Grenades use the same arena. Pick `camp` for first-person bot combat, `forest`
for builder waves, `hero` for a Journey hero, `watches` for dense three-road
combat or `camera` for repeated zooms there. Use `--browser firefox` or
`--browser chromium` with the corresponding Playwright browser installed.
Keep headed windows visible and compare on the same machine and browser.

For intermittent destruction stalls, run this pair sequentially on the same host.

```sh
node tools/client.mjs --scenario trees --seconds 60 --headed --json
node tools/client.mjs --scenario trees --seconds 60 --headed --json --no-cloud
```

Each volley hits the same tree crown three times, then resets the local range
to replenish foliage. The control skips the blast cloud draw only. Rockets,
debris, structural damage and mesh work remain active. The run requires partial
tree damage and replacement meshes. Compare `tree.hits` across matching shots.
`removed` includes detached voxels. `meshMs` runs from the incoming snapshot
through mesh installation, including asynchronous work. `maxGap` measures
the longest frame interval overlapping the first 750 ms after that snapshot.
A slow mesh update can leave the old surface visible while frames continue.
Full-run gaps also include range resets.

The runner instruments the served client in the test browser only. It warms
up before firing and measures wall time between render callbacks, synchronous
render and snapshot work, and observed impacts. Even one frame gap at or
above `--limit` (default 250 ms) fails, as does a 95th percentile above
`--p95` (default 50 ms). Missing workloads and page errors also
fail. JSON includes the worst gaps, nearby impacts, long tasks and heap samples
where available. Callback gaps include scheduling delays and cannot measure
GPU presentation directly. Heap drops alone do not establish a GC pause.

For Chromium browsers `--trace /tmp/range` writes `/tmp/range-<scenario>.json`
for the DevTools Performance panel. Compare the measurement and impact marks
with main-thread GC, snapshot work and GPU activity. Tracing adds overhead
and can produce large files. Repeat without tracing to confirm timings.

### Remote play performance

Run on a quiet machine. The default compares two players on clean and impaired
links in Forest and Camp. Scale seats to stress fan-out or rooms to increase simulation
and save load. Use the same seed and machine for comparisons.

```sh
node tools/remote.mjs --world world12
node tools/remote.mjs
node tools/remote.mjs --world camp --profile remote --rooms 2 --players 4 --seconds 8 --seed 42 --json
```

Use `--world world12` with at least two players to exercise the isolated
Three Watches board. The runner prebuilds defenses across the glades and
advances to the final three-road wave. Each room and network profile starts
from the same current campaign save.

Each case starts a loopback server with a temporary save. Forest is the current
campaign Endless Mosswood Pass board, starting mid-wave with legal towers up to
the current campaign building-slot limit and player pings. Camp is the current
Timberwatch board with bots alongside moving, firing Riflemen. Each seat runs the production connection, patch merge and motion
interpolator in its own Node worker. The remote profile applies seeded one-way
delay and jitter to SSE and both legs of actions. Simulated loss delays delivery
until retry, preserving SSE patch order. This models application-visible stalls.
It does not throttle socket reads, exercise TCP backpressure, render WebGL or
measure browser frame rate. Input schedules and fixtures repeat, while event
counts, processing order across seats and wall times can vary.

Read the table in milliseconds. JSON emits one record per case with distributions.
Compare server event-loop utilization and timer delay with the independent
loopback HTTP probe. Spikes across seats in raw SSE gaps alongside server delay
suggest a server stall. Compare raw gaps with delivered tick gaps (ignoring
same-tick actions), motion gaps between changes in sampled tick, snapshot
processing time and action round trips. A long motion gap means the simulated
view stopped advancing. Join size covers the first full snapshot. KiB/s counts
snapshot events before impairment. The isolated server times JSON encoding
of tick-bearing updates and saved runs separately, excluding diff and disk IO.

The runner exits nonzero on errors, slow tick progress or excessive tick, motion
or action delays. Treat the budgets in `tools/remote.mjs` as initial smoke checks.
Repeat outliers before comparing revisions. Regular tests check fixtures and
network scheduling without gating regular checks on machine speed.

### Finding code and focused checks

Use the read-only context tool before opening whole files. It scans project
sources, tests, configuration and docs; vendor files, audio, secrets, generated
baselines/reports and runtime data are skipped. Its JavaScript scanner is a
small lexical heuristic, not a full parser: unfamiliar syntax or unusual
multiline expressions may be reported as an uncertain boundary with numbered
context. Truncation is always explicit and gives a way to narrow or expand.

```sh
node tools/context.mjs outline public/state.js
node tools/context.mjs symbol enterGreatwood
node tools/context.mjs symbol beginCast
node tools/context.mjs refs beginCast --file public/input.js
node tools/context.mjs refs first-banner --file config/wave.json
node tools/context.mjs world greatwood
node tools/context.mjs feature "hero cast"
node tools/context.mjs tests public/greatwood.js
```

`outline` shows nested functions and top-level declarations with line ranges;
`symbol` reports duplicates and supports `--lines N`/`--full`. `refs` defaults
to 100 lines and supports `--limit N`, `--full`, `--file <path>` and `-i`.
`world`, `feature` and `tests` reuse the development index rows below plus live
source/import references; inferred relationships are labelled. Focused runs
print their selected test files and explain unknown or unmapped paths:

```sh
node tools/check.mjs public/greatwood.js
node tools/check.mjs --feature "pointer lock"
node tools/check.mjs --world three-watches
node tools/check.mjs --changed
node tools/check.mjs catalog
node tools/check.mjs balance --suite quick --no-history
```

Use `--full` for a complete successful child log or `--log <path>` to keep one.
Use the index rows below as the single source of feature and test mappings; keep
their test tokens and source names current.

Reuse [common fixtures](../tests/helpers.mjs) for seat-aware commands, inventory,
deployment and legacy hero arenas. [Campaign fixtures](../tests/campaign.mjs)
seed the route and finish saved slice, forest, Maul or practice boards for
restart tests; use real commands for unlock and result assertions where the
test covers the transition itself. [Journey fixtures](../tests/journey.mjs)
include `forestSave` for pre-Ravine saves and `reach(depth, seed)` for isolated
late campaign destination boards. Conversion fixtures in `campaign-launch.test.mjs` build
synthetic format 4 envelopes for active and defeated Journeys, ticket battles,
post-Rook gates, parked forests, Maul, Endless and both playgrounds; use
`campaign.mjs` route seeding and `predecessorState` from `tests/server.mjs` for
new migration cases. `reach` skips unlocks and Camp victories; exercise real
progression or the [forest fixtures](../tests/forest.mjs) when testing those
gates. The forest module separates direct `freshEncounter` setups from
`legalCamp` / `campDeparture` and records Greatwood victories through the real
siege completion before opening the Three Watches trail. Three Watches tests
also reuse [their fixture helpers](../tests/three-watches.mjs), and hero tests
reuse [hero fixtures](../tests/hero.mjs). The Ironwood adds recipe previews,
  weapon formation and shared square proposals in `ironwood.js` and
  `command-ironwood.js`. The Gathering Storm reuses those toolsets with a
  server-only seeded reinforcement schedule, round readiness, a reserved
  deployment strip and formation inspection in `gathering-storm.js`,
  `command-gathering-storm.js` and `army-ui.js`.

## Contracts

- **Owners** — This index maps tasks to sources, tests and contracts.
  [config/README.md](../config/README.md) owns content fields,
  [balance-simulation.md](balance-simulation.md) owns the balance workflow,
  [infra/README.md](../infra/README.md) owns VM operations and
  [building-slots.md](design/building-slots.md) owns the per-player slot and gold
  panel contract. Keep pointers here when ownership moves.
- **Tiles** — `W` is a sector width. Use `row * g.width + column` in the
  continuous world. Convert with `localTile` and `globalTile` in `world.js`.
  Forest graphs use `isForestBoard`/`isForestMap` and `boardRow`; keep branch
  predicates versioned in `greatwood-map.js`/`three-watches-map.js`/`forked-path-map.js`. Revealing
  land shifts old IDs and positions. Check `remapTiles` in `continuation.js`
  when adding stored coordinates. Keep earlier sectors accessible.
- **Commands** — `client.js` owns `app` and receives snapshots via `net.js`.
  Clients preview. The server validates the session token and calls
  `act(game, command, undefined, seat)` for simulation commands; world-selected
  fields such as the unrevealed Gathering Storm schedule stay server-side. Success
  mutates state, failure returns an error string. `sim.step` advances one tick
  and processes queued orders. Preserve the public `game.js` facade.
  `actions.js` keeps the public dispatcher and re-exports; it calls
  `command-world`, `command-blueprint`, `command-construction`,
  `command-ironwood`, `command-gathering-storm` and `command-hero`, which read their own payload fields
  and return `UNHANDLED` when a kind belongs to a later family.
- **Construction** — `construction.js` owns shared placement cell checks
  (bounds, terrain, forest visibility and land restrictions), tower availability
  and slot accounting for Foreman previews, Engineer batches, relocation and
  execution. Keep command differences such as waiting ghosts, batch routes and
  relocation sources in `actions.js`.
- **Blueprint role** — `blueprint-ui.js` owns Blueprint previews, clipboard and
  layout history, planner controls, walking directives, pointer gestures and
  quickbar/tool rendering. `input.js` keeps event registration and dispatch
  precedence; `client.js` keeps preview caching and `hud.js` delegates panel
  updates.
- **Routes and cover** — `routeFor` computes paths, `walkRoute` handles
  walkers and `navigation.js` checks clearance. Combat sight uses
  `attack-ray.js` and `voxel-world.js`. Share geometry at 32 voxels per tile
  without importing Three.js into simulation.
- **Runs** — `/runs` manages metadata, `/events?run=ID` streams seat, catalog
  and snapshots, `/action` accepts commands. Each connection receives a full
  snapshot first, then `__patch` deltas merged recursively by `net.js` (with
  `__array`, `__string` and `__replace` markers for compact nested changes); a
  reconnecting session gets a fresh full snapshot, while a backpressured session
  skips ticks and catches up with a coalesced patch once it drains. Continuous
  controls (`campInput`, `blueprintMove`) and movement orders carry a monotonic
  `seq` per channel so late packets cannot overwrite newer input. Bot seats are
  separate from connected sessions. Only occupied runs tick. `/messages` is
  global chat.
- **Persistence** — `checkpoints.js` owns the shared checkpoint map,
  installation, `saveCheckpoint` and `snapshotState`; `save-validation.js` owns
  `storedGame` and the branch validators; `save-normalize.js` owns restoration
  normalization and legacy conversions; `state.js` keeps run orchestration,
  checkpoint replay and the public facade. `modes.js` owns mode, world and
  progression-row lookup; `fresh.js` owns base run construction and onward
  progression;
  `continuation.js` owns northward expansion and coordinate remapping.
  `greatwood-lifecycle.js`, `three-watches-lifecycle.js`,
  `forked-path-lifecycle.js`, `ironwood-lifecycle.js` and
  `gathering-storm-lifecycle.js` own each forest's restore, entry, transition and fresh setup, sharing only parent snapshot
  handling in `forest-state.js`; keep their encounter state shapes separate.
  `expedition.js` owns character and tower availability, `watch-trades.js` owns
  trade restrictions, `building-slots.js` owns slot scope/totals and
  `explore.js` owns shared forest visibility: explored ground stays revealed
  permanently. New worlds follow
  [add-world.md](add-world.md).
  `server.mjs` persists multiple runs with `saveSoon` and `saveNow`. Format 5
  is the unified campaign envelope; campaign runs keep `party`, current
  `attempt`, top-level `game`/`checkpoint` and parked attempts in
  `party.campaign.attempts`. New runs start on the map. The lobby gets
  run summaries and difficulties from `GET /runs`. Create with `POST /runs`
  using campaign mode or omit the mode. Choose worlds through map commands.
  The event stream supplies the catalog. Active boards require a matching
  attempt, including the destination for any checkpoint. Format 4 converts
  on load through `campaign-migrate.mjs`: every legacy run becomes a campaign
  run, route evidence infers earlier completions without inventing timestamps
  or optional wins, current boards become attempts, and nested parked forests
  flatten with their checkpoints and without parent snapshots. Every run and
  nested checkpoint is validated before `server.mjs` preserves the untouched
  original as `.v4.bak` and atomically replaces the file. Format 3 and older, corrupt, future
  or partially invalid files stop startup with a diagnostic and are never
  overwritten or replaced by a fresh run. Bump `CAMPAIGN_STATE_VERSION` only for
  a breaking envelope change; then replace the single predecessor converter
  and its fixture family. Converted live boards retain their original
  coordinates through a scoped `compatibility: "legacy"` reader and finish on
  that board before returning to the map. An exact saved attempt can resume
  or retry before its road opens. Fresh launches and restarts still require
  the normal prerequisites. Use `tests/server.mjs`'s `startServer` for the
  same campaign server in every test. Use `seedMap` before startup for
  unlocked roads and `beginRun` for real launch and readiness commands.
  Test party transitions through
  launch, readiness and suspension on real destinations. Keep catalog reloads, route
  identifiers and network versions independent. Check supported old payload
  shapes as well as a fresh run when adding fields or route versions.
- **Catalog** — [Validation and reload](../config/README.md#validation-and-reload)
  spans runs. Validate disk input in `catalog.mjs` and inspect `config.js`
  for runtime indexing, scaling, inventory and progression.
- **Campaign briefing** — `campaign.js` defines destination briefings and
  `party-map.js` renders them. Local tower upgrades and roles are available on
  entry. `campaign.mjs` advances the old discovery counter on restored boards
  and checkpoints. Players in Three Watches choose their own trade during the
  briefing. The server requires a choice before readiness and saves picks to
  the battle checkpoint when the party starts.
- **Browser assets** — The server discovers non-hidden JS, CSS and HTML at startup, refreshes the
  set when the page or an unknown asset is requested, and versions linked stylesheets and the JS
  entry. New modules need no allowlist. Check the HTML replacements in `server.mjs` when changing
  entry tags. Stale clients reload.

## Browser checks

Desktop browsers only; mobile, touch and narrow-layout checks are out of scope.
Use an isolated loopback server for debugging. Check desktop layouts. For
multiplayer changes open two tabs in one run, build from both, check shared
gold, select the same tower, upgrade and sell, start, exercise H and P handoffs,
disconnect and reconnect.
