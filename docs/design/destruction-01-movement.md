# 01 · Terrain movement

[Destructible worlds](destruction.md) · Integrated. Original scope follows. Paths below are relative to the repository root or public/.

Start independently. Own navigation.js, pathing.js, camp.js movement and
voxel-world.js moveBody. Use authored height fixtures and existing topAt.
Leave the range, projectiles, terrain mutation, ray ownership and production
world selection alone. No destruction dependency.

1. Define a pure crossing calculation returning blocked or extra distance
   from a profile and signed integer voxel delta. Test it before integrating.
2. Apply it to swept movement and path costs. Make the profile an optional
   input so an absent profile follows the unchanged legacy path.
3. Exercise real travel on an opt-in fixture. Supply a directed edge query
   for 04 and bounded integer movement debt validation for the range owner.
   Keep the runtime selection disabled until the integration step.

## Height changes and movement classes

Use the same rule for a natural ledge, a step at a doorway and a crater rim.
**Passability belongs to a crossing in a direction for a particular unit.**
A deep trench can be easy to walk along, impossible to climb out of at one
end and accessible by a staircase at the other. Flat ground inside it costs
normal movement. Store heights, never slow or blocked flags on a tile.

### Shared rule

Start with two concrete consumers, the Rifleman in the range and the overhead
walker in navigation tests. Define a movement profile per class. A unit can
select a different profile by ID when authored. Keep the resolved profile
stable for a movement segment. Use existing body radius, height and stance
for clearance. Add four nonnegative integer parameters with the following
meaning.

| Field | Meaning |
| --- | --- |
| maxUp | Largest single rise the unit can walk up, in voxels |
| maxDown | Largest single drop the unit can walk down, in voxels |
| upCost | Extra movement distance per voxel climbed, in thousandths of a tile |
| downCost | Extra movement distance per voxel descended, in the same units |

In a pure helper shared by navigation and movement, take the signed difference
between successive supported floor heights in integer voxels. For positive
differences use maxUp and upCost, for negative use maxDown and downCost.
Reject a magnitude **greater** than the relevant limit. Otherwise charge
absolute magnitude times directional cost **once** in addition to horizontal
distance. Flat steps add zero. Do not treat small rises as one large cliff
or cancel a rise against the next drop.

Illustrative fixture only. With maxUp 4, maxDown 6, upCost 100 and downCost
50, a one-tile crossing up four costs 1,400 instead of 1,000. Coming back
costs 1,200. A five-voxel ledge permits descent only. A second class with
maxUp 6 can climb it. Two three-voxel stairs are walkable for both if each
landing supports the body. Tune the range separately from these test values.

### Movement and path agreement

- In public/voxel-world.js and camp.js use the same profile for grounded
  step reach and downward snapping. Today moveBody and the landing check
  have separate thresholds. Sweep the actual footprint and check ceilings
  before accepting a new support height. Compare successive contact heights,
  including intermediate surfaces, even if a tick crosses several boundaries.
  Count one transition when the support changes, never per foot sample, axis
  probe, failed move or frame spent touching a ledge.
- Spend horizontal movement budget plus the step cost. For continuous input
  consume remaining budget on a successful crossing and carry any unpaid
  distance into subsequent ticks before further horizontal travel. Persist
  that remainder for replay and reconnect. Pay it down even if input stops.
  Do not freeze gravity or accumulate credit while idle. Block only the
  offending direction and allow sliding. Jumping uses existing airborne
  clearance and landing rules. A walk limit is not an invisible wall in
  midair. Forced falls when support disappears still use gravity.
- For public/navigation.js and pathing.js use the same ordered transitions
  for swept edges, route previews, shortcuts and actual travel. Add their
  cost to the existing integer cardinal or diagonal distance. In buildRoute,
  visit(i, n, length) expands backwards from the goal, so evaluate **n → i**.
  Check both sides of diagonal corners for legal clearance without charging
  both alternative paths. Key cached routes and obstacle projections by
  relevant profile and geometry revision. Invalidate affected neighbors too.
  Verify that a longer flat detour wins when it takes less time.
- Keep existing worlds on their current movement behavior. An authored world
  can enable step costs independently of excavation. In future TD worlds
  keep g.next for the default raider profile and derive separate routes only
  for distinct movement profiles in use. Validate every required entry,
  walker and moving destination to the keep for its own class before edits
  or construction. Do not change global walker clearance for the experiment.

## Acceptance

**Authored steps.** Test both classes at, below and above each limit,
asymmetric costs, a narrow ridge, stairs, diagonal corners, headroom,
jumping, sliding, saved movement debt and a faster detour. Compare planned
and measured travel time within one simulation tick. Verify legacy movement
in navigation, traversal, camp and journey tests.

Repeat crossings at different speeds and confirm costs do not depend on
frame rate or split axis probes. Reload mid-crossing and compare the next
ticks with uninterrupted play. Include a world with no profile selected.

## Implemented contracts

- `public/movement.js`: pure `crossing(profile, deltaVoxels)` returns `null`
  when blocked or the extra distance in thousandths of a tile;
  `validMovementProfile`, `resolveMovementProfile`, `validMovementDebt`,
  `normalizeMovementDebt` and `movementDebtLimit` cover resolution and bounded
  persisted remainders.
- `public/navigation.js`: `directedEdge(g, from, to, profile, options)` returns
  `null` or the extra cost for one adjacent crossing. `options.body` selects
  the footprint; `options.open`/`options.edges` add live clearance and corner
  checks without charging side alternatives.
- `public/voxel-world.js`: `moveBody` accepts an optional profile and `{ budget }`
  and persists `body.moveDebt`; `surfaceFloor`, `headroomClear` and
  `traceMovement` expose the shared floor sampling and ordered transitions.
  Pass the actor's standing stride as `budget` when continuous input is idle so
  saved debt still settles without accumulating idle credit.
- `public/pathing.js`: `routeFor` accepts `{ profile }`; `walkRoute` and
  `playerRoute` accept `{ profile }` or a profile as their final argument.
- A profile can come from `g.movementProfile`, from
  `g.movementProfiles[id]` via `g.movementProfileId`, or per actor via
  `movementProfile`/`movementProfileId`. The Sprengplatz range selects its
  Rifleman profile through its versioned movement permission; other worlds
  remain unselected unless they opt in.
- Focused coverage lives in `terrain-movement.test.mjs`.

## Verification

Run the focused checks from the repository root, then the full suite.
Follow [development](../development.md) for desktop and multiplayer checks.
Keep simulation deterministic at 20 Hz and preserve existing worlds and saves.

```sh
mise x node@24.20.0 -- node --test terrain-movement.test.mjs navigation.test.mjs traversal.test.mjs camp.test.mjs journey.test.mjs
mise x node@24.20.0 -- node tools/check.mjs
```
