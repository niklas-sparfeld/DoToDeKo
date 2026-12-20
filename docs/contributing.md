# Adding to Bramblewatch

Bramblewatch is meant to grow from many hands, but additions must fit beside what is already there. These guardrails apply to humans and agents alike. When a request conflicts with them, do not quietly bend the existing game to make it fit: name the conflict and suggest a later land, a new branch from Camp, or a design note in `docs/design/`.

## Platform: desktop first, mobile out of scope

Bramblewatch is a desktop mouse-and-keyboard game. Mobile, touchscreens, touch
gestures, on-screen controls, safe areas and narrow mobile layouts are out of
scope. Do not add mobile-specific code, styles, documentation or tests, and do
not require mobile or narrow-layout checks.

## Progression: teach one thing at a time

- The opening lands are deliberately simple. Do not add enemies, towers, skills, resources or objectives to lands that already teach the basics. New elements come later, one per land.
- Each land has one idea. Introduce it in a safe planning beat, let the player use it, then combine it with earlier ideas. Complexity comes from combining known pieces, not from piling on new ones.
- New mechanics arrive after their prerequisites are unlocked. If a feature needs towers the player does not have yet, or heroes before the Sunken Road, move it later or gate it with the journal unlocks.
- The journal columns `towers`, `levels`, `scale` and `characters` are the pacing contract. Raise them as the road advances; do not raise them early to show off a new toy.
- When changing an existing land, ask whether the change teaches something better than before. Rebalances need a reason and updated tests and balance baselines.

## Story: one trunk, many branches

- Camp and Timberwatch are the branching point. New arcs leave from a door or road at Camp, with their own save version and progress. Existing routes (Sunken Road → Timberwatch → The last light) stay playable unchanged.
- Add a branch instead of rewriting someone else's. Share the keep, heroes, tower plans, exploration finds, gold rules and journal voice; do not overwrite another branch's lands, rewards or ending.
- Branches are independent: no branch requires another branch's reward. Crossovers happen later by agreement once both sides exist. A gate may hint at the other road but must not depend on it.
- Between outings, return to Camp. Remember progress separately per road; a failed outing leaves the other doors open.
- Write new branches as design notes in `docs/design/` first. They become playable only when they enter the journal and the route.

## Lore

- Fit new content roughly into the existing [lore](lore.md). Extend it rather than contradict it.
- Write journal entries in the expedition leader's first person: let the reader notice a physical detail before the leader understands it. Keep the practical instruction in the hint.
- When adding or changing story, update `docs/lore.md` and `config/journal.json` in the same change. Keep day numbers, sites and story order consistent.
- Use the open questions in `docs/lore.md`. Answering one records when and where the party learns it and updates the list; new mysteries join the list.
- The old knowledge belongs to the whole expedition: discoveries should feel found, copied or learned from the Wardens, not like modern technology dropped into the forest.
- Proposed locations, buildings and twists stay in design notes until they are part of the story.

## Mechanics and content

- Prefer JSON catalog edits (towers, enemies, waves, skills, terrain) over new code. New mechanics need simulation code and tests.
- One new mechanic per change where possible. Add a second concrete example before generalizing a system.
- Check how a change plays with the unlocks available at that land. Do not make earlier lands harder or new lands trivial by leaning on late-game tools.
- Keep the catalog and tests green: `node catalog.mjs`, then `node --test`. Run the quick balance suite after balance or pacing changes.
- Preserve old saves: version new routes and keep old endless Journeys and standalone modes working.

## Checklist for content and story changes

- [ ] It sits at the right point in progression: one new thing, introduced before it is combined.
- [ ] Lore and journal are updated together; any answered question is recorded on the open-question list.
- [ ] It adds or extends a branch from Camp without overwriting other branches, and no branch requires another branch's reward.
- [ ] Old routes, saves and tests still pass; balance changes are reviewed.
- [ ] Anything that does not fit yet lives in `docs/design/` as a proposal.
