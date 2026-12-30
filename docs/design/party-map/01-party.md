# 1 · Keep the party connected

Start with the [dispatch and shared contract](README.md). No earlier phase. Read server.mjs, public/net.js, public/command-world.js, public/state.js and the roster and companion owners in the development index.

## DeepSeek

1. Trace run creation, seat allocation, reconnect, role swaps, bots, idle handling and deletion. Keep the existing run ID and stream. Add a serializable party record to the isolated flow. Keep live connections out of disk state. Introduce a map stage with no game. Guard tick, save, stream and client paths that assume a board exists.
2. Retain player identity, color, role preference, companions, difficulty, character progression and shared campaign data outside battlefield actors. Derive deployment from current seats. Never resurrect an old roster from a checkpoint. Preserve inventory and hero rules only where allowed. Prompt a legal replacement if a role is unavailable.
3. First connected human leads. Permit explicit transfer to a connected human. After the existing reconnect grace period elect the longest continuously connected human, breaking ties by seat. No bot leader. With nobody connected freeze play and let the next human lead. Reject unauthorized actions. A former leader reconnecting cannot displace a successor.
4. Expose leader, connected seats, bot status, preferences, difficulty and allowed transfers. Render a plain roster and transfer button on the empty map. Keep global chat, TAB management, consent and bot takeover usable without a battlefield.

## Astra

Check two tabs, late join, idle recovery, voluntary handover and reconnect during succession. Style a compact persistent party strip with seat colors, leader marker and clear offline state. Reuse TAB for detailed controls. Preserve chat position and focus. No map art yet.

## Exit

Extend server-runs, server-streams, server-persistence, net and roster coverage. Prove an empty map survives restart, retains difficulty, ticks no board and accepts chat. Swap a fixture board twice without losing late joiners, bot assignments or seat identity. Verify a nonleader cannot launch or transfer. Leave the receipt described in the dispatch.

## Receipt (DeepSeek phase 1)

- **Branch / commit:** `main`, published with “Implement party map phase 1: persistent party on an empty map”.
- **Opt-in isolated flow:** `POST /runs` with `{ "mode": "campaign", "dev": true, "difficulty": "normal", "name": "...", "player": "..." }`.
  Normal creation, saves and live controls are unchanged; `mode: "campaign"` without `dev: true` is still rejected as an unknown mode. No lobby creation button or public unlock was added.
- **Storage / stream:** campaign runs keep the existing run ID and `/events?run=ID` stream. Saved records have `kind: "campaign"`, `stage: "map" | "active"`, and a serializable `party` record (`version`, `difficulty`, `leader`, `members` with seat, bot flag, name, skin, identity color, role preference, saved inventory, replacement, and `campaign` with shared hero progress, player stats, unlocks, records and attempts). Live sessions, connected timestamps, swaps, companion controllers and leader timers are runtime-only and never written to disk.
- **Map snapshot:** `{ stage: "map", run, party: { version, leader, difficulty, members, campaign }, allowed, transfers, reasons, destinations: [], players }` with no board fields. `allowed` covers `launch`, `transferLeader`, `difficulty`, `preference`, `companions` and `swap`; `reasons` uses localized codes (`leaderOnly`, `noDestination`, `noTarget`); `transfers` lists connected human seats for the leader only. `run.roster` also carries `leader`, `rolePreference`, `color` and `replacement`.
- **Actions:** `transferLeader { target }`, `difficulty { difficulty }`, `setPreference { preference }` (`null`, `builder`, `blueprint`, `ranger`, `hero:<catalog-id>`), `addBot [target]`, `removeBot { target }`, `swapRole { target }`, `answerSwap { target, accept }`, `launch` (leader-only stub that currently returns `No destination available`), and temporary fixture `devBoard { fixture: "ravine" | "forest" | "ruins" | "camp" | null }`. Leader-only actions reject nonleaders with `Leader only` (409); consent swaps require an online human, bots are taken over directly, and map actions never touch a board.
- **Leadership:** first connected human leads; explicit transfer goes only to a connected human; after the existing `PRESENCE_AWAY_MS` reconnect grace the longest continuously connected human wins, ties by seat; bots cannot lead; no connected humans clears the leader so the next human leads; reconnecting former leaders keep only their existing seat.
- **Board guard / fixtures:** map runs tick no board and `playedMs` stays fixed. `devBoard` installs a fresh fixture board from current party seats, derives deployments and legal replacements from saved preferences (`legalRoleForPreference`), and captures shared campaign progression before replacing the board; never restores a roster from a checkpoint. `devBoard: null` returns to a boardless map. This fixture command is temporary for phases 1–2.
- **Client entry points and hooks:** `public/party-map.js` renders the plain map view. Stable IDs: `partyMap`, `partyMapTitle`, `partyMapMeta`, `partyMapStatus`, `partyMapRoster`, `partyMapSwap`, `partyMapDifficulty`, `partyMapPreference`, `partyMapLaunch`, `partyMapLaunchReason`, `partyMapHint`, `partyMapLeave`. Rows use `party-member` with `player-tag leader`, `room-actions` and `party-replacement`. `public/roster.js` exports `rolePreferenceText`, `partyMemberState`, `replacementText` and `renderPartyRoster`; TAB (`overview.js`) renders the same roster without a battlefield; global chat remains on the normal `/messages` stream.
- **Fixture steps:** create through the POST body above and join through the lobby or `/events`; open two tabs and use the roster transfer/swap/bot buttons or the actions above. Reach states with `setPreference`, `addBot` on an offline human seat, `transferLeader`, and `devBoard` values; restart after leaving the map to verify retained difficulty, party identity and no board. Tests: `server-runs.test.mjs`, `server-streams.test.mjs`, `server-persistence.test.mjs`, `net.test.mjs`, `roster.test.mjs` and `i18n.test.mjs` cover the fixtures, patch wire, restart, chat, leadership grace, consent, bot takeover, replacements and board swaps.
- **Remaining placeholders / risks:** destination list, briefing/active/result stages, real launch validation and Astra’s party strip/art are not implemented yet. `launch` is a leader-only guard without destinations, and `devBoard` is an explicit development fixture. The map roster is deliberately plain; no browser two-tab manual verdict is recorded here (Astra review follows).

## Astra receipt · astra/party

Reviewed 97055d3. Start an isolated loopback process from the host with
`BRAMBLEWATCH_PARTY_MAP=1 BRAMBLEWATCH_STATE="$(mktemp -d)/state.json" mise x node@24.20.0 -- node server.mjs`.
Reuse that path for restart. Use the POST above and join the same run in two tabs.
The client flag alone no longer exposes campaign creation. Saved campaigns stay
hidden without server opt-in or on shared hosts.

- `public/party-map.js` and `public/styles/party-map.css` own `#partyStrip` and the Tab / `#partyToggle` disclosure of `#partyDetails`. Existing roster hooks and commands remain. Choose different preferences, request and accept a swap, add or remove a bot and transfer leadership. Reload before grace expires, then disconnect past grace and rejoin. The crown follows the server. Battle Tab remains the statistics view.
- Desktop Chromium, 1366×768, two clients, shortened grace. Passed late join, handover, offline marker, succession, returning former leader, chat focus through updates, consent, bots and return from fixtures. Ravine showed shared gold and both building counters after both built. Checked shared selection, upgrade, sell, start, H, cross-tab pause and resume. Ruins Alt-click sent a learned skill to global chat.
- Regression checks cover strip rendering, opt-in, invalid difficulty, reconnect within grace and restart. Run the regular publication check. Destination selection and real launch remain unavailable by design. No map art. Keep development fixtures isolated until replaced.
