# World 14 · The Ironwood

Implemented playable outing after The Forked Path · [Quintology and release checks](deep-wood.md) · Requires [World 13](deep-wood-13.md) ·
[Next world](deep-wood-15.md)

**Decision:** Is one powerful weapon at this bend worth giving up two
attacks and two local auras? Give partners a reason to reserve adjacent
squares and a reason to decline a combination.

## Recipes

Combine four completed, active trade buildings in a contiguous 2×2 square.
Each trade supplies its specialist and its aura. Any arrangement works.

| Weapon | Four components | Result |
| --- | --- | --- |
| Thorn Battery | Briar Patch, Knot Post, Skipping Bow, Fletching Rack | A barrage pins groups in the firing zone |
| Storm Battery | Skipping Bow, Fletching Rack, Thunder Bell, Resonator | Lightning jumps through a dense formation |
| Earthshaker | Thunder Bell, Resonator, Briar Patch, Knot Post | Repeated radial shockwaves damage and briefly stun nearby enemies |

No ordinary tower ingredients, retained component auras or further upgrades.
Make Thorn Battery useful on a long approach, Storm Battery at a convergence
and Earthshaker inside a tight loop. Show reach from the center of the square.

## Implementation order

1. Follow [Adding a world](../add-world.md) for a versioned Camp outing.
   Preserve World 13's branches, priorities, automatic combat, hearts and
   live construction. Widen the forest floor with several viable 2×2 sites
   per approach. Let players build a longer detour around each footprint.
   Offer a safe planning example with enough gold and slots to complete it.
2. Start with one recipe. Extend trade inspection and placement previews
   to show missing pieces, owners, lost aura coverage, resulting reach and
   additional gold. Highlight the exact square when recipes overlap.
   Let teammates mark the intended square before spending.
3. For the first solo trial, let a lone builder select any recipe and place
   its missing trade components as a single paid construction order tied
   to that square. Queue all missing pieces, including their own if needed.
   Reserve their normal costs, slots and combination fee. Automatically
   combine on completion. Keep borrowed parts inactive outside the weapon,
   including after dismantling, available for recombination or sale. Show
   this before purchase. Preserve the chosen trade. Do not require a bot.
   Duplicate teams can still win with separate towers.
4. For shared squares, propose the combination to the other owners.
   Require every affected owner's agreement before spending. Bots may
   approve valid affordable proposals. Revalidate ownership, active pieces,
   price, treasury and phase together on commit. Cancel stale proposals
   after edits or seat changes. Charge once. Use the same agreement for
   dismantling. A teammate cannot sell someone else's component.
5. Keep all four occupied tiles and their individual slot owners under
   one weapon. Disable component attacks and auras together. Recompute
   neighboring bonuses once, applying each eligible external aura once.
   Disallow partial sale, move or upgrade while combined. In planning,
   restore the original buildings in place without refunding the fee or
   resetting cooldowns for free shots. Preserve the group across saves,
   takeover and reconnect. Follow [building slots](building-slots.md).
6. Add the other recipes and tune against equal-cost separate towers.
   Introduce one new enemy at a time, then mix formations. Open World 15
   on victory. Reuse these rules there during planning only.

## Formation lessons

| Enemy | Readable behavior | Player response |
| --- | --- | --- |
| Shield Bearer | A visible field reduces damage to nearby allies while alive | Use Support to remove it first |
| Broodmother | Releases small runners at intervals while moving | Kill early and leave cleanup coverage |
| Colossus | Huge, slow and less affected by control | Sustain heavy fire over a long route |

Avoid stacking shield loops. Stop spawning on death or exit, cap offspring
per parent and include living offspring in cleanup. Keep Colossi on ordinary
paths despite their scale. Compare the same Colossus escorted by healers
and by splitters. Change the escort while holding the road constant.

## Acceptance

- Test every recipe and permutation, overlapping squares, missing and queued
  parts, simultaneous commits, refusal, cancellation, insufficient gold,
  invalid commands, reload mid-build and dismantling. Verify both counters
  and the four component slot records before and after each operation.
- Demonstrate every recipe solo with each trade. Test two humans jointly
  building, declining and dismantling, plus bot takeover and duplicate picks.
  Inspect cooldowns, aura loss, route stability and borrowed-piece restrictions.
- Compare grouped and separate defenses at equal spend. Find a map position
  where each wins. Verify shield removal, spawn bounds, control resistance
  and final cleanup in deterministic combat tests.
- Use the [development index](../development.md) for construction, blueprint,
  journey-orders, roster, towerInfo and voxel checks. Complete the linked
  quintology release checklist.
