# Bramblewatch sound effects implementation plan

Proposal for desktop play, 21 December 2026. No new gameplay rules or story beats. Start with a question players ask repeatedly while looking elsewhere on the board. **Did my order go through, did the tower finish, or did something get past me?** Give each answer a different material and rhythm.

## First playable pass

Build one short listening scenario before expanding combat. Place a Watchtower, queue five more, try a blocked tile, pan away while the builders work, start a wave and let two raiders through together.

- An accepted order makes one dry wooden peg sound. A queued order gets a lighter double tap. Both mean the order was taken, even if a ghost is waiting for gold.
- Rejection makes a short dull scrape with the existing explanation on screen. No success sound first.
- A completed tower seats with a low timber knock and a small bright iron catch. Hear one grouped finish for the batch, even when looking away. A nearby ally hears only the quieter physical knock.
- Keep the existing wave signal. Two leaks make one unmistakable low gate impact with a descending tail. Keep loss takes precedence over ordinary hits.
- Start with eight edited files, two peg takes, two timber knocks, two metal catches, one scrape and one heavy impact. Make the double tap, completion and warning out of these and existing synthesis. Audition at normal play speed with the HUD hidden, then check every sound against the visible result.

## Where to get the sounds

Publisher pages checked 21 December 2026. These are candidates with free downloads and stated CC0 terms. The recordings still need listening and archive checks. Start with the first two packs.

| Source | Pull for audition | Use and limits |
|---|---|---|
| [800 Free Game Sound Effects · untamedpixels](https://untamedpixels.itch.io/gamesoundeffects) | Short UI clicks, material impacts, movement, equipment, creatures | Main library for the peg, scrape, gate, inventory and enemies. Follow the included LICENSES.txt back to each original creator. Skip anything without a clear origin. |
| [Hearth & Hammer · Daffy's Mods](https://daffys-mods.itch.io/hearth-and-hammer) | 24 synthesized takes including barrel, crafting, anvil and armor | Trim the barrel for timber, shorten a strike for the iron catch, reserve the full ring for an upgrade. Compare against real wood. |
| [Basic Spell Impacts · lentikula](https://lentikula.itch.io/freecc0-basic-spell-impacts-sfx) | Five each of fire, ice, lightning and water | Ember, Frost, Vela and special attacks. Pick two distinct takes per frequently used family. |
| [Military SFX Mini · hamsunqiu](https://hamsunqiu.itch.io/military-sfx-mini-free-12-cc0-gun-explosion-sounds) | Free 12-sound set, rifle and explosion candidates | Compare with current Rifleman and grenade synthesis. Record a mechanical latch separately for reload, which the free set does not promise. |
| [Bird & Forest Ambience · bobkingg](https://bobkingg.itch.io/bird-forest-ambience-sfx) | Wind, leaves and occasional distant calls | Optional synthesized, AI-assisted pack. Compare against the intro wind and original outdoor recordings. Reject obvious repeating calls. |

**Original recordings** are the fallback for weak matches. Record a dowel tapping a board, two boards settling, a buckle closing, a pencil dragging over paper and a taut cord plucked against a box. Capture several clean takes in a quiet room. A cord plus a light stick tap gives Rowan and the Watchtower a shared bow sound. Give Rowan the longer string resonance. Keep an original dry take for each family.

### Game references and rights

Use the games as listening references. I found no permission in the following terms to ship their recordings in Bramblewatch. Do not copy game files, sample gameplay videos or use fan rips. Reconsider a particular recording only with documented rights covering edits, repository distribution and browser delivery.

- **Warcraft III** inspires distinct selection, order and error replies. Use short tool sounds for builders and equipment sounds for heroes. [Blizzard's EULA](https://www.blizzard.com/en-us/legal/08b946df-660a-40e4-a072-1fbde65173b1/blizzard-end-user-license-agreement) covers recordings and sound effects.
- **Factorio** inspires audible mechanical states. Let a robot ratchet on dispatch and latch on completion. [Wube's terms](https://factorio.com/terms-of-service) explicitly address extraction and separate distribution of sounds.
- **The Settlers** inspires a settlement heard at close range. Let individual hammer blows emerge when the camera rests over active work. [Ubisoft's terms, sections 1 and 9](https://www.ubisoft.com/legal/export/documents/en-INTL-termsofuse-5.0.pdf) cover sounds and reproduction.

For each selected file, add a row in a proposed `docs/audio-sources.md` with shipped path, pack, creator, original filename, URL, retrieval date, license link, evidence from the archive and edits. Retain the license text and original source credits. Check [CC0](https://creativecommons.org/publicdomain/zero/1.0/) against the actual files before committing. For in-house recordings log recorder and permission. Keep raw packs out of the web root and git. If provenance conflicts, replace the take.

## Coverage by player decision

Local means only the acting player. Nearby means spatial, within the player's visible scene. Team means a shared event already disclosed to this player, audible even off camera. Keep the existing visual cue for every important event.

| Moment | Sound and audience | Trigger and restraint |
|---|---|---|
| Lobby and cooperation | Local seat latch, soft team arrival, distinct swap request and resolution | Actual joins and requests only. Suppress initial roster, reconnect churn and bot reshuffles. |
| Selection and navigation | Local wood for a tower, tool for builder, string, glass or armor for heroes. Paper for journal and map | Once per changed selection or opened panel. No hover, camera, drag, deselect spam or individual group members. |
| Move, attack, stop, queue, cancel | Local boot scuff, sharp paired sticks, muted palm stop, double peg, lifted peg | One reply per accepted gesture. For held movement respond once. A later skipped order uses the scrape once with the notice. |
| Foreman, Engineer, blueprints | Local peg for placement, ratchet for robot dispatch, pencil on stroke start, one stamp on commit | Keep preview silent except the stroke. Batch area work, pasted plans and multi-upgrades. Partial success gets one subdued reply with the visible count. |
| Construction and economy | Nearby occasional working knock, owner finish, rising iron ring on upgrade, dismantle and coin on sale | Distinguish reservations from finished towers. Merge simultaneous finishes. No passive gold ticks or chimes per kill. |
| Wave and keep | Team round signal, heavier boss entrance, low leak impact, one strained timber groan on entering critical health, exhale on clear | Use actual phase, boss arrival and HP edges. Re-arm critical only after recovery. Defeat replaces final leak and clear. |
| Towers | Nearby Watchtower twang, Ember air burst, Spire deep snap, Frost crystalline spray | Use existing shot effects. Higher levels add body sparingly. One Frost onset per spray, one Ember impact per blast. |
| Enemies and defenses | Nearby soft material hit, armored clack, rare creature fall, heavy boss collapse | Sample representative hits. Require confirmed death for a fall. Disappearance, travel, fog and leaks are ambiguous. |
| Rowan, Vela, Bram | Nearby bow and taut snare, inward air sweep and glass release, shield brace and stone shock | Tie to actual cast or hit. One cast per area skill, no per-target chorus. Local invalid cast uses the error cue. |
| Personal state | Local damage thud, low-health pulse once, downed fade, rising return, level-up interval, equipment buckle and potion cork | Cross a threshold once, reset on recovery. Use actual respawn, XP, equip or use changes. No repeated heartbeat or inventory drag ticks. |
| Rifleman | Local dry trigger on empty, magazine out and bolt on ready, nearby rifle, grenade throw and blast | Keep shot cadence from combat records. Cancel reload tail on interruption. Suppress repeated dry fire while held. Group distant automatic fire. |
| Exploration and travel | Local brush at a new boundary, stone scrape and page for ruins, rising two notes for a plan, fading wind on travel | First discovery only. If a ruin grants a plan, play a single combined reveal. No sound per uncovered tile or on save restore. |
| Sunken Road and Rook | Team lane objective crack, short challenge call and decisive fall | Use visible objective changes and encounter transitions. No warning from hidden enemy state. |
| Timberwatch and Greatwood | Nearby canvas flutter, team flag secured or lost in opposite intervals, deep Nexus fracture | Trigger on confirmed ownership or objective destruction. No capture progress ticks. Reserve siege-specific cues until those events exist. |
| Last Light | Preserve the timed left/right bell answer. Soft ignition and extinguish for light changes | Keep puzzle timing and stereo positions intact. Duck unrelated effects during the answer and never use its pattern for alerts. |
| Pings and communication | Directional teammate ping, quieter local acknowledgement, optional soft chat tick off by default | Deduplicate local echo by event ID. Rate-limit by sender and team. Silent history and ordinary feed updates. |
| Environment and endings | Low woodland wind, sparse leaves, camp fire, water by the ravine. Short resolved or unresolved ending phrase | Crossfade one bed per location. Thin it during combat. Yield completely to story playback. No repeated victory on reopening a result. |

## Ordered implementation

1. **Establish the baseline.** Read `public/combat-audio.js`, both audio call sites in `public/client.js`, `public/light-ui.js` bells and `public/intro.js`. Record the first scenario with the current mix. Keep the injectable combat tracker, gesture arming, compressor, synthesized fallback and existing round transition tests. Audition the eight files at matched perceived volume. Trim leading silence, fade cut edges, check mono and remove clipping. Export short mono MP3s under `public/audio/sfx/` using the server's existing MIME mapping. Target under 250 KB for the initial set.
2. **Make playback controllable before adding volume.** Extend the existing gameplay AudioContext with effects, alerts and ambience gains feeding its master. Route Last Light through the controlled output while preserving its sequence. Keep story scheduling and its own sound preference intact. Add a persistent desktop master mute covering all contexts plus effects and ambience levels in existing settings. Expose mute while playing. Ramp gains over 30 ms. Hidden tabs stop loops and discard pending events. On return resume only the current bed and fresh events.
3. **Ship the first scenario.** Add a small cue table with paths, gain, priority and cooldown. Fetch same-origin clips once after interaction, cache decoded buffers and lazy-load later sets by role and area. Never wait for audio in input or rendering. If unavailable, use the existing synthesized equivalent or silence. Never replay a late download. Alternate takes locally without consuming simulation RNG. Test one failed file and denied AudioContext.
4. **Wire actions and state separately.** In `public/net.js`, ordinary successful sends and failures can both resolve to undefined. Use explicit success or rejection branches for discrete commands, honoring existing receipts. Preserve callers' return values. Aggregate a gesture at its input handler. Silence offline sends and transport failures except the existing connection message. Do not infer completion from HTTP success. In `public/client.js` compare consecutive accepted snapshots before role-specific early returns. Track owner, tile and construction state from `actions.js` and `sim.js`. A positive building timer reaching zero is a finish. Match instant builds only to explicit evidence. Use `g.width` for tile coordinates. A snapshot can arrive before a receipt, so suppress late acknowledgements after completion.
5. **Expand combat and objectives.** Keep continuous shot tracking in its existing update path. Replace one synthesized layer at a time and compare at equal volume. Add hero, rifle, ping and encounter transitions in separate small changes using their existing visible effects and notices. If a short event vanishes between snapshots, prefer skipping an ambiguous cue. For multiple proven misses consider bounded, serializable event IDs on existing effects with deterministic 20 Hz tests. Keep audio imports, playback choices and sound preferences out of game state, saves and network commands.
6. **Finish with place and pacing.** Add discovery, lobby, journal and environment cues after the action mix works. Start with wind alone and listen through a full planning phase. Add occasional detail only where it helps distinguish locations. Check intro and epilogue entry, skip and replay. Publish the selected source ledger with each asset batch.

### Mixing and multiplayer checks

- Prime silently on first snapshot, reconnect, run or world change, seat change, retry, tick rewind and return from background. Clear stale effect keys and scheduled tails. Restrict local replies to the initiating session. Never reveal unseen positions through sound.
- Use camera center for free builders and the controlled unit for close combat. Pan against screen right after camera rotation. Attenuate distant sources and discard inaudible ones before ranking. Keep local replies centered and team warnings clear. Preserve Last Light's authored pan.
- Current tower limits of four shots and three hits per update still allow dense bursts. Start with 12 simultaneous foreground cues, reserving two for warnings and two for local feedback. Prefer nearby and varied sources over array order. Try 90 ms between similar tower sounds, 150 ms between ordinary impacts, 350 ms for grouped finishes and 500 ms for leaks. Exempt the player's actual rifle cadence and puzzle sequence. Duck combat about 6 dB for 400 ms under warnings. Tune by ear.
- In a new `sound-effects.test.mjs`, inject a fake sink and clock. Assert cue identity, audience, order and counts for duplicate frames, receipt races, bulk actions, construction, simultaneous leaks, interrupted reloads, missing clips and reset boundaries. Check asset paths and credits. Retain `camp-overlay.test.mjs`, `intro.test.mjs`, Last Light and server coverage.
- Follow the [desktop two-tab checks](../development.md#browser-checks). Use a builder and a hero. Switch foreground tabs across repeated trials. Verify private errors stay private, shared objectives sound once per listening client, and refresh, role swap and retry are quiet. Test headphones and mono speakers, mute persistence, blocked autoplay and a missing asset.
- Stress a dense Greatwood wave with rapid building and rifle fire. Log peak voices, suppressed cues and decoded memory in development. Confirm the warning and own command remain intelligible, loops stop on exit, memory stabilizes after repeated travel and playback never stalls input. Compare against baseline over a full wave and a quiet minute. Remove any cue players consistently mistake for another event. Run the full Node 24 suite before publishing each change.
