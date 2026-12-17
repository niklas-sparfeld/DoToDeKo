# Fast path

Node 24. No package install. Outside the VM, run `mise x node@24.20.0 -- node --test` from the root; inside the VM, run `node --test` directly. The shared server runs inside the Lima VM `bramblewatch`, not on the host: game at HTTPS port 8443 (`https://bramblewatch.sparfeld.eu:8443`), OpenCode web UI at HTTPS port 8444 (`https://bramblewatch.sparfeld.eu:8444`). Changes pushed to `main` are pulled into the VM automatically within about a minute by `bramblewatch-sync.timer`; for an immediate deploy from the host run `bash infra/vm-deploy.sh`. Plain `node server.mjs` (loopback HTTP 8080) is only for isolated local debugging. Check README for LAN and HTTPS play and `infra/README.md` for the VM.

## Where you are working

- **Inside the VM** (in `/srv/bramblewatch/app`, e.g. the OpenCode web UI terminal): Node 24 is on `PATH`. Edit `/srv/bramblewatch/app` in place; it is the single deployed checkout shared by all VM sessions and the game server, so avoid overlapping edits with other sessions. Finish with `bramble-deploy "message"` to run catalog/tests, commit, rebase onto `origin/main`, retest, push, and restart the game. `bramblewatch-sync.timer` fast-forwards `origin/main` and restarts the game only when this checkout is clean `main` with no unpushed commits; uncommitted files pause auto-sync. Do not run manual `git pull`/`reset` there, and do not run host-only commands such as `mise` or `infra/vm-deploy.sh`.
- **Outside the VM** (the macOS host or another machine): this is the development checkout. Use a git worktree/branch as described under Git, test with `mise x node@24.20.0 -- node --test`, then integrate into `main` and push `origin/main`. The VM pulls and restarts automatically within about a minute; `bash infra/vm-deploy.sh` forces an immediate sync. Never start the HTTPS game server, and do not copy `.env`, `.certs/`, or state from the host (the host copies are stale; runtime data lives in the VM).
- **From the host shell into the VM:** the default Lima login is the unprivileged `lima` user, not `bramble`. Prefix VM commands with `sudo -u bramble -H bash -lc '...'`, for example `limactl shell bramblewatch sudo -u bramble -H bash -lc 'cd /srv/bramblewatch/app && bramble-deploy "message"'`. Game logs: `limactl shell bramblewatch sudo journalctl -u bramblewatch -f`; sync logs: `limactl shell bramblewatch sudo journalctl -u bramblewatch-sync -f`.

For content and balance, start with config/README.md and edit only the relevant JSON. Run `node catalog.mjs`, then `node --test`. Replay reloads the catalog for all clients. No server restart for JSON edits. Tests include current balance expectations. Review intended differences before changing assertions.

For headless balance simulation, AI players, suites, baselines, history and the `balance/` modules, follow [docs/balance-simulation.md](docs/balance-simulation.md) and run `node balance/cli.mjs`.

When introducing features or content, follow the [contributing guardrails](docs/contributing.md). In short: fit roughly into the existing [Bramblewatch lore](docs/lore.md) and extend it rather than contradicting it; keep the opening lands deliberately simple, add one new element at a time, teach it before combining it, and save complex levels for later. Camp and Timberwatch are the branching point, so grow new arcs as independent branches with their own save version, no dependency on another branch's reward, and crossovers only later; add a branch instead of rewriting existing ones. Update the lore and [expedition journal](config/journal.json) together, keep the open-question list current, and leave proposed ideas in `docs/design/` until playable. When a request conflicts with these guardrails, push back: name the conflict and suggest a later land, a new branch or a design note instead of bending the existing game.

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

Outside the VM, use a git worktree for your work. Never edit the main checkout directly. Other agents work in parallel. Inside the VM, `/srv/bramblewatch/app` is the shared deployment checkout: edit it in place and publish through `bramble-deploy` (which also pushes existing local commits on clean `main`). Do not leave local commits stranded there; auto-sync skips a dirty or ahead checkout.

When done outside the VM, integrate into main directly (rebase onto main, run `node --test`, then fast-forward main). Rebase carefully: check `git log` and `git status` first, stage only your files, and resolve conflicts by reading the other side's intent rather than discarding it.

Treat finished, verified work as ready to publish: as part of being done, always push `main` to `origin` immediately without waiting for a separate request. Only push finished work that passed tests.

Long-running worktrees: merge or rebase main into your branch from time to time to avoid a large drift at the end. Keep commits small and scoped to one change.

# Server process

The single shared server runs inside the Lima VM `bramblewatch` (Ubuntu, no host mounts; see `infra/README.md`). The host checkout is for development and worktrees only; do not start `node server.mjs --https` on the host. Lima forwards host ports 8443 and 8444 to the VM.

- Game: systemd `bramblewatch.service` runs `node server.mjs --https` from `/srv/bramblewatch/app` with `BRAMBLEWATCH_ENV_FILE=/srv/bramblewatch/config/.env`, `BRAMBLEWATCH_STATE=/srv/bramblewatch/data/state.json`, `BRAMBLEWATCH_CERTS=/srv/bramblewatch/certs`. Logs: `limactl shell bramblewatch sudo journalctl -u bramblewatch -f`.
- OpenCode web UI: `opencode.service` on `127.0.0.1:4096` behind `opencode-proxy.service` (Caddy, HTTPS 8444) runs as `bramble` in `/srv/bramblewatch/app`. Provider credentials, `.env`, certificates and game state live in the VM, not on the host.
- Auto-sync: `bramblewatch-sync.timer` runs `bramblewatch-sync.service` as `bramble` every 60 seconds. It fetches `origin/main` and only fast-forwards and restarts the game when `/srv/bramblewatch/app` is on clean `main` with no local commits ahead; a dirty tree, local commits, or the shared deploy lock (`/srv/bramblewatch/data/deploy.lock`) makes it skip. It never pushes.
- From the host: after pushing `main`, the VM syncs automatically within about a minute; run `bash infra/vm-deploy.sh` for an immediate fast-forward and restart (it uses the same deploy lock and skips the restart if already at `origin/main`).
- From the VM (OpenCode web UI terminal, or `limactl shell bramblewatch sudo -u bramble -H bash -lc 'cd /srv/bramblewatch/app && bramble-deploy "message"'`): run `bramble-deploy "message"` after edits to run catalog/tests, commit, rebase, retest, push `main`, and restart the game server. If a rebase conflicts, resolve it, stage the files, run `git rebase --continue`, then run `bramble-deploy` again.
- Never mount host directories into the VM. Verify the host listeners with `lsof -nP -iTCP:8443 -sTCP:LISTEN` and `lsof -nP -iTCP:8444 -sTCP:LISTEN`; they are Lima's port forwarders, not host `node` processes. Do not commit `.env`, `.certs/`, or state files.
