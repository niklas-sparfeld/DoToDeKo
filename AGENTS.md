# Fast path

Node 24. No package install. Run `mise x node@24.20.0 -- node --test` from the root. The shared server runs inside the Lima VM `bramblewatch`, not on the host: game at HTTPS port 8443 (`https://bramblewatch.sparfeld.eu:8443`), OpenCode web UI at HTTPS port 8444 (`https://bramblewatch.sparfeld.eu:8444`). Host code changes deploy by pushing `main`, then `bash infra/vm-deploy.sh`. Plain `node server.mjs` (loopback HTTP 8080) is only for isolated local debugging. Check README for LAN and HTTPS play and `infra/README.md` for the VM.

For content and balance, start with config/README.md and edit only the relevant JSON. Run `node catalog.mjs`, then `node --test`. Replay reloads the catalog for all clients. No server restart for JSON edits. Tests include current balance expectations. Review intended differences before changing assertions.

For headless balance simulation, AI players, suites, baselines, history and the `balance/` modules, follow [docs/balance-simulation.md](docs/balance-simulation.md) and run `node balance/cli.mjs`.

When introducing features, check that they fit the existing [Bramblewatch lore](docs/lore.md). When adding or changing story elements, update the lore in the same change and keep the [expedition journal](config/journal.json) consistent.

Read only the files relevant to the change.

## Simulation

Deterministic and free of browser or networking imports. Plain serializable state, integer tile IDs (row * W + column), fixed 20 Hz. `act` mutates on success or returns an error string. `step` advances one tick.

- public/game.js is the public facade (`fresh`, `act`, `step`, snapshots and re-exported world helpers). Keep its exports stable for callers and tests.
- public/pathing.js owns routes (`routeFor`, `walkRoute`, `playerRoute`, closest ground, line of sight). public/state.js owns run creation, modes, Journey reveal/remap, checkpoints, snapshot/restore and allowances. public/actions.js owns validated `act` commands, previews, tower build/sell/upgrade, skills and command queueing. public/sim.js owns one tick: movement and queued orders, combat, waves, lane tick and tower fire.
- public/units.js has shared unit helpers; public/rewards.js death payouts; public/combat.js damage; public/lane.js the Sunken Road; public/ai.js Rook; public/world.js map constants, seeds and terrain queries; public/config.js indexes the loaded catalog. Keep the entry and every moving unit's destination connected to the keep. Keep `g.next` for raiders.
- Tests: game.test.mjs (winning layout), hero.test.mjs (movement, combat, XP), kits.test.mjs (hero kits), traversal.test.mjs (tower structure rules), content.test.mjs (new JSON content), worldgen.test.mjs (seeds and generated sectors), ai.test.mjs (Rook), journey.test.mjs (modes, reveal, checkpoints), camera.test.mjs and voxel.test.mjs (projection/models). catalog.mjs validates JSON on disk. config/README.md documents content fields.

## Server

server.mjs owns multiple in-memory runs and persists them to `.bramblewatch-state.json`. Plain loopback play (`node server.mjs`) is unauthenticated and needs no setup; exposed modes (`--lan`, `--https`) and `--auth` require `BRAMBLEWATCH_PASSWORD` (environment or `.env`) and gate the app and API behind a signed cookie login. `GET /runs`, `POST /runs`, `PATCH /runs/:id` and `DELETE /runs/:id` manage run metadata; each run simulates only while at least one SSE client is joined. SSE `/events?run=ID` issues a private per-tab seat and session token for `POST /action`, sends the catalog, then full snapshots with run metadata. Only the seat's commands are applied by `act(game, command, undefined, seat)`. Clients preview, server validates. Static files are discovered from `public/` at startup (`.js`, `.css`, `.html`; dotfiles skipped), so new browser modules need no allowlist edit. Served URLs carry an asset hash and stale clients reload. server.test.mjs covers auth, run persistence/listing/deletion, simulation while occupied, asset versions/reload and invalid saves. cert.mjs owns built-in HTTPS provisioning (Let's Encrypt DNS-01, certificate storage/renewal, public IPv4 lookup, `--https` startup) and internetbs.mjs wraps the internet.bs DNS API used for A/TXT records; tls.test.mjs covers both against local mocks. Secrets live in git-ignored `.env`; certificates live in git-ignored `.certs/`.

## Browser client

- public/client.js holds shared UI state (`app`), menus, snapshot handling, the Journey strip and the render loop. public/net.js owns per-run SSE, seat storage, session token and `send`. public/lobby.js owns the run list, creation, rename/delete and join flow. public/profile.js owns the locally persisted nickname profile. public/draft.js owns the deploy/role/relic dialog. public/hud.js updates the HUD and builds tower/skill buttons. public/input.js handles keyboard, pointer, minimap and strip input.
- public/choices.js builds loadout/item controls. public/camera.js owns isometric projection, hit testing, strategic zoom and viewport math. public/art.js draws the tactical overlay and blends in the zoomed-out overview; public/mapart.js draws the zoomable, rotatable local minimap and the voxel world overview map that the main view becomes when zoomed out. public/scene.js renders the shared Three.js world. public/voxels.js batches models at 32 units per tile; public/land.js builds terrain and roads. Skip public/vendor (Three.js 0.174.0). Builder mode is always a free camera with no unit or placement radius. public/index.html and style.css define layout.
- Prefer importing from the owning module (`world.js`, `state.js`, `actions.js`, ...) instead of the game.js facade for new code.

For multiplayer changes, open two tabs, build from both, verify shared gold, select the same tower, upgrade and sell, start, H and P handoffs, disconnect and replay. For layout, check desktop and narrow widths. Run voxel.test.mjs after changing projection or models.

Keep scope small. Add a second concrete example before generalizing a system. Follow the existing module boundaries; new browser files under public/ need no server edit.

# Git

Use a git worktree for your work. Never edit the main checkout directly. Other agents work in parallel.

When done, integrate into main directly (rebase onto main, run `node --test`, then fast-forward main). Rebase carefully: check `git log` and `git status` first, stage only your files, and resolve conflicts by reading the other side's intent rather than discarding it.

Treat finished, verified work as ready to publish: as part of being done, always push `main` to `origin` immediately without waiting for a separate request. Only push finished work that passed tests.

Long-running worktrees: merge or rebase main into your branch from time to time to avoid a large drift at the end. Keep commits small and scoped to one change.

# Server process

The single shared server runs inside the Lima VM `bramblewatch` (Ubuntu, no host mounts; see `infra/README.md`). The host checkout is for development and worktrees only; do not start `node server.mjs --https` on the host. Lima forwards host ports 8443 and 8444 to the VM.

- Game: systemd `bramblewatch.service` runs `node server.mjs --https` from `/srv/bramblewatch/app` with `BRAMBLEWATCH_ENV_FILE=/srv/bramblewatch/config/.env`, `BRAMBLEWATCH_STATE=/srv/bramblewatch/data/state.json`, `BRAMBLEWATCH_CERTS=/srv/bramblewatch/certs`. Logs: `limactl shell bramblewatch sudo journalctl -u bramblewatch -f`.
- OpenCode web UI: `opencode.service` on `127.0.0.1:4096` behind `opencode-proxy.service` (Caddy, HTTPS 8444) runs as `bramble` in `/srv/bramblewatch/app`. Provider credentials, `.env`, certificates and game state live in the VM, not on the host.
- From the host: after pushing `main`, run `bash infra/vm-deploy.sh` to pull `origin/main` in the VM and restart the game server.
- From the VM (OpenCode web UI or `limactl shell bramblewatch`): run `bramble-deploy "message"` after edits to run catalog/tests, commit, push `main`, and restart the game server.
- Never mount host directories into the VM. Verify the host listeners with `lsof -nP -iTCP:8443 -sTCP:LISTEN` and `lsof -nP -iTCP:8444 -sTCP:LISTEN`; they are Lima's port forwarders, not host `node` processes. Do not commit `.env`, `.certs/`, or state files.
