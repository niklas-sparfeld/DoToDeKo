# World 13 · The Forked Path

Implemented playable outing after The Three Watches · [Quintology and release checks](deep-wood.md) · Requires a Three Watches win ·
[Next world](deep-wood-14.md)

**Decision:** Which attack belongs on this stretch of road? Let players
see a bolt travel down a straight and then build a longer straight for it.

## Build the encounter in order

1. Follow [Adding a world](../add-world.md) for a versioned Camp outing
   after Three Watches. Retain the builder styles, trades, auras, personal
   shares, hearts and live construction. Open adjoining forest clearings
   wide enough for a straight, a hairpin and a second pass beside one tower.
   Include both short and long approaches. Preview the actual route and
   the section in range as the player edits.
2. Extend the four standard level III towers with a single paid, exclusive
   level IV choice. Show both effects and costs together before committing.
   Use the existing upgrade queue, ownership and sale rules. Keep one slot
   and the selected priority. A completed branch lasts until sale. No
   specialist or aura branches. Give enough opening opportunity to try a
   branch before the first demanding mixed group.
3. Implement the attacks below in the tower combat owner. Give each a
   distinct model and effect. Put prices, thresholds and timings in the
   catalog. Compare both paths at equal total spend, including extra towers
   bought with spare gold.
4. Introduce the enemies separately, then mix them. Show the next enemy
   and threatened road before it arrives. Teach targeting with the first
   healer. End with a guarded healer column and a splitter pack approaching
   on different roads. Winning opens Ironwood at Camp.

| Family | First branch | Second branch |
| --- | --- | --- |
| Watchtower | Repeater fires very rapidly at one target | Volley Tower fires at several distinct targets at once |
| Ember | Inferno leaves damaging ground at impact, rewarding repeated traffic | Mortar fires slowly with a large blast, rewarding dense packs |
| Spire | Sharpshooter delivers very heavy individual hits at extreme range | Ballista pierces a line through the selected target, rewarding straight corridors |
| Frost | Deep Freeze periodically stops a group completely | Winterstorm continuously slows enemies inside its radius, rewarding close loops |

Use the existing strongest-slow rule. Bound repeated freezes so a group
can advance. Resolve each pierced enemy once per bolt and respect existing
shot obstruction rules. Show a line through the target on inspection.

## Enemy lessons

| First sighting | Visible behavior | Response to demonstrate |
| --- | --- | --- |
| Splitter | Cracked shell opens on death into fast small runners | Put splash or a second line beyond the kill zone |
| Armored Guard | Plates subtract a flat amount per physical hit, with a positive damage floor | Use heavy shots or magic |
| Healer | A visible pulse restores nearby wounded allies | Focus the healer or burst through the healing |

Spawn children on the parent's valid route, once on death only. Count them
in cleanup. Budget rewards for the whole family. Show armor mitigation and
healing while they happen. Avoid a self-sustaining healer group.

## Target selection

Offer four small controls on aimed attack towers. First selects least path
remaining, Strongest highest current health, Weakest lowest current health,
Support prioritizes healers and later shield bearers. Fall back to First
when support is absent. Resolve ties by remaining route then stable enemy ID.
Keep existing defaults, including Thunder Bell's heavy preference. Let the
choice govern the primary hit only. Hide controls on auras and untargeted
fields. Validate changes on the server and persist them per tower.

## Acceptance

- Exercise every branch, conflicting upgrades, stale orders, mixed selections,
  sale and reconnect. Verify exact costs, models, target ties, fallback,
  aura interaction and no changes to earlier level caps.
- Test splitting at the keep and on the last tick, armor against both damage
  types, healing range, simultaneous deaths and pause/resume during effects.
- On the same seed compare a straight with a bend and a loop. A player
  should be able to predict which branch gains useful hits and see why.
  Check that ordinary towers remain worth building.
- Use the [development index](../development.md) for construction, game,
  towerInfo, enemyInfo, voxel and i18n checks. Complete the linked quintology
  release checklist, including solo and two-player clears.
