# Rifleman buy menu and team sizes

Implementation plan · Desktop · Proposed defaults for playtesting

Keep the existing flag, ticket and wave objectives. Borrow the weapon handling and quick shopping from Counter-Strike. A new Rifleman can fight immediately with a pistol and knife. Spending the team's gold buys a different way to fight.

## 1. Give each Rifleman four slots

Extend public/rifle.js and the kit initialization in public/rifle-skills.js. Store selection, owned items, ammunition per gun, reload and next allowed shot in authoritative 20 Hz state. Start with the pistol drawn.

| Key | Equipment | Handling | Proposed gold |
| --- | --- | --- | ---: |
| 1 | AK | Existing automatic fire, recoil and stance accuracy | 60 |
| 1 | AWP | Right-click toggles scope, lethal clean torso hit on a standard Rifleman, long bolt cycle | 90 |
| 1 | Pumpgun | Close spread, one pump per shot, interruptible shell reload | 40 |
| 2 | Pistol | One accurate shot per press, always available | Free |
| 3 | Knife | Short, fast melee strike blocked by cover | Free |
| 4 | Flash | Briefly blinds exposed opponents and interrupts bot aim | 10 |
| 4 | Explosive | Reuse Watch Grenade bounce, blast, push and cover checks | 15 |

Carry one primary and one of each grenade. Keep the primary through respawns for this encounter, refill guns and retain only unspent grenades. Clear purchases at encounter end. Reconnect restores the same inventory. Migrate an existing in-progress AK user with their ammo intact. Apply starter gear on the next fresh encounter.

Trip Mine is retired with its skill action and skills strip; Riflemen use slot 4 grenades instead. Make E a shortcut to slot 4 and retire the free cooldown throw for the new kit, including its server action. Reuse existing target eligibility and kill credit. Use voxel rays for every pellet and the knife. Switching cancels scope and unfinished reloads without granting ammo or skipping pump, bolt or fire delays.

## 2. Buy from the shared pool

B opens a compact panel at friendly spawn during play. Show shared balance, item icons, prices, owned state and why a purchase is disabled. Clicking an item buys it. Replacing a primary requires an explicit swap showing the full price and no refund. B or Escape closes. Leave spawn or die and the panel closes automatically.

- In Journey debit g.gold, the same balance used by builders. Show the buyer and debit to teammates. Check prices against actual tower costs and gold available at the first flag fight before locking them in.
- For standalone opposing teams give each side an equal shared purse, initially 75 gold per roster slot at match start. No payouts on death, join or reconnect. Never let opponents spend each other's funds.
- Route purchases through the existing action dispatcher. Validate actor, team, phase, spawn, stock, replacement target, current price and funds together. Deduplicate retried orders. Debit and grant in one simulation action. If a builder spends first, reject an unaffordable purchase and refresh the menu.
- AI never spends shared gold. Give filler bots equivalent preset kits on both teams, starting with pistols and introducing AKs and pumpguns symmetrically after first respawn. Preserve paid gear for a returning owner and prevent free bot gear transfers.

## 3. Make switching and throwing predictable

In public/camp-client.js and camp.css show four small slots with selected weapon, ammo and grenade counts. Capture keys and wheel only during active first-person play. Keep R to reload and preserve movement, chat, TAB and role-specific camera controls.

- Wheel cycles owned items in both directions, skipping empty slots. Repeated 4 cycles flash and explosive. An empty selection leaves the current weapon drawn.
- With a grenade selected, left mouse down holds it ready. Release throws once along the current aim. Start the fuse on release, with no cooking. Consume only on an accepted throw, then return to the last usable weapon.
- Send explicit press and release transitions, including taps shorter than a tick. Cancel holds and clear fire on switch, menu, blur, pointer unlock, death, disconnect or handoff. Ignore stale releases. A shop click must never shoot.
- Resolve flash by distance, eye visibility and facing at detonation. Use a short fading veil and suppress AI targeting for the same duration. Keep teammates unaffected. Test behind cover and looking away.

## 4. Keep flag fights at least 5v5

Count assigned human Riflemen per side, including those waiting to respawn. Set each side's target to the largest of five and either side's human count. Fill remaining places with AI, counting existing cooperative Riflemen first. Builders, heroes and ordinary wave enemies do not occupy slots.

| Human split | Allied AI | Enemy AI | Result |
| --- | ---: | ---: | --- |
| 1 vs 0 | 4 | 5 | 5v5 |
| 3 vs 2 | 2 | 3 | 5v5 |
| 5 vs 0 | 0 | 5 | 5v5 |
| 6 vs 0 | 0 | 6 | 6v6 |
| 7 vs 2 | 0 | 5 | 7v7 |

1. Timberwatch already creates ten fighters in public/camp.js. Retain its balanced standalone assignment and Journey's cooperative side. Grow both teams before rejecting a join. Replace the five-offset spawn lookup with deterministic, collision-checked fallback positions for extra slots.
2. In Journey flag fights audit public/light.js, public/greatwood.js and stepRifles separately. Count existing red bearers toward the target and let scheduled arrivals replace fillers. Reconcile per active battlefield, preserving scripted objectives and reinforcements. Avoid adding a second squad per flag or spawning squads on ordinary TD roads.
3. Coordinate companions.mjs with encounter-local fighters. Give fillers stable team and slot identities, valid movement, shooting, visibility, flag presence and respawns. Keep them out of human seats, building shares, progression rewards and wave completion counts. Stop replenishment at resolution and clean up on transition.
4. Reconcile at start, restore and roster changes. Replace a bot on human entry, preserve health and respawn delay, and fill departures immediately. Retire excess fillers at safe respawns. A kill starts a respawn timer, never an instant replacement. Persist timers and prevent duplicate actors after reconnect.
5. In public/camp-ai.js split bots between contesting, defending and flanking. Have opponents pressure exposed flags and regroup after deaths. Measure uncontested captures, time to first contact and human win rate against the current version before tuning aim or damage.

## 5. Acceptance and release

- Extend rifle, rifle-skills, attack-ray and collision tests for all seven items, rapid switching, held input, flash occlusion, blast ownership and save round trips.
- Extend camp, companion and Journey tests with the roster table, late joins, simultaneous deaths, scripted bearer arrivals, extra spawn geometry, role changes and full flag victory or defeat. Check that bots neither farm gold nor block progression.
- In two desktop tabs race purchases against each other and tower construction with funds for only one. Verify one debit, identical balances, no accidental firing, wheel isolation and reconnect while holding a grenade.
- Compare seeded solo and cooperative matches at actual campaign budgets. Confirm both teams reach contested flags, allied bots cannot routinely win unattended and a solo player can still recover. Record results before changing prices or bot presets.
- Follow docs/development.md and docs/balance-simulation.md. Run catalog validation, voxel tests, balance CLI and quick suite, then the full Node 24 suite before publishing gameplay.
