# Content edits

[Progression](#progression) · [Worlds](#worlds) · [Towers](#towers) · [Waves](#waves) · [Scaling](#scaling) ·
[Construction](#construction) · [Sunken Road](#sunken-road) · [World 10 · Rook](#world-10--rook) ·
[Heroes](#heroes) · [Skills](#skills) · [Items](#items) · [Exploration](#exploration) · [Terrain](#terrain)

## Validation and reload

Edit plain JSON. From the root run `node catalog.mjs`, then `node tools/check.mjs`.
On the host prefix commands with `mise x node@24.20.0 --`.
Review intentional price, stat and winning-layout changes before updating tests.
For balance or pacing run `node balance/cli.mjs --suite quick`.
See [balance simulation](../docs/balance-simulation.md) and [contributing](../docs/contributing.md).
Live tuning values live in this directory and the committed balance baselines;
the guides below describe fields and behavior, not current numbers.

The server validates all seven files together at startup and when a lost run
chooses **Play again**. Invalid startup data prevents startup. A rejected
reload keeps the previous catalog. No restart is needed for valid JSON edits.
The server shares rules across runs. It sends the refreshed catalog to players
in the restarted run and to new connections. Already connected players in
other runs should reconnect to receive it. There is no client write API.

- File order selects defaults and hotkeys. Names are display text. Use six-digit hex colors.
- Distances are tiles, speeds are tiles per tick and delays are ticks at 20 Hz.
- Armor and resistance are percentages. Damage rounds once with a minimum of one.
- Hero and enemy `size` ranges from 0.75 to 3. Default 1 is one third of a tile
  across the shoulders. Size 2 doubles that width while keeping single-tile paths.
- See [catalog.mjs](../catalog.mjs) for validation. New mechanics need simulation code and tests.

## Progression

[progression.json](progression.json) is served as `rules.progression` in route
order; localized titles, hints and rewards live under `content.progression` in
the German dictionary (`public/locales/de.js`). Keep IDs, titles, characters and
pacing aligned with [worlds.json](worlds.json) and the route.

- `characters` allows combinations of `builder`, `ranger` (first-person Rifleman)
  and `heroes` (the loadouts roster). Practice uses the matching world's choices.
- `towers`, `levels` and `scale` set available tower types, maximum level and
  enemy HP and attack multiplier for builder-only entries.
- Entries in route order supply the pacing rows, characters and modifiers for
  each land. The campaign map route and unlocks live in `public/campaign.js`;
  every playable land is an independent destination rather than a sector of
  one continuous Journey board. Legacy connected Journeys retain their old
  cycle and garrisons until the final launch cutover.
- Keep `site`, `reward` and short `hint` text only where a discovery prompt or
  other consumer displays them. Validate only fields used by the game, and
  preserve the difference between absent and empty fields.

## Worlds

[worlds.json](worlds.json) lists every playable world in run-dialog order with its
`id`, `name` (matching its progression row), `act`, `world` number, `area`, `depth`,
`progressionIndex`, short `description`, `aliases` and `blueprint` flag. Keep all
worlds present for both the campaign map and Endless. `progressionIndex` is the
zero-based index into `progression.json`; never substitute the UI world number.
`blueprint` enables the Blueprint builder variant in that world's deployment;
Rifleman-only worlds disable it. Campaign destinations, map previews and
practice variants use the same isolated world setup, roster, unlocks, local
budget, building shares, AI and objectives as their catalog entry; mode
differences remain at entry and completion. Legacy area aliases and older saves
keep their previous cumulative rules.

## Towers

[towers.json](towers.json) holds up to four ordinary towers in QWER order plus
optional trade towers.
Copy a tower and its `levels` (up to nine). Optional `description` is hover text, up to 160 characters.

- `structure` selects model and traversal. Use `rune` for walkable ground,
  `deck` for a raised tower or `solid` for full cover. All block raiders.
- Optional `detect: true` marks a support tower that reveals invisible enemies
  within its `range`, letting every other tower target them there.
- Each level's `cost` is incremental. Zero `radius` hits one enemy, positive values add splash.
- Frost sets `slow` in percent and `slowTicks` per level.
- Optional trade fields `trade` and `role` define Watch trade plans; `bounces`,
  `bounceRange`, `heaviest`, `rootTicks` and `aura` select their effects.

To try a faster fourth tower, replace Frost with a Watchtower copy, rename and
recolor it, then reduce each level's `delay`. The menu, hotkey, upgrade path,
placement preview and battlefield follow the entry.

## Waves

Fresh Deep Wood boards use the `forestRebalance` overrides in `wave.json`.
The original forest definitions remain available to saved legacy outings.
Fresh schedules have 20 entries and first introduce immunities on wave 5.

[wave.json](wave.json) also controls [scaling](#scaling), [construction](#construction)
and [the lane](#sunken-road). Set initial `gold`, keep `hearts`, `turnPause` and player `respawn` here.

- Add a named entry to `enemies` and put its key in a wave pattern.
  `reward` grants shared gold and `xp` grants hero experience.
  Defense patterns reject `heroFinish`. Keep it on the siege champion.
- Optional `invisible: true` hides a defense enemy from ordinary targeting until
  an Eye Tower detects it. Standard TD maps send one on every 8th round; chat
  command `-invis` lists those rounds.
- `forest` runs in order after each planning `countdown`. Forest and ravine
  share the list. Its length determines portal timing. Endless repeats with rising HP.
  Last Light uses encounter columns in [config.js](../public/config.js) and lane rules for the Ferry Bell.
- Each wave sets a display name, spawn interval, pattern, repeats and HP growth
  per repeat. `minionScale` (0.01–1) scales ordinary HP and attack after growth.
- `styles` opens with mixed `pure: false` and shuffles `pure: true` single-type waves.
  The same seed, area and world reproduce the deck on retry. The HUD reveals only the next wave.
- Style `health` scales individual HP and attack. `total` scales the health
  budget that determines count. `duration` scales the spawn window that determines interval.
  `hint` appears in the help guide.
- `wave.maul` tunes the optional Maul War duel: opening purse, lives and building slots,
  payday lock and income timing, muster and group release spacing, public slot unlocks,
  the order catalogue with late veteran tiers, and the final stretch and cutoff clocks.
  Orders reference existing `enemies` entries. Simulation lives in `public/maul.js`.

## Scaling

In [wave.json](wave.json), health scaling affects defense waves, Sunken Road
units including Rook, and Last Light patrols. Gold rewards stay fixed.

- `difficulties` maps names to `health` and optional `attack` multipliers.
  `normal` is required and is the default.
- Optional `areaHealth` corrects HP by area.
- `partyHealth` maps party shape (`builder` for all builders, `heroes` with any
  Warden) and counts to HP multipliers. Intermediate counts interpolate. Counts
  below the smallest key stay unscaled.
- `partyWeights` weights human and AI seats. Optional `partyAreaHealth` adjusts
  a shape by area. Scaling locks to the deployed roster at the first wave and
  is recomputed next world.
- `heroDamageScale` (0.05–1) scales damage from creeps to player characters in
  every world. Towers, bosses and structures keep full damage.

## Construction

In [wave.json](wave.json) for Journey and world-selected Endless:

- `buildingSlots` has 10–32 non-negative integers, first positive. For legacy
  Journeys, legacy Endless area aliases, old saves and practice it is the
  cumulative party budget: each reveal adds that many slots, the first ten cover
  Journey frontiers, and the last repeats in later endless cycles. Legacy slots
  split evenly with remainder to lower seats, carry across worlds and are
  returned to their owner on sale.
- `act1Gold` and `act1Slots` are each exactly ten nonnegative integers in
  frontier order for new Journey runs and world-selected Endless
  (`act1Economy: 1`). They are totals per world: entering a land replaces the
  treasury once with its base plus recurring Prospector bonus and any deferred
  cache find, and splits its slot limit evenly
  among deployed player seats in ascending seat order with the remainder to the
  first seats (`buildingShares: 1`). Each seat can only place within its own
  share, and both the seat share and world total must have room. Greatwood
  splits `greatwood.slots` the same way across its three roads. Campaign
  encounters are isolated local boards: finishing one freezes its result and
  the map returns without carrying towers into the next destination. Legacy
  connected Journeys keep their garrison transition until final launch.
  Queued local build orders, waiting ghosts and blueprint jobs reserve a slot
  until canceled, skipped or started; completion replaces the reservation
  once, and sale or destruction releases it. Old towers, fixed devices, lane
  structures, upgrades and repairs do not use slots. Ticket-battle worlds use
  zero gold and slots.
- `buildTicks` sets construction delay. `buildRange` sets distance for construction,
  repairs, sales and upgrades by characters.
- `refund` is the fraction of total investment returned in combat, rounded down.
  Planning refunds everything.
- `towerHealth` is each defense tower's health. If raised Halyards barricades
  and towers leave no route to the keep, raiders attack the blocking tower for
  `breachTowerMultiplier` times their attack per bite until it falls.

## Sunken Road

Edit `lane` in [wave.json](wave.json). Keep `raider`, `guard` and `champion`
for models, defenses, `xp` and `reward`.

- `interval` and champion `respawn` are ticks. Player respawn stays at the top level.
- `championHP` and `championAttack` grow with Rook's level. He uses hero XP scaling
  and casts `quake`, `starfall`, `nova` and `eclipse` after visible windups.
  Keep these skills in [loadouts.json](loadouts.json) even if no hero uses them.
- `guardStart` introduces purple vanguards. HP starts at `guardHP` and rises by
  `guardGrowth` per lane wave up to `guardMax`.
- `goldBudget` pays raw rewards at full value per siege. Each extra multiple
  scales payouts by `overGoldScale` down to `minGoldScale`.

## World 10 · Rook

`wave.rook` tunes the single Rook arena encounter. All values are positive numbers; distances are tiles, speeds are tiles per tick and timings are 20 Hz ticks.

- `maxHp`, `armor`, `resist` and `size` define Rook. His health scales with difficulty and party health scaling when the fight starts.
- `cleaveDamage`, `cleaveRange`, `cleaveWidth`, `cleaveSpeed`, `fanAngle` and `fanCount` control the straight cleave and the phase III fan. `lockTicks` and `fanLockTicks` hold the aim lock before release.
- `slamDamage`, `slamRadius` and `slamLockTicks` control the ground slam; its radius covers the open arena beyond every hero's normal attack range, and `slamLockTicks` leaves the slowest fighter time to step out. `slamStuckTicks` is the recovery after a slam, and `doubleGapTicks`/`doubleRecoverTicks` control the second pulse and long breath of the phase III double slam.
- `chargeSpeed`, `chargeWidth`, `chargeDamage`, `chargeLockTicks` and `chargeRecoverTicks` control the phase II and III charge path and landing.
- `walkSpeed` and `walkRadius` control how Rook paces around the open arena centre between attacks; his locked attacks are thrown from where he stops.
- `startDelay` delays the first attack; `postDamage`, `postInterval` and `postRange` control rifle posts on held flags.
- `streamInterval`, `streamHealth`, `packInterval` and `packSize` control the road stream and its denser pack.
- `squadStart`, `squadInterval`, `squadSize`, `squadHP`, `squadSpeed` and `maxSquads` control the alternating enemy Rifleman squads.

## World 13 · The Forked Path

`wave.forkedPath` tunes the open clearings after The Three Watches with the
same timed gold and slot grants, plan delay, hearts and wave interval fields.
Its packets name their enemy `type`, `count`, `intervalTicks`, `leak`, road and
arrival second directly.

- Ordinary towers carry `branches` (two explicit level IV choices each) with
  `cost`, combat stats, an optional `description`, and effect keys such as
  `shots`, `pierce`/`pierceWidth`, `ground`, `freezeTicks`/`freezeLockTicks`
  or `continuousSlow`. Branch upgrades are exclusive and last until sale.
- Aimed attack towers store `priority` as `first`, `strongest`, `weakest` or
  `support`; `support` prefers support enemies and otherwise falls back to
  `first`. Ties resolve by remaining route then stable enemy ID.
- Enemies may set `split` (`type`, `count`), `plate` (flat physical reduction
  per hit with a positive damage floor) and `heal` (`amount`, `radius`,
  `intervalTicks`).

## World 14 · The Ironwood

`wave.ironwood` tunes the wider clearings after The Forked Path with the same
timed gold and slot grants, plan delay, hearts and wave interval fields. Its
packets name their enemy `type`, `count`, `intervalTicks`, `leak`, road and
arrival second directly. `weaponFee` is charged once when four completed trade
buildings combine.

- `recipes` lists the three two-trade weapons. Each entry has `id`, `name`,
  four trade `components` (two specialists and their two matching auras) and
  `stats` for `delay`, `range`, `attack` or `magic`, plus effect keys such as
  `radius`, `shots`, `rootTicks`, `bounces`/`bounceRange`, `pulses`/`pulseGap`
  or `stun`. Any arrangement of the four components in a 2x2 square works.
- Combined components keep their original tiles, owners and building slots,
  but their attacks and auras stop. Borrowed missing pieces ordered by a lone
  builder stay inactive outside a weapon after dismantling.
- Enemies may set `shieldField` (`reduction`, `radius`) to reduce damage to
  nearby allies once, `brood` (`type`, `count`, `intervalTicks`) to release
  capped offspring at intervals while moving, and `controlResist` to shorten
  slow, root, stun and freeze effects.

## World 15 · The Gathering Storm

`wave.gatheringStorm` tunes the round-based outing after The Ironwood. Each
round's packets are not waves: `initialArmy` lists the visible starting groups
and `rounds` lists the authored additions and limits. A round packet chooses
an enemy `type` and `count` directly or an `options` list of mixes, plus a
fixed `road` (`left`, `center`, `right`) or a seeded `roads`/`choose` pick. An
optional `oppositeOf` or `sameRoadAs` group index couples flank choices. The
last round is marked `final` and announces its boss.

- `gold`, `slots` and `hearts` set the opening treasury, team building slots and
  hearts. `roundGold` and `roundSlots` are granted once when planning opens for
  each later round; kills pay no gold. `revealTicks` times the read-only reveal
  between commit and fight, and `releaseUnitGap`/`releaseGroupGap` space the
  army release from each entry tile.
- `weaponFee`, `recipes` and the ordinary trade/aura tuning match The Ironwood;
  the same trades, branches, targeting priorities and combined weapons remain
  available during planning only. Builders, trade locks, slots and hearts
  persist across rounds.
- Enemies may set `boss` so a boss leak is fatal and the final round requires
  its defeat with the field cleared. Shield fields, broodmothers, splitters,
  healers, plates, control resistance and colossi use the shared World 13–14
  rules; a boss shield uses the same non-stacking field rule.

## Heroes

[loadouts.json](loadouts.json) supports up to nine heroes. Builder has a basic
attack and no skills. Builder and hero deployment `description` is optional (160 characters).

- Each hero has four `skills` keys in QWER order and per-level `growth` for
  `hp`, `attack`, `magic` and `armor`. Optional `startingItems` gives up to four
  nonzero item indices when first met.
- Under `leveling`, next-level XP is `xpBase + (level - 1) * xpStep`.
  `xpRange` is in tiles.
- Expected level is revealed hero areas times `levelsPerArea`; builder-only
  frontiers before the first hero land do not count.
- There is no hard cap. From the expected level onward, extra levels repeatedly
  multiply kill XP by `overLevelScale` down to `minXpScale`.
- `benchXpShare` awards each undeployed expedition hero a share once when
  at least one living active hero earns nearby kill XP. Over-level scaling applies.

## Skills

Each [loadouts.json](loadouts.json) skill sets `maxRank` and `unlockLevel`.
Optional `rankLevelStep` spaces ranks. Ultimate entries set the same fields;
their values live in `loadouts.json`.

- `shape` is `line`, `circle`, `self` or `dash` (leap to a reachable point).
  Line `radius` is half-width.
- Optional `description` allows 180 characters. Optional `icon` choices are
  bolt, burst, slam, eclipse, dash, well, hex, storm, hook, shield, star and shatter.
- Per-rank `growth` covers attack, magic, delay, range, radius and matching effect keys.
- `stun` in ticks stops movement, bites and casts and cancels the Sunken Road Rook's windups and recall. Rook's arena patterns keep their locked timings.
- `slow` is a percentage with `slowTicks`. `pull` moves toward the center in tiles,
  capped on lane and never onto the keep.
- `vuln` adds percentage damage taken for `vulnTicks`, including structures.
- Self skills share `shield`, `boost`, `haste` and `heal` with allies in `radius`.
  Use `shieldTicks`, `boostTicks` and `hasteTicks` for durations.
  Boost adds flat attack including physical skills. Haste adds percentage move speed.

## Items

[loadouts.json](loadouts.json) holds up to 24 items including index 0 (`None`).
Each carried slot in the 2×2 pack adds its `attack`, `magic` and `armor`.

- `kind` defaults to `passive`. An `active` needs an effect and `delay` in ticks.
  A `consumable` needs an effect and is used up.
- Effects include `heal`, `shield`/`shieldTicks`, `boost`/`boostTicks` and
  `haste`/`hasteTicks`. `radius` includes nearby allies, zero means self only.
- Optional `description` allows 180 characters. Optional `icon` choices are
  fang, prism, shell, moonfang, wardplate, salve and horn.
- `"secret": true` hides the item from help. It can still drop from a treasure
  as a physical item without a global unlock.

## Exploration

[exploration.json](exploration.json) sets `sight` in tiles and maps `treasures`
by ID. Optional `weight` (0.1–10, default 1) controls relative likelihood.

- `kind: "buff"` uses `buffs` over build, strike, coin, vision and range.
- `kind: "item"` references a positive item index and drops once per treasure at the glade while heroes are available. Worlds before heroes roll buffs or gold instead.
- `kind: "gold"` requires a positive `gold` amount.

Wooded and later ravine sectors add mist rows beyond each long edge of the
visible board; opening and scripted sites omit them. Living party members see
the first tree or structure and remember surveyed tiles. Seeded paths lead to
glades. The cache is chosen and announced on arrival.

## Terrain

[terrain.json](terrain.json) defines special tiles. `count` sets placements
per generated forest or ravine sector. Speed multiplies enemy speed on departure.
Range adds tiles to towers. Special tiles never block movement or construction.

[world.js](../public/world.js) owns tile permissions, ruin pads and seeded
trees, groves, elevations, ravine lanes, flowers and special tiles.
Forests cover roughly half the map with trees, wall the edges except at gates
and reserve the main lane and two winding bypasses for mazing.
