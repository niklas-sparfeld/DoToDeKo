# Different economies for different Acts

Future design sketches. [Act I](act-i-economy.md) establishes the first rule players learn and defines the route from the Ravine to Rook at The Blind End; the [contributing guide](../contributing.md) covers how independent roads leave Camp. Its evidence is [below](#what-the-opening-experiment-showed). None of the later road assignments is committed.

## What should the player be thinking about?

A tower can stay on the map, continue to fight and retain resale value. Decide each separately. In Act I the tower stays, its watch ends for gameplay purposes and its gold belongs to that land. Elsewhere, change the answer if it creates a decision worth facing more than once.

| Premise | What still fights? | What crosses the boundary? | What becomes scarce? |
| --- | --- | --- | --- |
| Act I · Restore the watch | The current battlefield | Plans, heroes and discoveries | Useful positions and time on this map |
| Hold one keep | Every line along the road | One treasury, with guaranteed reinforcements | Attention across a long defense |
| Evacuate the valley | The current stand | A standard kit and one veteran tower | Wagon space |
| Defend a district | The district under attack | A mobile reserve | Time to react and refit |
| Restore a supply road | The current battlefield | One selected service | Access to the right kind of help |

## Hold one keep · a mountain pass

*“If they get past the ridge, the bridge still stands. If they get past the bridge, they reach the refuge.”*

Try the [original keep proposal](keep-in-world-1.md) on two connected defenses, then a third. Raiders walk through earlier lines and only the refuge loses hearts. Leave existing towers active. Give each pass its own slots, let the party spend shared gold anywhere and guarantee enough new funds to start a line on arrival. Allow planning refits within each pass. Keep heroes close to the front on respawn.

A player can reinforce the bridge that catches runners or build at the ridge where a hero can hold a group. Record the share of damage dealt at each line, how long the last leak takes to resolve and whether a weak first build makes a later retry hopeless. Reject the design if the best tactic is to ignore the newest pass. Recheck the older draft's numbers against the current catalog.

## Evacuate the valley · a Reed Beds possibility

*“The ferryman can take one tower on the next crossing. Look at the far bank before you load it.”*

Preview the next terrain and wave. Give the party a fresh basic kit at each stop and one movable upgraded tower. The rest remain with the rear guard. Keep the veteran in a dedicated placement slot, freely repositionable in planning with no cash payout. Let the party exchange it for a local tower at the next crossing. Show an affordable default if nothing survives.

Try a tight landing followed by a long straight causeway. Does a party ever trade a costly Ember for a cheaper Spire? If everyone takes the highest resale equivalent, strengthen the terrain differences before adding wagon rules. Ensure a teammate cannot silently scrap the chosen tower.

## Defend a district · a Glasswright’s Row possibility

*“They’re coming back to the glassworks. The watch there can hold until the second bell.”*

Keep two persistent neighborhoods, each with its own gold, towers and free planning refits. Announce one threatened street in advance. Let the party send a single mobile reserve or travel there with a hero. Offer fast travel and a safe planning interval. A missed defense should create a recoverable repair objective.

Try the same alert after a strong and a weak first defense. Measure time spent travelling and how often players change their response. Drop repeat attacks if the party simply repeats its last build or has to babysit both streets.

## Restore a supply road · an underground expedition

*“The lift has room for the surveyors or the repair crew. Which do you need below?”*

Keep local construction budgets. A secured site retires its towers and makes one service available. At each descent choose one service for the next engagement. Surveyors reveal the next shaft before placement. A repair crew restores a damaged gate once. Reoffer the choice on the next descent. Never multiply income by tower count or tower value.

Test whether the chosen service changes placement or only saves clicks. Make the basic fight survivable with either choice. Verify that replaying a site cannot stack services or duplicate rewards.

## Rules for introducing a different economy

Reveal the surprise at Camp and demonstrate it during the first planning phase. Show where a leak ends, who owns a finished tower, what moves and what the next stop guarantees. Keep the promise through the Act.

Try the smallest two-world version first. Compare cautious parties, parties spending every coin and parties selling everything immediately before departure. If liquidation is always best, remove the incentive before adding a bulk sell button. If a rich party can ignore the next map, constrain the resource the premise is about. Record the starting state on retry and test a change of party size.

Do not build a generic economy framework ahead of a second playable case.

## What the opening experiment showed

At commit 52c8976, [slots](../../public/state.js) accumulate to 20, 40 and 60 across the first three lands. [Planning sales](../../public/actions.js) work from anywhere. The [balance bot](../../balance/bot.mjs) normally checks distance before selling, and live companions skip that cleanup. Comparing those defaults alone would miss the choice facing human players.

I ran the standard Journey Rowan jobs from [the scenario matrix](../../balance/scenarios.mjs) on normal, solo, seeds 1–4, stopping on entry to Sunken Road. In a temporary copy of the runner I disabled liquidateOld on every job. Before bot actions I either left towers alone, issued validated sell commands for every older tower in planning, or replaced opening gold once at Mosswood and Foundry with 120 and 160 while retaining towers. I repeated each with bankCap set to zero to model a party eager to spend. The Ravine always started with 80.

| Opening economy | Standard clears | Spend-all clears | Spend-all gold available at Foundry after any sale |
| --- | ---: | ---: | ---: |
| Carry cash, keep towers | 4/4 | 0/4 | 2–8 |
| Carry cash, sell everything | 4/4 | 4/4 | 514–572 |
| Fresh budgets, keep towers | 4/4 | 4/4 | 160 |

The spenders lost all four carry-only runs at the Foundry. With full resale they finished it with 22–29 towers there. With fresh budgets they finished with 12–19 new towers and all five hearts. Standard savers kept the same ending hearts with fresh budgets as with carry-only (5, 3, 5, 5). A full automatic refund removes clicks but still puts more than 500 gold into a world these spenders cleared starting with 160. A minimum grant alone still rewards selling above the floor.

These are 24 short bot runs, testing opening cash only. Existing cumulative slots, possible cross-boundary fire and all current wave rules remained in effect. The override replaced the entire opening balance, including any reveal bonus. No multiplayer, later sites, player enjoyment or full retirement rules were tested. Next repeat with actual local slots and inactive old towers, solo and with mixed parties, including late joins and retries. Track first-wave losses, idle gold, slot shortages, whether upgrades get used and whether anyone feels compelled to clean up. If players miss continuity, try bringing one chosen tower into the next act before adding more currencies.
