# Content edits

Use plain JSON and run `node catalog.mjs` from the project root. Then run `node --test` for regressions and balance checks. Some tests assert the shipped prices, stats and winning layout. An intentional rebalance may change those outcomes.

The server reads all four files together on startup and replay. It sends validated rules to new connections and to every player on replay. A rejected edit leaves the previous catalog active. There is no client write API or in-game agent.

| File | How to extend |
|---|---|
| towers.json | Copy a tower and its levels. Order sets builder keys QWER. Set an optional description (160 characters) for the hover text. Set `structure` to `rune` for a walkable tile, `deck` for a raised tower or `solid` for full cover. This selects the model and traversal rules. All three block raiders. Each cost is incremental. Radius zero hits one enemy, positive radius adds splash around the impact. |
| wave.json | Add a named enemy under enemies and put its key into a wave pattern. The `forest` array runs in order after each planning countdown (`countdown` ticks at 20 Hz). Each entry has a display name, spawn interval in ticks, pattern, repeats, HP growth per repeat and minionScale (0.01 to 1). This scales ordinary enemy HP and attack after growth. Also controls economy, keep, turn pause and respawn. |
| loadouts.json | Copy a hero and set its skills array to four skill keys in QWER order. Shapes are line, circle and self. Line radius is half-width. Items add to matching nonzero damage channels and armor. |
| terrain.json | Place [x,y] pairs on open tiles. Practice boards put the portal at [0,10] and keep at [30,10]; Journey sectors face rightward, so their portal is [30,10] and keep [0,10]. Speed multiplies enemy speed on departure. Range adds tiles to towers. |

Lists use file order for defaults and hotkeys. Up to four towers, nine entries per loadout list and nine levels per tower. Names are display text. Colors use six-digit hex. Distances are tiles, speed is tiles per tick and delays are ticks at 20 Hz. Armor and resist are percentages. Damage rounds once with a minimum of one. Refund is the fraction of total investment returned in combat, rounded down. Planning refunds everything.

For example, to add a fast fourth tower, copy Watchtower, change its name and color, and reduce each level's delay. The menu, hotkey, upgrade path, placement preview and battlefield use the new entry automatically. New mechanics such as damage over time need simulation code. Map geometry and groves live in public/world.js.

Hero `size` in loadouts.json and enemy `size` in wave.json default to 1 (one third of a tile across the shoulders). Values from 0.75 to 3 scale the model. A future boss with `"size": 2` would be two thirds of a tile wide and still follow the same single-tile path.

Journey uses the `forest` list in wave.json. Its length determines when the portal opens. Endless defense repeats that list with increasing HP. Defense waves reject enemies with `heroFinish`. Keep that flag on the siege champion. The `lane` object controls the siege. Its interval and champion respawn are in ticks. Player respawn still uses the top-level respawn. The lane uses raider, guard and champion for its models and defenses. Keep these enemy IDs when editing the catalog.

Journey cycles through forest, ruins and ravine on one continuous map that grows as each frontier is revealed. Ravine shares the forest wave list. In Journey and endless modes, wave.json controls placements per player per wave (`builds`, doubled solo), construction delay (`buildTicks`) and construction and repair distance (`buildRange`). The builder in loadouts.json has a basic attack and no skills. Public tile permissions, ridge elevations and the two ruin pads live in public/world.js.
