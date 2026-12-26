# Inventory and ground items

Status: implemented lightweight pass. Captured: 2026-12-18.

## Idea

Every named Warden carries a 2x2 pack of four items. Items belong to the
hero, not to the player sitting at that seat: Rowan keeps Rowan's pack when a
player redeploys, swaps seats, disconnects or returns from a save. Builders
and Riflemen have no inventory.

The first pass has to prove three things before adding more kinds of loot:

1. A hero can carry several items and their passive bonuses add together.
2. A found item is a physical thing on the map, not a global unlock.
3. Teammates can move an item to the hero who needs it without a forced
   drop-and-repick dance.

## Rules

- **2x2 pack, one item per slot.** Four slots have a stable saved order.
  Empty slots serialize as `null`. Every named hero starts with one signature item
  from `startingItems` in `config/loadouts.json`: Rowan carries Fang, Vela
  carries Prism and Bram carries Shell.
- **Item kinds.**
  - `passive` (default): adds `attack`, `magic` and/or `armor` from all four
    slots. Stats add together.
  - `active`: stays in its slot, has a `delay` cooldown in ticks and applies its
    support effect (`shield`, `boost`, `haste`, `heal`) to the hero and allied
    heroes within `radius` tiles. The first example is the Rally Horn.
  - `consumable`: same support fields, no cooldown, used up on use. The first
    example is Warden's Salve.
- **Persistence.** `heroProgress[type]` owns the 2x2 inventory. Active
  party members keep a synced copy for the simulation, just as they already
  do for level, XP and learned skills. Snapshots, checkpoints and departures
  save the inventory. Old saves migrate the legacy single `item` into slot 0;
  an old `None` selection receives the hero's starting item. Secret items
  already found in an old save but not carried by anyone appear near the keep.
- **Ground piles.** A ground pile stores an id, item index and map position;
  optional `source`/`sourceA`/`sourceB` remember who dropped it. Piles live in
  the run state, save with snapshots and checkpoints, and shift with the map
  when a Journey reveals a new sector to the left.
- **Finding.** Exploring a glade still records the find, but an item treasure
  now spawns one physical pile at the glade instead of unlocking the item for
  everyone. Each treasure item is still unique in a run. Buffs and gold behave
  as before.
- **Picking up.** A living named hero walking close to a pile automatically
  puts it in the first empty slot. A full inventory leaves the pile untouched
  on the ground. The `pickup` action can also claim a nearby pile explicitly.
- **Dropping.** `drop` takes a slot and an open-ground target point. It frees
  the slot and puts the pile at the cursor point. Within the immediate drop
  range the drop is instant; farther away the hero queues a drop order, walks
  into range via the normal route, and drops at the same cursor point. Blocked
  or disconnected ground is rejected. Calling `drop` without a target keeps
  the legacy feet drop. The pile ignores that player until they move away, so
  it does not immediately snap back into the slot they just emptied. Other
  heroes can still claim it at once. Explicit `pickup` by the dropper also
  works.
- **Handover.** `give` moves an item straight into a living named hero's first
  empty slot when both heroes are within handover range. If the recipient's
  inventory is full or they are too far away, nothing moves. Direct handover
  is the "better than WC3" path for teammates standing together; dropping
  remains the universal fallback for passing an item across the map or leaving
  it for a hero who has not deployed yet. Live ranges live in
  `public/inventory.js` and the inventory tests.
- **Use.** `useItem` (also accepts `use`) works in planning and combat, as do
  drop, pickup and give. Active items reject use while cooling down;
  consumables that only heal reject use at full health and are not spent.
  Active cooldowns tick during combat and clear at the end of a wave, matching
  hero skills. Fallen heroes cannot move items.

## Controls

The 2x2 inventory grid lives inside the skills panel, immediately to the
right of QWER, with slot cells sized so the two rows match the height of the
skill row. There are no Drop or Give buttons. Each cell shows an item icon, its
kind tint and any active cooldown. Click a cell or press **1–4** to select it; the floating item bar then
offers **Use (U)** when the selected item is active or consumable. Hovering a slot shows its stats,
description, kind and cooldown.

Drag an item cell out of the grid: a ghost follows the pointer and a ring
marks any friendly Warden under it. Dropping on open ground sends `drop` with
the cursor's map point; the ghost says **Drop … here** within three tiles or
**Walk to drop …** beyond that, and the hero walks into range before dropping
when needed. Blocked ground shows **Choose open ground** and rejects the drop.
Dropping on another living named Warden sends `give` for that hero; the target
ring and ghost label turn red when the hero is over two tiles away or their
pack is full, and the server returns the same validation message. Releasing
over other HUD panels cancels the drag.

Ground piles are distinct spinning voxel models built from `itemModel` in
`voxels.js`: fang, crystal prism, iron shell, moonfang crescent, Warden
breastplate, salve vial and rally horn, with a generic pouch fallback for new
item icons. Each stands upright at roughly half a Warden's height and is read
from the overhead camera. Every pile shares the same light treatment in
`scene.js` — an additive pulsing ground halo and ring, a soft vertical beam,
three orbiting motes, a gentle bob and slow spin — so it never disappears into
the terrain. The tactical overlay only adds the item name above the model;
the minimap and overview retain small coloured diamond markers.

## Why this shape

- Four slots keep the pack compact while leaving room for a starter item and
  three finds; matching the skill row height keeps the hero bar tidy.
- Storing plain item indices in four slots keeps saves small and easy to
  inspect. Cooldowns are runtime-only on the hero; charges or per-instance
  state can be added later as slot objects if a consumable needs stacks.
- Giving items to a named hero rather than a seat matches the existing shared
  hero-progress rule. A player can leave, another can take the hero, and the
  inventory follows the hero.
- Direct handover when close plus physical drops covers both quick swaps and
  long-distance/temporary storage without a shared stash or item mail UI.

## 3D model cost and style

A dedicated voxel model per item is cheap here because `voxels.js` already
batches plain boxes into one cached vertex-coloured geometry, and the catalog
currently has seven real items (plus the empty entry). Each model is 10–20
boxes, so geometry is a few kilobytes and a pile costs one draw call before the
shared halo/beam/motes. Catalog reloads dispose and rebuild the cached models.
An authored GLB mesh per item would add asset files, texture/material setup,
more GPU memory and more draw calls; it only becomes worthwhile when items get
unique silhouettes, animations or textures that boxes cannot carry.

A single WC3-style generic item model with a coloured glow would be the
cheapest policy once there are dozens of items. With a small set, individual
models are still cheap and make loot readable at a glance, so the current pass
uses individual box models with one shared light language. If the catalog grows
much larger, fall back to a shared model/icon per family or add a `model` key
that selects among a small set of reusable shapes rather than creating a new
model for every item.

## Later, not now

- Targeted active items (ground-targeted AOE or an ally-targeted salve) can
  extend `useItem` with the existing `i`/`a`/`b` point fields and reuse the
  skill target cursor. The current pass uses self-centered auras only.
- Stackable consumables or multi-charge items need a slot object such as
  `{ item, charges }`; the four-slot array is the migration path.
- Shared camp stash, item selling, drag-to-reorder, item sets or random loot
  tables beyond the existing weighted glade treasures are deliberately out of
  scope.
- Active items currently apply to named heroes, matching Bulwark and the other
  self-shaped skill buffs. Extending aura effects to builders can be decided
  when a builder-facing item exists.

## Code touchpoints

- `public/inventory.js`: slots, ground piles, auto pickup, drop lockout,
  nearby targets, save normalization and map remapping.
- `public/config.js`: inventory helpers, starting items, aggregate passive
  bonuses, active cooldown/item kind helpers and old-save migration.
- `public/explore.js`: item treasures spawn a pile at the glade.
- `public/actions.js`: `useItem`/`use`, `drop`, `pickup` and `give`.
- `public/sim.js`: ground pickup step and cooldown ticks.
- `public/save-validation.js`, `public/save-normalize.js`, `public/checkpoints.js`, `public/continuation.js`: save validation, normalization, checkpoint storage and Journey remapping; `public/state.js` orchestrates restore
  and legacy loot migration.
- `public/hud.js`, `public/item-drag.js`, `public/choices.js`, `public/icons.js`,
  `public/input.js`, `public/index.html`, `public/style.css`: compact 2x2 grid
  beside the skills, item tooltips, 1–4/U shortcuts and map drag-and-drop.
- `public/voxels.js`, `public/scene.js`: individual ground-item voxel models
  and the shared halo, beam, mote and bob/spin light treatment.
- `public/art.js`, `public/mapart.js`: ground pile labels and markers.
- `config/loadouts.json`, `config/exploration.json`: items, hero starting
  items, active/consumable examples and treasure weights.
- Tests: `inventory.test.mjs`, `explore.test.mjs`, `hero.test.mjs`,
  `content.test.mjs`, `game.test.mjs`.
