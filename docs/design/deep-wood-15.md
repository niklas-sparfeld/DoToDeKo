# World 15 · The Gathering Storm

Implemented playable outing after The Ironwood · [Quintology and release checks](deep-wood.md) · Requires [World 14](deep-wood-14.md)

**Decision:** Where should we spend the next grant, knowing exactly what
will return but only guessing what will join it? Keep the Mechabellum-style
simultaneous commitment inside a cooperative maze defense.

## Build the battlefield first

Follow [Adding a world](../add-world.md) for a versioned Camp outing. Keep
both builder styles, trades, branches, priorities, combined weapons, shared
gold, personal shares and hearts. Give the enemy a visible deployment strip
across a broad forest edge. Place real unit models in ranks behind distinct
entry tiles. Keep the strip clear of construction and outside combat.

Separate left, center and right approaches with natural terrain long enough
to reward different defenses. Leave substantial open space for deliberate
merges and long detours. Reserve and validate every possible entry from the
start so placement never hints at a hidden addition. Inspect a visible group
to see its type, count, abilities, entry, marching order and current route.
Update routes after edits. Preserve order and spacing at release without
teleporting the formation into one tile.

Prototype with the same army on two flanks. Moving runners from left to right
should change where a player wants splash damage. Reject maps where a single
central cluster covers every approach just as well as a tailored maze.

## Round contract

1. **Inspect.** Begin with a small visible starting army. In later rounds
   restore every previously deployed group at full health in its original
   position, including groups killed or leaked. Show the round number and
   known army. The player's maze, spending and remaining hearts persist.
2. **Plan.** Allow untimed construction, changes of priority, sales,
   combinations and dismantling. Grant a finite round budget once. Advance
   construction without passive gold farming or combat. Keep a visible
   ready state per seat. Bots use only public information.
3. **Commit.** For the first trial require all active seats ready and all
   construction settled. Edits clear readiness. Resolve pending proposals
   before locking. Handle takeover without trapping a disconnected team.
   Atomically close orders before revealing anything.
4. **Reveal.** Add this round's secret groups to the displayed formation.
   Highlight newcomers briefly at their actual positions. Allow inspection
   but no changes. Do not move or replace known groups.
5. **Fight.** Release the whole augmented army automatically. Reject build,
   sale, move, upgrade, targeting, combination and queued edits on the
   server through cleanup. Keep inspection, camera and pause available.
6. **Resolve.** Count all live offspring before ending combat. Lose at zero
   hearts. Otherwise carry the augmented deployment roster into planning.
   Preserve no combat damage, temporary effects or summoned offspring in
   that roster. On the final round require the boss dead and the field
   cleared with hearts remaining. Trial a fatal boss leak.

## First reinforcement schedule

Start with ordinary infantry. Each row **adds** to everything already seen.
Use a seeded choice of positions and group mixes within authored limits.
The table is a first playtest script. Keep final tuning in wave data.

| Round | New deployment | Pressure to observe |
| --- | --- | --- |
| 1 | More infantry on two flanks | Establish the recurring army |
| 2 | Runners on one flank | Fast cleanup |
| 3 | Central armored guards | Heavy hits |
| 4 | Healers behind guards | Support priority |
| 5 | Splitters on the opposite flank | Second line |
| 6 | Shield bearers among infantry | Protected packs |
| 7 | Broodmothers | Early damage |
| 8 | Colossi | Sustained fire |
| 9 | Elite mixed groups on a weakly reinforced approach in the script | Reserve coverage |
| 10 | One giant boss among the entire returning army | Survive the combined escort |

Announce the final boss round in advance. Keep its exact deployment secret.
Give it one visible effect, a protective aura for nearby troops using the
shield rule without stacking. Arrange earlier ranks ahead, alongside and
behind it and keep escorts close long enough for the aura to matter.
No invulnerability phases or side objectives.

## State, fairness and acceptance

- Separate permanent deployment records from transient combat entities.
  Give groups stable IDs, entries, offsets and ranks. Generate additions
  independently of player orders. Keep unrevealed data and any seed that
  would disclose it server-side. Inspect actual network snapshots, previews,
  reconnect payloads and bot inputs before commitment.
- Save round, phase, army, private schedule state, grants, readiness and
  live combat progress. Resume each phase without duplicating money, units
  or reveals. Retry the same seed. Vary fresh outings. Test repeated ready
  clicks, late commands, simultaneous edits, takeover and pause across reveal.
- Compare every round's visible roster to the previous deployment, including
  leaks. Verify each revealed position against its spawn and route. Test
  offspring exclusion, boss leak, boss death with escorts alive and a lethal
  last leak. Profile the full final army on desktop and at 20 Hz.
- Demonstrate a survivable first encounter with each surprise using only
  visible information. Compare a generic central defense with flank-specific
  builds on held-out seeds. If a hidden group routinely ends a healthy run
  immediately, reduce its first appearance before weakening the returning army.
- Use the [development index](../development.md) for navigation, construction,
  server-runs, persistence, roster and voxel checks. Complete the linked
  quintology release checklist with two clients observing the same reveal.
