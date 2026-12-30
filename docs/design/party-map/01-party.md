# 1 · Keep the party connected

Start with the [dispatch and shared contract](README.md). No earlier phase. Read server.mjs, public/net.js, public/command-world.js, public/state.js and the roster and companion owners in the development index.

## DeepSeek

1. Trace run creation, seat allocation, reconnect, role swaps, bots, idle handling and deletion. Keep the existing run ID and stream. Add a serializable party record to the isolated flow. Keep live connections out of disk state. Introduce a map stage with no game. Guard tick, save, stream and client paths that assume a board exists.
2. Retain player identity, color, role preference, companions, difficulty, character progression and shared campaign data outside battlefield actors. Derive deployment from current seats. Never resurrect an old roster from a checkpoint. Preserve inventory and hero rules only where allowed. Prompt a legal replacement if a role is unavailable.
3. First connected human leads. Permit explicit transfer to a connected human. After the existing reconnect grace period elect the longest continuously connected human, breaking ties by seat. No bot leader. With nobody connected freeze play and let the next human lead. Reject unauthorized actions. A former leader reconnecting cannot displace a successor.
4. Expose leader, connected seats, bot status, preferences, difficulty and allowed transfers. Render a plain roster and transfer button on the empty map. Keep global chat, TAB management, consent and bot takeover usable without a battlefield.

## Astra

Check two tabs, late join, idle recovery, voluntary handover and reconnect during succession. Style a compact persistent party strip with seat colors, leader marker and clear offline state. Reuse TAB for detailed controls. Preserve chat position and focus. No map art yet.

## Exit

Extend server-runs, server-streams, server-persistence, net and roster coverage. Prove an empty map survives restart, retains difficulty, ticks no board and accepts chat. Swap a fixture board twice without losing late joiners, bot assignments or seat identity. Verify a nonleader cannot launch or transfer. Leave the receipt described in the dispatch.
