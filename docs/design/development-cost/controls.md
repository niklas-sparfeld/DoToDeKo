# Isolate one control or HUD responsibility at a time

Apply this during the next relevant feature after German UI changes land. Follow AGENTS.md and docs/development.md. Preserve first-person Rifleman, both builders, heroes, trackpad and mouse controls, keyboard bindings and desktop browser fallbacks.

1. Trace the feature through public/client.js, input.js and hud.js. Pick one responsibility that currently makes unrelated roles change together. Use existing owners such as cursor.js, keyboard.js, bindings.js, blueprint-ui.js or camp-client.js first. Skip extraction if the feature is already local.
2. Cover existing input precedence and cleanup before moving code. Keep one owner for event registration and dispatch. Move only the selected role behavior or panel rendering. Preserve modal focus, chat, Escape, held-key cleanup, pointer lock transitions and command order. Avoid a new event system.
3. Keep edgeIntent independent of capture. Preserve confined continuous scrolling, native Firefox right-click fallback, sensitivity, minimap drag and camera focus. Rifleman mouse look must still acquire and release independently. Keep the gold panel and personal and team usage visible in building worlds.
4. Verify the next edit to that behavior can stay in its owner. Leave other role modules untouched unless a tested interaction requires it.

Run applicable cursor, bindings, controls, builder-input, hero-input, blueprint, camp-overlay, roster and voxel tests plus the full suite per AGENTS.md. Use desktop two-tab checks for role changes, menu and chat focus, reconnect and counters. For cursor changes test both confined and native paths, including leaving the window, recapture and right-click orders.
