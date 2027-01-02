# Maul War

Proposal for an optional, versioned Camp branch. Start with one Builder against
one AI captain. Then let friends share the same defense against that captain.
Keep Journey, its saves and its unlocks independent. All timings and prices
below are playtest hypotheses.

**Status.** The headless duel, shared AI captain, selectable barracks,
shared-budget co-op loop, save contract and dedicated balance runner are
implemented as the optional `maul` mode. The later siege experiment remains
deferred.

**The decision every payday** is how little defense you can get away with.
A cheap bend that lets a tower fire twice frees gold for another send. That
send pays for future towers even if every creep dies. The other player can
see the bend, save up and send something it handles badly.

## What players came back for

These are qualitative leads from map listings, authors and players. Versions
differ and the accounts do not establish a popularity ranking.

- [Wintermaul Wars X15](https://wc3maps.com/map/97588) pairs an invasion
  with protecting your own territory. [The 1.74 listing](https://www.wc3maps.com/map/53903/Wintermaul_wars_1.74)
  ties sending to income and upgrades. In a [WC3 favorites thread](https://www.reddit.com/r/warcraft3/comments/eurlwv)
  a returning player singles out huge mazes and beating the opponent to the
  best units. Let players watch both races. Make the first heavy a visible
  milestone that a greedy player can afford earlier.
- [Teamline Tower Wars, a regular player's account](https://postmasterinterest.blogspot.com/2013/06/warcraft-3-reminiscence-teamline-tower.html)
  describes partners specializing as builder and sender, then the builder
  unexpectedly spending savings on a joint push. Preserve that surprise with
  a shared queue and an opportunity to save. Keep roles voluntary. Skip its
  extra late-game currency and elimination chain.
- [Line Tower Wars Reforged](https://www.hiveworkshop.com/threads/line-tower-wars-reforged.354130/)
  pitches short matches decided by maze strength or lethal sends. Aim for
  12–18 minutes and a quick rematch. Two sides let you directly punish the
  person who pressured you.
- [WMW The Next Generation](https://www.hiveworkshop.com/threads/wmw-the-next-generation-2-0.119036/)
  records a waypoint loop exploit. Guarantee forward progress. Its team
  income and lives display also suggests how little information you need to
  decide when to push.

## Team economy and authority

The [shared RTS work](shared-rts.md) supersedes the original board design below.
One game owns the terrain, clock, builders, towers, marchers and shots.
Each entry in `maul.sides` owns its entrance, keep, lives, route, relocation
allowance, gold, send reservations, income and seats. Use the acting builder's
side for navigation and placement. Both teams see the same tower layout.
Pass that account to construction and resolve it again for queued work.
Both teams use the ordinary building share calculation. A tower's `side`
controls allegiance and authorization. Its `owner` is the credited seat.
Changing sides cancels the builder's pending work and leaves standing
buildings with their team. Committed sends retain their issuer.

Both armies share `maul.entitySerial`. Allocate a positive ID at tower
placement or marcher spawn. Preserve it in observations, commands, control
groups and rendering. Builders use their player seat. Shots carry endpoints.
The counter survives sales and deaths so a stale reference cannot acquire
another entity after restore.

Each builder has a one-member command group. Marchers from the same send
share a march order targeting the opposing keep. Each member tracks its own
queue position. Payment and credit stay with the launch. The server projects
the viewer’s builder orders and each marcher's current `goalTile`, keeping
the group store private. The two armies share
`g.units` and `g.shots`. March once, resolve all arrivals, fire both teams'
towers, resolve casualties and age survivor statuses. Split children inherit
the launch, issuer, scaling and current march order. Only purchased marchers
count toward order release and the order report. Children still affect
battle statistics, keep damage and victory. Evaluate victory after
both keeps have taken damage. Captain views group marchers by destination.
Construction checks physical occupancy across the field and tests connectivity
for the affected goal. The closed divider keeps the other route independent.

The save stores each purse once. The server projects the viewer’s route, lives, relocation state and balance
through the standard HUD gold field and removes both balances from the
shared team records. The captain sees only its own purse. Changing this
contract requires updating validation, the headless runner, campaign
reconciliation and both observation paths together.

## First playable duel

Two equally sized, fully visible forest clearings separated by an impassable forest. Each
has one entrance, a broad building field with a few fixed rock outcrops for
anchoring walls, and one keep. Generate one layout and give both sides the
same terrain and tie breaks. Both clearings share one 63×21 coordinate system. Leave
room for several switchbacks and a last line. No shooting across the forest.
A friendly column carries your colors through the opposing maze. It is
hostile to the opposing defenses. It never fights other creeps.
Only purchased groups spawn. No scripted waves, heroes or siege in this test.

1. Give both sides the same purse, lives, slots and basic Watchtower, Ember,
   Frost and Spire upgrades. Allow a short opening to build and queue.
   Price the opening so a useful bend plus an economy send fits, while a
   strong second damage tower costs the next send.
2. Every 15 seconds lock both private orders simultaneously. Reveal their
   composition, pay the previous income, then add the locked purchases'
   bonuses to all **future** paydays. Give a brief visible muster before the
   first spawn. Release in queue order at known intervals, even while earlier
   groups are still fighting. Keep the queue short enough to dispatch before
   the next release. Empty orders are legal.
3. Reserve gold on enqueue against the same available gold used for building.
   Allow reorder and full cancellation until lock. Commit each order once.
   A small guaranteed base payment always buys a basic send. No kill bounty,
   leak gold, XP, life theft or interest on banked cash. A leak costs the
   defender the displayed lives. Resolve both keeps before checking defeat
   each tick. Simultaneous lethal damage draws.
4. Start with three group slots per launch, expanding on a public clock.
   This bounds compounding and makes pressure compete for space with income.
   Unlock heavy orders by time, with affordability determined by prior play.
   For late surplus, offer stronger versions of the same groups for more
   gold with unchanged income bonus. Show actual stats before purchase.
5. If both keeps survive to the announced final stretch, increase health of
   newly sent groups equally each launch until even a full maze can break.
   At the final cutoff close orders, finish committed groups and compare
   remaining lives. Equal lives draw. No gold tiebreak. Log timeouts and tune
   for most games ending by breach well before this fallback.

| Order | Economic role | What to watch for |
| --- | --- | --- |
| Raider patrol | Best income per gold | Cheap test of how far ordinary troops get |
| Skitter pack | Efficient use of one slot | Slow single shots waste damage on small targets |
| Runners | Sacrifice income for speed | Gaps between firing zones or a weak exit |
| Armored guard | Expensive, low return | Plate punishes repeated small hits. Follow with runners while heavy shots reload |
| Ox | Late, high life damage | Punish splash-heavy layouts with poor sustained focus |

Use existing enemy behavior from `config/wave.json` with mode-local group
sizes, spacing and tuning. Compare total possible life damage per gold across
packs and heavies. A cheap pack should not also be the best finisher.
Preview where faster followers will catch a guard on the current route.

**Example choice.** With 30 spare gold and two slots, two patrols at 15 each
and +3 income each recover their price in five future paydays. One guard at
30 and +1 recovers only six gold over the next six paydays. Take that loss
if it can end the game or force a costly Spire. If runners nearly reached
your own keep, buy the missing coverage and send one patrol instead. Show
the next payout and the following increase separately.

Allow building and upgrades during combat. Reject a placement that blocks
the entrance or strands any moving destination. Use normal walking, queued orders, construction,
upgrades and sale refunds. The captain budgets for travel and submits
the same construction orders as the player.

## Make the enemy worth playing against

One captain controls both purchases. Give it its own purse and exactly the
human command surface. Observe public terrain, built towers and visible
construction, routes, lives, income, revealed launches and fighting units.
Keep unspent gold, drafts, cursors, pending inputs and future randomness
private. Use the same filtered view for human scouting and bot decisions.
Record the observation tick. A bot must never react to a purchase before a
human could see it.

### Spend the next purse

At each payday and reveal, and after a material route change, compare a small
set of complete plans for the next launch. Reconsider after a reaction delay.
Execute one legal action at a time. Revalidate affordability and completion
time. If a placement fails, discard that plan and retry on the next decision.

1. **Forecast danger.** Include live groups at their actual positions and
   revealed troops due to arrive. For the next unknown launch, blend recent
   enemy sends with one plausible counter to the captain's weakness. Estimate
   affordability from public payouts and visible spending. Widen that range
   after quiet launches. Never assume an empty draft means safety.
2. **Find a minimum hold.** Compare doing nothing, a cheap wall extension,
   a targeted upgrade and a short combination. Predict lives lost before
   reinforcements can fire. Prefer the cheapest credible hold. If a harmless
   leak buys an earlier heavy, allow it. Prioritize surviving known lethal
   threats unless an outgoing column demonstrably wins sooner.
3. **Attack with the remainder.** Compare income orders, a probe, a mixed
   burst and saving for a named purchase next payday. Also test a leaner
   defense with a stronger send. Rank survivable plans by expected enemy
   lives lost minus own losses, then future spending power. Convert gold to
   lives using the current cost of preventing a leak. Count only income over
   a short horizon bounded by remaining paydays. Discount expected damage
   if a cheap visible counter can finish during muster. Stop saving if the
   target disappears or the deadline passes.
4. **Learn from the result.** Track deepest progress, surviving health at the
   last bend, leaks and new defenses after each send. A stopped guard that
   drew an expensive upgrade bought time. Return to economy or exploit the
   new weakness. Decay old evidence when the route changes. Keep successful
   attacks available until the defense actually adapts.

### Build a deliberate maze

- Seed a few opening shapes from terrain, such as a hook around a rock or
  staggered walls from opposite edges. Search endpoints, inside bends, tiles
  covering two passes and the last uncovered stretch. Include upgrades at
  the slot cap. Score two or three placements together so a useful wall can
  start with a tile that changes no path on its own. Check each prefix.
- Recompute the real raider route for each shortlisted layout. Adapt
  `buildRouteModel` in `balance/bot.mjs` for spawn spacing, turns and slow
  coverage. Estimate shots that actually land before escape, accounting for
  cooldown, overkill, plate, splash overlap and build delay. Prefer prevented
  life loss per gold and spare slots over raw path length. Break ties in
  favor of a wall that can grow.
- Example response to skitters escaping a Spire line is Ember at a double
  pass. Against an ox surviving that bend, upgrade focused damage where it
  has time to fire repeatedly. Add Frost only where extra time yields shots.
  If losses are already negligible, invest in sends.
- Bound work by candidate counts per decision, cache unchanged geometry,
  and spread evaluation over fixed ticks. Calibrate predictions offline
  against real combat. Never fork the live game to read hidden orders.

### Give it recognizable habits

Choose a seeded preference per match. A saver takes small early leaks to
reach an ox, a raider probes the exit early and banks for runners, a mason
extends a cheap double pass and turns the savings into steady pressure.
Preferences break close calls. All three must abandon a losing pattern.
Show a brief postgame timeline of decisive sends, income and responses.

Difficulty changes reaction delay, candidate breadth, forecast horizon and
how often it picks a near-best move. Keep all resources, stats, command
limits and visibility equal. Leave enough time for a player to bait an Ember
with packs, then switch to a guard. A hard captain should recognize the
switch after reveal and still have to pay for the mistake.

## Player view and co-op

Pan continuously between the two keeps. Select the Kaserne near your
keep with a click, F2 or a control group. Q/W/E/R/A order standard groups.
S/D/F/Y/X order their veteran equivalents. C cancels the last editable
order and V clears editable orders. Reorder groups in the selection panel.
Show gold, income, pending income and slots in resources. The wave panel
shows the round, launch clock, both scores, rival income and reserved
groups. Hover the score for recent results.

For co-op keep one team budget, slot total, queue and opponent. Split
building capacity by seat as usual. Credit send income to shared gold.
Show teammate reservations and who queued each group. Only the issuer
can edit it until seat takeover. Resolve competing purchases in server
order and explain rejected orders. Preserve committed sends on disconnect.
Let a companion extend a teammate's wall and fill unused launch slots
within its share of discretionary gold. Test a dedicated sender and builder
against two generalists. Defer human opponents until the duel works.

## Implementation order and gates

1. **Headless duel.** Use one 20 Hz clock and global tile IDs, with a
   single combat roster and a route table for each keep. Route to each keep via `public/pathing.js`. Route validated `act` commands by seat.
   Keep the ledger in the mode using `public/gold.js` spending rules.
   In `public/sim.js` isolate the mode from campaign spawns, rewards and
   completion. Serialize the battlefield, reservations, release cursors, clock,
   seeds and bot intentions. Test cancellation at lock, duplicate orders,
   simultaneous defeat, no-send draws, blocked paths, team authority
   and identical replay after save during muster and combat.
2. **Captain.** Share one policy between live play and the headless runner
   following [balance simulation](../balance-simulation.md). Test identical
   actions under different hidden drafts. Use paired fixtures changing only
   splash coverage, plate vulnerability or exit coverage. Verify changed
   sends, timely counterbuilds, legal wall prefixes and saving for a burst.
3. **Balance before polish.** Run fixed seeds with swapped sides on held-out
   layouts against economy spam, early rush, turtle, fixed efficient maze
   with mixed sends and each captain style. Compare against the same bot
   with scouting disabled and with greedy single-tile building. Record win
   rate, duration, first leak, income lead, spend split, unused slots,
   predicted versus actual leaks, repeated failed orders and decision cost.
   Require positive results against each one-note strategy across paired
   seeds, better results than both simplified bots, no systematic side
   advantage and few timeout draws. Investigate dominant openings and test
   recovery from an early leak. Self-play alone cannot certify difficulty.
4. **Desktop duel, then co-op.** Check scouting, incoming warning, group
   outcomes, rematch and automatic resume. Ask new players to explain why
   their income rose and what broke their maze. Ask experienced players to
   bait a counter and describe two distinct opponents. Verify shared orders,
   takeover, reconnect and counters in two tabs with `roster.test.mjs`
   coverage. Run the catalog, balance smoke and regular publication checks
   for implementation changes.

## Later siege experiment

Only after a satisfying Builder duel, put one conspicuous powerful battery
on a shelf beside the enemy maze. Give it a visible firing arc across the
main bend. A Rifleman can approach off the creep route and use rockets to
destroy it just before a friendly push arrives. The payoff is seeing that
same push survive the bend. Keep normal maze towers protected and the route
intact. Later test a tank as sustained siege under fire. Neither weapon
should bypass the keep's leak objective. Defer all siege code, targeting,
terrain damage and AI assault behavior until that experiment.
