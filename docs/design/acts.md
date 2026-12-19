# Chapters, Acts and the roads from Camp

Campaign structure for writers and designers. Act I has a fixed ending. Chapter names, later routes and biomes below are working ideas. The [lore](../lore.md) and [journal](../../config/journal.json) remain the record of what has happened.

## How much story fits in each part?

| Scale | What holds it together | When it ends |
| --- | --- | --- |
| Chapter | A broad mystery and a region whose people have a stake in it | The expedition's understanding of the world changes enough to carry the story elsewhere |
| Act | A playable expedition with its own immediate goal and rules for defending land | The party resolves the local crisis and can regroup at Camp |
| World | One stretch of road with its own tactical objective | The party secures that location |
| Wave or encounter stage | One attempt, push or timed challenge inside a world | The local objective advances or the party tries again |

Use Chapters as an editorial grouping above Acts. Introduce a new one when both the setting and the story warrant it. A snowy pass in the forest can stay in the forest chapter. A different gold rule can justify a new Act without a new Chapter. Avoid adding chapter selection, save dependencies or a new numerical progression system until a second Chapter exists.

## Chapter I · The Forgotten Watch

Grandmother used to count the lights. Why did they all go out together, and who survived the night?

**Act I runs from the first Watchtower in the Ravine through the defeat of the Snuffer at The Blind End.** The first visit to Timberwatch is the midpoint. The party is still following the same alarm.

| Movement within Act I | What changes for the party |
| --- | --- |
| Ravine → Mosswood Pass → Old Foundry | Builders reconstruct the Wardens' craft from drawings, a lens and iron fittings. |
| Sunken Road → Timberwatch | The names on the forge become companions. The party finds Bram's father at the bell rope. |
| Rime Cut → Halyards → Ferry Bell → Lamp House | The party follows the machinery behind the alarm, combining familiar defenses with field objectives. |
| The Blind End | The first boss falls. Freeing the bar explains how the watchfires went dark and opens both refuge roads. Who taught the raiders to do it remains unknown. |

The return to Timberwatch on day 37 is the transition to the hub. It costs no additional victory. The party can look back at the defenses it restored. See the [Act I implementation brief](act-i-economy.md) for what happens to those towers.

## After the boss

Every later Act starts from Camp. A player should be able to describe the trip before committing. Where are we going, whom are we helping, what happens to our defenses and supplies, and how do we get back?

- **West, Glasswright’s Row.** Grandmother's yellow window is visible. A future Act could follow the search for the families who stayed behind. Defending several inhabited streets would give old towers a reason to fight again.
- **East, Reed Beds.** The old evacuation road lies open. A future Act could follow the missing evacuees. Decide which defenses the party can carry as the water rises.

Those are story hooks. The gates currently support scouting and visits. Neither proposed adventure has been played out in the journal. Keep the two roads independent. The player can take either first, return to Camp and still find the other open. Give sibling Acts names on the map rather than labels implying a compulsory Act II → Act III order.

Give each road a stable identity, version and separate checkpoint when it becomes playable. Entering, failing or finishing one must preserve progress on its siblings. A shared discovery can enrich dialogue but must never supply a required tool that another branch cannot obtain. Keep each Act's treasury and tower obligations on its own road. Establish any exceptions before departure. See [economies for future Acts](finished-worlds.md).

## A possible longer arc

| Chapter idea | Dramatic question | What the landscape might let players do |
| --- | --- | --- |
| I · Forest | Who kept watch, and where did everyone go? | Restore the road, find families and protect escape routes. |
| II · Mountains | Who built the machinery that could close an entire valley? | Hold successive passes above a single refuge. Make altitude and distance matter to reinforcements. |
| III · Underworld | What were the oldest Wardens keeping below the surface? | Choose which shafts to keep supplied while descending beyond the reach of daylight. |

These questions suggest directions without settling the answers in [the open lore questions](../lore.md#questions-still-open). Keep Camp as the point of departure even when a road leads beyond the forest. Decide how the party gets there when writing that road.

## Before adding an Act

Write the departure briefing, one new lesson per world, the final test and the change the player sees back at Camp. Say which mystery the journey answers and which clue survives it. Check the [contribution rules](../contributing.md) before promoting a proposal into lore and first-person journal entries together.

The existing `chapter(g)` in [expedition.js](../../public/expedition.js) indexes journal progress, including the return entry. Leave its meaning intact. These narrative Chapters need no runtime representation yet.
