# Bramblewatch

A cooperative maze defense prototype for DoToDeKo. Defend a ravine, build a maze, siege the Sunken Road and capture a forest camp. Requires WebGL 2. Three.js 0.174.0 is bundled locally under the [MIT license](public/vendor/LICENSE). No installation, build, CDN or paid services.

## Play

With Node 24, run `node server.mjs` and open http://127.0.0.1:8080. Plain local play binds loopback only and needs no password, accounts or configuration. Open another tab to join from a second seat. Each connected tab counts as a player.

For two devices, put a shared password in `BRAMBLEWATCH_PASSWORD` (environment or `.env`), stop the local server with Ctrl+C and run `node server.mjs --lan`. Open http://HOST-IP:8080 on the second device using the host's local network IP and enter the password. `--lan` and `--https` require the password; use `node server.mjs --auth` to test the login screen on loopback. This binds all interfaces for `--lan`. Only use on a trusted network. Anyone with the password is authenticated and may do everything in every run; there are no separate accounts, private rooms or run admins. On first visit, choose a nickname (stored locally in that browser), then create a run, join a running run or continue a saved one. New runs also choose a difficulty: Easy (80% enemy HP), Normal (the calibrated three-player baseline, scaled by the active human/AI party size and builder/hero composition) or Hard (125% enemy HP). Enemy scaling locks when each world's first wave starts and updates for the next world when players join, leave or swap with companions.

- Deploy as a builder or one of the named heroes. Each hero can be claimed once per area. Watchers can join later with **H**.
- Right-click to walk or attack. A right-click on blocked ground or beyond the map sends you to the nearest reachable point. Hold **Space** to follow. Left-clicking empty ground with no tool selected leaves movement orders unchanged.
- Each wave and siege starts automatically when the planning countdown ends, or press **Start next wave now** at the top to begin early. Countdowns keep running while deployment windows and journal pages are open. Your character is locked in until you redeploy. The top bar shows the next wave's makeup, such as `Swarm · 30 Runner` or `Heavy · 6 Guard`. Later waves stay hidden, but each world's seeded wave order is fixed, so retrying a lost area shows the same warnings and lets you rebuild its counter. Columns bring one enemy type in standard numbers, swarms bring many fragile units for Ember and Frost splash, heavies bring a few tough units for Spire and focused fire, and armored or resistant enemies reward mixing physical and magic towers.
- **H** opens the deployment screen to change your role. During planning the switch takes effect immediately. During combat it gives up your current life: as with ordinary death, your character stays reserved during a five-second countdown. Choose another available character on the deployment screen to release yours or wait to respawn automatically.
- The game has no implicit pause: countdowns and battles keep running even when nobody is deployed. If you disconnect, your character stays reserved: after 5 seconds idle it retreats to the nearest spawn point, and 10 seconds later it is released for another player to choose. Refreshing a tab keeps its seat and character; extra connections get a fresh seat.
- **Pause** in the Menu freezes the whole run, including countdowns and combat, for every player while the battlefield is greyed out. While paused, building, upgrading, selling, deployment, item and skill controls keep working and movement or skill orders wait until someone resumes; simulation only continues after resuming.

Run `node --test` for deterministic rules and balance checks.

### Internet play over HTTPS

For friends on other networks, serve the game over HTTPS on a domain whose A record points at this network's public IPv4. HTTPS gives browsers a secure context, which the Timberwatch Keyboard Lock mode needs. No proxy or extra service is required; `cert.mjs` talks to internet.bs and Let's Encrypt directly.

Put the domain and internet.bs API credentials in the git-ignored `.env` at the repo root, or pass the host and zone on the command line:

```
BRAMBLEWATCH_PASSWORD=...
INTERNET_BS_API_KEY=...
INTERNET_BS_API_PASSWORD=...
BRAMBLEWATCH_HOST=bramblewatch.example.com
BRAMBLEWATCH_ZONE=example.com
# optional: BRAMBLEWATCH_ACME_EMAIL=you@example.com
```

internet.bs API access needs the dedicated API password (Account → Account Security → Change API password) and the machine's current public IPv4 in the API allowed IP list (My Account → My Profile → Reseller Settings). `BRAMBLEWATCH_ZONE` is the internet.bs domain that contains the hostname.

Run `node server.mjs --https` (or `node server.mjs --https bramblewatch.example.com --zone example.com`). Like `--lan`, HTTPS exposure requires `BRAMBLEWATCH_PASSWORD`. On startup, the server:

- detects this network's public IPv4 (override with `BRAMBLEWATCH_PUBLIC_IP`) and creates or updates the host's A record through internet.bs, then rechecks it every 15 minutes;
- requests a Let's Encrypt certificate for the hostname with a DNS-01 challenge (`_acme-challenge.<host>` TXT record), stores the account key and certificate under the git-ignored `.certs/` directory, and renews it when fewer than 30 days remain (checked every 6 hours). No inbound port is needed for issuance or renewal;
- listens on all interfaces at HTTPS port 8443 by default (`PORT=443` or another value to change it) and prints the URL to open. Forward that port from your router; for example, forward TCP 443 to this machine's 8443 to use `https://bramblewatch.example.com` without a port.

Add `--staging` to use Let's Encrypt's staging directory for a dry run (staging certificates are not trusted by browsers). `BRAMBLEWATCH_ACME_DIRECTORY`, `BRAMBLEWATCH_CERTS`, `BRAMBLEWATCH_DNS_TTL`, `BRAMBLEWATCH_IP_SYNC_MS` and `BRAMBLEWATCH_CERT_CHECK_MS` override the other defaults. Existing valid certificates are reused without contacting Let's Encrypt.

## Runs

Runs are persistent and independent. The server keeps every run's world, seats, gold, health, towers, upgrades, journal and checkpoints separately in `.bramblewatch-state.json`. On joining, the lobby lets you create a new run, join a run that is running, or continue a stopped one. Runs get sensible default names, and anyone authenticated can rename or delete them. Each run lists its start date, last-played date and simulated run time, saved runs show who created them and who last played them, and running runs show who is in them with their nickname and current role. A run is simulated only while at least one player is in it and stops otherwise. Refreshing a tab returns to its remembered run and seat. Use the lobby's **Player** button to change your local nickname; it is shared with the run when you join. In game, hold **Tab** for the player overview: everyone in the run, their role or hero level, whether they are away or respawning, and their minion and hero kills for the current world, split between their own character and their towers. Tab is intercepted only while the page has focus; Alt/Ctrl/Cmd+Tab remain browser or OS shortcuts. Journey frontiers and endless wave cycles count as separate worlds, and each player's totals are stored per world.

Tap **Tab** or click the player count to keep the overview open. Use **+ Add AI** or **Remove** at any time. There are four slots to start and always another open slot. Companions wait for a human deployment, fill a missing builder role first, then choose available heroes. Before the Wardens unlock, everyone builds. AI builders wait for human builders to start a layout and finish queued builds. Hero companions prioritize enemies near the latest ping. Timberwatch uses its existing riflemen while companions wait for the next area.

Choose **Take over** to exchange characters with an AI immediately, or **Request swap** to ask another deployed player. They have 30 seconds to accept or decline in **Tab**. Characters keep their location, equipment, progress, orders and towers. Kill totals stay with the players. Companions persist with the run and never keep an empty run simulating.

The **Menu** button at the top opens the main menu. From there you can pause or resume the run, restart the current run, leave or switch to another run, or read the rules. Restarting the current run clears it for all players, while other runs are untouched. In Journey, a lost run instead retries from the last area reveal with the gold, health, towers, upgrades and exploration finds saved at that moment; progress made since the reveal is rolled back.

Available characters depend on the world: the Ravine and Mosswood Pass (including their practice modes) are builder-only, the Sunken Road adds Rowan, Vela and Bram after you meet them, and Timberwatch is played in first person as a Rifleman.

- **Journey** starts in the Ravine. Deploy a builder and click the gold marker on the abandoned outpost. **Copy plans** gives everyone Watchtower and Ember; the planning countdown is already running while you read. Defend four waves per sector. Recover the Spire and level II upgrades at Mosswood Pass, then level III upgrades in the Old Foundry. Meet the Wardens on the Sunken Road and press **H** to switch to a hero. Press **J** or use Menu → Expedition journal in the overhead view to reread entries and inspect plans. Discoveries survive retries and reconnects. Older saves keep their original sequence and full roster. Escort your heroes and creeps down the Sunken Road and destroy the enemy nexus. Win the Timberwatch flag battle to begin The last light. Earlier saves keep the endless route. The map grows to the left as new land is revealed. Raiders enter each sector from its left-hand portal and march right to the keep, and each new sector opens just beyond that portal. The whole world shares one treasury, one health pool, one party, one set of defenses and one set of exploration finds. Choose a new role on entering and leaving Timberwatch. Forest sectors hide two narrow, meandering trails above and below the road under fog of war. They are not marked: send a builder or hero into the woods when you can spare them from the defense. Each deep glade holds one surprise cache: most often a lesser find such as loose coins or a purse of gold, and sometimes an equipable item or a permanent buff such as Clockwork (faster construction), Quickdraw (faster basic attacks), Prospector's Purse (+20 gold now and each new frontier), Farsight, Stronghold or one of the hidden items. Found items join the **I** item cycle for everyone; buffs apply to the whole run. Older saves keep their relic bonuses as exploration buffs.
  - Pan freely across the entire revealed map or drag the strip above the minimap. The minimap sits on the right side, shows the whole world you are in and follows your character into earlier revealed sectors; scroll over it to zoom, middle-drag to rotate and tilt, or double-click to reset. Scroll the battlefield out past the whole world and it becomes the voxel world overview map; scroll back in to return, hover a world for its name, and keep panning, rotating, tilting or zooming in the overview. Orders, pings and tower placement work at every zoom. The teal dot marks your character. Right-click ground anywhere on the revealed map to walk there. Hold **Space** to follow.
  - Players move independently. The simulation keeps running when nobody is deployed; only Pause in the Menu stops it. If someone already controls your hero, choose another role on the deployment screen.
  - The frontier starts each new battle. Earlier sectors remain reachable, with its towers, upgrades and remaining health. Exploration fog and finds persist across the whole journey. Each new run generates a seed that fixes its dense forest, special tiles, terrain elevation, flowers, hidden side trails and each world's wave deck; every revealed sector is derived from that seed, and the seed is saved with the world in `.bramblewatch-state.json` so it survives server restarts until replay or a new run. Forest edges are always walled with trees except for the portal and keep gates, and winding bypass trails stay open so players can reroute raiders around lane towers.
- **Endless defense** cycles the forest waves on the same board. Towers, hearts and gold carry over. Each cycle adds 60% of the original enemy health.
- **Endless Sunken Road** advances to another siege after each victory.
- **Timberwatch** is the fifth sector in new Journeys on the same map. It also has a practice run under Choose a run. Deploy as a Rifleman to see the world in first person and start the flag battle; the match waits while the deployment dialog is open. Press H to return to deployment. In Journey everyone plays teal and can retry the battle after a loss. Standalone matches split players evenly. Bots fill vacant slots. Timberwatch spans two map blocks. Outnumber the enemy inside a ring for three seconds to capture a neutral flag. Each of the three flags earns one point per second. Equal forces stop scoring at that flag. First to 60 wins, with ties decided by the next lead. Riflemen respawn in two seconds and recover health after three seconds without taking damage. Move with WASD, hold C (or Ctrl) to crouch (lower eye line, tighter aim, slower stride) and Shift to walk slowly with fine aim; both steady moving shots. Look with the mouse or arrow keys and hold left click or F to fire. Press Space to jump onto crates, palisades and tent roofs. Height affects aim and cover. Clicking the battlefield or Fullscreen enters a browser game mode: JavaScript fullscreen, mouse capture and, in Chromium, Keyboard Lock (WASD, Space, Tab and Ctrl combinations); C works in every browser and Escape still releases mouse/fullscreen. On touchscreens use the movement pad, drag to aim and hold Fire. The minimap shows teammates, enemies currently spotted by any teammate, × marks for recently killed fighters and ? at the last known position of enemies your team has lost contact with. A hit marker and impact sparks confirm hits.

- **Endless ravine** uses the same escalating defense waves in a seeded winding valley. Build on the grassy banks. Players can cross the stepped slopes. Raiders find the shortest open route along the valley floor and can cut diagonally across clear ground here and in Mosswood.

### The last light

New Journeys return to overhead play after Timberwatch. Each site starts with at least 60 gold. Build at your own pace, press **H** to switch roles, then choose **Ready**. Fixed devices stay in place. Builders and heroes can capture a ring in three seconds. A red pennant in the ring suspends its benefit.

- **Rime Cut** unlocks Frost on **R**. Pair it with Ember. The striped officer ignores towers. Stun him to interrupt the six-second lift or defend the bypass.
- **The Halyards** lets you power three level II towers. Raise one signal before the first wave and watch for the next pennant’s destination.
- **The Ferry Bell** sends a gun crew every second wave. Hold the flag when they reach the landing to get three artillery shots. Otherwise they join the lane.
- **The Lamp House** gives you a full refund between shutters. Stand at the crank to keep the lift moving when runners reach the chute. A forced shutter costs one heart.
- **The Blind End** starts with at least three hearts. Hold the marked ring at the twenty-second bell, then right-click the exposed pin with a hero. Three basic hits break it. A missed attempt costs one heart and keeps any dents. Break all three pins and clear the road to unlock both refuge previews. Return to Timberwatch without losing the battlefield or your journal.

### The Sunken Road

The two gold crosses are the only building sites. As a builder, click a damaged allied tower or nexus nearby to restore up to 35 HP for 5 gold.

Follow teal creeps leftward toward the red nexus. Right-click a target or its nameplate to chase and attack. Stay behind creeps inside red tower rings. Destroy the outer tower, inner tower and nexus in order. Both heroes respawn. Rook lanes back like an opposing champion: he last-hits and pushes with his wave, trades with red skill windups you can sidestep, backs off to recall when low, respects tower fire without creeps, and levels with your party and nearby kills using the same expected-level XP scaling as heroes. Purple armored vanguards arrive from the ninth creep wave, growing modestly to a HP cap instead of snowballing every wave. Losing your own nexus ends the run. Nearby enemy deaths grant hero XP here as well as in defense waves, and enemy deaths grant shared gold. Each siege pays full gold for its first `goldBudget` of raw enemy rewards, then further bounties are multiplied by `overGoldScale` for each extra multiple of the budget, down to `minGoldScale`, so stalling the lane cannot farm unlimited gold.

## Builder controls

The battlefield fills the browser window. Each player has an independent overhead camera. Builders automatically walk within seven tiles of a chosen site to build. Construction blocks the tile immediately and takes two seconds before the tower fires.

Hold **Shift** or **A** to queue moves and builds in order. Right-click while holding either key to queue a walk and keep your building tool selected. Use **A** if your browser reserves Shift-right-click for its context menu. Shift-queued builds appear as ghost buildings: a red ghost is waiting for enough shared gold or for enemies and characters to clear its tile, and every player can see the queue. A planned building reserves its tile against other plans even while red. A normal move, attack or build replaces pending commands and removes all of your ghosts. Gold is spent when construction starts. If an order becomes structurally invalid, the builder skips it and continues. Death, redeployment and the end of a defense wave clear pending commands.

Gold is shared. Each player starts with ten personal building slots and gains ten more for each revealed Journey frontier (and ten more each endless wave cycle). Slots carry over between worlds: finishing a frontier with unused slots lets you spend them in the next. The HUD counter shows buildings standing against your total slots. You can build as many buildings as you can afford during a wave while a slot is free. Selling a building frees its slot, but selling or upgrading requires a builder within seven tiles of every tower affected. Planning sales refund the full cost and combat sales refund half. Upgrades and repairs cost gold, not slots. Slots stay with your seat across reloads, disconnects and server restarts.
Drag the field or minimap, use arrow keys or move the mouse near the screen edge to pan. Hold the middle mouse button and drag sideways to rotate or up and down to tilt. Scroll to zoom around the cursor; scrolling out far enough fades the battlefield into the voxel world overview map, where you can keep panning, rotating, tilting and zooming. Hover a world on the overview for its name. The HUD and minimap stay available at every zoom.

Hover a tower choice for its description and stats. Select **Q** Watchtower (fast), **W** Ember (magic splash) or **E** Spire (long range). Click open tiles to build repeatedly. Escape cancels placement.

Click a placed tower to see its range. **Shift-click** toggles individual towers. **Double-click** selects every tower of that type on the map, including other levels. Shift-double-click adds that type to the group.

The four builder slots stay in **Q W E R** order. With towers selected, **Q** upgrades each eligible tower once if you can afford the total, and **R** sells the selection for the displayed total refund; your builder must be within seven tiles of every selected tower. Click empty ground or press Escape to return to the tower choices. Waves and sieges start when the countdown reaches zero; use **Start next wave now** at the top to begin early, or **Pause** in the Menu to stop the game for everyone.

Aqua bogs slow enemies. Gold highlands increase tower range. Try Ember near a bog where enemies bunch up, with a Spire on high ground.

Each defense blocks raiders. Players can cross Ember runes. Watchtowers and Spires block everyone. Between waves, heroes and builders recover health and cooldowns. Towers, gold and remaining hearts carry over.

Attack deals physical damage reduced by armor. Magic is reduced by resistance. Each enemy costs one heart if it reaches the keep.

## Heroes

Choose a hero on the deployment screen. After deploying, your hero stays locked in until you redeploy or respawn. Right-click ground to move freely. Right-click an enemy to chase it and keep attacking within range. Moving cancels the attack. Hold **Space** to follow your hero.

Hold **Shift** or **A** to queue moves, attacks and skill casts. Right-click for moves and attacks. Left-click with a skill selected to queue a cast. The hero attacks until the target is gone, then continues. Shift-cast targeted skills that are out of range walk the hero into range first, then cast; skills check cooldown when executed. Other invalid commands are skipped. A regular right-click replaces the queue. Tap **A** alone to focus the entrance.

Heroes start at level 1 with one skill point and gain XP when enemies die within 12 tiles. Each level grants stat growth (health, attack, magic and armor from the hero's `growth` entry) and another skill point; levels persist across the journey with no hard level cap. Progress belongs to the named hero for the whole run: XP, level, skill points, learned skill ranks and the equipped item stay with that hero when its player redeploys, disconnects or hands it to a teammate, and are kept while the hero is reserved. Switching roles loads the other hero's own progress, and only restarting or changing modes resets it. Each revealed area expects four more levels (`levelsPerArea`); in Journey the three builder frontiers before the Sunken Road do not count, so the first hero-siege expects **level 4**. Once a hero is at or above the current area's expected level, kill XP is multiplied by `overLevelScale` for each extra level, down to `minXpScale`, so farming an area still works but slows sharply. The HUD shows the reduced XP percentage while over-leveled. Skills start unlearned. Learn or rank them up with **Ctrl+Q/W/E/R** or the **+** button above each skill slot when a point is available. Basic skills have 4 ranks, while ultimates have 3 ranks: rank 1 unlocks at **level 6** and each further rank needs six more levels (**12** and **18**). Higher ranks add damage, effects, range/radius and lower the cooldown.

During combat, press **Q**, **W**, **E** or **R** or select an icon, then left-click the map. Each skill has its own cooldown. Escape cancels targeting. **Shift+Q/W/E/R** casts that skill at the current pointer position (self-centered skills cast around you); if the target is out of range, the hero walks into range and casts it. **Alt+Q/W/E/R** self-casts on your hero when applicable: target-area skills center on you, and leaps land in place; line skills need a direction. Stuns stop enemies from moving, biting or casting and interrupt Rook's windups and recalls. Pulls drag affected enemies toward the skill's center (or toward you for line and self skills), stopping at structures and never onto the keep. Slows reduce movement speed, and Hex marks targets so they take extra damage from every source. Leaps cannot land inside trees, towers or disconnected ground. Active shields and attack/speed buffs show under your health bar.

| Hero | Play style | Q | W | E | R |
|---|---|---|---|---|---|
| Rowan | Ranged physical skirmisher | Pinning Shot | Vault | Snare Bola | Arrow Storm |
| Vela | Fragile magic controller | Singularity | Phase Step | Hex | Black Star |
| Bram | Armored vanguard | Briar Hook | Bulwark | Thunder Leap | Earthshatter |

- **Rowan** kites with Pinning Shot's piercing slow, Vaults over danger for a kicking self-boost, stuns an area with Snare Bola, and slows and marks crowds with Arrow Storm.
- **Vela** pulls groups together with Singularity, Blinks away behind a shield, Hexes targets to amplify damage, and collapses space with Black Star's pull and stun.
- **Bram** hooks enemies toward him, shields and boosts nearby allied heroes with Bulwark, leaps in with a stunning slam, and finishes with Earthshatter's pull-and-stun slam. Rook still uses the classic Quake, Starfall, Nova and Eclipse kit.

## Cooperation and items

Press **Enter** to open global chat in the lobby or during a run. Press **Enter** again to send or **Esc** to cancel. **Alt-click** a learned skill to share its readiness or remaining cooldown. Everyone sees the same feed, including new run notices. The server saves the last 200 entries with the runs.

During planning, cycle one free item per hero with **I**. Fang boosts physical attacks and skills, Prism boosts magic, Shell adds armor. Hidden forest caches can also unlock Moonfang (+2 physical, +4 magic) and Wardplate (+35% armor, +1 physical) for the whole party once found. Pick a matching item before the countdown ends. The top bar shows the current selection.

## Balance simulation

Run `node balance/cli.mjs` for a deterministic headless pass with AI players covering forest and ravine defense builds, spend-all profiles, co-op hero defense, Sunken Road heroes and lane teams, Timberwatch bots and full Journey campaigns with rotated item and skill policies. It prints per-scenario win rates, hearts, timings, towers and gold, compares against the suite's committed baseline, prints easy-mode warnings for unpressured scenarios, and appends local history for trends. The `3p`, `4p` and `5p` suites are the early-world party baselines: three, four or five builders (the only available characters before the Sunken Road) where all seats must clear four waves with pressure, spending every coin still wins, and a solo player cannot clear even wave 1. Run them with `--suite 3p|4p|5p --difficulty easy|normal|hard` to see the party-size enemy-health difficulty curves. Use `--suite quick`, `--suite full`, `--suite long`, `--waves`/`--frontiers` for long-horizon runs, `--details`, `--check`, `--update-baseline` and `--trend`. See [docs/balance-simulation.md](docs/balance-simulation.md) for the design, metrics and workflow.

## Changing the game

Edit [the JSON files](config/README.md) while playing. Run `node catalog.mjs` to validate. **Play again** applies valid edits to everyone. The current round keeps its rules. A failed reload keeps the last valid set and logs the error on the server. Startup requires valid files.
