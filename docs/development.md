# Development index

Start with the row for your change. Source names without extensions mean
`public/<name>.js`. Test names mean `<name>.test.mjs` at the repository root.
See [AGENTS.md](../AGENTS.md) for workflow and publishing.

| Change | Start here | Related | Focused tests |
|---|---|---|---|
| Content and balance | [JSON guide](../config/README.md), `catalog.mjs` | config, [simulation](balance-simulation.md) | content, game, balance |
| Building slots in the gold panel | [Per-world split and HUD contract](design/building-slots.md), building-slots | state, act1, actions, hud, roster | act1, journey-orders, blueprint, greatwood |
| Towers, queues, sales | actions, sim | state, towerInfo | journey-orders, traversal, game |
| Movement and routes | pathing, navigation | world, voxel-world | navigation, traversal, journey |
| Terrain and exploration | world, explore | land, terrain | worldgen, explore |
| Journey and discoveries | state, expedition | journal | journey, expedition |
| Opening story and Act I epilogue | intro, [lore](lore.md#opening-story) | index.html, client, lobby | intro, server |
| Gameplay sound effects | sound-effects, combat-audio | [sound plan](design/sound-effects.md), [sources](audio-sources.md), net, client | sound-effects, camp-overlay, intro, last-light, server |
| Saves and retries | state, `server.mjs` | defeat | journey-checkpoints, journey, server |
| Last Light | light, light-ui | light-models | last-light |
| Sunken Road, Rook arena | lane, ai, rook, rook-map, rook-ui | config, pathing | lane, ai, rook, journey |
| Timberwatch and Rifleman | camp, rifle, rifle-skills | camp-map, camp-client, camp-ai | camp, rifle, rifle-skills |
| Shots, splash, cover | attack-ray, voxel-world | actions, sim, combat | attack-ray, collision, rifle-skills |
| Heroes, XP, equipment | config, units, inventory | actions, rewards, choices | hero, kits, inventory |
| Combat feel | sim, config | actions, units, lane | combat-feel, controls, attack-ray |
| Live companions and swaps | `companions.mjs`, `balance/bot.mjs` | room, overview, roster | companions, roster, server |
| Runs, sessions and chat | `server.mjs`, net | lobby, profile, chat | server |
| HTTPS and DNS | `cert.mjs`, `internetbs.mjs` | [VM operations](../infra/README.md) | tls |
| HUD and inspection | hud, statView | towerInfo, enemyInfo, draft | towerInfo, enemyInfo |
| Notices, kills, callouts | notices, stats, ping | notice-feed, chat | notices, stats, ping |
| English and German text | i18n, language-ui, [locales](../public/locales/en.js) | messages, [language plan](design/language.md), client, index | i18n, notices, server |
| Input | input, builders, blueprint, blueprint-ui, cursor, selection, bindings, targeting, castmodes, groups, camera-focus, hero-stats, keyboard | client, hud, item-drag, overview, chat, sim | builder-input, hero-input, blueprint, cursor, selection, bindings, castmodes, groups, camera-focus, controls, lol-controls, camera |
| Local minimap | minimap, camera | map-markers, camp-minimap | camera, ping |
| World overview | mapart, camera | art, map-markers | camera, voxel, ping |
| Scene and models | scene, voxels, voxel-models | land, camp-scene, light-models | voxel, collision, rook |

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
| Defeat and retry | `defeat.css` |
| Opening story plates, captions, map and controls | `intro.css` |
| Deployment, respawn and hero cards | `deploy.css` |
| Timberwatch and rifle controls | `camp.css` |
| Ruins and journal | `journal.css` |
| Chat preview and expanded chat | `chat.css` |
| Waiting room, run list and profile | `lobby.css` |
| Tower selection, roads and party controls | `selection.css` |

## Test loop

From the root, run relevant files while editing. On the host prefix each
`node` command below with `mise x node@24.20.0 --`. Inside the VM use them directly.

```sh
node --test attack-ray.test.mjs collision.test.mjs rifle-skills.test.mjs
node --test journey*.test.mjs expedition.test.mjs last-light.test.mjs lane.test.mjs
node --test companions.test.mjs roster.test.mjs server.test.mjs
node --test --test-name-pattern='edited catalog' server.test.mjs
```

Run the full suite before publishing. `node --test --test-reporter=dot` keeps
successful output short. Rerun a failing file without the reporter for details.
For content, validate with `node catalog.mjs` first.

Reuse [common fixtures](../tests/helpers.mjs) for seat-aware commands, inventory,
deployment and legacy hero arenas. [Journey fixtures](../tests/journey.mjs)
include `forestSave` for pre-Ravine saves and `reach(depth, seed)` for isolated
late encounters. The latter skips unlocks and camp victories. Exercise real
progression when testing those mechanics.

## Contracts

- **Tiles** — `W` is a sector width. Use `row * g.width + column` in the
  continuous world. Convert with `localTile` and `globalTile` in `world.js`.
  Revealing land shifts old IDs and positions. Check `remapTiles` in `state.js`
  when adding stored coordinates. Keep earlier sectors accessible.
- **Commands** — `client.js` owns `app` and receives snapshots via `net.js`.
  Clients preview. The server validates the session token and calls
  `act(game, command, undefined, seat)` for simulation commands. Success
  mutates state, failure returns an error string. `sim.step` advances one tick
  and processes queued orders. Preserve the public `game.js` facade.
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
- **Persistence** — `state.js` owns checkpoints, snapshot validation, migration
  and restore. `server.mjs` persists multiple runs with `saveSoon` and `saveNow`.
  Check old saves as well as a fresh run when adding fields or route versions.
- **Catalog** — [Replay behavior](../config/README.md#validation-and-replay)
  spans runs. Validate disk input in `catalog.mjs` and inspect `config.js`
  for runtime indexing, scaling, inventory and progression.
- **Browser assets** — The server discovers non-hidden JS, CSS and HTML at startup, refreshes the
  set when the page or an unknown asset is requested, and versions linked stylesheets and the JS
  entry. New modules need no allowlist. Check the HTML replacements in `server.mjs` when changing
  entry tags. Stale clients reload.

## Browser checks

Desktop browsers only; mobile, touch and narrow-layout checks are out of scope.
Use an isolated loopback server for debugging. Check desktop layouts. For
multiplayer changes open two tabs in one run, build from both, check shared
gold, select the same tower, upgrade and sell, start, exercise H and P handoffs,
disconnect and replay.

## Story narration

The browser mixes separate MP3s on the scene timeline. Only authors changing
dialogue need the optional renderer. Download `kokoro-v1.0.onnx` and
`voices-v1.0.bin` from the [Kokoro ONNX release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0)
to a directory outside the checkout. Edit the caption in `public/intro.js`,
then render the changed lines by filename from the repository root.

```sh
mise x node@24.20.0 uv@0.12.24 ffmpeg@8.1.2 -- uv run tools/story-voice.py ~/kokoro /tmp/story voice-1-1.mp3
```

Listen before copying the MP3 into `public/audio/intro/`. Use the printed
duration (including 50 ms padding) to update the line. Shift later starts,
effects, title and scene end as needed, including ambience end times.
Run the intro tests and replay the scene to check pacing.
