# What happens to a finished world?

Design proposal for Journey. No rules changed. Assumes Act I runs from the Ravine through the return to Timberwatch after The Blind End. If the first visit to Timberwatch ends the act, the same opening recommendation stands.

## Act I — leave the watchfires burning

A party should be able to spend its last ten gold saving a bend, then be glad to see that Watchtower on the way home. Today it can sell the tower in the next planning phase for all ten gold and a slot. Another builder can make that decision for everyone. Even a player who never needs the money has a reason to dismantle the road.

**Give each battlefield its own shared construction budget. Leave the defenses in the world.** The expedition takes the plans, the knowledge of how to use them, its heroes, gear, discoveries and remaining hearts. The people holding the road keep the towers and supplies. Let players see their actual layouts and inspect who built them. Light the watchfires along the overview as the party advances. That answers the opening journal's memory of all the lights going out.

- Show the rule before the first purchase. “Gold is for this land. Your towers stay here. Mosswood supplies 120 gold.” At reveal show the previous layout, then the new allowance. No cleanup prompt or extra currency.
- Within a land keep today's shared spending, planning refunds and combat penalties. On departure lock that land's purchases and unspent balance together. No sale, upgrade, new construction or slot charge back there. A sale just before departure changes nothing about the next budget. A percentage refund on standing towers would reward selling first.
- Keep old towers visible and the road traversable. Exclude them from the next battle, including shots across the boundary. Check for blocked exploration paths and shots through old structures. Preserve fixed devices and lane structures separately. Apply the transition once before saving the reveal checkpoint. Retries restore that opening, including any bonus, without paying twice.
- Keep trail coins useful even on a late visit. Award them to the active treasury, with finds during a non-spending encounter held for the next funded land. Apply Prospector bonuses after setting the allowance. Preview this exception and test late finds before changing cache rewards. Avoid making a hidden cache necessary to win.
- Accept that players may spend every last coin before leaving. Watch for pointless building after victory and for a final wave whose bounty buys nothing. Close construction on completion. If the last payout feels hollow, move that income earlier or replace the payout with a celebration of the completed defense. Avoid paying for the number or value of towers left.

### Where to start testing

| Land | Opening proposal | What the party should get to decide |
| --- | --- | --- |
| Ravine | Keep 80 gold and 20 party slots | Eight Watchtowers or five Embers, or a mix |
| Mosswood | Try 120 and 20 local slots | Five level II Spires cost 120. How much coverage is worth trading for height? |
| Foundry | Try 160 and 20 local slots | Four level III Spires cost 152. Which bends deserve reinforcement? |
| Sunken Road | Try 60 and two usable slots for the two pads | Two level II Spires leave 12 for two repairs. Test access when only one person builds. |
| Timberwatch | Suspend construction and spending | Focus on flags. Neither the length of the siege nor the ticket fight finances Rime Cut. |
| Rime Cut through Blind End | Price each defense independently. Start tests at the existing 60 floor and compare with 160. Give Ferry Bell its siege pads. | Check Frost plus Ember, barricades, ferry escort, shutters and the final ring separately. Keep the same budget through all stages of one site. |

Keep the party total independent of the number of seats initially. Share local slots among active builders so a hero taking a seat cannot strand half the allowance. Never remove towers when roles change. Test contention and griefing. The current zero **increments** on siege worlds cannot become zero local limits. Preserve legacy saves and Endless rules. Try the opening on a versioned test route before touching the rest.

## Other acts can make different promises

Choose together where a leak ends, what stays active, what travels and what limits growth. Tell the party at the act entrance, before it spends. Surprise players with the next road's premise and give them a chance to plan around it.

| Act premise | Defense and economy | A decision worth making | Main risk and safeguard |
| --- | --- | --- | --- |
| Hold one keep | Two or three connected TD lands, one keep, all lines active. Local slots, a shared purse and limited reinforcements each reveal. | Upgrade a proven bend or stop the new threat early? | Long cleanup and weak checkpoints. Limit the route, guarantee a viable frontline grant and measure where kills happen. |
| Evacuate a valley | Only the current stand fights. Automatically pack a fixed kit between stops. Bring one chosen veteran tower with its upgrades. Leave the rest as garrisons. | Which tower earns the wagon space on the next terrain? | Always taking the most expensive tower. Preview terrain, restrict resale and offer a viable default kit. |
| Defend a district | A few persistent sites, one announced counterattack at a time. Site budgets stay local. One mobile reserve and free planning refits at the threatened site. | Send the hero back or trust the old maze? | Busywork and surprise losses. Give warning, quick travel and a recovery path. |
| Restore a supply road | Old defenses retire. Each secured site offers one bounded service such as a repair or a scout reveal for the next battle. Fresh local gold. | Which support will help this particular plan? | Farming and compounding leads. One service active, independent of tower spend, no recurring gold per tower. |

The [one-keep draft](keep-in-world-1.md) is strongest on a deliberately short road. Act I changes what victory means. A runner can reach a shutter, a nexus can fall and a flag can turn red. A kill three worlds later cannot undo any of those events cleanly. Save the long fallback for an act where every leak means the same thing.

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
