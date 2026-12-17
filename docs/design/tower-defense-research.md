# Tower defense competitor research for Bramblewatch

December 17, 2026 · Design discussion · [All design notes](README.md)

**What happens to a maze after the players win?** In Bramblewatch the party can walk back through it. A strong long-term direction is to let that maze become the street plan of a settlement, then let its builders personally defend the place they made.

The nearer opportunity is to make each placement more interesting. Show what a tower will cover, let builders choose its targets and give them a reason to stay beside it during combat. Then introduce threats that reward those decisions.

This is a collection of possibilities. Names, numerical examples, priorities and effort estimates are provisional. The research draws on descriptions, manuals, developer posts, reviews and community guides. It does not represent hands-on testing of every game. The sources below describe the references. The Bramblewatch designs that follow are proposals, including combinations of ideas from several games.

- [Playtest priorities](#playtest-priorities) · [Games and sources](#games-and-sources)
- [Modes and campaign branches](#modes-and-campaign-branches) · [Towers and builders](#towers-and-builders)
- [Mazes and terrain](#mazes-and-terrain) · [Enemies and bosses](#enemies-and-bosses)
- [Settlements and resources](#settlements-and-resources) · [Cooperation](#cooperation)
- [Replayability](#replayability) · [Details players notice](#details-players-notice)
- [World and memory](#world-and-memory) · [Five ways to combine the ideas](#five-ways-to-combine-the-ideas) · [Pitfalls](#pitfalls)

## Playtest priorities

The order reflects expected value for Bramblewatch. Effort is relative and includes uncertainty around balancing, multiplayer and saves.

| Rank | Experiment | Value | Effort |
| ---: | --- | --- | --- |
| 1 | Tower targeting priorities | Very high | Small |
| 2 | Tower performance statistics | Very high | Small–medium |
| 3 | Route length and coverage preview | Very high | Small–medium |
| 4 | Tactical enemy behaviors | Very high | Medium |
| 5 | Builder-operated towers | Very high | Medium |
| 6 | Branching upgrades | Very high | Medium |
| 7 | Support towers | High | Medium |
| 8 | Environmental traps | Very high | Medium |
| 9 | Enemy bestiary | High | Small–medium |
| 10 | Optional challenge modifiers | High | Small–medium |
| 11 | Multi-stage bosses | Very high | Medium–large |
| 12 | Recoverable stolen objectives | Very high | Medium–large |
| 13 | Veteran towers | High | Medium |
| 14 | Roguelite expeditions | Very high | Large |
| 15 | First-person tower defense | Very high | Large |
| 16 | Day and night settlement defense | Very high | Large |
| 17 | Permanent keep and territorial defense | Exceptional | Large |
| 18 | Economy and settlement building | Exceptional | Very large |
| 19 | Competitive defense | High | Large |
| 20 | Spreading environmental corruption | High | Very large |

Try the first three separately on the same seeded encounter. Can a player explain why a tower underperformed, predict what moving it would change and improve the result on a retry? For a larger experiment, try one stolen flame on one road before building a whole campaign around recovery.

## Games and sources

The eras below identify the examples being discussed, including early access and original versions. Stars express relevance to Bramblewatch. The seven bold entries are the first games to study in depth.

| Game | Era | Design lesson | Fit |
| --- | --- | --- | --- |
| [Desktop Tower Defense](https://jeremy.zawodny.com/blog/archives/009093.html) | 2007 | Free-form mazes, rerouting enemies back and forth, calling waves early | ★★★★★ |
| [PixelJunk Monsters](https://www.gamespot.com/reviews/pixeljunk-monsters-review/1900-6185329/) | 2007 | A physical builder can [improve a tower by staying there](https://pixeljunkmonsters.fandom.com/wiki/Tower) | ★★★★★ |
| **[Defense Grid](https://www.wired.com/2008/11/hands-on-towers/)** | 2008 | Stolen cores travel back through the defense and can be recovered | ★★★★★ |
| [Plants vs. Zombies](https://akamai.cdn.ea.com/eadownloads/u/f/manuals/GAME-PVZ/en_US_readme.html) | 2009 | Recognizable counters, vase puzzles, playing the attackers, humorous almanac | ★★★★★ |
| [Toy Soldiers](https://store.steampowered.com/app/262120/Toy_Soldiers_Complete/) | 2010 | Take direct control of defensive weapons | ★★★★★ |
| **[Kingdom Rush](https://www.levelwinner.com/kingdom-rush-beginners-guide-tips-tricks-strategies-to-vanquish-the-evil-forces/)** | 2011 | Barracks, rally points, specializations and [stage challenges](https://wikily.gg/kingdom-rush/game-modes/) | ★★★★★ |
| **[Dungeon Defenders](https://store.steampowered.com/app/65800/Dungeon_Defenders/)** | 2011 | Cooperative construction, equipment and action RPG heroes | ★★★★★ |
| [Anomaly: Warzone Earth](https://www.gamespot.com/reviews/anomaly-warzone-earth-review/1900-6308993/) | 2011 | Route and support an attacking convoy | ★★★★ |
| [Defender's Quest](https://store.steampowered.com/app/218410/) | 2012 | RPG progression and individual customization | ★★★★ |
| [Sanctum 2](https://store.steampowered.com/app/210770/Sanctum_2/) | 2013 | Fight in first person inside a player-built maze | ★★★★★ |
| [GemCraft: Chasing Shadows](https://store.steampowered.com/app/296490/GemCraft__Chasing_Shadows/) | 2014 | Move magical power between towers and traps | ★★★★★ |
| **[Dungeon Warfare](https://store.steampowered.com/app/355980/Dungeon_Warfare/)** | 2015 | Displacement, terrain kills and interacting traps | ★★★★★ |
| [X-Morph: Defense](https://store.steampowered.com/app/408410/X-Morph_Defense/) | 2017 | Collapsing structures change available routes | ★★★★★ |
| [They Are Billions](https://store.steampowered.com/app/644930/) | 2017 | Expansion, noise, infection and vulnerable settlements | ★★★★ |
| **[Bloons TD 6](https://store.steampowered.com/app/960090/)** | 2018 | Upgrade depth, boss events, community challenges and [targeting](https://bloons.fandom.com/wiki/Targeting_Priority) | ★★★★★ |
| [Mindustry](https://store.steampowered.com/app/1127400/Mindustry/) | 2019 | Supply lines feed weapons and enable expansion | ★★★★ |
| [Arknights](https://arknights.wiki.gg/wiki/Advanced_strategies) | 2019 | Directional placement, blocking and redeployment | ★★★★ |
| [Infinitode 2](https://infinitode-2.fandom.com/wiki/Towers) | 2019 | Experience unlocks tower ability choices | ★★★★★ |
| [Creeper World 4](https://store.steampowered.com/app/848480/Creeper_World_4) | 2020 | Fluid enemies interact with terrain elevation | ★★★★ |
| [Element TD 2](https://store.steampowered.com/app/1018830/Element_TD_2/) | 2021 | Combine elemental knowledge to unlock towers | ★★★★★ |
| [Legion TD 2](https://beta.legiontd2.com/manual/) | 2021 | Sending enemies, investing in income and defending a king | ★★★★ |
| [Orcs Must Die! 3](https://robotentertainment.com/news-archive/omd3/scramblemode) | 2021 | Scramble links five random levels with shared health and escalating powers on both sides | ★★★★★ |
| **[Rogue Tower](https://store.steampowered.com/app/1843760/Rogue_Tower/)** | 2022 | Players influence how the enemy path expands | ★★★★★ |
| [Isle of Arrows](https://store.steampowered.com/app/1946970/) | 2022 | Tile drafting with a controlled mix of tile types | ★★★★★ |
| [Tower Tactics: Liberation](https://store.steampowered.com/app/1709900/Tower_Tactics_Liberation/) | 2023 | Deckbuilding and tactical spells | ★★★★ |
| **[Thronefall](https://store.steampowered.com/app/2239150/Thronefall)** | 2023 | Build a kingdom by day and defend it at night | ★★★★★ |
| [Emberward](https://store.steampowered.com/app/2459550/Emberward/) | 2024 | Rotate shaped blocks to build a maze | ★★★★★ |

## Modes and campaign branches

Keep the teaching sequence through the Ravine, Mosswood Pass, Old Foundry, Sunken Road and Timberwatch intact. [The last light](last-light.md) stays playable. A new road from Camp would have independent progress and a save version, with one new lesson per land. Standalone modes can test an idea before it needs a story. Follow the [contributing guide](../contributing.md) when moving from proposal to playable content.

| Possible road from Camp | First lesson | Later combination |
| --- | --- | --- |
| The Stolen Flames | Chase a thief | Recover relics on multiple routes |
| The Iron March | Operate a siege weapon | Defend a fortress from inside the maze |
| The Long Night | Light a road | Grow and defend a settlement |
| The Withering | Cleanse one tile | Redirect spreading corruption |
| The Uncharted March | Choose between two destinations | Assemble a different expedition each run |
| The Broken Crown | Hold a second defensive line | Defend territory across several lands |

### The Reliquary

Defense Grid gives a leak a second act. Put five sacred flames in a vault. A raider crosses the maze and bridge, steals one and turns back toward the portal. Kill the carrier and the flame drops. A hero can retrieve it, another thief can take it, or it could drift slowly home as in the reference. Lose the last flame through the portal and the defense ends.

Entrance towers now fire on both legs. Players can lay traps for the return, leave a fast hero on recovery duty or chase a thief through the woods while the rest hold the front. Test whether the return journey creates a genuine rescue window without making every wave twice as long.

### The Long Watch

Extend the [keep in world 1 proposal](keep-in-world-1.md). Raiders that survive the newest frontier continue through the Foundry, Mosswood and Ravine toward the original keep. Older towers fire again. One player might build a second line or manage the economy while others scout. Roads shorten the journey back. Occasionally threaten a previously secured region from another direction.

The decision is how much to spend up front versus farther back. Measure how often old defenses erase every leak. Try alternate approaches, upkeep limits or telegraphed bypasses separately. Preserve access to every unlocked area.

### The Long Night

| Day | Night |
| --- | --- |
| Explore, gather materials and scout camps | Visibility contracts and camps send reinforcements |
| Repair walls, build and prepare traps | Torches reveal attackers and traps activate |
| Recruit guards and set rally points | Guards take their posts and builders need protection |

Let the party ring the evening bell when ready. Spare daylight has economic value. Some creatures emerge only at night, moon phases alter their behavior and every seventh night could bring a siege. Surviving until sunrise could force remaining attackers to withdraw.

### Siege of Timberwatch

Combine overhead building with the existing rifleman perspective. Builders shape the maze, riflemen climb towers and aim ballistae, heroes hold gaps and guardhouses operate gates. Allow a temporary switch between strategic and first-person views. A wall that lengthens the route may block a friend's shot. A platform could restore that sightline.

### The Uncharted March

Generate a branching route from Camp through a forest, a choice of mine or marsh, a fortress and a boss. Add optional merchants, elite encounters and travel events. Limit starting plans, draft one blueprint after a victory, choose an enemy modifier, carry shared lives across the outing and let the route determine the final boss.

| Stop | Risk or cost | Possible expedition reward |
| --- | --- | --- |
| Abandoned mine | Armored column | Income |
| Flooded marsh | Restricted building | Poison defenses |
| Ruined village | Rescue civilians | Extra builder |
| Ancient shrine | Limited tower selection | Relic |
| Enemy camp | Offensive mission | Fewer future attacks |
| Merchant | Spend expedition gold | Equipment |
| Fortress | Survive a siege | Upgrade for the rest of the run |

### Rival Keeps

Two teams defend matching base waves on separate boards. Spend a second resource to send runners, guards or healers, fortify the keep, invest in future income or save for a coordinated assault. Telegraph incoming attacks. Test 1v1, 2v2, 3v3, teams against AI or a shared boss with competing scores. Direct hero combat is optional.

### Convoy and reverse defense

Build on the Sunken Road and the escort ideas in The last light. Assemble and order wagons, put armor up front, choose at junctions, repair damage, deploy smoke and distract hostile towers. Scouts could destroy watchposts before the convoy arrives. Rescue stranded units or capture towers and turn them against their former owners.

### Warden Trials

Short handcrafted puzzles can teach advanced play. Try exactly three towers, magic only, repairing a ruined fort, moving five existing towers, spending no gold, environmental kills only, protecting two objectives with one hero, attacking with a fixed army, firing each tower only once or forbidding combat construction. A hidden-container puzzle could reveal either help or enemies. Swapping sides teaches why a defense works.

### The Blight

Let corruption flow through low ground, infect trees, prevent construction and damage buildings. A hero cleanses a patch, a purification tower pushes back the edge, trenches and dams redirect it and destroying a source secures territory. Start with one visible spreading edge before attempting a terrain-wide simulation.

## Towers and builders

### Specializations after level III

Make the first choice mutually exclusive in a later land. Two towers of the same family could then serve different jobs.

| Family | First path | Second path |
| --- | --- | --- |
| Watchtower | Marksman gains range and single-target damage, then Deadeye executes wounded enemies | Repeater fires quickly, then Arrow Storm hits several targets |
| Ember | Inferno leaves burning ground, then Wildfire spreads between enemies | Fireball makes larger explosions, then Furnace heats up with sustained fire |
| Spire | Storm chains lightning, then Focus charges a boss strike | Arcane penetrates armor, then Beacon improves neighbors |

### Veteran towers

A Watchtower with 143 kills, 8,420 damage and seven battles survived could earn a veteran choice. Offer accuracy, firing speed, night vision, an extra projectile, an armored-target bonus or free repairs between battles. Let builders contribute by staying near a tower. Reward useful service by support towers too. Watch for veterans monopolizing kills and preventing new builds from catching up.

### Runic Pedestal and discovered plans

Separate a structure from its weapon. A recovered rune could move between a pedestal and a trap. Ember burns, Frost slows, Storm chains, Venom poisons, Stone stuns, Light reveals, Blood heals and Echo repeats attacks.

| Pair | Experiment |
| --- | --- |
| Fire + Frost | Steam obscures enemy attacks |
| Storm + Frost | Lightning briefly freezes targets |
| Fire + Venom | Poison explodes |
| Stone + Storm | Chain lightning stuns |
| Light + Fire | Burning projectiles reveal hidden enemies |

A different approach is to combine recovered knowledge. Engineering manuscripts unlock a ballista, a druid sanctuary teaches thorn hedges and fire lore unlocks a furnace. Engineering with fire gives a flame cannon, nature with engineering a living barricade and nature with fire an explosive seed launcher. A rescued frost mage could teach another pattern. Keep each discovery useful alone. Reserve combinations across roads for later agreed crossovers.

### Support towers

A support structure costs a good firing position. Its value should depend on which neighbors benefit.

| Purpose | Examples |
| --- | --- |
| Improve attacks | Bell tower for speed, spotter for range, blacksmith for physical damage, shrine for magic, alchemist for projectile changes |
| Sustain defenses | Workshop repairs, supply depot replenishes ammunition |
| Aid allies | War drum strengthens soldiers and heroes, banner improves morale |
| Gather information | Beacon reveals hidden enemies, signal fire lights a night sector, observatory scouts additional waves |

### An active builder

Give builders something worth doing while saving gold. Try one action first. Overcharge a tower, repair damage, order focus fire, reinforce a structure, salvage damaged buildings or defeated siege engines, finish a queued build instantly, rally nearby workers, cut a firebreak, raise a temporary barricade or reconfigure a specialization.

The strongest experiment is **entering a tower**. The builder trades movement and construction elsewhere for protection, faster fire, manual targeting and one special action. Decide where the operator lands if the tower falls.

| Station | Manual action |
| --- | --- |
| Watchtower | Aim a piercing arrow |
| Ember | Sweep a continuous flame |
| Spire | Charge a lightning strike |
| Ballista | Aim a siege weapon in first person |
| Bell tower | Time a regional buff |

## Mazes and terrain

### Separate route control from damage

Cheap fences and durable stone walls give players alternatives to spending a weapon slot on a corner. Try gates for controlled passage, temporary barricades, palisades that hurt attackers and portcullises that briefly close one route. Raised platforms support towers, bridges cross hazards, watchposts reveal terrain and stairs reach high positions.

Recover rotatable wall sections from ruins. Compare these shapes with placing individual tiles.

~~~text
███     ██      █       ██
 █       ██     █       ██
                ██
~~~

Preview the resulting path. Keep the entrance, keep and moving units connected. Test whether repeatedly switching gates can stall a wave forever.

### Physical traps

| Tool | Purpose |
| --- | --- |
| Spring, wind rune | Launch enemies backward or sideways |
| Rolling log, boulder | Sweep a slope or spend a single heavy shot down a lane |
| Swinging blade, spikes | Reward timing or repeated crossings |
| Tar pit, oil channel | Slow a group or carry fire across connected tiles |
| Collapsing bridge, floodgate | Drop enemies into a ravine or wash them downstream |
| Net, bear trap | Catch a group or pin one heavy target |
| Falling tree | Strike a column and change its route |
| Explosive barrel | Let a player choose the detonation moment |
| Thorn pit | Reward pushing enemies off their normal line |

Try launching a guard into tar, igniting it and washing survivors toward a ravine. Let ordinary interactions produce combinations the designer never wrote down.

### Change the landscape

Fell trees, burn undergrowth, collapse tunnels, demolish or rebuild bridges, break dams, destabilize cliffs, clear rocks, dig trenches, raise earthworks or freeze a river into a temporary crossing. Start with one clearly marked feature. Show both the new route and the consequences of a temporary crossing expiring.

| Terrain | Possible rule |
| --- | --- |
| Shallow water | Slow movement and amplify lightning |
| Deep water | Require swimming or a bridge |
| Mud | Slow armored units especially strongly |
| Ice | Slide after a turn |
| Tall grass | Conceal small enemies |
| Dry grass | Carry fire |
| Sand | Slow construction |
| Ancient foundations | Reduce building cost |
| Sacred ground | Amplify healing |
| Volcanic ground | Damage stationary units |
| Dense forest | Block sight and projectiles |
| Windy ridge | Extend shots in one direction |
| Crystal field | Amplify magic |
| Ruined road | Speed up both sides |
| Corrupted ground | Require cleansing before building |

## Enemies and bosses

A silhouette should tell the party what to do. Start with a **healer, shield bearer, splitter, sapper or thief**, one at a time. Show the trick safely before combining threats.

### Enemies that challenge the layout

| Enemy | Behavior | Response |
| --- | --- | --- |
| Jumper | Clears the first wall | Build a second line |
| Burrower | Travels underground before surfacing | Detect it or cover its exit |
| Flier | Ignores ground paths | Provide anti-air coverage |
| Sapper | Targets a structure | Focus fire before impact |
| Climber | Crosses low walls | Build higher |
| Swimmer | Uses rivers | Cover crossings |
| Ghost | Passes through physical barriers | Use magic and wards |
| Tunnel maker | Opens a shortcut for followers | Destroy the entrance |
| Charger | Smashes weak barricades | Reinforce the barrier |
| Pathfinder | Seeks poorly defended routes | Spread coverage |

### Enemies that change targeting

- **Healer** restores nearby allies. **Medic** removes harmful effects. **Necromancer** raises the dead. **Summoner** adds new enemies.
- **Banner carrier** speeds a column. **War drummer** speeds attacks. **Commander** coordinates nearby troops. **Shield bearer** protects the line behind it.
- **Decoy** draws shots. **Shaman** silences nearby magic towers. **Assassin** hunts heroes and builders. **Thief** steals resources and flees.

### Enemies that change timing

- **Splitter** breaks into smaller bodies. **Exploder** damages nearby buildings on death. **Vengeful spirit** possesses a survivor.
- **Berserker** accelerates as it loses health. **Regenerator** heals out of combat. **Blood feeder** heals by attacking heroes. **Swarmer** grows stronger in groups.
- **Reflector** returns attacks during a visible stance. **Shell creature** periodically closes up. **Molting creature** changes resistance halfway through a fight.
- **Sleeper** wakes when disturbed. **Mimic** looks like an exploration reward.

### Six boss encounters

| Working name | Battle and counterplay |
| --- | --- |
| The Siege Engine | A moving fortress stops to deploy infantry and shell towers. Builders repair while heroes break wheels, board it or hit the ammunition compartment. |
| The Rootmother | Roots disable towers and spawn creatures. Find and destroy three trees feeding the boss to expose it. |
| The Twin Wardens | One resists magic, the other physical attacks. Separate them to break their mutual buff and coordinate kills because the survivor enrages. |
| The Devourer | It eats defenses and inherits their abilities. Stun it to release damaged towers before it reaches the strongest ones. |
| The Bellringer | Each ring summons reinforcements and changes the field. Heroes interrupt the cast while builders dismantle supporting bells. |
| The Thorn King | Hold against the army, destroy siege equipment, breach the fortress, duel the king and escape the collapse. Save this sequence for a branch finale. |

## Settlements and resources

Start with wood because the forest already presents a choice between timber and natural barriers. Introduce another resource only when it creates a decision players can see.

| Resource | Use | Infrastructure |
| --- | --- | --- |
| Gold | Construction and upgrades | Mine, market for exchange, harbor for trade and travel |
| Wood | Walls, houses and basic infrastructure | Lumber camp near trees |
| Stone | Permanent fortifications | Quarry |
| Iron | Advanced weapons | Mine and blacksmith |
| Food | Sustain troops and settlements | Farm and nearby windmill |
| Population | Workers and recruitment | Houses, barracks, tavern for heroes and mercenaries |
| Mana | Magical buildings and abilities | Shrine |

Warehouses store supplies, roads speed travel, stables provide cavalry, libraries research technologies, infirmaries heal wounded units and town halls unlock settlement improvements.

An abandoned outpost could become a defended camp, small village, fortified town and finally a regional capital. Let players specialize regions as military fortresses, farming villages, mining settlements, trading centers or magical sanctuaries. Make each stage visible through architecture and services.

Useful choices include a farm versus another tower, timber versus cover, soldiers versus infrastructure, restoring a bridge versus denying a crossing, holding a distant mine versus abandoning it, risking workers in fog and hiring mercenaries for a single difficult night.

## Cooperation

Let roles emerge from choices. An architect lays out walls, an engineer operates and repairs, a ranger scouts, a guardian holds a bend, a mage controls crowds, a quartermaster moves supplies, a commander directs soldiers and a rifleman fights on the ground. Keep small parties viable. See [Watch trades](watch-trades.md) for a more specific approach to complementary builders.

- Two builders could accelerate one large job. A hero marks a target for a tower, a scout reveals a distant artillery target or a rifleman uses a friend's tower as a perch.
- Freeze a column before launching a boulder. Hold a gate through repairs. Operate a drawbridge during a retreat.
- Rescue a wounded friend, carry a heavy object together or trigger distant mechanisms simultaneously to open a secret route.

Extend pings and shared ghosts with danger, defend, build, need gold, need healing, on my way, retreat, attack this enemy, save for this building and acknowledgement. Let players briefly draw lines and circles on the map.

**Shared blueprints** could let one builder sketch a wall or tower group without starting work. Others see its total cost, approve or edit it, reserve funds and claim sections. Distinguish a suggestion from a queued order that already reserves a tile.

## Replayability

### Optional standalone rules

| Theme | Modifiers to try independently |
| --- | --- |
| Stakes | One Heart ends on the first leak. Ironman removes checkpoint retries. Fragile Towers increases structure damage. Friendly Fire makes area attacks dangerous to allies. |
| Economy | Poverty reduces income. Inflation raises the cost of each duplicate tower. No Selling makes placement permanent. Scavenger requires physical collection. |
| Arsenal | Limited Arsenal restricts plans. Engineers Only allows builders and structures. Pacifist forbids hero attacks. No Magic allows physical attacks only. Arcane Storm strengthens magic and weakens physical damage. |
| Map and time | Darkness limits sight. Double Trouble opens two entrances. Sudden Death removes planning time. Unstable Ground changes terrain between waves. |
| Waves | Endless Swarm sends continuous weak enemies. Elite Army sends fewer, stronger foes. Immortal Enemy asks players to delay one unstoppable foe until sunrise. |

### Daily, weekly and player-created challenges

Give everyone the same seed and rules. For example, **The Flooded Pass** asks two builders and one hero to survive seven waves with 300 starting gold and no Spires. The river rises after wave four.

Track completion, health, gold left, time, tower count, total construction cost and friends' best results. Let players configure seed, resources, towers, heroes, waves, modifiers and victory conditions. Share a short code such as `BRAMBLE-7K4M-2F9D` before investing in a map editor.

### Other victory conditions

Survive ten minutes, protect a moving caravan, rescue five villagers, reach a resource target, keep three fires burning, escort a messenger, destroy a settlement, hold several capture points, wait for reinforcements, recover artifacts, interrupt a ritual, outrun a flood, destroy every portal, protect construction or evacuate a collapsing town.

## Details players notice

### Targeting and feedback

Start with **First** (least route left), **Strongest**, **Weakest** (lowest remaining health) and **Closest** (distance to tower). A Spire can pick off heavy targets while Watchtowers clean up runners. Later options include Last, Fastest, Armored, Support, Marked and Cluster for the densest group. Show the selected tower's current target with a faint line.

A sample inspection panel might read like this.

~~~text
WATCHTOWER III                 Veteran ★★
Damage 24       Attacks/s 1.8       Range 5.5
Target First

Last wave       1,482 damage   18 kills   82% active
Lifetime       12,460 damage              240 gold invested
~~~

Include damage per gold, time without a target, enemies slowed, damage enabled by buffs, damage prevented and overkill. Separate last-wave results from lifetime totals. Support work deserves credit even when someone else lands the final blow.

### Overlays and placement

[Defense Grid 2's heat map preview](https://www.gamegrin.com/previews/defence-grid-2-gamescom-preview/) suggests a useful distinction between where a tower could hit and where enemies actually took damage.

| Toggle | Question |
| --- | --- |
| Coverage and potential damage | Which tiles are in range and how much fire overlaps? |
| Actual damage and traffic | Where did shots land and how often did enemies pass? |
| Travel time and vulnerability | How long remains to the keep and where are the gaps? |
| Speed and vision | What do roads, bogs, slowing fields and sight reveal? |
| Construction and resources | Where can this builder reach, build, produce and store goods? |
| Support | Which buffs overlap here? |

On hover, preview the changed route, highlight the portion covered, show terrain and support bonuses, mark obstructed sightlines and explain invalid placements. Show construction completion time. An illustrative readout follows.

~~~text
Watchtower                         40g
Range                              4.5 tiles
Highland bonus                    +1.0 tiles
Change in enemy route             +8 tiles
Walking distance under fire       12 tiles
Construction                       2 seconds
~~~

Show detour and coverage separately. A long detour beyond every tower's reach may buy time without adding a single shot.

### Wave information

Add enemy portraits with health, armor, speed and abilities on hover. Show each entrance and direction, arrival time, new enemy highlights, threat estimate, boss warning, remaining spawns, last entry and a brief locator for the final survivor. Let scouting reveal more of the seeded deck.

The early start button could preview a reward for unused planning time, for example 14 gold. Try it as an optional rule or require team readiness so one impatient builder cannot rush everyone else for money.

### Combat feel

- Enlarge critical numbers, break a shield visually when armor drops and distinguish resisted magic. Show shields absorbing hits, wounds at low health and boss warning areas.
- Launch projectiles from weapons. Animate bow draws and ballista recoil. Give boulders dust trails, frozen targets cracks, burning units sparks, poison a trail and heavy steps a slight shake.
- Celebrate rapid kills with a brief combo indicator and occasional voxel debris. Offer reduced effects.

### Sound and atmosphere

Give construction materials and projectiles distinct sounds. Ring a completion bell, blow a distant horn before a major wave and distinguish the boss warning from a keep breach. Let danger drive music intensity. Try birds in planning, wind in trees, rain on roofs, muffled sound in dense woods, distant fighting audible from a hidden trail, silence before a major encounter, celebrating soldiers and regional musical themes.

### Small conveniences

- Undo a planning action, copy a tower, repeat the last upgrade, save layouts, assign control groups and recall selected groups.
- Hold keys for all ranges or levels. Show committed spending, affordable upgrades and damaged structures. Compare upgrades side by side, preview the next model and show effective damage after resistances.
- Jump to the latest warning, click an event to visit it and remember regional camera positions.
- Offer appropriate game speeds and an unlimited-resource practice sandbox.

## World and memory

### Expedition bestiary

A sighting reveals appearance, a first kill reveals statistics, repeated encounters reveal weaknesses and a special meeting could add lore. An illustrative entry for the design discussion follows.

> **The Bramble Guard** · First seen at Mosswood Pass · 47 observed · 45 defeated
>
> Heavy armor. Slow movement. Vulnerable to magic.
>
> I watched one carry half a fallen tree as a shield. Bram insists it was the smaller half.

### Names, scars and growth

Allow names for towers, forts, villages, bridges, units and roads. Generate names for landmarks and award titles for feats. A tower called Old Faithful might have survived 20 waves and defeated 500 raiders.

Show veteran banners, cracked walls, fresh repair timber, scaffolding, restored ruins, grass around abandoned buildings, regrowing trees and paths worn into roads. Add villagers, chimney smoke, patrols, lit windows and lanterns at night.

### A history for each party

Keep generated events separate from authored journal discoveries. A fictional example shows the level of detail.

| Day | Event |
| ---: | --- |
| 12 | The party reclaimed the Old Foundry. |
| 16 | The western bridge fell. Three Wardens held the crossing. |
| 21 | The party founded Oakrest. |
| 28 | The riverside Watchtower defeated its hundredth raider. |

## Five ways to combine the ideas

1. **The battlefield becomes a settlement.** A watchtower becomes a guardhouse, a barricade a village wall, a camp a settlement, a depot a warehouse and a construction site a workshop. The maze becomes the street plan. When enemies return, players recognize every corner.
2. **Abandon or defend.** A warning arrives from Mosswood during a frontier battle. Send a hero back, trust old towers, dispatch militia, pay for reinforcements, evacuate or temporarily abandon the village. Keep the land accessible whichever decision the party makes.
3. **Attack the source.** Scout the fortress behind the waves. Destroy its war camp to reduce infantry, capture its mine to reduce armor or dismantle its shrine to remove magical support. Show the change in the next wave preview.
4. **A moving defense.** Carry a sacred object through hostile country. Build ahead, dismantle behind, transport supplies, scout alternate paths, fortify overnight stops and decide which damaged equipment to leave behind.
5. **Defense in depth.** Fall back from forest traps to outer walls, village streets, inner fortress and keep. Builders prepare the next line, riflemen cover the withdrawal, heroes hold bridges and villagers evacuate. A retreat can be a successful part of a defense.

## Pitfalls

- Permanent statistical grinding can separate new and veteran friends. Favor choices, knowledge and visible history.
- Near-identical towers and too many early resources make decisions hard to read. Teach one new element before combining it with others.
- Keep daily challenges optional. Avoid mandatory attendance rewards.
- Signal counters before enemies invalidate a layout. Give players tools to adapt to a bad draft.
- Give conquered territory time to feel safe. Constant emergencies undermine the achievement of clearing it.
- Vary endless waves through behaviors, combinations and objectives alongside health scaling.
- Preserve independent roles and small-party play. Let a scout, builder and fighter contribute simultaneously from different places.
