# Bramblewatch

A cooperative maze defense prototype for DoToDeKo. Defend a ravine, build a maze,
siege the Sunken Road, patrol a forest and capture flags in first person. Requires
WebGL 2. Three.js 0.174.0 is bundled locally under the [MIT license](public/vendor/LICENSE).
No installation, build, CDN or paid services; Node 24 is enough.

> **Platform scope:** Desktop browsers with a mouse and keyboard only. Mobile,
> touchscreens, touch controls, narrow mobile layouts and safe-area handling are
> out of scope and unsupported. Incidental behavior on other devices is not
> maintained.

[Play](#play) · [Internet play](#internet-play-over-https) · [Runs and modes](#runs-and-modes) · [Controls](#controls) · [Development](#development)

## Play

With Node 24, run `node server.mjs` and open http://127.0.0.1:8080. Plain local
play binds loopback only and needs no password, accounts or configuration. Open
another tab to join from a second seat; each connected tab counts as a player.
Choose a nickname on first visit (stored locally in that browser), then create a
run, join a running run or continue a saved one.

For two devices, put a shared password in `BRAMBLEWATCH_PASSWORD` (environment
or `.env`), stop the local server with Ctrl+C and run `node server.mjs --lan`.
Open http://HOST-IP:8080 on the second device using the host's local network IP
and enter the password. `--lan` and `--https` require the password; use
`node server.mjs --auth` to test the login screen on loopback. `--lan` binds all
interfaces, so use it only on a trusted network. Anyone with the password is
authenticated and may do everything in every run; there are no separate
accounts, private rooms or run admins.

Run `node tools/check.mjs` for deterministic rules and balance checks.

### Internet play over HTTPS

Serve the game over HTTPS on a domain whose A record points at this network's
public IPv4. HTTPS gives browsers the secure context needed for Timberwatch
Keyboard Lock. `cert.mjs` talks to internet.bs and Let's Encrypt directly; see
[operations](infra/README.md) for the shared VM deployment.

Put the domain and internet.bs API credentials in the git-ignored `.env` at the
repo root, or pass the host and zone on the command line:

```
BRAMBLEWATCH_PASSWORD=...
INTERNET_BS_API_KEY=...
INTERNET_BS_API_PASSWORD=...
BRAMBLEWATCH_HOST=bramblewatch.example.com
BRAMBLEWATCH_ZONE=example.com
# optional: BRAMBLEWATCH_ACME_EMAIL=you@example.com
```

internet.bs API access needs the dedicated API password (Account → Account
Security → Change API password) and the machine's current public IPv4 in the API
allowed IP list (My Account → My Profile → Reseller Settings).
`BRAMBLEWATCH_ZONE` is the internet.bs domain that contains the hostname.

Run `node server.mjs --https` (or `node server.mjs --https bramblewatch.example.com --zone example.com`).
Like `--lan`, HTTPS exposure requires `BRAMBLEWATCH_PASSWORD`. On startup, the
server:

- detects this network's public IPv4 (override with `BRAMBLEWATCH_PUBLIC_IP`) and
  creates or updates the host's A record through internet.bs, then rechecks it
  every 15 minutes;
- requests a Let's Encrypt certificate for the hostname with a DNS-01 challenge
  (`_acme-challenge.<host>` TXT record), stores the account key and certificate
  under the git-ignored `.certs/` directory, and renews it when fewer than 30
  days remain (checked every 6 hours). No inbound port is needed for issuance or
  renewal;
- listens on all interfaces at HTTPS port 8443 by default (`PORT=443` or another
  value changes it) and prints the URL to open. Forward that port from your router
  to use `https://bramblewatch.example.com` without a port.

Add `--staging` to use Let's Encrypt's staging directory for a dry run (staging
certificates are not trusted by browsers). `BRAMBLEWATCH_ACME_DIRECTORY`,
`BRAMBLEWATCH_CERTS`, `BRAMBLEWATCH_DNS_TTL`, `BRAMBLEWATCH_IP_SYNC_MS` and
`BRAMBLEWATCH_CERT_CHECK_MS` override the other defaults. Existing valid
certificates are reused without contacting Let's Encrypt.

## Runs and modes

Runs are persistent and independent. The server keeps each run's party,
campaign records, unlocked destinations, suspended attempts and current
encounter state in `.bramblewatch-state.json`. The lobby creates, continues,
renames and deletes runs, shows connected players, AI companions and reserved
seats, and opens a waiting room before play. A run simulates only while at least
one player is in it and the room has started it; refreshing keeps the seat,
and a restarted server waits for the first player to reconnect before resuming.

The **campaign map** is the new continuous route: one saved campaign belongs to
the group, every destination owns an isolated local board, briefing, result and
record, and the map overview has no walking, construction or background
simulation. The campaign cutover is staged behind the development-only
`BRAMBLEWATCH_PARTY_MAP=1` switch with separate state until the final launch
review; without it the server keeps the existing format 4 flow. The map route
is owned by [public/campaign.js](public/campaign.js); pacing and world data live
in [config/progression.json](config/progression.json) and
[config/worlds.json](config/worlds.json).

The existing **Journey** connected route remains available for current legacy
saves and the default release until launch: it follows the campaign route from
the selected world, keeps standing towers behind as garrisons and persists
discoveries, heroes, items and buffs. Format 4 saves convert through the single
predecessor converter when the cutover loads them, preserving an untouched
`.v4.bak`; new campaign destinations do not create or depend on connected
boards.
- **Endless** starts any selectable world directly and repeats its defense or
  battle with carryover and escalating cycles.
- **Maul War** is an optional duel: each side builds a maze, buys hostile groups
  with shared gold and sends them through the opposing maze. Orders lock every
  15 seconds, income compounds from locked sends, and an AI captain uses the same
  public view and command limits. A compact German send strip shows both sides'
  lives, income, queue slots and outgoing group results, with a one-click enemy
  maze view. Co-op shares one budget and queue. Later siege units remain deferred.
- **Timberwatch** is the first-person Rifleman ticket battle and also has a
  practice entry. Builders use the Foreman or Engineer style in worlds whose
  config enables building; Blueprint enables painting, layouts and construction
  robots.

Full rules, role differences, German instructions and the live key bindings are
in the in-game **How to play** guide and Menu. Design decisions live in
[docs/design](docs/design/README.md); the
[per-player building-slots contract](docs/design/building-slots.md) owns the gold
panel and shared-limit rules.

## Controls

Bramblewatch uses a desktop mouse and keyboard; every role's bindings can be
rebound in the Menu. Right-click issues movement or attacks, the visible role
button or deployment shortcut changes character, and the Menu pauses for
everyone, changes settings or opens How to play. **Space** centers the camera
on your character and keeps following its movement; press **Space** again to
release it. **Ctrl+C** cycles the hero HUD between Combat and Vitals; hold **Tab**
for a quick stats glance and press **O** to pin it. Builders have a free camera
with cursor confinement and edge
scrolling; Riflemen enter first person, capture the mouse on deployment and can
use optional fullscreen Keyboard Lock. Both builders walk to nearby sites, while
Engineer robots can start several nearby plans in parallel. Friendly fire,
exploration trails, items and multiplayer roles follow the rules described in
the in-game guide and their design notes. Standard TD maps send invisible
Shades every 8th round; the Eye Tower reveals them for nearby towers, and
`-invis` in chat lists their rounds.

## Development

Start with the [development index](docs/development.md) for task → source →
tests, simulation contracts and browser checks. Content lives in
[config/README.md](config/README.md); validate edits with `node catalog.mjs`.
Balance expectations and commands are in
[balance simulation](docs/balance-simulation.md). Read
[contributing](docs/contributing.md) before adding content or branches, and
browse [future ideas and design notes](docs/design/README.md). Keep developer
prose in English and out of synced gameplay copy; numeric tuning belongs in
configuration and tests.
