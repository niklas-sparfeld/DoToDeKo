# Fast path

Node 24. No package install. Run `node --test` from the root. Serve with `node server.mjs` on loopback port 8080. Restart after server or simulation changes and refresh clients. Check README for LAN play.

For content and balance, start with config/README.md and edit only the relevant JSON. Run node catalog.mjs, then node --test. Replay reloads the catalog for all clients. No server restart for JSON edits. Tests include current balance expectations. Review intended differences before changing assertions.

Read only the files relevant to the change.

- Simulation in public/game.js. public/config.js indexes the current catalog. public/combat.js handles damage. catalog.mjs validates on disk. content.test.mjs covers new content. Plain serializable state, integer tile IDs (row * W + column), fixed 20 Hz. act mutates on success or returns an error string. step advances one tick. Keep both deterministic and free of browser or networking imports. game.test.mjs includes a winning layout.
- server.mjs owns one in-memory game. SSE /events issues a private per-tab session token for POST /action, then full snapshots. Only the owner gets control events. Pass the session role ('join' for hero, 'fps' for Wisp, undefined for builder) as the third argument to act. hero.test.mjs covers movement, combat and handoff. Add new browser files to the static allowlist. Clients preview, server validates. Keep the entry and every moving unit's destination connected to the keep.
- public/client.js handles input and HUD. public/choices.js builds loadout controls from config. public/camera.js owns isometric projection, hit testing and viewport math. public/art.js draws the tactical overlay and minimap. public/scene.js renders the shared Three.js world. public/voxels.js batches models at 32 units per tile, public/land.js builds terrain and roads. Skip public/vendor (Three.js 0.174.0). Builder mode is always a free camera with no unit or placement radius. public/index.html and style.css define layout.

For multiplayer changes, open two tabs, build from both, verify shared gold, select the same tower, upgrade and sell, start, H and P handoffs, disconnect and replay. For layout, check desktop and narrow widths.

Keep scope small. Add a second concrete example before generalizing a system. Hero, Wisp and builders share the world. public/world.js holds map constants and coordinate helpers. public/wisp.js handles continuous movement, placement and ray hits. Keep the perspective camera in sync with server aim. Run voxel.test.mjs after changing projection or models. See wisp.test.mjs.

Tower structure in config/towers.json controls playerRoute in game.js, floorAt and trace in wisp.js, and models in voxels.js. See traversal.test.mjs. Keep g.next for raiders.

Role-specific enemies and vertical combat are tested in duel.test.mjs. See public/wisp.js for gravity and projectiles. The winning layout in game.test.mjs now uses Rowan.

# Git

Use a git worktree for your work. Never edit the main checkout directly. Other agents work in parallel.

When done, integrate into main directly (rebase onto main, run `node --test`, then fast-forward main). Rebase carefully: check `git log` and `git status` first, stage only your files, and resolve conflicts by reading the other side's intent rather than discarding it.

Long-running worktrees: merge or rebase main into your branch from time to time to avoid a large drift at the end. Keep commits small and scoped to one change.

# Server process

This opencode instance owns the single shared dev server for the main checkout. Keep exactly one `node server.mjs` process listening on 127.0.0.1:8080, started from the main checkout root and serving the latest main state. Do not start extra servers from worktrees. After integrating into main, restart the server if server or simulation files changed and refresh clients. Verify the invariant with `lsof -nP -iTCP:8080 -sTCP:LISTEN` and `pgrep -fl "node.*server\\.mjs"`; the listener and only match should be the PID recorded in the git-ignored `.bramblewatch-server.pid` at the repo root. Do not commit the PID; update that file whenever you restart the server. On this host plain `node` hits the mise shim, so launch through `mise x node@24.20.0 -- node server.mjs` (or the Node 24 binary directly). Log: `/private/var/folders/gv/yr_91p3x2_vctbq99586hjm80000gn/T/opencode/bramblewatch.log`.
