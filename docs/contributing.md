# Adding to Bramblewatch

Bramblewatch is meant to grow from many hands, but additions must fit beside
what is already there. When a request conflicts with these guardrails, do not
quietly bend the existing game to make it fit: name the conflict and suggest a
later land, a new branch from Camp, or a design note in `docs/design/`.

Workflow, platform scope, checks and publishing live in
[AGENTS.md](../AGENTS.md); the task index is in
[development.md](development.md).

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

## Routes: one trunk, many branches

- Camp and Timberwatch are the branching point. New routes leave from a door or
  road at Camp, with their own save version and progress. Existing routes stay
  playable unchanged. Keep Camp as the point of departure even when a road leads
  beyond the forest.
- Add a branch instead of rewriting someone else's. Share the keep, heroes,
  tower plans, exploration finds and gold rules; do not overwrite another
  branch's lands, rewards or ending.
- Branches are independent: no branch requires another branch's reward.
  Crossovers happen later by agreement once both sides exist. A gate may hint
  at the other road but must not depend on it. A shared discovery may guide a
  road but must never supply a required tool that another branch cannot obtain.
- Between outings, return to Camp. Remember progress and each road's treasury
  and tower rules separately; a failed outing leaves the other doors open. Give
  each road a stable identity, version and separate checkpoint so entering,
  failing or finishing one preserves progress on its siblings.
- Give sibling Acts names on the map rather than labels implying a compulsory
  order.
- Write new branches as design notes in `docs/design/` first. They become
  playable only when they enter the route and progression data.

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
- Preserve old saves: version new routes and keep older routes, endless
  Journeys and standalone modes working. Keep the current save envelope and one
  predecessor converter; normalize older game shapes on load instead of adding
  per-version readers.
- Validate content with `node catalog.mjs`, run the focused tests and regular publication
  checks with `node tools/check.mjs`, and follow
  [balance simulation](balance-simulation.md) for pacing or balance changes.
