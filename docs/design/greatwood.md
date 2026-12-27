# The Greatwood

Design record for the continuous forest patrol reached from Camp after the Act
I gates open. One forest battlefield combines tower defense, shared fog, three
approaches, three flags and forward respawns; the team decides how far forward
it can afford to fight. Live values, layout seeds and encounter tuning live in
[wave.json](../../config/wave.json), [worlds.json](../../config/worlds.json)
and the tests. The [per-player building-slots contract](building-slots.md)
supersedes the original shared slot pool.

## The fight we want

From the keep you see a meadow and three paths disappearing into trees. In
planning, a hero takes the northern path and finds a flag across a clearing. A
Builder can place a bend at its wooded exit while a Rifleman moves up to the
ring. Later a southern attack starts while the north is still busy; a hero who
scouted a flanking trail can reach it without going home, while a Rifleman may
surrender a distant ring to cover a nearer one. Builders who spent everything on
the northern bend have little left for the common approach. A compact defense
near home saves walking and gold but leaves bearers free to take all three
flags. Forward defenses protect the flags and road but spread the team thin.

**Win** by surviving the defense waves with the keep standing. **Lose** on keep
destruction or all three rings fully red, including on the last tick. Owning
every flag never ends a wave. There is no exploration quota; finding bends,
flanking trails and rings in time is the reason to scout.

## Encounter contract

1. **Planning.** Start together at the keep with the existing Camp roster, kits
   and plans. Allow movement, scouting and construction during untimed
   planning. Show only home ground, friendly positions, three neutral flag slots
   and the upcoming attack directions by band. Explored ground stays revealed
   permanently; only unexplored tiles stay under fog. No hidden location pins.
   Use the usual start action. Planning never changes capture progress.
2. **Pressure.** Split the defense waves among active entries and use ordinary
   raiders, runners and durable enemies from the existing catalog. Send existing
   bearers down the corresponding approach toward its ring while the column
   goes to the keep. Give them a lead or delay based on measured travel so the
   fights overlap. Avoid spawning unseen units directly on a ring.
3. **Capture.** Follow `public/light.js` captureLight and
   `public/camp-map.js` radius and capture rules. Only living active
   first-person Riflemen count for teal, living bearers for red. Apply the sign
   of the difference once per play tick, clamp to the endpoints, retain
   progress on ties and absence. Heroes kill bearers and hold paths. Builders
   shape traffic. Neither contributes capture weight. Preserve ownership
   progress across waves. A red ring remains recoverable. A bearer leaves on
   full red. No barricade, ferry or ticket side effect.
4. **Resolution.** Resolve damage, capture and loss before victory. End each
   wave once scheduled spawns are exhausted and keep-bound threats are resolved.
   Withdraw remaining flag patrols then, so a tied ring cannot stall play.
   Preserve between-wave planning, repairs where available and retry
   checkpoints. Carry outstanding respawn timers into planning. Verify a final
   bearer has a real opportunity to reach its ring before cleanup.
5. **Economy and roles.** Use the outing's configured shared gold and slots,
   with normal rewards, reservation, sale and upgrade rules and one pool across
   the field. Adjust the outing alone rather than scaling income, enemy count or
   construction capacity by the board size. Keep both Builder variants, free
   camera and existing order semantics. Camera movement and blueprint ghosts
   grant no sight. Companies fill missing roles with existing seats, and killing
   bearers before capture remains viable without a Rifleman.

## Death and reinforcement

One shared elapsed combat clock and a per-seat death count drive the respawn
delay; the formula and tuning live in `config/wave.json` and
`public/sim.js`. Resume counters on revisit, save them with wave checkpoints,
restore them on retry and preserve them across reconnect, AI takeover and
character changes. Voluntary switches, retreats and destroyed construction
robots do not count as deaths.

The keep is always available. Fully friendly, uncontested flags offer forward
respawns to heroes and Riflemen, including bots; capture remains
Rifleman-only. Offer eligible locations on the respawn HUD, default to the
shortest walkable distance back to the death site, accept only an owning seat's
selection while down, and recheck safety at revival. If the choice becomes
unsafe or blocked, fall back through eligible sites to the keep. Reserve
distinct spaces for simultaneous revivals, preserve Rifleman grounding and
input reset, and never reveal terrain through the spawn picker.

Follow [development.md](../development.md) for sources and tests and
[balance-simulation.md](../balance-simulation.md) for the dedicated Greatwood
runner and balance evidence.
