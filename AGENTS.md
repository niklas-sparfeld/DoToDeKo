# Bramblewatch

Node 24, no install. Work from the repository root. Read only the files needed.
Use the [development index](docs/development.md) for task → source → tests,
context/check examples, simulation contracts and verification. Skip
`public/vendor/`.

## Platform scope — desktop only

Bramblewatch targets desktop browsers with a mouse and keyboard. Mobile,
touchscreens, tablets, narrow viewports, touch gestures, on-screen controls and
safe-area handling are **out of scope**. Do not add or maintain mobile-specific
UI, touch controls, responsive touch CSS, gesture helpers or mobile tests, and
do not spend time on narrow-layout browser checks. Incidental behavior on other
devices is fine but unsupported; never build on it or test it.

## Forward-only policy

Bramblewatch has no installed user base to keep compatible with. Keep one
current campaign model and one current save format. Do not add migrations,
dual readers, conversion backups, compatibility flags, placeholder exports or
predecessor fixtures. Validate current-format state strictly and reject
corrupt, partial, older or future files clearly before writing; never reset or
migrate deployed state. When behavior or stored fields change, update all
internal callers together and delete the obsolete system, callers,
configuration, tests and instructions.

The [forward-only cleanup](docs/design/forward-only.md) is complete. Keep
historical save repairs and connected Journey fixtures retired.

## Workflow and publishing

Other agents work concurrently. Check `git status` and `git log` before starting
and rebasing. Keep changes small, stage only your files and resolve conflicts
by preserving both sides' intent. Publish finished, verified work immediately.

- **Host or other development checkout** — Always create a separate branch and
  git worktree. Never edit the main checkout directly. Prefix Node commands
  with `mise x node@24.20.0 --`. Refresh long-running branches from main.
  Rebase onto current main, run `mise x node@24.20.0 -- node tools/check.mjs`, then
  fast-forward main and push `origin main`. Only publish passing changes.
  The VM syncs within about a minute. For immediate sync use `bash infra/vm-deploy.sh`.
- **Inside the Lima VM** (`/srv/bramblewatch/app`) — Edit this shared deployed
  checkout in place, avoiding overlapping work. Use `node tools/check.mjs` directly.
  Finish with `bramble-deploy "message"` for validation, commit, rebase, retest,
  push and restart. Resolve conflicts, stage, `git rebase --continue` and rerun
  the helper. Dirty or ahead checkouts pause sync. Never manually pull/reset,
  use mise or run the host deploy script here.

The shared HTTPS server runs only in the `bramblewatch` VM. Never start it
on the host, mount host directories into the VM, or copy stale host runtime
data. Never commit `.env`, `.certs/` or state. Use loopback `node server.mjs`
only for isolated debugging. See [operations](infra/README.md#operations)
and [deployment](infra/README.md#deploying-changes) for VM access.

## Choosing checks

- Treat tests as changeable. When requirements change, trace failing assertions
  to a supported behavior or save format. Delete obsolete cases with the retired
  system and update changed expectations. Never add a production exception just
  to keep a test green.
- Prefer extending an existing player flow through the real client, server or
  seeded simulation. Add a lower-level case only for a distinct gap. Use current
  boards and current-format fixtures; historical fixtures exist only until
  their system is removed. Avoid checks against source text, private names or
  copies of tuning tables. See the [test loop](docs/development.md#test-loop).

- While iterating, use the smallest relevant test files or focused
  `node tools/check.mjs --changed`. Run the regular publication check above
  once on the final revision. Avoid repeating it for intermediate edits.
- Run `node tools/check.mjs journey-playthrough.test.mjs` only for changes to
  the campaign route, progression, winning strategy or the playthrough itself.
  Raw `node --test` and broad Journey globs include this expensive run.
- Performance runs are opt-in. Use one matching `tools/client.mjs` scenario for
  browser rendering or one `tools/remote.mjs` world/profile for network work.
  Reserve full matrices for cross-cutting regressions, suite validation or
  explicit requests. Skip timing runs for unrelated edits. See the development
  index for prerequisites and commands.

## Changes

- Content and balance — Start with [content edits](config/README.md), edit
  only relevant JSON, run `node catalog.mjs` and `node tools/check.mjs`. Review
  intended differences before changing assertions. For AI, simulation and
  baselines follow [balance simulation](docs/balance-simulation.md) and run
  `node balance/cli.mjs`. Run the quick suite for pacing or balance changes.
- Features — Follow [contributing](docs/contributing.md). Keep early lands
  simple, teach one mechanic at a time and add independent, versioned branches
  from Camp. Preserve current routes and current-format saves. If a request
  conflicts, explain why and suggest a later land, new branch or design note.
- Simulation — Keep deterministic, serializable 20 Hz state free of browser
  and network imports. Keep `public/game.js` as the simulation facade and
  update all internal callers together when moving exports; prefer imports
  from owning modules. Keep entry and moving destinations connected to the
  keep, with `g.next` for raiders. Use `g.width` for world tile IDs.
- HUD — Keep team building usage and capacity beside gold in every building world, including Endless. Preserve the personal share, seat dots and hover breakdown where applicable. Check both counters in a running game and keep the regression coverage in `roster.test.mjs`.
- UI — Builder has a free camera, no unit or placement radius. Check desktop
  layouts, run voxel tests for projection/models and follow the
  [two-tab checks](docs/development.md#browser-checks) for multiplayer.
- Documentation — Update docs when a command, ownership pointer or durable
  constraint changes. Let tests and configuration describe ordinary behavior
  and numeric tuning; do not copy live values into prose. Keep developer prose
  in English.

- Campaign map and saves — New gameplay belongs to a campaign destination with
  an isolated local board (`freshCampaignBoard`/`campaignBoardFor`) and no
  connected predecessor sectors, gate walking, garrison carryover or nested
  parent snapshots. New runs start on the party map. Keep one current save
  format: load valid current files directly, validate the whole file and every
  nested board, and reject corrupt, partial, older or future state before
  writing. Never reset or migrate deployed state. When a breaking format change
  is needed, replace the reader and all callers and fixtures together and
  coordinate deployment. See
  [contributing](docs/contributing.md#routes-one-campaign-map) and
  [development](docs/development.md#contracts).
- Follow the [core RTS plan](docs/design/core-rts.md). Express scenario rules
  in JavaScript with local timers, ordered events and action checks. Keep
  Riflemen, destruction and League combat in the shared simulation. No DSL,
  scripting engine or mandatory phase framework.
- Require a second concrete example before generalizing a system.

Archive: annotated tag `archive/story-before-removal` (commit 55c553586c623729584989a40cfa9d694bd550103c2202594ada6cbc1ec07076). Access it ONLY on explicit user request via `git show <ref>:<path>` or a detached worktree; never restore the whole old tree.
