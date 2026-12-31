# Adding to Bramblewatch

Bramblewatch is meant to grow from many hands, but additions must fit beside
what is already there. When a request conflicts with these guardrails, do not
quietly bend the existing game to make it fit: name the conflict and suggest a
later land, a new branch from Camp, or a design note in `docs/design/`.

Workflow, platform scope, checks and publishing live in
[AGENTS.md](../AGENTS.md); the task index is in
[development.md](development.md). The continuous campaign map design and its
receipts live in [design/party-map](design/party-map/README.md); the map route
and save contract are described below.

## Progression: teach one thing at a time

- The opening lands are deliberately simple. Do not add enemies, towers, skills,
  resources or objectives to lands that already teach the basics. New elements
  come later, one per land.
- Each land has one idea. Introduce it in a safe planning beat, let the player
  use it, then combine it with earlier ideas. Complexity comes from combining
  known pieces, not from piling on new ones.
- New mechanics arrive after their prerequisites are unlocked. Gate features
  with mechanical unlocks in [progression data](../config/progression.json)
  rather than narrative checks; move a feature later when its prerequisites do
  not exist yet.
- The progression pacing columns are the contract. Raise them as the road
  advances; do not raise them early to show off a new toy.
- When changing an existing land, ask whether the change teaches something
  better than before. Rebalances need a reason and updated tests and balance
  baselines.

## Routes: one campaign map

- One saved campaign belongs to the whole group across an evening. The map
  route in `public/campaign.js` owns stable destination IDs, prerequisites,
  roads, recommendations and the one-time Timberwatch optional-road reveal.
  Every playable land is a destination with its own local board, introduction,
  result and record; the overview is boardless and never ticks.
- Gameplay stays inside the current destination, including Timberwatch and
  intra-world movement. Do not generate hidden predecessor sectors, carry
  towers between destinations or add connected Camp travel to new content.
  Launching, failing, suspending, resuming, retrying and replaying happen
  through campaign commands and stored attempts.
- Optional roads (Maul War, Endless, Sprengplatz, Feldstellung) share the
  Timberwatch unlock but never gate main progress. Practice and survival
  results never advance the campaign or invent victories.
- The connected Journey expansion, gate walking, garrison transition and
  nested parent snapshots are intentionally retained only for existing legacy
  saves, the default release while the cutover remains behind
  `BRAMBLEWATCH_PARTY_MAP=1`, tests and balance fixtures. The format 4 -> 5
  converter flattens legacy runs and parked forests into campaign runs with a
  scoped `compatibility: "legacy"` reader; new board creation must not use
  those paths.
- Legacy format 4 files keep loading directly while the development switch is
  off. With the switch on, startup validates and converts every run and nested
  checkpoint, writes an untouched `.v4.bak` and atomically replaces the file
  with format 5. Reject corrupt, partial, older than 4 or future envelopes;
  never reset or downgrade them.
- Write new branches as design notes in `docs/design/` first. They become
  playable only when they enter the campaign destination catalog and
  progression data.

## Instructions and text

- Where players need guidance, use short practical instructions in German. Do
  not add narrative or fictional prose. Keep developer prose in English.

## Mechanics and content

- Prefer JSON catalog edits (towers, enemies, waves, skills, terrain) over new
  code. New mechanics need simulation code and tests.
- One new mechanic per change where possible. Add a second concrete example
  before generalizing a system.
- Check how a change plays with the unlocks available at that land. Do not make
  earlier lands harder or new lands trivial by leaning on late-game tools.
- Preserve old saves: keep campaign facts, seats, difficulty, character
  progress, unlocks and unfinished attempts when adding destinations or fields.
  Keep the current save envelope and its one predecessor converter; normalize
  older copied game shapes on load instead of adding per-version readers.
  Records are earned only from route evidence or a real encounter outcome.
- Validate content with `node catalog.mjs`, run the focused tests and regular publication
  checks with `node tools/check.mjs`, and follow
  [balance simulation](balance-simulation.md) for pacing or balance changes.
