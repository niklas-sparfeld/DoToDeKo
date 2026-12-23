# Overhead controls implementation handoff

Research and proposal only · 19 December 2026 · code inspected at `c5e0684`

> Follow-up at `7a2b934` — shared edge controls and optional cursor confinement have landed. Check the current implementation before using the camera section below. Local implementation and verification notes are in [role-controls-verification.md](role-controls-verification.md). For the alternative to the Worker controls, see [Blueprint Builder](blueprint-builder.md).

Target classic Warcraft III melee worker controls for a deployed builder and
League of Legends **Click-to-Move** for a named hero. Use English QWERTY
reference positions and allow rebinding per role. Keep Bramblewatch art,
combat rules, map and progression. Watchers and first-person Rifleman keep
their own desktop inputs. Mobile and touch are out of scope. No new controllable worker, placement radius
or camera leash. The existing builder character still walks to construction
sites under simulation rules. Selection is local UI state.

**The quickest test** is to inspect an enemy and right-click the road.
As builder, nothing moves. Select your worker and repeat, and it walks.
As hero, you walk both times. Selecting something else must take the
builder out of command focus. It must never transfer authority over another
player. Neither looking away nor changing selection cancels existing orders.

## Start with the camera

**Offer “Confine cursor” at desktop entry for both roles.** Recommend it for
continuous edge scrolling. Keep native input as the default until explicit
opt-in and as the fallback. Fullscreen is an independent display preference.
Browser chrome can reappear when the OS cursor hits the top even in fullscreen.
With a neighbor on the left, right, above or below, a fast flick can leave the
window without a final in-band event. A wider band, a timer after leave or
remembering the last direction cannot distinguish a pan from deliberately
switching applications. Never continue scrolling after losing ownership.

| Browser facility | Consequence |
|---|---|
| [Pointer capture](https://developer.mozilla.org/en-US/docs/Web/API/Element/setPointerCapture) | Keeps a pressed drag routed to its owner until release or cancellation. No confinement during ordinary hover. |
| [Fullscreen](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestFullscreen) | Request from a button gesture, handle rejection and fullscreenchange, remeasure and keep playing windowed on failure. |
| [Pointer Lock](https://www.w3.org/TR/pointerlock/) | Hides the native cursor, supplies relative motion and sends mouse clicks and wheel to the locked element. Ordinary enter/leave, hover transitions and drag/drop no longer track an on-screen cursor. HTML/CSS still render. |

### Confined desktop mode is part of the first camera milestone

Build a vertical slice with the real HUD before migrating gameplay bindings.
The browser has no portable visible-cursor fence equivalent to League F9.
Use a software cursor while locked. Keep the existing HTML and CSS.

1. Offer independent **Confine cursor** and **Fullscreen** buttons. Lock
   the overhead game root on a deliberate gesture away from the perimeter.
   Consume that gesture. If combined, [request lock first](https://developer.mozilla.org/en-US/docs/Web/API/Element/requestPointerLock)
   and request fullscreen in the same gesture before awaiting. Treat actual
   lock and fullscreen change events as authoritative. Handle unsupported
   APIs, rejection, pointerlockerror, and late grants after a role switch.
   Never assume both succeeded. Show native mode and a retry button on failure.
2. Maintain one logical cursor in viewport CSS pixels. Seed from last valid
   interior position or center. While locked consume one relative mouse
   event stream, ignore frozen client coordinates and duplicate compatibility
   events. Start with normal OS acceleration and adjustable sensitivity.
   Draw an original high-contrast cursor in a top layer with pointer-events
   none. Clamp each axis to the playable rect, discard overflow every sample.
   Pushing right for five seconds then moving left must move the cursor
   immediately. Holding still on the boundary keeps scrolling. Remeasure
   on resize, DPR or fullscreen changes and require fresh motion before pan.
3. Feed logical coordinates to **all** consumers, including placement,
   targeting, item drops, tooltips, minimap, Journey strip and callouts.
   Resolve the topmost element with [elementFromPoint](https://developer.mozilla.org/en-US/docs/Web/API/Document/elementFromPoint).
   Use explicit hover/focus classes beside native CSS hover. Share actual
   command callbacks with native controls. Route wheel to the hovered panel
   or map, keep a drag owner until release, require matching button down/up
   for activation and suppress the corresponding native click. Never forward
   a HUD click to terrain or rely on simulated trusted events. Do not unlock
   merely on HUD hover. The real pointer would reappear elsewhere.
4. Esc always offers the browser its exit. Add visible release control and
   a rebindable release key. Offer RMB for canceling aim without unlocking.
   On lock loss clear gestures, targeting and edge intent, hide the software
   cursor and ignore stale releases. Wait for fresh native movement before
   edge scrolling. For chat editing, menus requiring native input and text
   selection, intentionally unlock and focus the real control. Return via
   an explicit Resume gesture, never on tab focus. Remember preference only.
   Release before switching to [Rifleman](../../public/camp-client.js),
   with one lock owner at a time. Y camera follow is independent.
5. **Release gate.** In windowed and fullscreen Chrome, Safari and Firefox
   on supported desktop systems, flick up into the toolbar reveal zone and
   across each shared monitor seam, including a mixed-DPI setup. While locked
   require continuous pan without native cursor escape, no toolbar triggered
   by the virtual cursor, immediate reversal and working HUD hover, clicks,
   scroll, inventory drag and minimap. Test OS interruption, Escape, Alt-Tab,
   denial and reentry mid-placement. Browser or OS UI can still take priority.
   On interruption stop safely. Record unsupported combinations. Keep native
   MMB and arrows usable even when top-edge scrolling is impossible.

### Why edges fail today and what to change

1. [input.js](../../public/input.js) stores the last map event and clears it
   on map leave, including crossing onto sibling HUD. [client.js](../../public/client.js)
   samples that same pointer for a 10 CSS pixel edge test, tile preview and
   aiming. Any map drag blocks panning. A fast exit can skip the band entirely.
   First instrument pointer coordinates, event target, viewport bounds, pan
   vector and suppression reason locally. Confirm each case before tuning.
2. In native mode track absolute mouse position on the document in capture phase independently
   of world hover. Use game viewport client rect and CSS pixels, never backing
   pixels. Reserve a thin unobstructed perimeter in layout, including around
   minimap and corner buttons. Passive HUD decoration must allow scrolling.
   Interactive HUD owns its hits and blocks world aim/orders. Clear world hover
   there without losing viewport position. Never pan from an out-of-bounds
   captured pointer or leave the last direction latched after exit.
3. For either cursor, every animation frame, including a stationary mouse, resolve one camera
   owner. Priority is inactive/modal/text entry → minimap scrub or MMB drag →
   temporary camera focus → persistent hero lock → arrow keys or edge.
   Arrows override the corresponding edge axis. Begin with the existing
   10 px band and 620 projected px/s at default scale, normalize diagonals,
   cap elapsed time at 50 ms, use existing zoom conversion and
   [view.move](../../public/camera.js) once. Verify perceived screen direction
   under rotation, tilt and overview. No inertia on release. Show an original
   directional cursor at active edges. Allow edges during placement, targeting
   and marquee. Reproject aim, ghost and selection rectangle after camera
   motion even without a new mouse event. Keep the rectangle origin anchored
   in the world. Manual navigation supersedes scripted guidance.
4. LMB (left button) minimap press immediately looks there, drag scrubs,
   release leaves an unlocked view there or resumes prior lock. RMB (right
   button) minimap uses the same role and order gates as ground. Convert via
   minimap coordinates, never the main projection. No accidental placement,
   blind cast or movement through HUD. Keep Journey strip navigation distinct.
   MMB orbits/tilts the field, Shift+MMB pans it. On trackpads, Alt+drag
   pans, Alt+Shift+drag orbits/tilts, scroll/pinch zoom as before, Shift+scroll
   pans and Alt+scroll orbits/tilts; Alt+click still pings without drag movement. Preserve wheel
   zoom around cursor, overview fade and minimap zoom as local extensions.
5. On true viewport exit stop edge and continuous steering immediately.
   On blur, hidden document, modal, disconnect, role change or entry into
   first person clear transient inputs, including pending releases and held
   focus. On lost capture/pointercancel abort the affected gesture. Never
   confirm on cancellation. Require fresh movement after refocus. Do not
   clear already accepted simulation orders on a window blur.

## Builder reference and decisions

Sources are Blizzard's [selection, groups and waypoints](https://classic.battle.net/war3/basics/specialcommands.shtml),
[unit commands](https://classic.battle.net/war3/basics/unitcommands.shtml),
[construction](https://classic.battle.net/war3/basics/buildings.shtml),
[Peasant](https://classic.battle.net/war3/human/units/peasant.shtml),
the [manual key table](https://warcraft.wiki.gg/wiki/Warcraft_III%3A_Hotkeys)
and a [classic command key list](https://www.neoseeker.com/warcraft3/faqs/138794-warcraft-iii-hotkey.html).
Use classic mnemonic commands. Reforged grids and custom maps can differ.

| Warcraft III behavior | Bramblewatch decision |
|---|---|
| LMB selects, drag boxes units, Shift toggles membership, Ctrl-click or double-click gathers the same type in view. Up to 12 units per group. | Start with own worker selected. Pick it via model, portrait or worker button. Replace LMB pan with a marquee after existing mouse slop. Prefer own worker in a mixed box, otherwise collect visible manageable towers. Ignore an empty box or bare ground. Allow Shift-removing the last member to reach none. No artificial cap on tower batches. |
| Ctrl+0–9 stores, Shift+digit adds, digit recalls, double tap centers. Tab cycles subgroups, Ctrl restricts an order to the active subgroup, Alt overrides formation. | Store local worker or tower groups per run/area, skip missing members. Tab cycles tower types in a mixed group, Ctrl+command scopes to displayed type. No armies or formations. Never group enemies or other players' characters. |
| F8 or idle icon finds an idle worker. Hero function keys select then center on second press. Ctrl+C or Alt+C centers selection. Backspace cycles bases. Space visits up to eight recent transmissions. | F8 idle only, always-available worker icon and F1 shortcut even when busy, second press centers. F1 is a local convenience. Center portrait on click. Backspace visits keep, Space cycles recent located alerts, skip expired worlds. Camera changes preserve orders. |
| Edge/arrow scroll, MMB drag, wheel/Page Up and Down change camera distance, Insert/Delete rotate. | Use shared camera, add page keys and temporary left/right rotation returning to prior angle on release. No forced follow on Space. |
| Context RMB moves on terrain, attacks hostile units, follows friendlies, workers gather or repair on appropriate targets. M then LMB moves past threats, A then LMB attacks a unit or engages en route to ground. | Only with worker selected. Preserve nearest reachable movement and direct chase. R then click or RMB on eligible damaged lane structure requests repair. Show range/cost errors, remove instant LMB spend. No resource harvesting. Follow requires a live friendly ID and cancels on departure. |
| S stops, H holds ground while attacking in reach, P patrols out and back engaging on the route. | Stop clears route, target and queued plans, never demolishes started work. Hold never chases. Patrol resumes the interrupted leg after combat. Keep these distinct from non-aggressive move and from hero Stop. |
| B opens construction, building key chooses blueprint, LMB places. Shift queues waypoints and repeated structures. Esc backs out of commands. | B → Q/W/E for unlocked Watchtower/Ember/Spire, using our icons and costs. Valid ordinary placement returns to worker. Shift at confirmation appends and leaves ghost active. Release Shift ends repeated placement after a successful queued click. Invalid site keeps preview and explains failure. RMB/Esc cancel targeting without walking or clearing earlier plans. Esc in build menu returns to worker. |
| Selection determines the command card. Buildings can have production, rally and research commands. | Tower card retains Q upgrade and R sell with total, level, deltas and old-garrison restrictions. RMB with towers, enemy, inspection or none selected never orders the worker. No rally, production, militia, upkeep, hero inventory or race-specific economy. |
| Enter chats, Shift/Ctrl+Enter address all/allies. F9–F12 open quests, menu, allies and chat. Alt+click signals a location. | Keep one party channel and Alt+click callouts. Expose journal, menu, roster and chat through visible controls. Leave OS/menu, save/load, sound and screenshot shortcuts to the browser or existing UI. |

Represent command selection explicitly as worker, towers, inspect or none.
Keep pending target/menu separate. An empty tower list currently doubles as
permission to build. Replace that assumption in input, [HUD](../../public/hud.js),
selection rings, tooltips and snapshot reconciliation. Resolve towers to live
objects before rendering and send existing [tile,type,level] tuples only at
dispatch. Invalidate lost selections, including a sold and rebuilt tower on
the same tile. If tile/type cannot distinguish replacement between snapshots,
add stable instance identity before persistent group recall. Current
double-click spans the entire map. Restrict it to projected visible instances.
Keep remote garrisons inspectable. No implicit worker fallback on removal.

## Hero reference and decisions

Use Riot's [input scheme distinction](https://support.riotgames.com/en-us/league-of-legends/gameplay/league-of-legends-keyboard-wasd-input-faq)
and the community-maintained [Click-to-Move bindings](https://wiki.leagueoflegends.com/en-us/Controls_and_Hotkeys/Click_to_Move),
[cast and camera modes](https://wiki.leagueoflegends.com/en-us/Hotkeys),
[basic attack rules](https://wiki.leagueoflegends.com/en-us/Basic_attack)
and [settings](https://wiki.leagueoflegends.com/en-us/Settings).
Use the current Click-to-Move table where older guides differ, especially
**J for held position**. Exclude WASD, spectator, replay and shop-only inputs.

| League behavior | Bramblewatch decision |
|---|---|
| LMB inspects or confirms a pending target. RMB ground moves, RMB hostile pursues and repeatedly attacks. | Always command own hero. Inspection and target ID are independent. Send on RMB down with immediate local marker. Ground replaces chase. For held ground steering resample changed destinations at a bounded rate, stop on release or UI crossing, never retarget incidental enemies. No repeated sends for held explicit attack. |
| A or X shows basic range, then LMB chooses target or attack-move point. Shift+RMB executes immediately without range preview. Attack Only Click is separately bindable. | Direct target wins. Ground walks toward point, acquiring legal enemies en route. Default nearest to hero, offer cursor priority among nearby eligible targets with hero fallback. Stable distance then ID tie-break. Reacquire or resume route when target dies. Attack-only miss does nothing. Provide rebindable one-step attack-move for browsers intercepting Shift+RMB. |
| S stops and suppresses automatic acquisition until a new order. J suspends orders while held. Auto Attack toggles idle acquisition. Backtick filters direct targeting to champions, separate from area attacks and attack-move. | J release resumes a still-valid suspended order unless replaced, S discards it. Never leave a server hold stuck on lost focus, use bounded renewable hold or explicit cleanup on disconnect and blur. Keep idle auto-attack a separate balance decision. Omit champion filter until hostile champions are defined. |
| Q/W/E/R use configured cast mode. Normal aims then confirms, quick fires on press, quick with indicator previews while held and commits on release. Shift+slot quick casts, Alt+slot self casts, Ctrl+slot levels or the skill's + button where the browser reserves Ctrl+W. Fullscreen Chromium enables Keyboard Lock for Ctrl+W. | Default normal with per-slot options. HUD click enters targeting for aimed spells. Self-only fires immediately, directional spells need aim. Use the same legal surface, range, cover and landing checks in preview and execution. Consume RMB/Esc to cancel aim, suppress subsequent keyup. Ignore repeats. Show cooldown or unlearned errors without spending. |
| D/F summoners, B recall, V role active where applicable, 1/2/3/5/6/7 items, 4 trinket, P shop. | Bind four active inventory positions to 1/2/3/5, use directly via existing validation. Retain drag, inspect, give, drop and Use button. Reserve other keys with no invented abilities or shop. |
| Free camera edges/arrows, optional MMB drag, wheel zoom. Space or F1 centers while pressed. F2–F5 view teammates in scoreboard order. Y toggles follow. Fixed, side-offset and semi-locked options exist. | Start free, fixed center when locked, visible lock toggle. Tap Space snaps once, hold tracks, release stays at last view if free. Hold ally key to peek, release restores prior follow if locked. Skip absent allies without changing control. Hide unsupported offsets. |
| Tab holds scoreboard, O toggles, C shows advanced stats, Ctrl+C cycles basic stats. Enter opens/sends chat, Shift+Enter all chat. G arms alert, Alt+LMB quick ping, Ctrl+LMB caution, H vision ping. Esc backs out or opens menu. | Hold Tab, O pins, C reveals current stats. Keep party chat and location ping. G then click or Alt+click. No false vision data, extra chat channels, emote wheel or unsupported ping categories. Esc closes highest layer first. |

### Resolve existing conflicts before enabling the profiles

- Retire shared A/Shift queue detection in both `queueOrder` and
  `queueHover`, including A-release entrance focus. Builder Shift appends.
  Offer a visible queue modifier button and rebindable key for Firefox.
  Hero Shift never appends. Keep existing server queues for saves, bots,
  touch and pause. An out-of-range approach cast must replace prior intent,
  walk into range and revalidate once, without appending behind a chase.
  Inspect `smartCast`, `castOutOfRange` and the paused path together.
- Move deployed H role management and hero J journal to visible buttons
  with remappable shortcuts, retain watcher H and dialog close bindings.
  Move hero S/D/F viewpoints, Y/X zoom, C grid and V clear to camera/menu
  buttons. Preserve Alt+F only where unbound. Builder Tab uses subgroups,
  O pins stats. Update [README](../../README.md), help, prompts, tooltips,
  shortcut badges and tutorial hints in the same change.
- Dispatch once by active mode and topmost owner. Native editable fields,
  dialogs and focused buttons first, then explicit HUD gestures and minimap,
  then pending target cancellation/confirmation, ping, role commands.
  Never let a double-click issue two purchases. Suppress context menus only
  on game surfaces. Test macOS Ctrl-click, Option characters, German QWERTZ,
  Firefox Shift+RMB and browser-reserved Ctrl+W/R, F1/F5, F11/F12 and Tab.
  Offer clickable alternatives and remapping. Keep keyboard navigation
  outside active gameplay. Never depend on intercepting browser shortcuts.

## Delivery sequence and acceptance

1. **Camera and both cursor modes.** Add pure edge/ownership tests beside camera.
   Play at 60 and 120 Hz, normal and high DPI, windowed/fullscreen, single
   and dual displays. Hold all four sides and corners for two seconds,
   cross passive HUD, enter chat, scrub minimap, leave the window, change
   zoom, rotate, lose focus. Equal travel at equal time within one frame,
   no drift after exit, no commands beneath buttons. A fast native exit in windowed
   mode must stop cleanly even if it missed the edge entirely.
2. **Local selection and bindings.** Split role handlers at the existing
   input boundary. Test down/move/up/cancel traces and exact messages.
   Builder → B → Q → Shift-click twice → RMB cancel while still holding
   Shift leaves two ghosts. Select tower, RMB, reselect worker, RMB. Only
   the final order clears plans. Hero inspection → A → click → S, then
   indicator Q → cancel → release sends no cast. Switch roles mid-drag,
   while holding Space and during pending targeting. No stale action.
3. **Order semantics.** Implement missing orders through existing validated
   send, [actions](../../public/actions.js) and [simulation](../../public/sim.js).
   Explicitly model move, chase, attack-move destination and transient
   victim, hold, stop, patrol and follow. Never approximate attack-move
   with a client-picked attack followed by a queued walk. Preserve range,
   line of sight, legal targets, path connectivity, `g.width`, plan slots,
   paused behavior and legacy saves. Clear intent on death and redeployment.
   Recheck moving targets every tick. Test blocked paths, lost targets,
   equal distances, direct clicks, cross-sector routes, repair and stale IDs.
4. **Combat feel separately.** Today `fight` damages on a ready tick with
   an explicit target. League permits canceling a basic attack before
   commitment and moving after release without losing the hit. Prototype
   deterministic windup → release → recovery at 20 Hz. A move before
   release cancels, one after release preserves damage and next-ready time.
   Test repeated kiting without attack-speed gain. Never reset cooldown on
   reissue. Measure idle acquisition, projectile timing, chase and damage
   effects separately before changing balance. Follow the
   [simulation guide](../balance-simulation.md), run balance CLI and quick
   suite for balance changes. Do not silently change existing saves or bots.
5. **Verify together.** Follow [browser checks](../development.md#browser-checks)
   in two tabs with different roles. Verify independent cameras, shared
   ghosts, queue replacement, inventory, pings, swaps, reconnect, pause,
   first-person entry/exit and old garrisons. Run camera, voxel, ping,
   traversal, journey-orders, hero, kits, inventory, companions and server
   tests plus full suite per AGENTS.md.

### Fidelity sign-off still required

This is source research, not a measured native-client comparison. Record
game build, layout, bindings, camera settings, resolution and frame rate.
Compare matching gestures side by side with fresh classic worker and
Click-to-Move profiles. Capture edge activation distance, crossing time in
screen widths, diagonal speed, MMB direction, zoom steps, drag threshold,
double-tap window, empty click, Shift release after building, minimap under
lock, held RMB refresh, attack-move search radius and cast cancellation.
Use input timestamps and first visible response, attack release and next
movement frames. Repeat with latency. Treat proposed defaults for these
details as hypotheses. Track differences explicitly, including browser
escape and 50 ms simulation ticks. Do not claim exact parity from hotkeys.
