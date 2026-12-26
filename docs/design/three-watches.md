# The Three Watches

Playable Journey outing after [The Greatwood](greatwood.md). Live tuning values
and wave packets live in [wave.json](../../config/wave.json) under
`threeWatches` and in [towers.json](../../config/towers.json); the
[per-player building-slots contract](building-slots.md) owns slot grants and
the gold panel. This note records the design intent and playtest gates.

## A second forest defense

Return to Camp after the first Greatwood victory to mark a new trail. Reuse the
seeded forest, three winding roads, two glades per road, wooded islands and
shared keep. Roll a fresh seed for the outing and retain it on retry. Reveal the
roads and glades at deployment, give each road a name and camera shortcut, and
restrict new sites to the six highlighted glades. Check every entrance and
moving enemy after each edit, and prevent shortcuts that let one central cluster
cover all three roads.

All seats deploy as builders with either builder style and one Watch trade.
Restore prior roles on return. Towers attack automatically; there is no player
shooting, hero combat, flag capture, supply errand, hostile fire or Nexus
assault. Win when the last scheduled enemy dies or exits with hearts remaining,
and lose at zero.

## Choose a trade alongside the builder style

Keep Watchtower, Ember, Spire and Frost for everyone. A trade adds an automatic
attack plan and a local aura plan, shown with teammates' choices and duplicate
picks before ready. Duplicates are allowed. Lock the pick on the first
specialist reservation or the start horn, whichever comes first, and keep it
with the seat through retry, takeover and reconnect. Offer a fresh choice on a
new outing. Bots prefer missing trades; never add a bot solely to fill a trade.

| Trade | Specialist tower | Local aura tower |
| --- | --- | --- |
| Rigger | **Briar Patch** grabs a group with roots and holds it still. | **Knot Post** gives nearby towers one extra tile of range. |
| Bowyer | **Skipping Bow** fires an arrow that bounces from enemy to enemy. | **Fletching Rack** makes nearby towers fire faster. |
| Bellfounder | **Thunder Bell** strikes the toughest enemy in reach with a bolt of lightning. | **Resonator** makes nearby towers hit harder. |

Show each trade on the choice card with a short label and a looping example,
keep both plan descriptions visible during play, and show aura coverage,
affected towers and redundant coverage in placement previews. Auras affect
allied attack towers within their radius; different bonuses combine, identical
bonuses apply once, and inactive sites give no bonus. Recompute coverage on
completion, sale and relocation without resetting a running cooldown.

Use a local clock. Plan, then run waves without ready checks between them,
keeping building open through cleanup and freezing clocks on pause. Timed grants
replace bounty, supply and wave payouts; a leak never cuts the next payment.
Split the cumulative cap with the [seat rules](building-slots.md), show the next
grant and personal free/reserved slots, and verify travel and robot limits allow
the pacing. For a lone seat start with two active roads per wave, omit the third
listed road and halve packet counts rounded up, keeping the treasury and clocks
for the first trial. Measure solo workload separately; widen warnings before
cutting income if overloaded.

## Make the order inside each wave matter

Enemies mix packs of fragile runners with pairs of heavy units; immunities are
shown by shape and text as well as color, never rolled secretly, and block only
the matching control. Show the next scripts on the road strip, mark threatened
glades before each horn, estimate arrival times from the current route, and
update after edits. Tune offsets so fast tails often pass slow leads in outer
glades rather than scaling every wave into identical bags of HP.

## Playtest gates

- Give six occasional players the choice cards without coaching. Let each place
  a tower against a mixed group on a straight road. Aim for most players to
  predict the target or effect before the first shot and recognize it afterward,
  and to understand why a tower is useful compared with ordinary plans.
- Test each tower alone against a single runner, a pack, a heavy and immune
  enemies. Check jump limits and ties, root overlap and immunity, lightning
  priority and aura combinations. Compare equal spending on Ember, Frost and
  Spire and preserve a reason to use each ordinary plan.
- Target steady new site placement across a coordinated pair; flag stretches
  where both players want to build and lack gold or slots. If gold piles up with
  waiting ghosts, inspect travel and dispatch first.
- Watch unfamiliar pairs without giving them the example. They should request or
  leave a specific square for a teammate and change priorities between roads
  during combat. If they always divide roads permanently, move paired threats
  closer in time; if they stamp identical posts everywhere, compare radii and
  glade shapes.
- Require a demonstrated Normal clear for each solo trade and a duplicate pair.
  If every solo run wins unattended after planning, move pressure into later
  packets. If players spend the battle fighting the camera or waiting for money,
  pacing has failed even on a win.
