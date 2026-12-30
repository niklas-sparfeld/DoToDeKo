# 3 · First playable campaign slice

Read the [dispatch](README.md) and phases 1–2 receipts. Use config/worlds.json, config/progression.json, public/modes.js, fresh.js, expedition.js, command-world.js, maul.js and the existing journey and Maul War fixtures. The full route arrives in phases 5–6.

## DeepSeek

1. Build independent Ravine and Mosswood Pass boards. Extract their real start conditions, local tower limits, economy, terrain and completion signals. Do not start a later land by generating and hiding its predecessors. Verify tile IDs, pathing and deployment at local coordinates. Preserve existing opening difficulty.
2. Start a fresh campaign on the map with Ravine available. Its victory opens Mosswood Pass. Losing does not. Return to the map after each result. End this development slice at Mosswood with an explicit unavailable next destination. Replay Ravine with its own original rules.
3. Add Maul War using the actual duel, captain, shared gold and send queues. Gate it on campaign victory in the Timberwatch ticket battle. Supply a separate seeded post-Timberwatch campaign fixture for this test. Never grant that victory for finishing Mosswood. A Maul result cannot advance Journey.
4. Expose title, objective, mode, new mechanic, availability, lock reason, records, suggested destination by seat, leader selection and allowed actions. Inspection is local. Members may suggest an available world. Only the leader commits a launch. Render a plain destination list, details and buttons, with a simple outcome and map return. Document both fixture launch paths and how to finish or lose each encounter.

## Astra

Verify the real three-board loop and fix regressions. Build the final reusable destination detail panel with German objective, mode icon, preview, best result when available, role restrictions and primary action. Show estimated duration only with defensible data. Distinguish inspection, suggestion and leader choice through labels and shapes as well as color. Keep the list temporary for phase 5. Leave readiness and final scorecards to phase 4.

## Exit

Add a real two-client run test. Win Ravine, launch Mosswood, suspend, replay Ravine and resume Mosswood. In the seeded campaign switch to Maul, rematch, return and resume a campaign attempt. Verify difficulty, late joins, shares, bot takeover and captain ownership. Direct locked launches fail even with a guessed ID. Run journey, journey-orders, maul, roster and server-runs checks plus route checks per dispatch. Record the receipt.
