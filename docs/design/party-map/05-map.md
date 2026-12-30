# 5 · Campaign geography and the Timberwatch reveal

Read the [dispatch](README.md) and phases 3–4 receipts. Start with config/worlds.json, config/progression.json, public/modes.js, deep-wood.js, world-policy.js, state.js and the existing camera, picking and clay render owners in the development index.

## DeepSeek

1. Define the authoritative route using stable destination IDs and existing unlock facts. Resolve the opening chain Ravine → Mosswood Pass → Old Foundry → Sunken Road → Timberwatch. Preserve Rime Cut → Halyards → Ferry Bell → Lamp House → Blind End and the Rook requirement for the forest road. Keep the five forests in their existing order. Treat timberwatch-roads as a navigation milestone. Verify actual route predicates against the playthrough before replacing them.
2. On the first friendly campaign ticket victory at Timberwatch reveal four optional roads from that settlement to Maul War, Endless, Sprengplatz and Feldstellung. Reveal all four together alongside the normal onward route. Before victory hide their names, cards and roads and reject launches. Arrival, defeat, practice and a replay after victory cannot trigger a new award. Keep the main route recommended. No optional victory gates campaign progress.
3. Distinguish hidden, visible locked, available and completed. A resumable attempt is an independent badge. Derive recommendations from the next eligible unfinished campaign destination. Include unlock reasons, roads, shared party position and per-seat suggestions. Persist unlocks independently from the one-time visual reveal. A reconnect always sees the correct final geography.
4. Validate missing IDs, unreachable destinations, accidental cycles in prerequisites and aliases. Keep geography out of simulation and permissions out of art. Render a temporary grouped list with roads, reveal summary and existing phase 3 panel. Supply before-victory, after-victory, post-Rook and completed fixtures. Unconverted destinations remain visibly unavailable in development, even when revealed.

## Astra

Replace the list with a handcrafted miniature clay landscape. Compose the opening valley around a winding river leading to a distinctive central Timberwatch. Give the main road a clear continuation into the cold region, the forest its own silhouette and the optional roads a compact side region. Use a duel clearing, looping path, blast crater and trenches as readable landmarks. Keep hidden scenery under mist until revealed.

Reuse camera and picking math where suitable. Allow independent pan, zoom, hover, click and recenter. Separate dragging from selecting. Frame current and next landmarks together on arrival. Use flags for wins, a marker for the party, subtle motion for the recommendation and distinct suggestion colors with seat symbols. Reveal roads outward from Timberwatch after the results screen. Allow skipping. Keep the panel clear of the selected landmark, chat and TAB. No simulated settlers or pathfinding.

## Exit

Test the graph and server rejection paths with fixtures, including loss, second victory, reload during reveal and an optional result. In two tabs inspect different destinations, suggest one and launch as leader. Verify accurate picking at multiple desktop zoom levels, readable routes in still frames, motion and no leaks after repeated map/board swaps. Run voxel, mapart, i18n and route checks. Record the receipt.
